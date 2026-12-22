import { Order, ProductionBatch } from '../../types';
import { calculateOrderFinancials } from './orderFinancials';
import { findOrderItemOfBatch } from './orderShipmentSelectors';

export function buildPartialOrderFromBatches(order: Order, selectedBatches: ProductionBatch[]): Order {
  const orderItems = Array.isArray(order.items) ? order.items : [];
  const quantities = new Map<Order['items'][number], number>();

  selectedBatches.forEach((batch) => {
    const item = findOrderItemOfBatch(orderItems, batch);
    if (item) quantities.set(item, (quantities.get(item) || 0) + batch.quantity);
  });

  const items = Array.from(quantities, ([item, quantity]) => ({ ...item, quantity }));

  return {
    ...order,
    items,
    total_price: calculateOrderFinancials(items, order.discount_percent || 0, order.vat_rate ?? 0.24).payableNow,
  };
}
