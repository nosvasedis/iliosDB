import type { Consignment, ConsignmentEvent, ConsignmentLine, ConsignmentReturn, ConsignmentSettlement } from '../../types';
import { consignmentColumn, summarizeConsignment, type ConsignmentColumnKey, type ConsignmentSummary } from './board';
import { consignmentUnitPrice } from './pricing';
import type { ConsignmentData } from './types';

/** Ένα δελτίο παρακαταθήκης με ό,τι έχει συμβεί στα τεμάχιά του. */
export interface ConsignmentBundle {
  entry: Consignment;
  lines: ConsignmentLine[];
  settlements: ConsignmentSettlement[];
  returns: ConsignmentReturn[];
  summary: ConsignmentSummary;
}

function groupBy<T>(items: T[], keyOf: (item: T) => string | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    if (!key) continue;
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key, [item]);
  }
  return groups;
}

type BundleSource = Pick<ConsignmentData, 'consignments' | 'consignmentLines' | 'consignmentSettlements' | 'consignmentReturns'>;

export function bundleConsignments(data: BundleSource | undefined, now: Date = new Date()): ConsignmentBundle[] {
  if (!data) return [];
  const parentOfLine = new Map(data.consignmentLines.map((line) => [line.id, line.consignment_id]));
  const lines = groupBy(data.consignmentLines, (line) => line.consignment_id);
  const settlements = groupBy(data.consignmentSettlements, (item) => parentOfLine.get(item.consignment_line_id));
  const returns = groupBy(data.consignmentReturns, (item) => parentOfLine.get(item.consignment_line_id));
  return data.consignments.map((entry) => {
    const own = { lines: lines.get(entry.id) || [], settlements: settlements.get(entry.id) || [], returns: returns.get(entry.id) || [] };
    return { entry, ...own, summary: summarizeConsignment(entry, own.lines, own.settlements, own.returns, now) };
  });
}

export interface ConsignmentSaleOption {
  id: string;
  customerId: string;
  sku: string;
  variantSuffix: string;
  sizeInfo: string;
  soldAt: string;
}

/** Ό,τι έχει αγοράσει κάθε πελάτης μέσα από παρακαταθήκη. */
export function consignmentSales(data: BundleSource | undefined): ConsignmentSaleOption[] {
  if (!data) return [];
  const lines = new Map(data.consignmentLines.map((line) => [line.id, line]));
  const parents = new Map(data.consignments.map((entry) => [entry.id, entry]));
  return data.consignmentSettlements.flatMap((settlement) => {
    const line = settlement.status === 'reversed' ? undefined : lines.get(settlement.consignment_line_id);
    const parent = line && parents.get(line.consignment_id);
    return line && parent
      ? [{ id: settlement.id, customerId: parent.customer_id, sku: line.product_sku, variantSuffix: line.variant_suffix || '', sizeInfo: line.size_info || '', soldAt: settlement.sold_at }]
      : [];
  });
}

export const isAtCustomer = (bundle: Pick<ConsignmentBundle, 'entry'>): boolean => ['active', 'partially_settled'].includes(bundle.entry.status);

/** Ο λογαριασμός ενός πελάτη: όλα τα δελτία του μαζί. */
export interface ConsignmentAccount {
  customerId: string;
  /** Δελτία που τρέχουν: πρώτα όσα ζητούν κάτι. */
  open: ConsignmentBundle[];
  closed: ConsignmentBundle[];
  /** Τεμάχια που κρατά τώρα και η αξία τους. */
  pieces: number;
  value: number;
  cost: number;
  due: number;
  paid: number;
  waitingHandoff: number;
  returnsToCheck: number;
  overdue: boolean;
  dueSoon: boolean;
  /** Ο πιο κοντινός επανέλεγχος. */
  nextReview: string | null;
}

const OPEN_ORDER: Record<ConsignmentColumnKey, number> = { handoff: 1, at_customer: 0, to_collect: 2, closed: 3 };

export function buildConsignmentAccounts(bundles: ConsignmentBundle[]): ConsignmentAccount[] {
  return [...groupBy(bundles, (bundle) => bundle.entry.customer_id)].map(([customerId, own]) => {
    const stage = (bundle: ConsignmentBundle) => consignmentColumn(bundle.entry, bundle.summary);
    const open = own.filter((bundle) => stage(bundle) !== 'closed').sort((a, b) => Number(b.summary.overdue) - Number(a.summary.overdue)
      || OPEN_ORDER[stage(a)] - OPEN_ORDER[stage(b)]
      || (a.entry.review_due_at || '').localeCompare(b.entry.review_due_at || ''));
    const held = own.filter(isAtCustomer);
    const sum = (list: ConsignmentBundle[], pick: (bundle: ConsignmentBundle) => number) => list.reduce((total, bundle) => total + pick(bundle), 0);
    return {
      customerId,
      open,
      closed: own.filter((bundle) => stage(bundle) === 'closed').sort((a, b) => b.entry.created_at.localeCompare(a.entry.created_at)),
      pieces: sum(held, (bundle) => bundle.summary.pending),
      value: sum(held, (bundle) => bundle.summary.value),
      cost: sum(held, (bundle) => bundle.summary.cost),
      due: sum(own, (bundle) => bundle.summary.due),
      paid: sum(own, (bundle) => bundle.settlements.reduce((total, item) => total + (item.status === 'reversed' ? 0 : Number(item.paid_amount || 0)), 0)),
      waitingHandoff: open.filter((bundle) => stage(bundle) === 'handoff').length,
      returnsToCheck: sum(own, (bundle) => bundle.summary.openReturns),
      overdue: own.some((bundle) => bundle.summary.overdue),
      dueSoon: own.some((bundle) => bundle.summary.dueSoon),
      nextReview: held.filter((bundle) => bundle.summary.pending > 0 && bundle.entry.review_due_at).map((bundle) => String(bundle.entry.review_due_at)).sort()[0] ?? null,
    };
  });
}

export const ACCOUNT_FILTERS = ['open', 'review', 'due', 'handoff', 'closed'] as const;
export type AccountFilter = (typeof ACCOUNT_FILTERS)[number];

export function accountMatches(account: ConsignmentAccount, filter: AccountFilter): boolean {
  switch (filter) {
    case 'review': return account.overdue || account.dueSoon;
    case 'due': return account.due > 0;
    case 'handoff': return account.waitingHandoff > 0 || account.returnsToCheck > 0;
    case 'closed': return account.open.length === 0;
    default: return account.open.length > 0;
  }
}

/** Πρώτα όσοι έχουν περασμένο επανέλεγχο, μετά όσοι κρατούν τη μεγαλύτερη αξία. */
export function sortAccounts(accounts: ConsignmentAccount[]): ConsignmentAccount[] {
  return [...accounts].sort((a, b) => Number(b.overdue) - Number(a.overdue) || (b.value + b.due) - (a.value + a.due) || b.closed.length - a.closed.length);
}

/** Ένας κωδικός που βρίσκεται έξω και ποιοι τον κρατούν. */
export interface PlacedPiece {
  key: string;
  sku: string;
  variantSuffix: string;
  pieces: number;
  value: number;
  holders: Array<{ lineId: string; consignmentId: string; customerId: string; code: string; sizeInfo: string; quantity: number; unitPrice: number; since: string | null }>;
}

export function placedPieces(bundles: ConsignmentBundle[]): PlacedPiece[] {
  const map = new Map<string, PlacedPiece>();
  for (const bundle of bundles) {
    if (!isAtCustomer(bundle)) continue;
    for (const line of bundle.lines) {
      const quantity = Number(line.pending_quantity || 0);
      if (quantity <= 0) continue;
      const key = `${line.product_sku}|${line.variant_suffix || ''}`;
      const piece = map.get(key) || { key, sku: line.product_sku, variantSuffix: line.variant_suffix || '', pieces: 0, value: 0, holders: [] };
      const unitPrice = consignmentUnitPrice(line);
      piece.pieces += quantity;
      piece.value += quantity * unitPrice;
      piece.holders.push({ lineId: line.id, consignmentId: bundle.entry.id, customerId: bundle.entry.customer_id, code: bundle.entry.code, sizeInfo: line.size_info || '', quantity, unitPrice, since: bundle.entry.handed_off_at || null });
      map.set(key, piece);
    }
  }
  return [...map.values()].sort((a, b) => b.pieces - a.pieces || a.key.localeCompare(b.key));
}

export const eventsOf = (events: ConsignmentEvent[] | undefined, consignmentId: string): ConsignmentEvent[] =>
  (events || []).filter((event) => event.consignment_id === consignmentId).sort((a, b) => b.created_at.localeCompare(a.created_at));
