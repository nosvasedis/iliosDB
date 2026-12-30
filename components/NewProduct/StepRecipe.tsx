import ProductPhoto from '../products/ProductPhoto';
import { ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { Plus, Trash2, PackageOpen, Hammer, Coins, Gem, Boxes } from 'lucide-react';
import { ProductionType, Material, Product } from '../../types';
import { useNewProductState } from '../../hooks/useNewProductState';
import { SmartQuantityInput } from '../ProductRegistry/SmartQuantityInput';
import { LaborCostCard } from '../ProductRegistry/LaborCostCard';
import { formatCurrency, formatDecimal } from '../../utils/pricingEngine';
import { MAT_TYPE_LABELS } from '../ProductRegistry/constants';
import { SummaryRow, getMaterialIcon } from '../ProductRegistry/utils';
import { Button, IconButton, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { Panel, StepHeader, SuggestionChip } from './wizardUi';
import { StoneFamilyBadge } from '../resources/StoneFamily';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    materials: Material[];
    products: Product[];
    settings?: any;
}

export const StepRecipe: React.FC<Props> = ({ formState, materials, products, settings }) => {
    const { state, setters, actions } = formState;

    // Only what still exists in the registry can be offered.
    const usual = state.usualMaterials.flatMap(({ item, uses }) => {
        const name = item.type === 'raw' ? materials.find(m => m.id === item.id)?.name : products.find(p => p.sku === item.sku)?.sku;
        return name ? [{ key: item.type === 'raw' ? item.id : item.sku, name, item, uses }] : [];
    });

    if (state.productionType === ProductionType.InHouse) {
        return (
            <div className="animate-in fade-in duration-200">
                <StepHeader
                    title="Υλικά"
                    subtitle="Πέτρες, κορδόνια και εξαρτήματα (STX) που έχει το κόσμημα."
                    aside={<div className="flex flex-wrap gap-2">
                        <Button icon={Plus} title="Πέτρες, κορδόνια, σμάλτα…" onClick={() => setters.setIsRecipeModalOpen('raw')}>Προσθήκη υλικού</Button>
                        <Button icon={PackageOpen} title="Εξαρτήματα από το μητρώο" onClick={() => setters.setIsRecipeModalOpen('component')}>Προσθήκη STX</Button>
                    </div>}
                />

                {usual.length > 0 && (
                    <section className="mb-6" aria-label="Συνηθισμένα υλικά">
                        <p className="mb-2 text-sm text-slate-600">Μπαίνουν συχνά σε παρόμοια κοσμήματα. Πατήστε για προσθήκη:</p>
                        <div className="flex flex-wrap gap-1.5">
                            {usual.map(({ key, name, item, uses }) => (
                                <SuggestionChip key={key} title={`Σε ${formatNumber(uses)} παρόμοιους κωδικούς`} onClick={() => actions.handleSelectRecipeItem(item, item.quantity)}>
                                    <Plus size={14} className="shrink-0" aria-hidden /> <span className="truncate">{name}</span>
                                    {item.quantity !== 1 && <span className="tabular-nums text-laurel-700">×{formatNumber(item.quantity)}</span>}
                                </SuggestionChip>
                            ))}
                        </div>
                    </section>
                )}

                {state.recipe.length === 0 ? (
                    <EmptyState
                        icon={Boxes}
                        title="Κανένα υλικό ακόμη"
                        hint={state.isAssembly ? 'Χωρίς χύτευση, χρειάζεται τουλάχιστον ένα υλικό.' : 'Αν είναι μόνο ασήμι, προχωρήστε.'}
                    />
                ) : (
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-sm">
                        <thead className={`${TABLE_HEAD} max-sm:hidden`}>
                            <tr>
                                <th className="rounded-tl-xl px-4 py-2.5">Περιγραφή</th>
                                <th className="hidden px-3 py-2.5 text-right sm:table-cell">Κόστος</th>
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
                                const subtitle = isRaw ? (itemDetails as Material)?.description || MAT_TYPE_LABELS[(itemDetails as Material)?.type] : (itemDetails as Product)?.category;
                                const extraDesc = (!isRaw && (itemDetails as Product)?.description) ? (itemDetails as Product).description : null;

                                const imageUrl = (!isRaw && (itemDetails as Product)?.image_url) ? (itemDetails as Product).image_url : null;
                                const icon = isRaw ? getMaterialIcon((itemDetails as Material)?.type) : getMaterialIcon('Component');

                                const unitCost = isRaw ? (itemDetails as Material)?.cost_per_unit || 0 : (itemDetails as Product)?.active_price || 0;
                                const lineTotal = unitCost * item.quantity;
                                const stonesPerStrand = isRaw ? (itemDetails as Material)?.stones_per_strand : undefined;

                                return (
                                    // Phones: the name keeps a line of its own, the numbers go under it.
                                    <tr key={idx} className={`${TABLE_ROW} max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:pl-2`}>
                                        <td className="w-full max-w-0 px-4 py-2.5 max-sm:max-w-none max-sm:px-2 max-sm:pb-0">
                                            <div className="flex items-center gap-3">
                                                <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-500">
                                                    {imageUrl ? <ProductPhoto sku={title} src={imageUrl} alt={title} className="h-full w-full object-cover" /> : icon}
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
                                        <td className={`hidden px-3 py-2.5 text-slate-600 sm:table-cell ${TABLE_NUMBER}`}>{formatCurrency(unitCost)}</td>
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
                                    <td className="hidden sm:table-cell"></td>
                                    <td colSpan={2} className="px-3 py-3 text-right text-sm font-semibold text-slate-700">Σύνολο υλικών</td>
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
