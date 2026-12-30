import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Download,
  History,
  LayoutGrid,
  List,
  MoreHorizontal,
  PackagePlus,
  PackageSearch,
  RefreshCw,
  ScanBarcode,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { Product } from '../../types';
import type { ParsedStockEntry } from '../../features/inventory';
import {
  buildInventoryItems,
  buildShelves,
  ensureCatalogInventoryAvailability,
  formatInventoryInteger,
  inventoryRepository,
  inventoryVariantKey as variantKey,
  buildWantedEntries,
  parseStockEntryInput,
} from '../../features/inventory';
import {
  applyInventoryPostingBalances,
  inventoryKeys,
  refreshInventoryAuditQueries,
  refreshInventoryAvailability,
  useActiveInventoryCountSessions,
  useInventoryAvailability,
  useInventoryEvents,
  useInventoryReconciliationStatus,
} from '../../hooks/api/useInventory';
import { useWarehouses, warehouseKeys } from '../../hooks/api/useWarehouses';
import { SYSTEM_IDS } from '../../lib/supabase';
import { useAuth } from '../AuthContext';
import { useUI } from '../UIProvider';
import DesktopPageHeader, { HeaderPrimaryButton } from '../DesktopPageHeader';
import MobileScreenHeader from '../mobile/MobileScreenHeader';
import { PAGE_CONTAINER } from '../ui/designTokens';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import IliosLoader from '../ui/IliosLoader';
import PageErrorState from '../ui/PageErrorState';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, SearchField, SegmentedControl } from '../ui/kit';
import BarcodeScanner from '../BarcodeScanner';
import { searchSkuProductOptions, type SkuPickerOption } from '../../utils/skuProductPicker';
import { matchingVariants, parseCatalogQuery } from '../../features/catalog/catalogSearch';
import InventoryStockList from './InventoryStockList';
import { PLACE_ICONS, PlaceRail, ShelfSection, type Place } from './InventoryShelves';
import { RecentMovements } from './MovementStories';
import InventoryItemDrawer from './InventoryItemDrawer';
import StockEntryDialog from './StockEntryDialog';
import InventoryCountSessionDialog from './InventoryCountSessionDialog';
import { InventoryHistoryDialog, ReconciliationDialog, WarehousesDialog } from './InventoryAdminDialogs';
import { downloadInventoryCsv } from './inventoryCsv';

/** Locations owned by another workflow; manual stock commands never target them. */
const CONSIGNMENT_WAREHOUSE_ID = SYSTEM_IDS.CONSIGNMENTS;
const WORKFLOW_OWNED_WAREHOUSE_IDS: ReadonlySet<string> = new Set([CONSIGNMENT_WAREHOUSE_ID]);
const AT_CUSTOMERS = '__customers';
/** Ready pieces that an open order waits for. */
const WANTED = '__wanted';
const VIEW_KEY = 'ilios.inventory.view';

type StockView = 'photos' | 'list';
const readView = (): StockView => {
  try { return localStorage.getItem(VIEW_KEY) === 'list' ? 'list' : 'photos'; } catch { return 'photos'; }
};

type ScanPurpose = 'navigate' | 'entry' | 'count-session';
type Panel = 'history' | 'warehouses' | 'reconciliation' | null;

interface InventoryWorkspaceProps {
  products?: Product[];
  compact?: boolean;
  onProductSelect?: (product: Product) => void;
  onOpenConsignments?: () => void;
}

function OverflowMenu({ items }: { items: Array<{ label: string; icon: React.ElementType; onClick: () => void; badge?: number; hidden?: boolean }> }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (event: MouseEvent) => { if (!ref.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  useEscapeToClose(() => setOpen(false), !open);
  const badge = items.reduce((sum, item) => sum + (item.hidden ? 0 : item.badge || 0), 0);
  return (
    <div ref={ref} className="relative">
      <IconButton icon={MoreHorizontal} label="Περισσότερα" bordered active={open} onClick={() => setOpen((current) => !current)} aria-haspopup="menu" aria-expanded={open} />
      {badge > 0 && <span className="pointer-events-none absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-slate-50 bg-red-600" aria-hidden="true" />}
      {open && (
        <div role="menu" className="absolute right-0 top-full z-40 mt-1 w-64 rounded-xl border border-slate-200 bg-white py-1 shadow-xl animate-in fade-in">
          {items.filter((item) => !item.hidden).map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.label} type="button" role="menuitem" onClick={() => { setOpen(false); item.onClick(); }} className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 hover:text-slate-900">
                <Icon size={16} className="text-slate-400" /> <span className="flex-1">{item.label}</span>
                {(item.badge || 0) > 0 && <span className="rounded-md bg-red-50 px-1.5 text-xs font-semibold tabular-nums text-red-700">{item.badge}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default function InventoryWorkspace({ products = [], compact = false, onProductSelect, onOpenConsignments }: InventoryWorkspaceProps) {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { showToast } = useUI();
  const isAdmin = profile?.role === 'admin';
  const canOperate = profile?.role === 'admin' || profile?.role === 'user';

  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [warehouseFilter, setWarehouseFilter] = useState<string>('all');
  const [view, setView] = useState<StockView>(readView);
  const [openItemKey, setOpenItemKey] = useState<string | null>(null);
  const [entry, setEntry] = useState<{ entries: ParsedStockEntry[]; warehouseId?: string } | null>(null);
  const [incomingScan, setIncomingScan] = useState<{ entry: ParsedStockEntry; nonce: number } | null>(null);
  const [scanPurpose, setScanPurpose] = useState<ScanPurpose | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [countSessionOpen, setCountSessionOpen] = useState(false);
  const [countScan, setCountScan] = useState<SkuPickerOption | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const availabilityQuery = useInventoryAvailability();
  const reconciliationQuery = useInventoryReconciliationStatus(isAdmin);
  const eventsQuery = useInventoryEvents(true, 60, !isAdmin);
  const activeSessionsQuery = useActiveInventoryCountSessions(isAdmin);
  const warehousesQuery = useWarehouses();
  const rows = availabilityQuery.data || [];
  const warehouses = warehousesQuery.data || [];
  const manualWarehouses = useMemo(() => warehouses.filter((warehouse) => !WORKFLOW_OWNED_WAREHOUSE_IDS.has(warehouse.id)), [warehouses]);
  const productsBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
  const defaultWarehouse = useMemo(() => warehouses.find((warehouse) => warehouse.type === 'Central') || warehouses[0], [warehouses]);
  const navigationRows = useMemo(() => ensureCatalogInventoryAvailability(rows, products, defaultWarehouse), [rows, products, defaultWarehouse]);
  const blockingIssues = reconciliationQuery.data?.blockingCount || 0;

  const items = useMemo(() => buildInventoryItems(navigationRows, productsBySku, CONSIGNMENT_WAREHOUSE_ID), [navigationRows, productsBySku]);

  const totals = useMemo(() => items.reduce((sum, item) => ({
    onHand: sum.onHand + item.onHand,
    available: sum.available + item.available,
    reserved: sum.reserved + item.reserved,
    atCustomers: sum.atCustomers + item.atCustomers,
  }), { onHand: 0, available: 0, reserved: 0, atCustomers: 0 }), [items]);

  const warehouseTotals = useMemo(() => {
    const map = new Map<string, { onHand: number; reserved: number; skus: number }>();
    rows.forEach((row) => {
      const current = map.get(row.warehouseId) || { onHand: 0, reserved: 0, skus: 0 };
      current.onHand += row.onHand;
      current.reserved += row.reserved;
      if (row.onHand > 0) current.skus += 1;
      map.set(row.warehouseId, current);
    });
    return map;
  }, [rows]);

  /** Warehouses that hold pieces, in the usual order: the columns of the list. Independent of the filters, so columns stay put. */
  const stockLocations = useMemo(() => {
    const names = new Map<string, string>();
    items.forEach((item) => item.rows.forEach((row) => { if (row.onHand !== 0) names.set(row.warehouseId, row.warehouseName); }));
    const order = new Map(manualWarehouses.map((warehouse, index) => [warehouse.id, index]));
    return Array.from(names, ([id, name]) => ({ id, name }))
      .sort((left, right) => (order.get(left.id) ?? Number.MAX_SAFE_INTEGER) - (order.get(right.id) ?? Number.MAX_SAFE_INTEGER));
  }, [items, manualWarehouses]);

  const searchTerm = deferredSearch.trim();
  /** A search asks «do we have it?» about the whole catalogue, wherever the piece may be. What exists comes first. */
  const answers = useMemo(() => {
    if (!searchTerm) return null;
    const exact = parseStockEntryInput(searchTerm, products);
    const exactKey = exact.ok ? variantKey(exact.entry.product.sku, exact.entry.variantSuffix) : null;
    const query = parseCatalogQuery(searchTerm);
    const upper = searchTerm.toLocaleUpperCase('el-GR');
    const matched = new Map<string, ReadonlySet<string>>();
    if (query) {
      products.forEach((product) => {
        // «διαθέσιμα» is answered here from the balances, not from the copy kept on the product.
        const found = matchingVariants(product, { ...query, inStock: false });
        if (found.length > 0) matched.set(product.sku, new Set(found.map((index) => product.variants?.[index]?.suffix ?? '')));
      });
    }
    const rank = (item: (typeof items)[number]) => (item.key === exactKey ? 0 : item.onHand > 0 ? 1 : item.atCustomers > 0 ? 2 : 3);
    return items
      .filter((item) => {
        if (query?.inStock && item.available <= 0) return false;
        return item.key === exactKey
          || matched.get(item.productSku)?.has(item.variantSuffix)
          // «X» asks for a finish, not for every code with an X in it.
          || !(query?.finishes || query?.stones) && [`${item.productSku}${item.variantSuffix}`, item.product?.description, item.product?.variants?.find((variant) => variant.suffix === item.variantSuffix)?.description]
            .some((value) => String(value || '').toLocaleUpperCase('el-GR').includes(upper));
      })
      .sort((left, right) => rank(left) - rank(right));
  }, [items, products, searchTerm]);

  const placeNames = useMemo(() => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.id === CONSIGNMENT_WAREHOUSE_ID ? 'Σε πελάτες' : warehouse.name])), [warehouses]);
  const stocked = useMemo(() => items.filter((item) => item.onHand !== 0 || item.reserved !== 0 || item.atCustomers > 0), [items]);
  const shelves = useMemo(() => buildShelves(stocked, manualWarehouses), [stocked, manualWarehouses]);
  const customerShelf = useMemo(() => ({
    id: AT_CUSTOMERS,
    name: 'Σε πελάτες',
    quantity: totals.atCustomers,
    entries: stocked.filter((item) => item.atCustomers > 0).map((item) => ({ item, quantity: item.atCustomers, reserved: 0, rows: [] })),
  }), [stocked, totals.atCustomers]);
  const wantedShelf = useMemo(() => {
    const entries = buildWantedEntries(stocked);
    return { id: WANTED, name: 'Ζητούνται', quantity: entries.reduce((sum, entry) => sum + entry.quantity, 0), entries };
  }, [stocked]);

  const places = useMemo<Place[]>(() => {
    const photosOf = (list: Array<{ item: (typeof items)[number] }>) => Array.from(new Set(list.map(({ item }) => item.product?.image_url).filter((url): url is string => Boolean(url)))).slice(0, 3);
    const types = new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.type]));
    return [
      { id: 'all', name: 'Όλα τα τεμάχια', quantity: totals.onHand + totals.atCustomers, icon: PLACE_ICONS.all, photos: [] },
      ...(wantedShelf.entries.length > 0 ? [{ id: WANTED, name: wantedShelf.name, quantity: wantedShelf.quantity, icon: PLACE_ICONS.wanted, photos: photosOf(wantedShelf.entries) }] : []),
      // An empty place is offered only while it is the one on screen; all of them are under «Αποθήκες».
      ...shelves.filter((shelf) => shelf.entries.length > 0 || shelf.id === warehouseFilter)
        .map((shelf) => ({ id: shelf.id, name: shelf.name, quantity: shelf.quantity, icon: PLACE_ICONS[types.get(shelf.id) || 'Other'] || PLACE_ICONS.Other, photos: photosOf(shelf.entries) })),
      ...(customerShelf.entries.length > 0 || warehouseFilter === AT_CUSTOMERS ? [{ id: AT_CUSTOMERS, name: customerShelf.name, quantity: customerShelf.quantity, icon: PLACE_ICONS.customers, photos: photosOf(customerShelf.entries), tone: 'external' as const }] : []),
    ];
  }, [customerShelf, shelves, totals, wantedShelf, warehouseFilter, warehouses]);

  // The last ready piece may leave while its place is on screen.
  const activePlace = places.some((place) => place.id === warehouseFilter) ? warehouseFilter : 'all';
  const visibleShelves = [...(activePlace === WANTED ? [wantedShelf] : []), ...shelves, customerShelf]
    .filter((shelf) => (activePlace === 'all' ? shelf.entries.length > 0 : shelf.id === activePlace));
  const listedItems = useMemo(() => {
    if (activePlace === 'all') return stocked;
    if (activePlace === AT_CUSTOMERS) return stocked.filter((item) => item.atCustomers > 0);
    if (activePlace === WANTED) return wantedShelf.entries.map((entry) => entry.item);
    return stocked.filter((item) => item.rows.some((row) => row.warehouseId === activePlace && (row.onHand !== 0 || row.reserved !== 0)));
  }, [activePlace, stocked, wantedShelf]);
  const filteredItems = answers ?? listedItems;

  const openItem = openItemKey ? items.find((item) => item.key === openItemKey) : undefined;
  const openItemRows = useMemo(
    () => (openItem ? navigationRows.filter((row) => row.productSku === openItem.productSku && row.variantSuffix === openItem.variantSuffix) : []),
    [navigationRows, openItem],
  );

  const refreshInventory = () => refreshInventoryAvailability(queryClient);

  const manualRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshInventory(), queryClient.invalidateQueries({ queryKey: warehouseKeys.all })]);
      showToast('Τα υπόλοιπα ανανεώθηκαν.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η ανανέωση δεν ολοκληρώθηκε.', 'error');
    } finally {
      setRefreshing(false);
    }
  };

  const handleScan = (code: string) => {
    const purpose = scanPurpose;
    setScanPurpose(null);
    const parsed = parseStockEntryInput(code, products);
    if (!parsed.ok) {
      showToast(`Ο κωδικός «${code}» δεν βρέθηκε.`, 'warning');
      return;
    }
    const { product, variantSuffix } = parsed.entry;
    if (purpose === 'entry') {
      setIncomingScan({ entry: parsed.entry, nonce: Date.now() });
    } else if (purpose === 'count-session') {
      setCountScan(searchSkuProductOptions(products, `${product.sku}${variantSuffix}`, 1)[0] || null);
      setCountSessionOpen(true);
    } else {
      setOpenItemKey(variantKey(product.sku, variantSuffix));
    }
  };

  const exportCsv = () => {
    downloadInventoryCsv(
      `apothema-${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'Παραλλαγή', 'Πλήρες SKU', 'Κατηγορία', 'Μέγεθος', 'Αποθήκη', 'Φυσικό', 'Δεσμευμένο', 'Διαθέσιμο'],
      filteredItems.flatMap((item) => item.rows
        .filter((row) => row.onHand !== 0 || row.reserved !== 0)
        .map((row) => [
          row.productSku, row.variantSuffix, `${row.productSku}${row.variantSuffix}`,
          item.product?.category || '', row.sizeInfo, row.warehouseName, row.onHand, row.reserved, row.available,
        ])),
    );
  };

  const openEntry = (entries: ParsedStockEntry[] = [], warehouseId?: string) => setEntry({ entries, warehouseId });

  const isRefreshing = refreshing || (availabilityQuery.isFetching && !availabilityQuery.isLoading);

  const actions = (
    <div className="flex items-center gap-2">
      {isAdmin && (
        <HeaderPrimaryButton icon={PackagePlus} onClick={() => openEntry()}>
          Καταχώριση
        </HeaderPrimaryButton>
      )}
      <OverflowMenu
        items={[
          { label: 'Συνεδρία απογραφής', icon: ClipboardCheck, onClick: () => setCountSessionOpen(true), hidden: !isAdmin, badge: activeSessionsQuery.data?.length || 0 },
          { label: 'Ιστορικό κινήσεων', icon: History, onClick: () => setPanel('history') },
          { label: 'Αποθήκες', icon: Building2, onClick: () => setPanel('warehouses') },
          { label: 'Συμφωνία αποθέματος', icon: ClipboardList, onClick: () => setPanel('reconciliation'), hidden: !isAdmin, badge: blockingIssues },
          { label: 'Εξαγωγή CSV', icon: Download, onClick: exportCsv },
          { label: isRefreshing ? 'Ανανέωση…' : 'Ανανέωση', icon: RefreshCw, onClick: () => { void manualRefresh(); } },
        ]}
      />
    </div>
  );

  if (availabilityQuery.isLoading) {
    return <IliosLoader shape="list" withHeader label="Φόρτωση αποθέματος…" />;
  }
  if (availabilityQuery.isError) {
    return (
      <PageErrorState
        title="Δεν φορτώθηκε το απόθεμα"
        message={availabilityQuery.error instanceof Error ? availabilityQuery.error.message : 'Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.'}
        onRetry={() => { void availabilityQuery.refetch(); }}
      />
    );
  }

  const openSession = activeSessionsQuery.data?.length || 0;
  const changeView = (next: StockView) => {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* The choice simply is not remembered. */ }
  };
  const stockList = (
    <InventoryStockList
      items={filteredItems}
      locations={stockLocations}
      showReserved={totals.reserved > 0}
      showAtCustomers={totals.atCustomers > 0}
      activeLocationId={activePlace}
      resetKey={`${searchTerm}|${activePlace}`}
      emptyHint={answers ? 'Δεν βρέθηκε κωδικός.' : 'Δεν υπάρχει απόθεμα εδώ.'}
      onOpen={(item) => setOpenItemKey(item.key)}
    />
  );
  const addHere = (warehouseId?: string) => (isAdmin ? <Button icon={PackagePlus} onClick={() => openEntry([], warehouseId)}>Προσθήκη τεμαχίων</Button> : undefined);

  return (
    <div className={PAGE_CONTAINER}>
      {compact ? (
        <MobileScreenHeader icon={WarehouseIcon} title="Αποθήκη" sticky={false} right={actions} />
      ) : (
        <DesktopPageHeader icon={WarehouseIcon} title="Αποθήκη & Στοκ" tail={actions} className="z-30" />
      )}

      <div className="space-y-5 px-4 sm:px-0">
        {isAdmin && blockingIssues > 0 && (
          <button type="button" onClick={() => setPanel('reconciliation')} className="flex w-full items-center gap-3 rounded-2xl bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 transition-colors hover:bg-amber-100">
            <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
            <span className="flex-1"><strong>{formatInventoryInteger(blockingIssues)} εκκρεμότητες συμφωνίας</strong> μπλοκάρουν κινήσεις σε κάποια είδη.</span>
            <span className="font-semibold">Άνοιγμα</span>
          </button>
        )}
        {isAdmin && openSession > 0 && (
          <button type="button" onClick={() => setCountSessionOpen(true)} className="flex w-full items-center gap-3 rounded-2xl bg-sky-50 px-4 py-3 text-left text-sm text-sky-900 transition-colors hover:bg-sky-100">
            <ClipboardCheck size={18} className="shrink-0" aria-hidden="true" />
            <span className="flex-1">{openSession === 1 ? 'Μία απογραφή δεν έχει ολοκληρωθεί.' : `${formatInventoryInteger(openSession)} απογραφές δεν έχουν ολοκληρωθεί.`}</span>
            <span className="font-semibold">Συνέχεια</span>
          </button>
        )}

        <div className="flex items-center gap-2">
          <SearchField skuAware
            value={search}
            onChange={setSearch}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') return;
              const parsed = parseStockEntryInput(search, products);
              if (parsed.ok) setOpenItemKey(variantKey(parsed.entry.product.sku, parsed.entry.variantSuffix));
            }}
            placeholder={compact ? 'Το έχουμε; Κωδικός ή είδος' : 'Το έχουμε; Κωδικός, είδος, μέταλλο ή πέτρα'}
            label="Αναζήτηση κωδικού ή είδους σε όλες τις αποθήκες"
            size="lg"
            className="flex-1 lg:max-w-xl"
          />
          <IconButton icon={ScanBarcode} label="Σάρωση" onClick={() => setScanPurpose('navigate')} bordered className="h-12 w-12" />
          {!compact && !answers && stocked.length > 0 && (
            <SegmentedControl<StockView>
              label="Εμφάνιση"
              value={view}
              onChange={changeView}
              options={[{ value: 'photos', label: 'Φωτογραφίες', icon: LayoutGrid, iconOnly: true }, { value: 'list', label: 'Λίστα', icon: List, iconOnly: true }]}
              className="ml-auto"
            />
          )}
        </div>

        {answers ? stockList : (
          <>
            {stocked.length > 0 && <PlaceRail places={places} value={activePlace} onChange={setWarehouseFilter} />}
            <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_23rem]">
              <div className="min-w-0 space-y-6">
                {stocked.length === 0 ? (
                  <EmptyState icon={PackageSearch} title="Δεν υπάρχουν τεμάχια σε καμία αποθήκη." hint="Αναζητήστε έναν κωδικό ή καταχωρίστε όσα έχετε έτοιμα." action={addHere()} />
                ) : view === 'list' && !compact ? stockList : visibleShelves.map((shelf) => (shelf.entries.length === 0 ? (
                  <EmptyState key={shelf.id} icon={PackageSearch} title={`Δεν υπάρχουν τεμάχια: ${shelf.name}`} action={shelf.id === AT_CUSTOMERS ? undefined : addHere(shelf.id)} />
                ) : (
                  <ShelfSection
                    key={shelf.id}
                    shelf={shelf}
                    external={shelf.id === AT_CUSTOMERS}
                    onAdd={isAdmin && shelf.id !== AT_CUSTOMERS && shelf.id !== WANTED ? () => openEntry([], shelf.id) : undefined}
                    onOpenPlace={shelf.id === AT_CUSTOMERS ? onOpenConsignments : undefined}
                    onOpen={(shelfEntry) => setOpenItemKey(shelfEntry.item.key)}
                  />
                )))}
              </div>
              <RecentMovements
                events={eventsQuery.data || []}
                loading={eventsQuery.isLoading}
                productsBySku={productsBySku}
                placeNames={placeNames}
                onOpen={(event) => setOpenItemKey(variantKey(event.productSku, event.variantSuffix))}
                onOpenAll={() => setPanel('history')}
              />
            </div>
          </>
        )}
      </div>

      {openItem && (
        <InventoryItemDrawer
          product={openItem.product}
          productSku={openItem.productSku}
          variantSuffix={openItem.variantSuffix}
          rows={openItemRows}
          manualWarehouses={manualWarehouses}
          consignmentWarehouseId={CONSIGNMENT_WAREHOUSE_ID}
          isAdmin={isAdmin}
          canOperate={canOperate}
          onAddStock={(warehouseId) => {
            if (!openItem.product) return;
            openEntry([{ product: openItem.product, variantSuffix: openItem.variantSuffix, sizeInfo: '', quantity: 1 }], warehouseId);
          }}
          onOpenConsignments={onOpenConsignments}
          onProductSelect={onProductSelect}
          onChanged={refreshInventory}
          onClose={() => setOpenItemKey(null)}
        />
      )}

      {entry && isAdmin && (
        <StockEntryDialog
          products={products}
          warehouses={manualWarehouses}
          availability={navigationRows}
          profileId={profile?.id}
          initialEntries={entry.entries}
          initialWarehouseId={entry.warehouseId}
          incoming={incomingScan}
          onRequestScan={() => setScanPurpose('entry')}
          onPosted={async (result) => {
            applyInventoryPostingBalances(queryClient, result.balances, warehouses);
            await refreshInventoryAuditQueries(queryClient);
          }}
          onClose={() => { setEntry(null); setIncomingScan(null); }}
        />
      )}

      {scanPurpose && (
        // Above the entry sheet, so scanning adds lines without closing it.
        <div className="relative z-600">
          <BarcodeScanner products={products} onScan={handleScan} onClose={() => setScanPurpose(null)} />
        </div>
      )}

      {panel === 'history' && (
        <InventoryHistoryDialog productsBySku={productsBySku} placeNames={placeNames} warehouses={warehouses} isAdmin={isAdmin} onClose={() => setPanel(null)} onRefresh={refreshInventory} />
      )}
      {panel === 'warehouses' && (
        <WarehousesDialog
          warehouses={warehouses}
          totals={warehouseTotals}
          protectedIds={WORKFLOW_OWNED_WAREHOUSE_IDS}
          isAdmin={isAdmin}
          onClose={() => setPanel(null)}
          onRefresh={refreshInventory}
          onShowWarehouse={(warehouseId) => {
            setWarehouseFilter(warehouseId === CONSIGNMENT_WAREHOUSE_ID ? AT_CUSTOMERS : warehouseId);
            setPanel(null);
          }}
        />
      )}
      {panel === 'reconciliation' && isAdmin && (
        <ReconciliationDialog warehouses={manualWarehouses} onClose={() => setPanel(null)} onResolved={refreshInventory} />
      )}

      {countSessionOpen && isAdmin && (
        <InventoryCountSessionDialog
          products={products}
          warehouses={manualWarehouses}
          availability={navigationRows}
          profileId={profile?.id}
          expectedIdentityCount={products.reduce((total, product) => total + Math.max(1, product.variants?.length || 0), 0)}
          scannedSelection={countScan}
          onRequestScan={() => { setCountSessionOpen(false); setScanPurpose('count-session'); }}
          onConsumeScannedSelection={() => setCountScan(null)}
          onStart={({ clientSessionId, title, reason, warehouseId }) => inventoryRepository.startInventoryCountSession({
            name: title, reason, warehouseIds: [warehouseId], idempotencyKey: clientSessionId,
          })}
          onPostBatch={(sessionId, batch) => inventoryRepository.postInventoryCountBatch({
            sessionId,
            lines: batch.input.lines,
            idempotencyKey: batch.input.idempotencyKey || `inventory-count:${sessionId}:${crypto.randomUUID()}`,
          })}
          onApplyBalances={async (balances) => {
            applyInventoryPostingBalances(queryClient, balances, warehouses);
            await refreshInventoryAuditQueries(queryClient);
          }}
          onComplete={async (session, allowPartial) => {
            await inventoryRepository.completeInventoryCountSession({
              sessionId: session.sessionId,
              idempotencyKey: `inventory-count-complete:${session.sessionId}:${allowPartial ? 'partial' : 'full'}`,
              allowPartial,
            });
            await refreshInventory();
          }}
          onListActiveSessions={() => queryClient.fetchQuery({
            queryKey: inventoryKeys.countSessions(),
            queryFn: () => inventoryRepository.listCountSessions('active'),
            staleTime: 0,
          })}
          onLoadPostedEntries={(sessionId) => inventoryRepository.getCountSessionPostedEntries(sessionId)}
          onAbandon={async (sessionId, reason) => {
            await inventoryRepository.abandonInventoryCountSession({
              sessionId, reason, idempotencyKey: `inventory-count-abandon:${sessionId}:${crypto.randomUUID()}`,
            });
            await queryClient.invalidateQueries({ queryKey: inventoryKeys.countSessions() });
          }}
          onClose={() => {
            setCountSessionOpen(false);
            setCountScan(null);
            void queryClient.invalidateQueries({ queryKey: inventoryKeys.countSessions() });
          }}
        />
      )}
    </div>
  );
}
