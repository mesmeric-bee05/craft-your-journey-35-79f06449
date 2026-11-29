-- M-Pesa (Daraja) credentials typed into the app by an admin.
--
-- Why this exists: the Daraja keys used to live only in project secrets, so the
-- in-app "Test my live keys" form could verify keys but never save them. Keys
-- are now stored encrypted in Supabase Vault (never in a readable column) and
-- the M-Pesa functions fall back to them when the project secrets are unset.
--
-- Security:
--   * the table has RLS on and no policies, and is revoked from anon/authenticated
--   * only service_role may execute the reader/writer functions
--   * the writer additionally re-checks that the caller is an admin
--   * secret values are never returned to the browser; only last-3 of the shortcode

create table if not exists public.mpesa_credentials (
  id text primary key default 'default',
  consumer_key_secret_id uuid,
  consumer_secret_secret_id uuid,
  passkey_secret_id uuid,
  shortcode text not null,
  mode text not null default 'live' check (mode in ('live', 'test')),
  transaction_type text not null default 'paybill' check (transaction_type in ('paybill', 'till')),
  till_number text,
  updated_by uuid,
  updated_at timestamptz not null default now()
);

alter table public.mpesa_credentials enable row level security;
revoke all on public.mpesa_credentials from anon, authenticated;
grant all on public.mpesa_credentials to service_role;

create or replace function public.admin_save_mpesa_credentials(
  p_consumer_key text,
  p_consumer_secret text,
  p_passkey text,
  p_shortcode text,
  p_mode text default 'live',
  p_transaction_type text default 'paybill',
  p_till_number text default null
) returns jsonb
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_uid uuid := auth.uid();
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

  perform public.log_security_event(
    'mpesa.credentials_saved',
    'mpesa_credentials',
    null,
    jsonb_build_object(
      'mode', p_mode,
      'transaction_type', p_transaction_type,
      'shortcode_last3', right(p_shortcode, 3)
    )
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

revoke all on function public.admin_save_mpesa_credentials(text, text, text, text, text, text, text) from anon, authenticated;
grant execute on function public.admin_save_mpesa_credentials(text, text, text, text, text, text, text) to service_role;

-- Reader used only by the edge functions (service role). Never callable by a
-- browser session, so decrypted values cannot leak to a client.
create or replace function public.get_mpesa_credentials()
returns jsonb
language sql
security definer
set search_path = public, vault
as $$
  select jsonb_build_object(
    'consumer_key', (select decrypted_secret from vault.decrypted_secrets where id = c.consumer_key_secret_id),
    'consumer_secret', (select decrypted_secret from vault.decrypted_secrets where id = c.consumer_secret_secret_id),
    'passkey', (select decrypted_secret from vault.decrypted_secrets where id = c.passkey_secret_id),
    'shortcode', c.shortcode,
    'mode', c.mode,
    'transaction_type', c.transaction_type,
    'till_number', c.till_number,
    'updated_at', c.updated_at
  )
  from public.mpesa_credentials c
  where c.id = 'default';
$$;

revoke all on function public.get_mpesa_credentials() from anon, authenticated, public;
grant execute on function public.get_mpesa_credentials() to service_role;
