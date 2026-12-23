import React from 'react';
import type { Customer, CustomerVatLookupResult } from '../../types';
import { applyGeographicVat, REDUCED_VAT_SOURCE, suggestGeographicVat } from '../../features/customers/vatProfile';
import { vatLookupStatus } from '../../features/customers/vatLookup';
import { MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY, MOUNT_ATHOS_VAT_EXEMPTION_NOTE } from '../../utils/legalDocuments';

export default function CustomerVatProfileSuggestion({ customer, onChange, lookup }: {
  customer: Customer;
  onChange: (customer: Customer) => void;
  lookup?: CustomerVatLookupResult | null;
}) {
  const evidence = lookup?.vatNumber === customer.vat_number ? lookup : null;
  const status = evidence ? vatLookupStatus(evidence) : null;
  const suggestion = suggestGeographicVat(customer);
  const applied = suggestion && customer.vat_rate === suggestion.rate
    && (suggestion.rate !== 0 || (customer.vat_exemption_category === MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY
      && customer.vat_exemption_legal_note === MOUNT_ATHOS_VAT_EXEMPTION_NOTE));
  return (
    <div className="space-y-2 rounded-xl bg-slate-100 p-3 text-sm text-slate-700" role="status">
      <div className="font-semibold text-slate-900">Φορολογικό προφίλ · {Math.round((customer.vat_rate ?? 0.24) * 100)}%</div>
      {evidence && <p>{evidence.source !== 'aade_registry'
        ? 'VIES / VATComply: ο συντελεστής και η απαλλαγή ΦΠΑ δεν επιβεβαιώθηκαν.'
        : evidence.normalVatRegime === true
          ? 'ΑΑΔΕ: κανονικό καθεστώς ΦΠΑ. Η ένδειξη δεν καθορίζει αν η πώληση υπάγεται σε 24% ή 17%.'
          : evidence.normalVatRegime === false
            ? 'ΑΑΔΕ: εκτός κανονικού καθεστώτος ΦΠΑ. Αυτό δεν σημαίνει ότι ο πελάτης αγοράζει χωρίς ΦΠΑ.'
            : 'ΑΑΔΕ: δεν επιστράφηκε ένδειξη καθεστώτος ΦΠΑ.'}</p>}
      {status?.blocking && <p className="font-semibold text-red-700">Προσοχή: {status.label}{status.stopDate ? ` (από ${status.stopDate})` : ''}. Απαιτείται έλεγχος πριν από συναλλαγή.</p>}
      {suggestion ? <>
        <p><b className="font-semibold text-slate-900">Πρόταση από τη διεύθυνση έδρας: {suggestion.area} · {suggestion.rate === 0 ? '0%' : '17%'}.</b>{' '}
          {suggestion.rate === 0
            ? 'Επιβεβαιώστε την ιδιότητα του δικαιούχου και τα δικαιολογητικά απαλλαγής Αγίου Όρους πριν την εφαρμογή.'
            : 'Επιβεβαιώστε μόνιμη επαγγελματική εγκατάσταση και αποστολή των αγαθών στο δικαιούχο νησί. Ελέγχετε τις προϋποθέσεις σε κάθε πώληση.'}</p>
        {suggestion.rate === 0.17 && <a href={REDUCED_VAT_SOURCE} target="_blank" rel="noreferrer" className="inline-block font-medium text-sky-700 underline underline-offset-2">ΑΑΔΕ Ε.2113/2025 · κανόνες από 1/1/2026</a>}
        {applied ? <div className="font-semibold text-emerald-800">Εφαρμόζεται στο προφίλ ✓</div> : <button
          type="button"
          disabled={!!status?.blocking}
          onClick={() => onChange(applyGeographicVat(customer, suggestion))}
          className="block min-h-11 rounded-xl border border-slate-300 bg-white px-3 py-2 text-left font-semibold text-slate-900 transition-colors hover:border-slate-400 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9"
        >Επιβεβαίωση προϋποθέσεων & εφαρμογή {suggestion.rate === 0 ? '0%' : '17%'}</button>}
      </> : <p>Η αναζήτηση ΑΦΜ δεν πιστοποιεί συντελεστή πώλησης ή απαλλαγή. Ελέγξτε τον επιλεγμένο συντελεστή· για 0% απαιτείται νόμιμη αιτία απαλλαγής.</p>}
    </div>
  );
}
