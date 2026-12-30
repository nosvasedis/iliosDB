import { ProductPhotoViewer } from './components/products/ProductPhoto';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { QueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { queryCachePersister } from './lib/queryCachePersister';
import { UIProvider } from './components/UIProvider';
import { AppUpdateProvider } from './components/AppUpdateProvider';
import { registerQueryClient } from './lib/queryClientRegistry';
import { productionKeys } from './features/production/keys';
import { orderKeys } from './features/orders/keys';
import {
  finalizeChunkRecoveryNavigation,
  isChunkLoadError,
  recoverFromChunkLoadError,
} from './lib/chunkLoadRecovery';
import { isInspectionModeActive } from './lib/inspectionMode';

const PERSIST_CACHE_KEY = 'ilios-react-query-cache';
// Do this before the persister can restore the ordinary ERP catalogue on a reload.
if (isInspectionModeActive()) window.localStorage.removeItem(PERSIST_CACHE_KEY);
/** Long enough for a weekend or a holiday: the app opens at once with the saved data and refreshes it behind. */
const SAVED_DATA_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 4;
const THIRTY_MINUTES_MS = 1000 * 60 * 30;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: THIRTY_MINUTES_MS,
      gcTime: SAVED_DATA_MAX_AGE_MS,
      refetchOnWindowFocus: false,
    },
  },
});

registerQueryClient(queryClient);

const PERSISTED_QUERY_ROOT_KEYS = new Set([
  'products',
  'materials',
  'molds',
  'collections',
  'orders',
  'customers',
  'production',
  'batchStageHistory',
  'settings',
  'suppliers',
  'warehouses',
]);

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error("Could not find root element to mount to");
}

window.addEventListener('error', (event) => {
  if (isChunkLoadError(event.error ?? event.message)) {
    void recoverFromChunkLoadError(import.meta.url);
  }
});

window.addEventListener('unhandledrejection', (event) => {
  if (isChunkLoadError(event.reason)) {
    event.preventDefault();
    void recoverFromChunkLoadError(import.meta.url);
  }
});

// Observe Vite failures without swallowing the rejection: the local lazy boundary
// must receive it rather than being handed an undefined module.
window.addEventListener('vite:preloadError', () => {
  void recoverFromChunkLoadError(import.meta.url);
});

// iOS zooms the page whenever a small input gets focus unless the scale is capped. It still allows
// pinch-zoom with this cap; other browsers do not, so the page itself does not ask for one.
if (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) {
  document.querySelector('meta[name="viewport"]')?.setAttribute('content', 'width=device-width, initial-scale=1, maximum-scale=1');
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: queryCachePersister,
        maxAge: SAVED_DATA_MAX_AGE_MS,
        dehydrateOptions: {
          shouldDehydrateQuery: (query) => {
            // Only finished reads: a pending one carries a promise, which cannot be stored.
            if (isInspectionModeActive() || query.state.status !== 'success') {
              return false;
            }
            const key = query.queryKey[0];
            if (typeof key === 'string' && PERSISTED_QUERY_ROOT_KEYS.has(key)) {
              return true;
            }
            if (Array.isArray(query.queryKey) && query.queryKey[0] === orderKeys.all[0]) {
              return query.queryKey.length === 1 || query.queryKey[1] === 'list';
            }
            if (Array.isArray(query.queryKey) && query.queryKey[0] === productionKeys.all[0]) {
              return true;
            }
            return false;
          },
        },
      }}
    >
      <UIProvider>
        <AppUpdateProvider><App />
          <ProductPhotoViewer /></AppUpdateProvider>
      </UIProvider>
    </PersistQueryClientProvider>
  </React.StrictMode>
);

finalizeChunkRecoveryNavigation();
