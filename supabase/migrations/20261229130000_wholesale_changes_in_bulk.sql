-- The whole catalogue (about 7.600 prices) has to fit in the API's statement timeout. The first version
-- ran two statements, each with its own RLS check, per price. This one does the same work in sets.
-- The rules are unchanged: all or nothing, locks are rechecked here, a stale preview is refused.
create or replace function public.apply_wholesale_changes(changes jsonb, restoring boolean default false)
returns integer language plpgsql security invoker set search_path = '' set statement_timeout = '30s' as $$
declare
  bad text;
  expected integer;
  masters integer;
  variants integer;
begin
  if jsonb_typeof(changes) is distinct from 'array' or restoring is null then
    raise exception 'Μη έγκυρη λίστα τιμών.';
  end if;

  select count(*), min(concat(t.sku, t.suffix)) filter (where t.price is null or t.price < 0 or t.price > 100000000)
    into expected, bad
    from jsonb_to_recordset(changes) as t(sku text, suffix text, price numeric);
  if bad is not null then raise exception 'Μη έγκυρη τιμή για %', bad; end if;
  if exists (select 1 from jsonb_to_recordset(changes) as t(sku text, suffix text) group by t.sku, t.suffix having count(*) > 1) then
    raise exception 'Διπλότυπες εγγραφές τιμολόγησης.';
  end if;

  -- Hold every parent first, in one order, so no lock can change between the check and the write.
  perform 1 from public.products p
    where p.sku in (select t.sku from jsonb_to_recordset(changes) as t(sku text))
    order by p.sku for update;

  if not restoring then
    select min(concat(t.sku, t.suffix)) into bad
      from jsonb_to_recordset(changes) as t(sku text, suffix text)
      left join public.products p on p.sku = t.sku
      where p.sku is null or p.wholesale_locked or (t.suffix is not null and t.suffix = any(p.wholesale_locked_suffixes));
    if bad is not null then
      raise exception 'Κλειδωμένος ή μη διαθέσιμος κωδικός %. Υπολογίστε ξανά.', bad;
    end if;

    select min(concat(t.sku, t.suffix)) into bad
      from jsonb_to_recordset(changes) as t(sku text, suffix text, previous numeric, manual boolean)
      join public.products p on p.sku = t.sku
      left join public.product_variants v on v.product_sku = t.sku and v.suffix = t.suffix
      where (case when t.suffix is null
        then coalesce(p.selling_price, 0) = t.previous and coalesce(p.selling_price_manual_override, false) = t.manual
        else v.product_sku is not null and coalesce(v.selling_price, 0) = t.previous and coalesce(v.selling_price_manual_override, false) = t.manual
      end) is not true;
    if bad is not null then
      raise exception 'Η τιμή % άλλαξε ή δεν είναι διαθέσιμη. Υπολογίστε ξανά.', bad;
    end if;
  end if;

  update public.products p set selling_price = t.price,
    selling_price_manual_override = case when restoring then p.selling_price_manual_override else false end
  from jsonb_to_recordset(changes) as t(sku text, suffix text, price numeric, previous numeric, manual boolean)
  where t.suffix is null and p.sku = t.sku and not p.wholesale_locked
    and (restoring or (coalesce(p.selling_price, 0) = t.previous and coalesce(p.selling_price_manual_override, false) = t.manual));
  get diagnostics masters = row_count;

  update public.product_variants v set selling_price = t.price,
    selling_price_manual_override = case when restoring then v.selling_price_manual_override else false end
  from jsonb_to_recordset(changes) as t(sku text, suffix text, price numeric, previous numeric, manual boolean)
  join public.products p on p.sku = t.sku
  where v.product_sku = t.sku and v.suffix = t.suffix
    and not p.wholesale_locked and not (t.suffix = any(p.wholesale_locked_suffixes))
    and (restoring or (coalesce(v.selling_price, 0) = t.previous and coalesce(v.selling_price_manual_override, false) = t.manual));
  get diagnostics variants = row_count;

  -- A variant edited between the check and the write also undoes everything.
  if not restoring and masters + variants <> expected then
    raise exception 'Κάποιες τιμές άλλαξαν στο μεταξύ. Υπολογίστε ξανά.';
  end if;
  return masters + variants;
end $$;

revoke all on function public.apply_wholesale_changes(jsonb, boolean) from public;
grant execute on function public.apply_wholesale_changes(jsonb, boolean) to authenticated, service_role;
