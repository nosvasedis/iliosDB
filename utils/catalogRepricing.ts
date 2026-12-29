import { wholesaleLock } from './wholesaleLocks';
import { flattenInventoryForPricing, pricesMatch, type BulkPricingItem } from './bulkPricingPreview';
import type { GlobalSettings, Material, Product } from '../types';
import { ProductionType } from '../types';
import { mapProductsWithRelations } from '../features/products/mappers';
import { INITIAL_SETTINGS } from '../constants';
import { calculateProductCost, estimateVariantCost, getWholesalePriceFromProductCost, shouldUseSplitTechnicianCost } from './pricingEngine';
import { computeAutoLaborCosts } from './laborFormula';
import { isLegalReservedItemCode } from './legalItemCodes';
import { isSpecialCreationSku } from './specialCreationSku';

export interface PricingCatalogSnapshot {
  fingerprint: string;
  settings: Record<string, any>;
  products: Array<Record<string, any>>;
  variants: Array<Record<string, any>>;
  recipes: Array<Record<string, any>>;
  materials: Array<Record<string, any>>;
}

export interface CataloguePriceChange {
  sku: string;
  suffix: string | null;
  values: Record<string, number>;
  before: Record<string, number | null>;
  manualSelling: boolean;
  locked: boolean;
  /** Shared cost, the wholesale price stored now and the one the active method gives (null where the method does not price the code). */
  cost: number;
  storedSelling: number | null;
  suggestedSelling: number | null;
}

export function mapPricingSnapshot(snapshot: PricingCatalogSnapshot): { settings: GlobalSettings; products: Product[]; materials: Material[] } {
  const products = mapProductsWithRelations(snapshot.products as any, {
    variants: snapshot.variants as any,
    recipes: snapshot.recipes as any,
  }, { publicImageBaseUrl: '', centralWarehouseId: 'central', showroomWarehouseId: 'showroom' });
  const materials = snapshot.materials.map(row => ({ ...row, cost_per_unit: Number(row.cost_per_unit), variant_prices: row.variant_prices || {} })) as Material[];
  return { settings: { ...INITIAL_SETTINGS, ...snapshot.settings, silver_price_gram: Number(snapshot.settings.silver_price_gram) }, products, materials };
}

export function buildCatalogueRepricing(snapshot: PricingCatalogSnapshot, options: { replaceManualSelling?: boolean; /** Costs and labour only, ignoring differences under a cent. */ costOnly?: boolean } = {}): { rows: CataloguePriceChange[]; products: Product[]; masterCount: number; variantCount: number; lockedCodes: string[]; manualCodes: string[]; manualCount: number; serviceCount: number } {
  const { settings, products, materials } = mapPricingSnapshot(snapshot);
  if (!Number.isFinite(settings.silver_price_gram) || settings.silver_price_gram < 0) throw new Error('Μη έγκυρη τιμή ασημιού.');
  const productsMap = new Map(products.map(p => [p.sku, p]));
  const materialsMap = new Map(materials.map(m => [m.id, m]));
  const rawProducts = new Map(snapshot.products.map(p => [p.sku, p]));
  const rawVariants = new Map(snapshot.variants.map(v => [JSON.stringify([v.product_sku, v.suffix]), v]));
  // The engine's normal display behavior tolerates missing recipe references.
  // A persistent mass write must instead stop, including on circular graphs.
  const checkRecipe = (product: Product, path: Set<string>, depth: number) => {
    if (path.has(product.sku) || depth > 10) throw new Error(`Κυκλική ή υπερβολικά βαθιά συνταγή: ${product.sku}`);
    if (product.production_type === ProductionType.Imported) return;
    const next = new Set(path).add(product.sku);
    for (const item of product.recipe) {
      // Existing signed recipe adjustments retain the engine's cost deduction.
      if (!Number.isFinite(item.quantity)) throw new Error(`Μη έγκυρη ποσότητα συνταγής: ${product.sku}`);
      if (item.type === 'raw') {
        const material = materialsMap.get(item.id);
        if (!material || !Number.isFinite(material.cost_per_unit) || material.cost_per_unit < 0) throw new Error(`Λείπει υλικό ή έχει μη έγκυρο κόστος: ${product.sku}`);
      } else {
        const component = productsMap.get(item.sku);
        if (!component) throw new Error(`Λείπει εξάρτημα συνταγής: ${product.sku}`);
        checkRecipe(component, next, depth + 1);
      }
    }
  };
  const rows: CataloguePriceChange[] = [];
  const lockedCodes: string[] = [];
  const manualCodes: string[] = [];
  let serviceCount = 0;
  for (const product of products) {
    if (isLegalReservedItemCode(product.sku) || isSpecialCreationSku(product.sku)) { serviceCount++; continue; }
    checkRecipe(product, new Set(), 0);
    const rawMaster = rawProducts.get(product.sku)!;
    const process = (suffix: string | null, raw: Record<string, any>, manual: boolean) => {
      const locked = !!wholesaleLock(product, suffix);
      if (locked) lockedCodes.push(product.sku + (suffix ?? ' (βασικός)'));
      else if (manual && !product.is_component) manualCodes.push(product.sku + (suffix ?? ' (βασικός)'));
      const cost = suffix === null
        ? calculateProductCost(product, settings, materials, products, 0, new Set(), undefined, productsMap, materialsMap)
        : estimateVariantCost(product, suffix, settings, materials, products, undefined, productsMap, materialsMap);
      const values: Record<string, number> = { active_price: cost.total };
      if (suffix === null) {
        values.draft_price = cost.total;
        if (product.production_type === ProductionType.InHouse) {
          const auto = computeAutoLaborCosts(product, products, shouldUseSplitTechnicianCost(product), settings);
          if (auto.casting_cost !== undefined) values.labor_casting = auto.casting_cost;
          const technicianConfigured = Object.keys(settings.pricing_rules || {}).some(key => key.startsWith('technician_') || key === 'stx_technician_rate');
          if (technicianConfigured && auto.technician_cost !== undefined) values.labor_technician = auto.technician_cost;
          if (settings.pricing_rules?.plating_rate !== undefined) {
            if (auto.plating_cost_x !== undefined) values.labor_plating_x = auto.plating_cost_x;
            if (auto.plating_cost_d !== undefined) values.labor_plating_d = auto.plating_cost_d;
          }
        }
      }
      // STX is priced as a component cost by the existing new-product flow.
      const suggestedSelling = product.is_component ? null : getWholesalePriceFromProductCost(product, cost, settings);
      if (!options.costOnly && !locked && (!manual || options.replaceManualSelling) && suggestedSelling !== null) values.selling_price = suggestedSelling;
      const before: Record<string, number | null> = {};
      for (const [key, value] of Object.entries(values)) {
        if (!Number.isFinite(value) || value < 0 || value > 100000000) throw new Error(`Μη έγκυρη τιμή: ${product.sku}${suffix ?? ''}`);
        before[key] = raw[key] == null ? null : Number(raw[key]);
        // Include an unchanged manual price when explicitly replacing it, so
        // the transaction also resets its flag to automatic formula pricing.
        if (before[key] !== null && (options.costOnly ? pricesMatch(before[key]!, value) : Math.abs(before[key]! - value) < 0.000001) && !(key === 'selling_price' && manual && options.replaceManualSelling)) { delete values[key]; delete before[key]; }
      }
      // The draft cost only follows the cost; on its own it is not a change anyone can see.
      if (options.costOnly && Object.keys(values).join() === 'draft_price') return;
      if (Object.keys(values).length) rows.push({ sku: product.sku, suffix, values, before, locked, manualSelling: manual, cost: cost.total, storedSelling: raw.selling_price == null ? null : Number(raw.selling_price), suggestedSelling });
    };
    process(null, rawMaster, !!product.selling_price_manual_override);
    for (const variant of product.variants || []) {
      const rawVariant = rawVariants.get(JSON.stringify([product.sku, variant.suffix]))!;
      process(variant.suffix, rawVariant, !!variant.selling_price_manual_override);
    }
  }
  return { rows, products, lockedCodes, masterCount: rows.filter(r => r.suffix === null).length, variantCount: rows.filter(r => r.suffix !== null).length, manualCodes, manualCount: manualCodes.length, serviceCount };
}

/** Every code with its stored cost, and what the plan changes on it. */
export function costPreviewItems({ rows, products }: Pick<ReturnType<typeof buildCatalogueRepricing>, 'rows' | 'products'>): BulkPricingItem[] {
  const changes = new Map(rows.map(row => [JSON.stringify([row.sku, row.suffix]), row]));
  return flattenInventoryForPricing(products, 'cost').map(item => {
    const change = changes.get(JSON.stringify([item.masterSku, item.variantSuffix]));
    if (!change) return item;
    const newPrice = change.values.active_price ?? item.currentPrice;
    return { ...item, newPrice, costBasis: newPrice, hasChange: true, status: 'will_update' as const, laborChange: Object.keys(change.values).some(key => key.startsWith('labor_')) };
  });
}
