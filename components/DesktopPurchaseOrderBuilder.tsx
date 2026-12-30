import ProductPhoto from './products/ProductPhoto';
import { skuTraitTest } from '../utils/skuTraits';
import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import StoneCodeText from './StoneCodeText';
import { formatCount, formatNumber } from '../utils/numberFormat';
import LiveNumber from './ui/LiveNumber';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
    AlertTriangle,
    Box,
    ChevronDown,
    Gem,
    ImageIcon,
    ListPlus,
    Minus,
    PackageCheck,
    Plus,
    Save,
    Search,
    ShoppingCart,
    Sparkles,
    Trash2,
    X,
} from 'lucide-react';
import { Supplier, SupplierOrder, SupplierOrderItem, SupplierOrderType, Product, Material } from '../types';
import { useSupplierOrderNeeds, type SupplierOrderGroupedNeed } from '../hooks/useSupplierOrderNeeds';
import { api } from '../lib/supabase';
import { useUI } from './UIProvider';
import { mergeNeedIntoItems, rebuildSupplierOrderItemFromAllocations } from '../utils/mergeSupplierNeedIntoOrder';
import { supplierOrderItemAllocationQty, supplierOrderItemManualQty } from '../features/suppliers/purchaseNeedPlanner';
import { needBreakdownKey } from '../utils/supplierOrderNeedBreakdown';
import {
    defaultRequirementSelectionIds,
    mergeManyNeedsWithCustomerFilter,
    normCustomerKey,
    purchaseOrderFilterFromTab,
    type PurchaseOrderCustomerFilter,
    type PurchaseOrderFilterTab,
} from '../utils/supplierOrderCustomerFilter';
import {
    getPurchaseOrderLinePresentation,
    shouldShowPurchaseOrderSizeInput,
} from '../features/suppliers/purchaseOrderPresentation';
import { validateSupplierOrderDraftLive } from '../features/suppliers/supplierOrderValidation';
import PurchaseNeedRow from './PurchaseNeedRow';
import PurchaseOrderCustomerFilterBar from './PurchaseOrderCustomerFilterBar';
import { MATERIAL_TYPE_LABELS } from './suppliers/supplierUi';
import EmptyState from './ui/EmptyState';
import { Button, DIALOG, DialogHeader, IconButton, INPUT, OVERLAY, PageTabs, SearchField, SegmentedControl, StatusPill } from './ui/kit';

interface Props {
    supplier: Supplier;
    onClose: () => void;
    /** When set, builder updates this pending order instead of creating a new one. */
    initialOrder?: SupplierOrder | null;
}

type SourceTab = 'needs' | 'catalog';

type SearchResult =
    | { kind: 'Product'; key: string; name: string; sub: string; image?: string | null; stock?: number; item: Product; variantSuffix: string }
    | { kind: 'Material'; key: string; name: string; sub: string; image?: string | null; stock?: number; item: Material; variantSuffix?: never };

const CATALOG_LIMIT = 60;
/** Small field inside an order line: quiet until it holds something. */
const LINE_INPUT = 'h-8 min-w-0 rounded-lg border px-2 text-xs text-slate-900 outline-hidden transition-colors placeholder:text-slate-500 focus:border-laurel-500 focus:bg-white focus:ring-3 focus:ring-laurel-500/15 disabled:opacity-60';
const lineInput = (filled: boolean) => `${LINE_INPUT} ${filled ? 'border-slate-200 bg-white' : 'border-transparent bg-slate-100 hover:border-slate-200'}`;
const lineKey = (type: SupplierOrderType, name: string) => `${type}:${name}`;

function QtyStepper({ value, min, onChange, label }: { value: number; min: number; onChange: (next: number) => void; label: string }) {
    const button = 'grid h-8 w-7 shrink-0 place-items-center text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-40';
    return (
        <div className="flex items-center overflow-hidden rounded-lg border border-slate-200 bg-white transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15">
            <button type="button" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} className={button} aria-label="Μείωση"><Minus size={13} aria-hidden="true" /></button>
            <input
                type="number"
                min={min}
                value={value}
                aria-label={label}
                onChange={(event) => onChange(Math.max(min, parseInt(event.target.value, 10) || 0))}
                onFocus={(event) => event.target.select()}
                className="h-8 w-10 min-w-0 bg-transparent text-center text-sm font-semibold tabular-nums text-slate-900 outline-hidden [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            />
            <button type="button" onClick={() => onChange(value + 1)} className={button} aria-label="Αύξηση"><Plus size={13} aria-hidden="true" /></button>
        </div>
    );
}

export default function DesktopPurchaseOrderBuilder({ supplier, onClose, initialOrder = null }: Props) {
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();

    const [items, setItems] = useState<SupplierOrderItem[]>(() => initialOrder?.items ?? []);
    const { productionNeeds, pendingOrderNeeds, unassignedNeeds, isLoading: needsLoading } = useSupplierOrderNeeds(
        supplier,
        items,
        initialOrder?.id,
    );
    const [sourceTab, setSourceTab] = useState<SourceTab | null>(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [catalogQty, setCatalogQty] = useState<Record<string, number>>({});
    const [cartSearchTerm, setCartSearchTerm] = useState('');
    const [searchType, setSearchType] = useState<SupplierOrderType>('Product');
    const [notes, setNotes] = useState(() => initialOrder?.notes ?? '');
    const [notesOpen, setNotesOpen] = useState(() => !!initialOrder?.notes);
    const [isSaving, setIsSaving] = useState(false);
    const [conflictingSourceIds, setConflictingSourceIds] = useState<Set<string>>(() => new Set());
    const [productionNeedsOpen, setProductionNeedsOpen] = useState(true);
    const [pendingNeedsOpen, setPendingNeedsOpen] = useState(true);
    const [needBreakdownOpen, setNeedBreakdownOpen] = useState<Record<string, boolean>>({});
    const [customerFilterExpanded, setCustomerFilterExpanded] = useState(false);
    const [customerFilterTab, setCustomerFilterTab] = useState<PurchaseOrderFilterTab>('all');
    const [customerPickKeys, setCustomerPickKeys] = useState<Set<string>>(() => new Set());
    const [rowSelectionMasks, setRowSelectionMasks] = useState<Record<string, string[]>>({});
    const [flashKeys, setFlashKeys] = useState<Set<string>>(() => new Set());
    const searchInputRef = useRef<HTMLInputElement>(null);
    const dialogBusyRef = useRef(false);

    const productBySku = useMemo(() => new Map((products || []).map((product) => [product.sku, product])), [products]);
    const totalPieces = useMemo(() => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0), [items]);
    const needCount = productionNeeds.length + pendingOrderNeeds.length;
    const needPieces = useMemo(
        () => [...productionNeeds, ...pendingOrderNeeds].reduce((sum, need) => sum + need.totalQty, 0),
        [productionNeeds, pendingOrderNeeds],
    );
    // Until the user picks, open on needs when there are any, otherwise on the catalog.
    const activeTab: SourceTab = sourceTab ?? (needsLoading || needCount > 0 ? 'needs' : 'catalog');

    const baseline = useMemo(() => JSON.stringify({ items: initialOrder?.items ?? [], notes: initialOrder?.notes ?? '' }), [initialOrder?.id]);
    const isDirty = useMemo(() => JSON.stringify({ items, notes }) !== baseline, [items, notes, baseline]);

    const inOrderQty = useMemo(() => {
        const map = new Map<string, number>();
        items.forEach((item) => {
            const key = lineKey(item.item_type, item.item_name);
            map.set(key, (map.get(key) || 0) + Number(item.quantity || 0));
        });
        return map;
    }, [items]);

    const poCustomerFilter: PurchaseOrderCustomerFilter = useMemo(
        () => purchaseOrderFilterFromTab(customerFilterTab, customerPickKeys),
        [customerFilterTab, customerPickKeys],
    );

    const uniquePoCustomers = useMemo(() => {
        const m = new Map<string, string>();
        for (const n of [...productionNeeds, ...pendingOrderNeeds]) {
            for (const r of n.requirements) {
                const k = normCustomerKey(r.customer);
                if (!m.has(k)) m.set(k, r.customer.trim() || r.customer);
            }
        }
        return [...m.values()].sort((a, b) => a.localeCompare(b, 'el'));
    }, [productionNeeds, pendingOrderNeeds]);

    useEffect(() => {
        setRowSelectionMasks({});
    }, [customerFilterTab, customerPickKeys]);

    useEffect(() => {
        if (initialOrder) {
            setItems(initialOrder.items.map((item) => ({ ...item })));
            setNotes(initialOrder.notes ?? '');
        }
    }, [initialOrder?.id]);

    useEffect(() => {
        if (activeTab === 'catalog') searchInputRef.current?.focus();
    }, [activeTab, searchType]);

    const flash = (keys: string[]) => {
        if (keys.length === 0) return;
        setFlashKeys(new Set(keys));
        window.setTimeout(() => setFlashKeys(new Set()), 1400);
    };

    const resolveRowMask = (key: string, need: SupplierOrderGroupedNeed): Set<string> => {
        const stored = rowSelectionMasks[key];
        if (stored) {
            const validIds = new Set(need.requirements.map((requirement) => requirement.id));
            return new Set(stored.filter((id) => validIds.has(id)));
        }
        return defaultRequirementSelectionIds(need, poCustomerFilter);
    };

    const setRowMask = (key: string, need: SupplierOrderGroupedNeed, next: Set<string>) => {
        const validIds = new Set(need.requirements.map((requirement) => requirement.id));
        setRowSelectionMasks((previous) => ({
            ...previous,
            [key]: [...next].filter((id) => validIds.has(id)),
        }));
    };

    const toggleCustomerPick = (displayName: string) => {
        const k = normCustomerKey(displayName);
        setCustomerPickKeys((previous) => {
            const next = new Set(previous);
            if (next.has(k)) next.delete(k);
            else next.add(k);
            return next;
        });
    };

    const addNeedGroups = (groups: { needs: SupplierOrderGroupedNeed[]; keyPrefix: 'prod' | 'pend' }[], label: string) => {
        const usable = groups.map((group) => ({ ...group, needs: group.needs.filter((need) => need.product) }));
        if (usable.every((group) => group.needs.length === 0)) {
            showToast('Δεν υπάρχουν διαθέσιμες γραμμές.', 'error');
            return;
        }
        if (customerFilterTab === 'include_only' && customerPickKeys.size === 0) {
            showToast('Επιλέξτε πελάτες στη λειτουργία "Μόνο..." ή αλλάξτε φίλτρο.', 'error');
            return;
        }
        setItems((previous) => usable.reduce(
            (acc, group) => mergeManyNeedsWithCustomerFilter(
                acc,
                group.needs,
                poCustomerFilter,
                rowSelectionMasks,
                (need) => needBreakdownKey(group.keyPrefix, need),
            ),
            previous,
        ));
        flash(usable.flatMap((group) => group.needs.map((need) => lineKey('Product', `${need.product!.sku}${need.variant}`))));
        showToast(`${label}: οι ποσότητες προστέθηκαν με βάση το φίλτρο πελατών.`, 'success');
    };

    const searchResults = useMemo<SearchResult[]>(() => {
        const lower = searchTerm.trim().toLowerCase();

        if (searchType === 'Material') {
            return (materials || [])
                .filter((material) => material.supplier_id === supplier.id)
                .filter((material) => !lower || material.name.toLowerCase().includes(lower) || material.description?.toLowerCase().includes(lower))
                .sort((a, b) => a.name.localeCompare(b.name, 'el'))
                .map((material) => ({
                    kind: 'Material' as const,
                    key: material.id,
                    name: material.name,
                    sub: material.description || MATERIAL_TYPE_LABELS[material.type] || material.type || 'Υλικό',
                    image: (material as Material & { image_url?: string | null }).image_url,
                    stock: material.stock_qty,
                    item: material,
                }));
        }

        const hasTraits = skuTraitTest(lower);
        const results: SearchResult[] = [];
        (products || [])
            .filter((product) => product.supplier_id === supplier.id)
            .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }))
            .forEach((product) => {
                const skuMatch = !lower || (hasTraits ? !product.variants?.length && hasTraits({ sku: product.sku, product }) : product.sku.toLowerCase().includes(lower) || !!product.supplier_sku?.toLowerCase().includes(lower));
                if (!product.variants || product.variants.length === 0) {
                    if (skuMatch) {
                        results.push({
                            kind: 'Product',
                            key: product.sku,
                            name: product.sku,
                            sub: product.category,
                            image: product.image_url,
                            stock: product.stock_qty,
                            item: product,
                            variantSuffix: '',
                        });
                    }
                    return;
                }
                product.variants.forEach((variant) => {
                    const fullSku = `${product.sku}${variant.suffix}`;
                    if (skuMatch || (hasTraits ? hasTraits({ sku: product.sku, suffix: variant.suffix, product }) : fullSku.toLowerCase().includes(lower) || variant.description?.toLowerCase().includes(lower))) {
                        results.push({
                            kind: 'Product',
                            key: fullSku,
                            name: fullSku,
                            sub: variant.description || product.category,
                            image: product.image_url,
                            stock: variant.stock_qty,
                            item: product,
                            variantSuffix: variant.suffix,
                        });
                    }
                });
            });

        return results;
    }, [materials, products, searchTerm, searchType, supplier.id]);
    const visibleResults = searchResults.slice(0, CATALOG_LIMIT);

    const catalogCounts = useMemo(() => ({
        Product: (products || []).filter((product) => product.supplier_id === supplier.id).length,
        Material: (materials || []).filter((material) => material.supplier_id === supplier.id).length,
    }), [products, materials, supplier.id]);

    const filteredItems = useMemo(() => {
        const q = cartSearchTerm.trim().toLowerCase();
        return items
            .map((item, index) => ({ item, index }))
            .filter(({ item }) => {
                if (!q) return true;
                const product = item.item_type === 'Product' ? productBySku.get(item.item_id) : undefined;
                return [
                    item.item_name,
                    item.item_id,
                    item.notes,
                    item.customer_reference,
                    item.size_info,
                    product?.supplier_sku,
                    product?.category,
                ]
                    .filter(Boolean)
                    .some((value) => String(value).toLowerCase().includes(q));
            });
    }, [cartSearchTerm, items, productBySku]);
    const hiddenItemCount = items.length - filteredItems.length;

    const addItem = (
        item: any,
        type: SupplierOrderType,
        qty: number = 1,
        variantSuffix: string = '',
        size: string = '',
        addOptions?: { requirements?: { customer: string }[] },
    ) => {
        if (type === 'Material') {
            const id = item.id;
            const name = item.name;
            setItems((previous) => {
                const existingIdx = previous.findIndex((line) => line.item_name === name && line.item_type === type && (line.size_info || '') === '');
                if (existingIdx >= 0) {
                    const updated = [...previous];
                    updated[existingIdx] = {
                        ...updated[existingIdx],
                        quantity: updated[existingIdx].quantity + qty,
                        total_cost: 0,
                    };
                    return updated;
                }
                return [
                    ...previous,
                    {
                        id: crypto.randomUUID(),
                        item_type: type,
                        item_id: id,
                        item_name: name,
                        quantity: qty,
                        unit_cost: 0,
                        total_cost: 0,
                    },
                ];
            });
            flash([lineKey('Material', name)]);
            showToast(`Προστέθηκε: ${name} × ${formatNumber(qty)}`, 'success');
            return;
        }

        const product: Product | undefined =
            item?.product && typeof item.product.sku === 'string'
                ? item.product
                : typeof item?.sku === 'string'
                  ? item
                  : undefined;

        if (!product?.sku) {
            showToast('Το προϊόν δεν βρέθηκε.', 'error');
            return;
        }

        const suffix = item.variantSuffix !== undefined ? item.variantSuffix : variantSuffix;
        const finalSize = item.size !== undefined ? item.size : size;

        setItems((previous) =>
            mergeNeedIntoItems(
                previous,
                {
                    variant: suffix,
                    size: finalSize || undefined,
                    cordColor: item.cordColor,
                    enamelColor: item.enamelColor,
                    totalQty: qty,
                    product,
                    requirements: addOptions?.requirements,
                },
                'Product',
            ),
        );
        flash([lineKey('Product', `${product.sku}${suffix}`)]);
        showToast(`Προστέθηκε: ${product.sku}${suffix} × ${formatNumber(qty)}`, 'success');
    };

    const addSearchResult = (result: SearchResult) => {
        const qty = catalogQty[result.key] || 1;
        if (result.kind === 'Product') addItem({ product: result.item, variantSuffix: result.variantSuffix }, 'Product', qty);
        else addItem(result.item, 'Material', qty);
        setCatalogQty((previous) => {
            const next = { ...previous };
            delete next[result.key];
            return next;
        });
    };

    const updateItem = (index: number, field: 'qty' | 'notes' | 'size', val: any) => {
        setItems((previous) => {
            const updated = [...previous];
            const item = { ...updated[index] };
            if (field === 'qty') {
                const allocated = supplierOrderItemAllocationQty(item);
                const requestedTotal = Math.max(allocated || 1, Number(val) || 1);
                item.manual_quantity = Math.max(0, requestedTotal - allocated);
                item.quantity = allocated + item.manual_quantity;
            }
            else if (field === 'notes') item.notes = val;
            else if (field === 'size') item.size_info = String(val).trim() || undefined;
            item.total_cost = 0;
            updated[index] = item;
            return updated;
        });
    };

    const removeItem = (index: number) => setItems((previous) => previous.filter((_, i) => i !== index));

    const removeSourceAllocation = (index: number, allocationId: string) => setItems((previous) => {
        const next = [...previous];
        const item = { ...next[index], source_allocations: (next[index].source_allocations || []).filter((allocation) => allocation.id !== allocationId) };
        const rebuilt = rebuildSupplierOrderItemFromAllocations(item);
        if (rebuilt.quantity <= 0) return previous.filter((_, itemIndex) => itemIndex !== index);
        next[index] = rebuilt;
        return next;
    });

    const clearItems = async () => {
        dialogBusyRef.current = true;
        try {
            const yes = await confirm({ title: 'Καθαρισμός εντολής', message: `Να αφαιρεθούν και οι ${formatNumber(items.length)} γραμμές;`, confirmText: 'Καθαρισμός', isDestructive: true });
            if (yes) setItems([]);
        } finally {
            dialogBusyRef.current = false;
        }
    };

    useRestartDraft('Παραγγελία προμηθευτή', { items, notes }, { identity: initialOrder?.id, busy: isSaving });

    const requestClose = useCallback(async () => {
        if (isSaving || dialogBusyRef.current) return;
        if (isDirty) {
            dialogBusyRef.current = true;
            try {
                const yes = await confirm({
                    title: 'Κλείσιμο χωρίς αποθήκευση;',
                    message: initialOrder ? 'Οι αλλαγές στην εντολή θα χαθούν.' : 'Η εντολή δεν έχει αποθηκευτεί και θα χαθεί.',
                    confirmText: 'Απόρριψη',
                    cancelText: 'Συνέχεια επεξεργασίας',
                    isDestructive: true,
                });
                if (!yes) return;
            } finally {
                dialogBusyRef.current = false;
            }
        }
        onClose();
    }, [confirm, initialOrder, isDirty, isSaving, onClose]);

    const handleSave = async () => {
        if (isSaving) return;
        if (cartSearchTerm.trim() && hiddenItemCount > 0) {
            setCartSearchTerm('');
            showToast(`Εμφανίστηκαν ${formatNumber(hiddenItemCount)} κρυφές γραμμές. Ελέγξτε τις και πατήστε ξανά αποθήκευση.`, 'info');
            return;
        }
        if (items.length === 0) {
            showToast('Η εντολή είναι κενή.', 'error');
            return;
        }

        setIsSaving(true);
        try {
            const conflicts = await validateSupplierOrderDraftLive({
                supplierId: supplier.id,
                items,
                currentSupplierOrderId: initialOrder?.id,
            });
            if (conflicts.length > 0) {
                setConflictingSourceIds(new Set(conflicts.map((conflict) => conflict.sourceId)));
                showToast(`${formatNumber(conflicts.length)} ανάγκ${conflicts.length === 1 ? 'η άλλαξε' : 'ες άλλαξαν'} ή δεσμεύτηκε αλλού. Ελέγξτε τις κόκκινες γραμμές.`, 'error');
                return;
            }
            setConflictingSourceIds(new Set());
            if (initialOrder) {
                await api.updateSupplierOrder({
                    ...initialOrder,
                    items,
                    notes,
                    total_amount: 0,
                });
                queryClient.invalidateQueries({ queryKey: ['supplier_orders'] });
                showToast('Η εντολή ενημερώθηκε.', 'success');
            } else {
                await api.saveSupplierOrder({
                    id: crypto.randomUUID(),
                    supplier_id: supplier.id,
                    supplier_name: supplier.name,
                    created_at: new Date().toISOString(),
                    status: 'Pending',
                    total_amount: 0,
                    items,
                    notes,
                });
                queryClient.invalidateQueries({ queryKey: ['supplier_orders'] });
                showToast('Η εντολή δημιουργήθηκε.', 'success');
            }
            onClose();
        } catch (error: any) {
            showToast(error?.message || 'Σφάλμα κατά την αποθήκευση.', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    // Escape closes (with the unsaved-changes guard); Ctrl/Cmd+Enter or Ctrl/Cmd+S saves.
    const saveRef = useRef(handleSave);
    saveRef.current = handleSave;
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (dialogBusyRef.current) return;
            if (event.key === 'Escape' && !event.defaultPrevented) {
                event.preventDefault();
                requestClose();
            } else if ((event.ctrlKey || event.metaKey) && (event.key === 'Enter' || event.key.toLowerCase() === 's')) {
                event.preventDefault();
                saveRef.current();
            }
        };
        document.addEventListener('keydown', onKeyDown);
        return () => document.removeEventListener('keydown', onKeyDown);
    }, [requestClose]);

    const conflictLineCount = items.filter((item) => item.source_allocations?.some((allocation) => conflictingSourceIds.has(allocation.source_id))).length;

    const renderNeedSection = (
        title: string,
        subtitle: string,
        needs: SupplierOrderGroupedNeed[],
        open: boolean,
        setOpen: React.Dispatch<React.SetStateAction<boolean>>,
        onAddAll: () => void,
        keyPrefix: 'prod' | 'pend',
    ) => {
        if (needs.length === 0) return null;
        const pieces = needs.reduce((sum, need) => sum + need.totalQty, 0);

        return (
            <section className="border-t border-slate-200">
                <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-4 py-2">
                    <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-w-0 flex-1 items-center gap-2 text-left" aria-expanded={open}>
                        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
                        <span className="min-w-0">
                            <span className="block text-sm font-semibold text-slate-900">{title}</span>
                            <span className="block truncate text-xs tabular-nums text-slate-500">
                                {formatCount(needs.length, 'κωδικός', 'κωδικοί')} · {formatNumber(pieces)} τεμ. · {subtitle}
                            </span>
                        </span>
                    </button>
                    <Button size="sm" icon={ListPlus} onClick={onAddAll} aria-label={`Όλα: ${title}`}>Όλα</Button>
                </div>
                {open && (
                    <div className="divide-y divide-slate-100">
                        {needs.map((need) => {
                            const key = needBreakdownKey(keyPrefix, need);
                            return (
                                <PurchaseNeedRow
                                    key={key}
                                    need={need}
                                    expanded={!!needBreakdownOpen[key]}
                                    onToggleBreakdown={() => setNeedBreakdownOpen((previous) => ({ ...previous, [key]: !previous[key] }))}
                                    selectedRequirementIds={resolveRowMask(key, need)}
                                    onSelectionChange={(next) => setRowMask(key, need, next)}
                                    onAddFiltered={(qty, requirements) =>
                                        addItem(need, 'Product', qty, need.variant, need.size, { requirements })
                                    }
                                    onNotifyZero={() => showToast('Επιλέξτε τουλάχιστον μία γραμμή ποσότητας.', 'error')}
                                    layout="desktop"
                                />
                            );
                        })}
                    </div>
                )}
            </section>
        );
    };

    return (
        <div className={`fixed inset-0 z-110 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div role="dialog" aria-modal="true" aria-labelledby="po-builder-title" className={`${DIALOG} h-[94vh] w-full max-w-368`}>
                <DialogHeader
                    titleId="po-builder-title"
                    icon={ShoppingCart}
                    title={initialOrder ? `Επεξεργασία Εντολής #${initialOrder.id.slice(0, 6).toUpperCase()}` : 'Νέα Εντολή Αγοράς'}
                    description={supplier.name}
                    actions={isDirty ? <StatusPill tone="warning">Μη αποθηκευμένη</StatusPill> : undefined}
                    onClose={requestClose}
                />

                {/* Two zones, as in the order builder: where lines come from, and the running order with its total. */}
                <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 lg:grid-cols-[minmax(0,1fr)_minmax(25rem,29rem)] lg:grid-rows-[minmax(0,1fr)] 2xl:grid-cols-[minmax(0,1fr)_minmax(31rem,36rem)]">
                    {/* Sources */}
                    <section className="flex min-h-0 min-w-0 flex-col" aria-label="Προσθήκη ειδών">
                        <PageTabs<SourceTab>
                            label="Πηγή ειδών"
                            value={activeTab}
                            onChange={setSourceTab}
                            className="shrink-0 px-4 pt-1"
                            options={[
                                { value: 'needs', label: 'Έξυπνες ανάγκες', icon: Sparkles, count: needsLoading ? undefined : needCount },
                                { value: 'catalog', label: 'Κατάλογος προμηθευτή', icon: Search, count: catalogCounts.Product + catalogCounts.Material },
                            ]}
                        />

                        {activeTab === 'needs' ? (
                            <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                                <div className="space-y-3 p-4 empty:hidden">
                                    {needCount > 0 && (
                                        <div className="flex flex-wrap items-center justify-between gap-3">
                                            <p className="text-sm text-slate-600">
                                                <span className="font-semibold tabular-nums text-slate-900">{formatCount(needCount, 'ανάγκη', 'ανάγκες')} · {formatCount(needPieces, 'τεμάχιο', 'τεμάχια')}</span> για αυτόν τον προμηθευτή
                                            </p>
                                            <Button
                                                icon={ListPlus}
                                                onClick={() => addNeedGroups([
                                                    { needs: productionNeeds, keyPrefix: 'prod' },
                                                    { needs: pendingOrderNeeds, keyPrefix: 'pend' },
                                                ], 'Όλες οι ανάγκες')}
                                            >
                                                Προσθήκη όλων
                                            </Button>
                                        </div>
                                    )}
                                    <PurchaseOrderCustomerFilterBar
                                        uniqueCustomers={uniquePoCustomers}
                                        tab={customerFilterTab}
                                        onTabChange={setCustomerFilterTab}
                                        pickedKeys={customerPickKeys}
                                        onTogglePicked={toggleCustomerPick}
                                        expanded={customerFilterExpanded}
                                        onToggleExpanded={() => setCustomerFilterExpanded((open) => !open)}
                                        layout="desktop"
                                    />
                                    {unassignedNeeds.length > 0 && (
                                        <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-800">
                                            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                                            <span>{formatNumber(unassignedNeeds.length)} ανάγκ{unassignedNeeds.length === 1 ? 'η δεν έχει' : 'ες δεν έχουν'} ορισμένο προμηθευτή και εξαιρέθηκε από την εντολή.</span>
                                        </p>
                                    )}
                                    {needsLoading && (
                                        <p className="flex items-center gap-2 text-sm text-slate-500" role="status">
                                            <Spinner size={16} aria-hidden="true" /> Υπολογισμός καθαρών αναγκών…
                                        </p>
                                    )}
                                    {!needsLoading && needCount === 0 && (
                                        <EmptyState
                                            icon={PackageCheck}
                                            variant="plain"
                                            title="Όλες οι ανάγκες έχουν καλυφθεί."
                                            hint="Δεν υπάρχουν ανοιχτές ανάγκες παραγωγής ή παραγγελιών για αυτόν τον προμηθευτή."
                                            action={<Button icon={Search} onClick={() => setSourceTab('catalog')}>Άνοιγμα καταλόγου</Button>}
                                        />
                                    )}
                                </div>
                                {renderNeedSection(
                                    'Ανάγκες Παραγωγής',
                                    'παρτίδες σε αναμονή',
                                    productionNeeds,
                                    productionNeedsOpen,
                                    setProductionNeedsOpen,
                                    () => addNeedGroups([{ needs: productionNeeds, keyPrefix: 'prod' }], 'Ανάγκες παραγωγής'),
                                    'prod',
                                )}
                                {renderNeedSection(
                                    'Ανάγκες Παραγγελιών',
                                    'εκκρεμή εισαγόμενα',
                                    pendingOrderNeeds,
                                    pendingNeedsOpen,
                                    setPendingNeedsOpen,
                                    () => addNeedGroups([{ needs: pendingOrderNeeds, keyPrefix: 'pend' }], 'Ανάγκες παραγγελιών'),
                                    'pend',
                                )}
                            </div>
                        ) : (
                            <div className="flex min-h-0 flex-1 flex-col">
                                <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-100 p-4">
                                    <SegmentedControl<SupplierOrderType>
                                        label="Είδος καταλόγου"
                                        value={searchType}
                                        onChange={setSearchType}
                                        options={[
                                            { value: 'Product', label: 'Προϊόντα', icon: Gem, count: catalogCounts.Product },
                                            { value: 'Material', label: 'Υλικά', icon: Box, count: catalogCounts.Material },
                                        ]}
                                    />
                                    <SearchField skuAware
                                        ref={searchInputRef}
                                        className="min-w-56 flex-1"
                                        label={searchType === 'Product' ? 'Αναζήτηση προϊόντος' : 'Αναζήτηση υλικού'}
                                        placeholder={searchType === 'Product' ? 'Κωδικός, παραλλαγή ή κωδικός προμηθευτή…' : 'Όνομα υλικού…'}
                                        title="Enter: προσθήκη του πρώτου"
                                        value={searchTerm}
                                        onChange={(next) => { setSearchTerm(next); if (!next) searchInputRef.current?.focus(); }}
                                        onKeyDown={(event) => {
                                            if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey && visibleResults[0]) {
                                                event.preventDefault();
                                                addSearchResult(visibleResults[0]);
                                                setSearchTerm('');
                                            }
                                        }}
                                    />
                                    <p className="w-full text-xs text-slate-500">Enter: προσθήκη του πρώτου</p>
                                </div>
                                <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                                    {catalogCounts[searchType] === 0 ? (
                                        <EmptyState
                                            icon={searchType === 'Product' ? Gem : Box}
                                            variant="plain"
                                            title={searchType === 'Product' ? 'Κανένα προϊόν δεν συνδέεται με αυτόν τον προμηθευτή.' : 'Κανένα υλικό δεν συνδέεται με αυτόν τον προμηθευτή.'}
                                            hint={searchType === 'Product' ? 'Συνδέστε προϊόντα από την καρτέλα «Προϊόντα» του προμηθευτή.' : 'Ορίστε τον προμηθευτή από τη σελίδα Υλικών.'}
                                        />
                                    ) : visibleResults.length === 0 ? (
                                        <EmptyState icon={Search} variant="plain" size="compact" title={`Δεν βρέθηκαν αποτελέσματα για «${searchTerm}».`} />
                                    ) : (
                                        <>
                                            <div className="divide-y divide-slate-100">
                                                {visibleResults.map((result) => {
                                                    const already = inOrderQty.get(lineKey(result.kind, result.name)) || 0;
                                                    const qty = catalogQty[result.key] || 1;
                                                    return (
                                                        <div key={result.key} className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-slate-50">
                                                            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                                                                {result.image ? <ProductPhoto sku={result.name} src={result.image} loading="lazy" className="h-full w-full object-cover" alt="" /> : result.kind === 'Material' ? <Box size={16} aria-hidden="true" /> : <Gem size={16} aria-hidden="true" />}
                                                            </span>
                                                            <span className="min-w-0 flex-1">
                                                                <span className={`block truncate text-sm font-semibold text-slate-900 ${result.kind === 'Product' ? 'font-mono' : ''}`} title={result.name}>{result.name}</span>
                                                                <span className="block truncate text-xs text-slate-500">{result.sub}</span>
                                                            </span>
                                                            {already > 0 && <StatusPill tone="success">Στην εντολή: {formatNumber(already)}</StatusPill>}
                                                            <span className="w-20 shrink-0 text-right text-xs tabular-nums">
                                                                {result.stock !== undefined && result.stock !== null && (
                                                                    <span className={result.stock > 0 ? 'text-slate-500' : 'font-semibold text-red-700'}>Απόθ. {formatNumber(result.stock)}</span>
                                                                )}
                                                            </span>
                                                            <QtyStepper label={`Ποσότητα ${result.name}`} value={qty} min={1} onChange={(next) => setCatalogQty((previous) => ({ ...previous, [result.key]: next }))} />
                                                            <IconButton size="sm" bordered icon={Plus} label={`Προσθήκη ${result.name}`} onClick={() => addSearchResult(result)} />
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                            {searchResults.length > CATALOG_LIMIT && (
                                                <p className="border-t border-slate-100 px-4 py-3 text-center text-xs text-slate-500">
                                                    +{formatNumber(searchResults.length - CATALOG_LIMIT)} ακόμη — περιορίστε την αναζήτηση.
                                                </p>
                                            )}
                                        </>
                                    )}
                                </div>
                            </div>
                        )}
                    </section>

                    {/* The running order */}
                    <section className="flex min-h-0 min-w-0 flex-col border-slate-200 max-lg:border-t lg:border-l" aria-label="Περιεχόμενα εντολής">
                        <div className="shrink-0 space-y-3 border-b border-slate-200 px-4 py-3">
                            <div className="flex min-h-8 items-center justify-between gap-3">
                                <h3 className="font-display text-lg font-bold text-slate-900">
                                    Περιεχόμενα εντολής
                                    {hiddenItemCount > 0 && <span className="ml-2 text-xs font-normal tabular-nums text-slate-500">{formatNumber(hiddenItemCount)} κρυφές</span>}
                                </h3>
                                {items.length > 0 && <Button size="sm" variant="danger-quiet" icon={Trash2} onClick={clearItems}>Καθαρισμός</Button>}
                            </div>
                            {(items.length > 3 || cartSearchTerm) && (
                                <SearchField label="Αναζήτηση μέσα στην εντολή" placeholder="Αναζήτηση μέσα στην εντολή..." value={cartSearchTerm} onChange={setCartSearchTerm} />
                            )}
                            {conflictLineCount > 0 && (
                                <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">
                                    <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                                    <span>{formatNumber(conflictLineCount)} γραμμ{conflictLineCount === 1 ? 'ή χρειάζεται' : 'ές χρειάζονται'} έλεγχο: κάποιες ανάγκες άλλαξαν ή δεσμεύτηκαν αλλού. Αφαιρέστε τις κόκκινες δεσμεύσεις και αποθηκεύστε ξανά.</span>
                                </p>
                            )}
                        </div>

                        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
                            <div className="divide-y divide-slate-100">
                            {filteredItems.map(({ item, index }) => {
                                const product = item.item_type === 'Product' ? productBySku.get(item.item_id) : undefined;
                                const display = getPurchaseOrderLinePresentation(item, product);
                                const showSizeInput = shouldShowPurchaseOrderSizeInput(product, item);
                                const allocatedQty = supplierOrderItemAllocationQty(item);
                                const manualQty = supplierOrderItemManualQty(item);
                                const hasConflict = !!item.source_allocations?.some((allocation) => conflictingSourceIds.has(allocation.source_id));
                                const flashing = flashKeys.has(lineKey(item.item_type, item.item_name));

                                return (
                                    <div
                                        key={`${item.id}-${index}`}
                                        className={`px-4 py-3 transition-colors duration-500 ${hasConflict ? 'bg-red-50 ring-1 ring-inset ring-red-300' : flashing ? 'bg-emerald-50' : ''}`}
                                    >
                                        <div className="flex items-start gap-3">
                                            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                                                {display.imageUrl ? <ProductPhoto sku={item.item_name} src={display.imageUrl} className="h-full w-full object-cover" alt="" /> : item.item_type === 'Material' ? <Box size={18} aria-hidden="true" /> : <ImageIcon size={18} aria-hidden="true" />}
                                            </span>
                                            <div className="min-w-0 flex-1">
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                    <span className={`rounded-md border px-1.5 py-0.5 font-mono text-sm font-semibold ${display.finishStyle}`}>{item.item_name}</span>
                                                    {item.size_info && <span className="text-xs font-semibold text-slate-700">Μέγεθος {item.size_info}</span>}
                                                </div>
                                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                                                    <span>{display.description}</span>
                                                    {display.stoneCode && <span className={`font-semibold ${display.stoneColor}`}><StoneCodeText code={display.stoneCode} /></span>}
                                                    {display.supplierRef && <span>Ref: <span className="font-mono font-medium text-slate-700">{display.supplierRef}</span></span>}
                                                </div>
                                            </div>
                                            <div className="flex shrink-0 flex-col items-end gap-1">
                                                <QtyStepper
                                                    label={`${allocatedQty > 0 ? 'Έξτρα ποσότητα' : 'Ποσότητα'} ${item.item_name}`}
                                                    value={allocatedQty > 0 ? manualQty : item.quantity}
                                                    min={allocatedQty > 0 ? 0 : 1}
                                                    onChange={(next) => updateItem(index, 'qty', allocatedQty + next)}
                                                />
                                                {allocatedQty > 0 && (
                                                    <span className="text-xs tabular-nums text-slate-500">
                                                        έξτρα · σύνολο <span className="font-semibold text-slate-900">{formatNumber(item.quantity)}</span>
                                                    </span>
                                                )}
                                            </div>
                                            <IconButton size="sm" icon={X} label="Αφαίρεση είδους" danger onClick={() => removeItem(index)} className="-ml-1 -mr-2" />
                                        </div>

                                        {!!item.source_allocations?.length && (
                                            <div className="mt-2 flex flex-wrap items-center gap-1.5 pl-14">
                                                <span className="text-xs text-slate-500">Δεσμεύσεις</span>
                                                {item.source_allocations.map((allocation) => (
                                                    <button
                                                        key={allocation.id}
                                                        type="button"
                                                        onClick={() => removeSourceAllocation(index, allocation.id)}
                                                        title="Αφαίρεση αυτής της ανάγκης από την εντολή"
                                                        className={`inline-flex min-h-6 max-w-full items-center gap-1 rounded-md px-2 text-left text-xs font-medium tabular-nums transition-colors hover:bg-red-100 hover:text-red-700 ${conflictingSourceIds.has(allocation.source_id) ? 'bg-red-700 text-white' : 'bg-slate-100 text-slate-700'}`}
                                                    >
                                                        <span className="truncate">{allocation.customer}</span> · {formatNumber(allocation.quantity)} <X size={12} className="shrink-0" aria-hidden="true" />
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                        {!item.source_allocations?.length && item.customer_reference && (
                                            <p className="mt-1.5 pl-14 text-xs text-slate-700"><span className="text-slate-500">Πελάτης:</span> {item.customer_reference}</p>
                                        )}

                                        <div className="mt-2 flex gap-2 pl-14">
                                            {showSizeInput && (
                                                <input
                                                    value={item.size_info || ''}
                                                    onChange={(e) => updateItem(index, 'size', e.target.value)}
                                                    disabled={allocatedQty > 0}
                                                    placeholder="Μέγεθος"
                                                    aria-label={`Μέγεθος για ${item.item_name}`}
                                                    className={`w-20 shrink-0 ${lineInput(!!item.size_info)}`}
                                                />
                                            )}
                                            <input
                                                value={item.notes || ''}
                                                onChange={(e) => updateItem(index, 'notes', e.target.value)}
                                                placeholder="Σημείωση γραμμής…"
                                                aria-label={`Σημείωση για ${item.item_name}`}
                                                className={`flex-1 ${lineInput(!!item.notes)}`}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                            </div>

                            {items.length === 0 && (
                                <EmptyState
                                    icon={ShoppingCart}
                                    variant="plain"
                                    title="Η εντολή είναι κενή."
                                    hint={needCount > 0 ? 'Ξεκινήστε με «Προσθήκη όλων» από τις έξυπνες ανάγκες ή επιλέξτε είδη από τον κατάλογο.' : 'Επιλέξτε είδη από τον κατάλογο του προμηθευτή.'}
                                />
                            )}
                            {items.length > 0 && filteredItems.length === 0 && (
                                <EmptyState
                                    icon={Search}
                                    variant="plain"
                                    size="compact"
                                    title="Δεν ταιριάζει καμία γραμμή με την αναζήτηση."
                                    action={<Button size="sm" onClick={() => setCartSearchTerm('')}>Καθαρισμός αναζήτησης</Button>}
                                />
                            )}
                        </div>

                        {/* Notes, total and save: always in view */}
                        <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-4 py-3">
                            <button type="button" onClick={() => setNotesOpen((open) => !open)} aria-expanded={notesOpen} className="flex w-full min-w-0 items-center gap-1.5 text-left text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900">
                                <span className="shrink-0">Σημειώσεις εντολής</span>
                                {notes.trim() && !notesOpen && <span className="min-w-0 truncate font-normal text-slate-500">— {notes}</span>}
                                <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform ${notesOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                            </button>
                            {notesOpen && (
                                <textarea
                                    autoFocus={!notes}
                                    aria-label="Σημειώσεις εντολής"
                                    value={notes}
                                    onChange={(e) => setNotes(e.target.value)}
                                    rows={2}
                                    placeholder="Γενικές σημειώσεις για τον προμηθευτή (εμφανίζονται στην εκτύπωση)…"
                                    className={`mt-2 resize-none ${INPUT}`}
                                />
                            )}
                            <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-200 pt-2.5">
                                <div className="min-w-0">
                                    <div className="text-xs font-semibold text-slate-600">Σύνολο</div>
                                    <div className="flex flex-wrap items-baseline gap-x-2">
                                        <span className="text-2xl font-semibold leading-tight tracking-tight tabular-nums text-slate-900"><LiveNumber value={totalPieces} suffix=" τεμ." /></span>
                                        <span className="text-sm tabular-nums text-slate-500">{formatCount(items.length, 'γραμμή', 'γραμμές')}</span>
                                    </div>
                                </div>
                                <Button variant="primary" onClick={handleSave} disabled={isSaving || items.length === 0} title="Αποθήκευση (Ctrl+Enter)">
                                    {isSaving ? <Spinner size={16} /> : <Save size={16} aria-hidden="true" />}
                                    {initialOrder ? 'Αποθήκευση αλλαγών' : 'Δημιουργία εντολής'}
                                </Button>
                            </div>
                        </div>
                    </section>
                </div>
            </div>
        </div>
    );
}
