import React, { createContext, memo, useContext, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Minus, type LucideIcon } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DialogHeader, OVERLAY, SegmentedControl } from '../ui/kit';
import DashboardTermHint from './DashboardTermHint';
import { LiveCurrency } from '../ui/LiveNumber';

// ─── Privacy ───────────────────────────────────────────────────────────────────

/** When true every monetary figure on the dashboard is blurred (showroom / shared screen). */
export const DashboardPrivacyContext = createContext(false);

/** `live`: the digits roll when the period changes. For the numbers of a story, not for tables. */
export function Money({ value, className = '', decimals, live = false }: { value: number; className?: string; decimals?: boolean; live?: boolean }) {
  const hidden = useContext(DashboardPrivacyContext);
  const text = decimals === false ? `${formatNumber(Math.round(value))} €` : formatCurrency(value);
  return (
    <span
      className={`tabular-nums transition-[filter] duration-200 ${hidden ? 'select-none blur-[7px]' : ''} ${className}`}
      aria-label={hidden ? 'Κρυφό ποσό' : undefined}
    >
      {live ? <span aria-hidden={hidden || undefined}><LiveCurrency value={decimals === false ? Math.round(value) : value} decimals={decimals === false ? 0 : 2} /></span> : text}
    </span>
  );
}

// ─── Charts ────────────────────────────────────────────────────────────────────

/** One meaning per colour in every money chart: what came in is leaf green, what is left dark laurel, what went out gold. */
export const CHART = {
  revenue: '#8aa65d',
  revenueMuted: '#d1cdc0',
  profit: '#32441d',
  cost: '#cda23b',
  previous: '#8f8b7e',
  grid: '#edeae1',
  cursor: 'rgba(80, 107, 44, 0.07)',
} as const;

export const AXIS_TICK = { fontSize: 11, fill: '#605d53' } as const;

export function ChartTooltipBox({ title, children }: { title: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="min-w-48 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs shadow-lg">
      <p className="mb-1.5 font-semibold text-slate-900">{title}</p>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

export function ChartTooltipLine({ color, label, value }: { color?: string; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-slate-500">
        {color ? <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} aria-hidden /> : null}
        {label}
      </span>
      <span className="font-semibold tabular-nums text-slate-900">{value}</span>
    </div>
  );
}

// ─── Building blocks ───────────────────────────────────────────────────────────

export function Shimmer({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse rounded-lg bg-slate-100 ${className}`} />;
}

export function PanelSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 py-1" role="status" aria-label="Φόρτωση">
      {Array.from({ length: rows }, (_, index) => (
        <Shimmer key={index} className="h-9" />
      ))}
    </div>
  );
}

/** "Nothing here" inside a panel: no frame of its own. */
export function EmptyNote({ message, icon: Icon }: { message: string; icon?: LucideIcon }) {
  return (
    <div className="flex min-h-28 flex-1 flex-col items-center justify-center gap-2 px-4 py-6 text-center">
      {Icon ? <Icon size={20} className="text-slate-400" aria-hidden /> : null}
      <p className="text-sm text-slate-500">{message}</p>
    </div>
  );
}

/** Tables inside a panel run edge to edge (`-mx-5`) and line up with its padding. */
export const PANEL_TH = 'border-y border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-500 first:pl-5 last:pr-5';
export const PANEL_TD = 'px-3 py-2 first:pl-5 last:pr-5';
export const PANEL_TOTAL = 'border-t border-slate-400 bg-slate-50 font-semibold text-slate-900';

interface PanelProps {
  title: string;
  subtitle?: string;
  hint?: string;
  /** Header link, e.g. «Όλες» → navigates to the full page */
  action?: { label: string; onClick: () => void };
  headerExtra?: React.ReactNode;
  isLoading?: boolean;
  skeletonRows?: number;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}

export const Panel = memo(function Panel({
  title,
  subtitle,
  hint,
  action,
  headerExtra,
  isLoading = false,
  skeletonRows,
  className = '',
  bodyClassName = '',
  children,
}: PanelProps) {
  return (
    <section className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white ${className}`}>
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 px-5 pb-3 pt-4">
        <div className="min-w-0 flex-1 basis-48">
          <h2 className="flex items-center gap-1.5 font-display text-lg font-bold leading-snug text-slate-900">
            <span className="min-w-0">{title}</span>
            {hint ? <DashboardTermHint text={hint} /> : null}
          </h2>
          {subtitle ? <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p> : null}
        </div>
        {headerExtra || action ? (
          <div className="flex max-w-full flex-wrap items-center gap-2">
            {headerExtra}
            {action ? (
              <button
                type="button"
                onClick={action.onClick}
                className="-mr-2 inline-flex h-8 items-center gap-0.5 rounded-lg px-2 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                {action.label}
                <ChevronRight size={14} aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}
      </header>
      <div className={`flex flex-1 flex-col px-5 pb-5 ${bodyClassName}`}>
        {isLoading ? <PanelSkeleton rows={skeletonRows} /> : children}
      </div>
    </section>
  );
});

// ─── Delta & sparkline ─────────────────────────────────────────────────────────

/** Change against the comparison period: arrow, sign and colour. */
export function DeltaBadge({ delta, inverse = false, title }: { delta: number | null; inverse?: boolean; title?: string }) {
  if (delta === null || !Number.isFinite(delta)) {
    return <span className="inline-flex items-center text-xs text-slate-400" title={title}>—</span>;
  }
  const flat = Math.abs(delta) < 0.5;
  const good = inverse ? delta < 0 : delta > 0;
  const classes = flat ? 'text-slate-500' : good ? 'text-emerald-700' : 'text-red-700';
  const Icon = flat ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-semibold tabular-nums ${classes}`} title={title}>
      <Icon size={13} aria-hidden />
      {delta > 0 ? '+' : ''}
      {formatDecimal(delta, Math.abs(delta) >= 100 ? 0 : 1)}%
    </span>
  );
}

export const Sparkline = memo(function Sparkline({
  values,
  color = CHART.previous,
  height = 28,
}: {
  values: number[];
  color?: string;
  height?: number;
}) {
  if (values.length < 2 || values.every((value) => value === 0)) return <div style={{ height }} />;
  const width = 120;
  const max = Math.max(...values);
  const min = Math.min(0, ...values);
  const range = max - min || 1;
  const points = values.map((value, index) => {
    const x = (index / (values.length - 1)) * width;
    const y = height - 3 - ((value - min) / range) * (height - 6);
    return [x, y] as const;
  });
  const line = points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const [lastX, lastY] = points[points.length - 1];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" className="w-full overflow-visible" style={{ height }} aria-hidden>
      <polyline points={line} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      {/* A zero-length round stroke stays a circle although the drawing is stretched. */}
      <line x1={lastX} y1={lastY} x2={lastX} y2={lastY} stroke={color} strokeWidth={5} strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

// ─── Key numbers ───────────────────────────────────────────────────────────────

/** Five tiles: one row when the strip is wide enough, else 3 + 2 (2 + 2 + 1 on narrow screens). */
const FIVE_UP = '*:min-w-0 *:basis-[45%] *:px-4 **:data-kpi-value:text-xl @min-[640px]:*:basis-[30%] @min-[960px]:*:basis-0';

/** Frame of the key numbers: `KpiTile`s side by side, divided by hairlines. `footer` is one full-width line under them. */
export function KpiStrip({ label, children, fiveUp = false, footer }: { label: string; children: React.ReactNode; fiveUp?: boolean; footer?: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="@container overflow-hidden rounded-2xl border border-slate-200 bg-slate-200">
      <div className={`flex flex-wrap gap-px ${fiveUp ? FIVE_UP : ''}`}>{children}</div>
      {footer ? <div className="mt-px">{footer}</div> : null}
    </div>
  );
}

/**
 * Name of a sales group. Items without a collection are named "Χωρίς συλλογή · Γυναικεία · Δαχτυλίδια":
 * show what tells them apart first, in full, and the shared part under it.
 */
export function GroupName({ name }: { name: string }) {
  const [prefix, gender, ...rest] = name.split(' · ');
  if (prefix !== 'Χωρίς συλλογή' || rest.length === 0) return <span className="block truncate" title={name}>{name}</span>;
  return (
    <span className="block whitespace-normal" title={name}>
      <span className="block wrap-break-word leading-snug">{rest.join(' · ')}</span>
      <span className="block text-xs font-normal text-slate-500">{gender} · χωρίς συλλογή</span>
    </span>
  );
}

interface KpiTileProps {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  /** `null`: nothing to compare with, so nothing is shown. */
  delta?: number | null;
  deltaLabel?: string;
  inverseDelta?: boolean;
  sparkline?: number[];
  hint?: string;
  /** Colour the number only when it asks for attention. */
  valueClassName?: string;
  isLoading?: boolean;
  onClick?: () => void;
}

/** One key number. Lives inside a `KpiStrip`. */
export const KpiTile = memo(function KpiTile({
  label,
  value,
  sub,
  delta,
  deltaLabel,
  inverseDelta,
  sparkline,
  hint,
  valueClassName = 'text-slate-900',
  isLoading = false,
  onClick,
}: KpiTileProps) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={`group flex min-w-48 flex-1 flex-col bg-white px-5 py-4 text-left ${onClick ? 'transition-colors hover:bg-slate-50' : ''}`}
    >
      <span className="flex w-full items-center gap-1.5 text-xs font-medium text-slate-500">
        <span className="min-w-0">{label}</span>
        {hint ? <DashboardTermHint text={hint} /> : null}
        {onClick ? <ChevronRight size={14} className="ml-auto shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" aria-hidden /> : null}
      </span>

      {isLoading ? (
        <span className="mt-2 block w-full space-y-2">
          <Shimmer className="h-7 w-2/3" />
          <Shimmer className="h-4 w-1/2" />
        </span>
      ) : (
        <>
          <span data-kpi-value className={`mt-1 block text-2xl font-semibold leading-tight tracking-tight tabular-nums ${valueClassName}`}>{value}</span>
          <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            {delta != null && Number.isFinite(delta) ? <DeltaBadge delta={delta} inverse={inverseDelta} title={deltaLabel} /> : null}
            {sub}
          </span>
          {sparkline ? (
            <span className="mt-auto block w-full pt-3">
              <Sparkline values={sparkline} />
            </span>
          ) : null}
        </>
      )}
    </Wrapper>
  );
});

/** The few numbers under a story: words first, then the number. Borderless, on the tint of `StoryCard`. */
export function StoryFigures({ label, items, isLoading = false }: {
  label: string;
  items: ReadonlyArray<{ id: string; label: string; value: React.ReactNode; sub?: React.ReactNode; hint?: string; onClick?: () => void }>;
  isLoading?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-3">
      {items.map((item) => {
        const Wrapper = item.onClick ? 'button' : 'div';
        return (
          <Wrapper
            key={item.id}
            {...(item.onClick ? { type: 'button' as const, onClick: item.onClick } : {})}
            className={`group min-w-44 flex-1 rounded-2xl bg-white px-4 py-3.5 text-left ${item.onClick ? 'transition-colors hover:bg-laurel-100/60' : ''}`}
          >
            <span className="flex items-center gap-1.5 text-sm text-slate-600">
              <span className="min-w-0">{item.label}</span>
              {item.hint ? <DashboardTermHint text={item.hint} /> : null}
              {item.onClick ? <ChevronRight size={16} className="ml-auto shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" aria-hidden /> : null}
            </span>
            {isLoading ? <Shimmer className="mt-2 h-7 w-2/3" /> : (
              <>
                <span className="mt-0.5 block font-display text-2xl font-bold leading-tight tabular-nums text-slate-900">{item.value}</span>
                {item.sub ? <span className="mt-0.5 block text-xs text-slate-500">{item.sub}</span> : null}
              </>
            )}
          </Wrapper>
        );
      })}
    </div>
  );
}

// ─── Small stat ────────────────────────────────────────────────────────────────

/** Supporting figure inside a panel: label over value, no box. */
export function MiniStat({
  label,
  value,
  sub,
  valueClassName = 'text-slate-900',
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`mt-0.5 text-base font-semibold tabular-nums ${valueClassName}`}>{value}</p>
      {sub ? <p className="mt-0.5 text-xs text-slate-500">{sub}</p> : null}
    </div>
  );
}

// ─── Horizontal bar list ───────────────────────────────────────────────────────

export interface BarListRow {
  key: string;
  label: React.ReactNode;
  value: number;
  /** Extra column before the value (e.g. revenue) */
  secondary?: React.ReactNode;
}

/** Ranked rows with aligned numbers; the bar compares each row with the largest. */
export const BarList = memo(function BarList({
  rows,
  formatValue = formatNumber,
  showShare = true,
}: {
  rows: BarListRow[];
  formatValue?: (value: number) => string;
  showShare?: boolean;
}) {
  const max = Math.max(1, ...rows.map((row) => row.value));
  const total = rows.reduce((sum, row) => sum + row.value, 0);
  const withSecondary = rows.some((row) => row.secondary);
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.key} className="border-b border-slate-100 last:border-b-0">
            <td className="w-1/2 max-w-0 py-2 pr-3">
              <span className="block truncate text-slate-800" title={typeof row.label === 'string' ? row.label : undefined}>{row.label}</span>
            </td>
            <td className="w-1/3 py-2 pr-3" aria-hidden>
              <span className="block h-1.5 rounded-full bg-laurel-400" style={{ width: `${Math.max(2, (row.value / max) * 100)}%` }} />
            </td>
            {withSecondary ? <td className="whitespace-nowrap py-2 pr-4 text-right text-slate-500">{row.secondary}</td> : null}
            <td className="whitespace-nowrap py-2 text-right font-semibold tabular-nums text-slate-900">{formatValue(row.value)}</td>
            {showShare && total > 0 ? (
              <td className="whitespace-nowrap py-2 pl-3 text-right text-xs tabular-nums text-slate-500">
                {formatDecimal((row.value / total) * 100, 0)}%
              </td>
            ) : null}
          </tr>
        ))}
      </tbody>
    </table>
  );
});

// ─── Ranked row ────────────────────────────────────────────────────────────────

/** One line of a ranked list. Runs edge to edge: wrap the rows in `-mx-5` inside a Panel. */
export function RankRow({
  rank,
  title,
  subtitle,
  value,
  valueSub,
  onClick,
}: {
  rank?: number;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  value: React.ReactNode;
  valueSub?: React.ReactNode;
  onClick?: () => void;
}) {
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      {...(onClick ? { type: 'button' as const, onClick } : {})}
      className={`flex w-full items-center gap-3 border-b border-slate-100 px-5 py-2.5 text-left last:border-b-0 ${onClick ? 'transition-colors hover:bg-slate-50' : ''}`}
    >
      {rank !== undefined ? <span className="w-5 shrink-0 text-right text-xs tabular-nums text-slate-500">{rank}</span> : null}
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-medium text-slate-900">{title}</div>
        {subtitle ? <div className="truncate text-xs text-slate-500">{subtitle}</div> : null}
      </div>
      <div className="shrink-0 text-right">
        <div className="text-sm font-semibold tabular-nums text-slate-900">{value}</div>
        {valueSub ? <div className="text-xs text-slate-500">{valueSub}</div> : null}
      </div>
    </Wrapper>
  );
}

// ─── Dialog ────────────────────────────────────────────────────────────────────

const DIALOG_WIDTH = {
  md: 'sm:max-w-3xl',
  xl: 'sm:max-w-[min(96vw,88rem)]',
} as const;

/**
 * Dashboard dialog: full-screen on phones, centred window from `sm` up.
 * Closes on Escape and backdrop click; locks page scroll while open.
 */
export function DashboardDialog({
  title,
  subtitle,
  icon,
  actions,
  onClose,
  size = 'md',
  fixedHeight = false,
  ariaLabel,
  children,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon: LucideIcon;
  actions?: React.ReactNode;
  onClose: () => void;
  size?: keyof typeof DIALOG_WIDTH;
  /** Fill 92vh even when content is short (split-pane layouts). */
  fixedHeight?: boolean;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  useEscapeToClose(onClose);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return createPortal(
    <div
      className={`fixed inset-0 z-220 flex items-stretch justify-center sm:items-center sm:p-4 lg:p-6 ${OVERLAY}`}
      role="dialog"
      aria-modal="true"
      aria-label={ariaLabel ?? title}
      onClick={onClose}
    >
      <div
        className={`flex w-full flex-col overflow-hidden bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200 sm:rounded-3xl ${DIALOG_WIDTH[size]} ${
          fixedHeight ? 'h-full sm:h-[92vh]' : 'max-h-full sm:max-h-[92vh]'
        }`}
        onClick={(event) => event.stopPropagation()}
      >
        <DialogHeader
          title={title}
          description={subtitle}
          icon={icon}
          onClose={onClose}
          actions={actions ? <div className="hidden flex-wrap items-center justify-end gap-2 md:flex">{actions}</div> : undefined}
        />
        {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-5 py-3 md:hidden">{actions}</div> : null}
        {children}
      </div>
    </div>,
    document.body,
  );
}

// ─── Segmented control ─────────────────────────────────────────────────────────

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ariaLabel,
}: {
  value: T;
  options: Array<{ value: T; label: string }>;
  onChange: (value: T) => void;
  ariaLabel: string;
}) {
  return <SegmentedControl value={value} options={options} onChange={onChange} label={ariaLabel} size="sm" />;
}
