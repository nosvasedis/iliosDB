import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import ViewportPortal from '../ViewportPortal';
import { formatNumber } from '../../../utils/numberFormat';

// Μόνο το πάνω-πάνω παράθυρο κλείνει με Escape (π.χ. modal πάνω σε drawer).
const overlayStack: symbol[] = [];

function useTopmostEscape(onClose: () => void, disabled = false): void {
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const disabledRef = useRef(disabled);
  disabledRef.current = disabled;
  useEffect(() => {
    const id = Symbol('overlay');
    overlayStack.push(id);
    const handler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (overlayStack[overlayStack.length - 1] !== id || disabledRef.current) return;
      event.preventDefault();
      closeRef.current();
    };
    document.addEventListener('keydown', handler);
    return () => {
      document.removeEventListener('keydown', handler);
      const index = overlayStack.indexOf(id);
      if (index >= 0) overlayStack.splice(index, 1);
    };
  }, []);
}

// ──────────────────────────────────────────────
//  Στυλ — ουδέτερη παλέτα, χρώμα μόνο όπου χρειάζεται προσοχή
// ──────────────────────────────────────────────

export const SERVICE_INPUT =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-hidden transition placeholder:text-slate-400 focus:border-slate-400 focus:ring-4 focus:ring-slate-900/5 disabled:bg-slate-50 disabled:text-slate-500';

/** Κύριο κουμπί: ένα ανά οθόνη. */
export const ACTION_PRIMARY =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#060b00] px-4 text-sm font-bold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50';

/** Δευτερεύον, ήσυχο κουμπί. */
export const ACTION_QUIET =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

export const DANGER_BUTTON =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-50';

/** Μικρό κουμπί κειμένου μέσα σε γραμμές λίστας. */
export const ROW_BUTTON =
  'inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-700 transition hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50';

/** Κουμπί-σύνδεσμος για επικεφαλίδες ενοτήτων. */
export const GHOST_BUTTON =
  'inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 disabled:opacity-50';

export function IconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={(event) => { event.stopPropagation(); onClick(); }} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40">
      {children}
    </button>
  );
}

export function Field({ label, hint, error, children, className = '' }: { label: string; hint?: string; error?: string | null; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-bold text-slate-600">{label}</span>
      {children}
      {error ? <span className="mt-1 block text-[11px] font-bold text-rose-600">{error}</span> : hint ? <span className="mt-1 block text-[11px] text-slate-400">{hint}</span> : null}
    </label>
  );
}

/** Αριθμημένο βήμα φόρμας: «1 Πελάτης», «2 Τεμάχια». */
export function FormStep({ step, title, aside, done = false, children }: { step: number; title: string; aside?: React.ReactNode; done?: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-2.5 flex min-h-7 items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
          <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-black transition ${done ? 'bg-emerald-500 text-white' : 'bg-slate-900 text-white'}`}>{done ? '✓' : step}</span>
          {title}
        </h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Ποσό σε ευρώ: δέχεται κόμμα ή τελεία και δεν «πηδάει» όσο πληκτρολογείτε. */
export function MoneyInput({ value, onChange, label, className = '', disabled = false }: { value: number; onChange: (value: number) => void; label: string; className?: string; disabled?: boolean }) {
  const format = (amount: number) => (Number.isFinite(amount) ? String(Math.round(amount * 100) / 100).replace('.', ',') : '');
  const [text, setText] = useState(() => format(value));
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setText(format(value));
  }, [focused, value]);
  return (
    <div className={`relative ${className}`}>
      <input
        type="text"
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={text}
        onFocus={(event) => { setFocused(true); event.currentTarget.select(); }}
        onBlur={() => setFocused(false)}
        onChange={(event) => {
          const next = event.target.value.replace(/[^\d.,]/g, '');
          setText(next);
          const parsed = Number(next.replace(',', '.'));
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
        className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-2.5 pr-6 text-right text-sm font-black tabular-nums text-slate-900 outline-hidden transition focus:border-slate-400 focus:ring-4 focus:ring-slate-900/5 disabled:bg-slate-50 disabled:text-slate-500"
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">€</span>
    </div>
  );
}

/** Επιλογή σε μορφή segmented control, για 2–4 επιλογές. */
export function ChoicePills<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: Array<{ value: T; label: string; hint?: string }>; onChange: (value: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex max-w-full flex-wrap gap-1 rounded-xl bg-slate-100 p-1" role="radiogroup">
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            title={option.hint}
            onClick={() => onChange(option.value)}
            className={`rounded-lg font-bold transition ${size === 'sm' ? 'px-2.5 py-1 text-[11px]' : 'px-3 py-1.5 text-xs'} ${active ? 'bg-white text-slate-900 shadow-xs ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-800'}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Μεγάλες κάρτες επιλογής με εικονίδιο και εξήγηση. */
export function ChoiceCards<T extends string>({ value, options, onChange, label }: { value: T; options: Array<{ value: T; label: string; hint?: string; icon?: React.ReactNode }>; onChange: (value: T) => void; label: string }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2" role="radiogroup" aria-label={label}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(option.value)}
            className={`flex items-start gap-2.5 rounded-2xl border-2 p-3 text-left transition ${active ? 'border-slate-900 bg-white' : 'border-slate-200/70 bg-white hover:border-slate-300'}`}
          >
            {option.icon && <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${active ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'}`}>{option.icon}</span>}
            <span className="min-w-0">
              <span className="block text-xs font-black text-slate-900">{option.label}</span>
              {option.hint && <span className="mt-0.5 block text-[11px] leading-snug text-slate-500">{option.hint}</span>}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ──────────────────────────────────────────────
//  Παράθυρο (modal) & πλαϊνό πάνελ (drawer)
// ──────────────────────────────────────────────

export function ServiceModal({
  title,
  subtitle,
  icon,
  onClose,
  children,
  footer,
  size = 'md',
  busy = false,
}: {
  title: string;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  busy?: boolean;
}) {
  useTopmostEscape(onClose, busy);
  const width = size === 'sm' ? 'sm:max-w-md' : size === 'lg' ? 'sm:max-w-3xl' : size === 'xl' ? 'sm:max-w-6xl' : 'sm:max-w-xl';
  return (
    <ViewportPortal>
      <div className="fixed inset-0 z-200 flex items-end justify-center bg-slate-950/45 sm:items-center sm:p-4 print:hidden" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
        <div className={`flex max-h-[94vh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl ${size === 'xl' ? 'sm:h-[90vh]' : ''} ${width}`}>
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 pb-3.5 pt-4">
            <div className="flex min-w-0 items-center gap-3">
              {icon && <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] text-white shadow-md shadow-[#060b00]/15">{icon}</div>}
              <div className="min-w-0">
                <h2 className="text-lg font-black leading-tight text-slate-900">{title}</h2>
                {subtitle && <div className="mt-0.5 text-xs text-slate-500">{subtitle}</div>}
              </div>
            </div>
            <IconButton label="Κλείσιμο" onClick={onClose} disabled={busy}><X size={18} /></IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5 pt-4">{children}</div>
          {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3">{footer}</div>}
        </div>
      </div>
    </ViewportPortal>
  );
}

export function ServiceDrawer({
  leading,
  eyebrow,
  title,
  subtitle,
  headerActions,
  onClose,
  children,
  footer,
}: {
  /** Εικόνα ή αβατάρ δίπλα στον τίτλο. */
  leading?: React.ReactNode;
  /** Μικρή γραμμή πάνω από τον τίτλο (κωδικός, κατάσταση). */
  eyebrow?: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  headerActions?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  /** Ένα κύριο κουμπί και (προαιρετικά) ένα δευτερεύον· μοιράζονται ισότιμα το πλάτος. */
  footer?: React.ReactNode;
}) {
  useTopmostEscape(onClose);
  return (
    <ViewportPortal>
      <div className="fixed inset-0 z-180 flex justify-end bg-slate-950/35 print:hidden" role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <aside className="flex h-full w-full max-w-[660px] flex-col bg-slate-50 shadow-2xl">
          <header className="border-b border-slate-200 bg-white px-5 pb-4 pt-3 sm:px-6">
            <div className="flex min-h-9 items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">{eyebrow}</div>
              <div className="flex shrink-0 items-center gap-0.5">
                {headerActions}
                <IconButton label="Κλείσιμο" onClick={onClose}><X size={18} /></IconButton>
              </div>
            </div>
            <div className="mt-1.5 flex items-center gap-3">
              {leading}
              <div className="min-w-0 flex-1">
                <h2 className="truncate text-xl font-black tracking-tight text-slate-900">{title}</h2>
                {subtitle && <div className="mt-0.5 text-xs text-slate-500">{subtitle}</div>}
              </div>
            </div>
          </header>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 sm:px-6">{children}</div>
          {footer && <footer className="grid gap-2 border-t border-slate-200 bg-white px-5 py-3 sm:auto-cols-fr sm:grid-flow-col sm:px-6">{footer}</footer>}
        </aside>
      </div>
    </ViewportPortal>
  );
}

export function DrawerSection({ title, action, children, tone = 'white' }: { title: string; action?: React.ReactNode; children: React.ReactNode; tone?: 'white' | 'muted' }) {
  return (
    <section className={`rounded-2xl px-4 py-3.5 ${tone === 'white' ? 'border border-slate-200/70 bg-white' : ''}`}>
      <div className="mb-2.5 flex min-h-7 items-center justify-between gap-3">
        <h3 className="text-[11px] font-black uppercase tracking-widest text-slate-400">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

// ──────────────────────────────────────────────
//  Ετικέτες, μενού, στήλες
// ──────────────────────────────────────────────

export type PillTone = 'slate' | 'indigo' | 'blue' | 'amber' | 'emerald' | 'rose' | 'violet';

const TONE_DOT: Record<PillTone, string> = {
  slate: 'bg-slate-300',
  indigo: 'bg-indigo-500',
  blue: 'bg-sky-500',
  amber: 'bg-amber-400',
  emerald: 'bg-emerald-500',
  rose: 'bg-rose-500',
  violet: 'bg-violet-500',
};

export const TONE_SOFT: Record<PillTone, string> = {
  slate: 'bg-slate-100 text-slate-600 ring-slate-200',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-100',
  blue: 'bg-sky-50 text-sky-700 ring-sky-100',
  amber: 'bg-amber-50 text-amber-800 ring-amber-200',
  emerald: 'bg-emerald-50 text-emerald-700 ring-emerald-100',
  rose: 'bg-rose-50 text-rose-700 ring-rose-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-100',
};

/** Ετικέτα κατάστασης: απαλό χρώμα με κουκκίδα. */
export function StatusPill({ tone = 'slate', children }: { tone?: PillTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ring-1 ${TONE_SOFT[tone]}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${TONE_DOT[tone]}`} />
      {children}
    </span>
  );
}

export interface MenuAction {
  key: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  danger?: boolean;
  hidden?: boolean;
  disabled?: boolean;
}

const MENU_WIDTH = 232;

/**
 * Μενού «⋯». Αποδίδεται σε portal με fixed θέση, ώστε να μην κόβεται μέσα σε
 * περιοχές που κυλάνε (drawer, στήλες) και ανοίγει προς τα πάνω όταν δεν χωράει.
 */
export function ActionMenu({ actions, label = 'Περισσότερες ενέργειες' }: { actions: MenuAction[]; label?: string }) {
  const [position, setPosition] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const visible = actions.filter((action) => !action.hidden);
  const open = position !== null;

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setPosition(null);
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    const scroll = (event: Event) => { if (!menuRef.current?.contains(event.target as Node)) close(); };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape, true);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', scroll, true);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('scroll', scroll, true);
    };
  }, [open]);

  if (visible.length === 0) return null;

  const toggle = () => {
    if (open || !buttonRef.current) { setPosition(null); return; }
    const rect = buttonRef.current.getBoundingClientRect();
    const estimatedHeight = visible.length * 40 + 16;
    const left = Math.max(8, Math.min(rect.right - MENU_WIDTH, window.innerWidth - MENU_WIDTH - 8));
    const fitsBelow = window.innerHeight - rect.bottom > estimatedHeight + 8;
    setPosition(fitsBelow ? { top: rect.bottom + 4, left } : { bottom: window.innerHeight - rect.top + 4, left });
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => { event.stopPropagation(); toggle(); }}
        className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition ${open ? 'bg-slate-100 text-slate-800' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'}`}
      >
        <MoreHorizontal size={18} />
      </button>
      {position && (
        <ViewportPortal>
          <div
            ref={menuRef}
            role="menu"
            style={{ position: 'fixed', top: position.top, bottom: position.bottom, left: position.left, width: MENU_WIDTH }}
            className="z-260 max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => event.stopPropagation()}
          >
            {visible.map((action, index) => (
              <React.Fragment key={action.key}>
                {action.danger && index > 0 && !visible[index - 1].danger && <div className="my-1 h-px bg-slate-100" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={action.disabled}
                  onClick={() => { setPosition(null); action.onSelect(); }}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition disabled:opacity-40 ${action.danger ? 'text-rose-600 hover:bg-rose-50' : 'text-slate-700 hover:bg-slate-50'}`}
                >
                  <span className={`flex w-4 shrink-0 justify-center ${action.danger ? '' : 'text-slate-400'}`}>{action.icon}</span>
                  {action.label}
                </button>
              </React.Fragment>
            ))}
          </div>
        </ViewportPortal>
      )}
    </>
  );
}

export function KanbanBoard({ children }: { children: React.ReactNode }) {
  return <div className="-mx-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-3 pb-2 sm:mx-0 sm:px-0 xl:snap-none">{children}</div>;
}

const COLUMN_PREVIEW = 30;

export function KanbanColumn<T>({ title, hint, tone, items, renderItem, emptyText }: { title: string; hint?: string; tone: PillTone; items: T[]; renderItem: (item: T) => React.ReactNode; emptyText?: string }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, COLUMN_PREVIEW);
  return (
    <section className="flex w-[86vw] shrink-0 snap-start flex-col rounded-2xl bg-slate-100/70 p-2 sm:w-[300px] xl:w-auto xl:min-w-[250px] xl:flex-1">
      <header className="flex items-center justify-between gap-2 px-2 pb-2.5 pt-1" title={hint}>
        <div className="flex min-w-0 items-center gap-2">
          <span className={`h-2 w-2 shrink-0 rounded-full ${TONE_DOT[tone]}`} />
          <h3 className="truncate text-xs font-black text-slate-700">{title}</h3>
        </div>
        <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-black tabular-nums text-slate-500">{formatNumber(items.length)}</span>
      </header>
      <div className="flex flex-col gap-2">
        {items.length === 0
          ? <div className="rounded-xl border border-dashed border-slate-200 px-3 py-8 text-center text-[11px] text-slate-400">{emptyText || 'Τίποτα εδώ'}</div>
          : visible.map(renderItem)}
        {items.length > visible.length && (
          <button type="button" onClick={() => setExpanded(true)} className="rounded-xl py-2 text-xs font-bold text-slate-500 hover:bg-white">
            Εμφάνιση όλων ({formatNumber(items.length)})
          </button>
        )}
      </div>
    </section>
  );
}

const SECTION_PREVIEW = 24;

export function CardGrid({ children }: { children: React.ReactNode }) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] items-stretch gap-3">{children}</div>;
}

/** Ενότητα με κάρτες σε πλέγμα, όπως «Προς παράδοση» ή «Έτοιμες». */
export function CardSection<T>({ title, hint, tone, items, renderItem }: { title: string; hint?: string; tone: PillTone; items: T[]; renderItem: (item: T) => React.ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? items : items.slice(0, SECTION_PREVIEW);
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <header className="mb-2.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 px-1">
        <span className={`h-2 w-2 shrink-0 self-center rounded-full ${TONE_DOT[tone]}`} />
        <h2 className="text-sm font-black text-slate-800">{title}</h2>
        <span className="text-sm font-black tabular-nums text-slate-400">{formatNumber(items.length)}</span>
        {hint && <span className="text-xs text-slate-400">· {hint}</span>}
      </header>
      <CardGrid>{visible.map(renderItem)}</CardGrid>
      {items.length > visible.length && (
        <button type="button" onClick={() => setExpanded(true)} className="mt-2 w-full rounded-xl border border-dashed border-slate-300 py-2.5 text-xs font-bold text-slate-500 hover:bg-white">
          Εμφάνιση όλων ({formatNumber(items.length)})
        </button>
      )}
    </section>
  );
}

export interface StageTile<T extends string> {
  value: T;
  label: string;
  count: number;
  caption?: React.ReactNode;
  icon: React.ReactNode;
  tone: PillTone;
  /** Τραβά την προσοχή όταν έχει περιεχόμενο. */
  alert?: boolean;
}

/** Τα στάδια ως μεγάλα κουμπιά: δείχνουν πόσα περιμένουν και φιλτράρουν με ένα πάτημα. */
export function StageRail<T extends string>({ tiles, value, onChange }: { tiles: Array<StageTile<T>>; value: T; onChange: (value: T) => void }) {
  return (
    <div className="-mx-3 flex gap-2 overflow-x-auto px-3 py-0.5 sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fit,minmax(165px,1fr))] sm:px-0.5" role="group" aria-label="Στάδια">
      {tiles.map((tile) => {
        const active = tile.value === value;
        const alert = tile.alert && tile.count > 0;
        return (
          <button
            key={tile.value}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(tile.value)}
            className={`flex min-w-[150px] shrink-0 flex-col rounded-2xl border-2 bg-white p-3 text-left transition hover:-translate-y-px hover:shadow-md sm:min-w-0 ${active ? 'border-slate-900 shadow-md' : alert ? 'border-rose-200' : 'border-transparent shadow-xs'}`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className={`flex h-8 w-8 items-center justify-center rounded-xl ring-1 ${TONE_SOFT[tile.tone]}`}>{tile.icon}</span>
              <span className={`text-2xl font-black tabular-nums ${alert ? 'text-rose-600' : tile.count > 0 ? 'text-slate-900' : 'text-slate-300'}`}>{formatNumber(tile.count)}</span>
            </span>
            <span className="mt-2 text-xs font-black text-slate-700">{tile.label}</span>
            <span className="mt-0.5 min-h-4 truncate text-[11px] text-slate-400">{tile.caption}</span>
          </button>
        );
      })}
    </div>
  );
}

export function EmptyBoard({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex min-h-[320px] flex-col items-center justify-center rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center">
      <div className="mb-3 rounded-2xl bg-slate-100 p-4 text-slate-400">{icon}</div>
      <h3 className="text-lg font-black text-slate-800">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{text}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function TimelineList({ events }: { events: Array<{ id: string; label: string; at: string; note?: string | null }> }) {
  if (events.length === 0) return <p className="text-xs text-slate-400">Δεν υπάρχουν κινήσεις.</p>;
  return (
    <ol>
      {events.map((event, index) => (
        <li key={event.id} className="relative flex items-baseline justify-between gap-3 pb-3 pl-5 text-xs last:pb-0">
          <span className={`absolute left-0 top-1 h-2 w-2 rounded-full ${index === 0 ? 'bg-slate-800' : 'bg-slate-300'}`} />
          {index < events.length - 1 && <span className="absolute bottom-0 left-[3.5px] top-3.5 w-px bg-slate-200" />}
          <div className="min-w-0">
            <span className="font-bold text-slate-700">{event.label}</span>
            {event.note && <span className="text-slate-500"> · {event.note}</span>}
          </div>
          <span className="shrink-0 tabular-nums text-[11px] text-slate-400">{event.at}</span>
        </li>
      ))}
    </ol>
  );
}

/** Γραμμή «ετικέτα — τιμή» για σύνοψη μέσα σε drawer. */
export function SummaryGrid({ items }: { items: Array<{ label: string; value: React.ReactNode; tone?: 'default' | 'muted' | 'alert' }> }) {
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-[repeat(auto-fit,minmax(125px,1fr))]">
      {items.map((item) => (
        <div key={item.label} className={`rounded-2xl border px-3.5 py-3 ${item.tone === 'alert' ? 'border-rose-200 bg-rose-50' : 'border-slate-200/70 bg-white'}`}>
          <dt className={`text-[11px] font-bold ${item.tone === 'alert' ? 'text-rose-600' : 'text-slate-400'}`}>{item.label}</dt>
          <dd className={`mt-0.5 text-lg font-black leading-tight tabular-nums ${item.tone === 'alert' ? 'text-rose-700' : item.tone === 'muted' ? 'text-slate-500' : 'text-slate-900'}`}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
