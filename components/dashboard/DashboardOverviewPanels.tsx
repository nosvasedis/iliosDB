import React, { memo, useContext, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Factory,
  Info,
  PackageCheck,
  PauseCircle,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCurrency } from '../../utils/pricingEngine';
import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';
import type { AdminPage } from '../../surfaces/pageIds';
import type {
  AttentionItem,
  AttentionSeverity,
  MonthlyTrendPoint,
  PipelineStep,
  StageLoadRow,
  StuckBatchRow,
} from '../../features/dashboard/dashboardCommandViewModels';
import type { ReadyOrdersSummary } from '../../features/dashboard/dashboardMosaicViewModels';
import type { DeliveryAttentionEntry } from '../../utils/deliveryScheduling';
import { VIBRANT_STAGES } from '../production/stageConstants';
import { DASHBOARD_TERM_HINTS } from '../../features/dashboard/dashboardTermHints';
import OrderCustomerName from '../orders/OrderCustomerName';
import { ProgressBar, StatusPill } from '../ui/kit';
import {
  AXIS_TICK,
  CHART,
  ChartTooltipBox,
  ChartTooltipLine,
  DashboardPrivacyContext,
  EmptyNote,
  Money,
  Panel,
  Segmented,
  Shimmer,
} from './DashboardKit';

type Navigate = (page: AdminPage) => void;

// ─── Attention strip ───────────────────────────────────────────────────────────

const SEVERITY_STYLE: Record<AttentionSeverity, { icon: LucideIcon; tone: string }> = {
  critical: { icon: AlertOctagon, tone: 'text-red-700' },
  warning: { icon: AlertTriangle, tone: 'text-amber-700' },
  action: { icon: PackageCheck, tone: 'text-emerald-700' },
  info: { icon: Info, tone: 'text-slate-500' },
};

export const AttentionStrip = memo(function AttentionStrip({
  items,
  isLoading,
  onSelect,
}: {
  items: AttentionItem[];
  isLoading: boolean;
  onSelect: (item: AttentionItem) => void;
}) {
  if (isLoading) {
    return (
      <section className="rounded-2xl border border-slate-200 bg-white px-5 py-4" role="status" aria-label="Φόρτωση">
        <Shimmer className="h-5 w-48" />
        <div className="mt-4 grid grid-cols-1 gap-x-10 gap-y-3 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Shimmer key={index} className="h-9" />
          ))}
        </div>
      </section>
    );
  }

  if (items.length === 0) {
    return (
      <section className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4">
        <CheckCircle2 size={20} className="shrink-0 text-emerald-600" aria-hidden />
        <div>
          <p className="text-sm font-semibold text-slate-900">Όλα υπό έλεγχο</p>
          <p className="text-sm text-slate-500">Καμία εκκρεμότητα που χρειάζεται προσοχή αυτή τη στιγμή.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <h2 className="px-5 pb-2 pt-4 text-base font-semibold text-slate-900">Χρειάζονται προσοχή</h2>
      {/* Rows overlap the frame by 1px, so the last divider of each column never doubles the border. */}
      <ul className="-mb-px grid grid-cols-1 md:grid-cols-2" aria-label="Χρειάζονται προσοχή">
        {items.map((item) => {
          const { icon: Icon, tone } = SEVERITY_STYLE[item.severity];
          return (
            <li key={item.id} className="min-w-0 border-b border-slate-100 md:odd:border-r">
              <button
                type="button"
                onClick={() => onSelect(item)}
                className="group flex w-full min-w-0 items-center gap-3 px-5 py-2 text-left transition-colors hover:bg-slate-50"
              >
                <Icon size={18} className={`shrink-0 ${tone}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900">{item.title}</span>
                  <span className="block truncate text-xs text-slate-500">{item.detail}</span>
                </span>
                {item.id === 'legal' ? null : (
                  <span className={`shrink-0 text-lg font-semibold tabular-nums ${tone}`}>{formatNumber(item.count)}</span>
                )}
                <ChevronRight size={16} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" aria-hidden />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
});

// ─── Revenue trend ─────────────────────────────────────────────────────────────

type TrendMetric = 'revenue' | 'pieces';

function TrendTooltip({ active, payload, metric, hidden }: { active?: boolean; payload?: Array<{ payload: MonthlyTrendPoint }>; metric: TrendMetric; hidden: boolean }) {
  if (!active || !payload?.length) return null;
  const point = payload[0].payload;
  const money = (value: number) => (hidden ? '•••' : formatCurrency(value));
  return (
    <ChartTooltipBox title={point.label}>
      {metric === 'revenue' ? (
        <>
          <ChartTooltipLine color={CHART.revenue} label="Καθαρά έσοδα" value={money(point.revenue)} />
          <ChartTooltipLine color={CHART.profit} label="Μικτό κέρδος" value={money(point.profit)} />
          <ChartTooltipLine label="Περιθώριο" value={`${formatDecimal(point.margin, 1)}%`} />
        </>
      ) : (
        <>
          <ChartTooltipLine color={CHART.revenue} label="Τεμάχια" value={formatNumber(point.pieces)} />
          <ChartTooltipLine color={CHART.cost} label="Παραγγελίες" value={formatNumber(point.orders)} />
        </>
      )}
    </ChartTooltipBox>
  );
}

function compactEuro(value: number): string {
  if (Math.abs(value) >= 1000) return `${formatDecimal(value / 1000, value >= 10000 ? 0 : 1)}k`;
  return formatNumber(Math.round(value));
}

export const TrendPanel = memo(function TrendPanel({
  data,
  isLoading,
  className = '',
  onOpenAnalytics,
}: {
  data: MonthlyTrendPoint[];
  isLoading: boolean;
  className?: string;
  onOpenAnalytics?: () => void;
}) {
  const hidden = useContext(DashboardPrivacyContext);
  const [metric, setMetric] = useState<TrendMetric>('revenue');
  const total = data.reduce((sum, point) => sum + point.revenue, 0);
  const totalPieces = data.reduce((sum, point) => sum + point.pieces, 0);
  const hasData = data.some((point) => point.revenue !== 0 || point.pieces !== 0);
  const primaryKey = metric === 'revenue' ? 'revenue' : 'pieces';
  const secondaryKey = metric === 'revenue' ? 'profit' : 'orders';
  const secondaryColor = metric === 'revenue' ? CHART.profit : CHART.cost;

  return (
    <Panel
      title="Πορεία 12 μηνών"
      subtitle={metric === 'revenue' ? 'Καθαρά έσοδα & μικτό κέρδος ανά μήνα' : 'Τεμάχια & παραγγελίες με αποστολή ανά μήνα'}
      className={className}
      isLoading={isLoading}
      skeletonRows={6}
      action={onOpenAnalytics ? { label: 'Αναλυτικά', onClick: onOpenAnalytics } : undefined}
      headerExtra={
        <Segmented<TrendMetric>
          value={metric}
          onChange={setMetric}
          ariaLabel="Μέτρο γραφήματος"
          options={[
            { value: 'revenue', label: 'Αξία' },
            { value: 'pieces', label: 'Όγκος' },
          ]}
        />
      }
    >
      {!hasData ? (
        <EmptyNote message="Δεν υπάρχουν αποστολές τους τελευταίους 12 μήνες." />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
            <div>
              <span className="text-xs text-slate-500">Σύνολο 12μήνου</span>
              <div className="text-xl font-semibold tabular-nums text-slate-900">
                {metric === 'revenue' ? <Money value={total} /> : `${formatNumber(totalPieces)} τεμ.`}
              </div>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: CHART.revenue }} aria-hidden />{metric === 'revenue' ? 'Έσοδα' : 'Τεμάχια'}</span>
              <span className="flex items-center gap-1.5"><span className="h-0.5 w-3.5 rounded-full" style={{ backgroundColor: secondaryColor }} aria-hidden />{metric === 'revenue' ? 'Κέρδος' : 'Παραγγελίες'}</span>
            </div>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -8 }}>
                <CartesianGrid vertical={false} stroke={CHART.grid} />
                <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                <YAxis
                  yAxisId="left"
                  tick={AXIS_TICK}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                  tickFormatter={(value: number) => (metric === 'revenue' ? (hidden ? '•' : compactEuro(value)) : formatNumber(value))}
                />
                {metric === 'pieces' ? <YAxis yAxisId="right" orientation="right" hide /> : null}
                <Tooltip content={<TrendTooltip metric={metric} hidden={hidden} />} cursor={{ fill: CHART.cursor }} />
                <Bar yAxisId="left" dataKey={primaryKey} fill={CHART.revenue} radius={[3, 3, 0, 0]} maxBarSize={30} isAnimationActive={false} />
                <Line
                  yAxisId={metric === 'revenue' ? 'left' : 'right'}
                  type="monotone"
                  dataKey={secondaryKey}
                  stroke={secondaryColor}
                  strokeWidth={2}
                  dot={{ r: 3, fill: secondaryColor, stroke: '#fff', strokeWidth: 1 }}
                  activeDot={{ r: 4 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </>
      )}
    </Panel>
  );
});

// ─── Order pipeline ────────────────────────────────────────────────────────────

const PIPELINE_DOT: Record<PipelineStep['id'], string> = {
  offers: 'bg-slate-300',
  pending: 'bg-slate-500',
  production: 'bg-sky-600',
  ready: 'bg-emerald-600',
  partial: 'bg-violet-600',
  shipped: 'bg-laurel-600',
};

export const PipelinePanel = memo(function PipelinePanel({
  steps,
  isLoading,
  onNavigate,
  className = '',
}: {
  steps: PipelineStep[];
  isLoading: boolean;
  onNavigate: Navigate;
  className?: string;
}) {
  return (
    <Panel
      title="Ροή παραγγελιών"
      subtitle="Από την προσφορά ως την αποστολή"
      className={className}
      isLoading={isLoading}
      skeletonRows={6}
      hint="Ανοιχτές προσφορές και παραγγελίες ανά φάση. Η αξία είναι η καθαρή αξία που απομένει προς αποστολή."
    >
      <ol className="-mx-5 -mb-5 grid flex-1 grid-cols-1 content-start border-t border-slate-100 md:grid-cols-2 xl:grid-cols-1 xl:content-stretch">
        {steps.map((step) => (
          <li key={step.id} className="border-b border-slate-100 last:border-b-0">
            <button
              type="button"
              onClick={() => onNavigate(step.page)}
              className="flex h-full w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-slate-50"
            >
              <span className={`h-2 w-2 shrink-0 rounded-full ${PIPELINE_DOT[step.id]}`} aria-hidden />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-900">{step.label}</span>
                <span className="block truncate text-xs text-slate-500">{step.caption}</span>
              </span>
              <span className="shrink-0 text-right">
                <span className="block text-base font-semibold leading-tight tabular-nums text-slate-900">{formatNumber(step.count)}</span>
                {step.value !== null && step.value > 0 ? <Money value={step.value} decimals={false} className="block text-xs text-slate-500" /> : null}
              </span>
            </button>
          </li>
        ))}
      </ol>
    </Panel>
  );
});

// ─── Production load ───────────────────────────────────────────────────────────

export const StageLoadPanel = memo(function StageLoadPanel({
  rows,
  healthScore,
  isLoading,
  onNavigate,
  className = '',
  compact = false,
}: {
  rows: StageLoadRow[];
  healthScore: number;
  isLoading: boolean;
  onNavigate: Navigate;
  className?: string;
  compact?: boolean;
}) {
  const active = rows.filter((row) => row.pieces > 0);
  const total = active.reduce((sum, row) => sum + row.pieces, 0);
  const max = Math.max(1, ...rows.map((row) => row.pieces));
  const healthTone = healthScore >= 80 ? 'text-emerald-700' : healthScore >= 50 ? 'text-amber-700' : 'text-red-700';

  return (
    <Panel
      title="Φόρτος παραγωγής"
      subtitle={`${formatNumber(total)} τεμ. σε ${formatCount(active.reduce((sum, row) => sum + row.batches, 0), 'παρτίδα', 'παρτίδες')}`}
      className={className}
      isLoading={isLoading}
      action={{ label: 'Παραγωγή', onClick: () => onNavigate('production') }}
      hint={`Τρέχουσα κατανομή όλων των παρτίδων ανά στάδιο. Υγεία ροής = ποσοστό ενεργών παρτίδων που κινήθηκαν τις τελευταίες 48 ώρες.`}
    >
      {total === 0 ? (
        <EmptyNote message="Δεν υπάρχουν παρτίδες στην παραγωγή." icon={Factory} />
      ) : (
        <>
          <div className="mb-3 flex h-2 w-full gap-px overflow-hidden rounded-full bg-slate-100" aria-hidden>
            {active.map((row) => (
              <div key={row.stage} className={VIBRANT_STAGES[row.stage]} style={{ width: `${(row.pieces / total) * 100}%` }} title={`${row.label}: ${row.pieces}`} />
            ))}
          </div>
          <ul>
            {(compact ? active : rows).map((row) => (
              <li key={row.stage} className="flex items-center gap-2.5 border-b border-slate-100 py-1.5 text-sm">
                <span className={`h-2 w-2 shrink-0 rounded-full ${VIBRANT_STAGES[row.stage]}`} aria-hidden />
                <span className={`truncate text-slate-700 ${compact ? 'min-w-0 flex-1' : 'w-36 shrink-0'}`} title={row.label}>{compact ? row.shortLabel : row.label}</span>
                {!compact ? (
                  <>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
                      <div className={`h-full rounded-full ${VIBRANT_STAGES[row.stage]}`} style={{ width: `${(row.pieces / max) * 100}%` }} />
                    </div>
                    <span className="hidden w-16 shrink-0 text-right text-xs tabular-nums text-slate-500 sm:block">
                      {row.batches > 0 ? `${formatNumber(row.batches)} παρτ.` : '—'}
                    </span>
                  </>
                ) : null}
                <span className="flex shrink-0 items-center gap-2">
                  {row.delayed > 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-red-700" title="Καθυστερημένες παρτίδες">
                      <Timer size={13} aria-label="Καθυστερημένες παρτίδες" />{row.delayed}
                    </span>
                  ) : null}
                  {row.onHold > 0 ? (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-amber-700" title="Σε αναμονή">
                      <PauseCircle size={13} aria-label="Σε αναμονή" />{row.onHold}
                    </span>
                  ) : null}
                  <span className="w-12 text-right font-semibold tabular-nums text-slate-900">{formatNumber(row.pieces)}</span>
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-auto flex items-center justify-between pt-3 text-sm">
            <span className="text-slate-600">Υγεία ροής</span>
            <span className={`font-semibold tabular-nums ${healthTone}`}>{formatNumber(healthScore)}%</span>
          </div>
        </>
      )}
    </Panel>
  );
});

// ─── Delivery reminders ────────────────────────────────────────────────────────

function formatShortDate(value: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return '';
  return date.toLocaleDateString('el-GR', { day: 'numeric', month: 'short' });
}

export const DeliveryRemindersPanel = memo(function DeliveryRemindersPanel({
  entries,
  isLoading,
  onNavigate,
  className = '',
}: {
  entries: DeliveryAttentionEntry[];
  isLoading: boolean;
  onNavigate: Navigate;
  className?: string;
}) {
  return (
    <Panel
      title="Παραδόσεις προς χειρισμό"
      subtitle={entries.length > 0 ? `${formatNumber(entries.length)} υπενθυμίσεις σήμερα ή εκπρόθεσμες` : 'Σήμερα & εκπρόθεσμες'}
      className={className}
      isLoading={isLoading}
      hint={DASHBOARD_TERM_HINTS.deliveryAttention}
      action={{ label: 'Παραδόσεις', onClick: () => onNavigate('deliveries') }}
    >
      {entries.length === 0 ? (
        <EmptyNote message="Καμία υπενθύμιση για σήμερα." icon={CheckCircle2} />
      ) : (
        <ul className="-mx-5 -mb-5 border-t border-slate-100">
          {entries.slice(0, 5).map((entry) => (
            <li key={entry.reminder.id} className="border-b border-slate-100 last:border-b-0">
              <button
                type="button"
                onClick={() => onNavigate('deliveries')}
                className="flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors hover:bg-slate-50"
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-slate-900"><OrderCustomerName order={entry.item.order} /></span>
                  <span className="block truncate text-xs text-slate-500">{entry.reminder.reason || `Παραγγελία #${entry.item.order.id.slice(0, 8)}`}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5">
                  <StatusPill tone={entry.urgency === 'overdue' ? 'danger' : 'warning'}>
                    {entry.urgency === 'overdue' ? 'Εκπρόθεσμο' : 'Σήμερα'}
                  </StatusPill>
                  <span className="text-xs tabular-nums text-slate-500">{formatShortDate(entry.reminder.trigger_at)}</span>
                </span>
              </button>
            </li>
          ))}
          {entries.length > 5 ? (
            <li className="px-5 py-2 text-xs text-slate-500">+{formatNumber(entries.length - 5)} ακόμη</li>
          ) : null}
        </ul>
      )}
    </Panel>
  );
});

// ─── Ready orders ──────────────────────────────────────────────────────────────

export const ReadyOrdersPanel = memo(function ReadyOrdersPanel({
  summary,
  isLoading,
  onNavigate,
  className = '',
}: {
  summary: ReadyOrdersSummary;
  isLoading: boolean;
  onNavigate: Navigate;
  className?: string;
}) {
  const entries = [...summary.entries].sort((a, b) => b.readyQty - a.readyQty);
  return (
    <Panel
      title="Έτοιμες για αποστολή"
      subtitle={
        summary.total > 0
          ? `${formatNumber(summary.fullCount)} πλήρεις · ${formatNumber(summary.partialCount)} μερικές`
          : 'Παραγγελίες 100% έτοιμες'
      }
      className={className}
      isLoading={isLoading}
      action={{ label: 'Παραγγελίες', onClick: () => onNavigate('orders') }}
      hint={DASHBOARD_TERM_HINTS.readyOrders}
    >
      {entries.length === 0 ? (
        <EmptyNote message="Καμία παραγγελία έτοιμη αυτή τη στιγμή." icon={PackageCheck} />
      ) : (
        <ul className="-mx-5 -mb-5 border-t border-slate-100">
          {entries.slice(0, 5).map((entry) => {
            const progress = entry.totalQty > 0 ? ((entry.shippedQty + entry.readyQty) / entry.totalQty) * 100 : 100;
            return (
              <li key={entry.orderId} className="border-b border-slate-100 last:border-b-0">
                <button
                  type="button"
                  onClick={() => onNavigate('orders')}
                  className="w-full px-5 py-2.5 text-left transition-colors hover:bg-slate-50"
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate text-sm font-medium text-slate-900">{entry.customerName}</span>
                    <StatusPill tone={entry.kind === 'partial' ? 'external' : 'success'}>
                      {entry.kind === 'partial' ? 'Μερική' : 'Πλήρης'}
                    </StatusPill>
                  </span>
                  <span className="mt-1.5 flex items-center gap-3">
                    <ProgressBar value={progress} label="Έτοιμα ή σταλμένα τεμάχια" className="flex-1" />
                    <span className="shrink-0 text-xs tabular-nums text-slate-500">
                      {formatNumber(entry.readyQty)} έτοιμα / {formatNumber(entry.totalQty)}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
          {entries.length > 5 ? (
            <li className="px-5 py-2 text-xs text-slate-500">+{formatNumber(entries.length - 5)} ακόμη</li>
          ) : null}
        </ul>
      )}
    </Panel>
  );
});

// ─── Stuck batches ─────────────────────────────────────────────────────────────

export const StuckBatchesPanel = memo(function StuckBatchesPanel({
  total,
  rows,
  stageLabel,
  isLoading,
  onNavigate,
  className = '',
}: {
  total: number;
  rows: StuckBatchRow[];
  stageLabel: (stage: string) => string;
  isLoading: boolean;
  onNavigate: Navigate;
  className?: string;
}) {
  return (
    <Panel
      title="Κολλημένες παρτίδες"
      subtitle={total > 0 ? `${formatNumber(total)} σε αναμονή ή ακίνητες >48ω` : 'Αναμονή ή ακίνητες >48ω'}
      className={className}
      isLoading={isLoading}
      action={{ label: 'Παραγωγή', onClick: () => onNavigate('production') }}
    >
      {rows.length === 0 ? (
        <EmptyNote message="Όλες οι παρτίδες κινούνται κανονικά." icon={CheckCircle2} />
      ) : (
        <ul className="-mx-5 -mb-5 border-t border-slate-100">
          {rows.map((row) => (
            <li key={row.id} className="flex items-center gap-3 border-b border-slate-100 px-5 py-2.5 last:border-b-0">
              <span className={`h-2 w-2 shrink-0 rounded-full ${VIBRANT_STAGES[row.stage]}`} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 truncate font-mono text-sm font-semibold text-slate-900">
                  {row.label}
                  {row.priority ? <StatusPill tone="danger" className="font-sans">Επείγον</StatusPill> : null}
                </p>
                <p className="truncate text-xs text-slate-500">
                  {stageLabel(row.stage)} · {formatNumber(row.quantity)} τεμ.{row.customerName ? ` · ${row.customerName}` : ''}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2 text-right">
                {row.onHold ? (
                  <span title={row.holdReason}><StatusPill tone="warning">Αναμονή</StatusPill></span>
                ) : null}
                <span className="w-12 text-sm font-semibold tabular-nums text-red-700">{formatNumber(row.idleDays)} ημ.</span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
});
