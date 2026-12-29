import { formatNumber } from '../utils/numberFormat';
import React from 'react';
import { RotateCcw } from 'lucide-react';
import { Button } from './ui/kit';
import PricingScenarioSettings from './PricingScenarioSettings';
import type { GlobalSettings, PricingRules } from '../types';
import { DEFAULT_PRICING_RULES, PRICING_RULE_FIELDS, validatePricingRules } from '../utils/pricingRules';
import { formatDecimal, getLabelDisplayPrice, roundPrice } from '../utils/pricingEngine';

interface Props {
  settings: GlobalSettings;
  onChange: (settings: GlobalSettings) => void;
}

const TECHNICIAN_TIERS = [
  { threshold: 'technician_threshold_1', rate: 'technician_rate_1' },
  { threshold: 'technician_threshold_2', rate: 'technician_rate_2' },
  { threshold: 'technician_threshold_3', rate: 'technician_rate_3' },
  { threshold: null, rate: 'technician_rate_4' },
] as const;

export default function PricingRulesSettings({ settings, onChange }: Props) {
  const rules = { ...DEFAULT_PRICING_RULES, ...settings.pricing_rules };
  const error = validatePricingRules(rules);

  const renderField = (key: keyof PricingRules, label?: string, inTable = false) => {
    const field = PRICING_RULE_FIELDS.find(field => field.key === key)!;
    const min = key === 'price_rounding_step' ? 0.01 : key.includes('threshold') || key.includes('multiplier') ? 0.0001 : 0;
    return (
      <label className="block min-w-0 text-xs font-semibold text-slate-600">
        <span className={inTable ? 'mb-1.5 block sm:sr-only' : 'mb-1.5 block'}>{label || field.label}</span>
        <span className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300 md:h-10">
          <input
            type="number" min={min} max={key === 'price_rounding_step' ? 100 : 10000} step="0.01"
            value={Number.isFinite(rules[key]) ? rules[key] : ''}
            onChange={event => onChange({ ...settings, pricing_rules: { ...settings.pricing_rules, [key]: event.target.value === '' ? NaN : Number(event.target.value) } })}
            className="h-full w-full min-w-0 bg-transparent text-right text-base font-semibold tabular-nums text-slate-900 outline-hidden md:text-sm"
          />
          <span className="shrink-0 text-xs font-medium text-slate-500">{field.unit}</span>
        </span>
      </label>
    );
  };

  const displayWeight = (value: number) => Number.isFinite(value) ? formatDecimal(value) : '…';
  const part = 'grid gap-x-8 gap-y-4 border-t border-slate-100 px-5 py-5 lg:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]';
  const partTitle = 'text-sm font-semibold text-slate-900';
  const partHint = 'mt-1 text-xs leading-relaxed text-slate-500';

  return (
    <section aria-labelledby="pricing-rules-title" className="rounded-2xl border border-slate-200 bg-white">
      <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 px-5 py-3">
        <h2 id="pricing-rules-title" className="font-display text-lg font-bold text-slate-900">Κόστη παραγωγής & χονδρική</h2>
        <Button size="sm" icon={RotateCcw} onClick={() => onChange({ ...settings, pricing_rules: { ...DEFAULT_PRICING_RULES } })}>Επαναφορά προεπιλογών</Button>
      </div>

      {error && <p role="alert" className="mx-5 mb-4 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">{error}</p>}

      <PricingScenarioSettings settings={settings} onChange={onChange} />

      <div className={part}>
        <div>
          <h3 className={partTitle}>Βασικά κόστη παραγωγής</h3>
          <p className={partHint}>Χρέωση ανά γραμμάριο για κάθε εργασία.</p>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          {renderField('casting_rate')}
          {renderField('plating_rate')}
          {renderField('stx_technician_rate')}
        </div>
      </div>

      <div className={part}>
        <div>
          <h3 className={partTitle}>Κλίμακες τεχνίτη</h3>
          <p className={partHint}>Τα όρια βάρους καθορίζουν ποια χρέωση €/g χρησιμοποιείται στον υπολογισμό εργατικών. Τα τρία όρια πρέπει να είναι σε αύξουσα σειρά.</p>
        </div>
        <div>
          <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,10rem)] gap-3 pb-2 text-xs font-semibold text-slate-500 sm:grid">
            <span>Βάρος τεμαχίου</span><span className="text-right">Έως και</span><span className="text-right">Χρέωση</span>
          </div>
          <div className="divide-y divide-slate-100 border-y border-slate-100">
            {TECHNICIAN_TIERS.map(({ threshold, rate }, index) => (
              <div key={rate} className="grid grid-cols-2 items-center gap-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)_minmax(0,10rem)]">
                <p className="col-span-2 text-xs text-slate-600 sm:col-span-1">
                  <span className="mr-2 text-sm font-semibold text-slate-900">{formatNumber(index + 1)}η κλίμακα</span>
                  <span className="tabular-nums">{index === 0 ? 'Έως το πρώτο όριο' : `Πάνω από ${displayWeight(rules[TECHNICIAN_TIERS[index - 1].threshold!])} g`}</span>
                </p>
                {threshold
                  ? renderField(threshold, `Έως και (${formatNumber(index + 1)}ο όριο)`, true)
                  : <p className="self-end pb-2.5 text-right text-xs text-slate-500 sm:self-auto sm:pb-0">Χωρίς όριο</p>}
                {renderField(rate, `Χρέωση ${formatNumber(index + 1)}ης κλίμακας`, true)}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className={part}>
        <div>
          <h3 className={partTitle}>Παράμετροι της Ilios Formula</h3>
          <p className={partHint}>Ο πολλαπλασιαστής εφαρμόζεται στο άθροισμα εργατικών και υλικών, εκτός ασημιού. Η προσαύξηση, σε κάθε γραμμάριο συνολικού βάρους. Δεν επηρεάζουν τη μέθοδο «Κόστος × 2,2».</p>
        </div>
        <div>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
            {renderField('ilios_labor_material_multiplier', 'Πολλαπλασιαστής εργατικών & υλικών')}
            {renderField('ilios_weight_surcharge', 'Προσαύξηση κόστους')}
          </div>
          {!error && (
            <div className="mt-3 rounded-xl bg-slate-50 px-4 py-3 text-sm leading-relaxed text-slate-700">
              <p><span className="font-semibold text-slate-900">Χονδρική</span> = κόστος ασημιού + (εργατικά + υλικά) × {formatDecimal(rules.ilios_labor_material_multiplier)} + συνολικό βάρος × {formatDecimal(rules.ilios_weight_surcharge)} €/g</p>
              <p className="mt-1 text-xs text-slate-500">Π.χ. για την προσαύξηση: 5 g × {formatDecimal(rules.ilios_weight_surcharge)} €/g = +{formatDecimal(5 * rules.ilios_weight_surcharge)} €.</p>
            </div>
          )}
        </div>
      </div>

      <div className={part}>
        <div>
          <h3 className={partTitle}>Στρογγυλοποίηση</h3>
          <p className={partHint}>Τα υπολογισμένα κόστη και οι προτεινόμενες τιμές πάνε στο πλησιέστερο πολλαπλάσιο του ποσού που ορίζετε.</p>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
          {renderField('price_rounding_step')}
          {!error && <p className="text-xs leading-relaxed tabular-nums text-slate-600 sm:pb-2.5">21,54 € → {formatDecimal(roundPrice(21.54, { pricing_rules: rules }))} € · 21,56 € → {formatDecimal(roundPrice(21.56, { pricing_rules: rules }))} €</p>}
        </div>
      </div>

      <div className={part}>
        <div>
          <h3 className={partTitle}>Τιμή λιανικής στις ετικέτες</h3>
          <p className={partHint}>Προκύπτει από την τιμή χονδρικής επί τον συντελεστή.</p>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2">
          {renderField('retail_multiplier', 'Πολλαπλασιαστής λιανικής')}
          {!error && <p className="text-xs leading-relaxed tabular-nums text-slate-600 sm:pb-2.5">Χονδρική 20,00 € × {formatDecimal(rules.retail_multiplier)} = λιανική <span className="font-semibold text-slate-900">{formatDecimal(getLabelDisplayPrice(20, 'retail', { pricing_rules: rules }))} €</span></p>}
        </div>
      </div>

      <p className="border-t border-slate-100 px-5 py-4 text-xs leading-relaxed text-slate-500">Πατήστε «Αποθήκευση» για να ισχύσουν οι αλλαγές στους υπολογισμούς. Για μαζική ενημέρωση των αποθηκευμένων τιμών του καταλόγου, ανοίξτε την «Τιμολόγηση». Οι χειροκίνητες εξαιρέσεις εργατικών ανά προϊόν και οι τιμές σε υπάρχουσες παραγγελίες και παραστατικά διατηρούνται.</p>
    </section>
  );
}
