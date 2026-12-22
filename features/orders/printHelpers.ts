import { Order, OrderShipment, OrderShipmentItem, Product, ProductVariant, ProductionBatch, ProductionStage, PriceChangeRecord } from '../../types';
import { ItemIdentityLike, buildItemIdentityKey } from '../../utils/itemIdentity';
import { getRemainingOrderItems } from '../../utils/shipmentUtils';
import { getOrderItemMatchKey } from '../../utils/orderItemMatch';
import { calculateOrderFinancials } from './orderFinancials';
import { getSpecialCreationProductStub, isSpecialCreationSku } from '../../utils/specialCreationSku';

export interface OrderShipmentSnapshot {
  shipments: OrderShipment[];
  items: OrderShipmentItem[];
}

export interface LatestShipmentPrintData {
  shipment: OrderShipment;
  shipmentItems: OrderShipmentItem[];
  remainingOrder: Order;
}

export interface ShipmentPrintPayload {
  order: Order;
  shipment: OrderShipment;
  shipmentItems: OrderShipmentItem[];
}

export type ShipmentPrintDecisionKind = 'none' | 'single_full' | 'single_partial' | 'multi_part';

export interface ShipmentPrintDecision {
  kind: ShipmentPrintDecisionKind;
  shipmentPrintPayloads: ShipmentPrintPayload[];
  latestShipmentData: LatestShipmentPrintData | null;
}

export function buildShipmentPrintPayloads(
  order: Order,
  shipmentSnapshot: OrderShipmentSnapshot | undefined | null,
): ShipmentPrintPayload[] {
  const shipments = shipmentSnapshot?.shipments || [];
  const shipmentItems = shipmentSnapshot?.items || [];
  if (shipments.length === 0 || shipmentItems.length === 0) return [];

  return [...shipments]
    .sort((a, b) => {
      const timeDiff = new Date(b.shipped_at).getTime() - new Date(a.shipped_at).getTime();
      if (timeDiff !== 0) return timeDiff;
      return (b.shipment_number || 0) - (a.shipment_number || 0);
    })
    .map((shipment) => ({
      order,
      shipment,
      shipmentItems: shipmentItems.filter((item) => item.shipment_id === shipment.id),
    }))
    .filter((payload) => payload.shipmentItems.length > 0);
}

export function getShipmentPrintDecision(
  order: Order,
  shipmentSnapshot: OrderShipmentSnapshot | undefined | null,
): ShipmentPrintDecision {
  const shipmentPrintPayloads = buildShipmentPrintPayloads(order, shipmentSnapshot);
  const latestShipmentData = buildLatestShipmentPrintData(order, shipmentSnapshot);

  if (shipmentPrintPayloads.length === 0) {
    return {
      kind: 'none',
      shipmentPrintPayloads,
      latestShipmentData: null,
    };
  }

  if (shipmentPrintPayloads.length > 1) {
    return {
      kind: 'multi_part',
      shipmentPrintPayloads,
      latestShipmentData,
    };
  }

  return {
    kind: latestShipmentData ? 'single_partial' : 'single_full',
    shipmentPrintPayloads,
    latestShipmentData,
  };
}

export interface OrderLabelPrintItem {
  product: Product;
  variant?: ProductVariant;
  quantity: number;
  size?: string;
  format: 'standard' | 'simple' | 'retail';
}

export function buildOrderItemIdentityKey(
  item: ItemIdentityLike
): string {
  return buildItemIdentityKey({
    sku: item.sku,
    variant_suffix: item.variant_suffix,
    size_info: item.size_info,
    cord_color: item.cord_color || null,
    enamel_color: item.enamel_color || null,
    line_id: item.line_id || null,
  });
}

export function buildLatestShipmentPrintData(
  order: Order,
  shipmentSnapshot: OrderShipmentSnapshot | undefined | null,
): LatestShipmentPrintData | null {
  const orderItems = Array.isArray(order.items) ? order.items : [];
  const shipments = shipmentSnapshot?.shipments || [];
  const shipmentItems = shipmentSnapshot?.items || [];
  if (orderItems.length === 0 || shipments.length === 0 || shipmentItems.length === 0) return null;

  const latestShipment = [...shipments].sort((a, b) => {
    const timeDiff = new Date(b.shipped_at).getTime() - new Date(a.shipped_at).getTime();
    if (timeDiff !== 0) return timeDiff;
    return (b.shipment_number || 0) - (a.shipment_number || 0);
  })[0];

  const latestShipmentItems = shipmentItems.filter((item) => item.shipment_id === latestShipment.id);
  if (latestShipmentItems.length === 0) return null;

  const remainingItems = getRemainingOrderItems(order, shipmentItems);
  if (remainingItems.length === 0) return null;

  const subtotal = remainingItems.reduce((sum, item) => sum + item.price_at_order * item.quantity, 0);
  const discountFactor = 1 - ((order.discount_percent || 0) / 100);
  const discountedSubtotal = subtotal * discountFactor;
  const vatRate = order.vat_rate !== undefined ? order.vat_rate : 0.24;
  const grandTotal = discountedSubtotal * (1 + vatRate);

  const remainingOrderItems = remainingItems
    .map((remainingItem) => {
      const existingItem = orderItems.find(
        (item) => buildOrderItemIdentityKey(item) === buildOrderItemIdentityKey(remainingItem)
      );
      if (!existingItem) return null;
      return {
        ...existingItem,
        quantity: remainingItem.quantity,
        price_at_order: remainingItem.price_at_order,
      };
    })
    .filter((item): item is Order['items'][number] => item !== null);

  return {
    shipment: latestShipment,
    shipmentItems: latestShipmentItems,
    remainingOrder: {
      ...order,
      items: remainingOrderItems,
      total_price: grandTotal,
    },
  };
}

export function buildOrderLabelPrintItems(
  order: Order,
  products: Product[],
): OrderLabelPrintItem[] {
  const orderItems = Array.isArray(order.items) ? order.items : [];
  return orderItems.flatMap((item) => {
    const product = products.find((p) => p.sku === item.sku)
      ?? (isSpecialCreationSku(item.sku) ? getSpecialCreationProductStub() : undefined);
    if (!product) return [];

    // Apply the order price for SP items and manually-overridden prices
    const useOrderPrice = isSpecialCreationSku(item.sku) || item.price_override === true;
    const effectiveProduct = useOrderPrice
      ? { ...product, selling_price: item.price_at_order }
      : product;

    const variant = product.variants?.find((v) => v.suffix === item.variant_suffix);
    const effectiveVariant = (variant && useOrderPrice)
      ? { ...variant, selling_price: item.price_at_order }
      : variant;

    const labelItem: OrderLabelPrintItem = {
      product: effectiveProduct,
      quantity: item.quantity,
      size: item.size_info,
      format: 'standard',
    };

    if (effectiveVariant) labelItem.variant = effectiveVariant;

    return [labelItem];
  });
}

export function buildSyntheticAggregatedBatches(order: Order): ProductionBatch[] {
  const now = new Date().toISOString();
  const orderItems = Array.isArray(order.items) ? order.items : [];
  return orderItems.map((item, index) => ({
    id: `synthetic-${order.id}-${index}`,
    order_id: order.id,
    sku: item.sku,
    variant_suffix: item.variant_suffix,
    quantity: item.quantity,
    current_stage: ProductionStage.AwaitingDelivery,
    created_at: now,
    updated_at: now,
    priority: 'Normal',
    requires_setting: false,
    size_info: item.size_info,
  }));
}

/**
 * Describes an order revision that can be printed.
 * revisionNumber=1 is the original order (before any price sync).
 * revisionNumber=N+1 (where N = price_change_log.length) is the current version.
 */
export interface OrderRevision {
  revisionNumber: number;
  label: string;
  timestamp: string | null;
  totalDiff: number | null;
  order: Order;
}

/**
 * Builds all printable revisions of an order from its price_change_log.
 * Returns an array from oldest (revision 1 = original) to newest (current).
 * The log is stored newest-first internally.
 */
export function buildOrderRevisions(order: Order): OrderRevision[] {
  const log = order.price_change_log;
  const orderItems = Array.isArray(order.items) ? order.items : [];
  if (!log || log.length === 0 || orderItems.length === 0) return [];

  // log[0] = most recent, log[N-1] = oldest
  const totalRevisions = log.length + 1;
  const revisions: OrderRevision[] = [];

  for (let revNum = 1; revNum <= totalRevisions; revNum++) {
    // For revision K, revert changes from log[0] through log[totalRevisions - revNum - 1]
    // i.e., revert the (totalRevisions - revNum) most recent changes
    const numToRevert = totalRevisions - revNum;

    // Clone items
    const revertedItems = orderItems.map(item => ({ ...item }));

    // Apply reverts from newest to oldest so older overwrites correctly
    for (let r = 0; r < numToRevert; r++) {
      const record = log[r];
      for (const delta of record.itemChanges) {
        // The exact line first: one code can be on several lines (sizes, colours) with different prices.
        const exactIdx = delta.lineKey ? revertedItems.findIndex(it => getOrderItemMatchKey(it) === delta.lineKey) : -1;
        const idx = exactIdx !== -1 ? exactIdx : revertedItems.findIndex(
          it => it.sku === delta.sku && (it.variant_suffix || undefined) === (delta.variantSuffix || undefined)
        );
        if (idx !== -1) {
          revertedItems[idx].price_at_order = delta.oldPrice;
        }
      }
    }

    // Recalculate totals
    const grandTotal = calculateOrderFinancials(revertedItems, order.discount_percent || 0, order.vat_rate ?? 0.24).payableNow;

    const isOriginal = revNum === 1;
    const isCurrent = revNum === totalRevisions;
    const changeRecord = isOriginal ? null : log[totalRevisions - revNum]; // The change that produced this revision

    revisions.push({
      revisionNumber: revNum,
      label: isOriginal
        ? 'Αρχική Έκδοση'
        : isCurrent
          ? `Τρέχουσα Έκδοση (/${revNum})`
          : `Αναθεώρηση /${revNum}`,
      timestamp: changeRecord?.timestamp ?? order.created_at,
      totalDiff: isOriginal ? null : (grandTotal - revisions[revisions.length - 1].order.total_price),
      order: {
        ...order,
        items: revertedItems,
        total_price: grandTotal,
      },
    });
  }

  return revisions;
}
