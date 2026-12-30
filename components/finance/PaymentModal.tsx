import React, { useMemo, useState } from 'react';
import { ChevronRight, Copy, Receipt, Store, Wallet } from 'lucide-react';
import type { Supplier } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import type { OpenExpense, PartyBalance } from '../../features/finance/expenseLedger';
import { searchText } from '../../features/finance/expenseSuggestions';
import { formatEuro, PAYMENT_METHOD_LABELS, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import { billsToPayFirst } from '../../features/finance/nextSteps';
import type { FinanceBilling, FinanceExpensePayment, FinancePaymentMethod } from '../../features/finance/types';
import { Button, SearchField } from '../ui/kit';
import { AmountInput, amountToInput, BillingBadge, BillingToggle, Field, formatDay, GroupField, inputClass, parseAmount, PaymentMethodPicker } from './financeUi';
import { DatePick, PAST_DAYS, Recap, StepWindow, useRowIds, whenPhrase, type Step } from './steps';

/** Whom we pay: a partner, or one bill that belongs to nobody in particular. */
export interface PaymentTarget {
  partyId: string | null;
  name: string;
  party?: Supplier;
  open: OpenExpense[];
}

export const partyTarget = (balance: PartyBalance, party = balance.party): PaymentTarget => ({ partyId: balance.partyId, name: party?.name || 'Συνεργάτης', party, open: balance.open });
export const billTarget = (row: OpenExpense, party?: Supplier): PaymentTarget => ({ partyId: row.expense.party_id || null, name: row.expense.description || party?.name || 'Απλήρωτο έξοδο', party, open: [row] });

const total = (rows: readonly OpenExpense[]) => roundMoney(rows.reduce((sum, row) => sum + row.open, 0));

/**
 * «Πληρώσαμε»: whom, which bills, how. The chosen bills are settled one by one, oldest first;
 * whatever is left over stays with the partner as a payment on account.
 */
export default function PaymentModal({ balance, party, target: given, choices = [], onClose }: {
  balance?: PartyBalance;
  party?: Supplier;
  target?: PaymentTarget;
  /** Offered when nobody has been chosen yet. */
  choices?: PaymentTarget[];
  onClose: () => void;
}) {
  const { showToast } = useUI();
  const today = toIsoDate(new Date());
  const rowId = useRowIds();
  const start = given || (balance ? partyTarget(balance, party || balance.party) : null);
  const [target, setTarget] = useState<PaymentTarget | null>(start);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(billsToPayFirst(start?.open || [], today).map((row) => row.expense.id)));
  const [amountInput, setAmountInput] = useState(() => amountToInput(total(billsToPayFirst(start?.open || [], today))));
  const [step, setStep] = useState(start ? 'bills' : 'who');
  const [search, setSearch] = useState('');
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<FinancePaymentMethod>('bank');
  const billingOf = (value: PaymentTarget | null): FinanceBilling => value?.party?.default_billing || value?.open[0]?.expense.billing || 'T';
  const [billing, setBilling] = useState<FinanceBilling>(() => billingOf(start));
  const [notes, setNotes] = useState('');

  const chosen = useMemo(() => (target?.open || []).filter((row) => selected.has(row.expense.id)), [target, selected]);
  const chosenTotal = total(chosen);
  const amount = roundMoney(parseAmount(amountInput));
  const onAccount = Math.max(0, roundMoney(amount - chosenTotal));

  const chooseTarget = (next: PaymentTarget) => {
    setTarget(next);
    const first = billsToPayFirst(next.open, today);
    setSelected(new Set(first.map((row) => row.expense.id)));
    setAmountInput(amountToInput(total(first)));
    setBilling(billingOf(next));
    setStep('bills');
  };
  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id); else next.add(id);
    setSelected(next);
    setAmountInput(amountToInput(total((target?.open || []).filter((row) => next.has(row.expense.id)))));
  };

  const pay = useFinanceMutation(async () => {
    const rows: FinanceExpensePayment[] = [];
    let remaining = amount;
    for (const row of chosen) {
      if (remaining <= 0.004) break;
      const part = roundMoney(Math.min(row.open, remaining));
      rows.push({ id: rowId(String(rows.length)), expense_id: row.expense.id, party_id: target!.partyId, amount: part, paid_at: date, method, billing: row.expense.billing, notes: notes.trim() || null });
      remaining = roundMoney(remaining - part);
    }
    if (remaining > 0.004) {
      rows.push({ id: rowId(String(rows.length)), expense_id: null, party_id: target!.partyId, amount: remaining, paid_at: date, method, billing, notes: notes.trim() || 'Πληρωμή έναντι' });
    }
    await financeRepository.savePaymentBatch(rows, amount);
  });
  const { dirty } = useRestartDraft('Πληρωμή', { target: target?.name, selected: [...selected], amountInput, date, method, notes }, { busy: pay.isPending });

  const submit = async () => {
    try {
      await pay.mutateAsync(undefined);
      showToast(`Γράψαμε πληρωμή ${formatEuro(amount)}: ${target!.name}.`, 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const missing = amount <= 0 ? 'Γράψτε το ποσό.'
    : onAccount > 0.004 && !target?.partyId ? 'Το ποσό είναι μεγαλύτερο από τον λογαριασμό.'
      : null;
  const steps: Step[] = [
    ...(start ? [] : [{ id: 'who', label: 'Ποιον', question: 'Ποιον πληρώσατε;', answer: target?.name, missing: target ? null : 'Διαλέξτε ποιον πληρώσατε.' }]),
    { id: 'bills', label: 'Πόσα', question: target && target.open.length > 1 ? 'Ποιους λογαριασμούς πληρώσατε;' : 'Πόσα δώσατε;', answer: formatEuro(amount), missing },
    { id: 'how', label: 'Πώς', question: 'Πώς και πότε πληρώσατε;' },
  ];

  const term = searchText(search);
  const visible = choices.filter((row) => (term ? searchText(row.name).includes(term) : row.open.length > 0)).slice(0, 40);
  const iban = target?.party?.iban;

  return (
    <StepWindow
      icon={Wallet}
      title={target ? target.name : 'Νέα πληρωμή'}
      steps={steps}
      current={step}
      onStep={setStep}
      onClose={onClose}
      onSave={submit}
      saveLabel={`Αποθήκευση ${formatEuro(amount)}`}
      busy={pay.isPending}
      dirty={dirty}
    >
      {step === 'who' ? (
        <div className="space-y-3">
          <SearchField size="lg" autoFocus value={search} onChange={setSearch} label="Αναζήτηση συνεργάτη" placeholder="Όνομα συνεργάτη ή λογαριασμός…"
            onKeyDown={(event) => { if (event.key === 'Enter' && term) { event.preventDefault(); if (visible.length > 0) chooseTarget(visible[0]); } }} />
          {visible.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">{term ? `Δεν βρέθηκε «${search.trim()}».` : 'Δεν υπάρχει κάτι απλήρωτο. Για προκαταβολή, γράψτε το όνομα του συνεργάτη.'}</p> : (
            <ul className="divide-y divide-slate-100">
              {visible.map((row) => {
                const Icon = row.partyId ? Store : Receipt;
                const late = row.open.some((item) => item.dueDate < today);
                return (
                  <li key={row.partyId || row.open[0]?.expense.id}>
                    <button type="button" onClick={() => chooseTarget(row)} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-slate-50">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><Icon size={17} aria-hidden /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{row.name}</span>
                        <span className={`block text-xs ${late ? 'text-amber-700' : 'text-slate-500'}`}>{row.open.length === 0 ? 'Δεν χρωστάμε κάτι' : `${formatCount(row.open.length, 'απλήρωτος λογαριασμός', 'απλήρωτοι λογαριασμοί')}${late ? ', έχει λήξει' : ''}`}</span>
                      </span>
                      {row.open.length > 0 ? <span className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(total(row.open))}</span> : null}
                      <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}

      {step === 'bills' && target ? (
        <div className="space-y-5">
          {target.open.length > 1 ? (
            <div role="group" aria-label="Απλήρωτοι λογαριασμοί" className="max-h-72 overflow-y-auto rounded-2xl border border-slate-200 custom-scrollbar">
              {target.open.map((row) => (
                <label key={row.expense.id} className={`flex min-h-14 cursor-pointer items-center gap-3 border-b border-slate-100 px-4 py-2.5 transition-colors last:border-b-0 ${selected.has(row.expense.id) ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                  <input type="checkbox" checked={selected.has(row.expense.id)} onChange={() => toggle(row.expense.id)} className="h-5 w-5 shrink-0 accent-laurel-600" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{row.expense.description || row.expense.doc_ref || 'Έξοδο'}</span>
                    <span className={`text-xs ${row.dueDate < today ? 'text-amber-700' : 'text-slate-500'}`}>{row.dueDate < today ? 'έληξε' : 'λήγει'} {formatDay(row.dueDate)}</span>
                  </span>
                  <BillingBadge billing={row.expense.billing} compact />
                  <span className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(row.open)}</span>
                </label>
              ))}
            </div>
          ) : target.open.length === 1 ? (
            <p className="text-sm text-slate-600">{target.open[0].expense.description || 'Ένας λογαριασμός'}, {target.open[0].dueDate < today ? 'έληξε' : 'λήγει'} {formatDay(target.open[0].dueDate)}. Μένουν <b className="font-semibold text-slate-900">{formatEuro(target.open[0].open)}</b>.</p>
          ) : (
            <p className="text-sm text-slate-600">Δεν χρωστάμε κάτι εδώ. Ό,τι δώσετε μένει ως προκαταβολή.</p>
          )}
          <AmountInput value={amountInput} onChange={setAmountInput} label="Ποσό που δώσατε" autoFocus={target.open.length <= 1} hero />
          <div className="flex flex-wrap justify-center gap-1.5">
            {chosenTotal > 0 && Math.abs(amount - chosenTotal) > 0.004 ? <Button size="sm" onClick={() => setAmountInput(amountToInput(chosenTotal))}>Όλο, {formatEuro(chosenTotal)}</Button> : null}
          </div>
          {amount > 0 && amount < chosenTotal - 0.004 ? <p className="text-center text-sm text-slate-500">Θα μένουν {formatEuro(chosenTotal - amount)}{chosen.length > 1 ? '. Καλύπτουμε πρώτα τους παλιότερους' : ''}.</p> : null}
          {onAccount > 0.004 && target.partyId ? (
            <div className="space-y-2">
              <p className="text-center text-sm text-slate-500">Τα {formatEuro(onAccount)} μένουν ως προκαταβολή.</p>
              <GroupField label="Η προκαταβολή είναι"><BillingToggle value={billing} onChange={setBilling} /></GroupField>
            </div>
          ) : null}
        </div>
      ) : null}

      {step === 'how' && target ? (
        <div className="space-y-5">
          <GroupField label="Πώς πληρώσατε"><PaymentMethodPicker value={method} onChange={setMethod} /></GroupField>
          {method === 'bank' && iban ? (
            <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
              <span className="font-mono text-slate-900">{iban}</span>
              <Button size="sm" icon={Copy} onClick={() => navigator.clipboard.writeText(iban).then(() => showToast('Το IBAN αντιγράφηκε.', 'success'), () => showToast('Δεν αντιγράφηκε. Επιλέξτε το με το χέρι.', 'error'))}>Αντιγραφή IBAN</Button>
            </div>
          ) : null}
          <GroupField label="Πότε"><DatePick label="Πότε" value={date} onChange={setDate} today={today} choices={PAST_DAYS} /></GroupField>
          <Field label="Σημείωση (προαιρετική)"><input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} /></Field>
          <Recap>Πληρώσαμε <b>{formatEuro(amount)}</b>: <b>{target.name}</b>, {whenPhrase(date, today)} ({PAYMENT_METHOD_LABELS[method].toLocaleLowerCase('el')}).{chosen.length > 1 ? ` Αφορά ${formatCount(chosen.length, 'λογαριασμό', 'λογαριασμούς')}.` : ''}</Recap>
        </div>
      ) : null}
    </StepWindow>
  );
}
