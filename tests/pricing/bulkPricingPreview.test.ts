import { changedWholesaleLocks, wholesaleLock } from '../../utils/wholesaleLocks';
import { describe, expect, it } from 'vitest';
import { Gender, GlobalSettings, Material, Product, ProductionType } from '../../types';
import {
  buildBulkPricingPreview,
  countManualSellingPrices,
  filterPricingList,
  flattenInventoryForPricing,
  getCommitCandidates,
  resolveManualPreview,
  isSellingPriceManual,
  pricesMatch,
  resolveSellingPriceManualOverride,
  summarizePricingPreview,
} from '../../utils/bulkPricingPreview';

const settings = {
  silver_price_gram: 1,
  loss_percentage: 0,
  barcode_width_mm: 0,
  barcode_height_mm: 0,
  retail_barcode_width_mm: 0,
  retail_barcode_height_mm: 0,
  last_calc_silver_price: 1,
} as GlobalSettings;

const materials: Material[] = [];

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    sku: 'PN1',
    prefix: 'PN',
    category: 'Βραχιόλι',
    gender: Gender.Women,
    image_url: null,
    weight_g: 2,
    plating_type: 'None' as any,
    production_type: ProductionType.InHouse,
    active_price: 10,
    draft_price: 10,
    selling_price: 40,
    stock_qty: 0,
    sample_qty: 0,
    is_component: false,
    variants: [
      {
        suffix: 'X',
        description: 'Gold',
        stock_qty: 0,
        selling_price: 50,
        selling_price_manual_override: true,
      },
      {
        suffix: 'P',
        description: 'Silver',
        stock_qty: 0,
        selling_price: 30,
        selling_price_manual_override: false,
      },
    ],
    recipe: [],
    molds: [],
    labor: {
      casting_cost: 0,
      setter_cost: 0,
      technician_cost: 0,
      stone_setting_cost: 0,
      plating_cost_x: 0,
      plating_cost_d: 0,
      subcontract_cost: 0,
    },
    ...overrides,
  } as Product;
}

describe('bulkPricingPreview', () => {
  it.each(['formula', 'target', 'adjust'] as const)('protects locks with %s even when manual prices are included', markupMode => {
    const options = { markupMode, markupPercent: 20 };
    const locked = makeProduct({ wholesale_locked_suffixes: ['X'] });
    const rows = resolveManualPreview(buildBulkPricingPreview([locked], settings, materials, options), true);
    expect(filterPricingList(rows, 'locked', 'pn1x')).toHaveLength(1);
    expect(getCommitCandidates(rows).map(row => row.sku)).toEqual(markupMode === 'formula' ? ['PN1', 'PN1P'] : ['PN1P']);
    expect(summarizePricingPreview(rows)).toMatchObject({ locked: 1, manual: 0 });
    const all = makeProduct({ wholesale_locked: true });
    expect(getCommitCandidates(resolveManualPreview(buildBulkPricingPreview([all], settings, materials, options), true))).toEqual([]);
  });

  it('only writes actual differences and previews manual replacement at its computed value', () => {
    const options = { markupMode: 'adjust' as const, markupPercent: 10 };
    const items = [makeProduct(), makeProduct({ sku: 'STX304', is_component: true })];
    const rows = buildBulkPricingPreview(items, settings, materials, options);
    expect(rows).toHaveLength(2);
    expect(resolveManualPreview(rows, true).find(row => row.isManualPrice)?.newPrice).toBe(55);
    const same = resolveManualPreview(buildBulkPricingPreview(items, settings, materials, { ...options, markupPercent: 0 }), true);
    expect(getCommitCandidates(same)).toHaveLength(0);
    expect(filterPricingList(same, 'unchanged', '')).toHaveLength(2);
  });
  it('keeps individual selections when a SKU is unlocked and removes obsolete suffixes', () => {
    const p = makeProduct({ wholesale_locked: true, wholesale_locked_suffixes: ['X', 'deleted'] });
    const unlocked = { ...p, wholesale_locked: false };
    expect(wholesaleLock(p, 'new')).toBe('sku');
    expect(wholesaleLock(unlocked, 'X')).toBe('variant');
    expect(wholesaleLock(unlocked, 'P')).toBeNull();
    expect(changedWholesaleLocks(p, unlocked)).toEqual({ wholesale_locked: false, wholesale_locked_suffixes: ['X'] });
    const clean = makeProduct({ wholesale_locked_suffixes: ['X'] });
    expect(changedWholesaleLocks(clean, { ...clean, weight_g: 4 })).toEqual({});
  });

  it('detects manual selling prices on variants', () => {
    const product = makeProduct();
    expect(isSellingPriceManual(product, 'X', true)).toBe(true);
    expect(isSellingPriceManual(product, 'P', true)).toBe(false);
    expect(isSellingPriceManual(product, null, false)).toBe(false);
  });

  it('protects manual prices in selling formula mode', () => {
    const preview = buildBulkPricingPreview([makeProduct()], settings, materials, {
      markupMode: 'formula',
      markupPercent: 0,
    });

    const manual = preview.find((item) => item.variantSuffix === 'X');
    const automatic = preview.find((item) => item.variantSuffix === 'P');

    expect(manual?.status).toBe('manual_protected');
    expect(manual?.newPrice).toBe(50);
    expect(manual?.hasChange).toBe(false);
    expect(automatic?.status).not.toBe('manual_protected');
  });

  it('lists the code itself next to its variants for costs, and in wholesale only with the active method', () => {
    const items = [makeProduct(), makeProduct({ sku: 'STX304', is_component: true, variants: [] }), makeProduct({ sku: '000', variants: [] })];
    const codes = (rows: { sku: string; isBase?: boolean }[]) => rows.map(row => row.sku + (row.isBase ? ' base' : '')).sort();
    expect(codes(flattenInventoryForPricing(items, 'cost'))).toEqual(['PN1 base', 'PN1P', 'PN1X', 'STX304']);
    expect(codes(flattenInventoryForPricing(items, 'selling'))).toEqual(['PN1P', 'PN1X']);
    expect(codes(buildBulkPricingPreview(items, settings, materials, { markupMode: 'formula', markupPercent: 0 }))).toEqual(['PN1 base', 'PN1P', 'PN1X']);
    expect(codes(buildBulkPricingPreview(items, settings, materials, { markupMode: 'adjust', markupPercent: 5 }))).toEqual(['PN1P', 'PN1X']);
  });

  it('excludes manual items from default commit candidates', () => {
    const preview = buildBulkPricingPreview([makeProduct()], settings, materials, {
      markupMode: 'formula',
      markupPercent: 0,
    });

    const defaultCommit = getCommitCandidates(preview);

    expect(defaultCommit.some((item) => item.variantSuffix === 'X')).toBe(false);

    const includeManual = getCommitCandidates(resolveManualPreview(preview, true));

    expect(includeManual.some((item) => item.variantSuffix === 'X')).toBe(true);
  });

  it('filters and summarizes preview lists', () => {
    const preview = buildBulkPricingPreview([makeProduct()], settings, materials, {
      markupMode: 'formula',
      markupPercent: 0,
    });

    const manualOnly = filterPricingList(preview, 'manual', '');
    expect(manualOnly).toHaveLength(1);
    expect(manualOnly[0].variantSuffix).toBe('X');

    const summary = summarizePricingPreview(preview);
    expect(summary.manualProtected).toBe(1);
    expect(summary.total).toBe(3);
  });

  it('keeps stale formula prices automatic without inferring a manual override', () => {
    const product = makeProduct({
      variants: [
        {
          suffix: 'P',
          description: 'Silver',
          stock_qty: 0,
          selling_price: 99,
          selling_price_manual_override: false,
        },
      ],
    });

    const preview = buildBulkPricingPreview([product], settings, materials, {
      markupMode: 'formula', markupPercent: 0,
    });
    const variant = preview.find((item) => item.variantSuffix === 'P');
    expect(variant).toMatchObject({ currentPrice: 99, isManualPrice: false, status: 'will_update' });
    expect(product.variants![0].selling_price_manual_override).toBe(false);
  });

  it('counts manual selling prices across inventory', () => {
    expect(countManualSellingPrices([makeProduct()])).toBe(1);
  });

  it('resolves manual override from price vs suggested', () => {
    expect(resolveSellingPriceManualOverride(50, 40, false)).toBe(true);
    expect(resolveSellingPriceManualOverride(40, 40, false)).toBe(false);
    expect(resolveSellingPriceManualOverride(50, 40, true)).toBe(false);
    expect(pricesMatch(40.005, 40)).toBe(true);
  });
});
