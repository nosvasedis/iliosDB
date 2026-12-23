export interface PurchaseChip {
  key: string;
  sku: string;
  variantSuffix: string;
  sizeInfo: string;
  source: 'order' | 'consignment';
  orderId?: string;
  orderLineId?: string;
  settlementId?: string;
  date?: string;
}

export function buildPurchaseChips(
  customerId: string,
  orders: Array<{ id: string; customer_id?: string | null; created_at?: string; items?: Array<{ sku: string; variant_suffix?: string | null; size_info?: string | null; line_id?: string | null }> }>,
  consignmentSales: Array<{ id: string; customerId: string; sku: string; variantSuffix: string; sizeInfo: string; soldAt: string }>,
  limit = 16,
): PurchaseChip[] {
  if (!customerId) return [];
  const seen = new Set<string>();
  const chips: PurchaseChip[] = [];
  const customerOrders = orders
    .filter((order) => order.customer_id === customerId)
    .sort((left, right) => String(right.created_at || '').localeCompare(String(left.created_at || '')));
  for (const order of customerOrders) {
    for (const item of order.items || []) {
      const key = `${item.sku}|${item.variant_suffix || ''}|${item.line_id || ''}`;
      if (seen.has(key)) continue;
      seen.add(key);
      chips.push({
        key,
        sku: item.sku,
        variantSuffix: item.variant_suffix || '',
        sizeInfo: item.size_info || '',
        source: 'order',
        orderId: order.id,
        orderLineId: item.line_id || '',
        date: order.created_at,
      });
    }
  }
  for (const sale of consignmentSales.filter((entry) => entry.customerId === customerId)) {
    const key = `consign|${sale.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    chips.push({ key, sku: sale.sku, variantSuffix: sale.variantSuffix, sizeInfo: sale.sizeInfo, source: 'consignment', settlementId: sale.id, date: sale.soldAt });
  }
  return chips.slice(0, limit);
}
