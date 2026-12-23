import Spinner from '../ui/Spinner';
import OrderCustomerName from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Order, OrderShipment, OrderShipmentItem } from '../../types';
import { formatOrderId } from '../../utils/orderUtils';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, INPUT, OVERLAY } from '../ui/kit';

export const buildShipmentUndoConfirmationToken = (shipmentNumber: number) => `ΑΝΑΙΡΕΣΗ #${formatNumber(shipmentNumber)}`;

export function getShipmentUndoItemCount(items: OrderShipmentItem[] | undefined | null): number {
  return (items || []).reduce((sum, item) => sum + item.quantity, 0);
}

export function getLatestShipmentNumber(shipments: Pick<OrderShipment, 'shipment_number'>[] | undefined | null): number | null {
  if (!shipments || shipments.length === 0) return null;
  return shipments.reduce((max, shipment) => Math.max(max, shipment.shipment_number), shipments[0].shipment_number);
}

interface Props {
  order: Order;
  shipment: OrderShipment;
  shipmentItems?: OrderShipmentItem[];
  isSubmitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export default function ShipmentUndoConfirmationModal({
  order,
  shipment,
  shipmentItems,
  isSubmitting = false,
  onCancel,
  onConfirm,
}: Props) {
  const [confirmationText, setConfirmationText] = useState('');
  const requiredToken = buildShipmentUndoConfirmationToken(shipment.shipment_number);
  const itemCount = useMemo(() => getShipmentUndoItemCount(shipmentItems), [shipmentItems]);
  const canConfirm = confirmationText.trim() === requiredToken && !isSubmitting;
  const shippedAt = new Date(shipment.shipped_at).toLocaleString('el-GR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // Όσο γίνεται η αναίρεση, το Escape δεν κλείνει ούτε το παράθυρο από κάτω.
  useEscapeToClose(() => { if (!isSubmitting) onCancel(); });

  useEffect(() => {
    setConfirmationText('');
  }, [shipment.id]);

  const facts = [
    { label: 'Παραγγελία', value: `#${formatOrderId(order.id)}`, note: <OrderCustomerName order={order} /> },
    { label: 'Αποστολή', value: `#${formatNumber(shipment.shipment_number)}`, note: shippedAt },
    { label: 'Τεμάχια που επιστρέφουν', value: `${formatNumber(itemCount)} τεμ.`, note: 'στο στάδιο «Έτοιμα»' },
    { label: 'Την καταχώρισε', value: shipment.shipped_by || 'Άγνωστος χρήστης', note: 'Η αναίρεση καταγράφεται στο ιστορικό ενεργειών' },
  ];

  return (
    <div className={`fixed inset-0 z-260 flex items-center justify-center p-4 print:hidden ${OVERLAY}`}>
      <div role="dialog" aria-modal="true" aria-labelledby="shipment-undo-title" className={`${DIALOG} w-full max-w-xl`}>
        <DialogHeader
          titleId="shipment-undo-title"
          title={`Αναίρεση αποστολής #${formatNumber(shipment.shipment_number)}`}
          description="Μόνο όταν βρέθηκε λάθος στην παραγγελία."
          onClose={onCancel}
          closeDisabled={isSubmitting}
        />

        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
            <AlertTriangle className="mt-0.5 shrink-0 text-red-700" size={20} aria-hidden />
            <div className="space-y-1.5 text-sm leading-relaxed text-red-900">
              <p className="font-semibold">Η αποστολή θα διαγραφεί από το ιστορικό και τα τεμάχια θα επιστρέψουν στην παραγωγή ως «Έτοιμα».</p>
              <p>Τα σχετικά πλάνα παράδοσης και οι υπενθυμίσεις μπορεί να ξανανοίξουν ή να ακυρωθούν αυτόματα.</p>
              <p>Αν υπάρχουν παλαιότερες αποστολές, θα μπορούν να αναιρεθούν μόνο μετά από αυτήν, μία-μία προς τα πίσω.</p>
            </div>
          </div>

          <dl className="grid grid-cols-1 gap-x-6 gap-y-4 sm:grid-cols-2">
            {facts.map((fact) => (
              <div key={fact.label} className="min-w-0">
                <dt className="text-xs text-slate-500">{fact.label}</dt>
                <dd className="wrap-break-word text-base font-semibold tabular-nums text-slate-900">{fact.value}</dd>
                <dd className="wrap-break-word text-xs text-slate-600">{fact.note}</dd>
              </div>
            ))}
          </dl>

          <label className="block">
            <span className="mb-1.5 block text-sm text-slate-800">
              Για επιβεβαίωση πληκτρολογήστε <strong className="whitespace-nowrap font-semibold text-red-700">{requiredToken}</strong>
            </span>
            <input
              value={confirmationText}
              onChange={(event) => setConfirmationText(event.target.value)}
              disabled={isSubmitting}
              className={`${INPUT} h-11 max-sm:text-base`}
              placeholder={requiredToken}
              autoFocus
            />
          </label>
        </div>

        <DialogFooter className="max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1">
          <Button onClick={onCancel} disabled={isSubmitting}>Ακύρωση</Button>
          <Button variant="danger" onClick={onConfirm} disabled={!canConfirm}>
            {isSubmitting ? <Spinner size={16} aria-hidden /> : <RotateCcw size={16} aria-hidden />}
            Οριστική αναίρεση
          </Button>
        </DialogFooter>
      </div>
    </div>
  );
}
