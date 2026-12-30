import React from 'react';
import { Trash2 } from 'lucide-react';
import type { buildPartyStatement, PartyBalance } from '../../features/finance/expenseLedger';
import { formatEuro } from '../../features/finance/financeMath';
import { IconButton, TABLE_HEAD, TABLE_ROW } from '../ui/kit';
import { BillingBadge, TD, TH, formatDay } from './financeUi';

type StatementRow = ReturnType<typeof buildPartyStatement>[number];

/** Where we stand with a party: four figures in one line, under a heading. */
export function BalanceFigures({ balance }: { balance: PartyBalance }) {
  const figures = [
    { label: 'Μας χρέωσε', value: balance.billed, tone: 'text-slate-900' },
    { label: 'Πληρώσαμε', value: balance.paid, tone: 'text-slate-900' },
    { label: 'Χρωστάμε', value: balance.balance, tone: 'text-slate-900' },
    { label: 'Έπρεπε να πληρωθούν', value: balance.overdue, tone: balance.overdue > 0.01 ? 'text-amber-700' : 'text-slate-500' },
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-100 px-5 py-4 sm:grid-cols-4">
      {figures.map(({ label, value, tone }) => (
        <div key={label}>
          <dt className="text-xs text-slate-500">{label}</dt>
          <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${tone}`}>{formatEuro(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Κινήσεις: charges, payments and running balance. Expense rows open when `onOpenExpense` is given. */
export function PartyStatementTable({ rows, onOpenExpense, onRemovePayment }: { rows: readonly StatementRow[]; onOpenExpense?: (expenseId: string) => void; onRemovePayment?: (paymentId: string) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-xl text-sm">
        <thead>
          <tr className={TABLE_HEAD}>
            <th className={TH}>Ημερομηνία</th>
            <th className={TH}>Τι έγινε</th>
            <th className={TH}>Τ/Χ</th>
            <th className={`${TH} text-right`}>Μας χρέωσε</th>
            <th className={`${TH} text-right`}>Πληρώσαμε</th>
            <th className={`${TH} text-right`}>Χρωστούσαμε</th>
            {onRemovePayment ? <th className={TH}><span className="sr-only">Ενέργειες</span></th> : null}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const open = row.kind === 'expense' && onOpenExpense ? () => onOpenExpense(row.refId) : undefined;
            return (
              <tr key={`${row.kind}-${row.refId}`} onClick={open} className={`${TABLE_ROW} ${open ? 'cursor-pointer' : ''}`}>
                <td className={`${TD} whitespace-nowrap tabular-nums text-slate-500`}>{formatDay(row.date)}</td>
                <td className={`w-full max-w-0 ${TD}`}>
                  {open ? (
                    <button type="button" onClick={(event) => { event.stopPropagation(); open(); }} className="block max-w-full truncate text-left font-medium text-slate-900">{row.label}</button>
                  ) : <span className="block truncate text-slate-800">{row.label}</span>}
                </td>
                <td className={TD}><BillingBadge billing={row.billing} compact /></td>
                <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-800`}>{row.debit ? formatEuro(row.debit) : ''}</td>
                <td className={`${TD} whitespace-nowrap text-right tabular-nums text-emerald-700`}>{row.credit ? formatEuro(row.credit) : ''}</td>
                <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900`}>{formatEuro(row.balance)}</td>
                {onRemovePayment ? <td className="py-1 pr-3">{row.kind === 'payment' ? <IconButton icon={Trash2} label="Διαγραφή πληρωμής" size="sm" danger onClick={() => onRemovePayment(row.refId)} /> : null}</td> : null}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
