import type { FinancePeriodPreset } from './financeMath';

/** `months` is how far one step of the arrows moves. */
export const PERIOD_PRESETS: Array<{ value: FinancePeriodPreset; label: string; months: number }> = [
  { value: 'month', label: 'Μήνας', months: 1 },
  { value: 'quarter', label: 'Τρίμηνο', months: 3 },
  { value: 'year', label: 'Έτος', months: 12 },
  { value: 'last12', label: '12 μήνες', months: 1 },
];

const MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];

export function periodLabel(preset: FinancePeriodPreset, anchor: string): string {
  const year = anchor.slice(0, 4);
  const month = Number(anchor.slice(5, 7)) - 1;
  if (preset === 'month') return `${MONTHS[month]} ${year}`;
  if (preset === 'quarter') return `${Math.floor(month / 3) + 1}ο τρίμηνο ${year}`;
  if (preset === 'year') return year;
  return `Έως ${MONTHS[month]} ${year}`;
}

/** How a sentence about the period begins: «Τον Δεκέμβριο», «Το 2026». */
export function periodOpening(preset: FinancePeriodPreset, anchor: string, today: string): string {
  const year = anchor.slice(0, 4);
  const month = Number(anchor.slice(5, 7)) - 1;
  const name = `${MONTHS[month].slice(0, -1)}${year === today.slice(0, 4) ? '' : ` ${year}`}`;
  if (preset === 'month') return `Τον ${name}`;
  if (preset === 'quarter') return `Το ${Math.floor(month / 3) + 1}ο τρίμηνο${year === today.slice(0, 4) ? '' : ` του ${year}`}`;
  if (preset === 'year') return year === today.slice(0, 4) ? 'Φέτος' : `Το ${year}`;
  return anchor.slice(0, 7) === today.slice(0, 7) ? 'Τους τελευταίους 12 μήνες' : `Τους 12 μήνες έως τον ${name}`;
}
