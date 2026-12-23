import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useEffect, useRef } from 'react';
import { Undo2, Info, XCircle } from 'lucide-react';
import type { LegalDocument, LegalDocumentLine } from '../../types';
import { buildCreditDraft } from '../../features/legal/sbz';
import { getLegalDocumentDisplayNumber } from '../../utils/legalDocuments';
import { Button, DIALOG, DialogFooter, DialogHeader, OVERLAY } from '../ui/kit';

const money = (value: number) => value.toLocaleString('el-GR', { style: 'currency', currency: 'EUR' });

/** Per-line problem with the requested credit quantity, or null when it is valid. */
const quantityProblem = (quantity: number, available: number): string | null => {
  if (!Number.isFinite(quantity) || quantity < 0) return 'Μη έγκυρη ποσότητα.';
  if (quantity > available) return `Έως ${formatNumber(available)} διαθέσιμα.`;
  return null;
};

export default function CreditDocumentModal({ original, lines, available, reservedLines, onClose, onCreate }: {
  original: LegalDocument;
  lines: LegalDocumentLine[];
  available: Record<string, number>;
  reservedLines: LegalDocumentLine[];
  onClose: () => void;
  onCreate: (bundle: ReturnType<typeof buildCreditDraft>) => Promise<void>;
}) {
  const [quantities, setQuantities] = useState(available);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useRestartDraft('Πιστωτικό παραστατικό', quantities, { busy });

  const dialog = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => previous?.focus();
  }, []);

  const problems = Object.fromEntries(lines.map((line) => [line.id, quantityProblem(Number(quantities[line.id] ?? 0), available[line.id] || 0)]));
  const hasProblems = Object.values(problems).some(Boolean);
  const selectedQuantity = lines.reduce((sum, line) => sum + (Number(quantities[line.id]) || 0), 0);
  const availableQuantity = lines.reduce((sum, line) => sum + (available[line.id] || 0), 0);
  const estimatedGross = lines.reduce((sum, line) => {
    const quantity = Number(quantities[line.id]) || 0;
    return line.quantity > 0 ? sum + (line.gross_value / line.quantity) * quantity : sum;
  }, 0);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      if (hasProblems) throw new Error('Επιλέξτε ποσότητες μέχρι το διαθέσιμο υπόλοιπο.');
      if (selectedQuantity <= 0) throw new Error('Επιλέξτε τουλάχιστον μία ποσότητα για πίστωση.');
      await onCreate(buildCreditDraft(original, lines, quantities, reservedLines));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Escape' && !busy) {
      event.preventDefault();
      onClose();
    }
    if (event.key === 'Tab') {
      const items = dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)');
      if (!items?.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const setAll = (mode: 'all' | 'none') => setQuantities(Object.fromEntries(lines.map((line) => [line.id, mode === 'all' ? available[line.id] || 0 : 0])));

  return (
    <div className={`fixed inset-0 z-100 flex items-center justify-center p-3 sm:p-6 ${OVERLAY}`}>
      <section ref={dialog} tabIndex={-1} onKeyDown={onKeyDown} role="dialog" aria-modal="true" aria-labelledby="credit-title" className={`${DIALOG} w-full max-w-2xl outline-hidden`}>
        <DialogHeader
          titleId="credit-title"
          icon={Undo2}
          title="Έκδοση πιστωτικού"
          description={<>Για το τιμολόγιο <span className="font-semibold text-slate-900">{getLegalDocumentDisplayNumber(original)}</span> · {original.counterpart.name}</>}
          onClose={onClose}
          closeDisabled={busy}
        />
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <p className="mb-4 flex items-start gap-2 text-sm leading-relaxed text-slate-700">
            <Info size={16} className="mt-0.5 shrink-0 text-slate-500" />
            <span>Έχουν επιλεγεί όλες οι διαθέσιμες ποσότητες. Μειώστε τις για μερική πίστωση. Οι αρχικές τιμές, εκπτώσεις και φόροι διατηρούνται. Δημιουργείται προσχέδιο· τίποτα δεν εκδίδεται πριν τον έλεγχο.</span>
          </p>
          <div>
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2 text-xs font-semibold text-slate-500">
              <span>Είδος</span>
              <span className="flex items-center gap-1">
                <button type="button" onClick={() => setAll('all')} disabled={busy} className="min-h-11 rounded-lg px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 sm:min-h-8">Όλα</button>
                <button type="button" onClick={() => setAll('none')} disabled={busy} className="min-h-11 rounded-lg px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 sm:min-h-8">Κανένα</button>
                <span className="ml-1">Ποσότητα πίστωσης</span>
              </span>
            </div>
            <div className="divide-y divide-slate-100">
              {lines.map((line) => {
                const problem = problems[line.id];
                const lineAvailable = available[line.id] || 0;
                return (
                  <label key={line.id} className={`flex items-start justify-between gap-4 py-3 ${problem ? 'bg-red-50/50' : lineAvailable === 0 ? 'opacity-60' : ''}`}>
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-medium text-slate-900">{line.description}</span>
                      <span className="text-xs text-slate-500">
                        Διαθέσιμα για πίστωση: {formatNumber(lineAvailable)}
                        {line.quantity > 0 ? ` · ${money(line.gross_value / line.quantity)}/τεμ.` : ''}
                      </span>
                      {problem ? <span className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-red-700"><XCircle size={12} /> {problem}</span> : null}
                    </span>
                    <input
                      aria-label={`Ποσότητα πίστωσης ${line.description}`}
                      aria-invalid={!!problem || undefined}
                      type="number"
                      min={0}
                      max={lineAvailable}
                      step="any"
                      value={quantities[line.id] ?? 0}
                      disabled={lineAvailable === 0}
                      onChange={(event) => setQuantities((current) => ({ ...current, [line.id]: Number(event.target.value) }))}
                      className={`h-11 w-24 shrink-0 rounded-xl border bg-white px-3 text-right text-base font-semibold tabular-nums text-slate-900 outline-hidden transition-colors focus:ring-3 sm:h-10 sm:text-sm disabled:bg-slate-50 ${problem ? 'border-red-400 focus:border-red-600 focus:ring-red-100' : 'border-slate-200 focus:border-laurel-500 focus:ring-laurel-500/15'}`}
                    />
                  </label>
                );
              })}
            </div>
          </div>
          {error && <p role="alert" className="mt-3 rounded-xl border border-red-300 bg-red-50 px-3.5 py-3 text-sm font-semibold text-red-800">{error}</p>}
        </div>
        <DialogFooter>
          <div className="mr-auto text-sm text-slate-600">
            Επιλογή: <span className="font-semibold tabular-nums text-slate-900">{formatNumber(selectedQuantity)}</span> από {formatNumber(availableQuantity)} τεμ.
            <span className="ml-2">≈ <span className="font-semibold tabular-nums text-slate-900">{money(estimatedGross)}</span></span>
          </div>
          <Button onClick={onClose} disabled={busy} className="max-sm:h-12">Πίσω</Button>
          <Button variant="primary" disabled={busy || hasProblems || selectedQuantity <= 0} onClick={() => void create()} className="max-sm:h-12">
            {busy && <Spinner size={16} />}{busy ? 'Αποθηκεύεται…' : 'Δημιουργία προσχεδίου'}
          </Button>
        </DialogFooter>
      </section>
    </div>
  );
}
