import { type Customer, type Order, OrderStatus } from '../../types';
import { SYSTEM_CUSTOMER_IDS } from '../../utils/retailConstants';

export const netValueOf = (order: Order) => order.total_price / (1 + (order.vat_rate ?? 0.24));

/** Ready pieces wait for the seller, so they come first; then what is being made; then what has not started. */
const OPEN_RANK: Partial<Record<OrderStatus, number>> = {
    [OrderStatus.Ready]: 0, [OrderStatus.PartiallyDelivered]: 0, [OrderStatus.InProduction]: 1, [OrderStatus.Pending]: 2,
};

export const openSellerOrders = (orders: readonly Order[]) => orders
    .filter((order) => OPEN_RANK[order.status] !== undefined && !order.is_archived)
    .sort((a, b) => OPEN_RANK[a.status]! - OPEN_RANK[b.status]! || a.created_at.localeCompare(b.created_at));

export function sellerMonthNet(orders: readonly Order[], now: Date): number {
    const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    return orders.reduce((sum, order) => (order.status !== OrderStatus.Cancelled && new Date(order.created_at).getTime() >= from ? sum + netValueOf(order) : sum), 0);
}

export interface QuietCustomer { customer: Customer; lastOrder: string; months: number; net: number }

const QUIET_DAYS = 90;
const DAY = 86_400_000;

/**
 * The seller's own customers who have not ordered for three months, the most valuable first. An order
 * through someone else counts as recent too: nobody is called about an order they have just placed.
 */
export function quietCustomers({ mine, orders, customers, now, limit = 5 }: { mine: readonly Order[]; orders: readonly Order[]; customers: readonly Customer[]; now: Date; limit?: number }): QuietCustomer[] {
    const last = new Map<string, string>();
    orders.forEach((order) => {
        if (!order.customer_id || order.status === OrderStatus.Cancelled) return;
        if (order.created_at > (last.get(order.customer_id) || '')) last.set(order.customer_id, order.created_at);
    });
    const net = new Map<string, number>();
    mine.forEach((order) => {
        if (!order.customer_id || order.status === OrderStatus.Cancelled || SYSTEM_CUSTOMER_IDS.has(order.customer_id)) return;
        net.set(order.customer_id, (net.get(order.customer_id) || 0) + netValueOf(order));
    });
    return customers
        .flatMap((customer) => {
            const lastOrder = last.get(customer.id);
            if (!net.has(customer.id) || !lastOrder) return [];
            const days = (now.getTime() - new Date(lastOrder).getTime()) / DAY;
            return days > QUIET_DAYS ? [{ customer, lastOrder, months: Math.floor(days / 30.44), net: net.get(customer.id)! }] : [];
        })
        .sort((a, b) => b.net - a.net)
        .slice(0, limit);
}
