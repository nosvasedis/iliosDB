import ProductPhoto from '../products/ProductPhoto';
import { skuTraitTest } from '../../utils/skuTraits';
import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import StoneCodeText from '../StoneCodeText';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Box, ChevronDown, Factory, Gem, ImageIcon, ListPlus, Plus, SearchX, ShoppingCart, Trash2, X } from 'lucide-react';
import { Supplier, SupplierOrder, SupplierOrderItem, SupplierOrderType, Product } from '../../types';
import { api } from '../../lib/supabase';
import { useUI } from '../UIProvider';
import { useSupplierOrderNeeds, type SupplierOrderGroupedNeed } from '../../hooks/useSupplierOrderNeeds';
import { mergeNeedIntoItems, rebuildSupplierOrderItemFromAllocations } from '../../utils/mergeSupplierNeedIntoOrder';
import { needBreakdownKey } from '../../utils/supplierOrderNeedBreakdown';
import {
    defaultRequirementSelectionIds,
    mergeManyNeedsWithCustomerFilter,
    normCustomerKey,
    purchaseOrderFilterFromTab,
    type PurchaseOrderCustomerFilter,
    type PurchaseOrderFilterTab,
} from '../../utils/supplierOrderCustomerFilter';
import {
    getPurchaseOrderLinePresentation,
    shouldShowPurchaseOrderSizeInput,
} from '../../features/suppliers/purchaseOrderPresentation';
import { supplierOrderItemAllocationQty, supplierOrderItemManualQty } from '../../features/suppliers/purchaseNeedPlanner';
import { validateSupplierOrderDraftLive } from '../../features/suppliers/supplierOrderValidation';
import MobileSheet from './MobileSheet';
import { FIELD_INPUT } from '../customers/customerUi';
import { QtyStepper } from '../inventory/ui/StockControls';
import EmptyState from '../ui/EmptyState';
import { Button, Field, IconButton, PageTabs, SearchField, SegmentedControl } from '../ui/kit';
import PurchaseNeedRow from '../PurchaseNeedRow';
import PurchaseOrderCustomerFilterBar from '../PurchaseOrderCustomerFilterBar';

interface Props {
    supplier: Supplier;
    onClose: () => void;
    initialOrder?: SupplierOrder | null;
}

type SearchResult =
    | { kind: 'Product'; key: string; name: string; sub: string; image?: string | null; item: Product; variantSuffix: string }
    | { kind: 'Material'; key: string; name: string; sub: string; image?: string | null; item: any; variantSuffix?: never };

type BuilderTab = 'add' | 'order';

export default function MobilePurchaseOrderBuilder({ supplier, onClose, initialOrder = null }: Props) {
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const [tab, setTab] = useState<BuilderTab>(initialOrder ? 'order' : 'add');
    /** The order as it opened, to notice unsaved changes. */
    const baseline = useRef(JSON.stringify({ items: initialOrder?.items ?? [], notes: initialOrder?.notes ?? '' }));

    const [items, setItems] = useState<SupplierOrderItem[]>(() => initialOrder?.items ?? []);
    const { productionNeeds, pendingOrderNeeds, unassignedNeeds, isLoading: needsLoading } = useSupplierOrderNeeds(
        supplier,
        items,
        initialOrder?.id,
    );
    const [searchTerm, setSearchTerm] = useState('');
    const [cartSearchTerm, setCartSearchTerm] = useState('');
    const [searchType, setSearchType] = useState<SupplierOrderType>('Product');
    const [notes, setNotes] = useState(() => initialOrder?.notes ?? '');
    const [isSaving, setIsSaving] = useState(false);
    const [conflictingSourceIds, setConflictingSourceIds] = useState<Set<string>>(() => new Set());
    const [productionNeedsOpen, setProductionNeedsOpen] = useState(true);
    const [pendingNeedsOpen, setPendingNeedsOpen] = useState(true);
    const [needBreakdownOpen, setNeedBreakdownOpen] = useState<Record<string, boolean>>({});
    const [customerFilterExpanded, setCustomerFilterExpanded] = useState(false);
    const [customerFilterTab, setCustomerFilterTab] = useState<PurchaseOrderFilterTab>('all');
    const [customerPickKeys, setCustomerPickKeys] = useState<Set<string>>(() => new Set());
    const [rowSelectionMasks, setRowSelectionMasks] = useState<Record<string, string[]>>({});

    const productBySku = useMemo(() => new Map((products || []).map((product) => [product.sku, product])), [products]);
    const totalPieces = useMemo(() => items.reduce((sum, item) => sum + Number(item.quantity || 0), 0), [items]);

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

    const addManyNeeds = (needs: SupplierOrderGroupedNeed[], label: string, keyPrefix: 'prod' | 'pend') => {
        const withProduct = needs.filter((need) => need.product);
        if (withProduct.length === 0) {
            showToast('Δεν υπάρχουν διαθέσιμες γραμμές.', 'error');
            return;
        }
        if (customerFilterTab === 'include_only' && customerPickKeys.size === 0) {
            showToast('Επιλέξτε πελάτες στη λειτουργία "Μόνο..." ή αλλάξτε φίλτρο.', 'error');
            return;
        }
        setItems((previous) => mergeManyNeedsWithCustomerFilter(
            previous,
            withProduct,
            poCustomerFilter,
            rowSelectionMasks,
            (need) => needBreakdownKey(keyPrefix, need),
        ));
        showToast(`${label}: προστέθηκαν ποσότητες.`, 'success');
        setTab('order');
    };

    const searchResults = useMemo<SearchResult[]>(() => {
        const lower = searchTerm.trim().toLowerCase();
        if (!lower) return [];

        if (searchType === 'Material') {
            return (materials || [])
                .filter((material: any) => material.supplier_id === supplier.id && material.name.toLowerCase().includes(lower))
                .slice(0, 10)
                .map((material: any) => ({
                    kind: 'Material',
                    key: material.id,
                    name: material.name,
                    sub: material.type || 'Υλικό',
                    image: material.image_url,
                    item: material,
                }));
        }

        const hasTraits = skuTraitTest(lower);
        const results: SearchResult[] = [];
        (products || []).forEach((product) => {
            if (product.supplier_id !== supplier.id) return;
            if ((hasTraits ? hasTraits({ sku: product.sku, product }) : product.sku.toLowerCase().includes(lower)) && (!product.variants || product.variants.length === 0)) {
                results.push({
                    kind: 'Product',
                    key: product.sku,
                    name: product.sku,
                    sub: product.category,
                    image: product.image_url,
                    item: product,
                    variantSuffix: '',
                });
            }
            product.variants?.forEach((variant) => {
                const fullSku = `${product.sku}${variant.suffix}`;
                if (hasTraits ? hasTraits({ sku: product.sku, suffix: variant.suffix, product }) : fullSku.toLowerCase().includes(lower) || product.sku.toLowerCase().includes(lower)) {
                    results.push({
                        kind: 'Product',
                        key: fullSku,
                        name: fullSku,
                        sub: product.category,
                        image: product.image_url,
                        item: product,
                        variantSuffix: variant.suffix,
                    });
                }
            });
        });
        return results.slice(0, 10);
    }, [materials, products, searchTerm, searchType, supplier.id]);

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
            setSearchTerm('');
            showToast(`Προστέθηκε: ${name}`, 'success');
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
        setSearchTerm('');
        showToast(`Προστέθηκε: ${product.sku}${suffix}`, 'success');
    };

    const updateItem = (index: number, field: 'qty' | 'cost' | 'notes' | 'size', val: any) => {
        setItems((previous) => {
            const updated = [...previous];
            const item = { ...updated[index] };
            if (field === 'qty') {
                const allocated = supplierOrderItemAllocationQty(item);
                const requestedTotal = Math.max(allocated || 1, Number(val) || 1);
                item.manual_quantity = Math.max(0, requestedTotal - allocated);
                item.quantity = allocated + item.manual_quantity;
            }
            else if (field === 'cost') item.unit_cost = Number(val);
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

    useRestartDraft('Παραγγελία προμηθευτή', { items, notes }, { identity: initialOrder?.id, busy: isSaving });

    const handleSave = async () => {
        if (cartSearchTerm.trim() && hiddenItemCount > 0) {
            setCartSearchTerm('');
            setTab('order');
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
                setTab('order');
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

    const requestClose = async () => {
        if (JSON.stringify({ items, notes }) !== baseline.current && !await confirm({
            title: 'Κλείσιμο χωρίς αποθήκευση;',
            message: initialOrder ? 'Οι αλλαγές στην εντολή θα χαθούν.' : 'Η εντολή δεν έχει αποθηκευτεί και θα χαθεί.',
            confirmText: 'Απόρριψη',
            cancelText: 'Συνέχεια επεξεργασίας',
            isDestructive: true,
        })) return;
        onClose();
    };

    const clearItems = async () => {
        if (await confirm({
            title: 'Καθαρισμός εντολής',
            message: `Να αφαιρεθούν και οι ${formatNumber(items.length)} γραμμές;`,
            confirmText: 'Καθαρισμός',
            isDestructive: true,
        })) setItems([]);
    };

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
        return (
            <section>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setOpen((value) => !value)}
                        className="flex min-h-12 min-w-0 flex-1 items-center gap-2 text-left"
                        aria-expanded={open}
                    >
                        <ChevronDown size={18} className={`shrink-0 text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden />
                        <span className="min-w-0">
                            <span className="block text-sm font-semibold text-slate-900">{title} <span className="font-normal tabular-nums text-slate-500">{formatNumber(needs.length)}</span></span>
                            <span className="block text-xs text-slate-500">{subtitle}</span>
                        </span>
                    </button>
                    <Button icon={ListPlus} className="h-11" onClick={onAddAll} aria-label={`Προσθήκη όλων: ${title}`}>Όλα</Button>
                </div>
                {open && (
                    <div className="mt-2 space-y-2">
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
                                    layout="mobile"
                                />
                            );
                        })}
                    </div>
                )}
            </section>
        );
    };

    return (
        <MobileSheet
            tall
            layer="z-110"
            title={initialOrder ? 'Επεξεργασία Εντολής' : 'Νέα Εντολή Αγοράς'}
            description={supplier.name}
            onClose={requestClose}
            closeDisabled={isSaving}
            bodyClassName=""
            toolbar={(
                <PageTabs<BuilderTab>
                    label="Βήματα εντολής"
                    className="shrink-0 px-4 [&>button]:h-12"
                    value={tab}
                    onChange={setTab}
                    options={[
                        { value: 'add', label: 'Προσθήκη ειδών' },
                        { value: 'order', label: 'Εντολή', count: items.length },
                    ]}
                />
            )}
            footer={(
                <>
                    <span className="min-w-0 flex-1 text-sm tabular-nums text-slate-600">
                        <span className="block font-semibold text-slate-900">{formatNumber(totalPieces)} τεμ.</span>
                        {formatCount(items.length, 'είδος', 'είδη')}
                    </span>
                    <Button variant="primary" size="lg" onClick={handleSave} disabled={isSaving || items.length === 0}>
                        {isSaving ? <><Spinner size={18} aria-hidden /> Αποθήκευση…</> : initialOrder ? 'Αποθήκευση αλλαγών' : 'Αποθήκευση εντολής'}
                    </Button>
                </>
            )}
        >
            {tab === 'add' && (
                <div className="space-y-5 p-4">
                    <section className="space-y-2" aria-label="Χειροκίνητη προσθήκη">
                        <SegmentedControl<SupplierOrderType>
                            label="Είδος αναζήτησης"
                            className="flex w-full [&>button]:h-9! [&>button]:flex-1"
                            value={searchType}
                            options={[{ value: 'Product', label: 'Προϊόντα' }, { value: 'Material', label: 'Υλικά' }]}
                            onChange={setSearchType}
                        />
                        <SearchField skuAware
                            size="lg"
                            label="Χειροκίνητη προσθήκη"
                            placeholder={searchType === 'Product' ? 'Προσθήκη κωδικού…' : 'Προσθήκη υλικού…'}
                            value={searchTerm}
                            onChange={setSearchTerm}
                        />
                    </section>

                    {searchTerm ? (
                        searchResults.length === 0 ? (
                            <EmptyState icon={SearchX} variant="plain" size="compact" title="Δεν βρέθηκαν αποτελέσματα." />
                        ) : (
                            <ul className="-mx-4 divide-y divide-slate-100 border-y border-slate-100">
                                {searchResults.map((result) => (
                                    <li key={result.key}>
                                        <button
                                            type="button"
                                            onClick={() => addItem(
                                                result.kind === 'Product'
                                                    ? { product: result.item, variantSuffix: result.variantSuffix }
                                                    : result.item,
                                                result.kind,
                                            )}
                                            className="flex min-h-16 w-full items-center gap-3 px-4 py-2 text-left active:bg-slate-50"
                                        >
                                            <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                                                {result.image ? <ProductPhoto sku={result.name} src={result.image} className="h-full w-full object-cover" alt="" /> : result.kind === 'Material' ? <Box size={16} aria-hidden /> : <Gem size={16} aria-hidden />}
                                            </span>
                                            <span className="min-w-0 flex-1">
                                                <span className={`block truncate text-sm font-semibold text-slate-900 ${result.kind === 'Product' ? 'font-mono' : ''}`}>{result.name}</span>
                                                <span className="block truncate text-xs text-slate-500">{result.sub}</span>
                                            </span>
                                            <Plus size={18} className="shrink-0 text-slate-500" aria-hidden />
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        )
                    ) : (
                        <>
                            <PurchaseOrderCustomerFilterBar
                                uniqueCustomers={uniquePoCustomers}
                                tab={customerFilterTab}
                                onTabChange={setCustomerFilterTab}
                                pickedKeys={customerPickKeys}
                                onTogglePicked={toggleCustomerPick}
                                expanded={customerFilterExpanded}
                                onToggleExpanded={() => setCustomerFilterExpanded((open) => !open)}
                                layout="mobile"
                            />

                            {unassignedNeeds.length > 0 && (
                                <p className="rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-800" role="status">
                                    {formatNumber(unassignedNeeds.length)} ανάγκ{unassignedNeeds.length === 1 ? 'η δεν έχει' : 'ες δεν έχουν'} ορισμένο προμηθευτή και εξαιρέθηκε από την εντολή.
                                </p>
                            )}
                            {needsLoading && (
                                <p className="flex items-center gap-2 text-sm text-slate-500" role="status">
                                    <Spinner size={16} aria-hidden /> Υπολογισμός καθαρών αναγκών…
                                </p>
                            )}

                            {renderNeedSection(
                                'Ανάγκες Παραγωγής',
                                'Παρτίδες που περιμένουν παραλαβή.',
                                productionNeeds,
                                productionNeedsOpen,
                                setProductionNeedsOpen,
                                () => addManyNeeds(productionNeeds, 'Ανάγκες παραγωγής', 'prod'),
                                'prod',
                            )}
                            {renderNeedSection(
                                'Ανάγκες Παραγγελιών',
                                'Εκκρεμή εισαγόμενα είδη πελατών.',
                                pendingOrderNeeds,
                                pendingNeedsOpen,
                                setPendingNeedsOpen,
                                () => addManyNeeds(pendingOrderNeeds, 'Ανάγκες παραγγελιών', 'pend'),
                                'pend',
                            )}

                            {!needsLoading && productionNeeds.length === 0 && pendingOrderNeeds.length === 0 && (
                                <EmptyState icon={Factory} variant="plain" size="compact" title="Δεν υπάρχουν αυτόματες ανάγκες." />
                            )}
                        </>
                    )}
                </div>
            )}

            {tab === 'order' && (
                <>
                    {items.length === 0 ? (
                        <EmptyState
                            icon={ShoppingCart}
                            variant="plain"
                            title="Η εντολή είναι κενή."
                            action={<Button icon={Plus} className="h-11" onClick={() => setTab('add')}>Προσθήκη ειδών</Button>}
                        />
                    ) : (
                        <>
                            <div className="sticky top-0 z-10 space-y-1 border-b border-slate-200 bg-white px-4 pb-1 pt-3">
                                <SearchField size="lg" label="Αναζήτηση μέσα στην εντολή" placeholder="Αναζήτηση μέσα στην εντολή…" value={cartSearchTerm} onChange={setCartSearchTerm} />
                                <div className="flex min-h-11 items-center justify-between gap-2">
                                    <p className="text-xs tabular-nums text-slate-500">
                                        {formatCount(filteredItems.length, 'γραμμή', 'γραμμές')}{hiddenItemCount > 0 ? ` · ${formatNumber(hiddenItemCount)} κρυφές` : ''}
                                    </p>
                                    <Button variant="danger-quiet" className="-mr-3 h-11 px-3" onClick={clearItems}>Καθαρισμός</Button>
                                </div>
                            </div>

                            {filteredItems.length === 0 && (
                                <EmptyState icon={SearchX} variant="plain" size="compact" title="Δεν ταιριάζει καμία γραμμή." />
                            )}

                            <ul className="divide-y divide-slate-200 border-b border-slate-200">
                                {filteredItems.map(({ item, index }) => {
                                    const product = item.item_type === 'Product' ? productBySku.get(item.item_id) : undefined;
                                    const display = getPurchaseOrderLinePresentation(item, product);
                                    const showSizeInput = shouldShowPurchaseOrderSizeInput(product, item);
                                    const allocatedQty = supplierOrderItemAllocationQty(item);
                                    const manualQty = supplierOrderItemManualQty(item);
                                    const hasConflict = !!item.source_allocations?.some((allocation) => conflictingSourceIds.has(allocation.source_id));

                                    return (
                                        <li key={`${item.id}-${index}`} className={`space-y-3 border-l-4 py-3 pl-3 pr-4 ${hasConflict ? 'border-l-red-600 bg-red-50' : 'border-l-transparent'}`}>
                                            <div className="flex items-start gap-3">
                                                <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
                                                    {display.imageUrl ? <ProductPhoto sku={item.item_name} src={display.imageUrl} className="h-full w-full object-cover" alt="" /> : <ImageIcon size={18} aria-hidden />}
                                                </span>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-center gap-1.5">
                                                        <span className={`rounded-md border px-1.5 py-0.5 font-mono text-sm font-semibold ${display.finishStyle}`}>{item.item_name}</span>
                                                        {item.size_info && <span className="text-xs font-semibold text-slate-700">Μέγεθος {item.size_info}</span>}
                                                    </div>
                                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                                                        <span>{display.description}</span>
                                                        {display.stoneCode && <span className={`font-semibold ${display.stoneColor}`}><StoneCodeText code={display.stoneCode} /></span>}
                                                        {display.supplierRef && <span>Ref: <span className="font-mono font-medium text-slate-700">{display.supplierRef}</span></span>}
                                                    </div>
                                                    {item.customer_reference && (
                                                        <p className="mt-0.5 text-xs text-slate-700"><span className="text-slate-500">Πελάτης:</span> {item.customer_reference}</p>
                                                    )}
                                                    {hasConflict && <p className="mt-1 text-xs font-semibold text-red-700">Η ανάγκη άλλαξε ή δεσμεύτηκε σε άλλη εντολή.</p>}
                                                </div>
                                                <IconButton danger size="lg" icon={Trash2} label={`Αφαίρεση ${item.item_name}`} onClick={() => removeItem(index)} className="-mr-2" />
                                            </div>

                                            {!!item.source_allocations?.length && (
                                                <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Δεσμεύσεις">
                                                    {item.source_allocations.map((allocation) => (
                                                        <button
                                                            key={allocation.id}
                                                            type="button"
                                                            aria-label={`Αφαίρεση ανάγκης: ${allocation.customer}, ${formatNumber(allocation.quantity)} τεμ.`}
                                                            onClick={() => removeSourceAllocation(index, allocation.id)}
                                                            className={`inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-lg px-3 text-xs font-medium ${conflictingSourceIds.has(allocation.source_id) ? 'bg-red-100 text-red-800' : 'bg-slate-100 text-slate-700'}`}
                                                        >
                                                            <span className="truncate">{allocation.customer}</span>
                                                            <span className="shrink-0 tabular-nums">· {formatNumber(allocation.quantity)}</span>
                                                            <X size={14} className="shrink-0" aria-hidden />
                                                        </button>
                                                    ))}
                                                </div>
                                            )}

                                            <div className="flex flex-wrap items-end gap-3">
                                                <div>
                                                    <div className="mb-1 text-xs font-medium text-slate-600">
                                                        {allocatedQty > 0 ? `Έξτρα · ${formatNumber(allocatedQty)} δεσμευμένα` : 'Ποσότητα'}
                                                    </div>
                                                    <QtyStepper
                                                        label={`Ποσότητα για ${item.item_name}`}
                                                        min={allocatedQty > 0 ? 0 : 1}
                                                        value={allocatedQty > 0 ? manualQty : item.quantity}
                                                        onChange={(value) => updateItem(index, 'qty', allocatedQty + value)}
                                                    />
                                                </div>
                                                {showSizeInput && (
                                                    <Field label="Μέγεθος" className="w-24">
                                                        <input
                                                            value={item.size_info || ''}
                                                            onChange={(e) => updateItem(index, 'size', e.target.value)}
                                                            disabled={allocatedQty > 0}
                                                            placeholder="54"
                                                            aria-label={`Μέγεθος για ${item.item_name}`}
                                                            className={`${FIELD_INPUT} text-right`}
                                                        />
                                                    </Field>
                                                )}
                                            </div>
                                            <input
                                                value={item.notes || ''}
                                                onChange={(e) => updateItem(index, 'notes', e.target.value)}
                                                placeholder="Σημείωση γραμμής…"
                                                aria-label={`Σημείωση για ${item.item_name}`}
                                                className={FIELD_INPUT}
                                            />
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}

                    <div className="p-4">
                        <Field label="Σημειώσεις εντολής">
                            <textarea
                                value={notes}
                                onChange={(e) => setNotes(e.target.value)}
                                rows={3}
                                className={FIELD_INPUT}
                                placeholder="Σημειώσεις για τον προμηθευτή..."
                            />
                        </Field>
                    </div>
                </>
            )}
        </MobileSheet>
    );
}
