import type { FinancePeriodMode } from '../../utils/financeAnalytics';
import { formatNumber } from '../../utils/numberFormat';

/** How a sentence about the period begins. */
export const PERIOD_OPENING: Record<FinancePeriodMode, string> = {
  current_month: 'Αυτόν τον μήνα',
  current_quarter: 'Αυτό το τρίμηνο',
  current_year: 'Φέτος',
  all_time: 'Από την αρχή',
};

/** The period in the middle of a sentence. */
export const periodInSentence = (mode: FinancePeriodMode): string => PERIOD_OPENING[mode].toLowerCase();

/** «12% πάνω από πέρσι τέτοια εποχή.» Null when there is nothing to compare with. */
export function comparisonSentence(delta: number | null, label: string | undefined): string | null {
  if (delta === null || !label || !Number.isFinite(delta)) return null;
  const size = Math.round(Math.abs(delta));
  if (size < 1) return `Περίπου όσα και τότε: καμία διαφορά ${label}.`;
  if (delta >= 100) return `Πολύ πάνω: ${formatNumber(size)}% περισσότερα ${label}.`;
  return delta > 0 ? `Είμαστε ${formatNumber(size)}% πάνω ${label}.` : `Είμαστε ${formatNumber(size)}% κάτω ${label}.`;
}

/** What is left from every 100 € of sales, and where the rest goes. Whole euros that always add up to 100. */
export function splitHundred(parts: ReadonlyArray<{ id: string; label: string; value: number }>, total: number): Array<{ id: string; label: string; euros: number }> {
  if (total <= 0) return [];
  const exact = parts.map((part) => ({ ...part, share: Math.max(0, (part.value / total) * 100) }));
  const rows = exact.map((part) => ({ id: part.id, label: part.label, euros: Math.floor(part.share), rest: part.share % 1 }));
  const sum = exact.reduce((acc, part) => acc + part.share, 0);
  let missing = Math.round(sum) - rows.reduce((acc, row) => acc + row.euros, 0);
  [...rows].sort((a, b) => b.rest - a.rest).forEach((row) => { if (missing > 0) { row.euros += 1; missing -= 1; } });
  return rows.map(({ id, label, euros }) => ({ id, label, euros }));
}
