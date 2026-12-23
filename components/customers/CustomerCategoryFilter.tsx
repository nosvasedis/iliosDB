import React from 'react';
import { Check } from 'lucide-react';
import {
  ACTIVITY_META, TIER_META, TIER_ORDER, tierRangeLabel,
  type CategorySelection, type CustomerActivity, type CustomerDirectoryEntry, type CustomerTier,
} from '../../features/customers/customerLocation';

interface Props {
  /** Entries in the current scope (other filters applied), so counts follow regions/search. */
  entries: CustomerDirectoryEntry[];
  value: CategorySelection;
  onChange: (next: CategorySelection) => void;
}

const ACTIVITIES: CustomerActivity[] = ['active', 'quiet', 'inactive', 'none'];
const chip = (selected: boolean) => `inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition-colors sm:h-8 ${selected ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'}`;
const count = (selected: boolean) => `font-medium tabular-nums ${selected ? 'text-laurel-700' : 'text-slate-500'}`;

/** Multi-select: e.g. Ενεργοί + Σε ύφεση; when Ενεργοί is on, its tiers can be narrowed too. */
export default function CustomerCategoryFilter({ entries, value, onChange }: Props) {
  const counts = { active: 0, quiet: 0, inactive: 0, none: 0, top: 0, key: 0, steady: 0, regular: 0 };
  for (const entry of entries) {
    if (entry.isSystem) continue;
    counts[entry.activity] += 1;
    if (entry.tier) counts[entry.tier] += 1;
  }
  const all = value.activities.length === 0;
  const toggleActivity = (activity: CustomerActivity) => {
    const on = value.activities.includes(activity);
    const activities = on ? value.activities.filter(a => a !== activity) : [...value.activities, activity];
    onChange({ activities: ACTIVITIES.filter(a => activities.includes(a)), tiers: activities.includes('active') ? value.tiers : [] });
  };
  const toggleTier = (tier: CustomerTier) => {
    const tiers = value.tiers.includes(tier) ? value.tiers.filter(t => t !== tier) : [...value.tiers, tier];
    onChange({ activities: value.activities, tiers: TIER_ORDER.filter(t => tiers.includes(t)) });
  };

  return (
    <div className="min-w-0 space-y-2">
      <div className="ilios-no-scrollbar flex items-center gap-1.5 overflow-x-auto" role="group" aria-label="Κατηγορία πελατών (πολλαπλή επιλογή)">
        <button type="button" aria-pressed={all} onClick={() => onChange({ activities: [], tiers: [] })} className={chip(all)}>Όλοι</button>
        {ACTIVITIES.map(activity => {
          const selected = value.activities.includes(activity);
          return (
            <button key={activity} type="button" aria-pressed={selected} title={ACTIVITY_META[activity].hint}
              onClick={() => toggleActivity(activity)} className={chip(selected)}>
              {selected ? <Check size={13} strokeWidth={3} className="shrink-0" /> : <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${ACTIVITY_META[activity].dot}`} />}
              {ACTIVITY_META[activity].plural} <span className={count(selected)}>{counts[activity]}</span>
            </button>
          );
        })}
      </div>
      {value.activities.includes('active') && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Υποκατηγορίες ενεργών πελατών">
          <span className="mr-1 text-xs text-slate-500">Ενεργοί με τζίρο φέτος:</span>
          {TIER_ORDER.map(tier => {
            const selected = value.tiers.includes(tier);
            return (
              <button key={tier} type="button" aria-pressed={selected} title={`${tierRangeLabel(tier)} φέτος, χωρίς ΦΠΑ`} onClick={() => toggleTier(tier)} className={chip(selected)}>
                {selected && <Check size={13} strokeWidth={3} className="shrink-0" />}
                {TIER_META[tier].plural} <span className={count(selected)}>{counts[tier]}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
