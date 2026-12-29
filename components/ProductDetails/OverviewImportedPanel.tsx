import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { Activity, Calculator, Coins, Euro, Gem, Globe, Hammer, Info, Weight } from 'lucide-react';
import { Product, Supplier } from '../../types';
import { formatCurrency } from '../../utils/pricingEngine';
import { InvoiceTotalWeightResult } from '../../utils/invoiceTotalWeight';
import InvoiceTotalWeightField from './InvoiceTotalWeightField';
import ProductionTypeBadge from './ProductionTypeBadge';
import { LaborCostInput, SummaryRow } from './detailsInputs';
import { CalcFigure, DetailsButton, DetailsField, DetailsSection, detailsInputClass, detailsMonoInputClass } from './detailsUi';
import { PriceRow, PriceTable } from './FinishPricingSection';
import { SkipCastingToggle } from './OverviewInHousePanel';
import type { SkuPricing } from './useSkuPricing';
import { WholesaleLockNote, WholesaleLockSwitch } from './WholesaleLocks';

export interface ImportedCostAnalysis {
    silver: number;
    technician: number;
    plating: number;
    stoneSetting: number;
    weightG: number;
    total: number;
}

export default function OverviewImportedPanel({
    product,
    setProduct,
    suppliers,
    invoiceTotalWeightResult,
    weightSummary,
    importedCostAnalysis,
    masterCost,
    pricing,
    retailMultiplier,
}: {
    product: Product;
    setProduct: React.Dispatch<React.SetStateAction<Product>>;
    suppliers: Supplier[];
    invoiceTotalWeightResult: InvoiceTotalWeightResult;
    weightSummary: React.ReactNode;
    importedCostAnalysis: ImportedCostAnalysis;
    masterCost: number;
    pricing: SkuPricing;
    retailMultiplier: number;
}) {
    const { showRepriceTool, toggleRepriceTool, targetMargin, setTargetMargin, calculatedPrice, updateCalculatedPrice, handleStandardFormula, applyReprice } = pricing;
    const setLabor = (patch: Partial<Product['labor']>) => setProduct(p => ({ ...p, labor: { ...p.labor, ...patch } }));

    return (
        <div className="space-y-8 animate-in fade-in">
            <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
                <DetailsSection icon={Info} title="Ταυτότητα">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                        <DetailsField label="Κατηγορία">
                            <input className={detailsInputClass} value={product.category} onChange={e => setProduct(prev => ({ ...prev, category: e.target.value }))} />
                        </DetailsField>
                        <DetailsField label="Προέλευση">
                            <ProductionTypeBadge productionType={product.production_type} />
                        </DetailsField>
                    </div>
                </DetailsSection>

                <DetailsSection icon={Globe} title="Προμηθευτής">
                    <div className="grid grid-cols-2 gap-x-4 gap-y-4">
                        <DetailsField label="Προμηθευτής">
                            <select
                                value={product.supplier_id || ''}
                                onChange={(e) => setProduct(prev => ({ ...prev, supplier_id: e.target.value || undefined }))}
                                className={detailsInputClass}
                            >
                                <option value="">Επιλογή...</option>
                                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </DetailsField>
                        <DetailsField label="Κωδικός προμηθευτή">
                            <input type="text" className={detailsMonoInputClass} value={product.supplier_sku || ''} onChange={e => setProduct(prev => ({ ...prev, supplier_sku: e.target.value }))} placeholder="π.χ. ITEM-123" />
                        </DetailsField>
                    </div>
                </DetailsSection>
            </div>

            <DetailsSection
                                icon={Weight}
                title="Βάρη"
                actions={<SkipCastingToggle product={product} setProduct={setProduct} />}
            >
                <div className="mb-4">{weightSummary}</div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,14rem)_1fr]">
                    <DetailsField label={`Κύριο βάρος (g)${product.skip_casting ? ' — 0' : ''}`}>
                        <input type="number" step="0.01" disabled={!!product.skip_casting} className={detailsMonoInputClass} value={product.weight_g} onChange={e => setProduct(prev => ({ ...prev, weight_g: parseFloat(e.target.value) || 0 }))} />
                    </DetailsField>
                    <InvoiceTotalWeightField
                        value={product.invoice_total_weight_g}
                        result={invoiceTotalWeightResult}
                        onChange={(next) => setProduct(prev => ({ ...prev, invoice_total_weight_g: next }))}
                        onClear={() => setProduct(prev => ({ ...prev, invoice_total_weight_g: null }))}
                    />
                </div>
            </DetailsSection>

            <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
                <DetailsSection icon={Calculator} title="Κοστολόγηση εισαγωγής">
                    <div className="divide-y divide-slate-100">
                        <LaborCostInput icon={<Hammer size={14} />} label="Εργατικά (€/g)" value={product.labor.technician_cost} onChange={val => setLabor({ technician_cost: val })} />
                        <LaborCostInput icon={<Coins size={14} />} label="Επιμετάλλωση (€/g)" value={product.labor.plating_cost_x} onChange={val => setLabor({ plating_cost_x: val })} />
                        <LaborCostInput icon={<Gem size={14} />} label="Καρφωτικά (€)" value={product.labor.stone_setting_cost} onChange={val => setLabor({ stone_setting_cost: val })} />
                    </div>
                </DetailsSection>

                <DetailsSection icon={Activity} title="Ανάλυση κόστους">
                    <div className="divide-y divide-slate-100">
                        <SummaryRow label="Ασήμι" value={formatCurrency(importedCostAnalysis.silver)} sub={`${formatNumber(importedCostAnalysis.weightG)}g`} color="bg-slate-400" />
                        <SummaryRow label="Εργατικά" value={formatCurrency(importedCostAnalysis.technician)} sub={`/ ${formatNumber(importedCostAnalysis.weightG)}g`} color="bg-amber-500" />
                        <SummaryRow label="Επιμετάλλωση" value={formatCurrency(importedCostAnalysis.plating)} sub={`/ ${formatNumber(importedCostAnalysis.weightG)}g`} color="bg-gold-300" />
                        <SummaryRow label="Καρφωτικά" value={formatCurrency(importedCostAnalysis.stoneSetting)} sub="Σταθερό" color="bg-sky-500" />
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-300 pt-2.5 text-slate-900">
                        <span className="text-sm font-semibold">Τελικό κόστος</span>
                        <span className="text-xl font-semibold tabular-nums">{formatCurrency(importedCostAnalysis.total)}</span>
                    </div>
                </DetailsSection>
            </div>

            <DetailsSection
                                icon={Euro}
                title="Εμπορική πολιτική"
                actions={(
                    <div className="flex flex-wrap items-center gap-2">
                        <WholesaleLockSwitch product={product} setProduct={setProduct} />
                        <DetailsButton icon={Calculator} pressed={showRepriceTool} disabled={!!product.wholesale_locked} onClick={toggleRepriceTool} title="Εργαλείο ανατιμολόγησης">
                            Ανατιμολόγηση
                        </DetailsButton>
                    </div>
                )}
            >
                <PriceTable firstColumn="Τιμή" retailMultiplier={retailMultiplier} profitLabel={pricing.profitLabel}>
                    <PriceRow
                        label="Τιμή πώλησης"
                        price={product.selling_price}
                        cost={masterCost}
                        retailMultiplier={retailMultiplier}
                        locked={!!product.wholesale_locked}
                        onChange={(value) => setProduct(prev => ({ ...prev, selling_price: value, selling_price_manual_override: true }))}
                    />
                </PriceTable>
                <WholesaleLockNote product={product} />
                {showRepriceTool && !product.wholesale_locked && (
                    <div className="mt-4 flex flex-wrap items-end gap-4 rounded-xl bg-slate-50 p-4 animate-in fade-in">
                        <label>
                            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Στόχος περιθωρίου (%)</span>
                            <input type="number" value={targetMargin} onChange={e => { setTargetMargin(parseFloat(e.target.value)); updateCalculatedPrice(parseFloat(e.target.value)); }} className={`${detailsMonoInputClass} w-28! text-right`} />
                        </label>
                        <DetailsButton size="md" icon={Calculator} onClick={handleStandardFormula}>
                            Βασικός τύπος
                        </DetailsButton>
                        <CalcFigure label="Προτεινόμενη τιμή" value={`${formatNumber(calculatedPrice)}€`} strong />
                        <DetailsButton size="md" variant="primary" onClick={applyReprice} disabled={calculatedPrice <= 0}>Εφαρμογή τιμής</DetailsButton>
                    </div>
                )}
            </DetailsSection>
        </div>
    );
}
