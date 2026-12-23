import React from 'react';
import { AlertTriangle, ArrowRight, FlaskConical, Send, ShieldCheck } from 'lucide-react';
import type { LegalDocument, LegalDocumentLine, LegalEnvironment } from '../../../types';
import {
  documentIncludesDeliveryNote,
  formatSbzDispatchPlace,
  getLegalDocumentKindLabel,
  PAYMENT_METHOD_LABELS,
  resolveLegalCarrierLabel,
  resolveLegalVehicleLabel,
  resolveSbzDispatchMethod,
} from '../../../utils/legalDocuments';
import { SBZ_MOVE_PURPOSES } from '../../../features/legal/sbz';
import { formatLegalQuantity, getLegalLineDisplayQuantity, getLegalLineUnit, getLegalLineUnitMeta, summarizeLegalQuantities } from '../../../utils/legalUnits';
import { Button } from '../../ui/kit';
import { PickerModal } from './PickerModal';

const money = (value: number) => (Number(value) || 0).toLocaleString('el-GR', { style: 'currency', currency: 'EUR' });
const formatDate = (iso?: string | null) => {
  if (!iso) return '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : iso;
};

const Row = ({ label, value }: { label: string; value: React.ReactNode }) => (
  <div className="flex items-start justify-between gap-4 py-1">
    <dt className="shrink-0 text-sm text-slate-500">{label}</dt>
    <dd className="min-w-0 text-right text-sm font-medium tabular-nums text-slate-900">{value}</dd>
  </div>
);

const HEADING = 'mb-1 text-xs font-semibold text-slate-500';

/**
 * Final check before an irreversible send. Shows what this document type actually carries:
 * a 9.3 has no payment or values, an invoice has no movement unless it is a Τιμολόγιο-ΔΑ.
 */
export default function IssueConfirmModal({
  document,
  lines,
  environment,
  onConfirm,
  onCancel,
}: {
  document: LegalDocument;
  lines: LegalDocumentLine[];
  environment: LegalEnvironment;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const kindLabel = getLegalDocumentKindLabel(document.document_kind, document.aade_document_type);
  const deliveryNoteOnly = document.document_kind === 'delivery_note';
  const movement = documentIncludesDeliveryNote(document);
  const delivery = document.delivery || null;
  const partner = Boolean(document.counterpart.supplier_id);
  const dev = environment === 'dev';
  const method = resolveSbzDispatchMethod(delivery);
  const carrier = resolveLegalCarrierLabel(delivery);
  const purpose = delivery?.move_purpose === 19 && delivery?.move_purpose_title
    ? delivery.move_purpose_title
    : SBZ_MOVE_PURPOSES[Number(delivery?.move_purpose || 1)] || '—';
  const hasValues = lines.some((line) => Number(line.net_value) > 0);

  return (
    <PickerModal
      title={`Οριστική έκδοση · ${kindLabel}`}
      subtitle="Ελέγξτε τα βασικά στοιχεία. Μετά την αποστολή στη myDATA το παραστατικό δεν αλλάζει."
      onClose={onCancel}
      footer={(
        <>
          <span className={`mr-auto inline-flex items-center gap-1.5 text-sm font-semibold ${dev ? 'text-amber-900' : 'text-slate-900'}`}>
            {dev ? <FlaskConical size={15} aria-hidden /> : <ShieldCheck size={15} aria-hidden />} {dev ? 'Δοκιμές' : 'Παραγωγή'}
          </span>
          <Button onClick={onCancel} className="max-sm:h-12">Πίσω</Button>
          <Button variant="primary" icon={Send} onClick={onConfirm} autoFocus className="max-sm:h-12">{dev ? 'Έκδοση στις Δοκιμές' : 'Έκδοση'}</Button>
        </>
      )}
    >
      <div className="space-y-5">
        <div className={`flex items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm font-semibold ${dev ? 'border-amber-300 bg-amber-100 text-amber-950' : 'border-slate-900 bg-white text-slate-900'}`}>
          {dev ? <FlaskConical size={18} className="shrink-0" aria-hidden /> : <ShieldCheck size={18} className="shrink-0" aria-hidden />}
          {dev ? 'Δοκιμές · χωρίς φορολογική ισχύ' : 'Παραγωγή · πραγματικό παραστατικό'}
        </div>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-8">
          <div className="min-w-0">
            <h3 className={HEADING}>{partner ? 'Συνεργάτης' : 'Πελάτης'}</h3>
            <div className="break-words text-lg font-semibold leading-snug text-slate-900">{document.counterpart.name || '—'}</div>
            <div className="mt-0.5 text-sm text-slate-600">
              ΑΦΜ <span className="font-mono font-medium text-slate-900">{document.counterpart.vat_number || '—'}</span>
              {document.counterpart.tax_office ? ` · ΔΟΥ ${document.counterpart.tax_office}` : ''}
            </div>
          </div>
          <dl className="shrink-0 sm:min-w-56">
            <Row label="Ημερομηνία έκδοσης" value={formatDate(document.issue_date)} />
            <Row label="Τύπος ΑΑΔΕ" value={<span className="font-mono">{document.aade_document_type}</span>} />
            {!deliveryNoteOnly ? <Row label="Τρόπος πληρωμής" value={PAYMENT_METHOD_LABELS[document.payment_method_code] || '—'} /> : null}
          </dl>
        </div>

        <section>
          <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-2">
            <h3 className="text-xs font-semibold text-slate-500">Είδη</h3>
            <span className="text-xs text-slate-500">Γραμμές {lines.length.toLocaleString('el-GR')} · Ποσότητα {summarizeLegalQuantities(lines) || '—'}</span>
          </div>
          <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto">
            {lines.map((line) => (
              <li key={line.id} className="flex items-baseline gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1 break-words text-slate-900">{line.description || line.sku || '—'}</span>
                <span className="shrink-0 tabular-nums text-slate-600">{formatLegalQuantity(getLegalLineDisplayQuantity(line))} {getLegalLineUnitMeta(getLegalLineUnit(line)).short}</span>
                {!deliveryNoteOnly || hasValues ? <span className="w-24 shrink-0 text-right font-medium tabular-nums text-slate-900">{money(line.net_value)}</span> : null}
              </li>
            ))}
          </ul>
          {deliveryNoteOnly ? (
            <div className="border-t border-slate-200 pt-2">
              <dl className="ml-auto max-w-72">
                {hasValues ? <Row label="Αξία (ενημερωτικά)" value={money(document.totals.net)} /> : <Row label="Αξίες" value="Χωρίς αξίες · χωρίς ΦΠΑ" />}
              </dl>
            </div>
          ) : (
            <div className="border-t border-slate-200 pt-2">
              <dl className="ml-auto max-w-72">
                <Row label="Καθαρή αξία" value={money(document.totals.net)} />
                <Row label="ΦΠΑ" value={money(document.totals.vat)} />
                <div className="mt-1 flex items-baseline justify-between gap-4 border-t border-slate-900 pt-2">
                  <dt className="text-sm font-semibold text-slate-900">Σύνολο</dt>
                  <dd className="text-xl font-semibold tabular-nums text-slate-900">{money(document.totals.gross)}</dd>
                </div>
              </dl>
            </div>
          )}
        </section>

        {movement ? (
          <section className="border-t border-slate-200 pt-4">
            <h3 className={HEADING}>Διακίνηση</h3>
            <dl>
              <Row label="Σκοπός" value={purpose} />
              <Row
                label="Διαδρομή"
                value={(
                  <span className="inline-flex flex-wrap items-center justify-end gap-1.5">
                    {formatSbzDispatchPlace(delivery?.loading_address || null) || '—'}
                    <ArrowRight size={13} className="text-slate-400" aria-label="προς" /> {formatSbzDispatchPlace(delivery?.delivery_address || null, document.counterpart.country) || '—'}
                  </span>
                )}
              />
              <Row label="Τρόπος αποστολής" value={carrier && carrier !== method ? `${method} · ${carrier}` : method} />
              <Row label="Όχημα" value={resolveLegalVehicleLabel(delivery) || <span className="font-semibold text-amber-700">Δεν έχει δηλωθεί</span>} />
              <Row label="Έναρξη" value={`${formatDate(delivery?.dispatch_date)} · ${(delivery?.dispatch_time || '').slice(0, 5) || '—'}`} />
            </dl>
          </section>
        ) : (
          <p className="border-t border-slate-200 pt-4 text-sm text-slate-600">Χωρίς δελτίο διακίνησης: δεν συνοδεύει μεταφορά αγαθών.</p>
        )}

        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-3 text-sm font-medium leading-6 text-amber-950">
          <AlertTriangle size={17} className="mt-0.5 shrink-0" aria-hidden />
          <span>
            {deliveryNoteOnly
              ? 'Μετά την έκδοση το δελτίο δεν αλλάζει. Ακυρώνεται μόνο πριν ξεκινήσει η διακίνηση (πριν σκαναριστεί το QR «Διακίνηση»).'
              : movement
                ? 'Μετά την έκδοση δεν αλλάζει. Διόρθωση αξιών μόνο με πιστωτικό. Το QR «Διακίνηση» τυπώνεται στο έντυπο για τον μεταφορέα.'
                : 'Μετά την έκδοση το παραστατικό δεν αλλάζει. Διόρθωση γίνεται μόνο με πιστωτικό.'}
          </span>
        </div>
      </div>
    </PickerModal>
  );
}
