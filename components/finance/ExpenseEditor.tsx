import React, { useMemo, useState } from 'react';
import { CalendarClock, Check, Receipt, Trash2 } from 'lucide-react';
import { categoryBreadcrumb, categoryColor, categoryIconKey } from '../../features/finance/categoryTree';
import { frequentExpenses } from '../../features/finance/expenseSuggestions';
import { formatEuro, PAYMENT_METHOD_LABELS } from '../../features/finance/financeMath';
import type { FinanceExpenseSource, FinancePartyKind } from '../../features/finance/types';
import { useUI } from '../UIProvider';
import { Button, SegmentedControl } from '../ui/kit';
import CategoryPicker from './CategoryPicker';
import { BillingCards, DuplicateNote, ExpenseLines, LastAmount, MadePayments, PaidQuestion, PhotoField, VatRow } from './ExpenseParts';
import { AmountInput, CategoryGlyph, Field, FinanceModal, GroupField, inputClass, SaveButton, useGuardedClose } from './financeUi';
import PartyPicker from './PartyPicker';
import { DatePick, Fold, PAST_DAYS, Recap, StepWindow, whenPhrase, type Step } from './steps';
import { useExpenseDraft, type ExpenseDraft, type ExpenseEditorProps } from './useExpenseDraft';

const SOURCE_LABELS: Record<Exclude<FinanceExpenseSource, 'manual'>, string> = {
  supplier_order: 'από παραγγελία σε προμηθευτή',
  worker_statement: 'από δουλειά συνεργάτη',
  commission: 'από προμήθεια πλασιέ',
  recurring: 'από τακτικό λογαριασμό',
};

const partyKindFor = (draft: ExpenseDraft): FinancePartyKind =>
  draft.linkKind === 'worker' ? 'worker' : draft.linkKind === 'utility' ? 'utility' : 'supplier';

/** A new expense is asked step by step; one that exists opens whole, to be corrected in place. */
export default function ExpenseEditor(props: ExpenseEditorProps) {
  const [round, setRound] = useState(0);
  const { initial } = props;
  if (initial?.id && initial.status !== 'expected') return <ExpenseForm {...props} />;
  return <ExpenseWizard key={round} {...props} initial={round === 0 ? initial : {}} onAgain={() => setRound((value) => value + 1)} />;
}

function AmountModeSwitch({ draft }: { draft: ExpenseDraft }) {
  return (
    <SegmentedControl
      size="sm"
      label="Πώς γράφετε το ποσό"
      value={draft.useLines ? 'lines' : 'total'}
      onChange={(value) => draft.setUseLines(value === 'lines')}
      options={[{ value: 'total', label: 'Μόνο το σύνολο' }, { value: 'lines', label: 'Αναλυτικά' }]}
    />
  );
}

function Details({ draft }: { draft: ExpenseDraft }) {
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Περιγραφή"><input value={draft.description} onChange={(event) => draft.setDescription(event.target.value)} placeholder={draft.category?.name || 'π.χ. Λογαριασμός Σεπτεμβρίου'} className={inputClass} /></Field>
        <Field label="Αριθμός παραστατικού"><input value={draft.docRef} onChange={(event) => draft.setDocRef(event.target.value)} placeholder="π.χ. ΤΔΑ 1542" className={inputClass} /></Field>
      </div>
      <Field label="Σημείωση"><textarea value={draft.notes} onChange={(event) => draft.setNotes(event.target.value)} rows={2} className={inputClass} /></Field>
    </>
  );
}

function ExpenseWizard({ onAgain, ...props }: ExpenseEditorProps & { onAgain: () => void }) {
  const draft = useExpenseDraft(props);
  const { workspace, parties, isExpected, category, amounts, today, paid } = draft;
  const [step, setStep] = useState(draft.categoryId ? 'amount' : 'what');
  const frequent = useMemo(
    () => frequentExpenses(workspace.expenses, today).filter((row) => workspace.categories.some((entry) => entry.id === row.categoryId && !entry.is_archived)),
    [workspace, today],
  );
  const partyName = (id: string | null) => parties.find((party) => party.id === id)?.name;

  const steps: Step[] = [
    { id: 'what', label: 'Τι ήταν', question: draft.party && !draft.categoryId ? `Τι πήρατε από: ${draft.party.name};` : 'Για ποιο πράγμα ήταν;', answer: category?.name, missing: draft.categoryId ? null : 'Διαλέξτε πρώτα τι ήταν.' },
    { id: 'amount', label: 'Πόσο', question: isExpected ? 'Πόσο βγήκε ο λογαριασμός;' : 'Πόσο ήταν;', answer: formatEuro(amounts.gross), missing: amounts.gross > 0 ? null : 'Γράψτε το ποσό.' },
    {
      id: 'paid', label: 'Πληρωμή', question: 'Πληρώθηκε;',
      missing: !paid ? 'Πείτε μας αν πληρώθηκε.' : paid === 'part' && draft.paidAmount <= 0 ? 'Γράψτε πόσα δώσατε.' : paid === 'part' && draft.paidAmount > draft.remaining + 0.004 ? 'Δώσατε περισσότερα από όσα είναι το έξοδο.' : null,
    },
  ];

  return (
    <StepWindow
      icon={Receipt}
      title={isExpected ? draft.description || 'Ήρθε ο λογαριασμός' : 'Νέο έξοδο'}
      steps={steps}
      current={step}
      onStep={setStep}
      onClose={draft.onClose}
      onSave={() => draft.submit()}
      saveLabel="Αποθήκευση"
      busy={draft.busy}
      dirty={draft.dirty}
      extraActions={isExpected ? null : (
        <Button disabled={draft.busy || !!steps[2].missing} onClick={() => draft.submit(onAgain)}>Αποθήκευση και άλλο ένα</Button>
      )}
    >
      {step === 'what' ? (
        <div className="space-y-6">
          {frequent.length > 1 && !draft.partyId ? (
            <GroupField label="Αυτά που γράφετε συχνά">
              <div className="grid gap-2 sm:grid-cols-2">
                {frequent.map((row) => {
                  const entry = workspace.categories.find((item) => item.id === row.categoryId)!;
                  const from = partyName(row.partyId);
                  return (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => { draft.chooseCategory(row.categoryId, { partyId: row.partyId, description: null }); setStep('amount'); }}
                      className="flex min-h-14 min-w-0 items-center gap-3 rounded-2xl bg-slate-100 px-3 py-2 text-left transition-colors hover:bg-laurel-50"
                    >
                      <CategoryGlyph icon={categoryIconKey(row.categoryId, workspace.categories)} color={categoryColor(row.categoryId, workspace.categories)} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{entry.name}</span>
                        {from ? <span className="block truncate text-xs text-slate-500">{from}</span> : null}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatEuro(row.lastAmount, 0)}</span>
                    </button>
                  );
                })}
              </div>
            </GroupField>
          ) : null}
          <GroupField label={frequent.length > 1 && !draft.partyId ? 'Ή κάτι άλλο' : 'Κατηγορία'}>
            <CategoryPicker workspace={workspace} parties={parties} value={draft.categoryId} onChange={(id) => { draft.chooseCategory(id); setStep('amount'); }} />
          </GroupField>
        </div>
      ) : null}

      {step === 'amount' ? (
        <div className="space-y-5">
          <div className="space-y-3">
            {draft.useLines ? <ExpenseLines draft={draft} /> : (
              <>
                <AmountInput value={draft.grossInput} onChange={draft.setGrossInput} label={draft.billing === 'T' ? 'Ποσό μαζί με ΦΠΑ' : 'Ποσό'} autoFocus hero />
                <p className="text-center text-xs text-slate-500">{draft.billing === 'T' ? 'Το τελικό ποσό, μαζί με ΦΠΑ' : 'Το ποσό που δώσατε ή θα δώσετε'}</p>
                <LastAmount draft={draft} />
                {isExpected ? <div className="flex justify-center"><Button variant="quiet" size="sm" icon={CalendarClock} disabled={draft.busy} onClick={draft.postpone}>Δεν ήρθε ακόμη. Θύμισέ μου σε μία εβδομάδα</Button></div> : null}
              </>
            )}
            <div className="flex justify-center"><AmountModeSwitch draft={draft} /></div>
          </div>
          <GroupField label="Σας έδωσαν παραστατικό;"><BillingCards value={draft.billing} onChange={draft.chooseBilling} /></GroupField>
          <VatRow draft={draft} />
          <div className="grid gap-5 md:grid-cols-2">
            <PartyPicker parties={parties} value={draft.partyId} onChange={draft.chooseParty} newKind={partyKindFor(draft)} />
            <GroupField label="Ημερομηνία"><DatePick label="Ημερομηνία" value={draft.date} onChange={draft.setDate} today={today} choices={PAST_DAYS} /></GroupField>
          </div>
          <PhotoField draft={draft} />
          <DuplicateNote draft={draft} />
          <Fold title="Περισσότερα" hint="περιγραφή, αριθμός, σημείωση" open={!!draft.docRef || !!draft.notes}><Details draft={draft} /></Fold>
        </div>
      ) : null}

      {step === 'paid' ? (
        <div className="space-y-5">
          <PaidQuestion draft={draft} />
          <DuplicateNote draft={draft} />
          {paid ? (
            <Recap>
              Γράφουμε <b>{formatEuro(amounts.gross)}</b> για <b>{categoryBreadcrumb(draft.categoryId, workspace.categories)}</b>
              {draft.party ? <> από <b>{draft.party.name}</b></> : null}, {whenPhrase(draft.date, today)}, {draft.billing === 'T' ? 'με παραστατικό' : 'χωρίς παραστατικό'}.{' '}
              {paid === 'later' ? <>Δεν έχει πληρωθεί{draft.dueDate ? <>· λήγει {whenPhrase(draft.dueDate, today)}</> : null}.</>
                : <>Πληρώσατε <b>{formatEuro(draft.paidAmount)}</b> ({PAYMENT_METHOD_LABELS[draft.method].toLocaleLowerCase('el')}), {whenPhrase(draft.paymentDate, today)}.</>}
            </Recap>
          ) : null}
        </div>
      ) : null}
    </StepWindow>
  );
}

function ExpenseForm(props: ExpenseEditorProps) {
  const draft = useExpenseDraft(props);
  const { showToast, confirm } = useUI();
  const { workspace, parties, amounts, initial, category } = draft;
  const [picking, setPicking] = useState(false);
  const [adding, setAdding] = useState(false);
  const close = useGuardedClose(draft.dirty, draft.onClose);
  const source = initial.source_kind && initial.source_kind !== 'manual' ? SOURCE_LABELS[initial.source_kind] : null;

  // The figures of this window were read when it opened, so a removed payment closes it: reopened, it counts again.
  const removePayment = async (id: string) => {
    const ok = await confirm({ title: 'Διαγραφή πληρωμής', message: 'Το ποσό θα φαίνεται ξανά απλήρωτο. Άλλες αλλαγές που γράψατε εδώ δεν θα αποθηκευτούν.', confirmText: 'Διαγραφή', isDestructive: true });
    if (!ok) return;
    try {
      await draft.removePayment.mutateAsync(id);
      showToast('Η πληρωμή διαγράφηκε.', 'success');
      draft.onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  return (
    <FinanceModal
      icon={Receipt}
      title={initial.description || category?.name || 'Έξοδο'}
      eyebrow={source ? `Γράφτηκε αυτόματα, ${source}` : 'Αλλάξτε ό,τι χρειάζεται'}
      onClose={close}
      busy={draft.busy}
      size="lg"
      footer={(
        <>
          <Button variant="danger-quiet" icon={Trash2} className="mr-auto" disabled={draft.busy} onClick={draft.askDelete}>Διαγραφή</Button>
          <span className="mr-2 text-xl font-semibold tabular-nums text-slate-900">{formatEuro(amounts.gross)}</span>
          <SaveButton busy={draft.saving} onClick={() => draft.submit()}><Check size={16} aria-hidden /> Αποθήκευση</SaveButton>
        </>
      )}
    >
      <div className="grid gap-x-8 gap-y-6 md:grid-cols-2">
        <div className="space-y-5">
          <GroupField label="Κατηγορία">
            {picking ? (
              <CategoryPicker autoFocus workspace={workspace} parties={parties} value={draft.categoryId} onChange={(id) => { draft.chooseCategory(id); setPicking(false); }} />
            ) : (
              <button type="button" onClick={() => setPicking(true)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50">
                <CategoryGlyph icon={categoryIconKey(draft.categoryId, workspace.categories)} color={categoryColor(draft.categoryId, workspace.categories)} />
                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{categoryBreadcrumb(draft.categoryId, workspace.categories) || 'Διαλέξτε'}</span>
                <span className="text-xs font-semibold text-laurel-700">Αλλαγή</span>
              </button>
            )}
          </GroupField>
          <PartyPicker parties={parties} value={draft.partyId} onChange={draft.chooseParty} newKind={partyKindFor(draft)} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Ημερομηνία"><input type="date" value={draft.date} onChange={(event) => draft.setDate(event.target.value)} className={inputClass} /></Field>
            <Field label="Να πληρωθεί έως"><input type="date" value={draft.dueDate} onChange={(event) => draft.setDueDate(event.target.value)} className={inputClass} /></Field>
          </div>
          <Details draft={draft} />
        </div>
        <div className="space-y-5">
          <div className="space-y-3" role="group" aria-label="Ποσό">
            <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-600">Ποσό</span><AmountModeSwitch draft={draft} /></div>
            {draft.useLines ? <ExpenseLines draft={draft} /> : <AmountInput value={draft.grossInput} onChange={draft.setGrossInput} label="Ποσό" large />}
          </div>
          <BillingCards value={draft.billing} onChange={draft.chooseBilling} />
          <VatRow draft={draft} />
          <div className="space-y-3 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-slate-900">{draft.remaining > 0.004 ? `Μένει να πληρωθούν ${formatEuro(draft.remaining)}` : 'Έχει πληρωθεί όλο'}</span>
              {draft.remaining > 0.004 && !adding ? <Button size="sm" onClick={() => { setAdding(true); draft.changeAnswer('all'); }}>Πληρώθηκε</Button> : null}
              {adding ? <Button variant="quiet" size="sm" onClick={() => { setAdding(false); draft.changeAnswer(''); }}>Άκυρο</Button> : null}
            </div>
            <MadePayments draft={draft} onRemove={removePayment} />
            {adding ? <PaidQuestion draft={draft} /> : null}
          </div>
          <div className="border-t border-slate-100 pt-4"><PhotoField draft={draft} /></div>
        </div>
      </div>
    </FinanceModal>
  );
}
