import { formatNumber } from '../../utils/numberFormat';
import { formatLegalQuantity, getLegalLineDisplayQuantity, getLegalLineUnit, getLegalLineUnitMeta } from '../../utils/legalUnits';
import React, { useDeferredValue, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { LegalArchiveRecord } from '../../types';
import { issuedSkuPricing, searchIssuedSkus, IssuedSkuFilters } from '../../features/legal/skuIssuedSearch';
import { getLegalDocumentDisplayNumber } from '../../utils/legalDocuments';
import { normalizeSkuQuery } from '../../utils/skuSearchMatch';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, StatusPill } from '../ui/kit';
import { fieldLabelClass, inputBaseClass } from './issue/ui';

const kinds = { invoice: 'Τιμολόγιο', invoice_delivery: 'Τιμολόγιο - ΔΑ', credit: 'Πιστωτικό', delivery_note: 'Δελτίο αποστολής', proforma: 'Προτιμολόγιο' };
const emptyFilters: IssuedSkuFilters = { query: '', customer: '', from: '', to: '', includeCancelled: false };
const PAGE_SIZE = 30;

export default function IssuedSkuSearch({ open, onClose, records, loading, renderDetails }: {
  /** The search keeps its text while closed. */
  open: boolean;
  onClose: () => void;
  records: LegalArchiveRecord[];
  loading: boolean;
  renderDetails: (record: LegalArchiveRecord) => React.ReactNode;
}) {
  const [filters, setFilters] = useState(emptyFilters);
  const [page, setPage] = useState(1);
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const deferred = useDeferredValue(filters);
  const results = useMemo(() => open ? searchIssuedSkus(records, deferred) : [], [records, deferred, open]);
  const pages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const update = (patch: Partial<IssuedSkuFilters>) => { setFilters((current) => ({ ...current, ...patch })); setPage(1); setDetailKey(null); };
  const validQuery = normalizeSkuQuery(deferred.query).length >= 2;
  const invalidDates = !!filters.from && !!filters.to && filters.from > filters.to;

  if (!open) return null;

  return <section id="issued-sku-search" aria-label="Αναζήτηση SKU σε παραστατικά" className="rounded-2xl border border-slate-200 bg-white">
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 py-2 pl-4 pr-2 sm:pl-5">
      <h3 className="text-sm font-semibold text-slate-900">Αναζήτηση SKU σε παραστατικά</h3>
      <IconButton icon={X} label="Κλείσιμο αναζήτησης SKU" onClick={onClose} className="max-sm:h-11 max-sm:w-11" />
    </div>
    <div className="space-y-4 p-4 sm:p-5">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <label className="block"><span className={fieldLabelClass}>SKU / κωδικός είδους</span><input autoFocus value={filters.query} onChange={(event) => update({ query: event.target.value })} placeholder="π.χ. DA001 ή DA001D" className={inputBaseClass} /></label>
        <label className="block"><span className={fieldLabelClass}>Πελάτης ή ΑΦΜ</span><input value={filters.customer} onChange={(event) => update({ customer: event.target.value })} placeholder="Όλοι οι πελάτες" className={inputBaseClass} /></label>
        <label className="block"><span className={fieldLabelClass}>Από</span><input type="date" value={filters.from} onChange={(event) => update({ from: event.target.value })} className={inputBaseClass} /></label>
        <label className="block"><span className={fieldLabelClass}>Έως</span><input type="date" value={filters.to} onChange={(event) => update({ to: event.target.value })} className={inputBaseClass} /></label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
        <label className="flex min-h-11 items-center gap-2.5 text-slate-700 sm:min-h-0"><input type="checkbox" className="h-4 w-4 shrink-0 accent-ink" checked={filters.includeCancelled} onChange={(event) => update({ includeCancelled: event.target.checked })} /> Συμπερίληψη ακυρωμένων</label>
        <Button variant="quiet" size="sm" onClick={() => update(emptyFilters)} className="max-sm:h-11">Καθαρισμός</Button>
      </div>
      <p className="text-xs leading-5 text-slate-500">Αναζήτηση σε όλο το αρχείο, ανεξάρτητα από τα φίλτρα του πίνακα. Ο βασικός SKU βρίσκει και τις παραλλαγές του. Οι τιμές είναι οι αποθηκευμένες κατά την έκδοση, χωρίς ΦΠΑ. Τα πιστωτικά εμφανίζονται ξεχωριστά ως πιστώσεις.</p>
      <div role="status" aria-live="polite" className="text-sm font-medium text-slate-700">
        {loading ? 'Φόρτωση παραστατικών…' : invalidDates ? 'Η ημερομηνία «Από» πρέπει να προηγείται της «Έως».' : !validQuery ? 'Πληκτρολογήστε τουλάχιστον 2 χαρακτήρες SKU.' : filters !== deferred ? 'Αναζήτηση…' : `${formatNumber(results.length)} γραμμές σε ${new Set(results.map((row) => row.record.key)).size} παραστατικά`}
      </div>
      {!loading && !invalidDates && validQuery && results.length === 0 && <EmptyState variant="plain" size="compact" icon={Search} title="Δεν βρέθηκαν εκδοθέντα παραστατικά με αυτά τα κριτήρια." />}
      {!loading && !invalidDates && validQuery && results.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE).map((row) => {
        const { record, match } = row;
        const document = record.document;
        const line = match.line;
        const pricing = issuedSkuPricing(line);
        const money = (value: number) => new Intl.NumberFormat('el-GR', { style: 'currency', currency: document.currency || 'EUR' }).format(value);
        const credit = document.document_kind === 'credit';
        return <article key={row.key} className="border-t border-slate-200">
          <div className="space-y-2.5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><SkuColorizedText sku={row.sku} className="text-base" /><p className="text-sm text-slate-600">{line.source_metadata?.item_description || line.description}</p></div>
              <div className="flex flex-wrap gap-1.5"><StatusPill tone={credit ? 'danger' : 'neutral'}>{kinds[document.document_kind]}</StatusPill><StatusPill tone={document.status === 'cancelled' ? 'neutral' : 'success'}>{document.status === 'cancelled' ? 'Ακυρώθηκε' : 'Εκδόθηκε'}</StatusPill></div>
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-sm"><div className="font-semibold text-slate-900">{row.customer}<span className="ml-2 font-normal text-slate-500">ΑΦΜ {document.counterpart.vat_number || '—'}</span></div><div className="text-slate-600">{getLegalDocumentDisplayNumber(document)} · {document.issue_date.slice(0, 10).split('-').reverse().join('/')}</div></div>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm sm:grid-cols-3 xl:grid-cols-6">
              {[
                ['Ποσότητα', `${formatLegalQuantity(getLegalLineDisplayQuantity(line))} ${getLegalLineUnitMeta(getLegalLineUnit(line)).short}`],
                ['Αρχική τιμή / μον.', row.hasPrice && pricing.original !== null ? money(pricing.original) : '—'],
                ['Έκπτωση', !row.hasPrice ? '—' : pricing.discount === null ? 'Δεν καταγράφηκε' : `${pricing.discount}%${pricing.discountAmount !== null && pricing.discountAmount > 0 ? ` · ${money(pricing.discountAmount)}` : ''}`],
                ['Τιμή έκδοσης / μον.', row.hasPrice ? money(line.unit_price) : '—'],
                [credit ? 'Καθαρή αξία πίστωσης' : 'Καθαρή αξία γραμμής', row.hasPrice ? money(line.net_value) : '—'],
                ['Σύνολο με ΦΠΑ', row.hasPrice ? money(line.gross_value) : '—'],
              ].map(([label, value]) => <div key={label}><dt className="text-xs text-slate-500">{label}</dt><dd className="mt-0.5 font-semibold tabular-nums text-slate-900">{value}</dd></div>)}
            </dl>
            {row.hasPrice && <p className="text-xs text-slate-500">ΦΠΑ γραμμής: {money(line.vat_amount)}. Το ποσό έκπτωσης αφορά όλη τη γραμμή.</p>}
            {!row.hasPrice && <p className="text-xs text-amber-800">{row.fromDeliveryNote ? 'Το SKU προέρχεται από συνδεδεμένο Δελτίο Αποστολής. Δεν υπάρχει επιμέρους τιμή στο τιμολόγιο.' : 'Παραστατικό διακίνησης — δεν αποτελεί τιμή πώλησης.'}</p>}
            {line.source_metadata?.line_comments && <p className="text-xs text-slate-500">{line.source_metadata.line_comments}</p>}
            <button type="button" aria-expanded={detailKey === row.key} onClick={() => setDetailKey(detailKey === row.key ? null : row.key)} className="inline-flex min-h-11 items-center text-sm font-semibold text-slate-700 underline decoration-slate-300 underline-offset-4 hover:text-slate-900 sm:min-h-0">{detailKey === row.key ? 'Κλείσιμο στοιχείων' : 'Στοιχεία παραστατικού'}</button>
          </div>
          {detailKey === row.key && renderDetails(record)}
        </article>;
      })}
      {validQuery && !loading && !invalidDates && pages > 1 && <div className="flex items-center justify-between text-sm"><Button size="sm" className="max-sm:h-11" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Προηγούμενη</Button><span>Σελίδα {formatNumber(currentPage)} / {formatNumber(pages)}</span><Button size="sm" className="max-sm:h-11" disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>Επόμενη</Button></div>}
    </div>
  </section>;
}
