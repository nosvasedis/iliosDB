import { protectOperation } from '../../lib/appUpdates';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, supabase } from '../../lib/supabase';
import { Search, Gem, Box, MapPin, Plus, X, Save, Activity, Puzzle, Scroll, Palette, Filter, Calculator, Trash2, Layers } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { Material, MaterialType, Mold, Product } from '../../types';
import { filterMoldsByCategory, isLstxMold, MoldCategoryTab } from '../../utils/moldCategories';
import { useUI } from '../UIProvider';
import MobileScreenHeader, { MOBILE_HEADER_SURFACE } from './MobileScreenHeader';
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
    { id: MaterialType.Stone, label: 'Πέτρες', icon: Gem, color: 'text-purple-600', bg: 'bg-purple-50' },
    { id: MaterialType.Component, label: 'Εξαρτήματα', icon: Puzzle, color: 'text-blue-600', bg: 'bg-blue-50' },
    { id: MaterialType.Cord, label: 'Κορδόνια', icon: Activity, color: 'text-amber-600', bg: 'bg-amber-50' },
    { id: MaterialType.Leather, label: 'Δέρματα', icon: Scroll, color: 'text-orange-700', bg: 'bg-orange-50' },
    { id: MaterialType.Enamel, label: 'Σμάλτα', icon: Palette, color: 'text-rose-500', bg: 'bg-rose-50' },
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
        setIsCreating(false);
    };

    const handleNewMaterial = () => {
        const isStrand = activeTab === MaterialType.Stone && stoneSubFilter === 'strand';
        setEditingMaterial({
            id: '',
            name: '',
            type: activeTab,
            cost_per_unit: 0,
            unit: 'Τεμ',
            stock_qty: 0,
            stones_per_strand: isStrand ? 1 : undefined, // Initialize if strand
            description: ''
        } as Material);
        setIsCreating(true);
    };

    const handleSaveMaterial = async () => {
        if (!editingMaterial || !editingMaterial.name) return;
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
        setEditingMold({ code: defaultMoldCode, location: '', description: '' });
        setMoldOriginalCode(null);
        setIsCreating(true);
    };

    const openEditMold = (mold: Mold) => {
        setEditingMold(mold);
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

    return (
        <ResourceUsageProvider products={products} scopeKey={`${viewMode}:${activeTab}:${stoneSubFilter}:${moldTab}:${search}:${Boolean(editingMaterial)}:${Boolean(editingMold)}`}
            onOpenProduct={viewMode === 'materials' ? onOpenProduct : undefined}>
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <div className={`z-10 shrink-0 ${MOBILE_HEADER_SURFACE}`}>
                <div className="space-y-3 px-4 pb-3 pt-[max(0.5rem,env(safe-area-inset-top,0px))]">
                    <MobileScreenHeader
                        embedded
                        icon={Layers}
                        title="Υλικά & λάστιχα"
                        subtitle="Α' ύλες & καλούπια"
                        iconClassName="text-indigo-600"
                    />
                    <div className="flex items-center justify-between gap-2">
                        <div className="flex rounded-xl bg-slate-100 p-1">
                            <button type="button" onClick={() => setViewMode('materials')} className={`rounded-lg px-4 py-2 text-xs font-bold transition-all ${viewMode === 'materials' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-500'}`}>Υλικά</button>
                            <button type="button" onClick={() => setViewMode('molds')} className={`rounded-lg px-4 py-2 text-xs font-bold transition-all ${viewMode === 'molds' ? 'bg-slate-900 text-white shadow-xs' : 'text-slate-500'}`}>Λάστιχα</button>
                        </div>
                        <button type="button" aria-label={viewMode === 'materials' ? 'Νέο Υλικό' : 'Νέο Λάστιχο'} onClick={() => viewMode === 'materials' ? handleNewMaterial() : openNewMold()} className={`rounded-xl p-2 text-white shadow-md active:scale-95 ${viewMode === 'molds' && moldTab === 'lstx' ? 'bg-blue-600' : 'bg-[#060b00]'}`}>
                            <Plus size={20} />
                        </button>
                    </div>
                </div>
            </div>

            {/* Material Type Tabs */}
            {viewMode === 'materials' && (
                <div className="shrink-0 border-b border-slate-100 bg-white px-4 pb-2">
                    <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
                        {TABS.map(tab => (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id as MaterialType)}
                                className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs transition-all whitespace-nowrap ${activeTab === tab.id ? `${tab.bg} ${tab.color} ring-1 ring-slate-200` : 'bg-slate-50 text-slate-500 border border-slate-100'}`}
                            >
                                <tab.icon size={16}/> {tab.label}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Search & Filters */}
            <div className="p-4 flex flex-col gap-3 shrink-0">
                <div className="relative">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                    <input type="text" placeholder="Αναζήτηση..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full pl-10 p-3 bg-white border border-slate-200 rounded-xl outline-hidden focus:ring-2 focus:ring-blue-500/20 shadow-xs font-medium"/>
                </div>
                {viewMode === 'materials' && activeTab === MaterialType.Stone && (
                    <div className="flex bg-slate-200 p-1 rounded-xl self-start">
                        <button onClick={() => setStoneSubFilter('standard')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${stoneSubFilter === 'standard' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}>Συμβατικές</button>
                        <button onClick={() => setStoneSubFilter('strand')} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${stoneSubFilter === 'strand' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}>Κορδόνι</button>
                    </div>
                )}
                {viewMode === 'materials' && activeTab === MaterialType.Stone && stoneSubFilter === 'standard' && <StoneFamilyFilters value={stoneFamily} onChange={setStoneFamily} materials={(materials || []).filter(m => isStoneResource(m) && getStoneFamily(m) !== 'strand')} />}
                {viewMode === 'molds' && (
                    <div className="flex bg-slate-200 p-1 rounded-xl self-start">
                        <button type="button" onClick={() => { setMoldTab('standard'); setSearch(''); }} className={`px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${moldTab === 'standard' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500'}`}>Κανονικά</button>
                        <button type="button" onClick={() => { setMoldTab('lstx'); setSearch(''); }} className={`flex items-center gap-1 px-4 py-1.5 rounded-lg text-xs font-bold transition-all ${moldTab === 'lstx' ? 'bg-blue-600 text-white shadow-xs' : 'text-slate-500'}`}><Puzzle size={12} /> LSTX</button>
                    </div>
                )}
            </div>

            {/* List */}
            <div className="flex-1 overflow-y-auto px-4 pb-24 space-y-3 custom-scrollbar">
                {viewMode === 'materials' ? filteredMaterials.map(m => (
                    <div key={m.id} className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-xs">
                    <div onClick={() => handleEditMaterial(m)} className="p-4 active:scale-[0.98] transition-all flex items-center justify-between">
                        <div className="flex items-center gap-3">
                            <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${isStoneResource(m) ? (m.stones_per_strand ? 'bg-purple-50 text-purple-600' : 'bg-emerald-50 text-emerald-600') : 'bg-slate-100 text-slate-500'}`}>
                                {isStoneResource(m) ? <Gem size={18}/> : <Box size={18}/>}
                            </div>
                            <div>
                                <div className="font-bold text-slate-800 text-sm">{m.name}</div>
                                <div className="text-[10px] text-slate-400">
                                    {m.stones_per_strand ? `${formatNumber(m.stones_per_strand)} πέτρες/σειρά` : (m.description || MAT_TYPE_LABELS[m.type])}
                                </div>
                                <div className="mt-1.5"><StoneFamilyBadge material={m} /></div>
                            </div>
                        </div>
                        <div className="text-right">
                             <div className="font-mono font-bold text-slate-700">
                                 {m.stones_per_strand ? formatCurrency(m.cost_per_unit * m.stones_per_strand) : formatCurrency(m.cost_per_unit)}
                             </div>
                             <div className="text-[9px] text-slate-400 uppercase font-bold">
                                 {m.stones_per_strand ? 'ΑΝΑ ΣΕΙΡΑ' : `/${m.unit}`}
                             </div>
                        </div>
                    </div>
                    <ResourceUsageStrip kind="material" id={m.id} label={m.name} />
                    </div>
                )) : filteredMolds.map(m => (
                    <div key={m.code} className="overflow-hidden rounded-xl border border-slate-100 bg-white shadow-xs">
                    <div onClick={() => openEditMold(m)} className="p-4 active:scale-[0.98] transition-all flex justify-between items-center">
                        <div className="flex items-center gap-3">
                             <div className={`w-10 h-10 rounded-lg flex items-center justify-center font-black text-sm border ${isLstxMold(m.code) ? 'bg-blue-50 text-blue-600 border-blue-100' : 'bg-amber-50 text-amber-600 border-amber-100'}`}>
                                 {isLstxMold(m.code) ? 'LX' : 'L'}
                             </div>
                             <div>
                                 <div className="font-mono font-bold text-slate-800 text-lg">{m.code}</div>
                                 <div className="text-xs text-slate-500">{m.location}</div>
                             </div>
                        </div>
                        <div className="text-xs text-slate-400 italic max-w-[150px] truncate">{m.description}</div>
                    </div>
                    <ResourceUsageStrip kind="mold" id={m.code} label={m.code} />
                    </div>
                ))}
                {((viewMode === 'materials' && filteredMaterials.length === 0) || (viewMode === 'molds' && filteredMolds.length === 0)) && (
                    <div className="text-center py-12 text-slate-400 italic">Δεν βρέθηκαν αποτελέσματα.</div>
                )}
            </div>

            {/* EDIT MATERIAL MODAL */}
            {editingMaterial && (
                <div className="fixed inset-0 z-150 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in zoom-in-95">
                    <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
                        <div className="p-5 border-b border-slate-100 flex justify-between items-center bg-slate-50">
                            <h3 className="text-lg font-black text-slate-800">{isCreating ? 'Νέο Υλικό' : 'Επεξεργασία Υλικού'}</h3>
                            <button type="button" aria-label="Κλείσιμο υλικού" onClick={() => setEditingMaterial(null)}><X size={20} className="text-slate-400"/></button>
                        </div>
                        <div className="p-6 overflow-y-auto space-y-4">
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase ml-1">Όνομα</label>
                                <input value={editingMaterial.name} onChange={e => setEditingMaterial({...editingMaterial, name: e.target.value})} className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-hidden font-bold text-slate-800"/>
                            </div>
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase ml-1">Περιγραφή</label>
                                <input value={editingMaterial.description || ''} onChange={e => setEditingMaterial({...editingMaterial, description: e.target.value})} className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-hidden font-medium text-slate-800" placeholder="π.χ. Μέγεθος, χρώμα..."/>
                            </div>
                            
                            {isStoneResource(editingMaterial) && <StoneFamilyHint material={editingMaterial} />}

                            {/* Strand Calculator Logic */}
                            {editingMaterial.stones_per_strand ? (
                                <div className="bg-purple-50 p-4 rounded-xl border border-purple-100 space-y-3">
                                    <div className="flex items-center gap-2 text-purple-800 font-bold text-xs uppercase"><Calculator size={14}/> Υπολογισμός Κορδονιού</div>
                                    <div className="grid grid-cols-2 gap-4">
                                        <div>
                                            <label className="text-[9px] font-bold text-purple-600 uppercase block mb-1">Τιμή Σειράς (€)</label>
                                            <input 
                                                type="number" step="0.01"
                                                className="w-full p-2 rounded-lg border border-purple-200 text-right font-bold text-purple-900"
                                                value={(editingMaterial.cost_per_unit * editingMaterial.stones_per_strand).toFixed(2)}
                                                onChange={e => {
                                                    const strandPrice = parseFloat(e.target.value) || 0;
                                                    const count = editingMaterial.stones_per_strand || 1;
                                                    setEditingMaterial({...editingMaterial, cost_per_unit: strandPrice / count});
                                                }}
                                            />
                                        </div>
                                        <div>
                                            <label className="text-[9px] font-bold text-purple-600 uppercase block mb-1">Πέτρες / Σειρά</label>
                                            <input 
                                                type="number"
                                                className="w-full p-2 rounded-lg border border-purple-200 text-center font-bold text-purple-900"
                                                value={editingMaterial.stones_per_strand}
                                                onChange={e => {
                                                    const count = parseInt(e.target.value) || 1;
                                                    // Preserve strand price total logic
                                                    const currentStrandPrice = editingMaterial.cost_per_unit * (editingMaterial.stones_per_strand || 1);
                                                    setEditingMaterial({...editingMaterial, stones_per_strand: count, cost_per_unit: currentStrandPrice / count});
                                                }}
                                            />
                                        </div>
                                    </div>
                                    <div className="text-right text-[10px] text-purple-500 font-medium">
                                        Κόστος ανά πέτρα: <strong>{formatCurrency(editingMaterial.cost_per_unit)}</strong>
                                    </div>
                                </div>
                            ) : (
                                <div className="flex gap-4">
                                    <div className="flex-1">
                                        <label className="text-xs font-bold text-slate-400 uppercase ml-1">Κόστος Μονάδας</label>
                                        <input type="number" step="0.001" value={editingMaterial.cost_per_unit} onChange={e => setEditingMaterial({...editingMaterial, cost_per_unit: parseFloat(e.target.value)})} className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-hidden font-mono font-bold"/>
                                    </div>
                                    <div className="w-24">
                                        <label className="text-xs font-bold text-slate-400 uppercase ml-1">Μονάδα</label>
                                        <input value={editingMaterial.unit} onChange={e => setEditingMaterial({...editingMaterial, unit: e.target.value})} className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-hidden text-center font-bold"/>
                                    </div>
                                </div>
                            )}

                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase ml-1">Προμηθευτής</label>
                                <select 
                                    className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-hidden text-sm font-medium"
                                    value={editingMaterial.supplier_id || ''}
                                    onChange={e => setEditingMaterial({...editingMaterial, supplier_id: e.target.value || undefined})}
                                >
                                    <option value="">Επιλογή...</option>
                                    {suppliers?.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                            </div>
                            
                            <div>
                                <label className="text-xs font-bold text-slate-400 uppercase ml-1">Απόθεμα</label>
                                <input type="number" value={editingMaterial.stock_qty} onChange={e => setEditingMaterial({...editingMaterial, stock_qty: parseInt(e.target.value)})} className="w-full p-3 bg-white border border-slate-200 rounded-xl outline-hidden font-bold"/>
                            </div>
                        </div>
                        <div className="p-5 border-t border-slate-100 bg-slate-50 flex gap-3">
                            {!isCreating && <button onClick={handleDeleteMaterial} className="p-3 bg-red-50 text-red-500 rounded-xl border border-red-100"><Trash2/></button>}
                            <button onClick={handleSaveMaterial} className="flex-1 bg-slate-900 text-white rounded-xl font-bold shadow-lg">Αποθήκευση</button>
                        </div>
                    </div>
                </div>
            )}

            {/* EDIT MOLD MODAL */}
            {editingMold && (
                 <div className="fixed inset-0 z-150 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 animate-in zoom-in-95">
                    <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl p-6 space-y-4">
                        <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                            <h3 className="text-lg font-black text-slate-900">{isCreating ? 'Νέο Λάστιχο' : 'Επεξεργασία'}</h3>
                            <button onClick={() => { setEditingMold(null); setMoldOriginalCode(null); }}><X size={20} className="text-slate-400"/></button>
                        </div>
                        <div>
                             <label className="text-xs font-bold text-slate-400 uppercase ml-1">Κωδικός</label>
                             <input value={editingMold.code} onChange={e => setEditingMold({...editingMold, code: e.target.value.toUpperCase()})} className="w-full p-3 border border-slate-200 rounded-xl font-mono font-bold uppercase"/>
                        </div>
                        <div>
                             <label className="text-xs font-bold text-slate-400 uppercase ml-1">Τοποθεσία</label>
                             <input value={editingMold.location} onChange={e => setEditingMold({...editingMold, location: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl"/>
                        </div>
                        <div>
                             <label className="text-xs font-bold text-slate-400 uppercase ml-1">Περιγραφή</label>
                             <input value={editingMold.description} onChange={e => setEditingMold({...editingMold, description: e.target.value})} className="w-full p-3 border border-slate-200 rounded-xl"/>
                        </div>
                        <div className="flex gap-3 pt-2">
                             {!isCreating && <button onClick={handleDeleteMold} className="p-3 bg-red-50 text-red-500 rounded-xl"><Trash2/></button>}
                             <button onClick={handleSaveMold} className="flex-1 bg-slate-900 text-white rounded-xl font-bold">Αποθήκευση</button>
                        </div>
                    </div>
                 </div>
            )}
        </div>
        </ResourceUsageProvider>
    );
}
