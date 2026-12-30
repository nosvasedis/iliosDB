import { skuTraitTest } from '../../utils/skuTraits';
import Spinner from '../ui/Spinner';
import React, { useDeferredValue, useMemo, useState } from 'react';
import { Download, History, X } from 'lucide-react';
import type { Product, Warehouse } from '../../types';
import type { InventoryEvent, InventoryMovement } from '../../features/inventory';
import {
  formatInventoryDateTime,
  getInventoryEventReversalState,
  getInventoryOperationCategory,
  getInventoryOperationLabel,
  groupMovementStories,
  INVENTORY_OPERATION_CATEGORIES,
  pairInventoryMovements,
  type InventoryOperationCategory,
} from '../../features/inventory';
import EmptyState from '../ui/EmptyState';
import { Button, SearchField } from '../ui/kit';
import { MovementDays } from './MovementStories';
import { downloadInventoryCsv } from './inventoryCsv';

interface InventoryMovementsPanelProps {
  productsBySku: ReadonlyMap<string, Product>;
  placeNames: ReadonlyMap<string, string>;
  events: InventoryEvent[];
  loading: boolean;
  fetching: boolean;
  limit: number;
  warehouses: Warehouse[];
  isAdmin: boolean;
  onLoadMore: () => void;
  onReverse: (event: InventoryEvent) => void;
}

type CategoryFilter = 'all' | InventoryOperationCategory['id'];

const SELECT = 'h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base font-medium text-slate-800 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:h-10 sm:text-sm';

export default function InventoryMovementsPanel({
  productsBySku,
  placeNames,
  events,
  loading,
  fetching,
  limit,
  warehouses,
  isAdmin,
  onLoadMore,
  onReverse,
}: InventoryMovementsPanelProps) {
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [warehouseId, setWarehouseId] = useState('all');
  const warehouseNames = useMemo(
    () => new Map(warehouses.map((warehouse) => [warehouse.id, warehouse.name])),
    [warehouses],
  );

  const filtered = useMemo(() => {
    const term = deferredSearch.trim().toLocaleLowerCase('el-GR');
    const hasTraits = skuTraitTest(term, { names: true });
    return events.filter((event) => {
      if (category !== 'all' && getInventoryOperationCategory(event.operationType) !== category) return false;
      if (warehouseId !== 'all' && event.warehouseId !== warehouseId) return false;
      if (!term) return true;
      if (hasTraits?.({ sku: event.productSku, suffix: event.variantSuffix })) return true;
      if (hasTraits && term.length < 3) return false;
      return [
        `${event.productSku}${event.variantSuffix}`,
        event.sizeInfo,
        event.reason,
        event.actorName,
        event.referenceId,
        getInventoryOperationLabel(event.operationType),
      ].some((value) => String(value || '').toLocaleLowerCase('el-GR').includes(term));
    });
  }, [category, deferredSearch, events, warehouseId]);

  // Halves are joined before the filters, so that a transfer is found from either end.
  const days = useMemo(() => {
    const kept = new Set(filtered.map((event) => event.id));
    const halves = new Map<string, InventoryEvent[]>();
    events.forEach((event) => { if (event.transferGroupId) halves.set(event.transferGroupId, [...(halves.get(event.transferGroupId) || []), event]); });
    const isKept = ({ event, direction }: InventoryMovement) => kept.has(event.id)
      || (direction === 'move' && (halves.get(event.transferGroupId || '') || []).some((half) => kept.has(half.id) && half.productSku === event.productSku && half.variantSuffix === event.variantSuffix));
    return groupMovementStories(pairInventoryMovements(events, { withHolds: true }).filter(isKept), (movement) => getInventoryEventReversalState(movement.event, events, false).isReversed);
  }, [events, filtered]);

  const hasFilters = Boolean(search.trim()) || category !== 'all' || warehouseId !== 'all';
  const canLoadMore = events.length >= limit;

  const exportCsv = () => {
    downloadInventoryCsv(
      `kiniseis-apothematos-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Ημερομηνία', 'Πράξη', 'SKU', 'Μέγεθος', 'Αποθήκη', 'Μεταβολή Φυσικού', 'Μεταβολή Δεσμευμένου', 'Υπόλοιπο μετά', 'Δεσμευμένο μετά', 'Αιτιολογία', 'Χειριστής', 'Αναφορά'],
      filtered.map((event) => [
        formatInventoryDateTime(event.createdAt),
        getInventoryOperationLabel(event.operationType),
        `${event.productSku}${event.variantSuffix}`,
        event.sizeInfo,
        warehouseNames.get(event.warehouseId) || '',
        event.onHandDelta,
        event.reservedDelta,
        event.onHandAfter,
        event.reservedAfter,
        event.reason,
        event.actorName || '',
        event.referenceId || '',
      ]),
    );
  };

  return (
    <div className="space-y-4">
      <section aria-label="Φίλτρα ιστορικού κινήσεων">
        <div className="flex flex-col gap-2 ">
          <SearchField skuAware="names" value={search} onChange={setSearch} label="Αναζήτηση στο ιστορικό κινήσεων" placeholder="SKU, αιτιολογία, χειριστής ή αναφορά…" />
          <div className="grid grid-cols-2 gap-2 sm:flex">
            <select value={category} onChange={(event) => setCategory(event.target.value as CategoryFilter)} aria-label="Φίλτρο είδους κίνησης" className={SELECT}>
              <option value="all">Όλες οι πράξεις</option>
              {INVENTORY_OPERATION_CATEGORIES.filter((option) => isAdmin || !['order', 'shipment', 'receipt'].includes(option.id)).map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            <select value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} aria-label="Φίλτρο αποθήκης κινήσεων" className={SELECT}>
              <option value="all">Όλες οι αποθήκες</option>
              {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
            {hasFilters && (
              <Button variant="quiet" icon={X} onClick={() => { setSearch(''); setCategory('all'); setWarehouseId('all'); }}>Καθαρισμός</Button>
            )}
            <Button icon={Download} onClick={exportCsv} disabled={filtered.length === 0}>CSV</Button>
          </div>
        </div>
        {fetching && !loading && <p className="mt-2 inline-flex items-center gap-1.5 text-sm text-slate-500"><Spinner size={12} /> Ενημέρωση…</p>}
      </section>

      <section aria-label="Ιστορικό Κινήσεων">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-500"><Spinner size={18} /> Φόρτωση ιστορικού κινήσεων...</div>
        ) : days.length === 0 ? (
          <EmptyState
            icon={History}
            variant="plain"
            title={events.length === 0 ? 'Δεν υπάρχουν καταχωρισμένες κινήσεις.' : 'Καμία κίνηση δεν ταιριάζει με τα φίλτρα.'}
          />
        ) : (
          <MovementDays days={days} forceOpen={Boolean(deferredSearch.trim())} names={placeNames} products={productsBySku} events={events} isAdmin={isAdmin} onReverse={onReverse} />
        )}
        {!loading && canLoadMore && (
          <div className="pt-4 text-center">
            <Button onClick={onLoadMore} disabled={fetching}>
              {fetching ? <Spinner size={16} /> : <History size={16} aria-hidden="true" />}
              Φόρτωση παλαιότερων κινήσεων
            </Button>
          </div>
        )}
      </section>
    </div>
  );
}
