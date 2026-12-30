import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { OrderStatus, type Order } from '../../types';
import { buildCashflowForecast } from '../../features/finance/cashflowForecast';
import { openBillsWithoutParty, openByExpense, recordedCashMovement, summarizeExpenses } from '../../features/finance/expenseLedger';
import { formatCash } from '../../features/finance/financeMath';
import { buildCustomerBalances, buildOrderIncome, buildPipeline, RECEIVABLES_NOTE, summarizeReceipts } from '../../features/finance/incomeLedger';
import { buildInsights } from '../../features/finance/insights';
import { buildNextSteps } from '../../features/finance/nextSteps';
import type { FinanceBilling, FinanceExpense, FinanceExpensePayment, FinanceReceipt, FinanceWorkspace } from '../../features/finance/types';
import OverviewTab from '../../components/finance/OverviewTab';
import MobileFinance from '../../components/finance/MobileFinance';
import IncomeTab from '../../components/finance/IncomeTab';

// Render the actual finance panels against synthetic data; never open a database or write a receipt.
const mock = vi.hoisted(() => ({ hub: null as any }));
vi.mock('../../hooks/api/useFinanceHub', () => ({ useFinanceHub: () => mock.hub }));
vi.mock('../../hooks/api/useFinance', () => ({ useFinanceMutation: () => ({}) }));
vi.mock('../../features/finance/repository', () => ({ financeRepository: {} }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../components/finance/IncomeModals', () => ({ CustomerTermsModal: () => null, OrderBillingModal: () => null }));
vi.mock('../../components/finance/ExpenseEditor', () => ({ default: () => null }));

const today = '2026-12-28';
const period = { from: '2026-12-01', to: '2026-12-31' };
function payment(id: string, amount: number, billing: FinanceBilling, paid_at: string, expense_id: string | null): FinanceExpensePayment {
  return { id, amount, billing, paid_at, expense_id, method: 'cash', party_id: 'p' };
}
const payments = [
  payment('part', 200, 'T', '2026-12-01', 'old-invoice'),
  payment('advance', 30.05, 'X', '2026-12-31T12:00:00', null),
  payment('nov', 800, 'T', '2026-11-30', 'another'),
  payment('jan', 500, 'X', '2027-01-01', null),
];
const booked: FinanceExpense = { id: 'unpaid', category_id: 'bill', billing: 'T', expense_date: today, lines: [], amount_net: 900, vat_rate: 0, vat_amount: 0, amount_gross: 900, paid_amount: 0, status: 'unpaid', source_kind: 'manual' };
const unrelated: FinanceReceipt = { id: 'r-a', customer_id: 'A', billing: 'T', method: 'cash', amount: 1000, received_at: today };
const order = { id: 'b-01', customer_id: 'B', customer_name: 'Δοκιμή Β', total_price: 600, items: [], vat_rate: 0, status: OrderStatus.Delivered, created_at: '2026-10-19' } as Order;
function scenario(receipts: FinanceReceipt[], expensePayments = payments.slice(0, 1)) {
  const workspace: FinanceWorkspace = { receipts, expensePayments, expenses: [booked], recurring: [], categories: [], rateCards: [], statements: [], assignments: [], customerTerms: [], orderBilling: [] };
  const orderIncome = buildOrderIncome({ ...workspace, orders: [order], shipments: [], shipmentItems: [], customers: [], today });
  const customerBalances = buildCustomerBalances(orderIncome, receipts, []);
  const receiptSummary = summarizeReceipts(receipts, period);
  const expenseSummary = summarizeExpenses(workspace.expenses, [], period);
  const insights = buildInsights({ current: expenseSummary, previous: expenseSummary, customerBalances, categories: [], partyBalances: [], budgets: [], commissions: [], assignments: [], expenses: [], receiptsTotal: 0, previousReceiptsTotal: 0, today });
  const derived = {
    orderIncome, customerBalances, receiptSummary, previousReceiptSummary: receiptSummary, expenseSummary, insights,
    cash: recordedCashMovement(receiptSummary.total, expensePayments, period, 'all'),
    forecast: buildCashflowForecast({ orderIncome, expenses: [], recurring: [], parties: [], today }),
    pipeline: buildPipeline(orderIncome, [], []), delivered: { T: 0, X: 0 }, partyBalances: [], billsWithoutParty: openBillsWithoutParty(workspace.expenses), openBills: openByExpense([], openBillsWithoutParty(workspace.expenses)),
    nextSteps: buildNextSteps({ expenses: workspace.expenses, partyBalances: [], billsWithoutParty: openBillsWithoutParty(workspace.expenses), customerBalances, commissions: [], assignments: [], parties: [], today }),
  };
  return { workspace, derived };
}
function desktop(s: ReturnType<typeof scenario>) {
  return renderToStaticMarkup(<OverviewTab workspace={s.workspace} {...s.derived} billingFilter="all" periodOpening="Τον Δεκέμβριο" today={today} onNavigate={() => {}} onAct={() => {}} onOpen={() => {}} />);
}
function mobile(s: ReturnType<typeof scenario>) {
  mock.hub = { ...s, resourcesLoading: true, materials: [], parties: [], customers: [] };
  return renderToStaticMarkup(<MobileFinance products={[]} onOpenAnalytics={() => {}} />);
}

describe('cash is receipt date minus payment date, never booked gross', () => {
  it('counts payments on older bills and standalone advances exactly once, including the last day', () => {
    expect(recordedCashMovement(1000, payments, period, 'all')).toEqual({ net: 769.95, paid: 230.05, paymentCount: 2, byBilling: { T: 200, X: 30.05 } });
  });
  it('keeps X separate from T even when an advance has no invoice', () => {
    expect(recordedCashMovement(1000, payments, period, 'T')).toMatchObject({ net: 800, paid: 200, paymentCount: 1 });
    expect(recordedCashMovement(0, payments, period, 'X')).toMatchObject({ net: -30.05, paid: 30.05, paymentCount: 1 });
  });
  it('does not infer cash from an unpaid booked bill or a linked payment roll-up', () => {
    const s = scenario([unrelated]);
    expect(s.derived.expenseSummary.total).toBe(900);
    expect(s.derived.cash.net).toBe(800);
    expect(recordedCashMovement(0, [], period, 'all').net).toBe(0);
  });
  it('shows signed cents and zero without rounding away money', () => {
    expect(formatCash(-0.15)).toBe('-0,15 €');
    expect(formatCash(0)).toBe('0 €');
    expect(formatCash(1.25)).toBe('1,25 €');
  });
  it.each([desktop, mobile])('shows the signed movement separately from booked costs', (render) => {
    const html = render(scenario([], [payments[1]]));
    expect(html).toContain('-30,05 €');
    expect(html).toContain('Ταμειακή μεταβολή');
    expect(html).toContain('Καταχωρισμένα έξοδα (πληρωμένα ή μη): 900 €');
  });
});

describe('historical receivables are conditional, even after a different customer pays', () => {
  it.each([desktop, mobile])('keeps the warning and the forecast visible with or without an unrelated receipt', (render) => {
    for (const receipts of [[], [unrelated]]) {
      const s = scenario(receipts);
      expect(s.derived.forecast.totalIn).toBe(600);
      const html = render(s);
      expect(html).toContain(RECEIVABLES_NOTE);
      expect(html).toContain('Πιθανή είσπραξη');
      expect(html).toContain('600 €');
      expect(html).not.toMatch(/Μας χρωστάνε|τηλεφώνημα|έπρεπε να έχει γίνει/);
    }
  });
  it.each(['orders', 'customers'] as const)('keeps the %s ledger qualified after the first receipt', (view) => {
    const s = scenario([unrelated]);
    const html = renderToStaticMarkup(<IncomeTab view={view} onViewChange={() => {}} workspace={s.workspace} orderIncome={s.derived.orderIncome} customerBalances={s.derived.customerBalances} onReceive={() => {}} period={period} billingFilter="all" />);
    expect(html).toContain(RECEIVABLES_NOTE);
    expect(html).not.toMatch(/Μένει να πληρώσει|Ποιος χρωστάει/);
  });
  it('uses only residual 61+ day balances for the neutral ageing insight, not all balances of an older customer', () => {
    const s = scenario([unrelated]);
    const b = s.derived.customerBalances.find((c) => c.customerId === 'B')!;
    const make = (d90: number) => buildInsights({ current: s.derived.expenseSummary, previous: s.derived.expenseSummary, categories: [], customerBalances: [{ ...b, aging: { ...b.aging, d90, d60: 75 } }], partyBalances: [], budgets: [], commissions: [], assignments: [], expenses: [], receiptsTotal: 0, previousReceiptsTotal: 0, today }).find((i) => i.id === 'overdue-customers');
    expect(make(600)).toMatchObject({ tone: 'info', detail: expect.stringContaining('600,00 €') });
    expect(make(0)).toBeUndefined();
  });
});
