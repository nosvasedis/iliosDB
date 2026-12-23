import React, { memo } from 'react';
import { PauseCircle, PlayCircle, StickyNote } from 'lucide-react';
import { ProductionBatch, ProductionStage } from '../../types';
import { Button } from '../ui/kit';
import StageMoveButton from './StageMoveButton';

type Props = {
    batch: ProductionBatch & {
        customer_name?: string;
        requires_setting?: boolean;
        requires_assembly?: boolean;
    };
    onMoveToStage: (
        batch: ProductionBatch,
        targetStage: ProductionStage,
        options?: { pendingDispatch?: boolean },
    ) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote?: (batch: ProductionBatch) => void;
    hideNotes?: boolean;
    isMoving?: boolean;
};

/** Actions of one finder result: note, hold, move. */
function DesktopFinderBatchStageSelector({
    batch,
    onMoveToStage,
    onToggleHold,
    onEditNote,
    hideNotes = false,
    isMoving = false,
}: Props) {
    return (
        <div className="flex shrink-0 items-center gap-1.5">
            {!hideNotes && onEditNote && (
                <Button
                    size="sm"
                    variant="quiet"
                    icon={StickyNote}
                    title={batch.notes ? 'Επεξεργασία σημείωσης' : 'Προσθήκη σημείωσης'}
                    onClick={(e) => {
                        e.stopPropagation();
                        onEditNote(batch);
                    }}
                >
                    Σημείωση
                </Button>
            )}
            <Button
                size="sm"
                variant={batch.on_hold ? 'secondary' : 'quiet'}
                icon={batch.on_hold ? PlayCircle : PauseCircle}
                disabled={isMoving}
                title={batch.on_hold ? 'Συνέχιση παραγωγής' : 'Θέση σε αναμονή'}
                onClick={(e) => {
                    e.stopPropagation();
                    if (!isMoving) onToggleHold(batch);
                }}
            >
                {batch.on_hold ? 'Συνέχιση' : 'Αναμονή'}
            </Button>
            <StageMoveButton batch={batch} onMoveToStage={onMoveToStage} isMoving={isMoving} />
        </div>
    );
}

function propsAreEqual(prev: Props, next: Props): boolean {
    return (
        prev.batch.id === next.batch.id &&
        prev.batch.current_stage === next.batch.current_stage &&
        prev.batch.pending_dispatch === next.batch.pending_dispatch &&
        prev.batch.on_hold === next.batch.on_hold &&
        prev.batch.on_hold_reason === next.batch.on_hold_reason &&
        prev.batch.notes === next.batch.notes &&
        prev.batch.requires_setting === next.batch.requires_setting &&
        prev.batch.requires_assembly === next.batch.requires_assembly &&
        prev.hideNotes === next.hideNotes &&
        prev.isMoving === next.isMoving &&
        prev.onMoveToStage === next.onMoveToStage &&
        prev.onToggleHold === next.onToggleHold &&
        prev.onEditNote === next.onEditNote
    );
}

export default memo(DesktopFinderBatchStageSelector, propsAreEqual);
