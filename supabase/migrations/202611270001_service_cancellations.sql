-- Immutable history survives later changes to service stage or a new subscription.
create table public.service_cancellations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.customer_profiles(id) on delete cascade,
  stripe_subscription_id text not null unique,
  reason text,
  customer_reason text,
  request_id uuid references public.cancellation_requests(id) on delete set null,
  cancelled_by uuid references auth.users(id) on delete set null,
  ended_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.service_cancellations enable row level security;
create policy "Admins can read cancellation history" on public.service_cancellations
for select to authenticated using (public.is_admin());

-- Only the authenticated server action may finalize a verified Stripe cancellation.
create function public.finalize_service_cancellation(
  p_user_id uuid, p_subscription_id text, p_customer_id text,
  p_admin_id uuid, p_reason text, p_ended_at timestamptz
) returns void
language plpgsql security definer set search_path = public as $$
declare
  profile public.customer_profiles;
  request public.cancellation_requests;
begin
  select * into profile from public.customer_profiles where id = p_user_id for update;
  if not found or profile.stripe_customer_id is distinct from p_customer_id
    or profile.stripe_subscription_id is distinct from p_subscription_id then
    raise exception 'Customer mapping changed. Refresh and retry cancellation.';
  end if;
  if not public.is_admin_for_user(p_admin_id) then
    raise exception 'Admin access required.';
  end if;
  -- Repeating the operation must not overwrite the original reason or actor.
  if exists (select 1 from public.service_cancellations where stripe_subscription_id = p_subscription_id) then
    return;
  end if;
  select * into request from public.cancellation_requests
  where user_id = p_user_id and status in ('pending', 'reviewed', 'approved')
  order by created_at desc limit 1 for update;

  insert into public.service_cancellations
    (user_id, stripe_subscription_id, reason, customer_reason, request_id, cancelled_by, ended_at)
  values (p_user_id, p_subscription_id, coalesce(nullif(btrim(p_reason), ''), request.reason),
    request.reason, request.id, p_admin_id, p_ended_at);

  update public.customer_profiles set service_status = 'ended', subscription_status = 'canceled',
    current_period_end = p_ended_at where id = p_user_id;
  update public.cancellation_requests set status = 'completed', resolved_by = p_admin_id,
    resolved_at = now() where user_id = p_user_id and status in ('pending', 'reviewed', 'approved');
end;
$$;
revoke all on function public.finalize_service_cancellation(uuid, text, text, uuid, text, timestamptz) from public, anon, authenticated;
grant execute on function public.finalize_service_cancellation(uuid, text, text, uuid, text, timestamptz) to service_role;

-- Preserve the server action's admin identity when using the service role.
create or replace function public.set_cancellation_request_resolution()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('approved', 'denied', 'completed', 'cancelled') then
    new.resolved_by = case when auth.role() = 'service_role' then new.resolved_by else auth.uid() end;
    new.resolved_at = coalesce(new.resolved_at, now());
  else
    new.resolved_by = null;
    new.resolved_at = null;
  end if;
  return new;
end;
$$;
notify pgrst, 'reload schema';
