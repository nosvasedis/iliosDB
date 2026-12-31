import { useCallback, useMemo, useState } from 'react';
import { useOrdersWithItems } from '../../hooks/api/useOrders';
import { useConsignmentActions, useConsignmentData } from '../../hooks/api/useConsignments';
import type { Consignment, ConsignmentLine, ConsignmentReturn, ConsignmentSettlement, Order } from '../../types';
import {
  buildConsignmentNotes,
  bundleConsignments,
  extractCreatedConsignmentIds,
  type BulkConsignmentGroupInput,
  type ConsignmentBundle,
  type SettlementStep,
} from '../../features/consignments';
import { useRecordEnvironment } from '../records/useRecordEnvironment';

export type { ConsignmentBundle };

export type ConsignmentOperation =
  | { kind: 'sale'; line: ConsignmentLine }
  | { kind: 'payment'; settlement: ConsignmentSettlement }
  | { kind: 'return'; line: ConsignmentLine }
  | { kind: 'route-return'; item: ConsignmentReturn }
  | { kind: 'price'; line: ConsignmentLine }
  | { kind: 'reverse-sale'; settlement: ConsignmentSettlement }
  | { kind: 'reverse-return'; item: ConsignmentReturn }
  | { kind: 'cancel-consignment'; entry: Consignment }
  | { kind: 'delete-consignment'; entry: Consignment }
  | { kind: 'offer'; entry: Consignment }
  | { kind: 'settle'; entry: Consignment };

/** Pieces the handoff booked straight into the consignment location (not in stock). */
function handoffDirectTotal(result: unknown): number {
  const value = (result as { direct_total?: unknown } | null)?.direct_total;
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}

const NO_ORDERS: Order[] = [];

export function useConsignmentController(options: { loadOrders?: boolean } = {}) {
  const environment = useRecordEnvironment();
  const { attempt, confirm, showToast, isStore } = environment;
  const actions = useConsignmentActions();
  const { data, isLoading, error } = useConsignmentData(isStore);
  const { data: orderData } = useOrdersWithItems({ enabled: !isStore && (options.loadOrders ?? false) });
  const orders = isStore ? NO_ORDERS : orderData ?? NO_ORDERS;

  const [operation, setOperation] = useState<ConsignmentOperation | null>(null);
  const safeAction = useCallback(async (action: () => Promise<unknown>, success: string): Promise<boolean> => {
    const done = await attempt(action, success);
    if (done) setOperation(null);
    return done;
  }, [attempt]);

  const consignmentBundles = useMemo<ConsignmentBundle[]>(() => bundleConsignments(data), [data]);
  const customerNotes = useMemo(() => buildConsignmentNotes(consignmentBundles, { showDue: !environment.isSeller }), [consignmentBundles, environment.isSeller]);

  const existingOrderLineIds = useMemo(
    () => new Set<string | null>((data?.consignmentLines || []).map((line) => line.order_line_id || null).filter(Boolean)),
    [data?.consignmentLines],
  );

  /** Δημιουργία + (προαιρετικά) άμεση παράδοση. Αν η παράδοση αποτύχει, η εγγραφή μένει «Προς παράδοση». */
  const createConsignments = useCallback(async (groups: BulkConsignmentGroupInput[], handoffNow: boolean): Promise<boolean> => {
    let created: unknown;
    try {
      created = await actions.createBulkConsignments.mutateAsync(groups);
    } catch (createError) {
      showToast(createError instanceof Error ? createError.message : 'Η δημιουργία δεν ολοκληρώθηκε.', 'error');
      return false;
    }
    const ids = extractCreatedConsignmentIds(created);
    if (!handoffNow || ids.length === 0) {
      showToast(ids.length > 1 ? `Δημιουργήθηκαν ${ids.length} Παρακαταθήκες — περιμένουν παράδοση.` : 'Η Παρακαταθήκη δημιουργήθηκε — περιμένει παράδοση.', 'success');
      return true;
    }
    const failures: string[] = [];
    let direct = 0;
    for (const id of ids) {
      try { direct += handoffDirectTotal(await actions.handoffConsignment.mutateAsync(id)); }
      catch (handoffError) { failures.push(handoffError instanceof Error ? handoffError.message : 'άγνωστο σφάλμα'); }
    }
    if (failures.length === 0) {
      const base = ids.length > 1 ? `${ids.length} Παρακαταθήκες δημιουργήθηκαν και παραδόθηκαν.` : 'Η Παρακαταθήκη δημιουργήθηκε και παραδόθηκε στον πελάτη.';
      showToast(direct > 0 ? `${base} ${direct} τεμ. καταγράφηκαν απευθείας (δεν υπήρχαν στην αποθήκη).` : base, 'success');
    } else {
      showToast(`Η Παρακαταθήκη δημιουργήθηκε, αλλά η παράδοση δεν έγινε: ${failures[0]} Θα τη βρείτε στη στήλη «Προς παράδοση».`, 'error');
    }
    return true;
  }, [actions.createBulkConsignments, actions.handoffConsignment, showToast]);

  const handoffConsignment = useCallback(async (entry: Consignment) => {
    const accepted = await confirm({
      title: `Παράδοση ${entry.code}`,
      message: 'Όσα τεμάχια υπάρχουν φεύγουν από την αποθήκη· όσα λείπουν καταγράφονται απευθείας στον πελάτη. Συνέχεια;',
      confirmText: 'Παράδοση',
    });
    if (!accepted) return;
    try {
      const direct = handoffDirectTotal(await actions.handoffConsignment.mutateAsync(entry.id));
      showToast(
        direct > 0
          ? `Η Παρακαταθήκη παραδόθηκε. ${direct} τεμ. καταγράφηκαν απευθείας (δεν υπήρχαν στην αποθήκη).`
          : 'Η Παρακαταθήκη παραδόθηκε στον πελάτη.',
        'success',
      );
      setOperation(null);
    } catch (handoffError) {
      showToast(handoffError instanceof Error ? handoffError.message : 'Η παράδοση δεν ολοκληρώθηκε.', 'error');
    }
  }, [actions.handoffConsignment, confirm, showToast]);

  const runSettlementSteps = useCallback(async (steps: SettlementStep[], note: string): Promise<boolean> => {
    let done = 0;
    try {
      for (const step of steps) {
        if (step.kind === 'sale') await actions.recordConsignmentSale.mutateAsync({ lineId: step.lineId, quantity: step.quantity, unitPrice: step.unitPrice, reason: null });
        else await actions.receiveConsignmentReturn.mutateAsync({ lineId: step.lineId, quantity: step.quantity, notes: note || undefined });
        done += 1;
      }
      showToast('Ο απολογισμός καταχωρίστηκε.', 'success');
      setOperation(null);
      return true;
    } catch (stepError) {
      const message = stepError instanceof Error ? stepError.message : 'Η ενέργεια δεν ολοκληρώθηκε.';
      showToast(done > 0 ? `Καταχωρίστηκαν ${done} από ${steps.length} κινήσεις. ${message}` : message, 'error');
      return false;
    }
  }, [actions.receiveConsignmentReturn, actions.recordConsignmentSale, showToast]);

  const createConsignmentLegalDraft = useCallback(
    (settlementId: string) => safeAction(() => actions.createConsignmentLegalDraft.mutateAsync(settlementId), 'Δημιουργήθηκε πρόχειρο παραστατικό.'),
    [actions.createConsignmentLegalDraft, safeAction],
  );

  const checkConsignmentInventory = useCallback(() => safeAction(async () => {
    const mismatches = await actions.checkConsignmentInventory.mutateAsync();
    if (mismatches.length > 0) {
      const first = mismatches[0];
      throw new Error(`Βρέθηκαν ${mismatches.length} διαφορές αποθήκης. Πρώτη: ${first.product_sku}${first.variant_suffix}, αναμενόμενα ${first.expected_quantity}, πραγματικά ${first.actual_quantity}.`);
    }
  }, 'Η αποθήκη Παρακαταθηκών συμφωνεί πλήρως.'), [actions.checkConsignmentInventory, safeAction]);

  return {
    ...environment,
    data, isLoading, error, orders, actions, safeAction, operation, setOperation, customerNotes,
    consignmentBundles, existingOrderLineIds,
    createConsignments, handoffConsignment, runSettlementSteps, createConsignmentLegalDraft, checkConsignmentInventory,
  };
}

export type ConsignmentController = ReturnType<typeof useConsignmentController>;
