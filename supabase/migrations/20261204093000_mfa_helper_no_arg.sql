-- Follow-up to 20261204090000_security_hardening_round5.
--
-- The round-5 MFA helper took a user id and was executable only by signed-in
-- roles. Because a row-level-security policy calls it for every reader, an
-- anonymous request hit "permission denied for function has_pending_mfa"
-- instead of being denied cleanly. The helper now reads auth.uid() itself and is
-- safe for anonymous callers (it returns false when nobody is signed in).

DROP POLICY IF EXISTS "Business owners can view their businesses" ON public.businesses;
DROP FUNCTION IF EXISTS public.has_pending_mfa(uuid);

CREATE OR REPLACE FUNCTION public.has_pending_mfa()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM auth.mfa_factors f
        WHERE f.user_id = auth.uid() AND f.status = 'verified'
     );
$function$;

REVOKE ALL ON FUNCTION public.has_pending_mfa() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_pending_mfa() TO anon, authenticated, service_role;

CREATE POLICY "Business owners can view their businesses"
  ON public.businesses FOR SELECT
  USING (
    auth.uid() IS NOT NULL
    AND (owner_id = auth.uid() OR is_business_member(auth.uid(), id) OR is_admin(auth.uid()))
    AND (NOT public.has_pending_mfa() OR (auth.jwt() ->> 'aal') = 'aal2')
  );

-- Trigger guard functions should never be callable as ordinary RPCs.
REVOKE ALL ON FUNCTION public.guard_contract_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_profile_privileged_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_business_verified_badge() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_transaction_financial_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_wallet_financial_columns() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_wallet_insert() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_wins_vault() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_application_status() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_wellness_entry() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guard_contract_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_profile_privileged_columns() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_business_verified_badge() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_transaction_financial_columns() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_wallet_financial_columns() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_wallet_insert() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_wins_vault() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_application_status() TO service_role;
GRANT EXECUTE ON FUNCTION public.guard_wellness_entry() TO service_role;
