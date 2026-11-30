import React from 'react';
import { MapPin, Phone } from 'lucide-react';
import type { Customer } from '../../../types';
import { customerCaption } from './visuals';

/** Περιοχή και τηλέφωνο (με κλήση) κάτω από το όνομα του πελάτη. */
export default function CustomerHeaderLine({ customer, extra }: { customer?: Customer; extra?: Array<string | null | undefined> }) {
  const { town, phone } = customerCaption(customer);
  const rest = (extra || []).filter(Boolean) as string[];
  if (!town && !phone && rest.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      {town && <span className="inline-flex items-center gap-1"><MapPin size={12} className="text-slate-400" />{town}</span>}
      {phone && (
        <a href={`tel:${phone.replace(/\([^)]*\)/g, '').replace(/[^+\d]/g, '')}`} className="inline-flex items-center gap-1 font-bold tabular-nums text-slate-700 hover:text-sky-700">
          <Phone size={12} className="text-slate-400" />{phone}
        </a>
      )}
      {rest.map((part) => <span key={part}>{part}</span>)}
    </div>
  );
}
