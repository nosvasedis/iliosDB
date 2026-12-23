import OrderCustomerName from './orders/OrderCustomerName';
import { formatNumber } from '../utils/numberFormat';
import React, { useMemo, useState } from 'react';
import { Check, CheckSquare, Printer, Truck } from 'lucide-react';
import { OrderWindow } from './orders/OrderWindow';
import EmptyState from './ui/EmptyState';
import { Button } from './ui/kit';
import type { Order, OrderShipment, OrderShipmentItem } from '../types';
import { formatOrderId } from '../utils/orderUtils';

type Props = {
  order: Order;
  shipments: OrderShipment[];
  shipmentItems: OrderShipmentItem[];
  onClose: () => void;
  onSelect: (payload: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }) => void;
  onSelectMultiple?: (payloads: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }>) => void;
};

function formatDateTime(dateString: string) {
  const d = new Date(dateString);
  return d.toLocaleDateString('el-GR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function ShipmentSelectorModal({ order, shipments, shipmentItems, onClose, onSelect, onSelectMultiple }: Props) {
  const sorted = useMemo(() => {
    return [...(shipments || [])].sort((a, b) => {
      const timeDiff = new Date(b.shipped_at).getTime() - new Date(a.shipped_at).getTime();
      if (timeDiff !== 0) return timeDiff;
      return (b.shipment_number || 0) - (a.shipment_number || 0);
    });
  }, [shipments]);

  const itemsByShipmentId = useMemo(() => {
    const map = new Map<string, OrderShipmentItem[]>();
    for (const row of shipmentItems || []) {
      const list = map.get(row.shipment_id);
      if (list) list.push(row);
      else map.set(row.shipment_id, [row]);
    }
    return map;
  }, [shipmentItems]);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const hasMulti = typeof onSelectMultiple === 'function';

  const toggleSelected = (shipmentId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(shipmentId)) next.delete(shipmentId);
      else next.add(shipmentId);
      return next;
    });
  };

  const selectAll = () => setSelectedIds(new Set(sorted.map((s) => s.id)));
  const clearAll = () => setSelectedIds(new Set());

  const selectedPayloads = useMemo(() => {
    const ids = selectedIds;
    return sorted
      .filter((s) => ids.has(s.id))
      .map((s) => ({
        order,
        shipment: s,
        shipmentItems: itemsByShipmentId.get(s.id) || [],
      }));
  }, [selectedIds, sorted, order, itemsByShipmentId]);

  const selectedQty = useMemo(
    () => selectedPayloads.reduce((sum, p) => sum + p.shipmentItems.reduce((s, i) => s + (i.quantity || 0), 0), 0),
    [selectedPayloads]
  );

  return (
    <OrderWindow
      title="Επιλογή αποστολής"
      description={<><span className="font-mono">#{formatOrderId(order.id)}</span> · <OrderCustomerName order={order} /></>}
      icon={Truck}
      onClose={onClose}
      layer="z-180"
      closeOnBackdrop
      bodyClassName=""
      subheader={hasMulti && sorted.length > 0 ? (
        <div className="flex shrink-0 items-center gap-1 border-b border-slate-100 px-3 py-1.5">
          <Button variant="quiet" size="sm" icon={CheckSquare} onClick={selectAll}>Επιλογή όλων</Button>
          <Button variant="quiet" size="sm" onClick={clearAll} disabled={selectedIds.size === 0}>Καθαρισμός</Button>
        </div>
      ) : undefined}
      footer={hasMulti && sorted.length > 0 ? (
        <Button
          variant="primary"
          icon={Printer}
          onClick={() => onSelectMultiple?.(selectedPayloads)}
          disabled={selectedPayloads.length === 0}
          title={selectedPayloads.length === 0 ? 'Επιλέξτε αποστολές για εκτύπωση' : `Εκτύπωση ${formatNumber(selectedPayloads.length)} αποστολών`}
        >
          Εκτύπωση επιλεγμένων ({formatNumber(selectedPayloads.length)}) · {formatNumber(selectedQty)} τεμ.
        </Button>
      ) : undefined}
    >
      {sorted.length === 0 ? (
        <EmptyState icon={Truck} variant="plain" title="Δεν υπάρχουν καταχωρημένες αποστολές για αυτήν την παραγγελία." />
      ) : (
        <ul className="divide-y divide-slate-100">
          {sorted.map((s) => {
            const rows = itemsByShipmentId.get(s.id) || [];
            const totalQty = rows.reduce((sum, r) => sum + (r.quantity || 0), 0);
            const uniqueSkus = new Set(rows.map((r) => `${r.sku}${r.variant_suffix || ''}`)).size;
            const selected = selectedIds.has(s.id);
            const details = (
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-sm font-semibold text-slate-900">Αποστολή #{formatNumber(s.shipment_number)}</span>
                  <span className="text-xs tabular-nums text-slate-500">{formatDateTime(s.shipped_at)}</span>
                </span>
                <span className="block text-xs tabular-nums text-slate-600">{formatNumber(totalQty)} τεμ. · {formatNumber(uniqueSkus)} SKU</span>
                {s.shipped_by && <span className="block truncate text-xs text-slate-500">Από: {s.shipped_by}</span>}
                {s.notes && <span className="block truncate text-xs text-slate-500" title={s.notes}>Σημ.: {s.notes}</span>}
              </span>
            );

            return (
              <li key={s.id} className={`flex items-center gap-3 px-4 py-3 transition-colors ${selected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                {hasMulti ? (
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={selected}
                    aria-label={`Αποστολή #${formatNumber(s.shipment_number)}`}
                    onClick={() => toggleSelected(s.id)}
                    className="flex min-h-11 min-w-0 flex-1 items-center gap-3 text-left"
                  >
                    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border ${selected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden>
                      {selected && <Check size={14} strokeWidth={3} />}
                    </span>
                    {details}
                  </button>
                ) : details}
                <Button icon={Printer} onClick={() => onSelect({ order, shipment: s, shipmentItems: rows })} title="Εκτύπωση μόνο αυτής της αποστολής">
                  Μόνο αυτή
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </OrderWindow>
  );
}
