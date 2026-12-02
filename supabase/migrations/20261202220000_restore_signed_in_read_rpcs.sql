-- ---------------------------------------------------------------------------
-- Restore EXECUTE on the read RPCs the signed-in app calls.
--
-- A previous hardening pass revoked these from PUBLIC without granting them to
-- `authenticated`, so the dashboard channel list, Capital Ops, SEO monitor and
-- System Health pages all received 403 from PostgREST. Every function below
-- checks the caller itself (is_admin / is_business_member / is_business_owner),
-- so EXECUTE for signed-in users is safe and anon stays revoked.
--
-- Deliberately NOT granted: wallet_credit, wallet_debit, get_mpesa_credentials,
-- get_channel_tokens, get_stream_credentials, get_customer_masked,
-- get_transactions_masked, apply_payment_webhook and every trigger function.
-- Those are service_role only.
-- ---------------------------------------------------------------------------

grant execute on function public.get_safe_channels(uuid) to authenticated;
grant execute on function public.compute_capital_offer(uuid) to authenticated;
grant execute on function public.get_capital_audit(uuid) to authenticated;
grant execute on function public.get_cron_health() to authenticated;
grant execute on function public.get_cron_runs_timeline(
  integer, integer, text, text, timestamp with time zone, text
) to authenticated;
grant execute on function public.get_seo_audit_findings(uuid) to authenticated;
grant execute on function public.get_seo_audit_summary(integer) to authenticated;
grant execute on function public.rotate_capital_partner_secret(uuid) to authenticated;
grant execute on function public.log_security_scan_trigger(text, text) to authenticated;
