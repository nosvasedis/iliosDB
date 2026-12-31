import { describe, expect, it } from 'vitest';
import { CENTRAL, CONSIGNED, SHOWROOM, USERS, useAppDatabase } from '../support/appDatabase';

const LINE = '30000000-0000-4000-8000-000000000001';
const LINE_2 = '30000000-0000-4000-8000-000000000002';
const app = useAppDatabase(`
  insert into products(sku, prefix, category, selling_price) values ('RN001', 'RN', 'Δαχτυλίδι', 10), ('RN002', 'RN', 'Δαχτυλίδι', 10);
  insert into product_variants(product_sku, suffix) values ('RN002', 'P'), ('RN002', 'X');
`);

const entry = (quantity: number, extra: object = {}) => ({ product_sku: 'RN001', variant_suffix: '', size_info: '52', warehouse_id: CENTRAL, quantity, ...extra });
const post = (kind: 'count' | 'increase', lines: object[], key: string) =>
  app.value('select post_inventory_entries_v1($1, $2::jsonb, $3, $4)', [kind, JSON.stringify(lines), 'Δοκιμή', key]);
const stock = (sku = 'RN001', size = '52', warehouse: string = CENTRAL) =>
  app.rows('select on_hand, reserved from inventory_balances where product_sku = $1 and size_info = $2 and warehouse_id = $3', [sku, size, warehouse]);
const item = (quantity: number, extra: object = {}) => ({ sku: 'RN001', variant_suffix: '', size_info: '52', quantity, price_at_order: 10, line_id: LINE, ...extra });
const order = (items: object[], extra: object = {}) => ({ id: 'O1', customer_name: 'Πελάτης', status: 'Pending', total_price: 10, items, ...extra });
const saveOrder = (value: object, key: string) => app.value('select save_order_with_inventory_v1($1::jsonb, $2)', [JSON.stringify(value), key]);
const demand = (orderId = 'O1') => app.rows(`select ordered_quantity ordered, shipped_quantity shipped, reserved_quantity reserved, outstanding_demand missing
  from inventory_order_demand_v where order_id = $1`, [orderId]);
const ship = (quantity: number, key: string, extra: object = {}) => app.value(
  'select create_partial_shipment_v2(p_order_id => $1, p_shipped_by => $2, p_items => $3::jsonb, p_idempotency_key => $4)',
  ['O1', 'Admin', JSON.stringify([item(quantity, extra)]), key]);

describe('posting stock', () => {
  it('adds and counts stock once per key, normalising the size', async () => {
    await app.as('admin');
    const first = await post('increase', [entry(5, { size_info: '16' }), entry(3)], 'k1');
    expect(first).toMatchObject({ posted_count: 2, changed_count: 2 });
    await post('increase', [entry(5, { size_info: '16' }), entry(3)], 'k1');
    expect(await stock()).toEqual([{ on_hand: 3, reserved: 0 }]);
    expect(await post('count', [entry(0)], 'k2')).toMatchObject({ counted_zero_count: 1 });
    expect(await stock()).toEqual([{ on_hand: 0, reserved: 0 }]);
    expect(await app.value("select stock_qty from products where sku = 'RN001'")).toBe(5);
    await app.asOwner();
    expect(await app.rows("select distinct private.normalize_inventory_size(v) size from unnest(array['19cm', ' 19 CM ', '19 εκ']) v")).toEqual([{ size: '19cm' }]);
  });

  it('refuses a batch as a whole when one line is wrong', async () => {
    await app.as('admin');
    for (const bad of [entry(1, { product_sku: 'NONE' }), entry(-1), entry(1, { warehouse_id: LINE })]) {
      await app.refused("select post_inventory_entries_v1('increase', $1::jsonb, 'Δοκιμή', 'bad')", [JSON.stringify([entry(5), bad])]);
    }
    await app.refused("select post_inventory_entries_v1('increase', $1::jsonb, 'Δοκιμή', 'dup')", [JSON.stringify([entry(5), entry(5)])]);
    await app.refused("select post_inventory_entries_v1('increase', '[]', 'Δοκιμή', 'empty')");
    expect(await stock()).toEqual([]);
  });

  it('is for administrators only, and balances cannot be edited around it', async () => {
    for (const user of ['seller', 'store', 'pending'] as const) {
      await app.as(user);
      expect((await app.refused("select post_inventory_entries_v1('increase', $1::jsonb, 'Δοκιμή', 'k')", [JSON.stringify([entry(5)])])).code).toBe('42501');
      expect((await app.refused('select start_inventory_count_session_v1($1, $2, $3, $4)', ['Α', 'Β', [CENTRAL], 'k'])).code).toBe('42501');
    }
    await app.as('admin');
    await post('increase', [entry(5)], 'k');
    expect((await app.refused('insert into inventory_balances(product_sku, warehouse_id, on_hand) values ($1, $2, 9)', ['RN001', SHOWROOM])).code).toBe('42501');
    await app.asOwner();
    expect((await app.refused('update inventory_balances set reserved = 6')).code).toBe('23514');
    expect((await app.refused('update inventory_balances set on_hand = -1')).code).toBe('23514');
  });

  it('cancels a movement with a new entry, once, and never rewrites history', async () => {
    await app.as('admin');
    await post('increase', [entry(5)], 'k1');
    const event = await app.value("select id from inventory_events where product_sku = 'RN001'");
    await app.value("select reverse_inventory_event_v1($1, 'Λάθος', 'r1')", [event]);
    expect(await stock()).toEqual([{ on_hand: 0, reserved: 0 }]);
    expect(await app.value('select on_hand_delta from inventory_events where reversal_of = $1', [event])).toBe(-5);
    await app.refused("select reverse_inventory_event_v1($1, 'Λάθος', 'r2')", [event]);
    await app.asOwner();
    await app.refused('delete from inventory_events');
    await app.refused("update inventory_events set reason = 'x'");
  });

  it('moves stock between warehouses and cancels both halves together', async () => {
    await app.as('admin');
    await post('increase', [entry(5)], 'k1');
    await app.value("select transfer_inventory_stock_v1('RN001', '', '52', $1, $2, 2, 'Μεταφορά', 't1')", [CENTRAL, SHOWROOM]);
    expect([await stock(), await stock('RN001', '52', SHOWROOM)]).toEqual([[{ on_hand: 3, reserved: 0 }], [{ on_hand: 2, reserved: 0 }]]);
    const half = await app.value('select id from inventory_events where transfer_group_id is not null and on_hand_delta > 0');
    await app.value("select reverse_inventory_event_v1($1, 'Λάθος', 'r1')", [half]);
    expect([await stock(), await stock('RN001', '52', SHOWROOM)]).toEqual([[{ on_hand: 5, reserved: 0 }], [{ on_hand: 0, reserved: 0 }]]);
  });

  it('does not let anyone type stock into the place that holds consigned pieces', async () => {
    await app.as('admin');
    await app.refused("select post_inventory_entries_v1('increase', $1::jsonb, 'Δοκιμή', 'k1')", [JSON.stringify([entry(5, { warehouse_id: CONSIGNED })])]);
  });

  it('keeps a product that has stock history', async () => {
    await app.as('admin');
    await post('increase', [entry(5)], 'k1');
    await app.asOwner();
    await app.refused("delete from products where sku = 'RN001'");
    await app.exec("delete from products where sku = 'RN002'");
  });
});

describe('orders and stock', () => {
  it('reserves what is available and reports the shortage', async () => {
    await app.as('admin');
    await post('increase', [entry(3)], 'k1');
    const saved = await saveOrder(order([item(5)]), 'o1');
    expect(JSON.stringify(saved)).toContain('"shortage":2');
    expect(await stock()).toEqual([{ on_hand: 3, reserved: 3 }]);
    expect(await demand()).toEqual([{ ordered: 5, shipped: 0, reserved: 3, missing: 2 }]);
    await saveOrder(order([item(5)]), 'o1');
    expect(await stock()).toEqual([{ on_hand: 3, reserved: 3 }]);
    await app.refused("select adjust_inventory_stock_v1('RN001', '', '52', $1, 'set', 2, 'x', 'a1')", [CENTRAL]);

    await saveOrder(order([item(1)]), 'o2');
    expect(await stock()).toEqual([{ on_hand: 3, reserved: 1 }]);
    await app.value("select set_order_status_with_inventory_v1('O1', 'Cancelled', 'c1')");
    expect(await stock()).toEqual([{ on_hand: 3, reserved: 0 }]);
  });

  it('saves special creations without asking for stock, and fills in the summary columns itself', async () => {
    await app.as('admin');
    await saveOrder(order([item(2, { sku: 'SP', size_info: '' }), item(1, { line_id: LINE_2 })]), 'o1');
    expect(await app.rows("select id, status, tags from orders")).toEqual([{ id: 'O1', status: 'Pending', tags: [] }]);
    expect((await demand()).length).toBe(1);
    expect(await app.value("select count(*)::int from inventory_reservations where product_sku = 'SP'")).toBe(0);
  });

  it('lets a seller save only their own orders', async () => {
    await app.as('seller');
    await saveOrder(order([item(1)], { seller_id: USERS.seller }), 'o1');
    expect((await app.refused("select save_order_with_inventory_v1($1::jsonb, 'o2')", [JSON.stringify(order([item(1)], { id: 'O2', seller_id: USERS.otherSeller }))])).code).toBe('42501');
  });

  it('refuses a seller who touches an order that is not theirs, through the function or directly', async () => {
    await app.as('seller');
    await saveOrder(order([item(1)], { seller_id: USERS.seller }), 'o1');
    await saveOrder(order([item(2)], { seller_id: USERS.seller }), 'o1-edit');
    await app.as('admin');
    await saveOrder(order([item(1)], { id: 'SHOP' }), 'o2');

    await app.as('otherSeller');
    for (const [id, key] of [['O1', 'o3'], ['O1', 'o1'], ['SHOP', 'o4']]) {
      const refusal = await app.refused('select save_order_with_inventory_v1($1::jsonb, $2)', [JSON.stringify(order([item(9)], { id, seller_id: USERS.otherSeller })), key]);
      expect(refusal.code).toBe('42501');
    }
    expect(await app.rows("update orders set notes = 'x' returning id")).toEqual([]);
    expect(await app.rows('delete from orders returning id')).toEqual([]);
    await app.refused(`insert into orders(id, seller_id) values ('O9', '${USERS.seller}')`);

    await app.as('seller');
    expect(await app.rows("update orders set notes = 'x' returning id")).toEqual([{ id: 'O1' }]);
    await app.refused(`update orders set seller_id = '${USERS.otherSeller}' where id = 'O1'`);
    await app.as('admin');
    expect((await app.rows("update orders set notes = 'y' returning id")).length).toBe(2);
    await saveOrder(order([item(3)], { seller_id: USERS.otherSeller }), 'o5');
    expect(await app.value("select seller_id from orders where id = 'O1'")).toBe(USERS.otherSeller);
  });

  it('ships ready pieces, takes them from the reservation and gives them back on undo', async () => {
    await app.as('admin');
    await post('increase', [entry(3)], 'k1');
    await saveOrder(order([item(3)]), 'o1');
    await app.refused("select create_partial_shipment_v2(p_order_id => 'O1', p_shipped_by => 'A', p_items => $1::jsonb, p_idempotency_key => 's0')", [JSON.stringify([item(1)])]);
    await app.exec(`insert into production_batches(id, order_id, sku, variant_suffix, size_info, quantity, current_stage, line_id, fulfillment_source)
      values ('B1', 'O1', 'RN001', '', '52', 3, 'Ready', '${LINE}', 'inventory_reserved')`);
    const shipment = await ship(2, 's1');
    expect(shipment).toMatchObject({ shipment_number: 1, new_status: 'Partially Delivered', has_remaining: true });
    expect((await ship(2, 's1')).id).toBe(shipment.id);
    expect(await stock()).toEqual([{ on_hand: 1, reserved: 1 }]);
    expect(await demand()).toEqual([{ ordered: 3, shipped: 2, reserved: 1, missing: 0 }]);
    expect(await app.value("select quantity from production_batches where order_id = 'O1'")).toBe(1);

    await app.value("select revert_partial_shipment_v2('O1', $1, 'u1')", [shipment.id]);
    expect(await stock()).toEqual([{ on_hand: 3, reserved: 3 }]);
    expect(await demand()).toEqual([{ ordered: 3, shipped: 0, reserved: 3, missing: 0 }]);
  });

  it('binds an old shipment line only when exactly one order line fits', async () => {
    await app.as('admin');
    const batch = (id: string) => app.exec(`insert into production_batches(id, order_id, sku, variant_suffix, size_info, quantity, current_stage) values ('${id}', 'O1', 'RN001', '', '52', 1, 'Ready')`);
    await saveOrder(order([item(1)]), 'o1');
    await batch('B1');
    await ship(1, 's1', { line_id: null });
    expect(await app.value('select line_id from order_shipment_items')).toBe(LINE);
    await saveOrder(order([item(1), item(1, { line_id: LINE_2 })], { id: 'O2' }), 'o2');
    await app.refused("select create_partial_shipment_v2(p_order_id => 'O2', p_shipped_by => 'A', p_items => $1::jsonb, p_idempotency_key => 's2')", [JSON.stringify([item(1, { line_id: null })])]);
  });

  it('removes a production batch together with exactly its pieces from the order', async () => {
    await app.as('admin');
    await saveOrder(order([item(3), item(1, { sku: 'RN002', variant_suffix: 'P', line_id: LINE_2 })]), 'o1');
    await app.exec(`insert into production_batches(id, order_id, sku, variant_suffix, size_info, quantity, current_stage, line_id) values ('B1', 'O1', 'RN001', '', '52', 2, 'Waxing', '${LINE}')`);
    const other = item(1, { sku: 'RN002', variant_suffix: 'P', line_id: LINE_2 });
    const remove = "select delete_production_batch_from_order_v1('B1', $1::jsonb, $2)";
    await app.refused(remove, [JSON.stringify(order([item(2), other])), 'd1']);
    await app.refused(remove, [JSON.stringify(order([item(1), { ...other, quantity: 5 }])), 'd2']);
    expect(await app.value("select count(*)::int from production_batches where id = 'B1'")).toBe(1);
    await app.value(remove, [JSON.stringify(order([item(1), other])), 'd3']);
    expect(await app.value("select count(*)::int from production_batches where id = 'B1'")).toBe(0);
    expect(await app.value("select items->0->>'quantity' from orders")).toBe('1');
  });

  it('shows demand for a product that never had stock', async () => {
    await app.as('admin');
    await saveOrder(order([item(4)]), 'o1');
    expect(await app.rows("select on_hand, available, outstanding_demand missing from inventory_availability_v where product_sku = 'RN001' and size_info = '52'"))
      .toEqual([{ on_hand: 0, available: 0, missing: 4 }]);
  });
});

describe('count sessions', () => {
  const start = (warehouses: string[], key: string) => app.value('select start_inventory_count_session_v1($1, $2, $3, $4)', ['Απογραφή', 'Ετήσια', warehouses, key]);
  const batch = "select post_inventory_count_batch_v1($1, $2::jsonb, $3)";

  it('posts counted stock once, needs every existing size and refuses foreign warehouses', async () => {
    await app.as('admin');
    await post('increase', [entry(5), entry(2, { size_info: '54' })], 'k1');
    const { session } = await start([CENTRAL], 's1');
    expect((await start([CENTRAL], 's1')).session.id).toBe(session.id);
    await app.refused('select start_inventory_count_session_v1($1, $2, $3, $4)', ['Β', 'Γ', [CENTRAL], 's2']);

    expect((await app.refused(batch, [session.id, JSON.stringify([entry(4)]), 'b0'])).message).toContain('παραλείφθηκε');
    await app.refused(batch, [session.id, JSON.stringify([entry(4), entry(0, { size_info: '54' }), entry(1, { warehouse_id: SHOWROOM })]), 'b1']);
    const lines = JSON.stringify([entry(4), entry(0, { size_info: '54' })]);
    await app.value(batch, [session.id, lines, 'b2']);
    expect(await app.value(batch, [session.id, lines, 'b2'])).toMatchObject({ idempotent: true });
    expect([await stock(), await stock('RN001', '54')]).toEqual([[{ on_hand: 4, reserved: 0 }], [{ on_hand: 0, reserved: 0 }]]);
    await app.refused(batch, [session.id, lines, 'b3']);

    // Other products are still uncounted: closing needs an explicit "partial".
    await app.refused("select complete_inventory_count_session_v1($1, 'c1', false)", [session.id]);
    await app.value("select complete_inventory_count_session_v1($1, 'c2', true)", [session.id]);
    expect(await app.value('select status from inventory_count_sessions')).toBe('completed');
  });

  it('abandons a session without touching the stock', async () => {
    await app.as('admin');
    await post('increase', [entry(5)], 'k1');
    const { session } = await start([CENTRAL], 's1');
    await app.value("select abandon_inventory_count_session_v1($1, 'Λάθος', 'a1')", [session.id]);
    expect(await stock()).toEqual([{ on_hand: 5, reserved: 0 }]);
    await app.refused(batch, [session.id, JSON.stringify([entry(1)]), 'b1']);
  });
});

describe('warehouses', () => {
  it('can be renamed freely, while the fixed ones keep their role and names stay unique', async () => {
    await app.as('admin');
    await app.exec(`update warehouses set name = 'Νέο όνομα', category = 'Κύρια' where id = '${CENTRAL}'`);
    await app.exec("insert into warehouses(name, type, category) values ('Μαγαζί', 'Store', 'Κατάστημα')");
    await app.exec(`update warehouses set type = 'Store', is_system = false where id = '${CENTRAL}'`);
    expect(await app.rows(`select name, type, is_system from warehouses where id = '${CENTRAL}'`)).toEqual([{ name: 'Νέο όνομα', type: 'Central', is_system: true }]);
    await app.refused("insert into warehouses(name, type, category) values ('Άλλη', 'Central', 'x')");
    await app.refused("insert into warehouses(name, type, category) values (' μαγαζί ', 'Store', 'x')");
  });
});
