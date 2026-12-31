import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BACKUP_TABLE_REGISTRY } from '../../lib/backupConfig';
import { CENTRAL, USERS, migrationsSql, useAppDatabase } from '../support/appDatabase';

const CUSTOMER = '40000000-0000-4000-8000-000000000001';
const id = (n: number) => `60000000-0000-4000-8000-00000000000${n}`;
/** Column that says whether each seeded row belongs to order O1 or stands alone. */
const LINKED_TABLES = {
  production_batches: 'id', batch_stage_history: 'batch_id', consignments: 'code', consignment_lines: 'cord_color', consignment_events: 'event_type',
  consignment_allocations: 'production_batch_id', repair_items: 'code', inventory_events: 'reason',
};
const BATCH = "id, order_id, sku, quantity, current_stage";
const app = useAppDatabase(`
  insert into products(sku, prefix, category, selling_price) values ('RN001', 'RN', 'Δαχτυλίδι', 10), ('RN002', 'RN', 'Δαχτυλίδι', 12);
  insert into orders(id, customer_name, seller_id, status, items) values ('O1', 'Πελάτης', '${USERS.seller}', 'Pending', '[]');
  insert into production_batches(${BATCH}) values ('linked', 'O1', 'RN001', 1, 'Waxing'), ('standalone', null, 'RN001', 1, 'Waxing');
  insert into batch_stage_history(batch_id, to_stage) values ('linked', 'Waxing'), ('standalone', 'Waxing');
  insert into customers(id, full_name) values ('${CUSTOMER}', 'Πελάτης');
  insert into order_shipments(order_id, shipment_number) values ('O1', 1);
  insert into inventory_reservations(order_id, order_line_id, product_sku, warehouse_id, initial_quantity, quantity) values ('O1', 'L1', 'RN001', '${CENTRAL}', 1, 1);
  insert into consignments(id, code, customer_id, source_warehouse_id, source_order_id) values
    ('${id(1)}', 'linked', '${CUSTOMER}', '${CENTRAL}', 'O1'), ('${id(2)}', 'standalone', '${CUSTOMER}', '${CENTRAL}', null);
  insert into consignment_lines(id, consignment_id, order_line_id, product_sku, quantity, cord_color) values
    ('${id(1)}', '${id(1)}', 'L1', 'RN001', 1, 'linked'), ('${id(2)}', '${id(2)}', null, 'RN001', 1, 'standalone');
  insert into consignment_events(consignment_id, consignment_line_id, event_type) values ('${id(1)}', '${id(1)}', 'linked'), ('${id(2)}', '${id(2)}', 'standalone');
  insert into consignment_allocations(consignment_line_id, production_batch_id, quantity) values ('${id(1)}', 'linked', 1), ('${id(2)}', 'standalone', 1);
  insert into repair_intakes(id, code, customer_id) values ('${id(1)}', 'I1', '${CUSTOMER}');
  insert into repair_items(code, intake_id, customer_id, origin_type, source_order_id, source_order_line_id, description) values
    ('linked', '${id(1)}', '${CUSTOMER}', 'recorded_sale', 'O1', 'L1', 'x'), ('standalone', '${id(1)}', '${CUSTOMER}', 'legacy_own', null, null, 'x');
  insert into inventory_events(operation_type, product_sku, warehouse_id, on_hand_delta, on_hand_after, reserved_after, reference_type, reference_id, reason, idempotency_key) values
    ('order_reservation', 'RN001', '${CENTRAL}', 0, 0, 0, 'order', 'O1', 'linked', 'e1'), ('shipment_issue', 'RN001', '${CENTRAL}', 0, 0, 0, 'shipment_item', 'S1', 'linked', 'e2'),
    ('adjustment', 'RN001', '${CENTRAL}', 0, 0, 0, 'production_batch', 'linked', 'linked', 'e3'), ('adjustment', 'RN001', '${CENTRAL}', 0, 0, 0, 'manual_adjustment', 'A1', 'standalone', 'e4');
  insert into product_stock(product_sku, quantity) values ('RN001', 1);
  insert into audit_logs(action) values ('x');
  insert into realtime.messages(topic, extension) values ('ilios:staff-live-activity', 'broadcast');
`);
const count = (table: string) => app.value<number>(`select count(*)::int from ${table}`);

/** Signed-in screens call these; nobody else may. */
const LOCKED_RPCS = [
  'save_order_with_inventory_v1', 'release_order_inventory_v1', 'set_order_status_with_inventory_v1', 'delete_order_with_inventory_v1',
  'adjust_inventory_stock_v1', 'batch_adjust_inventory_stock_v1', 'transfer_inventory_stock_v1', 'set_inventory_reorder_policy_v1',
  'receive_supplier_order_inventory_v1', 'convert_offer_to_order_v1', 'delete_production_batch_inventory_v1',
  'revert_order_production_inventory_v1', 'dispatch_order_to_production_inventory_v1', 'resolve_inventory_reconciliation_issue_v1',
  'assert_product_inventory_retirable_v1', 'post_inventory_entries_v1', 'reverse_inventory_event_v1', 'create_partial_shipment_v2',
  'revert_partial_shipment_v2', 'delete_production_batch_from_order_v1', 'start_inventory_count_session_v1', 'get_inventory_count_session_v1',
  'search_inventory_count_targets_v1', 'get_inventory_count_target_v1', 'post_inventory_count_batch_v1',
  'complete_inventory_count_session_v1', 'abandon_inventory_count_session_v1',
  'create_bulk_consignments_v1', 'handoff_consignment_v1', 'settle_consignment_sale_v1', 'record_consignment_payment_v1',
  'receive_consignment_return_v1', 'route_consignment_return_v1', 'reverse_consignment_settlement_v1', 'reverse_consignment_return_v1',
  'cancel_consignment_v1', 'update_pending_consignment_v1', 'create_consignment_legal_draft_v1', 'get_consignment_inventory_reconciliation_v1',
  'create_repair_intake_v1', 'complete_repair_quality_check_v1', 'mark_repair_delivered_v1', 'record_repair_cost_line_v1',
  'set_repair_charge_v1', 'create_repair_attachment_slot_v1', 'create_repair_legal_draft_v1', 'archive_repair_item_v1',
  'delete_repair_item_v1', 'complete_repair_production_v1', 'remove_repair_from_production_v1', 'return_repair_to_production_v1',
  'get_erp_products_by_skus', 'get_seller_catalog_v1', 'preview_legal_numbering_alignment', 'apply_legal_archive_reindex_batch',
  'has_inspection_exit_pin', 'set_inspection_exit_pin', 'verify_inspection_exit_pin',
];

describe('database access rules', () => {
  it('gives anonymous callers no table and no business function', async () => {
    expect(await app.rows(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p')
      and has_table_privilege('anon', c.oid, 'select, insert, update, delete, truncate')`)).toEqual([]);
    const rights = await app.rows<{ name: string; anon: boolean; signed_in: boolean }>(`select proname::text as name,
      bool_or(has_function_privilege('anon', oid, 'execute')) anon, bool_and(has_function_privilege('authenticated', oid, 'execute')) signed_in
      from pg_proc where pronamespace = 'public'::regnamespace and proname = any($1) group by 1`, [LOCKED_RPCS]);
    expect(rights.map((row) => row.name).sort()).toEqual([...LOCKED_RPCS].sort());
    expect(rights.filter((row) => row.anon || !row.signed_in)).toEqual([]);

    await app.asAnon();
    expect((await app.refused('select * from orders')).code).toBe('42501');
    expect((await app.refused('delete from orders')).code).toBe('42501');
  });

  it('protects every table created by a migration with row level security', async () => {
    const created = [...migrationsSql().matchAll(/create table (?:if not exists )?public\.(\w+)/gi)].map((match) => match[1].toLowerCase());
    expect(created.length).toBeGreaterThan(50);
    expect(await app.rows(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity and relname = any($1)`,
      [created])).toEqual([]);
  });

  it('makes views respect the caller, and pins the search path of privileged functions', async () => {
    expect(await app.rows(`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind = 'v'
      and not coalesce(reloptions::text ~ 'security_invoker=(true|on)', false)`)).toEqual([]);
    const unpinned = await app.rows<{ proname: string }>(`select proname::text from pg_proc where pronamespace in ('public'::regnamespace, 'private'::regnamespace)
      and prosecdef and not coalesce(proconfig::text ~ 'search_path', false) order by 1`);
    // The three functions that predate the migrations and are only stand-ins here.
    expect(unpinned.map((row) => row.proname)).toEqual(['handle_new_user', 'sync_delivery_state_from_order', 'sync_order_batches']);
  });

  it('keeps internal inventory helpers, batch rebuild and backup restore away from signed-in users', async () => {
    expect(await app.rows(`select oid::regprocedure::text from pg_proc where has_function_privilege('authenticated', oid, 'execute') and (
      (pronamespace = 'private'::regnamespace and proname in ('save_order_with_inventory_core', 'release_order_reservations_core',
        'restore_legacy_inventory_batch_core', 'consume_inventory_reservation_for_shipment', 'restore_inventory_reservation_for_shipment', 'consignment_draw_line_stock'))
      or (pronamespace = 'public'::regnamespace and (proname like 'backup\\_%' or proname in ('sync_order_batches', 'sync_delivery_state_from_order', 'handle_new_user'))))`)).toEqual([]);
    const backup = await app.rows<{ proname: string; ok: boolean }>(`select proname::text, has_function_privilege('service_role', oid, 'execute') ok
      from pg_proc where pronamespace = 'public'::regnamespace and proname in ('backup_schema_inventory', 'backup_stage_restore', 'backup_apply_restore')`);
    expect(backup).toHaveLength(3);
    expect(backup.every((row) => row.ok)).toBe(true);
  });

  it('shows an unapproved account nothing but its own profile', async () => {
    await app.as('pending');
    for (const table of ['orders', 'products', 'inventory_balances', 'product_stock', 'audit_logs', 'production_batches']) expect(await count(table)).toBe(0);
    expect(await app.rows('select id from profiles')).toEqual([{ id: USERS.pending }]);
    await app.exec('delete from products');
    expect((await app.refused("select private.assert_inventory_role(array['admin','user'])")).code).toBe('42501');
    expect((await app.refused("select get_erp_products_by_skus(array['RN001'])")).code).toBe('42501');
    await app.asOwner();
    expect(await count("products where sku like 'RN%'")).toBe(2);
  });

  it('hides orders and everything linked to them from store staff, but not standalone work', async () => {
    await app.exec("select set_config('test.topic', 'ilios:staff-live-activity', true)");
    await app.as('store');
    expect(await count('orders')).toBe(0);
    expect(await count('realtime.messages')).toBe(0);
    for (const table of ['order_shipments', 'inventory_reservations', 'audit_logs']) expect(await count(table), table).toBe(0);
    for (const [table, label] of Object.entries(LINKED_TABLES)) {
      expect(await app.rows(`select distinct ${label} as belongs from ${table}`), table).toEqual([{ belongs: 'standalone' }]);
    }
    expect((await app.refused("insert into orders(id, status) values ('O2', 'Pending')")).code).toBe('42501');
    expect((await app.refused("select delete_order_with_inventory_v1('O1', 'key')")).code).toBe('42501');
    await app.as('admin');
    expect(await app.rows('select id from orders')).toEqual([{ id: 'O1' }]);
    for (const [table, label] of Object.entries(LINKED_TABLES)) {
      expect((await app.rows(`select distinct ${label} as belongs from ${table} order by 1`)).map((row) => row.belongs), table).toEqual(['linked', 'standalone']);
    }
    expect(await count('realtime.messages')).toBe(1);
  });

  it('lets a seller reach the orders but not delete them or read product_stock', async () => {
    await app.as('seller');
    expect(await count('orders')).toBe(1);
    expect(await count('product_stock')).toBe(0);
    expect((await app.refused("select delete_order_with_inventory_v1('O1', 'key')")).code).toBe('42501');
  });
});

describe('catalogue functions', () => {
  it('return only the requested products, at most 100 at a time', async () => {
    await app.as('store');
    const result = await app.value("select get_erp_products_by_skus(array[' RN001 ', 'RN001', 'NONE'])");
    expect(result.products.map((product: any) => product.sku)).toEqual(['RN001']);
    const tooMany = Array.from({ length: 101 }, (_, i) => `S${i}`);
    expect((await app.refused('select get_erp_products_by_skus($1)', [tooMany])).code).toBe('22023');
    expect((await app.refused("select get_erp_products_by_skus('{}')")).code).toBe('22023');
    expect((await app.refused('select get_seller_catalog_v1()')).code).toBe('42501');

    await app.as('seller');
    expect((await app.refused('select get_seller_catalog_v1($1)', [tooMany])).code).toBe('22023');
    const catalogue = await app.value('select get_seller_catalog_v1()');
    // The reserved legal codes 000 and 001 are never offered for sale, nor are costs sent.
    expect(catalogue.products.map((product: any) => product.sku)).toEqual(['RN001', 'RN002']);
    expect(JSON.stringify(catalogue)).not.toMatch(/supplier|labor|cost|active_price/);
  });

  it('carry product sets to the ERP and the seller app', async () => {
    const group = '20000000-0000-4000-8000-000000000001';
    await app.as('admin');
    await app.exec(`insert into product_link_members(group_id, product_sku, position) values ('${group}', 'RN001', 0), ('${group}', 'RN002', 1)`);
    const erp = await app.value("select get_erp_products_by_skus(array['RN001'])");
    expect(erp.product_link_members.map((member: any) => member.product_sku)).toEqual(['RN001', 'RN002']);
    const seller = await app.value("select get_seller_catalog_v1(array['RN002'])");
    expect(seller.products[0].link_groups).toEqual([{ group_id: group, position: 1 }]);
  });

  it('renames a mold on every product that uses it', async () => {
    await app.exec("insert into molds(code) values ('L1'); insert into product_molds(product_sku, mold_code) values ('RN001', 'L1'); update molds set code = 'L2' where code = 'L1'");
    expect(await app.rows('select mold_code from product_molds')).toEqual([{ mold_code: 'L2' }]);
  });
});

describe('change feed and backup coverage', () => {
  it('publishes product sets with full old rows, so removals reach open screens', async () => {
    expect(await app.value("select count(*)::int from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'product_link_members'")).toBe(1);
    expect(await app.value("select relreplident::text from pg_class where oid = 'product_link_members'::regclass")).toBe('f');
  });

  it('backs up product sets right after the products they belong to', () => {
    const worker = readFileSync('worker/worker.js', 'utf8');
    expect(worker).toMatch(/'products',\s*'product_link_members',/);
    expect(BACKUP_TABLE_REGISTRY.some((entry) => entry.table === 'product_link_members')).toBe(true);
  });

  it('stores repair photos in a private bucket', async () => {
    expect(await app.rows("select public from storage.buckets where id = 'repair-attachments'")).toEqual([{ public: false }]);
  });
});

