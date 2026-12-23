import React, { useMemo, useState } from 'react';
import { Check, HandCoins, Percent, RotateCcw } from 'lucide-react';
import type { LegalDocument } from '../../types';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { formatEuro, normalizeSplit, roundMoney, splitExpected, toIsoDate } from '../../features/finance/financeMath';
import type { CustomerBalance, OrderIncome } from '../../features/finance/incomeLedger';
import type { FinanceBillingMode, FinanceCustomerTerms, FinanceOrderBilling, FinancePaymentMethod } from '../../features/finance/types';
import { Button } from '../ui/kit';
import { AmountInput, amountToInput, BILLING_TONE, Field, FinanceModal, GroupField, inputClass, parseAmount, PaymentMethodPicker, SaveButton, SplitBar } from './financeUi';

/** Mode buttons + Τ% slider, shared by order and customer terms. */
export function SplitEditor({ mode, tPercent, onChange }: { mode: FinanceBillingMode; tPercent: number; onChange: (mode: FinanceBillingMode, tPercent: number) => void }) {
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Κατανομή Χ/Τ" className="grid grid-cols-3 gap-2">
        {([['T', 'Όλο Τ', 'με τιμολόγιο'], ['split', 'Μικτό', 'Τ + Χ'], ['X', 'Όλο Χ', 'χωρίς παραστατικό']] as Array<[FinanceBillingMode, string, string]>).map(([key, label, hint]) => (
          <button
            key={key}
            type="button"
            aria-pressed={mode === key}
            onClick={() => onChange(key, key === 'T' ? 100 : key === 'X' ? 0 : (tPercent > 0 && tPercent < 100 ? tPercent : 50))}
            className={`rounded-xl border p-3 text-left transition-colors ${mode === key ? 'border-laurel-600 bg-laurel-50 ring-1 ring-laurel-600' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50'}`}
          >
            <div className="text-sm font-semibold text-slate-900">{label}</div>
            <div className="text-xs text-slate-500">{hint}</div>
          </button>
        ))}
      </div>
      {mode === 'split' && (
        <div>
          <div className="mb-2 flex items-center justify-between text-sm font-semibold tabular-nums">
            <span className={BILLING_TONE.T.text}>Τ {Math.round(tPercent)}%</span>
            <span className={BILLING_TONE.X.text}>Χ {Math.round(100 - tPercent)}%</span>
          </div>
          <input type="range" min={0} max={100} step={5} value={tPercent} onChange={(event) => onChange('split', Number(event.target.value))} aria-label="Ποσοστό Τ" className="w-full accent-ink" />
          <div className="mt-2 flex flex-wrap gap-1.5">
            {[30, 50, 60, 70, 80].map((value) => (
              <Button key={value} size="sm" aria-pressed={tPercent === value} className={tPercent === value ? 'border-laurel-600! bg-laurel-50! text-slate-900!' : ''} onClick={() => onChange('split', value)}>
                {value}/{100 - value}
              </Button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function OrderBillingModal({ income, onClose }: { income: OrderIncome; onClose: () => void }) {
  const { showToast } = useUI();
  const [mode, setMode] = useState<FinanceBillingMode>(income.split.mode);
  const [tPercent, setTPercent] = useState(income.split.tPercent);
  const [agreed, setAgreed] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const preview = splitExpected(income.net, income.vatRate, normalizeSplit(mode, tPercent), agreed ? parseAmount(agreed) : null);

  const save = useFinanceMutation((billing: FinanceOrderBilling) => financeRepository.saveOrderBilling(billing));
  const reset = useFinanceMutation(() => financeRepository.deleteOrderBilling(income.order.id));

  const submit = async () => {
    try {
      await save.mutateAsync({ order_id: income.order.id, mode, t_percent: tPercent, agreed_total: agreed ? parseAmount(agreed) : null, due_date: dueDate || null, notes: notes || null });
      showToast('Οι όροι Χ/Τ της παραγγελίας αποθηκεύτηκαν.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <FinanceModal
      icon={Percent}
      eyebrow={`Παραγγελία ${income.order.id}`}
      title={income.customerName}
      onClose={onClose}
      busy={save.isPending}
      footer={(
        <>
          {income.explicitSplit && (
            <Button
              variant="quiet"
              icon={RotateCcw}
              className="mr-auto"
              onClick={() => reset.mutateAsync(undefined).then(onClose).catch((error) => showToast(error.message, 'error'))}
            >
              Όπως ο πελάτης
            </Button>
          )}
          <SaveButton busy={save.isPending} onClick={submit}><Check size={16} /> Αποθήκευση</SaveButton>
        </>
      )}
    >
      <div className="space-y-4">
        <SplitEditor mode={mode} tPercent={tPercent} onChange={(nextMode, nextPercent) => { setMode(nextMode); setTPercent(nextPercent); }} />
        <div className="border-y border-slate-100 py-4">
          <div className="mb-2 flex justify-between text-base font-semibold tabular-nums">
            <span className={BILLING_TONE.T.text}>Τ {formatEuro(preview.T)}</span>
            <span className={BILLING_TONE.X.text}>Χ {formatEuro(preview.X)}</span>
          </div>
          <SplitBar t={preview.T} x={preview.X} collectedT={income.collected.T} collectedX={income.collected.X} height="h-2" />
          <p className="mt-2 text-xs text-slate-500">Καθαρή αξία {formatEuro(income.net)}. Το Τ επιβαρύνεται με ΦΠΑ {Math.round(income.vatRate * 100)}%, το Χ όχι.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Συμφωνημένο σύνολο (προαιρετικό)" hint="Αν συμφωνήθηκε στρογγυλό ποσό.">
            <AmountInput value={agreed} onChange={setAgreed} placeholder={amountToInput(income.expected.T + income.expected.X)} />
          </Field>
          <Field label="Ημ. εξόφλησης"><input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={inputClass} /></Field>
        </div>
        <Field label="Σημείωση"><input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} /></Field>
      </div>
    </FinanceModal>
  );
}

export function CustomerTermsModal({ customerId, customerName, terms, onClose }: { customerId: string; customerName: string; terms?: FinanceCustomerTerms; onClose: () => void }) {
  const { showToast } = useUI();
  const [mode, setMode] = useState<FinanceBillingMode>(terms?.default_mode || 'T');
  const [tPercent, setTPercent] = useState(terms?.t_percent ?? 100);
  const [notes, setNotes] = useState(terms?.notes || '');
  const save = useFinanceMutation((value: FinanceCustomerTerms) => financeRepository.saveCustomerTerms(value));

  const submit = async () => {
    try {
      await save.mutateAsync({ customer_id: customerId, default_mode: mode, t_percent: tPercent, notes: notes || null });
      showToast('Οι όροι του πελάτη αποθηκεύτηκαν.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <FinanceModal icon={Percent} eyebrow="Προεπιλογή Χ/Τ πελάτη" title={customerName} onClose={onClose} busy={save.isPending}
      footer={<SaveButton busy={save.isPending} onClick={submit}><Check size={16} /> Αποθήκευση</SaveButton>}>
      <div className="space-y-4">
        <SplitEditor mode={mode} tPercent={tPercent} onChange={(nextMode, nextPercent) => { setMode(nextMode); setTPercent(nextPercent); }} />
        <p className="text-xs text-slate-500">Ισχύει για κάθε παραγγελία και προσφορά του πελάτη που δεν έχει δικούς της όρους.</p>
        <Field label="Σημείωση"><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="π.χ. πληρώνει πάντα με επιταγή" className={inputClass} /></Field>
      </div>
    </FinanceModal>
  );
}

/** Είσπραξη for one order (or on account for a customer), split Τ/Χ in one step. */
export function ReceiptModal({ income, balance, legalDocuments = [], onClose }: {
  income?: OrderIncome;
  balance?: CustomerBalance;
  legalDocuments?: LegalDocument[];
  onClose: () => void;
}) {
  const { showToast } = useUI();
  const open = income
    ? { T: Math.max(0, income.remaining.T), X: Math.max(0, income.remaining.X) }
    : { T: Math.max(0, balance?.balance.T || 0), X: Math.max(0, balance?.balance.X || 0) };
  const delivered = income ? { T: Math.max(0, income.outstanding.T), X: Math.max(0, income.outstanding.X) } : open;
  const [tInput, setTInput] = useState(amountToInput(delivered.T));
  const [xInput, setXInput] = useState(amountToInput(delivered.X));
  const [date, setDate] = useState(toIsoDate(new Date()));
  const [method, setMethod] = useState<FinancePaymentMethod>('cash');
  const [legalDocumentId, setLegalDocumentId] = useState('');
  const [notes, setNotes] = useState('');
  const orderDocuments = useMemo(
    () => legalDocuments.filter((document) => income && document.order_id === income.order.id && document.document_kind !== 'delivery_note'),
    [legalDocuments, income],
  );
  const customerId = income?.customerId || balance?.customerId || null;

  const save = useFinanceMutation(async () => {
    const base = { customer_id: customerId && !customerId.startsWith('name:') ? customerId : null, order_id: income?.order.id || null, received_at: date, method, notes: notes || null };
    const t = roundMoney(parseAmount(tInput));
    const x = roundMoney(parseAmount(xInput));
    if (t > 0) await financeRepository.saveReceipt({ ...base, amount: t, billing: 'T', legal_document_id: legalDocumentId || null });
    if (x > 0) await financeRepository.saveReceipt({ ...base, amount: x, billing: 'X' });
  });

  const total = parseAmount(tInput) + parseAmount(xInput);
  const submit = async () => {
    if (total <= 0) { showToast('Συμπληρώστε ποσό.', 'error'); return; }
    try {
      await save.mutateAsync(undefined);
      showToast(`Είσπραξη ${formatEuro(total)} καταχωρίστηκε.`, 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const quick = (t: number, x: number) => { setTInput(amountToInput(t)); setXInput(amountToInput(x)); };

  return (
    <FinanceModal
      icon={HandCoins}
      eyebrow={income ? `Είσπραξη · ${income.order.id}` : 'Είσπραξη έναντι'}
      title={income?.customerName || balance?.customerName || 'Πελάτης'}
      onClose={onClose}
      busy={save.isPending}
      footer={<SaveButton busy={save.isPending} onClick={submit}><Check size={16} /> Είσπραξη {formatEuro(total)}</SaveButton>}
    >
      <div className="space-y-4">
        <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2">
          <Field label="Τ · με παραστατικό" hint={<>Υπόλοιπο <span className="font-semibold tabular-nums text-slate-900">{formatEuro(open.T)}</span></>}><AmountInput value={tInput} onChange={setTInput} large /></Field>
          <Field label="Χ · χωρίς παραστατικό" hint={<>Υπόλοιπο <span className="font-semibold tabular-nums text-slate-900">{formatEuro(open.X)}</span></>}><AmountInput value={xInput} onChange={setXInput} large /></Field>
        </div>
        <div role="group" aria-label="Συμπλήρωση ποσού" className="flex flex-wrap gap-1.5">
          <Button size="sm" onClick={() => quick(open.T, open.X)}>Όλο το υπόλοιπο</Button>
          {income && (delivered.T !== open.T || delivered.X !== open.X) && (
            <Button size="sm" onClick={() => quick(delivered.T, delivered.X)}>Μόνο παραδομένα</Button>
          )}
          <Button size="sm" onClick={() => quick(open.T, 0)}>Μόνο Τ</Button>
          <Button size="sm" onClick={() => quick(0, open.X)}>Μόνο Χ</Button>
        </div>
        <div className="grid gap-x-4 gap-y-3 border-t border-slate-100 pt-4 sm:grid-cols-2">
          <GroupField label="Τρόπος πληρωμής"><PaymentMethodPicker value={method} onChange={setMethod} /></GroupField>
          <Field label="Ημερομηνία"><input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={inputClass} /></Field>
        </div>
        {orderDocuments.length > 0 && parseAmount(tInput) > 0 && (
          <Field label="Παραστατικό Τ">
            <select value={legalDocumentId} onChange={(event) => setLegalDocumentId(event.target.value)} className={inputClass}>
              <option value="">— Χωρίς σύνδεση —</option>
              {orderDocuments.map((document) => (
                <option key={document.id} value={document.id}>{document.series}{document.aa ? ` ${document.aa}` : ''} · {formatEuro(Number(document.totals?.gross || 0))}</option>
              ))}
            </select>
          </Field>
        )}
        <Field label="Σημείωση"><input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} /></Field>
      </div>
    </FinanceModal>
  );
}
