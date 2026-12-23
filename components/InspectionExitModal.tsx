import Spinner from './ui/Spinner';
import React, { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { api } from '../lib/supabase';
import { exitInspectionMode } from '../lib/inspectionMode';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, INPUT, OVERLAY } from './ui/kit';

interface InspectionExitModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const InspectionExitModal: React.FC<InspectionExitModalProps> = ({ isOpen, onClose }) => {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pinConfigured, setPinConfigured] = useState<boolean | null>(null);

  useEscapeToClose(onClose, !isOpen || isSubmitting);

  useEffect(() => {
    if (!isOpen) {
      setPin('');
      setError(null);
      setPinConfigured(null);
      return;
    }

    let cancelled = false;
    void api.hasInspectionExitPin()
      .then((configured) => {
        if (!cancelled) setPinConfigured(configured);
      })
      .catch(() => {
        if (!cancelled) setError('Δεν επιβεβαιώθηκε η σύνδεση με τον server. Η λειτουργία παραμένει κλειδωμένη· μπορείτε να ξαναδοκιμάσετε.');
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (pinConfigured === false) {
      setError('Δεν έχει οριστεί κωδικός εξόδου. Ρυθμίστε τον από τις Τεχνικές ρυθμίσεις παραστατικών.');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await exitInspectionMode(pin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Αποτυχία εξόδου.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className={`fixed inset-0 z-200 flex items-center justify-center p-4 ${OVERLAY}`}>
      <div role="dialog" aria-modal="true" aria-labelledby="inspection-exit-title" className={`${DIALOG} w-full max-w-md`}>
        <DialogHeader
          icon={Lock}
          titleId="inspection-exit-title"
          title="Επαλήθευση πρόσβασης"
          description="Εισάγετε τον κωδικό εξόδου για πλήρη λειτουργία."
          onClose={onClose}
        />
        <form onSubmit={handleSubmit}>
          <div className="space-y-4 p-5">
            <Field label="Κωδικός εξόδου">
              <input
                type="password"
                value={pin}
                onChange={(event) => setPin(event.target.value)}
                className={`${INPUT} h-11`}
                autoFocus
                autoComplete="off"
              />
            </Field>

            {pinConfigured === false && (
              <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-800">
                Δεν έχει οριστεί κωδικός εξόδου.
              </p>
            )}

            {error && (
              <p role="alert" className="rounded-xl bg-red-50 px-3 py-2.5 text-sm font-medium text-red-700">
                {error}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" variant="primary" disabled={isSubmitting || !pin.trim()}>
              {isSubmitting ? <Spinner size={16} /> : null}
              Επιβεβαίωση
            </Button>
          </DialogFooter>
        </form>
      </div>
    </div>
  );
};

export default InspectionExitModal;
