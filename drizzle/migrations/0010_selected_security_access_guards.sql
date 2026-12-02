REVOKE ALL ON FUNCTION public.check_sla_breaches() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_sla_breaches() TO service_role;

CREATE OR REPLACE FUNCTION public.get_effective_sla_targets(p_business_id uuid, p_priority public.priority_level, p_channel_type public.channel_type)
RETURNS TABLE(policy_id uuid, first_response_target integer, resolution_target integer, warning_threshold integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_policy RECORD; v_fr_target INTEGER; v_res_target INTEGER;
BEGIN
  IF NOT (COALESCE(auth.role() = 'service_role', false) OR
     (auth.uid() IS NULL AND session_user IN ('postgres', 'supabase_admin'))) THEN
    IF auth.uid() IS NULL OR NOT public.is_business_member(auth.uid(), p_business_id) THEN
      RAISE EXCEPTION 'Business access denied' USING ERRCODE = '42501';
    END IF;
  END IF;
  SELECT * INTO v_policy FROM public.sla_policies
    WHERE business_id = p_business_id AND is_active = true ORDER BY is_default DESC LIMIT 1;
  IF v_policy IS NULL THEN RETURN; END IF;
  v_fr_target := v_policy.first_response_target;
  v_res_target := v_policy.resolution_target;
  IF v_policy.priority_overrides ? p_priority::text THEN
    v_fr_target := COALESCE((v_policy.priority_overrides -> p_priority::text ->> 'first_response_target')::INTEGER, v_fr_target);
    v_res_target := COALESCE((v_policy.priority_overrides -> p_priority::text ->> 'resolution_target')::INTEGER, v_res_target);
  END IF;
  IF v_policy.channel_overrides ? p_channel_type::text THEN
    v_fr_target := COALESCE((v_policy.channel_overrides -> p_channel_type::text ->> 'first_response_target')::INTEGER, v_fr_target);
    v_res_target := COALESCE((v_policy.channel_overrides -> p_channel_type::text ->> 'resolution_target')::INTEGER, v_res_target);
  END IF;
  RETURN QUERY SELECT v_policy.id, v_fr_target, v_res_target, v_policy.warning_threshold;
END;
$$;
REVOKE ALL ON FUNCTION public.get_effective_sla_targets(uuid,public.priority_level,public.channel_type) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_effective_sla_targets(uuid,public.priority_level,public.channel_type) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.guard_bundle_suggestion_fields()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(), '') IN ('authenticated','anon') AND
     (to_jsonb(NEW) - 'is_dismissed') IS DISTINCT FROM (to_jsonb(OLD) - 'is_dismissed') THEN
    RAISE EXCEPTION 'Only suggestion dismissal can be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_bundle_suggestion_fields BEFORE UPDATE ON public.bundle_suggestions
FOR EACH ROW EXECUTE FUNCTION public.guard_bundle_suggestion_fields();

CREATE OR REPLACE FUNCTION public.has_verified_invitation_email(p_email text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM auth.users u
    WHERE u.id = auth.uid() AND u.email_confirmed_at IS NOT NULL
      AND lower(u.email) = lower(p_email)
      AND EXISTS (SELECT 1 FROM auth.identities i WHERE i.user_id = u.id
        AND lower(i.identity_data ->> 'email') = lower(u.email)
        AND (i.provider = 'email' OR i.identity_data ->> 'email_verified' = 'true'))
  );
$$;
REVOKE ALL ON FUNCTION public.has_verified_invitation_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_verified_invitation_email(text) TO authenticated, service_role;
DROP POLICY "Anyone can view their own invitations by email" ON public.team_invitations;
CREATE POLICY "Verified recipients can view their invitations" ON public.team_invitations
FOR SELECT TO authenticated USING (public.has_verified_invitation_email(email));

CREATE OR REPLACE FUNCTION public.guard_job_application_initial_status()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF COALESCE(auth.role(), '') IN ('authenticated','anon') AND NEW.status IS DISTINCT FROM 'pending'::public.application_status THEN
    RAISE EXCEPTION 'New applications must start pending' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER guard_job_application_initial_status BEFORE INSERT ON public.job_applications
FOR EACH ROW EXECUTE FUNCTION public.guard_job_application_initial_status();