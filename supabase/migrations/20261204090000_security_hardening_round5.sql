-- Round 5 security hardening (4 Dec 2026)
--
-- Addresses the remaining open items from the security review:
--   1. Business data was readable with a password-only (aal1) session even when
--      the account has a verified second factor. The app already redirects to
--      /mfa-challenge, but the database must not trust the client.
--   2. Users could self-verify KYC (kyc_status / kyc_document_url) and flip
--      is_active by updating their own profiles row.
--   3. Either party to a contract could unilaterally set it active/completed.
--   4. compute_capital_offer filtered on transaction type 'income', which is not
--      a member of the transaction_type enum. The error was swallowed, so GMV was
--      always 0 and no business could ever qualify for capital.

-- ---------------------------------------------------------------------------
-- 1. MFA step-up for business data
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.has_pending_mfa(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT _user_id IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM auth.mfa_factors f
        WHERE f.user_id = _user_id AND f.status = 'verified'
     );
$function$;

REVOKE ALL ON FUNCTION public.has_pending_mfa(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_pending_mfa(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Business owners can view their businesses" ON public.businesses;
CREATE POLICY "Business owners can view their businesses"
  ON public.businesses FOR SELECT
  USING (
    (owner_id = auth.uid() OR is_business_member(auth.uid(), id) OR is_admin(auth.uid()))
    AND (NOT public.has_pending_mfa(auth.uid()) OR (auth.jwt() ->> 'aal') = 'aal2')
  );

-- ---------------------------------------------------------------------------
-- 2. Profiles: privileged verification / activation columns are server-owned
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_profile_privileged_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_privileged boolean;
BEGIN
  v_privileged := coalesce(current_setting('role', true), '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
    OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()));

  IF NOT v_privileged THEN
    IF NEW.kyc_status IS DISTINCT FROM OLD.kyc_status
       OR NEW.kyc_document_url IS DISTINCT FROM OLD.kyc_document_url
       OR NEW.is_active IS DISTINCT FROM OLD.is_active
       OR NEW.user_id IS DISTINCT FROM OLD.user_id THEN
      RAISE EXCEPTION 'Verification and account status can only be changed by SmartReach support'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS guard_profile_privileged_columns ON public.profiles;
CREATE TRIGGER guard_profile_privileged_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_privileged_columns();

-- ---------------------------------------------------------------------------
-- 3. Contracts: no unilateral activation or completion, no money edits
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_contract_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_privileged boolean;
  v_is_freelancer boolean;
BEGIN
  v_privileged := coalesce(current_setting('role', true), '') = 'service_role'
    OR session_user IN ('postgres', 'supabase_admin')
    OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()));

  IF v_privileged THEN
    RETURN NEW;
  END IF;

  IF NEW.rate IS DISTINCT FROM OLD.rate
     OR NEW.rate_type IS DISTINCT FROM OLD.rate_type
     OR NEW.currency IS DISTINCT FROM OLD.currency
     OR NEW.total_paid IS DISTINCT FROM OLD.total_paid
     OR NEW.business_id IS DISTINCT FROM OLD.business_id
     OR NEW.freelancer_id IS DISTINCT FROM OLD.freelancer_id THEN
    RAISE EXCEPTION 'Contract terms can only be changed by re-issuing the agreement'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'cancelled' THEN
    RETURN NEW;
  END IF;

  IF NEW.status = 'active' AND OLD.status = 'pending' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.freelancer_profiles fp
       WHERE fp.id = OLD.freelancer_id AND fp.user_id = auth.uid()
    ) INTO v_is_freelancer;
    IF NOT v_is_freelancer THEN
      RAISE EXCEPTION 'Only the freelancer can accept this contract'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status = 'completed' THEN
    -- Both sides must have recorded their sign-off before a contract closes.
    IF coalesce(NEW.metadata ->> 'business_completed', '') <> 'true'
       OR coalesce(NEW.metadata ->> 'freelancer_completed', '') <> 'true' THEN
      RAISE EXCEPTION 'Both parties must confirm completion before a contract can be closed'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Contract status can only move pending -> active -> completed by agreement'
    USING ERRCODE = 'insufficient_privilege';
END;
$function$;

DROP TRIGGER IF EXISTS guard_contract_status ON public.contracts;
CREATE TRIGGER guard_contract_status
  BEFORE UPDATE ON public.contracts
  FOR EACH ROW EXECUTE FUNCTION public.guard_contract_status();

-- ---------------------------------------------------------------------------
-- 4. Capital offers: score real, completed M-Pesa money only
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_capital_offer(p_business_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_score integer;
  v_gmv_30 numeric := 0;
  v_gmv_90 numeric := 0;
  v_age_days integer;
  v_max_advance numeric := 0;
  v_factor numeric;
  v_rs_min int; v_rs_max int;
  v_eligible boolean := false;
  v_reason text := NULL;
BEGIN
  IF NOT public.is_business_member(auth.uid(), p_business_id) AND NOT public.is_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;

  SELECT overall INTO v_score FROM public.business_health_score WHERE business_id = p_business_id;
  v_score := COALESCE(v_score, 0);

  SELECT EXTRACT(DAY FROM now() - created_at)::int INTO v_age_days
    FROM public.businesses WHERE id = p_business_id;
  v_age_days := COALESCE(v_age_days, 0);

  -- Only settled M-Pesa money carries a Daraja external reference. Pending or
  -- manually created rows never count towards an advance.
  SELECT COALESCE(SUM(amount), 0) INTO v_gmv_30
    FROM public.transactions
   WHERE business_id = p_business_id
     AND payment_method = 'mpesa'
     AND type::text IN ('deposit', 'payment')
     AND status = 'completed'
     AND external_reference IS NOT NULL
     AND created_at > now() - interval '30 days';

  SELECT COALESCE(SUM(amount), 0) INTO v_gmv_90
    FROM public.transactions
   WHERE business_id = p_business_id
     AND payment_method = 'mpesa'
     AND type::text IN ('deposit', 'payment')
     AND status = 'completed'
     AND external_reference IS NOT NULL
     AND created_at > now() - interval '90 days';

  IF v_age_days < 90 THEN
    v_reason := 'Business must be trading for at least 90 days.';
  ELSIF v_score < 40 THEN
    v_reason := 'SmartReach Score too low. Reach at least 40 by improving customer sentiment and engagement.';
  ELSIF v_gmv_30 < 5000 THEN
    v_reason := 'Not enough verified M-Pesa income in the last 30 days.';
  ELSE
    v_eligible := true;
    IF v_score >= 80 THEN v_factor := 1.10; v_rs_min := 5;  v_rs_max := 10;
    ELSIF v_score >= 60 THEN v_factor := 1.15; v_rs_min := 8;  v_rs_max := 15;
    ELSE v_factor := 1.20; v_rs_min := 12; v_rs_max := 20;
    END IF;
    v_max_advance := LEAST(v_gmv_30 * 3, 500000);
    v_max_advance := floor(v_max_advance / 500) * 500;
  END IF;

  INSERT INTO public.capital_offers
    (business_id, eligible, score, monthly_gmv_kes, business_age_days,
     max_advance_kes, factor, revenue_share_min_pct, revenue_share_max_pct,
     reason, factors, computed_at)
  VALUES
    (p_business_id, v_eligible, v_score, v_gmv_30, v_age_days,
     v_max_advance, v_factor, v_rs_min, v_rs_max, v_reason,
     jsonb_build_object('gmv_30d', v_gmv_30, 'gmv_90d', v_gmv_90, 'score', v_score, 'age_days', v_age_days),
     now())
  ON CONFLICT (business_id) DO UPDATE SET
    eligible = EXCLUDED.eligible,
    score = EXCLUDED.score,
    monthly_gmv_kes = EXCLUDED.monthly_gmv_kes,
    business_age_days = EXCLUDED.business_age_days,
    max_advance_kes = EXCLUDED.max_advance_kes,
    factor = EXCLUDED.factor,
    revenue_share_min_pct = EXCLUDED.revenue_share_min_pct,
    revenue_share_max_pct = EXCLUDED.revenue_share_max_pct,
    reason = EXCLUDED.reason,
    factors = EXCLUDED.factors,
    computed_at = now();

  RETURN jsonb_build_object(
    'eligible', v_eligible,
    'score', v_score,
    'monthly_gmv_kes', v_gmv_30,
    'business_age_days', v_age_days,
    'max_advance_kes', v_max_advance,
    'factor', v_factor,
    'revenue_share_min_pct', v_rs_min,
    'revenue_share_max_pct', v_rs_max,
    'reason', v_reason
  );
END;
$function$;
