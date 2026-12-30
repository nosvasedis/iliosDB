import { dateOnly, addDays, daysBetween } from './financeMath';
import { isBookedExpense } from './expenseLedger';
import type { FinanceExpense } from './types';

/** Greek text ready to compare: no accents, no capitals, no final sigma. */
export const searchText = (value: string): string =>
  value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('el').replace(/ς/g, 'σ').trim();

const newestFirst = (a: FinanceExpense, b: FinanceExpense) =>
  b.expense_date.localeCompare(a.expense_date) || (b.created_at || '').localeCompare(a.created_at || '');

/** The last expense of the same kind (and, when known, from the same party): it fills in the rest. */
export function lastSimilarExpense(expenses: readonly FinanceExpense[], categoryId: string, partyId?: string): FinanceExpense | undefined {
  return expenses
    .filter((expense) => expense.category_id === categoryId && isBookedExpense(expense) && (!partyId || expense.party_id === partyId))
    .sort(newestFirst)[0];
}

export interface FrequentExpense {
  key: string;
  categoryId: string;
  partyId: string | null;
  description: string | null;
  lastAmount: number;
  count: number;
}

/** What people write again and again, most often first: one tap fills kind, party and description. */
export function frequentExpenses(expenses: readonly FinanceExpense[], today: string, limit = 6): FrequentExpense[] {
  const since = addDays(today, -365);
  const groups = new Map<string, FrequentExpense>();
  [...expenses]
    .filter((expense) => isBookedExpense(expense) && (expense.source_kind === 'manual' || expense.source_kind === 'recurring') && dateOnly(expense.expense_date) >= since)
    .sort(newestFirst)
    .forEach((expense) => {
      const key = `${expense.category_id}:${expense.party_id || ''}`;
      const group = groups.get(key);
      if (group) { group.count += 1; return; }
      groups.set(key, {
        key, categoryId: expense.category_id, partyId: expense.party_id || null,
        description: expense.description || null, lastAmount: expense.amount_gross, count: 1,
      });
    });
  // Insertion order is newest first, so ties stay with the most recent.
  return [...groups.values()].sort((a, b) => b.count - a.count).slice(0, limit);
}

/** An expense that looks like the one being written: same document of the same party, or same amount and kind within days. */
export function possibleDuplicate(
  draft: { id?: string; categoryId: string; partyId?: string; gross: number; date: string; docRef?: string },
  expenses: readonly FinanceExpense[],
): FinanceExpense | undefined {
  const docRef = searchText(draft.docRef || '');
  return expenses.find((expense) => {
    if (expense.id === draft.id || !isBookedExpense(expense)) return false;
    if (docRef && searchText(expense.doc_ref || '') === docRef && (expense.party_id || '') === (draft.partyId || '')) return true;
    return draft.gross > 0
      && Math.abs(expense.amount_gross - draft.gross) < 0.005
      && expense.category_id === draft.categoryId
      && (!draft.partyId || !expense.party_id || expense.party_id === draft.partyId)
      && Math.abs(daysBetween(dateOnly(expense.expense_date), draft.date)) <= 3;
  });
}
