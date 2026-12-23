import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Pencil, Warehouse } from 'lucide-react';
import type { Consignment, ConsignmentLine, Product } from '../../types';
import CustomerSearchSelect, { type CustomerSearchOption } from '../records/CustomerSearchSelect';
import ViewportPortal from '../records/ViewportPortal';
import { useConsignmentDrawPlans } from './ConsignmentLineExtras';
import ConsignmentPieceList from './ConsignmentPieceList';
import { piecePricing, useFlash } from './useConsignmentDraftPieces';
import { useWarehouseStock } from '../records/useWarehouseStock';
import PieceSearchInput from '../records/PieceSearchInput';
import { useDiscardGuard } from '../records/useDiscardGuard';
import { DialogFooter, DialogHeader } from '../ui/kit';
import { ACTION_PRIMARY, ACTION_QUIET, DraftSummary, Field, FormStep, RECORD_INPUT } from '../records/recordUi';
import { formatGreekMoney, formatGreekNumber, type CustomerNotes, type PickedPiece } from '../../features/records';
import { mergePieceIntoRows } from '../../features/consignments';
import { validatePendingConsignmentEdit } from '../../features/consignments';
import { type UpdatePendingConsignmentInput } from '../../features/consignments';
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
  notes?: CustomerNotes;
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
  notes: customerNotes,
  onClose,
  onSubmit,
}: Props) {
  const [customerId, setCustomerId] = useState(entry.customer_id);
  const [warehouseId, setWarehouseId] = useState(entry.source_warehouse_id);
  const [reviewDueAt, setReviewDueAt] = useState(toDateInput(entry.review_due_at));
  const [notes, setNotes] = useState(entry.notes || '');
  const [editLines, setEditLines] = useState<EditLine[]>(() => linesFromConsignment(lines));
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const draft = useRestartDraft('Επεξεργασία παρακαταθήκης', { customerId, warehouseId, reviewDueAt, notes, editLines }, { busy: saving });
  const leave = useDiscardGuard({ dirty: draft.dirty, busy: saving });
  const requestClose = () => void leave(onClose);

  const [flashId, flash] = useFlash();

  // Όσο αποθηκεύει, το Escape δεν κλείνει ούτε αυτό ούτε το παράθυρο από κάτω.
  useEscapeToClose(requestClose);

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
      <div className="fixed inset-0 z-190 flex flex-col bg-white print:hidden" role="dialog" aria-modal="true" aria-label={`Επεξεργασία ${entry.code}`}>
        <DialogHeader
          icon={Pencil}
          title={`Επεξεργασία ${entry.code}`}
          description="Αλλαγές γίνονται μόνο πριν από την παράδοση."
          onClose={requestClose}
          closeDisabled={saving}
        />

        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-[1250px] gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
            <div className="min-w-0 space-y-6">
              <FormStep step={1} title="Πελάτης" done={Boolean(customerId)}>
                <CustomerSearchSelect customers={customers} value={customerId} onChange={setCustomerId} notes={customerNotes} />
              </FormStep>

              <FormStep step={2} title="Τεμάχια" done={editLines.length > 0} aside={<span className="text-sm tabular-nums text-slate-500">{formatGreekNumber(totals.pieces)} τεμ.</span>}>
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

            <aside className="space-y-5 border-t border-slate-200 pt-6 lg:sticky lg:top-6 lg:self-start lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
              <DraftSummary
                title="Σύνοψη"
                value={formatGreekMoney(totals.value)}
                caption={`${formatGreekNumber(totals.pieces)} τεμ.`}
                cost={canSeeCost ? formatGreekMoney(totals.cost) : undefined}
                margin={formatGreekMoney(totals.value - totals.cost)}
              />
              {submitAttempted && issues.length > 0 && (
                <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                  <div className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> Έλεγχος πριν την αποθήκευση</div>
                  <ul className="list-disc space-y-1 pl-5 text-sm">
                    {issues.map((issue) => <li key={issue}>{issue}</li>)}
                  </ul>
                </div>
              )}
              <div className="space-y-3 border-t border-slate-200 pt-5">
                <Field label="Αποθήκη προέλευσης">
                  <div className="relative">
                    <Warehouse size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                    <select className={`${RECORD_INPUT} pl-9`} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                      {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                    </select>
                  </div>
                </Field>
                <Field label="Επανέλεγχος">
                  <input type="date" className={RECORD_INPUT} value={reviewDueAt} onChange={(event) => setReviewDueAt(event.target.value)} />
                </Field>
                <Field label="Σημείωση">
                  <textarea className={`${RECORD_INPUT} min-h-20`} value={notes} onChange={(event) => setNotes(event.target.value)} />
                </Field>
              </div>
            </aside>
          </div>
        </div>

        <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" className={ACTION_QUIET} onClick={requestClose} disabled={saving}>Κλείσιμο</button>
          <button type="button" className={ACTION_PRIMARY} disabled={saving} onClick={submit}>
            {saving ? <Spinner size={16} /> : <Pencil size={16} />}
            Αποθήκευση
          </button>
        </DialogFooter>
      </div>
    </ViewportPortal>
  );
}
