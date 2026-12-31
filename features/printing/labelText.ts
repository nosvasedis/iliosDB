import type { PricingSettings } from '../../utils/pricingRules';
import { Product, ProductVariant } from '../../types';
import { isMulticolorSuffix } from '../products/multicolorStones';
import { FINISH_CODES, STONE_CODES_MEN, STONE_CODES_WOMEN } from '../../constants';
import { codifyPrice, formatCurrency, getLabelDisplayPrice, splitSkuComponents } from '../../utils/pricingEngine';
import { SIZE_TYPE_LENGTH, type ProductSizingInfo } from '../../utils/sizing';

export type LabelFormat = 'standard' | 'simple' | 'retail';
export type LabelPriceTier = 'wholesale' | 'retail';

export interface LabelTextOverrides {
  displaySku?: string;
  stone?: string;
  brand?: string;
  price?: string;
  metal?: string;
  size?: string;
}

export interface BuiltLabelText {
  sourceSku: string;
  displaySku: string;
  skuMaster: string;
  suffix: string;
  stone: string;
  brand: string;
  price: string;
  metal: string;
  size: string;
}

/** Keep the finish and the complete stone identifier together below the master.
 * Prefer the saved variant boundary, including masters ending in S or MS. */
export function retailSkuRows(t: BuiltLabelText): string[] {
  const code = t.displaySku;
  if (!code) return [];
  if (code === t.sourceSku && t.suffix && code === t.skuMaster + t.suffix) {
    return [t.skuMaster, t.suffix];
  }
  const { master, suffix } = splitSkuComponents(code);
  if (!suffix || !/^[A-ZΑ-Ω]+$/i.test(suffix)) return [code];
  const tail = suffix.toUpperCase();
  const stone = (value: string) => !!(STONE_CODES_MEN[value] || STONE_CODES_WOMEN[value]);
  if (stone(tail) || (FINISH_CODES[tail[0]] && (tail.length === 1 || stone(tail.slice(1))))) {
    return [master, suffix];
  }
  return [code];
}

export function formatStandardLabelSize(
  size: string,
  sizingType: ProductSizingInfo['type'] | undefined,
): string {
  const trimmedSize = size.trim();
  if (!trimmedSize || !sizingType) return '';

  if (sizingType === SIZE_TYPE_LENGTH) {
    const length = trimmedSize.replace(/\s*cm\s*$/i, '').trim();
    return length ? `${length}cm` : '';
  }

  const number = trimmedSize.replace(/^no\.?\s*/i, '').trim();
  return number ? `No${number}` : '';
}

export function composeStandardLabelPriceLine(
  price: string,
  size: string,
  sizingType: ProductSizingInfo['type'] | undefined,
): string {
  const formattedPrice = price.trim();
  const formattedSize = formatStandardLabelSize(size, sizingType);

  if (formattedPrice && formattedSize) return `${formattedPrice} / ${formattedSize}`;
  return formattedPrice || formattedSize;
}

interface BuildLabelTextInput {
  settings?: PricingSettings;
  product: Product;
  variant?: ProductVariant;
  format?: LabelFormat;
  size?: string;
  showPrice?: boolean;
  priceTier?: LabelPriceTier;
  /** Print the codified price (1 + cents + 9, e.g. 32,20€ → 132209) instead of the plain amount. */
  codifiedPrice?: boolean;
  overrides?: LabelTextOverrides;
}

export function getLabelSourceSku(product: Product, variant?: ProductVariant): string {
  return `${product?.sku || ''}${variant?.suffix || ''}`;
}

export function getDefaultLabelStone(product: Product, variant?: ProductVariant): string {
  const suffix = variant?.suffix || '';

  if (product.sku.startsWith('ST') && (variant?.suffix === '' || !variant)) {
    return '';
  }

  if (variant?.description) {
    // A label only has room for the name, not for the list of stones behind «Πολύχρωμες Διπλέτες (Κόπερ, Λάπις)».
    let desc = isMulticolorSuffix(suffix) ? variant.description.replace(/\s*\([^)]*\)\s*$/, '') : variant.description;
    const finishes = Object.values(FINISH_CODES);
    finishes.forEach((finish) => {
      if (finish) {
        const regex = new RegExp(`(^|\\s*-\\s*)${finish}(\\s*-\\s*|$)`, 'i');
        desc = desc.replace(regex, '').trim();
      }
    });
    desc = desc.replace(/Λουστρέ/gi, '').replace(/Πατίνα/gi, '').trim();
    desc = desc.replace(/^-+\s*/, '').replace(/\s*-+$/, '').trim();
    if (desc && desc.length > 2) return desc;
  }

  if (suffix) {
    const allStones = { ...STONE_CODES_MEN, ...STONE_CODES_WOMEN };
    const sortedCodes = Object.keys(allStones).sort((a, b) => b.length - a.length);
    for (const code of sortedCodes) {
      if (suffix.includes(code)) return (allStones as Record<string, string>)[code];
    }
  }

  return '';
}

export function getDefaultLabelPrice(
  product: Product,
  variant: ProductVariant | undefined,
  showPrice: boolean,
  priceTier: LabelPriceTier,
  settings?: PricingSettings,
  codifiedPrice = false,
): string {
  if (!showPrice) return '';
  const wholesalePrice = variant?.selling_price ?? product?.selling_price ?? 0;
  const displayPrice = getLabelDisplayPrice(wholesalePrice, priceTier, settings);
  if (displayPrice <= 0) return '';
  return codifiedPrice ? codifyPrice(displayPrice) : formatCurrency(displayPrice);
}

export function buildLabelText({
  settings,
  product,
  variant,
  format = 'standard',
  size,
  showPrice: showPriceProp,
  priceTier = 'wholesale',
  codifiedPrice = false,
  overrides,
}: BuildLabelTextInput): BuiltLabelText {
  const sourceSku = getLabelSourceSku(product, variant);
  const showPrice = showPriceProp ?? format !== 'retail';
  const defaults: BuiltLabelText = {
    sourceSku,
    displaySku: sourceSku,
    skuMaster: product.sku,
    suffix: variant?.suffix || '',
    stone: getDefaultLabelStone(product, variant),
    brand: 'ILIOS',
    price: getDefaultLabelPrice(product, variant, showPrice, priceTier, settings, codifiedPrice),
    metal: '925°',
    size: size || '',
  };

  return {
    ...defaults,
    ...overrides,
    // A previous manual price must never leak onto a hidden-price retail tag.
    ...(format === 'retail' && !showPrice ? { price: '' } : {}),
  };
}
