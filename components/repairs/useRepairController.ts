import { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateProductionBatches, invalidateRepairs } from '../../lib/queryInvalidation';
import { useConsignmentData } from '../../hooks/api/useConsignments';
import { useOrdersWithItems } from '../../hooks/api/useOrders';
import { useProductionBatches } from '../../hooks/api/useProductionBatches';
import { useRepairActions, useRepairData } from '../../hooks/api/useRepairs';
import { productionRepository } from '../../features/production';
import { consignmentSales } from '../../features/consignments';
import { REPAIR_READY_CONFIRM, buildRepairNotes, findLiveRepairBatch, type RepairIntakeInput } from '../../features/repairs';
import type { Order, ProductionBatch, RepairCharge, RepairItem } from '../../types';
import { ProductionStage } from '../../types';
import { useRecordEnvironment } from '../records/useRecordEnvironment';

export type RepairExceptionStatus = 'on_hold' | 'irreparable' | 'cancelled' | 'in_production';

export type RepairOperation =
  | { kind: 'quality'; item: RepairItem; passed: boolean }
  | { kind: 'cost'; item: RepairItem }
  | { kind: 'charge'; item: RepairItem }
  | { kind: 'deliver'; item: RepairItem }
  | { kind: 'exception'; item: RepairItem; status: RepairExceptionStatus };

const NO_ORDERS: Order[] = [];

/** `loadPurchases`: τι έχει αγοράσει ο πελάτης, μόνο όσο είναι ανοιχτή η παραλαβή. */
export function useRepairController(options: { loadPurchases?: boolean } = {}) {
  const environment = useRecordEnvironment();
  const { attempt, confirm, showToast, isStore, isSeller, profile } = environment;
  const queryClient = useQueryClient();
  const actions = useRepairActions();
  const loadPurchases = options.loadPurchases ?? false;
  const { data, isLoading, error } = useRepairData(isStore);
  const { data: productionBatches = [] } = useProductionBatches();
  const { data: orderData } = useOrdersWithItems({ enabled: !isStore && loadPurchases });
  const { data: consignmentData } = useConsignmentData(isStore, { enabled: loadPurchases });
  const orders = isStore ? NO_ORDERS : orderData ?? NO_ORDERS;
  const consignmentSaleOptions = useMemo(() => consignmentSales(consignmentData), [consignmentData]);
  const [movingRepairId, setMovingRepairId] = useState<string | null>(null);

  const [operation, setOperation] = useState<RepairOperation | null>(null);
  const safeAction = useCallback(async (action: () => Promise<unknown>, success: string): Promise<boolean> => {
    const done = await attempt(action, success);
    if (done) setOperation(null);
    return done;
  }, [attempt]);

  const chargeByRepairId = useMemo(() => new Map<string, RepairCharge>((data?.repairCharges || []).map((charge) => [charge.repair_item_id, charge])), [data?.repairCharges]);
  const liveRepairBatch = useCallback((item: RepairItem): ProductionBatch | undefined => findLiveRepairBatch(
    item.id,
    (data?.repairCycles || []).filter((cycle) => cycle.repair_item_id === item.id),
    productionBatches,
  ), [data?.repairCycles, productionBatches]);

  const customerNotes = useMemo(() => buildRepairNotes(data?.repairItems || [], chargeByRepairId, { showDue: !isSeller }), [chargeByRepairId, data?.repairItems, isSeller]);

  const createRepairIntake = useCallback(
    (input: RepairIntakeInput) => safeAction(() => actions.createRepairIntake.mutateAsync(input), input.items.length > 1 ? `Παραλήφθηκαν ${input.items.length} τεμάχια και μπήκαν στην Παραγωγή.` : 'Η επισκευή παραλήφθηκε και μπήκε στην Παραγωγή.'),
    [actions.createRepairIntake, safeAction],
  );

  const completeRepairReady = useCallback(async (item: RepairItem) => {
    const yes = await confirm({ title: REPAIR_READY_CONFIRM.title, message: REPAIR_READY_CONFIRM.message(item.code), confirmText: REPAIR_READY_CONFIRM.confirmText });
    if (!yes) return false;
    return safeAction(() => actions.completeRepairProduction.mutateAsync(item.id), 'Η επισκευή βγήκε από την Παραγωγή και περιμένει έλεγχο.');
  }, [actions.completeRepairProduction, confirm, safeAction]);

  const moveRepairToStage = useCallback(async (item: RepairItem, stage: ProductionStage, moveOptions?: { pendingDispatch?: boolean }) => {
    const batch = liveRepairBatch(item);
    if (!batch) { showToast('Η επισκευή δεν έχει ενεργή παρτίδα Παραγωγής.', 'error'); return; }
    if (stage === ProductionStage.Ready) { await completeRepairReady(item); return; }
    setMovingRepairId(item.id);
    try {
      if (batch.current_stage === ProductionStage.Polishing && stage === ProductionStage.Polishing) {
        if (moveOptions?.pendingDispatch === false) await productionRepository.markBatchesDispatched([batch.id], profile?.full_name);
        else await productionRepository.markBatchesPendingDispatch([batch.id], profile?.full_name);
      } else {
        await productionRepository.updateBatchStage(batch.id, stage, profile?.full_name, moveOptions?.pendingDispatch);
      }
      await Promise.all([invalidateRepairs(queryClient), invalidateProductionBatches(queryClient)]);
      showToast('Η παρτίδα μετακινήθηκε.', 'success');
    } catch (moveError) {
      showToast(moveError instanceof Error ? moveError.message : 'Η μετακίνηση δεν ολοκληρώθηκε.', 'error');
    } finally {
      setMovingRepairId(null);
    }
  }, [completeRepairReady, liveRepairBatch, profile?.full_name, queryClient, showToast]);

  const toggleRepairHold = useCallback((item: RepairItem) => {
    const batch = liveRepairBatch(item);
    const held = !!batch?.on_hold || item.status === 'on_hold';
    if (held) {
      void safeAction(() => actions.setRepairExceptionState.mutateAsync({ repairItemId: item.id, status: 'in_production', reason: 'Συνέχεια παραγωγής' }), 'Η επισκευή συνεχίζει στην Παραγωγή.');
      return;
    }
    setOperation({ kind: 'exception', item, status: 'on_hold' });
  }, [actions.setRepairExceptionState, liveRepairBatch, safeAction]);

  const removeRepairFromProduction = useCallback(async (item: RepairItem) => {
    const yes = await confirm({ title: 'Αφαίρεση από Παραγωγή', message: `Η επισκευή ${item.code} θα βγει από την Παραγωγή και θα επιστρέψει σε «Παραλήφθηκε».`, confirmText: 'Αφαίρεση' });
    if (yes) await safeAction(() => actions.removeRepairFromProduction.mutateAsync({ repairItemId: item.id, reason: 'Αφαίρεση από Παραγωγή' }), 'Η επισκευή αφαιρέθηκε από την Παραγωγή.');
  }, [actions.removeRepairFromProduction, confirm, safeAction]);

  const returnRepairToProduction = useCallback(
    (item: RepairItem) => safeAction(() => actions.returnRepairToProduction.mutateAsync(item.id), 'Η επισκευή μπήκε στην Παραγωγή.'),
    [actions.returnRepairToProduction, safeAction],
  );

  const deleteRepair = useCallback(async (item: RepairItem) => {
    const yes = await confirm({ title: 'Διαγραφή επισκευής', message: `Η επισκευή ${item.code} θα διαγραφεί οριστικά.`, isDestructive: true, confirmText: 'Διαγραφή' });
    if (!yes) return false;
    return safeAction(() => actions.deleteRepairItem.mutateAsync({ repairItemId: item.id, reason: 'Διαγραφή από χρήστη' }), 'Η επισκευή διαγράφηκε.');
  }, [actions.deleteRepairItem, confirm, safeAction]);

  const archiveRepair = useCallback(async (item: RepairItem) => {
    const archive = item.is_archived !== true;
    const yes = await confirm({
      title: archive ? 'Αρχειοθέτηση επισκευής' : 'Ανάκτηση από αρχείο',
      message: archive ? `Η επισκευή ${item.code} θα κρυφτεί από τον πίνακα.` : `Η επισκευή ${item.code} θα επανέλθει στον πίνακα.`,
      confirmText: archive ? 'Αρχειοθέτηση' : 'Ανάκτηση',
    });
    if (yes) await safeAction(() => actions.archiveRepairItem.mutateAsync({ repairItemId: item.id, archive }), archive ? 'Η επισκευή αρχειοθετήθηκε.' : 'Η επισκευή ανακτήθηκε.');
  }, [actions.archiveRepairItem, confirm, safeAction]);

  const deliverRepair = useCallback(
    (item: RepairItem) => safeAction(() => actions.markRepairDelivered.mutateAsync(item.id), 'Η επισκευή παραδόθηκε στον πελάτη.'),
    [actions.markRepairDelivered, safeAction],
  );

  const createRepairLegalDraft = useCallback(
    (item: RepairItem) => safeAction(() => actions.createRepairLegalDraft.mutateAsync(item.id), 'Δημιουργήθηκε πρόχειρο παραστατικό υπηρεσίας.'),
    [actions.createRepairLegalDraft, safeAction],
  );

  const uploadRepairPhoto = useCallback(
    (item: RepairItem, file: File, attachmentType: 'intake' | 'quality' | 'other') => safeAction(
      () => actions.uploadRepairAttachment.mutateAsync({ repairItemId: item.id, file, attachmentType }),
      'Η φωτογραφία αποθηκεύτηκε.',
    ),
    [actions.uploadRepairAttachment, safeAction],
  );

  return {
    ...environment,
    data, isLoading, error, productionBatches, orders, consignmentSaleOptions, actions, safeAction, operation, setOperation, customerNotes,
    chargeByRepairId, liveRepairBatch, movingRepairId,
    createRepairIntake, completeRepairReady, moveRepairToStage, toggleRepairHold, removeRepairFromProduction,
    returnRepairToProduction, deleteRepair, archiveRepair, deliverRepair, createRepairLegalDraft, uploadRepairPhoto,
  };
}

export type RepairController = ReturnType<typeof useRepairController>;
