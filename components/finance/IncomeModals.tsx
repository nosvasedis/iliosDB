import React, { useState } from 'react';
import { Check, Percent, RotateCcw } from 'lucide-react';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { formatEuro, normalizeSplit, splitExpected } from '../../features/finance/financeMath';
import type { OrderIncome } from '../../features/finance/incomeLedger';
import type { FinanceBillingMode, FinanceCustomerTerms, FinanceOrderBilling } from '../../features/finance/types';
import { Button } from '../ui/kit';
import { AmountInput, amountToInput, BILLING_TONE, Field, FinanceModal, GroupField, inputClass, parseAmount, SaveButton, SplitBar } from './financeUi';

/** Mode buttons + Τ% slider, shared by order and customer terms. */
export function SplitEditor({ mode, tPercent, onChange }: { mode: FinanceBillingMode; tPercent: number; onChange: (mode: FinanceBillingMode, tPercent: number) => void }) {
  return (
    <div className="space-y-3">
      <div role="group" aria-label="Κατανομή Χ/Τ" className="grid grid-cols-3 gap-2">
        {([['T', 'Όλο με τιμολόγιο', 'Τ'], ['split', 'Και τα δύο', 'Τ + Χ'], ['X', 'Όλο μετρητά', 'Χ']] as Array<[FinanceBillingMode, string, string]>).map(([key, label, hint]) => (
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

export function OrderBillingModal({ income, billing, onClose }: {
  income: OrderIncome;
  /** What was agreed before; without it a save would wipe the agreed total, the date and the note. */
  billing?: FinanceOrderBilling;
  onClose: () => void;
}) {
  const { showToast } = useUI();
  const [mode, setMode] = useState<FinanceBillingMode>(income.split.mode);
  const [tPercent, setTPercent] = useState(income.split.tPercent);
  const [agreed, setAgreed] = useState(amountToInput(billing?.agreed_total));
  const [dueDate, setDueDate] = useState(billing?.due_date || '');
  const [notes, setNotes] = useState(billing?.notes || '');
  const preview = splitExpected(income.net, income.vatRate, normalizeSplit(mode, tPercent), agreed ? parseAmount(agreed) : null);

  const save = useFinanceMutation((billing: FinanceOrderBilling) => financeRepository.saveOrderBilling(billing));
  const reset = useFinanceMutation(() => financeRepository.deleteOrderBilling(income.order.id));

  const submit = async () => {
    try {
      await save.mutateAsync({ order_id: income.order.id, mode, t_percent: tPercent, agreed_total: agreed ? parseAmount(agreed) : null, due_date: dueDate || null, notes: notes || null });
      showToast('Αποθηκεύτηκε για αυτή την παραγγελία.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <FinanceModal
      icon={Percent}
      eyebrow={`Πώς πληρώνεται η παραγγελία ${income.order.id}`}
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
          <p className="mt-2 text-xs text-slate-500">Αξία χωρίς ΦΠΑ {formatEuro(income.net)}. Στο Τ μπαίνει ΦΠΑ {Math.round(income.vatRate * 100)}%.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Συμφωνήσαμε άλλο ποσό (προαιρετικό)" hint="Για παράδειγμα, ένα στρογγυλό.">
            <AmountInput value={agreed} onChange={setAgreed} placeholder={amountToInput(income.expected.T + income.expected.X)} />
          </Field>
          <Field label="Θα πληρώσει έως"><input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} className={inputClass} /></Field>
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
      showToast('Αποθηκεύτηκε για τον πελάτη.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <FinanceModal icon={Percent} eyebrow="Πώς πληρώνει συνήθως" title={customerName} onClose={onClose} busy={save.isPending}
      footer={<SaveButton busy={save.isPending} onClick={submit}><Check size={16} /> Αποθήκευση</SaveButton>}>
      <div className="space-y-4">
        <SplitEditor mode={mode} tPercent={tPercent} onChange={(nextMode, nextPercent) => { setMode(nextMode); setTPercent(nextPercent); }} />
        <p className="text-xs text-slate-500">Ισχύει για κάθε παραγγελία και προσφορά του, εκτός αν ορίσετε κάτι άλλο στην ίδια την παραγγελία.</p>
        <Field label="Σημείωση"><input value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="π.χ. πληρώνει πάντα με επιταγή" className={inputClass} /></Field>
      </div>
    </FinanceModal>
  );
}
