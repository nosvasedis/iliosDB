import { useOpenRequest } from '../../features/navigation/openRequest';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, Camera, CheckCircle2, ChevronDown, Info, Wallet } from 'lucide-react';
import type { GlobalSettings, Product } from '../../types';
import MobileScreenHeader from '../mobile/MobileScreenHeader';
import IliosLoader from '../ui/IliosLoader';
import PageErrorState from '../ui/PageErrorState';
import { Button, MetricStrip, SegmentedControl } from '../ui/kit';
import { useFinanceHub } from '../../hooks/api/useFinanceHub';
import { formatEuro, inPeriod, resolvePeriod, toIsoDate, type FinancePeriodPreset } from '../../features/finance/financeMath';
import BookedResourceQuantitiesPanel from './BookedResourceQuantitiesPanel';
import type { OrderIncome } from '../../features/finance/incomeLedger';
import ExpenseEditor from './ExpenseEditor';
import ResourceQuantitiesPanel from './ResourceQuantitiesPanel';
import { ReceiptModal } from './IncomeModals';
import { BillingPair, BillingToggle, EmptyNote, formatDay } from './financeUi';
import type { FinanceBilling } from '../../features/finance/types';

const TONES = {
  good: { icon: CheckCircle2, tone: 'text-emerald-700' },
  warn: { icon: AlertTriangle, tone: 'text-amber-700' },
  bad: { icon: AlertTriangle, tone: 'text-red-700' },
  info: { icon: Info, tone: 'text-sky-700' },
};

const LIST = 'divide-y divide-slate-100 border-y border-slate-200 bg-white';
const LIST_TITLE = 'px-4 pb-2 text-base font-semibold text-slate-900';

/** Phone view: the numbers that matter, quick expense with camera, quick είσπραξη. */
export default function MobileFinance({ products, settings, onOpenAnalytics }: { products: Product[]; settings?: GlobalSettings | null; onOpenAnalytics: () => void }) {
  const [preset, setPreset] = useState<FinancePeriodPreset>('month');
  const [billingFilter, setBillingFilter] = useState<FinanceBilling | 'all'>('all');
  const [addingExpense, setAddingExpense] = useState(false);
  const [receiptFor, setReceiptFor] = useState<OrderIncome | null>(null);
  const period = resolvePeriod(preset, toIsoDate(new Date()));
  const hub = useFinanceHub({ products, settings, period, billingFilter });
  const derived = hub.derived;
  useOpenRequest('receipt', !!derived, ({ orderId }) => {
    const income = derived?.orderIncome.find((row) => row.order.id === orderId);
    if (income) setReceiptFor(income);
  });
  const purchaseExpenses = useMemo(() => (hub.workspace?.expenses || []).filter((expense) => inPeriod(expense.expense_date, period) && (billingFilter === 'all' || expense.billing === billingFilter)), [hub.workspace?.expenses, period.from, period.to, billingFilter]);

  const owed = derived?.orderIncome
    .filter((income) => income.outstanding.T + income.outstanding.X > 0.01)
    .sort((a, b) => b.daysOverdue - a.daysOverdue)
    .slice(0, 12) || [];

  const result = derived ? derived.receiptSummary.total - derived.expenseSummary.total : 0;

  return (
    <div className="min-h-full bg-slate-50 pb-6">
      <MobileScreenHeader icon={Wallet} title="Οικονομικός Έλεγχος" />

      <div className="flex items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-3">
        <SegmentedControl<FinancePeriodPreset>
          label="Διάρκεια περιόδου"
          className="min-w-0 shrink! [&>button]:h-9! [&>button]:px-2.5!"
          value={preset}
          options={[{ value: 'month', label: 'Μήνας' }, { value: 'quarter', label: 'Τρίμηνο' }, { value: 'year', label: 'Έτος' }]}
          onChange={setPreset}
        />
        <div className="shrink-0 [&_button]:h-9! [&_button]:px-2.5!"><BillingToggle value={billingFilter} onChange={setBillingFilter} allowAll /></div>
      </div>

      <div className="space-y-6 pt-4">
        <div className="flex gap-2 px-4">
          <Button variant="primary" size="lg" icon={Camera} className="flex-1" disabled={!hub.workspace} onClick={() => setAddingExpense(true)}>Νέο έξοδο</Button>
          <Button size="lg" icon={BarChart3} className="px-4" onClick={onOpenAnalytics}>Αναλύσεις</Button>
        </div>

        {hub.error ? (
          <PageErrorState className="mx-4" title="Ο Οικονομικός Έλεγχος δεν φορτώθηκε" message={(hub.error as Error).message} onRetry={hub.refetch} />
        ) : !derived || !hub.workspace ? (
          <div className="flex justify-center py-16"><IliosLoader /></div>
        ) : (
          <>
            <MetricStrip
              label="Βασικά μεγέθη περιόδου"
              className="mx-4"
              items={[
                { id: 'income', label: 'Εισπράξεις', value: formatEuro(derived.receiptSummary.total, 0), hint: <BillingPair t={derived.receiptSummary.byBilling.T} x={derived.receiptSummary.byBilling.X} /> },
                { id: 'expenses', label: 'Έξοδα', value: formatEuro(derived.expenseSummary.total, 0), hint: <BillingPair t={derived.expenseSummary.byBilling.T} x={derived.expenseSummary.byBilling.X} /> },
                { id: 'result', label: 'Αποτέλεσμα', value: formatEuro(result, 0), tone: Math.abs(result) < 0.5 ? 'neutral' : result > 0 ? 'success' : 'danger' },
                { id: 'receivables', label: 'Απαιτήσεις', value: formatEuro(derived.customerBalances.reduce((sum, balance) => sum + Math.max(0, balance.total), 0), 0) },
              ]}
            />

            {derived.insights.length > 0 && (
              <ul aria-label="Επισημάνσεις" className={LIST}>
                {derived.insights.slice(0, 4).map((insight) => {
                  const { icon: Icon, tone } = TONES[insight.tone];
                  return (
                    <li key={insight.id} className="flex items-start gap-3 px-4 py-3">
                      <Icon size={18} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden />
                      <div className="min-w-0"><div className="text-sm font-semibold text-slate-900">{insight.title}</div><div className="text-xs text-slate-500">{insight.detail}</div></div>
                    </li>
                  );
                })}
              </ul>
            )}

            <section>
              <h2 className={LIST_TITLE}>Οφειλές πελατών</h2>
              <div className={LIST}>
                {owed.length === 0 ? <EmptyNote title="Καμία ανοιχτή οφειλή" /> : owed.map((income) => (
                  <button key={income.order.id} type="button" onClick={() => setReceiptFor(income)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-slate-50">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{income.customerName}</span>
                      <span className="block truncate text-xs text-slate-500">
                        {income.order.id}{income.daysOverdue > 0 ? <span className="font-semibold text-red-700"> · {income.daysOverdue} ημ. καθυστέρηση</span> : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-base font-semibold tabular-nums text-slate-900">{formatEuro(income.outstanding.T + income.outstanding.X, 0)}</span>
                      <BillingPair t={income.outstanding.T} x={income.outstanding.X} className="text-xs font-medium" />
                    </span>
                  </button>
                ))}
              </div>
            </section>

            <section>
              <h2 className={LIST_TITLE}>Επόμενες κινήσεις</h2>
              <div className={LIST}>
                {derived.forecast.events.length === 0 ? <EmptyNote title="Τίποτα προγραμματισμένο" /> : derived.forecast.events.slice(0, 8).map((event, index) => (
                  <div key={`${event.label}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">{event.label}</span>
                      <span className={`text-xs ${event.overdue ? 'font-semibold text-red-700' : 'text-slate-500'}`}>{event.overdue ? 'Ληξιπρόθεσμο' : formatDay(event.date)}</span>
                    </span>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${event.kind === 'collection' ? 'text-emerald-700' : 'text-slate-900'}`}>{event.kind === 'collection' ? '+' : '−'}{formatEuro(event.amount, 0)}</span>
                  </div>
                ))}
              </div>
            </section>

            <div className="px-4">
              {hub.resourcesError
                ? <PageErrorState title="Δεν φορτώθηκαν οι ποσότητες υλικών" message="Ελέγξτε τη σύνδεση και δοκιμάστε ξανά." onRetry={hub.refetchResources} />
                : hub.resourcesLoading
                  ? <p className="py-3 text-sm text-slate-500" role="status">Φόρτωση ποσοτήτων υλικών…</p>
                  : <ResourceQuantitiesPanel realized={hub.resourceQuantities.realized} backlog={hub.resourceQuantities.backlog} periodLabel={`${formatDay(period.from)} – ${formatDay(period.to)}`} note="Οι φυσικές ποσότητες περιλαμβάνουν Χ και Τ, ανεξάρτητα από το φίλτρο ποσών." />}
            </div>

            <details className="group px-4">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-base font-semibold text-slate-900">
                Ποσότητες καταγεγραμμένων αγορών
                <ChevronDown size={18} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <BookedResourceQuantitiesPanel expenses={purchaseExpenses} categories={hub.workspace.categories} materials={hub.materials} products={products} periodLabel={`${formatDay(period.from)} – ${formatDay(period.to)} · τρέχον φίλτρο Χ/Τ`} />
            </details>
          </>
        )}
      </div>

      {addingExpense && hub.workspace && <ExpenseEditor workspace={hub.workspace} parties={hub.parties} settings={settings} onClose={() => setAddingExpense(false)} />}
      {receiptFor && <ReceiptModal income={receiptFor} onClose={() => setReceiptFor(null)} />}
    </div>
  );
}
