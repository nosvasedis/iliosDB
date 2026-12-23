import type { RepairCharge, RepairItem, RepairStatus } from '../../types';

export type RepairColumnKey = 'received' | 'production' | 'quality' | 'ready' | 'on_hold' | 'history';

export const CLOSED_REPAIR_STATUSES = ['delivered', 'irreparable', 'cancelled'] as const;

export function isRepairClosed(item: Pick<RepairItem, 'status'>): boolean {
  return (CLOSED_REPAIR_STATUSES as readonly string[]).includes(item.status);
}

export function repairColumn(item: Pick<RepairItem, 'status'>, hasLiveBatch = false, batchOnHold = false): RepairColumnKey {
  if (isRepairClosed(item)) return 'history';
  if (item.status === 'on_hold' || batchOnHold) return 'on_hold';
  if (item.status === 'quality_check') return 'quality';
  if (item.status === 'ready_for_return') return 'ready';
  if (item.status === 'in_production' || hasLiveBatch) return 'production';
  return 'received';
}

export type RepairNextAction = 'send-to-production' | 'open-production' | 'quality' | 'deliver' | 'resume' | 'rework' | null;

export function nextRepairAction(item: Pick<RepairItem, 'status'>, hasLiveBatch: boolean, batchOnHold = false): RepairNextAction {
  if (item.status === 'delivered') return 'rework';
  if (isRepairClosed(item)) return null;
  if (item.status === 'on_hold' || batchOnHold) return 'resume';
  if (item.status === 'quality_check') return 'quality';
  if (item.status === 'ready_for_return') return 'deliver';
  if (hasLiveBatch) return 'open-production';
  return 'send-to-production';
}

export function repairOutstanding(charge?: Pick<RepairCharge, 'charge_type' | 'amount' | 'paid_amount'> | null): number {
  if (!charge || charge.charge_type !== 'chargeable') return 0;
  return Math.max(0, Number(charge.amount || 0) - Number(charge.paid_amount || 0));
}

export const REPAIR_STEPS = [
  { key: 'received', label: 'Παραλαβή' },
  { key: 'production', label: 'Παραγωγή' },
  { key: 'quality', label: 'Έλεγχος' },
  { key: 'ready', label: 'Έτοιμη' },
  { key: 'delivered', label: 'Παράδοση' },
] as const;

/** Θέση στη διαδρομή (0–4). Σε αναμονή: μένει στο στάδιο που διακόπηκε. */
export function repairStepIndex(column: RepairColumnKey, status: RepairStatus, hasLiveBatch: boolean): number {
  if (status === 'delivered') return 4;
  switch (column) {
    case 'received': return 0;
    case 'production': return 1;
    case 'quality': return 2;
    case 'ready': return 3;
    case 'on_hold': return hasLiveBatch ? 1 : 0;
    default: return 0;
  }
}
