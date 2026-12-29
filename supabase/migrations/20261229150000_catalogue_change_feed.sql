-- Live updates used to send one message per changed row. Repricing the catalogue meant thousands of them,
-- each checked against the access rules, and the database was too busy to answer anything else.
-- One short row per statement says which codes changed (null: too many to list, read the catalogue again).
create table if not exists public.catalogue_changes (
  id bigint generated always as identity primary key,
  skus text[],
  created_at timestamptz not null default now()
);
create index if not exists catalogue_changes_created_at_idx on public.catalogue_changes (created_at);
alter table public.catalogue_changes enable row level security;
revoke all on public.catalogue_changes from public, anon, authenticated;
grant select on public.catalogue_changes to authenticated;
drop policy if exists approved_read on public.catalogue_changes;
create policy approved_read on public.catalogue_changes for select to authenticated
  using ((select private.is_approved_user()));
drop policy if exists inspection_locked_session_read_guard on public.catalogue_changes;
create policy inspection_locked_session_read_guard on public.catalogue_changes as restrictive for select to authenticated
  using (not (select private.inspection_session_active()));

create or replace function private.note_catalogue_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare changed text[];
begin
  if tg_table_name = 'products' then
    if tg_op = 'INSERT' then
      select array_agg(s.sku) into changed from (select distinct n.sku from new_rows n limit 51) s;
    elsif tg_op = 'DELETE' then
      select array_agg(s.sku) into changed from (select distinct o.sku from old_rows o limit 51) s;
    else
      select array_agg(s.sku) into changed from (select n.sku from new_rows n union select o.sku from old_rows o limit 51) s;
    end if;
  else
    if tg_op = 'INSERT' then
      select array_agg(s.sku) into changed from (select distinct n.product_sku as sku from new_rows n limit 51) s;
    elsif tg_op = 'DELETE' then
      select array_agg(s.sku) into changed from (select distinct o.product_sku as sku from old_rows o limit 51) s;
    else
      select array_agg(s.sku) into changed from (select n.product_sku as sku from new_rows n union select o.product_sku from old_rows o limit 51) s;
    end if;
  end if;
  if changed is null then return null; end if;
  insert into public.catalogue_changes(skus) values (case when cardinality(changed) <= 50 then changed end);
  -- Only a signal: nobody reads old rows. A few go each time, and never wait for another session.
  delete from public.catalogue_changes where id in (
    select c.id from public.catalogue_changes c where c.created_at < now() - interval '1 hour'
    order by c.created_at limit 5 for update skip locked);
  return null;
end $$;
revoke all on function private.note_catalogue_change() from public;

do $$
declare t text;
begin
  foreach t in array array['products', 'product_variants'] loop
    execute format('drop trigger if exists note_catalogue_insert on public.%I', t);
    execute format('drop trigger if exists note_catalogue_update on public.%I', t);
    execute format('drop trigger if exists note_catalogue_delete on public.%I', t);
    execute format('create trigger note_catalogue_insert after insert on public.%I referencing new table as new_rows for each statement execute function private.note_catalogue_change()', t);
    execute format('create trigger note_catalogue_update after update on public.%I referencing old table as old_rows new table as new_rows for each statement execute function private.note_catalogue_change()', t);
    execute format('create trigger note_catalogue_delete after delete on public.%I referencing old table as old_rows for each statement execute function private.note_catalogue_change()', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'catalogue_changes') then
    alter publication supabase_realtime add table public.catalogue_changes;
  end if;
end $$;

-- Reads the whole catalogue. Normally about a second, but it must not give up while the database is busy.
alter function public.pricing_catalog_snapshot_v1() set statement_timeout = '30s';
alter function public.create_price_snapshot_v2(text, jsonb) set statement_timeout = '30s';
