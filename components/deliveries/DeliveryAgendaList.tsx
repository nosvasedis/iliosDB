import OrderCustomerName from '../orders/OrderCustomerName';
import React from 'react';
import { CheckCircle2, PhoneCall } from 'lucide-react';
import { CalendarDayEvent, EnrichedDeliveryItem, OrderDeliveryReminder } from '../../types';
import {
  DELIVERY_ACTION_LABELS,
  DELIVERY_URGENCY_LABELS,
  formatDeliveryWindow,
} from '../../utils/deliveryLabels';
import {
  buildDeliveryWorklistGroups,
  formatSelectedDayLabel,
  isCallReminderAction,
} from '../../utils/deliveryWorklist';
import { formatNumber } from '../../utils/numberFormat';
import { Button, StatusPill, type Tone } from '../ui/kit';

interface Props {
  items: EnrichedDeliveryItem[];
  selectedDate?: Date | null;
  dayScoped?: boolean;
  onSelectItem: (item: EnrichedDeliveryItem) => void;
  dayEvents?: CalendarDayEvent[];
  selectedItemId?: string | null;
  onClearDayScope?: () => void;
  onShowAll?: () => void;
  onShowToday?: () => void;
  onCompleteReminder?: (reminder: OrderDeliveryReminder) => void;
  loadingReminders?: Set<string>;
  grouped?: boolean;
  /** `false` όταν βρίσκεται ήδη μέσα σε πλαίσιο. */
  framed?: boolean;
}

const URGENCY_TONE: Record<EnrichedDeliveryItem['urgency'], Tone> = {
  overdue: 'danger',
  today: 'brand',
  soon: 'warning',
  upcoming: 'neutral',
  scheduled: 'neutral',
  completed: 'success',
};

export default function DeliveryAgendaList({
  items,
  selectedDate = null,
  dayScoped = false,
  onSelectItem,
  dayEvents = [],
  selectedItemId = null,
  onClearDayScope,
  onShowAll,
  onShowToday,
  onCompleteReminder,
  loadingReminders,
  grouped = true,
  framed = true,
}: Props) {
  const groups = buildDeliveryWorklistGroups(items, { grouped });
  const title = dayScoped && selectedDate
    ? formatSelectedDayLabel(selectedDate)
    : 'Εργασίες';
  const quickButton = 'inline-flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 md:h-8';

  return (
    <section aria-label={title} className={framed ? 'rounded-2xl border border-slate-200 bg-white px-4 py-3' : ''}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h3 className="min-w-0 text-sm font-semibold text-slate-900 first-letter:uppercase">
          {title}
          {items.length > 0 && <span className="ml-2 font-normal tabular-nums text-slate-500">{formatNumber(items.length)}</span>}
        </h3>
        {dayScoped && onClearDayScope && <Button size="sm" variant="quiet" onClick={onClearDayScope}>Όλες οι ημέρες</Button>}
      </div>
      {dayEvents.length > 0 && <p className="text-xs text-slate-500">Γιορτή: {dayEvents.map((e) => e.title).join(', ')}</p>}

      {items.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1 text-sm text-slate-500">
          <p>{dayScoped ? 'Τίποτα για αυτή την ημέρα.' : 'Καμία παράδοση με αυτά τα φίλτρα.'}</p>
          {dayScoped && (
            <div className="-mr-2 flex">
              {onShowToday && <Button size="sm" variant="quiet" onClick={onShowToday}>Σήμερα</Button>}
              {onShowAll && <Button size="sm" variant="quiet" onClick={onShowAll}>Όλα</Button>}
            </div>
          )}
        </div>
      )}

      {groups.map((group) => (
        <div key={group.key} className="mt-2 first-of-type:mt-1">
          {grouped && groups.length > 1 && <h4 className="border-b border-slate-200 pb-1.5 pt-1 text-xs font-semibold text-slate-500">{group.label}</h4>}
          <ul className="divide-y divide-slate-100">
            {group.items.map((item) => {
              const isSelected = selectedItemId === item.plan.id;
              const readiness = item.shipment_readiness;
              const pending = item.next_reminder && !item.next_reminder.completed_at
                ? item.next_reminder
                : null;
              const showQuickComplete = pending
                && (item.urgency === 'overdue' || item.urgency === 'today')
                && onCompleteReminder;

              return (
                <li key={item.plan.id} className={`-mx-2 rounded-lg px-2 py-2.5 transition-colors ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                  <button type="button" aria-pressed={isSelected} onClick={() => onSelectItem(item)} className="flex w-full items-start justify-between gap-3 text-left">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900"><OrderCustomerName order={item.order} /></span>
                      <span className="block text-xs text-slate-500">{formatDeliveryWindow(item.plan)}</span>
                      {pending && (
                        <span className="mt-1 flex items-center gap-1.5 text-xs text-slate-700">
                          {isCallReminderAction(pending.action_type) && <PhoneCall size={12} className="shrink-0 text-slate-500" aria-hidden />}
                          {DELIVERY_ACTION_LABELS[pending.action_type]}
                        </span>
                      )}
                    </span>
                    <span className="flex shrink-0 flex-col items-end gap-1">
                      <StatusPill tone={URGENCY_TONE[item.urgency]}>{DELIVERY_URGENCY_LABELS[item.urgency]}</StatusPill>
                      {readiness && readiness.total_batches > 0 && (
                        <span className={`inline-flex items-center gap-1 text-xs tabular-nums ${readiness.is_fully_ready ? 'text-emerald-700' : readiness.is_partially_ready ? 'text-amber-700' : 'text-slate-500'}`}>
                          {readiness.is_fully_ready
                            ? <><CheckCircle2 size={12} aria-hidden /> Έτοιμο</>
                            : `${formatNumber(readiness.ready_qty)}/${formatNumber(readiness.total_qty)} έτοιμα`}
                        </span>
                      )}
                    </span>
                  </button>
                  {showQuickComplete && pending && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {isCallReminderAction(pending.action_type) && item.phone && (
                        <a href={`tel:${item.phone}`} className={quickButton}><PhoneCall size={14} aria-hidden /> Κλήση</a>
                      )}
                      <button type="button" onClick={() => onCompleteReminder(pending)} disabled={loadingReminders?.has(pending.id)} className={quickButton}>
                        <CheckCircle2 size={14} className="text-emerald-700" aria-hidden /> Ολοκλήρωσα
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );
}
