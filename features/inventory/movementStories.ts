import { getInventoryOperationLabel } from './greek';
import type { InventoryEvent } from './types';

/**
 * The ledger keeps one line per balance that changed. People remember it differently: «on Monday two
 * pieces came back from a customer». These helpers turn the first into the second.
 */
export type MovementDirection = 'in' | 'out' | 'move' | 'hold';

export interface InventoryMovement {
  id: string;
  /** The line to open or reverse. For a move, the half that arrived. */
  event: InventoryEvent;
  direction: MovementDirection;
  /** Pieces, never negative. */
  quantity: number;
  /** Set when pieces changed place. */
  from?: string;
  to?: string;
}

export interface MovementStory {
  id: string;
  title: string;
  direction: MovementDirection;
  from?: string;
  to?: string;
  quantity: number;
  /** Cancelled later, so it no longer counts. */
  reversed: boolean;
  movements: InventoryMovement[];
}

export interface MovementDay {
  /** Local calendar day, `2026-12-23`. */
  day: string;
  stories: MovementStory[];
}

const TITLES: Record<string, string> = {
  adjustment: 'Διόρθωση',
  stock_count: 'Απογραφή',
  manual_stock_increase: 'Νέα τεμάχια',
  transfer: 'Αλλαγή αποθήκης',
  supplier_receipt: 'Παραλαβή από προμηθευτή',
  shipment_issue: 'Αποστολή σε πελάτη',
  shipment_reversal: 'Ακύρωση αποστολής',
  opening_reconciliation: 'Αρχικό υπόλοιπο',
  movement_reversal: 'Ακύρωση κίνησης',
  order_reservation: 'Κράτηση για παραγγελία',
  reservation_release: 'Τέλος κράτησης',
  consignment_handoff: 'Παράδοση σε πελάτη',
  consignment_direct: 'Παράδοση σε πελάτη',
  consignment_sale: 'Πώληση από παρακαταθήκη',
  consignment_return: 'Επιστροφή από πελάτη',
  consignment_restock: 'Επιστροφή στο απόθεμα',
};

export const movementTitle = (operationType: string): string =>
  TITLES[operationType] || TITLES[operationType.replace(/_(in|out)$/, '')] || getInventoryOperationLabel(operationType);

/** The two halves of a transfer are told as one: from here to there. */
export function pairInventoryMovements(events: InventoryEvent[], { withHolds = false }: { withHolds?: boolean } = {}): InventoryMovement[] {
  const halfKey = (event: InventoryEvent) => [event.transferGroupId, event.productSku, event.variantSuffix, event.sizeInfo, Math.abs(event.onHandDelta)].join('|');
  const halves = new Map<string, InventoryEvent[]>();
  events.forEach((event) => {
    if (!event.transferGroupId || event.onHandDelta === 0) return;
    const key = halfKey(event);
    halves.set(key, [...(halves.get(key) || []), event]);
  });
  const told = new Set<string>();
  const result: InventoryMovement[] = [];
  events.forEach((event) => {
    if (told.has(event.id)) return;
    if (event.onHandDelta === 0) {
      if (withHolds) result.push({ id: event.id, event, direction: 'hold', quantity: Math.abs(event.reservedDelta) });
      return;
    }
    const pair = event.transferGroupId ? halves.get(halfKey(event)) || [] : [];
    const other = pair.length === 2 ? pair.find((half) => half.onHandDelta === -event.onHandDelta) : undefined;
    if (!other) {
      result.push({ id: event.id, event, direction: event.onHandDelta > 0 ? 'in' : 'out', quantity: Math.abs(event.onHandDelta) });
      return;
    }
    told.add(other.id);
    const [out, into] = event.onHandDelta < 0 ? [event, other] : [other, event];
    result.push({ id: event.id, event: into, direction: 'move', from: out.warehouseId, to: into.warehouseId, quantity: into.onHandDelta });
  });
  return result;
}

const localDay = (value: string) => {
  const date = new Date(value);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
};

/** Same day, same act, same way: one story, however many codes it moved. Newest first, as given. */
export function groupMovementStories(movements: InventoryMovement[], isReversed: (movement: InventoryMovement) => boolean = () => false, maxStories = Infinity): MovementDay[] {
  const days: MovementDay[] = [];
  const stories = new Map<string, MovementStory>();
  for (const movement of movements) {
    const day = localDay(movement.event.createdAt);
    const title = movementTitle(movement.event.operationType);
    const reversed = isReversed(movement);
    const from = movement.from ?? (movement.direction === 'out' ? movement.event.warehouseId : undefined);
    const to = movement.to ?? (movement.direction === 'out' ? undefined : movement.event.warehouseId);
    const id = [day, title, movement.direction, from, to, reversed].join('|');
    const known = stories.get(id);
    if (known) {
      known.quantity += movement.quantity;
      known.movements.push(movement);
      continue;
    }
    // Older lines may still belong to a story that is already told.
    if (stories.size >= maxStories) continue;
    const story: MovementStory = { id, title, direction: movement.direction, from, to, quantity: movement.quantity, reversed, movements: [movement] };
    stories.set(id, story);
    const last = days.find((entry) => entry.day === day);
    if (last) last.stories.push(story);
    else days.push({ day, stories: [story] });
  }
  return days;
}

export function movementDayLabel(day: string, now = new Date()): string {
  const [year, month, date] = day.split('-').map(Number);
  const value = new Date(year, month - 1, date);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const distance = Math.round((today.getTime() - value.getTime()) / 86_400_000);
  if (distance === 0) return 'Σήμερα';
  if (distance === 1) return 'Χθες';
  return value.toLocaleDateString('el-GR', { weekday: distance < 7 ? 'long' : undefined, day: 'numeric', month: 'long', ...(year === now.getFullYear() ? {} : { year: 'numeric' }) });
}
