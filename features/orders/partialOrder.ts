import { Order, ProductionBatch } from '../../types';
import { calculateOrderFinancials } from './orderFinancials';
import { buildItemIdentityKey } from '../../utils/itemIdentity';

export function buildPartialOrderFromBatches(order: Order, selectedBatches: ProductionBatch[]): Order {
  const orderItems = Array.isArray(order.items) ? order.items : [];
  const partialItems = new Map<string, { item: typeof orderItems[number]; qty: number }>();

  selectedBatches.forEach((batch) => {
    const key = buildItemIdentityKey(batch);
    const existingItem = orderItems.find((item) => buildItemIdentityKey(item) === key);
    if (!existingItem) return;

    if (!partialItems.has(key)) {
      partialItems.set(key, { item: existingItem, qty: 0 });
    }
    partialItems.get(key)!.qty += batch.quantity;
  });

  const items = Array.from(partialItems.values()).map(({ item, qty }) => ({ ...item, quantity: qty }));

  return {
    ...order,
    items,
    total_price: calculateOrderFinancials(items, order.discount_percent || 0, order.vat_rate ?? 0.24).payableNow,
  };
}
