import { useRestartBlocker } from '../../hooks/useRestartBlocker';
import React, { useMemo, useState } from 'react';
import { Banknote, CheckCircle2, PackageCheck, PauseCircle, RotateCcw, Wrench, XCircle } from 'lucide-react';
import { ProductionStage } from '../../types';
import { SYSTEM_IDS } from '../../lib/supabase';
import { PRODUCTION_STAGES } from '../../utils/productionStages';
import { getCatalogSelectionPricing } from '../../utils/skuProductPicker';
import { REPAIR_COST_TYPE_LABELS, repairOutstanding } from '../../features/repairs';
import { formatGreekMoney } from '../../features/records';
import PieceCard from '../records/PieceCard';
import PieceSearchInput from '../records/PieceSearchInput';
import { OperationFooter, ReasonDialog, money, type OperationBase } from '../records/operationParts';
import { ACTION_QUIET, ChoicePills, Field, RECORD_INPUT, RecordModal } from '../records/recordUi';
import { useDraftClose } from '../records/useDraftClose';
import { useWarehouseStock } from '../records/useWarehouseStock';
import type { RepairController, RepairOperation } from './useRepairController';

export default function RepairOperations({ ctl }: { ctl: RepairController }) {
  const operation = ctl.operation;
  if (!operation) return null;
  return <SingleOperation key={`${operation.kind}:${operation.item.id}`} ctl={ctl} operation={operation} />;
}

function SingleOperation({ ctl, operation }: { ctl: RepairController; operation: RepairOperation }) {
  const close = () => ctl.setOperation(null);
  const [busy, setBusy] = useState(false);
  useRestartBlocker({ label: 'Εργασία επισκευής', busy });

  const run = async (task: () => Promise<boolean | void>) => {
    setBusy(true);
    try { await task(); } finally { setBusy(false); }
  };
  const { actions, safeAction } = ctl;

  switch (operation.kind) {
    case 'quality':
      return operation.passed
        ? <ReasonDialog title={`Έγκριση ${operation.item.code}`} text="Η επισκευή περνά τον έλεγχο και γίνεται «Έτοιμη για παράδοση»." confirmLabel="Εγκρίνεται" optional icon={<CheckCircle2 size={15} />} busy={busy} close={close} onSubmit={(notes) => run(() => safeAction(() => actions.completeRepairQualityCheck.mutateAsync({ repairItemId: operation.item.id, passed: true, notes }), 'Η επισκευή εγκρίθηκε και είναι έτοιμη.'))} />
        : <ReworkDialog code={operation.item.code} busy={busy} close={close} onSubmit={(stage, notes) => run(() => safeAction(() => actions.completeRepairQualityCheck.mutateAsync({ repairItemId: operation.item.id, passed: false, notes, returnStage: stage }), 'Η επισκευή επέστρεψε στην Παραγωγή για επανεργασία.'))} />;
    case 'cost':
      return <CostDialog ctl={ctl} busy={busy} close={close} onSubmit={(payload) => run(() => safeAction(() => actions.recordRepairCost.mutateAsync({ repairItemId: operation.item.id, ...payload }), 'Το κόστος καταχωρίστηκε.'))} />;
    case 'charge':
      return <ChargeDialog ctl={ctl} itemId={operation.item.id} code={operation.item.code} busy={busy} close={close} run={run} />;
    case 'deliver':
      return <DeliverDialog ctl={ctl} operation={operation} busy={busy} close={close} run={run} />;
    case 'exception': {
      const meta = {
        on_hold: { title: 'Σε αναμονή', text: 'Η επισκευή παγώνει μέχρι να τη συνεχίσετε.', label: 'Σε αναμονή', icon: <PauseCircle size={15} />, danger: false },
        irreparable: { title: 'Μη επισκευάσιμο', text: 'Η επισκευή κλείνει ως μη επισκευάσιμη. Το τεμάχιο επιστρέφεται στον πελάτη ως έχει.', label: 'Μη επισκευάσιμο', icon: <XCircle size={15} />, danger: true },
        cancelled: { title: 'Ακύρωση επισκευής', text: 'Η επισκευή ακυρώνεται (π.χ. ο πελάτης άλλαξε γνώμη).', label: 'Ακύρωση επισκευής', icon: <XCircle size={15} />, danger: true },
        in_production: { title: 'Συνέχεια', text: 'Η επισκευή συνεχίζει στην Παραγωγή.', label: 'Συνέχεια', icon: <Wrench size={15} />, danger: false },
      }[operation.status];
      return <ReasonDialog title={`${meta.title} · ${operation.item.code}`} text={meta.text} confirmLabel={meta.label} danger={meta.danger} icon={meta.icon} busy={busy} close={close} onSubmit={(reason) => run(() => safeAction(() => actions.setRepairExceptionState.mutateAsync({ repairItemId: operation.item.id, status: operation.status, reason }), 'Η κατάσταση ενημερώθηκε.'))} />;
    }
    default:
      return null;
  }
}

function ReworkDialog({ code, busy, close, onSubmit }: OperationBase & { code: string; onSubmit: (stage: string, notes: string) => void }) {
  const stages = PRODUCTION_STAGES.filter((entry) => entry.id !== ProductionStage.AwaitingDelivery && entry.id !== ProductionStage.Ready);
  const [stage, setStage] = useState<string>(ProductionStage.Polishing);
  const [notes, setNotes] = useState('');
  const requestClose = useDraftClose('Εργασία επισκευής', { stage,notes }, busy, close);

  return (
    <RecordModal title={`Ξανά στην Παραγωγή · ${code}`} subtitle="Ανοίγει νέος κύκλος επισκευής" icon={<RotateCcw size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label="Επιστροφή στην Παραγωγή" disabled={!notes.trim()} onSubmit={() => onSubmit(stage, notes.trim())} />}>
      <div className="space-y-4">
        <Field label="Από ποιο στάδιο ξεκινά;">
          <ChoicePills size="sm" value={stage} onChange={setStage} options={stages.map((entry) => ({ value: entry.id as string, label: entry.label }))} />
        </Field>
        <Field label="Τι δεν πέρασε τον έλεγχο; *"><textarea className={`${RECORD_INPUT} min-h-20`} value={notes} onChange={(event) => setNotes(event.target.value)} autoFocus /></Field>
      </div>
    </RecordModal>
  );
}

type CostType = 'labor' | 'material' | 'component' | 'external';

function CostDialog({ ctl, busy, close, onSubmit }: OperationBase & { ctl: RepairController; onSubmit: (payload: { costType: CostType; description: string; quantity: number; unitCost: number; productSku: string | null; variantSuffix: string; warehouseId: string | null }) => void }) {
  const [costType, setCostType] = useState<CostType>('labor');
  const [description, setDescription] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [unitCost, setUnitCost] = useState(0);
  const [sku, setSku] = useState('');
  const [variantSuffix, setVariantSuffix] = useState('');
  const [warehouseId, setWarehouseId] = useState<string>(ctl.sourceWarehouses[0]?.id || SYSTEM_IDS.CENTRAL);
  const requestClose = useDraftClose('Εργασία επισκευής', { costType,description,quantity,unitCost,sku,variantSuffix,warehouseId }, busy, close);

  const usesStock = costType === 'material' || costType === 'component';
  const stock = useWarehouseStock(warehouseId);
  return (
    <RecordModal title="Κόστος επισκευής" subtitle="Εσωτερικό — δεν το βλέπει ο πελάτης" onClose={requestClose} busy={busy}
      footer={<OperationFooter busy={busy} onCancel={requestClose} label={`Καταχώριση ${formatGreekMoney(quantity * unitCost)}`} disabled={!description.trim() || (usesStock && !sku)} onSubmit={() => onSubmit({ costType, description: description.trim(), quantity, unitCost: money(unitCost), productSku: usesStock ? sku : null, variantSuffix: usesStock ? variantSuffix : '', warehouseId: usesStock ? warehouseId : null })} />}>
      <div className="space-y-4">
        <ChoicePills value={costType} onChange={(value) => { setCostType(value); setSku(''); setVariantSuffix(''); }} options={(Object.entries(REPAIR_COST_TYPE_LABELS) as Array<[CostType, string]>).map(([value, label]) => ({ value, label }))} />
        {usesStock && (
          <>
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-slate-600">Υλικό / εξάρτημα</span>
              {sku ? (
                <PieceCard product={ctl.productBySku?.get(sku)} sku={sku} variantSuffix={variantSuffix} onChange={() => { setSku(''); setVariantSuffix(''); }} />
              ) : (
                <PieceSearchInput
                  products={ctl.products}
                  scope={costType === 'component' ? 'components' : 'all'}
                  stock={stock}
                  showPrice={false}
                  placeholder="Κωδικός ή σάρωση…"
                  hint="Αφαιρείται από το απόθεμα· το κόστος συμπληρώνεται αυτόματα."
                  onPick={(piece) => {
                    const pricing = getCatalogSelectionPricing(ctl.products, { sku: piece.sku, variant_suffix: piece.variantSuffix || null });
                    setSku(piece.sku);
                    setVariantSuffix(piece.variantSuffix);
                    setUnitCost(pricing.unitCost);
                    if (piece.quantity) setQuantity(piece.quantity);
                    if (!description.trim()) setDescription(`${piece.sku}${piece.variantSuffix}`);
                  }}
                />
              )}
            </div>
            <Field label="Από αποθήκη">
              <select className={RECORD_INPUT} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                {ctl.warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
              </select>
            </Field>
          </>
        )}
        <Field label="Περιγραφή *"><input className={RECORD_INPUT} value={description} onChange={(event) => setDescription(event.target.value)} placeholder={costType === 'labor' ? 'π.χ. κόλληση κρίκου' : 'Περιγραφή'} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Ποσότητα"><input type="number" min={1} className={RECORD_INPUT} value={quantity} onChange={(event) => setQuantity(Math.max(1, Number(event.target.value) || 1))} /></Field>
          <Field label="Κόστος μονάδας"><input type="number" min={0} step="0.01" className={RECORD_INPUT} value={unitCost} onChange={(event) => setUnitCost(Number(event.target.value))} /></Field>
        </div>
      </div>
    </RecordModal>
  );
}

type ChargeType = 'warranty' | 'chargeable' | 'unrecorded';

function ChargeDialog({ ctl, itemId, code, busy, close, run }: OperationBase & { ctl: RepairController; itemId: string; code: string; run: (task: () => Promise<boolean | void>) => Promise<void> }) {
  const existing = ctl.chargeByRepairId.get(itemId);
  const [chargeType, setChargeType] = useState<ChargeType>(existing?.charge_type || 'chargeable');
  const [amount, setAmount] = useState(Number(existing?.amount || 0));
  const [paid, setPaid] = useState(Number(existing?.paid_amount || 0));
  const [notes, setNotes] = useState(existing?.notes || '');
  const requestClose = useDraftClose('Εργασία επισκευής', { chargeType,amount,paid,notes }, busy, close);

  const chargeable = chargeType === 'chargeable';
  const invalid = chargeable && (!(amount > 0) || paid > amount);
  return (
    <RecordModal title={`Χρέωση πελάτη · ${code}`} icon={<Banknote size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label="Αποθήκευση" disabled={invalid} onSubmit={() => run(() => ctl.safeAction(() => ctl.actions.setRepairCharge.mutateAsync({ repairItemId: itemId, chargeType, amount: chargeable ? money(amount) : 0, paidAmount: chargeable ? money(paid) : 0, notes }), 'Η χρέωση αποθηκεύτηκε.'))} />}>
      <div className="space-y-4">
        <ChoicePills<ChargeType> value={chargeType} onChange={setChargeType} options={[
          { value: 'chargeable', label: 'Με χρέωση' },
          { value: 'warranty', label: 'Δωρεάν / εγγύηση' },
          { value: 'unrecorded', label: 'Δεν ορίστηκε ακόμη' },
        ]} />
        {chargeable && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ποσό χρέωσης"><input type="number" min={0} step="0.01" className={RECORD_INPUT} value={amount} onChange={(event) => setAmount(Number(event.target.value))} /></Field>
            <Field label="Έχουν εισπραχθεί" error={paid > amount ? 'Πάνω από τη χρέωση.' : null}>
              <div className="flex gap-1.5">
                <input type="number" min={0} step="0.01" className={RECORD_INPUT} value={paid} onChange={(event) => setPaid(Number(event.target.value))} />
                <button type="button" title="Εξοφλήθηκε" className={`${ACTION_QUIET} px-2.5`} onClick={() => setPaid(amount)}>✓</button>
              </div>
            </Field>
          </div>
        )}
        <Field label="Σημείωση"><input className={RECORD_INPUT} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Προαιρετικά" /></Field>
      </div>
    </RecordModal>
  );
}

function DeliverDialog({ ctl, operation, busy, close, run }: OperationBase & { ctl: RepairController; operation: Extract<RepairOperation, { kind: 'deliver' }>; run: (task: () => Promise<boolean | void>) => Promise<void> }) {
  const charge = ctl.chargeByRepairId.get(operation.item.id);
  const outstanding = repairOutstanding(charge);
  const [collectNow, setCollectNow] = useState(outstanding > 0);
  const requestClose = useDraftClose('Εργασία επισκευής', { collectNow }, busy, close);

  const label = useMemo(() => (collectNow && outstanding > 0 ? `Είσπραξη ${formatGreekMoney(outstanding)} & παράδοση` : 'Παραδόθηκε'), [collectNow, outstanding]);
  const submit = () => run(async () => {
    if (collectNow && outstanding > 0 && charge) {
      const ok = await ctl.safeAction(() => ctl.actions.setRepairCharge.mutateAsync({ repairItemId: operation.item.id, chargeType: 'chargeable', amount: Number(charge.amount), paidAmount: Number(charge.amount), notes: charge.notes || undefined }), 'Η πληρωμή καταχωρίστηκε.');
      if (!ok) return;
    }
    await ctl.deliverRepair(operation.item);
  });
  return (
    <RecordModal title={`Παράδοση ${operation.item.code}`} subtitle={ctl.customerName(operation.item.customer_id)} icon={<PackageCheck size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label={label} icon={<PackageCheck size={15} />} onSubmit={submit} />}>
      {outstanding > 0 ? (
        <div className="space-y-3">
          <div>
            <div className="text-xs text-slate-500">Υπόλοιπο χρέωσης</div>
            <div className="text-2xl font-semibold tabular-nums text-slate-900">{formatGreekMoney(outstanding)}</div>
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3">
            <input type="checkbox" className="h-5 w-5 accent-ink" checked={collectNow} onChange={(event) => setCollectNow(event.target.checked)} />
            <span className="text-sm font-semibold text-slate-700">Ο πελάτης πλήρωσε τώρα</span>
          </label>
          {!collectNow && <p className="text-xs text-slate-500">Η παράδοση γίνεται κανονικά· το υπόλοιπο μένει ως οφειλή.</p>}
        </div>
      ) : (
        <p className="text-sm text-slate-600">{charge?.charge_type === 'warranty' ? 'Δωρεάν επισκευή (εγγύηση).' : charge?.charge_type === 'chargeable' ? 'Η χρέωση έχει εξοφληθεί.' : 'Δεν έχει οριστεί χρέωση.'} Το τεμάχιο παραδίδεται στον πελάτη.</p>
      )}
    </RecordModal>
  );
}
