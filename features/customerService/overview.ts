import type { ConsignmentLine, RepairStatus } from '../../types';
import { isRepairClosed, type ConsignmentSummary, type RepairColumnKey } from './serviceBoard';

// ──────────────────────────────────────────────
//  Εικόνα πελάτη (για την αναζήτηση πελατών)
// ──────────────────────────────────────────────

export interface CustomerServiceStats {
  /** Τεμάχια που βρίσκονται τώρα στον πελάτη. */
  piecesOut: number;
  /** Ανοιχτές Παρακαταθήκες (προς παράδοση ή στον πελάτη). */
  openConsignments: number;
  consignmentDue: number;
  overdue: number;
  openRepairs: number;
  readyRepairs: number;
  repairDue: number;
}

export const EMPTY_CUSTOMER_STATS: CustomerServiceStats = {
  piecesOut: 0, openConsignments: 0, consignmentDue: 0, overdue: 0, openRepairs: 0, readyRepairs: 0, repairDue: 0,
};

export function buildCustomerServiceStats(
  consignments: Array<{ customerId: string; status: string; summary: ConsignmentSummary }>,
  repairs: Array<{ customerId: string; status: RepairStatus; archived: boolean; outstanding: number }>,
): Map<string, CustomerServiceStats> {
  const map = new Map<string, CustomerServiceStats>();
  const get = (id: string) => {
    let stats = map.get(id);
    if (!stats) { stats = { ...EMPTY_CUSTOMER_STATS }; map.set(id, stats); }
    return stats;
  };
  for (const { customerId, status, summary } of consignments) {
    const stats = get(customerId);
    if (status === 'active' || status === 'partially_settled') stats.piecesOut += summary.pending;
    if (['draft', 'pending_handoff', 'active', 'partially_settled'].includes(status)) stats.openConsignments += 1;
    stats.consignmentDue += summary.due;
    if (summary.overdue) stats.overdue += 1;
  }
  for (const repair of repairs) {
    if (repair.archived) continue;
    const stats = get(repair.customerId);
    stats.repairDue += repair.outstanding;
    if (isRepairClosed(repair)) continue;
    stats.openRepairs += 1;
    if (repair.status === 'ready_for_return') stats.readyRepairs += 1;
  }
  return map;
}

// ──────────────────────────────────────────────
//  Πρόοδος Παρακαταθήκης
// ──────────────────────────────────────────────

export interface ConsignmentProgress {
  total: number;
  sold: number;
  returned: number;
  pending: number;
}

export function consignmentProgress(lines: Array<Pick<ConsignmentLine, 'quantity' | 'sold_quantity' | 'returned_quantity' | 'pending_quantity'>>): ConsignmentProgress {
  return lines.reduce<ConsignmentProgress>((sum, line) => ({
    total: sum.total + Number(line.quantity || 0),
    sold: sum.sold + Number(line.sold_quantity || 0),
    returned: sum.returned + Number(line.returned_quantity || 0),
    pending: sum.pending + Number(line.pending_quantity || 0),
  }), { total: 0, sold: 0, returned: 0, pending: 0 });
}

// ──────────────────────────────────────────────
//  Διαδρομή επισκευής
// ──────────────────────────────────────────────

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
