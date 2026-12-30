import { useMemo, useState } from 'react';
import type { GlobalSettings, Supplier } from '../../types';
import { useUI } from '../UIProvider';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { uploadFinanceAttachment } from '../../features/finance/attachments';
import { inheritedCategoryValue } from '../../features/finance/categoryTree';
import { computeAmounts } from '../../features/finance/expenseLedger';
import { lastSimilarExpense, possibleDuplicate, type FrequentExpense } from '../../features/finance/expenseSuggestions';
import { addDays, roundMoney, toIsoDate } from '../../features/finance/financeMath';
import { financeRepository } from '../../features/finance/repository';
import type { FinanceBilling, FinanceExpense, FinanceExpenseLine, FinancePaymentMethod, FinanceWorkspace } from '../../features/finance/types';
import { amountToInput, parseAmount } from './financeUi';
import { useRowIds } from './steps';

/** Nothing yet · all of it · a part of it · later. Never assumed: a payment is money that left. */
export type PaidAnswer = '' | 'all' | 'part' | 'later';

export interface ExpenseEditorProps {
  workspace: FinanceWorkspace;
  parties: Supplier[];
  settings?: GlobalSettings | null;
  initial?: Partial<FinanceExpense>;
  onClose: () => void;
}

/** One expense being written, whatever the window looks like: values, smart defaults, checks and save. */
export function useExpenseDraft({ workspace, parties, settings, initial = {}, onClose }: ExpenseEditorProps) {
  const { showToast, confirm } = useUI();
  const isNew = !initial.id;
  const isExpected = initial.status === 'expected';
  const today = toIsoDate(new Date());
  const rowId = useRowIds();
  const expenseId = initial.id || rowId('expense');

  const [categoryId, setCategoryId] = useState(initial.category_id || '');
  const [partyId, setPartyId] = useState(initial.party_id || '');
  const [billing, setBilling] = useState<FinanceBilling>(initial.billing || 'T');
  const [vatRate, setVatRate] = useState(initial.vat_rate ?? (initial.billing === 'X' ? 0 : 0.24));
  // An expected bill holds an estimate: the real amount is typed from scratch, the estimate is offered beside it.
  const [grossInput, setGrossInput] = useState(isExpected ? '' : amountToInput(initial.amount_gross));
  const [useLines, setUseLines] = useState((initial.lines || []).length > 0);
  const [lines, setLines] = useState<FinanceExpenseLine[]>(initial.lines?.length ? initial.lines : [{ label: '', qty: 1, unit_price: 0 }]);
  const [date, setDate] = useState(initial.expense_date || today);
  const [dueDate, setDueDate] = useState(initial.due_date || '');
  const [docRef, setDocRef] = useState(initial.doc_ref || '');
  const [description, setDescription] = useState(initial.description || '');
  const [notes, setNotes] = useState(initial.notes || '');
  const [paid, setPaid] = useState<PaidAnswer>('');
  const [partInput, setPartInput] = useState('');
  const [paidAt, setPaidAt] = useState('');
  const [method, setMethod] = useState<FinancePaymentMethod>(initial.payment_method || 'cash');
  const [attachmentKey, setAttachmentKey] = useState(initial.attachment_key || '');
  const [uploading, setUploading] = useState(false);

  const partyById = useMemo(() => new Map(parties.map((party) => [party.id, party])), [parties]);
  const category = workspace.categories.find((row) => row.id === categoryId);
  const linkKind = inheritedCategoryValue(categoryId, workspace.categories, 'link_kind');
  const linesTotal = roundMoney(lines.reduce((sum, line) => sum + line.qty * line.unit_price, 0));
  const effectiveVat = billing === 'X' ? 0 : vatRate;
  const amounts = useLines
    ? computeAmounts({ net: linesTotal, vatRate: effectiveVat })
    : computeAmounts({ gross: parseAmount(grossInput), vatRate: effectiveVat });
  const alreadyPaid = initial.paid_amount || 0;
  const remaining = Math.max(0, roundMoney(amounts.gross - alreadyPaid));
  const paidAmount = paid === 'all' ? remaining : paid === 'part' ? roundMoney(parseAmount(partInput)) : 0;
  const paymentDate = paidAt || (isNew ? date : today);
  const last = useMemo(() => (categoryId ? lastSimilarExpense(workspace.expenses.filter((row) => row.id !== initial.id), categoryId, partyId || undefined) : undefined), [workspace.expenses, categoryId, partyId, initial.id]);
  const duplicate = isNew ? possibleDuplicate({ id: expenseId, categoryId, partyId, gross: amounts.gross, date, docRef }, workspace.expenses) : undefined;

  const chooseBilling = (value: FinanceBilling) => {
    setBilling(value);
    if (value === 'X') setVatRate(0);
    else if (vatRate === 0) setVatRate(0.24);
  };

  /** Terms of the party count from the day of the bill. */
  const applyTerms = (id: string) => {
    const terms = partyById.get(id)?.payment_terms_days;
    if (terms && !dueDate) setDueDate(addDays(date, terms));
  };

  /**
   * The category brings what usually goes with it. The last expense of the same kind knows best,
   * then the party's own habit, then what the category says.
   */
  const chooseCategory = (id: string, from?: Pick<FrequentExpense, 'partyId' | 'description'>) => {
    setCategoryId(id);
    if (!isNew) return;
    const chosenParty = from ? from.partyId || '' : partyId;
    const previous = lastSimilarExpense(workspace.expenses, id, chosenParty || undefined);
    const nextParty = chosenParty || inheritedCategoryValue(id, workspace.categories, 'default_party_id') || '';
    setPartyId(nextParty);
    if (from) setDescription(from.description || '');
    if (nextParty) applyTerms(nextParty);
    if (previous) {
      setBilling(previous.billing);
      setVatRate(previous.billing === 'X' ? 0 : previous.vat_rate);
      if (previous.payment_method) setMethod(previous.payment_method);
    } else {
      const usual = (nextParty && partyById.get(nextParty)?.default_billing) || inheritedCategoryValue(id, workspace.categories, 'default_billing');
      if (usual) chooseBilling(usual);
    }
    const isMetal = inheritedCategoryValue(id, workspace.categories, 'link_kind') === 'metal';
    const untouched = !lines.some((line) => line.label && line.qty);
    if (isMetal && !useLines && !grossInput) {
      setUseLines(true);
      setLines([{ label: 'Ασήμι 925', qty: 0, unit: 'g', unit_price: settings?.silver_price_gram || 0 }]);
    } else if (!isMetal && useLines && untouched) {
      setUseLines(false);
      setLines([{ label: '', qty: 1, unit_price: 0 }]);
    }
  };

  const chooseParty = (id: string) => {
    setPartyId(id);
    if (!id) return;
    const party = partyById.get(id);
    if (isNew && party?.default_billing) chooseBilling(party.default_billing);
    applyTerms(id);
  };

  const changeAnswer = (value: PaidAnswer) => {
    setPaid(value);
    if (value === 'all') setDueDate('');
  };

  const save = useFinanceMutation(async () => {
    const expense = await financeRepository.saveExpense({
      id: expenseId,
      category_id: categoryId,
      party_id: partyId || null,
      expense_date: date,
      due_date: dueDate || null,
      description: description.trim() || null,
      doc_ref: docRef.trim() || null,
      notes: notes.trim() || null,
      lines: useLines ? lines.filter((line) => line.label.trim() || line.unit_price) : [],
      amount_net: amounts.net,
      vat_rate: effectiveVat,
      vat_amount: amounts.vat,
      amount_gross: amounts.gross,
      billing,
      payment_method: method,
      attachment_key: attachmentKey || null,
      // Saving an expected bill confirms it with the real amount.
      status: 'unpaid',
      source_kind: initial.source_kind || 'manual',
      source_id: initial.source_id ?? null,
      recurring_id: initial.recurring_id ?? null,
    });
    if (paidAmount > 0) {
      await financeRepository.savePayment({
        id: rowId('payment'),
        expense_id: expense.id,
        party_id: partyId || null,
        amount: paidAmount,
        paid_at: paymentDate,
        method,
        billing,
      });
    }
    return expense;
  });
  const remove = useFinanceMutation(async () => financeRepository.deleteExpense(initial.id!));
  // The row keeps its source id, so the recurring bill is not created a second time. Deleting it would bring it back.
  const later = useFinanceMutation(async () => financeRepository.saveExpense({
    ...initial, category_id: initial.category_id!, amount_gross: initial.amount_gross!, expense_date: addDays(today, 7), due_date: addDays(today, 7),
  }));
  const removePayment = useFinanceMutation((id: string) => financeRepository.deletePayment(id));
  const busy = save.isPending || remove.isPending || later.isPending || removePayment.isPending;

  const { dirty } = useRestartDraft(
    'Έξοδο',
    { categoryId, partyId, billing, vatRate, grossInput, useLines, lines, date, dueDate, docRef, description, notes, paid, partInput, attachmentKey },
    { identity: initial.id, busy: busy || uploading },
  );

  const problem = !categoryId ? 'Διαλέξτε πρώτα τι ήταν.'
    : amounts.gross <= 0 ? 'Γράψτε το ποσό.'
      : paid === 'part' && paidAmount <= 0 ? 'Γράψτε πόσα δώσατε.'
        : paid === 'part' && paidAmount > remaining + 0.004 ? 'Δώσατε περισσότερα από όσα είναι το έξοδο.'
          : null;

  const submit = async (onSaved: () => void = onClose) => {
    if (problem) { showToast(problem, 'error'); return; }
    if (uploading) { showToast('Περιμένετε να ανέβει η φωτογραφία.', 'info'); return; }
    try {
      await save.mutateAsync(undefined);
      showToast(isExpected ? 'Ο λογαριασμός γράφτηκε.' : isNew ? 'Το έξοδο γράφτηκε.' : 'Το έξοδο ενημερώθηκε.', 'success');
      onSaved();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const postpone = async () => {
    try {
      await later.mutateAsync(undefined);
      showToast('Θα σας το θυμίσουμε σε μία εβδομάδα.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const askDelete = async () => {
    const ok = await confirm({ title: 'Διαγραφή εξόδου', message: 'Θα διαγραφούν και οι πληρωμές που συνδέονται με αυτό.', confirmText: 'Διαγραφή', isDestructive: true });
    if (!ok) return;
    try {
      await remove.mutateAsync(undefined);
      showToast('Το έξοδο διαγράφηκε.', 'success');
      onClose();
    } catch (error) {
      showToast((error as Error).message, 'error');
    }
  };

  const attach = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      setAttachmentKey(await uploadFinanceAttachment(file));
      showToast('Η φωτογραφία μπήκε.', 'success');
    } catch (error) {
      showToast((error as Error).message, 'error');
    } finally {
      setUploading(false);
    }
  };

  return {
    workspace, parties, settings, initial, isNew, isExpected, today, onClose,
    categoryId, category, chooseCategory, linkKind,
    partyId, party: partyById.get(partyId), chooseParty,
    billing, chooseBilling, vatRate, setVatRate,
    grossInput, setGrossInput, useLines, setUseLines, lines, setLines, linesTotal, amounts,
    date, setDate, dueDate, setDueDate, docRef, setDocRef, description, setDescription, notes, setNotes,
    paid, changeAnswer, partInput, setPartInput, paidAmount, paymentDate, setPaidAt, method, setMethod, alreadyPaid, remaining,
    attachmentKey, uploading, attach, last, duplicate, dirty, busy, saving: save.isPending, submit, postpone, askDelete, removePayment,
  };
}

export type ExpenseDraft = ReturnType<typeof useExpenseDraft>;
