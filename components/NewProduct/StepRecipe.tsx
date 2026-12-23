import { ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { Plus, Trash2, PackageOpen, Hammer, Coins, Gem, Boxes } from 'lucide-react';
import { ProductionType, Material, Product } from '../../types';
import { useNewProductState } from '../../hooks/useNewProductState';
import { SmartQuantityInput } from '../ProductRegistry/SmartQuantityInput';
import { LaborCostCard } from '../ProductRegistry/LaborCostCard';
import { formatCurrency, formatDecimal } from '../../utils/pricingEngine';
import { SummaryRow, getMaterialIcon } from '../ProductRegistry/utils';
import { Button, IconButton, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { Panel, StepHeader } from './wizardUi';
import { StoneFamilyBadge } from '../resources/StoneFamily';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    materials: Material[];
    products: Product[];
    settings?: any;
}

export const StepRecipe: React.FC<Props> = ({ formState, materials, products, settings }) => {
    const { state, setters, actions } = formState;

    if (state.productionType === ProductionType.InHouse) {
        return (
            <div className="animate-in fade-in duration-200">
                <StepHeader
                    title="Συνταγή"
                    subtitle="Υλικά, πέτρες και εξαρτήματα STX που αποτελούν το προϊόν."
                    aside={<div className="flex gap-2">
                        <Button icon={Plus} title="Πέτρες, κορδόνια, σμάλτα…" onClick={() => setters.setIsRecipeModalOpen('raw')}>Προσθήκη υλικού</Button>
                        <Button icon={PackageOpen} title="Εξαρτήματα από το μητρώο" onClick={() => setters.setIsRecipeModalOpen('component')}>Προσθήκη STX</Button>
                    </div>}
                />

                {state.recipe.length === 0 ? (
                    <EmptyState
                        icon={Boxes}
                        title="Δεν έχουν προστεθεί υλικά"
                        hint={state.isAssembly ? 'Ένα προϊόν συναρμολόγησης χρειάζεται τουλάχιστον ένα υλικό.' : 'Προαιρετικό — προχωρήστε αν το προϊόν είναι μόνο ασήμι.'}
                    />
                ) : (
                <div className="rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm">
                        <thead className={TABLE_HEAD}>
                            <tr>
                                <th className="rounded-tl-xl px-4 py-2.5">Περιγραφή</th>
                                <th className="px-3 py-2.5 text-right">Κόστος</th>
                                <th className="px-3 py-2.5 text-center">Ποσότητα</th>
                                <th className="px-3 py-2.5 text-right">Σύνολο</th>
                                <th className="w-12 rounded-tr-xl"></th>
                            </tr>
                        </thead>
                        <tbody>
                            {state.recipe.map((item, idx) => {
                                const isRaw = item.type === 'raw';
                                const itemDetails = isRaw ? materials.find(m => m.id === item.id) : products.find(p => p.sku === item.sku);

                                const title = isRaw ? (itemDetails as Material | undefined)?.name || "Άγνωστο" : (itemDetails as Product | undefined)?.sku || "Άγνωστο";
                                const subtitle = isRaw ? (itemDetails as Material)?.description || (itemDetails as Material)?.type : (itemDetails as Product)?.category;
                                const extraDesc = (!isRaw && (itemDetails as Product)?.description) ? (itemDetails as Product).description : null;

                                const imageUrl = (!isRaw && (itemDetails as Product)?.image_url) ? (itemDetails as Product).image_url : null;
                                const icon = isRaw ? getMaterialIcon((itemDetails as Material)?.type) : getMaterialIcon('Component');

                                const unitCost = isRaw ? (itemDetails as Material)?.cost_per_unit || 0 : (itemDetails as Product)?.active_price || 0;
                                const lineTotal = unitCost * item.quantity;
                                const stonesPerStrand = isRaw ? (itemDetails as Material)?.stones_per_strand : undefined;

                                return (
                                    <tr key={idx} className={TABLE_ROW}>
                                        <td className="w-full max-w-0 px-4 py-2.5">
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
                                                    {imageUrl ? <img src={imageUrl} alt={title} className="h-full w-full object-cover" /> : icon}
                                                </div>
                                                <div className="min-w-0">
                                                    <div className="truncate text-sm font-semibold text-slate-800">{title}</div>
                                                    {isRaw && itemDetails && <div className="mt-1"><StoneFamilyBadge material={itemDetails as Material} /></div>}
                                                    {!isRaw && itemDetails && <div className="mt-1"><ComponentFamilyBadge product={itemDetails as Product} /></div>}
                                                    <div className="truncate text-xs text-slate-500">
                                                        {subtitle}
                                                        {extraDesc && <span> · {extraDesc}</span>}
                                                    </div>
                                                </div>
                                            </div>
                                        </td>
                                        <td className={`px-3 py-2.5 text-slate-600 ${TABLE_NUMBER}`}>{formatCurrency(unitCost)}</td>
                                        <td className="px-3 py-2.5"><div className="flex justify-center">
                                            <SmartQuantityInput
                                                value={item.quantity}
                                                onChange={(val) => actions.updateRecipeItem(idx, 'quantity', val)}
                                                stonesPerStrand={stonesPerStrand}
                                            /></div>
                                        </td>
                                        <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">{formatCurrency(lineTotal)}</td>
                                        <td className="px-2 text-center">
                                            <IconButton icon={Trash2} size="sm" danger label={`Αφαίρεση ${title}`} onClick={() => actions.removeRecipeItem(idx)} />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                        <tfoot className="border-t border-slate-200">
                                <tr>
                                    <td colSpan={3} className="px-3 py-3 text-right text-sm font-semibold text-slate-700">Σύνολο υλικών</td>
                                    <td className="px-3 py-2.5 text-right text-base font-semibold tabular-nums text-slate-900">{formatCurrency(state.recipeTotalCost)}</td>
                                    <td></td>
                                </tr>
                            </tfoot>
                    </table>
                </div>
                )}
            </div>
        );
    }

    // Imported Costing
    return (
        <div className="animate-in fade-in duration-200">
            <StepHeader
                title="Κοστολόγηση εισαγωγής"
                subtitle="Εργατικά, επιμετάλλωση και καρφωτικά ανά γραμμάριο."
            />
            <div className="grid grid-cols-1 gap-10 md:grid-cols-2">
                <Panel title="Υπολογισμός κόστους" bodyClassName="-mt-4">
                    <LaborCostCard icon={<Hammer size={14} />} label="Εργατικά (€/g)" value={state.labor.technician_cost} onChange={val => setters.setLabor({ ...state.labor, technician_cost: val })} hint="Κόστος εργασίας ανά γραμμάριο" />
                    <LaborCostCard icon={<Coins size={14} />} label="Επιμετάλλωση (€/g)" value={state.labor.plating_cost_x} onChange={val => setters.setLabor({ ...state.labor, plating_cost_x: val })} hint="Κόστος επιμετάλλωσης ανά γραμμάριο" />
                    <LaborCostCard icon={<Gem size={14} />} label="Καρφωτικά/Πέτρες (€)" value={state.labor.stone_setting_cost} onChange={val => setters.setLabor({ ...state.labor, stone_setting_cost: val })} hint="Σταθερό κόστος" />
                </Panel>
                <Panel title="Ανάλυση κόστους" bodyClassName="-mt-4">
                    <div>
                        <SummaryRow label="Ασήμι" value={state.costBreakdown?.silver || 0} sub={`${formatNumber(state.weight)}g @ ${formatDecimal(settings?.silver_price_gram)}€`} color="bg-slate-400" />
                        <SummaryRow label="Εργατικά" value={state.costBreakdown?.details?.technician_cost || 0} sub={`${formatDecimal(state.labor.technician_cost)}€ x ${formatNumber(state.weight)}g`} color="bg-amber-500" />
                        <SummaryRow label="Επιμετάλλωση" value={state.costBreakdown?.details?.plating_cost || 0} sub={`${formatDecimal(state.labor.plating_cost_x)}€ x ${formatNumber(state.weight)}g`} color="bg-gold-400" />
                        <SummaryRow label="Καρφωτικά" value={state.costBreakdown?.details?.stone_setting_cost || 0} sub="Σταθερό" color="bg-sky-500" />
                    </div>
                    <div className="flex items-baseline justify-between border-t border-slate-300 py-3 text-slate-900">
                        <span className="text-sm font-semibold">Σύνολο κόστους</span>
                        <span className="text-2xl font-semibold tabular-nums">{formatCurrency(state.masterEstimatedCost)}</span>
                    </div>
                </Panel>
            </div>
        </div>
    );
};
