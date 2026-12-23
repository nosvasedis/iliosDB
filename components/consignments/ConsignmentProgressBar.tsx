import React from 'react';
import { formatGreekNumber } from '../../features/records';
import type { ConsignmentProgress } from '../../features/consignments';

/** Πόσα είναι ακόμη στον πελάτη, πόσα πουλήθηκαν και πόσα γύρισαν. Η μπάρα εμφανίζεται μόνο όταν χωρίζονται σε καταστάσεις. */
export default function ConsignmentProgressBar({ progress, handedOff, size = 'sm' }: { progress: ConsignmentProgress; handedOff: boolean; size?: 'sm' | 'lg' }) {
  const total = Math.max(1, progress.total);
  const segments = (handedOff
    ? [
      { key: 'pending', label: 'στον πελάτη', value: progress.pending, bar: 'bg-violet-600' },
      { key: 'sold', label: 'πουλήθηκαν', value: progress.sold, bar: 'bg-emerald-600' },
      { key: 'returned', label: 'επιστράφηκαν', value: progress.returned, bar: 'bg-slate-400' },
    ]
    : [{ key: 'waiting', label: 'προς παράδοση', value: progress.total, bar: 'bg-slate-400' }]).filter((segment) => segment.value > 0);
  const mixed = segments.length > 1;
  return (
    <div>
      {mixed && (
        <div className={`mb-1.5 flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 ${size === 'lg' ? 'h-2' : 'h-1.5'}`} role="img" aria-label={segments.map((segment) => `${segment.value} ${segment.label}`).join(', ')}>
          {segments.map((segment) => (
            <span key={segment.key} className={`h-full ${segment.bar}`} style={{ width: `${(segment.value / total) * 100}%` }} />
          ))}
        </div>
      )}
      <div className={`flex flex-wrap gap-x-3 gap-y-0.5 text-slate-600 ${size === 'lg' ? 'text-sm' : 'text-xs'}`}>
        {segments.map((segment) => (
          <span key={segment.key} className="inline-flex items-center gap-1">
            {mixed && <span className={`h-1.5 w-1.5 rounded-full ${segment.bar}`} aria-hidden />}
            <strong className="font-semibold tabular-nums text-slate-900">{formatGreekNumber(segment.value)}</strong> {segment.label}
          </span>
        ))}
      </div>
    </div>
  );
}
