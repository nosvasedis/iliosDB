import { onlineManager, useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { SILVER_HISTORY_PATH, SILVER_QUOTE_PATH } from '../../lib/silverMarketContract';
import type { GlobalSettings } from '../../types';
import { getWholesaleMethod } from '../../utils/pricingRules';
import { suggestPricingScenario, type ScenarioSuggestion } from '../../utils/silverScenario';
import type { SilverMarketHistory, SilverMarketQuote, SilverRange } from '../../lib/silverMarketContract';
import { CLOUDFLARE_WORKER_URL, isLocalMode, workerAuthHeaders } from '../../lib/supabase';

const QUOTE_REFRESH_MS = 60_000;
const HISTORY_REFRESH_MS = 5 * 60_000;
/** The advice changes over days, so it needs no minute-by-minute price. */
const SCENARIO_REFRESH_MS = 15 * 60_000;
const getOnline = () => onlineManager.isOnline();

async function fetchSilverMarket<T>(path: string, signal: AbortSignal): Promise<T> {
  const headers = await workerAuthHeaders();
  const response = await fetch(`${CLOUDFLARE_WORKER_URL}${path}`, { headers, signal });
  if (!response.ok) throw new Error(`Silver market: HTTP ${response.status}`);
  return response.json();
}

const quoteQuery = {
  queryKey: ['silverMarket', 'quote'],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchSilverMarket<SilverMarketQuote>(SILVER_QUOTE_PATH, signal),
  staleTime: 30_000,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  retry: false,
} as const;
const historyQuery = (range: SilverRange) => ({
  queryKey: ['silverMarket', 'history', range],
  queryFn: ({ signal }: { signal: AbortSignal }) => fetchSilverMarket<SilverMarketHistory>(`${SILVER_HISTORY_PATH}?range=${range}`, signal),
  staleTime: HISTORY_REFRESH_MS,
  refetchIntervalInBackground: false,
  refetchOnWindowFocus: true,
  retry: false,
}) as const;

/** The pricing method the market calls for, when it is not the one in use. Never changes anything by itself. */
export function usePricingScenarioSuggestion(settings: GlobalSettings | undefined, enabled = true): ScenarioSuggestion | null {
  const online = useSyncExternalStore(onlineManager.subscribe, getOnline);
  const active = enabled && !!settings && online && !isLocalMode;
  const quote = useQuery({ ...quoteQuery, enabled: active, refetchInterval: SCENARIO_REFRESH_MS });
  const history = useQuery({ ...historyQuery('7d'), enabled: active, refetchInterval: SCENARIO_REFRESH_MS });
  if (!active) return null;
  return suggestPricingScenario({ current: getWholesaleMethod(settings), quote: quote.data, points: history.data?.points });
}

export function useSilverMarket(range: SilverRange) {
  const online = useSyncExternalStore(onlineManager.subscribe, getOnline);
  const enabled = online && !isLocalMode;
  const quote = useQuery({
    ...quoteQuery,
    enabled,
    refetchInterval: QUOTE_REFRESH_MS,
  });
  const history = useQuery({
    ...historyQuery(range),
    enabled,
    refetchInterval: HISTORY_REFRESH_MS,
  });

  return { quote, history, online, canRefresh: enabled };
}
