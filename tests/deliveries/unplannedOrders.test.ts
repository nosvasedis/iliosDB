import { describe, expect, it } from 'vitest';
import { getUnplannedOrders } from '../../features/orders/unplannedOrders';
import { Order, OrderStatus } from '../../types';
import { INTERNAL_CUSTOMER_ID } from '../../utils/retailConstants';

const order = (id: string, over: Partial<Order> = {}): Order => ({
  id, customer_id: `c-${id}`, customer_name: id, created_at: '2026-01-02T00:00:00Z',
  status: OrderStatus.Pending, items: [], total_price: 0, ...over,
});

describe('getUnplannedOrders', () => {
  it('keeps only open customer orders without a plan', () => {
    const result = getUnplannedOrders([
      order('open'),
      order('planned'),
      order('delivered', { status: OrderStatus.Delivered }),
      order('cancelled', { status: OrderStatus.Cancelled }),
      order('archived', { is_archived: true }),
      order('internal', { customer_id: INTERNAL_CUSTOMER_ID }),
    ], [{ order_id: 'planned' }], []);
    expect(result.map((entry) => entry.order.id)).toEqual(['open']);
  });

  it('puts ready orders first, then the oldest', () => {
    const result = getUnplannedOrders([
      order('new', { created_at: '2026-03-01T00:00:00Z' }),
      order('old', { created_at: '2026-01-01T00:00:00Z' }),
      order('ready', { created_at: '2026-04-01T00:00:00Z', status: OrderStatus.Ready }),
    ], [], []);
    expect(result.map((entry) => entry.order.id)).toEqual(['ready', 'old', 'new']);
  });
});
