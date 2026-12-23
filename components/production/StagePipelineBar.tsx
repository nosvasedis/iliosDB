import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { ProductionStage } from '../../types';
import { UNBATCHED_STRIPE_STYLE } from '../../utils/orderReadiness';
import { STAGES, VIBRANT_STAGES } from './stageConstants';
import { PolishingSubStage, getPolishingSubStageLabel } from '../../utils/productionStages';

interface StagePipelineBarProps {
    stageCounts: Record<string, number>;
    stageOnHoldCounts: Record<string, number>;
    totalInProduction: number;
    onStageClick: (stage: ProductionStage, polishingSubStage?: PolishingSubStage) => void;
    // Optional split of the Polishing (Τεχνίτης) stage into its two sub-stages.
    // When provided, the bar renders two adjacent segments (teal = Αναμονή Αποστολής,
    // blue = Στον Τεχνίτη) instead of a single blue segment.
    polishingSplit?: {
        pendingCount: number;
        dispatchedCount: number;
        pendingOnHold: number;
        dispatchedOnHold: number;
    };
    /** Items that exist in the order but are NOT yet in any production batch. Renders a striped segment at the end. */
    unbatchedQty?: number;
}

export const StagePipelineBar = React.memo(function StagePipelineBar({
    stageCounts,
    stageOnHoldCounts,
    totalInProduction,
    onStageClick,
    polishingSplit,
    unbatchedQty = 0,
}: StagePipelineBarProps) {
    const unbatched = Math.max(0, unbatchedQty);
    const grandTotal = totalInProduction + unbatched;
    if (grandTotal <= 0) return null;

    const activeStages = STAGES.filter(s => (stageCounts[s.id] || 0) > 0);

    return (
        <div>
            <div role="group" aria-label="Στάδια παραγωγής της παραγγελίας" className="flex h-8 gap-px overflow-visible rounded-lg bg-slate-100">
                {activeStages.map((stage) => {
                    const count = stageCounts[stage.id] || 0;
                    const onHold = stageOnHoldCounts[stage.id] || 0;

                    // ── Split Polishing (Τεχνίτης) into two sub-segments ──
                    if (stage.id === ProductionStage.Polishing && polishingSplit && count > 0) {
                        const { pendingCount, dispatchedCount, pendingOnHold, dispatchedOnHold } = polishingSplit;
                        const pendingPct = (pendingCount / grandTotal) * 100;
                        const dispatchedPct = (dispatchedCount / grandTotal) * 100;

                        return (
                            <React.Fragment key={stage.id}>
                                {pendingCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => onStageClick(stage.id as ProductionStage, 'pending')}
                                        className={`relative flex min-w-0 items-center justify-center transition-opacity first:rounded-l-lg last:rounded-r-lg hover:opacity-85 bg-teal-500 text-white`}
                                        style={{ width: `${Math.max(pendingPct, 6)}%` }}
                                        title={`${getPolishingSubStageLabel('pending')}: ${formatNumber(pendingCount)} τμχ${pendingOnHold > 0 ? ` (${formatNumber(pendingOnHold)} σε αναμονή)` : ''} — πατήστε για λεπτομέρειες`}
                                    >
                                        <span className="truncate px-1.5 text-xs font-semibold tabular-nums">
                                            {pendingPct >= 14 ? `Τεχνίτης · Αναμονή ` : ''}{formatNumber(pendingCount)}
                                        </span>
                                        {pendingOnHold > 0 && (
                                            <span className="absolute -right-1 -top-1 z-1 h-3 w-3 rounded-full border-2 border-white bg-amber-500" />
                                        )}
                                    </button>
                                )}
                                {dispatchedCount > 0 && (
                                    <button
                                        type="button"
                                        onClick={() => onStageClick(stage.id as ProductionStage, 'dispatched')}
                                        className={`relative flex min-w-0 items-center justify-center transition-opacity first:rounded-l-lg last:rounded-r-lg hover:opacity-85 bg-blue-500 text-white`}
                                        style={{ width: `${Math.max(dispatchedPct, 6)}%` }}
                                        title={`${getPolishingSubStageLabel('dispatched')}: ${formatNumber(dispatchedCount)} τμχ${dispatchedOnHold > 0 ? ` (${formatNumber(dispatchedOnHold)} σε αναμονή)` : ''} — πατήστε για λεπτομέρειες`}
                                    >
                                        <span className="truncate px-1.5 text-xs font-semibold tabular-nums">
                                            {dispatchedPct >= 14 ? `Στον τεχνίτη ` : ''}{formatNumber(dispatchedCount)}
                                        </span>
                                        {dispatchedOnHold > 0 && (
                                            <span className="absolute -right-1 -top-1 z-1 h-3 w-3 rounded-full border-2 border-white bg-amber-500" />
                                        )}
                                    </button>
                                )}
                            </React.Fragment>
                        );
                    }

                    const pct = (count / grandTotal) * 100;
                    const vibrant = VIBRANT_STAGES[stage.id] || 'bg-slate-500';

                    return (
                        <button
                            key={stage.id}
                            type="button"
                            onClick={() => onStageClick(stage.id as ProductionStage)}
                            className={`relative flex min-w-0 items-center justify-center transition-opacity first:rounded-l-lg last:rounded-r-lg hover:opacity-85 ${vibrant} ${stage.id === ProductionStage.Labeling ? 'text-slate-900' : 'text-white'}`}
                            style={{ width: `${Math.max(pct, 6)}%` }}
                            title={`${stage.label}: ${formatNumber(count)} τμχ${onHold > 0 ? ` (${formatNumber(onHold)} σε αναμονή)` : ''} — πατήστε για λεπτομέρειες`}
                        >
                            <span className="truncate px-1.5 text-xs font-semibold tabular-nums">
                                {pct >= 12 ? `${stage.label} ` : ''}{formatNumber(count)}
                            </span>
                            {onHold > 0 && (
                                <span className="absolute -right-1 -top-1 z-1 h-3 w-3 rounded-full border-2 border-white bg-amber-500" />
                            )}
                        </button>
                    );
                })}
                {unbatched > 0 && (
                    <div
                        className="flex min-w-0 items-center justify-center first:rounded-l-lg last:rounded-r-lg"
                        style={{ width: `${(unbatched / grandTotal) * 100}%`, ...UNBATCHED_STRIPE_STYLE }}
                        title={`Δεν έχουν μπει ακόμη σε παρτίδα παραγωγής: ${formatNumber(unbatched)} τεμ.`}
                    >
                        <span className="truncate rounded-sm bg-white px-1.5 text-xs font-semibold tabular-nums text-slate-700">
                            {((unbatched / grandTotal) * 100) >= 12 ? `Χωρίς παρτίδα ` : ''}{formatNumber(unbatched)}
                        </span>
                    </div>
                )}
            </div>
        </div>
    );
});
