import Spinner from '../ui/Spinner';
import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { Consignment } from '../../types';
import { formatGreekNumber } from '../../features/records';
import type { ConsignmentController } from './useConsignmentController';
import { ACTION_QUIET, DANGER_BUTTON, Field, RECORD_INPUT, RecordModal } from '../records/recordUi';
import { useDraftClose } from '../records/useDraftClose';

export default function DeleteConsignmentDialog({ ctl, entry }: { ctl: ConsignmentController; entry: Consignment }) {
  const bundle = ctl.consignmentBundles.find(b => b.entry.id === entry.id);
  const [reason, setReason] = useState('');
  const [returned, setReturned] = useState(false);
  const [busy, setBusy] = useState(false);
  const pending = entry.handed_off_at ? bundle?.summary.pending || 0 : 0;
  const blocked = !bundle || bundle.summary.due > 0 || bundle.summary.openReturns > 0;
  const requestClose = useDraftClose('Διαγραφή παρακαταθήκης', { reason, returned }, busy, () => ctl.setOperation(null));
  const submit = async () => {
    setBusy(true);
    try {
      await ctl.safeAction(() => ctl.actions.deleteConsignment.mutateAsync({ consignmentId: entry.id, reason: reason.trim(), returnToStock: returned }), 'Η Παρακαταθήκη διαγράφηκε.');
    } finally { setBusy(false); }
  };
  return (
    <RecordModal title={`Διαγραφή ${entry.code}`} subtitle={ctl.customerName(entry.customer_id)} icon={<Trash2 size={18} />} onClose={requestClose} busy={busy} size="sm"
      footer={<>
        <button type="button" className={ACTION_QUIET} onClick={requestClose} disabled={busy}>Άκυρο</button>
        <button type="button" className={DANGER_BUTTON} disabled={busy || blocked || !reason.trim() || (pending > 0 && !returned)} onClick={() => void submit()}>
          {busy && <Spinner size={15} />} Διαγραφή Παρακαταθήκης
        </button>
      </>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">Η Παρακαταθήκη θα αφαιρεθεί από τις λίστες. Το ιστορικό κινήσεων, οι εισπράξεις και τα συνδεδεμένα παραστατικά διατηρούνται.</p>
        {blocked && <p role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Εξοφλήστε ή αντιστρέψτε τις ανεξόφλητες πωλήσεις και τακτοποιήστε τις επιστροφές σε έλεγχο πριν από τη διαγραφή.</p>}
        {pending > 0 && <label className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-red-700" checked={returned} disabled={busy || blocked} onChange={e => setReturned(e.target.checked)} />
          <span>Επιβεβαιώνω ότι τα υπόλοιπα {formatGreekNumber(pending)} τεμάχια έχουν επιστραφεί σε καλή κατάσταση στην αποθήκη προέλευσης. Η διαγραφή θα τα επαναφέρει στο απόθεμά της.</span>
        </label>}
        <Field label="Αιτιολογία διαγραφής *"><textarea aria-label="Αιτιολογία διαγραφής" className={RECORD_INPUT} value={reason} disabled={busy || blocked} onChange={e => setReason(e.target.value)} autoFocus /></Field>
      </div>
    </RecordModal>
  );
}
