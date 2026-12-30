import ProductPhoto from '../products/ProductPhoto';
import { ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import React from 'react';
import { Box, ChevronDown, Coins, Gem, Plus, Puzzle, Trash2 } from 'lucide-react';
import { GlobalSettings, Material, Product, RecipeItem } from '../../types';
import { formatCurrency, formatDecimal, getVariantComponents } from '../../utils/pricingEngine';
import { getRecipeMaterialSubtitle } from '../../features/products';
import { SmartQuantityInput } from './detailsInputs';
import { DetailsButton, DetailsIconButton, DetailsSection } from './detailsUi';
import { StoneFamilyBadge } from '../resources/StoneFamily';

export type RecipePickerTarget = {
    type: 'raw' | 'component';
    replacement?: { index: number; item: Extract<RecipeItem, { type: 'raw' }> };
};

function getRecipeItemCost(item: RecipeItem, product: Product, allMaterials: Material[], allProducts: Product[], variantSuffix?: string | null) {
    if (item.type === 'raw') {
        const mat = allMaterials.find(m => m.id === item.id);
        if (!mat) return 0;
        let unitCost = mat.cost_per_unit;
        if (variantSuffix) {
            const { stone } = getVariantComponents(variantSuffix, product.gender);
            if (stone.code && mat.variant_prices && mat.variant_prices[stone.code] != null) {
                unitCost = mat.variant_prices[stone.code];
            }
        }
        return unitCost * item.quantity;
    }
    const subProduct = allProducts.find(p => p.sku === item.sku);
    return (subProduct?.active_price || 0) * item.quantity;
}

export default function RecipeSection({
    product,
    setProduct,
    allMaterials,
    allProducts,
    settings,
    silverCost,
    variantSuffix,
    onOpenSelector,
}: {
    product: Product;
    setProduct: React.Dispatch<React.SetStateAction<Product>>;
    allMaterials: Material[];
    allProducts: Product[];
    settings: GlobalSettings;
    silverCost: number;
    variantSuffix?: string | null;
    onOpenSelector: (target: RecipePickerTarget) => void;
}) {
    const totalWeightForSilver = product.weight_g + (product.secondary_weight_g || 0);
    const components = allProducts.filter(p => p.is_component);
    const itemCosts = product.recipe.map(item => getRecipeItemCost(item, product, allMaterials, allProducts, variantSuffix));
    const recipeTotal = itemCosts.reduce((sum, c) => sum + c, 0);

    const updateItem = (index: number, patch: Partial<{ quantity: number; sku: string }>) => {
        setProduct(prev => ({
            ...prev,
            recipe: prev.recipe.map((item, i) => {
                if (i !== index) return item;
                if (patch.quantity !== undefined) return { ...item, quantity: patch.quantity || 0 };
                if (patch.sku !== undefined && item.type === 'component') return { ...item, sku: patch.sku };
                return item;
            }),
        }));
    };
    const removeItem = (index: number) => {
        setProduct(prev => ({ ...prev, recipe: prev.recipe.filter((_, i) => i !== index) }));
    };

    return (
        <DetailsSection
                        icon={Box}
            title="Συνταγή"
            subtitle={variantSuffix ? `Τιμές υλικών για την παραλλαγή ${variantSuffix}` : 'Υλικά & εξαρτήματα ανά τεμάχιο'}
            actions={(
                <div className="flex gap-1.5">
                    <DetailsButton icon={Plus} onClick={() => onOpenSelector({ type: 'raw' })}>Υλικό</DetailsButton>
                    <DetailsButton icon={Plus} onClick={() => onOpenSelector({ type: 'component' })}>Εξάρτημα</DetailsButton>
                </div>
            )}
        >
            <div className="overflow-hidden rounded-xl border border-slate-200">
                <div className="grid grid-cols-[2.5rem_1fr_auto_6rem_2.25rem] items-center gap-3 border-b border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-500">
                    <span />
                    <span>Είδος</span>
                    <span className="text-center">Ποσότητα</span>
                    <span className="text-right">Κόστος</span>
                    <span />
                </div>

                <div className="divide-y divide-slate-100">
                    <div className="grid grid-cols-[2.5rem_1fr_auto_6rem_2.25rem] items-center gap-3 px-3 py-2.5">
                        <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500"><Coins size={16} /></div>
                        <div className="min-w-0">
                            <div className="text-sm font-semibold text-slate-800">Ασήμι 925 (Βάση)</div>
                            <div className="truncate text-xs tabular-nums text-slate-500">
                                {totalWeightForSilver > product.weight_g
                                    ? `${formatDecimal(product.weight_g)}g + ${formatDecimal(product.secondary_weight_g || 0)}g`
                                    : 'Κύριο βάρος'} @ {formatDecimal(settings.silver_price_gram, 3)}€/g
                            </div>
                        </div>
                        <div className="text-center text-sm font-medium tabular-nums text-slate-900">{formatDecimal(totalWeightForSilver)} g</div>
                        <div className="text-right text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(silverCost)}</div>
                        <span />
                    </div>

                    {product.recipe.map((item, idx) => {
                        const isRaw = item.type === 'raw';
                        const material = isRaw ? allMaterials.find(m => m.id === item.id) : undefined;
                        const component = !isRaw ? allProducts.find(p => p.sku === item.sku) : undefined;
                        const subtitle = isRaw ? getRecipeMaterialSubtitle(material) : component?.description;

                        return (
                            <div key={idx} className="group grid grid-cols-[2.5rem_1fr_auto_6rem_2.25rem] items-center gap-3 px-3 py-2.5 transition-colors hover:bg-slate-50">
                                <div className="flex h-10 w-10 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
                                    {isRaw ? (
                                        <Gem size={16} className="text-slate-500" />
                                    ) : component?.image_url ? (
                                        <ProductPhoto sku={component.sku} src={component.image_url} alt={item.type === 'component' ? item.sku : ''} className="h-full w-full object-cover" />
                                    ) : (
                                        <Puzzle size={16} className="text-slate-500" />
                                    )}
                                </div>
                                <div className="min-w-0">
                                    {item.type === 'raw' ? (
                                        <button
                                            type="button"
                                            aria-haspopup="dialog"
                                            aria-label={`Αλλαγή υλικού: ${material?.name ?? item.id}`}
                                            onClick={() => onOpenSelector({ type: 'raw', replacement: { index: idx, item } })}
                                            className="flex w-full items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-sm font-semibold text-slate-800 transition-colors hover:border-slate-300 focus-visible:outline-2 focus-visible:outline-laurel-500"
                                        >
                                            <span className="min-w-0 whitespace-normal [overflow-wrap:anywhere]">{material?.name ?? 'Άγνωστο υλικό'}</span>
                                            <ChevronDown size={15} className="shrink-0 text-slate-500" />
                                        </button>
                                    ) : (
                                        <select className="w-full bg-transparent text-sm font-semibold text-slate-800 outline-hidden" value={item.sku} onChange={(e) => updateItem(idx, { sku: e.target.value })}>
                                            {components.map(p => <option key={p.sku} value={p.sku}>{p.sku} - {p.category}</option>)}
                                        </select>
                                    )}
                                    {subtitle ? <div className="mt-0.5 whitespace-normal [overflow-wrap:anywhere] text-xs text-slate-500">{subtitle}</div> : null}
                                    {material && <div className="mt-1"><StoneFamilyBadge material={material} /></div>}
                                    {component && <div className="mt-1"><ComponentFamilyBadge product={component} /></div>}
                                </div>
                                <div className="flex items-center gap-1.5">
                                    <SmartQuantityInput
                                        value={item.quantity}
                                        onChange={(val) => updateItem(idx, { quantity: val })}
                                        stonesPerStrand={material?.stones_per_strand}
                                    />
                                    <span className="w-8 text-xs text-slate-500">{isRaw ? material?.unit : 'τεμ'}</span>
                                </div>
                                <div className="text-right text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(itemCosts[idx])}</div>
                                <DetailsIconButton icon={Trash2} label="Αφαίρεση από τη συνταγή" variant="danger" onClick={() => removeItem(idx)} />
                            </div>
                        );
                    })}

                    {product.recipe.length === 0 && (
                        <div className="px-3 py-4 text-center text-sm text-slate-500">Χωρίς επιπλέον υλικά ή εξαρτήματα.</div>
                    )}
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-sm">
                    <span className="font-semibold text-slate-900">Σύνολο υλικών (με ασήμι)</span>
                    <span className="font-semibold tabular-nums text-slate-900">{formatCurrency(silverCost + recipeTotal)}</span>
                </div>
            </div>
        </DetailsSection>
    );
}
