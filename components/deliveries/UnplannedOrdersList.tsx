import React, { useState } from 'react';
import { CalendarPlus } from 'lucide-react';
import type { Order } from '../../types';
import type { UnplannedOrder } from '../../features/orders/unplannedOrders';
import { formatOrderId } from '../../utils/orderUtils';
import { formatNumber } from '../../utils/numberFormat';
import OrderCustomerName from '../orders/OrderCustomerName';
import { Button } from '../ui/kit';

const PREVIEW = 6;

interface Props {
  entries: UnplannedOrder[];
  onPlan: (order: Order) => void;
  framed?: boolean;
}

function readiness({ isReady, readyQty, totalQty }: UnplannedOrder) {
  if (isReady) return <span className="text-emerald-700">Έτοιμη</span>;
  if (totalQty > 0) return <span className="tabular-nums">{formatNumber(readyQty)}/{formatNumber(totalQty)} έτοιμα</span>;
  return <span>Δεν ξεκίνησε</span>;
}

/** Orders waiting for a delivery date. One click opens the planner for that order. */
export default function UnplannedOrdersList({ entries, onPlan, framed = false }: Props) {
  const [showAll, setShowAll] = useState(false);
  if (entries.length === 0) return null;
  const visible = showAll ? entries : entries.slice(0, PREVIEW);
  return (
    <section aria-label="Χωρίς ημερομηνία παράδοσης" className={framed ? 'rounded-2xl border border-slate-200 bg-white px-4 py-3' : ''}>
      <h3 className="flex min-h-8 items-center text-sm font-semibold text-slate-900">
        Χωρίς ημερομηνία παράδοσης
        <span className="ml-2 font-normal tabular-nums text-slate-500">{formatNumber(entries.length)}</span>
      </h3>
      <ul className="divide-y divide-slate-100">
        {visible.map((entry) => (
          <li key={entry.order.id}>
            <button
              type="button"
              onClick={() => onPlan(entry.order)}
              className="group -mx-2 flex w-[calc(100%+1rem)] items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-slate-50"
            >
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold text-slate-900"><OrderCustomerName order={entry.order} /></span>
                <span className="block text-xs text-slate-500">
                  <span className="font-mono">#{formatOrderId(entry.order.id)}</span> · {new Date(entry.order.created_at).toLocaleDateString('el-GR')} · {readiness(entry)}
                </span>
              </span>
              <span className="flex h-11 shrink-0 items-center gap-1.5 text-xs font-semibold text-slate-600 group-hover:text-slate-900 lg:h-8">
                <CalendarPlus size={16} aria-hidden /> Ορισμός
              </span>
            </button>
          </li>
        ))}
      </ul>
      {entries.length > PREVIEW && (
        <Button size="sm" variant="quiet" aria-expanded={showAll} onClick={() => setShowAll((open) => !open)}>
          {showAll ? 'Λιγότερες' : `Όλες (${formatNumber(entries.length)})`}
        </Button>
      )}
    </section>
  );
}
