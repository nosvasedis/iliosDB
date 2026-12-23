import { describe, expect, it } from 'vitest';
import { offerDaysLeft } from '../../features/orders/offerValidity';

const now = new Date(2026, 11, 23, 9);
const offer = (created: Date, extra = {}) => ({ created_at: created.toISOString(), offer_validity_days: 10, ...extra });

describe('offerDaysLeft', () => {
  it('counts calendar days, not hours', () => {
    expect(offerDaysLeft(offer(new Date(2026, 11, 22, 23)), now)).toBe(9);
    expect(offerDaysLeft(offer(new Date(2026, 11, 13, 1)), now)).toBe(0);
    expect(offerDaysLeft(offer(new Date(2026, 11, 10, 12)), now)).toBe(-3);
  });
  it('is unknown when the validity is not printed or the date is broken', () => {
    expect(offerDaysLeft(offer(now, { hide_offer_validity_in_pdf: true }), now)).toBeNull();
    expect(offerDaysLeft({ created_at: '' }, now)).toBeNull();
  });
});
