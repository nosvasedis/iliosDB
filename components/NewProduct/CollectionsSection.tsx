import React, { useState } from 'react';
import { Check, FolderKanban, Plus } from 'lucide-react';
import { useNewProductState } from '../../hooks/useNewProductState';
import { useCollections } from '../../hooks/api/useCollections';
import { formatNumber } from '../../utils/numberFormat';
import { normalizeStoneName } from '../../features/resources/stoneFamilies';
import Spinner from '../ui/Spinner';
import { Button, SearchField, StatusPill } from '../ui/kit';
import { Disclosure, Panel, npInputClass } from './wizardUi';

interface Props {
    formState: ReturnType<typeof useNewProductState>;
}

/** Puts the new piece in one or more collections right away. */
export const CollectionsSection: React.FC<Props> = ({ formState }) => {
    const { state, setters, actions } = formState;
    const { data: collections = [], isLoading } = useCollections();
    const [search, setSearch] = useState('');

    const term = normalizeStoneName(search);
    const visible = collections.filter((c) => !term || state.collectionIds.includes(c.id) || normalizeStoneName(c.name).includes(term));

    return (
        <Panel
            title="Συλλογές"
            subtitle="Προαιρετικό. Ένα κόσμημα μπορεί να ανήκει σε περισσότερες από μία."
            actions={state.collectionIds.length > 0 ? <StatusPill tone="brand">{state.collectionIds.length === 1 ? '1 συλλογή' : `${formatNumber(state.collectionIds.length)} συλλογές`}</StatusPill> : undefined}
        >
            {collections.length > 12 && (
                <SearchField label="Αναζήτηση συλλογής" placeholder="Αναζήτηση συλλογής…" value={search} onChange={setSearch} className="mb-3 max-w-sm" />
            )}
            <div role="group" aria-label="Συλλογές" className="flex flex-wrap gap-2">
                {visible.map((collection) => {
                    const selected = state.collectionIds.includes(collection.id);
                    return (
                        <button
                            key={collection.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => actions.toggleCollection(collection.id)}
                            className={`inline-flex h-10 items-center gap-2 rounded-xl border px-3.5 text-sm font-semibold transition-colors max-sm:h-11 ${selected ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'}`}
                        >
                            {selected ? <Check size={14} strokeWidth={3} className="text-laurel-700" aria-hidden /> : <FolderKanban size={15} className="text-slate-400" aria-hidden />}
                            {collection.name}
                        </button>
                    );
                })}
                {!isLoading && visible.length === 0 && (
                    <p className="text-sm text-slate-500">{collections.length === 0 ? 'Δεν έχετε φτιάξει ακόμη συλλογή.' : 'Δεν βρήκαμε τέτοια συλλογή.'}</p>
                )}
            </div>
            <Disclosure label="Νέα συλλογή" className="mt-3">
                <form
                    className="flex max-w-md gap-2"
                    onSubmit={(e) => { e.preventDefault(); actions.handleQuickCreateCollection(); }}
                >
                    <input type="text" aria-label="Όνομα νέας συλλογής" placeholder="Όνομα συλλογής" value={state.newCollectionName} onChange={(e) => setters.setNewCollectionName(e.target.value)} className={npInputClass} />
                    <Button type="submit" disabled={state.isCreatingCollection || !state.newCollectionName.trim()} className="shrink-0">
                        {state.isCreatingCollection ? <Spinner size={16} aria-hidden /> : <Plus size={16} aria-hidden />} Δημιουργία
                    </Button>
                </form>
            </Disclosure>
        </Panel>
    );
};
