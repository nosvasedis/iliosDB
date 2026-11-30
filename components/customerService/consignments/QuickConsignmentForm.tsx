import { useRestartDraft } from '../../../hooks/useRestartBlocker';
import React, { useMemo, useRef, useState } from 'react';
import { Clock3, HandHeart, Layers, Loader2, PackageCheck, Plus, ShoppingBag } from 'lucide-react';
import CustomerSearchSelect from '../CustomerSearchSelect';
import { getCatalogSelectionPricing } from '../../../utils/skuProductPicker';
import { formatOrderId } from '../../../utils/orderUtils';
import {
  createEmptyConsignmentDraftRow,
  findTaggedConsignmentOrderLines,
  formatGreekDateOnly,
  formatGreekMoney,
  formatGreekNumber,
  groupConsignmentDraftRows,
  mergePieceIntoRows,
  plusDaysIsoDate,
  validateConsignmentDraftRows,
  type ConsignmentDraftRow,
  type PickedPiece,
} from '../../../features/customerService';
import type { ServiceController } from '../useServiceController';
import PieceSearchInput from '../shared/PieceSearchInput';
import { ACTION_PRIMARY, ACTION_QUIET, ChoiceCards, Field, FormStep, ROW_BUTTON, SERVICE_INPUT, ServiceModal } from '../shared/serviceUi';
import { useConsignmentDrawPlans } from './ConsignmentLineExtras';
import ConsignmentPieceList from './ConsignmentPieceList';
import { piecePricing, useAlreadyAtCustomer, useFlash, useWarehouseStock } from './useConsignmentDraftPieces';

const REVIEW_PRESETS = [
  { days: 14, label: '2 εβδ.' },
  { days: 30, label: '1 μήνας' },
  { days: 60, label: '2 μήνες' },
  { days: 90, label: '3 μήνες' },
];

interface Props {
  ctl: ServiceController;
  presetCustomerId?: string;
  /** Κλειδώνει τον πελάτη (π.χ. όταν ανοίγει από την καρτέλα πελάτη). */
  lockCustomer?: boolean;
  onClose: () => void;
  onOpenBulk?: () => void;
}

export default function QuickConsignmentForm({ ctl, presetCustomerId, lockCustomer = false, onClose, onOpenBulk }: Props) {
  const [customerId, setCustomerId] = useState(presetCustomerId || '');
  const [rows, setRows] = useState<ConsignmentDraftRow[]>([]);
  const [reviewDate, setReviewDate] = useState(plusDaysIsoDate(30));
  const [handoffNow, setHandoffNow] = useState(true);
  const [warehouseId, setWarehouseId] = useState(ctl.sourceWarehouses[0]?.id || '');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
    useRestartDraft('Παρακαταθήκη', { customerId, rows, reviewDate, handoffNow, warehouseId, notes }, { busy: saving });

  const pieceInputRef = useRef<HTMLInputElement>(null);
  const [flashId, flash] = useFlash();

  const catalogSkus = useMemo(() => new Set(ctl.products.map((product) => product.sku)), [ctl.products]);
  const tagged = useMemo(
    () => findTaggedConsignmentOrderLines(customerId, ctl.orders, ctl.existingOrderLineIds)
      .filter((line) => !rows.some((row) => row.orderLineId && row.orderLineId === line.orderLineId)),
    [ctl.existingOrderLineIds, ctl.orders, customerId, rows],
  );
  const sourceWarehouseId = warehouseId || ctl.sourceWarehouses[0]?.id || '';
  const finalRows = useMemo(
    () => rows
      .filter((row) => row.sku)
      .map((row) => ({ ...row, customerId, warehouseId: sourceWarehouseId, reviewDate, notes })),
    [customerId, notes, reviewDate, rows, sourceWarehouseId],
  );
  const issues = useMemo(() => {
    if (!customerId) return ['Επιλέξτε πελάτη.'];
    if (finalRows.length === 0) return ['Προσθέστε τουλάχιστον ένα τεμάχιο.'];
    return validateConsignmentDraftRows(finalRows, catalogSkus);
  }, [catalogSkus, customerId, finalRows]);
  const drawLines = useMemo(() => rows.map((row) => ({ sku: row.sku, variantSuffix: row.variantSuffix, sizeInfo: row.sizeInfo, quantity: Number(row.quantity) || 0 })), [rows]);
  const plans = useConsignmentDrawPlans(drawLines, sourceWarehouseId);
  const stock = useWarehouseStock(sourceWarehouseId);
  const alreadyThere = useAlreadyAtCustomer(ctl.consignmentBundles, customerId);

  const directPieces = plans.reduce((sum, plan) => sum + (plan?.direct || 0), 0);
  const pieces = finalRows.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
  const value = finalRows.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0), 0);
  const cost = finalRows.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unitCost) || 0), 0);
  const recordCount = finalRows.length > 0 ? groupConsignmentDraftRows(finalRows).length : 0;

  const update = (id: string, patch: Partial<ConsignmentDraftRow>) =>
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const addPiece = (piece: PickedPiece) => {
    const result = mergePieceIntoRows(rows, piece, () => createEmptyConsignmentDraftRow(), piecePricing(ctl.products, piece));
    setRows(result.rows);
    flash(result.rowId);
  };

  const replacePiece = (id: string, piece: PickedPiece) => {
    // Αλλάζει το προϊόν, άρα παύει η σύνδεση με τη γραμμή παραγγελίας.
    update(id, { ...piecePricing(ctl.products, piece), sku: piece.sku, variantSuffix: piece.variantSuffix, sizeInfo: piece.sizeInfo, orderLineId: '', sourceOrderId: '' });
    flash(id);
  };

  const addTagged = () => {
    const additions = tagged.map((line) => {
      const pricing = getCatalogSelectionPricing(ctl.products, { sku: line.sku, variant_suffix: line.variantSuffix || null });
      return {
        ...createEmptyConsignmentDraftRow(),
        sku: line.sku,
        variantSuffix: line.variantSuffix,
        sizeInfo: line.sizeInfo,
        quantity: line.quantity,
        unitCost: pricing.unitCost,
        unitPrice: line.unitPrice ?? pricing.unitPrice,
        sourceOrderId: line.orderId,
        orderLineId: line.orderLineId,
      };
    });
    setRows((current) => [...current, ...additions]);
  };

  const submit = async () => {
    if (issues.length > 0 || saving) return;
    setSaving(true);
    try {
      const ok = await ctl.createConsignments(groupConsignmentDraftRows(finalRows, ctl.defaultSellerId || null), handoffNow);
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ServiceModal
      title="Νέα Παρακαταθήκη"
      subtitle="Τεμάχια που αφήνετε σε πελάτη και πληρώνονται όταν πουληθούν."
      icon={<HandHeart size={19} />}
      onClose={onClose}
      busy={saving}
      size="xl"
      footer={(
        <>
          <div className="mr-auto min-w-0 text-xs">
            {issues.length > 0
              ? <span className="font-bold text-slate-400">{issues[0]}</span>
              : (
                <span className="font-black text-slate-700">
                  {formatGreekNumber(pieces)} τεμ. · {formatGreekMoney(value)}
                  {handoffNow && directPieces > 0 && <span className="ml-1 font-bold text-amber-700">· {formatGreekNumber(directPieces)} νέα</span>}
                </span>
              )}
          </div>
          <button type="button" className={ACTION_QUIET} onClick={onClose} disabled={saving}>Άκυρο</button>
          <button type="button" className={ACTION_PRIMARY} onClick={submit} disabled={saving || issues.length > 0}>
            {saving ? <Loader2 size={15} className="animate-spin" /> : handoffNow ? <PackageCheck size={15} /> : <Plus size={15} />}
            {handoffNow ? 'Δημιουργία & παράδοση' : 'Δημιουργία'}
          </button>
        </>
      )}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-6">
          <FormStep step={1} title="Πελάτης" done={Boolean(customerId)}>
            <CustomerSearchSelect
              customers={ctl.customers}
              value={customerId}
              onChange={setCustomerId}
              disabled={lockCustomer}
              stats={ctl.customerStats}
              focus="consignments"
              autoFocus={!presetCustomerId}
              onPicked={() => window.setTimeout(() => pieceInputRef.current?.focus(), 0)}
            />
          </FormStep>

          <FormStep
            step={2}
            title="Τεμάχια"
            done={finalRows.length > 0}
            aside={pieces > 0 ? <span className="text-xs font-bold text-slate-400">{formatGreekNumber(pieces)} τεμ.</span> : undefined}
          >
            <div className="space-y-3">
              {tagged.length > 0 && (
                <div className="flex flex-col gap-3 rounded-2xl border border-indigo-200 bg-indigo-50/70 p-3 sm:flex-row sm:items-center">
                  <ShoppingBag size={18} className="shrink-0 text-indigo-500" />
                  <div className="min-w-0 flex-1 text-sm text-indigo-900">
                    <strong>{formatGreekNumber(tagged.length)} γραμμές</strong> από παραγγελίες του πελάτη είναι σημειωμένες ως Παρακαταθήκη
                    <span className="text-indigo-600"> ({[...new Set(tagged.map((line) => `#${formatOrderId(line.orderId)}`))].slice(0, 3).join(', ')})</span>.
                  </div>
                  <button type="button" className={ROW_BUTTON} onClick={addTagged}>Προσθήκη όλων</button>
                </div>
              )}

              <PieceSearchInput
                products={ctl.products}
                onPick={addPiece}
                stock={stock}
                autoFocus={Boolean(presetCustomerId)}
                inputRef={pieceInputRef}
                hint="Γράψτε κωδικό, μέγεθος και ποσότητα μαζί (π.χ. RN001P 62 x2) ή σκανάρετε. Η τιμή μπαίνει από τον κατάλογο."
              />

              <ConsignmentPieceList
                rows={rows}
                products={ctl.products}
                productsBySku={ctl.productBySku}
                plans={handoffNow ? plans : undefined}
                stock={stock}
                highlightId={flashId}
                rowNote={alreadyThere}
                onChange={update}
                onReplace={replacePiece}
                onRemove={(id) => setRows((current) => current.filter((row) => row.id !== id))}
              />
            </div>
          </FormStep>
        </div>

        <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <div className="rounded-2xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] p-4 text-white">
            <div className="text-[10px] font-black uppercase tracking-widest text-white/50">Σύνοψη</div>
            <div className="mt-1 text-3xl font-black tabular-nums">{formatGreekMoney(value)}</div>
            <div className="mt-0.5 text-xs font-bold text-white/60">{formatGreekNumber(pieces)} τεμ. · {formatGreekNumber(finalRows.length)} {finalRows.length === 1 ? 'κωδικός' : 'κωδικοί'}</div>
            {ctl.canSeeCost && pieces > 0 && (
              <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 text-xs">
                <div><dt className="text-white/50">Κόστος</dt><dd className="font-black tabular-nums">{formatGreekMoney(cost)}</dd></div>
                <div><dt className="text-white/50">Περιθώριο</dt><dd className="font-black tabular-nums text-emerald-300">{formatGreekMoney(value - cost)}</dd></div>
              </dl>
            )}
            {recordCount > 1 && <p className="mt-3 rounded-lg bg-white/10 px-2.5 py-1.5 text-[11px] font-bold">Θα δημιουργηθούν {formatGreekNumber(recordCount)} Παρακαταθήκες (μία ανά παραγγελία προέλευσης).</p>}
          </div>

          <div>
            <span className="mb-1.5 block text-xs font-bold text-slate-600">Πότε φεύγουν;</span>
            <ChoiceCards<'now' | 'later'>
              label="Πότε φεύγουν;"
              value={handoffNow ? 'now' : 'later'}
              onChange={(next) => setHandoffNow(next === 'now')}
              options={[
                { value: 'now', label: 'Παραδίδονται τώρα', icon: <PackageCheck size={15} /> },
                { value: 'later', label: 'Αργότερα', icon: <Clock3 size={15} /> },
              ]}
            />
            <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{handoffNow ? 'Όσα υπάρχουν φεύγουν από την αποθήκη· όσα λείπουν καταγράφονται απευθείας στον πελάτη.' : 'Μένει «Προς παράδοση» (π.χ. είναι ακόμη στην Παραγωγή).'}</p>
          </div>

          <Field label="Επανέλεγχος με τον πελάτη" hint={`Στις ${formatGreekDateOnly(reviewDate)}`}>
            <div className="grid grid-cols-4 gap-1.5">
              {REVIEW_PRESETS.map((preset) => {
                const date = plusDaysIsoDate(preset.days);
                return (
                  <button key={preset.days} type="button" aria-pressed={reviewDate === date} onClick={(event) => { event.preventDefault(); setReviewDate(date); }} className={`rounded-lg border px-1 py-1.5 text-[11px] font-bold transition ${reviewDate === date ? 'border-[#060b00] bg-[#060b00] text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}>{preset.label}</button>
                );
              })}
            </div>
            <input type="date" aria-label="Ημερομηνία επανελέγχου" className={`${SERVICE_INPUT} mt-1.5 py-1.5 text-xs`} value={reviewDate} onChange={(event) => setReviewDate(event.target.value)} />
          </Field>

          <Field label="Από αποθήκη">
            <select className={SERVICE_INPUT} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
              {ctl.sourceWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
          </Field>
          <Field label="Σημείωση"><input className={SERVICE_INPUT} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Προαιρετικά" /></Field>

          {onOpenBulk && (
            <button type="button" className="flex w-full items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2.5 text-left text-xs font-bold text-slate-500 hover:border-slate-400 hover:text-slate-800" onClick={onOpenBulk}>
              <Layers size={14} className="shrink-0" /> Πολλοί πελάτες μαζί; Μαζική δημιουργία
            </button>
          )}
        </aside>
      </div>
    </ServiceModal>
  );
}
