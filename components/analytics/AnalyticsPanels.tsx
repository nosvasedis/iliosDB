import SkuSearchHint from '../SkuSearchHint';
import { parseSkuTraits } from '../../utils/skuTraits';
import React, { memo, useContext, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  ChevronRight,
  Download,
  Info,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import type { FinanceAnalytics, FinanceSellerRanking } from '../../utils/financeAnalytics';
import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import { convertToCSV, downloadFile } from '../../utils/exportUtils';
import type { ProfitLossLine } from '../../features/dashboard/dashboardCommandViewModels';
import {
  PROFIT_DIMENSIONS,
  type AbcClass,
  type Insight,
  type InsightTone,
  type ParetoSummary,
  type ProfitDimension,
  type ProfitabilityRow,
  type TrendPoint,
} from '../../features/analytics/analyticsViewModels';
import { Button, SearchField, StatusPill, TABLE_ROW } from '../ui/kit';
import {
  AXIS_TICK,
  CHART,
  ChartTooltipBox,
  ChartTooltipLine as Row,
  DashboardPrivacyContext,
  DeltaBadge,
  EmptyNote,
  GroupName,
  MiniStat,
  Money,
  Panel,
  PANEL_TD as TD,
  PANEL_TH as TH,
  PANEL_TOTAL,
  Segmented,
} from '../dashboard/DashboardKit';

// ─── Shared bits ───────────────────────────────────────────────────────────────

const HIDDEN = '•••••';

function useHidden() {
  return useContext(DashboardPrivacyContext);
}

function compactEuro(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${formatDecimal(value / 1_000_000, 1)}M €`;
  if (abs >= 1_000) return `${formatDecimal(value / 1_000, abs >= 10_000 ? 0 : 1)}k €`;
  return `${formatNumber(Math.round(value))} €`;
}

function marginTone(margin: number): string {
  if (margin >= 40) return 'text-emerald-700';
  if (margin >= 25) return 'text-amber-700';
  return 'text-red-700';
}

function Margin({ margin }: { margin: number }) {
  return <span className={`font-semibold tabular-nums ${marginTone(margin)}`} title="Τι μένει από κάθε 100 €">{formatNumber(Math.round(margin))} €</span>;
}

/** Which rows carry the shop: the few that bring most of the sales, the middle, and the long tail. */
const WEIGHT: Record<AbcClass, { label: string; one: string; hint: string; className: string; bar: string }> = {
  A: { label: 'Δυνατά', one: 'δυνατό', hint: 'Μαζί φέρνουν 80 € από κάθε 100 € πωλήσεων', className: 'bg-laurel-100 text-laurel-700', bar: 'bg-laurel-600' },
  B: { label: 'Μεσαία', one: 'μεσαίο', hint: 'Μαζί φέρνουν τα επόμενα 15 €', className: 'bg-slate-100 text-slate-700', bar: 'bg-laurel-300' },
  C: { label: 'Μικρά', one: 'μικρό', hint: 'Μαζί φέρνουν τα τελευταία 5 €', className: 'bg-slate-100 text-slate-500', bar: 'bg-slate-200' },
};

function WeightBadge({ value }: { value: AbcClass }) {
  return <span className={`inline-flex h-5 shrink-0 items-center rounded-full px-2 text-xs font-medium ${WEIGHT[value].className}`} title={WEIGHT[value].hint}>{WEIGHT[value].one}</span>;
}

/** Change against the comparison period, or that there was nothing to compare with. */
function RowDelta({ row, newLabel }: { row: ProfitabilityRow; newLabel: string }) {
  if (row.delta === null && row.previousRevenue === 0) return <span className="text-xs font-semibold text-sky-700">{newLabel}</span>;
  return <DeltaBadge delta={row.delta} />;
}

// ─── Insights ──────────────────────────────────────────────────────────────────

const INSIGHT_STYLE: Record<InsightTone, { tone: string; Icon: typeof Info }> = {
  warning: { tone: 'text-amber-700', Icon: AlertTriangle },
  negative: { tone: 'text-red-700', Icon: TrendingDown },
  positive: { tone: 'text-emerald-700', Icon: TrendingUp },
  info: { tone: 'text-slate-500', Icon: Info },
};

export const InsightsPanel = memo(function InsightsPanel({
  insights,
  onAction,
}: {
  insights: Insight[];
  onAction: (action: NonNullable<Insight['action']>) => void;
}) {
  const hidden = useHidden();
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? insights : insights.slice(0, 4);

  return (
    <Panel
      title="Καλό είναι να ξέρετε"
      headerExtra={insights.length > 4 ? (
        <Button variant="quiet" size="sm" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Λιγότερα' : `Δείτε τα όλα (${insights.length})`}
        </Button>
      ) : undefined}
    >
      {insights.length === 0 ? (
        <EmptyNote message="Όλα πάνε ομαλά. Δεν υπάρχει κάτι που να θέλει την προσοχή σας." />
      ) : (
        <ul className="-mx-5 -mb-5 grid grid-cols-1 gap-px border-t border-slate-100 bg-slate-100 md:grid-cols-2">
          {visible.map((insight) => {
            const { Icon, tone } = INSIGHT_STYLE[insight.tone];
            const Wrapper = insight.action ? 'button' : 'div';
            return (
              <li key={insight.id} className="min-w-0 bg-white md:last:odd:col-span-2">
                <Wrapper
                  {...(insight.action ? { type: 'button' as const, onClick: () => onAction(insight.action!) } : {})}
                  className={`group flex h-full w-full min-w-0 items-center gap-3 px-5 py-3 text-left ${insight.action ? 'transition-colors hover:bg-slate-50' : ''}`}
                >
                  <Icon size={18} className={`shrink-0 ${tone}`} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-medium leading-snug text-slate-900 ${hidden && /€/.test(insight.title) ? 'select-none blur-[5px]' : ''}`}>
                      {insight.title}
                    </span>
                    <span className={`mt-0.5 block text-xs leading-relaxed text-slate-500 ${hidden && /€/.test(insight.detail) ? 'select-none blur-[5px]' : ''}`}>
                      {insight.detail}
                    </span>
                  </span>
                  {insight.action ? <ChevronRight size={16} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" aria-hidden /> : null}
                </Wrapper>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
});

// ─── Trend chart ───────────────────────────────────────────────────────────────

type TrendMetric = 'money' | 'pieces' | 'orders';

const TREND_OPTIONS: Array<{ value: TrendMetric; label: string }> = [
  { value: 'money', label: 'Σε ευρώ' },
  { value: 'pieces', label: 'Σε κομμάτια' },
  { value: 'orders', label: 'Σε παραγγελίες' },
];

function TrendTooltip({ active, payload, metric, hidden }: { active?: boolean; payload?: Array<{ payload: TrendPoint & { inPeriod: boolean } }>; metric: TrendMetric; hidden: boolean }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  const money = (value: number) => (hidden ? HIDDEN : `${formatDecimal(value, 2)} €`);
  const yoy = point.lastYearRevenue > 0 ? ((point.revenue - point.lastYearRevenue) / point.lastYearRevenue) * 100 : null;
  return (
    <ChartTooltipBox title={point.label}>
      {metric === 'money' ? (
        <>
          <Row color={CHART.revenue} label="Πουλήσαμε" value={money(point.revenue)} />
          <Row color={CHART.profit} label="Μας έμειναν" value={money(point.profit)} />
          <Row label="Στα 100 €" value={`${formatNumber(Math.round(point.margin))} €`} />
          <div className="my-1.5 border-t border-slate-100" />
          <Row color={CHART.previous} label="Ίδιος μήνας πέρσι" value={money(point.lastYearRevenue)} />
          {yoy !== null ? <Row label="Διαφορά" value={<DeltaBadge delta={yoy} />} /> : null}
        </>
      ) : (
        <>
          <Row color={CHART.revenue} label={metric === 'pieces' ? 'Κομμάτια' : 'Παραγγελίες'} value={formatNumber(metric === 'pieces' ? point.pieces : point.orders)} />
          <Row label="Πουλήσαμε" value={money(point.revenue)} />
        </>
      )}
    </ChartTooltipBox>
  );
}

export const TrendChartPanel = memo(function TrendChartPanel({
  points,
  periodStart,
  periodEnd,
  className = '',
}: {
  points: TrendPoint[];
  periodStart: Date | null;
  periodEnd: Date | null;
  className?: string;
}) {
  const hidden = useHidden();
  const [metric, setMetric] = useState<TrendMetric>('money');
  const [showLastYear, setShowLastYear] = useState(true);

  const data = useMemo(
    () =>
      points.map((point) => {
        const [year, month] = point.key.split('-').map(Number);
        const date = new Date(year, month, 1);
        const inPeriod = !periodStart || !periodEnd || (date >= new Date(periodStart.getFullYear(), periodStart.getMonth(), 1) && date < periodEnd);
        return { ...point, inPeriod };
      }),
    [points, periodStart, periodEnd],
  );
  const hasData = points.some((point) => point.revenue !== 0 || point.lastYearRevenue !== 0);
  const total12 = points.reduce((sum, point) => sum + point.revenue, 0);
  const totalLastYear = points.reduce((sum, point) => sum + point.lastYearRevenue, 0);
  const yoy = totalLastYear > 0 ? ((total12 - totalLastYear) / totalLastYear) * 100 : null;
  const barKey = metric === 'money' ? 'revenue' : metric;

  return (
    <Panel
      title="Μήνα με τον μήνα"
      subtitle="Οι τελευταίοι 12 μήνες, δίπλα σε πέρσι"
      className={className}
      headerExtra={<Segmented<TrendMetric> value={metric} onChange={setMetric} options={TREND_OPTIONS} ariaLabel="Τι δείχνει το γράφημα" />}
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs" style={{ background: CHART.revenue }} aria-hidden /> {metric === 'money' ? 'Πουλήσαμε' : metric === 'pieces' ? 'Κομμάτια' : 'Παραγγελίες'}</span>
        {metric === 'money' ? <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-sm" style={{ background: CHART.profit }} aria-hidden /> Μας έμειναν</span> : null}
        {metric === 'money' ? (
          <button
            type="button"
            onClick={() => setShowLastYear((value) => !value)}
            aria-pressed={showLastYear}
            title={showLastYear ? 'Κρύψτε τα περσινά' : 'Δείτε τα περσινά'}
            className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-slate-100 ${showLastYear ? '' : 'text-slate-400 line-through'}`}
          >
            <span className="h-0 w-4 border-t-2 border-dashed border-slate-400" aria-hidden /> Πέρσι
          </button>
        ) : null}
        {metric === 'money' && yoy !== null ? (
          <span className="ml-auto flex items-center gap-1.5">Από πέρσι <DeltaBadge delta={yoy} /></span>
        ) : null}
      </div>
      {hasData ? (
        <div className="h-72 min-h-64 flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={CHART.grid} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval={0} minTickGap={0} />
              <YAxis
                width={metric === 'money' ? 56 : 40}
                tick={AXIS_TICK}
                axisLine={false}
                tickLine={false}
                tickFormatter={(value: number) => (metric === 'money' ? (hidden ? '' : compactEuro(value)) : formatNumber(value))}
              />
              <Tooltip cursor={{ fill: CHART.cursor }} content={<TrendTooltip metric={metric} hidden={hidden} />} />
              <Bar dataKey={barKey} radius={[6, 6, 0, 0]} maxBarSize={32}>
                {data.map((point) => (
                  <Cell key={point.key} fill={point.inPeriod ? CHART.revenue : CHART.revenueMuted} />
                ))}
              </Bar>
              {metric === 'money' ? <Line type="monotone" dataKey="profit" stroke={CHART.profit} strokeWidth={2} dot={false} activeDot={{ r: 4 }} /> : null}
              {metric === 'money' && showLastYear ? (
                <Line type="monotone" dataKey="lastYearRevenue" stroke={CHART.previous} strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={{ r: 3 }} />
              ) : null}
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <EmptyNote message="Δεν έφυγε κάτι τους τελευταίους 12 μήνες." />
      )}
    </Panel>
  );
});

// ─── P&L waterfall ─────────────────────────────────────────────────────────────

export const ProfitBridgePanel = memo(function ProfitBridgePanel({ lines, className = '' }: { lines: ProfitLossLine[]; className?: string }) {
  const base = Math.max(1, ...lines.map((line) => Math.abs(line.value)));
  let level = 0;
  const bars = lines.map((line) => {
    let from = 0;
    let to = line.value;
    if (line.kind === 'minus') {
      from = level - line.value;
      to = level;
      level -= line.value;
    } else {
      level = line.value;
    }
    const left = (Math.max(0, Math.min(from, to)) / base) * 100;
    const width = Math.max(0.8, (Math.abs(to - from) / base) * 100);
    return { line, left, width };
  });
  const net = lines.find((line) => line.id === 'net')?.value ?? 0;

  return (
    <Panel title="Πώς βγαίνει ό,τι μένει" className={className}>
      {net <= 0 ? (
        <EmptyNote message="Δεν πουλήσαμε κάτι σε αυτό το διάστημα." />
      ) : (
        <ul className="space-y-2">
          {bars.map(({ line, left, width }) => {
            const strong = line.kind === 'subtotal' || line.kind === 'result';
            const color = line.kind === 'minus' ? 'bg-gold-400' : line.kind === 'result' ? (line.value < 0 ? 'bg-red-600' : line.value > 0 ? 'bg-laurel-700' : 'bg-slate-400') : line.kind === 'subtotal' ? 'bg-laurel-400' : 'bg-slate-300';
            const share = net > 0 && line.id !== 'list' ? (line.value / net) * 100 : null;
            return (
              <li key={line.id} className={strong ? 'border-t border-slate-300 pt-2' : ''}>
                <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                  <span className={strong ? 'font-semibold text-slate-900' : 'text-slate-600'}>
                    {line.kind === 'minus' ? '− ' : ''}
                    {line.label}
                  </span>
                  <span className="flex items-baseline gap-2">
                    {share !== null && line.id !== 'net' ? (
                      <span className="text-xs tabular-nums text-slate-500">{formatNumber(Math.round(share))} € στα 100</span>
                    ) : null}
                    <Money value={line.value} className={line.kind === 'result' ? `font-semibold ${line.value < 0 ? 'text-red-700' : line.value > 0 ? 'text-emerald-700' : 'text-slate-900'}` : strong ? 'font-semibold text-slate-900' : 'text-slate-700'} />
                  </span>
                </div>
                <div className="relative h-1.5 rounded-full bg-slate-100">
                  <div className={`absolute inset-y-0 rounded-full ${color}`} style={{ left: `${left}%`, width: `${width}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
});

// ─── Compact ranked list (overview) ────────────────────────────────────────────

export const RankedMixPanel = memo(function RankedMixPanel({
  title,
  subtitle,
  rows,
  limit = 7,
  onOpenAll,
  className = '',
}: {
  title: string;
  subtitle: string;
  rows: ProfitabilityRow[];
  limit?: number;
  onOpenAll: () => void;
  className?: string;
}) {
  const top = rows.slice(0, limit);
  const max = Math.max(1, ...top.map((row) => row.revenue));
  return (
    <Panel title={title} subtitle={subtitle} className={className} action={{ label: 'Όλα', onClick: onOpenAll }}>
      {top.length === 0 ? (
        <EmptyNote message="Δεν πουλήσαμε κάτι σε αυτό το διάστημα." />
      ) : (
        <ul className="-mx-5 -mb-5 border-t border-slate-100">
          {top.map((row) => (
            <li key={row.key} className="min-w-0 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 font-medium text-slate-900"><GroupName name={row.label} /></span>
                  {row.missingCost ? <AlertTriangle size={14} className="shrink-0 text-amber-600" aria-label="Λείπει το κόστος" /> : null}
                </span>
                <Money value={row.revenue} decimals={false} className="shrink-0 font-semibold text-slate-900" />
              </div>
              <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <span className="block h-full rounded-full bg-laurel-400" style={{ width: `${Math.max(2, (row.revenue / max) * 100)}%` }} />
                </span>
                {row.delta !== null ? <DeltaBadge delta={row.delta} /> : null}
                <Margin margin={row.margin} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
});

// ─── Profitability workspace ───────────────────────────────────────────────────

type SortKey = 'label' | 'quantity' | 'orders' | 'revenue' | 'share' | 'profit' | 'margin' | 'delta';

const GROUPS = [
  { id: 'stars', label: 'Τα δυνατά μας', hint: 'Πουλάνε πολύ και αφήνουν καλά. Να μη λείπουν ποτέ.', color: CHART.profit },
  { id: 'opportunities', label: 'Αξίζει να τα δείξουμε', hint: 'Αφήνουν καλά, αλλά πουλάνε λίγο.', color: CHART.revenue },
  { id: 'volume', label: 'Πουλάνε, αλλά αφήνουν λίγα', hint: 'Δείτε μήπως χρειάζεται καλύτερη τιμή.', color: CHART.cost },
  { id: 'review', label: 'Δεν τραβάνε', hint: 'Πουλάνε λίγο και αφήνουν λίγα.', color: '#b5b1a4' },
] as const;

type QuadrantId = (typeof GROUPS)[number]['id'];

function quadrantOf(row: ProfitabilityRow, avgShare: number, avgMargin: number): QuadrantId {
  const highShare = row.share >= avgShare;
  // A couple of euros around the average is no difference worth acting on.
  const highMargin = row.margin >= avgMargin - 3;
  if (highShare && highMargin) return 'stars';
  if (!highShare && highMargin) return 'opportunities';
  if (highShare) return 'volume';
  return 'review';
}

const GROUP_SIZE = 6;

/** What to do with each: four plain groups in place of a scatter chart. */
function WhatToDo({ rows, avgMargin }: { rows: ProfitabilityRow[]; avgMargin: number }) {
  const considered = rows.filter((row) => row.revenue > 0).slice(0, 60);
  if (considered.length < 2) return <EmptyNote message="Μόλις πουληθούν περισσότερα, θα τα χωρίσουμε εδώ σε ομάδες." />;
  const avgShare = 100 / considered.length;
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {GROUPS.map((group) => {
        const members = considered.filter((row) => quadrantOf(row, avgShare, avgMargin) === group.id);
        return (
          <section key={group.id} className="rounded-2xl bg-slate-50 p-4">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: group.color }} aria-hidden />
              {group.label}
            </h3>
            <p className="mt-1 text-xs leading-snug text-slate-500">{group.hint}</p>
            {members.length === 0 ? <p className="mt-3 text-sm text-slate-500">Κανένα αυτή τη στιγμή.</p> : (
              <ul className="mt-3 space-y-1.5 text-sm">
                {members.slice(0, GROUP_SIZE).map((row) => (
                  <li key={row.key} className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 truncate text-slate-800" title={row.label}>{row.label}</span>
                    <Margin margin={row.margin} />
                  </li>
                ))}
                {members.length > GROUP_SIZE ? <li className="text-xs text-slate-500">και άλλα {formatNumber(members.length - GROUP_SIZE)}</li> : null}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function ParetoStrip({ summary }: { summary: ParetoSummary }) {
  if (summary.count === 0) return null;
  const segments = (['A', 'B', 'C'] as const).map((cls) => ({ cls, count: { A: summary.aCount, B: summary.bCount, C: summary.cCount }[cls] }));
  return (
    <div className="mb-5">
      <p className="text-sm text-slate-600">
        <b className="font-semibold text-slate-900">{formatNumber(summary.aCount)} από τα {formatNumber(summary.count)}</b> φέρνουν 80 € από κάθε 100 € πωλήσεων. Αυτά είναι τα δυνατά μας.
      </p>
      <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {segments.map((segment) => <div key={segment.cls} className={WEIGHT[segment.cls].bar} style={{ width: `${(segment.count / summary.count) * 100}%` }} />)}
      </div>
    </div>
  );
}

export const ProfitabilityWorkspace = memo(function ProfitabilityWorkspace({
  rows,
  dimension,
  onDimensionChange,
  hasComparison,
  avgMargin,
  pareto,
  periodLabel,
  onOpenSku,
  query,
  onQueryChange: setQuery,
}: {
  rows: ProfitabilityRow[];
  dimension: ProfitDimension;
  onDimensionChange: (dimension: ProfitDimension) => void;
  hasComparison: boolean;
  avgMargin: number;
  pareto: ParetoSummary;
  periodLabel: string;
  onOpenSku?: (sku: string) => void;
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const traits = parseSkuTraits(query);
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [sortDesc, setSortDesc] = useState(true);
  const [abcFilter, setAbcFilter] = useState<AbcClass | 'all'>('all');
  const [limit, setLimit] = useState(25);
  const dimensionMeta = PROFIT_DIMENSIONS.find((item) => item.value === dimension)!;

  const filtered = useMemo(() => {
    // A finish or stone has already narrowed the sales behind the rows.
    const needle = traits ? '' : query.trim().toLocaleLowerCase('el-GR');
    const list = rows.filter(
      (row) => (abcFilter === 'all' || row.abc === abcFilter) && (!needle || row.label.toLocaleLowerCase('el-GR').includes(needle)),
    );
    const direction = sortDesc ? -1 : 1;
    return [...list].sort((a, b) => {
      if (sortKey === 'label') return direction * a.label.localeCompare(b.label, 'el');
      const av = sortKey === 'delta' ? a.delta ?? -Infinity : a[sortKey];
      const bv = sortKey === 'delta' ? b.delta ?? -Infinity : b[sortKey];
      return direction * (av - bv);
    });
  }, [rows, query, traits, abcFilter, sortKey, sortDesc]);

  const totals = useMemo(
    () =>
      filtered.reduce(
        (acc, row) => ({ revenue: acc.revenue + row.revenue, cost: acc.cost + row.cost, profit: acc.profit + row.profit, quantity: acc.quantity + row.quantity }),
        { revenue: 0, cost: 0, profit: 0, quantity: 0 },
      ),
    [filtered],
  );

  const toggleSort = (key: SortKey) => {
    if (key === sortKey) setSortDesc((value) => !value);
    else {
      setSortKey(key);
      setSortDesc(key !== 'label');
    }
  };

  const exportCsv = () => {
    const data = filtered.map((row, index) => ({
      '#': index + 1,
      [dimensionMeta.singular]: row.label,
      'Πόσο μετράει': WEIGHT[row.abc].one,
      'Κομμάτια': row.quantity,
      'Παραγγελίες': row.orders,
      'Πουλήσαμε (€)': row.revenue.toFixed(2),
      'Από κάθε 100 € πωλήσεων': row.share.toFixed(1),
      'Κόστος (€)': row.cost.toFixed(2),
      'Μένουν (€)': row.profit.toFixed(2),
      'Μένουν στα 100 €': row.margin.toFixed(1),
      ...(hasComparison ? { 'Διαφορά (%)': row.delta === null ? '' : row.delta.toFixed(1) } : {}),
    }));
    downloadFile(`﻿${convertToCSV(data)}`, `kerdoforia-${dimension}-${traits ? `${query.trim().replace(/\s+/g, '-')}-` : ''}${periodLabel.replace(/\s+/g, '-').toLowerCase()}.csv`, 'text/csv;charset=utf-8');
  };

  const header = (key: SortKey, label: string, align: 'left' | 'right' = 'right') => (
    <th
      className={`whitespace-nowrap ${TH} ${align === 'right' ? 'text-right' : 'text-left'}`}
      aria-sort={sortKey === key ? (sortDesc ? 'descending' : 'ascending') : undefined}
    >
      <button type="button" onClick={() => toggleSort(key)} className={`inline-flex items-center gap-1 transition-colors hover:text-slate-900 ${sortKey === key ? 'text-slate-900' : ''}`}>
        {label}
        {sortKey === key ? (sortDesc ? <ArrowDown size={13} aria-hidden /> : <ArrowUp size={13} aria-hidden />) : null}
      </button>
    </th>
  );

  const visible = filtered.slice(0, limit);

  return (
    <div className="space-y-5">
      <Panel
        title="Τι πουλάει και τι μας αφήνει"
        subtitle={traits ? `Όσα έφυγαν ${periodLabel}, μόνο: ${traits.label}` : `Όσα έφυγαν ${periodLabel}`}
        headerExtra={<Segmented value={dimension} onChange={onDimensionChange} options={PROFIT_DIMENSIONS.map(({ value, label }) => ({ value, label }))} ariaLabel="Πώς να τα χωρίσουμε" />}
      >
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <SearchField
            value={query}
            onChange={setQuery}
            label={`Αναζήτηση: ${dimensionMeta.label}`}
            placeholder={`${dimensionMeta.singular}, ή φινίρισμα και πέτρα, π.χ. XLR`}
            className="min-w-56 flex-1"
          />
          <Segmented<AbcClass | 'all'>
            value={abcFilter}
            onChange={setAbcFilter}
            options={[
              { value: 'all', label: 'Όλα' },
              { value: 'A', label: WEIGHT.A.label },
              { value: 'B', label: WEIGHT.B.label },
              { value: 'C', label: WEIGHT.C.label },
            ]}
            ariaLabel="Πόσο μετράνε στις πωλήσεις"
          />
          <Button icon={Download} onClick={exportCsv} disabled={filtered.length === 0}>Excel</Button>
        </div>
        <SkuSearchHint query={query} onChange={setQuery} className="-mt-3 mb-4" />

        {dimension === 'collection' && <p className="mb-3 text-xs leading-relaxed text-slate-500">Όσα κοσμήματα δεν ανήκουν σε συλλογή τα βάζουμε μαζί ανά φύλο και είδος.</p>}
        <ParetoStrip summary={pareto} />

        {filtered.length === 0 ? (
          <EmptyNote message="Δεν βρήκαμε κάτι. Δοκιμάστε άλλη λέξη ή πατήστε «Όλα»." />
        ) : (
          <div className={`-mx-5 overflow-x-auto ${filtered.length > limit ? '' : '-mb-5'}`}>
            <table className="w-full min-w-[860px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className={`${TH} text-left`}>#</th>
                  {header('label', dimensionMeta.singular, 'left')}
                  {header('quantity', 'Κομμάτια')}
                  {header('orders', 'Παραγγελίες')}
                  {header('revenue', 'Πουλήσαμε')}
                  {header('profit', 'Μένουν')}
                  {header('margin', 'Στα 100 €')}
                  {hasComparison ? header('delta', 'Διαφορά') : null}
                </tr>
              </thead>
              <tbody>
                {visible.map((row, index) => {
                  const clickable = dimension === 'product' && !row.isSpecial && row.sku && onOpenSku;
                  return (
                    <tr key={row.key} className={`group ${TABLE_ROW}`}>
                      <td className={`${TD} tabular-nums text-slate-500`}>{index + 1}</td>
                      <td className={`max-w-72 ${TD}`}>
                        <span className="flex min-w-0 items-center gap-2">
                          <WeightBadge value={row.abc} />
                          {clickable ? (
                            <button
                              type="button"
                              onClick={() => onOpenSku!(row.sku!)}
                              className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-slate-900 underline-offset-2 hover:underline"
                              title="Δείτε τον στον κατάλογο"
                            >
                              <span className="truncate">{row.label}</span>
                              <ArrowUpRight size={14} className="shrink-0 text-slate-400 group-hover:text-slate-700" aria-hidden />
                            </button>
                          ) : (
                            <span className="whitespace-normal wrap-break-word font-medium text-slate-900" title={row.label}>{row.label}</span>
                          )}
                          {row.missingCost ? <AlertTriangle size={14} className="shrink-0 text-amber-600" aria-label="Λείπει το κόστος" /> : null}
                        </span>
                      </td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{formatNumber(row.quantity)}</td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{formatNumber(row.orders)}</td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={row.revenue} className="font-semibold text-slate-900" /></td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={row.profit} className={row.profit < 0 ? 'font-semibold text-red-700' : 'text-slate-700'} /></td>
                      <td className={`${TD} text-right`}><Margin margin={row.margin} /></td>
                      {hasComparison ? <td className={`${TD} text-right`}><RowDelta row={row} newLabel="Νέο" /></td> : null}
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className={PANEL_TOTAL}>
                  <td className={TD} />
                  <td className={TD}>
                    Σύνολο {filtered.length !== rows.length ? `(${formatNumber(filtered.length)} από ${formatNumber(rows.length)})` : ''}
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>{formatNumber(totals.quantity)}</td>
                  <td className={TD} />
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.revenue} /></td>
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.profit} className={totals.profit < 0 ? 'text-red-700' : ''} /></td>
                  <td className={`${TD} text-right`}><Margin margin={totals.revenue > 0 ? (totals.profit / totals.revenue) * 100 : 0} /></td>
                  {hasComparison ? <td className={TD} /> : null}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        {filtered.length > limit ? (
          <Button className="mt-4 self-center" onClick={() => setLimit((value) => value + 50)}>
            Δείτε περισσότερα ({formatNumber(filtered.length - limit)} ακόμη)
          </Button>
        ) : null}
      </Panel>

      <Panel
        title="Τι να κάνουμε με το καθένα"
        subtitle={`Δίπλα στο καθένα, τι μένει από κάθε 100 €. Κατά μέσο όρο μένουν ${formatNumber(Math.round(avgMargin))} €.`}
      >
        <WhatToDo rows={rows} avgMargin={avgMargin} />
      </Panel>
    </div>
  );
});

// ─── Customers & sellers ───────────────────────────────────────────────────────

const CONCENTRATION_COLORS = ['#405723', '#8aa65d', '#cda23b', '#ead59a', '#d1cdc0'];

export const CustomersPanel = memo(function CustomersPanel({
  rows,
  hasComparison,
  onOpenAll,
}: {
  rows: ProfitabilityRow[];
  hasComparison: boolean;
  onOpenAll: () => void;
}) {
  const top5 = rows.slice(0, 5);
  const top5Share = top5.reduce((sum, row) => sum + row.share, 0);
  const totalRevenue = rows.reduce((sum, row) => sum + row.revenue, 0);
  const avgPerCustomer = rows.length > 0 ? totalRevenue / rows.length : 0;
  const risk = (rows[0]?.share ?? 0) >= 25 || top5Share >= 70 ? 'Πολύ' : top5Share >= 50 ? 'Αρκετά' : 'Λίγο';
  const riskClass = risk === 'Πολύ' ? 'text-amber-700' : risk === 'Αρκετά' ? 'text-amber-700' : 'text-emerald-700';

  return (
    <Panel title="Οι πελάτες μας" subtitle="Ποιοι αγοράζουν, πόσο συχνά και τι μας μένει" action={{ label: 'Όλοι', onClick: onOpenAll }}>
      {rows.length === 0 ? (
        <EmptyNote message="Δεν αγόρασε κάποιος πελάτης σε αυτό το διάστημα." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <MiniStat label="Αγόρασαν" value={formatNumber(rows.length)} />
            <MiniStat label="Ο καθένας περίπου" value={<Money value={avgPerCustomer} decimals={false} />} />
            <MiniStat label="Οι πρώτοι 5 φέρνουν" value={`${formatDecimal(top5Share, 0)} € στα 100`} />
            <MiniStat label="Στηριζόμαστε σε λίγους;" value={risk} valueClassName={riskClass} />
          </div>

          <div className="mb-5 mt-4 flex h-2 gap-px overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Τι μέρος των πωλήσεων φέρνουν οι πέντε πρώτοι πελάτες">
            {top5.map((row, index) => (
              <div key={row.key} style={{ width: `${row.share}%`, background: CONCENTRATION_COLORS[index] }} title={`${row.label}: ${formatDecimal(row.share, 1)}%`} />
            ))}
          </div>

          <div className="-mx-5 -mb-5 overflow-x-auto">
            <table className="w-full min-w-md text-sm">
              <thead>
                <tr>
                  <th className={`${TH} text-left`}>Πελάτης</th>
                  {hasComparison ? <th className={`${TH} text-right`}>Διαφορά</th> : null}
                  <th className={`${TH} text-right`}>Μένουν στα 100 €</th>
                  <th className={`${TH} text-right`}>Αγόρασε</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 10).map((row, index) => (
                  <tr key={row.key} className={TABLE_ROW}>
                    <td className={`w-full max-w-0 ${TD}`}>
                      <span className="flex items-center gap-2.5">
                        <span className="h-2.5 w-2.5 shrink-0 rounded-xs" style={{ background: CONCENTRATION_COLORS[index] ?? 'transparent' }} aria-hidden />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-900" title={row.label}>{row.label}</span>
                          <span className="block truncate text-xs text-slate-500">
                            {formatNumber(row.orders)} {row.orders === 1 ? 'παραγγελία' : 'παραγγελίες'} · περίπου <Money value={row.orders > 0 ? row.revenue / row.orders : 0} decimals={false} />
                          </span>
                        </span>
                      </span>
                    </td>
                    {hasComparison ? <td className={`${TD} text-right`}><RowDelta row={row} newLabel="Νέος" /></td> : null}
                    <td className={`${TD} text-right`}><Margin margin={row.margin} /></td>
                    <td className={`${TD} whitespace-nowrap text-right`}><Money value={row.revenue} decimals={false} className="font-semibold text-slate-900" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Panel>
  );
});

export const SellersPanel = memo(function SellersPanel({ sellers }: { sellers: FinanceSellerRanking[] }) {
  const earned = sellers.reduce((sum, seller) => sum + seller.earnedCommission, 0);
  const pending = sellers.reduce((sum, seller) => sum + seller.pendingCommission, 0);
  const max = Math.max(1, ...sellers.map((seller) => seller.revenue + seller.pendingRevenue));
  return (
    <Panel title="Οι πλασιέ μας">
      {sellers.length === 0 ? (
        <EmptyNote message="Οι πλασιέ δεν πούλησαν κάτι σε αυτό το διάστημα." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6">
            <MiniStat label="Κέρδισαν προμήθειες" value={<Money value={earned} />} />
            <MiniStat label="Θα κερδίσουν ακόμη" value={<Money value={pending} />} />
          </div>
          <ul className="-mx-5 mt-4 border-t border-slate-100">
            {sellers.slice(0, 8).map((seller) => (
              <li key={seller.id} className="border-b border-slate-100 px-5 py-2.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-slate-900">{seller.name}</span>
                  <Money value={seller.revenue} decimals={false} className="font-semibold text-slate-900" />
                </div>
                <div className="mt-1.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <div className="bg-laurel-600" style={{ width: `${(seller.revenue / max) * 100}%` }} />
                  <div className="bg-slate-300" style={{ width: `${(seller.pendingRevenue / max) * 100}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  {formatNumber(seller.orders)} {seller.orders === 1 ? 'παραγγελία' : 'παραγγελίες'} · κέρδισε <Money value={seller.earnedCommission} /> · θα κερδίσει ακόμη <Money value={seller.pendingCommission} />
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-laurel-600" aria-hidden /> Όσα έφυγαν</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden /> Όσα περιμένουν</span>
          </div>
        </>
      )}
    </Panel>
  );
});

// ─── Cost structure ────────────────────────────────────────────────────────────

const COST_SLICES = [
  { key: 'silver', label: 'Ασήμι', color: '#a5a7a8' },
  { key: 'labor', label: 'Εργατικά', color: CHART.cost },
  { key: 'materials', label: 'Πέτρες & υλικά', color: CHART.revenue },
  { key: 'other', label: 'Ειδικές δημιουργίες & άλλα', color: '#b5b1a4' },
] as const;

export const CostStructurePanel = memo(function CostStructurePanel({
  finance,
  missingCostCount,
  onOpenMissingCosts,
}: {
  finance: FinanceAnalytics;
  missingCostCount: number;
  onOpenMissingCosts: () => void;
}) {
  const hidden = useHidden();
  const { totals, costBreakdown } = finance;
  const other = Math.max(0, totals.estimatedCost - costBreakdown.silver - costBreakdown.labor - costBreakdown.materials);
  const values: Record<(typeof COST_SLICES)[number]['key'], number> = { ...costBreakdown, other };
  const slices = COST_SLICES.map((slice) => ({ ...slice, value: values[slice.key] })).filter((slice) => slice.value > 0.005);
  const cogs = totals.realizedNet > 0 ? (totals.estimatedCost / totals.realizedNet) * 100 : 0;
  const costPerPiece = totals.shippedPieces > 0 ? totals.estimatedCost / totals.shippedPieces : 0;
  const revenuePerPiece = totals.shippedPieces > 0 ? totals.realizedNet / totals.shippedPieces : 0;

  return (
    <Panel title="Τι μας κόστισαν" subtitle="Περίπου, με τις συνταγές και τις σημερινές τιμές">
      {totals.estimatedCost <= 0 ? (
        <EmptyNote message="Δεν έφυγε κάτι σε αυτό το διάστημα." />
      ) : (
        <>
          <div className="flex h-2 gap-px overflow-hidden rounded-full bg-slate-100" aria-hidden>
            {slices.map((slice) => (
              <div key={slice.key} style={{ width: `${(slice.value / totals.estimatedCost) * 100}%`, background: slice.color }} />
            ))}
          </div>
          <table className="-mx-5 mt-4 w-[calc(100%+2.5rem)] text-sm">
            <thead>
              <tr>
                <th className={`${TH} text-left`}>Τι</th>
                <th className={`${TH} text-right`}>Στα 100 €</th>
                <th className={`${TH} text-right`}>Ποσό</th>
              </tr>
            </thead>
            <tbody>
              {slices.map((slice) => (
                <tr key={slice.key} className="border-b border-slate-100 last:border-b-0">
                  <td className={`${TD} text-slate-700`}>
                    <span className="mr-2 inline-block h-2.5 w-2.5 rounded-xs" style={{ background: slice.color }} aria-hidden />
                    {slice.label}
                  </td>
                  <td className={`${TD} text-right tabular-nums text-slate-500`}>{formatDecimal((slice.value / totals.estimatedCost) * 100, 0)} €</td>
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={slice.value} className="text-slate-900" /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={PANEL_TOTAL}>
                <td className={TD} colSpan={2}>Σύνολο</td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.estimatedCost} /></td>
              </tr>
            </tfoot>
          </table>
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <MiniStat label="Κόστος στα 100 €" value={`${formatDecimal(cogs, 0)} €`} />
            <MiniStat label="Ασήμι" value={`${formatDecimal(totals.silverWeightKg, 2)} kg`} />
            <MiniStat label="Κοστίζει το κομμάτι" value={hidden ? HIDDEN : `${formatDecimal(costPerPiece, 2)} €`} />
            <MiniStat label="Το πουλάμε" value={hidden ? HIDDEN : `${formatDecimal(revenuePerPiece, 2)} €`} />
          </div>
        </>
      )}
      {missingCostCount > 0 ? (
        <button
          type="button"
          onClick={onOpenMissingCosts}
          className="mt-4 flex w-full items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-left text-sm font-medium text-amber-900 transition-colors hover:bg-amber-100"
        >
          <AlertTriangle size={16} className="shrink-0 text-amber-700" aria-hidden />
          <span className="min-w-0 flex-1">
            <b>{formatNumber(missingCostCount)}</b> {missingCostCount === 1 ? 'κωδικός δεν έχει' : 'κωδικοί δεν έχουν'} κόστος, γι’ αυτό φαίνεται ότι μας μένουν περισσότερα από όσα πραγματικά μένουν.
          </span>
          <ChevronRight size={16} className="shrink-0" aria-hidden />
        </button>
      ) : null}
    </Panel>
  );
});

// ─── Special creations, taxes, legal ───────────────────────────────────────────

export const RevenueQualityPanel = memo(function RevenueQualityPanel({ finance }: { finance: FinanceAnalytics }) {
  const { totals } = finance;
  const listValue = totals.realizedNet + totals.discount;
  const discountRate = listValue > 0 ? (totals.discount / listValue) * 100 : 0;
  const specialShare = totals.realizedNet > 0 ? (totals.specialNet / totals.realizedNet) * 100 : 0;
  const specialMargin = totals.specialNet > 0 ? (totals.specialProfit / totals.specialNet) * 100 : 0;
  return (
    <Panel title="Εκπτώσεις, ΦΠΑ και ειδικές δημιουργίες">
      <div className="grid grid-cols-2 gap-x-6">
        <MiniStat label="Κάναμε εκπτώσεις" value={<Money value={totals.discount} />} sub={`${formatDecimal(discountRate, 1)} € στα 100 €`} />
        <MiniStat label="ΦΠΑ που χρεώσαμε" value={<Money value={totals.vat} />} sub={<>πωλήσεις μαζί με ΦΠΑ <Money value={totals.realizedGross} decimals={false} /></>} />
      </div>
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">Ειδικές δημιουργίες</h3>
          <span className="text-xs tabular-nums text-slate-500">{formatDecimal(specialShare, 1)} € από κάθε 100 € πωλήσεων</span>
        </div>
        {totals.specialPieces > 0 ? (
          <div className="mt-3 grid grid-cols-3 gap-x-6">
            <MiniStat label="Πουλήσαμε" value={<Money value={totals.specialNet} decimals={false} />} />
            <MiniStat label="Κομμάτια" value={formatNumber(totals.specialPieces)} sub={`σε ${formatNumber(totals.specialCreations)} ${totals.specialCreations === 1 ? 'σχέδιο' : 'σχέδια'}`} />
            <MiniStat label="Μένουν στα 100 €" value={`${formatDecimal(specialMargin, 0)} €`} />
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-500">Δεν φτιάξαμε κάτι ειδικό σε αυτό το διάστημα.</p>
        )}
      </div>
    </Panel>
  );
});

export const LegalReconciliationPanel = memo(function LegalReconciliationPanel({
  finance,
  onOpenLegal,
}: {
  finance: FinanceAnalytics;
  onOpenLegal?: () => void;
}) {
  const { legal, totals } = finance;
  const matched = Math.abs(legal.netGap) < 1;
  const coverage = totals.realizedNet > 0 ? (legal.issuedNet / totals.realizedNet) * 100 : 0;
  return (
    <Panel
      title="Τιμολογήθηκαν όλα;"
      subtitle="Όσα στείλαμε δίπλα σε όσα τιμολογήσαμε"
      action={onOpenLegal ? { label: 'Παραστατικά', onClick: onOpenLegal } : undefined}
    >
      {legal.issuedCount === 0 ? (
        <EmptyNote message="Δεν βγήκε κάποιο τιμολόγιο σε αυτό το διάστημα." />
      ) : (
        <>
          <table className="-mx-5 w-[calc(100%+2.5rem)] text-sm">
            <tbody className="border-t border-slate-100">
              <tr className="border-b border-slate-100">
                <td className={`${TD} text-slate-700`}>Στείλαμε</td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.realizedNet} className="text-slate-900" /></td>
              </tr>
              <tr>
                <td className={`${TD} text-slate-700`}>Τιμολογήσαμε, σε {formatNumber(legal.issuedCount)} παραστατικά</td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={legal.issuedNet} className="text-slate-900" /></td>
              </tr>
            </tbody>
            <tfoot>
              <tr className={PANEL_TOTAL}>
                <td className={TD}>
                  <span className="mr-3">Διαφορά</span>
                  <StatusPill tone={matched ? 'success' : 'warning'} icon={matched ? undefined : AlertTriangle}>
                    {matched ? 'Συμφωνούν' : legal.netGap > 0 ? 'Ίσως λείπει τιμολόγιο' : 'Τιμολογήσαμε περισσότερα'}
                  </StatusPill>
                </td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={legal.netGap} className={matched ? 'text-emerald-700' : 'text-amber-700'} /></td>
              </tr>
            </tfoot>
          </table>
          <div className="mt-4 grid grid-cols-3 gap-x-6">
            <MiniStat label="Έχουν τιμολογηθεί" value={`${formatDecimal(coverage, 0)}%`} />
            <MiniStat label="ΦΠΑ στα τιμολόγια" value={<Money value={legal.issuedVat} decimals={false} />} />
            <MiniStat label="Μαζί με ΦΠΑ" value={<Money value={legal.issuedGross} decimals={false} />} />
          </div>
        </>
      )}
    </Panel>
  );
});
