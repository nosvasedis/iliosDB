import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { Plus, Minus, X, CircleDashed, Scale } from 'lucide-react';
import { useNewProductState } from '../../hooks/useNewProductState';
import { Button, IconButton, SearchField, StatusPill } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { Disclosure, Panel, SuggestionChip, npInputClass, npMonoInputClass } from './wizardUi';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
}

export const MoldsSection: React.FC<Props> = ({ formState }) => {
    const { state, setters, actions } = formState;
    const suggestedCodes = new Set(state.suggestedMolds.map(m => m.code));

    // The whole list is long and rarely read: suggestions until a search, or until it is asked for.
    const [showAll, setShowAll] = useState(false);
    const allMolds = state.suggestedMolds.concat(state.otherMolds);
    const searching = state.moldSearch.trim().length > 0;
    const visibleMolds = searching || showAll ? allMolds : state.suggestedMolds.slice(0, 5);

    const quantity = (code: string, value: number) => (
        <span className="flex items-center rounded-lg border border-slate-200 bg-white">
            <button type="button" aria-label={`Λιγότερα ${code}`} onClick={() => actions.updateMoldQuantity(code, -1)} disabled={value <= 1} className="grid h-7 w-7 place-items-center text-slate-600 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-30"><Minus size={13} /></button>
            <span className="w-6 text-center text-sm font-semibold tabular-nums text-slate-900">{formatNumber(value)}</span>
            <button type="button" aria-label={`Περισσότερα ${code}`} onClick={() => actions.updateMoldQuantity(code, 1)} className="grid h-7 w-7 place-items-center text-slate-600 hover:text-slate-900"><Plus size={13} /></button>
        </span>
    );

    return (
        <Panel
            title="Λάστιχα"
            subtitle="Από ποια λάστιχα βγαίνει το κόσμημα"
            actions={state.selectedMolds.length > 0 ? <StatusPill tone="brand">{state.selectedMolds.length === 1 ? '1 επιλεγμένο' : `${formatNumber(state.selectedMolds.length)} επιλεγμένα`}</StatusPill> : undefined}
        >
            {state.selectedMolds.length > 0 && (
                <div className="mb-4 flex flex-wrap gap-2">
                    {state.selectedMolds.map(m => (
                        <div key={m.code} className="flex items-center gap-2 rounded-xl border border-laurel-500 bg-laurel-50 py-1 pl-3 pr-1">
                            <span className="font-mono text-sm font-semibold text-slate-900">{m.code}</span>
                            {quantity(m.code, m.quantity)}
                            <IconButton icon={X} size="sm" danger label={`Αφαίρεση ${m.code}`} onClick={() => actions.removeMold(m.code)} />
                        </div>
                    ))}
                </div>
            )}
            {!state.isAssembly && state.moldsWeight > 0 && state.moldsWeight !== state.weight && (
                <div className="mb-4">
                    <SuggestionChip onClick={actions.calculateWeightFromMolds}>
                        <Scale size={14} className="shrink-0" aria-hidden /> Βάλτε το βάρος τους στο κόσμημα: {formatNumber(state.moldsWeight)}g
                    </SuggestionChip>
                </div>
            )}
            <SearchField label="Αναζήτηση λάστιχου" placeholder="Αναζήτηση λάστιχου…" value={state.moldSearch} onChange={setters.setMoldSearch} />
            <div className="custom-scrollbar mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto">
                {visibleMolds.map(m => {
                    const selected = state.selectedMolds.find(sm => sm.code === m.code);
                    return (
                        <div key={m.code} className={`flex min-h-11 items-center gap-2 px-2 transition-colors ${selected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                            <button type="button" onClick={() => actions.addMold(m.code)} className="flex min-w-0 flex-1 items-center gap-2.5 py-2 text-left text-sm">
                                <span className="font-mono font-semibold text-slate-900">{m.code}</span>
                                {suggestedCodes.has(m.code) && <span className="shrink-0 text-xs font-semibold text-laurel-700">Πρόταση</span>}
                                <span className="truncate text-slate-500">{m.description}</span>
                            </button>
                            {selected ? (
                                <>
                                    {quantity(m.code, selected.quantity)}
                                    <IconButton icon={X} size="sm" danger label={`Αφαίρεση ${m.code}`} onClick={() => actions.removeMold(m.code)} />
                                </>
                            ) : (
                                <IconButton icon={Plus} size="sm" label={`Προσθήκη ${m.code}`} onClick={() => actions.addMold(m.code)} />
                            )}
                        </div>
                    );
                })}
                {searching && visibleMolds.length === 0 && <EmptyState icon={CircleDashed} title="Δεν βρέθηκαν λάστιχα" variant="plain" size="compact" />}
            </div>
            {!searching && allMolds.length > visibleMolds.length && (
                <Button variant="quiet" size="sm" className="-ml-2 mt-1 max-sm:h-11" onClick={() => setShowAll(true)}>Δείτε όλα τα λάστιχα <span className="font-normal tabular-nums text-slate-500">{formatNumber(allMolds.length)}</span></Button>
            )}

            <Disclosure label="Νέο λάστιχο" className="mt-1">
                <form
                    className="grid grid-cols-1 gap-2 sm:grid-cols-[9rem_minmax(0,1fr)_minmax(0,1fr)_auto]"
                    onSubmit={e => { e.preventDefault(); actions.handleQuickCreateMold(); }}
                >
                    <input type="text" aria-label="Κωδικός νέου λάστιχου" placeholder="Κωδικός *" value={state.newMoldCode} onChange={e => setters.setNewMoldCode(e.target.value.toUpperCase())} className={npMonoInputClass} />
                    <input type="text" aria-label="Τοποθεσία νέου λάστιχου" placeholder="Πού φυλάσσεται" value={state.newMoldLoc} onChange={e => setters.setNewMoldLoc(e.target.value)} className={npInputClass} />
                    <input type="text" aria-label="Περιγραφή νέου λάστιχου" placeholder="Περιγραφή" value={state.newMoldDesc} onChange={e => setters.setNewMoldDesc(e.target.value)} className={npInputClass} />
                    <Button type="submit" disabled={state.isCreatingMold}>
                        {state.isCreatingMold ? <Spinner size={16} aria-hidden /> : <Plus size={16} aria-hidden />} Δημιουργία
                    </Button>
                </form>
            </Disclosure>
        </Panel>
    );
};
