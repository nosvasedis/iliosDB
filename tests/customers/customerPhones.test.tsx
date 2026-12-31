import { describe, it, expect } from 'vitest';
import { customerPhones, splitCustomerPhone, withCustomerPhones } from '../../features/customers/customerPhones';
import { customerPhoneCases } from './customerPhoneCases';

describe('customer mobile / landline split', () => {
  it.each(customerPhoneCases)('preserves and classifies %s', (phone, country, mobile_phone, landline_phone, phone_unclassified) => {
    expect(splitCustomerPhone(phone, country)).toEqual({ mobile_phone, landline_phone, phone_unclassified });
  });
  it('allows explicit clears and retains unknown numbers during edits', () => {
    const next = withCustomerPhones({ phone: '6912345678 / invalid' }, { mobile_phone: '' });
    expect(customerPhones(next)).toEqual({ mobile_phone: '', landline_phone: '', phone_unclassified: 'invalid' });
    expect(next.phone).toBe('invalid');
  });
});
