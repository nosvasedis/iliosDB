import React, { useMemo, useState } from 'react';
import { ChevronRight, HandCoins, UserRound } from 'lucide-react';
import type { Customer, LegalDocument } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { searchText } from '../../features/finance/expenseSuggestions';
import { formatEuro, PAYMENT_METHOD_LABELS, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import type { CustomerBalance, MoneyPair, OrderIncome } from '../../features/finance/incomeLedger';
import { allocateReceipt, oldestFirst, splitReceipt, type ReceiptPart } from '../../features/finance/receiptAllocation';
import type { FinancePaymentMethod, FinanceReceipt } from '../../features/finance/types';
import { Button, SearchField } from '../ui/kit';
import { AmountInput, amountToInput, BillingPair, Field, formatDay, GroupField, inputClass, parseAmount, PaymentMethodPicker } from './financeUi';
import { DatePick, Fold, PAST_DAYS, Recap, StepWindow, useRowIds, whenPhrase, type Step } from './steps';

interface Payer { id: string; name: string; orders: OrderIncome[]; balance: MoneyPair }
/** `auto`: the oldest delivered orders first · `account`: no order at all · otherwise an order id. */
type Destination = string;

const positive = (value: MoneyPair): MoneyPair => ({ T: Math.max(0, value.T), X: Math.max(0, value.X) });
const sum = (value: MoneyPair) => roundMoney(value.T + value.X);

const payerOf = (balance: CustomerBalance): Payer => ({ id: balance.customerId, name: balance.customerName, orders: balance.orders, balance: balance.balance });

/** «Πλήρωσε πελάτης»: who, how much, how. Opened from an order or a customer, it starts at «how much». */
export default function ReceiptFlow({ income, balance, customerBalances = [], customers = [], legalDocuments = [], onClose }: {
  income?: OrderIncome;
  balance?: CustomerBalance;
  customerBalances?: CustomerBalance[];
  customers?: Customer[];
  legalDocuments?: LegalDocument[];
  onClose: () => void;
}) {
  const { showToast } = useUI();
  const today = toIsoDate(new Date());
  const rowId = useRowIds();
  const known = Boolean(income || balance);
  const [payer, setPayer] = useState<Payer | null>(() => (income
    ? { id: income.customerId || `name:${income.customerName}`, name: income.customerName, orders: [income], balance: income.outstanding }
    : balance ? payerOf(balance) : null));
  const [destination, setDestination] = useState<Destination>(income ? income.order.id : 'auto');
  const [step, setStep] = useState(known ? 'amount' : 'who');
  const [search, setSearch] = useState('');

  const order = payer?.orders.find((row) => row.order.id === destination);
  const hasAccount = Boolean(payer && !payer.id.startsWith('name:'));
  /** Everything still to come from this order, or what the customer's deliveries leave open. */
  const open = positive(order ? order.remaining : payer?.balance || { T: 0, X: 0 });
  const delivered = positive(order ? order.outstanding : payer?.balance || { T: 0, X: 0 });
  const preferT = (order || payer?.orders[0])?.split.tPercent !== 0;

  const startWith = (value: MoneyPair) => ({ total: amountToInput(sum(value)), T: amountToInput(value.T), X: amountToInput(value.X) });
  const [amount, setAmount] = useState(() => startWith(known ? (sum(delivered) > 0 ? delivered : { T: 0, X: 0 }) : { T: 0, X: 0 }));
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState<FinancePaymentMethod>('cash');
  const [legalDocumentId, setLegalDocumentId] = useState('');
  const [notes, setNotes] = useState('');

  const paid: MoneyPair = { T: roundMoney(parseAmount(amount.T)), X: roundMoney(parseAmount(amount.X)) };
  const total = sum(paid);
  const typeTotal = (value: string) => {
    const split = splitReceipt(open, parseAmount(value), preferT);
    setAmount({ total: value, T: amountToInput(split.T), X: amountToInput(split.X) });
  };
  const typePart = (key: 'T' | 'X', value: string) => setAmount((previous) => {
    const next = { ...previous, [key]: value };
    return { ...next, total: amountToInput(roundMoney(parseAmount(next.T) + parseAmount(next.X))) };
  });
  const choosePayer = (next: Payer) => {
    setPayer(next);
    setDestination('auto');
    setAmount(startWith(positive(next.balance)));
    setLegalDocumentId('');
    setStep('amount');
  };
  const chooseDestination = (value: Destination) => {
    const next = payer?.orders.find((row) => row.order.id === value);
    setDestination(value);
    setLegalDocumentId('');
    setAmount(startWith(positive(next ? next.outstanding : payer!.balance)));
  };

  const parts: ReceiptPart[] = useMemo(() => {
    if (!payer || total <= 0) return [];
    if (order) return [{ orderId: order.order.id, ...paid }];
    if (destination === 'account') return [{ orderId: null, ...paid }];
    return allocateReceipt(payer.orders, paid, hasAccount);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payer, destination, paid.T, paid.X, hasAccount]);

  const orderDocuments = order ? legalDocuments.filter((document) => document.order_id === order.order.id && document.document_kind !== 'delivery_note') : [];

  const save = useFinanceMutation(async () => {
    const rows: FinanceReceipt[] = [];
    for (const part of parts) {
      for (const billing of ['T', 'X'] as const) {
        if (part[billing] <= 0) continue;
        rows.push({
          id: rowId(String(rows.length)),
          customer_id: hasAccount ? payer!.id : null,
          order_id: part.orderId,
          received_at: date,
          method,
          notes: notes.trim() || null,
          amount: part[billing],
          billing,
          legal_document_id: billing === 'T' ? legalDocumentId || null : null,
        });
      }
    }
    await financeRepository.saveReceiptBatch(rows, total);
  });
  const { dirty } = useRestartDraft('Είσπραξη', { payer: payer?.id, destination, amount, date, method, notes }, { busy: save.isPending });

  const submit = async () => {
    if (parts.length === 0) { showToast('Γράψτε το ποσό.', 'error'); return; }
    try {
      await save.mutateAsync(undefined);
      showToast(`Γράψαμε είσπραξη ${formatEuro(total)} από: ${payer!.name}.`, 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const steps: Step[] = [
    ...(known ? [] : [{ id: 'who', label: 'Ποιος', question: 'Ποιος πλήρωσε;', answer: payer?.name, missing: payer ? null : 'Διαλέξτε πελάτη.' }]),
    { id: 'amount', label: 'Πόσα', question: 'Πόσα έδωσε;', answer: formatEuro(total), missing: total > 0 ? null : 'Γράψτε το ποσό.' },
    { id: 'how', label: 'Πώς', question: 'Πώς και πότε πλήρωσε;' },
  ];

  const term = searchText(search);
  const payers = useMemo(() => {
    const withOrders = customerBalances.map(payerOf);
    const seen = new Set(withOrders.map((row) => row.id));
    const others = customers.filter((customer) => !seen.has(customer.id)).map((customer) => ({ id: customer.id, name: customer.full_name, orders: [], balance: { T: 0, X: 0 } }));
    return [...withOrders, ...others]
      .filter((row) => (term ? searchText(row.name).includes(term) || row.orders.some((entry) => searchText(entry.order.id).includes(term)) : sum(row.balance) > 0.01))
      .slice(0, 40);
  }, [customerBalances, customers, term]);

  const openOrders = payer ? oldestFirst(payer.orders.filter((row) => sum(positive(row.remaining)) > 0.01)) : [];
  const showParts = (open.T > 0.004 && open.X > 0.004) || (paid.T > 0 && paid.X > 0);

  return (
    <StepWindow
      icon={HandCoins}
      title={payer ? payer.name : 'Νέα είσπραξη'}
      steps={steps}
      current={step}
      onStep={setStep}
      onClose={onClose}
      onSave={submit}
      saveLabel={`Αποθήκευση ${formatEuro(total)}`}
      busy={save.isPending}
      dirty={dirty}
    >
      {step === 'who' ? (
        <div className="space-y-3">
          <SearchField size="lg" autoFocus value={search} onChange={setSearch} label="Αναζήτηση πελάτη" placeholder="Όνομα πελάτη ή παραγγελία…"
            onKeyDown={(event) => { if (event.key === 'Enter' && term) { event.preventDefault(); if (payers.length > 0) choosePayer(payers[0]); } }} />
          {payers.length === 0 ? <p className="py-6 text-center text-sm text-slate-500">{term ? `Δεν βρέθηκε πελάτης με «${search.trim()}».` : 'Γράψτε το όνομα του πελάτη.'}</p> : (
            <ul className="divide-y divide-slate-100">
              {payers.map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => choosePayer(row)} className="flex min-h-14 w-full items-center gap-3 rounded-xl px-2 py-2 text-left transition-colors hover:bg-slate-50">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-600"><UserRound size={17} aria-hidden /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{row.name}</span>
                      <span className="block text-xs text-slate-500">{row.orders.length > 0 ? formatCount(row.orders.length, 'παραγγελία', 'παραγγελίες') : 'Χωρίς παραγγελίες'}</span>
                    </span>
                    {sum(row.balance) > 0.01 ? <span className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(sum(row.balance), 0)}</span> : null}
                    <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}

      {step === 'amount' && payer ? (
        <div className="space-y-5">
          <div className="space-y-3">
            <AmountInput value={amount.total} onChange={typeTotal} label="Ποσό που έδωσε" autoFocus hero />
            <div role="group" aria-label="Συμπλήρωση ποσού" className="flex flex-wrap justify-center gap-1.5">
              {sum(open) > 0.004 ? <Button size="sm" onClick={() => setAmount(startWith(open))}>Όλο το υπόλοιπο, {formatEuro(sum(open))}</Button> : null}
              {order && sum(delivered) > 0.004 && Math.abs(sum(delivered) - sum(open)) > 0.01 ? <Button size="sm" onClick={() => setAmount(startWith(delivered))}>Μόνο όσα παρέλαβε, {formatEuro(sum(delivered))}</Button> : null}
              {sum(open) > 0.004 ? <Button size="sm" onClick={() => typeTotal(amountToInput(sum(open) / 2))}>Τα μισά</Button> : null}
            </div>
          </div>
          <Fold title="Πόσα με παραστατικό και πόσα χωρίς" hint={showParts ? undefined : paid.T >= paid.X ? 'όλα με παραστατικό' : 'όλα χωρίς'} open={showParts}>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Τ · με παραστατικό" hint={`Υπόλοιπο ${formatEuro(open.T)}`}><AmountInput value={amount.T} onChange={(value) => typePart('T', value)} large /></Field>
              <Field label="Χ · χωρίς" hint={`Υπόλοιπο ${formatEuro(open.X)}`}><AmountInput value={amount.X} onChange={(value) => typePart('X', value)} large /></Field>
            </div>
          </Fold>
          {!income && (openOrders.length > 0 || hasAccount) ? (
            <Field label="Για ποια παραγγελία" hint={destination === 'auto' ? 'Μοιράζουμε το ποσό μόνοι μας, ξεκινώντας από την παλιότερη.' : undefined}>
              <select value={destination} onChange={(event) => chooseDestination(event.target.value)} className={inputClass}>
                <option value="auto">Για τις παλιότερες πρώτα</option>
                {openOrders.map((row) => <option key={row.order.id} value={row.order.id}>{row.order.id} · {formatDay(row.order.created_at)} · {formatEuro(sum(positive(row.remaining)))}</option>)}
                {hasAccount ? <option value="account">Έναντι, χωρίς παραγγελία</option> : null}
              </select>
            </Field>
          ) : null}
        </div>
      ) : null}

      {step === 'how' && payer ? (
        <div className="space-y-5">
          <GroupField label="Πώς πλήρωσε"><PaymentMethodPicker value={method} onChange={setMethod} /></GroupField>
          <GroupField label="Πότε"><DatePick label="Πότε" value={date} onChange={setDate} today={today} choices={PAST_DAYS} /></GroupField>
          {orderDocuments.length > 0 && paid.T > 0 ? (
            <Field label="Για ποιο παραστατικό (προαιρετικό)">
              <select value={legalDocumentId} onChange={(event) => setLegalDocumentId(event.target.value)} className={inputClass}>
                <option value="">Κανένα συγκεκριμένο</option>
                {orderDocuments.map((document) => <option key={document.id} value={document.id}>{document.series}{document.aa ? ` ${document.aa}` : ''} · {formatEuro(Number(document.totals?.gross || 0))}</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="Σημείωση (προαιρετική)"><input value={notes} onChange={(event) => setNotes(event.target.value)} className={inputClass} /></Field>
          <Recap>
            Πήραμε <b>{formatEuro(total)}</b> από <b>{payer.name}</b>, {whenPhrase(date, today)} ({PAYMENT_METHOD_LABELS[method].toLocaleLowerCase('el')}).{' '}
            {paid.T > 0 && paid.X > 0 ? <BillingPair t={paid.T} x={paid.X} /> : paid.T > 0 ? 'Με παραστατικό.' : 'Χωρίς παραστατικό.'}
            {parts.length > 0 ? (
              <span className="mt-1 block text-xs">
                {parts.slice(0, 6).map((part) => `${part.orderId ? `Παραγγελία ${part.orderId}` : 'Έναντι'}: ${formatEuro(sum(part))}`).join(' · ')}{parts.length > 6 ? ` · και άλλες ${parts.length - 6}` : ''}
              </span>
            ) : null}
          </Recap>
        </div>
      ) : null}
    </StepWindow>
  );
}
