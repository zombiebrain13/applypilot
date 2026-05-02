-- ApplyPilot production credit wallet setup
-- Paste this entire file into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- It is safe to rerun: tables use IF NOT EXISTS and credit RPCs are idempotent.

create extension if not exists "pgcrypto";

create table if not exists public.users (
  id uuid primary key,
  email text unique not null,
  full_name text,
  application_credits integer not null default 0 check (application_credits >= 0),
  free_credits_granted boolean not null default false,
  free_credits_used integer not null default 0 check (free_credits_used >= 0),
  paid_credits integer not null default 0 check (paid_credits >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.users(id) on delete cascade,
  portfolio_url text not null default '',
  summary text not null default '',
  skills text[] not null default '{}',
  tools text[] not null default '{}',
  experience_type text not null default '',
  portfolio_category text not null default '',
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
  location text,
  source text,
  job_link text,
  description text not null default '',
  score integer not null default 0 check (score >= 0 and score <= 100),
  readiness text not null default 'manual_review_required',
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
  location text,
  source text,
  job_link text,
  score integer not null default 0 check (score >= 0 and score <= 100),
  application_mode text,
  application_kit jsonb not null default '{}'::jsonb,
  fit_reason text not null default '',
  gaps text[] not null default '{}',
  status text not null default 'ready_to_apply' check (
    status in (
      'auto_apply_ready',
      'manual_review_required',
      'application_ready',
      'ready_to_apply',
      'applying',
      'submitted',
      'failed',
      'manual_submit_required',
      'matched',
      'drafted',
      'needs_review',
      'approved',
      'rejected',
      'saved'
    )
  ),
  applied_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.applications drop constraint if exists applications_status_check;
alter table public.applications
  add constraint applications_status_check check (
    status in (
      'auto_apply_ready',
      'kit_copied',
      'approved',
      'manual_review_required',
      'application_ready',
      'ready_to_apply',
      'applying',
      'filling_form',
      'awaiting_user_review',
      'submitted',
      'failed',
      'unsupported',
      'manual_submit_required',
      'matched',
      'drafted',
      'needs_review',
      'rejected',
      'saved'
    )
  );

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  plan_name text not null,
  amount integer not null check (amount >= 0),
  credits_added integer not null check (credits_added >= 0),
  gateway_order_id text,
  gateway_payment_id text,
  status text not null default 'created',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists credit_transactions_user_idempotency_key_unique
on public.credit_transactions (user_id, idempotency_key)
where idempotency_key is not null;

create unique index if not exists applications_user_job_link_unique
on public.applications (user_id, job_link)
where job_link is not null;

create unique index if not exists jobs_user_job_link_unique
on public.jobs (user_id, job_link)
where job_link is not null;

create unique index if not exists payments_gateway_order_id_unique
on public.payments (gateway_order_id)
where gateway_order_id is not null;

create unique index if not exists payments_gateway_payment_id_unique
on public.payments (gateway_payment_id)
where gateway_payment_id is not null;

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

drop trigger if exists users_set_updated_at on public.users;
create trigger users_set_updated_at
before update on public.users
for each row execute function public.set_updated_at();

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

drop trigger if exists credit_wallets_set_updated_at on public.credit_wallets;
create trigger credit_wallets_set_updated_at
before update on public.credit_wallets
for each row execute function public.set_updated_at();

drop trigger if exists payments_set_updated_at on public.payments;
create trigger payments_set_updated_at
before update on public.payments
for each row execute function public.set_updated_at();

alter table public.jobs
  add column if not exists location text,
  add column if not exists source text;

alter table public.applications
  add column if not exists location text,
  add column if not exists source text,
  add column if not exists application_mode text,
  add column if not exists application_kit jsonb not null default '{}'::jsonb,
  add column if not exists fit_reason text not null default '',
  add column if not exists gaps text[] not null default '{}',
  add column if not exists updated_at timestamptz not null default now();

drop trigger if exists applications_set_updated_at on public.applications;
create trigger applications_set_updated_at
before update on public.applications
for each row execute function public.set_updated_at();

alter table public.users enable row level security;
alter table public.profiles enable row level security;
alter table public.credit_wallets enable row level security;
alter table public.credit_transactions enable row level security;
alter table public.jobs enable row level security;
alter table public.applications enable row level security;
alter table public.payments enable row level security;

drop policy if exists "Users can read own user row" on public.users;
create policy "Users can read own user row"
on public.users for select
to authenticated
using (auth.uid() = id);

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
on public.profiles for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can read own wallet" on public.credit_wallets;
create policy "Users can read own wallet"
on public.credit_wallets for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can read own credit transactions" on public.credit_transactions;
create policy "Users can read own credit transactions"
on public.credit_transactions for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can read own jobs" on public.jobs;
create policy "Users can read own jobs"
on public.jobs for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can insert own jobs" on public.jobs;
create policy "Users can insert own jobs"
on public.jobs for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update own jobs" on public.jobs;
create policy "Users can update own jobs"
on public.jobs for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can read own applications" on public.applications;
create policy "Users can read own applications"
on public.applications for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Users can insert own applications" on public.applications;
create policy "Users can insert own applications"
on public.applications for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Users can update own applications" on public.applications;
create policy "Users can update own applications"
on public.applications for update
to authenticated
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

drop policy if exists "Users can delete own applications" on public.applications;

drop policy if exists "Users can read own payments" on public.payments;
create policy "Users can read own payments"
on public.payments for select
to authenticated
using (auth.uid() = user_id);

create or replace function public.grant_free_credit_once(p_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  next_total integer;
begin
  insert into public.users (id, email, full_name)
  values (p_user_id, 'user-' || p_user_id::text || '@applypilot.local', '')
  on conflict (id) do nothing;

  insert into public.profiles (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  insert into public.credit_wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  perform 1
  from public.credit_wallets
  where user_id = p_user_id
  for update;

  update public.credit_wallets
  set
    free_credits_granted = true,
    total_credits = case
      when free_credits_granted = false then total_credits + 1
      else total_credits
    end
  where user_id = p_user_id
  returning total_credits into next_total;

  insert into public.credit_transactions (user_id, type, amount, reason, idempotency_key)
  values (
    p_user_id,
    'free_grant',
    1,
    'First signed-in user free application credit',
    'free_grant:' || p_user_id::text
  )
  on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing;

  update public.users
  set
    free_credits_granted = true,
    application_credits = next_total
  where id = p_user_id;

  return coalesce(next_total, 0);
end;
$$;

create or replace function public.grant_initial_free_credit(target_user_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
begin
  return public.grant_free_credit_once(target_user_id);
end;
$$;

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
  next_total integer;
  next_free_used integer;
  next_paid_remaining integer;
  free_remaining integer;
  paid_to_use integer;
begin
  if credits_to_use <= 0 then
    raise exception 'credits_to_use must be positive';
  end if;

  perform public.grant_free_credit_once(target_user_id);

  select
    public.credit_wallets.free_credits_used,
    public.credit_wallets.total_credits,
    public.credit_wallets.paid_credits
  into current_free_used, current_total, current_paid
  from public.credit_wallets
  where user_id = target_user_id
  for update;

  if transaction_idempotency_key is not null and exists (
    select 1 from public.credit_transactions
    where user_id = target_user_id
      and idempotency_key = transaction_idempotency_key
  ) then
    return query select true, current_total, current_free_used, current_paid, true;
    return;
  end if;

  update public.credit_wallets
  set total_credits = public.credit_wallets.total_credits - credits_to_use
  where user_id = target_user_id
    and public.credit_wallets.total_credits >= credits_to_use
  returning public.credit_wallets.total_credits into next_total;

  if next_total is null then
    return query select false, coalesce(current_total, 0), coalesce(current_free_used, 0), coalesce(current_paid, 0), false;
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
  into next_free_used, next_paid_remaining;

  update public.users
  set
    application_credits = next_total,
    free_credits_used = next_free_used,
    paid_credits = next_paid_remaining
  where id = target_user_id;

  insert into public.credit_transactions (user_id, type, amount, reason, idempotency_key)
  values (
    target_user_id,
    'application_used',
    credits_to_use * -1,
    transaction_reason,
    transaction_idempotency_key
  )
  on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing;

  return query select true, next_total, next_free_used, next_paid_remaining, false;
end;
$$;

create or replace function public.consume_application_credit(
  p_user_id uuid,
  p_application_id uuid,
  p_idempotency_key text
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
      p_user_id,
      1,
      'Application kit generated for application ' || coalesce(p_application_id::text, 'unknown'),
      coalesce(p_idempotency_key, 'application:' || p_user_id::text || ':' || coalesce(p_application_id::text, 'unknown'))
    );
end;
$$;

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
declare
  next_total integer;
  next_paid integer;
  tx_type text;
begin
  if p_credits <= 0 then
    raise exception 'p_credits must be positive';
  end if;

  perform public.grant_free_credit_once(p_user_id);

  if p_idempotency_key is not null and exists (
    select 1 from public.credit_transactions
    where user_id = p_user_id
      and idempotency_key = p_idempotency_key
  ) then
    return false;
  end if;

  perform 1
  from public.credit_wallets
  where user_id = p_user_id
  for update;

  if p_idempotency_key is not null and exists (
    select 1 from public.credit_transactions
    where user_id = p_user_id
      and idempotency_key = p_idempotency_key
  ) then
    return false;
  end if;

  update public.credit_wallets
  set
    total_credits = total_credits + p_credits,
    paid_credits = paid_credits + p_credits
  where user_id = p_user_id
  returning total_credits, paid_credits into next_total, next_paid;

  update public.users
  set
    application_credits = next_total,
    paid_credits = next_paid
  where id = p_user_id;

  tx_type := case when p_credits >= 50 then 'purchase_50' else 'purchase_20' end;

  insert into public.credit_transactions (user_id, type, amount, reason, idempotency_key)
  values (
    p_user_id,
    tx_type,
    p_credits,
    'Verified payment ' || coalesce(p_payment_id, ''),
    p_idempotency_key
  )
  on conflict (user_id, idempotency_key) where idempotency_key is not null do nothing;

  return true;
end;
$$;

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
begin
  return public.add_paid_credits_once(
    target_user_id,
    transaction_reason,
    credits_to_add,
    transaction_idempotency_key
  );
end;
$$;

revoke all on function public.grant_free_credit_once(uuid) from public, anon, authenticated;
grant execute on function public.grant_free_credit_once(uuid) to service_role;

revoke all on function public.grant_initial_free_credit(uuid) from public, anon, authenticated;
grant execute on function public.grant_initial_free_credit(uuid) to service_role;

revoke all on function public.consume_application_credit(uuid, integer, text, text) from public, anon, authenticated;
grant execute on function public.consume_application_credit(uuid, integer, text, text) to service_role;

revoke all on function public.consume_application_credit(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.consume_application_credit(uuid, uuid, text) to service_role;

revoke all on function public.add_paid_credits_once(uuid, text, integer, text) from public, anon, authenticated;
grant execute on function public.add_paid_credits_once(uuid, text, integer, text) to service_role;

revoke all on function public.add_paid_application_credits(uuid, integer, text, text, text) from public, anon, authenticated;
grant execute on function public.add_paid_application_credits(uuid, integer, text, text, text) to service_role;

notify pgrst, 'reload schema';
