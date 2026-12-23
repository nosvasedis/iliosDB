import React from 'react';
import { Check, PauseCircle } from 'lucide-react';
import { REPAIR_STEPS } from '../../features/repairs';

/** Η διαδρομή της επισκευής: πού βρίσκεται και τι μένει. */
export default function RepairStepper({ current, held = false, stopped, size = 'sm' }: { current: number; held?: boolean; stopped?: string; size?: 'sm' | 'lg' }) {
  if (stopped) {
    return <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-center text-xs font-medium text-slate-600">{stopped}</div>;
  }
  const done = current >= REPAIR_STEPS.length - 1;
  if (size === 'sm') {
    return (
      <div role="img" aria-label={`Στάδιο: ${REPAIR_STEPS[current]?.label}${held ? ' (σε αναμονή)' : ''}`}>
        <div className="flex gap-1">
          {REPAIR_STEPS.map((step, index) => (
            <span key={step.key} className={`h-1 flex-1 rounded-full ${index < current || done ? 'bg-emerald-600' : index === current ? (held ? 'bg-amber-500' : 'bg-sky-600') : 'bg-slate-200'}`} />
          ))}
        </div>
        <div className="mt-1.5 flex items-center justify-between text-xs">
          <span className={`inline-flex items-center gap-1 font-semibold ${held ? 'text-amber-700' : done ? 'text-emerald-700' : 'text-sky-700'}`}>
            {held && <PauseCircle size={11} />}
            {held ? `Σε αναμονή · ${REPAIR_STEPS[current]?.label}` : REPAIR_STEPS[current]?.label}
          </span>
          <span className="tabular-nums text-slate-500">{current + 1}/{REPAIR_STEPS.length}</span>
        </div>
      </div>
    );
  }
  return (
    <ol className="flex items-start" aria-label="Πορεία επισκευής">
      {REPAIR_STEPS.map((step, index) => {
        const completed = index < current || done;
        const active = !completed && index === current;
        return (
          <li key={step.key} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5" aria-current={active ? 'step' : undefined}>
            {index > 0 && <span className={`absolute right-1/2 top-3.5 h-0.5 w-full -translate-y-1/2 ${index <= current ? 'bg-emerald-600' : 'bg-slate-200'}`} />}
            <span className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ring-4 ring-white ${completed ? 'bg-emerald-600 text-white' : active ? (held ? 'bg-amber-600 text-white' : 'bg-sky-600 text-white') : 'bg-slate-100 text-slate-500'}`}>
              {completed ? <Check size={14} strokeWidth={3} /> : active && held ? <PauseCircle size={14} /> : index + 1}
            </span>
            <span className={`max-w-full truncate text-[11px] ${active ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
