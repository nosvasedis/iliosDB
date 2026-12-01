-- Store accounts must not receive order records through the Data API.
-- Restrictive policies compose with the existing approval and inspection policies.
do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'orders',
    'order_delivery_plans', 'order_delivery_reminders',
    'order_delivery_plans_backup_20260317', 'order_delivery_reminders_backup_20260317',
    'order_shipments', 'order_shipment_items',
    'inventory_reservations', 'inventory_shipment_allocations',
    'supplier_orders', 'offers'
  ] loop
    -- The historical delivery backups are present only in older databases.
    if table_name like '%_backup_20260317' and to_regclass(format('public.%I', table_name)) is null then
      continue;
    end if;
    execute format(
      'create policy store_order_access_guard on public.%I as restrictive for all to authenticated
       using ((select private.current_app_role()) in (''admin'', ''seller''))
       with check ((select private.current_app_role()) in (''admin'', ''seller''))',
      table_name
    );
  end loop;
end
$$;

create policy store_order_access_guard on public.audit_logs
  as restrictive for select to authenticated
  using ((select private.current_app_role()) in ('admin', 'seller'));

create policy store_order_access_guard on public.stock_movements
  as restrictive for select to authenticated
  using ((select private.current_app_role()) in ('admin', 'seller'));

-- Keep standalone production and customer service available. Their child
-- records already use parent lookups in their existing policies.
create policy store_order_access_guard on public.production_batches
  as restrictive for all to authenticated
  using ((select private.current_app_role()) <> 'user' or nullif(order_id, '') is null)
  with check ((select private.current_app_role()) <> 'user' or nullif(order_id, '') is null);

create policy store_order_access_guard on public.batch_stage_history
  as restrictive for all to authenticated
  using ((select private.current_app_role()) <> 'user' or exists (
    select 1 from public.production_batches batch where batch.id = batch_id
  ))
  with check ((select private.current_app_role()) <> 'user' or exists (
    select 1 from public.production_batches batch where batch.id = batch_id
  ));

create policy store_order_access_guard on public.consignments
  as restrictive for select to authenticated
  using ((select private.current_app_role()) <> 'user' or nullif(source_order_id, '') is null);

create policy store_order_access_guard on public.consignment_lines
  as restrictive for select to authenticated
  using ((select private.current_app_role()) <> 'user' or nullif(order_line_id, '') is null);

create policy store_order_access_guard on public.consignment_events
  as restrictive for select to authenticated
  using ((select private.current_app_role()) <> 'user' or consignment_line_id is null or exists (
    select 1 from public.consignment_lines line where line.id = consignment_line_id
  ));

create policy store_order_access_guard on public.consignment_allocations
  as restrictive for select to authenticated
  using ((select private.current_app_role()) <> 'user' or exists (
    select 1 from public.production_batches batch where batch.id = production_batch_id
  ));

create policy store_order_access_guard on public.repair_items
  as restrictive for select to authenticated
  using ((select private.current_app_role()) <> 'user'
    or (nullif(source_order_id, '') is null and nullif(source_order_line_id, '') is null));

create policy store_order_access_guard on public.inventory_events
  as restrictive for select to authenticated
  using ((select private.current_app_role()) <> 'user' or (
    coalesce(reference_type, '') not in ('order', 'shipment', 'shipment_item', 'order_shipment', 'order_shipment_item', 'supplier_order')
    and operation_type not in ('order_reservation', 'reservation_release', 'supplier_receipt', 'legacy_issue_reversal')
    and operation_type not like 'shipment_%'
    and (reference_type is distinct from 'production_batch' or exists (
      select 1 from public.production_batches batch where batch.id = inventory_events.reference_id
    ))
  ));

-- SECURITY DEFINER order RPCs bypass the table policies. Narrow their
-- existing role assertion while preserving each existing admin/seller rule.
do $$
declare
  function_name text;
  function_id regprocedure;
  definition text;
  restricted_definition text;
begin
  foreach function_name in array array[
    'private.save_order_with_inventory_core(jsonb,text)',
    'public.release_order_inventory_v1(text,text,text)',
    'public.set_order_status_with_inventory_v1(text,text,text)',
    'public.delete_order_with_inventory_v1(text,text)',
    'public.convert_offer_to_order_v1(text,jsonb,text)',
    'public.receive_supplier_order_inventory_v1(uuid,uuid,text)',
    'public.delete_production_batch_inventory_v1(text,text)',
    'public.delete_production_batch_from_order_v1(text,jsonb,text)',
    'public.dispatch_order_to_production_inventory_v1(text,jsonb,text,text)',
    'public.revert_order_production_inventory_v1(text,text)',
    'public.create_partial_shipment_v2(text,text,jsonb,uuid,text,jsonb,jsonb,text)',
    'public.revert_partial_shipment_v2(text,uuid,text)'
  ] loop
    function_id := function_name::regprocedure;
    definition := pg_get_functiondef(function_id);
    restricted_definition := replace(
      replace(definition,
        'private.assert_inventory_role(ARRAY[''admin'', ''user'', ''seller''])',
        'private.assert_inventory_role(ARRAY[''admin'', ''seller''])'),
      'private.assert_inventory_role(ARRAY[''admin'', ''user''])',
      'private.assert_inventory_role(ARRAY[''admin''])'
    );
    if restricted_definition = definition then
      raise exception 'Expected role assertion in %', function_id;
    end if;
    execute restricted_definition;
  end loop;
end
$$;

-- The collaboration feed includes order notifications. Only authorized
-- staff can receive or publish to its private Realtime channel.
create policy staff_live_activity_read on realtime.messages
  for select to authenticated
  using (
    (select realtime.topic()) = 'ilios:staff-live-activity'
    and extension = 'broadcast'
    and (select private.current_app_role()) in ('admin', 'seller')
  );

create policy staff_live_activity_send on realtime.messages
  for insert to authenticated
  with check (
    (select realtime.topic()) = 'ilios:staff-live-activity'
    and extension = 'broadcast'
    and (select private.current_app_role()) in ('admin', 'seller')
  );
