import Spinner from './ui/Spinner';

import React, { useState } from 'react';
import { supabase, clearConfiguration } from '../lib/supabase';
import BrandMark from './ui/BrandMark';
import { ShieldCheck, AlertCircle, Clock, Settings } from 'lucide-react';
import { useUI } from './UIProvider';
import { useIsMobile } from '../hooks/useIsMobile';
import MobileAuthScreen from './mobile/MobileAuthScreen';
import { Button, Field, INPUT, StatusPill } from './ui/kit';

/** The sign-in service answers in English; the common cases are said in Greek, anything else is shown as it came. */
const AUTH_ERRORS: Record<string, string> = {
  'Invalid login credentials': 'Λάθος ηλ. ταχυδρομείο ή κωδικός.',
  'Email not confirmed': 'Το ηλ. ταχυδρομείο δεν έχει επιβεβαιωθεί ακόμη.',
  'User already registered': 'Υπάρχει ήδη λογαριασμός με αυτό το ηλ. ταχυδρομείο.',
  'Failed to fetch': 'Δεν υπάρχει σύνδεση με τον διακομιστή. Ελέγξτε το διαδίκτυο και δοκιμάστε ξανά.',
};

export default function AuthScreen() {
  const isMobile = useIsMobile();
  const [isLogin, setIsLogin] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const { showToast, confirm } = useUI();

  // Form State
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');

  if (isMobile) {
      return <MobileAuthScreen />;
  }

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
        // AuthProvider will pick up the session change automatically
      } else {
        // Sign Up
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              full_name: fullName
            }
          }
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
          title: 'Επαναφορά Ρυθμίσεων',
          message: 'Θέλετε να διαγράψετε τα αποθηκευμένα API Keys και να επιστρέψετε στην αρχική ρύθμιση;',
          isDestructive: true,
          confirmText: 'Επαναφορά'
      });
      if (yes) {
          clearConfiguration();
      }
  };

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center bg-slate-50 px-4 py-10">
      <button
        type="button"
        onClick={handleResetConfig}
        className="absolute right-4 top-4 inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium text-slate-500 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
        title="Διαγραφή των αποθηκευμένων στοιχείων σύνδεσης και επιστροφή στην αρχική ρύθμιση"
      >
        <Settings size={16} aria-hidden /> Επαναφορά σύνδεσης
      </button>

      <div className="mb-8 flex flex-col items-center text-center">
        <BrandMark size={80} />
        <h1 className="mt-4 font-display text-3xl font-bold text-slate-900">Ilios Kosmima ERP</h1>
        <p className="mt-1 text-sm text-slate-500">Σύστημα Διαχείρισης Παραγωγής</p>
      </div>

      <div className="w-full max-w-sm rounded-3xl border border-slate-200 bg-white p-6">
        <h2 className="mb-5 font-display text-xl font-bold text-slate-900">{isLogin ? 'Είσοδος' : 'Νέος λογαριασμός'}</h2>
        <form onSubmit={handleAuth} className="space-y-4">
          {!isLogin && (
            <Field label="Ονοματεπώνυμο">
              <input
                type="text"
                required={!isLogin}
                autoComplete="name"
                value={fullName}
                onChange={e => setFullName(e.target.value)}
                className={`${INPUT} h-11`}
                placeholder="π.χ. Γιάννης Παπαδόπουλος"
              />
            </Field>
          )}
          <Field label="Ηλ. ταχυδρομείο">
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className={`${INPUT} h-11`}
              placeholder="name@ilios.gr"
            />
          </Field>
          <Field label="Κωδικός">
            <input
              type="password"
              required
              autoComplete={isLogin ? 'current-password' : 'new-password'}
              value={password}
              onChange={e => setPassword(e.target.value)}
              className={`${INPUT} h-11`}
              placeholder="••••••••"
            />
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

        <button
          type="button"
          onClick={() => { setIsLogin(!isLogin); setAuthError(null); }}
          className="mt-4 block w-full rounded-lg py-2 text-center text-sm font-medium text-slate-600 transition-colors hover:text-slate-900"
        >
          {isLogin ? 'Δεν έχετε λογαριασμό; Εγγραφή' : 'Έχετε ήδη λογαριασμό; Είσοδος'}
        </button>
      </div>

      <p className="mt-6 flex items-center gap-2 text-xs text-slate-500">
        <ShieldCheck size={14} aria-hidden /> Ασφαλής σύνδεση · Ιδιωτική πρόσβαση
      </p>
    </main>
  );
}

export function PendingApprovalScreen({ onLogout }: { onLogout: () => void }) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-4">
      <BrandMark size={80} className="mb-8" />
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 text-center">
        <StatusPill tone="warning" icon={Clock}>Σε αναμονή έγκρισης</StatusPill>
        <h1 className="mt-4 font-display text-2xl font-bold text-slate-900">Αναμονή Έγκρισης</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-600">
          Ο λογαριασμός σας δημιουργήθηκε επιτυχώς, αλλά απαιτείται έγκριση από τον διαχειριστή για να αποκτήσετε πρόσβαση στα δεδομένα.
        </p>
        <Button onClick={onLogout} className="mt-6">Αποσύνδεση</Button>
      </div>
    </main>
  );
}
