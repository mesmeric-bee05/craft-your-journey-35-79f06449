-- Security hardening, round 4
-- Closes the findings still reproducible against the live project:
--   1. Any applicant could mark their own application accepted (INSERT with status).
--   2. Anyone could read invitations by claiming an invited email address.
--   3. Users could award themselves a win with a forged risk score.
--   4. Users could store forged "assistant" wellness advice.
--   5. Server-only maintenance functions were reachable by signed-in users.

-- ---------------------------------------------------------------------------
-- 1. Job applications: applicants submit, only the hiring business decides.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Freelancers can create applications" ON public.job_applications;
CREATE POLICY "Freelancers can create applications"
  ON public.job_applications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    status = 'pending'::application_status
    AND EXISTS (
      SELECT 1 FROM public.freelancer_profiles fp
      WHERE fp.id = job_applications.freelancer_id
        AND fp.user_id = auth.uid()
    )
  );

-- The UPDATE policy compares against the pre-update row, which is not a reliable
-- transition guard; this trigger is the authoritative check.
CREATE OR REPLACE FUNCTION public.guard_application_status()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_is_applicant boolean;
  v_is_hiring    boolean;
BEGIN
  IF public.is_service_role() THEN
    RETURN new;
  END IF;

  v_is_applicant := EXISTS (
    SELECT 1 FROM public.freelancer_profiles fp
    WHERE fp.id = new.freelancer_id AND fp.user_id = auth.uid()
  );
  v_is_hiring := EXISTS (
    SELECT 1 FROM public.job_postings jp
    WHERE jp.id = new.job_id AND public.is_business_member(auth.uid(), jp.business_id)
  );

  IF tg_op = 'INSERT' THEN
    IF new.status IS DISTINCT FROM 'pending'::application_status THEN
      RAISE EXCEPTION 'Applications start as pending' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN new;
  END IF;

  IF new.status IS DISTINCT FROM old.status THEN
    -- An applicant may only withdraw their own application.
    IF v_is_applicant AND NOT v_is_hiring AND new.status <> 'withdrawn'::application_status THEN
      RAISE EXCEPTION 'Only the hiring business can change application status'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NOT v_is_applicant AND NOT v_is_hiring AND NOT public.is_admin(auth.uid()) THEN
      RAISE EXCEPTION 'Not allowed' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;

  -- Hiring-side fields stay with the hiring side.
  IF NOT v_is_hiring AND NOT public.is_admin(auth.uid()) THEN
    new.job_id := old.job_id;
    new.freelancer_id := old.freelancer_id;
  END IF;

  RETURN new;
END;
$function$;

DROP TRIGGER IF EXISTS guard_application_status ON public.job_applications;
CREATE TRIGGER guard_application_status
  BEFORE INSERT OR UPDATE ON public.job_applications
  FOR EACH ROW EXECUTE FUNCTION public.guard_application_status();

-- ---------------------------------------------------------------------------
-- 2. Team invitations: only a *verified* address can read its own invitation.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.current_verified_email()
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT lower(u.email)
  FROM auth.users u
  WHERE u.id = auth.uid()
    AND u.email_confirmed_at IS NOT NULL;
$function$;

REVOKE ALL ON FUNCTION public.current_verified_email() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.current_verified_email() TO authenticated, service_role;

DROP POLICY IF EXISTS "Confirmed addresses can view their own invitations" ON public.team_invitations;
CREATE POLICY "Confirmed addresses can view their own invitations"
  ON public.team_invitations
  FOR SELECT
  TO authenticated
  USING (
    status = 'pending'
    AND expires_at > now()
    AND lower(email) = public.current_verified_email()
  );

-- ---------------------------------------------------------------------------
-- 3. Wins vault: a win is the user's own text; the risk score is server-derived.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users manage own wins" ON public.wins_vault;

CREATE POLICY "Users read own wins" ON public.wins_vault
  FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Users add own wins" ON public.wins_vault
  FOR INSERT TO authenticated WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users edit own wins" ON public.wins_vault
  FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());
CREATE POLICY "Users delete own wins" ON public.wins_vault
  FOR DELETE TO authenticated USING (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.guard_wins_vault()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_brs double precision;
BEGIN
  IF public.is_service_role() THEN
    RETURN new;
  END IF;

  IF tg_op = 'INSERT' THEN
    new.user_id := auth.uid();
  ELSE
    new.user_id := old.user_id;
    new.created_at := old.created_at;
  END IF;

  -- The score is a measurement, never caller-supplied.
  SELECT brs_value INTO v_brs
  FROM public.burnout_risk_scores
  WHERE user_id = new.user_id
  ORDER BY calculated_at DESC
  LIMIT 1;
  new.brs_at_time_of_win := v_brs;

  IF new.win_type IS NULL OR length(trim(new.win_type)) = 0 THEN
    new.win_type := 'general';
  END IF;

  RETURN new;
END;
$function$;

DROP TRIGGER IF EXISTS guard_wins_vault ON public.wins_vault;
CREATE TRIGGER guard_wins_vault
  BEFORE INSERT OR UPDATE ON public.wins_vault
  FOR EACH ROW EXECUTE FUNCTION public.guard_wins_vault();

-- The risk score itself is written only by the analysis job.
REVOKE INSERT, UPDATE, DELETE ON public.burnout_risk_scores FROM authenticated, anon;

-- ---------------------------------------------------------------------------
-- 4. Wellness: AI guidance is server-generated, never caller-supplied.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_wellness_entry()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF public.is_service_role() THEN
    RETURN new;
  END IF;

  IF tg_op = 'INSERT' THEN
    new.user_id := auth.uid();
    new.ai_response := NULL;
  ELSE
    new.user_id := old.user_id;
    new.ai_response := old.ai_response;
    new.created_at := old.created_at;
  END IF;

  RETURN new;
END;
$function$;

DROP TRIGGER IF EXISTS guard_wellness_entry ON public.wellness_entries;
CREATE TRIGGER guard_wellness_entry
  BEFORE INSERT OR UPDATE ON public.wellness_entries
  FOR EACH ROW EXECUTE FUNCTION public.guard_wellness_entry();

-- ---------------------------------------------------------------------------
-- 5. Retire signed-in access to server-only maintenance functions.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  fn record;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'apply_payment_webhook',
        'rotate_capital_partner_secret',
        'record_capital_repayment',
        'snapshot_all_health_scores',
        'check_sla_breaches',
        'notify_admins_security',
        'notify_business_owners_security',
        'notify_on_new_message',
        'notify_on_status_change',
        'notify_on_assignment',
        'apply_feedback_moderation',
        'security_scan_table_report',
        'get_cron_health',
        'get_cron_runs_timeline',
        'get_channel_tokens',
        'get_stream_credentials',
        'get_transactions_masked',
        'get_customer_masked',
        'get_safe_channels',
        'get_business_health_score',
        'compute_capital_offer',
        'get_seo_audit_findings',
        'get_seo_audit_summary',
        'get_capital_audit',
        'wallet_credit',
        'wallet_debit',
        'log_security_scan_trigger',
        'log_security_finding_status_change'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', fn.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
  END LOOP;
END;
$$;
