import { describe, expect, it } from 'vitest';
import { OrderStatus, ProductionStage, type Customer, type EnrichedDeliveryItem, type Order, type OrderShipment, type ProductionBatch } from '../../types';
import { buildTodayTasks, type LegalDocumentLink } from '../../features/dashboard/todayTasks';
import type { FinanceWorkspace } from '../../features/finance/types';
import { buildBatchTimingMap } from '../../utils/productionTiming';
import { INTERNAL_CUSTOMER_ID, RETAIL_CUSTOMER_ID } from '../../utils/retailConstants';

const NOW = new Date(2026, 11, 23, 12);
const at = (month: number, day: number) => new Date(2026, month - 1, day, 9).toISOString();
const order = (id: string, extra: Partial<Order> = {}) => ({
  id, customer_id: `c-${id}`, customer_name: `Πελάτης ${id}`, status: OrderStatus.Delivered, created_at: at(11, 1), total_price: 124, vat_rate: 0.24,
  items: [{ sku: 'DA1', quantity: 1, price_at_order: 100 }], ...extra,
}) as Order;
const shipment = (orderId: string, date: string) => ({ id: `s-${orderId}`, order_id: orderId, shipped_at: date }) as OrderShipment;
const ready = (...ids: string[]) => ({
  total: ids.length, fullCount: ids.length, partialCount: 0,
  entries: ids.map((orderId) => ({ orderId, customerName: `Πελάτης ${orderId}`, kind: 'full' as const, readyQty: 5, shippedQty: 0, totalQty: 5 })),
});
const finance = (extra: Partial<FinanceWorkspace>) => ({ orderBilling: [], customerTerms: [], receipts: [], ...extra }) as unknown as FinanceWorkspace;
const doc = (extra: Partial<LegalDocumentLink>): LegalDocumentLink => ({
  id: 'd', order_id: null, document_kind: 'invoice', status: 'issued', issue_date: '2026-12-10', counterpart_customer_id: null, counterpart_vat: null, ...extra,
});
const build = (params: Partial<Parameters<typeof buildTodayTasks>[0]>) => buildTodayTasks({
  orders: [], batches: [], timing: new Map(), readyOrders: ready(), deliveryItems: [], deliveryAttention: [], shipments: [], shipmentItems: [], customers: [], now: NOW, ...params,
});
const deliveryItem = (o: Order, target: string) => ({ order: o, plan: { id: 'p', order_id: o.id, plan_status: 'active', target_at: target }, pending_reminders: [] }) as unknown as EnrichedDeliveryItem;

describe('buildTodayTasks', () => {
  it('lists what is ready to ship, but not our own stock orders without a date', () => {
    const own = order('own', { customer_id: INTERNAL_CUSTOMER_ID, status: OrderStatus.InProduction });
    const orders = [order('a', { status: OrderStatus.Ready }), own];
    const tasks = build({ orders, readyOrders: ready('a', 'own') });
    expect(tasks.map((task) => task.id)).toEqual(['ready:a']);
    expect(tasks[0]).toMatchObject({ page: 'orders', request: { kind: 'order', id: 'a' } });
    expect(build({ orders, readyOrders: ready('own'), deliveryItems: [deliveryItem(own, at(12, 30))] })).toHaveLength(1);
  });

  it('shows a delivery once, late ones first, and leaves out the ones to come', () => {
    const [a, b, d] = [order('a'), order('b'), order('d')];
    const items = [deliveryItem(a, at(12, 23)), deliveryItem(b, at(12, 20)), deliveryItem(d, at(12, 29))];
    const tasks = build({ orders: [a, b, d], deliveryItems: items, readyOrders: ready('a') });
    expect(tasks.map((task) => [task.id, task.urgent])).toEqual([['delivery:b', true], ['delivery:a', false]]);
  });

  it('puts the late batches of an order on one line', () => {
    const orders = [order('a', { status: OrderStatus.InProduction })];
    const batches = ['1', '2'].map((id) => ({ id, order_id: 'a', sku: 'DA1', quantity: 1, current_stage: ProductionStage.Waxing, created_at: at(11, 1), updated_at: at(11, 1) })) as ProductionBatch[];
    const tasks = build({ orders, batches, timing: buildBatchTimingMap({ batches, history: [], orders, now: NOW.getTime() }) });
    expect(tasks).toHaveLength(1);
    expect(tasks[0].detail).toContain('2 παρτίδες αργούν');
  });

  it('asks for a document only where one is really missing', () => {
    const orders = [order('none'), order('linked'), order('byHand'), order('byVat'), order('old'), order('cash'),
      order('retail', { customer_id: RETAIL_CUSTOMER_ID }), order('own', { customer_id: INTERNAL_CUSTOMER_ID })];
    const shipments = orders.map((row) => shipment(row.id, row.id === 'old' ? at(9, 1) : at(12, 8)));
    const tasks = build({
      orders, shipments,
      customers: [{ id: 'c-byVat', full_name: 'x', vat_number: '094000000' }] as Customer[],
      documents: [doc({ order_id: 'linked' }), doc({ counterpart_customer_id: 'c-byHand' }), doc({ counterpart_vat: 'EL094000000' }),
        doc({ order_id: 'none', status: 'cancelled' }), doc({ order_id: 'none', document_kind: 'credit' })],
      finance: finance({ orderBilling: [{ order_id: 'cash', mode: 'X', t_percent: 0 }] as never }),
    });
    expect(tasks.map((task) => task.id)).toEqual(['document:none']);
  });

  describe('documents per shipment', () => {
    const sent = (id: string, date: string, orderId = 'a') => ({ id, order_id: orderId, shipped_at: date }) as OrderShipment;
    const two = [sent('s1', at(12, 5)), sent('s2', at(12, 15))];
    const run = (documents: LegalDocumentLink[], extra: Partial<Parameters<typeof buildTodayTasks>[0]> = {}) =>
      build({ orders: [order('a')], shipments: two, documents, ...extra });

    it('still asks for the second shipment when only the first was invoiced', () => {
      const tasks = run([doc({ order_id: 'a', shipment_id: 's1' })]);
      expect(tasks).toHaveLength(1);
      expect(tasks[0].request).toEqual({ kind: 'invoice', orderId: 'a', shipmentId: 's2' });
      expect(tasks[0].detail).toContain('πριν 8 ημέρες');
    });

    it('still asks for the first when only the last was invoiced, and stops when both are', () => {
      expect(run([doc({ order_id: 'a', shipment_id: 's2' })])[0].request).toMatchObject({ shipmentId: 's1' });
      expect(run([doc({ order_id: 'a', shipment_id: 's1' }), doc({ id: 'e', order_id: 'a', shipment_id: 's2' })])).toEqual([]);
    });

    it('accepts one document for the whole order, and says how many are missing without one', () => {
      expect(run([doc({ order_id: 'a', order_link_mode: 'whole' })])).toEqual([]);
      const [task] = run([]);
      expect(task.detail).toContain('2 αποστολές χωρίς παραστατικό');
      expect(task.request).toEqual({ kind: 'invoice', orderId: 'a' });
    });

    it('never counts a trial document as a real one', () => {
      expect(run([doc({ order_id: 'a', environment: 'dev' })])).toHaveLength(1);
      expect(run([doc({ counterpart_customer_id: 'c-a', issue_date: '2026-12-20', environment: 'dev' })])).toHaveLength(1);
      expect(run([doc({ order_id: 'a', environment: 'prod' })])).toEqual([]);
    });

    it('counts a partly linked document only for the pieces it was linked to', () => {
      const shipmentItems = [{ shipment_id: 's1', sku: 'DA1', quantity: 2 }, { shipment_id: 's2', sku: 'DA2', quantity: 1 }] as never;
      const partial = doc({ order_id: 'a', order_link_mode: 'partial', order_line_allocations: [{ orderLineKey: 'k', sku: 'DA2', quantity: 1 }] });
      expect(run([partial], { shipmentItems })[0].request).toMatchObject({ shipmentId: 's1' });
    });

    it('counts a hand-typed document for what had been sent by then', () => {
      const typed = (date: string) => doc({ counterpart_customer_id: 'c-a', issue_date: date });
      expect(run([typed('2026-12-10')])[0].request).toMatchObject({ shipmentId: 's2' });
      expect(run([typed('2026-12-20')])).toEqual([]);
      expect(run([typed('2026-12-03')])[0].request).toMatchObject({ shipmentId: 's2' });
    });
  });

  it('stays silent about debts until collections are recorded', () => {
    const orders = [order('before'), order('after')];
    const shared = { orders, shipments: [shipment('before', at(10, 1)), shipment('after', at(12, 1))], customers: [] };
    expect(build({ ...shared, finance: finance({}) })).toEqual([]);
    const receipts = [{ id: 'r', customer_id: 'other', order_id: null, amount: 5, billing: 'T', method: 'cash', received_at: '2026-11-15' }] as never;
    const tasks = build({ ...shared, finance: finance({ receipts }) });
    expect(tasks.map((task) => task.id)).toEqual(['overdue:after']);
    expect(tasks[0].amount).toBeCloseTo(124);
  });
});
