import { ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import { getProductCategoryBreadcrumb, getProductCategoryPath } from '../../utils/productCategories';
import React, { useMemo } from 'react';
import { Hammer, Globe, ImageIcon, Lightbulb, Scale, AlertTriangle, RotateCcw, Upload, Check } from 'lucide-react';
import { ProductionType, Gender, PlatingType, Product } from '../../types';
import { useNewProductState } from '../../hooks/useNewProductState';
import { MoldsSection } from './MoldsSection';
import { CollectionsSection } from './CollectionsSection';
import { StartFromPiece } from './StartFromPiece';
import { FINISH_CODES } from '../../constants';
import { ACCEPTED_IMAGE_INPUT_TYPES } from '../../utils/imageHelpers';
import { formatNumber } from '../../utils/numberFormat';
import { Button, SegmentedControl } from '../ui/kit';
import { Disclosure, Panel, StepHeader, SuggestionChip, Toggle, WeightInput, npInputClass, npLabelClass } from './wizardUi';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    suppliers?: any[];
    products?: Product[];
}

const PLATING_LABEL: Record<string, string> = {
    [PlatingType.GoldPlated]: FINISH_CODES.X,
    [PlatingType.TwoTone]: FINISH_CODES.D,
    [PlatingType.Platinum]: FINISH_CODES.H,
};

const FINISH_DOT: Record<string, string> = {
    X: 'bg-amber-500',
    H: 'bg-cyan-500',
    D: 'bg-orange-500',
    P: 'bg-stone-600',
    '': 'bg-slate-400',
};

const GENDER_OPTIONS = [
    { value: Gender.Women, label: 'Γυναικείο' },
    { value: Gender.Men, label: 'Ανδρικό' },
    { value: Gender.Unisex, label: 'Unisex' },
];

export const StepBasicInfo: React.FC<Props> = ({ formState, suppliers, products = [] }) => {
    const { state, setters, actions } = formState;
    const categories = useMemo(() => [...new Set(products.map(p => p.category).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'el')), [products]);
    const weightSource = state.invoiceTotalWeightResult.source;
    const total = state.invoiceTotalWeightResult.value;
    const weightStarted = state.weight > 0 || state.recipe.length > 0;
    const suggestsFinishes = state.usualFinishes.length > 0 && state.selectedFinishes.length === 0;

    return (
        <div className="animate-in fade-in duration-200">
            <StepHeader
                title="Βασικά στοιχεία"
                subtitle="Τι είναι, για ποιον, πόσο ζυγίζει και σε ποια συλλογή μπαίνει."
                aside={
                    <SegmentedControl<ProductionType>
                        label="Τρόπος παραγωγής"
                        value={state.productionType}
                        onChange={setters.setProductionType}
                        options={[
                            { value: ProductionType.InHouse, label: 'Εργαστήριο', icon: Hammer },
                            { value: ProductionType.Imported, label: 'Εισαγωγή', icon: Globe },
                        ]}
                    />
                }
            />

            <div className="grid grid-cols-1 gap-8 lg:grid-cols-[240px_minmax(0,1fr)]">
                {/* Photo */}
                <div>
                    <div className={`group relative w-full cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300 lg:aspect-square ${state.imagePreview ? 'aspect-square max-lg:max-w-60' : 'max-lg:h-36'}`}>
                        {state.imagePreview ? (
                            <>
                                <img src={state.imagePreview} className="h-full w-full object-cover" alt="" />
                                <div className="pointer-events-none absolute inset-0 flex items-end justify-center pb-4">
                                    <span className="flex items-center gap-1.5 rounded-lg bg-white/95 px-3 py-1.5 text-xs font-semibold text-slate-800 shadow-sm"><Upload size={13} aria-hidden /> Αλλαγή</span>
                                </div>
                            </>
                        ) : (
                            <div className="pointer-events-none flex h-full flex-col items-center justify-center gap-2 text-slate-600">
                                <div className="grid h-14 w-14 place-items-center rounded-2xl bg-white text-slate-500 ring-1 ring-slate-200"><ImageIcon size={26} /></div>
                                <span className="text-sm font-semibold">Προσθέστε φωτογραφία</span>
                                <span className="text-xs text-slate-500"><span className="lg:hidden">Από τις φωτογραφίες ή την κάμερα</span><span className="max-lg:hidden">Κλικ ή σύρετε εδώ</span></span>
                            </div>
                        )}
                        <input type="file" aria-label="Μεταφόρτωση φωτογραφίας" accept={ACCEPTED_IMAGE_INPUT_TYPES} onChange={actions.handleImageSelect} className="absolute inset-0 z-10 cursor-pointer opacity-0" />
                    </div>
                </div>

                <div className="space-y-8">
                    {/* Identity */}
                    <Panel title="Το κόσμημα" bodyClassName="space-y-5">
                        <div>
                            <label htmlFor="np-sku" className={npLabelClass}>Κωδικός (SKU) *</label>
                            <input
                                id="np-sku"
                                // On a phone it would open the keyboard over the form.
                                autoFocus={!state.sku && window.innerWidth >= 1024}
                                type="text"
                                autoComplete="off"
                                aria-invalid={!!state.duplicateSku}
                                aria-describedby={state.duplicateSku ? 'np-sku-taken' : undefined}
                                value={state.sku}
                                onChange={(e) => setters.setSku(e.target.value.toUpperCase())}
                                placeholder="π.χ. DA752"
                                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 font-mono text-2xl font-semibold uppercase text-slate-900 outline-hidden transition-colors placeholder:text-slate-300 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                            />
                            {state.nextSkus.length > 0 && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                                    <span className="mr-0.5 text-sm text-slate-500">Επόμενος ελεύθερος:</span>
                                    {state.nextSkus.map(code => <SuggestionChip key={code} onClick={() => setters.setSku(code)}><strong className="font-mono">{code}</strong></SuggestionChip>)}
                                </div>
                            )}
                            {state.duplicateSku && (
                                <p id="np-sku-taken" role="alert" className="mt-2 flex items-center gap-1.5 text-sm font-medium text-red-700">
                                    <AlertTriangle size={15} className="shrink-0" aria-hidden /> Το <strong className="font-mono">{state.duplicateSku.existingFullSku}</strong> υπάρχει ήδη. Γράψτε άλλον κωδικό.
                                </p>
                            )}
                            {state.detectedSuffix && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                                    <Lightbulb size={15} className="shrink-0 text-laurel-600" aria-hidden /> Βασικός κωδικός <strong className="font-mono">{state.detectedMasterSku}</strong>, παραλλαγή <strong className="font-mono">{state.detectedSuffix}</strong>{state.detectedVariantDesc && <> · {state.detectedVariantDesc}</>}
                                </div>
                            )}
                            <StartFromPiece formState={formState} products={products} />
                        </div>

                        {state.productionType === ProductionType.Imported && (
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <div>
                                    <label className={npLabelClass}>Προμηθευτής</label>
                                    <select value={state.supplierId} onChange={(e) => setters.setSupplierId(e.target.value)} className={`${npInputClass} cursor-pointer`}>
                                        <option value="">Επιλογή...</option>
                                        {suppliers?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className={npLabelClass}>Κωδικός προμηθευτή</label>
                                    <input type="text" value={state.supplierSku} onChange={(e) => setters.setSupplierSku(e.target.value)} className={npInputClass} placeholder="π.χ. ITEM-123" />
                                </div>
                            </div>
                        )}

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                                <span className={npLabelClass}>Για ποιον είναι; *</span>
                                <div role="group" aria-label="Φύλο" className="grid h-10 grid-cols-3 gap-0.5 rounded-xl bg-slate-200/60 p-1 max-sm:h-12">
                                    {GENDER_OPTIONS.map((g) => (
                                        <button
                                            key={g.value}
                                            type="button"
                                            onClick={() => actions.changeGender(g.value)}
                                            aria-pressed={state.gender === g.value}
                                            className={`rounded-lg text-sm font-semibold transition-colors ${state.gender === g.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                                        >
                                            {g.label}
                                        </button>
                                    ))}
                                </div>
                                {state.gender && !state.isGenderManuallySet && <p className="mt-1.5 text-xs text-slate-500">Το υποθέσαμε από τον κωδικό. Αλλάξτε το αν δεν ταιριάζει.</p>}
                            </div>
                            <div>
                                <label htmlFor="np-category" className={npLabelClass}>Κατηγορία *</label>
                                <input id="np-category" list="np-categories" autoComplete="off" type="text" value={state.category} onChange={(e) => { setters.setCategory(e.target.value); setters.setIsCategoryManuallySet(true); }} className={npInputClass} placeholder="π.χ. Δαχτυλίδι" />
                                <datalist id="np-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
                                {!state.category && state.gender && state.usualCategories.length > 0 && (
                                    <div className="mt-2 flex flex-wrap gap-1.5">
                                        {state.usualCategories.map(c => <SuggestionChip key={c} onClick={() => { setters.setCategory(c); setters.setIsCategoryManuallySet(true); }}>{c}</SuggestionChip>)}
                                    </div>
                                )}
                                {getProductCategoryPath(state.category).length > 1 && <p className="mt-1.5 text-xs text-slate-500">{getProductCategoryBreadcrumb(state.category)}</p>}
                            </div>
                        </div>
                    </Panel>

                    {/* Technical */}
                    <Panel
                        title="Βάρος και κατασκευή"
                        bodyClassName="space-y-5"
                    >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <Toggle id="assemblyToggle" checked={state.isAssembly} onChange={setters.setIsAssembly} label="Χωρίς χύτευση" description="Συναρμολογείται από έτοιμα υλικά, βάρος 0" />
                            {state.productionType === ProductionType.InHouse && (
                                <Toggle id="stxToggle" checked={state.isSTX} onChange={(v) => { setters.setIsSTX(v); setters.setIsSTXManuallySet(true); }} label="Εξάρτημα (STX)" description="Χωρίς τιμή πώλησης" />
                            )}
                        </div>

                        {state.isSTX && (
                            <div className="animate-in fade-in">
                                <label className={npLabelClass}>Περιγραφή εξαρτήματος</label>
                                <input
                                    type="text"
                                    value={state.stxDescription}
                                    onChange={(e) => setters.setStxDescription(e.target.value)}
                                    className={npInputClass}
                                    placeholder="π.χ. Μοτίφ πεταλούδα, Κρίκος σύνδεσης..."
                                />
                                <div className="mt-2"><ComponentFamilyBadge product={{ is_component: true, description: state.stxDescription }} /></div>
                            </div>
                        )}

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <div>
                                <label htmlFor="np-weight" className={npLabelClass}>Βασικό βάρος {state.isAssembly ? '' : '*'}</label>
                                <WeightInput id="np-weight" value={state.weight} onChange={setters.setWeight} disabled={state.isAssembly} />
                                {!state.isAssembly && state.moldsWeight > 0 && state.moldsWeight !== state.weight && (
                                    <div className="mt-2">
                                        <SuggestionChip onClick={actions.calculateWeightFromMolds}>
                                            <Scale size={14} className="shrink-0" aria-hidden /> Από τα λάστιχα: {formatNumber(state.moldsWeight)}g
                                        </SuggestionChip>
                                    </div>
                                )}
                            </div>
                            <div>
                                <label htmlFor="np-weight-2" className={npLabelClass}>{state.secondaryWeightLabel.replace(' (g)', '')}</label>
                                <WeightInput id="np-weight-2" value={state.secondaryWeight} onChange={setters.setSecondaryWeight} />
                            </div>
                        </div>

                        <div className="border-t border-slate-100 pt-4">
                            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                                <div>
                                    <p className="text-sm font-semibold text-slate-800">Συνολικό βάρος</p>
                                    <p className="mt-0.5 text-xs text-slate-500">Γράφεται στα παραστατικά. Δεν αλλάζει το κόστος ή την παραγωγή.</p>
                                </div>
                                <p className="text-sm text-slate-500">
                                    {total === null
                                        ? 'Θα το υπολογίσουμε από τα βάρη'
                                        : <><strong className="text-base tabular-nums text-slate-900">{total.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}g</strong> {weightSource === 'manual' ? '· δικό σας' : '· αυτόματα'}</>}
                                </p>
                            </div>
                            {/* Nothing to warn about before there is anything to weigh. */}
                            {weightStarted && state.invoiceTotalWeightResult.missingItems.length > 0 && (
                                <div className="mt-3 flex gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                                    <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                                    <ul className="space-y-1">
                                        {state.invoiceTotalWeightResult.missingItems.map(item => <li key={item}>{item}</li>)}
                                    </ul>
                                </div>
                            )}
                            <Disclosure label="Το ζυγίσατε; Γράψτε το εσείς" className="mt-1" defaultOpen={state.invoiceTotalWeight !== null}>
                                <div className="flex flex-wrap items-center gap-2">
                                    <div className="w-40"><WeightInput id="np-total-weight" ariaLabel="Συνολικό βάρος" value={state.invoiceTotalWeight} onChange={value => setters.setInvoiceTotalWeight(value > 0 ? value : null)} /></div>
                                    {state.invoiceTotalWeight !== null && <Button icon={RotateCcw} onClick={() => setters.setInvoiceTotalWeight(null)}>Αυτόματα</Button>}
                                </div>
                            </Disclosure>
                        </div>
                    </Panel>

                    {/* Finishes */}
                    <Panel title="Σε ποια φινιρίσματα βγαίνει;" subtitle="Θα είναι ήδη επιλεγμένα στις παραλλαγές">
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(FINISH_CODES).map(([code, label]) => {
                                if (code === 'S' || code === 'E' || code === 'T' || code === 'O') return null; // Only available finishes
                                const isSelected = state.selectedFinishes.includes(code);
                                return (
                                    <button
                                        key={code || 'lustre'}
                                        type="button"
                                        aria-pressed={isSelected}
                                        onClick={() => actions.toggleFinish(code)}
                                        className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors max-sm:h-11 ${isSelected
                                            ? 'border-laurel-500 bg-laurel-50 text-slate-900'
                                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                                            }`}
                                    >
                                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${FINISH_DOT[code]}`} aria-hidden />
                                        {label}
                                        {code && <span className="font-mono text-xs text-slate-500">{code}</span>}
                                        {isSelected && <Check size={14} strokeWidth={3} className="text-laurel-700" aria-hidden />}
                                    </button>
                                );
                            })}
                        </div>
                        {suggestsFinishes && (
                            <div className="mt-3">
                                <SuggestionChip onClick={() => actions.chooseFinishes(state.usualFinishes)}>
                                    <Lightbulb size={14} className="shrink-0" aria-hidden /> Συνήθως: {state.usualFinishes.map(code => FINISH_CODES[code]).join(', ')}
                                </SuggestionChip>
                            </div>
                        )}
                        <p className="mt-3 text-xs text-slate-500">
                            {state.selectedFinishes.length === 0
                                ? 'Αν δεν διαλέξετε, το βασικό κόσμημα μένει λουστρέ.'
                                : <>Βασικό φινίρισμα: <strong className="text-slate-800">{PLATING_LABEL[state.plating] ?? 'Χωρίς επιμετάλλωση'}</strong></>}
                        </p>
                    </Panel>
                </div>
            </div>

            <div className="mt-8 space-y-8">
                {state.productionType === ProductionType.InHouse && <MoldsSection formState={formState} />}
                {!state.isSTX && <CollectionsSection formState={formState} />}
            </div>
        </div>
    );
};
