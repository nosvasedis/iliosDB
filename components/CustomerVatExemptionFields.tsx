import React from 'react';
import { Customer } from '../types';
import {
  AADE_VAT_EXEMPTION_CATEGORY_OPTIONS,
  MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY,
  MOUNT_ATHOS_VAT_EXEMPTION_NOTE,
} from '../utils/legalDocuments';
import { Button, Field } from './ui/kit';
import { FIELD_INPUT } from './customers/customerUi';

export default function CustomerVatExemptionFields({
  customer,
  onChange,
}: {
  customer: Customer;
  onChange: (customer: Customer) => void;
}) {
  if (Math.abs(customer.vat_rate ?? 0.24) >= 0.001) return null;

  const applyMountAthos = () => onChange({
    ...customer,
    vat_rate: 0,
    vat_exemption_category: MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY,
    vat_exemption_legal_note: MOUNT_ATHOS_VAT_EXEMPTION_NOTE,
  });

  return (
    <div className="mt-3 space-y-4 rounded-xl border border-amber-300 bg-amber-50 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-60">
          <div className="text-sm font-semibold text-amber-950">Στοιχεία απαλλαγής ΦΠΑ</div>
          <div className="mt-0.5 text-xs leading-snug text-amber-900">Αποθηκεύονται στον πελάτη και εφαρμόζονται αυτόματα σε όλες τις γραμμές του παραστατικού.</div>
        </div>
        <Button size="sm" onClick={applyMountAthos}>Πελάτης Αγίου Όρους</Button>
      </div>
      <Field label="Αιτία απαλλαγής myDATA *">
        <select
          className={FIELD_INPUT}
          value={customer.vat_exemption_category ?? ''}
          onChange={(event) => onChange({ ...customer, vat_exemption_category: event.target.value ? Number(event.target.value) : null })}
        >
          <option value="">Επιλέξτε την πραγματική αιτία...</option>
          {AADE_VAT_EXEMPTION_CATEGORY_OPTIONS.map((option) => (
            <option key={option.category} value={option.category}>{option.category} · {option.label}</option>
          ))}
        </select>
      </Field>
      <Field label="Νομική ένδειξη στο PDF">
        <input
          className={FIELD_INPUT}
          value={customer.vat_exemption_legal_note || ''}
          onChange={(event) => onChange({ ...customer, vat_exemption_legal_note: event.target.value || null })}
          placeholder="Η ακριβής ένδειξη που απαιτεί η νόμιμη βάση"
        />
      </Field>
    </div>
  );
}
