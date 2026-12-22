import { describe, expect, it } from 'vitest';
import { buildOrderRevisions } from '../../features/orders/printHelpers';
import { getShipmentValue } from '../../features/orders/orderShipmentSelectors';
import { calculateOrderFinancials } from '../../features/orders/orderFinancials';
import { buildFinanceLineEvents } from '../../utils/financeAnalytics';
import { getOrderItemMatchKey } from '../../utils/orderItemMatch';
import { Order, OrderItem, OrderStatus, ProductionBatch } from '../../types';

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
const finance = (orders: Order[]) => buildFinanceLineEvents({
  orders, shipments: [], shipmentItems: [], products: [], materials: [], settings: { silver_price_gram: 1, loss_percentage: 0 } as any,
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

  it('still list the pending pieces in the report of one archived order', () => {
    expect(finance([archived]).backlog).toHaveLength(1);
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
