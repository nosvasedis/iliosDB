import React, { useId } from 'react';
import { AlertTriangle, Info, XCircle, type LucideIcon } from 'lucide-react';

/** Inline problem attached to a field: blocking error (red) or advisory warning (amber). */
export interface FieldProblem {
  severity: 'error' | 'warning';
  message: string;
}

export type Tone = 'slate' | 'emerald' | 'sky' | 'amber' | 'red' | 'violet' | 'indigo';

// Same colour meanings as the kit; `indigo` is kept as a key and reads as information.
export const noticeToneClass: Record<Tone, string> = {
  slate: 'border-slate-200 bg-white text-slate-700',
  emerald: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  sky: 'border-sky-200 bg-sky-50 text-sky-900',
  amber: 'border-amber-300 bg-amber-50 text-amber-950',
  red: 'border-red-300 bg-red-50 text-red-800',
  violet: 'border-violet-200 bg-violet-50 text-violet-950',
  indigo: 'border-sky-200 bg-sky-50 text-sky-900',
};

export const chipToneClass: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-700',
  emerald: 'bg-emerald-50 text-emerald-800',
  sky: 'bg-sky-50 text-sky-800',
  amber: 'bg-amber-100 text-amber-900',
  red: 'bg-red-50 text-red-700',
  violet: 'bg-violet-50 text-violet-800',
  indigo: 'bg-sky-50 text-sky-800',
};

export const iconToneClass: Record<Tone, string> = {
  slate: 'bg-slate-100 text-slate-600',
  emerald: 'bg-emerald-50 text-emerald-700',
  sky: 'bg-sky-50 text-sky-700',
  amber: 'bg-amber-50 text-amber-700',
  red: 'bg-red-50 text-red-700',
  violet: 'bg-violet-50 text-violet-700',
  indigo: 'bg-sky-50 text-sky-700',
};

export const iconTextToneClass: Record<Tone, string> = {
  slate: 'text-slate-500',
  emerald: 'text-emerald-700',
  sky: 'text-sky-700',
  amber: 'text-amber-700',
  red: 'text-red-700',
  violet: 'text-violet-700',
  indigo: 'text-sky-700',
};

/** A tile that is one of a few alternatives: gold marks the chosen one. */
export const choiceClass = (active: boolean) => (active
  ? 'border-laurel-500 bg-laurel-50 ring-1 ring-laurel-500'
  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50');

export const InfoTip = ({ text }: { text: string }) => (
  <span
    title={text}
    className="inline-flex h-4 w-4 cursor-help items-center justify-center rounded-full text-slate-400 transition-colors hover:text-slate-700"
  >
    <Info size={13} />
  </span>
);

export const fieldLabelClass = 'mb-1.5 flex items-center gap-1 text-xs font-semibold text-slate-600';
/** 16px text on phones, so iOS does not zoom into the field. */
export const inputBaseClass = 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-base text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500 sm:h-10 sm:text-sm';
/** Dense inputs used inside the line tables. */
export const cellInputClass = 'h-10 w-full rounded-lg border border-slate-200 bg-white px-2 text-base text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/20 disabled:bg-slate-50 sm:h-8 sm:text-xs';
/** Second, quieter row of a line cell: item code, unit. */
export const cellSubInputClass = 'mt-1 h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-base text-slate-600 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:bg-white sm:h-7 sm:text-[11px]';

const problemInputClass: Record<FieldProblem['severity'], string> = {
  error: 'border-red-400 bg-red-50/40 hover:border-red-500 focus:border-red-600 focus:ring-red-100',
  warning: 'border-amber-400 bg-amber-50/30 hover:border-amber-500 focus:border-amber-600 focus:ring-amber-100',
};

/** Extra classes for an input that carries a problem. */
export const problemClass = (problem?: FieldProblem | null) => (problem ? problemInputClass[problem.severity] : '');

export const FieldMessage = ({ id, problem }: { id?: string; problem?: FieldProblem | null }) => {
  if (!problem?.message) return null;
  const Icon = problem.severity === 'error' ? XCircle : AlertTriangle;
  return (
    <p
      id={id}
      role={problem.severity === 'error' ? 'alert' : undefined}
      className={`mt-1 flex items-start gap-1 text-xs font-medium leading-snug ${problem.severity === 'error' ? 'text-red-700' : 'text-amber-800'}`}
    >
      <Icon size={12} className="mt-px shrink-0" />
      <span>{problem.message}</span>
    </p>
  );
};

const FieldLabel = ({ htmlFor, label, help, required }: { htmlFor: string; label: React.ReactNode; help?: string; required?: boolean }) => (
  <label htmlFor={htmlFor} className={fieldLabelClass}>
    {label}
    {required ? <span className="text-red-600" aria-hidden>*</span> : null}
    {help ? <InfoTip text={help} /> : null}
  </label>
);

export const TextInput = ({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  help,
  disabled,
  min,
  max,
  problem,
  required,
  field,
  inputMode,
  className = '',
}: {
  label: React.ReactNode;
  value: string | number | null | undefined;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  help?: string;
  disabled?: boolean;
  min?: string | number;
  max?: string | number;
  problem?: FieldProblem | null;
  required?: boolean;
  /** Validation field key; used to jump to the input from the review list. */
  field?: string;
  inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'];
  className?: string;
}) => {
  const id = useId();
  const messageId = `${id}-message`;
  return (
    <div className="block min-w-0" data-legal-field={field}>
      <FieldLabel htmlFor={id} label={label} help={help} required={required} />
      <input
        id={id}
        type={type}
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        min={min}
        max={max}
        inputMode={inputMode}
        aria-invalid={problem?.severity === 'error' || undefined}
        aria-describedby={problem ? messageId : undefined}
        className={`${inputBaseClass} ${problemClass(problem)} ${className}`}
      />
      <FieldMessage id={messageId} problem={problem} />
    </div>
  );
};

export const SelectInput = ({
  label,
  value,
  onChange,
  children,
  help,
  disabled,
  problem,
  required,
  field,
}: {
  label: React.ReactNode;
  value: string | number;
  onChange: (value: string) => void;
  children: React.ReactNode;
  help?: string;
  disabled?: boolean;
  problem?: FieldProblem | null;
  required?: boolean;
  field?: string;
}) => {
  const id = useId();
  const messageId = `${id}-message`;
  return (
    <div className="block min-w-0" data-legal-field={field}>
      <FieldLabel htmlFor={id} label={label} help={help} required={required} />
      <select
        id={id}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={problem?.severity === 'error' || undefined}
        aria-describedby={problem ? messageId : undefined}
        className={`${inputBaseClass} pr-8 ${problemClass(problem)}`}
      >
        {children}
      </select>
      <FieldMessage id={messageId} problem={problem} />
    </div>
  );
};

export const ActionButton = ({
  children,
  onClick,
  disabled,
  variant = 'primary',
  type = 'button',
  title,
  size = 'md',
}: {
  children: React.ReactNode;
  onClick?: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary' | 'danger' | 'quiet';
  type?: 'button' | 'submit';
  title?: string;
  size?: 'md' | 'lg';
}) => {
  const classes = {
    primary: 'bg-laurel-600 text-white hover:bg-laurel-700',
    secondary: 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
    danger: 'bg-red-700 text-white hover:bg-red-800',
    quiet: 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900',
  };
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:shrink-0 ${size === 'lg' ? 'min-h-12 px-5 py-2.5 text-base' : 'min-h-11 px-4 py-2 text-sm sm:min-h-10'} ${classes[variant]}`}
    >
      {children}
    </button>
  );
};

/** Actions of a draft. `stack` puts them one under the other once the editor has a side column. */
export function DocumentActions({ children, stack = false }: { children: React.ReactNode; stack?: boolean }) {
  return (
    <div
      role="group"
      aria-label="Ενέργειες παραστατικού"
      className={`flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end [&>button]:whitespace-nowrap ${stack ? '@min-[80rem]/editor:flex-col @min-[80rem]/editor:flex-nowrap' : ''}`}
    >
      {children}
    </div>
  );
}

export const documentStatusGroupClass = 'flex min-w-0 flex-wrap items-center gap-1.5';

export const Chip = ({ tone = 'slate', className = '', children }: { tone?: Tone | null; className?: string; children: React.ReactNode }) => (
  <span className={`inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 text-xs font-semibold ${tone ? chipToneClass[tone] : ''} ${className}`}>
    {children}
  </span>
);

export const Notice = ({
  tone = 'slate',
  icon: Icon = Info,
  title,
  children,
  action,
  role,
  className = '',
}: {
  tone?: Tone;
  icon?: LucideIcon;
  title?: React.ReactNode;
  children?: React.ReactNode;
  action?: React.ReactNode;
  role?: string;
  className?: string;
}) => (
  <div role={role} className={`flex flex-col gap-2 rounded-xl border px-3.5 py-3 text-sm sm:flex-row sm:items-start ${noticeToneClass[tone]} ${className}`}>
    <div className="flex min-w-0 flex-1 items-start gap-2.5">
      <Icon size={17} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 leading-relaxed">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children ? <div className={title ? 'mt-0.5' : undefined}>{children}</div> : null}
      </div>
    </div>
    {action ? <div className="shrink-0 pl-7 sm:self-center sm:pl-0">{action}</div> : null}
  </div>
);

/** Frame of every block of the creation workspace. No overflow clipping, so pickers can float. */
export const EditorSection = ({
  icon: Icon,
  tone = 'slate',
  title,
  subtitle,
  action,
  children,
  className = '',
  bodyClassName = 'p-4 sm:p-5',
  id,
}: {
  icon: LucideIcon;
  tone?: Tone;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
}) => (
  <section id={id} className={`min-w-0 scroll-mt-44 rounded-2xl border border-slate-200 bg-white ${className}`}>
    <header className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5 ${children ? 'border-b border-slate-100' : ''}`}>
      <div className="flex min-w-0 items-center gap-2.5">
        <Icon size={18} className={`shrink-0 ${iconTextToneClass[tone]}`} aria-hidden />
        <div className="min-w-0">
          <h3 className="font-display text-lg font-bold text-slate-900">{title}</h3>
          {subtitle ? <p className="text-sm text-slate-500">{subtitle}</p> : null}
        </div>
      </div>
      {action ? <div className="min-w-0">{action}</div> : null}
    </header>
    {children ? <div className={bodyClassName}>{children}</div> : null}
  </section>
);

/** Small titled group inside a tab panel. */
export const FieldGroup = ({ title, hint, children, className = '' }: { title: React.ReactNode; hint?: React.ReactNode; children: React.ReactNode; className?: string }) => (
  <fieldset className={`min-w-0 space-y-3 ${className}`}>
    <legend className="mb-3 flex w-full flex-wrap items-baseline gap-x-3 gap-y-0.5 text-sm font-semibold text-slate-900">
      {title}
      {hint ? <span className="text-xs font-normal text-slate-500">{hint}</span> : null}
    </legend>
    {children}
  </fieldset>
);

/** Scrolls to and focuses the first input tagged with `data-legal-field`. Returns false if not rendered. */
export function focusLegalField(field: string): boolean {
  if (typeof window === 'undefined') return false;
  const escaped = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(field) : field.replace(/"/g, '\\"');
  const container = window.document.querySelector<HTMLElement>(`[data-legal-field="${escaped}"]`);
  if (!container) return false;
  container.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const focusable = container.matches('input,select,textarea,button')
    ? container
    : container.querySelector<HTMLElement>('input:not([disabled]),select:not([disabled]),textarea:not([disabled]),button:not([disabled])');
  focusable?.focus({ preventScroll: true });
  return true;
}
