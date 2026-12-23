import React, { useState, useEffect } from 'react';
import { Printer, Trophy } from 'lucide-react';
import FinancePeriodSelector from '../FinancePeriodSelector';
import { FinancePeriodMode } from '../../utils/financeAnalytics';
import { Button } from '../ui/kit';
import { DashboardDialog, Shimmer } from './DashboardKit';

export function ModalListSkeleton() {
  return (
    <div>
      {Array.from({ length: 9 }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <Shimmer className="h-4 w-5 shrink-0" />
          <Shimmer className="h-12 w-12 shrink-0" />
          <div className="min-w-0 flex-1 space-y-2">
            <Shimmer className="h-4 w-2/5" />
            <Shimmer className="h-2 w-full rounded-full" />
          </div>
          <div className="hidden w-40 space-y-2 sm:block">
            <Shimmer className="h-4 w-full" />
            <Shimmer className="h-3 w-2/3" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function ModalDetailSkeleton() {
  return (
    <div className="flex h-full flex-col p-4 sm:p-6">
      <Shimmer className="mb-3 h-7 w-2/5" />
      <Shimmer className="mb-5 h-4 w-1/4" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <Shimmer key={i} className="h-14" />
        ))}
      </div>
      <Shimmer className="mt-5 h-28" />
      <div className="mt-4 space-y-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Shimmer key={i} className="h-12" />
        ))}
      </div>
    </div>
  );
}

interface ModalShellProps {
  periodLabel: string;
  periodMode?: FinancePeriodMode;
  onPeriodChange?: (mode: FinancePeriodMode) => void;
  onPrint?: () => void;
  onClose: () => void;
  children: React.ReactNode;
}

export function SkuModalShell({ periodLabel, periodMode, onPeriodChange, onPrint, onClose, children }: ModalShellProps) {
  return (
    <DashboardDialog
      title="Κορυφαία SKU"
      subtitle={`Ανάλυση πωλήσεων ανά κωδικό · ${periodLabel}`}
      icon={Trophy}
      size="xl"
      fixedHeight
      ariaLabel="Λεπτομερής κατάταξη κορυφαίων SKU"
      onClose={onClose}
      actions={(
        <>
          {periodMode && onPeriodChange ? <FinancePeriodSelector value={periodMode} onChange={onPeriodChange} /> : null}
          {onPrint ? (
            <Button icon={Printer} onClick={onPrint}>Εκτύπωση PDF</Button>
          ) : null}
        </>
      )}
    >
      {children}
    </DashboardDialog>
  );
}

/** Defers mounting heavy children until after the modal shell paints. */
export function useDeferredModalMount(delayMs = 0) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const start = () => { if (!cancelled) setMounted(true); };

    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(start, { timeout: 80 });
      return () => { cancelled = true; window.cancelIdleCallback(id); };
    }

    const id = window.setTimeout(start, delayMs);
    return () => { cancelled = true; window.clearTimeout(id); };
  }, [delayMs]);

  return mounted;
}
