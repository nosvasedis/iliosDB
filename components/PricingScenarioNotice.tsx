import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import type { GlobalSettings } from '../types';
import { usePricingScenarioSuggestion } from '../hooks/api/useSilverMarket';
import { getWholesaleMethod, getWholesaleMethodLabel } from '../utils/pricingRules';
import { SILVER_SCENARIO_THRESHOLD, isScenarioSnoozed, methodForSilverPrice, snoozeScenario } from '../utils/silverScenario';
import { formatDecimal } from '../utils/numberFormat';
import { useNotificationCorner } from './AppUpdateProvider';
import { Button } from './ui/kit';

/** Tells an administrator that silver crossed the threshold. The method changes only from the settings. */
export default function PricingScenarioNotice({ settings, onOpenSettings }: { settings: GlobalSettings; onOpenSettings: () => void }) {
  const corner = useNotificationCorner();
  const suggestion = usePricingScenarioSuggestion(settings);
  const [, setSnoozedAt] = useState(0);
  if (!suggestion || isScenarioSnoozed(suggestion.method)) return null;

  const cheap = suggestion.method === 'cost_multiplier';
  const Icon = cheap ? ArrowDownRight : ArrowUpRight;
  const week = suggestion.weekChange * 100;
  // Changing the method alone would leave costs on a silver price from the other side.
  const programmeLags = methodForSilverPrice(settings.silver_price_gram) !== suggestion.method;

  const content = (
    <section aria-label="Πρόταση τιμολόγησης" className="ilios-panel-in pointer-events-auto w-[min(22rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-lg print:hidden">
      <div role="status" className="flex items-start gap-3">
        <Icon size={20} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
        <div className="min-w-0 text-sm leading-relaxed">
          <p className="font-display text-base font-semibold leading-snug">
            Το ασήμι {cheap ? 'έπεσε κάτω' : 'ανέβηκε πάνω'} από {formatDecimal(SILVER_SCENARIO_THRESHOLD)} €/g
          </p>
          <p className="mt-1 text-slate-600">
            Στην αγορά είναι <strong className="font-semibold tabular-nums text-slate-900">{formatDecimal(suggestion.marketPrice, 2)} €/g</strong>
            {Math.abs(week) >= 0.1 && <span className="tabular-nums"> ({week > 0 ? '+' : '−'}{formatDecimal(Math.abs(week), 1)}% σε 7 ημέρες)</span>}.
            {' '}Προτείνουμε αλλαγή από «{getWholesaleMethodLabel(getWholesaleMethod(settings))}» σε <strong className="font-semibold text-slate-900">«{getWholesaleMethodLabel(suggestion.method)}»</strong>.
          </p>
          {programmeLags && <p className="mt-1 text-slate-600">Το πρόγραμμα υπολογίζει με <span className="tabular-nums">{formatDecimal(settings.silver_price_gram, 2)} €/g</span>. Ενημερώστε και αυτή την τιμή.</p>}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-2">
        <Button variant="quiet" className="max-md:h-11" onClick={() => { snoozeScenario(suggestion.method); setSnoozedAt(Date.now()); }}>Όχι τώρα</Button>
        <Button variant="primary" className="max-md:h-11" onClick={onOpenSettings}>Άνοιγμα ρυθμίσεων</Button>
      </div>
    </section>
  );
  return corner ? createPortal(content, corner) : <div className="fixed bottom-4 left-4 z-250">{content}</div>;
}
