create table public.service_operation_units (
  id uuid primary key default gen_random_uuid(),
  operation_id uuid not null references public.service_operations(id) on delete cascade,
  inventory_unit_id uuid not null references public.inventory_units(id) on delete cascade,
  unique (operation_id, inventory_unit_id)
);
create index service_operation_units_inventory_idx on public.service_operation_units(inventory_unit_id);
alter table public.service_operation_units enable row level security;
create policy "Admins manage operation inventory links" on public.service_operation_units
for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Preserve existing links. The old column remains a compatibility mirror of the
-- first selected unit; new clients use the full relation below.
insert into public.service_operation_units(operation_id,inventory_unit_id)
select id,inventory_unit_id from public.service_operations where inventory_unit_id is not null;

create function public.save_service_operation(p_operation jsonb, p_unit_ids uuid[] default '{}')
returns uuid language plpgsql security invoker set search_path=public as $$
declare
  op public.service_operations;
  saved_id uuid;
  unit_ids uuid[];
begin
  if not public.is_admin() then raise exception 'Admin access required.'; end if;
  if p_operation is null or jsonb_typeof(p_operation) <> 'object' then raise exception 'An operation is required.'; end if;
  if array_position(p_unit_ids,null) is not null then raise exception 'Inventory unit IDs cannot be null.'; end if;
  unit_ids = array(select distinct unnest(coalesce(p_unit_ids,'{}'::uuid[])));
  op = jsonb_populate_record(null::public.service_operations,p_operation);
  if op.id is null then
    insert into public.service_operations (
      operation_type,status,performed_on,customer_id,inventory_unit_id,origin_address,destination_address,
      distance_miles,round_trip,mileage_source,average_mpg,fuel_price_per_gallon,actual_fuel_cost_cents,
      labor_cost_cents,supplies_cost_cents,tolls_cost_cents,notes
    ) values (
      op.operation_type,op.status,op.performed_on,op.customer_id,unit_ids[1],op.origin_address,op.destination_address,
      op.distance_miles,op.round_trip,op.mileage_source,op.average_mpg,op.fuel_price_per_gallon,op.actual_fuel_cost_cents,
      op.labor_cost_cents,op.supplies_cost_cents,op.tolls_cost_cents,op.notes
    ) returning id into saved_id;
  else
    update public.service_operations set
      operation_type=op.operation_type,status=op.status,performed_on=op.performed_on,customer_id=op.customer_id,
      inventory_unit_id=unit_ids[1],origin_address=op.origin_address,destination_address=op.destination_address,
      distance_miles=op.distance_miles,round_trip=op.round_trip,mileage_source=op.mileage_source,
      average_mpg=op.average_mpg,fuel_price_per_gallon=op.fuel_price_per_gallon,actual_fuel_cost_cents=op.actual_fuel_cost_cents,
      labor_cost_cents=op.labor_cost_cents,supplies_cost_cents=op.supplies_cost_cents,tolls_cost_cents=op.tolls_cost_cents,notes=op.notes
    where id=op.id returning id into saved_id;
    if saved_id is null then raise exception 'Operation no longer exists. Refresh and try again.'; end if;
  end if;
  -- Both the operation and all selected units commit together. Invalid unit IDs
  -- roll back the entire save instead of leaving a partially saved trip.
  delete from public.service_operation_units where operation_id=saved_id;
  insert into public.service_operation_units(operation_id,inventory_unit_id)
  select saved_id,unnest(unit_ids);
  return saved_id;
end;
$$;
revoke all on function public.save_service_operation(jsonb,uuid[]) from public,anon;
grant execute on function public.save_service_operation(jsonb,uuid[]) to authenticated;
notify pgrst,'reload schema';
