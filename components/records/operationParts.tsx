import Spinner from '../ui/Spinner';
import React, { useState } from 'react';
import { } from 'lucide-react';
import { ACTION_PRIMARY, ACTION_QUIET, DANGER_BUTTON, Field, RECORD_INPUT, RecordModal } from './recordUi';
import { useDraftClose } from './useDraftClose';

export interface OperationBase { busy: boolean; close: () => void }

export function money(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function OperationFooter({ busy, onCancel, onSubmit, label, disabled, danger = false, icon }: { busy: boolean; onCancel: () => void; onSubmit: () => void; label: string; disabled?: boolean; danger?: boolean; icon?: React.ReactNode }) {
  return (
    <>
      <button type="button" className={ACTION_QUIET} onClick={onCancel} disabled={busy}>Άκυρο</button>
      <button type="button" className={`${danger ? DANGER_BUTTON : ACTION_PRIMARY}`} onClick={onSubmit} disabled={busy || disabled}>
        {busy ? <Spinner size={15} /> : icon}
        {label}
      </button>
    </>
  );
}

export function QuantityStepper({ value, max, onChange }: { value: number; max?: number; onChange: (value: number) => void }) {
  const clamp = (next: number) => Math.max(1, max ? Math.min(max, next) : next);
  return (
    <div className="flex items-center gap-2">
      <button type="button" className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white text-lg font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 sm:h-10 sm:w-10" onClick={() => onChange(clamp(value - 1))} aria-label="Μείωση">−</button>
      <input type="number" min={1} max={max} className={`${RECORD_INPUT} w-20 text-center font-semibold`} value={value} onChange={(event) => onChange(clamp(Number(event.target.value) || 1))} />
      <button type="button" className="h-11 w-11 shrink-0 rounded-xl border border-slate-200 bg-white text-lg font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 sm:h-10 sm:w-10" onClick={() => onChange(clamp(value + 1))} aria-label="Αύξηση">+</button>
      {max != null && max > 1 && (
        <button type="button" className="ml-1 min-h-10 text-sm font-semibold text-slate-600 underline-offset-2 hover:text-slate-900 hover:underline" onClick={() => onChange(max)}>όλα ({max})</button>
      )}
    </div>
  );
}

export function ReasonDialog({ title, text, confirmLabel, danger = false, optional = false, icon, busy, close, onSubmit }: OperationBase & { title: string; text: string; confirmLabel: string; danger?: boolean; optional?: boolean; icon?: React.ReactNode; onSubmit: (reason: string) => void }) {
  const [reason, setReason] = useState('');
  const requestClose = useDraftClose('Αιτιολογία', { reason }, busy, close);

  return (
    <RecordModal title={title} onClose={requestClose} busy={busy} size="sm"
      footer={<OperationFooter busy={busy} onCancel={requestClose} label={confirmLabel} danger={danger} icon={icon} disabled={!optional && !reason.trim()} onSubmit={() => onSubmit(reason.trim())} />}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{text}</p>
        <Field label={optional ? 'Σημείωση' : 'Αιτιολογία *'}>
          <textarea className={`${RECORD_INPUT} min-h-20`} value={reason} onChange={(event) => setReason(event.target.value)} placeholder={optional ? 'Προαιρετικά' : 'Καταγράφεται στο ιστορικό'} autoFocus />
        </Field>
      </div>
    </RecordModal>
  );
}
