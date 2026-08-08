do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'cancellation_requests_user_profile_fkey'
  ) then
    alter table public.cancellation_requests
      add constraint cancellation_requests_user_profile_fkey
      foreign key (user_id)
      references public.customer_profiles(id)
      on delete cascade
      not valid;
  end if;
end;
$$;

notify pgrst, 'reload schema';
