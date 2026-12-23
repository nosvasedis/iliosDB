import Spinner from '../ui/Spinner';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { ProductionBatch, ProductionStage } from '../../types';
import { PRODUCTION_STAGES } from '../../utils/productionStages';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button } from '../ui/kit';
import { MOVEMENT_FEEDBACK_LABEL } from './movementFeedback';
import { VIBRANT_STAGES } from './stageConstants';

type MoveOptions = { pendingDispatch?: boolean };

type PickerBatch = Pick<ProductionBatch, 'current_stage' | 'pending_dispatch' | 'requires_setting' | 'requires_assembly'>;

const POPOVER_WIDTH = 248;
const POPOVER_HEIGHT = 376;
const EDGE = 8;

type StageOption = { key: string; stage: ProductionStage; pending?: boolean; label: string; dot: string };

const OPTIONS: StageOption[] = PRODUCTION_STAGES.flatMap((stage): StageOption[] =>
    stage.id === ProductionStage.Polishing
        ? [
              { key: 'polishing-pending', stage: stage.id, pending: true, label: `${stage.label} · Αναμονή αποστολής`, dot: 'bg-teal-500' },
              { key: 'polishing-dispatched', stage: stage.id, pending: false, label: `${stage.label} · Στον τεχνίτη`, dot: 'bg-blue-500' },
          ]
        : [{ key: stage.id, stage: stage.id, label: stage.label, dot: VIBRANT_STAGES[stage.id] }],
);

function StagePopover({ anchor, batch, isStageSkipped, onPick, onClose }: {
    anchor: React.RefObject<HTMLButtonElement | null>;
    batch: PickerBatch;
    isStageSkipped?: (stage: ProductionStage) => boolean;
    onPick: (stage: ProductionStage, options?: MoveOptions) => void;
    onClose: () => void;
}) {
    const popupRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<React.CSSProperties | null>(null);
    useEscapeToClose(onClose);

    const place = useCallback(() => {
        const rect = anchor.current?.getBoundingClientRect();
        if (!rect) return;
        const left = Math.min(Math.max(EDGE, rect.left), Math.max(EDGE, window.innerWidth - POPOVER_WIDTH - EDGE));
        const below = window.innerHeight - rect.bottom - EDGE * 2;
        const above = rect.top - EDGE * 2;
        if (below >= POPOVER_HEIGHT || below >= above) {
            setPosition({ left, top: rect.bottom + 4, maxHeight: Math.max(160, below) });
        } else {
            setPosition({ left, bottom: window.innerHeight - rect.top + 4, maxHeight: Math.max(160, above) });
        }
    }, [anchor]);

    useEffect(() => {
        place();
        const onDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (!popupRef.current?.contains(target) && !anchor.current?.contains(target)) onClose();
        };
        const onScroll = (event: Event) => {
            if (popupRef.current?.contains(event.target as Node)) return;
            place();
        };
        document.addEventListener('mousedown', onDown);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', place);
        return () => {
            document.removeEventListener('mousedown', onDown);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', place);
        };
    }, [anchor, onClose, place]);

    if (!position) return null;

    return ReactDOM.createPortal(
        <div
            ref={popupRef}
            role="menu"
            aria-label="Μετακίνηση σε στάδιο"
            style={{ ...position, width: POPOVER_WIDTH }}
            className="custom-scrollbar fixed z-9999 overflow-y-auto rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl animate-in fade-in duration-150"
            onClick={(event) => event.stopPropagation()}
        >
            <p className="px-2.5 pb-1.5 pt-1 text-xs font-medium text-slate-500">Μετακίνηση σε</p>
            {OPTIONS.map((option) => {
                const isPolishing = option.stage === ProductionStage.Polishing;
                const isCurrent = option.stage === batch.current_stage && (!isPolishing || !!batch.pending_dispatch === option.pending);
                const isSkipped = isStageSkipped ? isStageSkipped(option.stage) && option.stage !== batch.current_stage :
                    (option.stage === ProductionStage.Setting && !batch.requires_setting) ||
                    (option.stage === ProductionStage.Assembly && !batch.requires_assembly);
                return (
                    <button
                        key={option.key}
                        type="button"
                        role="menuitem"
                        disabled={isSkipped || isCurrent}
                        onClick={(event) => {
                            event.stopPropagation();
                            onPick(option.stage, option.pending === undefined ? undefined : { pendingDispatch: option.pending });
                        }}
                        className={`flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors ${
                            isCurrent
                                ? 'bg-laurel-50 font-semibold text-slate-900'
                                : isSkipped
                                  ? 'cursor-not-allowed text-slate-400'
                                  : 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                    >
                        <span className={`h-2 w-2 shrink-0 rounded-full ${option.dot} ${isSkipped ? 'opacity-30' : ''}`} aria-hidden />
                        <span className="min-w-0 flex-1">{option.label}</span>
                        {isCurrent ? <Check size={15} className="shrink-0 text-laurel-600" aria-label="Τρέχον στάδιο" /> : null}
                        {isSkipped && !isCurrent ? <span className="shrink-0 text-xs">παράλειψη</span> : null}
                    </button>
                );
            })}
        </div>,
        document.body,
    );
}

/** The one way to move a batch by hand: a labelled button with the list of stages. Used by the board, the finder and the batch lists. */
export default function StageMoveButton<B extends PickerBatch>({ batch, onMoveToStage, isMoving = false, disabled = false, isStageSkipped, label = 'Μετακίνηση', size = 'sm', variant = 'secondary', className = '' }: {
    batch: B;
    onMoveToStage: (batch: B, stage: ProductionStage, options?: MoveOptions) => void;
    /** While the server confirms a move, the list stays closed. */
    isMoving?: boolean;
    disabled?: boolean;
    /** Replaces the default rule for the stages a batch passes over. */
    isStageSkipped?: (stage: ProductionStage) => boolean;
    label?: string;
    size?: 'sm' | 'md';
    /** `primary` where moving is the main action of the window. */
    variant?: 'primary' | 'secondary';
    className?: string;
}) {
    const [isOpen, setIsOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const close = useCallback(() => setIsOpen(false), []);

    useEffect(() => {
        if (isMoving) setIsOpen(false);
    }, [isMoving]);

    return (
        <>
            <Button
                ref={buttonRef}
                size={size}
                variant={variant}
                disabled={isMoving || disabled}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={(event) => {
                    event.stopPropagation();
                    if (!isMoving) setIsOpen((open) => !open);
                }}
                className={`${isOpen && variant === 'secondary' ? 'border-slate-300 bg-slate-100' : ''} ${className}`}
            >
                {isMoving ? <Spinner size={13} aria-hidden /> : null}
                {isMoving ? MOVEMENT_FEEDBACK_LABEL : label}
                {isMoving ? null : <ChevronDown size={14} className="text-slate-400" aria-hidden />}
            </Button>
            {isOpen && !isMoving ? (
                <StagePopover
                    anchor={buttonRef}
                    batch={batch}
                    isStageSkipped={isStageSkipped}
                    onClose={close}
                    onPick={(stage, options) => {
                        setIsOpen(false);
                        onMoveToStage(batch, stage, options);
                    }}
                />
            ) : null}
        </>
    );
}
