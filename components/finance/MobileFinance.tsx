import React, { useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, CheckCircle2, ChevronDown, ChevronRight, HandCoins, Info, Lightbulb, Monitor, Plus, Wallet } from 'lucide-react';
import type { GlobalSettings, Product } from '../../types';
import { useOpenRequest } from '../../features/navigation/openRequest';
import { searchText } from '../../features/finance/expenseSuggestions';
import { formatCash, formatEuro, inPeriod, resolvePeriod, roundMoney, toIsoDate, type FinancePeriodPreset } from '../../features/finance/financeMath';
import { RECEIVABLES_NOTE, type CustomerBalance, type MoneyPair } from '../../features/finance/incomeLedger';
import { insightsBesideSteps, type NextStep } from '../../features/finance/nextSteps';
import { periodLabel, periodOpening } from '../../features/finance/periodLabels';
import type { FinanceBilling, FinanceExpense } from '../../features/finance/types';
import { useFinanceHub } from '../../hooks/api/useFinanceHub';
import { formatCount } from '../../utils/numberFormat';
import MobileScreenHeader from '../mobile/MobileScreenHeader';
import IliosLoader from '../ui/IliosLoader';
import PageErrorState from '../ui/PageErrorState';
import { Button, FilterChip, IconButton, MetricStrip, PageTabs, SearchField, SegmentedControl, StatusPill, StoryCard, Tip } from '../ui/kit';
import BookedResourceQuantitiesPanel from './BookedResourceQuantitiesPanel';
import FinanceWindows, { windowForStep, type FinanceWindow } from './FinanceWindows';
import NextStepsCard from './NextStepsCard';
import { cashSentence } from './OverviewTab';
import { payableRows } from './payables';
import PeriodBar from './PeriodBar';
import ResourceQuantitiesPanel from './ResourceQuantitiesPanel';
import { BillingBadge, BillingPair, CategoryGlyph, EmptyNote, formatDay } from './financeUi';
import { categoryColor, categoryIconKey } from '../../features/finance/categoryTree';

const TONES = {
  good: { icon: CheckCircle2, tone: 'text-emerald-700' },
  warn: { icon: AlertTriangle, tone: 'text-amber-700' },
  bad: { icon: AlertTriangle, tone: 'text-red-700' },
  info: { icon: Info, tone: 'text-sky-700' },
};

const LIST = 'divide-y divide-slate-100 border-y border-slate-200 bg-white';
const LIST_TITLE = 'px-4 pb-2 font-display text-lg font-bold text-slate-900';
const ROW = 'flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-slate-50';
const PAGE = 40;

type Section = 'summary' | 'customers' | 'expenses' | 'payments';
const SECTIONS: Array<{ value: Section; label: string }> = [
  { value: 'summary', label: 'Σύνοψη' }, { value: 'customers', label: 'Πελάτες' }, { value: 'expenses', label: 'Έξοδα' }, { value: 'payments', label: 'Χρωστάμε' },
];

/** These need a whole screen (rate cards, sellers), so the phone only mentions them. */
const isDesktopStep = ({ action }: NextStep) => action.kind === 'charge-work' || action.kind === 'commissions';

/** Phone view: what happened, what to do next, and three guided actions always within reach. */
export default function MobileFinance({ products, settings, onOpenAnalytics }: { products: Product[]; settings?: GlobalSettings | null; onOpenAnalytics: () => void }) {
  const today = toIsoDate(new Date());
  const [section, setSection] = useState<Section>('summary');
  const [preset, setPreset] = useState<FinancePeriodPreset>('month');
  const [anchor, setAnchor] = useState(today);
  const [billingFilter, setBillingFilter] = useState<FinanceBilling | 'all'>('all');
  const [open, setOpen] = useState<FinanceWindow | null>(null);
  const [search, setSearch] = useState('');
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const period = resolvePeriod(preset, anchor);
  const hub = useFinanceHub({ products, settings, period, billingFilter });
  const { derived, workspace } = hub;
  const ready = Boolean(derived && workspace);

  useOpenRequest('receipt', ready && !hub.isLoading, ({ orderId }) => {
    const income = derived?.orderIncome.find((row) => row.order.id === orderId);
    if (income) setOpen({ kind: 'receipt', income });
  });

  const pick = (pair: MoneyPair) => (billingFilter === 'all' ? roundMoney(Math.max(0, pair.T) + Math.max(0, pair.X)) : Math.max(0, pair[billingFilter]));
  const periodExpenses = useMemo(
    () => (workspace?.expenses || []).filter((expense) => inPeriod(expense.expense_date, period) && (billingFilter === 'all' || expense.billing === billingFilter)),
    [workspace?.expenses, period.from, period.to, billingFilter],
  );
  const goTo = (next: Section) => {
    setSection(next);
    setSearch('');
    setShown(PAGE);
  };
  const act = (step: NextStep) => {
    if (step.action.kind === 'review-customers') goTo('customers');
    else if (workspace && derived) setOpen(windowForStep(step, workspace.expenses, derived.partyBalances, derived.openBills));
  };

  const term = searchText(search);
  const customers: CustomerBalance[] = (derived?.customerBalances || [])
    .filter((balance) => (term ? searchText(balance.customerName).includes(term) || balance.orders.some((income) => searchText(income.order.id).includes(term)) : pick(balance.balance) > 0.01))
    .sort((a, b) => pick(b.balance) - pick(a.balance));
  const customersTotal = (derived?.customerBalances || []).reduce((sum, balance) => sum + pick(balance.balance), 0);
  const payables = derived ? payableRows(derived.partyBalances, derived.billsWithoutParty, billingFilter, today) : [];
  const payablesTotal = payables.reduce((sum, row) => sum + row.amount, 0);

  const partyName = (expense: FinanceExpense) => hub.parties.find((party) => party.id === expense.party_id)?.name;
  const categoryName = (expense: FinanceExpense) => workspace?.categories.find((category) => category.id === expense.category_id)?.name;
  // Unpaid bills are shown whatever their month: the question there is what is left to pay.
  const expenses = section !== 'expenses' ? [] : (onlyOpen ? (workspace?.expenses || []).filter((expense) => derived?.openBills.has(expense.id) && (billingFilter === 'all' || expense.billing === billingFilter)) : periodExpenses.filter((expense) => expense.status !== 'expected'))
    .filter((expense) => !term || searchText([expense.description, expense.doc_ref, partyName(expense), categoryName(expense)].filter(Boolean).join(' ')).includes(term))
    .sort((a, b) => b.expense_date.localeCompare(a.expense_date));
  const expected = (workspace?.expenses || []).filter((expense) => expense.status === 'expected').sort((a, b) => a.expense_date.localeCompare(b.expense_date));

  const steps = (derived?.nextSteps || []).filter((step) => !isDesktopStep(step));
  const desktopSteps = (derived?.nextSteps || []).filter(isDesktopStep);
  const notices = insightsBesideSteps(derived?.insights || [], 3);
  const showsPeriod = section === 'summary' || (section === 'expenses' && !onlyOpen);

  return (
    <div className="min-h-full bg-slate-50 pb-8">
      <MobileScreenHeader icon={Wallet} title="Έσοδα & έξοδα" right={<IconButton icon={BarChart3} label="Στατιστικά" onClick={onOpenAnalytics} />} />

      <div className="grid grid-cols-3 gap-2 px-4 pt-4">
        <Button size="lg" icon={HandCoins} className="px-1!" disabled={!ready} onClick={() => setOpen({ kind: 'receipt' })}>Είσπραξη</Button>
        <Button size="lg" icon={Wallet} className="px-1!" disabled={!ready} onClick={() => setOpen({ kind: 'payment' })}>Πληρωμή</Button>
        <Button size="lg" variant="primary" icon={Plus} className="px-1!" disabled={!ready} onClick={() => setOpen({ kind: 'expense' })}>Έξοδο</Button>
      </div>

      <div className="mt-3 px-4"><PageTabs<Section> value={section} options={SECTIONS} onChange={goTo} label="Ενότητες" /></div>

      <div className="space-y-5 pt-4">
        <div className="space-y-2 px-4">
          {showsPeriod ? <PeriodBar compact preset={preset} anchor={anchor} today={today} onPreset={setPreset} onAnchor={setAnchor} /> : null}
          <SegmentedControl<FinanceBilling | 'all'>
            label="Με ή χωρίς παραστατικό"
            className="flex! w-full [&>button]:min-h-10 [&>button]:flex-1"
            value={billingFilter}
            onChange={setBillingFilter}
            options={[{ value: 'all', label: 'Όλα' }, { value: 'T', label: 'Τιμολόγιο' }, { value: 'X', label: 'Μετρητά' }]}
          />
        </div>

        {hub.error ? (
          <PageErrorState className="mx-4" title="Τα έσοδα και έξοδα δεν φόρτωσαν" message={(hub.error as Error).message} onRetry={hub.refetch} />
        ) : hub.isLoading || !derived || !workspace ? (
          <div className="flex justify-center py-16"><IliosLoader /></div>
        ) : null}

        {ready && !hub.isLoading && derived && workspace && section === 'summary' ? (
          <>
            <div className="px-4">
              <StoryCard
                title={cashSentence(periodOpening(preset, anchor, today), derived.cash.net, derived.receiptSummary.total === 0 && derived.cash.paid === 0 && derived.expenseSummary.total === 0)}
                detail="Μετράμε μόνο όσα έχετε γράψει."
              />
            </div>
            <MetricStrip
              label="Καταχωρισμένη ταμειακή κίνηση"
              className="mx-4"
              items={[
                { id: 'income', label: 'Εισπράξεις', value: formatCash(derived.receiptSummary.total), hint: <BillingPair t={derived.receiptSummary.byBilling.T} x={derived.receiptSummary.byBilling.X} /> },
                { id: 'expenses', label: 'Πληρωμές', value: formatCash(derived.cash.paid), hint: <BillingPair t={derived.cash.byBilling.T} x={derived.cash.byBilling.X} /> },
                { id: 'result', label: 'Ταμειακή μεταβολή', value: formatCash(derived.cash.net), tone: derived.cash.net === 0 ? 'neutral' : derived.cash.net > 0 ? 'success' : 'danger', hint: `Καταχωρισμένα έξοδα (πληρωμένα ή μη): ${formatCash(derived.expenseSummary.total)}` },
                { id: 'payables', label: 'Χρωστάμε', value: formatEuro(payablesTotal, 0), hint: 'σε όλους μαζί, σήμερα' },
              ]}
            />

            <div className="space-y-2 px-4">
              <NextStepsCard steps={steps} onAct={act} />
              {desktopSteps.length > 0 ? <p className="flex items-start gap-2 px-1 text-xs text-slate-500"><Monitor size={14} className="mt-0.5 shrink-0" aria-hidden />Στον υπολογιστή σας περιμένουν και: {desktopSteps.map((step) => step.title).join(', ')}.</p> : null}
            </div>

            <section>
              <button type="button" onClick={() => goTo('customers')} className={`${ROW} border-y border-slate-200 bg-white`}>
                <span className="min-w-0 flex-1 text-sm font-semibold text-slate-900">Υπόλοιπα πελατών προς έλεγχο</span>
                <span className="text-base font-semibold tabular-nums text-slate-900">{formatEuro(customersTotal, 0)}</span>
                <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
              </button>
              {customersTotal > 0.01 ? <p className="px-4 pt-2 text-xs text-slate-500">{RECEIVABLES_NOTE}</p> : null}
            </section>

            {notices.length > 0 ? (
              <section>
                <h2 className={LIST_TITLE}>Καλό είναι να ξέρετε</h2>
                <ul className={LIST}>
                  {notices.map((insight) => {
                    const { icon: Icon, tone } = TONES[insight.tone];
                    return (
                      <li key={insight.id} className="flex items-start gap-3 px-4 py-3">
                        <Icon size={18} className={`mt-0.5 shrink-0 ${tone}`} aria-hidden />
                        <div className="min-w-0"><div className="text-sm font-semibold text-slate-900">{insight.title}</div><div className="text-xs text-slate-500">{insight.detail}</div></div>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            <section>
              <h2 className={LIST_TITLE}>Τι περιμένουμε στο τρίμηνο</h2>
              <div className={LIST}>
                {derived.forecast.events.length === 0 ? <EmptyNote title="Δεν περιμένουμε κάτι σύντομα" /> : derived.forecast.events.slice(0, 8).map((event, index) => (
                  <div key={`${event.label}-${index}`} className="flex items-center gap-3 px-4 py-2.5">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-slate-900">{event.label}</span>
                      <span className={`text-xs ${event.overdue && event.kind !== 'collection' ? 'text-amber-700' : 'text-slate-500'}`}>{event.kind === 'collection' ? `Πιθανή είσπραξη · ${event.overdue ? 'προς έλεγχο' : formatDay(event.date)}` : event.overdue ? 'έπρεπε να έχει πληρωθεί' : formatDay(event.date)}</span>
                    </span>
                    <span className={`shrink-0 text-sm font-semibold tabular-nums ${event.kind === 'collection' ? 'text-emerald-700' : 'text-slate-900'}`}>{event.kind === 'collection' ? '+' : '−'}{formatEuro(event.amount, 0)}</span>
                  </div>
                ))}
              </div>
            </section>

            <details className="group px-4">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-base font-semibold text-slate-900">
                Πέτρες και υλικά
                <ChevronDown size={18} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="space-y-4">
                {hub.resourcesError
                  ? <PageErrorState title="Οι ποσότητες υλικών δεν φόρτωσαν" message="Ελέγξτε τη σύνδεση και δοκιμάστε ξανά." onRetry={hub.refetchResources} />
                  : hub.resourcesLoading
                    ? <p className="py-3 text-sm text-slate-500" role="status">Φόρτωση ποσοτήτων υλικών…</p>
                    : <ResourceQuantitiesPanel realized={hub.resourceQuantities.realized} backlog={hub.resourceQuantities.backlog} periodLabel={periodLabel(preset, anchor)} note="Μετράνε όλα τα κομμάτια, με τιμολόγιο ή μετρητά." />}
                {periodExpenses.some((expense) => expense.lines.length > 0) ? <BookedResourceQuantitiesPanel expenses={periodExpenses} categories={workspace.categories} materials={hub.materials} products={products} periodLabel={periodLabel(preset, anchor)} /> : null}
              </div>
            </details>
          </>
        ) : null}

        {ready && !hub.isLoading && derived && section === 'customers' ? (
          <section className="space-y-3">
            <div className="space-y-3 px-4">
              <SearchField size="lg" value={search} onChange={setSearch} label="Αναζήτηση πελάτη" placeholder="Όνομα πελάτη ή παραγγελία…" />
              {customers.length > 0 ? <Tip icon={Lightbulb}>{RECEIVABLES_NOTE}</Tip> : null}
            </div>
            <div className={LIST}>
              {customers.length === 0 ? <EmptyNote title={term ? `Δεν βρέθηκε «${search.trim()}»` : 'Δεν προκύπτει υπόλοιπο από τις καταχωρίσεις'} /> : customers.slice(0, shown).map((balance) => (
                <button key={balance.customerId} type="button" onClick={() => setOpen({ kind: 'receipt', balance })} aria-label={`Είσπραξη από ${balance.customerName}`} className={ROW}>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{balance.customerName}</span>
                    <span className="block truncate text-xs text-slate-500">{formatCount(balance.orders.length, 'παραγγελία', 'παραγγελίες')}{balance.lastReceiptAt ? ` · πλήρωσε ${formatDay(balance.lastReceiptAt)}` : ''}</span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-base font-semibold tabular-nums text-slate-900">{formatEuro(pick(balance.balance), 0)}</span>
                    {balance.balance.T > 0.01 && balance.balance.X > 0.01 ? <BillingPair t={balance.balance.T} x={balance.balance.X} className="text-xs font-medium" /> : null}
                  </span>
                  <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                </button>
              ))}
            </div>
            {customers.length > shown ? <div className="px-4"><Button size="lg" className="w-full" onClick={() => setShown(shown + PAGE)}>Δείτε περισσότερους</Button></div> : null}
          </section>
        ) : null}

        {ready && !hub.isLoading && derived && workspace && section === 'expenses' ? (
          <section className="space-y-3">
            <div className="space-y-3 px-4">
              <SearchField size="lg" value={search} onChange={setSearch} label="Αναζήτηση εξόδου" placeholder="Περιγραφή ή συνεργάτης…" />
              <FilterChip active={onlyOpen} count={derived.openBills.size || undefined} onClick={() => { setOnlyOpen(!onlyOpen); setShown(PAGE); }}>Μόνο απλήρωτα</FilterChip>
            </div>
            <div className={LIST}>
              {expenses.length === 0 ? (
                <EmptyNote
                  title={term ? `Δεν βρέθηκε «${search.trim()}»` : onlyOpen ? 'Δεν υπάρχει κάτι απλήρωτο' : 'Δεν γράψαμε έξοδα σε αυτό το διάστημα'}
                  action={term || onlyOpen ? null : <Button size="lg" icon={Plus} className="mt-2" onClick={() => setOpen({ kind: 'expense' })}>Γράψτε ένα έξοδο</Button>}
                />
              ) : expenses.slice(0, shown).map((expense) => {
                const bill = derived.openBills.get(expense.id);
                return (
                  <button key={expense.id} type="button" onClick={() => setOpen({ kind: 'expense', initial: expense })} className={ROW}>
                    <CategoryGlyph icon={categoryIconKey(expense.category_id, workspace.categories)} color={categoryColor(expense.category_id, workspace.categories)} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{expense.description || partyName(expense) || categoryName(expense) || 'Έξοδο'}</span>
                      <span className="block truncate text-xs text-slate-500">{formatDay(expense.expense_date)}{categoryName(expense) ? ` · ${categoryName(expense)}` : ''}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="flex items-center justify-end gap-1.5 text-base font-semibold tabular-nums text-slate-900">{formatEuro(expense.amount_gross)}<BillingBadge billing={expense.billing} compact /></span>
                      {bill ? <StatusPill tone="warning" className="h-5">{bill.open < expense.amount_gross - 0.01 ? `μένουν ${formatEuro(bill.open)}` : 'Απλήρωτο'}</StatusPill> : null}
                    </span>
                  </button>
                );
              })}
            </div>
            {expenses.length > shown ? <div className="px-4"><Button size="lg" className="w-full" onClick={() => setShown(shown + PAGE)}>Δείτε περισσότερα</Button></div> : null}
          </section>
        ) : null}

        {ready && !hub.isLoading && section === 'payments' ? (
          <>
            <section>
              <h2 className={`${LIST_TITLE} flex items-baseline justify-between gap-3`}>Χρωστάμε <span className="tabular-nums">{formatEuro(payablesTotal, 0)}</span></h2>
              <div className={LIST}>
                {payables.length === 0 ? <EmptyNote icon={CheckCircle2} title="Δεν χρωστάμε σε κανέναν" /> : payables.map((row) => (
                  <button key={row.id} type="button" onClick={() => setOpen({ kind: 'payment', target: row.target })} aria-label={`Πληρωμή: ${row.name}`} className={ROW}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{row.name}</span>
                      <span className={`block text-xs ${row.late > 0.01 ? 'text-amber-700' : 'text-slate-500'}`}>{row.note}</span>
                    </span>
                    <span className="text-base font-semibold tabular-nums text-slate-900">{formatEuro(row.amount, 0)}</span>
                    <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                  </button>
                ))}
              </div>
            </section>
            {expected.length > 0 ? (
              <section>
                <h2 className={LIST_TITLE}>Λογαριασμοί που περιμένουμε</h2>
                <div className={LIST}>
                  {expected.map((expense) => (
                    <button key={expense.id} type="button" onClick={() => setOpen({ kind: 'expense', initial: expense })} className={ROW}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">{expense.description || 'Τακτικός λογαριασμός'}</span>
                        <span className={`block text-xs ${expense.expense_date <= today ? 'text-amber-700' : 'text-slate-500'}`}>{expense.expense_date <= today ? 'μάλλον ήρθε, γράψτε το ποσό' : formatDay(expense.expense_date)}</span>
                      </span>
                      <span className="text-base tabular-nums text-slate-600">~{formatEuro(expense.amount_gross, 0)}</span>
                      <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                    </button>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}
      </div>

      {workspace && derived ? (
        <FinanceWindows
          window={open}
          onClose={() => setOpen(null)}
          workspace={workspace}
          parties={hub.parties}
          settings={settings}
          partyBalances={derived.partyBalances}
          billsWithoutParty={derived.billsWithoutParty}
          customerBalances={derived.customerBalances}
          customers={hub.customers}
          legalDocuments={[]}
        />
      ) : null}
    </div>
  );
}
