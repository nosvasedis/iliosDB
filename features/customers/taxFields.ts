import { api } from '../../lib/supabase';
import type { Customer, CustomerVatLookupResult } from '../../types';
import { isValidGreekVatNumber } from '../../utils/legalDocuments';
import { isSystemCustomerId } from '../../utils/retailConstants';
import { vatLookupStatus } from './vatLookup';

export function greekCustomerVat(customer: Customer) {
  if (isSystemCustomerId(customer.id) || (customer.country && customer.country !== 'GR')) return '';
  const vat = customer.vat_number?.trim().replace(/^(EL|GR)\s*/i, '') || '';
  return /^\d{9}$/.test(vat) && isValidGreekVatNumber(vat) ? vat : '';
}

export function uniqueVatCustomer(customers: Customer[], vat: string) {
  if (!vat) return undefined;
  const matches = customers.filter(c => greekCustomerVat(c) === vat);
  return matches.length === 1 ? matches[0] : undefined;
}

export async function fillMissingTaxFields(customer: Customer, result: CustomerVatLookupResult) {
  const vat = greekCustomerVat(customer);
  if (!vat || vat !== result.vatNumber || result.source !== 'aade_registry' ||
      result.active === false || vatLookupStatus(result).kind !== 'active') return false;
  const fields: Pick<Customer, 'profession' | 'tax_office'> = {};
  if (!customer.profession?.trim() && result.profession?.trim()) fields.profession = result.profession.trim();
  if (!customer.tax_office?.trim() && result.taxOffice?.trim()) fields.tax_office = result.taxOffice.trim();
  if (!Object.keys(fields).length) return false;
  await api.fillCustomerTaxFields(customer, fields);
  return true;
}
