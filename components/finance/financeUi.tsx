import Spinner from '../ui/Spinner';
import React from 'react';
import { createPortal } from 'react-dom';
import { CATEGORY_ICON_MAP } from './categoryIcons';
import { HardHat, Receipt, Store, UserRound, Wrench, Zap, type LucideIcon } from 'lucide-react';
import { dateOnly, formatEuro, PAYMENT_METHOD_LABELS } from '../../features/finance/financeMath';
import type { FinanceBilling, FinancePartyKind, FinancePaymentMethod } from '../../features/finance/types';
import { useUI } from '../UIProvider';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DialogFooter, DialogHeader, Field, FilterChip, INPUT, OVERLAY, SegmentedControl } from '../ui/kit';

export { Field };

/** Icons the user can pick for a category; stored by key (full grouped library in categoryIcons). */
export const CATEGORY_ICONS = CATEGORY_ICON_MAP;

export const CATEGORY_COLORS = [
  '#ef4444', '#f43f5e', '#ec4899', '#d946ef', '#a855f7', '#8b5cf6', '#6366f1', '#3b82f6',
  '#0ea5e9', '#06b6d4', '#14b8a6', '#10b981', '#22c55e', '#84cc16', '#eab308', '#f59e0b',
  '#f97316', '#b45309', '#78716c', '#64748b', '#334155', '#0f172a',
];

export function CategoryGlyph({ icon, color, size = 'md' }: { icon?: string | null; color: string; size?: 'sm' | 'md' | 'lg' }) {
  const Icon = (icon && CATEGORY_ICONS[icon]) || Receipt;
  const box = size === 'sm' ? 'h-7 w-7 rounded-lg' : size === 'lg' ? 'h-12 w-12 rounded-xl' : 'h-9 w-9 rounded-xl';
  return (
    <span className={`flex shrink-0 items-center justify-center ${box}`} style={{ backgroundColor: `${color}1f`, color }}>
      <Icon size={size === 'sm' ? 14 : size === 'lg' ? 22 : 17} aria-hidden />
    </span>
  );
}

export const PARTY_KIND_META: Record<FinancePartyKind, { label: string; pluralLabel: string; icon: LucideIcon; tone: string }> = {
  supplier: { label: 'Προμηθευτής', pluralLabel: 'Προμηθευτές', icon: Store, tone: 'bg-emerald-50 text-emerald-700 ring-emerald-100' },
  worker: { label: 'Συνεργάτης', pluralLabel: 'Συνεργάτες', icon: HardHat, tone: 'bg-amber-50 text-amber-700 ring-amber-100' },
  utility: { label: 'Πάροχος', pluralLabel: 'Πάροχοι', icon: Zap, tone: 'bg-sky-50 text-sky-700 ring-sky-100' },
  service: { label: 'Υπηρεσία', pluralLabel: 'Υπηρεσίες', icon: Wrench, tone: 'bg-violet-50 text-violet-700 ring-violet-100' },
  person: { label: 'Πρόσωπο', pluralLabel: 'Πρόσωπα', icon: UserRound, tone: 'bg-slate-100 text-slate-700 ring-slate-200' },
};

/** Τ (με παραστατικό) is ink, Χ (χωρίς) is gold, everywhere the two are compared. */
export const BILLING_TONE: Record<FinanceBilling, { chip: string; bar: string; text: string; hex: string }> = {
  T: { chip: 'bg-slate-100 text-slate-800', bar: 'bg-slate-700', text: 'text-slate-700', hex: '#4c4a40' },
  X: { chip: 'bg-gold-50 text-gold-700', bar: 'bg-gold-500', text: 'text-gold-700', hex: '#b1842c' },
};

export function BillingBadge({ billing, compact = false }: { billing: FinanceBilling; compact?: boolean }) {
  return (
    <span
      title={billing === 'T' ? 'Τ: με τιμολόγιο ή απόδειξη' : 'Χ: μετρητά, χωρίς παραστατικό'}
      className={`inline-flex h-6 min-w-6 shrink-0 items-center justify-center whitespace-nowrap rounded-md px-1.5 text-xs font-semibold ${BILLING_TONE[billing].chip}`}
    >
      {billing === 'T' ? 'Τ' : 'Χ'}{compact ? '' : billing === 'T' ? ' · τιμολόγιο' : ' · μετρητά'}
    </span>
  );
}

/** «Τ 1.200 € · Χ 300 €» under a total. */
export function BillingPair({ t, x, className = '' }: { t: number; x: number; className?: string }) {
  return (
    <span className={`whitespace-nowrap tabular-nums ${className}`}>
      <span className={BILLING_TONE.T.text}>Τ {formatEuro(t, 0)}</span>
      <span className="text-slate-400"> · </span>
      <span className={BILLING_TONE.X.text}>Χ {formatEuro(x, 0)}</span>
    </span>
  );
}

/** Two-tone Τ/Χ bar; the faded part shows what is still to come. */
export function SplitBar({ t, x, collectedT = 0, collectedX = 0, height = 'h-2' }: { t: number; x: number; collectedT?: number; collectedX?: number; height?: string }) {
  const total = Math.max(0.01, t + x);
  const tWidth = (Math.max(0, t) / total) * 100;
  const xWidth = (Math.max(0, x) / total) * 100;
  const fill = (part: number, collected: number) => (part > 0 ? Math.min(100, (Math.max(0, collected) / part) * 100) : 0);
  return (
    <div className={`flex w-full gap-px overflow-hidden rounded-full bg-slate-100 ${height}`}>
      {tWidth > 0 && (
        <div className="relative h-full bg-slate-300" style={{ width: `${tWidth}%` }}>
          <div className="absolute inset-y-0 left-0 bg-slate-700" style={{ width: `${fill(t, collectedT)}%` }} />
        </div>
      )}
      {xWidth > 0 && (
        <div className="relative h-full bg-gold-200" style={{ width: `${xWidth}%` }}>
          <div className="absolute inset-y-0 left-0 bg-gold-500" style={{ width: `${fill(x, collectedX)}%` }} />
        </div>
      )}
    </div>
  );
}

export function BillingToggle({ value, onChange, allowAll = false }: { value: FinanceBilling | 'all'; onChange: (value: any) => void; allowAll?: boolean }) {
  const options: Array<{ value: FinanceBilling | 'all'; label: string }> = allowAll
    ? [{ value: 'all', label: 'Όλα μαζί' }, { value: 'T', label: 'Τ · Τιμολόγιο' }, { value: 'X', label: 'Χ · Μετρητά' }]
    : [{ value: 'T', label: 'Τ · Τιμολόγιο' }, { value: 'X', label: 'Χ · Μετρητά' }];
  return <SegmentedControl value={value} options={options} onChange={onChange} label="Με τιμολόγιο ή μετρητά" />;
}

export function PaymentMethodPicker({ value, onChange }: { value: FinancePaymentMethod; onChange: (value: FinancePaymentMethod) => void }) {
  return (
    <div role="group" aria-label="Τρόπος πληρωμής" className="flex flex-wrap gap-1.5">
      {(Object.keys(PAYMENT_METHOD_LABELS) as FinancePaymentMethod[]).map((key) => (
        <FilterChip key={key} active={value === key} onClick={() => onChange(key)}>{PAYMENT_METHOD_LABELS[key]}</FilterChip>
      ))}
    </div>
  );
}

export function Money({ value, className = '', signed = false }: { value: number; className?: string; signed?: boolean }) {
  return (
    <span className={`tabular-nums ${className}`}>
      {signed && value > 0.004 ? '+' : ''}{formatEuro(value)}
    </span>
  );
}

/** One framed section. `bodyClassName="p-0"` for tables and lists that run edge to edge. */
export function SectionCard({ title, subtitle, actions, children, className = '', bodyClassName = 'p-5' }: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border border-slate-200 bg-white ${className}`}>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
        <div className="min-w-0 flex-1 basis-56">
          <h3 className="font-display text-lg font-bold leading-snug text-slate-900">{title}</h3>
          {subtitle ? <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex max-w-full flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className={bodyClassName === 'p-5' ? 'px-5 pb-5' : bodyClassName}>{children}</div>
    </section>
  );
}

export function EmptyNote({ icon: Icon, title, detail, action }: { icon?: LucideIcon; title: string; detail?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1.5 px-6 py-8 text-center">
      {Icon ? <Icon size={20} className="mb-1 text-slate-400" aria-hidden /> : null}
      <p className="text-sm font-semibold text-slate-800">{title}</p>
      {detail ? <p className="max-w-sm text-sm text-slate-500">{detail}</p> : null}
      {action}
    </div>
  );
}

/** Spent against a budget: turns amber close to it and red over it. */
export function ProgressBar({ ratio, tone }: { ratio: number; tone?: string }) {
  const color = tone || (ratio > 1 ? 'bg-red-600' : ratio >= 0.9 ? 'bg-amber-500' : 'bg-emerald-600');
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-slate-200/70">
      <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(100, Math.max(0, ratio * 100))}%` }} />
    </div>
  );
}

/** 16px on phones, so the screen does not zoom in when a field is tapped. */
export const inputClass = `${INPUT} max-md:min-h-11 max-md:text-base!`;
export const labelClass = 'mb-1.5 block text-xs font-semibold text-slate-600';
export const primaryButton =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-laurel-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-laurel-700 disabled:cursor-not-allowed disabled:opacity-50';
export const secondaryButton =
  'inline-flex h-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
export const ghostButton =
  'inline-flex h-8 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900';

/** "2026-01-17" (or a timestamp) as 17/1/2026. */
export function formatDay(value: string | null | undefined): string {
  const [year, month, day] = dateOnly(value).split('-').map(Number);
  return year && month && day ? `${day}/${month}/${year}` : value || '—';
}

/** Cells of the tables inside a flush `SectionCard`. */
export const TH = 'whitespace-nowrap px-3 py-2 first:pl-5 last:pr-5';
export const TD = 'px-3 py-2.5 first:pl-5 last:pr-5';

/** Label over a set of buttons. (A real <label> would press the first one.) */
export function GroupField({ label, children, className = '' }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div role="group" aria-label={label} className={className}>
      <span className={labelClass}>{label}</span>
      {children}
    </div>
  );
}

/** Closing a window with something already written in it asks first. */
export function useGuardedClose(dirty: boolean, onClose: () => void): () => void {
  const { confirm } = useUI();
  const asking = React.useRef(false);
  return async () => {
    if (!dirty) { onClose(); return; }
    if (asking.current) return;
    asking.current = true;
    const leave = await confirm({ title: 'Να κλείσει χωρίς αποθήκευση;', message: 'Όσα γράψατε εδώ δεν έχουν αποθηκευτεί.', confirmText: 'Κλείσιμο', cancelText: 'Συνέχεια', isDestructive: true });
    asking.current = false;
    if (leave) onClose();
  };
}

export function FinanceModal({ title, eyebrow, icon, onClose, busy = false, children, footer, size = 'md', flush = false, className = '' }: {
  title: React.ReactNode;
  /** What this window is, under the name it is about. */
  eyebrow?: string;
  icon?: LucideIcon;
  onClose: () => void;
  busy?: boolean;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  /** The content brings its own scrolling body and footer. */
  flush?: boolean;
  className?: string;
}) {
  useEscapeToClose(onClose, busy);
  const titleId = React.useId();
  const width = { sm: 'max-w-md', md: 'max-w-2xl', lg: 'max-w-4xl', xl: 'max-w-6xl' }[size];
  // Portal: a modal opened from inside another (transformed) modal must still cover the screen.
  return createPortal(
    <div
      className={`fixed inset-0 z-150 flex items-end justify-center sm:items-center sm:p-4 ${OVERLAY}`}
      onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200 sm:rounded-3xl ${width} ${className}`}
      >
        <DialogHeader title={title} description={eyebrow} icon={icon} onClose={onClose} closeDisabled={busy} titleId={titleId} />
        {flush ? children : <div className="flex-1 overflow-y-auto p-5 custom-scrollbar">{children}</div>}
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </div>
    </div>,
    document.body,
  );
}

export function SaveButton({ busy, disabled, onClick, children }: { busy?: boolean; disabled?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={busy || disabled} className={primaryButton}>
      {busy ? <Spinner size={16} /> : null}
      {children}
    </button>
  );
}

/** Parses Greek or dotted decimals ("12,5" / "12.5"). */
export function parseAmount(value: string): number {
  const normalized = value.replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.');
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function AmountInput({ value, onChange, autoFocus, large = false, hero = false, placeholder = '0,00', label }: {
  value: string;
  onChange: (value: string) => void;
  autoFocus?: boolean;
  /** The amount the window is about. */
  large?: boolean;
  /** The one question of a step: the biggest thing on it. */
  hero?: boolean;
  placeholder?: string;
  /** Accessible name when no Field is around it. */
  label?: string;
}) {
  return (
    <div className="relative">
      <input
        inputMode="decimal"
        autoFocus={autoFocus}
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value.replace(/[^\d,.\-]/g, ''))}
        aria-label={label}
        className={hero
          ? 'h-20 w-full rounded-2xl border border-slate-200 bg-white pl-12 pr-12 text-center font-display text-4xl font-bold tabular-nums text-slate-900 outline-hidden transition-colors placeholder:text-slate-300 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15'
          : `${inputClass} pr-8 text-right font-semibold tabular-nums ${large ? 'text-xl!' : ''}`}
      />
      <span className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-slate-500 ${hero ? 'right-5 text-2xl' : 'right-3 text-sm'}`}>€</span>
    </div>
  );
}

export const amountToInput = (value: number | null | undefined): string =>
  value === null || value === undefined || value === 0 ? '' : String(Math.round(value * 100) / 100).replace('.', ',');
