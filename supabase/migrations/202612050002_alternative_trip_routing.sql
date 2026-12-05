alter table public.service_operations drop constraint service_operations_mileage_source_check;
alter table public.service_operations add constraint service_operations_mileage_source_check
  check (mileage_source in ('manual','google_routes','geoapify'));
notify pgrst, 'reload schema';
