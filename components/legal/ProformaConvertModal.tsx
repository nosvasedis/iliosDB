import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import ReactDOM from 'react-dom';
import { ArrowRight, CheckCircle2, Copy, FileCheck2 } from 'lucide-react';
import { LegalDocument, ProformaDocument, ProformaDocumentLine } from '../../types';
import { getLegalDocumentDisplayNumber } from '../../utils/legalDocuments';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, OVERLAY, TABLE_HEAD } from '../ui/kit';

type ConvertStep = 'preview' | 'converting' | 'success';

interface ProformaConvertModalProps {
  isOpen: boolean;
  step: ConvertStep;
  proforma: ProformaDocument | null;
  lines: ProformaDocumentLine[];
  createdDocument: LegalDocument | null;
  errorMessage?: string | null;
  onConfirm: () => void;
  onClose: () => void;
  onOpenInvoice: () => void;
  money: (value: number) => string;
}

export default function ProformaConvertModal({
  isOpen,
  step,
  proforma,
  lines,
  createdDocument,
  errorMessage,
  onConfirm,
  onClose,
  onOpenInvoice,
  money,
}: ProformaConvertModalProps) {
  // Closing is blocked while the draft is being created, exactly like the close button.
  useEscapeToClose(onClose, !isOpen || !proforma || step === 'converting');

  if (!isOpen || !proforma) return null;

  const proformaNumber = getLegalDocumentDisplayNumber(proforma);
  const invoiceNumber = createdDocument ? getLegalDocumentDisplayNumber(createdDocument) : '—';

  return ReactDOM.createPortal(
    <div className={`fixed inset-0 z-700 flex items-center justify-center p-4 ${OVERLAY}`}>
      <div role="dialog" aria-modal="true" aria-labelledby="proforma-convert-title" className={`${DIALOG} w-full max-w-2xl`}>
        <DialogHeader
          titleId="proforma-convert-title"
          icon={step === 'success' ? CheckCircle2 : Copy}
          title={step === 'success' ? 'Μετατροπή ολοκληρώθηκε' : 'Μετατροπή σε τιμολόγιο'}
          description={(
            <>
              {step === 'preview' && 'Ελέγξτε τα στοιχεία πριν δημιουργήσετε πρόχειρο τιμολόγιο'}
              {step === 'converting' && 'Δημιουργία πρόχειρου τιμολογίου…'}
              {step === 'success' && 'Το προτιμολόγιο σημειώθηκε ως μετατραπέν'}
            </>
          )}
          onClose={step !== 'converting' ? onClose : undefined}
        />

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {step === 'preview' && (
            <div className="space-y-5">
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)] sm:items-start">
                <div>
                  <div className="text-xs text-slate-500">Από προτιμολόγιο</div>
                  <div className="mt-0.5 font-mono text-base font-semibold text-slate-900">{proformaNumber}</div>
                  <div className="mt-1 text-sm font-medium text-slate-900">{proforma.counterpart.name || '—'}</div>
                  <div className="font-mono text-xs text-slate-500">ΑΦΜ {proforma.counterpart.vat_number || '—'}</div>
                </div>
                <ArrowRight size={20} className="mt-4 hidden text-slate-400 sm:block" aria-hidden />
                <div>
                  <div className="text-xs text-slate-500">Θα δημιουργηθεί</div>
                  <div className="mt-0.5 text-base font-semibold text-slate-900">Πρόχειρο Τιμολόγιο – Δελτίο Αποστολής 1.1</div>
                  <div className="mt-1 text-sm font-medium text-slate-900">Δεν αποστέλλεται αυτόματα στη myDATA</div>
                  <div className="text-xs text-slate-500">Θα ανοίξει στην καρτέλα «Δημιουργία» για έλεγχο και υποβολή</div>
                </div>
              </div>

              <div>
                <div className="pb-2 text-sm font-semibold text-slate-900">Γραμμές ({formatNumber(lines.length)})</div>
                <div className="max-h-56 overflow-y-auto border-y border-slate-200">
                  <table className="min-w-full text-sm">
                    <thead className={`sticky top-0 ${TABLE_HEAD}`}>
                      <tr>
                        <th className="px-3 py-2 font-semibold">Περιγραφή</th>
                        <th className="px-3 py-2 text-right font-semibold">Ποσ.</th>
                        <th className="px-3 py-2 text-right font-semibold">Σύνολο</th>
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((line) => (
                        <tr key={line.id} className="border-b border-slate-100 last:border-b-0">
                          <td className="px-3 py-2">
                            <div className="font-medium text-slate-900">{line.description}</div>
                            {line.item_code && <div className="font-mono text-xs text-slate-500">{line.item_code}</div>}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">{formatNumber(line.quantity)}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{money(line.gross_value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-baseline justify-between px-3 pt-3">
                  <span className="text-sm font-semibold text-slate-900">Συνολική αξία</span>
                  <span className="text-lg font-semibold tabular-nums text-slate-900">{money(proforma.totals.gross)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950">
                Το προτιμολόγιο θα σημειωθεί ως «Μετατράπηκε» και θα συνδεθεί με το νέο τιμολόγιο. Μπορείτε να το εκτυπώσετε μόνο για αρχείο.
              </div>
            </div>
          )}

          {step === 'converting' && (
            <div className="flex flex-col items-center justify-center gap-4 py-16 text-center">
              <Spinner size={40} className="text-slate-700" />
              <div className="text-lg font-semibold text-slate-900">Δημιουργία πρόχειρου τιμολογίου…</div>
              <div className="max-w-sm text-sm text-slate-500">
                Αντιγραφή γραμμών και στοιχείων πελάτη από {proformaNumber}
              </div>
            </div>
          )}

          {step === 'success' && createdDocument && (
            <div className="space-y-5">
              <div className="flex items-center justify-center gap-6 py-4 text-center">
                <div>
                  <div className="text-xs text-slate-500">Προτιμολόγιο</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-900">{proformaNumber}</div>
                </div>
                <ArrowRight className="text-slate-400" size={22} aria-hidden />
                <div>
                  <div className="text-xs text-slate-500">Τιμολόγιο</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-900">{invoiceNumber}</div>
                </div>
              </div>
              <div className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-900">
                Το πρόχειρο τιμολόγιο είναι έτοιμο, με δελτίο αποστολής. Ελέγξτε πελάτη και Διακίνηση (ή αποεπιλέξτε τη διακίνηση αν δεν φεύγουν αγαθά) και εκδώστε όταν είστε έτοιμοι.
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-sm font-semibold text-red-800">
              {errorMessage}
            </div>
          )}
        </div>

        {step !== 'converting' && (
          <DialogFooter>
            {step === 'preview' && (
              <>
                <Button onClick={onClose} className="max-sm:h-12">Ακύρωση</Button>
                <Button variant="primary" icon={Copy} onClick={onConfirm} className="max-sm:h-12">Δημιουργία τιμολογίου</Button>
              </>
            )}
            {step === 'success' && (
              <>
                <Button onClick={onClose} className="max-sm:h-12">Κλείσιμο</Button>
                <Button variant="primary" icon={FileCheck2} onClick={onOpenInvoice} className="max-sm:h-12">Άνοιγμα τιμολογίου</Button>
              </>
            )}
          </DialogFooter>
        )}
      </div>
    </div>,
    document.body,
  );
}
