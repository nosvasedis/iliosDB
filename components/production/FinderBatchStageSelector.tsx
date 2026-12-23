import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MoveRight, PauseCircle, PlayCircle, StickyNote } from 'lucide-react';
import { ProductionBatch, ProductionStage } from '../../types';
import { Button } from '../ui/kit';
import MobileBatchStageMoveSheet from '../mobile/MobileBatchStageMoveSheet';

type Props = {
    batch: ProductionBatch & { customer_name?: string; requires_setting?: boolean; requires_assembly?: boolean; product_details?: { gender?: string } };
    onMoveToStage: (batch: ProductionBatch, targetStage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote?: (batch: ProductionBatch) => void;
    hideNotes?: boolean;
    isMoving?: boolean;
};

/** Ignore opener clicks right after close (avoids ghost tap on «Στάδιο» reopening the sheet). */
const SHEET_REOPEN_GUARD_MS = 450;

export default function FinderBatchStageSelector({ batch, onMoveToStage, onToggleHold, onEditNote, hideNotes = false, isMoving = false }: Props) {
    const [isOpen, setIsOpen] = useState(false);
    const lastSheetCloseAt = useRef(0);

    const closeSheet = useCallback(() => {
        lastSheetCloseAt.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
        setIsOpen(false);
    }, []);

    const openSheet = (e: React.MouseEvent) => {
        e.stopPropagation();
        if (isMoving) return;
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - lastSheetCloseAt.current < SHEET_REOPEN_GUARD_MS) return;
        setIsOpen(true);
    };

    useEffect(() => {
        if (isMoving && isOpen) closeSheet();
    }, [isMoving, isOpen, closeSheet]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') closeSheet();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, closeSheet]);

    return (
        <div>
            {batch.on_hold && (
                <div className="mb-2 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                    <PauseCircle size={14} className="mt-px shrink-0" />
                    <span>Σε αναμονή{batch.on_hold_reason ? `: ${batch.on_hold_reason}` : ''}</span>
                </div>
            )}
            {!hideNotes && (
                <div
                    className={`mb-2 flex items-center gap-1.5 truncate rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        batch.notes
                            ? onEditNote
                                ? 'cursor-pointer bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'bg-amber-50 text-amber-800'
                            : onEditNote
                                ? 'cursor-pointer bg-slate-50 text-slate-500 hover:bg-slate-100'
                                : 'hidden'
                    }`}
                    onClick={onEditNote ? (e) => { e.stopPropagation(); onEditNote(batch); } : undefined}
                    title={onEditNote ? 'Επεξεργασία σημείωσης' : undefined}
                >
                    <StickyNote size={13} className="shrink-0" />
                    <span className="truncate">{batch.notes || 'Προσθήκη σημείωσης…'}</span>
                </div>
            )}

            <div className="grid grid-cols-2 gap-2">
                <Button
                    onClick={(e) => {
                        e.stopPropagation();
                        if (isMoving) return;
                        onToggleHold(batch);
                    }}
                    disabled={isMoving}
                    icon={batch.on_hold ? PlayCircle : PauseCircle}
                    className="min-h-11"
                >
                    {batch.on_hold ? 'Συνέχεια' : 'Αναμονή'}
                </Button>

                <Button onClick={openSheet} disabled={isMoving} variant="primary" icon={MoveRight} className="min-h-11">
                    Στάδιο
                </Button>
            </div>

            <MobileBatchStageMoveSheet
                isOpen={isOpen}
                onClose={closeSheet}
                batch={batch}
                onMove={(targetStage, options) => onMoveToStage(batch, targetStage, options)}
            />
        </div>
    );
}
