import React, { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, HandCoins, Info, Lightbulb } from 'lucide-react';
import { buildCategoryTree, categoryColor, categoryIconKey } from '../../features/finance/categoryTree';
import type { CashflowForecast } from '../../features/finance/cashflowForecast';
import { summarizeExpenses, type ExpensePeriodSummary, type PartyBalance } from '../../features/finance/expenseLedger';
import { formatEuro, monthLabel, resolvePeriod } from '../../features/finance/financeMath';
import { summarizeReceipts, type CustomerBalance, type IncomePipeline, type MoneyPair, type ReceiptSummary } from '../../features/finance/incomeLedger';
import type { FinanceInsight, InsightTarget } from '../../features/finance/insights';
import type { FinanceBilling, FinanceWorkspace } from '../../features/finance/types';
import { AXIS_TICK, CHART, ChartTooltipBox, ChartTooltipLine } from '../dashboard/DashboardKit';
import { comparisonSentence } from '../../features/dashboard/periodStory';
import { formatCount } from '../../utils/numberFormat';
import { Button, StoryCard, Tip } from '../ui/kit';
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

const INSIGHT_TONES = {
  good: { icon: CheckCircle2, tone: 'text-emerald-700' },
  warn: { icon: AlertTriangle, tone: 'text-amber-700' },
  bad: { icon: AlertTriangle, tone: 'text-red-700' },
  info: { icon: Info, tone: 'text-sky-700' },
};

export default function OverviewTab({
  workspace, receiptSummary, expenseSummary, previousReceiptSummary, delivered, pipeline,
  customerBalances, partyBalances, paidOut, forecast, insights, billingFilter, periodOpening, today, onNavigate,
}: {
  workspace: FinanceWorkspace;
  receiptSummary: ReceiptSummary;
  previousReceiptSummary: ReceiptSummary;
  expenseSummary: ExpensePeriodSummary;
  delivered: MoneyPair;
  pipeline: IncomePipeline;
  customerBalances: CustomerBalance[];
  partyBalances: PartyBalance[];
  paidOut: number;
  forecast: CashflowForecast;
  insights: FinanceInsight[];
  billingFilter: FinanceBilling | 'all';
  /** How a sentence about the period begins: «Τον Δεκέμβριο». */
  periodOpening: string;
  today: string;
  onNavigate: (target: InsightTarget) => void;
}) {
  const [drillId, setDrillId] = useState<string | null>(null);
  const pick = (value: MoneyPair) => (billingFilter === 'all' ? value.T + value.X : value[billingFilter]);

  const receivables = customerBalances.reduce((sum, balance) => sum + Math.max(0, pick(balance.balance)), 0);
  const payables = partyBalances.reduce((sum, balance) => sum + Math.max(0, balance.balance), 0);
  const result = receiptSummary.total - expenseSummary.total;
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
  // Until payments are written down, every delivery looks unpaid: say so instead of calling customers late.
  const tracksReceipts = workspace.receipts.length > 0;
  const upcoming = forecast.events.filter((event) => tracksReceipts || event.kind !== 'collection').slice(0, 8);
  const debtors = customerBalances.map((balance) => ({ balance, amount: pick(balance.balance) })).filter((row) => row.amount > 0.01).sort((a, b) => b.amount - a.amount);
  const creditors = partyBalances.filter((balance) => balance.balance > 0.01).sort((a, b) => b.balance - a.balance);
  const nothingYet = receiptSummary.count === 0 && expenseSummary.count === 0;

  return (
    <div className="space-y-5">
      <StoryCard
        title={nothingYet ? `${periodOpening} δεν έχουμε γράψει ακόμη εισπράξεις ή έξοδα.`
          : Math.abs(result) < 0.5 ? `${periodOpening} μπήκαν όσα ήταν και τα έξοδα.`
            : result > 0 ? `${periodOpening} μπήκαν ${formatEuro(result, 0)} περισσότερα από τα έξοδα.`
              : `${periodOpening} τα έξοδα ήταν ${formatEuro(-result, 0)} περισσότερα από όσα μπήκαν.`}
        detail={nothingYet
          ? 'Κάθε φορά που πληρώνει ένας πελάτης ή πληρώνουμε κάτι εμείς, γράψτε το εδώ. Σε λίγο καιρό θα βλέπετε με μια ματιά τι μένει.'
          : receiptsChange !== null ? comparisonSentence(receiptsChange, 'σε εισπράξεις από την προηγούμενη περίοδο') : undefined}
        action={<Button icon={HandCoins} onClick={() => onNavigate('income')}>Γράψτε μια είσπραξη</Button>}
      >
        {nothingYet ? null : (
          <div className="flex flex-wrap items-stretch gap-3" role="group" aria-label="Τι μπήκε, τι βγήκε, τι μένει">
            <Sum label="Μπήκαν" value={formatEuro(receiptSummary.total, 0)} sub={<BillingPair t={receiptSummary.byBilling.T} x={receiptSummary.byBilling.X} />} onClick={() => onNavigate('income')} />
            <Sign>−</Sign>
            <Sum label="Έξοδα" value={formatEuro(expenseSummary.total, 0)} sub={<BillingPair t={expenseSummary.byBilling.T} x={expenseSummary.byBilling.X} />} onClick={() => onNavigate('expenses')} />
            <Sign>=</Sign>
            <Sum label={result < -0.5 ? 'Λείπουν' : 'Μένουν'} value={formatEuro(Math.abs(result), 0)} tone={result < -0.5 ? 'text-red-700' : 'text-laurel-700'} sub={Math.abs(paidOut - expenseSummary.total) >= 1 ? `από τα έξοδα πληρώσαμε ${formatEuro(paidOut, 0)}` : undefined} />
          </div>
        )}
      </StoryCard>

      <div className="grid items-start gap-5 lg:grid-cols-2">
        <SectionCard
          title={tracksReceipts ? 'Μας χρωστάνε' : 'Δεν έχουν σημειωθεί ως πληρωμένα'}
          subtitle={debtors.length > 0 ? formatCount(debtors.length, 'πελάτης', 'πελάτες') : undefined}
          actions={<span className="font-display text-2xl font-bold tabular-nums text-slate-900">{formatEuro(receivables, 0)}</span>}
          bodyClassName=""
        >
          {!tracksReceipts && debtors.length > 0 ? (
            <Tip icon={Lightbulb} className="mx-5 mb-4">Δεν σημαίνει ότι σας τα χρωστάνε. Όσα στείλαμε φαίνονται απλήρωτα μέχρι να γράψετε τις εισπράξεις τους.</Tip>
          ) : null}
          {debtors.length === 0 ? <EmptyNote icon={CheckCircle2} title="Κανείς δεν μας χρωστάει" /> : (
            <MoneyList
              rows={debtors.slice(0, 5).map(({ balance, amount }) => ({
                id: balance.customerId,
                name: balance.customerName,
                note: tracksReceipts && balance.maxDaysOverdue > 0 ? `άργησε ${formatCount(balance.maxDaysOverdue, 'μέρα', 'μέρες')}` : formatCount(balance.orders.length, 'παραγγελία', 'παραγγελίες'),
                late: tracksReceipts && balance.maxDaysOverdue > 60,
                amount,
              }))}
              onOpenAll={() => onNavigate('income')}
            />
          )}
        </SectionCard>
        <SectionCard
          title="Χρωστάμε"
          subtitle={creditors.length > 0 ? `σε ${formatCount(creditors.length, 'συνεργάτη', 'συνεργάτες')}` : undefined}
          actions={<span className="font-display text-2xl font-bold tabular-nums text-slate-900">{formatEuro(payables, 0)}</span>}
          bodyClassName=""
        >
          {creditors.length === 0 ? <EmptyNote icon={CheckCircle2} title="Δεν χρωστάμε πουθενά" detail="Τουλάχιστον από όσα έξοδα έχουμε γράψει." /> : (
            <MoneyList
              rows={creditors.slice(0, 5).map((balance) => ({
                id: balance.partyId,
                name: balance.party?.name || 'Χωρίς όνομα',
                note: balance.overdue > 0.01 ? `${formatEuro(balance.overdue, 0)} έπρεπε να έχουν πληρωθεί` : 'έχουμε χρόνο',
                late: balance.overdue > 0.01,
                amount: balance.balance,
              }))}
              onOpenAll={() => onNavigate('partners')}
            />
          )}
        </SectionCard>
      </div>

      {insights.length > 0 && (
        <SectionCard title="Καλό είναι να ξέρετε" bodyClassName="border-t border-slate-100">
          <ul>
            {insights.slice(0, 4).map((insight) => {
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
            subtitle="Τι μπήκε και τι βγήκε, τους τελευταίους 12 μήνες"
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
          title="Τι έρχεται"
          subtitle={`Τους επόμενους 3 μήνες περιμένουμε να μπουν ${formatEuro(tracksReceipts ? forecast.totalIn : 0, 0)} και να βγουν ${formatEuro(forecast.totalOut, 0)}.`}
          bodyClassName="border-t border-slate-100"
        >
          <div className={tracksReceipts ? 'grid xl:grid-cols-2' : ''}>
            <ul>
              {upcoming.map((event, index) => (
                <li key={`${event.kind}-${event.label}-${index}`} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{event.label}</span>
                    <span className={`text-xs ${event.overdue ? 'text-amber-700' : 'text-slate-500'}`}>
                      {event.overdue ? 'έπρεπε να έχει γίνει' : formatDay(event.date)}{event.kind === 'recurring' ? ' · περίπου' : ''}
                    </span>
                  </span>
                  <span className={`text-sm font-semibold tabular-nums ${event.kind === 'collection' ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {event.kind === 'collection' ? '+' : '−'}{formatEuro(event.amount, 0)}
                  </span>
                </li>
              ))}
            </ul>
            {tracksReceipts ? (
              <div className="border-t border-slate-100 p-5 xl:border-l xl:border-t-0">
                <p className="text-sm text-slate-600">
                  {forecast.lowestPoint && forecast.lowestPoint.cumulative < 0
                    ? `Προσοχή γύρω στις ${formatDay(forecast.lowestPoint.date)}: μέχρι τότε θα έχουν βγει ${formatEuro(-forecast.lowestPoint.cumulative, 0)} περισσότερα από όσα θα έχουν μπει.`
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
            ) : null}
          </div>
        </SectionCard>
      ) : null}

      <p className="px-1 text-sm text-slate-500">
        {periodOpening} στείλαμε παραγγελίες αξίας <b className="font-semibold text-slate-800">{formatEuro(pick(delivered), 0)}</b>, περιμένουν να φύγουν άλλα <b className="font-semibold text-slate-800">{formatEuro(pick(pipeline.backlog), 0)}</b> και έχουμε δώσει προσφορές για <b className="font-semibold text-slate-800">{formatEuro(pick(pipeline.offers), 0)}</b>.
      </p>
    </div>
  );
}

/** One term of «μπήκαν − έξοδα = μένουν». */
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

function MoneyList({ rows, onOpenAll }: { rows: Array<{ id: string; name: string; note: string; late: boolean; amount: number }>; onOpenAll: () => void }) {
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
          </li>
        ))}
      </ul>
      <button type="button" onClick={onOpenAll} className="flex min-h-11 w-full items-center justify-center gap-1 text-sm font-semibold text-laurel-700 transition-colors hover:bg-laurel-50">
        Δείτε τους όλους <ChevronRight size={16} aria-hidden />
      </button>
    </>
  );
}
