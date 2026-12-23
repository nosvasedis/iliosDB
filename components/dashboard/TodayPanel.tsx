import React, { memo, useState } from 'react';
import { Banknote, CheckCircle2, ChevronRight, FileText, PackageCheck, Timer, Truck, type LucideIcon } from 'lucide-react';
import type { TodayTask, TodayTaskKind } from '../../features/dashboard/todayTasks';
import { formatNumber } from '../../utils/numberFormat';

const KIND: Record<TodayTaskKind, { icon: LucideIcon; tone: string }> = {
  delivery: { icon: Truck, tone: 'text-sky-700' },
  ready: { icon: PackageCheck, tone: 'text-emerald-700' },
  late: { icon: Timer, tone: 'text-amber-700' },
  overdue: { icon: Banknote, tone: 'text-amber-700' },
  document: { icon: FileText, tone: 'text-slate-600' },
};

const VISIBLE = 6;

/** «Τι κάνω σήμερα»: one line per job, and the line itself opens it. */
export const TodayPanel = memo(function TodayPanel({ tasks, isLoading, onSelect, renderAmount }: {
  tasks: TodayTask[];
  isLoading: boolean;
  onSelect: (task: TodayTask) => void;
  /** Amounts follow each screen's own privacy switch. */
  renderAmount: (value: number) => React.ReactNode;
}) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? tasks : tasks.slice(0, VISIBLE);

  return (
    <section aria-label="Τι κάνω σήμερα" className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <h2 className="flex items-baseline gap-2 px-4 pb-2 pt-4 text-base font-semibold text-slate-900 sm:px-5">
        Τι κάνω σήμερα
        {!isLoading && tasks.length > 0 ? <span className="text-sm font-medium tabular-nums text-slate-500">{formatNumber(tasks.length)}</span> : null}
      </h2>
      {isLoading ? (
        <div className="space-y-3 px-4 pb-4 sm:px-5" role="status" aria-label="Φόρτωση">
          {[0, 1, 2].map((row) => <div key={row} className="h-10 animate-pulse rounded-lg bg-slate-100" />)}
        </div>
      ) : tasks.length === 0 ? (
        <p className="flex items-center gap-2.5 px-4 pb-4 text-sm text-slate-600 sm:px-5">
          <CheckCircle2 size={18} className="shrink-0 text-emerald-600" aria-hidden />
          Τίποτα δεν περιμένει σήμερα: ούτε παράδοση, ούτε αποστολή, ούτε παραστατικό.
        </p>
      ) : (
        <>
          <ul className="border-t border-slate-100">
            {visible.map((task) => {
              const { icon: Icon, tone } = KIND[task.kind];
              return (
                <li key={task.id} className="border-b border-slate-100 last:border-b-0">
                  <button
                    type="button"
                    onClick={() => onSelect(task)}
                    className="group flex min-h-14 w-full items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-slate-50 active:bg-slate-100 sm:px-5"
                  >
                    <Icon size={18} className={`shrink-0 ${task.urgent ? 'text-red-700' : tone}`} aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{task.title}</span>
                      <span className={`block text-xs ${task.urgent ? 'text-red-700' : 'text-slate-500'}`}>{task.detail}</span>
                    </span>
                    {task.amount !== undefined ? <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{renderAmount(task.amount)}</span> : null}
                    <span className="flex shrink-0 items-center gap-0.5 text-sm font-semibold text-slate-600 group-hover:text-slate-900">
                      {task.actionLabel}<ChevronRight size={16} aria-hidden />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {tasks.length > VISIBLE ? (
            <button
              type="button"
              onClick={() => setShowAll((value) => !value)}
              className="min-h-11 w-full border-t border-slate-100 px-5 text-sm font-semibold text-slate-600 transition-colors hover:bg-slate-50"
            >
              {showAll ? 'Λιγότερα' : `Όλα (${formatNumber(tasks.length)})`}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
});
