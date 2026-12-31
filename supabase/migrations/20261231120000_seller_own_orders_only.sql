-- A seller could change another seller's order in two ways:
--   * save_order_with_inventory_v1 compared only the seller inside the submitted
--     order with the caller, never the seller of the order already stored.
--   * public.orders accepted direct writes from every approved seller.
-- Reading is unchanged, and so is everything administrators can do.

do $$
declare
  function_id regprocedure := 'private.save_order_with_inventory_core(jsonb,text)'::regprocedure;
  definition text := pg_get_functiondef(function_id);
  anchor constant text := '  IF NULLIF(p_order->>''id'', '''') IS NULL THEN';
  owner_check constant text := '  IF private.current_app_role() = ''seller'' AND EXISTS (
    SELECT 1 FROM public.orders stored
    WHERE stored.id = p_order->>''id''
      AND stored.seller_id IS DISTINCT FROM (SELECT auth.uid())
  ) THEN
    RAISE EXCEPTION USING
      ERRCODE = ''42501'',
      MESSAGE = ''Η παραγγελία δεν αποθηκεύτηκε, επειδή ανήκει σε άλλον πωλητή ή στο κατάστημα. Δεν πραγματοποιήθηκε καμία μεταβολή.'';
  END IF;

';
begin
  if array_length(string_to_array(definition, anchor), 1) <> 2 then
    raise exception 'Expected one order id check in %', function_id;
  end if;
  execute replace(definition, anchor, owner_check || anchor);
end
$$;

create policy seller_own_orders_insert on public.orders
  as restrictive for insert to authenticated
  with check ((select private.current_app_role()) <> 'seller' or seller_id = (select auth.uid()));

create policy seller_own_orders_update on public.orders
  as restrictive for update to authenticated
  using ((select private.current_app_role()) <> 'seller' or seller_id = (select auth.uid()))
  with check ((select private.current_app_role()) <> 'seller' or seller_id = (select auth.uid()));

create policy seller_own_orders_delete on public.orders
  as restrictive for delete to authenticated
  using ((select private.current_app_role()) <> 'seller' or seller_id = (select auth.uid()));
