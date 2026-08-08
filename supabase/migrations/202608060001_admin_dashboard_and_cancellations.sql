create table if not exists public.admin_users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

create or replace function public.is_admin_for_user(target_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users
    where id = target_user_id
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin_for_user(auth.uid());
$$;

grant execute on function public.is_admin_for_user(uuid) to authenticated;
grant execute on function public.is_admin() to authenticated;

drop policy if exists "Users can view their own admin status" on public.admin_users;
create policy "Users can view their own admin status"
on public.admin_users
for select
to authenticated
using (auth.uid() = id);

drop policy if exists "Admins can view admin users" on public.admin_users;
create policy "Admins can view admin users"
on public.admin_users
for select
to authenticated
using (public.is_admin());

alter table public.customer_profiles
  add column if not exists service_status text not null default 'lead',
  add column if not exists admin_notes text,
  add column if not exists latitude numeric(10, 7),
  add column if not exists longitude numeric(10, 7),
  add column if not exists geocoded_at timestamptz;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customer_profiles_service_status_check'
  ) then
    alter table public.customer_profiles
      add constraint customer_profiles_service_status_check
      check (
        service_status in (
          'lead',
          'active',
          'install_scheduled',
          'installed',
          'cancellation_requested',
          'service_ending',
          'ended',
          'paused',
          'issue'
        )
      );
  end if;
end;
$$;

create table if not exists public.cancellation_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text,
  preferred_end_date date,
  status text not null default 'pending',
  admin_notes text,
  resolved_by uuid references auth.users(id) on delete set null,
  resolved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cancellation_requests_status_check
    check (status in ('pending', 'reviewed', 'approved', 'denied', 'completed', 'cancelled'))
);

alter table public.cancellation_requests enable row level security;

drop trigger if exists set_cancellation_requests_updated_at on public.cancellation_requests;
create trigger set_cancellation_requests_updated_at
before update on public.cancellation_requests
for each row
execute function public.set_updated_at();

create or replace function public.mark_profile_cancellation_requested()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.customer_profiles
  set service_status = 'cancellation_requested'
  where id = new.user_id
    and service_status not in ('ended', 'service_ending');

  return new;
end;
$$;

drop trigger if exists mark_profile_cancellation_requested on public.cancellation_requests;
create trigger mark_profile_cancellation_requested
after insert on public.cancellation_requests
for each row
execute function public.mark_profile_cancellation_requested();

create or replace function public.set_cancellation_request_resolution()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status in ('approved', 'denied', 'completed', 'cancelled') then
    new.resolved_by = auth.uid();
    new.resolved_at = coalesce(new.resolved_at, now());
  else
    new.resolved_by = null;
    new.resolved_at = null;
  end if;

  return new;
end;
$$;

drop trigger if exists set_cancellation_request_resolution on public.cancellation_requests;
create trigger set_cancellation_request_resolution
before update on public.cancellation_requests
for each row
execute function public.set_cancellation_request_resolution();

create or replace function public.protect_customer_billing_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' and not public.is_admin_for_user(auth.uid()) then
    if tg_op = 'INSERT' then
      new.stripe_customer_id = null;
      new.stripe_subscription_id = null;
      new.subscription_status = null;
      new.current_period_end = null;
      new.service_status = 'lead';
      new.admin_notes = null;
      new.latitude = null;
      new.longitude = null;
      new.geocoded_at = null;
    else
      new.stripe_customer_id = old.stripe_customer_id;
      new.stripe_subscription_id = old.stripe_subscription_id;
      new.subscription_status = old.subscription_status;
      new.current_period_end = old.current_period_end;
      new.service_status = old.service_status;
      new.admin_notes = old.admin_notes;
      new.latitude = old.latitude;
      new.longitude = old.longitude;
      new.geocoded_at = old.geocoded_at;

      if old.stripe_subscription_id is not null then
        new.unit_quantity = old.unit_quantity;
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop policy if exists "Admins can view all profiles" on public.customer_profiles;
create policy "Admins can view all profiles"
on public.customer_profiles
for select
to authenticated
using (public.is_admin());

drop policy if exists "Admins can update all profiles" on public.customer_profiles;
create policy "Admins can update all profiles"
on public.customer_profiles
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Customers can view their own cancellation requests" on public.cancellation_requests;
create policy "Customers can view their own cancellation requests"
on public.cancellation_requests
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Customers can create their own cancellation requests" on public.cancellation_requests;
create policy "Customers can create their own cancellation requests"
on public.cancellation_requests
for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists "Admins can view all cancellation requests" on public.cancellation_requests;
create policy "Admins can view all cancellation requests"
on public.cancellation_requests
for select
to authenticated
using (public.is_admin());

drop policy if exists "Admins can update all cancellation requests" on public.cancellation_requests;
create policy "Admins can update all cancellation requests"
on public.cancellation_requests
for update
to authenticated
using (public.is_admin())
with check (public.is_admin());

drop policy if exists "Admins can view all identity documents" on storage.objects;
create policy "Admins can view all identity documents"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'identity-documents'
  and public.is_admin()
);
