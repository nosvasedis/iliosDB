import { normalizedIncludes } from '../../utils/greekSearch';
import { getOrderCustomerName } from '../../utils/orderCustomer';
import type { Order } from '../../types';

/** Lowercase search corpus for an order (id, customer, tags). */
export function buildOrderSearchHaystack(order: Order): string {
    const parts = [order.id, order.customer_name, getOrderCustomerName(order), ...(order.tags ?? [])];
    return parts.join(' ').toLocaleLowerCase('el');
}

export function orderMatchesSearch(order: Order, normalizedTerm: string): boolean {
    if (!normalizedTerm) return true;
    return normalizedIncludes(buildOrderSearchHaystack(order), normalizedTerm.trim());
}

