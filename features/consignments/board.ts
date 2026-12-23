import type { Consignment, ConsignmentLine, ConsignmentReturn, ConsignmentSettlement } from '../../types';
import { consignmentSaleTotal } from './pricing';

export type ConsignmentColumnKey = 'handoff' | 'at_customer' | 'to_collect' | 'closed';

export interface ConsignmentSummary {
  pending: number;
  value: number;
  cost: number;
  due: number;
  openReturns: number;
  overdue: boolean;
  dueSoon: boolean;
}

function todayIso(now: Date): string {
  const local = new Date(now);
  local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
  return local.toISOString().slice(0, 10);
}

export function summarizeConsignment(
  entry: Pick<Consignment, 'status' | 'review_due_at'>,
  lines: ConsignmentLine[],
  settlements: ConsignmentSettlement[],
  returns: ConsignmentReturn[],
  now: Date = new Date(),
): ConsignmentSummary {
  const pending = lines.reduce((sum, line) => sum + Number(line.pending_quantity || 0), 0);
  const live = settlements.filter((item) => item.status !== 'reversed');
  const today = todayIso(now);
  const soon = new Date(now);
  soon.setDate(soon.getDate() + 7);
  const review = (entry.review_due_at || '').slice(0, 10);
  const open = ['active', 'partially_settled'].includes(entry.status);
  return {
    pending,
    value: lines.reduce((sum, line) => sum + consignmentSaleTotal(line, Number(line.pending_quantity || 0), settlements), 0),
    cost: lines.reduce((sum, line) => sum + Number(line.pending_quantity || 0) * Number(line.locked_unit_cost || 0), 0),
    due: live.reduce((sum, item) => sum + Math.max(0, Number(item.total_amount || 0) - Number(item.paid_amount || 0)), 0),
    openReturns: returns.filter((item) => item.status === 'inspection').length,
    overdue: open && pending > 0 && !!review && review < today,
    dueSoon: open && pending > 0 && !!review && review >= today && review <= todayIso(soon),
  };
}

export function consignmentColumn(
  entry: Pick<Consignment, 'status'>,
  summary: Pick<ConsignmentSummary, 'pending' | 'due' | 'openReturns'>,
): ConsignmentColumnKey {
  if (entry.status === 'draft' || entry.status === 'pending_handoff') return 'handoff';
  if (entry.status === 'completed' || entry.status === 'cancelled') {
    return summary.due > 0 || summary.openReturns > 0 ? 'to_collect' : 'closed';
  }
  if (summary.pending > 0) return 'at_customer';
  return summary.due > 0 || summary.openReturns > 0 ? 'to_collect' : 'closed';
}

export type ConsignmentNextAction = 'handoff' | 'settle' | 'collect' | 'route-return' | null;

export function nextConsignmentAction(
  entry: Pick<Consignment, 'status'>,
  summary: Pick<ConsignmentSummary, 'pending' | 'due' | 'openReturns'>,
): ConsignmentNextAction {
  if (entry.status === 'pending_handoff' || entry.status === 'draft') return 'handoff';
  if (entry.status === 'cancelled') return null;
  if (summary.openReturns > 0) return 'route-return';
  if (summary.pending > 0 && ['active', 'partially_settled'].includes(entry.status)) return 'settle';
  if (summary.due > 0) return 'collect';
  return null;
}

export interface SettlementInputRow {
  lineId: string;
  pending: number;
  sold: number;
  returned: number;
  unitPrice: number;
}

export type SettlementStep =
  | { kind: 'sale'; lineId: string; quantity: number; unitPrice: number }
  | { kind: 'return'; lineId: string; quantity: number };

/** Μετατρέπει τον απολογισμό «πουλήθηκαν / επιστράφηκαν» σε διαδοχικές κινήσεις. */
export function buildSettlementSteps(rows: SettlementInputRow[]): { steps: SettlementStep[]; issues: string[] } {
  const steps: SettlementStep[] = [];
  const issues: string[] = [];
  for (const row of rows) {
    const sold = Math.max(0, Math.floor(Number(row.sold) || 0));
    const returned = Math.max(0, Math.floor(Number(row.returned) || 0));
    if (sold + returned > row.pending) {
      issues.push('Πουλημένα και επιστροφές δεν μπορούν να ξεπερνούν τα τεμάχια στον πελάτη.');
      continue;
    }
    if (sold > 0) steps.push({ kind: 'sale', lineId: row.lineId, quantity: sold, unitPrice: Number(row.unitPrice) || 0 });
    if (returned > 0) steps.push({ kind: 'return', lineId: row.lineId, quantity: returned });
  }
  if (steps.length === 0 && issues.length === 0) issues.push('Συμπληρώστε τουλάχιστον μία πώληση ή επιστροφή.');
  return { steps, issues: [...new Set(issues)] };
}

export function extractCreatedConsignmentIds(result: unknown): string[] {
  const list = (result as { consignments?: Array<{ id?: string }> } | null)?.consignments;
  return Array.isArray(list) ? list.map((entry) => entry?.id).filter((id): id is string => typeof id === 'string') : [];
}

export interface TaggedConsignmentOrderLine {
  key: string;
  orderId: string;
  orderLineId: string;
  sku: string;
  variantSuffix: string;
  sizeInfo: string;
  quantity: number;
  unitPrice: number | null;
}

/** Γραμμές παραγγελιών του πελάτη σημειωμένες «Παρακαταθήκη» που δεν έχουν ακόμη καταχωριστεί. */
export function findTaggedConsignmentOrderLines(
  customerId: string,
  orders: Array<{ id: string; customer_id?: string | null; items?: any[] }>,
  existingOrderLineIds: Set<string | null>,
): TaggedConsignmentOrderLine[] {
  if (!customerId) return [];
  return orders
    .filter((order) => order.customer_id === customerId)
    .flatMap((order) => (order.items || [])
      .filter((item: any) => item?.fulfillment_mode === 'consignment' && !existingOrderLineIds.has(item.line_id || null))
      .map((item: any) => ({
        key: `${order.id}:${item.line_id || item.sku}`,
        orderId: order.id,
        orderLineId: item.line_id || '',
        sku: item.sku,
        variantSuffix: item.variant_suffix || '',
        sizeInfo: item.size_info || '',
        quantity: Number(item.quantity) || 1,
        unitPrice: item.price_at_order != null ? Number(item.price_at_order) : null,
      })));
}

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
