import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { seedFromQuery } from '../../lib/seedQuery';
import { productionKeys, productionRepository } from '../../features/production';
import { deliveriesRepository, deliveryKeys } from '../../features/deliveries';
import { orderKeys, ordersRepository } from '../../features/orders';
import { inspectionQueryKey } from '../../features/inspection/queryScope';
import { BatchStageHistoryEntry, ProductionBatch } from '../../types';
import { buildBatchStageHistoryLookup, buildProductionTimingContext } from '../../utils/productionTiming';

const THIRTY_MINUTES_MS = 1000 * 60 * 30;

export const useProductionBatches = () => {
  return useQuery<ProductionBatch[]>({
    queryKey: productionKeys.batches(),
    queryFn: productionRepository.getProductionBatches,
    staleTime: THIRTY_MINUTES_MS,
  });
};

export const useProductionBoardBatches = () => {
  const queryClient = useQueryClient();
  return useQuery<ProductionBatch[]>({
    queryKey: productionKeys.boardBatches(),
    queryFn: productionRepository.getProductionBoardBatches,
    staleTime: THIRTY_MINUTES_MS,
    ...seedFromQuery<ProductionBatch[]>(queryClient, productionKeys.batches()),
  });
};

export const useBatchStageHistoryEntries = () => {
  return useQuery<BatchStageHistoryEntry[]>({
    queryKey: productionKeys.batchHistoryEntries(),
    queryFn: productionRepository.getBatchStageHistoryEntries,
    staleTime: THIRTY_MINUTES_MS,
  });
};

export const useProductionBoardBatchStageHistoryEntries = () => {
  const queryClient = useQueryClient();
  return useQuery<BatchStageHistoryEntry[]>({
    queryKey: productionKeys.boardBatchHistoryEntries(),
    queryFn: productionRepository.getProductionBoardBatchStageHistoryEntries,
    staleTime: THIRTY_MINUTES_MS,
    ...seedFromQuery<BatchStageHistoryEntry[]>(queryClient, productionKeys.batchHistoryEntries()),
  });
};

type Loaded<T> = { data: T | undefined; dataUpdatedAt: number };
const fresher = <T,>(a: Loaded<T>, b: Loaded<T>): T | undefined =>
  (a.data && (!b.data || a.dataUpdatedAt >= b.dataUpdatedAt) ? a.data : b.data);

/**
 * The workload and promised dates every batch is judged against. It only listens to data the open page
 * has already loaded, so asking for it never costs a request.
 */
export const useProductionTimingContext = () => {
  const listenOnly = { enabled: false, staleTime: THIRTY_MINUTES_MS } as const;
  const boardBatches = useQuery({ queryKey: productionKeys.boardBatches(), queryFn: productionRepository.getProductionBoardBatches, ...listenOnly });
  const allBatches = useQuery({ queryKey: productionKeys.batches(), queryFn: productionRepository.getProductionBatches, ...listenOnly });
  const boardHistory = useQuery({ queryKey: productionKeys.boardBatchHistoryEntries(), queryFn: productionRepository.getProductionBoardBatchStageHistoryEntries, ...listenOnly });
  const allHistory = useQuery({ queryKey: productionKeys.batchHistoryEntries(), queryFn: productionRepository.getBatchStageHistoryEntries, ...listenOnly });
  const boardOrders = useQuery({ queryKey: orderKeys.productionBoard(), queryFn: ordersRepository.getProductionBoardOrders, ...listenOnly });
  const allOrders = useQuery({ queryKey: inspectionQueryKey(orderKeys.all), queryFn: ordersRepository.getOrders, ...listenOnly });
  const { data: plans } = useQuery({ queryKey: deliveryKeys.plans(), queryFn: deliveriesRepository.getOrderDeliveryPlans, ...listenOnly });
  const batches = fresher(boardBatches, allBatches);
  const history = fresher(boardHistory, allHistory);
  const orders = fresher(boardOrders, allOrders);
  return useMemo(
    () => buildProductionTimingContext({ batches, historyLookup: buildBatchStageHistoryLookup(history), plans, orders }),
    [batches, history, plans, orders],
  );
};
