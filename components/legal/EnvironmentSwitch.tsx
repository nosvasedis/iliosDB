import Spinner from '../ui/Spinner';
import React from 'react';
import { CheckCircle2, FlaskConical, ShieldCheck } from 'lucide-react';
import type { LegalEnvironment } from '../../types';

interface EnvironmentStatus {
  configured?: boolean;
  ready?: boolean;
}

const OPTIONS: Array<{ id: LegalEnvironment; title: string; detail: string; icon: typeof ShieldCheck }> = [
  { id: 'dev', title: 'Δοκιμές', detail: 'Δοκιμαστικό myDATA/SBZ. Ξεχωριστή αρίθμηση, χωρίς φορολογική ισχύ. Για ελέγχους πριν από πραγματική έκδοση.', icon: FlaskConical },
  { id: 'prod', title: 'Παραγωγή', detail: 'Πραγματικά παραστατικά με ΜΑΡΚ στη myDATA μέσω SBZ. Ό,τι εκδίδεται εδώ ισχύει φορολογικά.', icon: ShieldCheck },
];

/**
 * The single place where the issuing environment changes. Each switch is confirmed and saved
 * immediately (not with the rest of the settings form), so the screen and the server never disagree.
 */
export default function EnvironmentSwitch({
  current,
  status,
  busy,
  readOnly,
  onSwitch,
}: {
  current: LegalEnvironment;
  status?: Partial<Record<LegalEnvironment, EnvironmentStatus>> | null;
  busy?: boolean;
  readOnly?: boolean;
  onSwitch: (next: LegalEnvironment) => void;
}) {
  return (
    <section className={`overflow-hidden rounded-2xl border bg-white ${current === 'dev' ? 'border-amber-300' : 'border-slate-200'}`}>
      <div className={`flex flex-wrap items-start justify-between gap-3 border-b px-5 py-4 ${current === 'dev' ? 'border-amber-200 bg-amber-50' : 'border-slate-100'}`}>
        <div className="min-w-0">
          <h2 className="font-display text-lg font-bold text-slate-900">Περιβάλλον έκδοσης</h2>
          <p className="mt-0.5 max-w-3xl text-sm text-slate-600">
            Ορίζει πού διαβιβάζονται τα νέα παραστατικά. Η αλλαγή αποθηκεύεται αμέσως, μετά από επιβεβαίωση, και φαίνεται σε όλες τις καρτέλες.
          </p>
        </div>
        <span className={`inline-flex items-center h-7 gap-1.5 rounded-md px-2.5 text-sm font-semibold ${current === 'dev' ? 'bg-amber-200 text-amber-950' : 'bg-emerald-50 text-emerald-800'}`}>
          <span className={`h-2 w-2 rounded-full ${current === 'dev' ? 'bg-amber-600' : 'bg-emerald-600'}`} aria-hidden />
          Τώρα: {current === 'dev' ? 'Δοκιμές' : 'Παραγωγή'}
        </span>
      </div>
      <div role="radiogroup" aria-label="Περιβάλλον έκδοσης" className="grid gap-3 p-5 sm:grid-cols-2">
        {OPTIONS.map((option) => {
          const Icon = option.icon;
          const active = option.id === current;
          const state = status?.[option.id];
          const tone = option.id === 'dev' ? 'amber' : 'emerald';
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={busy || readOnly || active}
              onClick={() => onSwitch(option.id)}
              className={`group relative flex min-h-28 flex-col items-start gap-2 rounded-xl border p-4 text-left transition-colors disabled:cursor-default ${
                active
                  ? tone === 'amber' ? 'border-amber-500 bg-amber-50 ring-1 ring-amber-500' : 'border-emerald-600 bg-emerald-50/60 ring-1 ring-emerald-600'
                  : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className={`inline-flex items-center gap-2 text-sm font-semibold ${active ? (tone === 'amber' ? 'text-amber-900' : 'text-emerald-900') : 'text-slate-800'}`}>
                  <Icon size={16} /> {option.title}
                </span>
                {active ? <CheckCircle2 size={18} className={tone === 'amber' ? 'text-amber-600' : 'text-emerald-600'} /> : busy ? <Spinner size={16} className="text-slate-400" /> : (
                  <span className="text-xs font-semibold text-slate-600 group-hover:text-slate-900">Μετάβαση</span>
                )}
              </div>
              <p className="text-sm leading-5 text-slate-600">{option.detail}</p>
              <span className={`mt-auto text-xs font-medium ${state?.ready ? 'text-emerald-700' : 'text-slate-500'}`}>
                {state?.ready ? 'Σύνδεση SBZ έτοιμη' : state?.configured ? 'Σύνδεση SBZ ρυθμισμένη · αναμένει ενεργοποίηση' : 'Χωρίς κλειδί SBZ'}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
