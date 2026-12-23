import { useRestartBlocker } from '../../hooks/useRestartBlocker';
import React, { useState } from 'react';
import { Banknote, RotateCcw, Undo2, Wallet } from 'lucide-react';
import type { ConsignmentLine } from '../../types';
import { SYSTEM_IDS } from '../../lib/supabase';
import { consignmentSaleTotal } from '../../features/consignments';
import { formatGreekMoney } from '../../features/records';
import PieceCard from '../records/PieceCard';
import { OperationFooter, QuantityStepper, ReasonDialog, money, type OperationBase } from '../records/operationParts';
import { ACTION_QUIET, ChoicePills, Field, RECORD_INPUT, RecordModal } from '../records/recordUi';
import { useDraftClose } from '../records/useDraftClose';
import SettleConsignmentModal from './SettleConsignmentModal';
import ConsignmentOfferDialog from './ConsignmentOfferDialog';
import DeleteConsignmentDialog from './DeleteConsignmentDialog';
import type { ConsignmentController, ConsignmentOperation } from './useConsignmentController';

const PAYMENT_METHODS = ['Μετρητά', 'Κάρτα', 'Τράπεζα', 'Άλλο'] as const;

export default function ConsignmentOperations({ ctl }: { ctl: ConsignmentController }) {
  const operation = ctl.operation;
  if (!operation) return null;
  if (operation.kind === 'offer') return <ConsignmentOfferDialog key={operation.entry.id} ctl={ctl} entry={operation.entry} />;
  if (operation.kind === 'delete-consignment') return <DeleteConsignmentDialog key={operation.entry.id} ctl={ctl} entry={operation.entry} />;
  if (operation.kind === 'settle') return <SettleConsignmentModal ctl={ctl} entry={operation.entry} />;
  const targetId = 'line' in operation ? operation.line.id
    : 'settlement' in operation ? operation.settlement.id
      : 'item' in operation ? operation.item.id
        : operation.entry.id;
  return <SingleOperation key={`${operation.kind}:${targetId}`} ctl={ctl} operation={operation} />;
}

function SingleOperation({ ctl, operation }: { ctl: ConsignmentController; operation: Exclude<ConsignmentOperation, { kind: 'settle' | 'offer' | 'delete-consignment' }> }) {
  const close = () => ctl.setOperation(null);
  const [busy, setBusy] = useState(false);
  useRestartBlocker({ label: 'Κίνηση παρακαταθήκης', busy });

  const run = async (task: () => Promise<boolean | void>) => {
    setBusy(true);
    try { await task(); } finally { setBusy(false); }
  };
  const { actions, safeAction } = ctl;

  switch (operation.kind) {
    case 'sale':
      return <SaleDialog ctl={ctl} operation={operation} busy={busy} close={close} run={run} />;
    case 'payment': {
      const outstanding = money(Number(operation.settlement.total_amount) - Number(operation.settlement.paid_amount));
      return <PaymentDialog outstanding={outstanding} busy={busy} close={close} onSubmit={(amount, method, notes) => run(() => safeAction(() => actions.recordConsignmentPayment.mutateAsync({ settlementId: operation.settlement.id, amount, method, notes }), 'Η είσπραξη καταχωρίστηκε.'))} />;
    }
    case 'return':
      return <ReturnDialog ctl={ctl} line={operation.line} busy={busy} close={close} onSubmit={(quantity, notes) => run(() => safeAction(() => actions.receiveConsignmentReturn.mutateAsync({ lineId: operation.line.id, quantity, notes }), 'Η επιστροφή παραλήφθηκε και περιμένει έλεγχο.'))} />;
    case 'route-return':
      return <RouteReturnDialog ctl={ctl} quantity={operation.item.quantity} busy={busy} close={close} onSubmit={(resolution, warehouseId, reason) => run(() => safeAction(() => actions.routeConsignmentReturn.mutateAsync({ returnId: operation.item.id, resolution, destinationWarehouseId: warehouseId, reason }), 'Η επιστροφή τακτοποιήθηκε.'))} />;
    case 'price':
      return <PriceDialog current={Number(operation.line.locked_unit_price)} busy={busy} close={close} onSubmit={(unitPrice, reason) => run(() => safeAction(() => actions.overrideConsignmentPrice.mutateAsync({ lineId: operation.line.id, unitPrice, reason }), 'Η τιμή ενημερώθηκε.'))} />;
    case 'reverse-sale':
      return <ReasonDialog title="Αντιστροφή πώλησης" text="Η πώληση ακυρώνεται και τα τεμάχια επιστρέφουν «στον πελάτη»." confirmLabel="Αντιστροφή" danger busy={busy} close={close} onSubmit={(reason) => run(() => safeAction(() => actions.reverseConsignmentSettlement.mutateAsync({ settlementId: operation.settlement.id, reason }), 'Η πώληση αντιστράφηκε.'))} />;
    case 'reverse-return':
      return <ReasonDialog title="Αντιστροφή επιστροφής" text="Η επιστροφή ακυρώνεται και τα τεμάχια ξαναγράφονται «στον πελάτη»." confirmLabel="Αντιστροφή" danger busy={busy} close={close} onSubmit={(reason) => run(() => safeAction(() => actions.reverseConsignmentReturn.mutateAsync({ returnId: operation.item.id, reason }), 'Η επιστροφή αντιστράφηκε.'))} />;
    case 'cancel-consignment':
      return <ReasonDialog title={`Ακύρωση ${operation.entry.code}`} text="Η Παρακαταθήκη δεν έχει παραδοθεί ακόμη· η ακύρωση δεν επηρεάζει το απόθεμα." confirmLabel="Ακύρωση Παρακαταθήκης" danger busy={busy} close={close} onSubmit={(reason) => run(() => safeAction(() => actions.cancelConsignment.mutateAsync({ consignmentId: operation.entry.id, reason }), 'Η Παρακαταθήκη ακυρώθηκε.'))} />;
    default:
      return null;
  }
}

function SaleDialog({ ctl, operation, busy, close, run }: OperationBase & { ctl: ConsignmentController; operation: Extract<ConsignmentOperation, { kind: 'sale' }>; run: (task: () => Promise<boolean | void>) => Promise<void> }) {
  const locked = Number(operation.line.locked_unit_price);
  const [quantity, setQuantity] = useState(1);
  const [price, setPrice] = useState(locked);
  const [reason, setReason] = useState('');
  const requestClose = useDraftClose('Κίνηση παρακαταθήκης', { quantity,price,reason }, busy, close);

  const changed = money(price) !== money(locked);
  const offered = operation.line.offer_line_total != null;
  const total = offered ? consignmentSaleTotal(operation.line, quantity, ctl.data?.consignmentSettlements) : quantity * price;
  return (
    <RecordModal
      title="Πώληση από Παρακαταθήκη"
      icon={<Banknote size={18} />}
      onClose={requestClose}
      busy={busy}
      size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label={`Καταχώριση ${formatGreekMoney(total)}`} disabled={!Number.isFinite(price) || price < 0 || (changed && !reason.trim())} onSubmit={() => run(() => ctl.safeAction(() => ctl.actions.recordConsignmentSale.mutateAsync({ lineId: operation.line.id, quantity, unitPrice: price, reason: changed ? reason : null }), 'Η πώληση καταχωρίστηκε.'))} />}
    >
      <div className="space-y-4">
        <LinePiece ctl={ctl} line={operation.line} />
        <Field label="Πόσα πουλήθηκαν;"><QuantityStepper value={quantity} max={operation.line.pending_quantity} onChange={setQuantity} /></Field>
        {offered ? <p className="border-l-2 border-laurel-500 pl-3 text-sm text-slate-800">Με τη συνολική προσφορά: <strong>{formatGreekMoney(total)}</strong> για {quantity} τεμ.</p> : <Field label="Τιμή ανά τεμάχιο" hint={`Συμφωνημένη: ${formatGreekMoney(locked)}`}>
          <input type="number" min={0} step="0.01" className={RECORD_INPUT} value={price} onChange={(event) => setPrice(Number(event.target.value))} />
        </Field>}
        {changed && <Field label="Γιατί αλλάζει η τιμή; *"><input className={RECORD_INPUT} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="π.χ. έκπτωση πελάτη" autoFocus /></Field>}
      </div>
    </RecordModal>
  );
}

function PaymentDialog({ outstanding, busy, close, onSubmit }: OperationBase & { outstanding: number; onSubmit: (amount: number, method: string, notes: string) => void }) {
  const [amount, setAmount] = useState(outstanding);
  const [method, setMethod] = useState<(typeof PAYMENT_METHODS)[number]>('Μετρητά');
  const [notes, setNotes] = useState('');
  const requestClose = useDraftClose('Κίνηση παρακαταθήκης', { amount,method,notes }, busy, close);

  const invalid = !(amount > 0) || money(amount) > outstanding;
  return (
    <RecordModal title="Είσπραξη" subtitle={`Υπόλοιπο: ${formatGreekMoney(outstanding)}`} icon={<Wallet size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label={`Είσπραξη ${formatGreekMoney(amount)}`} disabled={invalid} onSubmit={() => onSubmit(money(amount), method, notes)} />}>
      <div className="space-y-4">
        <Field label="Ποσό" error={money(amount) > outstanding ? 'Το ποσό ξεπερνά το υπόλοιπο.' : null}>
          <div className="flex gap-2">
            <input type="number" min={0} step="0.01" className={RECORD_INPUT} value={amount} onChange={(event) => setAmount(Number(event.target.value))} />
            {money(amount) !== outstanding && <button type="button" className={ACTION_QUIET} onClick={() => setAmount(outstanding)}>Όλο</button>}
          </div>
        </Field>
        <Field label="Τρόπος πληρωμής"><ChoicePills<(typeof PAYMENT_METHODS)[number]> value={method} onChange={setMethod} options={PAYMENT_METHODS.map((value) => ({ value, label: value }))} /></Field>
        <Field label="Σημείωση"><input className={RECORD_INPUT} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Προαιρετικά" /></Field>
      </div>
    </RecordModal>
  );
}

/** Ποιο τεμάχιο αφορά η κίνηση και πόσα έχει ο πελάτης. */
function LinePiece({ ctl, line }: { ctl: ConsignmentController; line: ConsignmentLine }) {
  return <PieceCard product={ctl.productBySku?.get(line.product_sku)} sku={line.product_sku} variantSuffix={line.variant_suffix} sizeInfo={line.size_info} detail={`${line.pending_quantity} τεμ. στον πελάτη`} />;
}

function ReturnDialog({ ctl, line, busy, close, onSubmit }: OperationBase & { ctl: ConsignmentController; line: ConsignmentLine; onSubmit: (quantity: number, notes: string) => void }) {
  const max = line.pending_quantity;
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const requestClose = useDraftClose('Κίνηση παρακαταθήκης', { quantity,notes }, busy, close);

  return (
    <RecordModal title="Επιστροφή από πελάτη" subtitle="Τα τεμάχια πάνε στον έλεγχο επιστροφών πριν μπουν ξανά σε απόθεμα." icon={<Undo2 size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label="Παραλαβή επιστροφής" onSubmit={() => onSubmit(quantity, notes)} />}>
      <div className="space-y-4">
        <LinePiece ctl={ctl} line={line} />
        <Field label="Πόσα επιστράφηκαν;"><QuantityStepper value={quantity} max={max} onChange={setQuantity} /></Field>
        <Field label="Σημείωση"><input className={RECORD_INPUT} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Προαιρετικά" /></Field>
      </div>
    </RecordModal>
  );
}

const ROUTE_DEFAULT_REASON = {
  restocked: 'Σε καλή κατάσταση — επιστροφή σε απόθεμα',
  production: 'Χρειάζεται φρεσκάρισμα',
  damaged: 'Ζημιά / απώλεια',
} as const;

function RouteReturnDialog({ ctl, quantity, busy, close, onSubmit }: OperationBase & { ctl: ConsignmentController; quantity: number; onSubmit: (resolution: 'restocked' | 'production' | 'damaged', warehouseId: string | null, reason: string) => void }) {
  const [resolution, setResolution] = useState<'restocked' | 'production' | 'damaged'>('restocked');
  const [warehouseId, setWarehouseId] = useState<string>(ctl.sourceWarehouses[0]?.id || SYSTEM_IDS.CENTRAL);
  const [reason, setReason] = useState<string>(ROUTE_DEFAULT_REASON.restocked);
  const requestClose = useDraftClose('Κίνηση παρακαταθήκης', { resolution,warehouseId,reason }, busy, close);

  return (
    <RecordModal title="Τι γίνεται με την επιστροφή;" subtitle={`${quantity} τεμ. σε έλεγχο`} icon={<RotateCcw size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label="Ολοκλήρωση" disabled={!reason.trim()} onSubmit={() => onSubmit(resolution, resolution === 'restocked' ? warehouseId : null, reason)} />}>
      <div className="space-y-4">
        <ChoicePills
          value={resolution}
          onChange={(value) => { setResolution(value); setReason(ROUTE_DEFAULT_REASON[value]); }}
          options={[
            { value: 'restocked', label: 'Πίσω στο απόθεμα' },
            { value: 'production', label: 'Φρεσκάρισμα στην Παραγωγή' },
            { value: 'damaged', label: 'Ζημιά / απώλεια' },
          ]}
        />
        {resolution === 'restocked' && (
          <Field label="Σε ποια αποθήκη;">
            <select className={RECORD_INPUT} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
              {ctl.sourceWarehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Αιτιολογία"><input className={RECORD_INPUT} value={reason} onChange={(event) => setReason(event.target.value)} /></Field>
      </div>
    </RecordModal>
  );
}

function PriceDialog({ current, busy, close, onSubmit }: OperationBase & { current: number; onSubmit: (price: number, reason: string) => void }) {
  const [price, setPrice] = useState(current);
  const [reason, setReason] = useState('');
  const requestClose = useDraftClose('Κίνηση παρακαταθήκης', { price,reason }, busy, close);

  return (
    <RecordModal title="Αλλαγή συμφωνημένης τιμής" subtitle={`Τρέχουσα: ${formatGreekMoney(current)}`} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label="Αποθήκευση" disabled={!reason.trim() || money(price) === money(current)} onSubmit={() => onSubmit(money(price), reason)} />}>
      <div className="space-y-4">
        <Field label="Νέα τιμή ανά τεμάχιο"><input type="number" min={0} step="0.01" className={RECORD_INPUT} value={price} onChange={(event) => setPrice(Number(event.target.value))} /></Field>
        <Field label="Αιτιολογία *"><input className={RECORD_INPUT} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Καταγράφεται στο ιστορικό" /></Field>
      </div>
    </RecordModal>
  );
}
