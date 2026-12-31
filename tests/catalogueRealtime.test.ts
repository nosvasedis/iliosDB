import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createErpCatalogRealtimeScheduler, mergeProductsBySku, resolveErpProductRealtimePayload } from '../features/erpCatalog';
import { createSellerCatalogRealtimeScheduler, resolveSellerCatalogRealtimePayload } from '../features/sellerCatalog';
import type { Product } from '../types';

const CENTRAL = '00000000-0000-0000-0000-000000000001';

describe.each([
  { app: 'ERP', create: createErpCatalogRealtimeScheduler, linked: { table: 'recipes', new: { parent_sku: 'B2' } } },
  { app: 'seller', create: createSellerCatalogRealtimeScheduler, linked: { table: 'product_collections', new: { product_sku: 'B2' } } },
])('$app catalogue live updates', ({ create, linked }) => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const settle = () => vi.advanceTimersByTimeAsync(500);

  it('gathers changes into one refresh of the products concerned', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const scheduler = create(refresh, 500);
    scheduler.schedule({ table: 'products', new: { sku: 'A1' } });
    scheduler.schedule({ table: 'product_variants', new: { product_sku: 'A1' } });
    scheduler.schedule(linked);
    await settle();
    expect(refresh.mock.calls).toEqual([[['A1', 'B2']]]);
  });

  it('refreshes everything once after more than 50 products, or when a change names none', async () => {
    const refresh = vi.fn().mockResolvedValue(undefined);
    const scheduler = create(refresh, 500);
    for (let index = 0; index < 51; index += 1) scheduler.schedule({ table: 'products', new: { sku: `SKU${index}` } });
    await settle();
    expect(refresh.mock.calls).toEqual([[undefined]]);

    refresh.mockClear();
    scheduler.schedule({ table: 'product_variants', new: {} });
    await settle();
    expect(refresh.mock.calls).toEqual([[undefined]]);
  });
});

describe('differences between the two catalogues', () => {
  it('ERP reloads everything when collections change', () => {
    expect(resolveErpProductRealtimePayload({ table: 'collections', new: { id: 1 } })).toEqual({ type: 'full' });
  });

  it('seller follows stock in the central warehouse only', () => {
    const stock = (warehouse_id: string) => resolveSellerCatalogRealtimePayload({ table: 'inventory_balances', new: { warehouse_id, product_sku: 'A1' } });
    expect(stock('showroom')).toEqual({ type: 'ignore' });
    expect(stock(CENTRAL)).toEqual({ type: 'skus', skus: ['A1'] });
  });
});

describe('mergeProductsBySku', () => {
  it('replaces requested SKUs and keeps others', () => {
    const merged = mergeProductsBySku([{ sku: 'A' }, { sku: 'B' }] as Product[], [{ sku: 'B', description: 'updated' } as Product], ['B']);
    expect(merged).toEqual([{ sku: 'A' }, { sku: 'B', description: 'updated' }]);
  });
});
