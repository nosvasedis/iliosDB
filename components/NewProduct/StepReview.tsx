import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { ImageIcon, Wand2, Info, Globe, Puzzle, Hand } from 'lucide-react';
import { ProductionType, Gender } from '../../types';
import { useNewProductState } from '../../hooks/useNewProductState';
import { formatCurrency } from '../../utils/pricingEngine';
import { Button, SegmentedControl, StatusPill, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from '../ui/kit';
import { Panel, StepHeader, StatPill, VariantSuffixBadge, npInputClass, npLabelClass } from './wizardUi';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    settings?: any;
    materials: any[];
    products: any[];
}

const marginTone = (margin: number) =>
    margin < 30 ? { bar: 'bg-red-600', text: 'text-red-700' } : margin < 50 ? { bar: 'bg-amber-400', text: 'text-amber-700' } : { bar: 'bg-emerald-600', text: 'text-emerald-700' };

export const StepReview: React.FC<Props> = ({ formState, settings, materials, products }) => {
    const { state, setters, actions } = formState;
    const gender = (state.gender || Gender.Unisex) as Gender;
    const masterSku = state.detectedMasterSku || state.sku;

    const silver = state.costBreakdown?.silver || 0;
    const labor = state.costBreakdown?.labor || 0;
    const mats = state.costBreakdown?.materials || 0;
    const costTotal = Math.max(silver + labor + mats, 0.0001);
    const segments = [
        { label: `Ασήμι (${formatDecimal(settings?.silver_price_gram)}€/g)`, value: silver, color: 'bg-slate-400' },
        { label: 'Εργατικά', value: labor, color: 'bg-amber-500' },
        { label: 'Υλικά / Πέτρες', value: mats, color: 'bg-sky-500' },
    ];

    const rows = state.costedVariants.map((v) => {
        const cost = v.active_price ?? 0;
        const price = v.selling_price || state.sellingPrice;
        const profit = price - cost;
        return { v, cost, price, profit, margin: price > 0 ? (profit / price) * 100 : 0 };
    });
    const avgMargin = rows.length > 0 ? rows.reduce((s, r) => s + r.margin, 0) / rows.length : state.masterMargin;

    return (
        <div className="animate-in fade-in duration-200">
            <StepHeader
                title="Τιμολόγηση & Αποθήκευση"
                subtitle="Ελέγξτε κόστος και περιθώρια πριν την αποθήκευση."
                aside={<>
                    {!state.isSTX && <StatPill label="Μέσο περιθώριο" value={`${formatDecimal(avgMargin, 0)}%`} tone={avgMargin < 30 ? 'rose' : avgMargin < 50 ? 'amber' : 'emerald'} />}
                </>}
            />

            <div className="mb-8 flex items-center gap-5">
                <div className="h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-50 ring-1 ring-slate-200">
                    {state.imagePreview ? <img src={state.imagePreview} className="h-full w-full object-cover" alt="" /> : <div className="grid h-full w-full place-items-center text-slate-400"><ImageIcon size={28} aria-hidden /></div>}
                </div>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="mr-1 font-mono text-3xl font-semibold tracking-tight text-slate-900">{masterSku || '—'}</h2>
                        {state.isSTX && <StatusPill>Εξάρτημα</StatusPill>}
                        {state.isAssembly && <StatusPill icon={Puzzle}>Συναρμολόγηση</StatusPill>}
                        {state.productionType === ProductionType.Imported && <StatusPill tone="external" icon={Globe}>Εισαγόμενο</StatusPill>}
                    </div>
                    <p className="mt-1.5 text-sm text-slate-600">
                        {[state.category || '—', state.genderLabel || '—', state.platingMasterLabel, `${formatNumber(state.weight + state.secondaryWeight)}g`].join(' · ')}
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 gap-x-10 gap-y-8 xl:grid-cols-12">
                {/* Left column */}
                <div className="space-y-8 xl:col-span-4">
                    <Panel title="Ανάλυση κόστους" bodyClassName="space-y-4">
                        <div>
                            <div className="flex items-end justify-between">
                                <span className="text-sm text-slate-500">Βασικό κόστος</span>
                                <span className="text-2xl font-semibold tabular-nums text-slate-900">{formatCurrency(state.masterEstimatedCost)}</span>
                            </div>
                            <div className="mt-2 flex h-2 overflow-hidden rounded-full bg-slate-100">
                                {segments.map((s) => <div key={s.label} className={`${s.color} transition-colors`} style={{ width: `${(s.value / costTotal) * 100}%` }} title={`${s.label}: ${formatCurrency(s.value)}`} />)}
                            </div>
                        </div>

                        <div className="space-y-2">
                            {segments.map((s) => (
                                <div key={s.label} className="flex items-center justify-between gap-3 text-sm">
                                    <span className="flex items-center gap-2 text-slate-600"><span className={`h-2 w-2 shrink-0 rounded-full ${s.color}`} />{s.label}</span>
                                    <span className="font-semibold tabular-nums text-slate-900">{formatCurrency(s.value)}</span>
                                </div>
                            ))}
                            {state.labor.plating_cost_x > 0 && (
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <span className="flex items-center gap-2 text-slate-600"><span className="h-2 w-2 shrink-0 rounded-full bg-gold-400" />Επιμετάλλωση X/H</span>
                                    <span className="font-semibold tabular-nums text-slate-900">+{formatCurrency(state.labor.plating_cost_x)}</span>
                                </div>
                            )}
                            {state.labor.plating_cost_d > 0 && (
                                <div className="flex items-center justify-between gap-3 text-sm">
                                    <span className="flex items-center gap-2 text-slate-600"><span className="h-2 w-2 shrink-0 rounded-full bg-orange-400" />Επιμετάλλωση D</span>
                                    <span className="font-semibold tabular-nums text-slate-900">+{formatCurrency(state.labor.plating_cost_d)}</span>
                                </div>
                            )}
                        </div>

                        {state.finalStacks.length > 0 && (
                            <dl className="border-t border-slate-200 pt-3 text-sm">
                                {state.finalStacks.map((stack) => (
                                    <div key={stack.label} className="flex items-baseline justify-between gap-3 py-1">
                                        <dt className="text-slate-600">
                                            {stack.label}
                                            {stack.platingCost > 0 && <span className="block text-xs text-slate-500">+{formatCurrency(stack.platingCost)} επιμετάλλωση</span>}
                                        </dt>
                                        <dd className="font-semibold tabular-nums text-slate-900">{formatCurrency(stack.total)}</dd>
                                    </div>
                                ))}
                            </dl>
                        )}
                    </Panel>

                    <Panel title="Λεπτομέρειες" bodyClassName="space-y-5">
                        <div>
                            <div className="mb-1.5 text-sm font-semibold text-slate-800">Υλικά & Εξαρτήματα</div>
                            {state.recipe.length > 0 ? (
                                <ul className="space-y-1">
                                    {state.recipe.map((r, idx) => {
                                        const name = r.type === 'raw'
                                            ? materials.find(m => m.id === r.id)?.name
                                            : products.find(p => p.sku === r.sku)?.category || r.sku;
                                        return (
                                            <li key={idx} className="flex items-center justify-between gap-2 text-sm text-slate-700">
                                                <span className="truncate">{name}</span>
                                                <span className="shrink-0 tabular-nums text-slate-500">×{formatNumber(r.quantity)}</span>
                                            </li>
                                        );
                                    })}
                                </ul>
                            ) : <span className="text-sm text-slate-500">Κανένα υλικό</span>}
                        </div>

                        <div>
                            <div className="mb-1.5 text-sm font-semibold text-slate-800">Λάστιχα</div>
                            {state.selectedMolds.length > 0 ? (
                                <div className="flex flex-wrap gap-1.5">
                                    {state.selectedMolds.map((m) => (
                                        <span key={m.code} className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold text-slate-700">
                                            {m.code}{m.quantity > 1 ? ` ×${formatNumber(m.quantity)}` : ''}
                                        </span>
                                    ))}
                                </div>
                            ) : <span className="text-sm text-slate-500">Κανένα λάστιχο</span>}
                        </div>

                        <div className="border-t border-slate-100 pt-4">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-sm font-semibold text-slate-800">Βάρος παραστατικού</span>
                                <StatusPill tone={state.invoiceTotalWeightResult.source === 'missing' ? 'warning' : 'neutral'}>
                                    {state.invoiceTotalWeightResult.source === 'manual' ? 'Χειροκίνητο' : state.invoiceTotalWeightResult.source === 'automatic' ? 'Αυτόματο' : 'Ελλιπές'}
                                </StatusPill>
                            </div>
                            <span className="mt-1 block text-sm font-semibold tabular-nums text-slate-900">
                                {state.invoiceTotalWeightResult.value === null
                                    ? '—'
                                    : `${state.invoiceTotalWeightResult.value.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}gr`}
                            </span>
                        </div>
                    </Panel>
                </div>

                {/* Right column */}
                <div className="order-first space-y-8 xl:order-none xl:col-span-8">
                    {!state.isSTX ? (
                        <Panel
                            title="Τιμολόγηση"
                            actions={
                                <SegmentedControl<'formula' | 'manual'>
                                    label="Τρόπος τιμολόγησης"
                                    size="sm"
                                    value={state.useIliosFormula ? 'formula' : 'manual'}
                                    onChange={(mode) => setters.setUseIliosFormula(mode === 'formula')}
                                    options={[
                                        { value: 'formula', label: 'Τύπος Ilios', icon: Wand2 },
                                        { value: 'manual', label: 'Χειροκίνητη', icon: Hand },
                                    ]}
                                />
                            }
                        >
                            {state.useIliosFormula ? (
                                <div className="flex flex-wrap items-center justify-between gap-3">
                                    <p className="max-w-md text-sm text-slate-600">Οι τιμές χονδρικής υπολογίζονται αυτόματα με τον Τύπο Ilios κατά την αποθήκευση.</p>
                                    <Button icon={Wand2} onClick={actions.handleApplyIliosFormula}>Εφαρμογή Τύπου Ilios</Button>
                                </div>
                            ) : (
                                <div className="space-y-4">
                                    <div className="flex flex-wrap items-end gap-3">
                                        <div className="w-56">
                                            <label className={npLabelClass}>Master χονδρική</label>
                                            <div className="relative">
                                                <input
                                                    aria-label="Master χονδρική"
                                                    type="number"
                                                    step="0.01"
                                                    value={state.sellingPrice || 0}
                                                    onChange={e => {
                                                        setters.setUseIliosFormula(false);
                                                        setters.setSellingPrice(parseFloat(e.target.value) || 0);
                                                    }}
                                                    className={`${npInputClass} pr-8 text-right text-base font-semibold tabular-nums`}
                                                />
                                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-500">€</span>
                                            </div>
                                        </div>
                                        {state.variants.length > 0 && (
                                            <Button onClick={actions.applyManualPriceToVariants}>Αντιγραφή Master σε όλες</Button>
                                        )}
                                    </div>
                                    {state.variants.length > 0 && (
                                        <div className="grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-2">
                                            {state.variants.map((v, idx) => (
                                                <div key={`${v.suffix}-${idx}`} className="flex items-center gap-2">
                                                    <VariantSuffixBadge suffix={v.suffix} gender={gender} size="sm" />
                                                    <div className="relative flex-1">
                                                        <input
                                                            type="number"
                                                            step="0.01"
                                                            value={v.selling_price ?? state.sellingPrice ?? 0}
                                                            onChange={e => actions.updateVariant(idx, 'selling_price', parseFloat(e.target.value) || 0)}
                                                            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-2 pr-6 text-right text-sm font-semibold tabular-nums outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                                            aria-label={`Χονδρική ${v.suffix || 'βασικής'}`}
                                                        />
                                                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-500">€</span>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            )}
                        </Panel>
                    ) : (
                        <div className="flex items-center gap-2 rounded-xl bg-sky-50 p-4 text-sm text-sky-900">
                            <Info size={15} /> Το προϊόν είναι εξάρτημα (STX) και αποθηκεύεται χωρίς τιμή πώλησης.
                        </div>
                    )}

                    <Panel
                        title="Κερδοφορία παραλλαγών"
                        bodyClassName="-mt-4"
                        actions={<span className="text-sm text-slate-500">{formatNumber(state.variants.length)} παραλλαγές</span>}
                    >
                        <div className="overflow-x-auto custom-scrollbar">
                            <table className="w-full text-left text-sm">
                                <thead className={TABLE_HEAD}>
                                    <tr>
                                        <th className="px-3 py-2.5">Παραλλαγή</th>
                                        <th className="px-3 py-2.5 text-right">Κόστος</th>
                                        <th className="px-3 py-2.5 text-right">Χονδρική</th>
                                        <th className="px-3 py-2.5 text-right">Κέρδος</th>
                                        <th className="w-1/4 px-3 py-2.5">Περιθώριο</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {rows.length > 0 ? rows.map(({ v, cost, price, profit, margin }, idx) => {
                                        const tone = marginTone(margin);
                                        return (
                                            <tr key={`${v.suffix}-${idx}`} className={TABLE_ROW}>
                                                <td className="px-3 py-2.5">
                                                    <div className="flex items-center gap-3">
                                                        <VariantSuffixBadge suffix={v.suffix} gender={gender} size="sm" />
                                                        <span className="max-w-[180px] truncate text-sm text-slate-700" title={v.description}>{v.description}</span>
                                                    </div>
                                                </td>
                                                <td className={`px-3 py-2.5 text-slate-600 ${TABLE_NUMBER}`}>{formatCurrency(cost)}</td>
                                                <td className="px-3 py-2.5 text-right">
                                                    {state.isSTX ? <span className="text-slate-500">—</span> : <span className="font-semibold tabular-nums text-slate-900">{formatCurrency(price)}</span>}
                                                </td>
                                                <td className={`px-3 py-2.5 font-semibold ${TABLE_NUMBER} ${profit < 0 ? 'text-red-700' : 'text-emerald-700'}`}>{state.isSTX ? '—' : formatCurrency(profit)}</td>
                                                <td className="px-3 py-2.5">
                                                    {!state.isSTX && (
                                                        <div className="flex items-center gap-2.5">
                                                            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                                                                <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.min(100, Math.max(0, margin))}%` }} />
                                                            </div>
                                                            <span className={`w-10 text-right text-sm font-semibold tabular-nums ${tone.text}`}>{formatDecimal(margin, 0)}%</span>
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    }) : (
                                        <tr>
                                            <td colSpan={5} className="p-8 text-center">
                                                <div className="inline-flex items-center gap-2 text-sm text-slate-600">
                                                    <Info size={14} /> Θα δημιουργηθεί μόνο το Master προϊόν (χωρίς παραλλαγές).
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </Panel>
                </div>
            </div>
        </div>
    );
};
