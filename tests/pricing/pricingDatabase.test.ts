import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, afterAll, describe, expect, it } from 'vitest';
import { buildCatalogueRepricing, type PricingCatalogSnapshot } from '../../utils/catalogRepricing';

const actor = '30000000-0000-4000-8000-000000000001';
let db: PGlite;
const snapshot = async () => (await db.query<{ data: PricingCatalogSnapshot }>('select public.pricing_catalog_snapshot_v1() data')).rows[0].data;
const apply = (fingerprint: string, rows: any[], replaceManualSelling = false) => db.query('select public.apply_pricing_recalculation_v2($1, $2, $3) data', [fingerprint, rows, replaceManualSelling]);

describe('pricing PostgreSQL transaction and policy validation', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
      CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT ''${actor}''::uuid';
      CREATE TABLE profiles(id uuid PRIMARY KEY, role text, is_approved boolean);
      INSERT INTO profiles VALUES ('${actor}', 'admin', true);
      CREATE TABLE global_settings(id integer PRIMARY KEY, silver_price_gram numeric);
      CREATE TABLE products(sku text PRIMARY KEY, weight_g numeric, secondary_weight_g numeric, gender text DEFAULT 'Women', production_type text DEFAULT 'InHouse', plating_type text DEFAULT 'None', is_component boolean DEFAULT false, skip_casting boolean DEFAULT false,
        active_price numeric, draft_price numeric, selling_price numeric, selling_price_manual_override boolean DEFAULT false,
        labor_casting numeric DEFAULT 0, labor_casting_manual_override boolean DEFAULT false,
        labor_technician numeric DEFAULT 0, labor_technician_manual_override boolean DEFAULT false,
        labor_plating_x numeric DEFAULT 0, labor_plating_x_manual_override boolean DEFAULT false,
        labor_plating_d numeric DEFAULT 0, labor_plating_d_manual_override boolean DEFAULT false);
      CREATE TABLE product_variants(product_sku text REFERENCES products, suffix text, active_price numeric, selling_price numeric, selling_price_manual_override boolean DEFAULT false, PRIMARY KEY(product_sku,suffix));
      CREATE TABLE recipes(id integer PRIMARY KEY, parent_sku text, type text, material_id text, component_sku text, quantity numeric);
      CREATE TABLE materials(id text PRIMARY KEY, cost_per_unit numeric);
      CREATE TABLE orders(id integer PRIMARY KEY, price_at_order numeric);
      GRANT USAGE ON SCHEMA public, auth TO authenticated, service_role;
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated, service_role;
    `);
    await db.exec(readFileSync(new URL('../../supabase/migrations/20260930193005_configurable_pricing_rules.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../../supabase/migrations/20260930201149_protect_pricing_policy_edits.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../../supabase/migrations/20260930202430_explicit_manual_price_replacement.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../../supabase/migrations/20261229120000_wholesale_pricing_method.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../../supabase/migrations/20261229082547_wholesale_price_locks.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../../supabase/migrations/20261229130000_wholesale_changes_in_bulk.sql', import.meta.url), 'utf8'));
    await db.exec(readFileSync(new URL('../../supabase/migrations/20261229140000_pricing_recalculation_in_bulk.sql', import.meta.url), 'utf8'));
  }, 60000);
  beforeEach(async () => {
    await db.exec(`RESET ROLE; DELETE FROM pricing_recalculation_runs; DELETE FROM product_variants; DELETE FROM products; DELETE FROM global_settings; DELETE FROM recipes; DELETE FROM materials; DELETE FROM orders;
      UPDATE profiles SET role='admin', is_approved=true;
      INSERT INTO global_settings(id,silver_price_gram) VALUES(1,1);
      INSERT INTO products(sku,weight_g,active_price,draft_price,selling_price,labor_casting,labor_technician) VALUES('RN1',10,16.5,16.5,43,1.5,5);
      INSERT INTO product_variants VALUES('RN1','',16.5,43,false), ('RN1','X',16.5,70,true);
      INSERT INTO orders VALUES(1,43);`);
  });
  it('keeps individual locks during manual replacement and still updates cost', async () => {
    await db.exec("update products set wholesale_locked_suffixes = array['X']");
    const s = await snapshot();
    const plan = buildCatalogueRepricing(s, { replaceManualSelling: true });
    expect(plan.lockedCodes).toEqual(['RN1X']);
    expect(plan.rows.find(row => row.suffix === 'X')?.values).not.toHaveProperty('selling_price');
    await apply(s.fingerprint, plan.rows.map(({ sku, suffix, values }) => ({ sku, suffix, values })), true);
    const after = await snapshot();
    expect(after.variants.find(v => v.suffix === 'X')).toMatchObject({ selling_price_manual_override: true });
    expect(Number(after.variants.find(v => v.suffix === 'X')?.selling_price)).toBe(70);
    expect(Number(after.variants.find(v => v.suffix === 'X')?.active_price)).not.toBe(16.5);
  });
  it('rolls back stale bulk edits, distinguishes empty suffix from master and protects restores', async () => {
    const write = (restoring = false) => db.query('select apply_wholesale_changes($1,$2) n', [
      [{ sku: 'RN1', suffix: null, previous: 43, manual: false, price: 99 },
       { sku: 'RN1', suffix: '', previous: 43, manual: false, price: 95 }], restoring]);
    await db.exec("update products set wholesale_locked_suffixes = array['']");
    await expect(write()).rejects.toThrow(/Κλειδωμένος/);
    expect(Number((await snapshot()).products[0].selling_price)).toBe(43);
    expect((await write(true)).rows[0]).toMatchObject({ n: 1 });
    expect(Number((await snapshot()).variants.find(v => v.suffix === '')?.selling_price)).toBe(43);
    await db.exec("update products set wholesale_locked = true");
    expect((await write(true)).rows[0]).toMatchObject({ n: 0 });
    const plan = buildCatalogueRepricing(await snapshot(), { replaceManualSelling: true });
    expect(plan.lockedCodes).toHaveLength(3);
    expect(plan.rows.every(row => row.values.selling_price === undefined)).toBe(true);
  });
  it('updates cost across a whole catalogue in one call, leaving wholesale prices alone', async () => {
    await db.exec(`INSERT INTO products(sku,weight_g,active_price,draft_price,selling_price) SELECT 'BK'||i, 10, 1, 1, 10 FROM generate_series(1,1000) i;
      INSERT INTO product_variants SELECT 'BK'||i, s, 1, 20, false FROM generate_series(1,1000) i, unnest(ARRAY['','P','X']) s;`);
    const s = await snapshot(); const { rows } = buildCatalogueRepricing(s, { costOnly: true });
    expect(rows.every(row => row.values.selling_price === undefined)).toBe(true);
    const list = rows.map(({ sku, suffix, values }) => ({ sku, suffix, values }));
    await expect(apply(s.fingerprint, [...list, { sku: 'GONE', suffix: null, values: { active_price: 1 } }])).rejects.toThrow('βασικός');
    await expect(apply(s.fingerprint, [...list, { sku: 'RN1', suffix: 'NONE', values: { active_price: 1 } }])).rejects.toThrow('παραλλαγή');
    expect((await snapshot()).fingerprint).toBe(s.fingerprint);
    await db.exec('SET ROLE authenticated');
    try { expect(((await apply(s.fingerprint, list)).rows[0] as any).data).toMatchObject({ masters: 1001, variants: 3002 }); } finally { await db.exec('RESET ROLE'); }
    const after = await snapshot();
    expect(buildCatalogueRepricing(after, { costOnly: true }).rows).toEqual([]);
    expect(after.variants.map(v => [v.selling_price, v.selling_price_manual_override])).toEqual(s.variants.map(v => [v.selling_price, v.selling_price_manual_override]));
    const run = (await db.query<any>('select before_values from pricing_recalculation_runs')).rows[0].before_values;
    expect(run).toHaveLength(4003);
    expect(run.find((r: any) => r.sku === 'BK7' && r.suffix === '').values).toEqual({ active_price: 1 });
  });
  it('checks original values and manual state before returning a changed price to automatic', async () => {
    const change = (manual: boolean) => db.query('select apply_wholesale_changes($1)', [
      [{ sku: 'RN1', suffix: 'X', previous: 70, manual, price: 54 }]]);
    await expect(change(false)).rejects.toThrow(/άλλαξε/);
    await change(true);
    const x = (await snapshot()).variants.find(v => v.suffix === 'X')!;
    expect(x.selling_price_manual_override).toBe(false);
    expect(Number(x.selling_price)).toBe(54);
  });
  it('changes a whole catalogue in one call, all or nothing, and refuses duplicates', async () => {
    await db.exec(`INSERT INTO products(sku,selling_price) SELECT 'BK'||i, 10 FROM generate_series(1,2000) i;
      INSERT INTO product_variants SELECT 'BK'||i, s, 5, 20, false FROM generate_series(1,2000) i, unnest(ARRAY['','P','X']) s;`);
    const rows = Array.from({ length: 2000 }, (_, i) => ['', 'P', 'X'].map(suffix => ({ sku: `BK${i + 1}`, suffix, previous: 20, manual: false, price: 25 }))).flat();
    const write = (list: unknown[]) => db.query<{ n: number }>('select apply_wholesale_changes($1) n', [list]);
    const at25 = async () => Number((await db.query<any>('select count(*) n from product_variants where selling_price=25')).rows[0].n);
    await expect(write([...rows, { sku: 'RN1', suffix: 'X', previous: 1, manual: true, price: 9 }])).rejects.toThrow(/RN1X άλλαξε/);
    await expect(write([...rows, { sku: 'RN1', suffix: 'NONE', previous: 0, manual: false, price: 9 }])).rejects.toThrow(/άλλαξε/);
    await expect(write([...rows, { sku: 'GONE', suffix: null, previous: 0, manual: false, price: 9 }])).rejects.toThrow(/μη διαθέσιμος/);
    await expect(write([...rows, rows[0]])).rejects.toThrow(/Διπλότυπες/);
    await expect(write([...rows, { ...rows[0], sku: 'RN1', price: -1 }])).rejects.toThrow(/Μη έγκυρη τιμή/);
    expect(await at25()).toBe(0);
    await db.exec('SET ROLE authenticated');
    try { expect((await write(rows)).rows[0].n).toBe(6000); } finally { await db.exec('RESET ROLE'); }
    expect(await at25()).toBe(6000);
    expect(Number((await db.query<any>("select count(*) n from products where sku like 'BK%' and selling_price=10")).rows[0].n)).toBe(2000);
  });
  afterAll(async () => { await db?.close(); });
  it('updates the master and every variant atomically, stores exact recovery values and leaves orders alone', async () => {
    const s = await snapshot(); const plan = buildCatalogueRepricing(s);
    const result = await apply(s.fingerprint, plan.rows.map(({ sku, suffix, values }) => ({ sku, suffix, values })));
    expect((result.rows[0] as any).data).toMatchObject({ masters: 1, variants: 2 });
    const updated = await snapshot();
    expect(Number(updated.products[0].labor_casting)).toBe(2);
    expect(Number(updated.products[0].selling_price)).toBe(44);
    expect(Number(updated.variants.find(v => v.suffix === '')?.selling_price)).toBe(44);
    expect(Number(updated.variants.find(v => v.suffix === 'X')?.selling_price)).toBe(70);
    const recovery = (await db.query<any>('select before_values from pricing_recalculation_runs')).rows[0].before_values;
    expect(recovery.find((r: any) => r.suffix === null).values).toMatchObject({ selling_price: 43, labor_casting: 1.5 });
    expect(Number((await db.query<any>('select price_at_order from orders')).rows[0].price_at_order)).toBe(43);
  });
  it('rolls back an earlier valid master update if a later variant targets a manual price', async () => {
    const s = await snapshot();
    await expect(apply(s.fingerprint, [{ sku: 'RN1', suffix: null, values: { selling_price: 44 } }, { sku: 'RN1', suffix: 'X', values: { selling_price: 90 } }])).rejects.toThrow('χειροκίνητη');
    expect(Number((await snapshot()).products[0].selling_price)).toBe(43);
    expect((await db.query<any>('select count(*) n from pricing_recalculation_runs')).rows[0].n).toBe(0);
  });
  it('explicitly replaces master and variant manual selling prices, clears flags and saves both for recovery', async () => {
    await db.exec(`UPDATE products SET selling_price_manual_override=true, labor_casting_manual_override=true`);
    const s = await snapshot();
    const plan = buildCatalogueRepricing(s, { replaceManualSelling: true });
    await db.exec('SET ROLE authenticated');
    try { await apply(s.fingerprint, plan.rows.map(({ sku, suffix, values }) => ({ sku, suffix, values })), true); }
    finally { await db.exec('RESET ROLE'); }
    const updated = await snapshot();
    expect(updated.products[0].selling_price_manual_override).toBe(false);
    expect(Number(updated.products[0].selling_price)).toBe(43);
    expect(Number(updated.products[0].labor_casting)).toBe(1.5);
    expect(updated.products[0].labor_casting_manual_override).toBe(true);
    expect(updated.variants.find(v => v.suffix === 'X')?.selling_price_manual_override).toBe(false);
    expect(Number(updated.variants.find(v => v.suffix === 'X')?.selling_price)).toBe(43);
    const recovery = (await db.query<any>('select before_values,after_values from pricing_recalculation_runs')).rows[0];
    expect(recovery.before_values.find((r: any) => r.suffix === null).values).toMatchObject({ selling_price: 43, selling_price_manual_override: true });
    expect(recovery.before_values.find((r: any) => r.suffix === 'X').values).toMatchObject({ selling_price: 70, selling_price_manual_override: true });
    expect(recovery.after_values.find((r: any) => r.suffix === 'X').values).toMatchObject({ selling_price: 43, selling_price_manual_override: false });
  });
  it('does not bypass manual labor protection when replacing manual selling prices', async () => {
    await db.exec('UPDATE products SET labor_casting_manual_override=true');
    const s = await snapshot();
    await expect(apply(s.fingerprint, [{ sku: 'RN1', suffix: 'X', values: { selling_price: 44 } }, { sku: 'RN1', suffix: null, values: { labor_casting: 2 } }], true)).rejects.toThrow('χειροκίνητη');
    expect(Number((await snapshot()).variants.find(v => v.suffix === 'X')?.selling_price)).toBe(70);
    expect((await db.query<any>('select count(*) n from pricing_recalculation_runs')).rows[0].n).toBe(0);
  });
  it('requires explicit replacement and never accepts caller-written override flags', async () => {
    const s = await snapshot();
    await expect(db.query('select public.apply_pricing_recalculation_v2($1,$2) data', [s.fingerprint, [{ sku: 'RN1', suffix: 'X', values: { selling_price: 44 } }]])).rejects.toThrow('χειροκίνητη');
    await expect(apply(s.fingerprint, [{ sku: 'RN1', suffix: 'X', values: { selling_price: 44, selling_price_manual_override: false } }], true)).rejects.toThrow();
    await expect(db.query('select public.apply_pricing_recalculation_v2($1,$2,null)', [s.fingerprint, [{ sku: 'RN1', suffix: 'X', values: { selling_price: 44 } }]])).rejects.toThrow('explicit');
  });
  it('rejects stale previews after a concurrent settings or recipe change', async () => {
    const s = await snapshot();
    await db.exec(`UPDATE global_settings SET pricing_rules='{"casting_rate":0.3}'`);
    await expect(apply(s.fingerprint, [{ sku: 'RN1', suffix: null, values: { selling_price: 44 } }])).rejects.toThrow('δεδομένα άλλαξαν');
    const fresh = await snapshot();
    await db.exec(`INSERT INTO recipes VALUES(1,'RN1','component',null,'RN1',1)`);
    await expect(apply(fresh.fingerprint, [{ sku: 'RN1', suffix: null, values: { selling_price: 44 } }])).rejects.toThrow('δεδομένα άλλαξαν');
  });
  it('rejects duplicates, unknown fields, invalid values and service rows', async () => {
    const s = await snapshot();
    for (const rows of [
      [{ sku: 'RN1', suffix: null, values: { stock_qty: 5 } }],
      [{ sku: 'RN1', suffix: null, values: { selling_price: -1 } }],
      [{ sku: 'RN1', suffix: null, values: { selling_price: 44 } }, { sku: 'RN1', suffix: null, values: { selling_price: 44 } }],
      [{ sku: '000', suffix: null, values: { selling_price: 44 } }],
    ]) await expect(apply(s.fingerprint, rows)).rejects.toThrow();
    expect(Number((await snapshot()).products[0].selling_price)).toBe(43);
  });
  it('validates policy at the database boundary, including explicit zero rates', async () => {
    for (const rules of [{ casting_rate: -1 }, { casting_rate: '0.2' }, { technician_threshold_1: 5 }, { technician_threshold_3: 4 }, { retail_multiplier: 0 }, { price_rounding_step: 0.015 }, { unknown: 7 }]) {
      await expect(db.query('UPDATE global_settings SET pricing_rules=$1', [rules])).rejects.toThrow();
    }
    await db.query('UPDATE global_settings SET pricing_rules=$1', [{ casting_rate: 0, plating_rate: 0 }]);
    expect((await snapshot()).settings.pricing_rules).toEqual({ casting_rate: 0, plating_rate: 0 });
  });
  it('rejects a non-admin even when its table privileges would allow updates', async () => {
    await db.exec("UPDATE profiles SET role='user'; SET ROLE authenticated;");
    try {
      await expect(snapshot()).rejects.toThrow('διαχειριστής');
      await expect(apply('unused', [{ sku: 'RN1', suffix: 'X', values: { selling_price: 44 } }], true)).rejects.toThrow('διαχειριστής');
    } finally { await db.exec('RESET ROLE;'); }
  });
  it('protects the pricing policy even when legacy general-settings policies allow writes', async () => {
    await db.exec("UPDATE profiles SET role='user'; SET ROLE authenticated;");
    try {
      await expect(db.exec(`UPDATE global_settings SET pricing_rules='{"casting_rate":0.9}'`)).rejects.toThrow('διαχειριστής');
      await expect(db.exec('UPDATE global_settings SET silver_price_gram=2')).resolves.toBeDefined();
    } finally { await db.exec('RESET ROLE;'); }
    await db.exec("UPDATE profiles SET role='admin'; SET ROLE authenticated;");
    try { await db.exec(`UPDATE global_settings SET pricing_rules='{"casting_rate":0.3}'`); } finally { await db.exec('RESET ROLE;'); }
    expect((await snapshot()).settings.pricing_rules.casting_rate).toBe(0.3);
  });
  it('allows an approved admin through invoker permissions and enforces recovery-table RLS', async () => {
    await db.exec('SET ROLE authenticated;');
    try {
      const s = await snapshot();
      await apply(s.fingerprint, [{ sku: 'RN1', suffix: null, values: { selling_price: 44 } }]);
      expect((await db.query<any>('select count(*) n from pricing_recalculation_runs')).rows[0].n).toBe(1);
    } finally { await db.exec('RESET ROLE;'); }
    await db.exec("UPDATE profiles SET role='user'; SET ROLE authenticated;");
    try { expect((await db.query<any>('select count(*) n from pricing_recalculation_runs')).rows[0].n).toBe(0); } finally { await db.exec('RESET ROLE;'); }
  });
  it('stores a valid method for administrators only, without touching catalogue prices', async () => {
    const before = await snapshot();
    expect(before.settings.wholesale_pricing_method).toBe('ilios_formula');
    await expect(db.exec("UPDATE global_settings SET wholesale_pricing_method='other'")).rejects.toThrow();
    await expect(db.exec('UPDATE global_settings SET wholesale_pricing_method=NULL')).rejects.toThrow();
    await db.exec("UPDATE profiles SET role='user'; SET ROLE authenticated;");
    try {
      await expect(db.exec("UPDATE global_settings SET wholesale_pricing_method='cost_multiplier'")).rejects.toThrow('διαχειριστής');
      await expect(db.exec('INSERT INTO global_settings(id,silver_price_gram) VALUES(1,2) ON CONFLICT(id) DO UPDATE SET silver_price_gram=excluded.silver_price_gram')).resolves.toBeDefined();
    } finally { await db.exec('RESET ROLE;'); }
    await db.exec("UPDATE profiles SET role='admin'; SET ROLE authenticated;");
    try { await db.exec("UPDATE global_settings SET wholesale_pricing_method='cost_multiplier'"); } finally { await db.exec('RESET ROLE;'); }
    const after = await snapshot();
    expect(after.settings.wholesale_pricing_method).toBe('cost_multiplier');
    expect(after.products).toEqual(before.products);
    expect(after.variants).toEqual(before.variants);
  });
  it('rejects a preview made before the method changed, then applies exactly what the new preview shows', async () => {
    const stale = await snapshot();
    await db.exec("UPDATE global_settings SET wholesale_pricing_method='cost_multiplier'");
    const send = (s: PricingCatalogSnapshot) => apply(s.fingerprint, buildCatalogueRepricing(s).rows.map(({ sku, suffix, values }) => ({ sku, suffix, values })));
    await expect(send(stale)).rejects.toThrow('δεδομένα άλλαξαν');
    const fresh = await snapshot(); const plan = buildCatalogueRepricing(fresh);
    await send(fresh);
    const updated = await snapshot();
    // Cost 10 + 2 + 5 = 17, × 2,2 = 37,40.
    expect(Number(updated.products[0].selling_price)).toBe(37.4);
    expect(plan.rows.find(r => r.suffix === '')?.suggestedSelling).toBe(37.4);
    expect(Number(updated.variants.find(v => v.suffix === '')?.selling_price)).toBe(37.4);
    expect(Number(updated.variants.find(v => v.suffix === 'X')?.selling_price)).toBe(70);
  });
});
