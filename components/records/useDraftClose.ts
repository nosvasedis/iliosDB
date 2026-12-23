import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { useDiscardGuard } from './useDiscardGuard';

/**
 * Για κάθε παράθυρο με πεδία: κρατά την ενημέρωση της εφαρμογής όσο συμπληρώνεται
 * και επιστρέφει το κλείσιμο που ρωτά πριν χαθεί κάτι.
 */
export function useDraftClose(label: string, values: Record<string, unknown>, busy: boolean, onClose: () => void): () => void {
  const draft = useRestartDraft(label, values, { busy });
  const leave = useDiscardGuard({ dirty: draft.dirty, busy });
  return () => void leave(onClose);
}
