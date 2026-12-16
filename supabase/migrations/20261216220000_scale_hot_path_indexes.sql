-- Hot-path indexes for scale.
-- The M-Pesa callback looks up transactions by external_reference on every
-- payment; without an index that is a full table scan. The rest support the
-- main list screens (Inbox, Till, Marketing, Inventory, Customers).

create unique index if not exists idx_transactions_external_reference
  on public.transactions(external_reference)
  where external_reference is not null;

create index if not exists idx_transactions_business_created
  on public.transactions(business_id, created_at desc);

create index if not exists idx_conversations_business_last_message
  on public.conversations(business_id, last_message_at desc);

create index if not exists idx_products_business_name
  on public.products(business_id, name);

create index if not exists idx_scheduled_posts_business_scheduled
  on public.scheduled_posts(business_id, scheduled_for);

create index if not exists idx_scheduled_posts_business_status_scheduled
  on public.scheduled_posts(business_id, status, scheduled_for);

create index if not exists idx_ai_content_business_created
  on public.ai_content(business_id, created_at desc);

create index if not exists idx_business_members_user_active
  on public.business_members(user_id, is_active);
