import { roundMoney } from './financeMath';
import type { MoneyPair, OrderIncome } from './incomeLedger';

const open = (value: MoneyPair): MoneyPair => ({ T: Math.max(0, value.T), X: Math.max(0, value.X) });

/** Splits an amount into Τ/Χ in proportion to what is still open; the two parts always add up to the amount. */
export function splitReceipt(remaining: MoneyPair, amount: number, preferT = true): MoneyPair {
  const { T, X } = open(remaining);
  const total = roundMoney(amount);
  if (T + X <= 0) return preferT ? { T: total, X: 0 } : { T: 0, X: total };
  if (X <= 0) return { T: total, X: 0 };
  if (T <= 0) return { T: 0, X: total };
  const t = roundMoney(Math.min(T, total * (T / (T + X))));
  return { T: t, X: roundMoney(total - t) };
}

export interface ReceiptPart extends MoneyPair {
  /** null: on account, without an order. */
  orderId: string | null;
}

/** Orders in the order their money is settled: the longest waiting first. */
export const oldestFirst = (orders: readonly OrderIncome[]): OrderIncome[] =>
  [...orders].sort((a, b) => b.daysOverdue - a.daysOverdue || a.order.created_at.localeCompare(b.order.created_at));

/**
 * Shares what a customer paid among the orders already delivered, oldest first. What is left over stays on
 * account; without a customer record there is no account, so it goes to the newest order instead.
 */
export function allocateReceipt(orders: readonly OrderIncome[], paid: MoneyPair, hasAccount: boolean): ReceiptPart[] {
  const left = open(paid);
  const parts: ReceiptPart[] = [];
  const queue = oldestFirst(orders.filter((income) => open(income.outstanding).T + open(income.outstanding).X > 0.004));
  queue.forEach((income) => {
    const owed = open(income.outstanding);
    const T = roundMoney(Math.min(left.T, owed.T));
    const X = roundMoney(Math.min(left.X, owed.X));
    if (T + X <= 0) return;
    left.T = roundMoney(left.T - T);
    left.X = roundMoney(left.X - X);
    parts.push({ orderId: income.order.id, T, X });
  });
  if (left.T + left.X > 0) {
    if (hasAccount) parts.push({ orderId: null, ...left });
    else if (parts.length > 0) {
      const last = parts[parts.length - 1];
      last.T = roundMoney(last.T + left.T);
      last.X = roundMoney(last.X + left.X);
    } else {
      const newest = oldestFirst(orders).pop();
      if (newest) parts.push({ orderId: newest.order.id, ...left });
    }
  }
  return parts;
}
