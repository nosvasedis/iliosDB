import Spinner from '../ui/Spinner';
import OrderCustomerName from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { CheckCircle2, PauseCircle, Phone } from 'lucide-react';
import { DeliveryAttentionEntry } from '../../utils/deliveryScheduling';
import { DELIVERY_ACTION_LABELS } from '../../utils/deliveryLabels';
import { isCallReminderAction } from '../../utils/deliveryWorklist';
import { OrderDeliveryReminder } from '../../types';
import { Button, StatusPill } from '../ui/kit';

interface Props {
  attentionItems: DeliveryAttentionEntry[];
  onSelectItem: (entry: DeliveryAttentionEntry) => void;
  onCompleteReminder: (reminder: OrderDeliveryReminder) => void;
  onSnoozeReminder: (reminder: OrderDeliveryReminder) => void;
  onShowAll?: () => void;
  loadingReminders: Set<string>;
  maxItems?: number;
  /** Σε στήλη, δίπλα στο ημερολόγιο. Αλλιώς κυλάει οριζόντια. */
  stacked?: boolean;
}

const CHIP_BUTTON = 'inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 md:h-8';

export default function DeliveryAlertRail({
  attentionItems,
  onSelectItem,
  onCompleteReminder,
  onSnoozeReminder,
  onShowAll,
  loadingReminders,
  maxItems = 3,
  stacked = false,
}: Props) {
  if (attentionItems.length === 0) return null;

  const visible = attentionItems.slice(0, maxItems);
  const hiddenCount = attentionItems.length - visible.length;

  return (
    <section aria-label="Προσοχή">
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden />
          Προσοχή
          <span className="font-normal tabular-nums text-slate-500">{formatNumber(attentionItems.length)}</span>
        </h3>
        {hiddenCount > 0 && onShowAll && <Button size="sm" variant="quiet" onClick={onShowAll}>Δείτε όλα</Button>}
      </div>

      <div className={stacked ? 'divide-y divide-slate-100' : 'scrollbar-hide flex divide-x divide-slate-200 overflow-x-auto'}>
        {visible.map(({ item, reminder, urgency }) => {
          const busy = loadingReminders.has(reminder.id);
          return (
            <div key={reminder.id} className={stacked ? 'py-2.5' : 'w-[17rem] shrink-0 px-3 py-1.5 first:pl-0'}>
              <button
                type="button"
                onClick={() => onSelectItem({ item, reminder, urgency })}
                className="group flex w-full items-start justify-between gap-2 text-left"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-slate-900 group-hover:underline"><OrderCustomerName order={item.order} /></span>
                  <span className="block truncate text-xs text-slate-500">{DELIVERY_ACTION_LABELS[reminder.action_type]}</span>
                </span>
                <StatusPill tone={urgency === 'overdue' ? 'danger' : 'warning'}>{urgency === 'overdue' ? 'Εκπρόθεσμο' : 'Σήμερα'}</StatusPill>
              </button>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {isCallReminderAction(reminder.action_type) && item.phone && (
                  <a href={`tel:${item.phone}`} className={CHIP_BUTTON}><Phone size={14} aria-hidden /> Κλήση</a>
                )}
                <button type="button" onClick={() => onCompleteReminder(reminder)} disabled={busy} className={CHIP_BUTTON}>
                  {busy ? <Spinner size={14} aria-hidden /> : <CheckCircle2 size={14} className="text-emerald-700" aria-hidden />}
                  Ολοκλήρωσα
                </button>
                <button type="button" onClick={() => onSnoozeReminder(reminder)} disabled={busy} className={CHIP_BUTTON}>
                  <PauseCircle size={14} aria-hidden /> Αναβολή
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
