import Spinner from '../ui/Spinner';
import { formatDecimal } from '../../utils/numberFormat';
import React, { useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Check, MapPin, Minus, Plus, Search, Trash2, X } from 'lucide-react';
import { Mold, Product } from '../../types';
import { getAvailableMolds } from '../../features/products';
import { createMoldEntry } from '../../features/products/repository';
import { TABLE_HEAD } from '../ui/kit';
import { DetailsButton, DetailsIconButton, DetailsSection, detailsInputClass } from './detailsUi';

export interface MoldDraft {
    open: boolean;
    search: string;
    code: string;
    location: string;
    description: string;
}

export const EMPTY_MOLD_DRAFT: MoldDraft = { open: false, search: '', code: 'L', location: '', description: '' };

const draftInputClass = detailsInputClass;

export default function MoldsSection({
    product,
    setProduct,
    allMolds,
    draft,
    setDraft,
    isCreating,
    setIsCreating,
    showToast,
}: {
    product: Product;
    setProduct: React.Dispatch<React.SetStateAction<Product>>;
    allMolds: Mold[];
    draft: MoldDraft;
    setDraft: React.Dispatch<React.SetStateAction<MoldDraft>>;
    isCreating: boolean;
    setIsCreating: (value: boolean) => void;
    showToast: (message: string, type: 'success' | 'error' | 'info') => void;
}) {
    const queryClient = useQueryClient();
    const moldsByCode = useMemo(() => new Map(allMolds.map(m => [m.code, m])), [allMolds]);
    const availableMolds = useMemo(
        () => getAvailableMolds(allMolds, product.molds, draft.search),
        [allMolds, product.molds, draft.search],
    );
    const totalMoldWeight = product.molds.reduce((sum, pm) => sum + (moldsByCode.get(pm.code)?.weight_g || 0) * pm.quantity, 0);

    const addMold = (code: string) => {
        setProduct(prev => prev.molds.some(m => m.code === code) ? prev : { ...prev, molds: [...prev.molds, { code, quantity: 1 }] });
    };
    const setQuantity = (code: string, quantity: number) => {
        setProduct(prev => ({ ...prev, molds: prev.molds.map(m => m.code === code ? { ...m, quantity: Math.max(1, quantity) } : m) }));
    };
    const removeMold = (code: string) => {
        setProduct(prev => ({ ...prev, molds: prev.molds.filter(m => m.code !== code) }));
    };

    const handleQuickCreate = async () => {
        const code = draft.code.trim().toUpperCase();
        if (!code || code === 'L') {
            showToast('Ο Κωδικός είναι υποχρεωτικός.', 'error');
            return;
        }
        setIsCreating(true);
        try {
            await createMoldEntry({ code, location: draft.location.trim(), description: draft.description.trim(), weight_g: 0 });
            await queryClient.invalidateQueries({ queryKey: ['molds'] });
            addMold(code);
            setDraft(EMPTY_MOLD_DRAFT);
            showToast(`Το λάστιχο ${code} επιλέχθηκε!`, 'success');
        } catch {
            showToast('Σφάλμα δημιουργίας. Πιθανώς ο κωδικός υπάρχει ήδη.', 'error');
        } finally {
            setIsCreating(false);
        }
    };

    return (
        <DetailsSection
                        icon={MapPin}
            title="Λάστιχα"
            subtitle={product.molds.length > 0 ? `Σύνολο βάρους λάστιχων: ${formatDecimal(totalMoldWeight, 2)} g` : undefined}
            actions={(
                <DetailsButton icon={draft.open ? X : Plus} pressed={draft.open} onClick={() => setDraft(prev => ({ ...prev, open: !prev.open }))}>
                    {draft.open ? 'Κλείσιμο' : 'Προσθήκη λάστιχου'}
                </DetailsButton>
            )}
        >
            {product.molds.length > 0 ? (
                <div className="overflow-hidden rounded-xl border border-slate-200">
                    <table className="w-full text-sm">
                        <thead className={TABLE_HEAD}>
                            <tr>
                                <th className="px-3 py-2 text-left">Κωδικός</th>
                                <th className="px-3 py-2 text-left">Περιγραφή</th>
                                <th className="hidden px-3 py-2 text-left md:table-cell">Θέση</th>
                                <th className="px-3 py-2 text-right">Βάρος</th>
                                <th className="px-3 py-2 text-center">Ποσότητα</th>
                                <th className="w-10 px-2 py-2" />
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                            {product.molds.map(m => {
                                const details = moldsByCode.get(m.code);
                                return (
                                    <tr key={m.code} className="group hover:bg-slate-50">
                                        <td className="px-3 py-2 font-mono font-semibold text-slate-900">{m.code}</td>
                                        <td className="max-w-[16rem] px-3 py-2 text-xs text-slate-600">
                                            <span className="line-clamp-2 whitespace-pre-wrap wrap-break-word">{details?.description?.trim() || <span className="text-slate-400">—</span>}</span>
                                        </td>
                                        <td className="hidden px-3 py-2 text-xs text-slate-500 md:table-cell">{details?.location || '—'}</td>
                                        <td className="px-3 py-2 whitespace-nowrap text-right text-sm tabular-nums text-slate-700">{details?.weight_g ? `${formatDecimal(details.weight_g, 2)} g` : '—'}</td>
                                        <td className="px-3 py-2">
                                            <div className="mx-auto flex w-fit items-center rounded-lg border border-slate-200 bg-white">
                                                <button type="button" onClick={() => setQuantity(m.code, m.quantity - 1)} disabled={m.quantity <= 1} className="flex h-8 w-8 items-center justify-center rounded-l-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30" aria-label="Μείωση">
                                                    <Minus size={12} />
                                                </button>
                                                <input
                                                    type="number"
                                                    min="1"
                                                    value={m.quantity}
                                                    onChange={(e) => setQuantity(m.code, parseInt(e.target.value) || 1)}
                                                    className="w-9 bg-transparent text-center text-xs font-semibold text-slate-800 outline-hidden"
                                                />
                                                <button type="button" onClick={() => setQuantity(m.code, m.quantity + 1)} className="flex h-8 w-8 items-center justify-center rounded-r-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-800" aria-label="Αύξηση">
                                                    <Plus size={12} />
                                                </button>
                                            </div>
                                        </td>
                                        <td className="px-2 py-2 text-right">
                                            <DetailsIconButton icon={Trash2} label={`Αφαίρεση ${m.code}`} variant="danger" onClick={() => removeMold(m.code)} />
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            ) : (
                <div className="rounded-xl border border-dashed border-slate-300 py-6 text-center text-sm text-slate-500">Δεν έχουν οριστεί λάστιχα.</div>
            )}

            {draft.open && (
                <div className="mt-3 grid gap-4 rounded-xl bg-slate-50 p-4 animate-in fade-in lg:grid-cols-2">
                    <div className="space-y-2">
                        <div className="text-sm font-semibold text-slate-900">Υπάρχον λάστιχο</div>
                        <div className="relative">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={14} />
                            <input
                                type="text"
                                placeholder="Αναζήτηση λάστιχου..."
                                value={draft.search}
                                onChange={e => setDraft(prev => ({ ...prev, search: e.target.value }))}
                                className={`${draftInputClass} pl-9`}
                                autoFocus
                            />
                        </div>
                        <div className="max-h-44 space-y-0.5 overflow-y-auto rounded-lg border border-slate-200 bg-white p-1">
                            {availableMolds.map(m => (
                                <button key={m.code} type="button" onClick={() => addMold(m.code)} className="group flex w-full items-center justify-between gap-3 rounded-lg p-2 text-left text-sm transition-colors hover:bg-slate-100">
                                    <span className="font-mono font-semibold text-slate-700">{m.code}</span>
                                    <span className="truncate text-xs text-slate-500">{m.description}</span>
                                </button>
                            ))}
                            {availableMolds.length === 0 && <div className="p-3 text-center text-xs text-slate-500">Δεν βρέθηκαν διαθέσιμα λάστιχα.</div>}
                        </div>
                    </div>

                    <div className="space-y-2">
                        <div className="text-sm font-semibold text-slate-900">
                            Νέο λάστιχο
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                            <input
                                type="text"
                                placeholder="Κωδικός *"
                                value={draft.code}
                                onChange={(e) => setDraft(prev => ({ ...prev, code: e.target.value.toUpperCase() }))}
                                className={`${draftInputClass} font-mono font-semibold uppercase`}
                            />
                            <input
                                type="text"
                                placeholder="Τοποθεσία"
                                value={draft.location}
                                onChange={(e) => setDraft(prev => ({ ...prev, location: e.target.value }))}
                                className={draftInputClass}
                            />
                        </div>
                        <input
                            type="text"
                            placeholder="Περιγραφή"
                            value={draft.description}
                            onChange={(e) => setDraft(prev => ({ ...prev, description: e.target.value }))}
                            className={draftInputClass}
                        />
                        <DetailsButton
                            variant="primary"
                            size="md"
                            icon={isCreating ? Spinner : Check}
                            onClick={handleQuickCreate}
                            disabled={isCreating}
                            className={`w-full`}
                        >
                            Δημιουργία & επιλογή
                        </DetailsButton>
                    </div>
                </div>
            )}
        </DetailsSection>
    );
}
