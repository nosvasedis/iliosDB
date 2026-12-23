import Spinner from './ui/Spinner';
import { useOpenRequest } from '../features/navigation/openRequest';
import { lazyWithChunkRecovery } from '../lib/chunkLoadRecovery';
import React, { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Customer, Order, VatRegime } from '../types';
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, LayoutGrid, List, Map as MapIcon,
  PanelLeftClose, PanelLeftOpen, Plus, Radar, Search, ShoppingBag, UserPlus, Users, X, type LucideIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { INTERNAL_CUSTOMER_ID } from '../lib/supabase';
import { isReservedCustomerName } from '../utils/retailConstants';
import { useUI } from './UIProvider';
import CustomerDetailsModal from './CustomerDetailsModal';
import CreateCustomerModal from './CreateCustomerModal';
import { ordersRepository } from '../features/orders';
import { useCustomers, useOrdersWithItems } from '../hooks/api/useOrders';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import EmptyState from './ui/EmptyState';
import { Button, FilterChip, IconButton, SearchField, SegmentedControl, type Choice } from './ui/kit';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import {
  CUSTOMER_SORT_OPTIONS,
  countRegions,
  EMPTY_CATEGORY_SELECTION,
  hasCategorySelection,
  matchesCategory,
  matchesCustomerSearch,
  matchesEntryRegion,
  NO_REGION_KEY,
  regionFilterLabel,
  sortCustomerDirectory,
  type CategorySelection,
  type CustomerDirectoryEntry,
  type CustomerSortKey,
  type RegionFilterKey,
  type SortDirection,
} from '../features/customers/customerLocation';
import { GREEK_PERIFERIES } from '../features/customers/greekRegions';
import { useCustomerDirectory } from './customers/useCustomerDirectory';
import CustomerCard, { SystemCustomerCard } from './customers/CustomerCard';
import CustomerListView from './customers/CustomerListView';
import CustomerRegionFilter from './customers/CustomerRegionFilter';
import CustomerCategoryFilter from './customers/CustomerCategoryFilter';
import CustomerPurchaseFilter, { purchaseFilterSummary } from './customers/CustomerPurchaseFilter';
import CustomerOverlapsPanel from './customers/CustomerOverlapsPanel';
import { TerritoryInsightChips, TOOL_SELECT, toolButton } from './customers/customerUi';
import { useAssortmentIndex, useTerritoryPrefs } from './customers/useCustomerTerritory';
import { collectCustomerTags } from '../features/customers/customerProfile';
import {
  EMPTY_PURCHASE_FILTER,
  evaluatePurchaseFilter,
  findAllOverlaps,
  overlapSeverityByCustomer,
  type PurchaseFilter,
} from '../features/customers/customerAssortment';

const CustomersMap = lazyWithChunkRecovery(() => import('./customers/CustomersMap'));

interface Props {
    onPrintOrder?: (order: Order) => void;
}

type ViewMode = 'cards' | 'list' | 'map';

const STORAGE_KEY = 'ilios.customersPage.v2';

/** 'match' sorts by pieces of the «Αγορές» filter items. */
type PageSortKey = CustomerSortKey | 'match';

interface StoredPrefs { view?: ViewMode; regions?: RegionFilterKey[]; sortKey?: PageSortKey; sortDir?: SortDirection; panel?: boolean; purchase?: PurchaseFilter }

function readPrefs(): StoredPrefs {
    try {
        const raw = localStorage.getItem(STORAGE_KEY);
        return raw ? JSON.parse(raw) as StoredPrefs : {};
    } catch {
        return {};
    }
}

function writePrefs(prefs: StoredPrefs) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch { /* storage unavailable */ }
}

const VIEW_OPTIONS: Array<Choice<ViewMode>> = [
    { value: 'cards', label: 'Κάρτες', icon: LayoutGrid, iconOnly: true },
    { value: 'list', label: 'Λίστα', icon: List, iconOnly: true },
    { value: 'map', label: 'Χάρτης', icon: MapIcon, iconOnly: true },
];

/** Card grid that adapts to any width instead of fixed breakpoints. */
const CARD_GRID_STYLE: React.CSSProperties = { gridTemplateColumns: 'repeat(auto-fill, minmax(min(100%, 296px), 1fr))' };

/** Wide enough to keep the Περιοχές panel docked next to the cards. */
const DOCKED_PANEL_QUERY = '(min-width: 1536px)';

function useMediaQuery(query: string): boolean {
    const [matches, setMatches] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
    useEffect(() => {
        const mq = window.matchMedia(query);
        const update = () => setMatches(mq.matches);
        update();
        mq.addEventListener('change', update);
        return () => mq.removeEventListener('change', update);
    }, [query]);
    return matches;
}

function CardSkeleton() {
    return (
        <div className="h-[184px] animate-pulse rounded-2xl border border-slate-200 bg-white p-3.5">
            <div className="flex gap-3">
                <div className="h-10 w-10 rounded-xl bg-slate-100" />
                <div className="flex-1 space-y-2 pt-1"><div className="h-3 w-3/4 rounded-sm bg-slate-100" /><div className="h-2.5 w-1/2 rounded-sm bg-slate-100" /></div>
            </div>
            <div className="mt-4 h-3 w-2/5 rounded-sm bg-slate-100" />
            <div className="mt-6 h-5 w-1/2 rounded-sm bg-slate-100" />
        </div>
    );
}

/** An applied filter, with its own remove button. */
function AppliedFilter({ icon: Icon, children, onRemove }: { icon?: LucideIcon; children: React.ReactNode; onRemove: () => void }) {
    return (
        <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-slate-200/70 py-0.5 pl-3 pr-1 text-xs font-medium text-slate-800">
            {Icon ? <Icon size={13} className="shrink-0 text-slate-500" aria-hidden /> : null}
            {children}
            <button type="button" onClick={onRemove} className="grid h-6 w-6 shrink-0 place-items-center rounded-full text-slate-500 transition-colors hover:bg-slate-300 hover:text-slate-900" aria-label="Αφαίρεση φίλτρου">
                <X size={13} />
            </button>
        </span>
    );
}

export default function CustomersPage({ onPrintOrder }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: customers } = useCustomers();
    const { data: orders } = useOrdersWithItems();
    const { directory, regionCounts, saveLocation, canEditLocation } = useCustomerDirectory(customers, orders);

    const initialPrefs = useMemo(readPrefs, []);
    const [view, setViewState] = useState<ViewMode>(initialPrefs.view ?? 'list');
    const [regions, setRegionsState] = useState<RegionFilterKey[]>(initialPrefs.regions ?? []);
    const [sortKey, setSortKey] = useState<PageSortKey>(initialPrefs.sortKey ?? 'name');
    const [sortDir, setSortDir] = useState<SortDirection>(initialPrefs.sortDir ?? 'asc');
    const [categories, setCategories] = useState<CategorySelection>(EMPTY_CATEGORY_SELECTION);
    const categoryActive = hasCategorySelection(categories);
    const [searchTerm, setSearchTerm] = useState('');
    const [purchaseFilter, setPurchaseFilterState] = useState<PurchaseFilter>(() => {
        const stored = initialPrefs.purchase;
        return stored && Array.isArray(stored.items) ? { ...EMPTY_PURCHASE_FILTER, ...stored } : EMPTY_PURCHASE_FILTER;
    });
    /** Directory narrowed to specific customers (from the overlaps panel). */
    const [idFilter, setIdFilter] = useState<string[] | null>(null);
    const [overlapsOpen, setOverlapsOpen] = useState(false);
    const assortmentIndex = useAssortmentIndex();
    const territoryPrefs = useTerritoryPrefs();
    const tagSuggestions = useMemo(() => collectCustomerTags(customers), [customers]);
    const isWide = useMediaQuery(DOCKED_PANEL_QUERY);
    const [panelDocked, setPanelDocked] = useState<boolean>(initialPrefs.panel ?? true);
    const [panelDrawerOpen, setPanelDrawerOpen] = useState(false);
    const [focusRequest, setFocusRequest] = useState<{ id: string; nonce: number } | null>(null);

    const [isCreating, setIsCreating] = useState(false);
    const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);

    const persist = useCallback((patch: StoredPrefs) => {
        writePrefs({ view, regions, sortKey, sortDir, panel: panelDocked, purchase: purchaseFilter, ...patch });
    }, [view, regions, sortKey, sortDir, panelDocked, purchaseFilter]);

    const showDockedPanel = isWide && panelDocked;
    const toggleRegionPanel = () => {
        if (isWide) {
            setPanelDocked(!panelDocked);
            persist({ panel: !panelDocked });
        } else {
            setPanelDrawerOpen(open => !open);
        }
    };
    useEffect(() => { if (isWide) setPanelDrawerOpen(false); }, [isWide]);
    useEscapeToClose(() => setPanelDrawerOpen(false), isWide || !panelDrawerOpen);

    const setView = (next: ViewMode) => { setViewState(next); persist({ view: next }); };
    const setRegions = (next: RegionFilterKey[]) => { setRegionsState(next); persist({ regions: next }); };
    const setPurchaseFilter = (next: PurchaseFilter) => {
        setPurchaseFilterState(next);
        const leavingMatch = sortKey === 'match' && (next.items.length === 0 || next.mode !== 'bought');
        if (leavingMatch) { setSortKey('name'); setSortDir('asc'); }
        persist({ purchase: next, ...(leavingMatch ? { sortKey: 'name' as const, sortDir: 'asc' as const } : {}) });
    };
    const applySort = (key: PageSortKey, dir?: SortDirection) => {
        const nextDir = dir ?? (key === sortKey
            ? (sortDir === 'asc' ? 'desc' : 'asc')
            : key === 'match' ? 'desc' : CUSTOMER_SORT_OPTIONS.find(o => o.key === key)?.defaultDir ?? 'asc');
        setSortKey(key);
        setSortDir(nextDir);
        persist({ sortKey: key, sortDir: nextDir });
    };

    // --- Derived data -------------------------------------------------------
    const regular = useMemo(() => directory.filter(e => !e.isSystem), [directory]);
    /** Λιανική first, then «Εσωτερική παραγγελία». */
    const systemEntries = useMemo(() => directory.filter(e => e.isSystem)
        .sort((a, b) => Number(a.customer.id === INTERNAL_CUSTOMER_ID) - Number(b.customer.id === INTERNAL_CUSTOMER_ID)), [directory]);

    const purchaseActive = purchaseFilter.items.length > 0;
    const purchaseMatches = useMemo(
        () => (assortmentIndex && purchaseActive ? evaluatePurchaseFilter(assortmentIndex, purchaseFilter) : null),
        [assortmentIndex, purchaseActive, purchaseFilter],
    );
    const overlaps = useMemo(
        () => (assortmentIndex ? findAllOverlaps(assortmentIndex, { radiusKm: territoryPrefs.radiusKm, window: territoryPrefs.window, ignored: territoryPrefs.ignoredSet }) : []),
        [assortmentIndex, territoryPrefs.radiusKm, territoryPrefs.window, territoryPrefs.ignoredSet],
    );
    const overlapSeverity = useMemo(() => overlapSeverityByCustomer(overlaps), [overlaps]);
    const criticalOverlaps = useMemo(() => overlaps.filter(o => o.severity === 'critical').length, [overlaps]);
    const idSet = useMemo(() => (idFilter ? new Set(idFilter) : null), [idFilter]);

    // Filters other than region/category; each of those two panels counts within the other.
    const baseScoped = useMemo(() => regular.filter(e =>
        (!purchaseMatches || purchaseMatches.get(e.customer.id)?.matched)
        && (!idSet || idSet.has(e.customer.id))
        && matchesCustomerSearch(e, searchTerm)
    ), [regular, purchaseMatches, idSet, searchTerm]);
    const regionScoped = useMemo(() => baseScoped.filter(e => matchesEntryRegion(e, regions)), [baseScoped, regions]);
    const categoryScoped = useMemo(() => baseScoped.filter(e => matchesCategory(e, categories)), [baseScoped, categories]);
    /** Περιοχές follow the selected categories (and search / Αγορές). */
    const scopedRegionCounts = useMemo(() => countRegions(categoryScoped), [categoryScoped]);
    const filtered = useMemo(() => regionScoped.filter(e => matchesCategory(e, categories)), [regionScoped, categories]);

    const matchSortActive = sortKey === 'match' && purchaseActive && purchaseFilter.mode === 'bought';
    const sorted = useMemo(() => {
        if (!matchSortActive || !purchaseMatches) return sortCustomerDirectory(filtered, sortKey === 'match' ? 'name' : sortKey, sortKey === 'match' ? 'asc' : sortDir);
        const sign = sortDir === 'asc' ? 1 : -1;
        return [...filtered].sort((a, b) => sign * ((purchaseMatches.get(a.customer.id)?.qty ?? 0) - (purchaseMatches.get(b.customer.id)?.qty ?? 0))
            || a.customer.full_name.localeCompare(b.customer.full_name, 'el', { sensitivity: 'base' }));
    }, [filtered, sortKey, sortDir, matchSortActive, purchaseMatches]);
    const sortOptions = useMemo(() => (purchaseActive && purchaseFilter.mode === 'bought'
        ? [...CUSTOMER_SORT_OPTIONS, { key: 'match' as const, label: 'Τεμάχια επιλογής', defaultDir: 'desc' as const }]
        : CUSTOMER_SORT_OPTIONS), [purchaseActive, purchaseFilter.mode]);
    const insightFor = (entry: CustomerDirectoryEntry) => {
        const match = purchaseMatches?.get(entry.customer.id);
        return (
            <TerritoryInsightChips
                matchQty={purchaseFilter.mode === 'bought' ? match?.qty : null}
                matchLast={match?.last}
                severity={overlapSeverity.get(entry.customer.id) ?? null}
            />
        );
    };

    const visibleSystemEntries = regions.length === 0 && !categoryActive && !purchaseActive && !idFilter
        ? systemEntries.filter(e => !searchTerm || matchesCustomerSearch(e, searchTerm))
        : [];

    const groups = useMemo(() => {
        if (sortKey !== 'region') return null;
        const order = [...GREEK_PERIFERIES.map(p => p.id), '__none'];
        const byRegion = new Map<string, CustomerDirectoryEntry[]>();
        sorted.forEach(e => {
            const id = e.location.periferiaId ?? '__none';
            byRegion.set(id, [...(byRegion.get(id) ?? []), e]);
        });
        const ids = [...byRegion.keys()].sort((a, b) => order.indexOf(a) - order.indexOf(b));
        if (sortDir === 'desc') ids.reverse();
        return ids.map(id => ({
            id,
            label: id === '__none' ? 'Χωρίς περιοχή' : GREEK_PERIFERIES.find(p => p.id === id)?.label ?? id,
            entries: byRegion.get(id) ?? [],
        }));
    }, [sorted, sortKey, sortDir]);

    const kpis = useMemo(() => ({
        total: regular.length,
        active: regular.filter(e => e.activity === 'active').length,
        units: Object.keys(regionCounts.units).length,
        periferies: Object.keys(regionCounts.periferia).length,
        noRegion: regionCounts.none,
    }), [regular, regionCounts]);

    const hasFilters = regions.length > 0 || categoryActive || Boolean(searchTerm) || purchaseActive || Boolean(idFilter);
    const clearFilters = () => {
        setRegionsState([]);
        setCategories(EMPTY_CATEGORY_SELECTION);
        setSearchTerm('');
        setIdFilter(null);
        setPurchaseFilterState(EMPTY_PURCHASE_FILTER);
        const resetSort = sortKey === 'match';
        if (resetSort) { setSortKey('name'); setSortDir('asc'); }
        persist({ regions: [], purchase: EMPTY_PURCHASE_FILTER, ...(resetSort ? { sortKey: 'name' as const, sortDir: 'asc' as const } : {}) });
    };

    // --- Actions ------------------------------------------------------------
    const openCustomer = (c: Customer) => { setSelectedCustomer(c); setIsCreating(false); };
    const openCustomerById = (id: string) => {
        const next = customers?.find(c => c.id === id);
        if (next) openCustomer(next);
    };
    const showOnMap = (entry: CustomerDirectoryEntry) => {
        setView('map');
        setFocusRequest({ id: entry.customer.id, nonce: Date.now() });
    };

    const startCreate = () => {
        setSelectedCustomer({
            id: crypto.randomUUID(),
            full_name: '',
            phone: '',
            email: '',
            vat_number: '',
            vat_rate: VatRegime.Standard,
            address: '',
            notes: '',
            created_at: new Date().toISOString()
        });
        setIsCreating(true);
    };

    useOpenRequest('customer', !!customers && !!orders, ({ id }) => openCustomerById(id));
    useOpenRequest('new-customer', true, startCreate);

    const handleCreateCustomer = async (c: Customer) => {
        if (isReservedCustomerName(c.full_name)) {
            showToast(`Το όνομα '${c.full_name.trim()}' είναι δεσμευμένο από το σύστημα.`, "error");
            return;
        }
        try {
            await ordersRepository.saveCustomer(c);
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            setIsCreating(false);
            setSelectedCustomer(null);
            showToast("Ο πελάτης δημιουργήθηκε επιτυχώς.", "success");
        } catch (e) {
            showToast("Σφάλμα δημιουργίας.", "error");
            throw e;
        }
    };

    const handleUpdateCustomer = async (c: Customer) => {
        try {
            await ordersRepository.updateCustomer(c.id, c);
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            setSelectedCustomer(c); // Update local view
            showToast("Τα στοιχεία ενημερώθηκαν.", "success");
        } catch (e) {
            showToast("Σφάλμα ενημέρωσης.", "error");
            throw e;
        }
    };

    const handleDeleteCustomer = async (id: string) => {
        const yes = await confirm({ title: 'Διαγραφή', message: 'Θέλετε να διαγράψετε οριστικά αυτόν τον πελάτη;', isDestructive: true });
        if (yes) {
            try {
                await ordersRepository.deleteCustomer(id);
                queryClient.invalidateQueries({ queryKey: ['customers'] });
                setSelectedCustomer(null);
                showToast("Διαγράφηκε.", "success");
            } catch (e) {
                showToast("Σφάλμα διαγραφής.", "error");
            }
        }
    };

    const handleSaveLocation = async (customerId: string, coords: readonly [number, number] | null, branchId?: string | null) => {
        try {
            await saveLocation(customerId, coords, branchId);
            showToast(coords ? 'Η θέση στον χάρτη αποθηκεύτηκε.' : 'Επαναφορά στην αυτόματη θέση.', 'success');
        } catch (e) {
            showToast('Η αποθήκευση της θέσης απέτυχε.', 'error');
            throw e;
        }
    };

    // --- Render ---------------------------------------------------------------
    const regionFilterPanel = (
        <CustomerRegionFilter counts={scopedRegionCounts} selection={regions} onChange={setRegions} className="h-full" />
    );

    const renderCards = (list: CustomerDirectoryEntry[]) => (
        <div className="grid gap-3" style={CARD_GRID_STYLE}>
            {list.map(entry => (
                <CustomerCard
                    key={entry.customer.id}
                    entry={entry}
                    insight={insightFor(entry)}
                    onOpen={() => openCustomer(entry.customer)}
                    onShowOnMap={() => showOnMap(entry)}
                />
            ))}
        </div>
    );

    const isLoading = !customers;
    const emptyState = !isLoading && sorted.length === 0 && (
        <EmptyState
            icon={regular.length === 0 ? UserPlus : Search}
            title={regular.length === 0 ? 'Δεν υπάρχουν ακόμα πελάτες' : 'Κανένας πελάτης δεν ταιριάζει'}
            hint={regular.length === 0 ? 'Προσθέστε τον πρώτο σας πελάτη.' : 'Δοκιμάστε άλλη αναζήτηση ή αφαιρέστε φίλτρα.'}
            action={regular.length === 0
                ? <Button variant="primary" icon={Plus} onClick={startCreate}>Νέος πελάτης</Button>
                : hasFilters ? <Button icon={X} onClick={clearFilters}>Καθαρισμός φίλτρων</Button> : undefined}
        />
    );

    const onlyNoRegion = regions.length === 1 && regions[0] === NO_REGION_KEY;
    // The regions, the overlaps and what is missing: everything else is already in the state chips.
    const directoryFacts = isLoading ? undefined
        : `${kpis.total} πελάτες · ${kpis.units} περιοχές σε ${kpis.periferies} περιφέρειες`;

    return (
        /* From md up the list runs to the bottom edge of the window: the page padding is cancelled. */
        <div className="flex h-[calc(100dvh-4rem)] flex-col gap-4 md:-mb-6 md:h-[calc(100dvh-1.5rem)]">
            <DesktopPageHeader
                icon={Users}
                title="Πελάτες"
                subtitle={directoryFacts}
                tail={<HeaderPrimaryButton icon={Plus} onClick={startCreate}>Νέος πελάτης</HeaderPrimaryButton>}
            />

            <div className="relative flex min-h-0 flex-1 gap-5">
                {showDockedPanel && (
                    <aside className="mb-4 flex w-72 shrink-0 flex-col rounded-2xl border border-slate-200 bg-white p-4" aria-label="Φίλτρο περιοχών">
                        {regionFilterPanel}
                    </aside>
                )}

                {!isWide && panelDrawerOpen && (
                    <div className="absolute inset-x-0 bottom-4 top-0 z-40 flex">
                        <aside className="flex w-80 max-w-[85%] flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-2xl animate-in slide-in-from-left-4 fade-in duration-200" aria-label="Φίλτρο περιοχών">
                            {regionFilterPanel}
                            <Button variant="primary" className="mt-2" onClick={() => setPanelDrawerOpen(false)}>
                                Εμφάνιση {sorted.length} πελατών
                            </Button>
                        </aside>
                        <button
                            type="button"
                            aria-label="Κλείσιμο φίλτρου περιοχών"
                            onClick={() => setPanelDrawerOpen(false)}
                            className="flex-1 bg-slate-50/60"
                        />
                    </div>
                )}

                <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
                    {/* Tools: find, narrow, order, view */}
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <SearchField
                            className="min-w-56 flex-1"
                            label="Αναζήτηση πελάτη"
                            placeholder="Όνομα, τηλέφωνο, ΑΦΜ, πόλη…"
                            value={searchTerm}
                            onChange={setSearchTerm}
                        />
                        <button
                            type="button"
                            onClick={toggleRegionPanel}
                            aria-expanded={showDockedPanel || panelDrawerOpen}
                            title={showDockedPanel ? 'Απόκρυψη περιοχών' : 'Φίλτρο περιοχών'}
                            className={toolButton(regions.length > 0 || panelDrawerOpen)}
                        >
                            {showDockedPanel ? <PanelLeftClose size={16} aria-hidden /> : <PanelLeftOpen size={16} aria-hidden />}
                            Περιοχές
                            {regions.length > 0 && <span className="text-xs tabular-nums text-laurel-700">{regions.length}</span>}
                        </button>

                        <CustomerPurchaseFilter
                            index={assortmentIndex}
                            value={purchaseFilter}
                            onChange={setPurchaseFilter}
                            matchCount={purchaseActive ? sorted.length : undefined}
                        />

                        {view !== 'map' && (
                            <div className="flex shrink-0 items-center gap-1">
                                <select
                                    value={matchSortActive || sortKey !== 'match' ? sortKey : 'name'}
                                    onChange={e => applySort(e.target.value as PageSortKey, sortOptions.find(o => o.key === e.target.value)?.defaultDir)}
                                    className={TOOL_SELECT}
                                    aria-label="Ταξινόμηση"
                                >
                                    {sortOptions.map(o => <option key={o.key} value={o.key}>{o.label}</option>)}
                                </select>
                                <IconButton
                                    icon={sortDir === 'asc' ? ArrowUpNarrowWide : ArrowDownWideNarrow}
                                    label={sortDir === 'asc' ? 'Αύξουσα' : 'Φθίνουσα'}
                                    onClick={() => applySort(sortKey, sortDir === 'asc' ? 'desc' : 'asc')}
                                />
                            </div>
                        )}
                        <SegmentedControl label="Προβολή" value={view} onChange={setView} options={VIEW_OPTIONS} />
                    </div>

                    {/* State, and what the filters leave */}
                    <div className="flex shrink-0 items-start justify-between gap-4">
                        <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2">
                            <CustomerCategoryFilter entries={regionScoped} value={categories} onChange={setCategories} />
                            {(kpis.noRegion > 0 || overlaps.length > 0) && (
                                <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Θέλουν έλεγχο">
                                    {overlaps.length > 0 && (
                                        <FilterChip dot={criticalOverlaps ? 'bg-red-600' : 'bg-slate-400'} active={overlapsOpen || Boolean(idFilter)} count={overlaps.length} onClick={() => setOverlapsOpen(true)}>
                                            {criticalOverlaps ? `Επικαλύψεις · ${criticalOverlaps} σε αποκλειστικότητα` : 'Επικαλύψεις'}
                                        </FilterChip>
                                    )}
                                    {kpis.noRegion > 0 && (
                                        <FilterChip dot="bg-amber-500" active={onlyNoRegion} count={kpis.noRegion} onClick={() => setRegions(onlyNoRegion ? [] : [NO_REGION_KEY])}>Χωρίς περιοχή</FilterChip>
                                    )}
                                </div>
                            )}
                        </div>
                        {hasFilters && (
                            <div className="flex shrink-0 items-center gap-1">
                                <span className="whitespace-nowrap text-xs tabular-nums text-slate-500" role="status">
                                    {sorted.length} από {kpis.total}
                                </span>
                                <Button size="sm" variant="quiet" icon={X} onClick={clearFilters}>Καθαρισμός όλων</Button>
                            </div>
                        )}
                    </div>

                    {(regions.length > 0 || purchaseActive || idFilter) && (
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {purchaseActive && (
                                <AppliedFilter icon={ShoppingBag} onRemove={() => setPurchaseFilter({ ...EMPTY_PURCHASE_FILTER, window: purchaseFilter.window })}>
                                    {purchaseFilterSummary(assortmentIndex, purchaseFilter) || 'Φίλτρο αγορών'}
                                    {!assortmentIndex && <Spinner size={12} />}
                                </AppliedFilter>
                            )}
                            {idFilter && (
                                <AppliedFilter icon={Radar} onRemove={() => setIdFilter(null)}>Πελάτες με επικάλυψη ({idFilter.length})</AppliedFilter>
                            )}
                            {regions.map(key => (
                                <AppliedFilter key={key} onRemove={() => setRegions(regions.filter(k => k !== key))}>{regionFilterLabel(key)}</AppliedFilter>
                            ))}
                        </div>
                    )}

                    {/* Content */}
                    {view === 'map' ? (
                        <Suspense fallback={(
                            <div className="mb-4 flex flex-1 items-center justify-center rounded-2xl border border-slate-200 bg-white text-sm text-slate-500">
                                <Spinner className="mr-2" size={18} /> Φόρτωση χάρτη…
                            </div>
                        )}>
                            <CustomersMap
                                className="mb-4 flex-1"
                                regionSelection={regions}
                                entries={sorted}
                                focusRequest={focusRequest}
                                onOpenCustomer={openCustomer}
                                onSaveLocation={handleSaveLocation}
                                canEditLocation={canEditLocation}
                            />
                        </Suspense>
                    ) : (
                        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pb-6 pr-1 md:-mr-7 md:pr-7">
                            {visibleSystemEntries.length > 0 && (
                                <div className="mb-3 grid gap-3 lg:grid-cols-2">
                                    {visibleSystemEntries.map(entry => (
                                        <SystemCustomerCard key={entry.customer.id} entry={entry} onOpen={() => openCustomer(entry.customer)} />
                                    ))}
                                </div>
                            )}

                            {isLoading ? (
                                <div className="grid gap-3" style={CARD_GRID_STYLE} aria-busy="true" aria-label="Φόρτωση πελατών">
                                    {Array.from({ length: 9 }, (_, i) => <CardSkeleton key={i} />)}
                                </div>
                            ) : emptyState || (view === 'list' ? (
                                <CustomerListView
                                    entries={sorted}
                                    renderInsight={insightFor}
                                    sortKey={sortKey === 'match' ? 'name' : sortKey}
                                    sortDir={sortDir}
                                    onSort={key => applySort(key)}
                                    onOpen={entry => openCustomer(entry.customer)}
                                    onShowOnMap={showOnMap}
                                />
                            ) : groups ? (
                                <div className="space-y-6">
                                    {groups.map(group => (
                                        <section key={group.id}>
                                            <div className="sticky top-0 z-10 mb-3 flex items-baseline gap-2 border-b border-slate-200 bg-slate-50 pb-2 pt-1">
                                                <h2 className="text-sm font-semibold text-slate-900">{group.label}</h2>
                                                <span className="text-xs tabular-nums text-slate-500">{group.entries.length}</span>
                                            </div>
                                            {renderCards(group.entries)}
                                        </section>
                                    ))}
                                </div>
                            ) : renderCards(sorted))}
                        </div>
                    )}
                </main>
            </div>

            {overlapsOpen && assortmentIndex && (
                <CustomerOverlapsPanel
                    index={assortmentIndex}
                    onClose={() => setOverlapsOpen(false)}
                    onOpenCustomer={openCustomerById}
                    onFilterCustomers={ids => setIdFilter(ids)}
                    paused={Boolean(selectedCustomer)}
                />
            )}

            {/* View/Edit Modal */}
            {selectedCustomer && !isCreating && orders && (
                <CustomerDetailsModal
                    customer={selectedCustomer}
                    orders={orders}
                    onClose={() => setSelectedCustomer(null)}
                    onUpdate={handleUpdateCustomer}
                    onDelete={handleDeleteCustomer}
                    onPrintOrder={onPrintOrder}
                    onOpenCustomer={openCustomerById}
                    onShowOnMap={() => {
                        const entry = directory.find(e => e.customer.id === selectedCustomer.id);
                        setSelectedCustomer(null);
                        if (entry?.location.coords) showOnMap(entry);
                        else setView('map');
                    }}
                />
            )}

            {isCreating && selectedCustomer && (
                <CreateCustomerModal
                    draft={selectedCustomer}
                    tagSuggestions={tagSuggestions}
                    onSave={handleCreateCustomer}
                    onCancel={() => { setIsCreating(false); setSelectedCustomer(null); }}
                />
            )}
        </div>
    );
}
