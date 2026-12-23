import React from 'react';
import { ProductionBatch, ProductionStage } from '../../types';
import { Check } from 'lucide-react';
import { STAGES, VIBRANT_STAGES } from './stageConstants';
import { isStageNotRequired } from '../../features/production/selectors';

interface StageFlowRailProps {
    batch: ProductionBatch;
    onMove: (stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    disabled: boolean;
}

function StageStep({ label, title, dot, isCurrent, isPast, isSkipped, disabled, onClick }: {
    label: string;
    title: string;
    dot: string;
    isCurrent: boolean;
    isPast: boolean;
    isSkipped: boolean;
    disabled: boolean;
    onClick: () => void;
}) {
    const tone = isCurrent
        ? 'border-laurel-500 bg-laurel-50 text-slate-900'
        : isSkipped
          ? 'border-dashed border-slate-200 text-slate-400'
          : isPast
            ? 'border-slate-200 bg-slate-50 text-slate-500 enabled:hover:border-slate-300 enabled:hover:text-slate-900'
            : 'border-slate-200 bg-white text-slate-700 enabled:hover:border-slate-300 enabled:hover:bg-slate-50';
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            title={title}
            aria-current={isCurrent ? 'step' : undefined}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-left text-xs font-semibold transition-colors disabled:cursor-default sm:min-h-8 ${tone} ${disabled && !isCurrent && !isSkipped ? 'opacity-50' : ''}`}
        >
            {isPast ? <Check size={13} className="shrink-0" aria-hidden /> : <span className={`h-2 w-2 shrink-0 rounded-full ${dot} ${isSkipped ? 'opacity-30' : ''}`} aria-hidden />}
            {label}
        </button>
    );
}

/** The whole route of a batch in order; a click moves it there. */
export const StageFlowRail = React.memo(function StageFlowRail({ batch, onMove, disabled }: StageFlowRailProps) {
    const currentStageIndex = STAGES.findIndex((stage) => stage.id === batch.current_stage);

    return (
        <div role="group" aria-label="Μετακίνηση σε στάδιο" className="flex flex-wrap gap-1.5">
            {STAGES.map((stage, index) => {
                const stageId = stage.id as ProductionStage;
                const isCurrentStage = stageId === batch.current_stage;
                const isUnavailableStage = !isCurrentStage && isStageNotRequired(batch, stageId);
                const isPast = index < currentStageIndex && !isUnavailableStage;
                const isBlocked = disabled || !!batch.on_hold || isUnavailableStage;

                if (stageId === ProductionStage.Polishing) {
                    return [true, false].map((pending) => {
                        const isCurrent = isCurrentStage && !!batch.pending_dispatch === pending;
                        const subLabel = pending ? 'Αναμονή αποστολής' : 'Στον τεχνίτη';
                        return (
                            <StageStep
                                key={`${stage.id}-${pending}`}
                                label={`${stage.label} · ${subLabel}`}
                                title={isUnavailableStage ? `${stage.label} (δεν απαιτείται)` : isCurrent ? `${stage.label} · ${subLabel} (τρέχον στάδιο)` : `Μετακίνηση σε ${stage.label} · ${subLabel}`}
                                dot={pending ? 'bg-teal-500' : 'bg-blue-500'}
                                isCurrent={isCurrent}
                                isPast={isPast}
                                isSkipped={isUnavailableStage}
                                disabled={isBlocked || isCurrent}
                                onClick={() => onMove(stageId, { pendingDispatch: pending })}
                            />
                        );
                    });
                }

                return (
                    <StageStep
                        key={stage.id}
                        label={stage.label}
                        title={isCurrentStage ? `${stage.label} (τρέχον στάδιο)` : isUnavailableStage ? `${stage.label} (δεν απαιτείται)` : `Μετακίνηση σε ${stage.label}`}
                        dot={VIBRANT_STAGES[stage.id]}
                        isCurrent={isCurrentStage}
                        isPast={isPast}
                        isSkipped={isUnavailableStage}
                        disabled={isBlocked || isCurrentStage}
                        onClick={() => onMove(stageId)}
                    />
                );
            })}
        </div>
    );
});
