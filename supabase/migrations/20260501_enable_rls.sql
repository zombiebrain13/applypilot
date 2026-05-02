-- ApplyPilot RLS migration.
-- Paste this whole file into Supabase SQL Editor and run it once.

create extension if not exists "pgcrypto";

create table if not exists public.users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  full_name text,
  application_credits integer not null default 0 check (application_credits >= 0),
  free_credits_granted boolean not null default false,
  free_credits_used integer not null default 0 check (free_credits_used >= 0),
  paid_credits integer not null default 0 check (paid_credits >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  portfolio_url text not null,
  summary text not null,
  skills text[] not null default '{}',
  tools text[] not null default '{}',
  experience_type text not null,
  portfolio_category text not null,
  target_roles text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_wallets (
  user_id uuid primary key references public.users(id) on delete cascade,
  free_credits_granted boolean not null default false,
  free_credits_used integer not null default 0 check (free_credits_used >= 0),
  paid_credits integer not null default 0 check (paid_credits >= 0),
  total_credits integer not null default 0 check (total_credits >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  type text not null check (type in ('free_grant', 'application_used', 'purchase_20', 'purchase_50', 'refund')),
  amount integer not null,
  reason text not null default '',
  idempotency_key text,
  created_at timestamptz not null default now()
);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  company text not null,
  role text not null,
  job_link text,
  description text not null default '',
  score integer not null default 0 check (score >= 0 and score <= 100),
  readiness text not null default '',
  short_pitch text not null default '',
  cover_letter text not null default '',
  application_answer text not null default '',
  strengths text[] not null default '{}',
  gaps text[] not null default '{}',
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  job_id uuid references public.jobs(id) on delete set null,
  company text not null,
  role text not null,
  job_link text,
  score integer not null check (score >= 0 and score <= 100),
  status text not null default 'ready_to_apply' check (status in ('auto_apply_ready', 'manual_review_required', 'application_ready', 'ready_to_apply', 'applying', 'submitted', 'failed', 'manual_submit_required', 'matched', 'drafted', 'needs_review', 'approved', 'rejected', 'saved')),
  applied_at timestamptz not null default now()
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  plan_name text not null,
  amount integer not null check (amount >= 0),
  credits_added integer not null check (credits_added >= 0),
  gateway_order_id text unique,
  gateway_payment_id text unique,
  status text not null default 'created' check (status in ('created', 'captured', 'failed', 'refunded')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.payments
  add column if not exists gateway_order_id text,
  add column if not exists gateway_payment_id text,
  add column if not exists updated_at timestamptz not null default now();

alter table public.credit_transactions
  add column if not exists idempotency_key text;

create unique index if not exists payments_gateway_order_id_unique
on public.payments (gateway_order_id)
where gateway_order_id is not null;

create unique index if not exists payments_gateway_payment_id_unique
on public.payments (gateway_payment_id)
where gateway_payment_id is not null;

create unique index if not exists credit_transactions_user_idempotency_key_unique
on public.credit_transactions (user_id, idempotency_key)
where idempotency_key is not null;

create unique index if not exists applications_user_job_link_unique
on public.applications (user_id, job_link)
where job_link is not null;

insert into public.credit_wallets (
  user_id,
  free_credits_granted,
  free_credits_used,
  paid_credits,
  total_credits,
  created_at
)
select
  id,
  coalesce(free_credits_granted, false),
  coalesce(free_credits_used, 0),
  coalesce(paid_credits, 0),
  coalesce(application_credits, 0),
  created_at
from public.users
on conflict (user_id) do update
set
  free_credits_granted = excluded.free_credits_granted,
  free_credits_used = excluded.free_credits_used,
  paid_credits = excluded.paid_credits,
  total_credits = excluded.total_credits,
  updated_at = now();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists credit_wallets_set_updated_at on public.credit_wallets;
create trigger credit_wallets_set_updated_at
before update on public.credit_wallets
for each row execute function public.set_updated_at();

drop trigger if exists payments_set_updated_at on public.payments;
create trigger payments_set_updated_at
before update on public.payments
for each row execute function public.set_updated_at();

alter table public.profiles enable row level security;
alter table public.jobs enable row level security;
alter table public.credit_wallets enable row level security;
alter table public.credit_transactions enable row level security;
alter table public.applications enable row level security;
alter table public.payments enable row level security;

alter table public.profiles force row level security;
alter table public.jobs force row level security;
alter table public.credit_wallets force row level security;
alter table public.credit_transactions force row level security;
alter table public.applications force row level security;
alter table public.payments force row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
on public.profiles
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
on public.profiles
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
on public.profiles
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "jobs_select_own" on public.jobs;
create policy "jobs_select_own"
on public.jobs
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "jobs_insert_own" on public.jobs;
create policy "jobs_insert_own"
on public.jobs
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "jobs_update_own" on public.jobs;
create policy "jobs_update_own"
on public.jobs
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "credit_wallets_select_own" on public.credit_wallets;
create policy "credit_wallets_select_own"
on public.credit_wallets
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "credit_transactions_select_own" on public.credit_transactions;
create policy "credit_transactions_select_own"
on public.credit_transactions
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "applications_select_own" on public.applications;
create policy "applications_select_own"
on public.applications
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "applications_insert_own" on public.applications;
create policy "applications_insert_own"
on public.applications
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "applications_update_own" on public.applications;
create policy "applications_update_own"
on public.applications
for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "applications_delete_own" on public.applications;
-- No DELETE policy: client-side deletion is intentionally blocked for now.

drop policy if exists "payments_select_own" on public.payments;
create policy "payments_select_own"
on public.payments
for select
to authenticated
using (auth.uid() = user_id);

create or replace function public.grant_initial_free_credit(target_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  next_total integer;
  already_granted boolean;
begin
  insert into public.credit_wallets (user_id)
  values (target_user_id)
  on conflict (user_id) do nothing;

  select free_credits_granted, total_credits
  into already_granted, next_total
  from public.credit_wallets
  where user_id = target_user_id
  for update;

  if coalesce(already_granted, false) = false then
    update public.credit_wallets
    set
      free_credits_granted = true,
      total_credits = total_credits + 1
    where user_id = target_user_id
    returning total_credits into next_total;

    insert into public.credit_transactions (user_id, type, amount, reason, idempotency_key)
    values (
      target_user_id,
      'free_grant',
      1,
      'First signed-in user free application credit',
      'free_grant:' || target_user_id::text
    )
    on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing;

    update public.users
    set
      free_credits_granted = true,
      application_credits = next_total
    where id = target_user_id;

    return next_total;
  end if;

  select total_credits into next_total
  from public.credit_wallets
  where user_id = target_user_id;

  return coalesce(next_total, 0);
end;
$$;

revoke all on function public.grant_initial_free_credit(uuid) from public, anon, authenticated;
grant execute on function public.grant_initial_free_credit(uuid) to service_role;

create or replace function public.grant_free_credit_once(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.grant_initial_free_credit(p_user_id);
end;
$$;

revoke all on function public.grant_free_credit_once(uuid) from public, anon, authenticated;
grant execute on function public.grant_free_credit_once(uuid) to service_role;

drop function if exists public.add_paid_application_credits(uuid, integer, text, text);
drop function if exists public.add_paid_application_credits(uuid, integer, text, text, text);

create or replace function public.add_paid_application_credits(
  target_user_id uuid,
  credits_to_add integer,
  transaction_type text,
  transaction_reason text,
  transaction_idempotency_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  next_total integer;
  next_paid integer;
begin
  if credits_to_add <= 0 then
    raise exception 'credits_to_add must be positive';
  end if;

  if transaction_idempotency_key is not null and exists (
    select 1
    from public.credit_transactions
    where user_id = target_user_id
      and idempotency_key = transaction_idempotency_key
  ) then
    return false;
  end if;

  insert into public.credit_wallets (user_id)
  values (target_user_id)
  on conflict (user_id) do nothing;

  perform 1
  from public.credit_wallets
  where user_id = target_user_id
  for update;

  if transaction_idempotency_key is not null and exists (
    select 1
    from public.credit_transactions
    where user_id = target_user_id
      and idempotency_key = transaction_idempotency_key
  ) then
    return false;
  end if;

  update public.credit_wallets
  set
    total_credits = total_credits + credits_to_add,
    paid_credits = paid_credits + credits_to_add
  where user_id = target_user_id
  returning total_credits, paid_credits into next_total, next_paid;

  update public.users
  set
    application_credits = next_total,
    paid_credits = next_paid
  where id = target_user_id;

  insert into public.credit_transactions (user_id, type, amount, reason, idempotency_key)
  values (target_user_id, transaction_type, credits_to_add, transaction_reason, transaction_idempotency_key)
  on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing;

  return true;
end;
$$;

create or replace function public.add_paid_application_credits(
  target_user_id uuid,
  credits_to_add integer,
  transaction_type text,
  transaction_reason text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.add_paid_application_credits(
    target_user_id,
    credits_to_add,
    transaction_type,
    transaction_reason,
    null
  );
end;
$$;

revoke all on function public.add_paid_application_credits(uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.add_paid_application_credits(uuid, integer, text, text, text) to service_role;
revoke all on function public.add_paid_application_credits(uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.add_paid_application_credits(uuid, integer, text, text) to service_role;

create or replace function public.add_paid_credits_once(
  p_user_id uuid,
  p_payment_id text,
  p_credits integer,
  p_idempotency_key text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.add_paid_application_credits(
    p_user_id,
    p_credits,
    case when p_credits >= 50 then 'purchase_50' else 'purchase_20' end,
    'Verified Razorpay payment ' || coalesce(p_payment_id, ''),
    p_idempotency_key
  );
end;
$$;

revoke all on function public.add_paid_credits_once(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.add_paid_credits_once(uuid, text, integer, text) to service_role;

drop function if exists public.consume_application_credit(uuid, integer, text);
drop function if exists public.consume_application_credit(uuid, integer, text, text);

create or replace function public.consume_application_credit(
  target_user_id uuid,
  credits_to_use integer,
  transaction_reason text,
  transaction_idempotency_key text
)
returns table (
  success boolean,
  total_credits integer,
  free_used integer,
  paid_remaining integer,
  idempotent boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  current_free_used integer;
  current_total integer;
  current_paid integer;
  free_remaining integer;
  paid_to_use integer;
begin
  if credits_to_use <= 0 then
    raise exception 'credits_to_use must be positive';
  end if;

  insert into public.credit_wallets (user_id)
  values (target_user_id)
  on conflict (user_id) do nothing;

  select
    public.credit_wallets.free_credits_used,
    public.credit_wallets.total_credits,
    public.credit_wallets.paid_credits
  into current_free_used, current_total, current_paid
  from public.credit_wallets
  where user_id = target_user_id
  for update;

  if transaction_idempotency_key is not null and exists (
    select 1
    from public.credit_transactions
    where user_id = target_user_id
      and idempotency_key = transaction_idempotency_key
  ) then
    return query
      select true, coalesce(current_total, 0), coalesce(current_free_used, 0), coalesce(current_paid, 0), true;
    return;
  end if;

  update public.credit_wallets
  set total_credits = total_credits - credits_to_use
  where user_id = target_user_id
    and total_credits >= credits_to_use
  returning public.credit_wallets.total_credits into total_credits;

  if total_credits is null then
    return query
      select false, coalesce(current_total, 0), coalesce(current_free_used, 0), coalesce(current_paid, 0), false;
    return;
  end if;

  free_remaining := greatest(0, 1 - coalesce(current_free_used, 0));
  paid_to_use := greatest(0, credits_to_use - free_remaining);

  update public.credit_wallets
  set
    free_credits_used = least(1, public.credit_wallets.free_credits_used + least(credits_to_use, free_remaining)),
    paid_credits = greatest(0, public.credit_wallets.paid_credits - paid_to_use)
  where user_id = target_user_id
  returning public.credit_wallets.free_credits_used, public.credit_wallets.paid_credits
  into free_used, paid_remaining;

  update public.users
  set
    application_credits = total_credits,
    free_credits_used = free_used,
    paid_credits = paid_remaining
  where id = target_user_id;

  insert into public.credit_transactions (user_id, type, amount, reason, idempotency_key)
  values (target_user_id, 'application_used', credits_to_use * -1, transaction_reason, transaction_idempotency_key)
  on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing;

  return query select true, total_credits, free_used, paid_remaining, false;
end;
$$;

create or replace function public.consume_application_credit(
  target_user_id uuid,
  credits_to_use integer,
  transaction_reason text
)
returns table (
  success boolean,
  total_credits integer,
  free_used integer,
  paid_remaining integer,
  idempotent boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
    select *
    from public.consume_application_credit(
      target_user_id,
      credits_to_use,
      transaction_reason,
      null
    );
end;
$$;

revoke all on function public.consume_application_credit(uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.consume_application_credit(uuid, integer, text, text) to service_role;
revoke all on function public.consume_application_credit(uuid, integer, text) from public, anon, authenticated;
grant execute on function public.consume_application_credit(uuid, integer, text) to service_role;
