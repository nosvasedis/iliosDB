import { parseSkuTraits, skuTraitTest } from '../../utils/skuTraits';
import React, { useId } from 'react';
import { Search, X, type LucideIcon } from 'lucide-react';
import * as m from 'motion/react-m';
import { transition } from './motion';

/**
 * The shared building blocks of every screen. See components/ui/DESIGN.md for when to use which.
 * Colour rule: laurel = action and selection, everything else = a status that means something.
 */

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'external' | 'brand';

// ── Actions ──────────────────────────────────────────────────────────────

const BUTTON_VARIANT = {
  primary: 'bg-laurel-600 text-white hover:bg-laurel-700',
  secondary: 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
  quiet: 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900',
  danger: 'bg-red-700 text-white hover:bg-red-800',
  'danger-quiet': 'text-red-700 hover:bg-red-50',
} as const;

const BUTTON_SIZE = {
  sm: 'h-8 max-md:min-h-10 gap-1.5 rounded-lg px-2.5 text-xs',
  md: 'h-10 max-md:min-h-11 gap-2 rounded-xl px-4 text-sm',
  /** Phones and tablets: comfortable touch target. */
  lg: 'h-12 gap-2 rounded-xl px-5 text-base',
} as const;

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: keyof typeof BUTTON_VARIANT;
  size?: keyof typeof BUTTON_SIZE;
  icon?: LucideIcon;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon: Icon, className = '', type = 'button', children, ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={`inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${BUTTON_SIZE[size]} ${BUTTON_VARIANT[variant]} ${className}`}
      {...rest}
    >
      {Icon ? <Icon size={size === 'sm' ? 14 : 17} className={variant === 'primary' ? 'text-white/85' : undefined} aria-hidden /> : null}
      {children}
    </button>
  );
});

export interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  icon: LucideIcon;
  /** Read by screen readers and shown as the tooltip. */
  label: string;
  active?: boolean;
  danger?: boolean;
  size?: 'sm' | 'md' | 'lg';
  bordered?: boolean;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon: Icon, label, active = false, danger = false, size = 'md', bordered = false, className = '', type = 'button', ...rest },
  ref,
) {
  const box = size === 'sm' ? 'h-8 w-8 max-md:min-h-10 max-md:min-w-10 rounded-lg' : size === 'lg' ? 'h-11 w-11 rounded-xl' : 'h-10 w-10 max-md:min-h-11 max-md:min-w-11 rounded-xl';
  const colour = active
    ? 'bg-slate-200/80 text-slate-900'
    : danger
      ? 'text-slate-500 hover:bg-red-50 hover:text-red-700'
      : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900';
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={`inline-grid shrink-0 place-items-center transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${box} ${colour} ${bordered ? 'border border-slate-200 bg-white' : ''} ${className}`}
      {...rest}
    >
      <Icon size={size === 'sm' ? 16 : 18} aria-hidden />
    </button>
  );
});

// ── Choosing a view ──────────────────────────────────────────────────────

export interface Choice<T extends string> {
  value: T;
  label: string;
  icon?: LucideIcon;
  count?: number;
  /** Hide the text (it stays as tooltip and accessible name), e.g. grid / list. */
  iconOnly?: boolean;
  disabled?: boolean;
}

interface ChoiceProps<T extends string> {
  value: T;
  options: ReadonlyArray<Choice<T>>;
  onChange: (value: T) => void;
  /** Accessible name of the group. */
  label: string;
  className?: string;
}

const Count = ({ children }: { children: React.ReactNode }) => (
  <span className="text-xs font-medium tabular-nums text-slate-500">{children}</span>
);

/** Keeps the chosen option visible when the row is wider than the screen. Moves only the row, never the page. */
function useActiveInView(value: string) {
  const row = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const box = row.current;
    const active = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!box || !active || box.scrollWidth <= box.clientWidth) return;
    const offset = active.getBoundingClientRect().left - box.getBoundingClientRect().left;
    box.scrollLeft += offset - (box.clientWidth - active.offsetWidth) / 2;
  }, [value]);
  return row;
}

/** The mark of the chosen option. It travels to the next choice, and never moves for any other reason. */
function ChosenMark({ group, value, className, radius }: { group: string; value: string; className: string; radius?: number }) {
  return <m.span aria-hidden layoutId={group} layoutDependency={value} transition={transition('glide')} style={{ borderRadius: radius }} className={`pointer-events-none absolute ${className}`} />;
}

/** Sections of a page. One row per page at most, under the title. */
export function PageTabs<T extends string>({ value, options, onChange, label, className = '' }: ChoiceProps<T>) {
  const row = useActiveInView(value);
  const mark = useId();
  return (
    <div ref={row} role="group" aria-label={label} className={`ilios-no-scrollbar flex max-w-full gap-6 overflow-x-auto border-b border-slate-200 ${className}`}>
      {options.map(({ value: option, label: text, icon: Icon, count, disabled }) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option)}
            className={`relative flex shrink-0 items-center gap-2 whitespace-nowrap px-0.5 pb-3.5 pt-2 text-sm font-semibold transition-colors disabled:opacity-40 ${active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'}`}
          >
            {active ? <ChosenMark group={mark} value={value} className="inset-x-0 bottom-0 h-0.5 bg-laurel-500" /> : null}
            {Icon ? <Icon size={16} className={active ? 'text-laurel-600' : undefined} aria-hidden /> : null}
            {text}
            {count !== undefined ? <Count>{count}</Count> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Two to five alternatives for the same content: period, grid/list, active/archive. */
export function SegmentedControl<T extends string>({ value, options, onChange, label, className = '', size = 'md' }: ChoiceProps<T> & { size?: 'sm' | 'md' }) {
  const row = useActiveInView(value);
  const mark = useId();
  return (
    <div ref={row} role="group" aria-label={label} className={`ilios-no-scrollbar isolate inline-flex max-w-full shrink-0 items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-200/60 p-1 ${className}`}>
      {options.map(({ value: option, label: text, icon: Icon, count, iconOnly, disabled }) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            aria-label={iconOnly ? text : undefined}
            title={iconOnly ? text : undefined}
            disabled={disabled}
            onClick={() => onChange(option)}
            className={`relative inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors disabled:opacity-40 ${size === 'sm' ? 'h-7 text-xs' : 'h-8 text-sm'} ${iconOnly ? 'w-9' : 'px-3'} ${active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'}`}
          >
            {/* Under every label (-z-10), so it passes behind the options between. */}
            {active ? <ChosenMark group={mark} value={value} radius={10} className="inset-0 -z-10 bg-white shadow-xs" /> : null}
            {Icon ? <Icon size={16} aria-hidden /> : null}
            {iconOnly ? null : text}
            {count !== undefined ? <Count>{count}</Count> : null}
          </button>
        );
      })}
    </div>
  );
}

/** One filter that can be on or off. */
export function FilterChip({ active, onClick, icon: Icon, count, dot, children, className = '' }: {
  active: boolean;
  onClick: () => void;
  icon?: LucideIcon;
  count?: number;
  /** Class of a small status dot, e.g. `bg-emerald-600`. */
  dot?: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors ${active ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'} ${className}`}
    >
      {dot ? <span className={`h-1.5 w-1.5 rounded-full ${dot}`} aria-hidden /> : null}
      {Icon ? <Icon size={14} aria-hidden /> : null}
      {children}
      {count !== undefined ? <span className={`font-medium tabular-nums ${active ? 'text-laurel-700' : 'text-slate-500'}`}>{count}</span> : null}
    </button>
  );
}

// ── Input ────────────────────────────────────────────────────────────────

export const INPUT =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500';

export function Field({ label, hint, error, children, className = '' }: { label: string; hint?: React.ReactNode; error?: string | null; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-xs font-medium text-red-700">{error}</span> : hint ? <span className="mt-1 block text-xs text-slate-500">{hint}</span> : null}
    </label>
  );
}

export interface SearchFieldProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'size'> {
  value: string;
  onChange: (value: string) => void;
  /** Accessible name. */
  label: string;
  size?: 'md' | 'lg';
  /** Shown at the end while the field is empty, e.g. a `/` key hint. */
  trailing?: React.ReactNode;
  /** The box finds codes: X, XLR and LR are read as a finish and a stone, and the field says so. `names`: it finds people too. */
  skuAware?: boolean | 'names';
}

/** «Επίχρυσο · Λαμπραδορίτης», inside the field: how a code search was read. */
export function SkuReading({ query, names = false }: { query: string; names?: boolean }) {
  const traits = skuTraitTest(query, { names }) && parseSkuTraits(query);
  return traits ? <span role="status" title={`Βρίσκει: ${traits.label}`} className="max-w-[45%] shrink-0 truncate rounded-md bg-laurel-100 px-2 py-0.5 text-xs font-semibold text-laurel-800">{traits.label}</span> : null;
}

export const SearchField = React.forwardRef<HTMLInputElement, SearchFieldProps>(function SearchField(
  { value, onChange, label, size = 'md', trailing, skuAware = false, className = '', ...rest },
  ref,
) {
  return (
    <div className={`flex min-w-0 items-center gap-2 rounded-xl border border-slate-200 bg-white pl-3 pr-1.5 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300 ${size === 'lg' ? 'h-12' : 'h-10'} ${className}`}>
      <Search size={16} className="shrink-0 text-slate-400" aria-hidden />
      <input
        ref={ref}
        type="text"
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`h-full min-w-0 flex-1 bg-transparent text-slate-900 outline-hidden placeholder:text-slate-400 ${size === 'lg' ? 'text-base' : 'text-sm'}`}
        {...rest}
      />
      {skuAware ? <SkuReading query={value} names={skuAware === 'names'} /> : null}
      {value ? <IconButton icon={X} label="Καθαρισμός αναζήτησης" size="sm" onClick={() => onChange('')} /> : trailing}
    </div>
  );
});

// ── Showing things ───────────────────────────────────────────────────────

const PILL_TONE: Record<Tone, string> = {
  neutral: 'bg-slate-100 text-slate-700',
  success: 'bg-emerald-50 text-emerald-800',
  warning: 'bg-amber-50 text-amber-800',
  danger: 'bg-red-50 text-red-700',
  info: 'bg-sky-50 text-sky-800',
  external: 'bg-violet-50 text-violet-800',
  brand: 'bg-laurel-100 text-laurel-800',
};

/** The state of a record. Always text, never colour alone. */
export function StatusPill({ tone = 'neutral', icon: Icon, children, className = '' }: { tone?: Tone; icon?: LucideIcon; children: React.ReactNode; className?: string }) {
  return (
    <span className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-semibold ${PILL_TONE[tone]} ${className}`}>
      {Icon ? <Icon size={13} aria-hidden /> : null}
      {children}
    </span>
  );
}

const VALUE_TONE: Record<Tone, string> = {
  neutral: 'text-slate-900',
  success: 'text-emerald-700',
  warning: 'text-amber-700',
  danger: 'text-red-700',
  info: 'text-sky-700',
  external: 'text-violet-700',
  brand: 'text-laurel-700',
};

export interface Metric {
  id: string;
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** Colour the number only when it asks for attention. */
  tone?: Tone;
  onClick?: () => void;
  active?: boolean;
}

/** The key numbers of a page in one frame. A metric with `onClick` also filters the page. */
export function MetricStrip({ items, label, className = '' }: { items: ReadonlyArray<Metric>; label: string; className?: string }) {
  return (
    <div role="group" aria-label={label} className={`overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 ${className}`}>
      {/* 1px gaps over a tinted background draw the dividers, whatever the number of columns. */}
      <div className="flex flex-wrap gap-px">
        {items.map(({ id, label: text, value, hint, tone = 'neutral', onClick, active }) => {
          const body = (
            <>
              <span className="block text-xs font-medium text-slate-500">{text}</span>
              <span className={`mt-1 block text-xl font-semibold leading-tight tracking-tight tabular-nums ${VALUE_TONE[tone]}`}>{value}</span>
              {hint ? <span className="mt-0.5 block text-xs text-slate-500">{hint}</span> : null}
            </>
          );
          const box = 'relative flex min-w-36 flex-1 flex-col items-start px-4 py-3 text-left';
          return onClick ? (
            <button key={id} type="button" aria-pressed={active} onClick={onClick} className={`${box} transition-colors ${active ? 'bg-laurel-50' : 'bg-white hover:bg-slate-50'}`}>
              {active ? <span className="absolute inset-x-0 bottom-0 h-0.5 bg-laurel-500" aria-hidden /> : null}
              {body}
            </button>
          ) : (
            <div key={id} className={`${box} bg-white`}>{body}</div>
          );
        })}
      </div>
    </div>
  );
}

/**
 * How things are going, told in one sentence a friend would say. At most one per page, first in line.
 * The numbers that support it go in `children`.
 */
export function StoryCard({ title, detail, action, children, className = '' }: {
  title: React.ReactNode;
  detail?: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-3xl bg-laurel-50 px-5 py-5 sm:px-7 sm:py-6 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-72">
          <h2 className="font-display text-xl font-bold leading-snug text-slate-900 sm:text-2xl">{title}</h2>
          {detail ? <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-slate-600">{detail}</p> : null}
        </div>
        {action}
      </div>
      {children ? <div className="mt-5">{children}</div> : null}
    </section>
  );
}

/** Something worth knowing about the numbers beside it. Not a warning. */
export function Tip({ icon: Icon, children, action, className = '' }: { icon?: LucideIcon; children: React.ReactNode; action?: React.ReactNode; className?: string }) {
  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-slate-100 px-4 py-3 text-sm leading-relaxed text-slate-700 ${className}`}>
      {Icon ? <Icon size={18} className="shrink-0 text-laurel-600" aria-hidden /> : null}
      <div className="min-w-0 flex-1 basis-60">{children}</div>
      {action}
    </div>
  );
}

/** The one frame content sits in. Never put a Panel inside a Panel: use a divider or a heading. */
export function Panel({ title, description, actions, children, flush = false, className = '' }: {
  title?: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  /** No padding around the content: tables and lists that run edge to edge. */
  flush?: boolean;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-slate-200 bg-white ${className}`}>
      {title || actions ? (
        <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3">
          <div className="min-w-0">
            {title ? <h2 className="font-display text-lg font-bold text-slate-900">{title}</h2> : null}
            {description ? <p className="mt-0.5 text-sm text-slate-500">{description}</p> : null}
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
      ) : null}
      <div className={flush ? '' : 'p-5'}>{children}</div>
    </section>
  );
}

const BAR_TONE: Record<Tone, string> = {
  neutral: 'bg-slate-500',
  success: 'bg-emerald-600',
  warning: 'bg-amber-500',
  danger: 'bg-red-600',
  info: 'bg-sky-600',
  external: 'bg-violet-600',
  brand: 'bg-laurel-500',
};

export function ProgressBar({ value, label, tone = 'success', className = '' }: { /** 0–100 */ value: number; label: string; tone?: Tone; className?: string }) {
  const width = Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
  return (
    <div role="progressbar" aria-label={label} aria-valuenow={Math.round(width)} aria-valuemin={0} aria-valuemax={100} className={`h-1.5 overflow-hidden rounded-full bg-slate-100 ${className}`}>
      <div className={`h-full rounded-full transition-[width] duration-500 ${BAR_TONE[tone]}`} style={{ width: `${width}%` }} />
    </div>
  );
}

// ── Tables ───────────────────────────────────────────────────────────────

export const TABLE_HEAD = 'border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-500';
export const TABLE_ROW = 'border-b border-slate-100 transition-colors last:border-b-0 hover:bg-slate-50';
/** Numbers and amounts: right-aligned, so digits line up. */
export const TABLE_NUMBER = 'text-right tabular-nums';

// ── Windows over the page ────────────────────────────────────────────────

export const OVERLAY = 'bg-slate-950/45 animate-in fade-in duration-200';
export const DIALOG = 'flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden rounded-3xl bg-white shadow-2xl animate-in fade-in zoom-in-95 duration-200';
export const DRAWER = 'flex h-full flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-300';
/** Phones: sheet from the bottom edge. */
export const SHEET = 'flex max-h-[92dvh] flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in slide-in-from-bottom duration-300';

/** Title row of a dialog, drawer or sheet. */
export function DialogHeader({ title, description, icon: Icon, onClose, actions, titleId, closeDisabled }: {
  title: React.ReactNode;
  description?: React.ReactNode;
  icon?: LucideIcon;
  onClose?: () => void;
  actions?: React.ReactNode;
  /** Pass the id used in the dialog's `aria-labelledby`. */
  titleId?: string;
  closeDisabled?: boolean;
}) {
  const fallbackId = useId();
  return (
    <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-5 py-4">
      {Icon ? <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-laurel-100 text-laurel-700"><Icon size={18} aria-hidden /></span> : null}
      <div className="min-w-0 flex-1">
        <h2 id={titleId ?? fallbackId} className="font-display text-lg font-bold leading-snug text-slate-900">{title}</h2>
        {description ? <div className="text-sm text-slate-500">{description}</div> : null}
      </div>
      {actions}
      {onClose ? <IconButton icon={X} label="Κλείσιμο" onClick={onClose} disabled={closeDisabled} /> : null}
    </div>
  );
}

/** Bottom row of a dialog: secondary actions first, the main action last. */
export function DialogFooter({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 ${className}`}>{children}</div>;
}
