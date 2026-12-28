import React, { useState } from 'react';
import { ArrowRightLeft, ScanBarcode, Trash2, X } from 'lucide-react';
import type { Product } from '../../types';
import { formatGreekMoney, type PickedPiece } from '../../features/records';
import { type ConsignmentDraftRow } from '../../features/consignments';
import type { ConsignmentDrawPlan } from '../../features/inventory';
import { formatOrderId } from '../../utils/orderUtils';
import { QtyStepper } from '../inventory/ui/StockControls';
import PieceThumb from '../records/PieceThumb';
import PieceSearchInput from '../records/PieceSearchInput';
import { MoneyInput } from '../records/recordUi';
import { SkuCode, VariantTags } from '../records/visuals';
import { ConsignmentSizeSelect, ConsignmentStockHint } from './ConsignmentLineExtras';

export type PieceListRow = Pick<ConsignmentDraftRow, 'id' | 'sku' | 'variantSuffix' | 'sizeInfo' | 'quantity' | 'unitCost' | 'unitPrice'>
  & Partial<Pick<ConsignmentDraftRow, 'sourceOrderId' | 'orderLineId'>>;

interface Props {
  rows: PieceListRow[];
  products: Product[];
  productsBySku: Map<string, Product>;
  plans?: Array<ConsignmentDrawPlan | null>;
  stock?: Map<string, number>;
  showCost?: boolean;
  /** Η γραμμή που μόλις άλλαξε από σάρωση, για να φαίνεται. */
  highlightId?: string | null;
  onChange: (id: string, patch: Partial<PieceListRow>) => void;
  onReplace: (id: string, piece: PickedPiece) => void;
  onRemove: (id: string) => void;
  emptyText?: string;
  /** Χρήσιμη υπενθύμιση ανά γραμμή, π.χ. «ο πελάτης έχει ήδη 2». */
  rowNote?: (row: PieceListRow) => string | null;
}

/** Τα τεμάχια μιας Παρακαταθήκης ως κάρτες: φωτογραφία, κωδικός, ποσότητα, τιμή. */
export default function ConsignmentPieceList({
  rows,
  products,
  productsBySku,
  plans = [],
  stock,
  showCost = false,
  highlightId,
  onChange,
  onReplace,
  onRemove,
  emptyText = 'Σκανάρετε ή πληκτρολογήστε το πρώτο τεμάχιο.',
  rowNote,
}: Props) {
  const [replacing, setReplacing] = useState<string | null>(null);
  const filled = rows.map((row, index) => ({ row, plan: plans[index] || null })).filter((entry) => entry.row.sku);

  if (filled.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 px-4 py-8 text-center">
        <ScanBarcode size={26} className="text-slate-300" />
        <p className="text-sm font-semibold text-slate-800">{emptyText}</p>
        <p className="text-xs text-slate-500">Αν σκανάρετε ξανά τον ίδιο κωδικό, αυξάνεται η ποσότητα.</p>
      </div>
    );
  }

  return (
    <ul className="divide-y divide-slate-200 border-y border-slate-200">
      {filled.map(({ row, plan }) => {
        const product = productsBySku.get(row.sku);
        const total = (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0);
        const note = rowNote?.(row);
        return (
          <li key={row.id} aria-label={`Τεμάχιο ${row.sku}${row.variantSuffix}`} className={`py-3.5 transition-colors duration-500 ${highlightId === row.id ? 'bg-emerald-50 shadow-[0_0_0_6px_var(--color-emerald-50)]' : 'bg-white'}`}>
            <div className="flex items-start gap-3">
              <PieceThumb product={product} sku={row.sku} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <SkuCode sku={row.sku} suffix={row.variantSuffix} gender={product?.gender} size="lg" />
                      <VariantTags suffix={row.variantSuffix} gender={product?.gender} product={product} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      {(product?.description || product?.category) && <span className="max-w-[280px] truncate">{product?.description || product?.category}</span>}
                      <ConsignmentStockHint plan={plan} />
                      {row.orderLineId && <span>από παραγγελία #{formatOrderId(row.sourceOrderId)}</span>}
                      {note && <span className="font-medium text-violet-700">{note}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button type="button" aria-label="Αλλαγή κωδικού" title="Αλλαγή κωδικού" aria-expanded={replacing === row.id} onClick={() => setReplacing(replacing === row.id ? null : row.id)} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 sm:h-9 sm:w-9">
                      {replacing === row.id ? <X size={15} /> : <ArrowRightLeft size={15} />}
                    </button>
                    <button type="button" aria-label="Αφαίρεση τεμαχίου" title="Αφαίρεση" onClick={() => onRemove(row.id)} className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 sm:h-9 sm:w-9"><Trash2 size={15} /></button>
                  </div>
                </div>

                {replacing === row.id && (
                  <div className="mt-2">
                    <PieceSearchInput
                      products={products}
                      stock={stock}
                      autoFocus
                      placeholder="Νέος κωδικός για αυτή τη γραμμή…"
                      onPick={(piece) => { onReplace(row.id, piece); setReplacing(null); }}
                    />
                  </div>
                )}

                <div className="mt-2.5 flex flex-wrap items-end gap-x-3 gap-y-2">
                  <div>
                    <span className="mb-1 block text-xs text-slate-500">Ποσότητα</span>
                    <QtyStepper value={row.quantity} min={1} size="sm" onChange={(quantity) => onChange(row.id, { quantity })} />
                  </div>
                  <div className="w-28">
                    <span className="mb-1 block text-xs text-slate-500">Τιμή / τεμ.</span>
                    <MoneyInput label="Τιμή ανά τεμάχιο" value={row.unitPrice} onChange={(unitPrice) => onChange(row.id, { unitPrice })} />
                  </div>
                  {showCost && (
                    <div className="w-28">
                      <span className="mb-1 block text-xs text-slate-500">Κόστος / τεμ.</span>
                      <MoneyInput label="Κόστος ανά τεμάχιο" value={row.unitCost} onChange={(unitCost) => onChange(row.id, { unitCost })} />
                    </div>
                  )}
                  <div className="w-36">
                    <span className="mb-1 block text-xs text-slate-500">Μέγεθος</span>
                    <ConsignmentSizeSelect product={product} value={row.sizeInfo} onChange={(sizeInfo) => onChange(row.id, { sizeInfo })} />
                  </div>
                  <div className="ml-auto text-right">
                    <span className="block text-xs text-slate-500">Σύνολο</span>
                    <span className="block text-base font-semibold tabular-nums text-slate-900">{formatGreekMoney(total)}</span>
                  </div>
                </div>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
