import { getPlanDeadlineTimestamp } from './deliveryScheduling';
import { isInternalOrder } from './orderCustomer';
import { BatchStageHistoryEntry, Order, OrderDeliveryPlan, ProductionBatch, ProductionStage, ProductionTimingStatus } from '../types';

const ONE_HOUR_MS = 1000 * 60 * 60;
const ONE_MINUTE_MS = 1000 * 60;

const REMINDER_SNOOZE_PREFIX = 'ilios.production.reminder.snooze';
const REMINDER_SEEN_PREFIX = 'ilios.production.reminder.seen';

/** Working days (Monday to Friday) a batch may stay in a stage when nothing else is waiting there. */
export interface ProductionStageTimingThresholds {
  attentionDays: number;
  delayedDays: number;
  criticalDays: number;
  /** Pieces the bench gets through in one working day; more pieces in the queue give everyone more time. */
  piecesPerDay: number;
}

export const PRODUCTION_STAGE_TIMING_RULES: Partial<Record<ProductionStage, ProductionStageTimingThresholds>> = {
  [ProductionStage.Waxing]: { attentionDays: 6, delayedDays: 9, criticalDays: 14, piecesPerDay: 20 },
  [ProductionStage.Casting]: { attentionDays: 5, delayedDays: 8, criticalDays: 12, piecesPerDay: 40 },
  [ProductionStage.Setting]: { attentionDays: 7, delayedDays: 10, criticalDays: 15, piecesPerDay: 10 },
  [ProductionStage.Polishing]: { attentionDays: 6, delayedDays: 9, criticalDays: 14, piecesPerDay: 20 },
  [ProductionStage.Assembly]: { attentionDays: 4, delayedDays: 7, criticalDays: 11, piecesPerDay: 15 },
  [ProductionStage.Labeling]: { attentionDays: 3, delayedDays: 5, criticalDays: 8, piecesPerDay: 40 },
};

/** A very long queue never postpones a warning by more than this many working days. */
const MAX_QUEUE_DAYS = 20;
/** A promised delivery this close always deserves a look. */
const DELIVERY_SOON_DAYS = 3;
/** With at least this much time before the promised delivery, a slow batch is a warning, not a delay. */
const DELIVERY_FAR_DAYS = 10;

export function formatGreekDurationFromMs(durationMs: number): string {
  const safeDuration = Math.max(0, durationMs);
  const totalMinutes = Math.floor(safeDuration / ONE_MINUTE_MS);
  const totalHours = Math.floor(safeDuration / ONE_HOUR_MS);
  const days = Math.floor(totalHours / 24);
  const hours = totalHours % 24;
  const minutes = totalMinutes % 60;

  if (days > 0) {
    return hours > 0 ? `${days}ημ ${hours}ω` : `${days}ημ`;
  }

  if (totalHours > 0) {
    return minutes > 0 ? `${totalHours}ω ${minutes}λ` : `${totalHours}ω`;
  }

  return `${Math.max(1, totalMinutes)}λ`;
}

export function formatGreekDurationFromHours(hours: number): string {
  return formatGreekDurationFromMs(Math.max(0, hours) * ONE_HOUR_MS);
}

export function getProductionTimingStatusLabel(status: ProductionTimingStatus): string {
  switch (status) {
    case 'attention':
      return 'Θέλει προσοχή';
    case 'delayed':
      return 'Εκτός ορίου';
    case 'critical':
      return 'Κρίσιμη καθυστέρηση';
    default:
      return 'Εντός ορίου';
  }
}

export function getProductionTimingStatusClasses(status: ProductionTimingStatus): string {
  switch (status) {
    case 'attention':
      return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'delayed':
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case 'critical':
      return 'bg-red-50 text-red-700 border-red-200';
    default:
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  }
}

export function buildBatchStageHistoryLookup(entries: BatchStageHistoryEntry[] | undefined | null): Map<string, BatchStageHistoryEntry[]> {
  const lookup = new Map<string, BatchStageHistoryEntry[]>();
  (entries || []).forEach((entry) => {
    const existing = lookup.get(entry.batch_id);
    if (existing) {
      existing.push(entry);
    } else {
      lookup.set(entry.batch_id, [entry]);
    }
  });

  lookup.forEach((historyEntries) => {
    historyEntries.sort((a, b) => new Date(a.moved_at).getTime() - new Date(b.moved_at).getTime());
  });

  return lookup;
}

export function getStageEnteredAt(
  batch: Pick<ProductionBatch, 'id' | 'current_stage' | 'created_at'>,
  historyEntries: BatchStageHistoryEntry[] | undefined | null,
): string {
  const matchingEntry = [...(historyEntries || [])]
    .reverse()
    .find((entry) => entry.to_stage === batch.current_stage);

  return matchingEntry?.moved_at || batch.created_at;
}

const startOfLocalDay = (ms: number): number => {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

const nextLocalDay = (ms: number): number => {
  const date = new Date(ms);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
};

/** Elapsed time in working days, without Saturdays and Sundays; negative when `toMs` comes first. */
export function workingDaysBetween(fromMs: number, toMs: number): number {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 0;
  if (toMs < fromMs) return -workingDaysBetween(toMs, fromMs);
  let total = 0;
  let cursor = fromMs;
  while (cursor < toMs) {
    const dayEnd = nextLocalDay(cursor);
    const weekday = new Date(cursor).getDay();
    if (weekday !== 0 && weekday !== 6) {
      total += (Math.min(dayEnd, toMs) - cursor) / (dayEnd - startOfLocalDay(cursor));
    }
    cursor = dayEnd;
  }
  return total;
}

type TimedBatch = Pick<ProductionBatch, 'id' | 'current_stage' | 'created_at'>
  & Partial<Pick<ProductionBatch, 'order_id' | 'quantity' | 'priority' | 'on_hold' | 'workflow_kind' | 'customer_name'>>;
type OrderOwner = Pick<Order, 'id' | 'customer_id' | 'customer_name'>;

/** What a batch has to be compared with: the pieces queued with it and the date promised to the customer. */
export interface ProductionTimingContext {
  queuedPieces: (stage: ProductionStage, enteredMs: number) => number;
  dueByOrderId: Map<string, number>;
  /** Made for ourselves with no date set: nobody is waiting, so they are never late. */
  isUndatedInternal: (batch: TimedBatch) => boolean;
}

function planDueMs(plan: OrderDeliveryPlan): number | null {
  if (!plan.target_at && !plan.window_end && !plan.window_start) return null;
  const ms = getPlanDeadlineTimestamp(plan);
  return Number.isFinite(ms) ? ms : null;
}

export function buildProductionTimingContext(params: {
  batches: TimedBatch[] | undefined | null;
  historyLookup: Map<string, BatchStageHistoryEntry[]>;
  plans?: OrderDeliveryPlan[] | null;
  orders?: readonly OrderOwner[] | null;
}): ProductionTimingContext {
  const dueByOrderId = new Map<string, number>();
  (params.plans || []).forEach((plan) => {
    if (plan.plan_status !== 'active') return;
    const due = planDueMs(plan);
    if (due === null) return;
    const current = dueByOrderId.get(plan.order_id);
    if (current === undefined || due < current) dueByOrderId.set(plan.order_id, due);
  });
  const internalOrderIds = new Set((params.orders || []).filter(isInternalOrder).map((order) => order.id));
  const isUndatedInternal = (batch: TimedBatch) => !!batch.order_id && !dueByOrderId.has(batch.order_id)
    && (internalOrderIds.has(batch.order_id) || isInternalOrder({ customer_name: batch.customer_name }));

  const stays = new Map<ProductionStage, Array<{ entered: number; left: number; pieces: number }>>();
  (params.batches || []).forEach((batch) => {
    // Customers go first, so our own undated work does not lengthen their queue.
    if (isUndatedInternal(batch)) return;
    const add = (stage: ProductionStage, entered: number, left: number) => {
      if (!PRODUCTION_STAGE_TIMING_RULES[stage] || !Number.isFinite(entered)) return;
      const list = stays.get(stage);
      const stay = { entered: startOfLocalDay(entered), left, pieces: batch.quantity || 0 };
      if (list) list.push(stay);
      else stays.set(stage, [stay]);
    };
    const history = params.historyLookup.get(batch.id) || [];
    // Finished stays count too: work done since a batch joined the queue explains why it had to wait.
    history.forEach((entry, index) => {
      const next = history[index + 1];
      if (next && entry.to_stage !== next.to_stage) {
        add(entry.to_stage, new Date(entry.moved_at).getTime(), new Date(next.moved_at).getTime());
      }
    });
    if (!batch.on_hold) add(batch.current_stage, new Date(getStageEnteredAt(batch, history)).getTime(), Infinity);
  });

  const cache = new Map<string, number>();
  return {
    dueByOrderId,
    isUndatedInternal,
    // Only what came in the same day or earlier: an order sent later must not hide a real delay.
    queuedPieces: (stage, enteredMs) => {
      const day = startOfLocalDay(enteredMs);
      const key = `${stage}|${day}`;
      const known = cache.get(key);
      if (known !== undefined) return known;
      const pieces = (stays.get(stage) || [])
        .reduce((sum, stay) => sum + (stay.entered <= day && stay.left > day ? stay.pieces : 0), 0);
      cache.set(key, pieces);
      return pieces;
    },
  };
}

const formatDays = (days: number): string => {
  const whole = Math.floor(days);
  return whole === 1 ? '1 εργάσιμη' : `${whole} εργάσιμες`;
};

export function getProductionTimingInfo(
  batch: TimedBatch,
  historyEntries: BatchStageHistoryEntry[] | undefined | null,
  nowMs = Date.now(),
  context?: ProductionTimingContext | null,
) {
  const stageEnteredAt = getStageEnteredAt(batch, historyEntries);
  const stageEnteredMs = new Date(stageEnteredAt).getTime();
  const timeInStageHours = Math.max(0, Math.floor((nowMs - stageEnteredMs) / ONE_HOUR_MS));
  const reminderKey = [batch.id, batch.current_stage, stageEnteredAt].join('::');
  const thresholds = PRODUCTION_STAGE_TIMING_RULES[batch.current_stage];

  let timingStatus: ProductionTimingStatus = 'normal';
  let timingReason = '';
  // Repairs follow the date agreed on their own page.
  if (thresholds && context?.isUndatedInternal(batch)) {
    timingReason = 'Εσωτερική παραγγελία χωρίς ημερομηνία παράδοσης: δεν μετράει στις καθυστερήσεις';
  } else if (thresholds && batch.workflow_kind !== 'repair') {
    const queued = context?.queuedPieces(batch.current_stage, stageEnteredMs) ?? 0;
    const queueDays = batch.priority === 'High'
      ? 0
      : Math.min(MAX_QUEUE_DAYS, Math.floor(queued / thresholds.piecesPerDay));
    const worked = Math.max(0, workingDaysBetween(stageEnteredMs, nowMs));
    if (worked >= thresholds.criticalDays + queueDays) timingStatus = 'critical';
    else if (worked >= thresholds.delayedDays + queueDays) timingStatus = 'delayed';
    else if (worked >= thresholds.attentionDays + queueDays) timingStatus = 'attention';
    timingReason = `${formatDays(worked)} στο στάδιο, όριο ${thresholds.delayedDays + queueDays}`;
    if (queueDays > 0) timingReason += ` (${queued} τεμ. στη σειρά)`;

    const due = batch.order_id ? context?.dueByOrderId.get(batch.order_id) : undefined;
    if (due !== undefined) {
      const daysLeft = workingDaysBetween(nowMs, due);
      if (startOfLocalDay(due) < startOfLocalDay(nowMs)) {
        if (timingStatus !== 'critical') timingStatus = 'delayed';
        timingReason += ' · πέρασε η ημερομηνία παράδοσης';
      } else if (daysLeft <= DELIVERY_SOON_DAYS) {
        if (timingStatus === 'normal') timingStatus = 'attention';
        timingReason += ' · η παράδοση πλησιάζει';
      } else if (daysLeft >= DELIVERY_FAR_DAYS && (timingStatus === 'delayed' || timingStatus === 'critical')) {
        timingStatus = 'attention';
        timingReason += ` · ${formatDays(daysLeft)} ως την παράδοση`;
      }
    }
  }

  return {
    stageEnteredAt,
    timeInStageHours,
    timingStatus,
    timingReason,
    timingLabel: formatGreekDurationFromHours(timeInStageHours),
    reminderKey,
    isDelayed: timingStatus === 'delayed' || timingStatus === 'critical',
  };
}

export type ProductionTimingInfo = ReturnType<typeof getProductionTimingInfo>;

/** One verdict per batch, the same on every screen. */
export function buildBatchTimingMap(params: {
  batches: TimedBatch[] | undefined | null;
  history: BatchStageHistoryEntry[] | undefined | null;
  plans?: OrderDeliveryPlan[] | null;
  orders?: readonly OrderOwner[] | null;
  now?: number;
}): Map<string, ProductionTimingInfo> {
  const historyLookup = buildBatchStageHistoryLookup(params.history);
  const context = buildProductionTimingContext({ batches: params.batches, historyLookup, plans: params.plans, orders: params.orders });
  return new Map((params.batches || []).map((batch) => [
    batch.id,
    getProductionTimingInfo(batch, historyLookup.get(batch.id), params.now ?? Date.now(), context),
  ]));
}

export function isReminderSnoozed(reminderKey: string): boolean {
  try {
    return localStorage.getItem(`${REMINDER_SNOOZE_PREFIX}:${reminderKey}`) === '1';
  } catch {
    return false;
  }
}

export function snoozeReminder(reminderKey: string): void {
  try {
    localStorage.setItem(`${REMINDER_SNOOZE_PREFIX}:${reminderKey}`, '1');
  } catch {
    // Ignore localStorage failures.
  }
}

export function hasSeenCriticalReminder(reminderKey: string): boolean {
  try {
    return localStorage.getItem(`${REMINDER_SEEN_PREFIX}:${reminderKey}`) === '1';
  } catch {
    return false;
  }
}

export function markCriticalReminderSeen(reminderKey: string): void {
  try {
    localStorage.setItem(`${REMINDER_SEEN_PREFIX}:${reminderKey}`, '1');
  } catch {
    // Ignore localStorage failures.
  }
}
