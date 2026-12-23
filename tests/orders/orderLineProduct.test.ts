import { describe, expect, it } from 'vitest';
import { slimOrderItems, withSlimOrderItems } from '../../features/orders/orderLineProduct';
import { normalizeOrderInventoryIdentities } from '../../features/inventory/repository';
import { getOrderCatalogPrice, setOrderItemsPriceMode } from '../../utils/orderPricing';

const product = {
  sku: 'DA001', prefix: 'DA', category: 'Δαχτυλίδι', description: 'Κύμα', gender: 'Women', image_url: 'https://x/a.jpg',
  weight_g: 3.2, selling_price: 20, active_price: 9, labor: { casting_cost: 1 }, recipe: [{ type: 'raw' }], molds: [{ code: 'L1' }],
  location_stock: { a: 4 }, stock_qty: 4, collections: [1],
  variants: [{ suffix: 'P', description: 'Επίχρυσο', selling_price: 25, active_price: 11, stock_qty: 3, location_stock: { a: 3 } }],
} as any;
const item = {
  sku: 'DA001', variant_suffix: 'P', quantity: 2, price_at_order: 25, size_info: '17', line_id: 'l1', notes: 'σημ.',
  price_override: true, product_details: product,
} as any;

describe('product copy inside an order line', () => {
  it('changes nothing on the line itself', () => {
    const [slim] = slimOrderItems([item]);
    const { product_details: _a, ...before } = item;
    const { product_details: _b, ...after } = slim;
    expect(after).toEqual(before);
    expect(item.product_details.labor).toBeDefined();
  });

  it('keeps identity, picture and prices, and drops stock and costing', () => {
    const slim = slimOrderItems([item])[0].product_details as any;
    expect(slim).toMatchObject({ sku: 'DA001', category: 'Δαχτυλίδι', gender: 'Women', image_url: 'https://x/a.jpg', selling_price: 20 });
    expect(slim.variants).toEqual([{ suffix: 'P', description: 'Επίχρυσο', selling_price: 25, active_price: 11 }]);
    for (const field of ['labor', 'location_stock', 'stock_qty']) expect(slim).not.toHaveProperty(field);
  });

  it('gives the same price for a product that left the catalogue', () => {
    const [slim] = slimOrderItems([item]);
    expect(getOrderCatalogPrice(slim.product_details!, 'P')).toBe(getOrderCatalogPrice(product, 'P'));
    expect(setOrderItemsPriceMode([slim], [], 'retail')[0].price_at_order)
      .toBe(setOrderItemsPriceMode([item], [], 'retail')[0].price_at_order);
  });

  it('is applied when an order is saved, and tolerates lines without a copy', () => {
    const saved = normalizeOrderInventoryIdentities({ id: 'o', items: [item, { ...item, product_details: undefined }] } as any);
    expect(saved.items[0].product_details).not.toHaveProperty('labor');
    expect(saved.items[1].product_details).toBeUndefined();
    expect(withSlimOrderItems({ items: undefined } as any)).toEqual({ items: undefined });
  });
});
