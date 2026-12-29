-- These are independent of manual price provenance. NULL suffix = master, '' = lustre.
alter table public.products
  add column if not exists wholesale_locked boolean not null default false,
  add column if not exists wholesale_locked_suffixes text[] not null default '{}';

-- Check the current lock on the parent while holding its row lock. Do not rely on
-- cached previews, or let a stale preview clear a newly set manual override.
create or replace function public.apply_wholesale_changes(changes jsonb, restoring boolean default false)
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  r record;
  parent_locked boolean;
  suffix_locks text[];
  applied integer := 0;
begin
  if jsonb_typeof(changes) is distinct from 'array' or restoring is null then
    raise exception 'Μη έγκυρη λίστα τιμών.';
  end if;
  for r in select * from jsonb_to_recordset(changes)
    as t(sku text, suffix text, price numeric, previous numeric, manual boolean)
    order by sku, suffix nulls first
  loop
    if r.price is null or r.price < 0 or r.price > 100000000 then
      raise exception 'Μη έγκυρη τιμή για %', r.sku;
    end if;
    select wholesale_locked, wholesale_locked_suffixes into parent_locked, suffix_locks
      from public.products where sku = r.sku for update;
    if not found or parent_locked or (r.suffix is not null and r.suffix = any(suffix_locks)) then
      if restoring then continue; end if;
      raise exception 'Κλειδωμένος ή μη διαθέσιμος κωδικός %. Υπολογίστε ξανά.', concat(r.sku, r.suffix);
    end if;
    if r.suffix is null then
      update public.products set selling_price = r.price,
        selling_price_manual_override = case when restoring then selling_price_manual_override else false end
      where sku = r.sku and (restoring or
        (coalesce(selling_price, 0) = r.previous and coalesce(selling_price_manual_override,false) = r.manual));
    else
      update public.product_variants set selling_price = r.price,
        selling_price_manual_override = case when restoring then selling_price_manual_override else false end
      where product_sku = r.sku and suffix = r.suffix and (restoring or
        (coalesce(selling_price, 0) = r.previous and coalesce(selling_price_manual_override,false) = r.manual));
    end if;
    if found then
      applied := applied + 1;
    elsif not restoring then
      raise exception 'Η τιμή % άλλαξε ή δεν είναι διαθέσιμη. Υπολογίστε ξανά.', concat(r.sku, r.suffix);
    end if;
  end loop;
  return applied;
end $$;

revoke all on function public.apply_wholesale_changes(jsonb, boolean) from public;
grant execute on function public.apply_wholesale_changes(jsonb, boolean) to authenticated, service_role;
