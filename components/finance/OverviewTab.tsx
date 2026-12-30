import React, { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Info, Lightbulb } from 'lucide-react';
import { buildCategoryTree, categoryColor, categoryIconKey } from '../../features/finance/categoryTree';
import type { CashflowForecast } from '../../features/finance/cashflowForecast';
import { type OpenExpense, type recordedCashMovement, summarizeExpenses, type ExpensePeriodSummary, type PartyBalance } from '../../features/finance/expenseLedger';
import { formatCash, formatEuro, monthLabel, resolvePeriod } from '../../features/finance/financeMath';
import { RECEIVABLES_NOTE, summarizeReceipts, type CustomerBalance, type IncomePipeline, type MoneyPair, type ReceiptSummary } from '../../features/finance/incomeLedger';
import type { FinanceInsight, InsightTarget } from '../../features/finance/insights';
import { insightsBesideSteps, type NextStep } from '../../features/finance/nextSteps';
import type { FinanceBilling, FinanceWorkspace } from '../../features/finance/types';
import { AXIS_TICK, CHART, ChartTooltipBox, ChartTooltipLine } from '../dashboard/DashboardKit';
import { comparisonSentence } from '../../features/dashboard/periodStory';
import { formatCount } from '../../utils/numberFormat';
import { Button, StoryCard, Tip } from '../ui/kit';
import type { OpenFinanceWindow } from './FinanceWindows';
import NextStepsCard from './NextStepsCard';
import { payableRows } from './payables';
import { BillingPair, CategoryGlyph, EmptyNote, SectionCard, formatDay } from './financeUi';

const INCOME_COLOR = CHART.revenue;
const EXPENSE_COLOR = CHART.cost;

const compact = (value: number) => (Math.abs(value) >= 1000 ? `${Math.round(value / 100) / 10}k` : String(Math.round(value)));

function ChartTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <ChartTooltipBox title={label}>
      {payload.map((entry: any) => (
        <ChartTooltipLine key={entry.dataKey} color={entry.color} label={entry.name} value={formatEuro(entry.value)} />
      ))}
    </ChartTooltipBox>
  );
}

export const INSIGHT_TONES = {
  good: { icon: CheckCircle2, tone: 'text-emerald-700' },
  warn: { icon: AlertTriangle, tone: 'text-amber-700' },
  bad: { icon: AlertTriangle, tone: 'text-red-700' },
  info: { icon: Info, tone: 'text-sky-700' },
};

export default function OverviewTab({
  workspace, receiptSummary, expenseSummary, previousReceiptSummary, delivered, pipeline,
  customerBalances, partyBalances, cash, forecast, insights, billingFilter, periodOpening, today, onNavigate, billsWithoutParty, nextSteps, onAct, onOpen,
}: {
  workspace: FinanceWorkspace;
  receiptSummary: ReceiptSummary;
  previousReceiptSummary: ReceiptSummary;
  expenseSummary: ExpensePeriodSummary;
  delivered: MoneyPair;
  pipeline: IncomePipeline;
  customerBalances: CustomerBalance[];
  partyBalances: PartyBalance[];
  cash: ReturnType<typeof recordedCashMovement>;
  forecast: CashflowForecast;
  insights: FinanceInsight[];
  billingFilter: FinanceBilling | 'all';
  /** How a sentence about the period begins: «Τον Δεκέμβριο». */
  periodOpening: string;
  today: string;
  onNavigate: (target: InsightTarget) => void;
  billsWithoutParty: OpenExpense[];
  nextSteps: NextStep[];
  onAct: (step: NextStep) => void;
  onOpen: OpenFinanceWindow;
}) {
  const [drillId, setDrillId] = useState<string | null>(null);
  const pick = (value: MoneyPair) => (billingFilter === 'all' ? value.T + value.X : value[billingFilter]);

  const receivables = customerBalances.reduce((sum, balance) => sum + Math.max(0, pick(balance.balance)), 0);
  const creditors = useMemo(() => payableRows(partyBalances, billsWithoutParty, billingFilter, today), [partyBalances, billsWithoutParty, billingFilter, today]);
  const payables = creditors.reduce((sum, row) => sum + row.amount, 0);
  const notices = insightsBesideSteps(insights, 4);
  const change = (now: number, before: number) => (before > 0 ? ((now - before) / before) * 100 : null);
  const receiptsChange = change(receiptSummary.total, previousReceiptSummary.total);

  // The trend always spans the last 12 months so a single-month view still shows context.
  const trend = useMemo(() => {
    const window = resolvePeriod('last12', today);
    const receipts = summarizeReceipts(
      billingFilter === 'all' ? workspace.receipts : workspace.receipts.filter((receipt) => receipt.billing === billingFilter),
      window,
    );
    const expenses = summarizeExpenses(workspace.expenses, workspace.categories, window, billingFilter);
    return receipts.byMonth.map((month, index) => ({
      label: monthLabel(month.month),
      income: month.total,
      expense: expenses.byMonth[index]?.total || 0,
    }));
  }, [workspace, billingFilter, today]);
  const hasTrend = trend.some((row) => row.income || row.expense);

  const tree = useMemo(() => buildCategoryTree(workspace.categories), [workspace.categories]);
  const drillNode = useMemo(() => {
    const find = (nodes: typeof tree): (typeof tree)[number] | undefined => {
      for (const node of nodes) {
        if (node.category.id === drillId) return node;
        const inner = find(node.children);
        if (inner) return inner;
      }
      return undefined;
    };
    return drillId ? find(tree) : undefined;
  }, [tree, drillId]);
  const breakdown = (drillNode ? drillNode.children : tree)
    .map((node) => ({ node, total: expenseSummary.byCategory.get(node.category.id) || 0 }))
    .filter((row) => row.total > 0)
    .sort((a, b) => b.total - a.total);
  const breakdownMax = Math.max(1, ...breakdown.map((row) => row.total));
  const breakdownTotal = drillNode ? (expenseSummary.byCategory.get(drillNode.category.id) || 0) : expenseSummary.total;

  const forecastData = forecast.points.filter((_, index) => index % 2 === 0 || index === forecast.points.length - 1).map((point) => ({
    label: point.date.slice(8, 10) + '/' + point.date.slice(5, 7),
    value: point.cumulative,
  }));
  const upcoming = forecast.events.slice(0, 8);
  const debtors = customerBalances.map((balance) => ({ balance, amount: pick(balance.balance) })).filter((row) => row.amount > 0.01).sort((a, b) => b.amount - a.amount);
  const nothingYet = receiptSummary.count === 0 && cash.paymentCount === 0 && expenseSummary.count === 0;

  return (
    <div className="space-y-5">
      <StoryCard
        title={cashSentence(periodOpening, cash.net, nothingYet)}
        detail={nothingYet ? 'Πατήστε «Είσπραξη», «Πληρωμή» ή «Νέο έξοδο» πάνω δεξιά για να ξεκινήσετε.'
          : receiptsChange !== null ? comparisonSentence(receiptsChange, 'σε εισπράξεις από την προηγούμενη περίοδο') : 'Μετράμε μόνο όσες εισπράξεις και πληρωμές έχετε γράψει.'}
      >
        {nothingYet ? null : (
          <div className="flex flex-wrap items-stretch gap-3" role="group" aria-label="Καταχωρισμένη ταμειακή κίνηση">
            <Sum label="Εισπράξεις" value={formatCash(receiptSummary.total)} sub={<BillingPair t={receiptSummary.byBilling.T} x={receiptSummary.byBilling.X} />} onClick={() => onNavigate('income')} />
            <Sign>−</Sign>
            <Sum label="Πληρωμές" value={formatCash(cash.paid)} sub={<BillingPair t={cash.byBilling.T} x={cash.byBilling.X} />} onClick={() => onNavigate('expenses')} />
            <Sign>=</Sign>
            <Sum label="Ταμειακή μεταβολή" value={formatCash(cash.net)} tone={cash.net < 0 ? 'text-red-700' : 'text-laurel-700'} sub={`Καταχωρισμένα έξοδα (πληρωμένα ή μη): ${formatCash(expenseSummary.total)}`} />
          </div>
        )}
      </StoryCard>

      <NextStepsCard steps={nextSteps} onAct={onAct} />

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <SectionCard
          title="Υπόλοιπα πελατών προς έλεγχο"
          subtitle={debtors.length > 0 ? formatCount(debtors.length, 'πελάτης', 'πελάτες') : undefined}
          actions={<span className="font-display text-2xl font-bold tabular-nums text-slate-900">{formatEuro(receivables, 0)}</span>}
          bodyClassName=""
        >
          {debtors.length > 0 ? (
            <Tip icon={Lightbulb} className="mx-5 mb-4">{RECEIVABLES_NOTE}</Tip>
          ) : null}
          {debtors.length === 0 ? <EmptyNote icon={CheckCircle2} title="Δεν προκύπτει θετικό υπόλοιπο από τις καταχωρίσεις" /> : (
            <MoneyList
              rows={debtors.slice(0, 5).map(({ balance, amount }) => ({
                id: balance.customerId,
                name: balance.customerName,
                note: formatCount(balance.orders.length, 'παραγγελία', 'παραγγελίες'),
                late: false,
                amount,
                actionLabel: 'Είσπραξη',
                onAction: () => onOpen({ kind: 'receipt', balance }),
              }))}
              onOpenAll={() => onNavigate('income')}
            />
          )}
        </SectionCard>
        <SectionCard
          title="Χρωστάμε"
          subtitle={creditors.length > 0 ? `σε ${formatCount(creditors.length, 'συνεργάτη ή λογαριασμό', 'συνεργάτες και λογαριασμούς')}` : undefined}
          actions={<span className="font-display text-2xl font-bold tabular-nums text-slate-900">{formatEuro(payables, 0)}</span>}
          bodyClassName=""
        >
          {creditors.length === 0 ? <EmptyNote icon={CheckCircle2} title="Δεν χρωστάμε πουθενά" detail="Τουλάχιστον από όσα έξοδα έχουμε γράψει." /> : (
            <MoneyList
              rows={creditors.slice(0, 5).map((row) => ({
                id: row.id,
                name: row.name,
                note: row.note,
                late: row.late > 0.01,
                amount: row.amount,
                actionLabel: 'Πληρωμή',
                onAction: () => onOpen({ kind: 'payment', target: row.target }),
              }))}
              onOpenAll={() => onNavigate('partners')}
            />
          )}
        </SectionCard>
      </div>

      {notices.length > 0 && (
        <SectionCard title="Καλό είναι να ξέρετε" bodyClassName="border-t border-slate-100">
          <ul>
            {notices.map((insight) => {
              const { icon: Icon, tone } = INSIGHT_TONES[insight.tone];
              return (
                <li key={insight.id} className="border-b border-slate-100 last:border-b-0">
                  <button type="button" onClick={() => onNavigate(insight.target)} className="group flex min-h-14 w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-slate-50">
                    <Icon size={18} className={`shrink-0 ${tone}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold text-slate-900">{insight.title}</span>
                      <span className="block text-xs text-slate-500">{insight.detail}</span>
                    </span>
                    <ChevronRight size={16} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
        </SectionCard>
      )}

      {hasTrend || breakdown.length > 0 ? (
        <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
          <SectionCard
            title="Μήνα με τον μήνα"
            subtitle="Εισπράξεις και καταχωρισμένα έξοδα, πληρωμένα ή μη, τους τελευταίους 12 μήνες"
            actions={(
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: INCOME_COLOR }} /> Μπήκαν</span>
                <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: EXPENSE_COLOR }} /> Έξοδα</span>
              </div>
            )}
          >
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval={0} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={compact} width={44} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: CHART.cursor }} />
                  <Bar dataKey="income" name="Μπήκαν" fill={INCOME_COLOR} radius={[6, 6, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="expense" name="Έξοδα" fill={EXPENSE_COLOR} radius={[6, 6, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </SectionCard>

          <SectionCard
            title={drillNode ? drillNode.category.name : 'Πού πάνε τα χρήματα'}
            subtitle={breakdown.length > 0 ? `${formatEuro(breakdownTotal, 0)} έξοδα συνολικά` : undefined}
            actions={drillNode ? (
              <Button variant="quiet" size="sm" icon={ChevronLeft} onClick={() => setDrillId(drillNode.category.parent_id)}>Πίσω</Button>
            ) : null}
          >
          {breakdown.length === 0 ? <EmptyNote title="Δεν γράψαμε έξοδα σε αυτό το διάστημα" /> : (
            <div className="-mx-5 -mb-5 border-t border-slate-100">
              {breakdown.map(({ node, total }) => {
                const color = categoryColor(node.category.id, workspace.categories);
                const canDrill = node.children.some((child) => (expenseSummary.byCategory.get(child.category.id) || 0) > 0);
                return (
                  <button key={node.category.id} type="button" disabled={!canDrill} onClick={() => setDrillId(node.category.id)} className="flex w-full items-center gap-3 border-b border-slate-100 px-5 py-2 text-left transition-colors last:border-b-0 enabled:hover:bg-slate-50 disabled:cursor-default">
                    <CategoryGlyph icon={categoryIconKey(node.category.id, workspace.categories)} color={color} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="mb-1 flex items-center justify-between gap-2 text-sm">
                        <span className="truncate text-slate-800">{node.category.name}</span>
                        <span className="shrink-0 font-semibold tabular-nums text-slate-900">{formatEuro(total, 0)} <span className="inline-block w-9 text-right text-xs font-normal text-slate-500">{Math.round((total / Math.max(1, breakdownTotal)) * 100)}%</span></span>
                      </span>
                      <span className="block h-1 overflow-hidden rounded-full bg-slate-100">
                        <span className="block h-full rounded-full bg-laurel-400" style={{ width: `${(total / breakdownMax) * 100}%` }} />
                      </span>
                    </span>
                    <ChevronRight size={16} className={canDrill ? 'shrink-0 text-slate-400' : 'invisible shrink-0'} aria-hidden />
                  </button>
                );
              })}
            </div>
          )}
          </SectionCard>
        </div>
      ) : null}

      {upcoming.length > 0 ? (
        <SectionCard
          title="Εκτίμηση τριμήνου (Τ και Χ)"
          subtitle={`Πιθανές εισπράξεις ${formatCash(forecast.totalIn)} και πληρωμές ${formatCash(forecast.totalOut)}, εφόσον τα καταχωρισμένα υπόλοιπα εκκρεμούν.`}
          bodyClassName="border-t border-slate-100"
        >
          <details className="group">
          <summary className="flex min-h-12 cursor-pointer list-none items-center gap-2 px-5 text-sm font-semibold text-slate-700 hover:bg-slate-50 hover:text-slate-900">
            <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden /> Δείτε τι περιμένουμε, μέρα με τη μέρα
          </summary>
          <div className="grid border-t border-slate-100 xl:grid-cols-2">
            <ul>
              {upcoming.map((event, index) => (
                <li key={`${event.kind}-${event.label}-${index}`} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{event.label}</span>
                    <span className={`text-xs ${event.overdue && event.kind !== 'collection' ? 'text-amber-700' : 'text-slate-500'}`}>
                      {event.kind === 'collection' ? 'Πιθανή είσπραξη · ' + (event.overdue ? 'προς έλεγχο' : formatDay(event.date)) : event.overdue ? 'έπρεπε να έχει γίνει' : formatDay(event.date)}{event.kind === 'recurring' ? ' · περίπου' : ''}
                    </span>
                  </span>
                  <span className={`text-sm font-semibold tabular-nums ${event.kind === 'collection' ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {event.kind === 'collection' ? '+' : '−'}{formatEuro(event.amount, 0)}
                  </span>
                </li>
              ))}
            </ul>
            <div className="border-t border-slate-100 p-5 xl:border-l xl:border-t-0">
                <p className="text-sm text-slate-600">
                  {forecast.lowestPoint && forecast.lowestPoint.cumulative < 0
                    ? `Αν επαληθευτεί η εκτίμηση, στις ${formatDay(forecast.lowestPoint.date)}: μέχρι τότε θα έχουν βγει ${formatEuro(-forecast.lowestPoint.cumulative, 0)} περισσότερα από όσα θα έχουν μπει.`
                    : 'Αν όλα πληρωθούν στην ώρα τους, τα χρήματα που μπαίνουν φτάνουν για όσα βγαίνουν.'}
                </p>
                <div className="mt-3 h-56">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={forecastData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                      <CartesianGrid vertical={false} stroke={CHART.grid} />
                      <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
                      <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={compact} width={44} />
                      <ReferenceLine y={0} stroke={CHART.previous} />
                      <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHART.previous, strokeWidth: 1 }} />
                      <Line type="monotone" dataKey="value" name="Διαφορά από σήμερα" stroke={INCOME_COLOR} strokeWidth={2.5} dot={false} activeDot={{ r: 4 }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
            </div>
          </div>
          </details>
        </SectionCard>
      ) : null}

      <p className="px-1 text-sm text-slate-500">
        {periodOpening} στείλαμε παραγγελίες αξίας <b className="font-semibold text-slate-800">{formatEuro(pick(delivered), 0)}</b>, περιμένουν να φύγουν άλλα <b className="font-semibold text-slate-800">{formatEuro(pick(pipeline.backlog), 0)}</b> και έχουμε δώσει προσφορές για <b className="font-semibold text-slate-800">{formatEuro(pick(pipeline.offers), 0)}</b>.
      </p>
    </div>
  );
}

/** What the money did in the period, as one would say it. Only recorded movements count. */
export function cashSentence(opening: string, net: number, nothingYet: boolean): string {
  if (nothingYet) return `${opening} δεν έχετε γράψει ακόμη κάποια κίνηση.`;
  if (net === 0) return `${opening} μπήκαν όσα ακριβώς βγήκαν.`;
  return net > 0 ? `${opening} μπήκαν ${formatCash(net)} περισσότερα από όσα βγήκαν.` : `${opening} βγήκαν ${formatCash(-net)} περισσότερα από όσα μπήκαν.`;
}

/** One term of «εισπράξεις − πληρωμές = ταμειακή μεταβολή». */
function Sum({ label, value, sub, tone = 'text-slate-900', onClick }: { label: string; value: string; sub?: React.ReactNode; tone?: string; onClick?: () => void }) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper {...(onClick ? { type: 'button' as const, onClick } : {})} className={`min-w-40 flex-1 rounded-2xl bg-white px-4 py-3.5 text-left ${onClick ? 'transition-colors hover:bg-laurel-100/60' : ''}`}>
      <span className="block text-sm text-slate-600">{label}</span>
      <span className={`mt-0.5 block font-display text-2xl font-bold leading-tight tabular-nums ${tone}`}>{value}</span>
      {sub ? <span className="mt-0.5 block text-xs text-slate-500">{sub}</span> : null}
    </Wrapper>
  );
}

const Sign = ({ children }: { children: React.ReactNode }) => (
  <span className="hidden items-center font-display text-2xl font-bold text-laurel-600 sm:flex" aria-hidden>{children}</span>
);

interface MoneyRow { id: string; name: string; note: string; late: boolean; amount: number; actionLabel: string; onAction: () => void }

function MoneyList({ rows, onOpenAll }: { rows: MoneyRow[]; onOpenAll: () => void }) {
  return (
    <>
      <ul className="border-t border-slate-100">
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium text-slate-900">{row.name}</span>
              <span className={`block text-xs ${row.late ? 'text-amber-700' : 'text-slate-500'}`}>{row.note}</span>
            </span>
            <span className="text-sm font-semibold tabular-nums text-slate-900">{formatEuro(row.amount, 0)}</span>
            <Button size="sm" className="min-w-20" aria-label={`${row.actionLabel}: ${row.name}`} onClick={row.onAction}>{row.actionLabel}</Button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onOpenAll} className="flex min-h-11 w-full items-center justify-center gap-1 text-sm font-semibold text-laurel-700 transition-colors hover:bg-laurel-50">
        Δείτε τους όλους <ChevronRight size={16} aria-hidden />
      </button>
    </>
  );
}
