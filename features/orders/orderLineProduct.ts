import type { OrderItem, Product } from '../../types';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';

const KEPT_FIELDS = [
  'sku', 'prefix', 'category', 'description', 'gender', 'image_url', 'weight_g', 'secondary_weight_g',
  'plating_type', 'production_type', 'is_component', 'supplier_sku',
  'selling_price', 'selling_price_manual_override', 'active_price', 'draft_price',
] as const;

/**
 * The part of a product an order line needs when the product is no longer in the catalogue: what it was, its
 * picture and its prices. Stock, recipe, moulds and labour belong to the catalogue; copying them into every
 * line made orders almost ten times heavier, and every screen that lists orders downloads them.
 */
export function slimOrderLineProduct(product: Product): Product {
  const slim: Record<string, unknown> = { recipe: [], molds: [], collections: [] };
  for (const field of KEPT_FIELDS) {
    if (product[field] !== undefined) slim[field] = product[field];
  }
  slim.variants = (product.variants ?? []).map(({ suffix, description, selling_price, active_price }) => ({
    suffix, description, selling_price, active_price,
  }));
  return slim as unknown as Product;
}

export function slimOrderItems<T extends OrderItem>(items: T[]): T[] {
  return items.map((item) => (
    item?.product_details && !isSpecialCreationSku(item.sku)
      ? { ...item, product_details: slimOrderLineProduct(item.product_details) }
      : item
  ));
}

export function withSlimOrderItems<T extends { items: OrderItem[] }>(order: T): T {
  return Array.isArray(order.items) ? { ...order, items: slimOrderItems(order.items) } : order;
}
