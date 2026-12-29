import { wholesaleLock } from '../../utils/wholesaleLocks';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { Calculator, Eye, Layers, Lock, LockOpen, Trash2, Wand2 } from 'lucide-react';
import { GlobalSettings, Material, Product, ProductVariant } from '../../types';
import { formatCurrency, formatDecimal, getVariantComponents } from '../../utils/pricingEngine';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import { TABLE_HEAD } from '../ui/kit';
import SmartVariantAddPanel from './SmartVariantAddPanel';
import { FINISH_DOTS } from './DetailsHeader';
import { DetailsButton, DetailsIconButton, DetailsSection, getMarginTone } from './detailsUi';
import type { SkuPricing } from './useSkuPricing';
import { toggleVariantLock, WholesaleLockNote, WholesaleLockSwitch } from './WholesaleLocks';

export default function VariantsPanel({
    product,
    setProduct,
    sortedVariants,
    activeSuffix,
    settings,
    allMaterials,
    allProducts,
    pricing,
    retailMultiplier,
    onViewVariant,
    showToast,
}: {
    product: Product;
    setProduct: React.Dispatch<React.SetStateAction<Product>>;
    sortedVariants: ProductVariant[];
    activeSuffix: string | null;
    settings: GlobalSettings;
    allMaterials: Material[];
    allProducts: Product[];
    pricing: SkuPricing;
    retailMultiplier: number;
    onViewVariant: (index: number) => void;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}) {
    const isComponent = !!product.is_component;

    const addVariants = (newVariants: ProductVariant[]) => {
        if (!newVariants.length) return;
        setProduct(prev => ({ ...prev, variants: [...(prev.variants || []), ...newVariants] }));
    };
    const updateVariant = (suffix: string, patch: Partial<ProductVariant>) => {
        setProduct(prev => ({
            ...prev,
            variants: (prev.variants || []).map(v => v.suffix === suffix
                ? { ...v, ...patch, ...('selling_price' in patch ? { selling_price_manual_override: true } : {}) }
                : v),
        }));
    };
    const deleteVariant = (suffix: string) => {
        setProduct(prev => ({ ...prev, variants: (prev.variants || []).filter(v => v.suffix !== suffix) }));
    };

    const pricedVariants = sortedVariants.filter(v => (v.selling_price || 0) > 0);
    const averageMargin = pricedVariants.length
        ? pricedVariants.reduce((sum, v) => sum + (((v.selling_price || 0) - (v.active_price || 0)) / (v.selling_price || 1)) * 100, 0) / pricedVariants.length
        : 0;
    const unpricedCount = sortedVariants.length - pricedVariants.length;

    return (
        <div className="space-y-8 animate-in fade-in">
            <DetailsSection
                                icon={Layers}
                title={<>Παραλλαγές <span className="ml-1 text-slate-400">({formatNumber(sortedVariants.length)})</span></>}
                subtitle={!isComponent && sortedVariants.length > 0
                    ? `Μ.Ο. περιθωρίου ${formatDecimal(averageMargin, 1)}%${unpricedCount > 0 ? ` · ${formatNumber(unpricedCount)} χωρίς τιμή` : ''}`
                    : undefined}
                actions={!isComponent && sortedVariants.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <WholesaleLockSwitch product={product} setProduct={setProduct} />
                        <DetailsButton icon={Calculator} disabled={!!product.wholesale_locked} onClick={() => pricing.handleApplyAllSuggestions('formula')}>
                            Αυτόματη τιμολόγηση
                        </DetailsButton>
                    </div>
                ) : undefined}
            >
                {sortedVariants.length === 0 ? (
                    <EmptyState size="compact" icon={Layers} title="Δεν υπάρχουν παραλλαγές." hint="Χρησιμοποιήστε τα εργαλεία παρακάτω για να προσθέσετε." />
                ) : (
                    <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-184 text-sm">
                            <thead className={TABLE_HEAD}>
                                <tr>
                                    <th className="px-3 py-2 text-left">Κωδικός</th>
                                    <th className="px-3 py-2 text-left">Περιγραφή</th>
                                    <th className="px-3 py-2 text-right">Κόστος</th>
                                    {!isComponent && <th className="px-3 py-2 text-right">Χονδρική</th>}
                                    {!isComponent && <th className="px-3 py-2 text-right">Λιανική</th>}
                                    {!isComponent && <th className="px-3 py-2 text-right">Περιθώριο</th>}
                                    <th className="w-36 px-2 py-2" />
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                                {sortedVariants.map((v, index) => {
                                    const isActive = activeSuffix === v.suffix;
                                    const finishDot = FINISH_DOTS[getVariantComponents(v.suffix, product.gender).finish.code] || FINISH_DOTS[''];
                                    const price = v.selling_price || 0;
                                    const cost = v.active_price || 0;
                                    const margin = price > 0 ? ((price - cost) / price) * 100 : 0;
                                    const tone = getMarginTone(margin);
                                    const lock = isComponent ? null : wholesaleLock(product, v.suffix);
                                    return (
                                        <tr key={v.suffix} className={`group transition-colors ${isActive ? 'bg-laurel-50/60' : 'hover:bg-slate-50'}`}>
                                            <td className="whitespace-nowrap px-3 py-2">
                                                <span className="flex items-center gap-2">
                                                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${finishDot}`} />
                                                    <SkuColorizedText sku={product.sku} suffix={v.suffix} gender={product.gender} className="text-sm font-semibold" />
                                                    {isActive && <span className="rounded-md bg-laurel-100 px-1.5 py-0.5 text-[11px] font-medium text-laurel-700">Σε προβολή</span>}
                                                </span>
                                            </td>
                                            <td className="px-3 py-2">
                                                <input
                                                    value={v.description}
                                                    onChange={e => updateVariant(v.suffix, { description: e.target.value })}
                                                    aria-label={`Περιγραφή ${product.sku}${v.suffix}`}
                                                    className="w-full h-9 rounded-lg border border-transparent bg-transparent px-2 text-sm text-slate-700 outline-hidden transition-colors placeholder-slate-300 hover:border-slate-200 focus:border-laurel-500 focus:bg-white"
                                                />
                                            </td>
                                            <td className="whitespace-nowrap px-3 py-2 text-right text-sm tabular-nums text-slate-700">{formatCurrency(cost)}</td>
                                            {!isComponent && (
                                                <td className="px-3 py-2 text-right">
                                                    <div className="relative ml-auto w-24">
                                                        <input
                                                            type="number" step="0.1"
                                                            disabled={!!lock}
                                                            title={lock ? 'Κλειδωμένη χονδρική' : undefined}
                                                            value={v.selling_price || ''}
                                                            placeholder="—"
                                                            onChange={e => updateVariant(v.suffix, { selling_price: parseFloat(e.target.value) })}
                                                            aria-label={`Χονδρική ${product.sku}${v.suffix}`}
                                                            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-1.5 pr-6 text-right text-sm font-semibold tabular-nums text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500 disabled:hover:border-slate-200"
                                                        />
                                                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-500">€</span>
                                                    </div>
                                                </td>
                                            )}
                                            {!isComponent && (
                                                <td className="whitespace-nowrap px-3 py-2 text-right text-sm tabular-nums text-slate-700">
                                                    {price > 0 ? formatCurrency(price * retailMultiplier) : <span className="text-slate-300">—</span>}
                                                </td>
                                            )}
                                            {!isComponent && (
                                                <td className="px-3 py-2 text-right">
                                                    {price > 0
                                                        ? <span className={`text-sm font-semibold tabular-nums ${tone.text}`}>{formatDecimal(margin, 1)}%</span>
                                                        : <span className="text-xs text-slate-400">—</span>}
                                                </td>
                                            )}
                                            <td className="px-2 py-2">
                                                <div className="flex items-center justify-end gap-0.5">
                                                    <DetailsIconButton icon={Eye} label={isActive ? 'Σε προβολή στην καρτέλα' : 'Προβολή στην καρτέλα'} active={isActive} onClick={() => onViewVariant(index)} />
                                                    {!isComponent && (
                                                        <DetailsIconButton
                                                            icon={lock ? Lock : LockOpen}
                                                            label={lock === 'sku' ? 'Κλειδωμένη μαζί με όλο τον κωδικό' : lock ? 'Ξεκλείδωμα χονδρικής' : 'Κλείδωμα χονδρικής'}
                                                            aria-pressed={!!lock}
                                                            active={!!lock}
                                                            disabled={lock === 'sku'}
                                                            onClick={() => setProduct(prev => toggleVariantLock(prev, v.suffix))}
                                                        />
                                                    )}
                                                    {!isComponent && (
                                                        <DetailsIconButton icon={Wand2} label="Υπολογισμός τιμής με τον τύπο" disabled={!!lock} onClick={() => pricing.applyFormulaToVariant(v.suffix)} />
                                                    )}
                                                    <DetailsIconButton icon={Trash2} label="Διαγραφή παραλλαγής" variant="danger" onClick={() => deleteVariant(v.suffix)} />
                                                </div>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                )}
                {!isComponent && <WholesaleLockNote product={product} />}
            </DetailsSection>

            <SmartVariantAddPanel
                product={product}
                settings={settings}
                allMaterials={allMaterials}
                allProducts={allProducts}
                existingVariants={product.variants || []}
                onAddVariants={addVariants}
                onGenderChange={gender => setProduct(prev => ({ ...prev, gender }))}
                showToast={showToast}
            />
        </div>
    );
}
