create extension if not exists "pgcrypto";

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create or replace function public.protect_customer_billing_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      new.stripe_customer_id = null;
      new.stripe_subscription_id = null;
      new.subscription_status = null;
      new.current_period_end = null;
    else
      new.stripe_customer_id = old.stripe_customer_id;
      new.stripe_subscription_id = old.stripe_subscription_id;
      new.subscription_status = old.subscription_status;
      new.current_period_end = old.current_period_end;

      if old.stripe_subscription_id is not null then
        new.unit_quantity = old.unit_quantity;
      end if;
    end if;
  end if;

  return new;
end;
$$;

create table if not exists public.customer_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text not null default '',
  phone text not null default '',
  date_of_birth date,
  address_line1 text not null default '',
  address_line2 text,
  city text not null default '',
  region text not null default '',
  postal_code text not null default '',
  unit_quantity integer not null default 1 check (unit_quantity between 1 and 8),
  id_document_path text,
  install_notes text,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  subscription_status text,
  current_period_end timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists set_customer_profiles_updated_at on public.customer_profiles;
create trigger set_customer_profiles_updated_at
before update on public.customer_profiles
for each row
execute function public.set_updated_at();

drop trigger if exists protect_customer_profiles_billing_fields on public.customer_profiles;
create trigger protect_customer_profiles_billing_fields
before insert or update on public.customer_profiles
for each row
execute function public.protect_customer_billing_fields();

create table if not exists public.installation_appointments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  calendly_event_uri text,
  calendly_invitee_uri text,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.customer_profiles enable row level security;
alter table public.installation_appointments enable row level security;

drop policy if exists "Customers can view their own profile" on public.customer_profiles;
create policy "Customers can view their own profile"
on public.customer_profiles
for select
to authenticated
using (auth.uid() = id);

drop policy if exists "Customers can insert their own profile" on public.customer_profiles;
create policy "Customers can insert their own profile"
on public.customer_profiles
for insert
to authenticated
with check (auth.uid() = id);

drop policy if exists "Customers can update their own profile" on public.customer_profiles;
create policy "Customers can update their own profile"
on public.customer_profiles
for update
to authenticated
using (auth.uid() = id)
with check (auth.uid() = id);

drop policy if exists "Customers can view their own appointments" on public.installation_appointments;
create policy "Customers can view their own appointments"
on public.installation_appointments
for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists "Customers can insert their own appointments" on public.installation_appointments;
create policy "Customers can insert their own appointments"
on public.installation_appointments
for insert
to authenticated
with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'identity-documents',
  'identity-documents',
  false,
  10485760,
  array['image/png', 'image/jpeg', 'image/heic', 'image/heif', 'application/pdf']
)
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Customers can upload their own identity documents" on storage.objects;
create policy "Customers can upload their own identity documents"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'identity-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Customers can view their own identity documents" on storage.objects;
create policy "Customers can view their own identity documents"
on storage.objects
for select
to authenticated
using (
  bucket_id = 'identity-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);

drop policy if exists "Customers can update their own identity documents" on storage.objects;
create policy "Customers can update their own identity documents"
on storage.objects
for update
to authenticated
using (
  bucket_id = 'identity-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'identity-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
);
