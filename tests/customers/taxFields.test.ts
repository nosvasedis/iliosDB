import { beforeEach, expect, it, vi } from 'vitest';
import type { Customer, CustomerVatLookupResult } from '../../types';
import { fillMissingTaxFields, uniqueVatCustomer } from '../../features/customers/taxFields';

const save = vi.hoisted(() => vi.fn());
vi.mock('../../lib/supabase', () => ({ api: { fillCustomerTaxFields: save } }));
const customer: Customer = { id: 'one', full_name: 'Test', created_at: '', vat_number: 'EL094259216' };
const result: CustomerVatLookupResult = {
  vatNumber: '094259216', source: 'aade_registry', active: true, profession: 'Εμπόριο', taxOffice: 'Ρόδου',
  name: 'Test', address: null, phone: null, email: null,
};
beforeEach(() => save.mockReset());

it('persists only missing fields and skips a complete card', async () => {
  const card = { ...customer, profession: 'Δικό μου', tax_office: ' ' };
  expect(await fillMissingTaxFields(card, result)).toBe(true);
  expect(save).toHaveBeenCalledWith(card, { tax_office: 'Ρόδου' });
  expect(await fillMissingTaxFields({ ...card, tax_office: 'Ρόδου' }, result)).toBe(false);
  expect(save).toHaveBeenCalledTimes(1);
});

it('matches only unique Greek VAT numbers', () => {
  expect(uniqueVatCustomer([customer], '094259216')).toBe(customer);
  for (const other of [{ country: 'IT' }, { vat_number: '0942592160' }, { vat_number: '094259217' }]) {
    expect(uniqueVatCustomer([{ ...customer, ...other }], '094259216')).toBeUndefined();
  }
  expect(uniqueVatCustomer([customer, { ...customer, id: 'two' }], '094259216')).toBeUndefined();
});

it('does not store fallback, inactive or mismatched evidence', async () => {
  await fillMissingTaxFields(customer, { ...result, source: 'vies' });
  await fillMissingTaxFields(customer, { ...result, active: false });
  await fillMissingTaxFields(customer, { ...result, vatNumber: '987654324' });
  expect(save).not.toHaveBeenCalled();
});
