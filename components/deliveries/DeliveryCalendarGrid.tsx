import OrderCustomerName from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { CalendarDayEvent, EnrichedDeliveryItem } from '../../types';
import { formatDeliveryWindow, getOrderDisplayName } from '../../utils/deliveryLabels';
import { getCalendarDayEvents } from '../../utils/namedays';
import { Button, IconButton } from '../ui/kit';

interface Props {
  monthDate: Date;
  onMonthChange: (date: Date) => void;
  items: EnrichedDeliveryItem[];
  majorEvents?: CalendarDayEvent[];
  selectedDate: Date;
  selectedItem?: EnrichedDeliveryItem | null;
  onSelectDate: (date: Date) => void;
  onSelectItem?: (item: EnrichedDeliveryItem) => void;
  defaultCollapsed?: boolean;
}

function dateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Πόσα έχουν ετοιμαστεί: πράσινο όλα (ή χωρίς παραγωγή), κίτρινο μέρος, γκρι τίποτα ακόμη. */
function readinessOf(item: EnrichedDeliveryItem): { dot: string; text: string } {
  const readiness = item.shipment_readiness;
  if (!readiness || readiness.total_batches === 0) return { dot: 'bg-emerald-600', text: 'χωρίς εκκρεμότητα στην παραγωγή' };
  if (readiness.is_fully_ready) return { dot: 'bg-emerald-600', text: 'έτοιμο' };
  const count = `${formatNumber(readiness.ready_qty)}/${formatNumber(readiness.total_qty)} τεμ. έτοιμα`;
  return { dot: readiness.is_partially_ready ? 'bg-amber-500' : 'bg-slate-400', text: count };
}

function pillTone(item: EnrichedDeliveryItem, isSelected: boolean): string {
  if (isSelected) return 'bg-laurel-200 text-laurel-900';
  if (item.urgency === 'overdue') return 'bg-red-50 text-red-800 hover:bg-red-100';
  if (item.urgency === 'completed') return 'bg-slate-50 text-slate-500 hover:bg-slate-100';
  return 'bg-slate-100 text-slate-900 hover:bg-slate-200';
}

function DeliveryPill({ item, isSelected, detail, onClick }: { item: EnrichedDeliveryItem; isSelected: boolean; /** Δεύτερη πληροφορία, π.χ. η περίοδος. */ detail?: string; onClick?: () => void }) {
  const readiness = readinessOf(item);
  const late = item.urgency === 'overdue';
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={onClick}
      className={`pointer-events-auto relative flex h-6 min-w-0 max-w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs font-medium transition-colors ${detail ? '' : 'w-full'} ${pillTone(item, isSelected)}`}
      title={`${getOrderDisplayName(item.order)} · ${late ? 'εκπρόθεσμο · ' : ''}${readiness.text}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${readiness.dot}`} aria-hidden />
      <span className="min-w-0 truncate"><OrderCustomerName order={item.order} /></span>
      {detail && <span className={`shrink-0 ${isSelected ? 'text-laurel-700' : 'text-slate-500'}`}>{detail}</span>}
      <span className="sr-only">{late ? 'εκπρόθεσμο, ' : ''}{readiness.text}</span>
    </button>
  );
}

const WEEKDAYS = ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ'];

/** Ό,τι άλλο πιάνει ύψος: τίτλος σελίδας, φίλτρα, κεφαλίδα και υπόμνημα του μήνα. */
const CHROME_HEIGHT = 312;
const PERIODS_HEIGHT = 42;

function useViewportHeight(): number {
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const update = () => setHeight(window.innerHeight);
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return height;
}

export default function DeliveryCalendarGrid({
  monthDate,
  onMonthChange,
  items,
  majorEvents = [],
  selectedDate,
  selectedItem = null,
  onSelectDate,
  onSelectItem,
  defaultCollapsed = false,
}: Props) {
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [periodsCollapsed, setPeriodsCollapsed] = useState(false);

  const { spanningItems, singleDayItems } = useMemo(() => {
    const viewStart = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1).getTime();
    const viewEnd = new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0, 23, 59, 59).getTime();
    const spanning: EnrichedDeliveryItem[] = [];
    const single: EnrichedDeliveryItem[] = [];

    items.forEach((item) => {
      const windowStart = item.window_start ? new Date(item.window_start).getTime() : null;
      const windowEnd = item.window_end ? new Date(item.window_end).getTime() : null;
      const isSpanningMode =
        item.plan.planning_mode === 'month'
        || item.plan.planning_mode === 'custom_period'
        || item.plan.planning_mode === 'holiday_anchor';
      const hasRange = windowStart != null && windowEnd != null && isSpanningMode;

      if (hasRange) {
        let showInSidebar: boolean;
        if (item.plan.planning_mode === 'holiday_anchor') {
          const target = item.target_date ? new Date(item.target_date).getTime() : null;
          showInSidebar = target != null && target >= viewStart && target <= viewEnd;
        } else {
          showInSidebar = windowStart <= viewEnd && windowEnd >= viewStart;
        }
        if (showInSidebar) spanning.push(item);
      } else {
        single.push(item);
      }
    });

    return { spanningItems: spanning, singleDayItems: single };
  }, [items, monthDate]);

  const monthDays = useMemo(() => {
    const start = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
    const startCalendar = new Date(start);
    const leading = (start.getDay() + 6) % 7;
    startCalendar.setDate(start.getDate() - leading);
    // Μόνο οι εβδομάδες που έχουν ημέρες του μήνα.
    const cells = Math.ceil((leading + new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 0).getDate()) / 7) * 7;
    const days: Date[] = [];
    for (let i = 0; i < cells; i += 1) {
      const day = new Date(startCalendar);
      day.setDate(startCalendar.getDate() + i);
      days.push(day);
    }
    return days;
  }, [monthDate]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, EnrichedDeliveryItem[]>();
    singleDayItems.forEach((item) => {
      const source = item.target_date || item.window_start || item.plan.created_at;
      const key = dateKey(new Date(source));
      const current = map.get(key) || [];
      current.push(item);
      map.set(key, current);
    });
    return map;
  }, [singleDayItems]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarDayEvent[]>();
    monthDays.forEach((day) => {
      map.set(dateKey(day), getCalendarDayEvents(day, majorEvents));
    });
    return map;
  }, [majorEvents, monthDays]);

  const todayKey = dateKey(new Date());
  const hasSpanning = spanningItems.length > 0;
  // Όλος ο μήνας χωράει στην οθόνη: οι εβδομάδες μοιράζονται το ύψος που απομένει.
  const freeHeight = useViewportHeight() - CHROME_HEIGHT - (hasSpanning ? PERIODS_HEIGHT : 0);
  const rowHeight = Math.min(128, Math.max(68, Math.floor(freeHeight / (monthDays.length / 7))));
  const visiblePerDay = Math.max(1, Math.floor((rowHeight - 32) / 28));

  return (
    <section aria-label="Μηνιαίο ημερολόγιο" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex items-center gap-1 border-b border-slate-200 px-3 py-2.5 sm:px-4">
        <h2 aria-live="polite" className="mr-auto min-w-0 truncate font-display text-xl font-bold text-slate-900 first-letter:uppercase">
          {monthDate.toLocaleDateString('el-GR', { month: 'long', year: 'numeric' })}
        </h2>
        <IconButton icon={ChevronLeft} label="Προηγούμενος μήνας" onClick={() => onMonthChange(new Date(monthDate.getFullYear(), monthDate.getMonth() - 1, 1))} />
        <Button size="sm" onClick={() => onSelectDate(new Date())}>Σήμερα</Button>
        <IconButton icon={ChevronRight} label="Επόμενος μήνας" onClick={() => onMonthChange(new Date(monthDate.getFullYear(), monthDate.getMonth() + 1, 1))} />
        {/* Χρήσιμο μόνο όταν η λίστα βρίσκεται από κάτω. */}
        <IconButton
          icon={collapsed ? ChevronDown : ChevronUp}
          label={collapsed ? 'Εμφάνιση ημερολογίου' : 'Απόκρυψη ημερολογίου'}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed((c) => !c)}
          className={collapsed ? '' : 'min-[1180px]:hidden'}
        />
      </div>

      {!collapsed && (
        <>
          {hasSpanning && (
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 px-3 py-2 sm:px-4">
              <button
                type="button"
                aria-expanded={!periodsCollapsed}
                onClick={() => setPeriodsCollapsed((c) => !c)}
                className="mr-1 inline-flex h-8 items-center gap-1 text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900"
              >
                Χωρίς ακριβή ημέρα <span className="font-normal tabular-nums text-slate-500">{formatNumber(spanningItems.length)}</span>
                {periodsCollapsed ? <ChevronDown size={14} aria-hidden /> : <ChevronUp size={14} aria-hidden />}
              </button>
              {!periodsCollapsed && spanningItems.map((item) => (
                <DeliveryPill key={item.plan.id} item={item} detail={formatDeliveryWindow(item.plan)} isSelected={selectedItem?.plan.id === item.plan.id} onClick={() => onSelectItem?.(item)} />
              ))}
            </div>
          )}

          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-500">
            {WEEKDAYS.map((label) => <div key={label} className="px-2 py-1.5">{label}</div>)}
          </div>
          {/* Τα κενά του 1px πάνω σε γκρι φόντο ζωγραφίζουν τις γραμμές. */}
          <div className="grid grid-cols-7 gap-px bg-slate-200">
            {monthDays.map((day) => {
              const key = dateKey(day);
              const dayItems = itemsByDate.get(key) || [];
              const dayEvents = eventsByDate.get(key) || [];
              const isCurrentMonth = day.getMonth() === monthDate.getMonth();
              const isSelected = key === dateKey(selectedDate);
              const isToday = key === todayKey;
              const visibleItems = dayItems.slice(0, visiblePerDay);
              const hiddenCount = Math.max(0, dayItems.length - visibleItems.length);
              const dayLabel = [
                day.toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' }),
                isToday ? 'σήμερα' : '',
                dayItems.length > 0 ? `${formatNumber(dayItems.length)} ${dayItems.length === 1 ? 'παράδοση' : 'παραδόσεις'}` : '',
              ].filter(Boolean).join(', ');

              return (
                <div key={key} style={{ minHeight: rowHeight }} className={`relative flex min-w-0 flex-col p-1 ${isSelected ? 'bg-laurel-50' : isCurrentMonth ? 'bg-white' : 'bg-slate-50'}`}>
                  {/* Όλο το κελί πατιέται· οι παραδόσεις είναι ξεχωριστά κουμπιά από πάνω του. */}
                  <button
                    type="button"
                    aria-label={dayLabel}
                    aria-pressed={isSelected}
                    title={dayEvents.length > 0 ? dayEvents.map((e) => e.title).join(', ') : undefined}
                    onClick={() => onSelectDate(day)}
                    className={`absolute inset-0 transition-colors ${isSelected ? 'ring-2 ring-inset ring-laurel-500' : 'hover:bg-slate-900/[0.03]'}`}
                  />
                  <div className="pointer-events-none relative flex min-h-0 flex-1 flex-col gap-1">
                    <div className="flex items-center gap-1.5">
                      <span className={`grid h-6 min-w-6 place-items-center rounded-full px-1 text-sm tabular-nums ${isToday ? 'bg-laurel-600 font-bold text-white' : isCurrentMonth ? 'font-medium text-slate-800' : 'text-slate-400'}`}>
                        {formatNumber(day.getDate())}
                      </span>
                      {isToday && <span className="hidden truncate text-xs font-semibold text-laurel-700 sm:inline">Σήμερα</span>}
                      {hiddenCount > 0 && <span className="ml-auto shrink-0 pr-1 text-xs font-semibold tabular-nums text-slate-600">+{formatNumber(hiddenCount)}</span>}
                    </div>
                    {visibleItems.map((item) => (
                      <DeliveryPill
                        key={item.plan.id}
                        item={item}
                        isSelected={selectedItem?.plan.id === item.plan.id}
                        onClick={() => {
                          onSelectDate(day);
                          onSelectItem?.(item);
                        }}
                      />
                    ))}
                    {dayEvents.length > 0 && dayItems.length < visiblePerDay && (
                      <span className={`mt-auto hidden truncate px-0.5 text-[11px] sm:block ${isCurrentMonth ? 'text-slate-500' : 'text-slate-400'}`}>
                        {dayEvents[0].title}{dayEvents.length > 1 ? ` +${formatNumber(dayEvents.length - 1)}` : ''}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-200 px-4 py-2 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden /> Έτοιμο</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden /> Εν μέρει έτοιμο</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-1.5 w-1.5 rounded-full bg-slate-400" aria-hidden /> Στην παραγωγή</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm bg-red-100" aria-hidden /> Εκπρόθεσμο</span>
          </p>
        </>
      )}
    </section>
  );
}
