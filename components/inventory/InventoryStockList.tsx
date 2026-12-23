import React, { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Handshake, PackageSearch } from 'lucide-react';
import type { Product } from '../../types';
import type { InventoryAvailability } from '../../features/inventory';
import { formatInventoryInteger, summarizeSizes } from '../../features/inventory';
import EmptyState from '../ui/EmptyState';
import { TABLE_HEAD } from '../ui/kit';
import { ProductThumb, SkuLabel } from './ui/StockControls';

export interface InventoryVariantItem {
  key: string;
  productSku: string;
  variantSuffix: string;
  product?: Product;
  /** Balances in manual warehouses (the consignment location excluded). */
  rows: InventoryAvailability[];
  onHand: number;
  available: number;
  reserved: number;
  atCustomers: number;
}

const PAGE = 60;
/** With more locations than this the columns get too narrow, so the places are written as text. */
const MAX_LOCATION_COLUMNS = 4;
const NUMBER_COLUMN = 'minmax(5.5rem, 7.5rem)';

/** One quantity in its column. Zero is a quiet dash: the eye should stop only where there are pieces. */
function PlaceQuantity({ label, value, tone = 'text-slate-800' }: { label: string; value: number; tone?: string }) {
  return (
    <span className="hidden text-right text-sm tabular-nums lg:block">
      <span className="sr-only">{label}: </span>
      {value === 0 ? <span className="text-slate-300"><span aria-hidden="true">–</span><span className="sr-only">0</span></span> : <span className={`font-medium ${tone}`}>{formatInventoryInteger(value)}</span>}
    </span>
  );
}

export default function InventoryStockList({
  items,
  locations,
  showReserved,
  showAtCustomers,
  activeLocationId,
  resetKey,
  emptyHint,
  emptyAction,
  footer,
  onOpen,
}: {
  items: InventoryVariantItem[];
  /** Warehouses that hold stock; each one gets its own column when they are few. */
  locations: Array<{ id: string; name: string }>;
  showReserved: boolean;
  showAtCustomers: boolean;
  /** The location the page is filtered by, to mark its column. */
  activeLocationId?: string;
  resetKey: string;
  emptyHint: string;
  emptyAction?: React.ReactNode;
  footer?: React.ReactNode;
  onOpen: (item: InventoryVariantItem) => void;
}) {
  const [visible, setVisible] = useState(PAGE);
  useEffect(() => setVisible(PAGE), [resetKey]);

  const asColumns = locations.length > 0 && locations.length <= MAX_LOCATION_COLUMNS;
  // Only the template is dynamic, so it travels as a CSS variable and applies from `lg` up.
  const gridStyle = useMemo(() => ({
    '--stock-cols': [
      'minmax(13rem, 1fr)',
      ...(asColumns ? locations.map(() => NUMBER_COLUMN) : ['minmax(12rem, 1.4fr)']),
      ...(showAtCustomers ? [NUMBER_COLUMN] : []),
      ...(showReserved ? [NUMBER_COLUMN] : []),
      NUMBER_COLUMN,
      '1rem',
    ].join(' '),
  }) as React.CSSProperties, [asColumns, locations, showAtCustomers, showReserved]);

  if (items.length === 0) {
    return <EmptyState icon={PackageSearch} title={emptyHint} action={emptyAction} />;
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white" style={gridStyle}>
      <div aria-hidden="true" className={`${TABLE_HEAD} hidden items-end gap-x-4 px-4 py-2.5 lg:grid lg:grid-cols-(--stock-cols)`}>
        <span>Κωδικός</span>
        {asColumns
          ? locations.map((location) => (
            <span key={location.id} className={`text-right leading-tight ${activeLocationId === location.id ? 'text-slate-900' : ''}`}>{location.name}</span>
          ))
          : <span>Θέσεις</span>}
        {showAtCustomers && <span className="text-right leading-tight">Σε πελάτες</span>}
        {showReserved && <span className="text-right leading-tight">Δεσμευμένα</span>}
        <span className="text-right text-slate-900">Διαθέσιμα</span>
        <span />
      </div>
      <ul className="divide-y divide-slate-100">
        {items.slice(0, visible).map((item) => {
          const perWarehouse = new Map<string, { name: string; quantity: number }>();
          item.rows.forEach((row) => {
            if (row.onHand === 0) return;
            const current = perWarehouse.get(row.warehouseId) || { name: row.warehouseName, quantity: 0 };
            current.quantity += row.onHand;
            perWarehouse.set(row.warehouseId, current);
          });
          const places = Array.from(perWarehouse.entries());
          const sizes = summarizeSizes(item.rows);
          const hasSizes = Boolean(sizes) && sizes.includes('×') && item.rows.some((row) => row.sizeInfo);
          const placeText = places.map(([id, entry]) => (
            <span key={id} className="whitespace-nowrap">
              {entry.name} <strong className="font-semibold tabular-nums text-slate-800">{formatInventoryInteger(entry.quantity)}</strong>
            </span>
          ));
          return (
            <li key={item.key}>
              <button
                type="button"
                onClick={() => onOpen(item)}
                className="flex w-full items-center gap-x-4 px-4 py-2.5 text-left transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 lg:grid lg:grid-cols-(--stock-cols)"
              >
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <ProductThumb product={item.product} />
                  <span className="min-w-0 flex-1">
                    <SkuLabel product={item.product} sku={item.productSku} variantSuffix={item.variantSuffix} className="text-base" />
                    {/* Phones and narrow windows: the places as one quiet line under the code. */}
                    {(places.length > 0 || item.atCustomers > 0) && (
                      <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-500 lg:hidden">
                        {placeText}
                        {item.atCustomers > 0 && (
                          <span className="inline-flex items-center gap-1 whitespace-nowrap text-violet-700">
                            <Handshake size={12} aria-hidden="true" /> σε πελάτες <strong className="font-semibold tabular-nums">{formatInventoryInteger(item.atCustomers)}</strong>
                          </span>
                        )}
                      </span>
                    )}
                    {hasSizes && <span className="mt-0.5 block truncate text-xs tabular-nums text-slate-500">{sizes}</span>}
                  </span>
                </span>

                {asColumns
                  ? locations.map((location) => (
                    <PlaceQuantity key={location.id} label={location.name} value={perWarehouse.get(location.id)?.quantity || 0} />
                  ))
                  : <span className="hidden flex-wrap gap-x-3 text-sm text-slate-500 lg:flex">{placeText}</span>}
                {showAtCustomers && <PlaceQuantity label="Σε πελάτες" value={item.atCustomers} tone="text-violet-700" />}
                {showReserved && <PlaceQuantity label="Δεσμευμένα" value={item.reserved} />}

                <span className="shrink-0 text-right">
                  <span className="sr-only">Διαθέσιμα: </span>
                  <span className={`block text-lg leading-tight tabular-nums ${item.available > 0 ? 'font-semibold text-slate-900' : item.available < 0 ? 'font-semibold text-red-700' : 'font-medium text-slate-300'}`}>{formatInventoryInteger(item.available)}</span>
                  {item.reserved > 0 && <span className="block text-xs text-slate-500">από {formatInventoryInteger(item.onHand)}</span>}
                </span>
                <ChevronRight size={16} className="shrink-0 text-slate-300" aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {items.length > visible && (
        <button type="button" onClick={() => setVisible((current) => current + PAGE)} className="w-full border-t border-slate-100 py-3 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900">
          Εμφάνιση περισσότερων ({formatInventoryInteger(items.length - visible)})
        </button>
      )}
      {footer}
    </div>
  );
}
