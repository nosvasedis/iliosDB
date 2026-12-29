// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { GlobalSettings, WholesalePricingMethod } from '../../types';
import { buildCatalogueRepricing, mapPricingSnapshot, type PricingCatalogSnapshot } from '../../utils/catalogRepricing';
import { buildBulkPricingPreview, formatPriceChangePercent } from '../../utils/bulkPricingPreview';
import { buildAutoMasterPrice, buildAutoPricedVariants } from '../../features/products/newProductHelpers';
import { buildRegistryTableVariants } from '../../features/products/productRegistryViewModels';
import { getSmartAddVariantSellingPrice } from '../../features/products/variantSmartAdd';
import { getOfferItemPrice } from '../../utils/offerPricing';
import { calculateProductCost, calculateWholesaleFromCost, estimateVariantCost, getIliosSuggestedPriceForProduct, getLabelDisplayPrice, getSuggestedWholesalePriceForProduct } from '../../utils/pricingEngine';
import { getWholesaleMethod } from '../../utils/pricingRules';
import { SCENARIO_SNOOZE_MS, isScenarioSnoozed, snoozeScenario, suggestPricingScenario } from '../../utils/silverScenario';

// Frozen copy of the catalogue rows behind the approved examples, at silver 1,50 €/g.
const product = (sku: string, gender: string, weight_g: number, labor: Record<string, number>, extra: Record<string, unknown> = {}) => ({
  sku, prefix: sku.slice(0, 2), category: 'Δοκιμή', gender, weight_g, secondary_weight_g: null, plating_type: 'None', production_type: 'InHouse',
  is_component: false, skip_casting: false, active_price: 0, draft_price: 0, selling_price: 0, selling_price_manual_override: false,
  labor_casting: 0, labor_setter: 0, labor_technician: 0, labor_stone_setting: 0, labor_plating_x: 0, labor_plating_d: 0, labor_subcontract: 0,
  ...labor, ...extra,
});
const variant = (product_sku: string, suffix: string, selling_price: number, selling_price_manual_override = false) =>
  ({ product_sku, suffix, description: '', stock_qty: 0, active_price: 0, selling_price, selling_price_manual_override });

const snapshot = (method?: WholesalePricingMethod, settings: Record<string, unknown> = {}): PricingCatalogSnapshot => ({
  fingerprint: 'fixture',
  settings: { silver_price_gram: 1.5, pricing_rules: { casting_rate: 0.2, stx_technician_rate: 0.7 }, ...(method ? { wholesale_pricing_method: method } : {}), ...settings },
  products: [
    product('RN001', 'Men', 10.3, { labor_casting: 2.06, labor_plating_x: 6.18, labor_technician: 5.15 }),
    product('RN034', 'Men', 8, { labor_casting: 1.6, labor_setter: 0.5, labor_plating_x: 4.8, labor_technician: 5.6 }),
    product('RN145', 'Men', 15.5, { labor_casting: 3.1, labor_plating_x: 9.3, labor_technician: 7.75 }),
    product('ST019', 'Women', 11.4, { labor_casting: 2.28, labor_setter: 2, labor_plating_x: 6.84, labor_technician: 5.7 }),
    product('ST757', 'Women', 8.2, { labor_casting: 2.52, labor_plating_x: 4.92, labor_plating_d: 2.64, labor_technician: 7.18 }, { secondary_weight_g: 4.4 }),
    product('ST757S', 'Women', 6.2, { labor_casting: 2.2, labor_setter: 4.8, labor_plating_x: 3.72, labor_plating_d: 2.88, labor_technician: 6.46 }, { secondary_weight_g: 4.8 }),
    product('DA1103', 'Women', 2.8, { labor_plating_x: 0.6, labor_technician: 1.1 }, { plating_type: 'Gold-Plated', production_type: 'Imported' }),
    product('MN106', 'Women', 0.8, { labor_casting: 0.16, labor_plating_x: 1.08, labor_technician: 1.04 }),
    product('STX303', 'Unisex', 1, { labor_plating_x: 0.6, labor_technician: 2 }, { is_component: true, labor_technician_manual_override: true }),
  ],
  variants: [
    variant('RN001', 'P', 60.8), variant('RN034', 'PAX', 55.4), variant('RN145', 'P', 91.5), variant('ST019', 'XAI', 116.9),
    variant('ST757', 'D', 81.4), variant('ST757S', 'DAK', 85.4), variant('DA1103', 'X', 22.1), variant('MN106', 'X', 17.2),
  ],
  recipes: [
    { id: 1, parent_sku: 'ST019', type: 'raw', quantity: 4, material_id: 'oval', component_sku: null },
    { id: 2, parent_sku: 'MN106', type: 'component', quantity: 1, material_id: null, component_sku: 'STX303' },
    { id: 3, parent_sku: 'ST757S', type: 'raw', quantity: 4, material_id: 'round', component_sku: null },
    { id: 4, parent_sku: 'RN034', type: 'raw', quantity: 1, material_id: 'men', component_sku: null },
  ],
  materials: [
    { id: 'men', name: 'men', cost_per_unit: 2, variant_prices: { LA: 4 } },
    { id: 'round', name: 'round', cost_per_unit: 0.4, variant_prices: { LE: 0.2 } },
    { id: 'oval', name: 'oval', cost_per_unit: 3.1, variant_prices: { AI: 4, PAX: 2.7 } },
  ],
});

const EXAMPLES: Array<[sku: string, suffix: string, cost: number, stored: number, ilios: number, multiplier: number, retail: number]> = [
  ['RN001', 'P', 22.66, 60.8, 50.5, 49.9, 149.7],
  ['RN034', 'PAX', 21.7, 55.4, 47.4, 47.7, 143.1],
  ['RN145', 'P', 34.1, 91.5, 76, 75, 225],
  ['ST019', 'XAI', 49.92, 116.9, 105.5, 109.8, 329.4],
  ['ST757', 'D', 31.24, 81.4, 68.8, 68.7, 206.1],
  ['ST757S', 'DAK', 34.44, 85.4, 74.4, 75.8, 227.4],
  ['DA1103', 'X', 8.96, 22.1, 19.3, 19.7, 59.1],
  ['MN106', 'X', 6.98, 17.2, 14.4, 15.4, 46.2],
];
const load = (method?: WholesalePricingMethod, extra: Record<string, unknown> = {}) => mapPricingSnapshot(snapshot(method, extra));
const price = (sku: string, suffix: string | null, { settings, products, materials }: ReturnType<typeof load>) =>
  getSuggestedWholesalePriceForProduct(products.find(p => p.sku === sku)!, suffix, settings, materials, products);

describe('wholesale scenarios', () => {
  it.each(EXAMPLES)('%s%s matches the approved prices from one shared cost', (sku, suffix, cost, _stored, ilios, multiplier, retail) => {
    const costs = (['ilios_formula', 'cost_multiplier', 'ilios_formula'] as const).map(method => {
      const data = load(method);
      expect(price(sku, suffix, data)).toBe(method === 'cost_multiplier' ? multiplier : ilios);
      expect(getIliosSuggestedPriceForProduct(data.products.find(p => p.sku === sku)!, suffix, data.settings, data.materials, data.products)).toBe(ilios);
      return estimateVariantCost(data.products.find(p => p.sku === sku)!, suffix, data.settings, data.materials, data.products);
    });
    expect(costs[0].rawTotal).toBeCloseTo(cost, 6);
    expect(costs[1]).toEqual(costs[0]);
    expect(costs[2]).toEqual(costs[0]);
    expect(getLabelDisplayPrice(multiplier, 'retail', load('cost_multiplier').settings)).toBeCloseTo(retail, 6);
  });

  it('multiplies the unrounded cost and rounds only the final price', () => {
    const cost = { rawTotal: 10.04, breakdown: { silver: 0, labor: 10.04, materials: 0 } };
    expect(calculateWholesaleFromCost(cost, 1, { wholesale_pricing_method: 'cost_multiplier' })).toBe(22.1);
    expect(calculateWholesaleFromCost(cost, 1, { wholesale_pricing_method: 'cost_multiplier', pricing_rules: { price_rounding_step: 0.5 } })).toBe(22);
  });

  it('ignores the Ilios parameters, while silver moves both methods', () => {
    const rules = { casting_rate: 0.2, stx_technician_rate: 0.7, ilios_labor_material_multiplier: 5, ilios_weight_surcharge: 9 };
    expect(price('RN001', 'P', load('cost_multiplier', { pricing_rules: rules }))).toBe(49.9);
    expect(price('RN001', 'P', load('ilios_formula', { pricing_rules: rules }))).not.toBe(50.5);
    // +1 €/g on 10,3 g: cost 32,96.
    expect(price('RN001', 'P', load('cost_multiplier', { silver_price_gram: 2.5 }))).toBe(72.5);
    expect(price('RN001', 'P', load('ilios_formula', { silver_price_gram: 2.5 }))).toBe(60.8);
  });

  it('treats missing and unknown methods as the Ilios Formula', () => {
    expect(price('RN001', 'P', load())).toBe(50.5);
    for (const value of [undefined, null, '', 'other']) expect(getWholesaleMethod({ wholesale_pricing_method: value })).toBe('ilios_formula');
  });

  it('keeps master, empty suffix, two-tone and manual labour costs', () => {
    const data = load('cost_multiplier');
    const base = data.products.find(p => p.sku === 'RN001')!;
    const gold = { ...base, plating_type: 'Gold-Plated' as any, labor: { ...base.labor, technician_cost: 20, technician_cost_manual_override: true } };
    for (const [p, suffix] of [[base, null], [base, ''], [gold, null], [gold, ''], [gold, 'P'], [data.products.find(x => x.sku === 'ST757')!, 'D']] as const) {
      const cost = suffix === null ? calculateProductCost(p, data.settings, data.materials, data.products) : estimateVariantCost(p, suffix, data.settings, data.materials, data.products);
      expect(getSuggestedWholesalePriceForProduct(p, suffix, data.settings, data.materials, data.products)).toBeCloseTo(Math.round(cost.rawTotal * 22) / 10, 6);
    }
    expect(calculateProductCost(gold, data.settings, [], []).breakdown.labor).toBeGreaterThan(20);
  });

  it('gives every entry point the same price', () => {
    for (const method of ['ilios_formula', 'cost_multiplier'] as const) {
      const { settings, products, materials } = load(method);
      const p = products.find(x => x.sku === 'ST019')!;
      const expected = method === 'cost_multiplier' ? 109.8 : 105.5;
      expect(buildAutoPricedVariants(p.variants!, p, settings, materials, products, p.weight_g, 0)[0].selling_price).toBe(expected);
      expect(getSmartAddVariantSellingPrice(p, 'XAI', settings, materials, products)).toBe(expected);
      expect(getOfferItemPrice(p, 'XAI', 1.5, { ...settings, silver_price_gram: 9 }, materials, products)).toBe(expected);
      expect(buildRegistryTableVariants([{ variantSku: 'ST019XAI', product: p, variant: p.variants![0], label: '', image: null }], settings, materials, products)[0].suggestedPrice).toBe(expected);
      expect(buildBulkPricingPreview([p], settings, materials, { markupMode: 'formula', markupPercent: 0 }).find(row => row.isVariant)).toMatchObject({ currentPrice: 116.9, newPrice: expected });
      expect(buildAutoMasterPrice(p, settings, materials, products, p.weight_g, 0, null)).toBe(getSuggestedWholesalePriceForProduct(p, null, settings, materials, products));
    }
  });
});

describe('catalogue repricing with a scenario', () => {
  it('shows stored and suggested prices, protects manual prices and leaves STX prices out', () => {
    const data = snapshot('cost_multiplier');
    data.variants[1].selling_price_manual_override = true;
    const { rows } = buildCatalogueRepricing(data);
    const row = (sku: string, suffix: string | null) => rows.find(r => r.sku === sku && r.suffix === suffix)!;
    expect(row('RN001', 'P')).toMatchObject({ storedSelling: 60.8, suggestedSelling: 49.9, values: { selling_price: 49.9 } });
    expect(row('RN034', 'PAX')).toMatchObject({ storedSelling: 55.4, suggestedSelling: 47.7 });
    expect(row('RN034', 'PAX').values.selling_price).toBeUndefined();
    expect(row('STX303', null).suggestedSelling).toBeNull();
    expect(row('STX303', null).values.selling_price).toBeUndefined();
    const replaced = buildCatalogueRepricing(data, { replaceManualSelling: true }).rows.find(r => r.sku === 'RN034' && r.suffix === 'PAX')!;
    expect(replaced.values.selling_price).toBe(47.7);
  });

  it('shows a dash instead of a percentage without a stored price', () => {
    expect(formatPriceChangePercent(0, 10)).toBe('—');
    expect(formatPriceChangePercent(null, 10)).toBe('—');
    expect(formatPriceChangePercent(60.8, 49.9)).toBe('−17,9%');
  });
});

describe('silver scenario advice', () => {
  const now = Date.parse('2026-12-29T12:00:00Z');
  const at = (hoursAgo: number, priceEurPerGram: number) => ({ quotedAt: new Date(now - hoursAgo * 3_600_000).toISOString(), priceEurPerGram });
  const suggest = (current: WholesalePricingMethod, quote: number, prices: Array<[number, number]>) =>
    suggestPricingScenario({ current, quote: at(0, quote), points: prices.map(([h, p]) => at(h, p)), now });

  beforeEach(() => localStorage.clear());

  it('proposes the matching method in both directions, and nothing when it is already active', () => {
    expect(suggest('ilios_formula', 1.6, [[160, 2.4], [20, 1.8], [1, 1.6]])).toMatchObject({ method: 'cost_multiplier', marketPrice: 1.6 });
    expect(suggest('cost_multiplier', 2.5, [[160, 1.9], [20, 2.2], [1, 2.5]])).toMatchObject({ method: 'ilios_formula' });
    expect(suggest('cost_multiplier', 1.6, [[20, 1.8], [1, 1.6]])).toBeNull();
    expect(suggest('ilios_formula', 2.5, [[20, 2.2], [1, 2.5]])).toBeNull();
  });

  it('stays quiet at the threshold, while hovering around it, and on missing or abandoned data', () => {
    expect(suggest('ilios_formula', 2, [[20, 1.9], [1, 1.9]])).toBeNull();
    expect(suggest('ilios_formula', 1.98, [[20, 2.03], [1, 1.98]])).toBeNull();
    expect(suggest('ilios_formula', 1.6, [])).toBeNull();
    expect(suggest('ilios_formula', 1.6, [[1, 1.6]])).toBeNull();
    expect(suggest('ilios_formula', 1.6, [[130, 1.7], [120, 1.6]])).toBeNull();
    expect(suggestPricingScenario({ current: 'ilios_formula', points: [at(2, 1.6), at(1, 1.6)], now })).toBeNull();
  });

  it('still works on a closed market weekend', () => {
    expect(suggest('ilios_formula', 1.6, [[70, 1.7], [50, 1.6]])?.method).toBe('cost_multiplier');
  });

  it('snoozes only the declined method, for a week', () => {
    snoozeScenario('cost_multiplier', now);
    expect(isScenarioSnoozed('cost_multiplier', now + SCENARIO_SNOOZE_MS - 1)).toBe(true);
    expect(isScenarioSnoozed('cost_multiplier', now + SCENARIO_SNOOZE_MS + 1)).toBe(false);
    expect(isScenarioSnoozed('ilios_formula', now)).toBe(false);
  });
});
