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
  title = 'Σφάλμα φόρτωσης',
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
        <div className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-red-50 text-red-700">
          <AlertTriangle size={18} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-slate-900">{title}</p>
          <p className="mt-0.5 text-sm text-slate-600">{message}</p>
          {detail ? (
            <p className="mt-3 wrap-break-word rounded-lg bg-red-50 px-3 py-2 font-mono text-xs text-red-700">
              {detail}
            </p>
          ) : null}
          {onRetry ? (
            <Button variant="primary" icon={RefreshCw} onClick={() => onRetry()} className="mt-4">Ανανέωση</Button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
