import { useRestartDraft } from '../../hooks/useRestartBlocker';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Loader2, Pencil, Warehouse } from 'lucide-react';
import type { Consignment, ConsignmentLine, Product } from '../../types';
import CustomerSearchSelect, { type CustomerSearchOption } from './CustomerSearchSelect';
import ViewportPortal from './ViewportPortal';
import { useConsignmentDrawPlans } from './consignments/ConsignmentLineExtras';
import ConsignmentPieceList from './consignments/ConsignmentPieceList';
import { piecePricing, useFlash, useWarehouseStock } from './consignments/useConsignmentDraftPieces';
import PieceSearchInput from './shared/PieceSearchInput';
import { ACTION_PRIMARY, ACTION_QUIET, Field, FormStep, SERVICE_INPUT } from './shared/serviceUi';
import {
  formatGreekMoney,
  formatGreekNumber,
  mergePieceIntoRows,
  type CustomerServiceStats,
  type PickedPiece,
} from '../../features/customerService';
import {
  validatePendingConsignmentEdit,
} from '../../features/customerService/pendingConsignmentEdit';
import type { UpdatePendingConsignmentInput } from '../../features/customerService/types';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';

type WarehouseOption = { id: string; name: string };

type EditLine = {
  id: string;
  /** Η αποθηκευμένη γραμμή· λείπει για όσες προστίθενται τώρα. */
  lineId?: string;
  sku: string;
  variantSuffix: string;
  sizeInfo: string;
  quantity: number;
  unitCost: number;
  unitPrice: number;
};

function toDateInput(value?: string | null): string {
  if (!value) return '';
  return value.slice(0, 10);
}

function emptyLine(): EditLine {
  return {
    id: crypto.randomUUID(),
    sku: '',
    variantSuffix: '',
    sizeInfo: '',
    quantity: 1,
    unitCost: 0,
    unitPrice: 0,
  };
}

function linesFromConsignment(lines: ConsignmentLine[]): EditLine[] {
  return lines.map((line) => ({
    id: line.id,
    lineId: line.id,
    sku: line.product_sku,
    variantSuffix: line.variant_suffix || '',
    sizeInfo: line.size_info || '',
    quantity: line.quantity,
    unitCost: Number(line.locked_unit_cost) || 0,
    unitPrice: Number(line.locked_unit_price) || 0,
  }));
}

interface Props {
  entry: Consignment;
  lines: ConsignmentLine[];
  customers: CustomerSearchOption[];
  products: Product[];
  warehouses: WarehouseOption[];
  canSeeCost: boolean;
  saving: boolean;
  stats?: Map<string, CustomerServiceStats>;
  onClose: () => void;
  onSubmit: (input: UpdatePendingConsignmentInput) => Promise<void>;
}

export default function ConsignmentEditModal({
  entry,
  lines,
  customers,
  products,
  warehouses,
  canSeeCost,
  saving,
  stats,
  onClose,
  onSubmit,
}: Props) {
  const [customerId, setCustomerId] = useState(entry.customer_id);
  const [warehouseId, setWarehouseId] = useState(entry.source_warehouse_id);
  const [reviewDueAt, setReviewDueAt] = useState(toDateInput(entry.review_due_at));
  const [notes, setNotes] = useState(entry.notes || '');
  const [editLines, setEditLines] = useState<EditLine[]>(() => linesFromConsignment(lines));
  const [submitAttempted, setSubmitAttempted] = useState(false);
    useRestartDraft('Επεξεργασία παρακαταθήκης', { customerId, warehouseId, reviewDueAt, notes, editLines });

  const [flashId, flash] = useFlash();

  useEscapeToClose(onClose, saving);

  const catalogSkus = useMemo(() => new Set(products.map((product) => product.sku)), [products]);
  const productsBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
  const drawLines = useMemo(() => editLines.map((line) => ({ sku: line.sku, variantSuffix: line.variantSuffix, sizeInfo: line.sizeInfo, quantity: Number(line.quantity) || 0 })), [editLines]);
  const plans = useConsignmentDrawPlans(drawLines, warehouseId);
  const stock = useWarehouseStock(warehouseId);

  const payloadLines = useMemo(() => editLines.map((line) => ({
    id: line.lineId,
    product_sku: line.sku,
    variant_suffix: line.variantSuffix,
    size_info: line.sizeInfo,
    quantity: line.quantity,
    locked_unit_cost: line.unitCost,
    locked_unit_price: line.unitPrice,
  })), [editLines]);

  const issues = useMemo(
    () => validatePendingConsignmentEdit({
      customerId,
      sourceWarehouseId: warehouseId,
      reviewDueAt,
      notes,
      lines: payloadLines,
    }, catalogSkus),
    [customerId, warehouseId, reviewDueAt, notes, payloadLines, catalogSkus],
  );

  const totals = useMemo(() => ({
    pieces: editLines.reduce((sum, line) => sum + (Number(line.quantity) || 0), 0),
    value: editLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitPrice) || 0), 0),
    cost: editLines.reduce((sum, line) => sum + (Number(line.quantity) || 0) * (Number(line.unitCost) || 0), 0),
  }), [editLines]);

  const updateLine = (id: string, patch: Partial<EditLine>) => {
    setEditLines((current) => current.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  };

  const addPiece = (piece: PickedPiece) => {
    const result = mergePieceIntoRows(editLines, piece, emptyLine, piecePricing(products, piece));
    setEditLines(result.rows);
    flash(result.rowId);
  };

  const replacePiece = (id: string, piece: PickedPiece) => {
    updateLine(id, { ...piecePricing(products, piece), sku: piece.sku, variantSuffix: piece.variantSuffix, sizeInfo: piece.sizeInfo });
    flash(id);
  };

  const submit = async () => {
    setSubmitAttempted(true);
    if (issues.length > 0) return;
    await onSubmit({
      consignmentId: entry.id,
      customerId,
      sourceWarehouseId: warehouseId,
      reviewDueAt,
      notes,
      lines: payloadLines,
    });
  };

  return (
    <ViewportPortal>
      <div className="fixed inset-0 z-190 flex flex-col bg-slate-50 print:hidden" role="dialog" aria-modal="true" aria-label={`Επεξεργασία ${entry.code}`}>
        <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3.5 shadow-xs sm:px-6">
          <div className="mx-auto flex max-w-[1250px] flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] text-white">
                <Pencil size={18} />
              </div>
              <div className="min-w-0">
                <h2 className="text-lg font-black tracking-tight text-[#060b00]">Επεξεργασία {entry.code}</h2>
                <p className="text-xs text-slate-500">
                  Αλλαγές πελάτη, αποθήκης, επανελέγχου και τεμαχίων μόνο πριν την Παράδοση.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={ACTION_QUIET} onClick={onClose} disabled={saving}>Κλείσιμο</button>
              <button type="button" className={ACTION_PRIMARY} disabled={saving} onClick={submit}>
                {saving ? <Loader2 size={16} className="animate-spin" /> : <Pencil size={16} />}
                Αποθήκευση
              </button>
            </div>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-[1250px] gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-6">
              <FormStep step={1} title="Πελάτης" done={Boolean(customerId)}>
                <CustomerSearchSelect customers={customers} value={customerId} onChange={setCustomerId} stats={stats} focus="consignments" />
              </FormStep>

              <FormStep step={2} title="Τεμάχια" done={editLines.length > 0} aside={<span className="text-xs font-bold text-slate-400">{formatGreekNumber(totals.pieces)} τεμ.</span>}>
                <div className="space-y-3">
                  <PieceSearchInput products={products} stock={stock} onPick={addPiece} hint="Προσθέστε κωδικό, μέγεθος και ποσότητα μαζί (π.χ. RN001P 62 x2) ή σκανάρετε." />
                  <ConsignmentPieceList
                    rows={editLines}
                    products={products}
                    productsBySku={productsBySku}
                    plans={plans}
                    stock={stock}
                    showCost={canSeeCost}
                    highlightId={flashId}
                    onChange={updateLine}
                    onReplace={replacePiece}
                    onRemove={(id) => setEditLines((current) => current.filter((line) => line.id !== id))}
                  />
                </div>
              </FormStep>
            </div>

            <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
              <div className="rounded-2xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] p-4 text-white">
                <div className="text-[10px] font-black uppercase tracking-widest text-white/50">Σύνοψη</div>
                <div className="mt-1 text-3xl font-black tabular-nums">{formatGreekMoney(totals.value)}</div>
                <div className="mt-0.5 text-xs font-bold text-white/60">{formatGreekNumber(totals.pieces)} τεμ.</div>
                {canSeeCost && (
                  <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 text-xs">
                    <div><dt className="text-white/50">Κόστος</dt><dd className="font-black tabular-nums">{formatGreekMoney(totals.cost)}</dd></div>
                    <div><dt className="text-white/50">Περιθώριο</dt><dd className="font-black tabular-nums text-emerald-300">{formatGreekMoney(totals.value - totals.cost)}</dd></div>
                  </dl>
                )}
              </div>
              {submitAttempted && issues.length > 0 && (
                <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                  <div className="mb-2 flex items-center gap-2 font-black"><AlertTriangle size={16} /> Έλεγχος πριν την αποθήκευση</div>
                  <ul className="list-disc space-y-1 pl-5 text-xs font-bold">
                    {issues.map((issue) => <li key={issue}>{issue}</li>)}
                  </ul>
                </div>
              )}
              <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white p-4">
                <Field label="Αποθήκη προέλευσης">
                  <div className="relative">
                    <Warehouse size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <select className={`${SERVICE_INPUT} pl-9`} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                      {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                    </select>
                  </div>
                </Field>
                <Field label="Επανέλεγχος">
                  <input type="date" className={SERVICE_INPUT} value={reviewDueAt} onChange={(event) => setReviewDueAt(event.target.value)} />
                </Field>
                <Field label="Σημείωση">
                  <textarea className={`${SERVICE_INPUT} min-h-20`} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </Field>
              </div>
            </aside>
          </div>
        </div>
      </div>
    </ViewportPortal>
  );
}
