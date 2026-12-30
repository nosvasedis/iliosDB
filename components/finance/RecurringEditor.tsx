import React, { useState } from 'react';
import { CalendarClock, Check, Repeat, Trash2 } from 'lucide-react';
import type { Supplier } from '../../types';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { categoryBreadcrumb, categoryColor, categoryIconKey, inheritedCategoryValue } from '../../features/finance/categoryTree';
import { lastSimilarExpense } from '../../features/finance/expenseSuggestions';
import { formatEuro, toIsoDate } from '../../features/finance/financeMath';
import { FREQUENCY_LABELS, suggestedEstimate } from '../../features/finance/recurring';
import type { FinanceBilling, FinanceRecurring, FinanceRecurringFrequency, FinanceWorkspace } from '../../features/finance/types';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import CategoryPicker from './CategoryPicker';
import { AmountInput, amountToInput, BillingToggle, CategoryGlyph, Field, FinanceModal, GroupField, inputClass, parseAmount, SaveButton, useGuardedClose } from './financeUi';
import PartyPicker from './PartyPicker';
import { ChoiceCards, Recap, StepWindow, whenPhrase, type Step } from './steps';
import { Button } from '../ui/kit';

/** A bill that comes again and again. New: two questions. Existing: everything on one page. */
export default function RecurringEditor({ workspace, parties, initial = {}, onClose }: {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  initial?: Partial<FinanceRecurring>;
  onClose: () => void;
}) {
  const { showToast, confirm } = useUI();
  const today = toIsoDate(new Date());
  const isNew = !initial.id;
  const [step, setStep] = useState(initial.category_id ? 'when' : 'what');
  const [picking, setPicking] = useState(false);
  const [categoryId, setCategoryId] = useState(initial.category_id || '');
  const [partyId, setPartyId] = useState(initial.party_id || '');
  const [description, setDescription] = useState(initial.description || '');
  const [amount, setAmount] = useState(amountToInput(initial.estimated_amount));
  const [billing, setBilling] = useState<FinanceBilling>(initial.billing || 'T');
  const [frequency, setFrequency] = useState<FinanceRecurringFrequency>(initial.frequency || 'monthly');
  const [start, setStart] = useState(initial.next_due || toIsoDate(new Date()));
  const [active, setActive] = useState(initial.is_active ?? true);
  const category = workspace.categories.find((row) => row.id === categoryId);
  const suggestion = initial.id ? suggestedEstimate(initial as FinanceRecurring, workspace.expenses) : null;

  const save = useFinanceMutation(() => financeRepository.saveRecurring({
    ...(initial.id ? { id: initial.id } : {}),
    category_id: categoryId,
    party_id: partyId || null,
    description: description.trim() || null,
    estimated_amount: parseAmount(amount),
    billing,
    frequency,
    next_due: start,
    day_of_period: Number(start.slice(8, 10)),
    is_active: active,
  }));
  const remove = useFinanceMutation(() => financeRepository.deleteRecurring(initial.id!));

  const busy = save.isPending || remove.isPending;
  const { dirty } = useRestartDraft('Τακτικός λογαριασμός', { categoryId, partyId, description, amount, billing, frequency, start, active }, { identity: initial.id, busy });
  const close = useGuardedClose(dirty, onClose);

  const chooseCategory = (id: string) => {
    setCategoryId(id);
    if (!isNew) return;
    const last = lastSimilarExpense(workspace.expenses, id);
    setPartyId(last?.party_id || inheritedCategoryValue(id, workspace.categories, 'default_party_id') || '');
    setBilling(last?.billing || inheritedCategoryValue(id, workspace.categories, 'default_billing') || 'T');
    setAmount(amountToInput(last?.amount_gross));
  };

  const submit = async () => {
    if (!categoryId) { showToast('Διαλέξτε κατηγορία.', 'error'); return; }
    if (!start) { showToast('Διαλέξτε ημερομηνία.', 'error'); return; }
    try {
      await save.mutateAsync(undefined);
      showToast('Ο τακτικός λογαριασμός αποθηκεύτηκε.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const handleDelete = async () => {
    const ok = await confirm({ title: 'Διαγραφή τακτικού λογαριασμού', message: 'Δεν θα σας τον θυμίζουμε πια. Όσα έξοδα έχετε ήδη γράψει μένουν.', confirmText: 'Διαγραφή', isDestructive: true });
    if (ok) await remove.mutateAsync(undefined).then(onClose).catch((error) => showToast(error.message, 'error'));
  };

  const whenFields = (
    <>
      <GroupField label="Κάθε πότε έρχεται">
        <ChoiceCards<FinanceRecurringFrequency>
          label="Κάθε πότε έρχεται"
          value={frequency}
          onChange={setFrequency}
          columns="grid-cols-2 sm:grid-cols-4"
          options={(Object.keys(FREQUENCY_LABELS) as FinanceRecurringFrequency[]).map((key) => ({ value: key, label: FREQUENCY_LABELS[key] }))}
        />
      </GroupField>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Πόσο περίπου"
          hint={suggestion ? <button type="button" className="font-semibold text-laurel-700 hover:underline" onClick={() => setAmount(amountToInput(suggestion))}>Οι τελευταίοι ήταν γύρω στα {formatEuro(suggestion)}</button> : 'Το ακριβές ποσό το γράφετε όταν έρθει.'}
        >
          <AmountInput value={amount} onChange={setAmount} large />
        </Field>
        <Field label={isNew ? 'Πότε τον περιμένετε την επόμενη φορά' : 'Ημερομηνία από την οποία μετράμε'}><input type="date" value={start} onChange={(event) => setStart(event.target.value)} className={inputClass} /></Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Όνομα (προαιρετικό)"><input value={description} onChange={(event) => setDescription(event.target.value)} placeholder={category?.name || 'π.χ. ΔΕΗ μαγαζιού'} className={inputClass} /></Field>
        <GroupField label="Παραστατικό"><BillingToggle value={billing} onChange={setBilling} /></GroupField>
      </div>
      <PartyPicker parties={parties} value={partyId} onChange={setPartyId} newKind="utility" />
    </>
  );

  if (isNew) {
    const steps: Step[] = [
      { id: 'what', label: 'Τι είναι', question: 'Ποιος λογαριασμός έρχεται τακτικά;', answer: category?.name, missing: categoryId ? null : 'Διαλέξτε πρώτα τι είναι.' },
      { id: 'when', label: 'Πότε και πόσο', question: 'Κάθε πότε και πόσο περίπου;', missing: start ? null : 'Διαλέξτε ημερομηνία.' },
    ];
    return (
      <StepWindow icon={Repeat} title="Νέος τακτικός λογαριασμός" steps={steps} current={step} onStep={setStep} onClose={onClose} onSave={submit} saveLabel="Αποθήκευση" busy={busy} dirty={dirty}>
        {step === 'what' ? (
          <CategoryPicker autoFocus workspace={workspace} parties={parties} value={categoryId} onChange={(id) => { chooseCategory(id); setStep('when'); }} />
        ) : (
          <div className="space-y-5">
            {whenFields}
            {start ? <Recap>Θα σας θυμίζουμε <b>{description.trim() || category?.name}</b> {FREQUENCY_LABELS[frequency].toLocaleLowerCase('el')}, λίγες μέρες πριν. Πρώτη φορά {whenPhrase(start, today)}.</Recap> : null}
          </div>
        )}
      </StepWindow>
    );
  }

  return (
    <FinanceModal
      icon={CalendarClock}
      title={initial.description || category?.name || 'Τακτικός λογαριασμός'}
      eyebrow="Τακτικός λογαριασμός"
      onClose={close}
      busy={busy}
      footer={(
        <>
          <Button variant="danger-quiet" icon={Trash2} className="mr-auto" disabled={busy} onClick={handleDelete}>Διαγραφή</Button>
          <SaveButton busy={save.isPending} onClick={submit}><Check size={16} aria-hidden /> Αποθήκευση</SaveButton>
        </>
      )}
    >
      <div className="space-y-5">
        <GroupField label="Κατηγορία">
          {picking ? <CategoryPicker autoFocus workspace={workspace} parties={parties} value={categoryId} onChange={(id) => { chooseCategory(id); setPicking(false); }} /> : (
            <button type="button" onClick={() => setPicking(true)} className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 p-3 text-left transition-colors hover:border-slate-300 hover:bg-slate-50">
              <CategoryGlyph icon={categoryIconKey(categoryId, workspace.categories)} color={categoryColor(categoryId, workspace.categories)} />
              <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{categoryBreadcrumb(categoryId, workspace.categories)}</span>
              <span className="text-xs font-semibold text-laurel-700">Αλλαγή</span>
            </button>
          )}
        </GroupField>
        {whenFields}
        <label className="flex min-h-11 cursor-pointer items-center gap-3 border-t border-slate-100 pt-4 text-sm font-medium text-slate-800">
          <input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} className="h-5 w-5 accent-laurel-600" />
          Να μας τον θυμίζει
        </label>
      </div>
    </FinanceModal>
  );
}
