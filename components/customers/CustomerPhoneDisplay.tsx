import React from 'react';
import { customerPhones, type CustomerPhones } from '../../features/customers/customerPhones';

const LABELS: Record<string, string> = { mobile_phone: 'Κινητό', landline_phone: 'Σταθερό' };

/** `compact`: numbers only, for table cells and cards (the kind of number becomes the tooltip). */
export default function CustomerPhoneDisplay({ customer, compact = false }: { customer: CustomerPhones; compact?: boolean }) {
  const fields = customerPhones(customer);
  return <div className={`${compact ? 'space-y-0.5' : 'space-y-1'} text-xs text-slate-600`}>
    {Object.entries(fields).filter(([, value]) => value).map(([field, value]) => {
      const label = LABELS[field] ?? 'Προς έλεγχο';
      return <div key={field} title={compact ? label : undefined}>
        {compact && field in LABELS ? <span className="sr-only">{label}: </span> : <span className="text-slate-500">{label}: </span>}
        {value.split(' / ').map((number, index) => <React.Fragment key={index}>
          {index > 0 && ' / '}<a onClick={event => event.stopPropagation()} href={`tel:${number.replace(/\([^)]*\)/g, '').replace(/[^+\d]/g, '')}`} className="font-medium tabular-nums text-slate-700 underline-offset-2 hover:text-slate-900 hover:underline">{number}</a>
        </React.Fragment>)}
      </div>;
    })}
    {!Object.values(fields).some(Boolean) && <span className="text-slate-400">Χωρίς τηλέφωνο</span>}
  </div>;
}
