import React, { useMemo, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, Info, TrendingUp } from 'lucide-react';
import { buildCategoryTree, categoryColor, categoryIconKey } from '../../features/finance/categoryTree';
import type { CashflowForecast } from '../../features/finance/cashflowForecast';
import { summarizeExpenses, type ExpensePeriodSummary, type PartyBalance } from '../../features/finance/expenseLedger';
import { formatEuro, monthLabel, resolvePeriod } from '../../features/finance/financeMath';
import { summarizeReceipts, type CustomerBalance, type IncomePipeline, type MoneyPair, type ReceiptSummary } from '../../features/finance/incomeLedger';
import type { FinanceInsight, InsightTarget } from '../../features/finance/insights';
import type { FinanceBilling, FinanceWorkspace } from '../../features/finance/types';
import { AXIS_TICK, CHART, ChartTooltipBox, ChartTooltipLine, DeltaBadge } from '../dashboard/DashboardKit';
import { Button, MetricStrip } from '../ui/kit';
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
  workspace, receiptSummary, expenseSummary, previousExpenseSummary, previousReceiptSummary, delivered, pipeline,
  customerBalances, partyBalances, paidOut, forecast, insights, billingFilter, today, onNavigate,
}: {
  workspace: FinanceWorkspace;
  receiptSummary: ReceiptSummary;
  previousReceiptSummary: ReceiptSummary;
  expenseSummary: ExpensePeriodSummary;
  previousExpenseSummary: ExpensePeriodSummary;
  delivered: MoneyPair;
  pipeline: IncomePipeline;
  customerBalances: CustomerBalance[];
  partyBalances: PartyBalance[];
  paidOut: number;
  forecast: CashflowForecast;
  insights: FinanceInsight[];
  billingFilter: FinanceBilling | 'all';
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
  const expensesChange = change(expenseSummary.total, previousExpenseSummary.total);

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

  return (
    <div className="space-y-5">
      <MetricStrip
        label="Βασικά μεγέθη περιόδου"
        items={[
          {
            id: 'income',
            label: 'Εισπράξεις',
            value: formatEuro(receiptSummary.total, 0),
            hint: (
              <>
                <span className="block">{receiptsChange !== null ? <Trend value={receiptsChange} /> : `${receiptSummary.count} κινήσεις`}</span>
                <BillingPair t={receiptSummary.byBilling.T} x={receiptSummary.byBilling.X} className="mt-0.5 block" />
              </>
            ),
            onClick: () => onNavigate('income'),
          },
          {
            id: 'expenses',
            label: 'Έξοδα',
            value: formatEuro(expenseSummary.total, 0),
            hint: (
              <>
                <span className="block">{expensesChange !== null ? <Trend value={expensesChange} inverse /> : `${expenseSummary.count} εγγραφές`}</span>
                <BillingPair t={expenseSummary.byBilling.T} x={expenseSummary.byBilling.X} className="mt-0.5 block" />
              </>
            ),
            onClick: () => onNavigate('expenses'),
          },
          { id: 'result', label: 'Αποτέλεσμα', value: formatEuro(result, 0), tone: Math.abs(result) < 0.5 ? 'neutral' : result > 0 ? 'success' : 'danger', hint: 'Εισπράξεις − Έξοδα περιόδου' },
          {
            id: 'receivables',
            label: 'Απαιτήσεις',
            value: formatEuro(receivables, 0),
            hint: `${customerBalances.filter((balance) => balance.total > 0.01).length} πελάτες με υπόλοιπο`,
            onClick: () => onNavigate('income'),
          },
          { id: 'payables', label: 'Υποχρεώσεις', value: formatEuro(payables, 0), hint: `Πληρώθηκαν ${formatEuro(paidOut, 0)} στην περίοδο`, onClick: () => onNavigate('partners') },
          {
            id: 'delivered',
            label: 'Τζίρος παραδόσεων',
            value: formatEuro(pick(delivered), 0),
            hint: (
              <>
                <span className="block">Ανεκτέλεστα {formatEuro(pick(pipeline.backlog), 0)}</span>
                <span className="block">Προσφορές {formatEuro(pick(pipeline.offers), 0)}</span>
              </>
            ),
          },
        ]}
      />

      {insights.length > 0 && (
        <ul aria-label="Επισημάνσεις" className="grid gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 md:grid-cols-2">
          {insights.slice(0, 6).map((insight) => {
            const { icon: Icon, tone } = INSIGHT_TONES[insight.tone];
            return (
              <li key={insight.id} className="bg-white md:last:odd:col-span-2">
                <button type="button" onClick={() => onNavigate(insight.target)} className="group flex h-full w-full items-center gap-3 px-5 py-3 text-left transition-colors hover:bg-slate-50">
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
      )}

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <SectionCard
          title="Εισπράξεις και έξοδα ανά μήνα"
          subtitle="Τελευταίοι 12 μήνες"
          actions={(
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: INCOME_COLOR }} /> Εισπράξεις</span>
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: EXPENSE_COLOR }} /> Έξοδα</span>
            </div>
          )}
        >
          {hasTrend ? (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={trend} margin={{ top: 8, right: 8, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
                  <CartesianGrid vertical={false} stroke={CHART.grid} />
                  <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval={0} />
                  <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={compact} width={44} />
                  <Tooltip content={<ChartTooltip />} cursor={{ fill: CHART.cursor }} />
                  <Bar dataKey="income" name="Εισπράξεις" fill={INCOME_COLOR} radius={[3, 3, 0, 0]} maxBarSize={22} />
                  <Bar dataKey="expense" name="Έξοδα" fill={EXPENSE_COLOR} radius={[3, 3, 0, 0]} maxBarSize={22} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyNote icon={TrendingUp} title="Δεν υπάρχουν ακόμη κινήσεις" detail="Καταχωρίστε εισπράξεις και έξοδα για να δείτε την τάση." />}
        </SectionCard>

        <SectionCard
          title={drillNode ? drillNode.category.name : 'Πού πάνε τα χρήματα'}
          subtitle={`${formatEuro(breakdownTotal)} στην περίοδο`}
          actions={drillNode ? (
            <Button variant="quiet" size="sm" icon={ChevronLeft} onClick={() => setDrillId(drillNode.category.parent_id)}>Πίσω</Button>
          ) : null}
        >
          {breakdown.length === 0 ? <EmptyNote title="Κανένα έξοδο εδώ" /> : (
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
                        <span className="block h-full rounded-full bg-slate-500" style={{ width: `${(total / breakdownMax) * 100}%` }} />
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

      <div className="grid gap-5 xl:grid-cols-[1.4fr_1fr]">
        <SectionCard
          title="Ταμειακή πρόβλεψη 90 ημερών"
          subtitle={`Αναμενόμενα +${formatEuro(forecast.totalIn, 0)} / −${formatEuro(forecast.totalOut, 0)}${forecast.lowestPoint && forecast.lowestPoint.cumulative < 0 ? ` · χαμηλότερο σημείο ${formatEuro(forecast.lowestPoint.cumulative, 0)} στις ${formatDay(forecast.lowestPoint.date)}` : ''}`}
        >
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={forecastData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
                <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} tickFormatter={compact} width={44} />
                <ReferenceLine y={0} stroke={CHART.previous} />
                <Tooltip content={<ChartTooltip />} cursor={{ stroke: CHART.previous, strokeWidth: 1 }} />
                <Line type="monotone" dataKey="value" name="Σωρευτική μεταβολή" stroke={INCOME_COLOR} strokeWidth={2} dot={false} activeDot={{ r: 4 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <p className="mt-2 text-xs text-slate-500">Εισπράξεις από υπόλοιπα πελατών στη λήξη τους, μείον απλήρωτους και επαναλαμβανόμενους λογαριασμούς. Τα ληξιπρόθεσμα μετρούν από σήμερα.</p>
        </SectionCard>

        <SectionCard title="Επόμενες κινήσεις" bodyClassName="border-t border-slate-100">
          {upcoming.length === 0 ? <EmptyNote title="Τίποτα προγραμματισμένο" /> : (
            <ul>
              {upcoming.map((event, index) => (
                <li key={`${event.kind}-${event.label}-${index}`} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-slate-900">{event.label}</span>
                    <span className={`text-xs ${event.overdue ? 'font-semibold text-red-700' : 'text-slate-500'}`}>
                      {event.overdue ? 'Ληξιπρόθεσμο' : formatDay(event.date)}{event.kind === 'recurring' ? ' · εκτίμηση' : ''}
                    </span>
                  </span>
                  <span className={`text-sm font-semibold tabular-nums ${event.kind === 'collection' ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {event.kind === 'collection' ? '+' : '−'}{formatEuro(event.amount, 0)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </SectionCard>
      </div>
    </div>
  );
}

/** Percent change against the previous period of the same length. */
function Trend({ value, inverse = false }: { value: number; inverse?: boolean }) {
  return <><DeltaBadge delta={value} inverse={inverse} /> έναντι προηγ.</>;
}
