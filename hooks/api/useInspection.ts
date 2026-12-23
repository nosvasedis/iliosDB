import { queryOptions, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { useAuth } from '../../components/AuthContext';
import { loadInspectionSnapshot, loadLegalCatalog, loadSavedInspectionSnapshot } from '../../features/inspection/repository';
import type { InspectionFilters } from '../../features/inspection/types';
import { isLocalMode } from '../../lib/supabase';

const CATALOG_FRESH_MS = 60_000;
const CATALOG_RETRY_MS = 8_000;
/** Changes made here refresh it at once anyway. */
const SNAPSHOT_FRESH_MS = 30_000;
const PREFETCH_DELAY_MS = 5_000;

const readOnline = () => typeof navigator === 'undefined' || navigator.onLine;
const subscribeOnline = (listener: () => void) => {
  window.addEventListener('online', listener);
  window.addEventListener('offline', listener);
  return () => {
    window.removeEventListener('online', listener);
    window.removeEventListener('offline', listener);
  };
};

export function useInspectionSnapshot(filters: InspectionFilters) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  useEffect(() => queryClient.getMutationCache().subscribe((event) => {
    if (event.type === 'updated' && event.action.type === 'success') {
      void queryClient.invalidateQueries({ queryKey: ['inspection'] });
    }
  }), [queryClient]);
  const live = useQuery({ queryKey: ['inspection', 'snapshot', profile?.id, filters],
    queryFn: ({ signal }) => loadInspectionSnapshot(filters, signal), enabled: !!profile?.id,
    retry: false, staleTime: SNAPSHOT_FRESH_MS, refetchOnWindowFocus: true });
  const saved = useQuery({ queryKey: ['inspection-saved', profile?.id, filters],
    queryFn: () => loadSavedInspectionSnapshot(filters), enabled: !!profile?.id && !live.data,
    retry: false, staleTime: Infinity, networkMode: 'always' });
  // Never spread the result: reading every field would re-render the page on each of them.
  return {
    data: live.data ?? saved.data ?? undefined,
    isFetching: live.isFetching,
    error: live.error,
    refetch: live.refetch,
  };
}
type LegalCatalog = Awaited<ReturnType<typeof loadLegalCatalog>>;

const legalCatalogKey = (userId: string | undefined) => ['legal_catalog', userId] as const;
const legalCatalogOptions = (queryClient: QueryClient, userId: string | undefined) => queryOptions({
  queryKey: legalCatalogKey(userId),
  queryFn: async ({ signal }): Promise<LegalCatalog> => {
    const catalog = await loadLegalCatalog(signal);
    // The server did not answer and this is the copy from disk. What we already hold is newer: keep it.
    if (catalog.saved && queryClient.getQueryData<LegalCatalog>(legalCatalogKey(userId))?.saved === false) {
      throw new Error('Ο κατάλογος έκδοσης δεν ανανεώθηκε.');
    }
    return catalog;
  },
  networkMode: 'offlineFirst',
  staleTime: (catalog) => catalog.state.data?.saved ? 0 : CATALOG_FRESH_MS,
  retry: false,
});

/**
 * Prices, weights and descriptions a document line takes from the catalogue. The page never waits for
 * them: `ready` says they are confirmed by the server, and `ensure` waits only at the moment a line needs them.
 */
export function useLegalCatalog(recoverWhileCreating: boolean) {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const online = useSyncExternalStore(subscribeOnline, readOnline, () => true);
  const enabled = !!profile?.id && !isLocalMode;
  const canRefresh = enabled && online;
  const query = useQuery({
    ...legalCatalogOptions(queryClient, profile?.id),
    enabled,
    refetchOnReconnect: 'always',
    refetchOnWindowFocus: true,
    refetchInterval: (catalog) => recoverWhileCreating && canRefresh && catalog.state.fetchStatus === 'idle'
      && (catalog.state.status === 'error' || catalog.state.data?.saved) ? CATALOG_RETRY_MS : false,
  });
  const ensure = useCallback(async (): Promise<LegalCatalog> => {
    if (!enabled || !readOnline()) throw new Error('Δεν υπάρχει σύνδεση. Οι τιμές του καταλόγου δεν μπορούν να επιβεβαιωθούν.');
    const options = legalCatalogOptions(queryClient, profile?.id);
    const held = queryClient.getQueryData<LegalCatalog>(options.queryKey);
    // Joins the request already on its way instead of starting a second one.
    const catalog = held?.saved === false ? held : await queryClient.fetchQuery(options);
    if (catalog.saved) throw new Error('Ο διακομιστής δεν απάντησε. Δοκιμάστε ξανά σε λίγο.');
    return catalog;
  }, [enabled, profile?.id, queryClient]);
  return { query, canRefresh, ready: canRefresh && query.data?.saved === false, ensure };
}

/** Brings the catalogue quietly once the app has settled, so that it is there before the page opens. */
export function usePrefetchLegalCatalog(wanted: boolean): void {
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  const userId = profile?.id;
  useEffect(() => {
    if (!wanted || !userId || isLocalMode) return undefined;
    const timer = window.setTimeout(() => {
      if (readOnline()) void queryClient.prefetchQuery(legalCatalogOptions(queryClient, userId));
    }, PREFETCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [wanted, userId, queryClient]);
}
