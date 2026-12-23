import React from 'react';
import { EnrichedDeliveryItem, OrderDeliveryReminder, OrderShipment } from '../../../types';
import { useEscapeToClose } from '../../../hooks/useEscapeToClose';
import { OVERLAY, SHEET } from '../../ui/kit';
import DeliveryDetailPanel from '../DeliveryDetailPanel';

interface Props {
  item?: EnrichedDeliveryItem | null;
  onClose: () => void;
  onEditPlan: (item: EnrichedDeliveryItem) => void;
  onOpenOrder: (item: EnrichedDeliveryItem) => void;
  onMarkDelivered: (item: EnrichedDeliveryItem) => void;
  onDeletePlan: (item: EnrichedDeliveryItem) => void;
  onCompleteReminder: (reminder: OrderDeliveryReminder) => void;
  onSnoozeReminder: (reminder: OrderDeliveryReminder) => void;
  onShipReady?: (item: EnrichedDeliveryItem) => void;
  onRevertShipment?: (shipment: OrderShipment, item: EnrichedDeliveryItem) => void;
  loadingReminders: Set<string>;
}

export default function MobileDeliveryDetailSheet(props: Props) {
  useEscapeToClose(props.onClose, !props.item);
  if (!props.item) return null;

  return (
    <div className={`fixed inset-0 z-165 flex items-end ${OVERLAY}`} role="dialog" aria-modal="true" aria-label="Λεπτομέρειες παράδοσης" onMouseDown={(event) => { if (event.target === event.currentTarget) props.onClose(); }}>
      <div className={`${SHEET} w-full`}>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
        <DeliveryDetailPanel
          item={props.item}
          onClose={props.onClose}
          onEditPlan={props.onEditPlan}
          onOpenOrder={props.onOpenOrder}
          onMarkDelivered={props.onMarkDelivered}
          onDeletePlan={props.onDeletePlan}
          onCompleteReminder={props.onCompleteReminder}
          onSnoozeReminder={props.onSnoozeReminder}
          onShipReady={props.onShipReady}
          onRevertShipment={props.onRevertShipment}
          loadingReminders={props.loadingReminders}
        />
        </div>
      </div>
    </div>
  );
}
