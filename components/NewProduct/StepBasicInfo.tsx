import { ComponentFamilyBadge } from '../catalog/ProductClassificationFilters';
import { getProductCategoryBreadcrumb, getProductCategoryPath } from '../../utils/productCategories';
import React from 'react';
import { Hammer, Globe, ImageIcon, Lightbulb, Scale, AlertTriangle, RotateCcw, Upload, Check } from 'lucide-react';
import { ProductionType, Gender, PlatingType } from '../../types';
import { useNewProductState } from '../../hooks/useNewProductState';
import { MoldsSection } from './MoldsSection';
import { FINISH_CODES } from '../../constants';
import { ACCEPTED_IMAGE_INPUT_TYPES } from '../../utils/imageHelpers';
import { SegmentedControl, StatusPill } from '../ui/kit';
import { Panel, StepHeader, Toggle, npInputClass, npLabelClass } from './wizardUi';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    suppliers?: any[];
}

const FINISH_DOT: Record<string, string> = {
    X: 'bg-amber-500',
    H: 'bg-cyan-500',
    D: 'bg-orange-500',
    P: 'bg-stone-600',
    '': 'bg-slate-400',
};

const GENDER_OPTIONS = [
    { value: Gender.Women, label: 'Γυναικεία' },
    { value: Gender.Men, label: 'Ανδρικά' },
    { value: Gender.Unisex, label: 'Unisex' },
];

export const StepBasicInfo: React.FC<Props> = ({ formState, suppliers }) => {
    const { state, setters, actions } = formState;
    const weightSource = state.invoiceTotalWeightResult.source;

    return (
        <div className="animate-in fade-in duration-200">
            <StepHeader
                title="Βασικά στοιχεία"
                subtitle="Ταυτότητα, βάρη και διαθέσιμα φινιρίσματα."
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
                    <div className="group relative aspect-square w-full cursor-pointer overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300">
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
                                <span className="text-sm font-semibold">Μεταφόρτωση φωτογραφίας</span>
                                <span className="text-xs text-slate-500">Κλικ ή σύρετε εδώ</span>
                            </div>
                        )}
                        <input type="file" aria-label="Μεταφόρτωση φωτογραφίας" accept={ACCEPTED_IMAGE_INPUT_TYPES} onChange={actions.handleImageSelect} className="absolute inset-0 z-10 cursor-pointer opacity-0" />
                    </div>
                </div>

                <div className="space-y-8">
                    {/* Identity */}
                    <Panel title="Ταυτότητα προϊόντος" bodyClassName="space-y-5">
                        <div>
                            <label className={npLabelClass}>SKU *</label>
                            <input
                                type="text"
                                value={state.sku}
                                onChange={(e) => setters.setSku(e.target.value.toUpperCase())}
                                placeholder="π.χ. DA752"
                                className="w-full rounded-xl border border-slate-200 bg-white px-4 py-2.5 font-mono text-2xl font-semibold uppercase text-slate-900 outline-hidden transition-colors placeholder:text-slate-300 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                            />
                            {state.detectedSuffix && (
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-sm text-slate-600">
                                    <Lightbulb size={15} className="shrink-0 text-laurel-600" aria-hidden /> Ανιχνεύθηκε ρίζα <strong className="font-mono">{state.detectedMasterSku}{state.bridge}</strong> με φινίρισμα <strong>{state.platingMasterLabel}</strong>.
                                </div>
                            )}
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
                                <label className={npLabelClass}>Φύλο *</label>
                                <div className="grid h-10 grid-cols-3 gap-0.5 rounded-xl bg-slate-200/60 p-1">
                                    {GENDER_OPTIONS.map((g) => (
                                        <button
                                            key={g.value}
                                            type="button"
                                            onClick={() => { setters.setGender(g.value); setters.setIsGenderManuallySet(true); }}
                                            aria-pressed={state.gender === g.value}
                                            className={`rounded-lg text-sm font-semibold transition-colors ${state.gender === g.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                                        >
                                            {g.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div>
                                <label className={npLabelClass}>Κατηγορία *</label>
                                <input type="text" value={state.category} onChange={(e) => { setters.setCategory(e.target.value); setters.setIsCategoryManuallySet(true); }} className={npInputClass} placeholder="π.χ. Δαχτυλίδι" />
                                {getProductCategoryPath(state.category).length > 1 && <p className="mt-1.5 text-xs text-slate-500">{getProductCategoryBreadcrumb(state.category)}</p>}
                            </div>
                        </div>
                    </Panel>

                    {/* Technical */}
                    <Panel
                        title="Τεχνικά χαρακτηριστικά"
                        bodyClassName="space-y-5"
                    >
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <Toggle id="assemblyToggle" checked={state.isAssembly} onChange={setters.setIsAssembly} label="Χωρίς χύτευση" description="Συναρμολόγηση από υλικά — βάρος 0" />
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
                                <label className={`${npLabelClass} flex items-center justify-between`}>
                                    <span>Βασικό βάρος (g) {state.isAssembly ? '· 0' : '*'}</span>
                                    {state.productionType === ProductionType.InHouse && state.selectedMolds.length > 0 && !state.isAssembly && (
                                        <button
                                            onClick={actions.calculateWeightFromMolds}
                                            className="flex items-center gap-1 rounded-md px-1.5 text-xs text-laurel-700 transition-colors hover:bg-laurel-50"
                                            title="Υπολογισμός από Λάστιχα"
                                            type="button"
                                        >
                                            <Scale size={12} aria-hidden /> Από λάστιχα
                                        </button>
                                    )}
                                </label>
                                <div className="relative">
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={state.weight}
                                        onChange={e => setters.setWeight(parseFloat(e.target.value) || 0)}
                                        disabled={state.isAssembly}
                                        className={`${npInputClass} pr-8 font-semibold tabular-nums`}
                                    />
                                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">g</span>
                                </div>
                            </div>
                            <div>
                                <label className={npLabelClass}>{state.secondaryWeightLabel}</label>
                                <div className="relative">
                                    <input type="number" step="0.01" value={state.secondaryWeight} onChange={e => setters.setSecondaryWeight(parseFloat(e.target.value) || 0)} className={`${npInputClass} pr-8 font-semibold tabular-nums`} />
                                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">g</span>
                                </div>
                            </div>
                        </div>

                        <div className={weightSource === 'missing' ? 'rounded-xl border border-amber-200 bg-amber-50 p-4' : 'border-t border-slate-100 pt-5'}>
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <label className="block text-sm font-semibold text-slate-800">Συνολικό βάρος (g)</label>
                                    <p className="mt-0.5 text-xs text-slate-500">Για παραστατικά — δεν επηρεάζει κόστος, ασήμι ή παραγωγή.</p>
                                </div>
                                <StatusPill tone={weightSource === 'missing' ? 'warning' : 'neutral'}>
                                    {weightSource === 'manual' ? 'Χειροκίνητο' : weightSource === 'automatic' ? 'Αυτόματο' : 'Ελλιπές'}
                                </StatusPill>
                            </div>
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                                <input
                                    type="number"
                                    min="0.01"
                                    step="0.01"
                                    value={state.invoiceTotalWeight ?? ''}
                                    onChange={e => setters.setInvoiceTotalWeight(e.target.value === '' ? null : Number(e.target.value))}
                                    className={`${npInputClass} max-w-48 font-semibold tabular-nums`}
                                    placeholder={state.invoiceTotalWeightResult.value === null ? 'Χειροκίνητη τιμή' : state.invoiceTotalWeightResult.value.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                />
                                {state.invoiceTotalWeight !== null && (
                                    <button type="button" onClick={() => setters.setInvoiceTotalWeight(null)} className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                                        <RotateCcw size={13} /> Αυτόματο
                                    </button>
                                )}
                                {state.invoiceTotalWeightResult.value !== null && (
                                    <span className="text-sm font-semibold tabular-nums text-slate-700">= {state.invoiceTotalWeightResult.value.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}gr</span>
                                )}
                            </div>
                            {state.invoiceTotalWeightResult.missingItems.length > 0 && (
                                <div className="mt-3 flex gap-2 text-sm text-amber-900">
                                    <AlertTriangle size={15} className="mt-0.5 shrink-0" />
                                    <ul className="list-disc space-y-1 pl-4">
                                        {state.invoiceTotalWeightResult.missingItems.map(item => <li key={item}>{item}</li>)}
                                    </ul>
                                </div>
                            )}
                        </div>
                    </Panel>

                    {/* Finishes */}
                    <Panel title="Διαθέσιμα φινιρίσματα" subtitle="Προεπιλογή για το βήμα των παραλλαγών">
                        <div className="flex flex-wrap gap-2">
                            {Object.entries(FINISH_CODES).map(([code, label]) => {
                                if (code === 'S' || code === 'E' || code === 'T' || code === 'O') return null; // Only available finishes
                                const isSelected = state.selectedFinishes.includes(code);
                                return (
                                    <button
                                        key={code || 'lustre'}
                                        type="button"
                                        aria-pressed={isSelected}
                                        onClick={() => {
                                            actions.toggleFinish(code);
                                            if (state.selectedFinishes.length === 0 || (state.plating === code as any && !state.selectedFinishes.includes(code))) {
                                                setters.setPlating(code as PlatingType);
                                            }
                                        }}
                                        className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors ${isSelected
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
                        <p className="mt-3 text-xs text-slate-500">
                            Το <strong className="text-slate-800">{state.platingMasterLabel}</strong> θα οριστεί ως Master.
                        </p>
                    </Panel>
                </div>
            </div>

            {state.productionType === ProductionType.InHouse && <MoldsSection formState={formState} />}
        </div>
    );
};
