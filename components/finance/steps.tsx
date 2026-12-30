import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, type LucideIcon } from 'lucide-react';
import { addDays } from '../../features/finance/financeMath';
import { Button, FilterChip } from '../ui/kit';
import { FinanceModal, formatDay, inputClass, SaveButton, useGuardedClose } from './financeUi';

export interface Step {
  id: string;
  /** Short name on the trail, e.g. «Ποσό». */
  label: string;
  /** The question of the step, e.g. «Πόσο ήταν;». */
  question: string;
  /** What has been answered; shown on the trail once the step is behind. */
  answer?: string;
  /** Why the step cannot be left yet. */
  missing?: string | null;
}

/**
 * One question at a time. The trail on top shows what has been answered and takes one back to it;
 * Enter goes on, and the last step saves.
 */
export function StepWindow({ icon, title, steps, current, onStep, onClose, onSave, saveLabel, busy = false, dirty = false, extraActions, children }: {
  icon: LucideIcon;
  title: string;
  steps: Step[];
  current: string;
  onStep: (id: string) => void;
  onClose: () => void;
  onSave: () => void;
  saveLabel: React.ReactNode;
  busy?: boolean;
  dirty?: boolean;
  /** Next to the save button, on the last step only. */
  extraActions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const close = useGuardedClose(dirty, onClose);
  const index = Math.max(0, steps.findIndex((step) => step.id === current));
  const step = steps[index];
  const last = index === steps.length - 1;
  const [asked, setAsked] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);

  useEffect(() => {
    setAsked(false);
    if (first.current) { first.current = false; return; }
    // A field with autoFocus has already taken the cursor; otherwise the question is read out.
    if (!heading.current?.parentElement?.contains(document.activeElement)) heading.current?.focus();
  }, [current]);

  const goOn = () => {
    if (busy) return;
    if (step.missing) { setAsked(true); return; }
    if (last) onSave(); else onStep(steps[index + 1].id);
  };

  return (
    <FinanceModal
      icon={icon}
      title={title}
      eyebrow={`Βήμα ${index + 1} από ${steps.length}`}
      onClose={close}
      busy={busy}
      flush
      className="max-sm:h-[94dvh] sm:min-h-[36rem]"
    >
      <ol aria-label="Βήματα" className="flex shrink-0 gap-1.5 border-b border-slate-100 px-5 py-3">
        {steps.map((item, position) => {
          const done = position < index;
          const active = position === index;
          return (
            <li key={item.id} className="min-w-0 flex-1">
              <button
                type="button"
                disabled={!done || busy}
                aria-current={active ? 'step' : undefined}
                onClick={() => onStep(item.id)}
                className="group block w-full text-left disabled:cursor-default"
              >
                <span className={`block h-1 rounded-full transition-colors ${done || active ? 'bg-laurel-500' : 'bg-slate-200'}`} aria-hidden />
                <span className={`mt-1.5 flex items-center gap-1 truncate text-xs font-semibold ${active ? 'text-slate-900' : done ? 'text-laurel-700' : 'text-slate-500'}`}>
                  {done ? <Check size={13} className="shrink-0" aria-hidden /> : null}
                  <span className="truncate">{done && item.answer ? item.answer : item.label}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div
        className="flex-1 overflow-y-auto px-5 py-5 custom-scrollbar"
        onKeyDown={(event) => {
          // A window opened from inside this one reports its keys here too.
          if (!event.currentTarget.contains(event.target as Node)) return;
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !(event.target instanceof HTMLInputElement)) return;
          if (['checkbox', 'radio', 'file', 'range'].includes(event.target.type) || event.defaultPrevented) return;
          event.preventDefault();
          goOn();
        }}
      >
        <h3 ref={heading} tabIndex={-1} className="mb-4 font-display text-xl font-bold leading-snug text-slate-900 outline-hidden sm:text-2xl">{step.question}</h3>
        {children}
      </div>
      <div className="shrink-0 border-t border-slate-200 bg-slate-50 px-5 py-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {asked && step.missing ? <p role="alert" className="mb-2 text-right text-sm font-medium text-red-700">{step.missing}</p> : null}
        <div className="flex flex-wrap items-center justify-end gap-2">
          {index > 0 ? <Button variant="quiet" icon={ArrowLeft} className="mr-auto" disabled={busy} onClick={() => onStep(steps[index - 1].id)}>Πίσω</Button> : null}
          {last ? extraActions : null}
          {last
            ? <SaveButton busy={busy} onClick={goOn}><Check size={16} aria-hidden /> {saveLabel}</SaveButton>
            : <Button variant="primary" disabled={busy} onClick={goOn}>Συνέχεια <ArrowRight size={16} aria-hidden /></Button>}
        </div>
      </div>
    </FinanceModal>
  );
}

export interface CardChoice<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: LucideIcon;
}

/** A few answers, each with its meaning written on it. */
export function ChoiceCards<T extends string>({ value, options, onChange, label, columns = 'sm:grid-cols-3' }: {
  value: T | null;
  options: ReadonlyArray<CardChoice<T>>;
  onChange: (value: T) => void;
  label: string;
  columns?: string;
}) {
  return (
    <div role="group" aria-label={label} className={`grid gap-2 ${columns}`}>
      {options.map(({ value: option, label: text, hint, icon: Icon }) => {
        const active = option === value;
        return (
          <button
            key={option}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option)}
            className={`flex min-h-14 items-center gap-3 rounded-2xl border px-4 py-3 text-left transition-colors ${active ? 'border-laurel-600 bg-laurel-50 ring-1 ring-laurel-600' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'}`}
          >
            {Icon ? <Icon size={20} className={`shrink-0 ${active ? 'text-laurel-700' : 'text-slate-500'}`} aria-hidden /> : null}
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">{text}</span>
              {hint ? <span className="block text-xs text-slate-500">{hint}</span> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** A date by its everyday name first, by the calendar when none fits. */
export function DatePick({ value, onChange, today, label, choices }: {
  value: string;
  onChange: (value: string) => void;
  today: string;
  label: string;
  /** Days from today. */
  choices: ReadonlyArray<{ label: string; days: number }>;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1.5">
      {choices.map((choice) => {
        const date = addDays(today, choice.days);
        return <FilterChip key={choice.days} active={value === date} onClick={() => onChange(date)} className="max-md:h-11">{choice.label}</FilterChip>;
      })}
      <input type="date" aria-label={`${label}: άλλη ημέρα`} value={value} onChange={(event) => onChange(event.target.value)} className={`${inputClass} w-auto!`} />
    </div>
  );
}
export const PAST_DAYS = [{ label: 'Σήμερα', days: 0 }, { label: 'Χθες', days: -1 }] as const;
export const DUE_DAYS = [{ label: 'Σε 15 μέρες', days: 15 }, { label: 'Σε 1 μήνα', days: 30 }, { label: 'Σε 2 μήνες', days: 60 }] as const;

/** What is rarely needed, one tap away. */
export function Fold({ title, hint, open = false, children }: { title: string; hint?: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details open={open || undefined} className="group border-t border-slate-100 pt-1">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-slate-700 hover:text-slate-900">
        <ChevronDown size={16} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
        {title}
        {hint ? <span className="truncate font-normal text-slate-500">{hint}</span> : null}
      </summary>
      <div className="space-y-4 pb-2 pt-2">{children}</div>
    </details>
  );
}

/** The whole entry in one sentence, before it is saved. */
export const Recap = ({ children }: { children: React.ReactNode }) => (
  <p className="rounded-2xl bg-laurel-50 px-4 py-3 text-sm leading-relaxed text-slate-700 [&_b]:font-semibold [&_b]:text-slate-900" aria-live="polite">{children}</p>
);

export const whenPhrase = (date: string, today: string): string =>
  date === today ? 'σήμερα' : date === addDays(today, -1) ? 'χθες' : `στις ${formatDay(date)}`;

/** Row ids fixed before the first attempt: trying again after a lost connection updates the same rows, never adds new ones. */
export function useRowIds(): (slot: string) => string {
  const ids = useRef(new Map<string, string>());
  return (slot) => {
    if (!ids.current.has(slot)) ids.current.set(slot, crypto.randomUUID());
    return ids.current.get(slot)!;
  };
}
