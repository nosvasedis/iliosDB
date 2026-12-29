import React from 'react';
import { TrendingUp } from 'lucide-react';
import type { GlobalSettings } from '../types';
import { usePricingScenarioSuggestion } from '../hooks/api/useSilverMarket';
import { WHOLESALE_METHODS, getWholesaleMethod, getWholesaleMethodLabel } from '../utils/pricingRules';
import { SILVER_SCENARIO_THRESHOLD } from '../utils/silverScenario';
import { formatDecimal } from '../utils/numberFormat';

const HINTS = {
  ilios_formula: `Για ακριβό ασήμι, πάνω από ${formatDecimal(SILVER_SCENARIO_THRESHOLD)} €/g. Ασήμι + εργατικά και υλικά με πολλαπλασιαστή + προσαύξηση ανά γραμμάριο.`,
  cost_multiplier: `Για φθηνό ασήμι, κάτω από ${formatDecimal(SILVER_SCENARIO_THRESHOLD)} €/g. Όλο το κόστος (ασήμι + εργατικά + υλικά) επί 2,2.`,
} as const;

/** The one wholesale method in use. Choosing here changes the draft; the catalogue is updated separately. */
export default function PricingScenarioSettings({ settings, onChange }: { settings: GlobalSettings; onChange: (settings: GlobalSettings) => void }) {
  const active = getWholesaleMethod(settings);
  const suggestion = usePricingScenarioSuggestion(settings);

  return (
    <fieldset className="border-t border-slate-100 px-5 py-5">
      <legend className="sr-only">Σενάριο χονδρικής</legend>
      <h3 aria-hidden="true" className="text-sm font-semibold text-slate-900">Σενάριο χονδρικής</h3>
      <p className="mt-1 text-xs leading-relaxed text-slate-500">Το κόστος υπολογίζεται το ίδιο και στα δύο. Αλλάζει μόνο η προτεινόμενη χονδρική.</p>
      <div className="mt-3 divide-y divide-slate-100 border-y border-slate-100">
        {WHOLESALE_METHODS.map(({ value, label }) => (
          <label key={value} className="flex min-h-11 cursor-pointer items-start gap-3 py-3">
            <input
              type="radio" name="wholesale-pricing-method" value={value} checked={active === value}
              onChange={() => onChange({ ...settings, wholesale_pricing_method: value })}
              className="mt-0.5 h-4 w-4 shrink-0 accent-laurel-600"
            />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-slate-900">{label}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-600">{HINTS[value]}</span>
            </span>
          </label>
        ))}
      </div>
      {suggestion && (
        <p role="status" className="mt-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
          <TrendingUp size={16} className="mt-0.5 shrink-0" aria-hidden />
          <span>Με την αγορά στα {formatDecimal(suggestion.marketPrice, 2)} €/g ταιριάζει περισσότερο το «{getWholesaleMethodLabel(suggestion.method)}».</span>
        </p>
      )}
      <p className="mt-3 text-xs leading-relaxed text-slate-500">Η αποθήκευση δεν αλλάζει τις τιμές του καταλόγου. Για αυτές, ανοίξτε την «Τιμολόγηση» από υπολογιστή: πρώτα «Κόστος», μετά «Χονδρική».</p>
    </fieldset>
  );
}
