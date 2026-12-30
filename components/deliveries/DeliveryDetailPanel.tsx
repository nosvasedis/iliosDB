import ProductPhoto from '../products/ProductPhoto';
import Spinner from '../ui/Spinner';
import StoneCodeText from '../StoneCodeText';
import { extractRetailClientFromNotes } from '../../utils/retailNotes';
import OrderCustomerName from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import {
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  ImageIcon,
  Pencil,
  Phone,
  RotateCcw,
  Trash2,
  Truck,
  X,
} from 'lucide-react';
import { EnrichedDeliveryItem, OrderDeliveryReminder, OrderShipment, OrderStatus, ShipmentGroup } from '../../types';
import { getVariantComponents } from '../../utils/pricingEngine';
import {
  DELIVERY_ACTION_LABELS,
  DELIVERY_STATUS_LABELS,
  DELIVERY_URGENCY_LABELS,
  DELIVERY_SKU_FINISH_TEXT,
  DELIVERY_SKU_STONE_TEXT,
  formatDeliveryWindow,
  formatGreekDate,
  formatGreekDateTime,
  getOrderDisplayName,
  getProductionStageLabel,
  getReminderStateLabel,
  ORDER_STATUS_LABELS,
  PRODUCTION_STAGE_COLORS,
} from '../../utils/deliveryLabels';
import { isCallReminderAction } from '../../utils/deliveryWorklist';
import { useUI } from '../UIProvider';
import { getOrderTransferIndicators } from '../../utils/transferIndicators';
import { Button, IconButton, ProgressBar, StatusPill, type Tone } from '../ui/kit';

const URGENCY_TONE: Record<EnrichedDeliveryItem['urgency'], Tone> = {
  overdue: 'danger',
  today: 'brand',
  soon: 'warning',
  upcoming: 'neutral',
  scheduled: 'neutral',
  completed: 'success',
};

const CALL_LINK = 'inline-flex h-11 items-center justify-center gap-2 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-colors md:h-10';

function CollapsibleSection({
  title,
  aside,
  defaultOpen = false,
  children,
}: {
  title: string;
  /** Ό,τι αξίζει να φαίνεται και όσο η ενότητα είναι κλειστή. */
  aside?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-11 w-full items-center gap-2 text-left text-sm font-semibold text-slate-900"
      >
        <span className="min-w-0 flex-1">{title}</span>
        {aside && <span className="text-xs font-normal tabular-nums text-slate-500">{aside}</span>}
        <ChevronDown size={16} className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && <div className="pb-4 text-sm text-slate-700">{children}</div>}
    </section>
  );
}

function BatchRow({ b }: { b: ShipmentGroup['not_ready_batches'][number] }) {
  const { finish, stone } = getVariantComponents(b.variant_suffix ?? '', b.gender);
  const finishTextClass = DELIVERY_SKU_FINISH_TEXT[finish.code] ?? 'text-slate-500';
  const stoneTextClass = stone.code ? (DELIVERY_SKU_STONE_TEXT[stone.code] ?? 'text-emerald-600') : '';
  const stageColors = PRODUCTION_STAGE_COLORS[b.current_stage] ?? { bg: 'bg-slate-50', text: 'text-slate-700', border: 'border-slate-200' };
  return (
    <li className="flex items-center gap-3 py-2">
      <div className="grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
        {b.product_image ? (
          <ProductPhoto sku={b.sku} src={b.product_image} alt={b.sku} className="h-full w-full object-cover" />
        ) : (
          <ImageIcon size={18} className="text-slate-400" aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="font-mono text-sm font-semibold">
          <span className="text-slate-900">{b.sku}</span>
          {finish.code && <span className={finishTextClass}>{finish.code}</span>}
          {stone.code && <span className={stoneTextClass}><StoneCodeText code={stone.code} /></span>}
        </div>
        {b.size_info && <div className="text-xs text-slate-500">{b.size_info}</div>}
      </div>
      <span className={`shrink-0 rounded-md px-2 py-0.5 text-xs font-medium ${stageColors.bg} ${stageColors.text}`}>{getProductionStageLabel(b.current_stage)}</span>
    </li>
  );
}

interface Props {
  item?: EnrichedDeliveryItem | null;
  onEditPlan: (item: EnrichedDeliveryItem) => void;
  onOpenOrder: (item: EnrichedDeliveryItem) => void;
  onMarkDelivered: (item: EnrichedDeliveryItem) => void;
  onDeletePlan: (item: EnrichedDeliveryItem) => void;
  onCompleteReminder: (reminder: OrderDeliveryReminder) => void;
  onSnoozeReminder: (reminder: OrderDeliveryReminder) => void;
  onShipReady?: (item: EnrichedDeliveryItem) => void;
  onRevertShipment?: (shipment: OrderShipment, item: EnrichedDeliveryItem) => void;
  loadingReminders: Set<string>;
  onClose?: () => void;
}

export default function DeliveryDetailPanel({
  item,
  onEditPlan,
  onOpenOrder,
  onMarkDelivered,
  onDeletePlan,
  onCompleteReminder,
  onSnoozeReminder,
  onShipReady,
  onRevertShipment,
  loadingReminders,
  onClose,
}: Props) {
  const { confirm } = useUI();
  if (!item) return null;

  const confirmDelete = async () => {
    const confirmed = await confirm({
      title: 'Διαγραφή πλάνου παράδοσης',
      message: `Θα διαγραφεί το πλάνο παράδοσης για «${getOrderDisplayName(item.order)}», παραγγελία #${item.order.id.slice(-6)} (${formatDeliveryWindow(item.plan)}), μαζί με τις υπενθυμίσεις του. Η παραγγελία δεν επηρεάζεται.\n\nΗ διαγραφή δεν αναιρείται.`,
      confirmText: 'Διαγραφή πλάνου',
      isDestructive: true,
    });
    if (confirmed) onDeletePlan(item);
  };

  const transferIndicators = getOrderTransferIndicators(item.order.notes);
  const pendingReminder = item.next_reminder && !item.next_reminder.completed_at ? item.next_reminder : null;
  const hasCallReminder = pendingReminder && isCallReminderAction(pendingReminder.action_type);
  const canShip = !!(
    onShipReady
    && item.shipment_readiness
    && (item.shipment_readiness.is_partially_ready || item.shipment_readiness.is_fully_ready)
  );
  const hasProduction = item.shipment_readiness && item.shipment_readiness.total_batches > 0 && !item.shipment_readiness.is_fully_ready;
  const reminderBusy = !!pendingReminder && loadingReminders.has(pendingReminder.id);
  const cleanNotes = extractRetailClientFromNotes(item.order.notes).cleanNotes;
  const hasShipmentHistory = item.shipment_history && item.shipment_history.length > 0;

  return (
    <div>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-xl font-bold leading-snug text-slate-900"><OrderCustomerName order={item.order} /></h3>
          <div className="text-xs text-slate-500">
            Παραγγελία <span className="font-mono">#{item.order.id.slice(-6)}</span> · {ORDER_STATUS_LABELS[item.order.status as OrderStatus] ?? item.order.status}
          </div>
        </div>
        {onClose && <IconButton icon={X} label="Κλείσιμο λεπτομερειών" onClick={onClose} className="-mr-2 -mt-1" />}
      </div>

      <div className="mt-3">
        <div className="text-xs text-slate-500">Στόχος παράδοσης</div>
        <div className={`text-base font-semibold ${item.urgency === 'overdue' ? 'text-red-700' : 'text-slate-900'}`}>{formatDeliveryWindow(item.plan)}</div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          <StatusPill tone={URGENCY_TONE[item.urgency]}>{DELIVERY_URGENCY_LABELS[item.urgency]}</StatusPill>
          {item.plan.plan_status !== 'active' && <StatusPill>Πλάνο: {DELIVERY_STATUS_LABELS[item.plan.plan_status].toLowerCase()}</StatusPill>}
          {transferIndicators.map((indicator) => (
            <span key={indicator.detail} title={indicator.detail}>
              <StatusPill tone="external" icon={ArrowRightLeft}>{indicator.label}</StatusPill>
            </span>
          ))}
        </div>
      </div>

      {/* Τι περιμένει τώρα: υπενθύμιση, αποστολή ή αλλαγή πλάνου. */}
      <div className="mt-4 border-t border-slate-200 pt-4">
        {pendingReminder ? (
          <>
            <div className="text-sm font-semibold text-slate-900">{DELIVERY_ACTION_LABELS[pendingReminder.action_type]}</div>
            <div className="text-xs text-slate-500">
              {formatGreekDateTime(pendingReminder.trigger_at)} · {getReminderStateLabel(pendingReminder)}
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {hasCallReminder && item.phone && (
                <a href={`tel:${item.phone}`} className={`${CALL_LINK} flex-1 bg-laurel-600 text-white hover:bg-laurel-700`}>
                  <Phone size={16} aria-hidden /> Κλήση
                </a>
              )}
              <Button variant={hasCallReminder && item.phone ? 'secondary' : 'primary'} className="flex-1 max-md:h-11" onClick={() => onCompleteReminder(pendingReminder)} disabled={reminderBusy}>
                {reminderBusy ? <Spinner size={16} aria-hidden /> : <CheckCircle2 size={16} aria-hidden />}
                Ολοκλήρωσα
              </Button>
              <Button variant="quiet" className="max-md:h-11" onClick={() => onSnoozeReminder(pendingReminder)} disabled={reminderBusy}>Αναβολή</Button>
            </div>
          </>
        ) : canShip ? (
          <Button variant="primary" icon={Truck} className="w-full max-md:h-11" onClick={() => onShipReady?.(item)}>Αποστολή έτοιμων</Button>
        ) : (
          <Button variant="primary" icon={Pencil} className="w-full max-md:h-11" onClick={() => onEditPlan(item)}>Επεξεργασία πλάνου</Button>
        )}

        <div className="mt-2 flex flex-wrap gap-2">
          {canShip && pendingReminder && <Button icon={Truck} className="flex-1 max-md:h-11" onClick={() => onShipReady?.(item)}>Αποστολή</Button>}
          {item.phone && !hasCallReminder && (
            <a href={`tel:${item.phone}`} className={`${CALL_LINK} flex-1 border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50`}>
              <Phone size={16} aria-hidden /> Κλήση
            </a>
          )}
          {(pendingReminder || canShip) && <Button icon={Pencil} className="flex-1 max-md:h-11" onClick={() => onEditPlan(item)}>Επεξεργασία</Button>}
          <Button icon={ExternalLink} className="flex-1 max-md:h-11" onClick={() => onOpenOrder(item)}>Παραγγελία</Button>
        </div>
      </div>

      <div className="mt-4 divide-y divide-slate-200 border-y border-slate-200">
        {hasProduction && (
          <CollapsibleSection
            title="Πρόοδος παραγωγής"
            aside={`${formatNumber(item.shipment_readiness!.ready_qty)}/${formatNumber(item.shipment_readiness!.total_qty)} τεμ. έτοιμα`}
          >
            <ProgressBar label="Έτοιμα τεμάχια" value={Math.round(item.shipment_readiness!.ready_fraction * 100)} tone={item.shipment_readiness!.is_partially_ready ? 'warning' : 'neutral'} />
            <ul className="mt-2 divide-y divide-slate-100">
              {item.shipment_readiness!.shipments.flatMap((s) => s.not_ready_batches).map((b, idx) => (
                <BatchRow key={`${b.sku}-${b.variant_suffix ?? ''}-${idx}`} b={b} />
              ))}
            </ul>
          </CollapsibleSection>
        )}

        {(cleanNotes || item.customer?.notes) && (
          <CollapsibleSection title="Σημειώσεις">
            {cleanNotes && <p className="whitespace-pre-line">{cleanNotes}</p>}
            {item.customer?.notes && <p className="mt-2 whitespace-pre-line first:mt-0">{item.customer.notes}</p>}
          </CollapsibleSection>
        )}

        {item.call_reasons.length > 0 && (
          <CollapsibleSection title="Λόγοι επικοινωνίας" aside={formatNumber(item.call_reasons.length)}>
            <ul className="list-disc space-y-1 pl-5 marker:text-slate-400">
              {item.call_reasons.map((reason) => <li key={reason}>{reason}</li>)}
            </ul>
          </CollapsibleSection>
        )}

        {item.next_nameday && (
          <CollapsibleSection title="Ονομαστική εορτή" aside={item.next_nameday.is_today ? 'σήμερα' : formatGreekDate(item.next_nameday.date)}>
            <p>{item.next_nameday.label} — {item.next_nameday.is_today ? 'σήμερα' : formatGreekDate(item.next_nameday.date)}</p>
          </CollapsibleSection>
        )}

        {item.reminders.length > 1 && (
          <CollapsibleSection title="Όλες οι υπενθυμίσεις" aside={formatNumber(item.reminders.length)}>
            <ul className="space-y-2">
              {item.reminders.map((reminder) => (
                <li key={reminder.id}>
                  <div className="font-medium text-slate-900">{DELIVERY_ACTION_LABELS[reminder.action_type]}</div>
                  <div className="text-xs text-slate-500">{formatGreekDateTime(reminder.trigger_at)} · {getReminderStateLabel(reminder)}</div>
                </li>
              ))}
            </ul>
          </CollapsibleSection>
        )}

        {hasShipmentHistory && (() => {
          const maxShipmentNumber = Math.max(...item.shipment_history!.map((s) => s.shipment_number));
          return (
            <CollapsibleSection title="Ιστορικό αποστολών" aside={formatNumber(item.shipment_history!.length)}>
              <ul className="space-y-2">
                {item.shipment_history!.map((shipment) => (
                  <li key={shipment.id}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-900">Αποστολή #{formatNumber(shipment.shipment_number)}</span>
                      <span className="flex items-center gap-1 text-xs tabular-nums text-slate-500">
                        {formatGreekDateTime(shipment.shipped_at)}
                        {onRevertShipment && shipment.shipment_number === maxShipmentNumber && (
                          <Button size="sm" variant="danger-quiet" icon={RotateCcw} onClick={() => onRevertShipment(shipment, item)}>Αναίρεση</Button>
                        )}
                      </span>
                    </div>
                    {shipment.notes && <p className="text-xs text-slate-500">{shipment.notes}</p>}
                  </li>
                ))}
              </ul>
            </CollapsibleSection>
          );
        })()}
      </div>

      <div className="mt-2 flex flex-wrap justify-between gap-1">
        <Button size="sm" variant="quiet" icon={CheckCircle2} className="max-md:h-11" onClick={() => onMarkDelivered(item)}>Ολοκλήρωση πλάνου</Button>
        <Button size="sm" variant="danger-quiet" icon={Trash2} className="max-md:h-11" onClick={() => void confirmDelete()}>Διαγραφή</Button>
      </div>
    </div>
  );
}
