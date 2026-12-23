import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import React, { useCallback, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PackageCheck } from 'lucide-react';
import type { SupplierOrder } from '../../types';
import { SYSTEM_IDS } from '../../lib/supabase';
import { useWarehouses } from '../../hooks/api/useWarehouses';
import { formatInventoryQuantity } from '../../features/inventory';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { useUI } from '../UIProvider';
import { Button, DialogFooter, DialogHeader, Field, INPUT, OVERLAY } from '../ui/kit';
import { api } from '../../lib/supabase';
import { financeKeys } from '../../features/finance/keys';
import { financeRepository } from '../../features/finance/repository';
import PurchaseBookingSection, { type PurchaseBookingPayload } from '../finance/PurchaseBookingSection';

interface Props {
  order: SupplierOrder;
  onClose: () => void;
  onConfirm: (warehouseId: string) => Promise<void>;
}

export default function SupplierReceiptModal({ order, onClose, onConfirm }: Props) {
  const warehousesQuery = useWarehouses();
  const [warehouseId, setWarehouseId] = useState(order.receipt_warehouse_id || SYSTEM_IDS.CENTRAL);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [booking, setBooking] = useState<PurchaseBookingPayload | null>(null);
  const queryClient = useQueryClient();
  const { showToast } = useUI();
  const handleBookingChange = useCallback((payload: PurchaseBookingPayload | null) => setBooking(payload), []);
    useRestartDraft('Παραλαβή προμηθευτή', { warehouseId }, { busy: isSubmitting });

  useEscapeToClose(onClose, isSubmitting);
  const totalQuantity = useMemo(
    () => (order.items || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0),
    [order.items],
  );

  const submit = async () => {
    if (!warehouseId) {
      setError('Επιλέξτε την αποθήκη παραλαβής. Δεν πραγματοποιήθηκε καμία μεταβολή.');
      return;
    }
    setIsSubmitting(true);
    setError(null);
    // The parent closes this modal once stock is received, so capture the booking first.
    const pendingBooking = booking;
    try {
      await onConfirm(warehouseId);
    } catch (cause) {
      setError(cause instanceof Error
        ? cause.message
        : 'Η παραλαβή αποθέματος δεν ολοκληρώθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή. Δοκιμάστε ξανά.');
      setIsSubmitting(false);
      return;
    }
    setIsSubmitting(false);
    if (pendingBooking) await bookPurchase(pendingBooking);
  };

  /** Separate, retry-safe step after the stock receipt (one expense per order and category). */
  const bookPurchase = async (payload: PurchaseBookingPayload) => {
    try {
      await financeRepository.insertExpensesIgnoringDuplicates(payload.expenses);
      if (payload.materialCosts.length) {
        const materials = await api.getMaterials();
        for (const { id, cost } of payload.materialCosts) {
          const material = materials.find((row) => row.id === id);
          if (material) await api.saveMaterial({ ...material, cost_per_unit: cost });
        }
        await queryClient.invalidateQueries({ queryKey: ['materials'] });
      }
      await queryClient.invalidateQueries({ queryKey: financeKeys.all });
      showToast('Το έξοδο της παραλαβής καταχωρίστηκε στον Οικονομικό Έλεγχο.', 'success');
    } catch (cause) {
      showToast(`Η παραλαβή ολοκληρώθηκε, αλλά το έξοδο δεν καταχωρίστηκε: ${cause instanceof Error ? cause.message : ''}`, 'error');
    }
  };

  return (
    <div className={`fixed inset-0 z-350 flex items-end justify-center sm:items-center sm:p-4 ${OVERLAY}`} role="presentation">
      <div className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in fade-in duration-200 sm:max-w-2xl sm:rounded-3xl" role="dialog" aria-modal="true" aria-labelledby="supplier-receipt-title">
        <DialogHeader
          titleId="supplier-receipt-title"
          icon={PackageCheck}
          title="Παραλαβή Αποθέματος"
          description={<>Εντολή προμηθευτή <span className="font-mono">#{order.id.slice(0, 8)}</span></>}
          onClose={onClose}
          closeDisabled={isSubmitting}
        />

        <div className="space-y-5 overflow-y-auto p-5 custom-scrollbar">
          <div>
            <p className="flex items-baseline justify-between gap-3 text-sm font-medium text-slate-700">Ποσότητα παραλαβής <span className="text-2xl font-semibold tabular-nums text-slate-900">{formatInventoryQuantity(totalQuantity)}</span></p>
            <p className="mt-1 text-sm leading-relaxed text-slate-600">Οι ποσότητες που συνδέονται με συγκεκριμένη ζήτηση πελατών θα διατεθούν πρώτα εκεί. Μόνο το πλεόνασμα θα γίνει ελεύθερο διαθέσιμο απόθεμα.</p>
          </div>

          <Field label="Αποθήκη Παραλαβής">
            <select autoFocus value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)} disabled={isSubmitting || warehousesQuery.isLoading} className={`${INPUT} font-semibold max-sm:h-12 max-sm:text-base`} aria-label="Αποθήκη παραλαβής">
              {(warehousesQuery.data || []).map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
          </Field>

          {warehousesQuery.isError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">Οι αποθήκες δεν φορτώθηκαν. Κλείστε το παράθυρο και δοκιμάστε ξανά.</p>}
          <PurchaseBookingSection order={order} onChange={handleBookingChange} />

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>}
        </div>

        <DialogFooter>
          <Button onClick={onClose} disabled={isSubmitting} className="max-sm:h-12 max-sm:flex-1">Ακύρωση</Button>
          <Button variant="primary" onClick={submit} disabled={isSubmitting || warehousesQuery.isLoading || warehousesQuery.isError} className="max-sm:h-12 max-sm:flex-1">
            {isSubmitting ? <Spinner size={16} aria-hidden="true" /> : <PackageCheck size={16} aria-hidden="true" />}
            Ολοκλήρωση Παραλαβής
          </Button>
        </DialogFooter>
      </div>
    </div>
  );
}
