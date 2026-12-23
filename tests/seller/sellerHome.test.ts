import { describe, expect, it } from 'vitest';
import { dialNumber } from '../../components/seller/ContactList';
import { openSellerOrders, quietCustomers, sellerMonthNet } from '../../components/seller/sellerHome';
import { OrderStatus } from '../../types';
import { RETAIL_CUSTOMER_ID } from '../../utils/retailConstants';

const now = new Date('2026-12-15T10:00:00');
const order = (id: string, customer: string, created: string, status: OrderStatus, total = 124, vat = 0.24) =>
  ({ id, customer_id: customer, customer_name: customer, created_at: created, status, total_price: total, vat_rate: vat, items: [] }) as any;
const customer = (id: string) => ({ id, full_name: id, phone: '' }) as any;

describe('seller home', () => {
  it('puts what is ready to hand over first and leaves out what is finished', () => {
    const list = openSellerOrders([
      order('1', 'a', '2026-12-01', OrderStatus.Pending), order('2', 'a', '2026-12-02', OrderStatus.Delivered),
      order('3', 'a', '2026-12-03', OrderStatus.PartiallyDelivered), order('4', 'a', '2026-12-04', OrderStatus.InProduction),
      order('5', 'a', '2026-12-05', OrderStatus.Ready), order('6', 'a', '2026-12-06', OrderStatus.Cancelled),
    ]);
    expect(list.map((o) => o.id)).toEqual(['3', '5', '4', '1']);
  });

  it('counts this month net of VAT, without cancelled orders', () => {
    expect(sellerMonthNet([
      order('1', 'a', '2026-12-02', OrderStatus.Pending), order('2', 'a', '2026-12-03', OrderStatus.Ready, 100, 0),
      order('3', 'a', '2026-12-03', OrderStatus.Cancelled), order('4', 'a', '2026-11-30', OrderStatus.Ready),
    ], now)).toBeCloseTo(200);
  });

  it('suggests own customers quiet for three months, best first, never one who just ordered through someone else', () => {
    const mine = [
      order('1', 'small', '2026-05-01', OrderStatus.Delivered), order('2', 'big', '2026-06-01', OrderStatus.Delivered, 1240),
      order('3', 'recent', '2026-05-01', OrderStatus.Delivered, 9000), order('4', RETAIL_CUSTOMER_ID, '2026-01-01', OrderStatus.Delivered, 9000),
    ];
    const quiet = quietCustomers({
      mine, orders: [...mine, order('5', 'recent', '2026-12-01', OrderStatus.Pending), order('6', 'other', '2026-01-01', OrderStatus.Delivered)],
      customers: ['small', 'big', 'recent', 'other', RETAIL_CUSTOMER_ID].map(customer), now,
    });
    expect(quiet.map((q) => [q.customer.id, q.months])).toEqual([['big', 6], ['small', 7]]);
  });

  it('dials the first number of the field, without the name beside it', () => {
    expect(dialNumber('6900000001 (Γραφείο), 2100000002')).toBe('6900000001');
    expect(dialNumber('  ')).toBe('');
  });
});
