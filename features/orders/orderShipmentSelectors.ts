import { Order, OrderItem, ProductionBatch } from '../../types';
import { buildItemIdentityKey, type ItemIdentityLike } from '../../utils/itemIdentity';

export interface ShipmentSummary {
  totalItems: number;
  uniqueSkus: number;
}

export function getShipmentSummary(shipmentBatches: ProductionBatch[]): ShipmentSummary {
  const totalItems = shipmentBatches.reduce((sum, batch) => sum + batch.quantity, 0);
  const uniqueSkus = new Set(shipmentBatches.map((batch) => batch.sku)).size;
  return { totalItems, uniqueSkus };
}

export function getShipmentStageBreakdown(shipmentBatches: ProductionBatch[]): Record<string, number> {
  return shipmentBatches.reduce<Record<string, number>>((acc, batch) => {
    acc[batch.current_stage] = (acc[batch.current_stage] || 0) + batch.quantity;
    return acc;
  }, {});
}

/** Code, variant and size in the shared spelling, so that `17 cm` and `17cm` are the same piece. */
const codeKey = ({ sku, variant_suffix, size_info }: ItemIdentityLike) => buildItemIdentityKey({ sku, variant_suffix, size_info });

/** The order line a production batch belongs to; older batches have no `line_id`. */
export function findOrderItemOfBatch(orderItems: OrderItem[], batch: ProductionBatch): OrderItem | undefined {
  const batchCode = codeKey(batch);
  const sameCode = orderItems.filter((orderItem) => codeKey(orderItem) === batchCode);
  const byLineId = sameCode.find((item) => !!batch.line_id && item.line_id === batch.line_id);
  if (byLineId) return byLineId;

  // The same code can be both sold and consigned in one order: the batch says which of the two it is.
  const isConsignmentBatch = batch.workflow_kind === 'consignment';
  const sameKind = sameCode.filter((item) => (item.fulfillment_mode === 'consignment') === isConsignmentBatch);
  const candidates = sameKind.length > 0 ? sameKind : sameCode;
  // It can also appear on several lines with different prices (e.g. other cord or enamel colour).
  return candidates.find((item) =>
    (item.cord_color || '') === (batch.cord_color || '')
    && (item.enamel_color || '') === (batch.enamel_color || ''))
    ?? candidates[0];
}

export function getShipmentValue(
  order: Pick<Order, 'items' | 'vat_rate' | 'discount_percent' | 'total_price'>,
  shipmentBatches: ProductionBatch[],
): number {
  const vatRate = order.vat_rate !== undefined ? order.vat_rate : 0.24;
  const discountFactor = 1 - ((order.discount_percent || 0) / 100);
  const orderItems = Array.isArray(order.items) ? order.items : [];

  let value = 0;
  shipmentBatches.forEach((batch) => {
    const item = findOrderItemOfBatch(orderItems, batch);

    // Consignment pieces are not part of the payable total.
    if (item && item.fulfillment_mode !== 'consignment') {
      value += item.price_at_order * batch.quantity * discountFactor;
    }
  });

  return value * (1 + vatRate);
}
