-- Apply after the app that listens to catalogue_changes is live. price_snapshots already announces a new copy;
-- its thousands of price rows do not need to.
do $$
declare t text;
begin
  foreach t in array array['products', 'product_variants', 'price_snapshot_items'] loop
    if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime drop table public.%I', t);
    end if;
  end loop;
end $$;
