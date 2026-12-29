import type { WholesalePricingMethod } from '../types';
import type { SilverMarketPoint } from '../lib/silverMarketContract';

/** Below this market price the business prices with cost × 2,2; above it, with the Ilios Formula. */
export const SILVER_SCENARIO_THRESHOLD = 2;

const DAY_MS = 86_400_000;
/** Long enough for a weekend with closed markets, short enough to ignore an abandoned feed. */
const MAX_AGE_MS = 4 * DAY_MS;

export function methodForSilverPrice(priceEurPerGram: number): WholesalePricingMethod | null {
  if (!Number.isFinite(priceEurPerGram) || priceEurPerGram <= 0 || priceEurPerGram === SILVER_SCENARIO_THRESHOLD) return null;
  return priceEurPerGram < SILVER_SCENARIO_THRESHOLD ? 'cost_multiplier' : 'ilios_formula';
}

export interface ScenarioSuggestion {
  method: WholesalePricingMethod;
  marketPrice: number;
  /** Change over the recorded week, as a ratio. */
  weekChange: number;
}

/**
 * Proposes the other method only when the market has stayed on its side of the threshold for the
 * whole last recorded day, so a price hovering around 2 €/g does not keep changing the advice.
 */
export function suggestPricingScenario({ current, quote, points, now = Date.now() }: {
  current: WholesalePricingMethod;
  quote?: SilverMarketPoint;
  points?: ReadonlyArray<SilverMarketPoint>;
  now?: number;
}): ScenarioSuggestion | null {
  if (!quote || !points?.length) return null;
  const method = methodForSilverPrice(quote.priceEurPerGram);
  if (!method || method === current) return null;
  const lastTime = Date.parse(points[points.length - 1].quotedAt);
  if (!(now - lastTime <= MAX_AGE_MS) || !(now - Date.parse(quote.quotedAt) <= MAX_AGE_MS)) return null;
  const lastDay = points.filter(point => lastTime - Date.parse(point.quotedAt) <= DAY_MS);
  if (lastDay.length < 2 || lastDay.some(point => methodForSilverPrice(point.priceEurPerGram) !== method)) return null;
  return { method, marketPrice: quote.priceEurPerGram, weekChange: quote.priceEurPerGram / points[0].priceEurPerGram - 1 };
}

const SNOOZE_KEY = 'ilios:pricing-scenario-snooze:v1';
export const SCENARIO_SNOOZE_MS = 7 * DAY_MS;

/** «Όχι τώρα» on this device. Advice for the opposite method is still shown. */
export function snoozeScenario(method: WholesalePricingMethod, now = Date.now()): void {
  try { localStorage.setItem(SNOOZE_KEY, JSON.stringify({ method, until: now + SCENARIO_SNOOZE_MS })); } catch { /* the notice returns next time */ }
}

export function isScenarioSnoozed(method: WholesalePricingMethod, now = Date.now()): boolean {
  try {
    const stored = JSON.parse(localStorage.getItem(SNOOZE_KEY) || 'null');
    return stored?.method === method && Number(stored.until) > now;
  } catch {
    return false;
  }
}
