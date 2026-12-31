import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { financeKeys } from '../features/finance/keys';

/**
 * Rules about what a screen must NOT do, which no rendered test would notice.
 * Do not add checks for wording, class names or imports here: test the behaviour instead.
 */
const read = (path: string) => readFileSync(path, 'utf8');

describe('source rules', () => {
  it('keeps finance data and the old catalogue out of browser storage', () => {
    const persisted = read('index.tsx').match(/PERSISTED_QUERY_ROOT_KEYS = new Set\(\[([\s\S]*?)\]\)/)![1];
    expect(persisted).toContain("'orders'");
    expect(persisted).not.toContain(`'${financeKeys.all[0]}'`);
    expect(persisted).not.toContain("'productsCatalog'");
  });

  it('never shows stock from old product copies on the mobile product screen', () => {
    expect(read('components/mobile/MobileProductDetails.tsx'))
      .not.toMatch(/(?:activeVariant|product)\.(stock_qty|sample_qty|reserved_qty|available_qty|location_stock|location_reserved|location_available)\b/);
  });

  it('does not load the heavy product list for seller browsing', () => {
    expect(read('components/seller/SellerApp.tsx')).toContain("const needsFullProducts = activePage === 'order-builder';");
    expect(read('components/seller/SellerCatalog.tsx')).not.toMatch(/useInfiniteQuery|getProductsCatalog|productsCatalog|api\.getCollections/);
    expect(read('components/seller/SellerCollections.tsx')).not.toMatch(/useQuery|api\.getCollections|getProducts\(/);
  });

  it('does not download the whole catalogue again whenever a screen opens', () => {
    const source = read('hooks/api/useProducts.ts');
    expect(source).not.toMatch(/staleTime:\s*options\.staleTime\s*\?\?\s*0/);
    expect(source).not.toMatch(/refetchOnMount:\s*options\.refetchOnMount\s*\?\?\s*'always'/);
  });
});
