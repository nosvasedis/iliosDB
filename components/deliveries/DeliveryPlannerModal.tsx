import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { getOrderCustomerPhone } from '../../utils/orderCustomer';
import OrderCustomerName from '../orders/OrderCustomerName';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, ChevronDown, Lightbulb, Plus, Trash2 } from 'lucide-react';
import { Customer, DeliveryHolidayAnchor, DeliveryPlanningMode, Order, OrderDeliveryPlan, OrderDeliveryReminder, OrderStatus } from '../../types';
import { DELIVERY_ACTION_LABELS, DELIVERY_HOLIDAY_LABELS, DELIVERY_MODE_LABELS, formatGreekShortDateTime, getOrderDisplayName, ORDER_STATUS_LABELS, REMINDER_ACTION_DROPDOWN_OPTIONS } from '../../utils/deliveryLabels';
import { buildDefaultReminderDrafts, buildSingleCallReminder, computeDeliveryPlanWindow } from '../../utils/deliveryScheduling';
import { analyzeDeliveryContext } from '../../utils/deliveryIntelligence';
import { getHolidayPeriod } from '../../utils/orthodoxHoliday';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, INPUT, OVERLAY, SHEET } from '../ui/kit';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSave: (plan: OrderDeliveryPlan, reminders: OrderDeliveryReminder[]) => Promise<void>;
  orders: Order[];
  customers: Customer[];
  selectedOrder?: Order | null;
  existingPlan?: OrderDeliveryPlan | null;
  existingReminders?: OrderDeliveryReminder[];
  mobile?: boolean;
}

function toLocalInputValue(isoLike?: string | null) {
  if (!isoLike) return '';
  const date = new Date(isoLike);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const EMPTY_REMINDERS: OrderDeliveryReminder[] = [];

export default function DeliveryPlannerModal({ isOpen, onClose, onSave, orders, customers, selectedOrder, existingPlan, existingReminders = EMPTY_REMINDERS, mobile = false }: Props) {
  const [orderId, setOrderId] = useState(selectedOrder?.id || existingPlan?.order_id || '');
  const [targetAt, setTargetAt] = useState(toLocalInputValue(existingPlan?.target_at));
  const [wantCallReminder, setWantCallReminder] = useState(false);
  const [internalNotes, setInternalNotes] = useState(existingPlan?.internal_notes || '');
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [mode, setMode] = useState<DeliveryPlanningMode>(existingPlan?.planning_mode || 'exact');
  const [monthValue, setMonthValue] = useState(existingPlan?.window_start ? new Date(existingPlan.window_start).toISOString().slice(0, 7) : '');
  const [windowStart, setWindowStart] = useState(toLocalInputValue(existingPlan?.window_start));
  const [windowEnd, setWindowEnd] = useState(toLocalInputValue(existingPlan?.window_end));
  const [holidayAnchor, setHolidayAnchor] = useState<DeliveryHolidayAnchor>(existingPlan?.holiday_anchor || 'orthodox_easter');
  const [holidayYear, setHolidayYear] = useState<number>(existingPlan?.holiday_year || new Date().getFullYear());
  const [holidayOffsetDays, setHolidayOffsetDays] = useState<number>(existingPlan?.holiday_offset_days || 0);
  const [contactPhoneOverride, setContactPhoneOverride] = useState(existingPlan?.contact_phone_override || '');
  const [reminders, setReminders] = useState<Array<{ id: string; trigger_at: string; action_type: OrderDeliveryReminder['action_type']; reason: string; source: OrderDeliveryReminder['source']; sort_order: number }>>([]);
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Το δεύτερο κλικ μπορεί να έρθει πριν ξανασχεδιαστεί το κουμπί ως ανενεργό.
  const savingRef = useRef(false);
  const plannerDraft = { orderId, targetAt, wantCallReminder, internalNotes, mode, monthValue, windowStart, windowEnd, holidayAnchor, holidayYear, holidayOffsetDays, contactPhoneOverride, reminders };
  const plannerRestart = useRestartDraft('Προγραμματισμός παράδοσης', plannerDraft, { enabled: isOpen, busy: saving, identity: existingPlan?.id || selectedOrder?.id });
  // Με αλλαγές που δεν αποθηκεύτηκαν ή όσο αποθηκεύει, το Escape δεν κλείνει το παράθυρο.
  useEscapeToClose(() => { if (!plannerRestart.dirty && !saving) onClose(); }, !isOpen);
  useEffect(() => { if (isOpen) setSaveError(null); }, [isOpen]);

  const order = useMemo(() => orders.find((candidate) => candidate.id === orderId) || null, [orders, orderId]);
  const customer = useMemo(() => customers.find((candidate) => candidate.id === order?.customer_id), [customers, order]);
  const intelligence = useMemo(() => order ? analyzeDeliveryContext(order, customer) : { suggestions: [], matchedKeywords: [], callReasons: [] }, [order, customer]);
  const topSuggestion = intelligence.suggestions[0] ?? null;

  const suggestedDrafts = useMemo(() => {
    let referenceDate = targetAt ? new Date(targetAt) : new Date();
    let computedWindowEnd: Date | undefined;
    if (mode === 'month' && monthValue) {
      const [y, m] = monthValue.split('-').map(Number);
      referenceDate = new Date(y, m - 1, 15, 9, 0, 0, 0);
      computedWindowEnd = new Date(y, m, 0, 23, 59, 0, 0);
    } else if (mode === 'custom_period' && windowStart) {
      referenceDate = new Date(windowStart);
      computedWindowEnd = windowEnd ? new Date(windowEnd) : undefined;
    } else if (mode === 'holiday_anchor' && holidayAnchor && holidayYear != null) {
      const period = getHolidayPeriod(holidayAnchor, holidayYear, holidayOffsetDays ?? 0);
      referenceDate = new Date(period.target);
      referenceDate.setHours(9, 0, 0, 0);
      computedWindowEnd = new Date(period.end);
    }
    return buildDefaultReminderDrafts(mode, referenceDate, computedWindowEnd);
  }, [mode, monthValue, targetAt, windowEnd, windowStart, holidayAnchor, holidayYear, holidayOffsetDays]);

  const defaultReminderTrigger = useMemo(() => {
    const planTarget = targetAt ? new Date(targetAt) : null;
    const now = new Date();
    const draft = buildSingleCallReminder(planTarget || now, now);
    return toLocalInputValue(draft.trigger_at);
  }, [targetAt]);

  useEffect(() => {
    if (!isOpen || plannerRestart.dirty) return;
    const isNonExact = existingPlan && existingPlan.planning_mode !== 'exact';
    const nextOrderId = selectedOrder?.id || existingPlan?.order_id || '';
    const nextOrder = orders.find(candidate => candidate.id === nextOrderId) || selectedOrder;
    const nextCustomer = customers.find(candidate => candidate.id === nextOrder?.customer_id);
    const next = {
      orderId: nextOrderId,
      targetAt: toLocalInputValue(existingPlan?.target_at),
      wantCallReminder: !!(!isNonExact && existingReminders.some(reminder => !reminder.completed_at)),
      internalNotes: existingPlan?.internal_notes || '',
      mode: existingPlan?.planning_mode || 'exact' as DeliveryPlanningMode,
      monthValue: existingPlan?.window_start ? new Date(existingPlan.window_start).toISOString().slice(0, 7) : '',
      windowStart: toLocalInputValue(existingPlan?.window_start),
      windowEnd: toLocalInputValue(existingPlan?.window_end),
      holidayAnchor: existingPlan?.holiday_anchor || 'orthodox_easter' as DeliveryHolidayAnchor,
      holidayYear: existingPlan?.holiday_year || new Date().getFullYear(),
      holidayOffsetDays: existingPlan?.holiday_offset_days || 0,
      contactPhoneOverride: existingPlan?.contact_phone_override || (nextOrder ? getOrderCustomerPhone(nextOrder, nextCustomer) : ''),
      reminders: existingReminders.map(reminder => ({
        id: reminder.id, trigger_at: toLocalInputValue(reminder.trigger_at),
        action_type: reminder.action_type, reason: reminder.reason,
        source: reminder.source, sort_order: reminder.sort_order,
      })),
    };
    plannerRestart.markSaved(next);
    setAdvancedOpen(!!isNonExact || existingReminders.length > 1);
    setOrderId(next.orderId); setTargetAt(next.targetAt); setMode(next.mode);
    setMonthValue(next.monthValue); setWindowStart(next.windowStart); setWindowEnd(next.windowEnd);
    setHolidayAnchor(next.holidayAnchor); setHolidayYear(next.holidayYear);
    setHolidayOffsetDays(next.holidayOffsetDays); setContactPhoneOverride(next.contactPhoneOverride);
    setInternalNotes(next.internalNotes); setWantCallReminder(next.wantCallReminder);
    setReminders(next.reminders);
  }, [existingPlan, existingReminders, isOpen, selectedOrder, orders, customers]);

  if (!isOpen) return null;

  const input = `${INPUT} h-11 max-sm:text-base sm:h-10`;

  const useAdvancedValidation = advancedOpen;
  const effectiveModeForValidation = useAdvancedValidation ? mode : 'exact';
  const canSave = Boolean(orderId) && (
    effectiveModeForValidation === 'exact'
      ? Boolean(targetAt)
      : effectiveModeForValidation === 'month'
        ? Boolean(monthValue)
        : effectiveModeForValidation === 'custom_period'
          ? Boolean(windowStart && windowEnd)
          : effectiveModeForValidation === 'holiday_anchor'
            ? holidayAnchor != null && holidayYear != null
            : false
  );

  const handleAddReminder = () => {
    setReminders((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        trigger_at: defaultReminderTrigger,
        action_type: 'call_client',
        reason: '',
        source: 'manual',
        sort_order: prev.length
      }
    ]);
  };

  const handleAddSuggested = (draft: typeof suggestedDrafts[0]) => {
    setReminders((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        trigger_at: toLocalInputValue(draft.trigger_at),
        action_type: draft.action_type,
        reason: draft.reason,
        source: draft.source,
        sort_order: prev.length
      }
    ]);
  };

  const handleSave = async () => {
    if (!order || savingRef.current) return;
    const now = new Date().toISOString();
    const useAdvanced = advancedOpen;
    const effectiveMode = useAdvanced ? mode : 'exact';

    const basePlan: OrderDeliveryPlan = {
      id: existingPlan?.id || crypto.randomUUID(),
      order_id: order.id,
      plan_status: order.status === 'Delivered' ? 'completed' : order.status === 'Cancelled' ? 'cancelled' : 'active',
      planning_mode: effectiveMode,
      target_at: effectiveMode === 'exact' && targetAt ? new Date(targetAt).toISOString() : null,
      window_start: effectiveMode === 'custom_period' && windowStart ? new Date(windowStart).toISOString() : effectiveMode === 'month' && monthValue ? new Date(`${monthValue}-01T09:00`).toISOString() : null,
      window_end: effectiveMode === 'custom_period' && windowEnd ? new Date(windowEnd).toISOString() : null,
      holiday_anchor: effectiveMode === 'holiday_anchor' ? holidayAnchor : null,
      holiday_year: effectiveMode === 'holiday_anchor' ? holidayYear : null,
      holiday_offset_days: effectiveMode === 'holiday_anchor' ? holidayOffsetDays : null,
      contact_phone_override: contactPhoneOverride || null,
      internal_notes: internalNotes || null,
      snoozed_until: existingPlan?.snoozed_until || null,
      completed_at: existingPlan?.completed_at || null,
      cancelled_at: existingPlan?.cancelled_at || null,
      created_by: existingPlan?.created_by || null,
      updated_by: existingPlan?.updated_by || null,
      created_at: existingPlan?.created_at || now,
      updated_at: now
    };

    const computed = computeDeliveryPlanWindow(basePlan);
    const finalPlan: OrderDeliveryPlan = {
      ...basePlan,
      target_at: computed.targetAt || null,
      window_start: computed.windowStart || basePlan.window_start || null,
      window_end: computed.windowEnd || basePlan.window_end || null
    };

    let reminderSource = reminders;
    if (!useAdvanced && wantCallReminder && targetAt) {
      const draft = buildSingleCallReminder(new Date(targetAt));
      reminderSource = [{
        id: existingReminders[0]?.id || crypto.randomUUID(),
        trigger_at: toLocalInputValue(draft.trigger_at),
        action_type: draft.action_type,
        reason: draft.reason,
        source: draft.source,
        sort_order: 0
      }];
    } else if (!useAdvanced) {
      reminderSource = [];
    }

    const finalReminders: OrderDeliveryReminder[] = reminderSource.map((reminder, index) => ({
      id: reminder.id,
      plan_id: finalPlan.id,
      trigger_at: new Date(reminder.trigger_at).toISOString(),
      action_type: reminder.action_type,
      reason: reminder.reason,
      sort_order: index,
      source: reminder.source,
      acknowledged_at: existingReminders.find((item) => item.id === reminder.id)?.acknowledged_at || null,
      completed_at: existingReminders.find((item) => item.id === reminder.id)?.completed_at || null,
      completion_note: existingReminders.find((item) => item.id === reminder.id)?.completion_note || null,
      completed_by: existingReminders.find((item) => item.id === reminder.id)?.completed_by || null,
      snoozed_until: existingReminders.find((item) => item.id === reminder.id)?.snoozed_until || null,
      created_at: existingReminders.find((item) => item.id === reminder.id)?.created_at || now,
      updated_at: now
    }));

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      await onSave(finalPlan, finalReminders);
      onClose();
    } catch (error: any) {
      setSaveError(error?.message || 'Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <div className={`fixed inset-0 z-170 flex justify-center ${mobile ? 'items-end' : 'items-center p-4'} ${OVERLAY}`}>
      <div role="dialog" aria-modal="true" aria-labelledby="delivery-planner-title" className={mobile ? `${SHEET} w-full` : `${DIALOG} w-full max-w-xl`}>
        <DialogHeader
          titleId="delivery-planner-title"
          icon={CalendarRange}
          title="Προγραμματισμός παράδοσης"
          description="Εμφανίζεται στο ημερολόγιο μόλις αποθηκευτεί."
          onClose={onClose}
          closeDisabled={saving}
        />

        <fieldset disabled={saving} className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
          <div>
            <Field label="Παραγγελία">
              <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className={input}>
                <option value="">Επιλέξτε παραγγελία</option>
                {orders.map((item) => (
                  <option key={item.id} value={item.id}>{getOrderDisplayName(item)} · #{item.id.slice(-6)}</option>
                ))}
              </select>
            </Field>
            {order && (
              <p className="mt-1.5 text-xs text-slate-500">
                <OrderCustomerName order={order} /> · {ORDER_STATUS_LABELS[order.status as OrderStatus] ?? order.status}
              </p>
            )}
          </div>

          {topSuggestion && !advancedOpen && (
            <button
              type="button"
              onClick={() => {
                if (topSuggestion.suggested_date) setTargetAt(toLocalInputValue(topSuggestion.suggested_date));
                if (topSuggestion.suggested_mode && topSuggestion.suggested_mode !== 'exact') {
                  setMode(topSuggestion.suggested_mode);
                  if (topSuggestion.suggested_holiday) setHolidayAnchor(topSuggestion.suggested_holiday);
                  setAdvancedOpen(true);
                }
              }}
              className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-slate-200 px-3 py-2 text-left text-sm text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50"
            >
              <Lightbulb size={16} className="shrink-0 text-laurel-600" aria-hidden />
              <span>{topSuggestion.label}{topSuggestion.description ? ` — ${topSuggestion.description}` : ''}</span>
            </button>
          )}

          <Field label="Ημερομηνία παράδοσης">
            <input type="datetime-local" value={targetAt} onChange={(e) => setTargetAt(e.target.value)} className={input} />
          </Field>

          {!advancedOpen && (
            <label className="flex min-h-11 cursor-pointer items-center gap-3 sm:min-h-8">
              <input
                type="checkbox"
                checked={wantCallReminder}
                onChange={(e) => setWantCallReminder(e.target.checked)}
                className="h-5 w-5 accent-ink"
              />
              <span className="text-sm text-slate-800">Υπενθύμιση κλήσης πριν από την παράδοση</span>
            </label>
          )}

          <input
            value={internalNotes}
            onChange={(e) => setInternalNotes(e.target.value)}
            className={input}
            aria-label="Σημειώσεις"
            placeholder="Σημειώσεις (προαιρετικά)"
          />

          <div className="border-t border-slate-200 pt-2">
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
              className="flex min-h-11 w-full items-center justify-between gap-3 text-left text-sm font-semibold text-slate-900"
            >
              <span>Προχωρημένα <span className="font-normal text-slate-500">· μήνας, περίοδος, γιορτή, υπενθυμίσεις</span></span>
              <ChevronDown size={18} className={`shrink-0 text-slate-500 transition-transform ${advancedOpen ? 'rotate-180' : ''}`} aria-hidden />
            </button>

            {advancedOpen && (
              <div className="space-y-4 pt-2">
                <div>
                  <span id="delivery-mode-label" className="mb-1.5 block text-xs font-semibold text-slate-600">Τρόπος προγραμματισμού</span>
                  <div role="group" aria-labelledby="delivery-mode-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {(Object.keys(DELIVERY_MODE_LABELS) as DeliveryPlanningMode[]).map((value) => (
                      <button
                        key={value}
                        type="button"
                        aria-pressed={mode === value}
                        onClick={() => setMode(value)}
                        className={`min-h-11 rounded-xl border px-2 py-1.5 text-xs font-semibold transition-colors ${
                          mode === value ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
                        }`}
                      >
                        {DELIVERY_MODE_LABELS[value]}
                      </button>
                    ))}
                  </div>
                </div>

                {mode === 'month' && (
                  <Field label="Μήνας παράδοσης">
                    <input type="month" value={monthValue} onChange={(e) => setMonthValue(e.target.value)} className={input} />
                  </Field>
                )}

                {mode === 'custom_period' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="Από"><input type="datetime-local" value={windowStart} onChange={(e) => setWindowStart(e.target.value)} className={input} /></Field>
                    <Field label="Έως"><input type="datetime-local" value={windowEnd} onChange={(e) => setWindowEnd(e.target.value)} className={input} /></Field>
                  </div>
                )}

                {mode === 'holiday_anchor' && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    <Field label="Γιορτή" className="col-span-2 sm:col-span-1">
                      <select value={holidayAnchor} onChange={(e) => setHolidayAnchor(e.target.value as DeliveryHolidayAnchor)} className={input}>
                        {(Object.keys(DELIVERY_HOLIDAY_LABELS) as DeliveryHolidayAnchor[]).map((value) => (
                          <option key={value} value={value}>{DELIVERY_HOLIDAY_LABELS[value]}</option>
                        ))}
                      </select>
                    </Field>
                    <Field label="Έτος"><input type="number" value={holidayYear} onChange={(e) => setHolidayYear(Number(e.target.value))} className={input} /></Field>
                    <Field label="Μετατόπιση ημερών"><input type="number" value={holidayOffsetDays} onChange={(e) => setHolidayOffsetDays(Number(e.target.value))} className={input} /></Field>
                  </div>
                )}

                <Field label="Τηλέφωνο επικοινωνίας">
                  <input type="tel" value={contactPhoneOverride} onChange={(e) => setContactPhoneOverride(e.target.value)} className={input} />
                </Field>

                <div className="border-t border-slate-200 pt-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900">Υπενθυμίσεις</h3>
                    <div className="flex items-center gap-1.5">
                      {suggestedDrafts.length > 0 && (
                        <Button size="sm" variant="quiet" aria-expanded={showSuggestions} className="max-sm:h-10" onClick={() => setShowSuggestions((v) => !v)}>Προτάσεις</Button>
                      )}
                      <Button size="sm" icon={Plus} className="max-sm:h-10" onClick={handleAddReminder}>Νέα</Button>
                    </div>
                  </div>

                  {showSuggestions && suggestedDrafts.length > 0 && (
                    <ul className="mt-2 divide-y divide-slate-200 rounded-xl bg-slate-50 px-3">
                      {suggestedDrafts.map((draft, idx) => (
                        <li key={idx} className="flex items-center justify-between gap-2 py-1.5">
                          <span className="min-w-0 text-sm text-slate-700">
                            {formatGreekShortDateTime(draft.trigger_at)} — {DELIVERY_ACTION_LABELS[draft.action_type]}
                          </span>
                          <IconButton icon={Plus} label="Προσθήκη υπενθύμισης" onClick={() => handleAddSuggested(draft)} />
                        </li>
                      ))}
                    </ul>
                  )}

                  {reminders.length === 0 ? (
                    <p className="mt-2 text-sm text-slate-500">Χωρίς επιπλέον υπενθυμίσεις.</p>
                  ) : (
                    <ul className="divide-y divide-slate-200">
                      {reminders.map((reminder) => (
                        <li key={reminder.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
                          <select aria-label="Είδος υπενθύμισης" value={reminder.action_type === 'confirm_ready' || reminder.action_type === 'arrange_delivery' ? 'call_client' : reminder.action_type} onChange={(e) => setReminders((prev) => prev.map((item) => item.id === reminder.id ? { ...item, action_type: e.target.value as OrderDeliveryReminder['action_type'] } : item))} className={input}>
                            {REMINDER_ACTION_DROPDOWN_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>{opt.label}</option>
                            ))}
                          </select>
                          <IconButton icon={Trash2} danger label="Αφαίρεση υπενθύμισης" className="sm:order-1" onClick={() => setReminders((prev) => prev.filter((item) => item.id !== reminder.id))} />
                          <input type="datetime-local" aria-label="Πότε" value={reminder.trigger_at} onChange={(e) => setReminders((prev) => prev.map((item) => item.id === reminder.id ? { ...item, trigger_at: e.target.value } : item))} className={`${input} max-sm:col-span-2`} />
                          <input value={reminder.reason} aria-label="Λόγος υπενθύμισης" onChange={(e) => setReminders((prev) => prev.map((item) => item.id === reminder.id ? { ...item, reason: e.target.value } : item))} className={`${input} col-span-2 sm:order-2 sm:col-span-3`} placeholder="Λόγος υπενθύμισης" />
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </div>
        </fieldset>

        {saveError && (
          <p role="alert" className="shrink-0 border-t border-red-200 bg-red-50 px-5 py-3 text-sm text-red-900">
            <strong className="font-semibold">Το πλάνο δεν αποθηκεύτηκε.</strong> {saveError}
          </p>
        )}

        <DialogFooter className={mobile ? 'pb-[max(0.75rem,env(safe-area-inset-bottom))] [&>button]:h-11 [&>button]:flex-1' : ''}>
          <Button onClick={onClose} disabled={saving}>Ακύρωση</Button>
          <Button variant="primary" onClick={handleSave} disabled={!canSave || saving}>
            {saving && <Spinner size={16} aria-hidden />}
            {saving ? 'Αποθήκευση…' : 'Αποθήκευση'}
          </Button>
        </DialogFooter>
      </div>
    </div>
  );
}
