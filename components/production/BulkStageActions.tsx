import React from 'react';
import { ProductionStage } from '../../types';
import { STAGES, VIBRANT_STAGES } from './stageConstants';

interface BulkStageActionsProps {
    onMove: (stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    disabled: boolean;
}

type Target = { key: string; stage: ProductionStage; pending?: boolean; label: string; dot: string };

const TARGETS: Target[] = STAGES.flatMap((stage): Target[] =>
    stage.id === ProductionStage.Polishing
        ? [
              { key: 'polishing-pending', stage: stage.id, pending: true, label: `${stage.label} · Αναμονή αποστολής`, dot: 'bg-teal-500' },
              { key: 'polishing-dispatched', stage: stage.id, pending: false, label: `${stage.label} · Στον τεχνίτη`, dot: 'bg-blue-500' },
          ]
        : [{ key: stage.id, stage: stage.id, label: stage.label, dot: VIBRANT_STAGES[stage.id] }],
);

export const BulkStageActions = React.memo(function BulkStageActions({ onMove, disabled }: BulkStageActionsProps) {
    return (
        <div role="group" aria-label="Μετακίνηση επιλεγμένων σε στάδιο" className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs font-medium text-slate-500">Μετακίνηση σε</span>
            {TARGETS.map(({ key, stage, pending, label, dot }) => (
                <button
                    key={key}
                    type="button"
                    onClick={() => (pending === undefined ? onMove(stage) : onMove(stage, { pendingDispatch: pending }))}
                    disabled={disabled}
                    title={`Μετακίνηση επιλεγμένων σε ${label}`}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${dot}`} aria-hidden />
                    {label}
                </button>
            ))}
        </div>
    );
});
