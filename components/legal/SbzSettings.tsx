import Spinner from '../ui/Spinner';
import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ShieldCheck } from 'lucide-react';
import { api } from '../../lib/supabase';
import { legalKeys } from '../../features/legal/keys';
import { LegalEnvironment } from '../../types';
import { Button, StatusPill } from '../ui/kit';
import { fieldLabelClass, inputBaseClass } from './issue/ui';

export const sbzStatusKey = ['legal_sbz_status'];
export function useSbzStatus() { return useQuery({queryKey:sbzStatusKey,queryFn:()=>api.callSbz('/sbz/status'),retry:false}); }

const environmentLabel = (environment: LegalEnvironment) => environment === 'dev' ? 'Δοκιμές' : 'Παραγωγή';
type ActivationCheckKey = 'sbz_approved' | 'numbering_reviewed' | 'backup_completed' | 'delivery_confirmed';
const activationChecklist: { key: ActivationCheckKey; label: string }[] = [
  { key: 'sbz_approved', label: 'Η SBZ έχει εγκρίνει τη χρήση του περιβάλλοντος παραγωγής.' },
  { key: 'numbering_reviewed', label: 'Έχω ελέγξει τις σειρές και την επόμενη αρίθμηση των πραγματικών παραστατικών.' },
  { key: 'backup_completed', label: 'Έχει ληφθεί πρόσφατο αντίγραφο ασφαλείας.' },
  { key: 'delivery_confirmed', label: 'Έχω επιβεβαιώσει τη ροή παραστατικών και δελτίων αποστολής.' },
];
const emptyActivationChecks = (): Record<ActivationCheckKey, boolean> => ({
  sbz_approved: false,
  numbering_reviewed: false,
  backup_completed: false,
  delivery_confirmed: false,
});

/**
 * Provider keys per environment. The selector here only chooses which key to configure or check;
 * the issuing environment itself is switched (and saved) in «Περιβάλλον έκδοσης».
 */
export default function SbzSettings({ currentEnvironment }: {
  currentEnvironment: LegalEnvironment;
}) {
  const [environment, setEnvironment] = useState<LegalEnvironment>(currentEnvironment);
  useEffect(() => { setEnvironment(currentEnvironment); }, [currentEnvironment]);
  const { data: status, error } = useSbzStatus();
  const cache = useQueryClient();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [activationChecks, setActivationChecks] = useState(emptyActivationChecks);
  const activationConfirmed = activationChecklist.every((item) => activationChecks[item.key]);
  useEffect(() => { setKey(''); setMessage(''); }, [environment]);
  const run = async (fn: () => Promise<unknown>, success: string) => {
    setBusy(true);
    setMessage('');
    try {
      await fn();
      setMessage(success);
      await cache.invalidateQueries({ queryKey: sbzStatusKey });
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="font-display text-lg font-bold text-slate-900">Ηλεκτρονική τιμολόγηση · SBZ</h2>
        <p className="mt-0.5 max-w-3xl text-sm text-slate-500">
          Τα παραστατικά αποστέλλονται αποκλειστικά στον πάροχο. Οι δοκιμές έχουν ανεξάρτητο αρχείο και αρίθμηση.
        </p>
      </div>

      <div className="space-y-5 p-5">
        <div className="divide-y divide-slate-100 border-b border-slate-100 pb-1">
          {(['dev', 'prod'] as const).map((item) => {
            const ready = !!status?.[item]?.ready;
            const configured = !!status?.[item]?.configured;
            return (
              <div key={item} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5 first:pt-0">
                <p className="text-sm font-semibold text-slate-900">{item === 'dev' ? 'Δοκιμαστικό περιβάλλον' : 'Πραγματικά παραστατικά'}</p>
                <StatusPill tone={ready ? 'success' : configured ? 'warning' : 'neutral'} icon={ready ? CheckCircle2 : undefined} className="max-w-full">
                  {ready ? 'Διαθέσιμο για έκδοση' : configured ? 'Ρυθμισμένο · αναμένει ενεργοποίηση' : 'Αναμένει στοιχεία σύνδεσης'}
                </StatusPill>
              </div>
            );
          })}
        </div>

        <div className="grid gap-4 md:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)] md:items-end">
          <label className="block min-w-0">
            <span className={fieldLabelClass}>Κλειδί για το περιβάλλον</span>
            <select
              disabled={busy}
              value={environment}
              onChange={(e) => setEnvironment(e.target.value as LegalEnvironment)}
              className={inputBaseClass}
            >
              <option value="dev">Δοκιμές</option>
              <option value="prod">Παραγωγή</option>
            </select>
          </label>
          <label className="block min-w-0">
            <span className={fieldLabelClass}>Κλειδί σύνδεσης SBZ</span>
            <input
              disabled={busy}
              type="password"
              autoComplete="new-password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              className={inputBaseClass}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            disabled={busy || !key.trim()}
            onClick={() => void run(async () => {
              await api.callSbz('/sbz/configure', { environment, apiKey: key });
              setKey('');
              await cache.invalidateQueries({ queryKey: legalKeys.settings() });
            }, `Η σύνδεση αποθηκεύτηκε στο περιβάλλον «${environmentLabel(environment)}». Ελέγξτε την παρακάτω.`)}
            className="max-sm:h-12"
          >
            Αποθήκευση
          </Button>
          <Button
            disabled={busy}
            onClick={() => void run(() => api.callSbz('/sbz/check', { environment }), 'Η σύνδεση με την SBZ επαληθεύτηκε.')}
            className="max-sm:h-12"
          >
            {busy ? <Spinner size={16} /> : <ShieldCheck size={16} />}
            Έλεγχος σύνδεσης
          </Button>
        </div>

        {status?.prod?.configured && !status?.productionEnabled && (
          <details className="rounded-xl border border-slate-200">
            <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-slate-800">
              Εφάπαξ ενεργοποίηση πραγματικών παραστατικών
            </summary>
            <div className="space-y-4 border-t border-slate-200 px-4 py-4">
              <div className="rounded-xl bg-amber-50 p-3 text-sm font-medium leading-5 text-amber-950">
                Αυτή η ενότητα εμφανίζεται μόνο μέχρι να ενεργοποιηθεί η παραγωγή. Πριν συνεχίσετε, πρέπει να έχει ολοκληρωθεί τουλάχιστον μία επιτυχής έκδοση στο δοκιμαστικό περιβάλλον και να μην υπάρχουν παλιά παραστατικά με άγνωστο περιβάλλον.
              </div>

              <div className="divide-y divide-slate-100">
                {activationChecklist.map((item) => (
                  <label key={item.key} className="flex min-h-11 cursor-pointer items-start gap-3 py-2.5 text-sm text-slate-800">
                    <input
                      type="checkbox"
                      checked={activationChecks[item.key]}
                      disabled={busy}
                      onChange={(event) => setActivationChecks((current) => ({ ...current, [item.key]: event.target.checked }))}
                      className="mt-0.5 h-4 w-4 shrink-0 accent-ink"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>

              <button
                type="button"
                disabled={busy || !activationConfirmed}
                onClick={() => void run(async () => {
                  await api.callSbz('/sbz/activate', { enabled: true, checks: activationChecks });
                  setActivationChecks(emptyActivationChecks());
                }, 'Η παραγωγή SBZ ενεργοποιήθηκε. Τα πραγματικά παραστατικά είναι πλέον διαθέσιμα για έκδοση.')}
                className="inline-flex min-h-10 items-center justify-center gap-2 rounded-xl bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-800 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy ? <Spinner size={16} /> : <ShieldCheck size={16} />}
                Ενεργοποίηση πραγματικών παραστατικών
              </button>
            </div>
          </details>
        )}

        {status?.unresolved?.length > 0 && (
          <details className="rounded-xl border border-amber-300 bg-amber-50 p-4">
            <summary className="cursor-pointer text-sm font-semibold text-amber-950">Παλιά παραστατικά που χρειάζονται έλεγχο ({status.unresolved.length})</summary>
            <p className="my-3 text-sm text-amber-900">Επιβεβαιώστε από το αρχικό αρχείο αν πρόκειται για δοκιμή ή πραγματικό παραστατικό. Η επιλογή καταγράφεται στο ιστορικό.</p>
            {status.unresolved.map((d: any) => (
              <div key={d.id} className="flex flex-wrap items-center gap-2 border-t border-amber-200 py-2 text-sm">
                <span className="mr-auto font-medium">{d.series}–{d.aa} · {d.issue_date}</span>
                {(['dev', 'prod'] as const).map((item) => (
                  <Button
                    key={item}
                    size="sm"
                    disabled={busy}
                    onClick={() => void run(() => api.callSbz('/sbz/legacy-environment', { documentId: d.id, environment: item }), 'Το περιβάλλον επιβεβαιώθηκε.')}
                    className="max-sm:h-11"
                  >
                    {item === 'dev' ? 'Ήταν δοκιμή' : 'Ήταν πραγματικό'}
                  </Button>
                ))}
              </div>
            ))}
          </details>
        )}

        {(message || error) && (
          <p role="status" className="rounded-xl bg-slate-100 p-3 text-sm font-medium text-slate-800">
            {message || (error as Error)?.message}
          </p>
        )}
      </div>
    </section>
  );
}
