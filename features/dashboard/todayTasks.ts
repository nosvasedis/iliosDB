import type { AdminPage } from '../../surfaces/pageIds';
import type { OpenRequest } from '../navigation/openRequest';
import {
  OrderStatus,
  type Customer,
  type Order,
  type OrderShipment,
  type ProductionBatch,
} from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { getOrderCustomerName, isInternalOrder, isRetailCustomerOrder } from '../../utils/orderCustomer';
import { formatOrderId } from '../../utils/orderUtils';
import { getProductionStageLabel } from '../../utils/productionStages';
import { getPlanTargetTimestamp, startOfDay, type DeliveryAttentionEntry } from '../../utils/deliveryScheduling';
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
    const target = item.plan.window_end ? new Date(item.plan.window_end).getTime() : getPlanTargetTimestamp(item.plan);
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

function documentTasks(params: {
  orderById: Map<string, Order>; shipments: OrderShipment[]; customers: Customer[];
  documents: LegalDocumentLink[]; finance?: FinanceWorkspace; now: Date;
}): TodayTask[] {
  const from = startOfDay(params.now).getTime() - DOCUMENT_LOOKBACK_DAYS * DAY_MS;
  const lastShipment = new Map<string, OrderShipment>();
  params.shipments.forEach((shipment) => {
    if (new Date(shipment.shipped_at).getTime() < from) return;
    const known = lastShipment.get(shipment.order_id);
    if (!known || known.shipped_at < shipment.shipped_at) lastShipment.set(shipment.order_id, shipment);
  });
  const valid = params.documents.filter((document) =>
    document.document_kind !== 'credit' && document.document_kind !== 'delivery_note'
    && (document.status === 'issued' || document.status === 'submitted'));
  const customerById = new Map(params.customers.map((customer) => [customer.id, customer]));
  const billing = new Map((params.finance?.orderBilling || []).map((row) => [row.order_id, row]));
  const terms = new Map((params.finance?.customerTerms || []).map((row) => [row.customer_id, row]));

  return [...lastShipment.values()]
    .sort((a, b) => b.shipped_at.localeCompare(a.shipped_at))
    .flatMap((shipment) => {
      const order = params.orderById.get(shipment.order_id);
      if (!order || order.status === OrderStatus.Cancelled || isInternalOrder(order) || isRetailCustomerOrder(order)) return [];
      if (resolveOrderSplit(order, billing, terms).split.tPercent <= 0) return [];
      const vat = digits(customerById.get(order.customer_id || '')?.vat_number);
      const shippedAt = new Date(shipment.shipped_at).getTime();
      const invoiced = valid.some((document) => document.order_id === order.id
        // A document typed by hand names the customer but not the order.
        || (!document.order_id
          && new Date(document.issue_date).getTime() >= shippedAt - 7 * DAY_MS
          && ((!!order.customer_id && document.counterpart_customer_id === order.customer_id)
            || (vat.length >= 9 && digits(document.counterpart_vat) === vat))));
      if (invoiced) return [];
      const days = Math.floor((startOfDay(params.now).getTime() - startOfDay(new Date(shippedAt)).getTime()) / DAY_MS);
      return [{
        id: `document:${order.id}`,
        kind: 'document' as const,
        urgent: false,
        title: getOrderCustomerName(order),
        detail: `Χωρίς παραστατικό · στάλθηκε ${daysAgo(days)}`,
        actionLabel: 'Παραστατικό',
        page: 'legal' as const,
        request: { kind: 'invoice' as const, orderId: order.id },
      }];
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
