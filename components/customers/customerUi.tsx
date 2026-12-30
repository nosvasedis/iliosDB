import ProductPhoto from '../products/ProductPhoto';
import React, { useState } from 'react';
import { Image as ImageIcon, MapPin, ShoppingBag } from 'lucide-react';
import { SEVERITY_META, type OverlapSeverity } from '../../features/customers/customerAssortment';
import {
  ACTIVITY_META,
  nextCategoryGap,
  TIER_META,
  tierRangeLabel,
  customerInitials,
  type CustomerActivity,
  type CustomerLocation,
  type CustomerOrderSummary,
  type CustomerTier,
} from '../../features/customers/customerLocation';
import { formatCurrency } from '../../utils/numberFormat';

/** Form control shared by the customer forms: 16px text on phones, so iOS does not zoom in. */
export const FIELD_INPUT =
  'w-full min-h-11 rounded-xl border border-slate-200 bg-white px-3 py-2 text-base text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500 sm:min-h-10 sm:text-sm';

/** Small select inside a toolbar. */
export const TOOL_SELECT =
  'h-10 cursor-pointer rounded-xl border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15';

/** Toolbar button that opens a filter; gold while the filter is on. */
export const toolButton = (on: boolean) =>
  `inline-flex h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-xl border px-3.5 text-sm font-semibold transition-colors ${on
    ? 'border-laurel-500 bg-laurel-50 text-slate-900'
    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'}`;

/** Initials on one quiet surface: the names are what tells customers apart. */
export function CustomerAvatar({ name, size = 44, className = '' }: { name: string; seed: string; size?: number; className?: string }) {
  return (
    <div
      className={`flex shrink-0 items-center justify-center rounded-xl bg-slate-200/70 font-semibold text-slate-700 ${className}`}
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.34)) }}
      aria-hidden
    >
      {customerInitials(name)}
    </div>
  );
}

const ACTIVITY_PILL: Record<CustomerActivity, string> = {
  active: 'bg-emerald-50 text-emerald-800',
  quiet: 'bg-amber-50 text-amber-800',
  inactive: 'bg-red-50 text-red-700',
  none: 'bg-slate-100 text-slate-600',
};

export function ActivityBadge({ activity, tier = null, compact = false }: { activity: CustomerActivity; tier?: CustomerTier | null; compact?: boolean }) {
  const activeTier = activity === 'active' ? tier : null;
  const meta = activeTier ? TIER_META[activeTier] : ACTIVITY_META[activity];
  const label = activeTier ? `${ACTIVITY_META.active.label} · ${meta.label}` : meta.label;
  const hint = activeTier ? `${tierRangeLabel(activeTier)} φέτος, χωρίς ΦΠΑ` : ACTIVITY_META[activity].hint;
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold leading-none ${ACTIVITY_PILL[activity]}`}
      title={hint}
      aria-label={compact ? label : undefined}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${ACTIVITY_META[activity].dot}`} />
      {compact ? null : label}
    </span>
  );
}

export function CustomerCategorySummary({ summary, plain = false }: { summary: CustomerOrderSummary; /** Without its own frame, inside a panel. */ plain?: boolean }) {
  const next = nextCategoryGap(summary.yearRevenue);
  return (
    <section className={plain ? '' : 'rounded-2xl border border-slate-200 bg-white p-4'} aria-label="Κατηγορία πελάτη βάσει ετήσιου τζίρου">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Κατηγορία φέτος</h3>
        <ActivityBadge activity={summary.activity} tier={summary.tier} />
      </div>
      <p className="mt-2 text-lg font-semibold tabular-nums text-slate-900">{formatCurrency(summary.yearRevenue)} <span className="text-xs font-normal text-slate-500">χωρίς ΦΠΑ · {summary.yearOrderCount} παραγγ. φέτος</span></p>
      <p className="mt-1 text-xs text-slate-600">{next ? `Ακόμη ${formatCurrency(next.missing)} για την κατηγορία «${next.label}».` : 'Στην ανώτερη κατηγορία ετήσιου τζίρου.'}</p>
      <p className="mt-2 text-xs leading-relaxed text-slate-500">Από 1 Ιανουαρίου έως σήμερα, με βάση την ημερομηνία παραγγελίας. Οι ακυρωμένες εξαιρούνται.</p>
    </section>
  );
}

export function locationText(location: CustomerLocation): string | null {
  const parts = [location.town, location.unitLabel].filter(Boolean) as string[];
  const unique = parts.filter((p, i) => parts.findIndex(q => q.toLocaleLowerCase('el-GR') === p.toLocaleLowerCase('el-GR')) === i);
  return unique.length ? unique.join(' · ') : location.periferiaLabel;
}

/** Where a customer is: a pin and the place, as plain text. */
export function RegionPill({ location, className = '' }: { location: CustomerLocation; className?: string }) {
  const text = locationText(location);
  if (!text) {
    return (
      <span className={`inline-flex items-center gap-1 text-xs text-slate-400 ${className}`}>
        <MapPin size={12} className="shrink-0" /> Χωρίς περιοχή
      </span>
    );
  }
  return (
    <span
      className={`inline-flex min-w-0 max-w-full items-center gap-1 text-xs font-medium text-slate-600 ${className}`}
      title={[text, location.periferiaLabel, location.postalCode].filter(Boolean).join(' · ')}
    >
      <MapPin size={12} className="shrink-0 text-slate-400" />
      <span className="truncate">{text}</span>
    </span>
  );
}

/** Lazy product photo with a neutral placeholder. */
export function ProductThumb({ src, sku, size = 36 }: { src: string | null; sku: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400" style={{ width: size, height: size }}>
      {src && !failed
        ? <ProductPhoto sku={sku} src={src} alt="" loading="lazy" decoding="async" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <ImageIcon size={Math.round(size * 0.45)} />}
    </span>
  );
}

const SEVERITY_PILL: Record<OverlapSeverity, string> = {
  critical: 'bg-red-50 text-red-700',
  high: 'bg-amber-50 text-amber-800',
  medium: 'bg-slate-100 text-slate-700',
};

/** How serious a territory overlap is. */
export function SeverityPill({ severity, label }: { severity: OverlapSeverity; label?: string }) {
  return (
    <span className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2 py-1 text-xs font-semibold leading-none ${SEVERITY_PILL[severity]}`} title={SEVERITY_META[severity].hint}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${SEVERITY_META[severity].dot}`} /> {label ?? SEVERITY_META[severity].label}
    </span>
  );
}

/** Directory chips: pieces of the filtered items bought, and the worst territory overlap. */
export function TerritoryInsightChips({ matchQty, matchLast, severity }: { matchQty?: number | null; matchLast?: number | null; severity?: OverlapSeverity | null }) {
  if (!matchQty && !severity) return null;
  return (
    <>
      {Boolean(matchQty) && (
        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-laurel-50 px-2 py-1 text-xs font-semibold leading-none text-laurel-700"
          title={matchLast ? `Τελευταία αγορά ${new Date(matchLast).toLocaleDateString('el-GR')}` : undefined}>
          <ShoppingBag size={12} /> {matchQty!.toLocaleString('el-GR')} τεμ.
        </span>
      )}
      {severity && <SeverityPill severity={severity} label={severity === 'critical' ? 'Αποκλειστικότητα' : 'Επικάλυψη'} />}
    </>
  );
}
