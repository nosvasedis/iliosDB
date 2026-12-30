import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addMonths, type FinancePeriodPreset } from '../../features/finance/financeMath';
import { PERIOD_PRESETS, periodLabel } from '../../features/finance/periodLabels';
import { Button, IconButton, SegmentedControl } from '../ui/kit';
import { inputClass } from './financeUi';

/** Which month, quarter or year we are looking at. `compact` for phones. */
export default function PeriodBar({ preset, anchor, today, onPreset, onAnchor, compact = false }: {
  preset: FinancePeriodPreset;
  anchor: string;
  today: string;
  onPreset: (preset: FinancePeriodPreset) => void;
  onAnchor: (anchor: string) => void;
  compact?: boolean;
}) {
  const months = PERIOD_PRESETS.find(({ value }) => value === preset)!.months;
  const shift = (direction: -1 | 1) => onAnchor(addMonths(anchor, direction * months, 1));
  const away = anchor.slice(0, 7) !== today.slice(0, 7);
  const arrows = (
    <div className={`flex items-center rounded-xl border border-slate-200 bg-white ${compact ? 'min-w-0 flex-1' : ''}`}>
      <IconButton icon={ChevronLeft} label="Προηγούμενη περίοδος" onClick={() => shift(-1)} />
      <span className={`whitespace-nowrap px-1 text-center text-sm font-semibold text-slate-900 ${compact ? 'min-w-0 flex-1 truncate' : 'min-w-36'}`} aria-live="polite">{periodLabel(preset, anchor)}</span>
      <IconButton icon={ChevronRight} label="Επόμενη περίοδος" onClick={() => shift(1)} />
    </div>
  );
  if (compact) {
    return (
      <div className="flex items-center gap-2">
        {arrows}
        <select aria-label="Διάστημα" value={preset} onChange={(event) => onPreset(event.target.value as FinancePeriodPreset)} className={`${inputClass} w-auto! font-semibold`}>
          {PERIOD_PRESETS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <SegmentedControl<FinancePeriodPreset> value={preset} options={PERIOD_PRESETS} onChange={onPreset} label="Διάστημα" />
      {arrows}
      {away ? <Button variant="quiet" onClick={() => onAnchor(today)}>Πίσω στο σήμερα</Button> : null}
    </div>
  );
}
