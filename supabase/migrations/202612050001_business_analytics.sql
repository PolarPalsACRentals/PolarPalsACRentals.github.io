-- Cash-based management reporting. Inventory purchases are counted from the unit
-- register, and completed trip costs from the operation register, exactly once.
create table public.business_settings (
  id boolean primary key default true check (id),
  headquarters_address text not null default '',
  vehicle_name text not null default '',
  average_mpg numeric(8,3) check (average_mpg > 0 and average_mpg <= 300),
  fuel_price_per_gallon numeric(8,3) check (fuel_price_per_gallon >= 0 and fuel_price_per_gallon <= 100),
  fuel_price_as_of date,
  monthly_overhead_cents bigint not null default 0 check (monthly_overhead_cents >= 0),
  forecast_monthly_trip_cost_cents bigint not null default 0 check (forecast_monthly_trip_cost_cents >= 0),
  forecast_fee_percent numeric(5,2) not null default 3 check (forecast_fee_percent between 0 and 100),
  forecast_monthly_inventory_cents bigint not null default 0 check (forecast_monthly_inventory_cents >= 0),
  analytics_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
insert into public.business_settings(id) values (true);

create table public.inventory_units (
  id uuid primary key default gen_random_uuid(),
  asset_tag text not null unique check (length(btrim(asset_tag)) between 1 and 100),
  model text not null default '',
  serial_number text,
  purchased_on date not null,
  purchase_price_cents bigint not null check (purchase_price_cents >= 0),
  status text not null default 'available' check (status in ('available','installed','maintenance','retired')),
  customer_id uuid references public.customer_profiles(id) on delete set null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (status = 'installed' or customer_id is null)
);

create table public.service_operations (
  id uuid primary key default gen_random_uuid(),
  operation_type text not null check (operation_type in ('purchase','installation','maintenance','replacement','retrieval')),
  status text not null default 'planned' check (status in ('planned','completed','cancelled')),
  performed_on date not null,
  customer_id uuid references public.customer_profiles(id) on delete set null,
  inventory_unit_id uuid references public.inventory_units(id) on delete set null,
  origin_address text not null check (length(btrim(origin_address)) > 0),
  destination_address text not null check (length(btrim(destination_address)) > 0),
  distance_miles numeric(10,3) not null check (distance_miles >= 0 and distance_miles <= 100000),
  round_trip boolean not null default true,
  mileage_source text not null default 'manual' check (mileage_source in ('manual','google_routes')),
  average_mpg numeric(8,3) not null check (average_mpg > 0 and average_mpg <= 300),
  fuel_price_per_gallon numeric(8,3) not null check (fuel_price_per_gallon between 0 and 100),
  actual_fuel_cost_cents bigint check (actual_fuel_cost_cents >= 0),
  labor_cost_cents bigint not null default 0 check (labor_cost_cents >= 0),
  supplies_cost_cents bigint not null default 0 check (supplies_cost_cents >= 0),
  tolls_cost_cents bigint not null default 0 check (tolls_cost_cents >= 0),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
comment on column public.service_operations.distance_miles is 'Total trip miles including the return leg when round_trip is true. Never multiply this value again.';

create table public.business_entries (
  id uuid primary key default gen_random_uuid(),
  occurred_on date not null,
  entry_type text not null check (entry_type in ('expense','revenue','owner_funding','loan_proceeds','loan_principal_payment','owner_draw')),
  category text not null check (length(btrim(category)) between 1 and 100),
  description text not null check (length(btrim(description)) between 1 and 1000),
  amount_cents bigint not null check (amount_cents > 0),
  customer_id uuid references public.customer_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.business_debts (
  id uuid primary key default gen_random_uuid(),
  lender text not null check (length(btrim(lender)) between 1 and 200),
  balance_cents bigint not null check (balance_cents >= 0),
  monthly_payment_cents bigint not null default 0 check (monthly_payment_cents >= 0),
  balance_as_of date not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Stripe-only facts: clients may read these but cannot create or change them.
create table public.analytics_financial_events (
  source_id text primary key,
  user_id uuid not null references public.customer_profiles(id) on delete cascade,
  occurred_at timestamptz not null,
  event_type text not null check (event_type in ('payment','refund','fee')),
  amount_cents bigint not null,
  currency text not null check (currency = 'usd'),
  livemode boolean not null,
  stripe_object_id text not null,
  synced_at timestamptz not null default now()
);
create index analytics_financial_events_occurred_at_idx on public.analytics_financial_events(occurred_at);
create table public.analytics_subscriptions (
  stripe_subscription_id text primary key,
  user_id uuid not null references public.customer_profiles(id) on delete cascade,
  status text not null,
  started_at timestamptz not null,
  ended_at timestamptz,
  cancel_requested_at timestamptz,
  scheduled_end_at timestamptz,
  monthly_amount_cents bigint not null default 0 check (monthly_amount_cents >= 0),
  currency text not null check (currency = 'usd'),
  livemode boolean not null,
  synced_at timestamptz not null default now()
);
create table public.analytics_sync_state (
  user_id uuid primary key references public.customer_profiles(id) on delete cascade,
  stripe_customer_id text not null,
  phase text not null default 'subscriptions' check (phase in ('subscriptions','charges','done')),
  cursor text,
  started_at timestamptz not null default now(),
  synced_at timestamptz,
  last_error text,
  warnings text[] not null default '{}'
);

-- Prevent customers and anonymous clients from reading business costs/addresses.
do $$
declare t text;
begin
  foreach t in array array['business_settings','inventory_units','service_operations','business_entries','business_debts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Admins manage business data" on public.%I for all to authenticated using (public.is_admin()) with check (public.is_admin())', t);
    execute format('create trigger set_updated_at before update on public.%I for each row execute function public.set_updated_at()', t);
  end loop;
  foreach t in array array['analytics_financial_events','analytics_subscriptions','analytics_sync_state'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "Admins read Stripe analytics" on public.%I for select to authenticated using (public.is_admin())', t);
  end loop;
end;
$$;
notify pgrst, 'reload schema';
