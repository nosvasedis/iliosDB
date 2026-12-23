import Spinner from './ui/Spinner';
import { protectOperation } from '../lib/appUpdates';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { formatNumber } from '../utils/numberFormat';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Mold, Product } from '../types';
import { ArrowDown, Check, Copy, Download, MapPin, Pencil, Plus, Puzzle, Search, Trash2, X } from 'lucide-react';
import { filterMoldsByCategory, isLstxMold, MoldCategoryTab } from '../utils/moldCategories';
import { supabase } from '../lib/supabase';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { api } from '../lib/supabase';
import { useUI } from './UIProvider';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import IliosLoader from './ui/IliosLoader';
import { ResourceUsageProvider, ResourceUsageStrip } from './resources/ResourceUsage';
import { FloatingActions, FloatingPrimary, ResourceSwitch, SearchKey, SortHeader, TOOLBAR_SELECT, ViewSwitch } from './resources/ResourcePageParts';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, INPUT, MetricStrip, OVERLAY, PageTabs, SearchField, StatusPill, TABLE_HEAD, TABLE_ROW } from './ui/kit';
import { useEscapeToClose } from '../hooks/useEscapeToClose';

type QuickFilter = 'noLocation' | 'noWeight';
type SortKey = 'code' | 'location' | 'weight';
type ViewMode = 'grid' | 'table';

const hasWeight = (m: Mold) => !!m.weight_g && m.weight_g > 0;
const hasLocation = (m: Mold) => !!m.location?.trim();
const formatWeight = (g?: number) => (g && g > 0 ? `${g.toLocaleString('el-GR', { maximumFractionDigits: 2 })} g` : '—');
const compareCodes = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
const Nothing = () => <span className="text-slate-400" aria-label="Κενό">—</span>;
const parseNum = (v: string) => {
    const n = parseFloat(v.replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
};

// -- EDITOR (create + edit) --

interface EditorProps {
    initial: Mold | null;
    seed: Mold;
    existingCodes: Set<string>;
    locations: string[];
    onClose: () => void;
    onSubmit: (m: Mold, isNew: boolean) => Promise<void>;
    onDelete?: (code: string) => void;
}

export const MoldEditor: React.FC<EditorProps> = ({ initial, seed, existingCodes, locations, onClose, onSubmit, onDelete }) => {
    const base = initial || seed;
    const [code, setCode] = useState(base.code);
    const [location, setLocation] = useState(base.location || '');
    const [description, setDescription] = useState(base.description || '');
    const [weight, setWeight] = useState(base.weight_g ? String(base.weight_g) : '');
    const [saving, setSaving] = useState(false);
    useRestartDraft(initial ? 'Στοιχεία λάστιχου' : 'Νέο λάστιχο', { code, location, description, weight }, { busy: saving, identity: initial?.code ?? 'new' });

    const normalizedCode = code.trim().toUpperCase();
    const originalCode = initial?.code.trim().toUpperCase();
    const weightNum = weight.trim() === '' ? 0 : parseNum(weight);
    const lstx = isLstxMold(normalizedCode);

    const errors: string[] = [];
    if (!normalizedCode || normalizedCode === 'L' || normalizedCode === 'LSTX') errors.push('Συμπληρώστε κωδικό.');
    else if (existingCodes.has(normalizedCode) && normalizedCode !== originalCode) errors.push(`Ο κωδικός ${normalizedCode} υπάρχει ήδη.`);
    if (!Number.isFinite(weightNum) || weightNum < 0) errors.push('Μη έγκυρο βάρος.');

    const submit = async () => {
        if (saving || errors.length) return;
        setSaving(true);
        try {
            await onSubmit({ code: normalizedCode, location: location.trim(), description: description.trim(), weight_g: weightNum }, !initial);
            onClose();
        } catch { /* Parent reports the error; keep the draft. */ }
        finally { setSaving(false); }
    };

    useEscapeToClose(onClose, saving);

    return (
        <div className={`fixed inset-0 z-150 flex items-center justify-center p-4 ${OVERLAY}`} onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="mold-editor-title"
                className={`${DIALOG} w-full max-w-md`}
                onKeyDown={e => { if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') submit(); }}
            >
                <DialogHeader
                    titleId="mold-editor-title"
                    icon={lstx ? Puzzle : MapPin}
                    title={initial ? 'Επεξεργασία Λάστιχου' : lstx ? 'Νέο LSTX' : 'Νέο Λάστιχο'}
                    description={initial
                        ? <span className="font-mono">{normalizedCode && normalizedCode !== initial.code ? `${initial.code} → ${normalizedCode}` : initial.code}</span>
                        : 'Ο κωδικός μπορεί να αλλάξει αργότερα.'}
                    onClose={onClose}
                    closeDisabled={saving}
                />

                <div className="custom-scrollbar flex-1 space-y-4 overflow-y-auto px-5 py-5">
                    <Field label="Κωδικός" hint={lstx ? 'Θα καταχωρηθεί στα LSTX.' : 'Θα καταχωρηθεί στα κανονικά λάστιχα. Κωδικοί που ξεκινούν με LSTX πάνε στα LSTX.'}>
                        <input autoFocus className={`${INPUT} font-mono font-semibold uppercase`} value={code} onChange={e => setCode(e.target.value.toUpperCase())} placeholder="π.χ. L1221 ή LSTX12" />
                    </Field>
                    <div className="grid grid-cols-2 gap-4">
                        <Field label="Τοποθεσία">
                            <input className={INPUT} value={location} onChange={e => setLocation(e.target.value)} placeholder="Συρτάρι 1" list="mold-locations" />
                            <datalist id="mold-locations">{locations.map(l => <option key={l} value={l} />)}</datalist>
                        </Field>
                        <Field label="Βάρος χύτευσης (g)">
                            <input inputMode="decimal" className={`${INPUT} text-right tabular-nums`} value={weight} onChange={e => setWeight(e.target.value)} placeholder="0,00" />
                        </Field>
                    </div>
                    <Field label="Περιγραφή">
                        <input className={INPUT} value={description} onChange={e => setDescription(e.target.value)} placeholder="Περιγραφή καλουπιού..." />
                    </Field>
                    {initial && <ResourceUsageStrip variant="field" kind="mold" id={initial.code} label={initial.code} />}
                </div>

                <DialogFooter>
                    {initial && onDelete && (
                        <IconButton icon={Trash2} label="Διαγραφή" danger onClick={() => onDelete(initial.code)} disabled={saving} />
                    )}
                    <p className="min-w-0 flex-1 text-xs font-medium text-amber-800" role="status">{errors[0] || ''}</p>
                    <Button onClick={onClose} disabled={saving}>Άκυρο</Button>
                    <Button variant="primary" onClick={submit} disabled={saving || errors.length > 0}>
                        {saving ? <Spinner size={16} /> : <Check size={16} aria-hidden="true" />} {initial ? 'Αποθήκευση' : 'Προσθήκη'}
                    </Button>
                </DialogFooter>
            </div>
        </div>
    );
};

// -- CARD --

interface MoldCardProps {
    mold: Mold;
    highlighted?: boolean;
    onEdit: (m: Mold) => void;
    onDuplicate: (m: Mold) => void;
}

/** A λάστιχο is looked up by its code to learn its drawer, so those two lead. */
const MoldCard: React.FC<MoldCardProps> = ({ mold, highlighted = false, onEdit, onDuplicate }) => (
    <article className={`flex h-full flex-col rounded-2xl border transition-colors ${highlighted ? 'border-laurel-500 bg-laurel-50 ring-3 ring-laurel-500/25' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
        <div className="flex-1 px-4 pb-3 pt-3">
            <div className="flex items-center justify-between gap-2">
                <button type="button" onClick={() => onEdit(mold)} className="min-w-0 truncate text-left font-mono text-lg font-bold text-slate-900 hover:underline" title={mold.code}>{mold.code}</button>
                <div className="-mr-2 flex shrink-0">
                    <IconButton icon={Copy} label="Νέο με τα ίδια στοιχεία" size="sm" onClick={() => onDuplicate(mold)} />
                    <IconButton icon={Pencil} label="Επεξεργασία" size="sm" onClick={() => onEdit(mold)} />
                </div>
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-3">
                <span className={`flex min-w-0 items-center gap-1.5 text-sm font-semibold ${hasLocation(mold) ? 'text-slate-800' : 'text-amber-800'}`}>
                    <MapPin size={14} className={`shrink-0 ${hasLocation(mold) ? 'text-slate-400' : 'text-amber-600'}`} aria-label="Τοποθεσία" />
                    <span className="truncate" title={mold.location || undefined}>{hasLocation(mold) ? mold.location : 'Άγνωστη'}</span>
                </span>
                {hasWeight(mold) && <span className="shrink-0 text-sm tabular-nums text-slate-600" title="Βάρος χύτευσης">{formatWeight(mold.weight_g)}</span>}
            </div>
            {mold.description && <p className="mt-1.5 line-clamp-2 text-xs text-slate-500" title={mold.description}>{mold.description}</p>}
        </div>
        <ResourceUsageStrip kind="mold" id={mold.code} label={mold.code} />
    </article>
);

interface Props {
    products?: Product[];
    resourceTab?: 'materials' | 'molds';
    onResourceTabChange?: (tab: 'materials' | 'molds') => void;
}

export default function MoldsPage({ products, resourceTab = 'molds', onResourceTabChange }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: molds, isLoading } = useQuery<Mold[]>({ queryKey: ['molds'], queryFn: api.getMolds });

    const [searchTerm, setSearchTerm] = useState('');
    const [moldTab, setMoldTab] = useState<MoldCategoryTab>('standard');
    const [locationFilter, setLocationFilter] = useState('');
    const [quickFilters, setQuickFilters] = useState<Set<QuickFilter>>(new Set());
    const [sortKey, setSortKey] = useState<SortKey>('code');
    const [sortDir, setSortDir] = useState<1 | -1>(1);
    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        try { return (localStorage.getItem('molds:view') as ViewMode) || 'table'; } catch { return 'table'; }
    });
    useEffect(() => { try { localStorage.setItem('molds:view', viewMode); } catch { /* ignore */ } }, [viewMode]);

    const [editor, setEditor] = useState<{ mold: Mold | null; seed: Mold } | null>(null);

    // Floating search + highlight
    const [isFabSearchOpen, setIsFabSearchOpen] = useState(false);
    const [highlightCode, setHighlightCode] = useState<string | null>(null);
    const cardRefs = useRef<Record<string, HTMLElement | null>>({});

    const [showFab, setShowFab] = useState(false);
    const headerRef = useRef<HTMLDivElement>(null);
    const searchRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        const scrollContainer = document.querySelector('main > div.overflow-y-auto');
        if (!scrollContainer) return;
        const handleScroll = () => {
            if (headerRef.current) setShowFab(headerRef.current.getBoundingClientRect().bottom < 20);
        };
        scrollContainer.addEventListener('scroll', handleScroll);
        return () => scrollContainer.removeEventListener('scroll', handleScroll);
    }, []);

    const existingCodes = useMemo(() => new Set((molds || []).map(m => m.code.trim().toUpperCase())), [molds]);
    const locations = useMemo(
        () => [...new Set((molds || []).map(m => m.location?.trim()).filter(Boolean) as string[])].sort(compareCodes),
        [molds],
    );

    const counts = useMemo(() => {
        const all = molds || [];
        const lstx = all.filter(m => isLstxMold(m.code)).length;
        return { standard: all.length - lstx, lstx };
    }, [molds]);

    const categoryMolds = useMemo(() => (molds ? filterMoldsByCategory(molds, moldTab) : []), [molds, moldTab]);

    const stats = useMemo(() => {
        const weighted = categoryMolds.filter(hasWeight);
        return {
            noLocation: categoryMolds.filter(m => !hasLocation(m)).length,
            noWeight: categoryMolds.length - weighted.length,
            avgWeight: weighted.length ? weighted.reduce((a, m) => a + (m.weight_g || 0), 0) / weighted.length : 0,
        };
    }, [categoryMolds]);

    const filteredMolds = useMemo(() => {
        const tokens = searchTerm.trim().toLowerCase().split(/\s+/).filter(Boolean);
        const list = categoryMolds.filter(m => {
            if (locationFilter === '__none') { if (hasLocation(m)) return false; }
            else if (locationFilter && m.location?.trim() !== locationFilter) return false;
            if (quickFilters.has('noLocation') && hasLocation(m)) return false;
            if (quickFilters.has('noWeight') && hasWeight(m)) return false;
            if (tokens.length) {
                const haystack = `${m.code} ${m.description || ''} ${m.location || ''}`.toLowerCase();
                if (!tokens.every(t => haystack.includes(t))) return false;
            }
            return true;
        });
        return list.sort((a, b) => {
            const cmp = sortKey === 'location' ? compareCodes(a.location || '￿', b.location || '￿')
                : sortKey === 'weight' ? (a.weight_g || 0) - (b.weight_g || 0)
                : 0;
            return cmp * sortDir || compareCodes(a.code, b.code) * (sortKey === 'code' ? sortDir : 1);
        });
    }, [categoryMolds, searchTerm, locationFilter, quickFilters, sortKey, sortDir]);

    // Letter-suffixed codes use the same sequence number as their base code.
    const nextStandardCode = useMemo(() => {
        const max = (molds || []).reduce((acc, m) => {
            const match = m.code.trim().toUpperCase().match(/^L(\d+)[A-ZΑ-Ω]*$/);
            return match ? Math.max(acc, parseInt(match[1], 10)) : acc;
        }, 0);
        return `L${max + 1}`;
    }, [molds]);

    const blankMold = (): Mold => ({ code: moldTab === 'lstx' ? 'LSTX' : nextStandardCode, location: '', description: '', weight_g: 0 });
    const openCreate = () => setEditor({ mold: null, seed: blankMold() });
    const openEdit = (m: Mold) => setEditor({ mold: m, seed: m });
    const openDuplicate = (m: Mold) => setEditor({ mold: null, seed: { ...m, code: isLstxMold(m.code) ? 'LSTX' : nextStandardCode } });

    // "/" focuses search; "N" opens a new mold — only when not typing elsewhere.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
            if (editor || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
            if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setEditor({ mold: null, seed: blankMold() }); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    });

    const scrollToLatest = () => {
        const scrollContainer = document.querySelector('main > div.overflow-y-auto');
        if (scrollContainer instanceof HTMLElement) scrollContainer.scrollTo({ top: scrollContainer.scrollHeight, behavior: 'smooth' });
    };

    const scrollToMold = (code: string) => {
        setHighlightCode(code);
        window.setTimeout(() => cardRefs.current[code]?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 80);
    };

    const closeFabSearch = () => {
        setIsFabSearchOpen(false);
        setSearchTerm('');
        setHighlightCode(null);
    };

    // Search across every λάστιχο (both categories) so results are never hidden by the active tab.
    const fabSearchMatches = useMemo(() => {
        if (!searchTerm.trim()) return [];
        const q = searchTerm.trim().toUpperCase();
        return (molds || []).filter(m => m.code.toUpperCase().includes(q) || (m.description || '').toLowerCase().includes(searchTerm.toLowerCase()));
    }, [molds, searchTerm]);

    // Auto-switch to the category that actually contains the match.
    useEffect(() => {
        if (!isFabSearchOpen || !fabSearchMatches.length) return;
        const targetTab = isLstxMold(fabSearchMatches[0].code) ? 'lstx' : 'standard';
        if (targetTab !== moldTab) setMoldTab(targetTab);
    }, [isFabSearchOpen, fabSearchMatches, moldTab]);

    // When the search narrows to a single λάστιχο, jump straight to it.
    useEffect(() => {
        if (!isFabSearchOpen || !searchTerm.trim() || filteredMolds.length !== 1) return;
        scrollToMold(filteredMolds[0].code);
    }, [isFabSearchOpen, searchTerm, filteredMolds]);

    useEffect(() => {
        if (!highlightCode) return;
        const t = window.setTimeout(() => setHighlightCode(null), 2500);
        return () => window.clearTimeout(t);
    }, [highlightCode]);

    const handleFabSearchSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        const match = fabSearchMatches[0];
        if (match) scrollToMold(match.code);
    };

    const toggleQuick = (f: QuickFilter) => setQuickFilters(prev => {
        const next = new Set(prev);
        next.has(f) ? next.delete(f) : next.add(f);
        return next;
    });
    const activeFilterCount = quickFilters.size + (locationFilter ? 1 : 0) + (searchTerm ? 1 : 0);
    const clearFilters = () => { setQuickFilters(new Set()); setLocationFilter(''); setSearchTerm(''); };

    const handleSubmit = async (m: Mold, isNew: boolean) => {
        const originalCode = editor?.mold?.code;
        const renamed = !isNew && !!originalCode && originalCode !== m.code;
        try {
            const { error } = await protectOperation(async () => isNew
                ? await supabase.from('molds').insert(m)
                : await supabase.from('molds').update({ code: m.code, location: m.location, description: m.description, weight_g: m.weight_g }).eq('code', originalCode || m.code));
            if (error) throw error;
            await queryClient.invalidateQueries({ queryKey: ['molds'] });
            if (renamed) await queryClient.invalidateQueries({ queryKey: ['products'] });
            if (isNew || renamed) {
                setMoldTab(isLstxMold(m.code) ? 'lstx' : 'standard');
                scrollToMold(m.code);
            }
            showToast(isNew ? `Το λάστιχο ${m.code} προστέθηκε.` : `Το λάστιχο ${m.code} αποθηκεύτηκε.`, 'success');
        } catch (e) {
            console.error(e);
            showToast(isNew || renamed ? 'Σφάλμα. Πιθανώς ο κωδικός υπάρχει ήδη.' : 'Σφάλμα αποθήκευσης.', 'error');
            throw e;
        }
    };

    const handleDelete = async (code: string) => {
        const yes = await confirm({
            title: 'Διαγραφή Λάστιχου',
            message: `Θα διαγραφεί οριστικά το λάστιχο ${code}. Προϊόντα που το χρησιμοποιούν θα χάσουν τη σύνδεση. Συνέχεια;`,
            isDestructive: true,
            confirmText: 'Διαγραφή',
        });
        if (!yes) return;
        try {
            const { error } = await protectOperation(async () => await supabase.from('molds').delete().eq('code', code));
            if (error) throw error;
            queryClient.invalidateQueries({ queryKey: ['molds'] });
            setEditor(null);
            showToast('Διαγράφηκε.', 'info');
        } catch (e) {
            console.error(e);
            showToast('Σφάλμα κατά τη διαγραφή.', 'error');
        }
    };

    const exportCsv = () => {
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const rows = filteredMolds.map(m => [m.code, m.description, m.location, m.weight_g ? String(m.weight_g).replace('.', ',') : '']);
        const csv = '﻿' + [['Κωδικός', 'Περιγραφή', 'Τοποθεσία', 'Βάρος (g)'], ...rows].map(r => r.map(esc).join(';')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `lastixa-${moldTab}-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const toggleSort = (key: SortKey) => {
        if (sortKey === key) setSortDir(d => (d === 1 ? -1 : 1));
        else { setSortKey(key); setSortDir(key === 'weight' ? -1 : 1); }
    };

    if (isLoading) return <IliosLoader shape="cards" withHeader variant="section" detail="Λάστιχα" />;

    const isLstxTab = moldTab === 'lstx';

    return (
        <ResourceUsageProvider products={products} scopeKey={`${moldTab}:${searchTerm}:${viewMode}:${!!editor}`}>
            <div className="flex h-full flex-col space-y-5">
                <DesktopPageHeader
                    ref={headerRef}
                    icon={MapPin}
                    title="Διαχείριση Λάστιχων"
                    tail={(
                        <>
                            <ResourceSwitch value={resourceTab} onChange={onResourceTabChange} />
                            <HeaderPrimaryButton icon={Plus} onClick={openCreate}>
                                {isLstxTab ? 'Νέο LSTX' : 'Νέο Λάστιχο'}
                            </HeaderPrimaryButton>
                        </>
                    )}
                    below={(
                        <PageTabs<MoldCategoryTab>
                            label="Κατηγορία λάστιχων"
                            value={moldTab}
                            onChange={tab => { setMoldTab(tab); setSearchTerm(''); setLocationFilter(''); }}
                            options={[
                                { value: 'standard', label: 'Κανονικά', icon: MapPin, count: counts.standard },
                                { value: 'lstx', label: 'LSTX', icon: Puzzle, count: counts.lstx },
                            ]}
                        />
                    )}
                />

                {/* Scoped to the active category; the last two also filter. */}
                <MetricStrip
                    label="Σύνολα κατηγορίας"
                    items={[
                        { id: 'total', label: isLstxTab ? 'LSTX' : 'Κανονικά', value: formatNumber(categoryMolds.length), hint: `Σύνολο λάστιχων ${formatNumber((molds || []).length)}` },
                        { id: 'average', label: 'Μέσο βάρος', value: stats.avgWeight ? formatWeight(stats.avgWeight) : '—' },
                        { id: 'noLocation', label: 'Χωρίς τοποθεσία', value: formatNumber(stats.noLocation), tone: stats.noLocation > 0 ? 'warning' : 'neutral', active: quickFilters.has('noLocation'), onClick: () => toggleQuick('noLocation') },
                        { id: 'noWeight', label: 'Χωρίς βάρος', value: formatNumber(stats.noWeight), active: quickFilters.has('noWeight'), onClick: () => toggleQuick('noWeight') },
                    ]}
                />

                <div className="space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchField
                            ref={searchRef}
                            label="Αναζήτηση κωδικού, περιγραφής, τοποθεσίας"
                            placeholder="Κωδικός, περιγραφή, τοποθεσία…"
                            value={searchTerm}
                            onChange={setSearchTerm}
                            onKeyDown={e => {
                                if (e.key === 'Escape') setSearchTerm('');
                                if (e.key === 'Enter' && filteredMolds[0]) scrollToMold(filteredMolds[0].code);
                            }}
                            trailing={<SearchKey />}
                            className="min-w-56 flex-1"
                        />

                        <select aria-label="Τοποθεσία" value={locationFilter} onChange={e => setLocationFilter(e.target.value)} className={TOOLBAR_SELECT}>
                            <option value="">Όλες οι τοποθεσίες</option>
                            <option value="__none">— Χωρίς τοποθεσία —</option>
                            {locations.map(l => <option key={l} value={l}>{l}</option>)}
                        </select>

                        {/* The table sorts from its column titles. */}
                        {viewMode === 'grid' && (
                            <select
                                aria-label="Ταξινόμηση"
                                value={`${sortKey}:${sortDir}`}
                                onChange={e => { const [k, d] = e.target.value.split(':'); setSortKey(k as SortKey); setSortDir(Number(d) as 1 | -1); }}
                                className={TOOLBAR_SELECT}
                            >
                                <option value="code:1">Κωδικός ↑</option>
                                <option value="code:-1">Κωδικός ↓ (νεότερα)</option>
                                <option value="location:1">Τοποθεσία ↑</option>
                                <option value="location:-1">Τοποθεσία ↓</option>
                                <option value="weight:-1">Βάρος ↓</option>
                                <option value="weight:1">Βάρος ↑</option>
                            </select>
                        )}

                        <IconButton icon={Download} label="Εξαγωγή CSV" bordered onClick={exportCsv} disabled={!filteredMolds.length} />
                        <ViewSwitch value={viewMode} onChange={setViewMode} />
                    </div>

                    {activeFilterCount > 0 && (
                        <span className="flex flex-wrap items-center gap-2 text-sm tabular-nums text-slate-500" role="status">
                            {formatNumber(filteredMolds.length)} από {formatNumber(categoryMolds.length)} λάστιχα
                            <Button variant="quiet" size="sm" icon={X} onClick={clearFilters}>Καθαρισμός φίλτρων ({activeFilterCount})</Button>
                        </span>
                    )}
                </div>

                {/* CONTENT */}
                <div key={`${moldTab}:${viewMode}`} className="flex-1 pb-20 animate-in fade-in slide-in-from-bottom-2 duration-300">
                    {filteredMolds.length === 0 ? (
                        <EmptyState
                            icon={MapPin}
                            title={categoryMolds.length ? 'Κανένα λάστιχο δεν ταιριάζει στα φίλτρα.' : isLstxTab ? 'Δεν υπάρχουν LSTX λάστιχα.' : 'Δεν υπάρχουν λάστιχα.'}
                            hint={categoryMolds.length ? 'Αλλάξτε ή καθαρίστε τα φίλτρα.' : 'Πατήστε «Νέο Λάστιχο» (ή N) για να προσθέσετε.'}
                        />
                    ) : viewMode === 'grid' ? (
                        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(230px,1fr))]">
                            {filteredMolds.map(mold => (
                                <div key={mold.code} ref={el => { cardRefs.current[mold.code] = el; }}>
                                    <MoldCard mold={mold} highlighted={highlightCode === mold.code} onEdit={openEdit} onDuplicate={openDuplicate} />
                                </div>
                            ))}
                        </div>
                    ) : (
                        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                            <table className="w-full min-w-[720px] text-sm">
                                <thead className={TABLE_HEAD}>
                                    <tr>
                                        <SortHeader active={sortKey === 'code'} direction={sortDir} onSort={() => toggleSort('code')} className="pl-4">Κωδικός</SortHeader>
                                        <SortHeader active={sortKey === 'location'} direction={sortDir} onSort={() => toggleSort('location')}>Τοποθεσία</SortHeader>
                                        <th scope="col" className="px-3 py-2.5 font-semibold">Περιγραφή</th>
                                        <SortHeader active={sortKey === 'weight'} direction={sortDir} onSort={() => toggleSort('weight')} align="right">Βάρος</SortHeader>
                                        <th scope="col" className="px-3 py-2.5 font-semibold">Χρήση</th>
                                        <th scope="col" className="w-28 px-3 py-2.5"><span className="sr-only">Ενέργειες</span></th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredMolds.map(m => (
                                        <tr key={m.code} ref={el => { cardRefs.current[m.code] = el; }} className={`${TABLE_ROW} ${highlightCode === m.code ? 'bg-laurel-50' : ''}`}>
                                            <td className="whitespace-nowrap py-1.5 pl-4 pr-3">
                                                <button type="button" onClick={() => openEdit(m)} className="font-mono text-base font-bold text-slate-900 hover:underline">{m.code}</button>
                                            </td>
                                            <td className="px-3 py-1.5">
                                                {hasLocation(m)
                                                    ? <span className="font-semibold text-slate-800">{m.location}</span>
                                                    : <StatusPill tone="warning">Άγνωστη</StatusPill>}
                                            </td>
                                            <td className="max-w-[360px] truncate px-3 py-1.5 text-slate-600" title={m.description || undefined}>{m.description || <Nothing />}</td>
                                            <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums text-slate-700">{hasWeight(m) ? formatWeight(m.weight_g) : <Nothing />}</td>
                                            <td className="px-1 py-1.5"><ResourceUsageStrip variant="inline" kind="mold" id={m.code} label={m.code} /></td>
                                            <td className="whitespace-nowrap px-2 py-1.5 text-right">
                                                <IconButton icon={Copy} label="Νέο με τα ίδια στοιχεία" size="sm" onClick={() => openDuplicate(m)} />
                                                <IconButton icon={Pencil} label="Επεξεργασία" size="sm" onClick={() => openEdit(m)} />
                                                <IconButton icon={Trash2} label="Διαγραφή" size="sm" danger onClick={() => handleDelete(m.code)} />
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                {editor && (
                    <MoldEditor
                        key={editor.mold?.code ?? `new:${editor.seed.code}:${editor.seed.description}`}
                        initial={editor.mold}
                        seed={editor.seed}
                        existingCodes={existingCodes}
                        locations={locations}
                        onClose={() => setEditor(null)}
                        onSubmit={handleSubmit}
                        onDelete={handleDelete}
                    />
                )}

                <FloatingActions visible={showFab}>
                    <IconButton icon={ArrowDown} label="Μετάβαση στο τελευταίο λάστιχο" size="lg" bordered className="rounded-full! shadow-lg" onClick={scrollToLatest} />
                    {isFabSearchOpen ? (
                        <form onSubmit={handleFabSearchSubmit} className="flex h-12 items-center gap-2 rounded-full border border-slate-200 bg-white pl-4 pr-1.5 shadow-lg animate-in fade-in duration-200">
                            <Search size={16} className="shrink-0 text-slate-400" aria-hidden="true" />
                            <input autoFocus aria-label="Αναζήτηση λάστιχου" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Αναζήτηση λάστιχου..." className="w-40 bg-transparent text-sm text-slate-900 outline-hidden placeholder:text-slate-400 sm:w-56" />
                            <IconButton icon={X} label="Κλείσιμο αναζήτησης" size="sm" onClick={closeFabSearch} />
                        </form>
                    ) : (
                        <IconButton icon={Search} label="Αναζήτηση λάστιχου" size="lg" bordered className="rounded-full! shadow-lg" onClick={() => setIsFabSearchOpen(true)} />
                    )}
                    <FloatingPrimary icon={Plus} onClick={openCreate}>{isLstxTab ? 'Νέο LSTX' : 'Νέο Λάστιχο'}</FloatingPrimary>
                </FloatingActions>
            </div>
        </ResourceUsageProvider>
    );
}
