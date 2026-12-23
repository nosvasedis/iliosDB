import Spinner from '../ui/Spinner';
import React, { useDeferredValue, useMemo, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Download,
  History,
  LockKeyhole,
  RotateCcw,
  X,
} from 'lucide-react';
import type { Warehouse } from '../../types';
import type { InventoryEvent } from '../../features/inventory';
import {
  formatInventoryDateTime,
  formatInventoryInteger,
  getInventoryEventReversalState,
  getInventoryOperationCategory,
  getInventoryOperationLabel,
  INVENTORY_OPERATION_CATEGORIES,
  type InventoryOperationCategory,
} from '../../features/inventory';
import EmptyState from '../ui/EmptyState';
import { Button, SearchField, StatusPill, TABLE_HEAD } from '../ui/kit';
import { downloadInventoryCsv } from './inventoryCsv';

interface InventoryMovementsPanelProps {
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

function deltaTone(value: number): string {
  if (value > 0) return 'text-emerald-700';
  if (value < 0) return 'text-red-700';
  return 'text-slate-500';
}

const SELECT = 'h-11 min-w-0 rounded-xl border border-slate-200 bg-white px-3 text-base font-medium text-slate-800 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:h-10 sm:text-sm';
const COLUMNS = 'lg:grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)_minmax(0,1.1fr)_5rem_5rem_8.75rem] lg:gap-x-4';

function signed(value: number): string {
  return `${value > 0 ? '+' : ''}${formatInventoryInteger(value)}`;
}

function MovementIcon({ event, reversed, reversal }: { event: InventoryEvent; reversed: boolean; reversal: boolean }) {
  const base = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg';
  if (reversal) return <span className={`${base} bg-sky-50 text-sky-700`}><RotateCcw size={18} aria-hidden="true" /></span>;
  if (reversed) return <span className={`${base} bg-slate-100 text-slate-500`}><History size={18} aria-hidden="true" /></span>;
  if (event.operationType === 'transfer_out' || event.operationType === 'transfer_in') {
    return <span className={`${base} bg-slate-100 text-slate-700`}><ArrowLeftRight size={18} aria-hidden="true" /></span>;
  }
  if (event.onHandDelta > 0) return <span className={`${base} bg-emerald-50 text-emerald-700`}><ArrowDownLeft size={18} aria-hidden="true" /></span>;
  if (event.onHandDelta < 0) return <span className={`${base} bg-red-50 text-red-700`}><ArrowUpRight size={18} aria-hidden="true" /></span>;
  return <span className={`${base} bg-slate-100 text-slate-600`}><LockKeyhole size={17} aria-hidden="true" /></span>;
}

export default function InventoryMovementsPanel({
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
    return events.filter((event) => {
      if (category !== 'all' && getInventoryOperationCategory(event.operationType) !== category) return false;
      if (warehouseId !== 'all' && event.warehouseId !== warehouseId) return false;
      if (!term) return true;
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

  const summary = useMemo(() => filtered.reduce(
    (totals, event) => ({
      inbound: totals.inbound + Math.max(0, event.onHandDelta),
      outbound: totals.outbound + Math.min(0, event.onHandDelta),
    }),
    { inbound: 0, outbound: 0 },
  ), [filtered]);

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
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
          <SearchField value={search} onChange={setSearch} label="Αναζήτηση στο ιστορικό κινήσεων" placeholder="SKU, αιτιολογία, χειριστής ή αναφορά…" className="lg:flex-1" />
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
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm tabular-nums text-slate-500">
          <span>{formatInventoryInteger(filtered.length)} από {formatInventoryInteger(events.length)} κινήσεις</span>
          <span>Εισροές <strong className="font-semibold text-emerald-700">{signed(summary.inbound)}</strong></span>
          <span>Εκροές <strong className="font-semibold text-red-700">{signed(summary.outbound)}</strong></span>
          {fetching && !loading && <span className="inline-flex items-center gap-1"><Spinner size={12} /> Ενημέρωση…</span>}
        </div>
      </section>

      <section className="-mx-5 -mb-4 border-t border-slate-200" aria-label="Ιστορικό Κινήσεων">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-500"><Spinner size={18} /> Φόρτωση ιστορικού κινήσεων...</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={History}
            variant="plain"
            title={events.length === 0 ? 'Δεν υπάρχουν καταχωρισμένες κινήσεις.' : 'Καμία κίνηση δεν ταιριάζει με τα φίλτρα.'}
          />
        ) : (
          <>
            <div aria-hidden="true" className={`${TABLE_HEAD} hidden px-5 py-2 ${COLUMNS}`}>
              <span className="pl-12">Κίνηση</span>
              <span>Αποθήκη</span>
              <span>Πότε και ποιος</span>
              <span className="text-right">Φυσικό</span>
              <span className="text-right">Δεσμευμένο</span>
              <span />
            </div>
            <div className="divide-y divide-slate-100">
              {filtered.map((event) => {
                const reversalState = getInventoryEventReversalState(event, events, isAdmin);
                return (
                  <article key={event.id} className={`flex flex-col gap-2 px-5 py-3 lg:items-center ${COLUMNS} ${reversalState.isReversed ? 'bg-slate-50' : ''}`}>
                    <div className="flex min-w-0 items-start gap-3">
                      <MovementIcon event={event} reversed={reversalState.isReversed} reversal={reversalState.isReversal} />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span className="font-mono text-sm font-semibold text-slate-900">{event.productSku}{event.variantSuffix}</span>
                          {event.sizeInfo && <span className="text-xs text-slate-500">Μέγεθος {event.sizeInfo}</span>}
                          {reversalState.isReversed && <StatusPill>Ακυρωμένη</StatusPill>}
                          {reversalState.isReversal && <StatusPill tone="info">Αντιλογιστική</StatusPill>}
                        </div>
                        <p className={`text-sm ${reversalState.isReversed ? 'text-slate-500 line-through decoration-slate-300' : 'font-medium text-slate-800'}`}>{getInventoryOperationLabel(event.operationType)}</p>
                        <p className="wrap-break-word text-xs text-slate-500">{event.reason}</p>
                        {event.referenceId && <p className="max-w-[18rem] truncate text-xs text-slate-500" title={event.referenceId}>Αναφορά {event.referenceId}</p>}
                      </div>
                    </div>
                    <p className="min-w-0 text-sm text-slate-700 max-lg:pl-12">{warehouseNames.get(event.warehouseId) || 'Μη αναγνωρισμένη αποθήκη'}</p>
                    <div className="min-w-0 text-xs text-slate-500 max-lg:pl-12">
                      <p className="tabular-nums text-slate-700">{formatInventoryDateTime(event.createdAt)}</p>
                      <p className="truncate">{event.actorName || 'Χρήστης συστήματος'}</p>
                    </div>
                    <div className="flex items-baseline gap-2 text-right max-lg:pl-12 lg:block">
                      <span className="text-xs text-slate-500 lg:sr-only">Φυσικό</span>
                      <span className={`text-sm font-semibold tabular-nums ${deltaTone(event.onHandDelta)}`}>{signed(event.onHandDelta)}</span>
                      <span className="block text-xs tabular-nums text-slate-500">→ {formatInventoryInteger(event.onHandAfter)}</span>
                    </div>
                    <div className="flex items-baseline gap-2 text-right max-lg:pl-12 lg:block">
                      <span className="text-xs text-slate-500 lg:sr-only">Δεσμευμένο</span>
                      <span className={`text-sm font-semibold tabular-nums ${event.reservedDelta === 0 ? 'text-slate-400' : 'text-slate-900'}`}>{signed(event.reservedDelta)}</span>
                      <span className="block text-xs tabular-nums text-slate-500">→ {formatInventoryInteger(event.reservedAfter)}</span>
                    </div>
                    <div className="flex max-lg:pl-12 lg:justify-end">
                      {reversalState.canReverse ? (
                        <Button variant="danger-quiet" size="sm" icon={RotateCcw} onClick={() => onReverse(event)} aria-label={`Ακύρωση κίνησης ${event.productSku}${event.variantSuffix}`} className="max-sm:h-11">
                          Ακύρωση
                        </Button>
                      ) : !reversalState.isReversal && !reversalState.isReversed ? (
                        <span className="inline-flex items-center gap-1.5 text-xs text-slate-500" title={reversalState.explanation}>
                          <LockKeyhole size={13} className="shrink-0" aria-hidden="true" /> {isAdmin ? 'Αναίρεση από το έγγραφο' : 'Μόνο προβολή'}
                        </span>
                      ) : null}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        )}
        {!loading && canLoadMore && (
          <div className="border-t border-slate-100 p-3 text-center">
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
