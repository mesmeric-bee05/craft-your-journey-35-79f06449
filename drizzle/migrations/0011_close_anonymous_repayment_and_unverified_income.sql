DO $migration$
DECLARE f record; definition text;
BEGIN
 FOR f IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='record_capital_repayment'
 LOOP
  definition := pg_get_functiondef(f.oid);
  IF position('IF auth.uid() IS NOT NULL AND NOT public.is_admin(auth.uid()) THEN' in definition) = 0 THEN RAISE EXCEPTION 'Unexpected repayment authorization, review required'; END IF;
  definition := replace(definition, 'IF auth.uid() IS NOT NULL AND NOT public.is_admin(auth.uid()) THEN', 'IF NOT (coalesce(auth.role(), '''') = ''service_role'' OR (auth.uid() IS NOT NULL AND public.is_admin(auth.uid()))) THEN');
  EXECUTE definition;
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', f.oid::regprocedure);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.oid::regprocedure);
 END LOOP;
END $migration$;
CREATE OR REPLACE FUNCTION public.guard_transaction_payment_provenance() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF coalesce(auth.role(),'') = 'service_role' OR (auth.uid() IS NULL AND coalesce(current_setting('role',true),'') IN ('postgres','supabase_admin','none')) THEN RETURN NEW; END IF;
 IF TG_OP = 'INSERT' THEN
  IF NEW.payment_method = 'mpesa' AND NEW.status = 'completed' THEN
   RAISE EXCEPTION 'Only verified payment processing can record completed M-Pesa transactions' USING ERRCODE='42501';
  END IF;
 ELSE
  IF NEW.payment_method IS DISTINCT FROM OLD.payment_method OR NEW.type IS DISTINCT FROM OLD.type THEN
   RAISE EXCEPTION 'Transaction payment classification is server-controlled' USING ERRCODE='42501';
  END IF;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_transaction_payment_provenance() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER guard_transaction_payment_provenance BEFORE INSERT OR UPDATE ON public.transactions FOR EACH ROW EXECUTE FUNCTION public.guard_transaction_payment_provenance();
CREATE OR REPLACE FUNCTION public.admin_set_business_verified(_business_id uuid, _verified boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 IF auth.uid() IS NULL OR NOT public.is_admin(auth.uid()) THEN RAISE EXCEPTION 'Only admins can change the verified badge' USING ERRCODE='42501'; END IF;
 IF _verified IS NULL THEN RAISE EXCEPTION 'Verified badge value is required' USING ERRCODE='22023'; END IF;
 UPDATE public.businesses SET is_verified=_verified, updated_at=now() WHERE id=_business_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Business not found' USING ERRCODE='P0002'; END IF;
END $$;
REVOKE ALL ON FUNCTION public.admin_set_business_verified(uuid,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_business_verified(uuid,boolean) TO authenticated, service_role;