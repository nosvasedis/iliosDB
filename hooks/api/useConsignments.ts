import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { consignmentKeys, consignmentRepository, type BulkConsignmentGroupInput, type UpdatePendingConsignmentInput } from '../../features/consignments';
import { invalidateInventory, invalidateLegal, invalidateProductionBatches } from '../../lib/queryInvalidation';

const FIVE_MINUTES = 5 * 60 * 1000;

export function useConsignmentData(store = false, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: consignmentKeys.workspace(store),
    queryFn: () => consignmentRepository.getData(store),
    staleTime: FIVE_MINUTES,
    enabled: options.enabled ?? true,
  });
}

export function useConsignmentActions() {
  const queryClient = useQueryClient();
  const refresh = async (options?: { inventory?: boolean; production?: boolean; legal?: boolean }) => {
    await queryClient.invalidateQueries({ queryKey: consignmentKeys.all });
    if (options?.inventory) await invalidateInventory(queryClient);
    if (options?.production) await invalidateProductionBatches(queryClient);
    if (options?.legal) await invalidateLegal(queryClient);
  };
  return {
    checkConsignmentInventory: useMutation({
      mutationFn: consignmentRepository.getConsignmentInventoryReconciliation,
    }),
    createBulkConsignments: useMutation({
      mutationFn: (groups: BulkConsignmentGroupInput[]) => consignmentRepository.createBulkConsignments(groups),
      onSuccess: () => refresh({ production: true }),
    }),
    handoffConsignment: useMutation({
      mutationFn: consignmentRepository.handoffConsignment,
      onSuccess: () => refresh({ inventory: true }),
    }),
    overrideConsignmentPrice: useMutation({
      mutationFn: ({ lineId, unitPrice, reason }: { lineId: string; unitPrice: number; reason: string }) =>
        consignmentRepository.overrideConsignmentPrice(lineId, unitPrice, reason),
      onSuccess: () => refresh(),
    }),
    recordConsignmentSale: useMutation({
      mutationFn: consignmentRepository.recordConsignmentSale,
      onSuccess: () => refresh({ inventory: true }),
    }),
    recordConsignmentPayment: useMutation({
      mutationFn: consignmentRepository.recordConsignmentPayment,
      onSuccess: () => refresh(),
    }),
    receiveConsignmentReturn: useMutation({
      mutationFn: consignmentRepository.receiveConsignmentReturn,
      onSuccess: () => refresh({ inventory: true }),
    }),
    routeConsignmentReturn: useMutation({
      mutationFn: consignmentRepository.routeConsignmentReturn,
      onSuccess: () => refresh({ inventory: true, production: true }),
    }),
    createConsignmentLegalDraft: useMutation({
      mutationFn: consignmentRepository.createConsignmentLegalDraft,
      onSuccess: () => refresh({ legal: true }),
    }),
    reverseConsignmentSettlement: useMutation({
      mutationFn: ({ settlementId, reason }: { settlementId: string; reason: string }) => consignmentRepository.reverseConsignmentSettlement(settlementId, reason),
      onSuccess: () => refresh({ inventory: true }),
    }),
    reverseConsignmentReturn: useMutation({
      mutationFn: ({ returnId, reason }: { returnId: string; reason: string }) => consignmentRepository.reverseConsignmentReturn(returnId, reason),
      onSuccess: () => refresh({ inventory: true }),
    }),
    updatePendingConsignment: useMutation({
      mutationFn: (input: UpdatePendingConsignmentInput) => consignmentRepository.updatePendingConsignment(input),
      onSuccess: () => refresh({ production: true }),
    }),
    cancelConsignment: useMutation({
      mutationFn: ({ consignmentId, reason }: { consignmentId: string; reason: string }) => consignmentRepository.cancelConsignment(consignmentId, reason),
      onSuccess: () => refresh({ production: true }),
    }),
    setConsignmentOffer: useMutation({
      mutationFn: consignmentRepository.setConsignmentOffer,
      onSuccess: () => refresh(),
    }),
    deleteConsignment: useMutation({
      mutationFn: consignmentRepository.deleteConsignment,
      onSuccess: () => refresh({ inventory: true, production: true }),
    }),
  };
}
