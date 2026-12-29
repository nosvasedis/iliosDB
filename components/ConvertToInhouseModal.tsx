import { formatNumber } from '../utils/numberFormat';
import { getPricingRules } from '../utils/pricingRules';
import React, { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Product, GlobalSettings, Material, ProductionType, PlatingType } from '../types';
import {
    calculateProductCost,
    estimateVariantCost,
    getSuggestedWholesalePriceForProduct,
    getVariantComponents,
    formatCurrency,
    formatDecimal,
    shouldUseSplitTechnicianCost,
} from '../utils/pricingEngine';
import {
    computeAutoLaborCosts,
} from '../utils/laborFormula';
import { AlertTriangle, Hammer } from 'lucide-react';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, OVERLAY } from './ui/kit';

interface Props {
    product: Product;
    settings: GlobalSettings;
    allMaterials: Material[];
    allProducts: Product[];
    onConfirm: (newProduct: Product) => void;
    onClose: () => void;
}

/** Pure function: builds the converted InHouse product and computes all cost previews. */
export function computeInhouseConversion(
    product: Product,
    settings: GlobalSettings,
    allMaterials: Material[],
    allProducts: Product[]
): { newProduct: Product; oldCost: ReturnType<typeof calculateProductCost>; newCost: ReturnType<typeof calculateProductCost>; oldSuggested: number; newSuggested: number } {
    if (product.production_type !== ProductionType.Imported) {
        throw new Error('computeInhouseConversion called on a non-Imported product');
    }
    const laborSeed: Product = {
        ...product,
        production_type: ProductionType.InHouse,
        recipe: [],
        labor: {
            casting_cost: 0,
            setter_cost: 0,
            technician_cost: 0,
            stone_setting_cost: 0,
            plating_cost_x: 0,
            plating_cost_d: 0,
            subcontract_cost: product.labor.subcontract_cost || 0,
            casting_cost_manual_override: false,
            technician_cost_manual_override: false,
            plating_cost_x_manual_override: false,
            plating_cost_d_manual_override: false,
        },
    };
    const autoLabor = computeAutoLaborCosts(laborSeed, allProducts, shouldUseSplitTechnicianCost(laborSeed), settings);

    const newProduct: Product = {
        ...product,
        production_type: ProductionType.InHouse,
        // Clear supplier fields
        supplier_id: undefined,
        supplier_sku: undefined,
        supplier_cost: undefined,
        supplier_details: undefined,
        // Reset labor to InHouse auto-calculated values (same rules as ProductDetails / engine)
        labor: {
            casting_cost: autoLabor.casting_cost ?? 0,
            casting_cost_manual_override: false,
            setter_cost: 0,
            technician_cost: autoLabor.technician_cost ?? 0,
            technician_cost_manual_override: false,
            stone_setting_cost: 0,
            plating_cost_x: autoLabor.plating_cost_x ?? 0,
            plating_cost_x_manual_override: false,
            plating_cost_d: autoLabor.plating_cost_d ?? 0,
            plating_cost_d_manual_override: false,
            subcontract_cost: product.labor.subcontract_cost || 0,
        },
        // recipe and molds stay empty (were already empty for Imported)
        recipe: [],
        molds: [],
    };

    // Re-estimate variant costs with new InHouse product
    const updatedVariants = (product.variants || []).map(v => {
        const { total: newVariantCost } = estimateVariantCost(newProduct, v.suffix, settings, allMaterials, allProducts);
        return { ...v, active_price: newVariantCost };
    });
    newProduct.variants = updatedVariants;

    // Compute costs
    const oldCost = calculateProductCost(product, settings, allMaterials, allProducts);
    const newCost = calculateProductCost(newProduct, settings, allMaterials, allProducts);

    // Suggested wholesale — for the master (no variant suffix)
    const oldSuggested = getSuggestedWholesalePriceForProduct(product, null, settings, allMaterials, allProducts);
    const newSuggested = getSuggestedWholesalePriceForProduct(newProduct, null, settings, allMaterials, allProducts);

    return { newProduct, oldCost, newCost, oldSuggested, newSuggested };
}

/** New amount with its difference underneath the same column. */
const NewAmount = ({ oldVal, newVal, strong }: { oldVal: number; newVal: number; strong?: boolean }) => {
    const diff = newVal - oldVal;
    return (
        <span className="w-24 text-right">
            <span className={`block font-semibold tabular-nums text-slate-900 ${strong ? 'text-lg leading-tight' : 'text-sm'}`}>{formatCurrency(newVal)}</span>
            {Math.abs(diff) > 0.005 && (
                <span className={`block text-xs font-semibold tabular-nums ${diff > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                    {diff > 0 ? '+' : ''}{formatDecimal(diff)}€
                </span>
            )}
        </span>
    );
};

const OldAmount = ({ value }: { value: number }) => (
    <span className="w-20 pt-0.5 text-right text-sm tabular-nums text-slate-500 line-through">{formatCurrency(value)}</span>
);

interface CostRowProps {
    label: string;
    oldVal: number;
    newVal: number;
    sub?: string;
    strong?: boolean;
    nested?: boolean;
}

const CostRow = ({ label, oldVal, newVal, sub, strong, nested }: CostRowProps) => (
    <div className={`grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 border-b border-slate-100 py-2 last:border-b-0 ${nested ? 'pl-4' : ''}`}>
        <div className="min-w-0">
            <span className={`text-sm ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{label}</span>
            {sub && <span className="block text-xs text-slate-500">{sub}</span>}
        </div>
        <OldAmount value={oldVal} />
        <NewAmount oldVal={oldVal} newVal={newVal} strong={strong} />
    </div>
);

const ColumnHeads = ({ first, before, after }: { first: string; before: string; after: string }) => (
    <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 border-b border-slate-200 pb-2 text-xs font-semibold text-slate-500">
        <span>{first}</span>
        <span className="w-20 text-right">{before}</span>
        <span className="w-24 text-right">{after}</span>
    </div>
);

export default function ConvertToInhouseModal({ product, settings, allMaterials, allProducts, onConfirm, onClose }: Props) {
    const { newProduct, oldCost, newCost, oldSuggested, newSuggested } = useMemo(
        () => computeInhouseConversion(product, settings, allMaterials, allProducts),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [product.sku, settings.silver_price_gram]
    );

    const supplierName = product.supplier_details?.name
        || (product.supplier_id ? `Προμηθευτής #${product.supplier_id.slice(0, 6)}` : null);
    const hasVariants = (product.variants || []).length > 0;

    // Old breakdown shortcuts
    const od = oldCost.breakdown?.details || {};
    const nd = newCost.breakdown?.details || {};

    const oldSilver = oldCost.breakdown?.silver ?? 0;
    const newSilver = newCost.breakdown?.silver ?? 0;

    const oldTech = od.technician_cost ?? 0;
    const newTech = nd.technician_cost ?? 0;

    const oldPlating = od.plating_cost ?? od.plating_cost_x ?? 0;
    const newPlating = nd.plating_cost ?? 0;
    const totalWeight = product.weight_g + (product.secondary_weight_g || 0);
    const oldXHPlating = parseFloat((totalWeight * (product.labor.plating_cost_x || 0)).toFixed(2));
    const newXHPlating = newProduct.labor.plating_cost_x || 0;
    const oldDPlating = product.labor.plating_cost_d || 0;
    const newDPlating = newProduct.labor.plating_cost_d || 0;

    const oldStone = od.stone_setting_cost ?? 0;

    const oldCasting = 0; // Imported has no casting
    const newCasting = nd.casting_cost ?? 0;

    const oldSetter = 0; // Imported has no setter
    const newSetter = 0; // User adds manually

    const oldSubcontract = product.labor.subcontract_cost || 0;
    const newSubcontract = newProduct.labor.subcontract_cost || 0;

    const variantPreviews = useMemo(() => (
        (product.variants || []).map(v => {
            const { finish } = getVariantComponents(v.suffix, product.gender);
            const oldEstimate = estimateVariantCost(product, v.suffix, settings, allMaterials, allProducts);
            const newEstimate = estimateVariantCost(newProduct, v.suffix, settings, allMaterials, allProducts);
            return {
                ...v,
                finishCode: finish.code || 'L',
                finishName: finish.code ? finish.name : 'Λουστρέ',
                oldVariantCost: v.active_price ?? oldEstimate.total,
                newVariantCost: newEstimate.total,
                oldPlatingCost: oldEstimate.breakdown?.details?.plating_cost ?? 0,
                newPlatingCost: newEstimate.breakdown?.details?.plating_cost ?? 0,
            };
        })
    ), [allMaterials, allProducts, newProduct, product, settings]);

    const hasXHPreview = useMemo(
        () => variantPreviews.some(v => ['X', 'H'].includes(v.finishCode))
            || product.plating_type === PlatingType.GoldPlated
            || product.plating_type === PlatingType.Platinum
            || oldXHPlating > 0
            || newXHPlating > 0,
        [newXHPlating, oldXHPlating, product.plating_type, variantPreviews]
    );

    const hasDPreview = useMemo(
        () => variantPreviews.some(v => v.finishCode === 'D')
            || product.plating_type === PlatingType.TwoTone
            || oldDPlating > 0
            || newDPlating > 0,
        [newDPlating, oldDPlating, product.plating_type, variantPreviews]
    );

    useEscapeToClose(onClose);

    const handleConfirm = () => {
        onConfirm(newProduct);
    };

    return createPortal(
        <div
            className={`fixed inset-0 z-9999 flex items-center justify-center p-4 ${OVERLAY}`}
            onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
            <div role="dialog" aria-modal="true" aria-labelledby="convert-inhouse-title" className={`${DIALOG} w-full max-w-2xl`}>
                <DialogHeader
                    icon={Hammer}
                    title="Μετατροπή σε Ιδιοπαραγωγή"
                    titleId="convert-inhouse-title"
                    description={<>
                        <span className="font-mono font-semibold">{product.sku}</span> — {formatNumber(product.weight_g)}g
                        {(product.secondary_weight_g || 0) > 0 && ` + ${formatNumber(product.secondary_weight_g)}g`}
                    </>}
                    onClose={onClose}
                />

                <div className="flex-1 space-y-6 overflow-y-auto p-5">
                    {(supplierName || product.supplier_sku || (product.supplier_cost || 0) > 0) && (
                        <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
                            <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-700" aria-hidden />
                            <div>
                                <p className="text-sm font-semibold text-red-800">Στοιχεία Προμηθευτή — θα διαγραφούν</p>
                                <div className="mt-1 space-y-0.5 text-sm text-red-700">
                                    {supplierName && <div>Προμηθευτής: <strong>{supplierName}</strong></div>}
                                    {product.supplier_sku && <div>Κωδικός Προμηθευτή: <strong>{product.supplier_sku}</strong></div>}
                                    {(product.supplier_cost || 0) > 0 && <div>Κόστος Προμηθευτή: <strong>{formatCurrency(product.supplier_cost)}</strong></div>}
                                </div>
                            </div>
                        </div>
                    )}

                    <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
                        <div>
                            <p className="text-sm font-semibold text-amber-900">Συνταγή & Φόρμες — χρειάζονται συμπλήρωση</p>
                            <p className="mt-0.5 text-sm text-amber-800">
                                Μετά τη μετατροπή, η συνταγή υλικών (καρτέλα <strong>Συνταγή</strong>) και οι φόρμες χύτευσης (καρτέλα <strong>Στοιχεία</strong>) θα είναι κενές.
                                Πρέπει να προστεθούν χειροκίνητα ώστε το κόστος να υπολογίζεται πλήρως.
                            </p>
                        </div>
                    </div>

                    <section>
                        <h3 className="font-display mb-3 text-lg font-bold text-slate-900">Ανάλυση Κόστους — Παλιό vs Νέο</h3>
                        <ColumnHeads first="Στοιχείο" before="Εισαγωγή" after="Ιδιοπαραγωγή" />
                        <CostRow label="Ασήμι" oldVal={oldSilver} newVal={newSilver} sub={`${formatDecimal(product.weight_g + (product.secondary_weight_g || 0))}g`} />
                        <CostRow label="Χύτευση" oldVal={oldCasting} newVal={newCasting} sub={`${formatDecimal(totalWeight)}g × ${formatDecimal(getPricingRules(settings).casting_rate)}`} />
                        <CostRow label="Τεχνίτης" oldVal={oldTech} newVal={newTech} sub={`${formatDecimal(totalWeight)}g · κλιμακωτή χρέωση`} />
                        <CostRow label="Καρφωτικά" oldVal={oldStone} newVal={0} sub="→ 0 (Ιδιοπαραγωγή)" />
                        <CostRow label="Τεχνίτης Καρφ." oldVal={oldSetter} newVal={newSetter} sub="Προσθήκη από καρτέλα Εργατικά" />
                        <CostRow label="Επιμετάλλωση (λουστρέ/P)" oldVal={oldPlating} newVal={newPlating} sub="Ίδιο το master SKU" />
                        {hasXHPreview && (
                            <CostRow
                                nested
                                label="Επιμετάλλωση Χ/Η"
                                oldVal={oldXHPlating}
                                newVal={newXHPlating}
                                sub={`Εισαγωγή: ${formatDecimal(totalWeight)}g × ${formatDecimal(product.labor.plating_cost_x || 0)} · Ιδιοπαραγωγή: ${formatDecimal(product.weight_g)}g × ${formatDecimal(getPricingRules(settings).plating_rate)}`}
                            />
                        )}
                        {hasDPreview && (
                            <CostRow
                                nested
                                label="Επιμετάλλωση D"
                                oldVal={oldDPlating}
                                newVal={newDPlating}
                                sub={`Εισαγωγή: αποθηκευμένο συνολικό κόστος · Ιδιοπαραγωγή: ${formatDecimal(product.secondary_weight_g || 0)}g × ${formatDecimal(getPricingRules(settings).plating_rate)}`}
                            />
                        )}
                        {(oldSubcontract > 0 || newSubcontract > 0) && (
                            <CostRow label="Υπεργολαβία" oldVal={oldSubcontract} newVal={newSubcontract} />
                        )}
                        <div className="border-t border-slate-300">
                            <CostRow label="Σύνολο Κόστους" oldVal={oldCost.total} newVal={newCost.total} strong />
                            <CostRow label="Προτεινόμενη χονδρική" oldVal={oldSuggested} newVal={newSuggested} />
                        </div>
                    </section>

                    {hasVariants && (
                        <section>
                            <h3 className="font-display mb-3 text-lg font-bold text-slate-900">Κόστος Παραλλαγών</h3>
                            <ColumnHeads first="Παραλλαγή" before="Παλιό" after="Νέο" />
                            {variantPreviews.map((v) => (
                                <div key={v.suffix} className="grid grid-cols-[minmax(0,1fr)_auto_auto] gap-3 border-b border-slate-100 py-2 last:border-b-0">
                                    <div className="flex min-w-0 items-start gap-3">
                                        <span className="min-w-12 shrink-0 font-mono text-sm font-semibold text-slate-900">{v.suffix || 'Lustre'}</span>
                                        <div className="min-w-0">
                                            <div className="truncate text-sm text-slate-700">{v.description}</div>
                                            <div className="truncate text-xs text-slate-500">
                                                {v.finishName} · Επιμετάλλωση {formatCurrency(v.oldPlatingCost)} → {formatCurrency(v.newPlatingCost)}
                                            </div>
                                        </div>
                                    </div>
                                    <OldAmount value={v.oldVariantCost} />
                                    <NewAmount oldVal={v.oldVariantCost} newVal={v.newVariantCost} />
                                </div>
                            ))}
                        </section>
                    )}

                    <section className="border-t border-slate-200 pt-4">
                        <h3 className="font-display text-lg font-bold text-slate-900">Τι αλλάζει μετά τη μετατροπή</h3>
                        <ul className="mt-2 list-outside list-disc space-y-1 pl-5 text-sm text-slate-700">
                            <li>Ο τύπος γίνεται <strong>Ιδιοπαραγωγή</strong> — εμφανίζονται οι καρτέλες Συνταγή & Εργατικά</li>
                            <li>Εργατικά τεχνίτη υπολογίζονται αυτόματα με κλιμακωτή χρέωση βάσει βάρους</li>
                            <li>Χύτευση: <strong>{formatDecimal(totalWeight)}g × {formatDecimal(getPricingRules(settings).casting_rate)} = {formatCurrency(newCasting)}</strong></li>
                            <li>Καρφωτικά μηδενίζονται — προσθέστε χειροκίνητα από καρτέλα <strong>Εργατικά</strong></li>
                            <li>Η αλλαγή δεν αποθηκεύεται μέχρι να πατήσετε <strong>Αποθήκευση</strong></li>
                        </ul>
                    </section>
                </div>

                <DialogFooter>
                    <span className="mr-auto flex items-baseline gap-2 text-sm text-slate-600">
                        Νέο Κόστος <span className="text-lg font-semibold tabular-nums text-slate-900">{formatCurrency(newCost.total)}</span>
                    </span>
                    <Button onClick={onClose}>Ακύρωση</Button>
                    <Button variant="primary" icon={Hammer} onClick={handleConfirm}>Εφαρμογή Μετατροπής</Button>
                </DialogFooter>
            </div>
        </div>,
        document.body
    );
}
