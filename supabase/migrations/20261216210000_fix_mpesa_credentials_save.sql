-- Fix saving M-Pesa credentials from the edge function.
--
-- The edge function verifies the caller is an admin, then calls this RPC with
-- the service-role key. Under service_role, auth.uid() is null, so the old
-- admin check always failed. The writer now takes the verified admin id,
-- re-checks that it belongs to an admin, and records an audit row.

drop function if exists public.admin_save_mpesa_credentials(text, text, text, text, text, text, text);

create or replace function public.admin_save_mpesa_credentials(
  p_consumer_key text,
  p_consumer_secret text,
  p_passkey text,
  p_shortcode text,
  p_mode text default 'live',
  p_transaction_type text default 'paybill',
  p_till_number text default null,
  p_updated_by uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_uid uuid := p_updated_by;
  v_row public.mpesa_credentials;
  v_ck uuid;
  v_cs uuid;
  v_pk uuid;
begin
  if v_uid is null or not exists (
    select 1 from public.user_roles where user_id = v_uid and role::text = 'admin'
  ) then
    raise exception 'admin only' using errcode = '42501';
  end if;

  if p_shortcode is null or p_shortcode !~ '^[0-9]{5,7}$' then
    raise exception 'invalid shortcode' using errcode = '22023';
  end if;
  if p_mode not in ('live', 'test') then
    raise exception 'invalid mode' using errcode = '22023';
  end if;
  if p_transaction_type not in ('paybill', 'till') then
    raise exception 'invalid transaction type' using errcode = '22023';
  end if;
  if length(coalesce(p_consumer_key, '')) < 10
     or length(coalesce(p_consumer_secret, '')) < 10
     or length(coalesce(p_passkey, '')) < 20 then
    raise exception 'invalid credentials' using errcode = '22023';
  end if;

  select * into v_row from public.mpesa_credentials where id = 'default';

  if v_row.consumer_key_secret_id is not null then
    perform vault.update_secret(v_row.consumer_key_secret_id, p_consumer_key);
    v_ck := v_row.consumer_key_secret_id;
  else
    v_ck := vault.create_secret(p_consumer_key, 'mpesa_consumer_key', 'Daraja consumer key');
  end if;

  if v_row.consumer_secret_secret_id is not null then
    perform vault.update_secret(v_row.consumer_secret_secret_id, p_consumer_secret);
    v_cs := v_row.consumer_secret_secret_id;
  else
    v_cs := vault.create_secret(p_consumer_secret, 'mpesa_consumer_secret', 'Daraja consumer secret');
  end if;

  if v_row.passkey_secret_id is not null then
    perform vault.update_secret(v_row.passkey_secret_id, p_passkey);
    v_pk := v_row.passkey_secret_id;
  else
    v_pk := vault.create_secret(p_passkey, 'mpesa_passkey', 'Daraja passkey');
  end if;

  insert into public.mpesa_credentials (
    id, consumer_key_secret_id, consumer_secret_secret_id, passkey_secret_id,
    shortcode, mode, transaction_type, till_number, updated_by, updated_at
  ) values (
    'default', v_ck, v_cs, v_pk,
    p_shortcode, p_mode, p_transaction_type, nullif(p_till_number, ''), v_uid, now()
  )
  on conflict (id) do update set
    consumer_key_secret_id = excluded.consumer_key_secret_id,
    consumer_secret_secret_id = excluded.consumer_secret_secret_id,
    passkey_secret_id = excluded.passkey_secret_id,
    shortcode = excluded.shortcode,
    mode = excluded.mode,
    transaction_type = excluded.transaction_type,
    till_number = excluded.till_number,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at;

  insert into public.audit_logs (
    user_id, business_id, action, entity_type, entity_id, metadata, ip_address
  ) values (
    v_uid,
    (select id from public.businesses where owner_id = v_uid limit 1),
    'mpesa.credentials_saved',
    'mpesa_credentials',
    null,
    jsonb_build_object(
      'mode', p_mode,
      'transaction_type', p_transaction_type,
      'shortcode_last3', right(p_shortcode, 3)
    ),
    inet_client_addr()
  );

  return jsonb_build_object(
    'saved', true,
    'mode', p_mode,
    'transaction_type', p_transaction_type,
    'shortcode_last3', right(p_shortcode, 3),
    'updated_at', now()
  );
end;
$$;

revoke all on function public.admin_save_mpesa_credentials(text, text, text, text, text, text, text, uuid) from anon, authenticated, public;
grant execute on function public.admin_save_mpesa_credentials(text, text, text, text, text, text, text, uuid) to service_role;
