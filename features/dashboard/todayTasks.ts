import type { AdminPage } from '../../surfaces/pageIds';
import type { OpenRequest } from '../navigation/openRequest';
import {
  OrderStatus,
  type Customer,
  type LegalOrderLineAllocation,
  type Order,
  type OrderShipment,
  type OrderShipmentItem,
  type ProductionBatch,
} from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { getOrderCustomerName, isInternalOrder, isRetailCustomerOrder } from '../../utils/orderCustomer';
import { formatOrderId } from '../../utils/orderUtils';
import { getProductionStageLabel } from '../../utils/productionStages';
import { getPlanDeadlineTimestamp, startOfDay, type DeliveryAttentionEntry } from '../../utils/deliveryScheduling';
import { DELIVERY_ACTION_LABELS } from '../../utils/deliveryLabels';
import type { ProductionTimingInfo } from '../../utils/productionTiming';
import type { EnrichedDeliveryItem } from '../../types';
import { buildCustomerBalances, buildOrderIncome, resolveOrderSplit } from '../finance/incomeLedger';
import { toIsoDate } from '../finance/financeMath';
import type { FinanceWorkspace } from '../finance/types';
import type { ReadyOrdersSummary } from './dashboardMosaicViewModels';

export type TodayTaskKind = 'delivery' | 'ready' | 'late' | 'overdue' | 'document';

/** One line of «Τι κάνω σήμερα»: what to do, for whom, and where it opens. */
export interface TodayTask {
  id: string;
  kind: TodayTaskKind;
  urgent: boolean;
  title: string;
  detail: string;
  /** Shown only where amounts are visible. */
  amount?: number;
  actionLabel: string;
  page: AdminPage;
  request: OpenRequest;
}

/** The few columns that tell whether a shipment has been invoiced. */
export interface LegalDocumentLink {
  id: string;
  order_id: string | null;
  shipment_id?: string | null;
  /** Trial documents («dev») were never really issued. */
  environment?: string | null;
  order_link_mode?: string | null;
  order_line_allocations?: LegalOrderLineAllocation[] | null;
  document_kind: string;
  status: string;
  issue_date: string;
  counterpart_customer_id: string | null;
  counterpart_vat: string | null;
}

/** Older shipments belong to the archive, not to today. */
export const DOCUMENT_LOOKBACK_DAYS = 45;
const DAY_MS = 86_400_000;
const KIND_ORDER: Record<TodayTaskKind, number> = { delivery: 0, ready: 1, late: 2, overdue: 3, document: 4 };

const shortDate = (value: string | number): string =>
  new Date(value).toLocaleDateString('el-GR', { day: 'numeric', month: 'short' });

const daysAgo = (days: number): string => (days <= 0 ? 'σήμερα' : days === 1 ? 'χθες' : `πριν ${days} ημέρες`);

const digits = (value: string | null | undefined): string => (value || '').replace(/\D/g, '');

function deliveryTasks(attention: DeliveryAttentionEntry[], items: EnrichedDeliveryItem[], now: Date): TodayTask[] {
  const tasks = new Map<string, TodayTask>();
  const today = startOfDay(now).getTime();
  const tomorrow = today + DAY_MS;
  // One line per order: its oldest reminder speaks for the rest.
  attention.forEach(({ item, reminder, urgency }) => {
    if (tasks.has(item.order.id)) return;
    const action = DELIVERY_ACTION_LABELS[reminder.action_type];
    tasks.set(item.order.id, {
      id: `delivery:${item.order.id}`,
      kind: 'delivery',
      urgent: urgency === 'overdue',
      title: getOrderCustomerName(item.order),
      detail: `${action} · ${urgency === 'overdue' ? `από ${shortDate(reminder.trigger_at)}` : 'σήμερα'}`,
      actionLabel: 'Παράδοση',
      page: 'deliveries',
      request: { kind: 'delivery', orderId: item.order.id },
    });
  });
  items.forEach((item) => {
    if (item.plan.plan_status !== 'active' || tasks.has(item.order.id)) return;
    const hasDate = item.plan.target_at || item.plan.window_start;
    const target = getPlanDeadlineTimestamp(item.plan);
    if (!hasDate || !Number.isFinite(target) || target >= tomorrow) return;
    const overdue = target < today;
    tasks.set(item.order.id, {
      id: `delivery:${item.order.id}`,
      kind: 'delivery',
      urgent: overdue,
      title: getOrderCustomerName(item.order),
      detail: overdue ? `Η παράδοση ήταν για ${shortDate(target)}` : 'Παράδοση σήμερα',
      actionLabel: 'Παράδοση',
      page: 'deliveries',
      request: { kind: 'delivery', orderId: item.order.id },
    });
  });
  return [...tasks.values()];
}

function lateTasks(
  batches: ProductionBatch[],
  timing: Map<string, ProductionTimingInfo>,
  orderById: Map<string, Order>,
): TodayTask[] {
  const groups = new Map<string, { batches: ProductionBatch[]; hours: number; critical: boolean }>();
  batches.forEach((batch) => {
    const info = timing.get(batch.id);
    if (!info?.isDelayed || batch.on_hold || !batch.order_id || !orderById.has(batch.order_id)) return;
    const group = groups.get(batch.order_id) || { batches: [], hours: 0, critical: false };
    group.batches.push(batch);
    group.hours = Math.max(group.hours, info.timeInStageHours);
    group.critical = group.critical || info.timingStatus === 'critical';
    groups.set(batch.order_id, group);
  });
  return [...groups.entries()]
    .sort((a, b) => b[1].hours - a[1].hours)
    .map(([orderId, group]) => {
      const stages = [...new Set(group.batches.map((batch) => getProductionStageLabel(batch.current_stage)))];
      return {
        id: `late:${orderId}`,
        kind: 'late' as const,
        urgent: group.critical,
        title: getOrderCustomerName(orderById.get(orderId)!),
        detail: `${formatCount(group.batches.length, 'παρτίδα αργεί', 'παρτίδες αργούν')} · ${stages.join(', ')} · ${Math.floor(group.hours / 24)} ημ.`,
        actionLabel: 'Παραγωγή',
        page: 'orders' as const,
        request: { kind: 'order' as const, id: orderId },
      };
    });
}

function overdueTasks(params: {
  orders: Order[]; shipments: OrderShipment[]; shipmentItems: Parameters<typeof buildOrderIncome>[0]['shipmentItems'];
  customers: Customer[]; finance: FinanceWorkspace; now: Date;
}): TodayTask[] {
  const { finance } = params;
  const agreedDue = new Set(finance.orderBilling.filter((row) => row.due_date).map((row) => row.order_id));
  // Debts are only known from the day collections started being recorded; before that everything looks unpaid.
  const trackedSince = finance.receipts.reduce<string | null>(
    (first, receipt) => (first === null || receipt.received_at < first ? receipt.received_at : first), null,
  )?.slice(0, 10) ?? null;
  if (!trackedSince && agreedDue.size === 0) return [];
  const income = buildOrderIncome({
    orders: params.orders, shipments: params.shipments, shipmentItems: params.shipmentItems, customers: params.customers,
    orderBilling: finance.orderBilling, customerTerms: finance.customerTerms, receipts: finance.receipts, today: toIsoDate(params.now),
  });
  const openBalance = new Map(buildCustomerBalances(income, finance.receipts, params.customers).map((row) => [row.customerId, row.total]));
  return income
    .filter((row) => row.daysOverdue > 0
      && (agreedDue.has(row.order.id) || (!!trackedSince && !!row.lastShippedAt && row.lastShippedAt >= trackedSince))
      && (openBalance.get(row.customerId || `name:${row.customerName}`) ?? 0) > 1)
    .sort((a, b) => b.daysOverdue - a.daysOverdue)
    .map((row) => ({
      id: `overdue:${row.order.id}`,
      kind: 'overdue' as const,
      urgent: row.daysOverdue > 30,
      title: getOrderCustomerName(row.order, row.customerName),
      detail: `Ανεξόφλητη #${formatOrderId(row.order.id)} · έληξε ${daysAgo(row.daysOverdue)}`,
      amount: Math.max(0, row.outstanding.T) + Math.max(0, row.outstanding.X),
      actionLabel: 'Είσπραξη',
      page: 'finance' as const,
      request: { kind: 'receipt' as const, orderId: row.order.id },
    }));
}

const pieceKey = (sku: string, variant?: string | null): string => `${sku}|${variant || ''}`;

/**
 * The shipments that a real document already covers. Each document counts for what it was issued for:
 * its own shipment, the whole order, the chosen pieces, or, when typed by hand, what the customer had received by then.
 */
function findDocumentedShipments(params: {
  shipments: OrderShipment[]; shipmentItems: readonly OrderShipmentItem[]; documents: LegalDocumentLink[];
  orderById: Map<string, Order>; customerById: Map<string, Customer>;
}): Set<string> {
  const covered = new Set<string>();
  const oldestFirst = [...params.shipments].sort((a, b) => a.shipped_at.localeCompare(b.shipped_at));
  const open = () => oldestFirst.filter((shipment) => !covered.has(shipment.id));
  const documents = [...params.documents].sort((a, b) => a.issue_date.localeCompare(b.issue_date));

  documents.forEach((document) => { if (document.shipment_id) covered.add(document.shipment_id); });

  const general = documents.filter((document) => !document.shipment_id);
  general.forEach((document) => {
    if (!document.order_id || document.order_link_mode === 'partial') return;
    oldestFirst.forEach((shipment) => { if (shipment.order_id === document.order_id) covered.add(shipment.id); });
  });

  const pieces = new Map<string, Map<string, number>>();
  params.shipmentItems.forEach((item) => {
    const own = pieces.get(item.shipment_id) || new Map<string, number>();
    const key = pieceKey(item.sku, item.variant_suffix);
    own.set(key, (own.get(key) || 0) + item.quantity);
    pieces.set(item.shipment_id, own);
  });
  const chosen = new Map<string, Map<string, number>>();
  general.forEach((document) => {
    if (!document.order_id || document.order_link_mode !== 'partial') return;
    const pool = chosen.get(document.order_id) || new Map<string, number>();
    (document.order_line_allocations || []).forEach((line) => {
      const key = pieceKey(line.sku, line.variantSuffix);
      pool.set(key, (pool.get(key) || 0) + line.quantity);
    });
    chosen.set(document.order_id, pool);
  });
  open().forEach((shipment) => {
    const pool = chosen.get(shipment.order_id);
    const own = pieces.get(shipment.id);
    if (!pool || !own || ![...own].every(([key, quantity]) => (pool.get(key) || 0) >= quantity)) return;
    own.forEach((quantity, key) => pool.set(key, pool.get(key)! - quantity));
    covered.add(shipment.id);
  });

  // A document typed by hand names the customer but not the order.
  general.forEach((document) => {
    if (document.order_id) return;
    const documentVat = digits(document.counterpart_vat);
    const theirs = open().filter((shipment) => {
      const customerId = params.orderById.get(shipment.order_id)?.customer_id || '';
      const vat = digits(params.customerById.get(customerId)?.vat_number);
      return (!!customerId && document.counterpart_customer_id === customerId) || (vat.length >= 9 && documentVat === vat);
    });
    const issued = startOfDay(new Date(document.issue_date)).getTime();
    const received = theirs.filter((shipment) => new Date(shipment.shipped_at).getTime() < issued + DAY_MS);
    if (received.length > 0) received.forEach((shipment) => covered.add(shipment.id));
    // Issued a few days ahead: it belongs to the next shipment only.
    else if (theirs[0] && new Date(theirs[0].shipped_at).getTime() <= issued + 8 * DAY_MS) covered.add(theirs[0].id);
  });
  return covered;
}

function documentTasks(params: {
  orderById: Map<string, Order>; shipments: OrderShipment[]; shipmentItems: readonly OrderShipmentItem[]; customers: Customer[];
  documents: LegalDocumentLink[]; finance?: FinanceWorkspace; now: Date;
}): TodayTask[] {
  const from = startOfDay(params.now).getTime() - DOCUMENT_LOOKBACK_DAYS * DAY_MS;
  const customerById = new Map(params.customers.map((customer) => [customer.id, customer]));
  const billing = new Map((params.finance?.orderBilling || []).map((row) => [row.order_id, row]));
  const terms = new Map((params.finance?.customerTerms || []).map((row) => [row.customer_id, row]));
  const needsDocument = (order: Order | undefined): order is Order => !!order && order.status !== OrderStatus.Cancelled
    && !isInternalOrder(order) && !isRetailCustomerOrder(order) && resolveOrderSplit(order, billing, terms).split.tPercent > 0;

  const shipments = params.shipments.filter((shipment) =>
    new Date(shipment.shipped_at).getTime() >= from && needsDocument(params.orderById.get(shipment.order_id)));
  const covered = findDocumentedShipments({
    ...params,
    shipments,
    customerById,
    documents: params.documents.filter((document) =>
      document.environment !== 'dev'
      && document.document_kind !== 'credit' && document.document_kind !== 'delivery_note'
      && (document.status === 'issued' || document.status === 'submitted')),
  });

  const missing = new Map<string, OrderShipment[]>();
  shipments.filter((shipment) => !covered.has(shipment.id))
    .sort((a, b) => b.shipped_at.localeCompare(a.shipped_at))
    .forEach((shipment) => missing.set(shipment.order_id, [...(missing.get(shipment.order_id) || []), shipment]));

  return [...missing.entries()].map(([orderId, open]) => {
    const order = params.orderById.get(orderId)!;
    const days = Math.floor((startOfDay(params.now).getTime() - startOfDay(new Date(open[0].shipped_at)).getTime()) / DAY_MS);
    // The whole order is the right choice only when all of it left and none of it has a document.
    const wholeOrder = order.status === OrderStatus.Delivered
      && params.shipments.every((shipment) => shipment.order_id !== orderId || open.includes(shipment));
    return {
      id: `document:${orderId}`,
      kind: 'document' as const,
      urgent: false,
      title: getOrderCustomerName(order),
      detail: open.length > 1
        ? `${open.length} αποστολές χωρίς παραστατικό · η τελευταία ${daysAgo(days)}`
        : `Χωρίς παραστατικό · στάλθηκε ${daysAgo(days)}`,
      actionLabel: 'Παραστατικό',
      page: 'legal' as const,
      request: { kind: 'invoice' as const, orderId, ...(wholeOrder ? {} : { shipmentId: open[open.length - 1].id }) },
    };
  });
}

export function buildTodayTasks(params: {
  orders: Order[];
  batches: ProductionBatch[];
  timing: Map<string, ProductionTimingInfo>;
  readyOrders: ReadyOrdersSummary;
  deliveryItems: EnrichedDeliveryItem[];
  deliveryAttention: DeliveryAttentionEntry[];
  shipments: OrderShipment[];
  shipmentItems: Parameters<typeof buildOrderIncome>[0]['shipmentItems'];
  customers: Customer[];
  documents?: LegalDocumentLink[];
  finance?: FinanceWorkspace;
  now?: Date;
}): TodayTask[] {
  const now = params.now ?? new Date();
  const orderById = new Map(params.orders.map((order) => [order.id, order]));
  const scheduled = new Set(params.deliveryItems
    .filter((item) => item.plan.plan_status === 'active').map((item) => item.order.id));

  const deliveries = deliveryTasks(params.deliveryAttention, params.deliveryItems, now);
  const withDelivery = new Set(deliveries.map((task) => (task.request.kind === 'delivery' ? task.request.orderId : '')));
  const ready = params.readyOrders.entries.flatMap((entry): TodayTask[] => {
    const order = orderById.get(entry.orderId);
    // Our own stock orders wait for nobody unless a date was set.
    if (!order || withDelivery.has(entry.orderId) || (isInternalOrder(order) && !scheduled.has(entry.orderId))) return [];
    return [{
      id: `ready:${entry.orderId}`,
      kind: 'ready',
      urgent: false,
      title: entry.customerName,
      detail: `${formatCount(entry.readyQty, 'τεμάχιο έτοιμο', 'τεμάχια έτοιμα')} για αποστολή${entry.kind === 'partial' ? ' · υπόλοιπο' : ''}`,
      actionLabel: 'Αποστολή',
      page: 'orders',
      request: { kind: 'order', id: entry.orderId },
    }];
  });

  return [
    ...deliveries,
    ...ready,
    ...lateTasks(params.batches, params.timing, orderById),
    ...(params.finance ? overdueTasks({ ...params, finance: params.finance, now }) : []),
    ...(params.documents ? documentTasks({ ...params, documents: params.documents, orderById, now }) : []),
  ]
    .map((task, index) => ({ task, index }))
    .sort((a, b) => Number(b.task.urgent) - Number(a.task.urgent)
      || KIND_ORDER[a.task.kind] - KIND_ORDER[b.task.kind] || a.index - b.index)
    .map(({ task }) => task);
}
