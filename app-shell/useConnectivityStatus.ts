import { appUpdates } from '../lib/appUpdates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, isLocalMode } from '../lib/supabase';
import { isInspectionModeActive } from '../lib/inspectionMode';
import { offlineDb } from '../lib/offlineDb';
import { SyncOfflineResult } from '../types';

export interface UseConnectivityStatusOptions {
  pollIntervalMs?: number;
  onSyncCompleted?: (result: SyncOfflineResult) => void | Promise<void>;
}

export interface ConnectivityStatus {
  isOnline: boolean;
  isSyncing: boolean;
  pendingItems: any[];
  pendingCount: number;
  refreshQueue: () => Promise<any[]>;
  triggerSync: () => Promise<void>;
}

const FIRST_RETRY_MS = 30_000;
const MAX_RETRY_MS = 600_000;

const getInitialOnlineState = () => (typeof navigator !== 'undefined' ? navigator.onLine : true);

/**
 * Mirrors the connectivity and sync concerns that currently live in the main app shell.
 * The hook is intentionally UI-agnostic so desktop, mobile, and future shells can share it.
 */
export function useConnectivityStatus(options: UseConnectivityStatusOptions = {}): ConnectivityStatus {
  const { pollIntervalMs = 2000, onSyncCompleted } = options;
  const [isOnline, setIsOnline] = useState(getInitialOnlineState());
  const [isSyncing, setIsSyncing] = useState(false);
  const [pendingItems, setPendingItems] = useState<any[]>([]);
  const syncingRef = useRef(false);
  const onSyncCompletedRef = useRef(onSyncCompleted);

  useEffect(() => {
    onSyncCompletedRef.current = onSyncCompleted;
  }, [onSyncCompleted]);

  const refreshQueue = useCallback(async () => {
    if (isLocalMode || isInspectionModeActive()) {
      setPendingItems([]);
      return [];
    }
    const queue = await offlineDb.getQueue();
    // Polled every couple of seconds: keep the same array when nothing changed so the whole app does not re-render.
    setPendingItems((current) => (
      current.length === queue.length && current.every((item, index) => item.id === queue[index].id) ? current : queue
    ));
    return queue;
  }, []);

  const runSync = useCallback(async (background: boolean) => {
    if (appUpdates.getSnapshot().restarting || isLocalMode || isInspectionModeActive() || syncingRef.current || !getInitialOnlineState()) return;
    syncingRef.current = true;
    setIsSyncing(true);
    try {
      const queue = await refreshQueue();
      if (queue.length === 0) return;
      const result = await api.syncOfflineData();
      // Automatic retries stay quiet unless something was actually saved.
      if (onSyncCompletedRef.current && (!background || result.syncedCount > 0)) {
        await onSyncCompletedRef.current(result);
      }
      await refreshQueue();
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [refreshQueue]);
  const triggerSync = useCallback(() => runSync(false), [runSync]);

  useEffect(() => {
    if (isLocalMode) {
      setIsOnline(true);
      setPendingItems([]);
      return;
    }

    const handleOnline = () => {
      setIsOnline(true);
      void triggerSync();
    };

    const handleOffline = () => setIsOnline(false);
    const handleSyncError = () => {
      void refreshQueue();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('ilios-sync-error', handleSyncError as EventListener);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('ilios-sync-error', handleSyncError as EventListener);
    };
  }, [refreshQueue, triggerSync]);

  useEffect(() => {
    if (isLocalMode) return;
    // A write that failed on a brief network problem used to wait for a reload or an offline/online
    // switch. Retry it here with a growing pause (30s up to 10min) while anything is still pending.
    let retryDelay = FIRST_RETRY_MS;
    let retryAt = 0;
    const poll = async () => {
      const queue = await refreshQueue();
      if (queue.length === 0) {
        retryDelay = FIRST_RETRY_MS;
        retryAt = 0;
        return;
      }
      if (retryAt === 0) retryAt = Date.now() + retryDelay;
      if (Date.now() < retryAt || syncingRef.current || !getInitialOnlineState()) return;
      retryDelay = Math.min(retryDelay * 2, MAX_RETRY_MS);
      retryAt = Date.now() + retryDelay;
      await runSync(true);
    };
    const safePoll = () => { poll().catch((error) => console.warn('Sync queue check failed:', error)); };
    safePoll();
    const interval = window.setInterval(safePoll, pollIntervalMs);
    return () => window.clearInterval(interval);
  }, [pollIntervalMs, refreshQueue, runSync]);

  useEffect(() => {
    if (isLocalMode || !getInitialOnlineState()) return;
    offlineDb.getQueueCount().then((count) => {
      if (count > 0) {
        void triggerSync();
      }
    });
  }, [triggerSync]);

  return {
    isOnline,
    isSyncing,
    pendingItems,
    pendingCount: pendingItems.length,
    refreshQueue,
    triggerSync,
  };
}
