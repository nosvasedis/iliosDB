import React, { memo, useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
    defaultDropAnimationSideEffects,
    DndContext,
    DragOverlay,
    MouseSensor,
    pointerWithin,
    TouchSensor,
    useDraggable,
    useDroppable,
    useSensor,
    useSensors,
    type CollisionDetection,
    type DragEndEvent,
    type DropAnimation,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Clock, List } from 'lucide-react';
import type { ProductionBatch, ProductionStage } from '../../types';
import type { ProductionDisplayGroupMode, ProductionDisplaySortOrder } from '../../features/production/workflowSelectors';
import { formatNumber } from '../../utils/numberFormat';
import { Button, IconButton } from '../ui/kit';
import LiveNumber from '../ui/LiveNumber';
import { cssEase, DURATION, prefersStill } from '../ui/motion';
import { getMovementStageSurfaceClass, MOVEMENT_PROGRESS_BAR_CLASS } from './movementFeedback';
import VirtualizedProductionBatchGroups from './VirtualizedProductionBatchGroups';

type BoardBatch = ProductionBatch & { customer_name?: string };

/** Ένα βήμα της ροής. Ο Τεχνίτης είναι δύο: όσα περιμένουν να φύγουν και όσα είναι ήδη εκεί. */
export interface ProductionLane {
    key: string;
    stage: ProductionStage;
    pendingDispatch?: boolean;
    label: string;
    icon: React.ReactNode;
    /** Κλάσεις χρώματος του σταδίου. */
    bar: string;
    tint: string;
    batches: BoardBatch[];
    grouped: Record<string, Record<string, BoardBatch[]>>;
    late: number;
    /** Μαζική κίνηση σε εξέλιξη: η στήλη μένει στη θέση της ακόμη κι όταν αδειάζει. */
    busy?: boolean;
    actions?: React.ReactNode;
    emptyState?: React.ReactNode;
    renderBatch: (batch: BoardBatch) => React.ReactNode;
}

interface Props {
    lanes: ProductionLane[];
    groupMode: ProductionDisplayGroupMode;
    sortOrder: ProductionDisplaySortOrder;
    genderConfig: Record<string, { label: string; style: string }>;
    multiSelectIds: Set<string>;
    movingBatchIds: Set<string>;
    onToggleGroupSelect: (batchIds: string[], selectAll: boolean) => void;
    onOpenList: (lane: ProductionLane) => void;
    onDrop: (lane: ProductionLane, batchId: string) => void;
    emptyBoard: React.ReactNode;
}

const DROP_TARGET = 'border-laurel-500 bg-laurel-50 ring-2 ring-inset ring-laurel-500/40';

/** Άκυρη κίνηση: η κάρτα γυρίζει στη θέση της. */
const GO_BACK: DropAnimation = {
    duration: DURATION.settle,
    easing: cssEase('settle'),
    sideEffects: defaultDropAnimationSideEffects({ styles: { active: { opacity: '0.4' } } }),
};

/** Έγκυρη κίνηση: σβήνει εκεί που αφέθηκε. Η ίδια η παρτίδα εμφανίζεται στο νέο στάδιο. */
const LAND: DropAnimation = {
    duration: DURATION.leave,
    easing: cssEase('leave'),
    sideEffects: null,
    keyframes: ({ transform }) => {
        const at = CSS.Transform.toString(transform.initial);
        return [{ transform: at, opacity: 1 }, { transform: at, opacity: 0 }];
    },
};

/** Μετακινείται μόνο το οριζόντιο· οι κάρτες μιας στήλης δεν κυλούν όσο κρατάτε μία. */
const AUTO_SCROLL = { threshold: { x: 0.12, y: 0 } };

type LaneTarget = { laneKey: string };

/** Ο δείκτης πρέπει να είναι στ' αλήθεια πάνω στον πίνακα, όχι σε στήλη κρυμμένη πίσω από το μενού. */
const withinBoard = (board: React.RefObject<HTMLElement | null>): CollisionDetection => (args) => {
    const point = args.pointerCoordinates;
    const box = board.current?.getBoundingClientRect();
    if (!point || !box || point.x < box.left || point.x > box.right || point.y < box.top || point.y > box.bottom) return [];
    return pointerWithin(args);
};

const DraggableBatch = memo(function DraggableBatch({ id, laneKey, disabled, children }: { id: string; laneKey: string; disabled: boolean; children: React.ReactNode }) {
    const { setNodeRef, listeners, isDragging } = useDraggable({ id, disabled, data: { laneKey } });
    // Τα παράθυρα που ανοίγει η κάρτα ζουν αλλού στη σελίδα, όμως τα συμβάντα τους φτάνουν ως εδώ: δεν σηκώνουν την κάρτα.
    const own = (handler?: Function) => (event: React.SyntheticEvent) => {
        if (event.currentTarget.contains(event.target as Node)) handler?.(event);
    };
    return (
        <div
            ref={setNodeRef}
            onMouseDown={own(listeners?.onMouseDown)}
            onTouchStart={own(listeners?.onTouchStart)}
            className={`select-none transition-opacity duration-150 [-webkit-touch-callout:none] [&>*]:h-full ${isDragging ? 'opacity-40' : ''}`}
        >
            {children}
        </div>
    );
});

function LaneCell({ lane, active, onFocus }: { lane: ProductionLane; active: boolean; onFocus: () => void }) {
    const { setNodeRef, isOver } = useDroppable({ id: `cell:${lane.key}`, data: { laneKey: lane.key } satisfies LaneTarget });
    const count = lane.batches.length;
    return (
        <div ref={setNodeRef} className={`relative min-w-0 flex-1 transition-colors duration-150 ${isOver ? DROP_TARGET : active ? 'bg-slate-100' : ''}`}>
            <button
                type="button"
                aria-pressed={active}
                aria-label={`${lane.label}: ${count}${lane.late > 0 ? `, ${lane.late} σε καθυστέρηση` : ''}`}
                title={count === 0 ? 'Κανένα τεμάχιο. Σύρετε εδώ μια κάρτα για να τη μετακινήσετε.' : active ? 'Εμφάνιση όλων των σταδίων' : 'Εμφάνιση μόνο αυτού του σταδίου'}
                disabled={count === 0}
                onClick={onFocus}
                className="flex h-full w-full flex-col gap-1 px-2.5 py-2 text-left transition-colors enabled:hover:bg-slate-50 xl:px-3"
            >
                <span className="flex items-center gap-1.5">
                    <span className={`hidden shrink-0 xl:block [&>svg]:h-4 [&>svg]:w-4 ${count > 0 ? lane.tint : 'text-slate-400'}`} aria-hidden>{lane.icon}</span>
                    <span className={`text-lg font-semibold leading-6 tabular-nums ${count > 0 ? 'text-slate-900' : 'text-slate-400'}`}><LiveNumber value={count} /></span>
                    {lane.late > 0 && (
                        <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-red-700" title="Σε καθυστέρηση"><Clock size={11} aria-hidden />{formatNumber(lane.late)}</span>
                    )}
                </span>
                <span className={`line-clamp-2 text-xs leading-tight ${count > 0 ? 'font-medium text-slate-700' : 'text-slate-500'}`}>{lane.label}</span>
            </button>
            {count > 0 && <span className={`absolute inset-x-0 bottom-0 h-0.5 ${lane.bar}`} aria-hidden />}
        </div>
    );
}

function LaneColumn({ lane, focused, onShowAll, movingBatchIds, groupMode, sortOrder, genderConfig, multiSelectIds, onToggleGroupSelect, onOpenList }: {
    lane: ProductionLane;
    focused: boolean;
    onShowAll: () => void;
} & Pick<Props, 'movingBatchIds' | 'groupMode' | 'sortOrder' | 'genderConfig' | 'multiSelectIds' | 'onToggleGroupSelect' | 'onOpenList'>) {
    const { setNodeRef, isOver } = useDroppable({ id: `column:${lane.key}`, data: { laneKey: lane.key } satisfies LaneTarget });
    const moving = lane.busy || lane.batches.some((batch) => movingBatchIds.has(batch.id));
    const { key: laneKey, renderBatch: renderCard } = lane;
    const renderBatch = useCallback((batch: BoardBatch) => (
        // Όσο μια παρτίδα μετακινείται, δεν ξαναπιάνεται.
        <DraggableBatch id={batch.id} laneKey={laneKey} disabled={movingBatchIds.has(batch.id)}>{renderCard(batch)}</DraggableBatch>
    ), [laneKey, renderCard, movingBatchIds]);
    return (
        <section
            ref={setNodeRef}
            aria-label={lane.label}
            // Το στάδιο με την περισσότερη δουλειά παίρνει και τον περισσότερο χώρο.
            style={{ flexGrow: Math.max(1, Math.round(Math.sqrt(lane.batches.length))) }}
            className={`relative flex min-h-0 min-w-80 shrink-0 basis-80 flex-col overflow-hidden rounded-2xl border transition-colors ${isOver ? DROP_TARGET : 'border-slate-200 bg-slate-100'} ${getMovementStageSurfaceClass(moving)}`}
        >
            <div className={`h-1 shrink-0 ${lane.bar}`} aria-hidden />
            <header className="flex min-h-12 shrink-0 items-center gap-2 px-3 py-2">
                <span className={`shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px] ${lane.tint}`} aria-hidden>{lane.icon}</span>
                <h2 className="flex min-w-0 flex-1 gap-1.5 text-sm font-semibold text-slate-900">
                    <span className="truncate">{lane.label}</span>
                    <span className="shrink-0 font-medium tabular-nums text-slate-500">{formatNumber(lane.batches.length)}</span>
                </h2>
                {focused && <Button size="sm" variant="quiet" onClick={onShowAll}>Όλα τα στάδια</Button>}
                {lane.actions}
                <IconButton icon={List} size="sm" label={`Λίστα και εκτύπωση: ${lane.label}`} onClick={() => onOpenList(lane)} />
            </header>
            {moving && <div className={MOVEMENT_PROGRESS_BAR_CLASS} />}
            <VirtualizedProductionBatchGroups
                groupedData={lane.grouped}
                groupMode={groupMode}
                sortOrder={sortOrder}
                genderConfig={genderConfig}
                multiSelectIds={multiSelectIds}
                onToggleGroupSelect={onToggleGroupSelect}
                renderBatch={renderBatch}
                className="min-h-0 flex-1 px-2"
                emptyState={lane.emptyState}
            />
        </section>
    );
}

/**
 * Η ροή είναι πάντα ολόκληρη πάνω, σε μία γραμμή· κάτω παίρνουν χώρο μόνο τα στάδια που έχουν δουλειά.
 * Κάθε κελί της ροής δέχεται κάρτα, οπότε η μετακίνηση δεν θέλει οριζόντια κύλιση.
 */
export default function ProductionBoard({ lanes, groupMode, sortOrder, genderConfig, multiSelectIds, movingBatchIds, onToggleGroupSelect, onOpenList, onDrop, emptyBoard }: Props) {
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const [held, setHeld] = useState<{ batch: BoardBatch; lane: ProductionLane; width: number } | null>(null);
    const [landed, setLanded] = useState(false);
    const boardRef = useRef<HTMLDivElement>(null);
    const [collisionDetection] = useState(() => withinBoard(boardRef));
    // Το ποντίκι σηκώνει την κάρτα μόλις κινηθεί· το δάχτυλο με παρατεταμένο άγγιγμα, ώστε η κύλιση να μένει κύλιση.
    const sensors = useSensors(
        useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
        useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    );

    const working = lanes.filter((lane) => lane.batches.length > 0 || lane.busy);
    const focused = working.find((lane) => lane.key === focusKey);
    const visible = focused ? [focused] : working;

    const labelOf = (laneKey?: string) => lanes.find((lane) => lane.key === laneKey)?.label;
    const finish = ({ active, over }: DragEndEvent) => {
        const target = lanes.find((lane) => lane.key === (over?.data.current as LaneTarget | undefined)?.laneKey);
        const moves = !!target && target.key !== active.data.current?.laneKey;
        setLanded(moves);
        setHeld(null);
        if (moves) onDrop(target, String(active.id));
    };

    return (
        <DndContext
            sensors={sensors}
            collisionDetection={collisionDetection}
            autoScroll={AUTO_SCROLL}
            accessibility={{
                announcements: {
                    onDragStart: () => 'Κρατάτε την παρτίδα.',
                    onDragOver: ({ over }) => (over ? `Πάνω από: ${labelOf(over.data.current?.laneKey)}` : undefined),
                    onDragEnd: ({ over }) => (over ? `Αφέθηκε στο στάδιο ${labelOf(over.data.current?.laneKey)}.` : 'Η παρτίδα έμεινε στη θέση της.'),
                    onDragCancel: () => 'Η μετακίνηση ακυρώθηκε.',
                },
            }}
            onDragStart={({ active }) => {
                const lane = lanes.find((candidate) => candidate.key === active.data.current?.laneKey);
                const batch = lane?.batches.find((candidate) => candidate.id === active.id);
                setLanded(false);
                if (lane && batch) setHeld({ batch, lane, width: active.rect.current.initial?.width ?? 0 });
            }}
            onDragEnd={finish}
            onDragCancel={() => { setLanded(false); setHeld(null); }}
        >
            <div ref={boardRef} className="flex min-h-0 flex-1 flex-col gap-3">
                <div role="group" aria-label="Ροή παραγωγής" className={`flex shrink-0 divide-x divide-slate-100 overflow-hidden rounded-2xl border bg-white transition-colors ${held ? 'border-laurel-500' : 'border-slate-200'}`}>
                    {lanes.map((lane) => {
                        const active = focused?.key === lane.key;
                        return <LaneCell key={lane.key} lane={lane} active={active} onFocus={() => setFocusKey(active ? null : lane.key)} />;
                    })}
                </div>

                {visible.length === 0 ? emptyBoard : (
                    <div className="custom-scrollbar flex min-h-0 flex-1 gap-3 overflow-x-auto">
                        {visible.map((lane) => (
                            <LaneColumn
                                key={lane.key}
                                lane={lane}
                                focused={!!focused}
                                onShowAll={() => setFocusKey(null)}
                                movingBatchIds={movingBatchIds}
                                groupMode={groupMode}
                                sortOrder={sortOrder}
                                genderConfig={genderConfig}
                                multiSelectIds={multiSelectIds}
                                onToggleGroupSelect={onToggleGroupSelect}
                                onOpenList={onOpenList}
                            />
                        ))}
                    </div>
                )}
            </div>
            {createPortal(
                <DragOverlay dropAnimation={prefersStill() ? null : landed ? LAND : GO_BACK} zIndex={90}>
                    {held ? <div inert className="cursor-grabbing rounded-xl shadow-xl [&>*]:h-full" style={{ width: held.width || undefined }}>{held.lane.renderBatch(held.batch)}</div> : null}
                </DragOverlay>,
                document.body,
            )}
        </DndContext>
    );
}
