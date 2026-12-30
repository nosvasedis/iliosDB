import React, { useState } from 'react';
import { Camera, CircleDashed, Clock, Eye, FileCheck, Paperclip, Plus, Trash2, Wallet, Banknote } from 'lucide-react';
import { formatEuro, PAYMENT_METHOD_LABELS } from '../../features/finance/financeMath';
import type { FinanceBilling, FinanceExpenseLine } from '../../features/finance/types';
import { Button, FilterChip, IconButton } from '../ui/kit';
import AttachmentViewer from './AttachmentViewer';
import { AmountInput, amountToInput, Field, formatDay, GroupField, inputClass, parseAmount, PaymentMethodPicker, secondaryButton } from './financeUi';
import { ChoiceCards, DatePick, DUE_DAYS, PAST_DAYS } from './steps';
import type { ExpenseDraft, PaidAnswer } from './useExpenseDraft';

const VAT_OPTIONS = [0.24, 0.13, 0.06, 0];

/** Quantity and price as the user types them: «12,» must stay «12,» until the next digit. */
function NumberCell({ value, onChange, placeholder, label }: { value: number; onChange: (value: number) => void; placeholder: string; label: string }) {
  const [text, setText] = useState(value ? String(value).replace('.', ',') : '');
  return (
    <input
      inputMode="decimal"
      aria-label={label}
      value={text}
      placeholder={placeholder}
      onChange={(event) => { const next = event.target.value.replace(/[^\d,.]/g, ''); setText(next); onChange(parseAmount(next)); }}
      className={`${inputClass} text-right tabular-nums`}
    />
  );
}

export function ExpenseLines({ draft }: { draft: ExpenseDraft }) {
  const { lines, setLines, linesTotal, linkKind, settings } = draft;
  const [keys, setKeys] = useState(() => lines.map(() => crypto.randomUUID()));
  const update = (index: number, patch: Partial<FinanceExpenseLine>) =>
    setLines((previous) => previous.map((line, position) => (position === index ? { ...line, ...patch } : line)));
  const silver = settings?.silver_price_gram;
  const gap = linkKind === 'metal' && silver && lines[0]?.unit_price ? (lines[0].unit_price - silver) / silver : 0;
  return (
    <div className="space-y-2">
      {lines.map((line, index) => (
        <div key={keys[index] ?? index} className="grid grid-cols-[minmax(0,1fr)_5rem_5.5rem_auto] items-center gap-1.5">
          <input aria-label="Είδος" value={line.label} onChange={(event) => update(index, { label: event.target.value })} placeholder="Είδος" className={inputClass} />
          <NumberCell label={line.unit === 'g' ? 'Γραμμάρια' : 'Ποσότητα'} value={line.qty} onChange={(qty) => update(index, { qty })} placeholder={line.unit === 'g' ? 'γραμ.' : line.unit || 'Πόσα'} />
          <NumberCell label="Τιμή μονάδας" value={line.unit_price} onChange={(unit_price) => update(index, { unit_price })} placeholder={line.unit === 'g' ? '€/γρ.' : '€ το ένα'} />
          <IconButton icon={Trash2} label="Αφαίρεση γραμμής" size="sm" danger onClick={() => { setLines((previous) => previous.filter((_, position) => position !== index)); setKeys((previous) => previous.filter((_, position) => position !== index)); }} />
        </div>
      ))}
      <div className="flex items-center justify-between">
        <Button variant="quiet" size="sm" icon={Plus} onClick={() => { setLines((previous) => [...previous, { label: '', qty: 1, unit_price: 0 }]); setKeys((previous) => [...previous, crypto.randomUUID()]); }}>Κι άλλη γραμμή</Button>
        <span className="text-sm font-medium tabular-nums text-slate-700">Χωρίς ΦΠΑ {formatEuro(linesTotal)}</span>
      </div>
      {linkKind === 'metal' && silver ? (
        <p className="text-xs text-slate-600">
          Το ασήμι στις ρυθμίσεις έχει <b className="font-semibold text-slate-800">{formatEuro(silver)}</b> το γραμμάριο.
          {Math.abs(gap) > 0.03 ? <span className="font-semibold text-amber-700"> Αυτή η τιμή είναι {Math.abs(Math.round(gap * 100))}% πιο {gap > 0 ? 'ακριβή' : 'φθηνή'}.</span> : null}
        </p>
      ) : null}
    </div>
  );
}

export function BillingCards({ value, onChange }: { value: FinanceBilling; onChange: (value: FinanceBilling) => void }) {
  return (
    <ChoiceCards<FinanceBilling>
      label="Παραστατικό"
      value={value}
      onChange={onChange}
      columns="grid-cols-2"
      options={[
        { value: 'T', label: 'Με παραστατικό', hint: 'Τ · τιμολόγιο ή απόδειξη', icon: FileCheck },
        { value: 'X', label: 'Χωρίς', hint: 'Χ · μετρητά', icon: Banknote },
      ]}
    />
  );
}

export function VatRow({ draft }: { draft: ExpenseDraft }) {
  const { billing, vatRate, setVatRate, amounts } = draft;
  if (billing !== 'T') return null;
  return (
    <div role="group" aria-label="ΦΠΑ" className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs font-semibold text-slate-600">ΦΠΑ</span>
      {VAT_OPTIONS.map((rate) => <FilterChip key={rate} active={vatRate === rate} onClick={() => setVatRate(rate)} className="max-md:h-10">{Math.round(rate * 100)}%</FilterChip>)}
      {amounts.gross > 0 ? <span className="ml-auto text-xs tabular-nums text-slate-600">{formatEuro(amounts.net)} + ΦΠΑ {formatEuro(amounts.vat)} = {formatEuro(amounts.gross)}</span> : null}
    </div>
  );
}

export function PhotoField({ draft }: { draft: ExpenseDraft }) {
  const { attachmentKey, uploading, attach } = draft;
  const [viewing, setViewing] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <label className={`${secondaryButton} cursor-pointer focus-within:ring-3 focus-within:ring-laurel-500/30 max-md:min-h-11`}>
        <Camera size={16} aria-hidden /> {uploading ? 'Ανεβαίνει…' : attachmentKey ? 'Άλλη φωτογραφία' : 'Φωτογραφία απόδειξης'}
        <input type="file" accept="image/*" capture="environment" disabled={uploading} className="sr-only" onChange={(event) => { attach(event.target.files?.[0]); event.target.value = ''; }} />
      </label>
      {attachmentKey ? (
        <>
          <span className="flex items-center gap-1 text-xs font-semibold text-emerald-700"><Paperclip size={14} aria-hidden /> Μπήκε</span>
          <IconButton icon={Eye} label="Δείτε τη φωτογραφία" onClick={() => setViewing(true)} />
        </>
      ) : <span className="text-xs text-slate-500">Προαιρετική</span>}
      {viewing && attachmentKey ? <AttachmentViewer attachmentKey={attachmentKey} onClose={() => setViewing(false)} /> : null}
    </div>
  );
}

/** Did the money leave? Paid: how and when. Not yet: until when. */
export function PaidQuestion({ draft }: { draft: ExpenseDraft }) {
  const { paid, changeAnswer, partInput, setPartInput, remaining, method, setMethod, paymentDate, setPaidAt, dueDate, setDueDate, date, today } = draft;
  const base = date > today ? date : today;
  return (
    <div className="space-y-5">
      <ChoiceCards<PaidAnswer>
        label="Πληρώθηκε;"
        value={paid}
        onChange={changeAnswer}
        options={[
          { value: 'all', label: 'Ναι, όλο', hint: formatEuro(remaining), icon: Wallet },
          { value: 'part', label: 'Ένα μέρος', hint: 'Τα υπόλοιπα αργότερα', icon: CircleDashed },
          { value: 'later', label: 'Όχι ακόμη', hint: 'Θα σας το θυμίσουμε', icon: Clock },
        ]}
      />
      {paid === 'part' ? (
        <Field label="Πόσα δώσατε" hint={parseAmount(partInput) > 0 ? `Μένουν ${formatEuro(Math.max(0, remaining - parseAmount(partInput)))}` : undefined}>
          <AmountInput value={partInput} onChange={setPartInput} autoFocus large />
        </Field>
      ) : null}
      {paid === 'all' || paid === 'part' ? (
        <>
          <GroupField label="Πώς πληρώσατε"><PaymentMethodPicker value={method} onChange={setMethod} /></GroupField>
          <GroupField label="Πότε πληρώσατε"><DatePick label="Πότε πληρώσατε" value={paymentDate} onChange={setPaidAt} today={today} choices={PAST_DAYS} /></GroupField>
        </>
      ) : null}
      {paid === 'later' || paid === 'part' ? (
        <GroupField label="Μέχρι πότε πρέπει να πληρωθεί"><DatePick label="Μέχρι πότε" value={dueDate} onChange={setDueDate} today={base} choices={DUE_DAYS} /></GroupField>
      ) : null}
    </div>
  );
}

export function DuplicateNote({ draft }: { draft: ExpenseDraft }) {
  const { duplicate } = draft;
  if (!duplicate) return null;
  return (
    <p role="status" className="rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
      Μήπως το έχετε ήδη γράψει; Υπάρχει «{duplicate.description || duplicate.doc_ref || 'έξοδο'}», {formatEuro(duplicate.amount_gross)}, στις {formatDay(duplicate.expense_date)}.
    </p>
  );
}

/** What it cost the last time, ready to be used again. */
export function LastAmount({ draft }: { draft: ExpenseDraft }) {
  const { last, isExpected, initial, setGrossInput } = draft;
  const amount = isExpected ? initial.amount_gross : last?.amount_gross;
  if (!amount) return null;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2 text-sm text-slate-500">
      {isExpected ? 'Περιμέναμε περίπου' : `Την τελευταία φορά, ${formatDay(last!.expense_date)}`}
      <Button size="sm" onClick={() => setGrossInput(amountToInput(amount))}>{formatEuro(amount)}</Button>
    </div>
  );
}

/** Payments already made for this expense. A mistake is taken back from here. */
export function MadePayments({ draft, onRemove }: { draft: ExpenseDraft; onRemove: (id: string) => void }) {
  const payments = draft.workspace.expensePayments.filter((payment) => payment.expense_id === draft.initial.id);
  if (payments.length === 0) return null;
  return (
    <ul aria-label="Πληρωμές" className="divide-y divide-slate-100 rounded-xl border border-slate-200">
      {payments.map((payment) => (
        <li key={payment.id} className="flex items-center gap-3 py-1.5 pl-3 pr-1.5 text-sm">
          <span className="min-w-0 flex-1 text-slate-600">{formatDay(payment.paid_at)} · {PAYMENT_METHOD_LABELS[payment.method]}</span>
          <span className="font-semibold tabular-nums text-slate-900">{formatEuro(payment.amount)}</span>
          <IconButton icon={Trash2} label="Διαγραφή πληρωμής" size="sm" danger disabled={draft.busy} onClick={() => onRemove(payment.id)} />
        </li>
      ))}
    </ul>
  );
}
