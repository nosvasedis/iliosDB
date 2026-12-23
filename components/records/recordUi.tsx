import React, { useEffect, useRef, useState } from 'react';
import { MoreHorizontal, X } from 'lucide-react';
import ViewportPortal from './ViewportPortal';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { OVERLAY } from '../ui/kit';

/**
 * Κοινή στοίβα παραθύρων της εφαρμογής: το Escape κλείνει μόνο το πάνω-πάνω.
 * Όσο αποθηκεύει, το παράθυρο μένει στη στοίβα, για να μην κλείσει το από κάτω.
 */
function useTopmostEscape(onClose: () => void, busy = false): void {
  useEscapeToClose(() => { if (!busy) onClose(); });
}

// ──────────────────────────────────────────────
//  Στυλ — το kit της εφαρμογής, με μεγαλύτερους στόχους αφής στο κινητό
// ──────────────────────────────────────────────

const BUTTON = 'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50';

export const RECORD_INPUT =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500 sm:text-sm';

/** Κύριο κουμπί: ένα ανά οθόνη. */
export const ACTION_PRIMARY = `${BUTTON} h-11 gap-2 rounded-xl bg-laurel-600 px-4 text-sm text-white hover:bg-laurel-700 sm:h-10`;

/** Δευτερεύον, ήσυχο κουμπί. */
export const ACTION_QUIET = `${BUTTON} h-11 gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm text-slate-700 hover:border-slate-300 hover:bg-slate-50 sm:h-10`;

export const DANGER_BUTTON = `${BUTTON} h-11 gap-2 rounded-xl bg-red-700 px-4 text-sm text-white hover:bg-red-800 sm:h-10`;

/** Μικρό κουμπί κειμένου μέσα σε γραμμές λίστας. */
export const ROW_BUTTON = `${BUTTON} h-10 gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-700 hover:border-slate-300 hover:bg-slate-50 sm:h-8`;

/** Κουμπί-σύνδεσμος για επικεφαλίδες ενοτήτων. */
export const GHOST_BUTTON = `${BUTTON} h-10 gap-1.5 rounded-lg px-2 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:h-8`;

const ICON_BOX = 'inline-grid h-10 w-10 shrink-0 place-items-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9';

export function IconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <button type="button" aria-label={label} title={label} disabled={disabled} onClick={(event) => { event.stopPropagation(); onClick(); }} className={`${ICON_BOX} text-slate-500 hover:bg-slate-100 hover:text-slate-900`}>
      {children}
    </button>
  );
}

export { Field } from '../ui/kit';

/** Αριθμημένο βήμα φόρμας: «1 Πελάτης», «2 Τεμάχια». */
export function FormStep({ step, title, aside, done = false, children }: { step: number; title: string; aside?: React.ReactNode; done?: boolean; children: React.ReactNode }) {
  return (
    <section aria-label={title}>
      <div className="mb-2.5 flex min-h-7 items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <span className={`grid h-6 w-6 place-items-center rounded-full text-xs font-semibold tabular-nums transition-colors ${done ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-slate-700'}`}>{done ? '✓' : step}</span>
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
        className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-2.5 pr-6 text-right text-base font-semibold tabular-nums text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500 sm:h-10 sm:text-sm"
      />
      <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-xs text-slate-500">€</span>
    </div>
  );
}

/** Επιλογή σε μορφή segmented control, για 2–4 επιλογές. */
export function ChoicePills<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: Array<{ value: T; label: string; hint?: string }>; onChange: (value: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex max-w-full flex-wrap gap-0.5 rounded-xl bg-slate-200/60 p-1" role="radiogroup">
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
            className={`rounded-lg font-semibold transition-colors ${size === 'sm' ? 'min-h-9 px-2.5 text-xs sm:min-h-7' : 'min-h-10 px-3 text-sm sm:min-h-8'} ${active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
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
            className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${active ? 'border-laurel-500 bg-laurel-50' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}
          >
            {option.icon && <span className={`mt-0.5 shrink-0 ${active ? 'text-laurel-600' : 'text-slate-500'}`}>{option.icon}</span>}
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">{option.label}</span>
              {option.hint && <span className="mt-0.5 block text-xs leading-snug text-slate-500">{option.hint}</span>}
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

export function RecordModal({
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
      <div className={`fixed inset-0 z-200 flex items-end justify-center sm:items-center sm:p-4 print:hidden ${OVERLAY}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
        <div className={`flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-200 sm:rounded-3xl ${size === 'xl' ? 'sm:h-[90dvh]' : ''} ${width}`}>
          <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-5 py-4">
            {icon && <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-laurel-100 text-laurel-700">{icon}</div>}
            <div className="min-w-0 flex-1">
              <h2 className="font-display text-lg font-bold leading-snug text-slate-900">{title}</h2>
              {subtitle && <div className="text-sm text-slate-500">{subtitle}</div>}
            </div>
            <IconButton label="Κλείσιμο" onClick={onClose} disabled={busy}><X size={18} /></IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5">{children}</div>
          {footer && <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 max-sm:[&>button]:flex-1">{footer}</div>}
        </div>
      </div>
    </ViewportPortal>
  );
}

export function RecordDrawer({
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
      <div className={`fixed inset-0 z-180 flex justify-end print:hidden ${OVERLAY}`} role="dialog" aria-modal="true" aria-label={title} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
        <aside className="flex h-full w-full max-w-[660px] flex-col bg-white shadow-2xl animate-in slide-in-from-right duration-300">
          <header className="shrink-0 border-b border-slate-200 px-5 pb-4 pt-3 sm:px-6">
            <div className="flex min-h-9 items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">{eyebrow}</div>
              <div className="flex shrink-0 items-center gap-0.5">
                {headerActions}
                <IconButton label="Κλείσιμο" onClick={onClose}><X size={18} /></IconButton>
              </div>
            </div>
            <div className="mt-1 flex items-center gap-3">
              {leading}
              <div className="min-w-0 flex-1">
                <h2 className="wrap-break-word font-display text-xl font-bold leading-snug text-slate-900">{title}</h2>
                {subtitle && <div className="mt-0.5 text-sm text-slate-500">{subtitle}</div>}
              </div>
            </div>
          </header>
          {/* Ένα λευκό φύλλο: οι ενότητες χωρίζονται με γραμμές, όχι με κάρτες. */}
          <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto overscroll-contain px-5 sm:px-6 [&>*]:py-5">{children}</div>
          {footer && <footer className="grid shrink-0 gap-2 border-t border-slate-200 bg-slate-50 px-5 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 sm:auto-cols-fr sm:grid-flow-col sm:px-6">{footer}</footer>}
        </aside>
      </div>
    </ViewportPortal>
  );
}

export function DrawerSection({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="mb-2.5 flex min-h-8 items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** Τι περιέχει το πρόχειρο: αξία, τεμάχια και (για όσους το βλέπουν) κόστος και περιθώριο. */
export function DraftSummary({ title, value, caption, cost, costLabel = 'Κόστος', margin, children }: {
  title: string;
  value: React.ReactNode;
  caption: React.ReactNode;
  cost?: React.ReactNode;
  costLabel?: string;
  margin?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <section aria-label={title}>
      <h3 className="text-xs font-medium text-slate-500">{title}</h3>
      <div className="mt-1 text-3xl font-semibold leading-tight tracking-tight tabular-nums text-slate-900">{value}</div>
      <div className="mt-0.5 text-sm text-slate-500">{caption}</div>
      {cost != null && (
        <dl className="mt-3 space-y-1 border-t border-slate-200 pt-3 text-sm">
          <div className="flex justify-between gap-3"><dt className="text-slate-500">{costLabel}</dt><dd className="font-semibold tabular-nums text-slate-900">{cost}</dd></div>
          <div className="flex justify-between gap-3"><dt className="text-slate-500">Περιθώριο</dt><dd className="font-semibold tabular-nums text-emerald-700">{margin}</dd></div>
        </dl>
      )}
      {children}
    </section>
  );
}

// ──────────────────────────────────────────────
//  Ετικέτες, μενού, στήλες
// ──────────────────────────────────────────────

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
    const estimatedHeight = visible.length * 44 + 16;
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
        className={`${ICON_BOX} ${open ? 'bg-slate-200/80 text-slate-900' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}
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
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm font-medium transition-colors disabled:opacity-40 max-sm:min-h-11 ${action.danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-50'}`}
                >
                  <span className={`flex w-4 shrink-0 justify-center ${action.danger ? '' : 'text-slate-500'}`}>{action.icon}</span>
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

export function EmptyRecords({ icon, title, text, action }: { icon: React.ReactNode; title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-white/50 px-6 py-14 text-center">
      <div className="mb-4 grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-500">{icon}</div>
      <h3 className="text-sm font-semibold text-slate-800">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-500">{text}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function TimelineList({ events }: { events: Array<{ id: string; label: string; at: string; note?: string | null }> }) {
  if (events.length === 0) return <p className="text-sm text-slate-500">Δεν υπάρχουν κινήσεις.</p>;
  return (
    <ol>
      {events.map((event, index) => (
        <li key={event.id} className="relative flex items-baseline justify-between gap-3 pb-3 pl-5 text-sm last:pb-0">
          <span className={`absolute left-0 top-1.5 h-2 w-2 rounded-full ${index === 0 ? 'bg-slate-800' : 'bg-slate-300'}`} />
          {index < events.length - 1 && <span className="absolute bottom-0 left-[3.5px] top-4 w-px bg-slate-200" />}
          <div className="min-w-0">
            <span className="text-slate-800">{event.label}</span>
            {event.note && <span className="text-slate-500"> · {event.note}</span>}
          </div>
          <span className="shrink-0 text-xs tabular-nums text-slate-500">{event.at}</span>
        </li>
      ))}
    </ol>
  );
}

/** Τα ποσά της εγγραφής σε μία σειρά, χωρίς κουτιά. */
export function SummaryGrid({ items }: { items: Array<{ label: string; value: React.ReactNode; tone?: 'default' | 'muted' | 'alert' }> }) {
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-[repeat(auto-fit,minmax(115px,1fr))]">
      {items.map((item) => (
        <div key={item.label}>
          <dt className="text-xs text-slate-500">{item.label}</dt>
          <dd className={`mt-0.5 text-lg font-semibold leading-tight tabular-nums ${item.tone === 'alert' ? 'text-red-700' : item.tone === 'muted' ? 'text-slate-500' : 'text-slate-900'}`}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
