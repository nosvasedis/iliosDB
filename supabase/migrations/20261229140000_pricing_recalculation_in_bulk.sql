-- Same rules, result and recovery record as the first version, which updated and re-read one row at a time
-- and grew both recovery lists on every step. A catalogue of about 10.000 rows did not fit in the API's
-- statement timeout. This one validates, records and writes in sets.
create or replace function public.apply_pricing_recalculation_v2(expected_fingerprint text, price_rows jsonb, replace_manual_selling boolean default false)
returns jsonb language plpgsql security invoker set search_path = '' set statement_timeout = '30s' as $$
declare
  before_rows jsonb;
  after_rows jsonb;
  missing_master boolean;
  missing_variant boolean;
  protected boolean;
  masters integer;
  variants integer;
  run_id bigint;
begin
  if current_user not in ('postgres','service_role') and not exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin' and is_approved
  ) then raise exception 'Μόνο ο διαχειριστής μπορεί να ενημερώσει την τιμολόγηση.'; end if;
  if replace_manual_selling is null then raise exception 'Manual-price replacement must be explicit.'; end if;
  if price_rows is null or jsonb_typeof(price_rows) <> 'array' or price_rows = '[]'::jsonb then
    raise exception 'Δεν υπάρχουν έγκυρες αλλαγές τιμών.';
  end if;
  if exists (select 1 from jsonb_array_elements(price_rows) r group by r->>'sku', r->>'suffix' having count(*) > 1) then
    raise exception 'Διπλότυπες εγγραφές τιμολόγησης.';
  end if;
  if exists (select 1 from jsonb_array_elements(price_rows) r where r->>'sku' in ('000','001','SP')) then
    raise exception 'Οι υπηρεσίες εξαιρούνται από την τιμολόγηση κοσμημάτων.';
  end if;
  if exists (select 1 from jsonb_array_elements(price_rows) r
    where jsonb_typeof(r->'values') is distinct from 'object' or r->'values' = '{}'::jsonb) then
    raise exception 'Μη έγκυρες τιμές.';
  end if;
  if exists (select 1 from jsonb_array_elements(price_rows) r cross join lateral jsonb_each(r->'values') f
    where f.key <> all (array['active_price','draft_price','selling_price','labor_casting','labor_technician','labor_plating_x','labor_plating_d'])
      or jsonb_typeof(f.value) <> 'number') then
    raise exception 'Μη έγκυρο πεδίο τιμολόγησης.';
  end if;
  if exists (select 1 from jsonb_array_elements(price_rows) r cross join lateral jsonb_each(r->'values') f
    where (f.value::text)::numeric not between 0 and 100000000) then
    raise exception 'Μη έγκυρη τιμή.';
  end if;
  if exists (select 1 from jsonb_array_elements(price_rows) r cross join lateral jsonb_object_keys(r->'values') k
    where r->>'suffix' is not null and k not in ('active_price','selling_price')) then
    raise exception 'Μη έγκυρο πεδίο παραλλαγής.';
  end if;

  -- Short transaction; any stale preview, invalid row, permission failure or
  -- trigger failure rolls back every row together with its recovery record.
  lock table public.global_settings, public.products, public.product_variants, public.recipes, public.materials in share row exclusive mode;
  if expected_fingerprint is distinct from public.pricing_catalog_snapshot_v1()->>'fingerprint' then
    raise exception 'Τα δεδομένα άλλαξαν. Δημιουργήστε νέα προεπισκόπηση.';
  end if;

  with given as (
    select x.ord, x.r->>'sku' as sku, x.r->>'suffix' as suffix, x.r->'values' as vals
    from jsonb_array_elements(price_rows) with ordinality x(r, ord)
  ), stored as (
    select g.*, p.sku is null as no_master, g.suffix is not null and v.product_sku is null as no_variant,
      case when g.suffix is null then jsonb_build_object(
        'active_price', p.active_price, 'draft_price', p.draft_price, 'selling_price', p.selling_price,
        'labor_casting', p.labor_casting, 'labor_technician', p.labor_technician,
        'labor_plating_x', p.labor_plating_x, 'labor_plating_d', p.labor_plating_d,
        'selling_price_manual_override', p.selling_price_manual_override)
      else jsonb_build_object('active_price', v.active_price, 'selling_price', v.selling_price,
        'selling_price_manual_override', v.selling_price_manual_override) end as previous,
      g.vals ? 'selling_price' and coalesce(case when g.suffix is null then p.selling_price_manual_override else v.selling_price_manual_override end, false) as manual_selling,
      g.suffix is null and (
        (g.vals ? 'labor_casting' and coalesce(p.labor_casting_manual_override, false))
        or (g.vals ? 'labor_technician' and coalesce(p.labor_technician_manual_override, false))
        or (g.vals ? 'labor_plating_x' and coalesce(p.labor_plating_x_manual_override, false))
        or (g.vals ? 'labor_plating_d' and coalesce(p.labor_plating_d_manual_override, false))) as manual_labor
    from given g
    left join public.products p on p.sku = g.sku
    left join public.product_variants v on v.product_sku = g.sku and v.suffix = g.suffix
  ), final as (
    -- A replaced manual price also returns to automatic, and the record keeps the flag it had.
    select s.*, case when s.manual_selling then s.vals || '{"selling_price_manual_override": false}'::jsonb else s.vals end as new_vals
    from stored s
  )
  select bool_or(f.no_master), bool_or(f.no_variant), bool_or(f.manual_labor or (f.manual_selling and not replace_manual_selling)),
    jsonb_agg(jsonb_build_object('sku', f.sku, 'suffix', f.suffix, 'values',
      (select jsonb_object_agg(k, f.previous->k) from jsonb_object_keys(f.new_vals) k)) order by f.ord),
    jsonb_agg(jsonb_build_object('sku', f.sku, 'suffix', f.suffix, 'values', f.new_vals) order by f.ord)
  into missing_master, missing_variant, protected, before_rows, after_rows
  from final f;
  if missing_master then raise exception 'Δεν βρέθηκε βασικός κωδικός.'; end if;
  if missing_variant then raise exception 'Δεν βρέθηκε παραλλαγή.'; end if;
  if protected then raise exception 'Η χειροκίνητη τιμή προστατεύεται.'; end if;

  update public.products p set
    active_price = case when t."values" ? 'active_price' then (t."values"->>'active_price')::numeric else p.active_price end,
    draft_price = case when t."values" ? 'draft_price' then (t."values"->>'draft_price')::numeric else p.draft_price end,
    selling_price = case when t."values" ? 'selling_price' then (t."values"->>'selling_price')::numeric else p.selling_price end,
    selling_price_manual_override = case when t."values" ? 'selling_price_manual_override' then false else p.selling_price_manual_override end,
    labor_casting = case when t."values" ? 'labor_casting' then (t."values"->>'labor_casting')::numeric else p.labor_casting end,
    labor_technician = case when t."values" ? 'labor_technician' then (t."values"->>'labor_technician')::numeric else p.labor_technician end,
    labor_plating_x = case when t."values" ? 'labor_plating_x' then (t."values"->>'labor_plating_x')::numeric else p.labor_plating_x end,
    labor_plating_d = case when t."values" ? 'labor_plating_d' then (t."values"->>'labor_plating_d')::numeric else p.labor_plating_d end
  from jsonb_to_recordset(after_rows) as t(sku text, suffix text, "values" jsonb)
  where t.suffix is null and p.sku = t.sku;
  get diagnostics masters = row_count;

  update public.product_variants v set
    active_price = case when t."values" ? 'active_price' then (t."values"->>'active_price')::numeric else v.active_price end,
    selling_price = case when t."values" ? 'selling_price' then (t."values"->>'selling_price')::numeric else v.selling_price end,
    selling_price_manual_override = case when t."values" ? 'selling_price_manual_override' then false else v.selling_price_manual_override end
  from jsonb_to_recordset(after_rows) as t(sku text, suffix text, "values" jsonb)
  where v.product_sku = t.sku and v.suffix = t.suffix;
  get diagnostics variants = row_count;

  if masters + variants <> jsonb_array_length(price_rows) then
    raise exception 'Η ενημέρωση δεν επιτράπηκε. Δεν αποθηκεύτηκαν αλλαγές.';
  end if;
  insert into public.pricing_recalculation_runs(input_fingerprint, before_values, after_values)
    values (expected_fingerprint, before_rows, after_rows) returning id into run_id;
  return jsonb_build_object('run_id', run_id, 'masters', masters, 'variants', variants);
end $$;

revoke all on function public.apply_pricing_recalculation_v2(text, jsonb, boolean) from public, anon;
grant execute on function public.apply_pricing_recalculation_v2(text, jsonb, boolean) to authenticated, service_role;
