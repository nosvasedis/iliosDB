import Spinner from '../ui/Spinner';
import { useOpenRequest } from '../../features/navigation/openRequest';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { lazyWithChunkRecovery } from '../../lib/chunkLoadRecovery';
import CustomerPhoneFields from '../customers/CustomerPhoneFields';
import CustomerVatStatusAlert from '../customers/CustomerVatStatusAlert';
import { useCustomerVatLookup } from '../customers/useCustomerVatLookup';
import CustomerVatProfileSuggestion from '../customers/CustomerVatProfileSuggestion';
import { isRetailCustomerOrder, getOrderCustomerName } from '../../utils/orderCustomer';
import OrderCustomerName from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';

import React, { Suspense, useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, INTERNAL_CUSTOMER_ID, RETAIL_CUSTOMER_ID } from '../../lib/supabase';
import { isReservedCustomerName, isSystemCustomerId } from '../../utils/retailConstants';
import { ChevronRight, Gift, Globe, List, Map as MapIcon, Phone, Plus, Save, Search, ShoppingBag, SlidersHorizontal, Store, UserPlus, Users, Warehouse, X } from 'lucide-react';
import MobileScreenHeader from './MobileScreenHeader';
import { Customer, Supplier, SupplierOrder, VatRegime, OrderStatus } from '../../types';
import { useUI } from '../UIProvider';
import { formatCurrency } from '../../utils/pricingEngine';
import { getNextNamedayForName } from '../../utils/namedays';
import { formatGreekDate } from '../../utils/deliveryLabels';
import MobileSupplierDetails from './MobileSupplierDetails';
import { extractRetailClientFromNotes } from '../../utils/retailNotes';
import { ordersRepository } from '../../features/orders';
import { useCustomers, useOrdersWithItems } from '../../hooks/api/useOrders';
import { useSuppliers } from '../../hooks/api/useSuppliers';
import MobileCustomerDetails from './MobileCustomerDetails';
import CustomerPurchaseFilter, { purchaseFilterSummary } from '../customers/CustomerPurchaseFilter';
import { CustomerProfileEditor } from '../customers/customerProfileUi';
import { useAssortmentIndex } from '../customers/useCustomerTerritory';
import { EMPTY_PURCHASE_FILTER, evaluatePurchaseFilter, getCustomerAssortment, type PurchaseFilter } from '../../features/customers/customerAssortment';
import { cleanCustomerProfile, collectCustomerTags, readCustomerProfile } from '../../features/customers/customerProfile';
import CustomerVatExemptionFields from '../CustomerVatExemptionFields';
import { useCustomerDirectory } from '../customers/useCustomerDirectory';
import CustomerRegionFilter from '../customers/CustomerRegionFilter';
import CustomerCategoryFilter from '../customers/CustomerCategoryFilter';
import { ActivityBadge, CustomerAvatar, FIELD_INPUT, RegionPill } from '../customers/customerUi';
import {
    matchesCustomerSearch,
    matchesCategory,
    countRegions,
    hasCategorySelection,
    EMPTY_CATEGORY_SELECTION,
    type CategorySelection,
    matchesEntryRegion,
    regionFilterLabel,
    type CustomerDirectoryEntry,
    type RegionFilterKey,
} from '../../features/customers/customerLocation';
import { CountryMismatchHint, CountrySelect, CustomerBranchesEditor, OverseasVatSuggestion, withCustomerCountry } from '../customers/customerProfileFields';
import { isDomesticCountry } from '../../features/customers/customerLocation';
import { isInspectionModeActive } from '../../lib/inspectionMode';
import { PARTY_KIND_META } from '../finance/financeUi';
import type { FinancePartyKind } from '../../features/finance/types';
import { countSupplierKinds } from '../suppliers/supplierUi';
import { SupplierAvatar, SupplierKindBadge } from '../suppliers/SupplierCard';
import { supplierContactPerson } from '../suppliers/supplierUi';
import { customerPhones } from '../../features/customers/customerPhones';
import EmptyState from '../ui/EmptyState';
import { Button, Field, FilterChip, MetricStrip, ProgressBar, SearchField, SegmentedControl } from '../ui/kit';
import MobileSheet from './MobileSheet';

const telHref = (number: string) => `tel:${number.replace(/\([^)]*\)/g, '').replace(/[^+\d]/g, '')}`;

/** An applied filter: a tap removes it. */
function AppliedFilter({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
    return (
        <button type="button" onClick={onRemove} className="inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-laurel-50 px-3 text-xs font-semibold text-slate-900">
            <span className="sr-only">Αφαίρεση φίλτρου: </span>
            {children}
            <X size={14} className="text-slate-500" aria-hidden />
        </button>
    );
}

function CallLink({ number, name }: { number: string; name: string }) {
    return (
        <a href={telHref(number)} aria-label={`Κλήση: ${name}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-600 active:bg-slate-200/60">
            <Phone size={18} aria-hidden />
        </a>
    );
}

function StatSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="border-t border-slate-200 pt-5">
            <h3 className="mb-3 text-sm font-semibold text-slate-900">{title}</h3>
            {children}
        </section>
    );
}

const CustomersMap = lazyWithChunkRecovery(() => import('../customers/CustomersMap'));

interface Props {
    mode: 'customers' | 'suppliers';
    onPrintSupplierOrder?: (order: SupplierOrder) => void;
}

export default function MobileCustomers({ mode, onPrintSupplierOrder }: Props) {
    const { data: customers } = useCustomers();
    const { data: suppliers } = useSuppliers();
    const { data: orders } = useOrdersWithItems();
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();

    // Internal search state still needed
    const [search, setSearch] = useState('');
    const [supplierKind, setSupplierKind] = useState<FinancePartyKind | 'all'>('all');
    const supplierKindCounts = useMemo(() => countSupplierKinds(suppliers), [suppliers]);

    // Edit/Create State
    const [isEditing, setIsEditing] = useState(false);
    const [editType, setEditType] = useState<'customer' | 'supplier'>(mode === 'customers' ? 'customer' : 'supplier');
    const [editData, setEditData] = useState<any>(null); // Polymorphic object
    const vatLookup = useCustomerVatLookup<Customer>(setEditData);
    const { isSearching: isSearchingAfm, evidence: vatLookupEvidence } = vatLookup;

    // Supplier Detail View
    const [viewSupplier, setViewSupplier] = useState<Supplier | null>(null);
    const [viewCustomer, setViewCustomer] = useState<Customer | null>(null);
    const [showRetailStats, setShowRetailStats] = useState(false);

    // Region filter + map (customers mode)
    const { directory, saveLocation, canEditLocation } = useCustomerDirectory(customers, orders);
    const [regionSelection, setRegionSelection] = useState<RegionFilterKey[]>([]);
    const [customerView, setCustomerView] = useState<'list' | 'map'>('list');
    const [showRegionSheet, setShowRegionSheet] = useState(false);
    const [categories, setCategories] = useState<CategorySelection>(EMPTY_CATEGORY_SELECTION);
    const directoryById = useMemo(() => new Map(directory.map(e => [e.customer.id, e])), [directory]);
    const assortmentIndex = useAssortmentIndex({ enabled: mode === 'customers' });
    const [purchaseFilter, setPurchaseFilter] = useState<PurchaseFilter>(EMPTY_PURCHASE_FILTER);
    const draft = useRestartDraft('Στοιχεία επαφής', editData, { enabled: isEditing, identity: editData?.id });
    const [isSaving, setIsSaving] = useState(false);

    const purchaseMatches = useMemo(
        () => (assortmentIndex && purchaseFilter.items.length ? evaluatePurchaseFilter(assortmentIndex, purchaseFilter) : null),
        [assortmentIndex, purchaseFilter],
    );
    const tagSuggestions = useMemo(() => collectCustomerTags(customers), [customers]);
    // Region and category panels each count within the other's selection (plus search / Αγορές).
    const baseScoped = useMemo(() => directory.filter(e => !e.isSystem && matchesCustomerSearch(e, search)
        && (!purchaseMatches || purchaseMatches.get(e.customer.id)?.matched)), [directory, search, purchaseMatches]);
    const regionScoped = useMemo(() => baseScoped.filter(e => matchesEntryRegion(e, regionSelection)), [baseScoped, regionSelection]);
    const regionCounts = useMemo(() => countRegions(baseScoped.filter(e => matchesCategory(e, categories))), [baseScoped, categories]);
    const filteredEntries = useMemo<CustomerDirectoryEntry[]>(() => regionScoped.filter(e => matchesCategory(e, categories)), [regionScoped, categories]);
    const toggleRegionChip = (key: RegionFilterKey) =>
        setRegionSelection(prev => (prev.includes(key) ? prev.filter(k => k !== key) : [...prev, key]));
    const handleSaveLocation = async (customerId: string, coords: readonly [number, number] | null, branchId?: string | null) => {
        try {
            await saveLocation(customerId, coords, branchId);
            showToast(coords ? 'Η θέση αποθηκεύτηκε.' : 'Επαναφορά στην αυτόματη θέση.', 'success');
        } catch (e) {
            showToast('Η αποθήκευση της θέσης απέτυχε.', 'error');
            throw e;
        }
    };

    // Calculate customer stats (Total Spent Net, etc.)
    const customerStats = useMemo(() => {
        if (!orders) return {};
        const stats: Record<string, number> = {};
        orders.forEach(o => {
            // Net Value = Total / (1 + VAT)
            const netValue = o.total_price / (1 + (o.vat_rate ?? 0.24));
            const cid = o.customer_id;
            if (cid) {
                stats[cid] = (stats[cid] || 0) + netValue;
            }
        });
        return stats;
    }, [orders]);

    const filteredList = useMemo(() => {
        if (mode === 'customers') {
            if (!customers) return [];
            const system = regionSelection.length === 0 && !hasCategorySelection(categories) && !purchaseMatches
                ? directory.filter(e => e.isSystem && matchesCustomerSearch(e, search)).map(e => e.customer)
                : [];
            return [...system, ...filteredEntries.map(e => e.customer)]
                .sort((a, b) => a.full_name.localeCompare(b.full_name, 'el', { sensitivity: 'base' }));
        } else {
            if (!suppliers) return [];
            return suppliers.filter(s =>
                (supplierKind === 'all' || (s.kind || 'supplier') === supplierKind) && (
                    s.name.toLowerCase().includes(search.toLowerCase()) ||
                    s.contact_person?.toLowerCase().includes(search.toLowerCase()))
            );
        }
    }, [customers, suppliers, mode, search, supplierKind, directory, filteredEntries, regionSelection, categories, purchaseMatches]);

    const retailStats = useMemo(() => {
        if (!orders || !editData || editData.id !== RETAIL_CUSTOMER_ID) return null;
        const customerOrders = orders.filter(o => o.status !== OrderStatus.Cancelled && isRetailCustomerOrder(o)).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        const totalSpent = customerOrders.reduce((acc, o) => acc + o.total_price / (1 + (o.vat_rate ?? 0.24)), 0);
        const orderCount = customerOrders.length;
        const avgOrderValue = orderCount > 0 ? totalSpent / orderCount : 0;
        const totalItems = customerOrders.reduce((sum, o) => sum + o.items.reduce((acc, item) => acc + (item.quantity || 0), 0), 0);
        // Jewellery kinds from the shared assortment index (same as the desktop card).
        const prefData = (assortmentIndex ? getCustomerAssortment(assortmentIndex, RETAIL_CUSTOMER_ID, 'all').kinds : [])
            .slice(0, 5)
            .map(kind => ({ name: kind.label, count: kind.qty, value: kind.net, percentage: kind.share }));

        const latestOrder = customerOrders[0];
        const oldestOrder = customerOrders[customerOrders.length - 1];
        let activeMonths = 0;
        if (latestOrder && oldestOrder) {
            activeMonths = Math.max(1, Math.round((new Date(latestOrder.created_at).getTime() - new Date(oldestOrder.created_at).getTime()) / (1000 * 60 * 60 * 24 * 30)));
        }

        const clientMap: Record<string, { name: string; orderCount: number; totalRevenue: number }> = {};
        customerOrders.forEach(o => {
            const label = getOrderCustomerName(o);
            if (!clientMap[label]) clientMap[label] = { name: label, orderCount: 0, totalRevenue: 0 };
            clientMap[label].orderCount += 1;
            clientMap[label].totalRevenue += o.total_price / (1 + (o.vat_rate ?? 0.24));
        });
        const topClients = Object.values(clientMap).sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, 8);

        const recentOrders = customerOrders.slice(0, 5).map(o => ({
            order: o,
            retailClientLabel: extractRetailClientFromNotes(o.notes).retailClientLabel
        }));

        return { totalSpent, orderCount, avgOrderValue, totalItems, latestOrder, activeMonths, prefData, topClients, recentOrders };
    }, [orders, editData, assortmentIndex]);

    const handleCreate = () => {
        setEditType(mode === 'customers' ? 'customer' : 'supplier');
        const newData = mode === 'customers' ? {
            id: crypto.randomUUID(),
            full_name: '',
            phone: '',
            email: '',
            address: '',
            vat_number: '',
            notes: '',
            vat_rate: VatRegime.Standard,
            created_at: new Date().toISOString()
        } : {
            id: crypto.randomUUID(),
            name: '',
            contact_person: '',
            phone: '',
            email: '',
            address: '',
            notes: ''
        };
        setEditData(newData);
        setIsEditing(true);
    };

    const handleItemClick = (item: any) => {
        if (mode === 'suppliers') {
            setViewSupplier(item);
        } else {
            setEditType('customer');
            setEditData({ ...item });
            if (item.id === RETAIL_CUSTOMER_ID) {
                setShowRetailStats(true);
            } else {
                setViewCustomer(item);
            }
        }
    };

    useOpenRequest('customer', mode === 'customers' && !!customers && !!orders, ({ id }) => {
        const customer = customers?.find(c => c.id === id);
        if (customer) handleItemClick(customer);
    });
    useOpenRequest('new-customer', mode === 'customers', handleCreate);

    const handleSave = async () => {
        if (editType === 'customer' && !editData.full_name.trim()) { showToast('Το όνομα είναι υποχρεωτικό', 'error'); return; }
        if (editType === 'customer' && editData.vat_rate === 0 && !editData.vat_exemption_category) { showToast('Επιλέξτε την πραγματική αιτία απαλλαγής ΦΠΑ.', 'error'); return; }
        if (editType === 'supplier' && !editData.name.trim()) { showToast('Η επωνυμία είναι υποχρεωτική', 'error'); return; }

        setIsSaving(true);
        try {
            if (editType === 'customer') {
                // Determine if this is an update by checking the list
                const isExisting = customers?.some(c => c.id === editData.id);
                if (!isExisting && isReservedCustomerName(editData.full_name)) {
                    showToast(`Το όνομα '${editData.full_name.trim()}' είναι δεσμευμένο από το σύστημα.`, "error");
                    return;
                }
                if (isExisting && isSystemCustomerId(editData.id)) {
                    showToast("Οι καρτέλες του συστήματος είναι μόνο για ανάγνωση.", "error");
                    return;
                }
                if (!(await vatLookup.confirmSave(editData.vat_number))) return;
                const payload = { ...editData } as Customer;
                if (payload.profile !== undefined) {
                    payload.profile = cleanCustomerProfile(payload.profile ?? {});
                    const original = customers?.find(c => c.id === payload.id);
                    if ((!original || original.profile === undefined) && Object.keys(payload.profile).length === 0) delete payload.profile;
                }
                if (isExisting) await ordersRepository.updateCustomer(payload.id, payload);
                else await ordersRepository.saveCustomer(payload);
                queryClient.invalidateQueries({ queryKey: ['customers'] });
            } else {
                await api.saveSupplier(editData);
                queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            }
            setIsEditing(false);
            showToast("Αποθηκεύτηκε επιτυχώς.", "success");
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!editData.id) return;
        if (await confirm({ title: 'Διαγραφή', message: 'Είστε σίγουροι;', isDestructive: true })) {
            try {
                if (editType === 'customer') await ordersRepository.deleteCustomer(editData.id);
                else await api.deleteSupplier(editData.id);

                queryClient.invalidateQueries({ queryKey: [editType === 'customer' ? 'customers' : 'suppliers'] });
                setIsEditing(false);
                showToast("Διαγράφηκε.", "success");
            } catch (e) {
                showToast("Σφάλμα διαγραφής.", "error");
            }
        }
    };

    const handleAfmLookup = async () => {
        await vatLookup.lookup(editData.vat_number);
    };


    const closeForm = async () => {
        if (draft?.dirty && !(await confirm({
            title: 'Απόρριψη αλλαγών;',
            message: 'Τα στοιχεία που συμπληρώσατε δεν έχουν αποθηκευτεί.',
            confirmText: 'Απόρριψη',
            cancelText: 'Συνέχεια συμπλήρωσης',
            isDestructive: true,
        }))) return;
        setIsEditing(false);
    };

    const isRetailSystemCustomer = editType === 'customer' && editData?.id === RETAIL_CUSTOMER_ID;
    const isCustomerForm = editType === 'customer';
    const formName = editData ? (isCustomerForm ? editData.full_name : editData.name) || '' : '';
    const isExistingRecord = Boolean(editData && (isCustomerForm ? customers : suppliers)?.some((entry: Customer | Supplier) => entry.id === editData.id));
    const isLoading = mode === 'customers' ? !customers : !suppliers;

    const purchaseActive = purchaseFilter.items.length > 0;
    const clearPurchaseFilter = () => setPurchaseFilter({ ...EMPTY_PURCHASE_FILTER, window: purchaseFilter.window });
    const hasFilters = Boolean(search) || (mode === 'customers'
        ? regionSelection.length > 0 || hasCategorySelection(categories) || purchaseActive
        : supplierKind !== 'all');
    const clearFilters = () => {
        setSearch('');
        setSupplierKind('all');
        setRegionSelection([]);
        setCategories(EMPTY_CATEGORY_SELECTION);
        setPurchaseFilter(EMPTY_PURCHASE_FILTER);
    };

    // Memoised: the form is a sheet over this list, and typing in it must not redraw every row.
    const rows = useMemo(() => filteredList.map((item: any) => {
        const isSystem = mode === 'customers' && isSystemCustomerId(item.id);
        const entry = mode === 'customers' && !isSystem ? directoryById.get(item.id) : undefined;
        const phones = mode === 'customers' ? customerPhones(item) : null;
        const phone = isSystem ? '' : (phones ? phones.mobile_phone || phones.landline_phone || phones.phone_unclassified : item.phone || '').split(' / ')[0];
        const contactPerson = mode === 'suppliers' ? supplierContactPerson(item) : null;
        return (
            <li key={item.id} className="flex items-center pr-2">
                <button type="button" onClick={() => handleItemClick(item)} className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 pr-2 text-left active:bg-slate-50">
                    {isSystem ? (
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-700 text-white" aria-hidden>
                            {item.id === INTERNAL_CUSTOMER_ID ? <Warehouse size={18} /> : <Store size={18} />}
                        </span>
                    ) : mode === 'customers' ? (
                        <CustomerAvatar name={item.full_name || '?'} seed={item.id} size={40} />
                    ) : (
                        <SupplierAvatar name={item.name} logoUrl={item.logo_url} />
                    )}
                    <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{item.full_name || item.name}</span>
                        {isSystem ? (
                            <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">
                                {item.id === INTERNAL_CUSTOMER_ID
                                    ? 'Παραγγελίες για δικό μας απόθεμα· δεν μετράνε σε πωλήσεις, στατιστικά ή χάρτη.'
                                    : 'Συλλογικός λογαριασμός για πολλούς τελικούς πελάτες.'}
                            </span>
                        ) : entry ? (
                            <>
                                <RegionPill location={entry.location} className="mt-0.5" />
                                <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-slate-600">
                                    <ActivityBadge activity={entry.activity} tier={entry.tier} />
                                    {entry.orderCount > 0 && `${formatCurrency(entry.yearRevenue)} φέτος`}
                                </span>
                            </>
                        ) : mode === 'suppliers' ? (
                            <span className="mt-1 flex min-w-0 items-center gap-2 text-xs text-slate-500">
                                <SupplierKindBadge kind={item.kind} />
                                {contactPerson && <span className="truncate">{contactPerson}</span>}
                            </span>
                        ) : null}
                    </span>
                    {!phone && <ChevronRight size={18} className="mr-2 shrink-0 text-slate-400" aria-hidden />}
                </button>
                {phone && <CallLink number={phone} name={item.full_name || item.name} />}
            </li>
        );
        // handleItemClick only calls state setters and depends on `mode`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }), [filteredList, directoryById, mode]);

    const nextNameday = isEditing && isCustomerForm && formName && !isRetailSystemCustomer ? getNextNamedayForName(formName) : null;

    return (
        <div className="flex h-full min-h-0 flex-col">
            <MobileScreenHeader
                icon={mode === 'customers' ? Users : Globe}
                title={mode === 'customers' ? 'Πελάτες' : 'Προμηθευτές'}
                right={(
                    <Button variant="primary" className="h-11" onClick={handleCreate} aria-label={mode === 'customers' ? 'Νέος πελάτης' : 'Νέα επαφή'}>
                        <Plus size={18} aria-hidden /> {mode === 'customers' ? 'Νέος' : 'Νέα'}
                    </Button>
                )}
            />

            <div className="shrink-0 space-y-2 px-4 pb-3 pt-3">
                <div className="flex gap-2">
                    <SearchField
                        size="lg"
                        className="flex-1"
                        label={mode === 'customers' ? 'Αναζήτηση πελάτη' : 'Αναζήτηση επαφής'}
                        placeholder={mode === 'customers' ? 'Όνομα, τηλέφωνο, ΑΦΜ, πόλη…' : 'Επωνυμία ή υπεύθυνος…'}
                        value={search}
                        onChange={setSearch}
                    />
                    {mode === 'customers' && (
                        <button
                            type="button"
                            onClick={() => setShowRegionSheet(true)}
                            aria-label={regionSelection.length ? `Φίλτρο περιοχών, ${regionSelection.length} επιλεγμένες` : 'Φίλτρο περιοχών'}
                            className={`relative grid h-12 w-12 shrink-0 place-items-center rounded-xl border transition-colors ${regionSelection.length ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600'}`}
                        >
                            <SlidersHorizontal size={19} aria-hidden />
                            {regionSelection.length > 0 && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-laurel-700 px-1 text-xs font-semibold tabular-nums text-white">{regionSelection.length}</span>}
                        </button>
                    )}
                </div>

                {mode === 'suppliers' && (
                    <div role="group" className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" aria-label="Φίλτρο τύπου επαφής">
                        {(['all', ...Object.keys(PARTY_KIND_META)] as Array<FinancePartyKind | 'all'>)
                            .filter(kind => kind === 'all' || kind === 'supplier' || supplierKindCounts[kind] > 0 || supplierKind === kind)
                            .map(kind => (
                                <FilterChip key={kind} active={supplierKind === kind} onClick={() => setSupplierKind(kind)} className="h-11">
                                    {kind === 'all' ? 'Όλοι' : PARTY_KIND_META[kind].pluralLabel}{' '}
                                    <span className={`font-medium tabular-nums ${supplierKind === kind ? 'text-slate-300' : 'text-slate-500'}`}>{formatNumber(kind === 'all' ? suppliers?.length || 0 : supplierKindCounts[kind])}</span>
                                </FilterChip>
                            ))}
                    </div>
                )}

                {mode === 'customers' && (
                    <>
                        <div className="flex items-center justify-between gap-2 [&>div>button]:h-11">
                            <CustomerPurchaseFilter index={assortmentIndex} value={purchaseFilter} onChange={setPurchaseFilter} matchCount={purchaseMatches ? filteredEntries.length : undefined} />
                            <SegmentedControl<'list' | 'map'>
                                label="Προβολή"
                                className="[&>button]:h-9!"
                                value={customerView}
                                onChange={setCustomerView}
                                options={[{ value: 'list', label: 'Λίστα', icon: List }, { value: 'map', label: 'Χάρτης', icon: MapIcon }]}
                            />
                        </div>
                        <CustomerCategoryFilter entries={regionScoped} value={categories} onChange={setCategories} />
                        {(regionSelection.length > 0 || purchaseActive) && (
                            <div className="no-scrollbar -mx-4 flex items-center gap-2 overflow-x-auto px-4">
                                {purchaseActive && <AppliedFilter onRemove={clearPurchaseFilter}>{purchaseFilterSummary(assortmentIndex, purchaseFilter) || 'Φίλτρο αγορών'}</AppliedFilter>}
                                {regionSelection.map(key => (
                                    <AppliedFilter key={key} onRemove={() => toggleRegionChip(key)}>{regionFilterLabel(key)}</AppliedFilter>
                                ))}
                            </div>
                        )}
                    </>
                )}
                {hasFilters && !isLoading && filteredList.length > 0 && (
                    <p className="flex items-center justify-between text-xs tabular-nums text-slate-500" role="status">
                        {formatNumber(filteredList.length)} {filteredList.length === 1 ? 'αποτέλεσμα' : 'αποτελέσματα'}
                        <button type="button" onClick={clearFilters} className="-my-2 h-11 font-semibold text-slate-700">Καθαρισμός φίλτρων</button>
                    </p>
                )}
            </div>

            {mode === 'customers' && customerView === 'map' ? (
                <div className="flex min-h-[420px] flex-1 flex-col px-4 pb-3">
                    <Suspense fallback={<div className="flex flex-1 items-center justify-center text-sm text-slate-500"><Spinner className="mr-2" size={18} /> Φόρτωση χάρτη…</div>}>
                        <CustomersMap
                            compact
                            className="flex-1"
                            regionSelection={regionSelection}
                            entries={filteredEntries}
                            onOpenCustomer={handleItemClick}
                            onSaveLocation={handleSaveLocation}
                            canEditLocation={canEditLocation}
                        />
                    </Suspense>
                </div>
            ) : isLoading ? (
                <div className="flex-1 border-t border-slate-200 bg-white" aria-busy="true" aria-label="Φόρτωση">
                    {Array.from({ length: 7 }, (_, i) => (
                        <div key={i} className="flex animate-pulse items-center gap-3 border-b border-slate-100 px-4 py-3">
                            <div className="h-10 w-10 rounded-xl bg-slate-100" />
                            <div className="flex-1 space-y-2"><div className="h-3 w-3/5 rounded-sm bg-slate-100" /><div className="h-2.5 w-2/5 rounded-sm bg-slate-100" /></div>
                        </div>
                    ))}
                </div>
            ) : filteredList.length === 0 ? (
                <div className="px-4">
                    <EmptyState
                        icon={hasFilters ? Search : UserPlus}
                        title={hasFilters ? 'Δεν βρέθηκαν αποτελέσματα.' : mode === 'customers' ? 'Δεν υπάρχουν ακόμα πελάτες' : 'Δεν υπάρχουν ακόμα επαφές'}
                        action={hasFilters ? <Button size="lg" icon={X} onClick={clearFilters}>Καθαρισμός φίλτρων</Button> : undefined}
                    />
                </div>
            ) : (
                <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto border-t border-slate-200 bg-white">{rows}</ul>
            )}

            {mode === 'customers' && showRegionSheet && (
                <MobileSheet
                    tall
                    title="Φίλτρο περιοχών"
                    bodyClassName="flex flex-col px-5 py-3"
                    onClose={() => setShowRegionSheet(false)}
                    footer={<Button size="lg" variant="primary" className="flex-1" onClick={() => setShowRegionSheet(false)}>Εμφάνιση {formatNumber(filteredEntries.length)} πελατών</Button>}
                >
                    <CustomerRegionFilter counts={regionCounts} selection={regionSelection} onChange={setRegionSelection} className="min-h-0 flex-1" />
                </MobileSheet>
            )}

            {viewSupplier && (
                <MobileSupplierDetails
                    supplier={viewSupplier}
                    onClose={() => setViewSupplier(null)}
                    onEditSupplier={() => {
                        setEditData({ ...viewSupplier });
                        setEditType('supplier');
                        setIsEditing(true);
                        setViewSupplier(null);
                    }}
                    onPrintSupplierOrder={onPrintSupplierOrder}
                />
            )}

            {viewCustomer && orders && (
                <MobileCustomerDetails
                    customer={viewCustomer}
                    orders={orders}
                    onClose={() => setViewCustomer(null)}
                    onEdit={() => {
                        setEditType('customer');
                        setEditData({ ...viewCustomer, profile: readCustomerProfile(viewCustomer) });
                        setViewCustomer(null);
                        setIsEditing(true);
                    }}
                />
            )}

            {showRetailStats && retailStats && (
                <MobileSheet
                    tall
                    title="Επισκόπηση Λιανικής"
                    description="Συλλογικός λογαριασμός, χωρίς κοινό ΑΦΜ ή τηλέφωνο"
                    bodyClassName="space-y-5 p-4"
                    onClose={() => setShowRetailStats(false)}
                >
                    <MetricStrip label="Σύνοψη λιανικής" items={[
                        { id: 'net', label: 'Καθαρός τζίρος', value: formatCurrency(retailStats.totalSpent) },
                        { id: 'orders', label: 'Παραγγελίες', value: formatNumber(retailStats.orderCount) },
                        { id: 'average', label: 'Μέση αξία', value: formatCurrency(retailStats.avgOrderValue) },
                        { id: 'items', label: 'Τεμάχια', value: formatNumber(retailStats.totalItems) },
                        { id: 'last', label: 'Τελευταία', value: retailStats.latestOrder ? new Date(retailStats.latestOrder.created_at).toLocaleDateString('el-GR') : '—' },
                        { id: 'months', label: 'Ενεργοί μήνες', value: formatNumber(retailStats.activeMonths) },
                    ]} />

                    <StatSection title="Κορυφαία είδη">
                        {retailStats.prefData.length > 0 ? (
                            <ul className="space-y-3">
                                {retailStats.prefData.map(item => (
                                    <li key={item.name}>
                                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                                            <span className="truncate font-medium text-slate-900">{item.name}</span>
                                            <span className="shrink-0 font-semibold tabular-nums text-slate-900">{formatCurrency(item.value)}</span>
                                        </div>
                                        <ProgressBar value={item.percentage} label={item.name} tone="neutral" />
                                    </li>
                                ))}
                            </ul>
                        ) : <p className="text-sm text-slate-500">Δεν υπάρχουν δεδομένα.</p>}
                    </StatSection>

                    <StatSection title="Κορυφαίοι τελικοί πελάτες">
                        {retailStats.topClients.length > 0 ? (
                            <ol className="space-y-3">
                                {retailStats.topClients.map(client => (
                                    <li key={client.name}>
                                        <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
                                            <span className={`truncate ${client.name === 'Χωρίς τελικό πελάτη' ? 'text-slate-500' : 'font-medium text-slate-900'}`}>{client.name}</span>
                                            <span className="shrink-0 tabular-nums">
                                                <span className="mr-2 text-xs text-slate-500">{formatNumber(client.orderCount)} παρ.</span>
                                                <span className="font-semibold text-slate-900">{formatCurrency(client.totalRevenue)}</span>
                                            </span>
                                        </div>
                                        <ProgressBar value={(client.totalRevenue / (retailStats.topClients[0]?.totalRevenue || 1)) * 100} label={client.name} tone="neutral" />
                                    </li>
                                ))}
                            </ol>
                        ) : <p className="text-sm text-slate-500">Δεν υπάρχουν δεδομένα.</p>}
                    </StatSection>

                    <StatSection title="Πρόσφατες παραγγελίες">
                        {retailStats.recentOrders.length > 0 ? (
                            <ul className="-mt-2 divide-y divide-slate-100">
                                {retailStats.recentOrders.map(({ order }) => (
                                    <li key={order.id} className="flex items-center justify-between gap-3 py-2.5">
                                        <div className="min-w-0">
                                            <div className="truncate text-sm font-medium text-slate-900"><OrderCustomerName order={order} /></div>
                                            <div className="text-xs tabular-nums text-slate-500"><span className="font-mono">{order.id}</span> · {new Date(order.created_at).toLocaleDateString('el-GR')}</div>
                                        </div>
                                        <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(order.total_price / (1 + (order.vat_rate ?? 0.24)))}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : <p className="text-sm text-slate-500">Δεν υπάρχουν παραγγελίες.</p>}
                    </StatSection>
                </MobileSheet>
            )}

            {isEditing && (
                <MobileSheet
                    tall
                    icon={UserPlus}
                    title={formName || (isCustomerForm ? 'Νέος πελάτης' : 'Νέα επαφή')}
                    description={formName ? (isExistingRecord ? 'Επεξεργασία στοιχείων' : isCustomerForm ? 'Νέος πελάτης' : 'Νέα επαφή') : undefined}
                    onClose={closeForm}
                    closeDisabled={isSaving}
                    bodyClassName="space-y-5 p-5"
                    footer={(
                        <>
                            <Button size="lg" onClick={closeForm} disabled={isSaving}>Άκυρο</Button>
                            <Button size="lg" variant="primary" className="flex-1" onClick={handleSave} disabled={isRetailSystemCustomer || isSaving}>
                                {isSaving ? <Spinner size={18} /> : <Save size={18} />}
                                {isRetailSystemCustomer ? 'Μόνο ανάγνωση' : 'Αποθήκευση'}
                            </Button>
                        </>
                    )}
                >
                    {nextNameday && (
                        <p className={`flex items-center gap-2 text-sm ${nextNameday.is_today ? 'font-semibold text-laurel-700' : 'text-slate-600'}`}>
                            <Gift size={16} className="shrink-0 text-laurel-600" aria-hidden />
                            {nextNameday.is_today
                                ? `Γιορτάζει σήμερα · ${nextNameday.label}`
                                : nextNameday.days_until <= 7
                                    ? `Ονομαστική εορτή ${formatGreekDate(nextNameday.date)} (σε ${formatNumber(nextNameday.days_until)} ημέρες)`
                                    : `${nextNameday.label} ${formatGreekDate(nextNameday.date)}`}
                        </p>
                    )}
                    {isRetailSystemCustomer && (
                        <Button size="lg" icon={ShoppingBag} className="w-full" onClick={() => { setIsEditing(false); setShowRetailStats(true); }}>Επισκόπηση στατιστικών λιανικής</Button>
                    )}

                    {!isCustomerForm && (
                        <Field label="Τύπος">
                            <select value={editData.kind || 'supplier'} onChange={event => setEditData({ ...editData, kind: event.target.value })} className={FIELD_INPUT}>
                                {(Object.keys(PARTY_KIND_META) as FinancePartyKind[]).map(kind => <option key={kind} value={kind}>{PARTY_KIND_META[kind].label}</option>)}
                            </select>
                        </Field>
                    )}

                    {/* The tax number comes first: the registry fills in most of the rest. */}
                    {isCustomerForm && (
                        <>
                            <div className="space-y-2">
                                <Field label="Χώρα φορολογικής έδρας">
                                    <CountrySelect
                                        value={editData.country}
                                        disabled={isRetailSystemCustomer}
                                        onChange={code => setEditData(withCustomerCountry(editData, code))}
                                    />
                                </Field>
                                <OverseasVatSuggestion customer={editData} onChange={setEditData} />
                            </div>
                            <div>
                                <label htmlFor="mobile-customer-afm" className="mb-1.5 block text-xs font-semibold text-slate-600">
                                    {isDomesticCountry(editData.country) ? 'ΑΦΜ' : 'VAT / Tax ID'}
                                </label>
                                <div className="flex gap-2">
                                    <input
                                        id="mobile-customer-afm"
                                        value={editData.vat_number || ''}
                                        onChange={e => setEditData({ ...editData, vat_number: e.target.value })}
                                        disabled={isRetailSystemCustomer}
                                        inputMode={isDomesticCountry(editData.country) ? 'numeric' : undefined}
                                        className={`${FIELD_INPUT} min-w-0 flex-1 font-mono`}
                                        placeholder={isDomesticCountry(editData.country) ? '9 ψηφία' : 'π.χ. DE123456789'}
                                    />
                                    {isDomesticCountry(editData.country) && (
                                        <Button className="h-11" onClick={handleAfmLookup} disabled={isSearchingAfm || isRetailSystemCustomer}>
                                            {isSearchingAfm ? <Spinner size={17} /> : <Search size={17} />} Αναζήτηση
                                        </Button>
                                    )}
                                </div>
                                <CustomerVatStatusAlert lookup={vatLookupEvidence} vatNumber={editData.vat_number} applied={vatLookup.applied} onApply={vatLookup.applyEvidence} />
                            </div>
                        </>
                    )}

                    <Field
                        label={isCustomerForm ? 'Ονοματεπώνυμο / επωνυμία *' : 'Επωνυμία *'}
                        hint={isCustomerForm && editData.customer_code ? <>Κωδικός πελάτη <span className="font-mono font-semibold text-slate-900">{editData.customer_code}</span></> : undefined}
                    >
                        <input
                            value={isCustomerForm ? editData.full_name : editData.name}
                            onChange={e => setEditData({ ...editData, [isCustomerForm ? 'full_name' : 'name']: e.target.value })}
                            disabled={isRetailSystemCustomer}
                            className={FIELD_INPUT}
                            aria-required="true"
                            autoFocus={!editData.full_name && !editData.name}
                        />
                    </Field>
                    {!isCustomerForm && (
                        <Field label="Υπεύθυνος επικοινωνίας">
                            <input value={editData.contact_person || ''} onChange={e => setEditData({ ...editData, contact_person: e.target.value })} className={FIELD_INPUT} />
                        </Field>
                    )}
                    {isCustomerForm ? (
                        <CustomerPhoneFields customer={editData} onChange={setEditData} disabled={isRetailSystemCustomer} />
                    ) : (
                        <Field label="Τηλέφωνο">
                            <input value={editData.phone || ''} onChange={e => setEditData({ ...editData, phone: e.target.value })} className={FIELD_INPUT} type="tel" />
                        </Field>
                    )}
                    <Field label="Email">
                        <input value={editData.email || ''} onChange={e => setEditData({ ...editData, email: e.target.value })} disabled={isRetailSystemCustomer} className={FIELD_INPUT} type="email" />
                    </Field>
                    <Field label={isCustomerForm ? 'Φορολογική έδρα (παραστατικά)' : 'Διεύθυνση'}>
                        <input value={editData.address || ''} onChange={e => setEditData({ ...editData, address: e.target.value })} disabled={isRetailSystemCustomer} className={FIELD_INPUT} />
                    </Field>

                    {isCustomerForm && (
                        <>
                            {!isRetailSystemCustomer && (
                                <div className="empty:hidden">
                                    <CountryMismatchHint customer={editData} onFix={code => setEditData(withCustomerCountry(editData, code))} />
                                </div>
                            )}
                            <Field label="Επάγγελμα">
                                <input value={editData.profession || ''} onChange={e => setEditData({ ...editData, profession: e.target.value })} disabled={isRetailSystemCustomer} className={FIELD_INPUT} />
                            </Field>
                            <Field label="ΔΟΥ">
                                <input value={editData.tax_office || ''} onChange={e => setEditData({ ...editData, tax_office: e.target.value })} disabled={isRetailSystemCustomer} className={FIELD_INPUT} />
                            </Field>
                            <div className="space-y-3">
                                <Field label="Καθεστώς ΦΠΑ">
                                    <select
                                        value={editData.vat_rate !== undefined ? editData.vat_rate : VatRegime.Standard}
                                        onChange={e => {
                                            const vatRate = parseFloat(e.target.value);
                                            setEditData({ ...editData, vat_rate: vatRate, ...(vatRate === 0 ? {} : { vat_exemption_category: null, vat_exemption_legal_note: null }) });
                                        }}
                                        disabled={isRetailSystemCustomer}
                                        className={FIELD_INPUT}
                                    >
                                        <option value={VatRegime.Standard}>24% — Κανονικό</option>
                                        <option value={VatRegime.Reduced}>17% — Μειωμένο</option>
                                        <option value={VatRegime.Zero}>0% — Μηδενικό / απαλλαγή</option>
                                    </select>
                                </Field>
                                <CustomerVatProfileSuggestion customer={editData as Customer} onChange={setEditData} lookup={vatLookupEvidence} />
                                <CustomerVatExemptionFields customer={editData as Customer} onChange={setEditData} />
                            </div>
                            {!isRetailSystemCustomer && (
                                <>
                                    <StatSection title="Καταστήματα / υποκαταστήματα">
                                        <CustomerBranchesEditor
                                            customer={editData}
                                            onChange={next => setEditData({ ...editData, branches: next })}
                                            disabled={isInspectionModeActive()}
                                            disabledReason="Σε λειτουργία ελέγχου τα καταστήματα δεν τροποποιούνται."
                                        />
                                    </StatSection>
                                    <StatSection title="Προφίλ, social media & όροι">
                                        <CustomerProfileEditor
                                            value={editData.profile ?? {}}
                                            onChange={profile => setEditData((prev: Customer) => ({ ...prev, profile }))}
                                            mobilePhone={editData.mobile_phone || null}
                                            tagSuggestions={tagSuggestions}
                                        />
                                    </StatSection>
                                </>
                            )}
                        </>
                    )}
                    <Field label="Σημειώσεις">
                        <textarea
                            value={editData.notes || ''}
                            onChange={e => setEditData({ ...editData, notes: e.target.value })}
                            disabled={isRetailSystemCustomer}
                            className={`${FIELD_INPUT} min-h-28 resize-none`}
                            placeholder="Πρόσθετα σχόλια..."
                        />
                    </Field>
                </MobileSheet>
            )}
        </div>
    );
}
