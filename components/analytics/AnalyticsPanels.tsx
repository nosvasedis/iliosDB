import React, { memo, useContext, useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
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
  type PeriodForecast,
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
  return <span className={`font-semibold tabular-nums ${marginTone(margin)}`} title="Περιθώριο">{formatDecimal(margin, 1)}%</span>;
}

const ABC_STYLE: Record<AbcClass, string> = {
  A: 'bg-laurel-100 text-laurel-700',
  B: 'bg-slate-200 text-slate-800',
  C: 'bg-slate-100 text-slate-500',
};

function AbcBadge({ value }: { value: AbcClass }) {
  return (
    <span
      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold ${ABC_STYLE[value]}`}
      title={value === 'A' ? 'Κατηγορία A: φέρνει το πρώτο 80% των εσόδων' : value === 'B' ? 'Κατηγορία B: το επόμενο 15% των εσόδων' : 'Κατηγορία C: το τελευταίο 5% των εσόδων'}
    >
      {value}
    </span>
  );
}

/** Change against the comparison period, or that there was nothing to compare with. */
function RowDelta({ row, newLabel }: { row: ProfitabilityRow; newLabel: string }) {
  if (row.delta === null && row.previousRevenue === 0) return <span className="text-xs font-semibold text-sky-700">{newLabel}</span>;
  return <DeltaBadge delta={row.delta} />;
}

/** Margin change expressed in percentage points. */
export function PointsDelta({ points }: { points: number | null }) {
  if (points === null || !Number.isFinite(points)) return null;
  const flat = Math.abs(points) < 0.1;
  const classes = flat ? 'text-slate-500' : points > 0 ? 'text-emerald-700' : 'text-red-700';
  return (
    <span className={`inline-flex items-center whitespace-nowrap text-xs font-semibold tabular-nums ${classes}`} title="Μεταβολή σε ποσοστιαίες μονάδες">
      {points > 0 ? '+' : ''}
      {formatDecimal(points, 1)} μον.
    </span>
  );
}

// ─── Forecast ──────────────────────────────────────────────────────────────────

/** Last line of the key numbers: where the running period is heading. */
export function ForecastRow({ forecast }: { forecast: PeriodForecast }) {
  const hidden = useHidden();
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 bg-white px-5 py-3 text-sm">
      <span className="text-slate-600">
        Πρόβλεψη τέλους περιόδου{' '}
        <span className="font-semibold tabular-nums text-slate-900">{hidden ? HIDDEN : compactEuro(forecast.projectedRevenue)}</span>
      </span>
      <span className="h-1.5 min-w-32 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        <span className="block h-full rounded-full bg-slate-600" style={{ width: `${forecast.elapsedPct}%` }} />
      </span>
      <span className="text-xs tabular-nums text-slate-500">
        {formatDecimal(forecast.elapsedPct, 0)}% της περιόδου · απομένουν {formatNumber(forecast.daysLeft)} ημέρες
      </span>
    </div>
  );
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
  const visible = expanded ? insights : insights.slice(0, 6);

  return (
    <Panel
      title="Τι αξίζει να προσέξετε"
      headerExtra={insights.length > 6 ? (
        <Button variant="quiet" size="sm" aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
          {expanded ? 'Λιγότερα' : `Όλες (${insights.length})`}
        </Button>
      ) : undefined}
    >
      {insights.length === 0 ? (
        <EmptyNote message="Όλα φαίνονται ομαλά — καμία ιδιαίτερη παρατήρηση για την περίοδο." />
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
  { value: 'money', label: 'Έσοδα & κέρδος' },
  { value: 'pieces', label: 'Τεμάχια' },
  { value: 'orders', label: 'Παραγγελίες' },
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
          <Row color={CHART.revenue} label="Έσοδα" value={money(point.revenue)} />
          <Row color={CHART.profit} label="Κέρδος" value={money(point.profit)} />
          <Row label="Περιθώριο" value={`${formatDecimal(point.margin, 1)}%`} />
          <div className="my-1.5 border-t border-slate-100" />
          <Row color={CHART.previous} label="Ίδιος μήνας πέρσι" value={money(point.lastYearRevenue)} />
          {yoy !== null ? <Row label="Μεταβολή" value={<DeltaBadge delta={yoy} />} /> : null}
        </>
      ) : (
        <>
          <Row color={CHART.revenue} label={metric === 'pieces' ? 'Τεμάχια' : 'Παραγγελίες'} value={formatNumber(metric === 'pieces' ? point.pieces : point.orders)} />
          <Row label="Έσοδα" value={money(point.revenue)} />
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
      title="Πορεία 12 μηνών"
      subtitle="Ανά μήνα αποστολής · τονισμένοι οι μήνες της επιλεγμένης περιόδου"
      className={className}
      headerExtra={<Segmented<TrendMetric> value={metric} onChange={setMetric} options={TREND_OPTIONS} ariaLabel="Μέτρο γραφήματος" />}
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600">
        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs" style={{ background: CHART.revenue }} aria-hidden /> {metric === 'money' ? 'Έσοδα' : metric === 'pieces' ? 'Τεμάχια' : 'Παραγγελίες'}</span>
        {metric === 'money' ? <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded-sm" style={{ background: CHART.profit }} aria-hidden /> Κέρδος</span> : null}
        {metric === 'money' ? (
          <button
            type="button"
            onClick={() => setShowLastYear((value) => !value)}
            aria-pressed={showLastYear}
            title={showLastYear ? 'Απόκρυψη περσινών' : 'Εμφάνιση περσινών'}
            className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1 transition-colors hover:bg-slate-100 ${showLastYear ? '' : 'text-slate-400 line-through'}`}
          >
            <span className="h-0 w-4 border-t-2 border-dashed border-slate-400" aria-hidden /> Πέρσι
          </button>
        ) : null}
        {metric === 'money' && yoy !== null ? (
          <span className="ml-auto flex items-center gap-1.5">12μηνο έναντι προηγούμενου <DeltaBadge delta={yoy} /></span>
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
              <Bar dataKey={barKey} radius={[3, 3, 0, 0]} maxBarSize={32}>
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
        <EmptyNote message="Δεν υπάρχουν αποστολές τους τελευταίους 12 μήνες." />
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
    <Panel title="Από τα έσοδα στο κέρδος" className={className}>
      {net <= 0 ? (
        <EmptyNote message="Δεν υπάρχουν έσοδα στην περίοδο." />
      ) : (
        <ul className="space-y-2">
          {bars.map(({ line, left, width }) => {
            const strong = line.kind === 'subtotal' || line.kind === 'result';
            const color = line.kind === 'minus' ? 'bg-gold-400' : line.kind === 'result' ? (line.value < 0 ? 'bg-red-600' : line.value > 0 ? 'bg-emerald-600' : 'bg-slate-400') : line.kind === 'subtotal' ? 'bg-slate-700' : 'bg-slate-300';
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
                      <span className="text-xs tabular-nums text-slate-500">{formatDecimal(share, 1)}%</span>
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
  showAbc = false,
  onOpenAll,
  className = '',
}: {
  title: string;
  subtitle: string;
  rows: ProfitabilityRow[];
  limit?: number;
  showAbc?: boolean;
  onOpenAll: () => void;
  className?: string;
}) {
  const top = rows.slice(0, limit);
  const max = Math.max(1, ...top.map((row) => row.revenue));
  return (
    <Panel title={title} subtitle={subtitle} className={className} action={{ label: 'Ανάλυση', onClick: onOpenAll }}>
      {top.length === 0 ? (
        <EmptyNote message="Δεν υπάρχουν πωλήσεις στην περίοδο." />
      ) : (
        <ul className="-mx-5 -mb-5 border-t border-slate-100">
          {top.map((row) => (
            <li key={row.key} className="min-w-0 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex min-w-0 items-center gap-2">
                  {showAbc ? <AbcBadge value={row.abc} /> : null}
                  <span className="min-w-0 font-medium text-slate-900"><GroupName name={row.label} /></span>
                  {row.missingCost ? <AlertTriangle size={14} className="shrink-0 text-amber-600" aria-label="Ελλιπές κόστος" /> : null}
                </span>
                <Money value={row.revenue} decimals={false} className="shrink-0 font-semibold text-slate-900" />
              </div>
              <div className="mt-1 flex items-center gap-3 text-xs text-slate-500">
                <span className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <span className="block h-full rounded-full bg-slate-500" style={{ width: `${Math.max(2, (row.revenue / max) * 100)}%` }} />
                </span>
                {row.delta !== null ? <DeltaBadge delta={row.delta} /> : null}
                <Margin margin={row.margin} />
                <span className="w-11 text-right tabular-nums" title="Μερίδιο εσόδων">{formatDecimal(row.share, 1)}%</span>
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

const QUADRANTS = [
  { id: 'stars', label: 'Πυλώνες', hint: 'Μεγάλο μερίδιο, υψηλό περιθώριο — προστατέψτε τα.', color: CHART.profit },
  { id: 'opportunities', label: 'Ευκαιρίες', hint: 'Υψηλό περιθώριο, μικρό μερίδιο — αξίζει προώθηση.', color: CHART.revenue },
  { id: 'volume', label: 'Όγκος χωρίς κέρδος', hint: 'Μεγάλο μερίδιο, χαμηλό περιθώριο — ελέγξτε τιμές/κόστη.', color: CHART.cost },
  { id: 'review', label: 'Υπό εξέταση', hint: 'Μικρό μερίδιο, χαμηλό περιθώριο.', color: '#a9b09d' },
] as const;

type QuadrantId = (typeof QUADRANTS)[number]['id'];

function quadrantOf(row: ProfitabilityRow, avgShare: number, avgMargin: number): QuadrantId {
  const highShare = row.share >= avgShare;
  const highMargin = row.margin >= avgMargin;
  if (highShare && highMargin) return 'stars';
  if (!highShare && highMargin) return 'opportunities';
  if (highShare) return 'volume';
  return 'review';
}

function ProfitMap({ rows, avgMargin }: { rows: ProfitabilityRow[]; avgMargin: number }) {
  const hidden = useHidden();
  const plotted = rows.filter((row) => row.revenue > 0).slice(0, 60);
  const avgShare = plotted.length > 0 ? 100 / plotted.length : 0;
  const counts = new Map<QuadrantId, number>();
  const data = plotted.map((row) => {
    const quadrant = quadrantOf(row, avgShare, avgMargin);
    counts.set(quadrant, (counts.get(quadrant) ?? 0) + 1);
    return { ...row, quadrant, x: row.share, y: row.margin, z: row.revenue };
  });

  if (data.length < 2) return <EmptyNote message="Χρειάζονται τουλάχιστον δύο εγγραφές για τον χάρτη." />;

  return (
    <div>
      <div className="h-72">
        <ResponsiveContainer width="100%" height="100%">
          <ScatterChart margin={{ top: 10, right: 16, bottom: 18, left: 0 }}>
            <CartesianGrid stroke={CHART.grid} />
            <XAxis
              type="number"
              dataKey="x"
              name="Μερίδιο"
              tick={AXIS_TICK}
              tickFormatter={(value: number) => `${formatDecimal(value, 0)}%`}
              axisLine={false}
              tickLine={false}
              label={{ value: 'Μερίδιο εσόδων', position: 'insideBottom', offset: -10, ...AXIS_TICK }}
            />
            <YAxis
              type="number"
              dataKey="y"
              name="Περιθώριο"
              width={44}
              tick={AXIS_TICK}
              tickFormatter={(value: number) => `${formatDecimal(value, 0)}%`}
              axisLine={false}
              tickLine={false}
            />
            <ZAxis type="number" dataKey="z" range={[40, 420]} />
            <ReferenceLine y={avgMargin} stroke={CHART.previous} strokeDasharray="4 4" />
            <ReferenceLine x={avgShare} stroke={CHART.previous} strokeDasharray="4 4" />
            <Tooltip
              cursor={{ strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const row = payload[0].payload as (typeof data)[number];
                const quadrant = QUADRANTS.find((item) => item.id === row.quadrant)!;
                return (
                  <ChartTooltipBox title={row.label}>
                    <Row label="Έσοδα" value={hidden ? HIDDEN : `${formatDecimal(row.revenue, 2)} €`} />
                    <Row label="Μερίδιο" value={`${formatDecimal(row.share, 1)}%`} />
                    <Row label="Περιθώριο" value={`${formatDecimal(row.margin, 1)}%`} />
                    <Row color={quadrant.color} label={quadrant.label} value={null} />
                  </ChartTooltipBox>
                );
              }}
            />
            <Scatter data={data}>
              {data.map((row) => (
                <Cell key={row.key} fill={QUADRANTS.find((item) => item.id === row.quadrant)!.color} fillOpacity={0.75} />
              ))}
            </Scatter>
          </ScatterChart>
        </ResponsiveContainer>
      </div>
      <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-slate-100 pt-4 lg:grid-cols-4">
        {QUADRANTS.map((quadrant) => (
          <div key={quadrant.id}>
            <dt className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: quadrant.color }} aria-hidden />
              {quadrant.label}
              <span className="font-medium tabular-nums text-slate-500">{formatNumber(counts.get(quadrant.id) ?? 0)}</span>
            </dt>
            <dd className="mt-0.5 text-xs leading-snug text-slate-500">{quadrant.hint}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function ParetoStrip({ summary, dimensionLabel }: { summary: ParetoSummary; dimensionLabel: string }) {
  if (summary.count === 0) return null;
  const segments: Array<{ cls: AbcClass; count: number; color: string; text: string }> = [
    { cls: 'A', count: summary.aCount, color: 'bg-laurel-600', text: '80% εσόδων' },
    { cls: 'B', count: summary.bCount, color: 'bg-slate-400', text: '15% εσόδων' },
    { cls: 'C', count: summary.cCount, color: 'bg-slate-200', text: '5% εσόδων' },
  ];
  return (
    <div className="mb-5">
      <p className="text-sm text-slate-600">
        <span className="font-semibold text-slate-900">{formatNumber(summary.aCount)}</span> από {formatNumber(summary.count)} {dimensionLabel.toLowerCase()} (
        {formatDecimal(summary.aShareOfRows, 0)}%) φέρνουν το 80% των εσόδων.
      </p>
      <div className="mt-2 flex h-1.5 gap-px overflow-hidden rounded-full" aria-hidden>
        {segments.map((segment) => (
          <div key={segment.cls} className={segment.color} style={{ width: `${(segment.count / summary.count) * 100}%` }} />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-600">
        {segments.map((segment) => (
          <span key={segment.cls} className="flex items-center gap-1.5 tabular-nums">
            <AbcBadge value={segment.cls} /> {formatNumber(segment.count)} · {segment.text}
          </span>
        ))}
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
}: {
  rows: ProfitabilityRow[];
  dimension: ProfitDimension;
  onDimensionChange: (dimension: ProfitDimension) => void;
  hasComparison: boolean;
  avgMargin: number;
  pareto: ParetoSummary;
  periodLabel: string;
  onOpenSku?: (sku: string) => void;
}) {
  const [query, setQuery] = useState('');
  const [sortKey, setSortKey] = useState<SortKey>('revenue');
  const [sortDesc, setSortDesc] = useState(true);
  const [abcFilter, setAbcFilter] = useState<AbcClass | 'all'>('all');
  const [limit, setLimit] = useState(25);
  const dimensionMeta = PROFIT_DIMENSIONS.find((item) => item.value === dimension)!;

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('el-GR');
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
  }, [rows, query, abcFilter, sortKey, sortDesc]);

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
      ABC: row.abc,
      'Τεμάχια': row.quantity,
      'Παραγγελίες': row.orders,
      'Έσοδα (€)': row.revenue.toFixed(2),
      'Μερίδιο (%)': row.share.toFixed(1),
      'Κόστος (€)': row.cost.toFixed(2),
      'Κέρδος (€)': row.profit.toFixed(2),
      'Περιθώριο (%)': row.margin.toFixed(1),
      ...(hasComparison ? { 'Μεταβολή (%)': row.delta === null ? '' : row.delta.toFixed(1) } : {}),
    }));
    downloadFile(`﻿${convertToCSV(data)}`, `kerdoforia-${dimension}-${periodLabel.replace(/\s+/g, '-').toLowerCase()}.csv`, 'text/csv;charset=utf-8');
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
        title="Πίνακας κερδοφορίας"
        subtitle={`${dimensionMeta.label} · ${periodLabel}${hasComparison ? ' · με σύγκριση περιόδου' : ''}`}
        headerExtra={<Segmented value={dimension} onChange={onDimensionChange} options={PROFIT_DIMENSIONS.map(({ value, label }) => ({ value, label }))} ariaLabel="Διάσταση ανάλυσης" />}
      >
        <div className="mb-5 flex flex-wrap items-center gap-2">
          <SearchField
            value={query}
            onChange={setQuery}
            label={`Αναζήτηση: ${dimensionMeta.label}`}
            placeholder={`Αναζήτηση ${dimensionMeta.label.toLowerCase()}…`}
            className="min-w-56 flex-1"
          />
          <Segmented<AbcClass | 'all'>
            value={abcFilter}
            onChange={setAbcFilter}
            options={[
              { value: 'all', label: 'Όλα' },
              { value: 'A', label: 'A' },
              { value: 'B', label: 'B' },
              { value: 'C', label: 'C' },
            ]}
            ariaLabel="Φίλτρο ABC"
          />
          <Button icon={Download} onClick={exportCsv} disabled={filtered.length === 0}>CSV</Button>
        </div>

        {dimension === 'collection' && <p className="mb-3 text-xs leading-relaxed text-slate-500">Οι ονομασμένες συλλογές εμφανίζονται χωριστά. Τα είδη χωρίς συλλογή αναλύονται ανά φύλο και κατηγορία, χωρίς να δημιουργούνται νέες συλλογές.</p>}
        <ParetoStrip summary={pareto} dimensionLabel={dimension === 'collection' ? 'ομάδες συλλογών / ειδών' : dimensionMeta.label} />

        {filtered.length === 0 ? (
          <EmptyNote message="Δεν βρέθηκαν εγγραφές." />
        ) : (
          <div className={`-mx-5 overflow-x-auto ${filtered.length > limit ? '' : '-mb-5'}`}>
            <table className="w-full min-w-[860px] border-collapse text-sm">
              <thead>
                <tr>
                  <th className={`${TH} text-left`}>#</th>
                  {header('label', dimensionMeta.singular, 'left')}
                  {header('quantity', 'Τεμ.')}
                  {header('orders', 'Παραγγ.')}
                  {header('revenue', 'Έσοδα')}
                  {header('share', 'Μερίδιο')}
                  {header('profit', 'Κέρδος')}
                  {header('margin', 'Περιθώριο')}
                  {hasComparison ? header('delta', 'Μεταβολή') : null}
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
                          <AbcBadge value={row.abc} />
                          {clickable ? (
                            <button
                              type="button"
                              onClick={() => onOpenSku!(row.sku!)}
                              className="inline-flex min-w-0 items-center gap-1 truncate font-medium text-slate-900 underline-offset-2 hover:underline"
                              title="Άνοιγμα στο Μητρώο"
                            >
                              <span className="truncate">{row.label}</span>
                              <ArrowUpRight size={14} className="shrink-0 text-slate-400 group-hover:text-slate-700" aria-hidden />
                            </button>
                          ) : (
                            <span className="whitespace-normal wrap-break-word font-medium text-slate-900" title={row.label}>{row.label}</span>
                          )}
                          {row.missingCost ? <AlertTriangle size={14} className="shrink-0 text-amber-600" aria-label="Ελλιπές κόστος" /> : null}
                        </span>
                      </td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{formatNumber(row.quantity)}</td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{formatNumber(row.orders)}</td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={row.revenue} className="font-semibold text-slate-900" /></td>
                      <td className={TD}>
                        <span className="ml-auto flex w-28 items-center gap-2">
                          <span className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                            <span className="block h-full rounded-full bg-slate-500" style={{ width: `${Math.min(100, Math.max(2, row.share))}%` }} />
                          </span>
                          <span className="w-12 text-right tabular-nums text-slate-600">{formatDecimal(row.share, 1)}%</span>
                        </span>
                      </td>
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
                    Σύνολο {filtered.length !== rows.length ? `(${formatNumber(filtered.length)} φιλτραρισμένα)` : ''}
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>{formatNumber(totals.quantity)}</td>
                  <td className={TD} />
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.revenue} /></td>
                  <td className={TD} />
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
            Εμφάνιση περισσότερων ({formatNumber(filtered.length - limit)} ακόμη)
          </Button>
        ) : null}
      </Panel>

      <Panel
        title="Χάρτης κερδοφορίας"
        subtitle={`Μερίδιο εσόδων × περιθώριο · γραμμές στον μέσο όρο (${formatDecimal(avgMargin, 1)}%)`}
      >
        <ProfitMap rows={rows} avgMargin={avgMargin} />
      </Panel>
    </div>
  );
});

// ─── Customers & sellers ───────────────────────────────────────────────────────

const CONCENTRATION_COLORS = ['#353b2e', '#757d6d', '#b1842c', '#d3b374', '#c8cec0'];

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
  const risk = (rows[0]?.share ?? 0) >= 25 || top5Share >= 70 ? 'Υψηλή' : top5Share >= 50 ? 'Μέτρια' : 'Χαμηλή';
  const riskClass = risk === 'Υψηλή' ? 'text-red-700' : risk === 'Μέτρια' ? 'text-amber-700' : 'text-emerald-700';

  return (
    <Panel title="Πελάτες" subtitle="Έσοδα, συχνότητα και κερδοφορία ανά πελάτη" action={{ label: 'Πλήρης πίνακας', onClick: onOpenAll }}>
      {rows.length === 0 ? (
        <EmptyNote message="Δεν υπάρχουν πωλήσεις σε πελάτες στην περίοδο." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <MiniStat label="Ενεργοί πελάτες" value={formatNumber(rows.length)} />
            <MiniStat label="Μ.Ο. ανά πελάτη" value={<Money value={avgPerCustomer} decimals={false} />} />
            <MiniStat label="Μερίδιο πρώτων 5" value={`${formatDecimal(top5Share, 0)}%`} />
            <MiniStat label="Εξάρτηση" value={risk} valueClassName={riskClass} />
          </div>

          <div className="mb-5 mt-4 flex h-2 gap-px overflow-hidden rounded-full bg-slate-100" role="img" aria-label="Συγκέντρωση εσόδων στους πέντε πρώτους πελάτες">
            {top5.map((row, index) => (
              <div key={row.key} style={{ width: `${row.share}%`, background: CONCENTRATION_COLORS[index] }} title={`${row.label}: ${formatDecimal(row.share, 1)}%`} />
            ))}
          </div>

          <div className="-mx-5 -mb-5 overflow-x-auto">
            <table className="w-full min-w-md text-sm">
              <thead>
                <tr>
                  <th className={`${TH} text-left`}>Πελάτης</th>
                  {hasComparison ? <th className={`${TH} text-right`}>Μεταβολή</th> : null}
                  <th className={`${TH} text-right`}>Περιθώριο</th>
                  <th className={`${TH} text-right`}>Μερίδιο</th>
                  <th className={`${TH} text-right`}>Έσοδα</th>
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
                            {formatNumber(row.orders)} {row.orders === 1 ? 'παραγγελία' : 'παραγγελίες'} · μ.ο. <Money value={row.orders > 0 ? row.revenue / row.orders : 0} decimals={false} />
                          </span>
                        </span>
                      </span>
                    </td>
                    {hasComparison ? <td className={`${TD} text-right`}><RowDelta row={row} newLabel="Νέος" /></td> : null}
                    <td className={`${TD} text-right`}><Margin margin={row.margin} /></td>
                    <td className={`${TD} text-right tabular-nums text-slate-600`}>{formatDecimal(row.share, 1)}%</td>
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
    <Panel title="Πλασιέ & προμήθειες">
      {sellers.length === 0 ? (
        <EmptyNote message="Δεν υπάρχουν πωλήσεις από πλασιέ στην περίοδο." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-x-6">
            <MiniStat label="Κερδισμένες προμήθειες" value={<Money value={earned} />} />
            <MiniStat label="Εκκρεμείς προμήθειες" value={<Money value={pending} />} />
          </div>
          <ul className="-mx-5 mt-4 border-t border-slate-100">
            {sellers.slice(0, 8).map((seller) => (
              <li key={seller.id} className="border-b border-slate-100 px-5 py-2.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate font-medium text-slate-900">{seller.name}</span>
                  <Money value={seller.revenue} decimals={false} className="font-semibold text-slate-900" />
                </div>
                <div className="mt-1.5 flex h-1.5 gap-px overflow-hidden rounded-full bg-slate-100" aria-hidden>
                  <div className="bg-slate-700" style={{ width: `${(seller.revenue / max) * 100}%` }} />
                  <div className="bg-slate-300" style={{ width: `${(seller.pendingRevenue / max) * 100}%` }} />
                </div>
                <p className="mt-1.5 text-xs text-slate-500">
                  {formatNumber(seller.orders)} παραγγ. · προμήθεια <Money value={seller.earnedCommission} /> · εκκρεμεί <Money value={seller.pendingCommission} />
                </p>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-700" aria-hidden /> Πραγματοποιημένα</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-300" aria-hidden /> Σε ανοιχτές παραγγελίες</span>
          </div>
        </>
      )}
    </Panel>
  );
});

// ─── Cost structure ────────────────────────────────────────────────────────────

const COST_SLICES = [
  { key: 'silver', label: 'Ασήμι', color: CHART.revenue },
  { key: 'labor', label: 'Εργατικά', color: CHART.cost },
  { key: 'materials', label: 'Πέτρες & υλικά', color: CHART.profit },
  { key: 'other', label: 'Εκτιμήσεις (SP) / λοιπά', color: '#a9b09d' },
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
    <Panel title="Δομή κόστους" subtitle="Εκτιμώμενο κόστος παραγωγής πωληθέντων">
      {totals.estimatedCost <= 0 ? (
        <EmptyNote message="Δεν υπάρχει κόστος για την περίοδο." />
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
                <th className={`${TH} text-left`}>Κόστος</th>
                <th className={`${TH} text-right`}>Μερίδιο</th>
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
                  <td className={`${TD} text-right tabular-nums text-slate-500`}>{formatDecimal((slice.value / totals.estimatedCost) * 100, 0)}%</td>
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={slice.value} className="text-slate-900" /></td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className={PANEL_TOTAL}>
                <td className={TD} colSpan={2}>Σύνολο κόστους</td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.estimatedCost} /></td>
              </tr>
            </tfoot>
          </table>
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            <MiniStat label="Κόστος / έσοδα" value={`${formatDecimal(cogs, 0)}%`} />
            <MiniStat label="Ασήμι" value={`${formatDecimal(totals.silverWeightKg, 2)} kg`} />
            <MiniStat label="Κόστος/τεμ." value={hidden ? HIDDEN : `${formatDecimal(costPerPiece, 2)} €`} />
            <MiniStat label="Τιμή/τεμ." value={hidden ? HIDDEN : `${formatDecimal(revenuePerPiece, 2)} €`} />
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
            <b>{formatNumber(missingCostCount)}</b> {missingCostCount === 1 ? 'κωδικός δεν έχει' : 'κωδικοί δεν έχουν'} κόστος — το κέρδος υπερεκτιμάται.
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
    <Panel title="Ποιότητα εσόδων" subtitle="Εκπτώσεις, ΦΠΑ και ειδικές κατασκευές">
      <div className="grid grid-cols-2 gap-x-6">
        <MiniStat label="Εκπτώσεις" value={<Money value={totals.discount} />} sub={`${formatDecimal(discountRate, 1)}% της αξίας τιμοκαταλόγου`} />
        <MiniStat label="ΦΠΑ αποστολών" value={<Money value={totals.vat} />} sub={<>Μικτά <Money value={totals.realizedGross} decimals={false} /></>} />
      </div>
      <div className="mt-5 border-t border-slate-100 pt-4">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="text-sm font-semibold text-slate-900">Ειδικές κατασκευές (SP)</h3>
          <span className="text-xs tabular-nums text-slate-500">{formatDecimal(specialShare, 1)}% των εσόδων</span>
        </div>
        {totals.specialPieces > 0 ? (
          <div className="mt-3 grid grid-cols-3 gap-x-6">
            <MiniStat label="Έσοδα" value={<Money value={totals.specialNet} decimals={false} />} />
            <MiniStat label="Κομμάτια" value={`${formatNumber(totals.specialCreations)} · ${formatNumber(totals.specialPieces)} τεμ.`} />
            <MiniStat label="Εκτ. περιθώριο" value={`${formatDecimal(specialMargin, 0)}%`} />
          </div>
        ) : (
          <p className="mt-1 text-sm text-slate-500">Καμία ειδική κατασκευή στην περίοδο.</p>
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
      title="Συμφωνία με παραστατικά"
      subtitle="Αποστολές έναντι εκδοθέντων παραστατικών (χωρίς δελτία αποστολής)"
      action={onOpenLegal ? { label: 'Παραστατικά', onClick: onOpenLegal } : undefined}
    >
      {legal.issuedCount === 0 ? (
        <EmptyNote message="Δεν έχουν εκδοθεί παραστατικά στην περίοδο." />
      ) : (
        <>
          <table className="-mx-5 w-[calc(100%+2.5rem)] text-sm">
            <tbody className="border-t border-slate-100">
              <tr className="border-b border-slate-100">
                <td className={`${TD} text-slate-700`}>Πραγματοποιημένα (αποστολές)</td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={totals.realizedNet} className="text-slate-900" /></td>
              </tr>
              <tr>
                <td className={`${TD} text-slate-700`}>Καθαρή αξία παραστατικών ({formatNumber(legal.issuedCount)})</td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={legal.issuedNet} className="text-slate-900" /></td>
              </tr>
            </tbody>
            <tfoot>
              <tr className={PANEL_TOTAL}>
                <td className={TD}>
                  <span className="mr-3">Διαφορά</span>
                  <StatusPill tone={matched ? 'success' : 'warning'} icon={matched ? undefined : AlertTriangle}>
                    {matched ? 'Τα ποσά συμφωνούν' : legal.netGap > 0 ? 'Ατιμολόγητες αποστολές' : 'Τιμολογήθηκαν περισσότερα'}
                  </StatusPill>
                </td>
                <td className={`${TD} whitespace-nowrap text-right`}><Money value={legal.netGap} className={matched ? 'text-emerald-700' : 'text-amber-700'} /></td>
              </tr>
            </tfoot>
          </table>
          <div className="mt-4 grid grid-cols-3 gap-x-6">
            <MiniStat label="Κάλυψη" value={`${formatDecimal(coverage, 0)}%`} />
            <MiniStat label="ΦΠΑ" value={<Money value={legal.issuedVat} decimals={false} />} />
            <MiniStat label="Μικτά" value={<Money value={legal.issuedGross} decimals={false} />} />
          </div>
        </>
      )}
    </Panel>
  );
});
