-- Security hardening: apply the step-up (second factor) check to the business
-- data tables, not only to the `businesses` row.
--
-- Before this change a signed-in user whose account has a verified second factor
-- could read customers, conversations, messages, quick replies and the team list
-- at aal1. Reading the business row required aal2, but the data tables did not.
--
-- `has_pending_mfa()` returns true when the caller has a verified MFA factor, so
-- `mfa_step_up_ok()` allows users without MFA and users who completed the second
-- step, and blocks users who enrolled MFA but have not stepped up yet.

create or replace function public.mfa_step_up_ok()
returns boolean
language sql
stable
security definer
set search_path = public
as $mfa$
  select (not public.has_pending_mfa()) or ((auth.jwt() ->> 'aal') = 'aal2');
$mfa$;

revoke all on function public.mfa_step_up_ok() from public;
grant execute on function public.mfa_step_up_ok() to anon, authenticated, service_role;

-- customers
drop policy if exists "Business members can view customers" on public.customers;
create policy "Business members can view customers"
on public.customers
for select
using (
  (public.is_business_member(auth.uid(), business_id) or public.is_admin(auth.uid()))
  and public.mfa_step_up_ok()
);

-- conversations
drop policy if exists "Business members can view conversations" on public.conversations;
create policy "Business members can view conversations"
on public.conversations
for select
using (
  (public.is_business_member(auth.uid(), business_id) or public.is_admin(auth.uid()))
  and public.mfa_step_up_ok()
);

-- quick replies (readable by members, writable by the owner only)
drop policy if exists "Business members can view quick replies" on public.quick_replies;
create policy "Business members can view quick replies"
on public.quick_replies
for select
using (
  (public.is_business_member(auth.uid(), business_id) or public.is_admin(auth.uid()))
  and public.mfa_step_up_ok()
);

drop policy if exists "Business owners can manage quick replies" on public.quick_replies;
create policy "Business owners can manage quick replies"
on public.quick_replies
for all
using (
  (exists (
    select 1 from public.businesses b
    where b.id = quick_replies.business_id and b.owner_id = auth.uid()
  ) or public.is_admin(auth.uid()))
  and public.mfa_step_up_ok()
)
with check (
  (exists (
    select 1 from public.businesses b
    where b.id = quick_replies.business_id and b.owner_id = auth.uid()
  ) or public.is_admin(auth.uid()))
  and public.mfa_step_up_ok()
);

-- messages
drop policy if exists "Business members can view messages" on public.messages;
create policy "Business members can view messages"
on public.messages
for select
using (
  exists (
    select 1 from public.conversations c
    where c.id = messages.conversation_id
      and (public.is_business_member(auth.uid(), c.business_id) or public.is_admin(auth.uid()))
  )
  and public.mfa_step_up_ok()
);

-- team list
drop policy if exists "Business members can view team" on public.business_members;
create policy "Business members can view team"
on public.business_members
for select
to authenticated
using (
  (public.is_business_member(auth.uid(), business_id) or public.is_admin(auth.uid()))
  and public.mfa_step_up_ok()
);
