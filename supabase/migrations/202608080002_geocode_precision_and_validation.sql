alter table public.customer_profiles
  add column if not exists geocode_precision text,
  add column if not exists geocode_match_label text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'customer_profiles_geocode_precision_check'
  ) then
    alter table public.customer_profiles
      add constraint customer_profiles_geocode_precision_check
      check (
        geocode_precision is null
        or geocode_precision in ('address', 'street', 'city', 'postal', 'unknown')
      );
  end if;
end;
$$;

update public.customer_profiles
set
  latitude = null,
  longitude = null,
  geocoded_at = null,
  geocode_precision = null,
  geocode_match_label = null
where latitude is not null
  and longitude is not null
  and not (
    latitude between 24 and 50
    and longitude between -125 and -66
  );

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
      new.geocode_precision = null;
      new.geocode_match_label = null;
    else
      new.stripe_customer_id = old.stripe_customer_id;
      new.stripe_subscription_id = old.stripe_subscription_id;
      new.subscription_status = old.subscription_status;
      new.current_period_end = old.current_period_end;
      new.service_status = old.service_status;
      new.admin_notes = old.admin_notes;

      if new.address_line1 is distinct from old.address_line1
        or new.address_line2 is distinct from old.address_line2
        or new.city is distinct from old.city
        or new.region is distinct from old.region
        or new.postal_code is distinct from old.postal_code then
        new.latitude = null;
        new.longitude = null;
        new.geocoded_at = null;
        new.geocode_precision = null;
        new.geocode_match_label = null;
      else
        new.latitude = old.latitude;
        new.longitude = old.longitude;
        new.geocoded_at = old.geocoded_at;
        new.geocode_precision = old.geocode_precision;
        new.geocode_match_label = old.geocode_match_label;
      end if;

      if old.stripe_subscription_id is not null then
        new.unit_quantity = old.unit_quantity;
      end if;
    end if;
  end if;

  return new;
end;
$$;
