import React, { useState } from 'react';
import { CalendarCheck, Hammer, HandCoins, Handshake, ReceiptText, Users, Wallet, type LucideIcon } from 'lucide-react';
import { formatEuro } from '../../features/finance/financeMath';
import type { NextStep } from '../../features/finance/nextSteps';
import { Button } from '../ui/kit';
import { SectionCard } from './financeUi';

const ICONS: Record<NextStep['action']['kind'], LucideIcon> = {
  'write-bill': ReceiptText, 'pay-party': Wallet, 'pay-bill': Wallet, 'charge-work': Hammer, commissions: Handshake, 'review-customers': Users,
};
const TONES = { late: 'bg-amber-50 text-amber-700', soon: 'bg-sky-50 text-sky-700', calm: 'bg-slate-100 text-slate-600' };
const FIRST = 5;

/** «Τι μένει να κάνετε»: one line per matter, one button that finishes it. */
export default function NextStepsCard({ steps, onAct, className = '' }: { steps: readonly NextStep[]; onAct: (step: NextStep) => void; className?: string }) {
  const [all, setAll] = useState(false);
  if (steps.length === 0) {
    return (
      <p className={`flex items-center gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-sm text-slate-700 ${className}`}>
        <CalendarCheck size={20} className="shrink-0 text-emerald-700" aria-hidden />
        <span><b className="font-semibold text-slate-900">Δεν μένει κάτι για αυτή την εβδομάδα.</b> Ό,τι χρειαστεί θα εμφανιστεί εδώ.</span>
      </p>
    );
  }
  return (
    <SectionCard title="Τι μένει να κάνετε" actions={<span className="text-sm tabular-nums text-slate-500">{steps.length}</span>} bodyClassName="border-t border-slate-100" className={className}>
      <ul>
        {(all || steps.length === FIRST + 1 ? steps : steps.slice(0, FIRST)).map((step) => {
          const Icon = ICONS[step.action.kind] || HandCoins;
          return (
            <li key={step.id} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3 md:px-5 last:border-b-0">
              <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${TONES[step.urgency]}`}><Icon size={17} aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-slate-900">{step.title}</span>
                <span className={`block text-xs ${step.urgency === 'late' ? 'text-amber-700' : 'text-slate-500'}`}>{step.detail}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end gap-1.5 md:flex-row md:items-center md:gap-3">
              {step.amount ? <span className="text-sm font-semibold tabular-nums text-slate-900">{step.approximate ? '~' : ''}{formatEuro(step.amount, 0)}</span> : null}
              <Button size="sm" className="min-w-28" aria-label={`${step.actionLabel}: ${step.title}`} onClick={() => onAct(step)}>{step.actionLabel}</Button>
              </span>
            </li>
          );
        })}
      </ul>
      {steps.length > FIRST + 1 ? (
        <button type="button" onClick={() => setAll((value) => !value)} className="flex min-h-11 w-full items-center justify-center border-t border-slate-100 text-sm font-semibold text-laurel-700 transition-colors hover:bg-laurel-50">
          {all ? 'Λιγότερα' : `Δείτε και τα υπόλοιπα ${steps.length - FIRST}`}
        </button>
      ) : null}
    </SectionCard>
  );
}
