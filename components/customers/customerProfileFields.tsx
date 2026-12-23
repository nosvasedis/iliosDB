import React, { useMemo } from 'react';
import { AlertTriangle, Copy, Globe2, Lightbulb, Plus, Star, Store, Trash2 } from 'lucide-react';
import type { Customer, CustomerBranch } from '../../types';
import {
  AADE_VAT_EXEMPTION_CATEGORY_OPTIONS,
  listLegalCountryOptions,
  parseLegalPartyAddress,
} from '../../utils/legalDocuments';
import {
  composeBranchAddress,
  detectCountryInAddress,
  isDomesticCountry,
  normalizeCountry,
  resolveBranchLocation,
  splitForeignAddress,
} from '../../features/customers/customerLocation';
import { countryDisplayName } from '../../features/customers/greekRegions';
import { Button, IconButton, StatusPill } from '../ui/kit';
import { FIELD_INPUT, RegionPill } from './customerUi';

const EU_COUNTRIES = new Set([
  'AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE',
  'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE',
]);

export const isEuCountry = (country?: string | null) => EU_COUNTRIES.has(normalizeCountry(country));

/** Country of the fiscal seat (or of a shop). */
export function CountrySelect({ value, onChange, className = '', disabled }: {
  value?: string | null; onChange: (code: string) => void; className?: string; disabled?: boolean;
}) {
  const options = useMemo(() => listLegalCountryOptions(value), [value]);
  return (
    <select
      className={`${FIELD_INPUT} cursor-pointer ${className}`}
      aria-label="Χώρα"
      value={normalizeCountry(value)}
      onChange={e => onChange(e.target.value)}
      disabled={disabled}
    >
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
  );
}

/**
 * Changes the fiscal-seat country and carries the shops that were on the old country along
 * (shops explicitly set to another country keep theirs). Greek ΑΦΜ stays digits-only.
 */
export function withCustomerCountry(customer: Customer, code: string): Customer {
  const previous = normalizeCountry(customer.country);
  const next = normalizeCountry(code);
  const branches = Array.isArray(customer.branches)
    ? customer.branches.map(b => (!b.country || normalizeCountry(b.country) === previous ? { ...b, country: next } : b))
    : customer.branches;
  return {
    ...customer,
    country: next,
    branches,
    vat_number: isDomesticCountry(next) ? (customer.vat_number || '').replace(/\D/g, '').slice(0, 9) : customer.vat_number,
  };
}

/** Country named in the address but not set in the «Χώρα» field (it drives myDATA). */
export function addressCountryMismatch(customer: Pick<Customer, 'address' | 'country'>): string | null {
  const detected = detectCountryInAddress(customer.address);
  return detected && detected !== normalizeCountry(customer.country) ? detected : null;
}

export function CountryMismatchHint({ customer, onFix, busy }: { customer: Customer; onFix: (code: string) => void; busy?: boolean }) {
  const detected = addressCountryMismatch(customer);
  if (!detected) return null;
  return (
    <div className="flex flex-wrap items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
      <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" />
      <div className="min-w-0 flex-1 leading-snug">
        Η διεύθυνση αναφέρει <b>{countryDisplayName(detected)}</b>, αλλά η χώρα του πελάτη είναι <b>{countryDisplayName(normalizeCountry(customer.country))}</b>.
        Η χώρα χρησιμοποιείται στα παραστατικά (myDATA) και στον χάρτη.
      </div>
      <Button size="sm" disabled={busy} onClick={() => onFix(detected)}>Ορισμός χώρας: {countryDisplayName(detected)}</Button>
    </div>
  );
}

/** Explains / applies the usual VAT treatment for overseas customers (never automatic). */
export function OverseasVatSuggestion({ customer, onChange }: { customer: Customer; onChange: (c: Customer) => void }) {
  if (isDomesticCountry(customer.country)) return null;
  const eu = isEuCountry(customer.country);
  const category = eu ? 14 : 8;
  const option = AADE_VAT_EXEMPTION_CATEGORY_OPTIONS.find(o => o.category === category);
  const applied = (customer.vat_rate ?? 0.24) === 0 && customer.vat_exemption_category === category;
  return (
    <div className="flex flex-wrap items-start gap-2.5 rounded-xl bg-sky-50 p-3 text-sm text-sky-900">
      <Lightbulb size={16} className="mt-0.5 shrink-0 text-sky-700" />
      <div className="min-w-0 flex-1 basis-60">
        <div className="font-semibold">{eu ? 'Πελάτης άλλου κράτους μέλους ΕΕ' : 'Πελάτης εκτός ΕΕ'}</div>
        <div className="mt-0.5 leading-snug">
          {eu
            ? 'Για πώληση αγαθών σε επιχείρηση με έγκυρο VAT (VIES) συνήθως εφαρμόζεται 0% — ενδοκοινοτική παράδοση. Για ιδιώτες ισχύει ο ελληνικός ΦΠΑ (ή OSS).'
            : 'Για εξαγωγή αγαθών εκτός ΕΕ με αποδεικτικά εξαγωγής συνήθως εφαρμόζεται 0% — εξαγωγή.'}
        </div>
      </div>
      {applied ? (
        <StatusPill tone="success">Εφαρμόζεται ✓</StatusPill>
      ) : (
        <Button size="sm" onClick={() => onChange({ ...customer, vat_rate: 0, vat_exemption_category: category, vat_exemption_legal_note: option?.description ?? null })}>
          Εφαρμογή 0% · κατ. {category}
        </Button>
      )}
    </div>
  );
}

const newBranchId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto
  ? crypto.randomUUID()
  : `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`);

/** Keeps exactly one main shop. */
function withPrimary(branches: CustomerBranch[], primaryId?: string): CustomerBranch[] {
  if (branches.length === 0) return branches;
  const target = primaryId ?? branches.find(b => b.is_primary)?.id ?? branches[0].id;
  return branches.map(b => ({ ...b, is_primary: b.id === target }));
}

const ADDRESS_KEYS: Array<keyof CustomerBranch> = ['street', 'postal_code', 'city', 'country'];

/** Editor for the customer's shops (υποκαταστήματα). The fiscal seat is edited separately. */
export function CustomerBranchesEditor({ customer, onChange, disabled, disabledReason }: {
  customer: Customer;
  onChange: (branches: CustomerBranch[]) => void;
  disabled?: boolean;
  disabledReason?: string;
}) {
  const branches = Array.isArray(customer.branches) ? customer.branches : [];

  const update = (id: string, patch: Partial<CustomerBranch>) => {
    onChange(branches.map((b) => {
      if (b.id !== id) return b;
      const next = { ...b, ...patch };
      // The address changed → a manual pin would point to the old place.
      if (ADDRESS_KEYS.some(key => key in patch && patch[key] !== b[key])) {
        next.latitude = null;
        next.longitude = null;
      }
      return next;
    }));
  };

  const add = (seed?: Partial<CustomerBranch>) => {
    const branch: CustomerBranch = {
      id: newBranchId(),
      label: seed?.label ?? (branches.length === 0 ? 'Κεντρικό κατάστημα' : `Κατάστημα ${branches.length + 1}`),
      street: seed?.street ?? '',
      postal_code: seed?.postal_code ?? '',
      city: seed?.city ?? '',
      country: (seed && detectCountryInAddress(customer.address)) || normalizeCountry(customer.country),
      phone: null,
      contact_person: null,
      notes: null,
      latitude: null,
      longitude: null,
      is_primary: branches.length === 0,
    };
    onChange(withPrimary([...branches, branch]));
  };

  const copyFromFiscal = () => {
    const foreign = !isDomesticCountry(customer.country) || Boolean(detectCountryInAddress(customer.address));
    if (foreign) {
      add({ label: 'Κατάστημα έδρας', ...splitForeignAddress(customer.address) });
      return;
    }
    const parsed = parseLegalPartyAddress(customer.address);
    add({
      label: 'Κατάστημα έδρας',
      street: parsed ? [parsed.street, parsed.number].filter(Boolean).join(' ') : customer.address ?? '',
      postal_code: parsed?.postal_code ?? '',
      city: parsed?.city ?? '',
    });
  };

  const remove = (id: string) => onChange(withPrimary(branches.filter(b => b.id !== id)));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-slate-500">
          Τα πραγματικά σημεία πώλησης του πελάτη. Εμφανίζονται στον χάρτη και στα φίλτρα περιοχής· το <b className="font-semibold text-slate-700">κύριο</b> κατάστημα
          προτείνεται ως τόπος παράδοσης στα δελτία αποστολής. Τα παραστατικά εκδίδονται πάντα στη φορολογική έδρα.
        </p>
        <div className="flex gap-2">
          {customer.address && (
            <Button size="sm" variant="quiet" icon={Copy} disabled={disabled} onClick={copyFromFiscal} title="Νέο κατάστημα στη διεύθυνση της έδρας">Από έδρα</Button>
          )}
          <Button size="sm" icon={Plus} disabled={disabled} onClick={() => add()}>Κατάστημα</Button>
        </div>
      </div>

      {disabled && disabledReason && (
        <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">{disabledReason}</div>
      )}

      {branches.length === 0 ? (
        <p className="flex items-center gap-2.5 border-t border-slate-100 pt-3 text-sm text-slate-500">
          <Store size={16} className="shrink-0 text-slate-400" />
          Δεν έχουν καταχωρηθεί καταστήματα — στον χάρτη χρησιμοποιείται η φορολογική έδρα.
        </p>
      ) : (
        <div className="divide-y divide-slate-200 border-t border-slate-200">
        {branches.map((branch) => {
          const location = resolveBranchLocation(customer, branch);
          const branchCountry = normalizeCountry(branch.country || customer.country);
          const namedCountry = detectCountryInAddress(composeBranchAddress(branch));
          const mismatch = namedCountry && namedCountry !== branchCountry ? namedCountry : null;
          return (
            <div key={branch.id} className="py-4 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  className={`${FIELD_INPUT} min-w-0 flex-1 basis-48 font-semibold`}
                  value={branch.label}
                  disabled={disabled}
                  onChange={e => update(branch.id, { label: e.target.value })}
                  placeholder="Όνομα καταστήματος (π.χ. Κατάστημα Οίας)"
                  aria-label="Όνομα καταστήματος"
                />
                <button
                  type="button"
                  disabled={disabled}
                  aria-pressed={Boolean(branch.is_primary)}
                  onClick={() => onChange(withPrimary(branches, branch.id))}
                  className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors disabled:opacity-50 ${branch.is_primary ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'}`}
                  title="Κύριο κατάστημα (προεπιλεγμένος τόπος παράδοσης)"
                >
                  <Star size={14} className={branch.is_primary ? 'fill-laurel-500 text-laurel-500' : ''} /> {branch.is_primary ? 'Κύριο' : 'Ορισμός κύριου'}
                </button>
                <IconButton icon={Trash2} label="Αφαίρεση καταστήματος" danger disabled={disabled} onClick={() => remove(branch.id)} />
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-6">
                <input className={`${FIELD_INPUT} col-span-2 sm:col-span-3`} disabled={disabled} value={branch.street ?? ''} onChange={e => update(branch.id, { street: e.target.value })} placeholder="Οδός & αριθμός" aria-label="Οδός και αριθμός" />
                <input className={`${FIELD_INPUT} sm:col-span-1`} disabled={disabled} value={branch.postal_code ?? ''} onChange={e => update(branch.id, { postal_code: e.target.value })} placeholder="ΤΚ" aria-label="Ταχυδρομικός κώδικας" />
                <input className={`${FIELD_INPUT} sm:col-span-2`} disabled={disabled} value={branch.city ?? ''} onChange={e => update(branch.id, { city: e.target.value })} placeholder="Πόλη / νησί" aria-label="Πόλη ή νησί" />
                <div className="col-span-2">
                  <CountrySelect disabled={disabled} value={branch.country || customer.country} onChange={code => update(branch.id, { country: code })} />
                </div>
                <input className={`${FIELD_INPUT} col-span-2`} disabled={disabled} value={branch.phone ?? ''} onChange={e => update(branch.id, { phone: e.target.value || null })} placeholder="Τηλέφωνο καταστήματος" aria-label="Τηλέφωνο καταστήματος" />
                <input className={`${FIELD_INPUT} col-span-2`} disabled={disabled} value={branch.contact_person ?? ''} onChange={e => update(branch.id, { contact_person: e.target.value || null })} placeholder="Υπεύθυνος" aria-label="Υπεύθυνος καταστήματος" />
                <input className={`${FIELD_INPUT} col-span-2 sm:col-span-6`} disabled={disabled} value={branch.notes ?? ''} onChange={e => update(branch.id, { notes: e.target.value || null })} placeholder="Σημείωση (ωράριο, πρόσβαση, παραλαβή…)" aria-label="Σημείωση καταστήματος" />
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                <RegionPill location={location} />
                {typeof branch.latitude === 'number' && <span className="font-medium text-emerald-700">χειροκίνητη πινέζα</span>}
                {!isDomesticCountry(branch.country || customer.country) && <span className="flex items-center gap-1"><Globe2 size={12} /> εξωτερικό</span>}
              </div>
              {mismatch && (
                <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertTriangle size={14} className="shrink-0 text-amber-600" />
                  Η διεύθυνση αναφέρει {countryDisplayName(mismatch)} — η χώρα του καταστήματος είναι {countryDisplayName(branchCountry)}.
                  <Button size="sm" disabled={disabled} onClick={() => update(branch.id, { country: mismatch })}>Διόρθωση</Button>
                </div>
              )}
            </div>
          );
        })}
        </div>
      )}
    </div>
  );
}
