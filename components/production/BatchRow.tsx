import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { ProductionBatch, ProductionStage, ProductionTimingStatus } from '../../types';
import { PauseCircle, PlayCircle, StickyNote, History, RefreshCcw, Split, Trash2 } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { getProductOptionColorLabel } from '../../utils/xrOptions';
import { isStageNotRequired } from '../../features/production/selectors';
import StageMoveButton from './StageMoveButton';
import { STAGES, VIBRANT_STAGES } from './stageConstants';
import { IconButton } from '../ui/kit';
import { SelectionBox } from './ProductionDialog';
import RowActionsMenu, { type RowAction } from './RowActionsMenu';
import {
    MOVEMENT_BADGE_CLASS,
    MOVEMENT_FEEDBACK_LABEL,
    MOVEMENT_OVERLAY_CLASS,
    MOVEMENT_PROGRESS_BAR_CLASS,
} from './movementFeedback';

export const TIMING_TEXT: Record<ProductionTimingStatus, string> = {
    normal: 'text-slate-500',
    attention: 'font-medium text-amber-700',
    delayed: 'font-medium text-red-700',
    critical: 'font-semibold text-red-700',
};

interface BatchRowProps {
    batch: ProductionBatch;
    isSelected: boolean;
    /** The only batch of its item: drawn inside the item's own row, without repeating the options. */
    inline?: boolean;
    /** Leave the quantity out where the item already shows it. */
    hideQuantity?: boolean;
    batchValue: number;
    timeInfo: { timingLabel: string; timingStatus: ProductionTimingStatus; stageEnteredAt: string };
    isWorking: boolean;
    isMoving?: boolean;
    onToggleSelect: (batchId: string) => void;
    onStageMove: (batch: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote: (batch: ProductionBatch) => void;
    onViewHistory: (batch: ProductionBatch) => void;
    onRevert: (batch: ProductionBatch) => void;
    onSplit: (batch: ProductionBatch) => void;
    onDelete: (batch: ProductionBatch) => void;
}

export const BatchRow = React.memo(function BatchRow({
    batch,
    isSelected,
    inline = false,
    hideQuantity = false,
    batchValue,
    timeInfo,
    isWorking,
    isMoving = false,
    onToggleSelect,
    onStageMove,
    onToggleHold,
    onEditNote,
    onViewHistory,
    onRevert,
    onSplit,
    onDelete,
}: BatchRowProps) {
    const stageLabel = STAGES.find(s => s.id === batch.current_stage)?.label || batch.current_stage;
    const isPolishing = batch.current_stage === ProductionStage.Polishing;
    const options = [
        batch.size_info ? `Μέγεθος ${batch.size_info}` : null,
        batch.cord_color ? `Κορδόνι: ${getProductOptionColorLabel(batch.cord_color)}` : null,
        batch.enamel_color ? `Σμάλτο: ${getProductOptionColorLabel(batch.enamel_color)}` : null,
    ].filter(Boolean).join(' · ');

    const actions: RowAction[] = [
        { id: 'history', label: 'Ιστορικό', icon: History, onSelect: () => onViewHistory(batch) },
        { id: 'revert', label: 'Επαναφορά', icon: RefreshCcw, onSelect: () => onRevert(batch) },
        ...(batch.current_stage !== ProductionStage.Ready && batch.quantity >= 2
            ? [{ id: 'split', label: 'Διαχωρισμός', icon: Split, onSelect: () => onSplit(batch) }]
            : []),
        { id: 'delete', label: 'Διαγραφή', icon: Trash2, onSelect: () => onDelete(batch), danger: true },
    ];

    return (
        <div className={`relative text-xs transition-colors ${inline ? 'rounded-lg' : 'border-t border-slate-100'} ${isSelected ? 'bg-laurel-50' : ''}`}>
            {isMoving && (
                <div className={`${MOVEMENT_OVERLAY_CLASS} pt-1`}>
                    <div className={MOVEMENT_BADGE_CLASS} role="status">
                        <Spinner size={13} aria-hidden />
                        <span>{MOVEMENT_FEEDBACK_LABEL}</span>
                    </div>
                    <div className={MOVEMENT_PROGRESS_BAR_CLASS} />
                </div>
            )}
            <div className={`flex flex-wrap items-center gap-x-2 sm:flex-nowrap ${inline ? '' : 'px-3 py-1'}`}>
                <button
                    type="button"
                    role="checkbox"
                    aria-checked={isSelected}
                    aria-label="Επιλογή παρτίδας"
                    title="Επιλογή παρτίδας"
                    onClick={() => onToggleSelect(batch.id)}
                    className="grid h-9 w-8 sm:h-8 shrink-0 place-items-center rounded-lg transition-colors hover:bg-slate-200/50"
                >
                    <SelectionBox checked={isSelected} />
                </button>

                {hideQuantity ? null : <span className="min-w-14 shrink-0 text-right text-sm font-semibold tabular-nums text-slate-900">{formatNumber(batch.quantity)} <span className="text-xs font-normal text-slate-500">τεμ.</span></span>}

                <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-800">
                        <span className={`h-2 w-2 shrink-0 rounded-full ${isPolishing && batch.pending_dispatch ? 'bg-teal-500' : VIBRANT_STAGES[batch.current_stage] || 'bg-slate-500'}`} aria-hidden />
                        {stageLabel}
                        {isPolishing ? <span className="font-normal text-slate-500">· {batch.pending_dispatch ? 'Αναμονή αποστολής' : 'Στον τεχνίτη'}</span> : null}
                    </span>
                    <span className={`tabular-nums ${TIMING_TEXT[timeInfo.timingStatus]}`} title={`Χρόνος στο στάδιο από ${new Date(timeInfo.stageEnteredAt).toLocaleString('el-GR')}`}>
                        {timeInfo.timingLabel}
                    </span>
                    <span className="tabular-nums text-slate-500">{formatCurrency(batchValue)}</span>
                    {options && !inline ? <span className="text-slate-600">{options}</span> : null}
                    {batch.on_hold && (
                        <span className="inline-flex items-center gap-1 font-semibold text-amber-800"><PauseCircle size={13} aria-hidden /> Αναμονή</span>
                    )}
                </span>

                <IconButton
                    icon={batch.on_hold ? PlayCircle : PauseCircle}
                    label={batch.on_hold ? 'Συνέχιση παραγωγής' : 'Θέση σε αναμονή'}
                    size="sm"
                    disabled={isMoving}
                    className={batch.on_hold ? 'text-emerald-700!' : ''}
                    onClick={() => onToggleHold(batch)}
                />
                <IconButton
                    icon={StickyNote}
                    label={batch.notes ? `Σημείωση: ${batch.notes}` : 'Σημείωση'}
                    size="sm"
                    disabled={isMoving}
                    className={batch.notes ? 'text-amber-700!' : ''}
                    onClick={() => onEditNote(batch)}
                />
                <RowActionsMenu actions={actions} disabled={isMoving} />
                <StageMoveButton
                    batch={batch}
                    isMoving={isMoving}
                    disabled={isWorking || !!batch.on_hold}
                    isStageSkipped={(stage) => isStageNotRequired(batch, stage)}
                    onMoveToStage={onStageMove}
                />
            </div>

            {(batch.notes || (batch.on_hold && batch.on_hold_reason)) && (
                <div className={`space-y-0.5 pb-1.5 pl-10 ${inline ? '' : 'pr-3 sm:pl-13'}`}>
                    {batch.notes && (
                        <p className="flex items-start gap-1.5 text-amber-800">
                            <StickyNote size={13} className="mt-0.5 shrink-0" aria-hidden /> <span className="wrap-anywhere">{batch.notes}</span>
                        </p>
                    )}
                    {batch.on_hold && batch.on_hold_reason && (
                        <p className="flex items-start gap-1.5 font-medium text-amber-800">
                            <PauseCircle size={13} className="mt-0.5 shrink-0" aria-hidden />
                            <span className="wrap-anywhere">Αναμονή: {batch.on_hold_reason}</span>
                        </p>
                    )}
                </div>
            )}
        </div>
    );
});
