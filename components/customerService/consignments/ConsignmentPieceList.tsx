import React, { useState } from 'react';
import { ArrowRightLeft, ScanBarcode, Trash2, X } from 'lucide-react';
import type { Product } from '../../../types';
import {
  formatGreekMoney,
  type ConsignmentDraftRow,
  type PickedPiece,
} from '../../../features/customerService';
import type { ConsignmentDrawPlan } from '../../../features/inventory';
import { formatOrderId } from '../../../utils/orderUtils';
import { QtyStepper } from '../../inventory/ui/StockControls';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import PieceSearchInput from '../shared/PieceSearchInput';
import { MoneyInput } from '../shared/serviceUi';
import { SkuCode, VariantTags } from '../shared/visuals';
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
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 px-4 py-8 text-center">
        <ScanBarcode size={26} className="text-slate-300" />
        <p className="text-sm font-bold text-slate-500">{emptyText}</p>
        <p className="text-[11px] text-slate-400">Αν σκανάρετε ξανά τον ίδιο κωδικό, αυξάνεται η ποσότητα.</p>
      </div>
    );
  }

  return (
    <ul className="space-y-2">
      {filled.map(({ row, plan }) => {
        const product = productsBySku.get(row.sku);
        const total = (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0);
        const note = rowNote?.(row);
        return (
          <li key={row.id} aria-label={`Τεμάχιο ${row.sku}${row.variantSuffix}`} className={`rounded-2xl border p-3 transition-colors duration-500 ${highlightId === row.id ? 'border-emerald-400 bg-emerald-50/60' : 'border-slate-200/80 bg-white'}`}>
            <div className="flex items-start gap-3">
              <ConsignmentSkuThumb product={product} sku={row.sku} size="lg" />
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <SkuCode sku={row.sku} suffix={row.variantSuffix} gender={product?.gender} size="lg" />
                      <VariantTags suffix={row.variantSuffix} gender={product?.gender} />
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-slate-500">
                      {(product?.description || product?.category) && <span className="max-w-[280px] truncate">{product?.description || product?.category}</span>}
                      <ConsignmentStockHint plan={plan} />
                      {row.orderLineId && <span className="font-bold text-slate-400">από παραγγελία #{formatOrderId(row.sourceOrderId)}</span>}
                      {note && <span className="rounded-md bg-indigo-50 px-1.5 py-px text-[10px] font-bold text-indigo-700">{note}</span>}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center">
                    <button type="button" aria-label="Αλλαγή κωδικού" title="Αλλαγή κωδικού" aria-expanded={replacing === row.id} onClick={() => setReplacing(replacing === row.id ? null : row.id)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-800">
                      {replacing === row.id ? <X size={15} /> : <ArrowRightLeft size={15} />}
                    </button>
                    <button type="button" aria-label="Αφαίρεση τεμαχίου" title="Αφαίρεση" onClick={() => onRemove(row.id)} className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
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
                    <span className="mb-1 block text-[10px] font-bold text-slate-400">Ποσότητα</span>
                    <QtyStepper value={row.quantity} min={1} size="sm" onChange={(quantity) => onChange(row.id, { quantity })} />
                  </div>
                  <div className="w-28">
                    <span className="mb-1 block text-[10px] font-bold text-slate-400">Τιμή / τεμ.</span>
                    <MoneyInput label="Τιμή ανά τεμάχιο" value={row.unitPrice} onChange={(unitPrice) => onChange(row.id, { unitPrice })} />
                  </div>
                  {showCost && (
                    <div className="w-28">
                      <span className="mb-1 block text-[10px] font-bold text-slate-400">Κόστος / τεμ.</span>
                      <MoneyInput label="Κόστος ανά τεμάχιο" value={row.unitCost} onChange={(unitCost) => onChange(row.id, { unitCost })} />
                    </div>
                  )}
                  <div className="w-36">
                    <span className="mb-1 block text-[10px] font-bold text-slate-400">Μέγεθος</span>
                    <ConsignmentSizeSelect product={product} value={row.sizeInfo} onChange={(sizeInfo) => onChange(row.id, { sizeInfo })} />
                  </div>
                  <div className="ml-auto text-right">
                    <span className="block text-[10px] font-bold text-slate-400">Σύνολο</span>
                    <span className="block text-base font-black tabular-nums text-slate-900">{formatGreekMoney(total)}</span>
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
