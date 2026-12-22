import { describe, expect, it } from 'vitest';
import { buildOrderRevisions } from '../../features/orders/printHelpers';
import { buildPartialOrderFromBatches } from '../../features/orders/partialOrder';
import { getShipmentValue } from '../../features/orders/orderShipmentSelectors';
import { calculateOrderFinancials } from '../../features/orders/orderFinancials';
import { buildFinanceLineEvents } from '../../utils/financeAnalytics';
import { getRemainingOrderItems } from '../../utils/shipmentUtils';
import { getOrderItemMatchKey } from '../../utils/orderItemMatch';
import { Order, OrderItem, OrderShipment, OrderShipmentItem, OrderStatus, ProductionBatch } from '../../types';

const order = (overrides: Partial<Order> = {}): Order => ({
  id: 'ord-1',
  customer_name: 'Demo',
  created_at: '2026-06-01T10:00:00.000Z',
  status: OrderStatus.Pending,
  items: [],
  total_price: 0,
  vat_rate: 0.24,
  discount_percent: 0,
  ...overrides,
} as Order);

const sale: OrderItem = { sku: 'RN1', quantity: 2, price_at_order: 50, line_id: 'sale' };
const consigned: OrderItem = { sku: 'RN2', quantity: 1, price_at_order: 300, line_id: 'cons', fulfillment_mode: 'consignment' };
const finance = (orders: Order[], shipments: OrderShipment[] = [], shipmentItems: OrderShipmentItem[] = []) => buildFinanceLineEvents({
  orders, shipments, shipmentItems, products: [], materials: [], settings: { silver_price_gram: 1, loss_percentage: 0 } as any,
});

describe('consignment pieces are not charged with the order', () => {
  it('leaves them out of a shipment value', () => {
    const batches = [{ sku: 'RN1', quantity: 2, line_id: 'sale' }, { sku: 'RN2', quantity: 1, line_id: 'cons' }] as ProductionBatch[];
    expect(getShipmentValue(order({ items: [sale, consigned] }), batches)).toBeCloseTo(124);
  });

  it('leaves them out of pending revenue', () => {
    expect(finance([order({ items: [sale, consigned] })]).backlog.map((event) => event.sku)).toEqual(['RN1']);
  });

  it('never lets a discount above 100% turn the total negative', () => {
    expect(calculateOrderFinancials([sale], 150, 0.24).payableNow).toBe(0);
  });
});

describe('open orders', () => {
  const open = order({ id: 'open', items: [sale] });
  const archived = order({ id: 'archived', items: [sale], is_archived: true });

  it('do not include archived orders', () => {
    expect(finance([open, archived]).backlog.map((event) => event.orderId)).toEqual(['open']);
  });

  it('do not include a closed order even when it is the only one analysed', () => {
    expect(finance([archived]).backlog).toEqual([]);
    expect(finance([order({ items: [sale], status: OrderStatus.Delivered })]).backlog).toEqual([]);
  });

  it('do include an open order when it is the only one analysed', () => {
    expect(finance([open]).backlog.map((event) => event.net)).toEqual([100]);
  });
});

describe('the same code sold and consigned, on older rows without a line id', () => {
  const consignedSame: OrderItem = { ...sale, line_id: 'cons', fulfillment_mode: 'consignment' };
  const mixed = order({ items: [consignedSame, sale] });
  const shipmentItem = { id: 'si', shipment_id: 'sh', sku: 'RN1', quantity: 2, price_at_order: 50 } as OrderShipmentItem;

  it('charges a sale batch as a sale', () => {
    expect(getShipmentValue(mixed, [{ sku: 'RN1', quantity: 2 } as ProductionBatch])).toBeCloseTo(124);
    expect(getShipmentValue(mixed, [{ sku: 'RN1', quantity: 2, workflow_kind: 'order' } as ProductionBatch])).toBeCloseTo(124);
  });

  it('keeps the piece and its price when part of the order is printed', () => {
    const partial = buildPartialOrderFromBatches(mixed, [{ sku: 'RN1', quantity: 2 } as ProductionBatch]);
    expect(partial.items.map((item) => [item.line_id, item.quantity])).toEqual([['sale', 2]]);
    expect(partial.total_price).toBeCloseTo(124);
  });

  it('does not charge a consignment batch', () => {
    expect(getShipmentValue(mixed, [{ sku: 'RN1', quantity: 2, workflow_kind: 'consignment' } as ProductionBatch])).toBe(0);
  });

  it('counts shipped pieces against the sale line, so nothing is left pending', () => {
    expect(getRemainingOrderItems(mixed, [shipmentItem])).toEqual([]);
    const shipment = { id: 'sh', order_id: 'ord-1', shipment_number: 1, shipped_at: '2026-06-03T10:00:00.000Z' } as OrderShipment;
    expect(finance([mixed], [shipment], [shipmentItem]).backlog).toEqual([]);
  });
});

describe('shipment value and printed revisions with one code on several lines', () => {
  const small: OrderItem = { sku: 'RN1', quantity: 1, price_at_order: 10, line_id: 'a', cord_color: 'black' };
  const large: OrderItem = { sku: 'RN1', quantity: 1, price_at_order: 40, line_id: 'b', cord_color: 'red' };

  it('uses the price of the line the batch belongs to', () => {
    expect(getShipmentValue(order({ items: [small, large] }), [{ sku: 'RN1', quantity: 1, line_id: 'b' } as ProductionBatch])).toBeCloseTo(49.6);
  });

  it('restores the old price on the line that changed', () => {
    const revised = order({
      items: [small, large],
      price_change_log: [{
        timestamp: '2026-06-02T10:00:00.000Z',
        itemChanges: [{ lineKey: getOrderItemMatchKey(large), sku: 'RN1', oldPrice: 30, newPrice: 40 }],
      } as any],
    });
    expect(buildOrderRevisions(revised)[0].order.items.map((item) => item.price_at_order)).toEqual([10, 30]);
  });
});
