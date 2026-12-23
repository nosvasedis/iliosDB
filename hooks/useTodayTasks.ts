import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { buildReadyOrdersSummary } from '../features/dashboard/dashboardMosaicViewModels';
import { buildTodayTasks, DOCUMENT_LOOKBACK_DAYS } from '../features/dashboard/todayTasks';
import { toIsoDate } from '../features/finance/financeMath';
import { legalKeys, legalRepository } from '../features/legal';
import { getAttentionItems } from '../utils/deliveryScheduling';
import { buildBatchTimingMap } from '../utils/productionTiming';
import { buildShippedQtyByOrderId } from '../utils/shipmentUtils';
import { useFinanceWorkspace } from './api/useFinance';
import { useOrderDeliveryPlans } from './api/useOrderDeliveryPlans';
import { useAllShipmentItems, useAllShipments } from './api/useOrders';
import { useBatchStageHistoryEntries } from './api/useProductionBatches';

const DAY_MS = 86_400_000;
const EMPTY: never[] = [];

/** Everything the home screen says about today: the task list and the shared verdict on late batches. */
export function useTodayTasks() {
  const { ordersQuery, batchesQuery, customersQuery, plansQuery, enrichedItems, isLoading: deliveriesLoading } = useOrderDeliveryPlans();
  const shipmentsQuery = useAllShipments();
  const shipmentItemsQuery = useAllShipmentItems();
  const historyQuery = useBatchStageHistoryEntries();
  const orders = ordersQuery.data;
  const batches = batchesQuery.data;
  const shipments = shipmentsQuery.data;
  const shipmentItems = shipmentItemsQuery.data;
  const isLoading = deliveriesLoading || shipmentsQuery.isLoading || shipmentItemsQuery.isLoading || historyQuery.isLoading;

  // Invoices and debts join the list once the screen itself has its data.
  const financeQuery = useFinanceWorkspace(!isLoading);
  const documentsQuery = useQuery({
    queryKey: legalKeys.documentLinks(),
    queryFn: () => legalRepository.getDocumentLinks(toIsoDate(new Date(Date.now() - (DOCUMENT_LOOKBACK_DAYS + 7) * DAY_MS))),
    enabled: !isLoading,
  });

  const timing = useMemo(
    () => buildBatchTimingMap({ batches, history: historyQuery.data, plans: plansQuery.data, orders }),
    [batches, historyQuery.data, plansQuery.data, orders],
  );
  const readyOrders = useMemo(
    () => buildReadyOrdersSummary(orders, batches, buildShippedQtyByOrderId(shipments, shipmentItems)),
    [orders, batches, shipments, shipmentItems],
  );
  const deliveryAttention = useMemo(() => getAttentionItems(enrichedItems), [enrichedItems]);
  const tasks = useMemo(() => (isLoading ? EMPTY : buildTodayTasks({
    orders: orders ?? EMPTY,
    batches: batches ?? EMPTY,
    timing,
    readyOrders,
    deliveryItems: enrichedItems,
    deliveryAttention,
    shipments: shipments ?? EMPTY,
    shipmentItems: shipmentItems ?? EMPTY,
    customers: customersQuery.data ?? EMPTY,
    documents: documentsQuery.data,
    finance: financeQuery.data,
  })), [isLoading, orders, batches, timing, readyOrders, enrichedItems, deliveryAttention, shipments, shipmentItems, customersQuery.data, documentsQuery.data, financeQuery.data]);

  return { tasks, timing, readyOrders, deliveryAttention, isLoading };
}
