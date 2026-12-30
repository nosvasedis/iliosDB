import { DEFAULT_PRICING_RULES, WHOLESALE_COST_MULTIPLIER, getPricingRules, getWholesaleMethod, type PricingSettings } from './pricingRules';
import { Product, GlobalSettings, Material, WholesalePricingMethod, PlatingType, Gender, ProductVariant, ProductionType, RecipeItem, LaborCost } from '../types';
import { STONE_CODES_MEN, STONE_CODES_WOMEN, FINISH_CODES } from '../constants';
import { MULTICOLOR_CODE, multicolorKindFromText, multicolorName } from '../features/products/multicolorStones';
import {
    calculateTechnicianCostFromWeight,
    resolveCastingCost,
    getPlatingXFormulaLine,
    getPlatingDFormulaLine,
    resolveTechnicianCostMaster,
    resolveTechnicianCostVariant,
} from './laborFormula';

export { formatDecimal, formatCurrency } from './numberFormat';

/**
 * Rounds a price to the nearest 10 cents (e.g., 21.54 -> 21.50, 21.56 -> 21.60).
 */
export const roundPrice = (price: number, settings?: PricingSettings): number => {
    if (price === 0) return 0;
    const cents = Math.round(getPricingRules(settings).price_rounding_step * 100);
    return parseFloat((Math.round(price * 100 / cents) * cents / 100).toFixed(2));
};

/**
 * Codifies a price for Retail Label.
 * Format: 1 + PriceInteger + 9
 * Example: 36.90 -> 3690 -> 136909
 */
export const codifyPrice = (price: number): string => {
    if (!price || price <= 0) return '';
    // Convert to integer cents (e.g. 36.90 -> 3690)
    const cents = Math.round(price * 100);
    return `1${cents}9`;
};

export const RETAIL_LABEL_PRICE_MULTIPLIER = DEFAULT_PRICING_RULES.retail_multiplier;

export const getLabelDisplayPrice = (wholesale: number, tier: 'wholesale' | 'retail', settings?: PricingSettings): number =>
    tier === 'retail' ? wholesale * getPricingRules(settings).retail_multiplier : wholesale;

/**
 * Calculates the Ilios Formula wholesale price, whatever method is active.
 * Formula: (Non-Metal Costs * 2) + Metal Cost + (2€ * Total Weight)
 */
export const calculateSuggestedWholesalePrice = (
    totalWeight: number,
    silverCost: number,
    laborCost: number,
    materialCost: number,
    settings?: PricingSettings
): number => {
    const rules = getPricingRules(settings);
    const nonMetalCost = laborCost + materialCost;
    const weightSurcharge = totalWeight * rules.ilios_weight_surcharge;
    const suggestedPrice = (nonMetalCost * rules.ilios_labor_material_multiplier) + silverCost + weightSurcharge;
    return roundPrice(suggestedPrice, settings);
};

type CostResult = { rawTotal: number; breakdown: any };

/**
 * Wholesale price from an already calculated cost. Both methods read the same cost, and only
 * the final price is rounded. The active method is used unless one is asked for explicitly.
 */
export const calculateWholesaleFromCost = (
    cost: CostResult,
    totalWeight: number,
    settings?: PricingSettings,
    method: WholesalePricingMethod = getWholesaleMethod(settings),
): number => method === 'cost_multiplier'
    ? roundPrice(cost.rawTotal * WHOLESALE_COST_MULTIPLIER, settings)
    : calculateSuggestedWholesalePrice(totalWeight, cost.breakdown.silver, cost.breakdown.labor, cost.breakdown.materials, settings);

export const calculateTechnicianCost = (weight_g: number, settings?: PricingSettings): number =>
    calculateTechnicianCostFromWeight(weight_g, settings);

export const calculatePlatingCost = (weight_g: number, plating_type: PlatingType, settings?: PricingSettings): number => {
    if (plating_type === PlatingType.GoldPlated || plating_type === PlatingType.Platinum) {
        return weight_g * getPricingRules(settings).plating_rate;
    }
    return 0;
};

export interface SupplierAnalysis {
    intrinsicValue: number;
    theoreticalMakeCost: number;
    supplierPremium: number;
    premiumPercent: number;
    verdict: 'Excellent' | 'Fair' | 'Expensive' | 'Overpriced';
    effectiveSilverPrice: number;
    hasHiddenMarkup: boolean;
    laborEfficiency: 'Cheaper' | 'Similar' | 'More Expensive';
    platingEfficiency: 'Cheaper' | 'Similar' | 'More Expensive';
    breakdown: {
        silverCost: number;
        materialCost: number;
        estLabor: number;
        supplierReportedTotalLabor: number;
    }
}

export const analyzeSupplierValue = (
    weight: number,
    supplierCost: number,
    recipe: RecipeItem[],
    settings: GlobalSettings,
    allMaterials: Material[],
    allProducts: Product[],
    reportedLabor: LaborCost
): SupplierAnalysis => {
    const silverCost = weight * settings.silver_price_gram;
    let materialCost = 0;
    recipe.forEach(item => {
        if (item.type === 'raw') {
            const mat = allMaterials.find(m => m.id === item.id);
            if (mat) materialCost += (mat.cost_per_unit * item.quantity);
        } else if (item.type === 'component') {
            const sub = allProducts.find(p => p.sku === item.sku);
            if (sub) {
                // Use stored cost for supplier analysis as we don't have the full tree easily here
                materialCost += (sub.supplier_cost || sub.draft_price || 0) * item.quantity;
            }
        }
    });

    const intrinsicValue = silverCost + materialCost;
    const estCasting = weight * getPricingRules(settings).casting_rate;
    const estTechnician = calculateTechnicianCost(weight, settings);
    const estPlating = (reportedLabor.plating_cost_x > 0 || reportedLabor.plating_cost_d > 0)
        ? calculatePlatingCost(weight, PlatingType.GoldPlated, settings)
        : 0;

    const estimatedInternalLabor = estCasting + estTechnician + estPlating;
    const theoreticalMakeCost = intrinsicValue + estimatedInternalLabor;

    const reportedLaborTotal = (reportedLabor.technician_cost || 0) + (reportedLabor.stone_setting_cost || 0);
    const reportedPlatingTotal = (reportedLabor.plating_cost_x || 0) + (reportedLabor.plating_cost_d || 0);
    const reportedTotalExtras = reportedLaborTotal + reportedPlatingTotal;

    let laborEfficiency: SupplierAnalysis['laborEfficiency'] = 'Similar';
    const laborDiff = reportedLaborTotal - (estCasting + estTechnician);
    if (reportedLaborTotal > 0) {
        if (laborDiff < -0.5) laborEfficiency = 'Cheaper';
        else if (laborDiff > 1.0) laborEfficiency = 'More Expensive';
    }

    let platingEfficiency: SupplierAnalysis['platingEfficiency'] = 'Similar';
    const platingDiff = reportedPlatingTotal - estPlating;
    if (reportedTotalExtras > 0 && weight > 0) {
        const residualForMetal = supplierCost - materialCost - reportedTotalExtras;
        const effectiveSilverPrice = residualForMetal / weight;

        const supplierPremium = supplierCost - intrinsicValue;
        const premiumPercent = supplierCost > 0 ? (supplierPremium / supplierCost) * 100 : 0;

        let verdict: SupplierAnalysis['verdict'] = 'Fair';
        if (supplierCost <= theoreticalMakeCost * 0.95) verdict = 'Excellent';
        else if (supplierCost <= theoreticalMakeCost * 1.3) verdict = 'Fair';
        else if (supplierCost <= theoreticalMakeCost * 1.8) verdict = 'Expensive';
        else verdict = 'Overpriced';

        return {
            intrinsicValue: roundPrice(intrinsicValue, settings),
            theoreticalMakeCost: roundPrice(theoreticalMakeCost, settings),
            supplierPremium: roundPrice(supplierPremium, settings),
            premiumPercent: parseFloat(premiumPercent.toFixed(1)),
            verdict,
            effectiveSilverPrice: parseFloat(effectiveSilverPrice.toFixed(3)),
            hasHiddenMarkup: effectiveSilverPrice > (settings.silver_price_gram * 1.15),
            laborEfficiency,
            platingEfficiency: reportedPlatingTotal > 0 ? (platingDiff < -0.2 ? 'Cheaper' : (platingDiff > 0.5 ? 'More Expensive' : 'Similar')) : 'Similar',
            breakdown: { silverCost, materialCost, estLabor: estimatedInternalLabor, supplierReportedTotalLabor: reportedTotalExtras }
        };
    }
    return {
        intrinsicValue: roundPrice(intrinsicValue, settings),
        theoreticalMakeCost: roundPrice(theoreticalMakeCost, settings),
        supplierPremium: 0,
        premiumPercent: 0,
        verdict: 'Fair',
        effectiveSilverPrice: 0,
        hasHiddenMarkup: false,
        laborEfficiency,
        platingEfficiency: 'Similar',
        breakdown: { silverCost, materialCost, estLabor: estimatedInternalLabor, supplierReportedTotalLabor: 0 }
    };
};

export const calculateProductCost = (
    product: Product,
    settings: GlobalSettings,
    allMaterials: Material[],
    allProducts: Product[],
    depth: number = 0,
    visitedSkus: Set<string> = new Set(),
    silverPriceOverride?: number,
    productsMap?: Map<string, Product>,
    materialsMap?: Map<string, Material>
): { total: number; rawTotal: number; breakdown: any } => {
    if (visitedSkus.has(product.sku)) return { total: 0, rawTotal: 0, breakdown: { error: 'Circular Dependency' } };
    const newVisited = new Set(visitedSkus);
    newVisited.add(product.sku);
    if (depth > 10) return { total: 0, rawTotal: 0, breakdown: {} };
    const silverPrice = silverPriceOverride !== undefined ? silverPriceOverride : settings.silver_price_gram;

    if (product.production_type === ProductionType.Imported) {
        // For Imported Products: Use Total Weight (Basic + Secondary) for Silver and Technician cost.
        const totalWeight = product.weight_g + (product.secondary_weight_g || 0);
        const silverCost = totalWeight * silverPrice;
        const technicianCost = totalWeight * (product.labor.technician_cost || 0);

        let platingCost = 0;
        if (product.plating_type === PlatingType.TwoTone) {
            // D (Two-Tone): For Imported, plating_cost_d is stored as TOTAL COST (not rate) via UI effect.
            platingCost = product.labor.plating_cost_d || 0;
        } else if (product.plating_type !== PlatingType.None || (product.labor.plating_cost_x || 0) > 0) {
            // X or H (Gold/Platinum) OR Explicit Cost entered: stored as RATE (per gram) in UI.
            platingCost = totalWeight * (product.labor.plating_cost_x || 0);
        }

        const stoneCost = product.labor.stone_setting_cost || 0;
        const totalCost = silverCost + technicianCost + platingCost + stoneCost;
        return {
            total: roundPrice(totalCost, settings),
            rawTotal: totalCost,
            breakdown: { silver: silverCost, labor: technicianCost + platingCost, materials: stoneCost, details: { technician_cost: technicianCost, plating_cost: platingCost, stone_setting_cost: stoneCost, total_weight: totalWeight } }
        };
    }

    const totalWeight = product.weight_g + (product.secondary_weight_g || 0);
    const silverBaseCost = totalWeight * silverPrice;

    let materialsCost = 0;
    product.recipe.forEach(item => {
        if (item.type === 'raw') {
            const mat = materialsMap ? materialsMap.get(item.id) : allMaterials.find(m => m.id === item.id);
            if (mat) {
                // Accumulate with 4-decimal precision to avoid float drift (e.g. 2.70 -> 2.62)
                const lineCost = mat.cost_per_unit * item.quantity;
                materialsCost = parseFloat((materialsCost + lineCost).toFixed(4));
            }
        } else if (item.type === 'component') {
            const subProduct = productsMap ? productsMap.get(item.sku) : allProducts.find(p => p.sku === item.sku);
            if (subProduct) {
                const subCost = calculateProductCost(subProduct, settings, allMaterials, allProducts, depth + 1, newVisited, silverPriceOverride, productsMap, materialsMap);
                // Use rawTotal for accumulation to prevent premature rounding errors
                const lineCost = subCost.rawTotal * item.quantity;
                materialsCost = parseFloat((materialsCost + lineCost).toFixed(4));
            }
        }
    });

    const labor: Partial<LaborCost> = product.labor || {};
    const useSplitTechnician = shouldUseSplitTechnicianCost(product);
    const technicianCost = resolveTechnicianCostMaster(labor, product, useSplitTechnician, settings);
    const castingCost = resolveCastingCost(labor, product, settings);

    const platingX = settings.pricing_rules?.plating_rate !== undefined
        ? getPlatingXFormulaLine(labor as LaborCost, product, allProducts, settings).total
        : labor.plating_cost_x || 0;
    const platingD = settings.pricing_rules?.plating_rate !== undefined
        ? getPlatingDFormulaLine(labor as LaborCost, product, allProducts, settings).total
        : labor.plating_cost_d || 0;
    // Master calculation determines plating based on its own type
    let platingCost = 0;
    if (product.plating_type === PlatingType.GoldPlated || product.plating_type === PlatingType.Platinum) {
        platingCost = platingX;
    } else if (product.plating_type === PlatingType.TwoTone) {
        platingCost = platingD;
    }

    const laborTotal = castingCost + (labor.setter_cost || 0) + technicianCost + (labor.subcontract_cost || 0) + platingCost;
    const totalCost = silverBaseCost + materialsCost + laborTotal;

    return {
        total: roundPrice(totalCost, settings),
        rawTotal: totalCost,
        breakdown: {
            silver: silverBaseCost,
            materials: parseFloat(materialsCost.toFixed(2)), // Final visual rounding
            labor: laborTotal,
            details: { ...(product.labor || {}), casting_cost: castingCost, setter_cost: labor.setter_cost || 0, technician_cost: technicianCost, subcontract_cost: labor.subcontract_cost || 0, plating_cost: platingCost, total_weight: totalWeight }
        }
    };
};

/**
 * Transliterates Greek characters to Latin for Barcode compatibility (Code 128).
 * Strips combining marks first (Greek tonos/dialytika, Latin accents) so precomposed
 * vowels like ά/έ/ό map via their base letters; otherwise they survive as non-ASCII and
 * filename sanitization treats them as word boundaries (extra underscores).
 */
export const transliterateForBarcode = (input: string): string => {
    const base = input.normalize('NFD').replace(/\p{M}/gu, '');
    const greekToLatinMap: Record<string, string> = {
        'Α': 'A', 'Β': 'V', 'Γ': 'G', 'Δ': 'D', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'I', 'Θ': 'TH',
        'Ι': 'I', 'Κ': 'K', 'Λ': 'L', 'Μ': 'M', 'Ν': 'N', 'Ξ': 'X', 'Ο': 'O', 'Π': 'P',
        'Ρ': 'R', 'Σ': 'S', 'Τ': 'T', 'Υ': 'Y', 'Φ': 'F', 'Χ': 'CH', 'Ψ': 'PS', 'Ω': 'O',
        'α': 'a', 'β': 'v', 'γ': 'g', 'δ': 'd', 'ε': 'e', 'ζ': 'z', 'η': 'i', 'θ': 'th',
        'ι': 'i', 'κ': 'k', 'λ': 'l', 'μ': 'm', 'ν': 'n', 'ξ': 'x', 'ο': 'o', 'π': 'p',
        'ρ': 'r', 'σ': 's', 'τ': 't', 'υ': 'y', 'φ': 'f', 'χ': 'ch', 'ψ': 'ps', 'ω': 'o',
        'ς': 's'
    };
    return base.split('').map(char => greekToLatinMap[char] || char).join('');
};

/**
 * BRIDGING FUNCTION: Matches a scanned Latin barcode back to a Greek SKU in the database.
 */
export function findProductByScannedCode<
    TProduct extends { sku: string; variants?: Array<{ suffix: string }> },
>(scanned: string, products: TProduct[]): {
    product: TProduct;
    variant: NonNullable<TProduct['variants']>[number] | undefined;
} | null {
    const cleanScanned = scanned.trim().toUpperCase();
    // Reserved systemic order line code (special creations) — never resolve as a catalog product.
    if (cleanScanned === 'SP') return null;

    for (const p of products) {
        const defaultVariant = p.variants?.find(v => v.suffix === '');
        if (p.sku.toUpperCase() === cleanScanned) return { product: p, variant: defaultVariant };
        if (transliterateForBarcode(p.sku).toUpperCase() === cleanScanned) return { product: p, variant: defaultVariant };
        if (p.variants) {
            for (const v of p.variants) {
                const fullGreek = (p.sku + v.suffix).toUpperCase();
                const fullLatin = transliterateForBarcode(fullGreek);
                if (fullGreek === cleanScanned || fullLatin === cleanScanned) {
                    return { product: p, variant: v };
                }
            }
        }
    }
    return null;
}

/**
 * The variant a scanned code stands for. A main code is enough when the product has no variants or only
 * one; with more to choose from, `null` says that the order would not know which one to make.
 */
export function resolveScannedVariant(product: Product, variant: ProductVariant | undefined): ProductVariant | undefined | null {
  const variants = product.variants || [];
  if (variant || variants.length === 0) return variant;
  return variants.length === 1 ? variants[0] : null;
}

/** Where a variant's saved description can be read: the text itself, or the product that holds the variant. */
export type VariantDescriptionSource = string | { variants?: ReadonlyArray<{ suffix: string; description?: string | null }> | null } | null;

/**
 * INTELLIGENT DECOMPOSITION
 * Analyzes a variant suffix to extract the Finish Code (e.g., P, X, D) and the Stone/Detail code (e.g., CO, AI).
 * MUL means either Διπλέτες or Ζιργκόν; pass the product (or description) to get the exact name.
 */
export const getVariantComponents = (suffix: string, gender?: Gender, described?: VariantDescriptionSource) => {
    const components = parseVariantComponents(suffix, gender);
    if (!described || components.stone.code !== MULTICOLOR_CODE) return components;
    const wanted = suffix.trim().toUpperCase();
    const description = typeof described === 'string'
        ? described
        : described.variants?.find(variant => variant.suffix.toUpperCase() === wanted)?.description;
    return { ...components, stone: { ...components.stone, name: multicolorName(multicolorKindFromText(description)) } };
};

const parseVariantComponents = (suffix: string, gender?: Gender) => {
    let relevantStones: Record<string, string> = {};
    if (gender === Gender.Men) relevantStones = STONE_CODES_MEN;
    else if (gender === Gender.Women) relevantStones = STONE_CODES_WOMEN;
    else relevantStones = { ...STONE_CODES_MEN, ...STONE_CODES_WOMEN };

    const cleanSuffix = suffix.toUpperCase();
    let workingString = cleanSuffix;

    let detectedStoneCode = '';
    let detectedFinishCode = '';
    let detectedBridge = '';

    // Metal finish letters — always exactly one of these, or none (λουστρέ).
    const possibleFinishes = ['P', 'X', 'D', 'H'];

    // PRE-STEP: Handle leading prefix characters that come before the finish code.
    // The structure is: [prefix][finish P/D/H/X][stone] or [stone only] (λουστρέ).
    // e.g. "SDLE"  → prefix "S" (part of master SKU display), finish "D", stone "LE"
    // e.g. "MSPAK" → prefix "MS", finish "P", stone "AK"
    // e.g. "TG"    → no finish anywhere → pure stone (λουστρέ), prefixLength = 0
    // e.g. "SD"    → "SD" is itself a known stone (Σοδαλίτης) → λουστρέ, prefixLength = 0
    let prefixLength = 0;
    if (!possibleFinishes.includes(cleanSuffix.charAt(0))) {
        if ((relevantStones as any)[cleanSuffix]) {
            // Entire suffix is a known stone code → λουστρέ variant, return immediately.
            return {
                finish: { code: '', name: FINISH_CODES[''] },
                bridge: '',
                stone: { code: cleanSuffix, name: (relevantStones as any)[cleanSuffix] },
                prefixLength: 0
            };
        }
        const firstFinishIdx = [...cleanSuffix].findIndex(c => possibleFinishes.includes(c));
        if (firstFinishIdx > 0) {
            prefixLength = firstFinishIdx;
            workingString = cleanSuffix.slice(firstFinishIdx);
        }
    }

    // STRATEGY 1: LOOKAHEAD FOR FINISH CODE FIRST
    // If workingString starts with a known finish (P, X, D, H) and the remainder is a valid stone or empty,
    // we prioritize this decomposition. This solves conflicts like "PCO" (Patina + Copper vs Lustre + Green Copper).
    const firstChar = workingString.charAt(0);
    const restOfSuffix = workingString.substring(1);

    if (possibleFinishes.includes(firstChar)) {
        let potentialStone = restOfSuffix;
        let potentialBridge = '';
        if (restOfSuffix.endsWith('S')) {
            potentialStone = restOfSuffix.slice(0, -1);
            potentialBridge = 'S';
        }

        // If the rest is empty or a known stone code, we've found our finish.
        if (potentialStone === '' || (relevantStones as any)[potentialStone]) {
            detectedFinishCode = firstChar;
            detectedStoneCode = potentialStone;
            detectedBridge = potentialBridge;

            return {
                finish: {
                    code: detectedFinishCode,
                    name: FINISH_CODES[detectedFinishCode] || FINISH_CODES['']
                },
                bridge: detectedBridge,
                stone: {
                    code: detectedStoneCode,
                    name: (relevantStones as any)[detectedStoneCode] || detectedStoneCode || ''
                },
                prefixLength
            };
        }
    }

    // STRATEGY 2: Find Stone Code from the END (Standard stripping)
    const stoneKeys = Object.keys(relevantStones).sort((a, b) => b.length - a.length);
    for (const sCode of stoneKeys) {
        if (workingString.endsWith(sCode)) {
            detectedStoneCode = sCode;
            workingString = workingString.slice(0, -sCode.length);
            break;
        }
    }

    // Handle 'S' Bridge Indicator
    if (workingString.endsWith('S')) {
        detectedBridge = 'S';
        workingString = workingString.slice(0, -1);
    }

    // What remains is the finish code
    const finishKeys = Object.keys(FINISH_CODES).filter(k => k !== '').sort((a, b) => b.length - a.length);
    for (const fCode of finishKeys) {
        if (workingString === fCode) {
            detectedFinishCode = fCode;
            break;
        }
    }

    // STRATEGY 3 (FALLBACK): If no exact finish match found, check if it starts with a finish code
    if (!detectedFinishCode && workingString.length > 0) {
        for (const fCode of finishKeys) {
            if (workingString.startsWith(fCode)) {
                detectedFinishCode = fCode;
                if (!detectedStoneCode) {
                    const potentialStone = workingString.substring(fCode.length);
                    if (potentialStone) {
                        detectedStoneCode = potentialStone;
                    }
                }
                break;
            }
        }
    }

    return {
        finish: {
            code: detectedFinishCode,
            name: FINISH_CODES[detectedFinishCode] || FINISH_CODES['']
        },
        bridge: detectedBridge,
        stone: {
            code: detectedStoneCode,
            name: (relevantStones as any)[detectedStoneCode] || detectedStoneCode || ''
        },
        prefixLength
    };
};

/** Master Εργατικά / product-level technician uses D-split when TwoTone or any D variant exists. */
export function shouldUseSplitTechnicianCost(
    product: Pick<Product, 'plating_type' | 'gender' | 'variants'>,
): boolean {
    if (product.plating_type === PlatingType.TwoTone) return true;
    return (product.variants || []).some(
        (v) => getVariantComponents(v.suffix, product.gender).finish.code === 'D',
    );
}

/** SKU has both D and non-D variants — per-variant technician rules differ when auto. */
export function hasMixedTechnicianVariants(product: Product): boolean {
    const variants = product.variants || [];
    if (variants.length === 0) return false;
    let hasD = false;
    let hasNonD = false;
    for (const v of variants) {
        const code = getVariantComponents(v.suffix, product.gender).finish.code;
        if (code === 'D') hasD = true;
        else hasNonD = true;
    }
    return hasD && hasNonD;
}

/**
 * Finish + stone codes for UI (order lines, labels). For Λουστρέ (no P/X/D/H finish), stored
 * suffixes may include a leading "BAS" before the stone segment (e.g. BASTG → show TG only).
 *
 * Women's "PCO" is ambiguous: Πατίνα+Κόπερ (P + CO) vs atomic stone PCO (Πράσινο Κόπερ).
 * If the product has another clearly patina line (P + stone), we keep P+CO; otherwise we show
 * PCO as a single lustre stone when multiple variants exist (solo PCO keeps parser default).
 */
export const getVariantSuffixDisplayCodes = (
    suffix: string | undefined,
    gender?: Gender,
    product?: Product | null
): { finishCode: string; stoneCode: string } => {
    const clean = (suffix || '').trim().toUpperCase();
    if (!clean) return { finishCode: '', stoneCode: '' };

    let { finish, stone } = getVariantComponents(clean, gender);

    if (
        gender === Gender.Women &&
        clean === 'PCO' &&
        product?.variants &&
        product.variants.length > 1
    ) {
        const upper = (s: string) => (s || '').trim().toUpperCase();
        const hasOtherPatina = product.variants.some(v => {
            const s = upper(v.suffix);
            if (s === '' || s === 'PCO') return false;
            if (s[0] !== 'P' || s.length < 2) return false;
            const comp = getVariantComponents(s, Gender.Women);
            return comp.finish.code === 'P' && !!comp.stone.code;
        });
        if (!hasOtherPatina) {
            return { finishCode: '', stoneCode: 'PCO' };
        }
    }

    if (!finish.code && clean.startsWith('BAS') && clean.length > 3) {
        const tail = clean.slice(3);
        const re = getVariantComponents(tail, gender);
        // Tail may be a normal variant (e.g. PCO → Πατίνα+CO); keep original decomposition.
        if (re.finish.code) {
            return { finishCode: finish.code, stoneCode: stone.code };
        }
        if (re.stone.code) {
            return { finishCode: '', stoneCode: re.stone.code };
        }
        return { finishCode: '', stoneCode: tail };
    }

    return { finishCode: finish.code, stoneCode: stone.code };
};

/**
 * Helper to split a full SKU into master and suffix parts for visualization.
 * Understands that P/D/H/X is always the metal finish letter; any letters between
 * the digits and the first finish letter belong to the master SKU display.
 * e.g. "DA752SDLE" → master "DA752S", suffix "DLE"  (D=finish, LE=stone)
 * e.g. "BR001MSPAK" → master "BR001MS", suffix "PAK" (P=finish, AK=stone)
 * e.g. "RN045TG"   → master "RN045",   suffix "TG"  (λουστρέ, TG=stone)
 */
export const splitSkuComponents = (fullSku: string): { master: string, suffix: string } => {
    const match = fullSku.match(/^([A-ZΑ-Ω]{2,3}\d+)(.*)$/i);
    if (match) {
        const baseMaster = match[1];
        const remainder = match[2];
        if (remainder) {
            const upperRemainder = remainder.toUpperCase();
            const allStones = { ...STONE_CODES_MEN, ...STONE_CODES_WOMEN };
            const possibleFinishes = ['P', 'X', 'D', 'H'];
            // If the entire remainder is a known stone code it's a λουστρέ variant — keep as-is.
            if (allStones[upperRemainder]) {
                return { master: baseMaster, suffix: remainder };
            }
            // Any letters before the first finish code belong to the master SKU.
            const firstFinishIdx = [...upperRemainder].findIndex(c => possibleFinishes.includes(c));
            if (firstFinishIdx > 0) {
                return {
                    master: baseMaster + remainder.slice(0, firstFinishIdx),
                    suffix: remainder.slice(firstFinishIdx)
                };
            }
        }
        return { master: baseMaster, suffix: remainder };
    }
    return { master: fullSku, suffix: '' };
};

/**
 * ESTIMATE VARIANT COST
 */
export const estimateVariantCost = (
    masterProduct: Product,
    variantSuffix: string,
    settings: GlobalSettings,
    allMaterials: Material[],
    allProducts: Product[],
    silverPriceOverride?: number,
    productsMap?: Map<string, Product>,
    materialsMap?: Map<string, Material>
): { total: number; rawTotal: number; breakdown: any } => {
    const silverPrice = silverPriceOverride !== undefined ? silverPriceOverride : settings.silver_price_gram;
    const { finish, stone } = getVariantComponents(variantSuffix, masterProduct.gender);
    const labor: Partial<LaborCost> = masterProduct.labor || {};

    if (masterProduct.production_type === ProductionType.Imported) {
        // Updated Import Logic: Use TOTAL weight for Silver, Technician and X/H Plating.
        const totalWeight = masterProduct.weight_g + (masterProduct.secondary_weight_g || 0);
        const silverCost = totalWeight * silverPrice;
        const technicianCost = totalWeight * (labor.technician_cost || 0);
        const stoneCost = labor.stone_setting_cost || 0;

        let platingCost = 0;

        // PLATING LOGIC FOR IMPORTED
        if (finish.code === 'P') {
            platingCost = 0; // Force 0 for Patina
        } else if (['X', 'H'].includes(finish.code)) {
            // X/H Plating applies to TOTAL weight
            platingCost = totalWeight * (labor.plating_cost_x || 0);
        } else if (finish.code === 'D') {
            // D Plating applies ONLY to Secondary weight, treated as COST (not rate) if stored in plating_cost_d
            platingCost = labor.plating_cost_d || 0;
        } else if (finish.code === '') {
            // Λουστρέ (empty finish code) - explicitly NO plating, regardless of master settings
            platingCost = 0;
        } else {
            // Unknown finish code - inherit from Master
            if (masterProduct.plating_type === PlatingType.GoldPlated || masterProduct.plating_type === PlatingType.Platinum) {
                platingCost = totalWeight * (labor.plating_cost_x || 0);
            } else if (masterProduct.plating_type === PlatingType.TwoTone) {
                // For TwoTone imported masters, plating_cost_d stores the TOTAL COST for secondary plating.
                platingCost = labor.plating_cost_d || 0;
            }
        }

        const totalCost = silverCost + technicianCost + stoneCost + platingCost;
        return {
            total: roundPrice(totalCost, settings),
            rawTotal: totalCost,
            breakdown: {
                silver: silverCost,
                labor: technicianCost + platingCost,
                materials: stoneCost,
                details: {
                    technician_cost: technicianCost,
                    plating_cost: platingCost,
                    stone_setting_cost: stoneCost,
                    total_weight: totalWeight
                }
            }
        };
    }

    const totalWeight = masterProduct.weight_g + (masterProduct.secondary_weight_g || 0);
    const silverCost = totalWeight * silverPrice;
    let materialsCost = 0;
    let stoneDifferential = 0;
    masterProduct.recipe.forEach(item => {
        if (item.type === 'raw') {
            const mat = materialsMap ? materialsMap.get(item.id) : allMaterials.find(m => m.id === item.id);
            if (mat) {
                let unitCost = Number(mat.cost_per_unit);
                if (stone.code && mat.variant_prices && mat.variant_prices[stone.code] !== undefined) {
                    const variantPrice = Number(mat.variant_prices[stone.code]);
                    if (!isNaN(variantPrice)) {
                        unitCost = variantPrice;
                        stoneDifferential += (unitCost - mat.cost_per_unit) * item.quantity;
                    }
                }
                const lineCost = unitCost * item.quantity;
                materialsCost = parseFloat((materialsCost + lineCost).toFixed(4));
            }
        } else if (item.type === 'component') {
            const subProduct = productsMap ? productsMap.get(item.sku) : allProducts.find(p => p.sku === item.sku);
            if (subProduct) {
                const subCost = calculateProductCost(subProduct, settings, allMaterials, allProducts, 0, new Set(), silverPriceOverride, productsMap, materialsMap);
                // Use rawTotal for accumulation
                const lineCost = subCost.rawTotal * item.quantity;
                materialsCost = parseFloat((materialsCost + lineCost).toFixed(4));
            }
        }
    });

    const technicianCost = resolveTechnicianCostVariant(labor, masterProduct, { finishCode: finish.code }, settings);
    const castingCost = resolveCastingCost(labor, masterProduct, settings);

    const platingX = settings.pricing_rules?.plating_rate !== undefined
        ? getPlatingXFormulaLine(labor as LaborCost, masterProduct, allProducts, settings).total
        : labor.plating_cost_x || 0;
    const platingD = settings.pricing_rules?.plating_rate !== undefined
        ? getPlatingDFormulaLine(labor as LaborCost, masterProduct, allProducts, settings).total
        : labor.plating_cost_d || 0;
    let platingLabor = 0;

    // STRICT PLATING LOGIC
    // P = Patina (Explicitly unplated)
    // X = Gold Plated
    // H = Platinum
    // D = Two Tone
    // '' (Empty) = Depends. If explicit, Lustre. If implicit (just stone suffix), Inherit Master.

    if (finish.code === 'P') {
        platingLabor = 0; // Explicitly remove plating cost
    } else if (['X', 'H'].includes(finish.code)) {
        platingLabor = platingX;
    } else if (finish.code === 'D') {
        platingLabor = platingD;
    } else {
        // Empty suffix or just stone suffix
        if (masterProduct.plating_type === PlatingType.GoldPlated || masterProduct.plating_type === PlatingType.Platinum) {
            platingLabor = platingX;
        } else if (masterProduct.plating_type === PlatingType.TwoTone) {
            platingLabor = platingD;
        }
    }

    const laborTotal = castingCost + (labor.setter_cost || 0) + technicianCost + (labor.subcontract_cost || 0) + platingLabor;
    const totalCost = silverCost + materialsCost + laborTotal;

    return {
        total: roundPrice(totalCost, settings),
        rawTotal: totalCost,
        breakdown: {
            silver: silverCost,
            materials: parseFloat(materialsCost.toFixed(2)),
            labor: laborTotal,
            details: {
                casting_cost: castingCost,
                setter_cost: labor.setter_cost || 0,
                technician_cost: technicianCost,
                subcontract_cost: labor.subcontract_cost || 0,
                plating_cost: platingLabor,
                stone_diff: stoneDifferential,
                total_weight: totalWeight
            }
        }
    };
};

/**
 * Single source of truth for the suggested wholesale price, with the method chosen in the settings.
 * Use this everywhere (Registry, ProductDetails, PricingManager, Offers, New Product) so all entry points get the same result.
 * A null suffix is the master product; an empty suffix can be a real variant.
 */
export const getSuggestedWholesalePriceForProduct = (
    product: Product,
    variantSuffix: string | null,
    settings: GlobalSettings,
    allMaterials: Material[],
    allProducts: Product[],
    productsMap?: Map<string, Product>,
    materialsMap?: Map<string, Material>,
    method?: WholesalePricingMethod,
): number => {
    const costCalc = variantSuffix !== null
        ? estimateVariantCost(product, variantSuffix, settings, allMaterials, allProducts, undefined, productsMap, materialsMap)
        : calculateProductCost(product, settings, allMaterials, allProducts, 0, new Set(), undefined, productsMap, materialsMap);
    return getWholesalePriceFromProductCost(product, costCalc, settings, method);
};

/** Same price, for callers that already hold the product's cost. */
export const getWholesalePriceFromProductCost = (
    product: Pick<Product, 'weight_g' | 'secondary_weight_g'>,
    costCalc: CostResult,
    settings: GlobalSettings,
    method?: WholesalePricingMethod,
): number => {
    const weight = costCalc.breakdown.details?.total_weight ?? (product.weight_g + (product.secondary_weight_g || 0));
    return calculateWholesaleFromCost(costCalc, weight, settings, method);
};

/** The Ilios Formula price whatever method is active, for checks and comparisons. */
export const getIliosSuggestedPriceForProduct = (
    product: Product,
    variantSuffix: string | null,
    settings: GlobalSettings,
    allMaterials: Material[],
    allProducts: Product[],
    productsMap?: Map<string, Product>,
    materialsMap?: Map<string, Material>
): number => getSuggestedWholesalePriceForProduct(product, variantSuffix, settings, allMaterials, allProducts, productsMap, materialsMap, 'ilios_formula');

export const getPrevalentVariant = (variants: ProductVariant[] | undefined): ProductVariant | null => {
    if (!variants || variants.length === 0) return null;
    return variants.find(v => v.suffix.includes('P') && !v.suffix.includes('X') && !v.suffix.includes('D')) || variants.find(v => v.suffix.includes('X')) || variants[0];
};

export const parseSku = (sku: string) => {
    const prefix = sku.substring(0, 2).toUpperCase();
    const triPrefix = sku.substring(0, 3).toUpperCase();
    if (prefix === 'KD') return { gender: Gender.Unisex, category: 'Καδένα' };
    if (triPrefix === 'KOU') return { gender: Gender.Unisex, category: 'Κούμπωμα' };
    if (triPrefix === 'BDA' || triPrefix === 'ΒΔΑ') return { gender: Gender.Women, category: 'Δαχτυλίδι' };
    const numPart = parseInt(sku.replace(/[A-Z-]/g, ''), 10);
    if (triPrefix === 'STX') return { gender: Gender.Unisex, category: 'Εξάρτημα (STX)' };

    if (prefix === 'RZ') return { gender: Gender.Unisex, category: 'Ροζάριο' };

    if (prefix === 'KL' && !isNaN(numPart) && numPart >= 100 && numPart <= 500) {
        return { gender: Gender.Unisex, category: 'Κολιέ Πετράτο' };
    }

    if (prefix === 'XR' && !isNaN(numPart)) {
        // Specific high-priority ranges for stone bracelets as requested
        if ((numPart >= 1 && numPart <= 35) || (numPart >= 750 && numPart <= 763)) {
            return { gender: Gender.Unisex, category: 'Βραχιόλι με Πέτρες' };
        }

        if (numPart <= 100) return { gender: Gender.Men, category: 'Βραχιόλι Δερμάτινο' };
        if (numPart <= 199) return { gender: Gender.Men, category: 'Βραχιόλι Μασίφ' };
        if (numPart <= 700) return { gender: Gender.Unisex, category: 'Βραχιόλι με Πέτρες' };
        if (numPart >= 1100 && numPart <= 1149) return { gender: Gender.Unisex, category: 'Βραχιόλι Μακραμέ Θρησκευτικό' };
        if (numPart <= 1199) return { gender: Gender.Unisex, category: 'Βραχιόλι Μακραμέ Πολύχρωμο' };
        if (numPart <= 1290) return { gender: Gender.Unisex, category: 'Βραχιόλι Δερμάτινο Θρησκευτικό' };
        return { gender: Gender.Men, category: 'Βραχιόλι' };
    }

    // BR300–BR500: stone bracelets
    if (prefix === 'BR' && !isNaN(numPart) && numPart >= 300 && numPart <= 500) {
        return { gender: Gender.Women, category: 'Βραχιόλι με Πέτρες' };
    }

    // BR Special Logic for W suffix (Stone Bracelets)
    if (prefix === 'BR' && sku.toUpperCase().endsWith('W') && !isNaN(numPart)) {
        if (
            (numPart >= 1 && numPart <= 36) ||
            (numPart >= 750 && numPart <= 763) ||
            (numPart >= 901 && numPart <= 909)
        ) {
            return { gender: Gender.Women, category: 'Βραχιόλι με Πέτρες' };
        }
    }

    const maps: any = { 'CR': 'Σταυρός', 'RN': 'Δαχτυλίδι', 'PN': 'Μενταγιόν', 'DA': 'Δαχτυλίδι', 'SK': 'Σκουλαρίκια', 'MN': 'Μενταγιόν', 'BR': 'Βραχιόλι' };
    if (maps[prefix]) return { gender: ['DA', 'SK', 'MN', 'BR'].includes(prefix) ? Gender.Women : Gender.Men, category: maps[prefix] };
    return { gender: Gender.Unisex, category: prefix === 'ST' ? 'Σταυρός' : 'Γενικό' };
};

/**
 * ANALYZE SKU
 * Refined to distinguish between plain metal finish (MN050X) and bridge variants (MN050XS).
 * Bridge variants (S) are now treated as NEW MASTER SKUs to allow distinct weights/molds.
 */
export const analyzeSku = (rawSku: string, forcedGender?: Gender) => {
    const cleanSku = rawSku.trim().toUpperCase();
    let gender = forcedGender || (parseSku(cleanSku).gender as Gender);

    // MAP PLATING
    const platingMap: any = {
        'P': PlatingType.None,
        'X': PlatingType.GoldPlated,
        'D': PlatingType.TwoTone,
        'H': PlatingType.Platinum,
        '': PlatingType.None
    };

    // SEARCH FOR BRIDGE PATTERN [ROOT][FINISH]S (e.g., MN050XS)
    const bridgeMatch = cleanSku.match(/^([A-Z-]+\d+)([XPHD])(S)$/);
    if (bridgeMatch) {
        const finishCode = bridgeMatch[2];
        const bridgeChar = bridgeMatch[3];
        return {
            isVariant: false, // Force new product
            masterSku: cleanSku, // The input is the master
            suffix: '',
            detectedPlating: platingMap[finishCode] || PlatingType.None,
            detectedBridge: bridgeChar,
            variantDescription: ''
        };
    }

    // SEARCH FOR PLAIN FINISH PATTERN [ROOT][FINISH] (e.g., MN050X)
    const plainFinishMatch = cleanSku.match(/^([A-Z-]+\d+)([XPHD])$/);
    if (plainFinishMatch) {
        const root = plainFinishMatch[1];
        const finishCode = plainFinishMatch[2];
        return {
            isVariant: true,
            masterSku: root,
            suffix: finishCode,
            detectedPlating: platingMap[finishCode] || PlatingType.None,
            detectedBridge: '',
            variantDescription: analyzeSuffix(finishCode, gender, platingMap[finishCode]) || ''
        };
    }

    // Default exhaustive analysis for complex or stone-bearing suffixes (e.g., MN050XSPR)
    let bestMatch = { isVariant: false, masterSku: cleanSku, suffix: '', detectedPlating: PlatingType.None, detectedBridge: '', variantDescription: '' };

    for (let i = cleanSku.length - 1; i >= 3; i--) {
        const potentialMaster = cleanSku.substring(0, i);
        const potentialSuffix = cleanSku.substring(i);
        const components = getVariantComponents(potentialSuffix, gender);

        if (components.finish.code || components.stone.code) {
            const desc = analyzeSuffix(potentialSuffix, gender, platingMap[components.finish.code]);
            bestMatch = {
                isVariant: true,
                masterSku: potentialMaster,
                suffix: potentialSuffix,
                detectedPlating: platingMap[components.finish.code] || PlatingType.None,
                detectedBridge: components.bridge,
                variantDescription: desc || ''
            };
            // If potential master ends in a number, this is likely the intended root
            if (/\d$/.test(potentialMaster)) break;
        }
    }

    return bestMatch;
};

/**
 * ANALYZE SUFFIX
 */
export const analyzeSuffix = (suffix: string, gender?: Gender, plating?: PlatingType): string | null => {
    const { finish, stone } = getVariantComponents(suffix, gender);

    let finishName = '';
    if (finish.code) {
        finishName = finish.name;
    } else if (plating && plating !== PlatingType.None) {
        const platingMap: Record<string, string> = {
            [PlatingType.GoldPlated]: FINISH_CODES['X'],
            [PlatingType.Platinum]: FINISH_CODES['H'],
            [PlatingType.TwoTone]: FINISH_CODES['D']
        };
        finishName = platingMap[plating] || '';
    } else {
        finishName = FINISH_CODES['']; // Λουστρέ
    }

    if (stone.code) {
        return finishName ? `${finishName} - ${stone.name}` : stone.name;
    }

    // FIX: Return finishName even if suffix is empty (for Lustre variants)
    if (finishName) {
        return finishName;
    }

    if (finish.code || suffix) {
        return finishName || null;
    }

    return null;
};

/**
 * Expands a SKU range token into an array of individual SKUs.
 * Handles patterns like "DA050-DA063", "DA050X-DA063X", or "DA050S-DA063S".
 * 
 * @param token - The string token potentially containing a range (e.g., "DA050-DA060").
 * @returns An array of SKUs. If the token is not a valid range, returns [token].
 */
export const expandSkuRange = (token: string): string[] => {
    // Regex matches: [PREFIX][NUMBER][SUFFIX] - [PREFIX][NUMBER][SUFFIX]
    // Group 1: Prefix 1
    // Group 2: Number 1
    // Group 3: Suffix 1 (Optional)
    // Group 4: Prefix 2
    // Group 5: Number 2
    // Group 6: Suffix 2 (Optional)
    const rangeRegex = /^([A-Z-]+)(\d+)([A-Z0-9]*)-([A-Z-]+)(\d+)([A-Z0-9]*)$/i;
    const match = token.match(rangeRegex);

    if (!match) return [token];

    const [, prefix1, num1Str, suffix1, prefix2, num2Str, suffix2] = match;

    // Prefixes and suffixes must match for a valid range (e.g. DA...X to DA...X)
    if (prefix1.toUpperCase() !== prefix2.toUpperCase() || suffix1.toUpperCase() !== suffix2.toUpperCase()) {
        return [token];
    }

    const start = parseInt(num1Str, 10);
    const end = parseInt(num2Str, 10);

    if (isNaN(start) || isNaN(end) || start > end) return [token]; // Invalid math
    if (end - start > 500) return [token]; // Safety limit

    const expanded: string[] = [];
    const paddingLength = num1Str.length;
    // Heuristic: If start number starts with '0' and has >1 digit, preserve padding length.
    const shouldPad = num1Str.startsWith('0') && num1Str.length > 1;

    for (let i = start; i <= end; i++) {
        let numPart = i.toString();
        if (shouldPad) {
            numPart = numPart.padStart(paddingLength, '0');
        } else if (numPart.length < paddingLength && num1Str.length === num2Str.length) {
            numPart = numPart.padStart(paddingLength, '0');
        }
        expanded.push(`${prefix1.toUpperCase()}${numPart}${suffix1.toUpperCase()}`);
    }

    return expanded;
};
