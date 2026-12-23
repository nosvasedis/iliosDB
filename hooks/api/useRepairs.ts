import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repairKeys, repairRepository, type RepairIntakeInput } from '../../features/repairs';
import { invalidateInventory, invalidateLegal, invalidateProductionBatches } from '../../lib/queryInvalidation';

const FIVE_MINUTES = 5 * 60 * 1000;

export function useRepairData(store = false, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: repairKeys.workspace(store),
    queryFn: () => repairRepository.getData(store),
    staleTime: FIVE_MINUTES,
    enabled: options.enabled ?? true,
  });
}

export function useRepairActions() {
  const queryClient = useQueryClient();
  const refresh = async (options?: { inventory?: boolean; production?: boolean; legal?: boolean }) => {
    await queryClient.invalidateQueries({ queryKey: repairKeys.all });
    if (options?.inventory) await invalidateInventory(queryClient);
    if (options?.production) await invalidateProductionBatches(queryClient);
    if (options?.legal) await invalidateLegal(queryClient);
  };
  return {
    createRepairIntake: useMutation({
      mutationFn: (input: RepairIntakeInput) => repairRepository.createRepairIntake(input),
      onSuccess: () => refresh({ production: true }),
    }),
    completeRepairQualityCheck: useMutation({
      mutationFn: repairRepository.completeRepairQualityCheck,
      onSuccess: () => refresh({ production: true }),
    }),
    markRepairDelivered: useMutation({
      mutationFn: repairRepository.markRepairDelivered,
      onSuccess: () => refresh(),
    }),
    setRepairExceptionState: useMutation({
      mutationFn: ({ repairItemId, status, reason }: { repairItemId: string; status: 'on_hold' | 'irreparable' | 'cancelled' | 'in_production'; reason: string }) =>
        repairRepository.setRepairExceptionState(repairItemId, status, reason),
      onSuccess: () => refresh({ production: true }),
    }),
    archiveRepairItem: useMutation({
      mutationFn: ({ repairItemId, archive, reason }: { repairItemId: string; archive: boolean; reason?: string }) =>
        repairRepository.archiveRepairItem(repairItemId, archive, reason),
      onSuccess: () => refresh({ production: true }),
    }),
    deleteRepairItem: useMutation({
      mutationFn: ({ repairItemId, reason }: { repairItemId: string; reason: string }) =>
        repairRepository.deleteRepairItem(repairItemId, reason),
      onSuccess: () => refresh({ production: true }),
    }),
    completeRepairProduction: useMutation({
      mutationFn: (repairItemId: string) => repairRepository.completeRepairProduction(repairItemId),
      onSuccess: () => refresh({ production: true }),
    }),
    removeRepairFromProduction: useMutation({
      mutationFn: ({ repairItemId, reason }: { repairItemId: string; reason: string }) =>
        repairRepository.removeRepairFromProduction(repairItemId, reason),
      onSuccess: () => refresh({ production: true }),
    }),
    returnRepairToProduction: useMutation({
      mutationFn: (repairItemId: string) => repairRepository.returnRepairToProduction(repairItemId),
      onSuccess: () => refresh({ production: true }),
    }),
    recordRepairCost: useMutation({
      mutationFn: repairRepository.recordRepairCost,
      onSuccess: () => refresh({ inventory: true }),
    }),
    setRepairCharge: useMutation({
      mutationFn: repairRepository.setRepairCharge,
      onSuccess: () => refresh(),
    }),
    createRepairLegalDraft: useMutation({
      mutationFn: repairRepository.createRepairLegalDraft,
      onSuccess: () => refresh({ legal: true }),
    }),
    uploadRepairAttachment: useMutation({
      mutationFn: ({ repairItemId, file, attachmentType }: { repairItemId: string; file: File; attachmentType?: 'intake' | 'quality' | 'other' }) =>
        repairRepository.uploadRepairAttachment(repairItemId, file, attachmentType),
      onSuccess: () => refresh(),
    }),
  };
}
