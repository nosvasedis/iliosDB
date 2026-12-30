import { describe, expect, it } from 'vitest';
import type { Supplier } from '../../types';
import { buildPartyBalances, openBillsWithoutParty, openByExpense } from '../../features/finance/expenseLedger';
import { frequentExpenses, lastSimilarExpense, possibleDuplicate, searchText } from '../../features/finance/expenseSuggestions';
import type { CustomerBalance, MoneyPair, OrderIncome } from '../../features/finance/incomeLedger';
import { billsToPayFirst, buildNextSteps } from '../../features/finance/nextSteps';
import { periodLabel, periodOpening } from '../../features/finance/periodLabels';
import { allocateReceipt, splitReceipt } from '../../features/finance/receiptAllocation';
import type { FinanceExpense, FinanceExpensePayment, ProductionStageAssignment } from '../../features/finance/types';

const today = '2026-12-28';
const expense = (id: string, over: Partial<FinanceExpense> = {}): FinanceExpense => ({
  id, category_id: 'bill', billing: 'T', expense_date: '2026-12-20', lines: [], amount_net: 100, vat_rate: 0, vat_amount: 0,
  amount_gross: 100, paid_amount: 0, status: 'unpaid', source_kind: 'manual', ...over,
});
const order = (id: string, outstanding: MoneyPair, daysOverdue: number) =>
  ({ order: { id, created_at: '2026-10-01' }, outstanding, remaining: outstanding, daysOverdue }) as OrderIncome;

describe('sharing a receipt among orders', () => {
  it.each([0.01, 0.03, 33.33, 100, 250.55])('never loses or invents a cent when splitting %s', (amount) => {
    const split = splitReceipt({ T: 70, X: 30 }, amount);
    expect(Math.round((split.T + split.X) * 100)).toBe(Math.round(amount * 100));
  });
  it('settles the oldest first and keeps the rest on account', () => {
    const orders = [order('new', { T: 100, X: 0 }, 5), order('old', { T: 50, X: 20 }, 90)];
    expect(allocateReceipt(orders, { T: 180, X: 10 }, true)).toEqual([
      { orderId: 'old', T: 50, X: 10 }, { orderId: 'new', T: 100, X: 0 }, { orderId: null, T: 30, X: 0 },
    ]);
  });
  it('without a customer record puts the whole amount on orders', () => {
    const parts = allocateReceipt([order('only', { T: 50, X: 0 }, 5)], { T: 80, X: 0 }, false);
    expect(parts).toEqual([{ orderId: 'only', T: 80, X: 0 }]);
  });
});

describe('what an expense is probably about', () => {
  const past = [
    expense('a', { party_id: 'dei', expense_date: '2026-10-01' }),
    expense('b', { party_id: 'dei', expense_date: '2026-12-01', amount_gross: 120, doc_ref: 'ΤΙΜ-9' }),
    expense('c', { party_id: 'ote', expense_date: '2026-12-10', amount_gross: 30 }),
    expense('d', { party_id: 'dei', expense_date: '2026-12-15', status: 'expected' }),
  ];
  it('remembers the last real one, never an estimate', () => {
    expect(lastSimilarExpense(past, 'bill', 'dei')?.id).toBe('b');
    expect(lastSimilarExpense(past, 'bill')?.id).toBe('c');
  });
  it('offers the most frequent first', () => {
    expect(frequentExpenses(past, today).map((row) => [row.partyId, row.count, row.lastAmount])).toEqual([['dei', 2, 120], ['ote', 1, 30]]);
  });
  it('notices the same document or the same amount within days, but not itself', () => {
    expect(possibleDuplicate({ categoryId: 'x', partyId: 'dei', gross: 1, date: today, docRef: 'τιμ-9' }, past)?.id).toBe('b');
    expect(possibleDuplicate({ categoryId: 'bill', gross: 30, date: '2026-12-12' }, past)?.id).toBe('c');
    expect(possibleDuplicate({ id: 'c', categoryId: 'bill', gross: 30, date: '2026-12-12' }, past)).toBeUndefined();
    expect(possibleDuplicate({ categoryId: 'bill', gross: 30, date: '2026-12-20' }, past)).toBeUndefined();
  });
  it('searches Greek without accents, capitals or final sigma', () => {
    expect(searchText('Ηλεκτρισμός')).toBe(searchText('ΗΛΕΚΤΡΙΣΜΟΣ'));
  });
});

describe('what is left to do', () => {
  const party = { id: 'p', name: 'Χυτήριο' } as Supplier;
  const build = (expenses: FinanceExpense[], payments: FinanceExpensePayment[] = [], extra: { customerBalances?: CustomerBalance[]; assignments?: ProductionStageAssignment[] } = {}) => buildNextSteps({
    expenses, partyBalances: buildPartyBalances(expenses, payments, [party], today), billsWithoutParty: openBillsWithoutParty(expenses),
    customerBalances: [], commissions: [], assignments: [], parties: [party], today, ...extra,
  });
  it('has nothing to say when nothing waits', () => {
    expect(build([expense('far', { due_date: '2027-03-01' }), expense('paid', { paid_amount: 100, status: 'paid' })])).toEqual([]);
  });
  it('puts late payments first and includes bills without a party', () => {
    const steps = build([
      expense('soon', { due_date: '2026-12-30' }),
      expense('late', { party_id: 'p', due_date: '2026-12-01', amount_gross: 40 }),
      expense('guess', { status: 'expected', expense_date: '2026-12-31' }),
    ]);
    expect(steps[0]).toMatchObject({ urgency: 'late', title: 'Χυτήριο', amount: 40, action: { kind: 'pay-party', partyId: 'p' } });
    expect(steps.map((step) => step.action.kind).sort()).toEqual(['pay-bill', 'pay-party', 'write-bill']);
  });
  it('ticks in the payment window exactly the bills the step adds up', () => {
    const expenses = [expense('late', { party_id: 'p', due_date: '2026-12-01', amount_gross: 40 }), expense('later', { party_id: 'p', due_date: '2027-02-01' })];
    const [balance] = buildPartyBalances(expenses, [], [party], today);
    expect(billsToPayFirst(balance.open, today).map((row) => row.expense.id)).toEqual(['late']);
    expect(build(expenses)[0].amount).toBe(40);
    expect(billsToPayFirst(balance.open.filter((row) => row.expense.id === 'later'), today)).toHaveLength(1);
  });
  it('asks for nothing when an advance already covers the bill', () => {
    const advance: FinanceExpensePayment = { id: 'adv', party_id: 'p', expense_id: null, amount: 100, billing: 'T', method: 'cash', paid_at: '2026-12-01' };
    const bill = expense('covered', { party_id: 'p', due_date: '2026-12-01' });
    expect(build([bill], [advance])).toEqual([]);
    expect(openByExpense(buildPartyBalances([bill], [advance], [party], today), []).has('covered')).toBe(false);
  });
  it('never claims that a customer owes', () => {
    const balance = { customerId: 'c', customerName: 'Δοκιμή', total: 200, aging: { current: 0, d30: 0, d60: 0, d90: 200, d90plus: 0 } } as unknown as CustomerBalance;
    const [step] = build([], [], { customerBalances: [balance] });
    expect(step).toMatchObject({ urgency: 'calm', amount: 200 });
    expect(step.detail).toContain('προς έλεγχο');
    expect(`${step.title} ${step.detail}`).not.toMatch(/χρωστ/i);
  });
});

describe('periods in words', () => {
  it('names them as one says them', () => {
    expect(periodLabel('quarter', today)).toBe('4ο τρίμηνο 2026');
    expect(periodOpening('month', today, today)).toBe('Τον Δεκέμβριο');
    expect(periodOpening('month', '2025-01-15', today)).toBe('Τον Ιανουάριο 2025');
  });
});
