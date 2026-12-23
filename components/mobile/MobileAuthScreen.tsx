import Spinner from '../ui/Spinner';

import React, { useState } from 'react';
import { supabase, clearConfiguration } from '../../lib/supabase';
import BrandMark from '../ui/BrandMark';
import { AlertCircle, Settings, ShieldCheck } from 'lucide-react';
import { useUI } from '../UIProvider';
import { Button, Field, INPUT } from '../ui/kit';

/** 16px text: smaller makes the phone zoom into the field. */
const AUTH_INPUT = `${INPUT} h-12 text-base!`;

/** Same wording as the desktop sign-in; anything else is shown as it came. */
const AUTH_ERRORS: Record<string, string> = {
  'Invalid login credentials': 'Λάθος ηλ. ταχυδρομείο ή κωδικός.',
  'Email not confirmed': 'Το ηλ. ταχυδρομείο δεν έχει επιβεβαιωθεί ακόμη.',
  'User already registered': 'Υπάρχει ήδη λογαριασμός με αυτό το ηλ. ταχυδρομείο.',
  'Failed to fetch': 'Δεν υπάρχει σύνδεση με τον διακομιστή. Ελέγξτε το διαδίκτυο και δοκιμάστε ξανά.',
};

export default function MobileAuthScreen() {
  const [isLogin, setIsLogin] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const { showToast, confirm } = useUI();

  // Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setAuthError(null);

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password
        });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName } }
        });
        if (error) throw error;
        showToast("Ο λογαριασμός δημιουργήθηκε! Αναμένετε έγκριση.", "success");
      }
    } catch (error: any) {
      setAuthError(AUTH_ERRORS[error.message] ?? error.message);
    } finally {
      setIsLoading(false);
    }
  };

  const handleResetConfig = async () => {
    const yes = await confirm({
        title: 'Επαναφορά',
        message: 'Επαναφορά ρυθμίσεων σύνδεσης;',
        isDestructive: true,
        confirmText: 'Ναι'
    });
    if (yes) {
        clearConfiguration();
    }
  };

  return (
    <main className="flex min-h-dvh flex-col bg-slate-50 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))]">
      <button
        type="button"
        onClick={handleResetConfig}
        className="-mr-2 inline-flex h-11 items-center gap-2 self-end rounded-xl px-3 text-sm font-medium text-slate-500 active:bg-slate-200/60"
      >
        <Settings size={16} aria-hidden /> Επαναφορά σύνδεσης
      </button>

      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-6">
        <div className="mb-6 flex flex-col items-center text-center">
          <BrandMark size={76} />
          <h1 className="mt-3 font-display text-2xl font-bold text-slate-900">Ilios Kosmima ERP</h1>
        </div>

        <div className="rounded-3xl border border-slate-200 bg-white p-5">
          <h2 className="mb-4 font-display text-xl font-bold text-slate-900">{isLogin ? 'Είσοδος' : 'Νέος λογαριασμός'}</h2>
          <form onSubmit={handleAuth} className="space-y-4">
            {!isLogin && (
              <Field label="Ονοματεπώνυμο">
                <input type="text" required={!isLogin} autoComplete="name" value={fullName} onChange={e => setFullName(e.target.value)} className={AUTH_INPUT} />
              </Field>
            )}
            <Field label="Ηλ. ταχυδρομείο">
              <input type="email" required autoComplete="email" inputMode="email" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} className={AUTH_INPUT} />
            </Field>
            <Field label="Κωδικός">
              <input type="password" required autoComplete={isLogin ? 'current-password' : 'new-password'} value={password} onChange={e => setPassword(e.target.value)} className={AUTH_INPUT} />
            </Field>

            {authError && (
              <p role="alert" className="flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden /> {authError}
              </p>
            )}

            <Button type="submit" variant="primary" size="lg" disabled={isLoading} className="w-full">
              {isLoading ? <Spinner size={18} aria-label="Σύνδεση σε εξέλιξη" /> : (isLogin ? 'Είσοδος' : 'Εγγραφή')}
            </Button>
          </form>

          <button type="button" onClick={() => { setIsLogin(!isLogin); setAuthError(null); }} className="mt-2 block min-h-11 w-full rounded-lg text-center text-sm font-medium text-slate-600 active:bg-slate-50">
            {isLogin ? 'Δεν έχετε λογαριασμό; Εγγραφή' : 'Έχετε ήδη λογαριασμό; Είσοδος'}
          </button>
        </div>
      </div>

      <p className="flex items-center justify-center gap-2 text-xs text-slate-500">
        <ShieldCheck size={14} aria-hidden /> Ασφαλής σύνδεση · Ιδιωτική πρόσβαση
      </p>
    </main>
  );
}
