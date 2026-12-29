import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { expandCatalogueChange, liveTablesFor } from '../hooks/api/catalogueChangeFeed';
import { getRealtimeChannelGroups } from '../hooks/api/useRealtimeInvalidation';
import { resolveErpProductRealtimePayload } from '../features/erpCatalog/realtime';
import { resolveSellerCatalogRealtimePayload } from '../features/sellerCatalog/realtime';

describe('catalogue change feed in the app', () => {
  it('never listens to bulk tables row by row, in any scope', () => {
    for (const scope of ['erp', 'seller', 'store'] as const) {
      const live = getRealtimeChannelGroups(false, scope).flatMap((group) => liveTablesFor(group.tables));
      expect(live.filter((table) => table === 'catalogue_changes')).toHaveLength(1);
      expect(live).not.toContain('products');
      expect(live).not.toContain('product_variants');
      expect(live).not.toContain('price_snapshot_items');
    }
    expect(liveTablesFor(['orders', 'price_snapshots', 'price_snapshot_items'])).toEqual(['orders', 'price_snapshots']);
  });
  it('refreshes the named codes, or the whole catalogue when there are too many', () => {
    const few = expandCatalogueChange({ table: 'catalogue_changes', new: { skus: ['A', 'B'] } });
    const all = expandCatalogueChange({ table: 'catalogue_changes', new: { skus: null } });
    const other = { table: 'orders', new: { id: 1 } };
    for (const resolve of [resolveErpProductRealtimePayload, resolveSellerCatalogRealtimePayload]) {
      expect(few.map(resolve)).toEqual([{ type: 'skus', skus: ['A'] }, { type: 'skus', skus: ['B'] }]);
      expect(all.map(resolve)).toEqual([{ type: 'full' }]);
    }
    expect(expandCatalogueChange(other)).toEqual([other]);
  });
});

describe('catalogue change feed in the database', () => {
  let db: PGlite;
  const feed = async () => (await db.query<{ skus: string[] | null }>('select skus from catalogue_changes order by id')).rows.map((row) => row.skus && [...row.skus].sort());
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA private; GRANT USAGE ON SCHEMA private, public TO authenticated;
      CREATE TABLE approved(ok boolean); INSERT INTO approved VALUES(true); GRANT SELECT ON approved TO authenticated;
      CREATE FUNCTION private.is_approved_user() RETURNS boolean LANGUAGE sql AS 'SELECT ok FROM public.approved';
      CREATE FUNCTION private.inspection_session_active() RETURNS boolean LANGUAGE sql AS 'SELECT false';
      CREATE FUNCTION pricing_catalog_snapshot_v1() RETURNS jsonb LANGUAGE sql AS 'SELECT NULL::jsonb';
      CREATE FUNCTION create_price_snapshot_v2(text, jsonb) RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';
      CREATE TABLE products(sku text PRIMARY KEY, price numeric);
      CREATE TABLE product_variants(product_sku text REFERENCES products ON UPDATE CASCADE ON DELETE CASCADE, suffix text, price numeric);
      CREATE TABLE price_snapshot_items(id int);
      GRANT ALL ON products, product_variants TO authenticated;
      CREATE PUBLICATION supabase_realtime FOR TABLE products, product_variants, price_snapshot_items;`);
    for (const name of ['20261229150000_catalogue_change_feed', '20261229160000_stop_row_by_row_catalogue_messages']) {
      const sql = readFileSync(new URL(`../supabase/migrations/${name}.sql`, import.meta.url), 'utf8');
      await db.exec(sql); await db.exec(sql);
    }
  }, 60000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => { await db.exec("DELETE FROM products; UPDATE approved SET ok=true; INSERT INTO products SELECT 'P'||i, 1 FROM generate_series(1,60) i; INSERT INTO product_variants SELECT sku, 'X', 1 FROM products; TRUNCATE catalogue_changes;"); });

  it('publishes only the feed', async () => {
    expect((await db.query<any>("select tablename from pg_publication_tables where pubname='supabase_realtime'")).rows).toEqual([{ tablename: 'catalogue_changes' }]);
  });
  it('writes one row per statement, naming up to 50 codes', async () => {
    await db.exec("SET ROLE authenticated");
    try {
      await db.exec("UPDATE products SET price=2 WHERE sku IN ('P1','P2')");
      await db.exec("UPDATE product_variants SET price=2");
      await db.exec("UPDATE products SET price=3 WHERE sku='none'");
      expect(await feed()).toEqual([['P1', 'P2'], null]);
      await expect(db.exec("INSERT INTO catalogue_changes(skus) VALUES('{}')")).rejects.toThrow(/permission denied/);
      await db.exec('RESET ROLE; UPDATE approved SET ok=false; SET ROLE authenticated;');
      expect(await feed()).toEqual([]);
    } finally { await db.exec('RESET ROLE'); }
  });
  it('names both codes of a rename and the code of a deletion, and drops old rows', async () => {
    await db.exec("INSERT INTO catalogue_changes(skus, created_at) VALUES('{OLD}', now() - interval '2 hours')");
    await db.exec("UPDATE products SET sku='NEW' WHERE sku='P1'");
    await db.exec("DELETE FROM products WHERE sku='P2'");
    const rows = await feed();
    expect(rows).toContainEqual(['NEW', 'P1']);
    expect(rows).toContainEqual(['P2']);
    expect(rows).not.toContainEqual(['OLD']);
  });
});
