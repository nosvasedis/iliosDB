import { Order, OrderStatus, ProductionBatch } from '../../types';
import { isInternalOrder } from '../../utils/orderCustomer';
import { getShipmentReadiness, isOrderReady } from '../../utils/orderReadiness';

export interface UnplannedOrder {
  order: Order;
  isReady: boolean;
  readyQty: number;
  totalQty: number;
}

/**
 * Open customer orders nobody has given a delivery date yet: the ready ones first, then the oldest.
 * Any plan counts, even a finished one: a partly delivered order was already scheduled once.
 */
export function getUnplannedOrders(
  orders: Order[],
  plans: ReadonlyArray<{ order_id: string }>,
  batches: ProductionBatch[],
): UnplannedOrder[] {
  const planned = new Set(plans.map((plan) => plan.order_id));
  return orders
    .filter((order) => !planned.has(order.id)
      && !order.is_archived
      && order.status !== OrderStatus.Delivered
      && order.status !== OrderStatus.Cancelled
      && !isInternalOrder(order))
    .map((order) => {
      const readiness = getShipmentReadiness(order.id, batches);
      return {
        order,
        isReady: order.status === OrderStatus.Ready || isOrderReady(order, batches),
        readyQty: readiness.ready_qty,
        totalQty: readiness.total_qty,
      };
    })
    .sort((a, b) => Number(b.isReady) - Number(a.isReady) || a.order.created_at.localeCompare(b.order.created_at));
}
