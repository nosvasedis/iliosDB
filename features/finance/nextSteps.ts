import type { Supplier } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import type { OpenExpense, PartyBalance } from './expenseLedger';
import type { SellerCommission } from './commissions';
import { addDays, dateOnly, daysBetween, roundMoney } from './financeMath';
import type { CustomerBalance } from './incomeLedger';
import type { FinanceInsight } from './insights';
import type { FinanceExpense, ProductionStageAssignment } from './types';

export type NextStepAction =
  | { kind: 'write-bill'; expenseId: string }
  | { kind: 'pay-party'; partyId: string }
  | { kind: 'pay-bill'; expenseId: string }
  | { kind: 'charge-work'; partyId: string }
  | { kind: 'commissions' }
  | { kind: 'review-customers' };

export interface NextStep {
  id: string;
  /** late: its day has passed · soon: this week · calm: whenever there is time. */
  urgency: 'late' | 'soon' | 'calm';
  title: string;
  detail: string;
  amount?: number;
  /** The amount is an estimate. */
  approximate?: boolean;
  actionLabel: string;
  action: NextStepAction;
}

/** Insights that say the same thing as a step; the page shows the step. */
const INSIGHTS_COVERED_BY_STEPS: ReadonlySet<string> = new Set(['overdue-payables', 'unbilled-work', 'expected-bills', 'commissions', 'overdue-customers']);

/** The insights worth reading next to the steps: nothing said twice, neither by a step nor by a category and its only child. */
export function insightsBesideSteps(insights: readonly FinanceInsight[], limit: number): FinanceInsight[] {
  return insights
    .filter((insight, index) => !INSIGHTS_COVERED_BY_STEPS.has(insight.id) && !insights.slice(index + 1).some((later) => later.detail === insight.detail))
    .slice(0, limit);
}

const SOON_DAYS = 7;
const URGENCY_ORDER = { late: 0, soon: 1, calm: 2 };

/** What one would pay today: the late bills, else those of this week, else all. The payment window ticks the same ones. */
export function billsToPayFirst(open: readonly OpenExpense[], today: string): OpenExpense[] {
  const late = open.filter((row) => row.dueDate < today);
  if (late.length > 0) return late;
  const soon = open.filter((row) => row.dueDate <= addDays(today, SOON_DAYS));
  return soon.length > 0 ? soon : [...open];
}

function dayPhrase(date: string, today: string): string {
  const days = daysBetween(today, date);
  if (days === 0) return 'λήγει σήμερα';
  if (days === 1) return 'λήγει αύριο';
  if (days > 1) return `λήγει σε ${days} μέρες`;
  return days === -1 ? 'έληξε χθες' : `έληξε πριν από ${-days} μέρες`;
}

/**
 * «Τι μένει να κάνετε»: everything that waits for us, each with the one button that finishes it.
 * Customer balances are only ever «προς έλεγχο»: a missing receipt is not proof of a debt.
 */
export function buildNextSteps(params: {
  expenses: readonly FinanceExpense[];
  partyBalances: readonly PartyBalance[];
  billsWithoutParty: readonly OpenExpense[];
  customerBalances: readonly CustomerBalance[];
  commissions: readonly SellerCommission[];
  assignments: readonly ProductionStageAssignment[];
  parties: readonly Supplier[];
  today: string;
}): NextStep[] {
  const { today } = params;
  const horizon = addDays(today, SOON_DAYS);
  const steps: NextStep[] = [];

  params.expenses
    .filter((expense) => expense.status === 'expected' && dateOnly(expense.expense_date) <= horizon)
    .forEach((expense) => {
      const date = dateOnly(expense.expense_date);
      steps.push({
        id: `bill-${expense.id}`, urgency: date <= today ? 'late' : 'soon',
        title: expense.description || 'Τακτικός λογαριασμός',
        detail: date <= today ? 'Μάλλον ήρθε. Γράψτε πόσο βγήκε.' : `Τον περιμένουμε, ${dayPhrase(date, today)}`,
        amount: expense.amount_gross, approximate: true, actionLabel: 'Γράψτε το ποσό', action: { kind: 'write-bill', expenseId: expense.id },
      });
    });

  params.partyBalances.forEach((balance) => {
    if (!balance.open.some((row) => row.dueDate <= horizon)) return;
    const rows = billsToPayFirst(balance.open, today);
    steps.push({
      id: `party-${balance.partyId}`, urgency: rows[0].dueDate < today ? 'late' : 'soon',
      title: balance.party?.name || 'Συνεργάτης χωρίς όνομα',
      detail: rows.length === 1
        ? `${rows[0].expense.description || 'Ένας λογαριασμός'}, ${dayPhrase(rows[0].dueDate, today)}`
        : `${formatCount(rows.length, 'λογαριασμός', 'λογαριασμοί')}, ο παλιότερος ${dayPhrase(rows[0].dueDate, today)}`,
      amount: roundMoney(rows.reduce((sum, row) => sum + row.open, 0)), actionLabel: 'Πληρωμή', action: { kind: 'pay-party', partyId: balance.partyId },
    });
  });

  params.billsWithoutParty.filter((row) => row.dueDate <= horizon).forEach((row) => {
    steps.push({
      id: `expense-${row.expense.id}`, urgency: row.dueDate < today ? 'late' : 'soon',
      title: row.expense.description || row.expense.doc_ref || 'Απλήρωτο έξοδο',
      detail: `Απλήρωτο, ${dayPhrase(row.dueDate, today)}`,
      amount: row.open, actionLabel: 'Πληρωμή', action: { kind: 'pay-bill', expenseId: row.expense.id },
    });
  });

  const work = new Map<string, number>();
  params.assignments.filter((assignment) => !assignment.statement_id).forEach((assignment) => work.set(assignment.party_id, (work.get(assignment.party_id) || 0) + 1));
  work.forEach((count, partyId) => {
    steps.push({
      id: `work-${partyId}`, urgency: 'calm',
      title: params.parties.find((party) => party.id === partyId)?.name || 'Συνεργάτης χωρίς όνομα',
      detail: `${formatCount(count, 'δουλειά δεν έχει', 'δουλειές δεν έχουν')} χρεωθεί ακόμη`,
      actionLabel: 'Υπολογισμός', action: { kind: 'charge-work', partyId },
    });
  });

  const owed = params.commissions.filter((commission) => commission.owed > 1);
  if (owed.length > 0) {
    steps.push({
      id: 'commissions', urgency: 'calm', title: 'Προμήθειες πλασιέ',
      detail: owed.slice(0, 3).map((commission) => commission.sellerName).join(', '),
      amount: roundMoney(owed.reduce((sum, commission) => sum + commission.owed, 0)), actionLabel: 'Δείτε τις', action: { kind: 'commissions' },
    });
  }

  const old = params.customerBalances.filter((balance) => balance.total > 1 && balance.aging.d90 + balance.aging.d90plus > 0.01);
  if (old.length > 0) {
    steps.push({
      id: 'customers', urgency: 'calm', title: 'Υπόλοιπα πελατών άνω των 60 ημερών',
      detail: `${formatCount(old.length, 'πελάτης', 'πελάτες')} προς έλεγχο. Μήπως λείπει κάποια είσπραξη;`,
      amount: roundMoney(old.reduce((sum, balance) => sum + balance.aging.d90 + balance.aging.d90plus, 0)), actionLabel: 'Έλεγχος', action: { kind: 'review-customers' },
    });
  }

  return steps.sort((a, b) => URGENCY_ORDER[a.urgency] - URGENCY_ORDER[b.urgency] || (b.amount || 0) - (a.amount || 0));
}
