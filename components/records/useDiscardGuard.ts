import { useRef } from 'react';
import { useUI } from '../UIProvider';

/**
 * Ένα σημείο για κάθε κλείσιμο που μπορεί να χάσει στοιχεία: Escape, Χ, Άκυρο, κλικ έξω.
 * Ρωτά μόνο αν υπάρχουν μη αποθηκευμένα στοιχεία και δεν κάνει τίποτα όσο αποθηκεύει.
 * Μετά από επιτυχημένη αποθήκευση καλέστε απευθείας το `onClose`, όχι αυτό.
 */
export function useDiscardGuard({ dirty, busy, message = 'Τα στοιχεία που συμπληρώσατε δεν έχουν αποθηκευτεί.' }: { dirty: boolean; busy: boolean; message?: string }) {
  const { confirm } = useUI();
  const asking = useRef(false);

  return async (leave: () => void): Promise<void> => {
    if (busy || asking.current) return;
    if (dirty) {
      asking.current = true;
      try {
        const discard = await confirm({
          title: 'Απόρριψη στοιχείων;',
          message,
          confirmText: 'Απόρριψη',
          cancelText: 'Συνέχεια συμπλήρωσης',
          isDestructive: true,
        });
        if (!discard) return;
      } finally {
        asking.current = false;
      }
    }
    leave();
  };
}
