import { formatDecimal } from '../../utils/numberFormat';
import { getPricingRules, type PricingSettings } from '../../utils/pricingRules';
import React from 'react';
import { getTechnicianRateForWeight } from '../../utils/laborFormula';

export interface TechnicianTier {
  id: string;
  label: string;
  rate: number;
  matches: (weightG: number) => boolean;
  activeClass: string;
  idleClass: string;
}

export const TECHNICIAN_TIERS: TechnicianTier[] = [
  {
    id: 'xs',
    label: '≤2,2g',
    rate: 1.30,
    matches: (w) => w > 0 && w <= 2.2,
    activeClass: 'border-laurel-500 bg-laurel-50 text-slate-900 font-semibold',
    idleClass: 'border-transparent text-slate-500',
  },
  {
    id: 's',
    label: '≤4,2g',
    rate: 0.90,
    matches: (w) => w > 2.2 && w <= 4.2,
    activeClass: 'border-laurel-500 bg-laurel-50 text-slate-900 font-semibold',
    idleClass: 'border-transparent text-slate-500',
  },
  {
    id: 'm',
    label: '≤8,2g',
    rate: 0.70,
    matches: (w) => w > 4.2 && w <= 8.2,
    activeClass: 'border-laurel-500 bg-laurel-50 text-slate-900 font-semibold',
    idleClass: 'border-transparent text-slate-500',
  },
  {
    id: 'l',
    label: '>8,2g',
    rate: 0.50,
    matches: (w) => w > 8.2,
    activeClass: 'border-laurel-500 bg-laurel-50 text-slate-900 font-semibold',
    idleClass: 'border-transparent text-slate-500',
  },
];

function tierForWeight(weightG: number, tiers: TechnicianTier[]): TechnicianTier | null {
  if (weightG <= 0) return null;
  return tiers.find((t) => t.matches(weightG)) ?? null;
}

interface Props {
  settings?: PricingSettings;
  /** Weight used to pick the highlighted tier (total weight for lump sum). */
  primaryWeightG: number;
  /** D-split: secondary piece uses its own tier. */
  secondaryWeightG?: number;
  compact?: boolean;
}

export const TechnicianTierScale: React.FC<Props> = ({
  settings,
  primaryWeightG,
  secondaryWeightG = 0,
  compact = false,
}) => {
  const rules = getPricingRules(settings);
  const limits = [rules.technician_threshold_1, rules.technician_threshold_2, rules.technician_threshold_3, Infinity];
  const rates = [rules.technician_rate_1, rules.technician_rate_2, rules.technician_rate_3, rules.technician_rate_4];
  const tiers = TECHNICIAN_TIERS.map((tier, index) => ({
    ...tier,
    rate: rates[index],
    label: index === 3 ? '>' + String(limits[2]).replace('.', ',') + 'g' : '≤' + String(limits[index]).replace('.', ',') + 'g',
    matches: (weight: number) => weight > (index === 0 ? 0 : limits[index - 1]) && weight <= limits[index],
  }));
  const primaryTier = tierForWeight(primaryWeightG, tiers);
  const secondaryTier = secondaryWeightG > 0 ? tierForWeight(secondaryWeightG, tiers) : null;

  return (
    <div className={`mt-2 ${compact ? 'space-y-1' : 'space-y-1.5'}`}>
      <div className="text-xs text-slate-500">
        Κλιμάκωση τεχνίτη
      </div>
      <div className="flex flex-wrap gap-1">
        {tiers.map((tier) => {
          const isPrimary = primaryTier?.id === tier.id;
          const isSecondary = secondaryTier?.id === tier.id && !isPrimary;
          const isActive = isPrimary || isSecondary;
          return (
            <span
              key={tier.id}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs tabular-nums transition-colors ${
                isPrimary
                  ? tier.activeClass
                  : isSecondary
                    ? `${tier.activeClass} border-dashed`
                    : tier.idleClass
              }`}
              title={
                isPrimary
                  ? `Κλιμάκωση για ${formatDecimal(primaryWeightG, 2)}g`
                  : isSecondary
                    ? `Κλιμάκωση δευτερεύοντος ${formatDecimal(secondaryWeightG, 2)}g`
                    : undefined
              }
            >
              <span>{tier.label}</span>
              <span className={isActive ? undefined : 'text-slate-400'}>→</span>
              <span>{formatDecimal(tier.rate, 2)}€/g</span>
            </span>
          );
        })}
      </div>
      {secondaryTier && primaryTier && (
        <p className="text-xs leading-snug text-slate-500">
          Έντονη: κύριο ({formatDecimal(primaryWeightG, 2)}g × {formatDecimal(getTechnicianRateForWeight(primaryWeightG, settings), 2)}€)
          {secondaryWeightG > 0 && (
            <> · Δευτερεύον ({formatDecimal(secondaryWeightG, 2)}g × {formatDecimal(getTechnicianRateForWeight(secondaryWeightG, settings), 2)}€)</>
          )}
        </p>
      )}
    </div>
  );
};

TechnicianTierScale.displayName = 'TechnicianTierScale';
