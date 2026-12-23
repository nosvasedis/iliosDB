import type { QueryClient, QueryKey } from '@tanstack/react-query';

/**
 * Starts a list from another one that already holds the same rows, so a screen opens at once.
 * If that list is out of date or being refreshed, its rows are shown but read again immediately.
 */
export function seedFromQuery<T>(queryClient: QueryClient, sourceKey: QueryKey) {
  const source = () => queryClient.getQueryState<T>(sourceKey);
  return {
    initialData: () => source()?.data,
    initialDataUpdatedAt: () => {
      const state = source();
      return state && !state.isInvalidated && state.fetchStatus === 'idle' ? state.dataUpdatedAt : 0;
    },
  };
}
