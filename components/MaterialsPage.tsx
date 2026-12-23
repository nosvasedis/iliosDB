import Spinner from './ui/Spinner';
import { protectOperation } from '../lib/appUpdates';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { formatNumber } from '../utils/numberFormat';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Collection, Material, MaterialType, GlobalSettings, Mold, Product } from '../types';
import type { PrintLabelItem } from '../features/printing';
import {
    Trash2, Plus, Gem, Box, Activity, Puzzle, Palette, Scroll, Check, Pencil, Copy, Tag, AlertTriangle,
    Download, Minus, X,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useQueryClient, useQuery } from '@tanstack/react-query';
import { api } from '../lib/supabase';
import { useUI } from './UIProvider';
import { formatCurrency } from '../utils/pricingEngine';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import IliosLoader from './ui/IliosLoader';
import { ResourceUsageProvider, ResourceUsageStrip } from './resources/ResourceUsage';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, FilterChip, INPUT, OVERLAY, PageTabs, SearchField, SegmentedControl, TABLE_HEAD, TABLE_ROW } from './ui/kit';
import { StockChange } from './inventory/ui/StockControls';
import { FloatingActions, FloatingPrimary, ResourceSwitch, SearchKey, SortHeader, TOOLBAR_SELECT, ViewSwitch } from './resources/ResourcePageParts';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { getStoneFamily, stoneFamilyLabel, materialResourceTab, isStoneResource, type StoneFamily } from '../features/resources/stoneFamilies';
import { StoneFamilyBadge, StoneFamilyFilters, StoneFamilyHint } from './resources/StoneFamily';
import ProductDetails from './ProductDetails';

const MAT_TYPE_MAP: Record<MaterialType, string> = {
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

/** At or below this quantity a stocked (non-strand) material is flagged. */
const LOW_STOCK_THRESHOLD = 5;

interface Props {
    settings: GlobalSettings;
    products?: Product[];
    skuDetails?: {
        collections: Collection[];
        molds: Mold[];
        setPrintItems: (items: PrintLabelItem[]) => void;
    };
    resourceTab?: 'materials' | 'molds';
    onResourceTabChange?: (tab: 'materials' | 'molds') => void;
}

type StoneSubFilter = 'all' | 'standard' | 'strand';
type QuickFilter = 'low' | 'noWeight' | 'noSupplier' | 'variants';
type SortKey = 'name' | 'cost' | 'stock' | 'value';
type ViewMode = 'grid' | 'table';

interface Supplier { id: string; name: string }

const isStrandMaterial = (m: Material) => m.stones_per_strand !== null && m.stones_per_strand !== undefined;
const variantCount = (m: Material) => Object.keys(m.variant_prices || {}).length;
const stockValue = (m: Material) => (isStrandMaterial(m) ? 0 : (m.stock_qty || 0)) * (m.cost_per_unit || 0);
const isLowStock = (m: Material) => !isStrandMaterial(m) && (m.stock_qty || 0) <= LOW_STOCK_THRESHOLD;
const hasWeight = (m: Material) => m.unit_weight_g !== null && m.unit_weight_g !== undefined;
const formatWeight = (g: number | null | undefined) =>
    g === null || g === undefined ? '—' : `${g.toLocaleString('el-GR', { maximumFractionDigits: 3 })} g`;

const iconFor = (type: MaterialType) =>
    type === MaterialType.Stone ? Gem
        : type === MaterialType.Cord ? Activity
        : type === MaterialType.Component ? Puzzle
        : type === MaterialType.Enamel ? Palette
        : type === MaterialType.Leather ? Scroll
        : Box;

const detectGender = (material: Material): 'men' | 'women' | 'neutral' => {
    const nameLower = material.name.toLowerCase();
    const variantCodes = Object.keys(material.variant_prices || {});
    if (['ανδρ', 'αντρ', 'άντρας'].some(kw => nameLower.includes(kw))) return 'men';
    if (['γυναικ', 'γυναίκα'].some(kw => nameLower.includes(kw))) return 'women';
    const hasMenCode = variantCodes.some(vc => ['KR', 'GSU', 'RSU', 'QN', 'TG', 'IA', 'BSU', 'MA'].includes(vc));
    const hasWomenCode = variantCodes.some(vc => ['SB', 'PAX', 'MAX', 'KAX', 'PCO', 'MCO', 'CO', 'AP', 'AM', 'AZM', 'CI', 'MUL'].includes(vc));
    if (hasMenCode && !hasWomenCode) return 'men';
    if (hasWomenCode && !hasMenCode) return 'women';
    return 'neutral';
};

const badgeTone = (m: Material) => {
    if (m.type !== MaterialType.Stone) return 'bg-slate-100 text-slate-500';
    if (isStrandMaterial(m)) return 'bg-purple-100 text-purple-600';
    const g = detectGender(m);
    return g === 'men' ? 'bg-blue-100 text-blue-600' : g === 'women' ? 'bg-pink-100 text-pink-600' : 'bg-emerald-100 text-emerald-600';
};

const MaterialBadge: React.FC<{ material: Material; size?: 'sm' | 'md' }> = ({ material, size = 'md' }) => {
    const Icon = iconFor(material.type);
    const box = size === 'md' ? 'h-9 w-9 rounded-lg' : 'h-8 w-8 rounded-lg';
    return (
        <div className={`${box} flex shrink-0 items-center justify-center ${badgeTone(material)}`}>
            <Icon size={size === 'md' ? 17 : 15} aria-hidden="true" />
        </div>
    );
};

/** An empty value in the table: present for the eye, silent for the reader. */
const Nothing = () => <span className="text-slate-300" aria-hidden="true">–</span>;

// -- EDITOR (create + edit) --

interface EditorForm {
    name: string;
    description: string;
    type: MaterialType;
    unit: string;
    cost: string;
    stock: string;
    weight: string;
    supplier_id: string;
    isStrand: boolean;
    strandPrice: string;
    stonesPerStrand: string;
}

const toForm = (m: Partial<Material> & { type: MaterialType }): EditorForm => {
    const strand = isStrandMaterial(m as Material);
    const perStrand = m.stones_per_strand || 0;
    return {
        name: m.name || '',
        description: m.description || '',
        type: m.type,
        unit: m.unit || 'Τεμ',
        cost: m.cost_per_unit !== undefined ? String(m.cost_per_unit) : '',
        stock: String(m.stock_qty ?? 0),
        weight: hasWeight(m as Material) ? String(m.unit_weight_g) : '',
        supplier_id: m.supplier_id || '',
        isStrand: strand,
        strandPrice: strand && perStrand > 0 ? String(+((m.cost_per_unit || 0) * perStrand).toFixed(4)) : '',
        stonesPerStrand: strand ? String(perStrand || 1) : '',
    };
};

const parseNum = (v: string) => {
    const n = parseFloat(v.replace(',', '.'));
    return Number.isFinite(n) ? n : NaN;
};

interface EditorProps {
    initial: Material | null;
    defaults: { type: MaterialType; isStrand: boolean };
    /** Prefills a new material (e.g. when duplicating). */
    seed?: Material | null;
    suppliers: Supplier[];
    onClose: () => void;
    onSubmit: (m: Material) => Promise<void>;
    onDelete?: (m: Material) => void;
}

const MaterialEditor: React.FC<EditorProps> = ({ initial, defaults, seed, suppliers, onClose, onSubmit, onDelete }) => {
    const [form, setForm] = useState<EditorForm>(() =>
        initial ? toForm(initial) : seed ? toForm(seed) : { ...toForm({ type: defaults.type }), isStrand: defaults.isStrand, stonesPerStrand: defaults.isStrand ? '1' : '' },
    );
    const [saving, setSaving] = useState(false);
    const [stockDelta, setStockDelta] = useState('');
    useRestartDraft('Στοιχεία υλικού', form, { busy: saving, identity: initial?.id ?? 'new' });
    useEscapeToClose(onClose, saving);

    const set = <K extends keyof EditorForm>(key: K, value: EditorForm[K]) => setForm(prev => ({ ...prev, [key]: value }));

    const strandUnitCost = useMemo(() => {
        const price = parseNum(form.strandPrice);
        const count = parseInt(form.stonesPerStrand, 10);
        return Number.isFinite(price) && count > 0 ? price / count : NaN;
    }, [form.strandPrice, form.stonesPerStrand]);

    const unitCost = form.isStrand ? strandUnitCost : parseNum(form.cost);
    const stockNum = parseInt(form.stock, 10);
    const weightNum = form.weight.trim() === '' ? null : parseNum(form.weight);

    const errors: string[] = [];
    if (!form.name.trim()) errors.push('Συμπληρώστε όνομα.');
    if (!Number.isFinite(unitCost) || unitCost < 0) errors.push(form.isStrand ? 'Συμπληρώστε τιμή σειράς και πέτρες ανά σειρά.' : 'Μη έγκυρο κόστος.');
    if (!form.isStrand && (!Number.isFinite(stockNum) || stockNum < 0)) errors.push('Μη έγκυρο απόθεμα.');
    if (weightNum !== null && (!Number.isFinite(weightNum) || weightNum < 0)) errors.push('Μη έγκυρο βάρος.');

    const applyDelta = (sign: 1 | -1) => {
        const d = parseInt(stockDelta, 10);
        if (!Number.isFinite(d) || d <= 0) return;
        const base = Number.isFinite(stockNum) ? stockNum : 0;
        set('stock', String(Math.max(0, base + sign * d)));
        setStockDelta('');
    };

    const submit = async () => {
        if (saving || errors.length) return;
        setSaving(true);
        const payload: Material = {
            ...(initial || {}),
            id: initial?.id as string,
            name: form.name.trim(),
            description: form.description.trim() || undefined,
            type: form.type,
            unit: form.unit.trim() || 'Τεμ',
            cost_per_unit: +unitCost.toFixed(6),
            stock_qty: form.isStrand ? (initial?.stock_qty ?? 0) : stockNum,
            unit_weight_g: weightNum,
            supplier_id: (form.supplier_id || null) as any,
            stones_per_strand: (form.isStrand ? Math.max(1, parseInt(form.stonesPerStrand, 10) || 1) : null) as any,
            variant_prices: initial?.variant_prices || seed?.variant_prices || {},
        };
        if (!initial) delete (payload as Partial<Material>).id;
        try {
            await onSubmit(payload);
            onClose();
        } catch { /* Parent reports the error; keep the draft. */ }
        finally { setSaving(false); }
    };

    const isStone = form.type === MaterialType.Stone;
    const savedStock = initial && !isStrandMaterial(initial) ? initial.stock_qty || 0 : null;

    return (
        <div className={`fixed inset-0 z-150 flex items-center justify-center ${OVERLAY} p-4`} onMouseDown={e => { if (e.target === e.currentTarget && !saving) onClose(); }}>
            <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="material-editor-title"
                className={`${DIALOG} w-full max-w-xl`}
                onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }}
            >
                <DialogHeader
                    titleId="material-editor-title"
                    icon={iconFor(form.type)}
                    title={initial ? 'Επεξεργασία Υλικού' : 'Νέο Υλικό'}
                    description={initial?.name}
                    onClose={onClose}
                    closeDisabled={saving}
                />

                <div className="custom-scrollbar flex-1 space-y-5 overflow-y-auto p-5">
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Field label="Όνομα" className="sm:col-span-2">
                            <input autoFocus className={INPUT} value={form.name} onChange={e => set('name', e.target.value)} placeholder="π.χ. Ζιργκόν Λευκό 3mm" />
                        </Field>
                        <Field label="Περιγραφή" className="sm:col-span-2">
                            <input className={INPUT} value={form.description} onChange={e => set('description', e.target.value)} placeholder="π.χ. 8mm ματ, facet..." />
                        </Field>
                        <Field label="Κατηγορία">
                            <select
                                className={INPUT}
                                value={form.type}
                                onChange={e => {
                                    const type = e.target.value as MaterialType;
                                    setForm(prev => ({ ...prev, type, isStrand: type === MaterialType.Stone ? prev.isStrand : false }));
                                }}
                            >
                                {TABS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                            </select>
                        </Field>
                        <Field label="Προμηθευτής">
                            <select className={INPUT} value={form.supplier_id} onChange={e => set('supplier_id', e.target.value)}>
                                <option value="">— Χωρίς προμηθευτή —</option>
                                {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                        </Field>
                    </div>

                    {(isStone || isStoneResource({ type: form.type, name: form.name })) && <StoneFamilyHint material={{ type: form.type, name: form.name, stones_per_strand: form.isStrand ? 1 : undefined }} />}

                    <section className="border-t border-slate-200 pt-4">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-sm font-semibold text-slate-900">Κοστολόγηση</h4>
                            {isStone && (
                                <SegmentedControl<'piece' | 'strand'>
                                    size="sm"
                                    label="Τρόπος τιμολόγησης πέτρας"
                                    value={form.isStrand ? 'strand' : 'piece'}
                                    onChange={mode => mode === 'piece'
                                        ? set('isStrand', false)
                                        : setForm(prev => ({
                                            ...prev,
                                            isStrand: true,
                                            stonesPerStrand: prev.stonesPerStrand || '1',
                                            strandPrice: prev.strandPrice || prev.cost,
                                        }))}
                                    options={[
                                        { value: 'piece', label: 'Τιμή ανά πέτρα' },
                                        { value: 'strand', label: 'Πώληση σε σειρά (κορδόνι)' },
                                    ]}
                                />
                            )}
                        </div>
                        {form.isStrand ? (
                            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
                                <Field label="Τιμή / σειρά (€)">
                                    <input inputMode="decimal" className={`${INPUT} text-right tabular-nums`} value={form.strandPrice} onChange={e => set('strandPrice', e.target.value)} placeholder="0,00" />
                                </Field>
                                <Field label="Πέτρες / σειρά">
                                    <input inputMode="numeric" className={`${INPUT} text-right tabular-nums`} value={form.stonesPerStrand} onChange={e => set('stonesPerStrand', e.target.value.replace(/[^0-9]/g, ''))} />
                                </Field>
                                <div className="text-right max-sm:col-span-2">
                                    <div className="mb-1.5 text-xs font-semibold text-slate-600">Ανά πέτρα</div>
                                    <div className="py-1.5 text-lg font-semibold leading-tight tabular-nums text-slate-900">{Number.isFinite(strandUnitCost) ? formatCurrency(strandUnitCost) : '—'}</div>
                                </div>
                            </div>
                        ) : (
                            <div className="grid grid-cols-2 gap-4">
                                <Field label="Κόστος μονάδας (€)">
                                    <input inputMode="decimal" className={`${INPUT} text-right tabular-nums`} value={form.cost} onChange={e => set('cost', e.target.value)} placeholder="0,000" />
                                </Field>
                                <Field label="Μονάδα">
                                    <input className={INPUT} value={form.unit} onChange={e => set('unit', e.target.value)} placeholder="Τεμ" list="material-units" />
                                    <datalist id="material-units">
                                        {['Τεμ', 'm', 'cm', 'g', 'ml', 'Ζεύγος'].map(u => <option key={u} value={u} />)}
                                    </datalist>
                                </Field>
                            </div>
                        )}
                    </section>

                    <section className="grid grid-cols-1 gap-4 border-t border-slate-200 pt-4 sm:grid-cols-2">
                        {!form.isStrand && (
                            <div>
                                <Field label={`Απόθεμα (${form.unit || 'Τεμ'})`}>
                                    <input inputMode="numeric" className={`${INPUT} text-right tabular-nums`} value={form.stock} onChange={e => set('stock', e.target.value.replace(/[^0-9]/g, ''))} />
                                </Field>
                                <div className="mt-2 flex items-center gap-1.5">
                                    <input
                                        inputMode="numeric"
                                        aria-label="Ποσότητα παραλαβής ή ανάλωσης"
                                        className="h-8 w-20 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm tabular-nums outline-hidden transition-colors focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                        placeholder="Ποσότ."
                                        value={stockDelta}
                                        onChange={e => setStockDelta(e.target.value.replace(/[^0-9]/g, ''))}
                                    />
                                    <Button size="sm" icon={Plus} onClick={() => applyDelta(1)}>Παραλαβή</Button>
                                    <Button size="sm" icon={Minus} onClick={() => applyDelta(-1)}>Ανάλωση</Button>
                                </div>
                                {savedStock !== null && Number.isFinite(stockNum) && stockNum !== savedStock && (
                                    <p className="mt-2 text-sm text-slate-600">Απόθεμα <StockChange before={savedStock} after={stockNum} className="ml-1" /></p>
                                )}
                            </div>
                        )}
                        <Field label="Βάρος / μονάδα (g)" hint="Χρησιμοποιείται στον υπολογισμό συνολικού βάρους. Κενό = άγνωστο.">
                            <input inputMode="decimal" className={`${INPUT} text-right tabular-nums`} value={form.weight} onChange={e => set('weight', e.target.value)} placeholder="Άγνωστο" />
                        </Field>
                    </section>

                    {initial && <ResourceUsageStrip variant="field" kind="material" id={initial.id} label={initial.name} />}
                </div>

                <DialogFooter>
                    {initial && onDelete && <IconButton icon={Trash2} label="Διαγραφή" danger onClick={() => onDelete(initial)} disabled={saving} />}
                    <div className="min-w-0 flex-1 text-xs font-medium text-amber-700" role="status">{errors[0] || ''}</div>
                    <Button onClick={onClose} disabled={saving}>Άκυρο</Button>
                    <Button variant="primary" onClick={submit} disabled={saving || errors.length > 0}>
                        {saving ? <Spinner size={16} /> : <Check size={16} aria-hidden="true" />} {initial ? 'Αποθήκευση' : 'Δημιουργία'}
                    </Button>
                </DialogFooter>
            </div>
        </div>
    );
};

// -- CARD --

interface CardProps {
    material: Material;
    supplierName?: string;
    onEdit: (m: Material) => void;
    onDuplicate: (m: Material) => void;
    onEditVariants: (m: Material) => void;
    onQuickStock: (m: Material, delta: number) => void;
}

const MaterialCard: React.FC<CardProps> = ({ material, supplierName, onEdit, onDuplicate, onEditVariants, onQuickStock }) => {
    const strand = isStrandMaterial(material);
    const low = isLowStock(material);
    const variants = variantCount(material);

    return (
        <article className="flex flex-col rounded-2xl border border-slate-200 bg-white transition-colors hover:border-slate-300">
            <div className="flex-1 px-4 pb-3 pt-3.5">
                <div className="flex items-start gap-3">
                    <MaterialBadge material={material} />
                    <div className="min-w-0 flex-1">
                        <button type="button" onClick={() => onEdit(material)} className="block text-left text-sm font-semibold leading-snug text-slate-900 wrap-anywhere hover:underline">
                            {material.name}
                        </button>
                        <p className="line-clamp-2 text-xs text-slate-500" title={material.description || undefined}>{material.description || MAT_TYPE_MAP[material.type] || material.type}</p>
                    </div>
                    <div className="-mr-2 -mt-1 flex shrink-0">
                        <IconButton icon={Copy} label="Αντιγραφή" size="sm" onClick={() => onDuplicate(material)} />
                        <IconButton icon={Pencil} label="Επεξεργασία" size="sm" onClick={() => onEdit(material)} />
                    </div>
                </div>

                <div className="mt-3 flex items-end justify-between gap-3">
                    <div className="min-w-0">
                        <p className="whitespace-nowrap text-lg font-semibold leading-tight tabular-nums text-slate-900">
                            {formatCurrency(strand ? material.cost_per_unit * (material.stones_per_strand || 0) : material.cost_per_unit)}
                            <span className="text-xs font-normal text-slate-500"> / {strand ? 'σειρά' : material.unit}</span>
                        </p>
                        {strand && (
                            <p className="text-xs tabular-nums text-slate-500">{formatNumber(material.stones_per_strand)} πέτρες · {formatCurrency(material.cost_per_unit)} / πέτρα</p>
                        )}
                    </div>
                    {!strand && (
                        <div className="shrink-0 text-right">
                            <p className={`flex items-center justify-end gap-1 text-xs ${low ? 'font-medium text-amber-700' : 'text-slate-500'}`}>
                                {low ? <AlertTriangle size={12} aria-hidden="true" /> : null} {low ? 'Χαμηλό απόθεμα' : 'Απόθεμα'}
                            </p>
                            <QuickStock material={material} low={low} onQuickStock={onQuickStock} />
                        </div>
                    )}
                </div>

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums text-slate-500">
                    <StoneFamilyBadge material={material} />
                    {supplierName && <span className="font-medium text-slate-700">{supplierName}</span>}
                    {hasWeight(material) && <span>{formatWeight(material.unit_weight_g)}</span>}
                    {stockValue(material) > 0 && <span>Αξία {formatCurrency(stockValue(material))}</span>}
                </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-2 py-1">
                <Button variant="quiet" size="sm" icon={Tag} onClick={() => onEditVariants(material)}>
                    Ειδικές τιμές{variants > 0 ? ` (${formatNumber(variants)})` : ''}
                </Button>
                <ResourceUsageStrip variant="inline" kind="material" id={material.id} label={material.name} />
            </div>
        </article>
    );
};

/** Quantity with −1 / +1, the same in cards and table. */
const QuickStock: React.FC<{ material: Material; low: boolean; onQuickStock: (m: Material, delta: number) => void }> = ({ material, low, onQuickStock }) => (
    <span className="inline-flex items-center gap-0.5">
        <IconButton icon={Minus} label="−1" size="sm" onClick={() => onQuickStock(material, -1)} disabled={(material.stock_qty || 0) <= 0} className="h-7 w-7" />
        <span className={`min-w-8 text-center font-semibold tabular-nums ${low ? 'text-amber-700' : 'text-slate-900'}`}>{formatNumber(material.stock_qty || 0)}</span>
        <IconButton icon={Plus} label="+1" size="sm" onClick={() => onQuickStock(material, 1)} className="h-7 w-7" />
    </span>
);

// -- PAGE --

export default function MaterialsPage({ settings, products, skuDetails, resourceTab = 'materials', onResourceTabChange }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();

    const { data: materials, isLoading } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
    const { data: suppliersRaw } = useQuery({ queryKey: ['suppliers'], queryFn: api.getSuppliers });
    const suppliers: Supplier[] = useMemo(() => ((suppliersRaw as Supplier[] | undefined) || []).slice().sort((a, b) => a.name.localeCompare(b.name)), [suppliersRaw]);
    const supplierNames = useMemo(() => new Map(suppliers.map(s => [s.id, s.name])), [suppliers]);

    const [activeTab, setActiveTab] = useState<MaterialType>(MaterialType.Stone);
    const [stoneSubFilter, setStoneSubFilter] = useState<StoneSubFilter>('all');
    const [stoneFamily, setStoneFamily] = useState<StoneFamily | 'all'>('all');
    const [searchTerm, setSearchTerm] = useState('');
    const [supplierFilter, setSupplierFilter] = useState('');
    const [quickFilters, setQuickFilters] = useState<Set<QuickFilter>>(new Set());
    const [sortKey, setSortKey] = useState<SortKey>('name');
    const [sortDir, setSortDir] = useState<1 | -1>(1);
    const [viewMode, setViewMode] = useState<ViewMode>(() => {
        try { return (localStorage.getItem('materials:view') as ViewMode) || 'table'; } catch { return 'table'; }
    });
    useEffect(() => { try { localStorage.setItem('materials:view', viewMode); } catch { /* ignore */ } }, [viewMode]);

    // Editor
    const [editor, setEditor] = useState<{ material: Material | null } | null>(null);
    const [duplicateSeed, setDuplicateSeed] = useState<Material | null>(null);
    const [selectedSku, setSelectedSku] = useState<{ sku: string; variantSuffix?: string } | null>(null);
    const selectedProduct = selectedSku && products?.find(product => product.sku === selectedSku.sku);
    const openProduct = (product: Product, variantSuffix?: string) => {
        setSelectedSku({ sku: product.sku, variantSuffix });
    };

    // Variant modal
    const [activeMaterialForVariants, setActiveMaterialForVariants] = useState<Material | null>(null);
    const [variantPrices, setVariantPrices] = useState<{ code: string; price: string }[]>([]);
    const [savingVariants, setSavingVariants] = useState(false);
    useEscapeToClose(() => setActiveMaterialForVariants(null), !activeMaterialForVariants || savingVariants);
    useRestartDraft('Παραλλαγές υλικού', variantPrices, { enabled: !!activeMaterialForVariants, busy: savingVariants, identity: activeMaterialForVariants?.id });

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

    // "/" focuses search; "N" opens a new material — only when not typing elsewhere.
    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            const t = e.target as HTMLElement;
            if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
            if (editor || activeMaterialForVariants || selectedProduct || e.ctrlKey || e.metaKey || e.altKey) return;
            if (e.key === '/') { e.preventDefault(); searchRef.current?.focus(); }
            if (e.key === 'n' || e.key === 'N') { e.preventDefault(); setEditor({ material: null }); }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [editor, activeMaterialForVariants, selectedProduct]);

    const tabCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        (materials || []).forEach(m => { const tab = materialResourceTab(m); counts[tab] = (counts[tab] || 0) + 1; });
        return counts;
    }, [materials]);

    const categoryMaterials = useMemo(() => (materials || []).filter(m => materialResourceTab(m) === activeTab), [materials, activeTab]);

    const stoneCounts = useMemo(() => {
        const strand = categoryMaterials.filter(isStrandMaterial).length;
        return { all: categoryMaterials.length, strand, standard: categoryMaterials.length - strand };
    }, [categoryMaterials]);

    const filteredMaterials = useMemo(() => {
        const q = searchTerm.trim().toLowerCase();
        const list = categoryMaterials.filter(m => {
            if (activeTab === MaterialType.Stone && stoneSubFilter !== 'all') {
                if ((stoneSubFilter === 'strand') !== isStrandMaterial(m)) return false;
            }
            if (activeTab === MaterialType.Stone && stoneSubFilter === 'standard' && stoneFamily !== 'all' && getStoneFamily(m) !== stoneFamily) return false;
            if (supplierFilter === '__none') { if (m.supplier_id) return false; }
            else if (supplierFilter && m.supplier_id !== supplierFilter) return false;
            if (quickFilters.has('low') && !isLowStock(m)) return false;
            if (quickFilters.has('noWeight') && hasWeight(m)) return false;
            if (quickFilters.has('noSupplier') && m.supplier_id) return false;
            if (quickFilters.has('variants') && variantCount(m) === 0) return false;
            if (q) {
                const haystack = [
                    m.name, m.description, stoneFamilyLabel(getStoneFamily(m)), supplierNames.get(m.supplier_id || ''), ...Object.keys(m.variant_prices || {}),
                ].filter(Boolean).join(' ').toLowerCase();
                if (!q.split(/\s+/).every(token => haystack.includes(token))) return false;
            }
            return true;
        });
        const val = (m: Material): number | string =>
            sortKey === 'cost' ? m.cost_per_unit
                : sortKey === 'stock' ? (isStrandMaterial(m) ? -1 : m.stock_qty || 0)
                : sortKey === 'value' ? stockValue(m)
                : m.name;
        return list.sort((a, b) => {
            const va = val(a), vb = val(b);
            const cmp = typeof va === 'string' ? va.localeCompare(vb as string, 'el') : va - (vb as number);
            return cmp * sortDir || a.name.localeCompare(b.name, 'el');
        });
    }, [categoryMaterials, activeTab, stoneSubFilter, stoneFamily, supplierFilter, quickFilters, searchTerm, sortKey, sortDir, supplierNames]);

    const stats = useMemo(() => ({
        totalValue: categoryMaterials.reduce((acc, m) => acc + stockValue(m), 0),
        low: categoryMaterials.filter(isLowStock).length,
        noWeight: categoryMaterials.filter(m => !hasWeight(m)).length,
        noSupplier: categoryMaterials.filter(m => !m.supplier_id).length,
        withVariants: categoryMaterials.filter(m => variantCount(m) > 0).length,
        grandTotal: (materials || []).reduce((acc, m) => acc + stockValue(m), 0),
    }), [categoryMaterials, materials]);

    const toggleQuick = (f: QuickFilter) => setQuickFilters(prev => {
        const next = new Set(prev);
        next.has(f) ? next.delete(f) : next.add(f);
        return next;
    });

    const activeFilterCount = quickFilters.size + (supplierFilter ? 1 : 0) + (searchTerm ? 1 : 0) + (activeTab === MaterialType.Stone && stoneSubFilter === 'standard' && stoneFamily !== 'all' ? 1 : 0);
    const clearFilters = () => { setQuickFilters(new Set()); setSupplierFilter(''); setSearchTerm(''); setStoneFamily('all'); };

    // Actions
    const handleSubmit = async (m: Material) => {
        try {
            await api.saveMaterial(m);
            await queryClient.invalidateQueries({ queryKey: ['materials'] });
            if (materialResourceTab(m) !== activeTab) setActiveTab(materialResourceTab(m));
            if (isStoneResource(m)) {
                const family = getStoneFamily(m);
                if (stoneSubFilter !== 'all') setStoneSubFilter(family === 'strand' ? 'strand' : 'standard');
                if (stoneFamily !== 'all' && family !== 'strand') setStoneFamily(family || 'all');
            }
            showToast(m.id ? 'Αποθηκεύτηκε.' : 'Το υλικό δημιουργήθηκε.', 'success');
        } catch (e) {
            showToast('Σφάλμα αποθήκευσης.', 'error');
            throw e;
        }
    };

    const handleQuickStock = async (m: Material, delta: number) => {
        const next = Math.max(0, (m.stock_qty || 0) + delta);
        queryClient.setQueryData<Material[]>(['materials'], old => old?.map(x => x.id === m.id ? { ...x, stock_qty: next } : x));
        try {
            await api.saveMaterial({ ...m, stock_qty: next });
        } catch {
            showToast('Σφάλμα ενημέρωσης αποθέματος.', 'error');
        } finally {
            queryClient.invalidateQueries({ queryKey: ['materials'] });
        }
    };

    const handleDuplicate = (m: Material) => {
        const { id: _id, ...rest } = m;
        // The editor opens in "create" mode, prefilled with a copy.
        setDuplicateSeed({ ...rest, stock_qty: 0, name: `${m.name} (αντίγραφο)` } as Material);
        setEditor({ material: null });
    };

    const handleDelete = async (m: Material) => {
        const ok = await confirm({
            title: 'Διαγραφή υλικού',
            message: `Θα διαγραφεί οριστικά το «${m.name}». Προϊόντα που το χρησιμοποιούν στη συνταγή τους θα χάσουν το κόστος του. Συνέχεια;`,
            isDestructive: true,
        });
        if (!ok) return;
        try {
            await protectOperation(async () => {
                const { error } = await supabase.from('materials').delete().eq('id', m.id);
                if (error) throw error;
            });
            queryClient.invalidateQueries({ queryKey: ['materials'] });
            setEditor(null);
            showToast('Διαγράφηκε.', 'info');
        } catch {
            showToast('Σφάλμα διαγραφής.', 'error');
        }
    };

    const handleEditVariants = (m: Material) => {
        setActiveMaterialForVariants(m);
        setVariantPrices(Object.entries(m.variant_prices || {}).map(([code, price]) => ({ code, price: String(price) })));
    };

    const variantIssues = useMemo(() => {
        const seen = new Set<string>();
        const dup = new Set<string>();
        variantPrices.forEach(v => {
            const c = v.code.trim().toUpperCase();
            if (!c) return;
            if (seen.has(c)) dup.add(c);
            seen.add(c);
        });
        return dup;
    }, [variantPrices]);

    const saveVariantPrices = async () => {
        if (!activeMaterialForVariants || savingVariants || variantIssues.size) return;
        const pricesObj: Record<string, number> = {};
        variantPrices.forEach(vp => {
            const price = parseNum(vp.price);
            const code = vp.code.trim().toUpperCase();
            if (code && Number.isFinite(price) && price > 0) pricesObj[code] = price;
        });
        setSavingVariants(true);
        try {
            await protectOperation(async () => {
                const { error } = await supabase.from('materials').update({ variant_prices: pricesObj }).eq('id', activeMaterialForVariants.id);
                if (error) throw error;
            });
            queryClient.invalidateQueries({ queryKey: ['materials'] });
            setActiveMaterialForVariants(null);
            showToast('Ειδικές τιμές αποθηκεύτηκαν.', 'success');
        } catch {
            showToast('Σφάλμα.', 'error');
        } finally {
            setSavingVariants(false);
        }
    };

    const exportCsv = () => {
        const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
        const header = ['Όνομα', 'Περιγραφή', 'Κατηγορία', 'Ομάδα πέτρας', 'Μονάδα', 'Κόστος', 'Πέτρες/Σειρά', 'Απόθεμα', 'Αξία', 'Βάρος (g)', 'Προμηθευτής', 'Ειδικές τιμές'];
        const rows = filteredMaterials.map(m => [
            m.name, m.description, MAT_TYPE_MAP[m.type], stoneFamilyLabel(getStoneFamily(m)), m.unit, m.cost_per_unit.toFixed(4).replace('.', ','),
            m.stones_per_strand ?? '', isStrandMaterial(m) ? '' : m.stock_qty ?? 0, stockValue(m).toFixed(2).replace('.', ','),
            hasWeight(m) ? String(m.unit_weight_g).replace('.', ',') : '', supplierNames.get(m.supplier_id || '') || '',
            Object.entries(m.variant_prices || {}).map(([c, p]) => `${c}:${p}`).join(' '),
        ]);
        const csv = '﻿' + [header, ...rows].map(r => r.map(esc).join(';')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const a = document.createElement('a');
        a.href = url;
        a.download = `ylika-${MAT_TYPE_MAP[activeTab]}-${new Date().toISOString().slice(0, 10)}.csv`;
        a.click();
        URL.revokeObjectURL(url);
    };

    const toggleSort = (key: SortKey) => {
        if (sortKey === key) setSortDir(d => (d === 1 ? -1 : 1));
        else { setSortKey(key); setSortDir(key === 'name' ? 1 : -1); }
    };

    if (isLoading) return <IliosLoader withHeader variant="section" detail="Υλικά" />;

    const openCreate = () => { setDuplicateSeed(null); setEditor({ material: null }); };
    const openEdit = (m: Material) => { setDuplicateSeed(null); setEditor({ material: m }); };
    const isStoneTab = activeTab === MaterialType.Stone;
    const showFamilies = isStoneTab && stoneSubFilter === 'standard';
    /** What is worth opening in this category; an empty one is not offered. */
    const gaps = ([
        { id: 'low', label: `Χαμηλό απόθεμα (έως ${LOW_STOCK_THRESHOLD})`, count: stats.low, dot: 'bg-amber-500' },
        { id: 'noWeight', label: 'Χωρίς βάρος', count: stats.noWeight },
        { id: 'noSupplier', label: 'Χωρίς προμηθευτή', count: stats.noSupplier },
        { id: 'variants', label: 'Με ειδικές τιμές', count: stats.withVariants },
    ] as { id: QuickFilter; label: string; count: number; dot?: string }[]).filter(gap => gap.count > 0 || quickFilters.has(gap.id));
    /** Columns that would hold only dashes for every strand are left out of the table. */
    const strandsOnly = isStoneTab && filteredMaterials.length > 0 && filteredMaterials.every(isStrandMaterial);

    return (
        <ResourceUsageProvider products={products} scopeKey={`${activeTab}:${stoneSubFilter}:${searchTerm}:${viewMode}:${!!activeMaterialForVariants}:${!!editor}`} onOpenProduct={skuDetails ? openProduct : undefined}>
            <div className="flex h-full flex-col space-y-5">
                <DesktopPageHeader
                    ref={headerRef}
                    icon={Gem}
                    title="Αποθήκη Υλικών"
                    subtitle={stats.grandTotal > 0 ? `Αξία κατηγορίας ${formatCurrency(stats.totalValue)} · όλη η αποθήκη ${formatCurrency(stats.grandTotal)}` : undefined}
                    tail={(
                        <>
                            <ResourceSwitch value={resourceTab} onChange={onResourceTabChange} />
                            <HeaderPrimaryButton icon={Plus} onClick={openCreate}>Νέο Υλικό</HeaderPrimaryButton>
                        </>
                    )}
                    below={(
                        <PageTabs<MaterialType>
                            label="Κατηγορία υλικών"
                            value={activeTab}
                            onChange={tab => { setActiveTab(tab); setStoneSubFilter('all'); }}
                            options={TABS.map(tab => ({ value: tab.id, label: tab.label, icon: tab.icon, count: tabCounts[tab.id] || 0 }))}
                        />
                    )}
                />

                <div className="@container space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                        <SearchField
                            ref={searchRef}
                            label="Αναζήτηση ονόματος, περιγραφής, προμηθευτή, κωδικού"
                            placeholder="Όνομα, περιγραφή, προμηθευτής…"
                            value={searchTerm}
                            onChange={setSearchTerm}
                            onKeyDown={e => { if (e.key === 'Escape') setSearchTerm(''); }}
                            trailing={<SearchKey />}
                            className="min-w-40 flex-1"
                        />

                        {/* Side by side when there is room, otherwise a select, so the tools stay on one line. */}
                        {isStoneTab && (
                            <select aria-label="Τρόπος πώλησης πέτρας" value={stoneSubFilter} onChange={e => setStoneSubFilter(e.target.value as StoneSubFilter)} className={`${TOOLBAR_SELECT} @min-[70rem]:hidden`}>
                                <option value="all">Όλες ({formatNumber(stoneCounts.all)})</option>
                                <option value="standard">Συμβατικές ({formatNumber(stoneCounts.standard)})</option>
                                <option value="strand">Κορδόνι ({formatNumber(stoneCounts.strand)})</option>
                            </select>
                        )}
                        {isStoneTab && (
                            <SegmentedControl<StoneSubFilter>
                                className="hidden! @min-[70rem]:inline-flex!"
                                label="Τρόπος πώλησης πέτρας"
                                value={stoneSubFilter}
                                onChange={setStoneSubFilter}
                                options={[
                                    { value: 'all', label: 'Όλες', count: stoneCounts.all },
                                    { value: 'standard', label: 'Συμβατικές', count: stoneCounts.standard },
                                    { value: 'strand', label: 'Κορδόνι', count: stoneCounts.strand },
                                ]}
                            />
                        )}

                        <select aria-label="Προμηθευτής" value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)} className={TOOLBAR_SELECT}>
                            <option value="">Όλοι οι προμηθευτές</option>
                            <option value="__none">— Χωρίς προμηθευτή —</option>
                            {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                        </select>

                        {/* The table sorts from its column titles. */}
                        {viewMode === 'grid' && (
                            <select
                                aria-label="Ταξινόμηση"
                                value={`${sortKey}:${sortDir}`}
                                onChange={e => { const [k, d] = e.target.value.split(':'); setSortKey(k as SortKey); setSortDir(Number(d) as 1 | -1); }}
                                className={TOOLBAR_SELECT}
                            >
                                <option value="name:1">Όνομα (Α→Ω)</option>
                                <option value="name:-1">Όνομα (Ω→Α)</option>
                                <option value="cost:-1">Κόστος ↓</option>
                                <option value="cost:1">Κόστος ↑</option>
                                <option value="stock:1">Απόθεμα ↑</option>
                                <option value="stock:-1">Απόθεμα ↓</option>
                                <option value="value:-1">Αξία ↓</option>
                                <option value="value:1">Αξία ↑</option>
                            </select>
                        )}

                        <IconButton icon={Download} label="Εξαγωγή CSV" bordered onClick={exportCsv} disabled={!filteredMaterials.length} />
                        <ViewSwitch value={viewMode} onChange={setViewMode} />
                    </div>

                    {(showFamilies || activeFilterCount > 0 || gaps.length > 0) && (
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                            {gaps.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Γρήγορα φίλτρα">
                                    {gaps.map(gap => (
                                        <FilterChip key={gap.id} dot={gap.dot} active={quickFilters.has(gap.id)} count={gap.count} onClick={() => toggleQuick(gap.id)}>{gap.label}</FilterChip>
                                    ))}
                                </div>
                            )}
                            {showFamilies && <StoneFamilyFilters value={stoneFamily} onChange={setStoneFamily} materials={categoryMaterials.filter(m => !isStrandMaterial(m))} />}
                            {activeFilterCount > 0 && (
                                <span className="flex items-center gap-2 text-sm tabular-nums text-slate-500" role="status">
                                    {formatNumber(filteredMaterials.length)} από {formatNumber(categoryMaterials.length)} υλικά
                                    <Button variant="quiet" size="sm" icon={X} onClick={clearFilters}>Καθαρισμός φίλτρων ({activeFilterCount})</Button>
                                </span>
                            )}
                        </div>
                    )}
                </div>

                {/* CONTENT */}
                <div className="flex min-h-0 flex-1 flex-col">
                    <div key={`${activeTab}:${viewMode}`} className="flex-1 pb-20 animate-in fade-in slide-in-from-bottom-2 duration-300">
                        {filteredMaterials.length === 0 ? (
                            <EmptyState
                                icon={Box}
                                title={categoryMaterials.length ? 'Κανένα υλικό δεν ταιριάζει στα φίλτρα.' : 'Δεν υπάρχουν υλικά σε αυτή την κατηγορία.'}
                                hint={categoryMaterials.length ? 'Αλλάξτε ή καθαρίστε τα φίλτρα.' : 'Πατήστε «Νέο Υλικό» (ή N) για να προσθέσετε.'}
                            />
                        ) : viewMode === 'grid' ? (
                            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                                {filteredMaterials.map(material => (
                                    <MaterialCard
                                        key={material.id}
                                        material={material}
                                        supplierName={supplierNames.get(material.supplier_id || '')}
                                        onEdit={openEdit}
                                        onDuplicate={handleDuplicate}
                                        onEditVariants={handleEditVariants}
                                        onQuickStock={handleQuickStock}
                                    />
                                ))}
                            </div>
                        ) : (
                            <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                                <table className={`w-full text-sm ${strandsOnly ? 'min-w-[820px]' : 'min-w-[980px]'}`}>
                                    <thead className={TABLE_HEAD}>
                                        <tr>
                                            <SortHeader active={sortKey === 'name'} direction={sortDir} onSort={() => toggleSort('name')} className="pl-4">Υλικό</SortHeader>
                                            <th scope="col" className="px-3 py-2.5 font-semibold">Προμηθευτής</th>
                                            <SortHeader active={sortKey === 'cost'} direction={sortDir} onSort={() => toggleSort('cost')} align="right">Κόστος</SortHeader>
                                            {!strandsOnly && <SortHeader active={sortKey === 'stock'} direction={sortDir} onSort={() => toggleSort('stock')} align="right">Απόθεμα</SortHeader>}
                                            {!strandsOnly && <SortHeader active={sortKey === 'value'} direction={sortDir} onSort={() => toggleSort('value')} align="right">Αξία</SortHeader>}
                                            <th scope="col" className="px-3 py-2.5 text-right font-semibold">Βάρος</th>
                                            <th scope="col" className="px-3 py-2.5 font-semibold">Χρήση</th>
                                            <th scope="col" className="whitespace-nowrap px-3 py-2.5 text-center font-semibold">Ειδ. τιμές</th>
                                            <th scope="col" className="w-28 px-3 py-2.5"><span className="sr-only">Ενέργειες</span></th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {filteredMaterials.map(m => {
                                            const strand = isStrandMaterial(m);
                                            const low = isLowStock(m);
                                            const variants = variantCount(m);
                                            return (
                                                <tr key={m.id} className={TABLE_ROW}>
                                                    <td className="py-2 pl-4 pr-3">
                                                        <button type="button" onClick={() => openEdit(m)} className="group flex items-center gap-3 text-left">
                                                            <MaterialBadge material={m} size="sm" />
                                                            <span className="min-w-0">
                                                                <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                                                    <span className="font-semibold text-slate-900 group-hover:underline">{m.name}</span>
                                                                    {!strandsOnly && <StoneFamilyBadge material={m} />}
                                                                </span>
                                                                <span className="block text-xs text-slate-500">{m.description || MAT_TYPE_MAP[m.type]}</span>
                                                            </span>
                                                        </button>
                                                    </td>
                                                    <td className="px-3 py-2 text-slate-700">{supplierNames.get(m.supplier_id || '') || <Nothing />}</td>
                                                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                                                        <span className="font-semibold text-slate-900">{formatCurrency(m.cost_per_unit)}</span>
                                                        <span className="text-xs text-slate-500"> / {strand ? 'πέτρα' : m.unit}</span>
                                                        {strand && <span className="block text-xs text-slate-500">{formatCurrency(m.cost_per_unit * (m.stones_per_strand || 0))} η σειρά των {formatNumber(m.stones_per_strand)}</span>}
                                                    </td>
                                                    {!strandsOnly && (
                                                        <td className="whitespace-nowrap px-3 py-2 text-right">
                                                            {strand ? <Nothing /> : (
                                                                <span className="inline-flex items-center gap-1">
                                                                    {low && <AlertTriangle size={14} className="text-amber-600" aria-label="Χαμηλό απόθεμα" />}
                                                                    <QuickStock material={m} low={low} onQuickStock={handleQuickStock} />
                                                                </span>
                                                            )}
                                                        </td>
                                                    )}
                                                    {!strandsOnly && <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">{stockValue(m) === 0 ? <Nothing /> : formatCurrency(stockValue(m))}</td>}
                                                    <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-slate-700">{hasWeight(m) ? formatWeight(m.unit_weight_g) : <Nothing />}</td>
                                                    <td className="px-1 py-2"><ResourceUsageStrip variant="inline" kind="material" id={m.id} label={m.name} /></td>
                                                    <td className="px-3 py-2 text-center">
                                                        <Button variant="quiet" size="sm" onClick={() => handleEditVariants(m)} aria-label={`Ειδικές τιμές ${m.name}${variants ? `: ${variants}` : ''}`} title="Ειδικές τιμές">
                                                            {variants ? <span className="tabular-nums text-slate-900">{formatNumber(variants)}</span> : <Plus size={14} className="text-slate-400" aria-hidden="true" />}
                                                        </Button>
                                                    </td>
                                                    <td className="whitespace-nowrap px-2 py-2 text-right">
                                                        <IconButton icon={Copy} label="Αντιγραφή" size="sm" onClick={() => handleDuplicate(m)} />
                                                        <IconButton icon={Pencil} label="Επεξεργασία" size="sm" onClick={() => openEdit(m)} />
                                                        <IconButton icon={Trash2} label="Διαγραφή" size="sm" danger onClick={() => handleDelete(m)} />
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                    <tfoot className="border-t border-slate-200 bg-slate-50 text-sm">
                                        <tr>
                                            <td colSpan={strandsOnly ? 7 : 4} className="py-2.5 pl-4 pr-3 font-medium text-slate-600">Σύνολο ({formatNumber(filteredMaterials.length)})</td>
                                            {!strandsOnly && <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold tabular-nums text-slate-900">{formatCurrency(filteredMaterials.reduce((a, m) => a + stockValue(m), 0))}</td>}
                                            {!strandsOnly && <td colSpan={4} />}
                                        </tr>
                                    </tfoot>
                                </table>
                            </div>
                        )}
                    </div>
                </div>

                {editor && (
                    <MaterialEditor
                        key={editor.material?.id ?? `new:${duplicateSeed?.name ?? ''}`}
                        initial={editor.material}
                        defaults={{ type: duplicateSeed?.type ?? activeTab, isStrand: duplicateSeed ? isStrandMaterial(duplicateSeed) : (activeTab === MaterialType.Stone && stoneSubFilter === 'strand') }}
                        seed={duplicateSeed}
                        suppliers={suppliers}
                        onClose={() => { setEditor(null); setDuplicateSeed(null); }}
                        onSubmit={handleSubmit}
                        onDelete={handleDelete}
                    />
                )}

                {selectedProduct && products && materials && skuDetails && (
                    <ProductDetails
                        key={selectedProduct.sku}
                        product={selectedProduct}
                        initialVariantSuffix={selectedSku?.variantSuffix}
                        allProducts={products}
                        allMaterials={materials}
                        allMolds={skuDetails.molds}
                        collections={skuDetails.collections}
                        settings={settings}
                        setPrintItems={skuDetails.setPrintItems}
                        onClose={() => setSelectedSku(null)}
                        onOpenProduct={openProduct}
                        zIndex={170}
                    />
                )}

                {/* VARIANT PRICING MODAL */}
                {activeMaterialForVariants && (
                    <div className={`fixed inset-0 z-150 flex items-center justify-center ${OVERLAY} p-4`} onMouseDown={e => { if (e.target === e.currentTarget && !savingVariants) setActiveMaterialForVariants(null); }}>
                        <div role="dialog" aria-modal="true" aria-labelledby="material-variants-title" className={`${DIALOG} w-full max-w-lg`}>
                            <DialogHeader
                                titleId="material-variants-title"
                                icon={Tag}
                                title="Ειδικές Τιμές"
                                description={activeMaterialForVariants.name}
                                onClose={() => setActiveMaterialForVariants(null)}
                                closeDisabled={savingVariants}
                            />

                            <div className="flex-1 overflow-y-auto p-5">
                                <p className="text-sm text-slate-500">Βασικό κόστος <strong className="font-semibold tabular-nums text-slate-900">{formatCurrency(activeMaterialForVariants.cost_per_unit)}</strong>. Η ειδική τιμή το αντικαθιστά για τον κωδικό παραλλαγής.</p>
                                {variantPrices.length > 0 && (
                                    <div className="mt-4 grid grid-cols-[minmax(0,1fr)_7rem_4rem_2.25rem] gap-x-2 text-xs font-semibold text-slate-500" aria-hidden="true">
                                        <span>Κωδικός</span><span className="text-right">Τιμή</span><span className="text-right">Διαφορά</span><span />
                                    </div>
                                )}
                                <div className="mt-1.5 space-y-2">
                                    {variantPrices.map((vp, idx) => {
                                        const code = vp.code.trim().toUpperCase();
                                        const dup = code && variantIssues.has(code);
                                        const price = parseNum(vp.price);
                                        const diff = Number.isFinite(price) ? price - activeMaterialForVariants.cost_per_unit : NaN;
                                        return (
                                            <div key={idx} className="grid grid-cols-[minmax(0,1fr)_7rem_4rem_2.25rem] items-center gap-x-2">
                                                <input
                                                    autoFocus={idx === variantPrices.length - 1 && !vp.code}
                                                    aria-label="Κωδικός παραλλαγής"
                                                    placeholder="π.χ. LA"
                                                    value={vp.code}
                                                    onChange={e => setVariantPrices(prev => prev.map((p, i) => i === idx ? { ...p, code: e.target.value.toUpperCase() } : p))}
                                                    className={`${INPUT} font-mono uppercase ${dup ? 'border-amber-500! bg-amber-50!' : ''}`}
                                                />
                                                <div className="relative">
                                                    <input
                                                        inputMode="decimal"
                                                        aria-label={`Τιμή ${code}`}
                                                        value={vp.price}
                                                        onChange={e => setVariantPrices(prev => prev.map((p, i) => i === idx ? { ...p, price: e.target.value } : p))}
                                                        onKeyDown={e => { if (e.key === 'Enter') setVariantPrices(prev => [...prev, { code: '', price: '' }]); }}
                                                        className={`${INPUT} pr-7 text-right tabular-nums`}
                                                    />
                                                    <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-500">€</span>
                                                </div>
                                                <span className={`text-right text-xs font-medium tabular-nums ${!Number.isFinite(diff) || diff === 0 ? 'text-slate-400' : diff > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                                                    {Number.isFinite(diff) && diff !== 0 ? `${diff > 0 ? '+' : ''}${diff.toFixed(2)}` : '—'}
                                                </span>
                                                <IconButton icon={Trash2} label="Αφαίρεση ειδικής τιμής" size="sm" danger onClick={() => setVariantPrices(prev => prev.filter((_, i) => i !== idx))} />
                                            </div>
                                        );
                                    })}
                                    {variantPrices.length === 0 && <p className="py-8 text-center text-sm text-slate-500">Δεν υπάρχουν ειδικές τιμές.</p>}
                                </div>
                                {variantIssues.size > 0 && <p className="mt-3 text-sm font-medium text-amber-700" role="alert">Διπλός κωδικός: {[...variantIssues].join(', ')}</p>}
                                <Button size="sm" icon={Plus} onClick={() => setVariantPrices(prev => [...prev, { code: '', price: '' }])} className="mt-3">Προσθήκη</Button>
                            </div>

                            <DialogFooter>
                                <Button onClick={() => setActiveMaterialForVariants(null)} disabled={savingVariants}>Άκυρο</Button>
                                <Button variant="primary" onClick={saveVariantPrices} disabled={savingVariants || variantIssues.size > 0}>
                                    {savingVariants && <Spinner size={16} />} Αποθήκευση
                                </Button>
                            </DialogFooter>
                        </div>
                    </div>
                )}

                <FloatingActions visible={showFab}>
                    <FloatingPrimary icon={Plus} onClick={openCreate}>Νέο Υλικό</FloatingPrimary>
                </FloatingActions>
            </div>
        </ResourceUsageProvider>
    );
}
