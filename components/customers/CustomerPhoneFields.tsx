import React from 'react';
import type { Customer } from '../../types';
import { customerPhones, withCustomerPhones } from '../../features/customers/customerPhones';
import { Button } from '../ui/kit';
import { FIELD_INPUT } from './customerUi';

export default function CustomerPhoneFields({ customer, onChange, disabled = false }: {
  customer: Customer; onChange: (customer: Customer) => void; disabled?: boolean;
}) {
  const phones = customerPhones(customer);
  return <div className="space-y-2">
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
      {(['mobile_phone', 'landline_phone'] as const).map(field => <label key={field} className="block">
        <span className="mb-1.5 block text-xs font-semibold text-slate-600">{field === 'mobile_phone' ? 'Κινητό' : 'Σταθερό'}</span>
        <input type="tel" disabled={disabled} value={phones[field]} placeholder={field === 'mobile_phone' ? '69…' : '2…'}
          onChange={event => onChange(withCustomerPhones(customer, { [field]: event.target.value }))}
          className={FIELD_INPUT} />
      </label>)}
    </div>
    {phones.phone_unclassified && <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
      <p>Παλαιό τηλέφωνο προς έλεγχο: <b className="font-semibold">{phones.phone_unclassified}</b>. Δεν ταξινομήθηκε αυτόματα.</p>
      <div className="mt-2 flex flex-wrap gap-2">{(['mobile_phone', 'landline_phone'] as const).map(field => <Button key={field} size="sm" disabled={disabled}
        onClick={() => onChange(withCustomerPhones(customer, { [field]: [phones[field], phones.phone_unclassified].filter(Boolean).join(' / '), phone_unclassified: '' }))}>
        Μεταφορά σε {field === 'mobile_phone' ? 'κινητό' : 'σταθερό'}
      </Button>)}</div>
    </div>}
  </div>;
}
