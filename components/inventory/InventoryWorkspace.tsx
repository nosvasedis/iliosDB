import React, { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  ClipboardList,
  Download,
  History,
  MoreHorizontal,
  PackagePlus,
  RefreshCw,
  ScanBarcode,
  Warehouse as WarehouseIcon,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { Product } from '../../types';
import type { ParsedStockEntry } from '../../features/inventory';
import {
  ensureCatalogInventoryAvailability,
  formatInventoryInteger,
  inventoryRepository,
  parseStockEntryInput,
} from '../../features/inventory';
import {
  applyInventoryPostingBalances,
  inventoryKeys,
  refreshInventoryAuditQueries,
  refreshInventoryAvailability,
  useActiveInventoryCountSessions,
  useInventoryAvailability,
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
import { Button, FilterChip, IconButton, SearchField } from '../ui/kit';
import BarcodeScanner from '../BarcodeScanner';
import { searchSkuProductOptions, type SkuPickerOption } from '../../utils/skuProductPicker';
import InventoryStockList, { type InventoryVariantItem } from './InventoryStockList';
import InventoryItemDrawer from './InventoryItemDrawer';
import StockEntryDialog from './StockEntryDialog';
import InventoryCountSessionDialog from './InventoryCountSessionDialog';
import { InventoryHistoryDialog, ReconciliationDialog, WarehousesDialog } from './InventoryAdminDialogs';
import { downloadInventoryCsv } from './inventoryCsv';
import { TOOLBAR_SELECT } from '../resources/ResourcePageParts';

/** Locations owned by another workflow; manual stock commands never target them. */
const CONSIGNMENT_WAREHOUSE_ID = SYSTEM_IDS.CONSIGNMENTS;
const WORKFLOW_OWNED_WAREHOUSE_IDS: ReadonlySet<string> = new Set([CONSIGNMENT_WAREHOUSE_ID]);
const AT_CUSTOMERS = '__customers';

type ScanPurpose = 'navigate' | 'entry' | 'count-session';
type Panel = 'history' | 'warehouses' | 'reconciliation' | null;

interface InventoryWorkspaceProps {
  products?: Product[];
  compact?: boolean;
  onProductSelect?: (product: Product) => void;
  onOpenConsignments?: () => void;
}

function variantKey(productSku: string, variantSuffix: string) {
  return `${productSku}::${variantSuffix}`;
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

interface LocationOption { id: string; label: string; count?: number }

/** Locations as chips while they fit on one line, otherwise as a select. Phones scroll the chips sideways. */
function LocationFilter({ options, value, onChange }: { options: LocationOption[]; value: string; onChange: (id: string) => void }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const [fits, setFits] = useState(true);
  useLayoutEffect(() => {
    const frame = frameRef.current;
    const chips = chipsRef.current;
    if (!frame || !chips || typeof ResizeObserver === 'undefined') return undefined;
    // The chips stay mounted (hidden) at their natural width, so they return when there is room again.
    const measure = () => setFits(chips.offsetWidth <= frame.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frame);
    observer.observe(chips);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={frameRef} className="ilios-no-scrollbar relative -mx-4 min-w-0 overflow-x-auto px-4 sm:mx-0 lg:flex-1 sm:overflow-hidden sm:px-0">
      <div ref={chipsRef} role="group" aria-label="Αποθήκη" className={`flex w-max gap-1.5 ${fits ? '' : 'sm:invisible sm:absolute sm:left-0 sm:top-0'}`}>
        {options.map((option) => (
          <FilterChip key={option.id} active={value === option.id} onClick={() => onChange(option.id)} count={option.count} className="max-sm:h-10">{option.label}</FilterChip>
        ))}
      </div>
      {!fits && (
        <select aria-label="Αποθήκη" value={value} onChange={(event) => onChange(event.target.value)} className={`${TOOLBAR_SELECT} max-w-72! max-sm:hidden`}>
          {options.map((option) => (
            <option key={option.id} value={option.id}>{option.id === 'all' ? 'Όλες οι αποθήκες' : `${option.label} (${formatInventoryInteger(option.count || 0)})`}</option>
          ))}
        </select>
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
  const [showAll, setShowAll] = useState(false);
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
  const activeSessionsQuery = useActiveInventoryCountSessions(isAdmin);
  const warehousesQuery = useWarehouses();
  const rows = availabilityQuery.data || [];
  const warehouses = warehousesQuery.data || [];
  const manualWarehouses = useMemo(() => warehouses.filter((warehouse) => !WORKFLOW_OWNED_WAREHOUSE_IDS.has(warehouse.id)), [warehouses]);
  const productsBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
  const defaultWarehouse = useMemo(() => warehouses.find((warehouse) => warehouse.type === 'Central') || warehouses[0], [warehouses]);
  const navigationRows = useMemo(() => ensureCatalogInventoryAvailability(rows, products, defaultWarehouse), [rows, products, defaultWarehouse]);
  const blockingIssues = reconciliationQuery.data?.blockingCount || 0;

  const items = useMemo<InventoryVariantItem[]>(() => {
    const map = new Map<string, InventoryVariantItem>();
    navigationRows.forEach((row) => {
      const key = variantKey(row.productSku, row.variantSuffix);
      let item = map.get(key);
      if (!item) {
        item = { key, productSku: row.productSku, variantSuffix: row.variantSuffix, product: productsBySku.get(row.productSku), rows: [], onHand: 0, available: 0, reserved: 0, atCustomers: 0 };
        map.set(key, item);
      }
      if (row.warehouseId === CONSIGNMENT_WAREHOUSE_ID) {
        item.atCustomers += row.onHand;
        return;
      }
      item.rows.push(row);
      item.onHand += row.onHand;
      item.available += row.available;
      item.reserved += row.reserved;
    });
    return Array.from(map.values()).sort((left, right) => (
      left.productSku.localeCompare(right.productSku, 'el-GR', { numeric: true })
      || left.variantSuffix.localeCompare(right.variantSuffix, 'el-GR')
    ));
  }, [navigationRows, productsBySku]);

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

  const searchTerm = deferredSearch.trim().toLocaleUpperCase('el-GR');
  const filteredItems = useMemo(() => {
    // `RN001P 62` searches the variant; the size tail only narrows nothing further.
    const term = searchTerm.split(/[\s-]+/)[0] || '';
    return items.filter((item) => {
      if (term) {
        const haystack = [
          `${item.productSku}${item.variantSuffix}`,
          item.product?.category,
          item.product?.description,
          item.product?.variants?.find((variant) => variant.suffix === item.variantSuffix)?.description,
        ].map((value) => String(value || '').toLocaleUpperCase('el-GR'));
        if (!haystack.some((value) => value.includes(term))) return false;
      }
      if (warehouseFilter === AT_CUSTOMERS) return item.atCustomers > 0;
      if (warehouseFilter !== 'all') return item.rows.some((row) => row.warehouseId === warehouseFilter && (row.onHand !== 0 || row.reserved !== 0));
      if (!term && !showAll) return item.onHand !== 0 || item.reserved !== 0 || item.atCustomers > 0;
      return true;
    });
  }, [items, searchTerm, warehouseFilter, showAll]);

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

  // The chips below carry the count of each location, so the totals need only one line.
  const summary = [
    totals.onHand === 1 ? '1 τεμάχιο στις αποθήκες' : `${formatInventoryInteger(totals.onHand)} τεμάχια στις αποθήκες`,
    totals.reserved > 0 ? `${formatInventoryInteger(totals.reserved)} δεσμευμένα, ${formatInventoryInteger(totals.available)} διαθέσιμα` : '',
    totals.atCustomers > 0 ? `${formatInventoryInteger(totals.atCustomers)} σε πελάτες` : '',
  ].filter(Boolean).join(' · ');

  const catalogToggle = !searchTerm && warehouseFilter === 'all' ? (
    <Button variant="quiet" size="sm" onClick={() => setShowAll((current) => !current)}>
      {showAll ? 'Μόνο κωδικοί με απόθεμα' : 'Εμφάνιση όλου του καταλόγου'}
    </Button>
  ) : null;

  return (
    <div className={PAGE_CONTAINER}>
      {compact ? (
        <MobileScreenHeader icon={WarehouseIcon} title="Αποθήκη" subtitle={summary} sticky={false} right={actions} />
      ) : (
        <DesktopPageHeader icon={WarehouseIcon} title="Αποθήκη & Στοκ" subtitle={summary} tail={actions} className="z-30" />
      )}

      <div className="space-y-4 px-4 sm:px-0">
        {isAdmin && blockingIssues > 0 && (
          <button type="button" onClick={() => setPanel('reconciliation')} className="flex w-full items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm text-amber-900 transition-colors hover:border-amber-300">
            <AlertTriangle size={18} className="shrink-0" aria-hidden="true" />
            <span className="flex-1"><strong>{formatInventoryInteger(blockingIssues)} εκκρεμότητες συμφωνίας</strong> μπλοκάρουν κινήσεις σε κάποια είδη.</span>
            <span className="font-semibold">Άνοιγμα</span>
          </button>
        )}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="flex shrink-0 gap-2 lg:w-64 xl:w-80">
            <SearchField
              value={search}
              onChange={setSearch}
              onKeyDown={(event) => {
                if (event.key !== 'Enter') return;
                const parsed = parseStockEntryInput(search, products);
                if (parsed.ok) setOpenItemKey(variantKey(parsed.entry.product.sku, parsed.entry.variantSuffix));
              }}
              placeholder="SKU ή κατηγορία…"
              label="Αναζήτηση SKU, κατηγορίας"
              size={compact ? 'lg' : 'md'}
              className="flex-1"
            />
            <IconButton icon={ScanBarcode} label="Σάρωση" onClick={() => setScanPurpose('navigate')} bordered className={compact ? 'h-12 w-12' : ''} />
          </div>
          <LocationFilter
            value={warehouseFilter}
            onChange={setWarehouseFilter}
            options={[
              { id: 'all', label: 'Όλες', count: totals.onHand },
              ...manualWarehouses.map((warehouse) => ({ id: warehouse.id, label: warehouse.name, count: warehouseTotals.get(warehouse.id)?.onHand || 0 })),
              { id: AT_CUSTOMERS, label: 'Σε πελάτες', count: totals.atCustomers },
            ]}
          />
        </div>

        <InventoryStockList
          items={filteredItems}
          locations={stockLocations}
          showReserved={totals.reserved > 0}
          showAtCustomers={totals.atCustomers > 0}
          activeLocationId={warehouseFilter}
          resetKey={`${searchTerm}|${warehouseFilter}|${showAll}`}
          emptyHint={searchTerm ? 'Δεν βρέθηκε κωδικός.' : 'Δεν υπάρχει απόθεμα εδώ.'}
          emptyAction={catalogToggle}
          footer={catalogToggle ? <div className="flex justify-center border-t border-slate-100 py-2">{catalogToggle}</div> : null}
          onOpen={(item) => setOpenItemKey(item.key)}
        />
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
        <InventoryHistoryDialog warehouses={warehouses} isAdmin={isAdmin} onClose={() => setPanel(null)} onRefresh={refreshInventory} />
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
