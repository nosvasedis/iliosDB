import { protectOperation } from '../../lib/appUpdates';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, supabase } from '../../lib/supabase';
import { Activity, Box, Gem, Layers, MapPin, Palette, Plus, Puzzle, Scroll, SearchX, Trash2 } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { Material, MaterialType, Mold, Product } from '../../types';
import { filterMoldsByCategory, isLstxMold, MoldCategoryTab } from '../../utils/moldCategories';
import { useUI } from '../UIProvider';
import MobileScreenHeader from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import { FIELD_INPUT } from '../customers/customerUi';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { Button, Field, FilterChip, IconButton, SearchField, SegmentedControl } from '../ui/kit';
import { ResourceUsageProvider, ResourceUsageStrip } from '../resources/ResourceUsage';
import { getStoneFamily, stoneFamilyLabel, materialResourceTab, isStoneResource, type StoneFamily } from '../../features/resources/stoneFamilies';
import { StoneFamilyBadge, StoneFamilyFilters, StoneFamilyHint } from '../resources/StoneFamily';

const MAT_TYPE_LABELS: Record<string, string> = {
    [MaterialType.Stone]: 'Πέτρα',
    [MaterialType.Cord]: 'Κορδόνι',
    [MaterialType.Component]: 'Εξάρτημα',
    [MaterialType.Enamel]: 'Σμάλτο',
    [MaterialType.Leather]: 'Δέρμα'
};

const TABS = [
    { id: MaterialType.Stone, label: 'Πέτρες', icon: Gem },
    { id: MaterialType.Component, label: 'Εξαρτήματα', icon: Puzzle },
    { id: MaterialType.Cord, label: 'Κορδόνια', icon: Activity },
    { id: MaterialType.Leather, label: 'Δέρματα', icon: Scroll },
    { id: MaterialType.Enamel, label: 'Σμάλτα', icon: Palette },
];

export default function MobileResources({ products, onOpenProduct }: {
    products?: Product[];
    onOpenProduct?: (product: Product, variantSuffix?: string) => void;
}) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const [viewMode, setViewMode] = useState<'materials' | 'molds'>('materials');
    const [moldTab, setMoldTab] = useState<MoldCategoryTab>('standard');
    
    // Material State
    const [activeTab, setActiveTab] = useState<MaterialType>(MaterialType.Stone);
    const [stoneSubFilter, setStoneSubFilter] = useState<'standard' | 'strand'>('standard');
    const [stoneFamily, setStoneFamily] = useState<StoneFamily | 'all'>('all');
    const [search, setSearch] = useState('');
    
    // Edit/Create State
    const [editingMaterial, setEditingMaterial] = useState<Material | null>(null);
    const [editingMold, setEditingMold] = useState<Mold | null>(null);
    const [moldOriginalCode, setMoldOriginalCode] = useState<string | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    /** The record as the form opened, to notice unsaved changes. */
    const [formStart, setFormStart] = useState('');
    const [isSaving, setIsSaving] = useState(false);
    useRestartDraft('Στοιχεία υλικού', editingMaterial, { enabled: !!editingMaterial, identity: editingMaterial?.id });
    useRestartDraft('Στοιχεία λάστιχου', editingMold, { enabled: !!editingMold, identity: editingMold?.code });


    const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
    const { data: molds } = useQuery({ queryKey: ['molds'], queryFn: api.getMolds });
    const { data: suppliers } = useQuery({ queryKey: ['suppliers'], queryFn: api.getSuppliers });

    const filteredMaterials = useMemo(() => {
        if (!materials) return [];
        return materials.filter(m => {
            if (materialResourceTab(m) !== activeTab) return false;
            if (activeTab === MaterialType.Stone) {
                const isStrand = m.stones_per_strand !== null && m.stones_per_strand !== undefined;
                if (stoneSubFilter === 'strand' && !isStrand) return false;
                if (stoneSubFilter === 'standard' && isStrand) return false;
                if (stoneSubFilter === 'standard' && stoneFamily !== 'all' && getStoneFamily(m) !== stoneFamily) return false;
            }
            if (search && !`${m.name} ${stoneFamilyLabel(getStoneFamily(m))}`.toLowerCase().includes(search.toLowerCase())) return false;
            return true;
        }).sort((a,b) => a.name.localeCompare(b.name));
    }, [materials, activeTab, stoneSubFilter, stoneFamily, search]);

    const categoryMolds = useMemo(() => {
        if (!molds) return [];
        return filterMoldsByCategory(molds, moldTab);
    }, [molds, moldTab]);

    const filteredMolds = useMemo(() => {
        return categoryMolds.filter(m =>
            m.code.toLowerCase().includes(search.toLowerCase()) ||
            m.description.toLowerCase().includes(search.toLowerCase())
        );
    }, [categoryMolds, search]);

    const defaultMoldCode = moldTab === 'lstx' ? 'LSTX' : 'L';

    const handleEditMaterial = (m: Material) => {
        setEditingMaterial({ ...m });
        setFormStart(JSON.stringify(m));
        setIsCreating(false);
    };

    const handleNewMaterial = () => {
        const isStrand = activeTab === MaterialType.Stone && stoneSubFilter === 'strand';
        const blank = {
            id: '',
            name: '',
            type: activeTab,
            cost_per_unit: 0,
            unit: 'Τεμ',
            stock_qty: 0,
            stones_per_strand: isStrand ? 1 : undefined, // Initialize if strand
            description: ''
        } as Material;
        setEditingMaterial(blank);
        setFormStart(JSON.stringify(blank));
        setIsCreating(true);
    };

    const handleSaveMaterial = async () => {
        if (!editingMaterial || !editingMaterial.name) return;
        if (Number.isNaN(editingMaterial.cost_per_unit)) {
            showToast('Συμπληρώστε το κόστος του υλικού.', 'error');
            return;
        }
        // Null or missing stock is an existing, valid state; only a cleared field is refused.
        if (Number.isNaN(editingMaterial.stock_qty)) {
            showToast('Συμπληρώστε το απόθεμα του υλικού.', 'error');
            return;
        }
        try {
            await api.saveMaterial(editingMaterial);
            setActiveTab(materialResourceTab(editingMaterial));
            queryClient.invalidateQueries({ queryKey: ['materials'] });
            if (isStoneResource(editingMaterial)) {
                const family = getStoneFamily(editingMaterial);
                setStoneSubFilter(family === 'strand' ? 'strand' : 'standard');
                if (stoneFamily !== 'all' && family !== 'strand') setStoneFamily(family || 'all');
            }
            setEditingMaterial(null);
            showToast("Αποθηκεύτηκε.", "success");
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        }
    };

    const handleDeleteMaterial = async () => {
        if (!editingMaterial || !editingMaterial.id) return;
        if (await confirm({ title: 'Διαγραφή', message: 'Είστε σίγουροι;', isDestructive: true })) {
            try {
                const { error } = await protectOperation(async () => await supabase.from('materials').delete().eq('id', editingMaterial.id));

                if (error) throw error;
                queryClient.invalidateQueries({ queryKey: ['materials'] });
                setEditingMaterial(null);
                showToast("Διαγράφηκε.", "success");
            } catch (e) { showToast("Σφάλμα.", "error"); }
        }
    };
    
    const openNewMold = () => {
        const blank = { code: defaultMoldCode, location: '', description: '' };
        setEditingMold(blank);
        setFormStart(JSON.stringify(blank));
        setMoldOriginalCode(null);
        setIsCreating(true);
    };

    const openEditMold = (mold: Mold) => {
        setEditingMold(mold);
        setFormStart(JSON.stringify(mold));
        setMoldOriginalCode(mold.code);
        setIsCreating(false);
    };

    // Mold Handlers
    const handleSaveMold = async () => {
        if (!editingMold) return;
        const code = editingMold.code.trim().toUpperCase();
        if (!code || code === defaultMoldCode) return;
        if (moldTab === 'lstx' && !isLstxMold(code)) {
            showToast('Τα LSTX λάστιχα πρέπει να ξεκινούν με LSTX.', 'error');
            return;
        }
        if (moldTab === 'standard' && isLstxMold(code)) {
            showToast('Για LSTX λάστιχα χρησιμοποιήστε την καρτέλα LSTX.', 'error');
            return;
        }
        const originalCode = moldOriginalCode;
        const renamed = !isCreating && !!originalCode && originalCode !== code;
        if (renamed && (molds || []).some(m => m.code.trim().toUpperCase() === code)) {
            showToast(`Ο κωδικός ${code} υπάρχει ήδη.`, 'error');
            return;
        }
        const payload = { ...editingMold, code };
        try {
            const { error } = await protectOperation(async () => isCreating
                ? await supabase.from('molds').insert(payload)
                : await supabase.from('molds').update(payload).eq('code', originalCode || code));
            if (error) throw error;
            queryClient.invalidateQueries({ queryKey: ['molds'] });
            if (renamed) queryClient.invalidateQueries({ queryKey: ['products'] });
            setEditingMold(null);
            setMoldOriginalCode(null);
            showToast("Αποθηκεύτηκε.", "success");
        } catch (e) { showToast("Σφάλμα.", "error"); }
    };
    
    const handleDeleteMold = async () => {
         if (!editingMold || !editingMold.code) return;
         if (await confirm({ title: 'Διαγραφή', message: 'Είστε σίγουροι;', isDestructive: true })) {
            try {
                const { error } = await protectOperation(async () => await supabase.from('molds').delete().eq('code', moldOriginalCode || editingMold.code));

                if (error) throw error;
                queryClient.invalidateQueries({ queryKey: ['molds'] });
                setEditingMold(null);
                setMoldOriginalCode(null);
                showToast("Διαγράφηκε.", "success");
            } catch (e) { showToast("Σφάλμα.", "error"); }
         }
    };

    const closeForm = async () => {
        if (JSON.stringify(editingMaterial || editingMold) !== formStart && !await confirm({
            title: 'Κλείσιμο χωρίς αποθήκευση',
            message: 'Οι αλλαγές που κάνατε θα χαθούν.',
            confirmText: 'Κλείσιμο',
            isDestructive: true,
        })) return;
        setEditingMaterial(null);
        setEditingMold(null);
        setMoldOriginalCode(null);
    };

    const run = async (action: () => Promise<void>) => {
        if (isSaving) return;
        setIsSaving(true);
        try { await action(); } finally { setIsSaving(false); }
    };

    const formFooter = (onSave: () => Promise<void>, onDelete: () => Promise<void>, canSave: boolean) => (
        <>
            {!isCreating && <IconButton danger size="lg" icon={Trash2} label="Διαγραφή" disabled={isSaving} onClick={() => run(onDelete)} />}
            <Button variant="primary" size="lg" className="flex-1" disabled={isSaving || !canSave} onClick={() => run(onSave)}>{isSaving ? 'Αποθήκευση…' : 'Αποθήκευση'}</Button>
        </>
    );

    const isLoading = viewMode === 'materials' ? !materials : !molds;
    const isEmpty = viewMode === 'materials' ? filteredMaterials.length === 0 : filteredMolds.length === 0;

    return (
        <ResourceUsageProvider products={products} scopeKey={`${viewMode}:${activeTab}:${stoneSubFilter}:${moldTab}:${search}:${Boolean(editingMaterial)}:${Boolean(editingMold)}`}
            onOpenProduct={viewMode === 'materials' ? onOpenProduct : undefined}>
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <MobileScreenHeader
                icon={Layers}
                title="Υλικά & λάστιχα"
                right={
                    <Button variant="primary" icon={Plus} className="h-11" aria-label={viewMode === 'materials' ? 'Νέο Υλικό' : 'Νέο Λάστιχο'} onClick={() => viewMode === 'materials' ? handleNewMaterial() : openNewMold()}>
                        Νέο
                    </Button>
                }
            />

            <div className="shrink-0 space-y-3 border-b border-slate-200 bg-white px-4 py-3">
                <SegmentedControl<'materials' | 'molds'>
                    label="Υλικά ή λάστιχα"
                    className="flex w-full [&>button]:h-9! [&>button]:flex-1"
                    value={viewMode}
                    options={[{ value: 'materials', label: 'Υλικά', icon: Gem }, { value: 'molds', label: 'Λάστιχα', icon: MapPin }]}
                    onChange={setViewMode}
                />
                <SearchField size="lg" label="Αναζήτηση" placeholder={viewMode === 'materials' ? 'Όνομα υλικού…' : 'Κωδικός ή περιγραφή…'} value={search} onChange={setSearch} />
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
                {viewMode === 'materials' ? (
                    <div className="space-y-2 py-3">
                        <div role="group" aria-label="Κατηγορία υλικών" className="no-scrollbar flex gap-2 overflow-x-auto px-4">
                            {TABS.map(tab => (
                                <FilterChip key={tab.id} className="h-11" icon={tab.icon} active={activeTab === tab.id} onClick={() => setActiveTab(tab.id as MaterialType)}>{tab.label}</FilterChip>
                            ))}
                        </div>
                        {activeTab === MaterialType.Stone && (
                            <div className="px-4">
                                <SegmentedControl<'standard' | 'strand'>
                                    label="Είδος πέτρας"
                                    className="[&>button]:h-9!"
                                    value={stoneSubFilter}
                                    options={[{ value: 'standard', label: 'Συμβατικές' }, { value: 'strand', label: 'Κορδόνι' }]}
                                    onChange={setStoneSubFilter}
                                />
                            </div>
                        )}
                        {activeTab === MaterialType.Stone && stoneSubFilter === 'standard' && (
                            <div className="no-scrollbar overflow-x-auto px-4 [&>div]:w-max [&>div]:flex-nowrap [&_button]:h-11!">
                                <StoneFamilyFilters value={stoneFamily} onChange={setStoneFamily} materials={(materials || []).filter(m => isStoneResource(m) && getStoneFamily(m) !== 'strand')} />
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="px-4 py-3">
                        <SegmentedControl<MoldCategoryTab>
                            label="Είδος λάστιχου"
                            className="[&>button]:h-9!"
                            value={moldTab}
                            options={[{ value: 'standard', label: 'Κανονικά' }, { value: 'lstx', label: 'LSTX', icon: Puzzle }]}
                            onChange={(tab) => { setMoldTab(tab); setSearch(''); }}
                        />
                    </div>
                )}

                {isLoading ? (
                    <IliosLoader variant="section" detail={viewMode === 'materials' ? 'Υλικά' : 'Λάστιχα'} />
                ) : isEmpty ? (
                    <EmptyState
                        icon={SearchX}
                        variant="plain"
                        title="Δεν βρέθηκαν αποτελέσματα."
                        action={search ? <Button className="h-11" onClick={() => setSearch('')}>Καθαρισμός αναζήτησης</Button> : undefined}
                    />
                ) : (
                    <ul className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
                        {viewMode === 'materials' ? filteredMaterials.map(m => (
                            <li key={m.id}>
                                <button type="button" onClick={() => handleEditMaterial(m)} className="flex min-h-16 w-full items-start justify-between gap-3 px-4 py-3 text-left active:bg-slate-50">
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold text-slate-900 wrap-break-word">{m.name}</span>
                                        <span className="mt-0.5 block text-xs text-slate-500">
                                            {m.stones_per_strand ? `${formatNumber(m.stones_per_strand)} πέτρες/σειρά` : (m.description || MAT_TYPE_LABELS[m.type])}
                                        </span>
                                        <span className="mt-1 block empty:hidden"><StoneFamilyBadge material={m} /></span>
                                    </span>
                                    <span className="shrink-0 text-right">
                                        <span className="block text-base font-semibold tabular-nums text-slate-900">
                                            {m.stones_per_strand ? formatCurrency(m.cost_per_unit * m.stones_per_strand) : formatCurrency(m.cost_per_unit)}
                                        </span>
                                        <span className="block text-xs text-slate-500">{m.stones_per_strand ? 'ανά σειρά' : `ανά ${m.unit}`}</span>
                                    </span>
                                </button>
                                <ResourceUsageStrip kind="material" id={m.id} label={m.name} />
                            </li>
                        )) : filteredMolds.map(m => (
                            <li key={m.code}>
                                <button type="button" onClick={() => openEditMold(m)} className="flex min-h-16 w-full items-start justify-between gap-3 px-4 py-3 text-left active:bg-slate-50">
                                    <span className="min-w-0 flex-1">
                                        <span className="block font-mono text-base font-semibold text-slate-900">{m.code}</span>
                                        {m.description ? <span className="mt-0.5 line-clamp-2 text-xs text-slate-500">{m.description}</span> : null}
                                    </span>
                                    {m.location ? (
                                        <span className="flex max-w-[45%] shrink-0 items-center gap-1 pt-0.5 text-sm font-medium text-slate-700">
                                            <MapPin size={14} className="shrink-0 text-slate-400" aria-label="Τοποθεσία" /> {m.location}
                                        </span>
                                    ) : null}
                                </button>
                                <ResourceUsageStrip kind="mold" id={m.code} label={m.code} />
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {editingMaterial && (
                <MobileSheet
                    layer="z-150"
                    icon={TABS.find(tab => tab.id === editingMaterial.type)?.icon || Box}
                    title={isCreating ? 'Νέο Υλικό' : 'Επεξεργασία Υλικού'}
                    onClose={closeForm}
                    closeDisabled={isSaving}
                    bodyClassName="space-y-5 p-5"
                    footer={formFooter(handleSaveMaterial, handleDeleteMaterial, !!editingMaterial.name)}
                >
                    <Field label="Όνομα">
                        <input value={editingMaterial.name} onChange={e => setEditingMaterial({...editingMaterial, name: e.target.value})} className={FIELD_INPUT}/>
                    </Field>
                    <Field label="Περιγραφή">
                        <input value={editingMaterial.description || ''} onChange={e => setEditingMaterial({...editingMaterial, description: e.target.value})} className={FIELD_INPUT} placeholder="π.χ. Μέγεθος, χρώμα..."/>
                    </Field>

                    {isStoneResource(editingMaterial) && <StoneFamilyHint material={editingMaterial} />}

                    <section className="space-y-4 border-t border-slate-200 pt-5">
                        <h3 className="text-sm font-semibold text-slate-900">Κοστολόγηση</h3>
                        {editingMaterial.stones_per_strand ? (
                            <>
                                <div className="grid grid-cols-2 gap-3">
                                    <Field label="Τιμή / σειρά (€)">
                                        <input
                                            type="number" step="0.01" inputMode="decimal"
                                            className={`${FIELD_INPUT} text-right tabular-nums`}
                                            value={(editingMaterial.cost_per_unit * editingMaterial.stones_per_strand).toFixed(2)}
                                            onChange={e => {
                                                const strandPrice = parseFloat(e.target.value) || 0;
                                                const count = editingMaterial.stones_per_strand || 1;
                                                setEditingMaterial({...editingMaterial, cost_per_unit: strandPrice / count});
                                            }}
                                        />
                                    </Field>
                                    <Field label="Πέτρες / σειρά">
                                        <input
                                            type="number" inputMode="numeric"
                                            className={`${FIELD_INPUT} text-right tabular-nums`}
                                            value={editingMaterial.stones_per_strand}
                                            onChange={e => {
                                                const count = parseInt(e.target.value) || 1;
                                                // Preserve strand price total logic
                                                const currentStrandPrice = editingMaterial.cost_per_unit * (editingMaterial.stones_per_strand || 1);
                                                setEditingMaterial({...editingMaterial, stones_per_strand: count, cost_per_unit: currentStrandPrice / count});
                                            }}
                                        />
                                    </Field>
                                </div>
                                <p className="text-right text-sm text-slate-500">
                                    Κόστος ανά πέτρα: <strong className="font-semibold tabular-nums text-slate-900">{formatCurrency(editingMaterial.cost_per_unit)}</strong>
                                </p>
                            </>
                        ) : (
                            <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
                                <Field label="Κόστος μονάδας (€)">
                                    <input type="number" step="0.001" inputMode="decimal" value={Number.isFinite(editingMaterial.cost_per_unit) ? editingMaterial.cost_per_unit : ''} onChange={e => setEditingMaterial({...editingMaterial, cost_per_unit: parseFloat(e.target.value)})} className={`${FIELD_INPUT} text-right tabular-nums`}/>
                                </Field>
                                <Field label="Μονάδα">
                                    <input value={editingMaterial.unit} onChange={e => setEditingMaterial({...editingMaterial, unit: e.target.value})} className={FIELD_INPUT}/>
                                </Field>
                            </div>
                        )}
                    </section>

                    <section className="space-y-4 border-t border-slate-200 pt-5">
                        <Field label="Προμηθευτής">
                            <select
                                className={FIELD_INPUT}
                                value={editingMaterial.supplier_id || ''}
                                onChange={e => setEditingMaterial({...editingMaterial, supplier_id: e.target.value || undefined})}
                            >
                                <option value="">— Χωρίς προμηθευτή —</option>
                                {suppliers?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </Field>
                        <Field label="Απόθεμα">
                            <input type="number" inputMode="numeric" value={Number.isFinite(editingMaterial.stock_qty) ? editingMaterial.stock_qty : ''} onChange={e => setEditingMaterial({...editingMaterial, stock_qty: parseInt(e.target.value)})} className={`${FIELD_INPUT} text-right tabular-nums`}/>
                        </Field>
                    </section>
                </MobileSheet>
            )}

            {editingMold && (
                <MobileSheet
                    layer="z-150"
                    icon={MapPin}
                    title={isCreating ? 'Νέο Λάστιχο' : 'Επεξεργασία Λάστιχου'}
                    onClose={closeForm}
                    closeDisabled={isSaving}
                    bodyClassName="space-y-5 p-5"
                    footer={formFooter(handleSaveMold, handleDeleteMold, !!editingMold.code.trim() && editingMold.code.trim().toUpperCase() !== defaultMoldCode)}
                >
                    <Field label="Κωδικός">
                        <input value={editingMold.code} autoCapitalize="characters" onChange={e => setEditingMold({...editingMold, code: e.target.value.toUpperCase()})} className={`${FIELD_INPUT} font-mono`}/>
                    </Field>
                    <Field label="Τοποθεσία">
                        <input value={editingMold.location} onChange={e => setEditingMold({...editingMold, location: e.target.value})} className={FIELD_INPUT}/>
                    </Field>
                    <Field label="Περιγραφή">
                        <input value={editingMold.description} onChange={e => setEditingMold({...editingMold, description: e.target.value})} className={FIELD_INPUT}/>
                    </Field>
                </MobileSheet>
            )}
        </div>
        </ResourceUsageProvider>
    );
}
