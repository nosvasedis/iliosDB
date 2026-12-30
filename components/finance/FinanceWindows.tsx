import React from 'react';
import type { Customer, GlobalSettings, LegalDocument, Supplier } from '../../types';
import type { OpenExpense, PartyBalance } from '../../features/finance/expenseLedger';
import type { CustomerBalance, OrderIncome } from '../../features/finance/incomeLedger';
import type { NextStep } from '../../features/finance/nextSteps';
import type { FinanceExpense, FinanceRecurring, FinanceWorkspace } from '../../features/finance/types';
import ExpenseEditor from './ExpenseEditor';
import PaymentModal, { billTarget, partyTarget, type PaymentTarget } from './PaymentModal';
import ReceiptFlow from './ReceiptFlow';
import RecurringEditor from './RecurringEditor';

/** What the user is writing right now. Every screen asks for a window this way, so there is one of each. */
export type FinanceWindow =
  | { kind: 'expense'; initial?: Partial<FinanceExpense> }
  | { kind: 'receipt'; income?: OrderIncome; balance?: CustomerBalance }
  | { kind: 'payment'; target?: PaymentTarget }
  | { kind: 'recurring'; initial?: Partial<FinanceRecurring> };

export type OpenFinanceWindow = (window: FinanceWindow) => void;

/** The window that finishes a step of «Τι μένει να κάνετε», or null when the step is a whole screen's work. */
export function windowForStep({ action }: NextStep, expenses: readonly FinanceExpense[], partyBalances: readonly PartyBalance[], openBills: ReadonlyMap<string, OpenExpense>): FinanceWindow | null {
  if (action.kind === 'write-bill') {
    const initial = expenses.find((row) => row.id === action.expenseId);
    return initial ? { kind: 'expense', initial } : null;
  }
  if (action.kind === 'pay-party') {
    const balance = partyBalances.find((row) => row.partyId === action.partyId);
    return balance ? { kind: 'payment', target: partyTarget(balance) } : null;
  }
  if (action.kind === 'pay-bill') {
    const row = openBills.get(action.expenseId);
    return row ? { kind: 'payment', target: billTarget(row) } : null;
  }
  return null;
}

/** Everyone we may pay: those we owe first, then single bills, then the rest of the partners (advance payment). */
function paymentChoices(partyBalances: readonly PartyBalance[], bills: readonly OpenExpense[], parties: readonly Supplier[]): PaymentTarget[] {
  const known = new Set(partyBalances.map((balance) => balance.partyId));
  return [
    ...partyBalances.filter((balance) => balance.party).map((balance) => partyTarget(balance)),
    ...bills.map((row) => billTarget(row)),
    ...parties.filter((party) => !known.has(party.id) && party.is_active !== false).map((party): PaymentTarget => ({ partyId: party.id, name: party.name, party, open: [] })),
  ];
}

export default function FinanceWindows({ window: current, onClose, workspace, parties, settings, partyBalances, billsWithoutParty, customerBalances, customers, legalDocuments }: {
  window: FinanceWindow | null;
  onClose: () => void;
  workspace: FinanceWorkspace;
  parties: Supplier[];
  settings?: GlobalSettings | null;
  partyBalances: PartyBalance[];
  billsWithoutParty: OpenExpense[];
  customerBalances: CustomerBalance[];
  customers: Customer[];
  legalDocuments: LegalDocument[];
}) {
  if (!current) return null;
  if (current.kind === 'expense') return <ExpenseEditor workspace={workspace} parties={parties} settings={settings} initial={current.initial} onClose={onClose} />;
  if (current.kind === 'recurring') return <RecurringEditor workspace={workspace} parties={parties} initial={current.initial} onClose={onClose} />;
  if (current.kind === 'payment') return <PaymentModal target={current.target} choices={paymentChoices(partyBalances, billsWithoutParty, parties)} onClose={onClose} />;
  return <ReceiptFlow income={current.income} balance={current.balance} customerBalances={customerBalances} customers={customers} legalDocuments={legalDocuments} onClose={onClose} />;
}
