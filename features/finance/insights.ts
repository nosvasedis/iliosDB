import { categoryPath } from './categoryTree';
import { formatEuro } from './financeMath';
import type { BudgetUsage, ExpensePeriodSummary, PartyBalance } from './expenseLedger';
import type { CustomerBalance } from './incomeLedger';
import type { SellerCommission } from './commissions';
import type { FinanceCategory, FinanceExpense, ProductionStageAssignment } from './types';

export type InsightTone = 'good' | 'warn' | 'bad' | 'info';
export type InsightTarget = 'income' | 'expenses' | 'partners' | 'overview';

export interface FinanceInsight {
  id: string;
  tone: InsightTone;
  title: string;
  detail: string;
  target: InsightTarget;
  weight: number;
}

const pct = (value: number) => `${value > 0 ? '+' : ''}${Math.round(value * 100)}%`;

/** Plain-Greek observations, most important first. */
export function buildInsights(params: {
  current: ExpensePeriodSummary;
  previous: ExpensePeriodSummary;
  categories: readonly FinanceCategory[];
  customerBalances: readonly CustomerBalance[];
  partyBalances: readonly PartyBalance[];
  budgets: readonly BudgetUsage[];
  commissions: readonly SellerCommission[];
  assignments: readonly ProductionStageAssignment[];
  expenses: readonly FinanceExpense[];
  /** False until the first receipt is written down: before that every delivery looks unpaid. */
  tracksReceipts?: boolean;
  receiptsTotal: number;
  previousReceiptsTotal: number;
  today: string;
}): FinanceInsight[] {
  const insights: FinanceInsight[] = [];

  const overdueCustomers = params.customerBalances.filter((balance) => balance.maxDaysOverdue > 60 && balance.total > 1);
  if (params.tracksReceipts !== false && overdueCustomers.length > 0) {
    const amount = overdueCustomers.reduce((sum, balance) => sum + balance.aging.d90 + balance.aging.d90plus + balance.aging.d60, 0);
    insights.push({
      id: 'overdue-customers', tone: 'bad', target: 'income', weight: 100 + amount / 100,
      title: `${overdueCustomers.length} ${overdueCustomers.length === 1 ? 'πελάτης άργησε' : 'πελάτες άργησαν'} πάνω από 2 μήνες`,
      detail: `Περιμένουμε ${formatEuro(amount, 0)}. Ίσως αξίζει ένα τηλεφώνημα, πρώτα στον πελάτη ${overdueCustomers[0].customerName}.`,
    });
  }

  const overLimit = params.customerBalances.filter((balance) => balance.overCreditLimit);
  if (params.tracksReceipts !== false && overLimit.length > 0) {
    insights.push({
      id: 'credit-limit', tone: 'warn', target: 'income', weight: 80,
      title: `${overLimit.length} ${overLimit.length === 1 ? 'πελάτης ξεπερνά' : 'πελάτες ξεπερνούν'} το όριο που τους έχουμε βάλει`,
      detail: overLimit.slice(0, 3).map((balance) => balance.customerName).join(', '),
    });
  }

  const overduePayables = params.partyBalances.filter((balance) => balance.overdue > 1);
  if (overduePayables.length > 0) {
    const amount = overduePayables.reduce((sum, balance) => sum + balance.overdue, 0);
    insights.push({
      id: 'overdue-payables', tone: 'warn', target: 'partners', weight: 85,
      title: `Έπρεπε να έχουμε πληρώσει ${formatEuro(amount, 0)} σε ${overduePayables.length} ${overduePayables.length === 1 ? 'συνεργάτη' : 'συνεργάτες'}`,
      detail: overduePayables.slice(0, 3).map((balance) => balance.party?.name || '—').join(', '),
    });
  }

  const unbilled = params.assignments.filter((assignment) => !assignment.statement_id);
  if (unbilled.length > 0) {
    insights.push({
      id: 'unbilled-work', tone: 'info', target: 'partners', weight: 60 + unbilled.length,
      title: `${unbilled.length} ${unbilled.length === 1 ? 'δουλειά συνεργάτη δεν έχει χρεωθεί' : 'δουλειές συνεργατών δεν έχουν χρεωθεί'}`,
      detail: 'Υπολογίστε τι τους χρωστάμε, με βάση τις τιμές τους.',
    });
  }

  const pendingRecurring = params.expenses.filter((expense) => expense.status === 'expected' && expense.expense_date <= params.today);
  if (pendingRecurring.length > 0) {
    insights.push({
      id: 'expected-bills', tone: 'info', target: 'expenses', weight: 70,
      title: `${pendingRecurring.length} ${pendingRecurring.length === 1 ? 'λογαριασμός μάλλον ήρθε' : 'λογαριασμοί μάλλον ήρθαν'}. Γράψτε το ποσό`,
      detail: pendingRecurring.slice(0, 3).map((expense) => expense.description || '—').join(', '),
    });
  }

  params.budgets.filter((usage) => usage.ratio >= 0.9).slice(0, 2).forEach((usage) => {
    insights.push({
      id: `budget-${usage.category.id}`, tone: usage.ratio > 1 ? 'bad' : 'warn', target: 'expenses', weight: 75 * usage.ratio,
      title: usage.ratio > 1 ? `${usage.category.name}: ξεπεράσαμε όσα είχαμε υπολογίσει` : `${usage.category.name}: φτάνουμε όσα είχαμε υπολογίσει`,
      detail: `Ξοδέψαμε ${formatEuro(usage.spent, 0)} από τα ${formatEuro(usage.budget, 0)}.`,
    });
  });

  // Biggest category movement vs the previous period (top-level Είδη and their children).
  const movers = params.categories
    .filter((category) => !category.is_archived && categoryPath(category.id, params.categories).length <= 2)
    .map((category) => {
      const now = params.current.byCategory.get(category.id) || 0;
      const before = params.previous.byCategory.get(category.id) || 0;
      return { category, now, before, change: before > 0 ? (now - before) / before : 0 };
    })
    .filter((mover) => mover.before >= 50 && Math.abs(mover.change) >= 0.15)
    .sort((a, b) => Math.abs(b.now - b.before) - Math.abs(a.now - a.before));
  movers.slice(0, 2).forEach((mover) => {
    insights.push({
      id: `mover-${mover.category.id}`, tone: mover.change > 0 ? 'warn' : 'good', target: 'expenses', weight: 50 + Math.abs(mover.change) * 10,
      title: `${mover.category.name}: ξοδέψαμε ${mover.change > 0 ? 'περισσότερα' : 'λιγότερα'} από πριν (${pct(mover.change)})`,
      detail: `${formatEuro(mover.now, 0)} τώρα, ${formatEuro(mover.before, 0)} την προηγούμενη περίοδο.`,
    });
  });

  const owed = params.commissions.filter((commission) => commission.owed > 1);
  if (owed.length > 0) {
    insights.push({
      id: 'commissions', tone: 'info', target: 'partners', weight: 55,
      title: `Χρωστάμε ${formatEuro(owed.reduce((sum, commission) => sum + commission.owed, 0), 0)} σε προμήθειες πλασιέ`,
      detail: owed.slice(0, 3).map((commission) => `${commission.sellerName} ${formatEuro(commission.owed)}`).join(' · '),
    });
  }

  if (params.previousReceiptsTotal > 0) {
    const change = (params.receiptsTotal - params.previousReceiptsTotal) / params.previousReceiptsTotal;
    if (Math.abs(change) >= 0.1) {
      insights.push({
        id: 'receipts-trend', tone: change > 0 ? 'good' : 'warn', target: 'income', weight: 45,
        title: `Μπήκαν ${change > 0 ? 'περισσότερα' : 'λιγότερα'} χρήματα από πριν (${pct(change)})`,
        detail: `${formatEuro(params.receiptsTotal, 0)} τώρα, ${formatEuro(params.previousReceiptsTotal, 0)} την προηγούμενη περίοδο.`,
      });
    }
  }

  if (params.current.total > 0) {
    const xShare = params.current.byBilling.X / params.current.total;
    if (xShare >= 0.4) {
      insights.push({
        id: 'x-share', tone: 'info', target: 'expenses', weight: 30,
        title: `Από κάθε 100 € εξόδων, τα ${Math.round(xShare * 100)} € είναι χωρίς τιμολόγιο`,
        detail: 'Δεν μετράνε στην εφορία. Δείτε αν κάποια μπορούν να γίνουν με τιμολόγιο.',
      });
    }
  }

  return insights.sort((a, b) => b.weight - a.weight);
}
