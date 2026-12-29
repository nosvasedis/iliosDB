import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isLocalMode, supabase } from '../../lib/supabase';
import { isInspectionModeActive } from '../../lib/inspectionMode';
import { INSPECTION_REALTIME_TABLES } from '../../lib/inspectionAllowedTables';
import {
  getRealtimeDomainsForTables,
  getRealtimeInvalidationDomainsForTable,
  invalidateRealtimeDomain,
  refetchRealtimeDomains,
} from '../../lib/queryInvalidation';
import { tryPatchRealtimeCache } from '../../lib/realtimeCachePatch';
import {
  shouldRemoveRealtimeChannelOnStatus,
  shouldRetryRealtimeChannelOnStatus,
} from '../realtimeChannelLifecycle';
import { createRealtimeInvalidationScheduler } from './realtimeInvalidationScheduler';
import { expandCatalogueChange, liveTablesFor } from './catalogueChangeFeed';
import { createHiddenTabQueue, type LiveChange } from './hiddenTabQueue';
import {
  createSellerCatalogRealtimeScheduler,
  SELLER_CATALOG_REALTIME_TABLES,
} from '../../features/sellerCatalog/realtime';
import { refreshSellerCatalog } from '../../features/sellerCatalog/sync';
import {
  createErpCatalogRealtimeScheduler,
  ERP_CATALOG_REALTIME_TABLES,
  refreshErpProducts,
} from '../../features/erpCatalog';

export const CORE_REALTIME_TABLES = [
  'products',
  'product_variants',
  'product_stock',
  'recipes',
  'product_molds',
  'product_collections',
  'product_link_members',
  'collections',
  'materials',
  'molds',
  'warehouses',
  'global_settings',
  'orders',
  'order_shipments',
  'order_shipment_items',
  'order_delivery_plans',
  'order_delivery_reminders',
  'production_batches',
  'batch_stage_history',
  'tag_color_overrides',
  'customers',
  'suppliers',
  'profiles',
  'supplier_orders',
  'offers',
  'legal_settings',
  'legal_numbering_sequences',
  'legal_carriers',
  'legal_documents',
  'legal_document_lines',
  'legal_external_item_aliases',
  'legal_transmissions',
  'legal_delivery_events',
  'legal_sync_runs',
  'proforma_documents',
  'proforma_document_lines',
  'price_snapshots',
  'price_snapshot_items',
  'stock_movements',
  'inventory_balances',
  'inventory_reservations',
  'inventory_events',
  'inventory_reorder_policies',
  'inventory_reconciliation_issues',
  'consignments',
  'consignment_lines',
  'consignment_allocations',
  'consignment_settlements',
  'consignment_payments',
  'consignment_returns',
  'consignment_events',
  'repair_intakes',
  'repair_items',
  'repair_cycles',
  'repair_cost_lines',
  'repair_charges',
  'repair_attachments',
  'repair_events',
  'finance_categories',
  'finance_recurring',
  'finance_expenses',
  'finance_expense_payments',
  'finance_rate_cards',
  'finance_worker_statements',
  'production_stage_assignments',
  'finance_customer_terms',
  'finance_order_billing',
  'finance_receipts',
] as const;

const CHANNEL_NAME = 'realtime:app-data';
const RETRY_MS = 3000;
const READY_REFRESH_MIN_INTERVAL_MS = 30000;
const LEGAL_CATALOG_SETTLE_MS = 2000;
/** The channels become ready one after the other; their catch-up refresh runs once for all of them. */
const READY_GATHER_MS = 1200;
/** What the user is waiting to see loads first; the catch-up starts after it, or after this long at the latest. */
const READY_MAX_WAIT_MS = 10000;
/** What the issuing catalogue is computed from. */
const LEGAL_CATALOG_TABLES = new Set(['products', 'product_variants', 'recipes', 'materials']);

type CoreRealtimeTable = typeof CORE_REALTIME_TABLES[number];
const STORE_REALTIME_GROUPS = new Set(['products', 'inventory', 'production', 'resources', 'contacts-settings', 'consignments', 'repairs']);
const STORE_HIDDEN_REALTIME_TABLES = new Set<CoreRealtimeTable>(['inventory_reservations', 'inventory_reconciliation_issues', 'supplier_orders', 'offers']);

export type RealtimeChannelGroup = {
  id: string;
  channelName: string;
  tables: readonly CoreRealtimeTable[];
};

export type RealtimeScope = 'erp' | 'seller' | 'store';

export const CORE_REALTIME_CHANNEL_GROUPS: readonly RealtimeChannelGroup[] = [
  {
    id: 'products',
    channelName: `${CHANNEL_NAME}:products`,
    tables: [
      'products',
      'product_variants',
      'product_stock',
      'recipes',
      'product_molds',
      'product_collections',
      'product_link_members',
      'collections',
      'stock_movements',
    ],
  },
  {
    id: 'inventory',
    channelName: `${CHANNEL_NAME}:inventory`,
    tables: [
      'inventory_balances',
      'inventory_reservations',
      'inventory_events',
      'inventory_reorder_policies',
      'inventory_reconciliation_issues',
    ],
  },
  {
    id: 'orders-deliveries',
    channelName: `${CHANNEL_NAME}:orders-deliveries`,
    tables: [
      'orders',
      'order_shipments',
      'order_shipment_items',
      'order_delivery_plans',
      'order_delivery_reminders',
      'tag_color_overrides',
    ],
  },
  {
    id: 'production',
    channelName: `${CHANNEL_NAME}:production`,
    tables: ['production_batches', 'batch_stage_history'],
  },
  {
    id: 'resources',
    channelName: `${CHANNEL_NAME}:resources`,
    tables: ['materials', 'molds', 'warehouses'],
  },
  {
    id: 'contacts-settings',
    channelName: `${CHANNEL_NAME}:contacts-settings`,
    tables: [
      'global_settings',
      'customers',
      'suppliers',
      'profiles',
      'supplier_orders',
      'offers',
      'price_snapshots',
      'price_snapshot_items',
    ],
  },
  {
    id: 'consignments',
    channelName: `${CHANNEL_NAME}:consignments`,
    tables: [
      'consignments',
      'consignment_lines',
      'consignment_allocations',
      'consignment_settlements',
      'consignment_payments',
      'consignment_returns',
      'consignment_events',
    ],
  },
  {
    id: 'repairs',
    channelName: `${CHANNEL_NAME}:repairs`,
    tables: [
      'repair_intakes',
      'repair_items',
      'repair_cycles',
      'repair_cost_lines',
      'repair_charges',
      'repair_attachments',
      'repair_events',
    ],
  },
  {
    id: 'finance',
    channelName: `${CHANNEL_NAME}:finance`,
    tables: [
      'finance_categories',
      'finance_recurring',
      'finance_expenses',
      'finance_expense_payments',
      'finance_rate_cards',
      'finance_worker_statements',
      'production_stage_assignments',
      'finance_customer_terms',
      'finance_order_billing',
      'finance_receipts',
    ],
  },
  {
    id: 'legal',
    channelName: `${CHANNEL_NAME}:legal`,
    tables: [
      'legal_settings',
      'legal_numbering_sequences',
      'legal_carriers',
      'legal_documents',
      'legal_document_lines',
      'legal_external_item_aliases',
      'legal_transmissions',
      'legal_delivery_events',
      'legal_sync_runs',
      'proforma_documents',
      'proforma_document_lines',
    ],
  },
] as const;

export const SELLER_REALTIME_CHANNEL_GROUPS: readonly RealtimeChannelGroup[] = [
  {
    id: 'seller-catalog',
    channelName: `${CHANNEL_NAME}:seller-catalog`,
    tables: SELLER_CATALOG_REALTIME_TABLES,
  },
  {
    id: 'seller-workflow',
    channelName: `${CHANNEL_NAME}:seller-workflow`,
    tables: [
      'orders', 'customers', 'consignments', 'consignment_lines', 'consignment_settlements',
      'consignment_payments', 'consignment_returns', 'consignment_events', 'repair_intakes',
      'repair_items', 'repair_cycles', 'repair_charges', 'repair_attachments', 'repair_events',
    ],
  },
] as const;

export function getRealtimeChannelGroups(
  inspectionModeActive = isInspectionModeActive(),
  scope: RealtimeScope = 'erp',
): RealtimeChannelGroup[] {
  if (inspectionModeActive) {
    return [
      {
        id: 'inspection-legal',
        channelName: 'realtime:inspection-legal',
        tables: [...INSPECTION_REALTIME_TABLES] as CoreRealtimeTable[],
      },
    ];
  }
  const groups = scope === 'seller' ? SELLER_REALTIME_CHANNEL_GROUPS : CORE_REALTIME_CHANNEL_GROUPS;
  return groups
    .filter((group) => scope !== 'store' || STORE_REALTIME_GROUPS.has(group.id))
    .map((group) => ({ ...group, tables: group.tables.filter((table) => scope !== 'store' || !STORE_HIDDEN_REALTIME_TABLES.has(table)) }));
}

export function useRealtimeInvalidation(scope: RealtimeScope = 'erp'): void {
  const queryClient = useQueryClient();
  const retryTimerRefs = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const channelRefs = useRef<Map<string, ReturnType<typeof supabase.channel>>>(new Map());
  const schedulerRef = useRef<ReturnType<typeof createRealtimeInvalidationScheduler> | null>(null);
  const sellerCatalogSchedulerRef = useRef<ReturnType<typeof createSellerCatalogRealtimeScheduler> | null>(null);
  const erpCatalogSchedulerRef = useRef<ReturnType<typeof createErpCatalogRealtimeScheduler> | null>(null);
  const lastReadyRefreshRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    if (isLocalMode) return;

    let disposed = false;
    const realtimeGroups = getRealtimeChannelGroups(isInspectionModeActive(), scope);

    schedulerRef.current = createRealtimeInvalidationScheduler((domain, sourceTables) =>
      invalidateRealtimeDomain(queryClient, domain, sourceTables),
    );
    if (scope === 'seller') {
      sellerCatalogSchedulerRef.current = createSellerCatalogRealtimeScheduler(async (skus) => {
        try {
          await refreshSellerCatalog(queryClient, skus);
        } catch (error) {
          console.warn('Seller catalogue realtime reconciliation failed:', error);
        }
      });
    } else if (!isInspectionModeActive()) {
      erpCatalogSchedulerRef.current = createErpCatalogRealtimeScheduler(async (skus) => {
        try {
          await refreshErpProducts(queryClient, skus);
        } catch (error) {
          console.warn('ERP catalogue realtime reconciliation failed:', error);
        }
      });
    }

    let legalCatalogTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshLegalCatalogSoon = () => {
      clearTimeout(legalCatalogTimer);
      legalCatalogTimer = setTimeout(() => { void queryClient.invalidateQueries({ queryKey: ['legal_catalog'] }); }, LEGAL_CATALOG_SETTLE_MS);
    };

    const isCatalogueTable = (table: string) => scope === 'seller'
      ? (SELLER_CATALOG_REALTIME_TABLES as readonly string[]).includes(table)
      : table === 'inventory_balances' || (ERP_CATALOG_REALTIME_TABLES as readonly string[]).includes(table);

    /** Everything that downloads: runs now, or when the user returns to a hidden tab. */
    const refreshAfterChange = (payload: LiveChange) => {
      if (disposed || !payload.table) return;
      if (scope === 'seller' && isCatalogueTable(payload.table)) {
        sellerCatalogSchedulerRef.current?.schedule(payload);
        return;
      }
      if (scope === 'erp' && LEGAL_CATALOG_TABLES.has(payload.table)) refreshLegalCatalogSoon();
      if (erpCatalogSchedulerRef.current && isCatalogueTable(payload.table)) {
        erpCatalogSchedulerRef.current.schedule(payload);
        // The products above, by SKU; here only the warehouse figures.
        if (payload.table === 'inventory_balances') schedulerRef.current?.schedule('inventory', 'inventory_events');
        return;
      }
      const domains = getRealtimeInvalidationDomainsForTable(payload.table);
      domains.forEach((domain) => schedulerRef.current?.schedule(domain, payload.table));
    };

    const hiddenTab = createHiddenTabQueue({
      isHidden: () => document.visibilityState === 'hidden' && !isInspectionModeActive(),
      keepsRow: isCatalogueTable,
      fullCatalogueChange: { table: 'collections' },
      apply: refreshAfterChange,
    });

    const handleChange = (received: LiveChange) => expandCatalogueChange(received).forEach(handleOne);
    const handleOne = (payload: LiveChange) => {
      if (isInspectionModeActive()) {
        void queryClient.invalidateQueries({ queryKey: ['inspection'] });
      }
      const sellerCatalogue = scope === 'seller' && !!payload.table && isCatalogueTable(payload.table);
      // Rows that can be corrected in place are, even while hidden: it costs no request.
      if (!sellerCatalogue && tryPatchRealtimeCache(queryClient, payload as any)) return;
      hiddenTab.change(payload);
    };

    let readyTimer: ReturnType<typeof setTimeout> | undefined;
    const readyTables = new Set<string>();
    const catchUp = async (domains: ReturnType<typeof getRealtimeDomainsForTables>) => {
      if (disposed) return;
      if (scope === 'seller') {
        await refetchRealtimeDomains(queryClient, ['orders', 'contacts']);
        return;
      }
      await refetchRealtimeDomains(queryClient, domains);
    };
    /** Changes made while disconnected are not replayed, so what is on screen is read again once. */
    const catchUpSoon = (tables: readonly string[]) => {
      tables.forEach((table) => readyTables.add(table));
      const latest = Date.now() + READY_MAX_WAIT_MS;
      const start = () => {
        if (queryClient.isFetching() > 0 && Date.now() < latest) {
          readyTimer = setTimeout(start, 250);
          return;
        }
        hiddenTab.task('catch-up', () => {
          const domains = getRealtimeDomainsForTables([...readyTables]);
          readyTables.clear();
          void catchUp(domains);
        });
      };
      clearTimeout(readyTimer);
      readyTimer = setTimeout(start, READY_GATHER_MS);
    };

    const handleVisibility = () => { if (document.visibilityState !== 'hidden') hiddenTab.flush(); };
    document.addEventListener('visibilitychange', handleVisibility);

    const scheduleRetry = (group: RealtimeChannelGroup) => {
      if (disposed || retryTimerRefs.current.has(group.id)) return;
      const timer = setTimeout(() => {
        retryTimerRefs.current.delete(group.id);
        subscribeGroup(group);
      }, RETRY_MS);
      retryTimerRefs.current.set(group.id, timer);
    };

    const subscribeGroup = (group: RealtimeChannelGroup) => {
      if (disposed) return;
      let channel = supabase.channel(group.channelName);

      liveTablesFor(group.tables).forEach((table) => {
        channel = channel.on(
          'postgres_changes',
          { event: '*', schema: 'public', table },
          handleChange,
        );
      });

      channel.subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          if (scope === 'seller' && group.id === 'seller-catalog') return;
          const now = Date.now();
          const lastReadyRefresh = lastReadyRefreshRef.current.get(group.id) ?? 0;
          if (now - lastReadyRefresh >= READY_REFRESH_MIN_INTERVAL_MS) {
            lastReadyRefreshRef.current.set(group.id, now);
            catchUpSoon(group.tables);
          }
        }
        if (shouldRetryRealtimeChannelOnStatus(status)) {
          if (shouldRemoveRealtimeChannelOnStatus(status)) {
            void supabase.removeChannel(channel);
          }
          channelRefs.current.delete(group.id);
          scheduleRetry(group);
        }
      });

      channelRefs.current.set(group.id, channel);
    };

    realtimeGroups.forEach((group) => subscribeGroup(group));

    return () => {
      disposed = true;
      clearTimeout(legalCatalogTimer);
      clearTimeout(readyTimer);
      document.removeEventListener('visibilitychange', handleVisibility);
      schedulerRef.current?.dispose();
      schedulerRef.current = null;
      sellerCatalogSchedulerRef.current?.dispose();
      sellerCatalogSchedulerRef.current = null;
      erpCatalogSchedulerRef.current?.dispose();
      erpCatalogSchedulerRef.current = null;
      retryTimerRefs.current.forEach((timer) => clearTimeout(timer));
      retryTimerRefs.current.clear();
      channelRefs.current.forEach((channel) => {
        void supabase.removeChannel(channel);
      });
      channelRefs.current.clear();
    };
  }, [queryClient, scope]);
}
