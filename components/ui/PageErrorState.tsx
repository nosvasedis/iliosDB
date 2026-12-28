import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { Button } from './kit';

interface PageErrorStateProps {
  title?: string;
  message: string;
  /** Technical detail (usually `error.message`), shown in monospace. */
  detail?: string;
  onRetry?: () => void;
  className?: string;
}

/** Shared load-failure card used by desktop pages. */
export default function PageErrorState({
  title = 'Κάτι δεν φόρτωσε',
  message,
  detail,
  onRetry,
  className = '',
}: PageErrorStateProps) {
  return (
    <div
      role="alert"
      className={`max-w-2xl rounded-2xl border border-slate-200 bg-white p-5 ${className}`}
    >
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-amber-50 text-amber-700">
          <AlertTriangle size={18} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-slate-900">{title}</p>
          <p className="mt-0.5 text-sm text-slate-600">{message}</p>
          {detail ? (
            <p className="mt-3 wrap-break-word rounded-lg bg-slate-100 px-3 py-2 font-mono text-xs text-slate-600">
              {detail}
            </p>
          ) : null}
          {onRetry ? (
            <Button variant="primary" icon={RefreshCw} onClick={() => onRetry()} className="mt-4">Δοκιμάστε ξανά</Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
