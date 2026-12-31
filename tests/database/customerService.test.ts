import { describe, expect, it } from 'vitest';
import { CENTRAL, CONSIGNED, USERS, useAppDatabase } from '../support/appDatabase';

const CUSTOMER = '40000000-0000-4000-8000-000000000001';
const app = useAppDatabase(`
  insert into customers(id, full_name) values ('${CUSTOMER}', 'Πελάτης');
  insert into products(sku, prefix, category, selling_price) values ('RN001', 'RN', 'Δαχτυλίδι', 10);
`);

describe('consignment handover', () => {
  const setStock = (size: string, quantity: number, reserved = 0) =>
    app.exec(`insert into inventory_balances(product_sku, size_info, warehouse_id, on_hand, reserved) values ('RN001', '${size}', '${CENTRAL}', ${quantity}, ${reserved})`);
  const create = async (size: string, quantity: number) => (await app.value('select create_bulk_consignments_v1($1::jsonb, $2)',
    [JSON.stringify([{ customer_id: CUSTOMER, lines: [{ product_sku: 'RN001', size_info: size, quantity, locked_unit_price: 10 }] }]), 'c1'])).consignments[0].id;
  const handOver = (id: string, key = 'h1') => app.value('select handoff_consignment_v1($1, $2)', [id, key]);
  const balances = (warehouse: string) => app.rows('select size_info size, on_hand from inventory_balances where warehouse_id = $1 order by 1', [warehouse]);

  it('draws the exact size, then unsized pieces, never another size or reserved stock, and never blocks', async () => {
    await setStock('52', 3, 2);
    await setStock('', 1);
    await setStock('54', 9);
    await app.as('admin');
    const id = await create('52', 5);
    await handOver(id);
    expect(await balances(CENTRAL)).toEqual([{ size: '', on_hand: 0 }, { size: '52', on_hand: 2 }, { size: '54', on_hand: 9 }]);
    expect(await balances(CONSIGNED)).toEqual([{ size: '52', on_hand: 5 }]);
    expect(await app.value("select sum(on_hand_delta)::int from inventory_events where operation_type = 'consignment_direct_in'")).toBe(3);
    expect(await app.value('select status from consignments')).toBe('active');
    expect(await handOver(id)).toMatchObject({ idempotent: true });
    expect((await app.refused("select handoff_consignment_v1($1, 'h2')", [id])).code).toBe('55000');
    expect(await balances(CONSIGNED)).toEqual([{ size: '52', on_hand: 5 }]);
    expect(await app.rows('select difference from get_consignment_inventory_reconciliation_v1() where difference <> 0')).toEqual([]);
  });

  it('draws any size when the line has none', async () => {
    await setStock('54', 2);
    await app.as('admin');
    await handOver(await create('', 2));
    expect(await balances(CENTRAL)).toEqual([{ size: '54', on_hand: 0 }]);
    expect(await balances(CONSIGNED)).toEqual([{ size: '', on_hand: 2 }]);
  });

  it('keeps a seller to their own customers, and the event history unchangeable', async () => {
    await app.as('admin');
    const id = await create('52', 1);
    await app.as('seller');
    expect((await app.refused("select handoff_consignment_v1($1, 'h1')", [id])).code).toBe('42501');
    await app.asOwner();
    expect((await app.refused('delete from consignment_events')).message).toContain('αμετάβλητο');
    expect((await app.refused("update consignment_events set event_type = 'x'")).message).toContain('αμετάβλητο');
  });
});

describe('repairs', () => {
  const receive = async () => (await app.value('select create_repair_intake_v1($1, null, $2::jsonb, null, $3)',
    [CUSTOMER, JSON.stringify([{ origin_type: 'legacy_own', product_sku: 'RN001', description: 'Αλλαγή πέτρας', requires_setting: true }]), 'i1'])).items[0];
  const repair = () => app.rows('select status, current_cycle_number cycle, is_archived from repair_items');
  const batches = () => app.rows('select current_stage stage, on_hold, requires_setting from production_batches where repair_item_id is not null');
  const check = (id: string, passed: boolean, key: string) =>
    app.value('select complete_repair_quality_check_v1($1, $2, $3, $4, $5)', [id, passed, 'Σημείωση', passed ? null : 'Polishing', key]);

  it('leave production straight to quality control, and come back with a new batch when it fails', async () => {
    await app.as('store');
    const { id } = await receive();
    expect(await batches()).toEqual([{ stage: 'Αναμονή Παραλαβής', on_hold: false, requires_setting: true }]);
    await app.value("select complete_repair_production_v1($1, 'p1')", [id]);
    expect(await repair()).toEqual([{ status: 'quality_check', cycle: 1, is_archived: false }]);
    expect(await batches()).toEqual([]);

    await check(id, false, 'q1');
    expect(await repair()).toEqual([{ status: 'in_production', cycle: 2, is_archived: false }]);
    expect(await batches()).toEqual([{ stage: 'Polishing', on_hold: false, requires_setting: true }]);
    await app.value("select complete_repair_production_v1($1, 'p2')", [id]);
    await check(id, true, 'q2');
    expect((await repair())[0].status).toBe('ready_for_return');
    await app.value("select mark_repair_delivered_v1($1, 'd1')", [id]);
    expect((await repair())[0].status).toBe('delivered');
    await app.refused("select complete_repair_production_v1($1, 'p3')", [id]);
  });

  it('pause and resume their batch together with the repair', async () => {
    await app.as('admin');
    const { id } = await receive();
    await app.value("select status from set_repair_exception_state_v1($1, 'on_hold', 'Λείπει πέτρα')", [id]);
    expect([(await repair())[0].status, (await batches())[0].on_hold]).toEqual(['on_hold', true]);
    await app.value("select status from set_repair_exception_state_v1($1, 'in_production', 'Βρέθηκε')", [id]);
    expect([(await repair())[0].status, (await batches())[0].on_hold]).toEqual(['received', false]);
  });

  it('create an unissued document once, for a chargeable repair only', async () => {
    await app.as('admin');
    const { id } = await receive();
    await app.refused('select create_repair_legal_draft_v1($1)', [id]);
    await app.value("select amount from set_repair_charge_v1($1, 'chargeable', 50, 0, null)", [id]);
    const draft = await app.value('select create_repair_legal_draft_v1($1)', [id]);
    expect(await app.value('select create_repair_legal_draft_v1($1)', [id])).toBe(draft);
    expect(await app.rows("select status, aa, (totals->>'net')::float net from legal_documents")).toEqual([{ status: 'draft', aa: null, net: 50 }]);
  });

  it('are closed to sellers of other customers, and keep an unchangeable history', async () => {
    await app.as('admin');
    const { id } = await receive();
    await app.as('seller');
    expect((await app.refused("select complete_repair_production_v1($1, 'p1')", [id])).code).toBe('42501');
    expect((await app.refused('select create_repair_intake_v1($1, $2, $3::jsonb, null, $4)',
      [CUSTOMER, USERS.otherSeller, JSON.stringify([{ origin_type: 'legacy_own', description: 'x' }]), 'i2'])).code).toBe('42501');
    await app.asOwner();
    expect((await app.refused('delete from repair_events')).message).toContain('αμετάβλητο');
  });
});
