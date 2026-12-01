import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const migration = readFileSync('supabase/migrations/20261201090420_store_order_access.sql', 'utf8');
const orderTables = [
  'orders', 'order_delivery_plans', 'order_delivery_reminders',
  'order_delivery_plans_backup_20260317', 'order_delivery_reminders_backup_20260317',
  'order_shipments', 'order_shipment_items', 'inventory_reservations',
  'inventory_shipment_allocations', 'supplier_orders', 'offers', 'audit_logs', 'stock_movements',
];
const relatedTables = {
  production_batches: "order_id text",
  batch_stage_history: "batch_id text",
  consignments: "source_order_id text",
  consignment_lines: "order_line_id text",
  consignment_events: "consignment_line_id text",
  consignment_allocations: "production_batch_id text",
  repair_items: "source_order_id text, source_order_line_id text",
  inventory_events: "reference_type text, reference_id text, operation_type text",
};

let db: PGlite;

async function as(role: 'user' | 'admin' | 'seller') {
  await db.exec(`RESET ROLE; SELECT set_config('test.app_role', '${role}', false); SET ROLE authenticated;`);
}

async function ids(table: string) {
  return (await db.query<{ id: string }>(`select id from ${table} order by id`)).rows.map(({ id }) => id);
}

describe('store order permissions', () => {
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`
      create role authenticated;
      create schema private;
      create schema realtime;
      grant usage on schema private, realtime to authenticated;
      create function private.current_app_role() returns text language sql stable as $$
        select current_setting('test.app_role', true)
      $$;
      create function private.assert_inventory_role(allowed text[]) returns void language plpgsql as $$
      begin
        if not (private.current_app_role() = any(allowed)) then
          raise exception 'permission denied' using errcode = '42501';
        end if;
      end $$;
      create function realtime.topic() returns text language sql stable as $$
        select current_setting('test.topic', true)
      $$;
      create table realtime.messages(id text, extension text);
      alter table realtime.messages enable row level security;
      insert into realtime.messages values ('collaboration', 'broadcast');
      grant select, insert on realtime.messages to authenticated;
      select set_config('test.topic', 'ilios:staff-live-activity', false);
    `);

    for (const [table, columns] of [
      ...orderTables.map((table) => [table, '']),
      ...Object.entries(relatedTables),
    ]) {
      await db.exec(`
        create table ${table}(id text primary key${columns ? `, ${columns}` : ''});
        alter table ${table} enable row level security;
        create policy existing_access on ${table} for all to authenticated using (true);
        grant all on ${table} to authenticated;
      `);
    }

    const orderFunctions = migration.matchAll(/^    '((?:private|public)\.\w+)\(([^)]*)\)'/gm);
    for (const [, fn, args] of orderFunctions) {
      const allowedRoles = fn === 'private.save_order_with_inventory_core' ? "'admin', 'user', 'seller'" : "'admin', 'user'";
      await db.exec(`
        create function ${fn}(${args}) returns text language plpgsql security definer as $$
        begin
          PERFORM private.assert_inventory_role(ARRAY[${allowedRoles}]);
          return 'ok';
        end $$;
      `);
    }

    await db.exec(`
      insert into orders values ('O1');
      insert into order_shipments values ('S1');
      insert into inventory_reservations values ('R1');
      insert into production_batches values ('linked', 'O1'), ('standalone', null);
      insert into batch_stage_history values ('linked', 'linked'), ('standalone', 'standalone');
      insert into consignments values ('linked', 'O1'), ('standalone', null);
      insert into consignment_lines values ('linked', 'O1-line'), ('standalone', null);
      insert into consignment_events values ('linked', 'linked'), ('standalone', 'standalone');
      insert into consignment_allocations values ('linked', 'linked'), ('standalone', 'standalone');
      insert into repair_items values ('linked', 'O1', 'O1-line'), ('standalone', null, null);
      insert into inventory_events values
        ('linked', 'order', 'O1', 'order_reservation'),
        ('shipment', 'shipment_item', 'S1', 'shipment_issue'),
        ('batch', 'production_batch', 'linked', 'adjustment'),
        ('standalone', 'manual_adjustment', 'A1', 'adjustment');
    `);
    await db.exec(migration);
  }, 30_000);

  afterAll(async () => { await db?.close(); });

  it('hides order rows and linked detail while allowing standalone store work', async () => {
    await as('user');
    for (const table of ['orders', 'order_shipments', 'inventory_reservations', 'realtime.messages']) {
      expect(await ids(table)).toEqual([]);
    }
    for (const table of Object.keys(relatedTables)) {
      expect(await ids(table)).toEqual(['standalone']);
    }
    await expect(db.exec("insert into orders values ('O2')")).rejects.toMatchObject({ code: '42501' });
    await expect(db.query("select private.save_order_with_inventory_core('{}'::jsonb, 'test')")).rejects.toMatchObject({ code: '42501' });
    await expect(db.query("select public.delete_order_with_inventory_v1('O1', 'test')")).rejects.toMatchObject({ code: '42501' });
  });

  it('composes with existing admin and seller permissions', async () => {
    await as('admin');
    expect(await ids('orders')).toEqual(['O1']);
    expect(await ids('production_batches')).toEqual(['linked', 'standalone']);
    expect(await ids('realtime.messages')).toEqual(['collaboration']);
    await expect(db.query("select public.delete_order_with_inventory_v1('O1', 'test')")).resolves.toBeDefined();
    await as('seller');
    expect(await ids('orders')).toEqual(['O1']);
    await expect(db.query("select private.save_order_with_inventory_core('{}'::jsonb, 'test')")).resolves.toBeDefined();
    await expect(db.query("select public.delete_order_with_inventory_v1('O1', 'test')")).rejects.toMatchObject({ code: '42501' });
  });
});
