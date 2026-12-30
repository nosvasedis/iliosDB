import type { OpenExpense, PartyBalance } from '../../features/finance/expenseLedger';
import { formatEuro, roundMoney } from '../../features/finance/financeMath';
import type { FinanceBilling } from '../../features/finance/types';
import { billTarget, partyTarget, type PaymentTarget } from './PaymentModal';

export interface PayableRow {
  id: string;
  name: string;
  amount: number;
  late: number;
  note: string;
  target: PaymentTarget;
}

/** Whom we owe, partners and single bills alike, biggest amount first. */
export function payableRows(partyBalances: readonly PartyBalance[], billsWithoutParty: readonly OpenExpense[], billing: FinanceBilling | 'all', today: string): PayableRow[] {
  const row = (id: string, target: PaymentTarget): PayableRow => {
    const open = target.open.filter((item) => billing === 'all' || item.expense.billing === billing);
    const amount = roundMoney(open.reduce((sum, item) => sum + item.open, 0));
    const late = roundMoney(open.filter((item) => item.dueDate < today).reduce((sum, item) => sum + item.open, 0));
    const note = late <= 0.01 ? 'έχουμε χρόνο' : Math.abs(late - amount) < 0.01 ? 'έπρεπε να έχει πληρωθεί' : `${formatEuro(late, 0)} έπρεπε να έχουν πληρωθεί`;
    return { id, name: target.name, amount, late, note, target: { ...target, open } };
  };
  return [
    ...partyBalances.map((balance) => row(balance.partyId, partyTarget(balance))),
    ...billsWithoutParty.map((bill) => row(bill.expense.id, billTarget(bill))),
  ].filter((item) => item.amount > 0.01).sort((a, b) => b.amount - a.amount);
}
