import React, { useState } from 'react';
import { Clock, List } from 'lucide-react';
import type { ProductionBatch, ProductionStage } from '../../types';
import type { ProductionDisplayGroupMode, ProductionDisplaySortOrder } from '../../features/production/workflowSelectors';
import { formatNumber } from '../../utils/numberFormat';
import { Button, IconButton } from '../ui/kit';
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
    dragging: boolean;
    onToggleGroupSelect: (batchIds: string[], selectAll: boolean) => void;
    onOpenList: (lane: ProductionLane) => void;
    onDrop: (lane: ProductionLane) => void;
    onDragEnd: () => void;
    emptyBoard: React.ReactNode;
}

const DROP_TARGET = 'border-laurel-500 bg-laurel-50 ring-2 ring-inset ring-laurel-500/40';

/**
 * Η ροή είναι πάντα ολόκληρη πάνω, σε μία γραμμή· κάτω παίρνουν χώρο μόνο τα στάδια που έχουν δουλειά.
 * Κάθε κελί της ροής δέχεται κάρτα, οπότε η μετακίνηση δεν θέλει οριζόντια κύλιση.
 */
export default function ProductionBoard({ lanes, groupMode, sortOrder, genderConfig, multiSelectIds, movingBatchIds, dragging, onToggleGroupSelect, onOpenList, onDrop, onDragEnd, emptyBoard }: Props) {
    const [focusKey, setFocusKey] = useState<string | null>(null);
    const [dropKey, setDropKey] = useState<string | null>(null);

    const working = lanes.filter((lane) => lane.batches.length > 0 || lane.busy);
    const focused = working.find((lane) => lane.key === focusKey);
    const visible = focused ? [focused] : working;

    const dropHandlers = (lane: ProductionLane) => ({
        onDragOver: (event: React.DragEvent) => { event.preventDefault(); event.dataTransfer.dropEffect = 'move'; setDropKey(lane.key); },
        onDragLeave: (event: React.DragEvent) => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setDropKey((key) => (key === lane.key ? null : key)); },
        onDrop: (event: React.DragEvent) => { event.preventDefault(); setDropKey(null); onDrop(lane); onDragEnd(); },
    });

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-3" onDragEnd={() => { setDropKey(null); onDragEnd(); }}>
            <div role="group" aria-label="Ροή παραγωγής" className={`flex shrink-0 divide-x divide-slate-100 overflow-hidden rounded-2xl border bg-white transition-colors ${dragging ? 'border-laurel-500' : 'border-slate-200'}`}>
                {lanes.map((lane) => {
                    const count = lane.batches.length;
                    const active = focused?.key === lane.key;
                    return (
                        <div key={lane.key} {...dropHandlers(lane)} className={`relative min-w-0 flex-1 ${dropKey === lane.key ? DROP_TARGET : active ? 'bg-slate-100' : ''}`}>
                            <button
                                type="button"
                                aria-pressed={active}
                                aria-label={`${lane.label}: ${count}${lane.late > 0 ? `, ${lane.late} σε καθυστέρηση` : ''}`}
                                title={count === 0 ? 'Κανένα τεμάχιο. Σύρετε εδώ μια κάρτα για να τη μετακινήσετε.' : active ? 'Εμφάνιση όλων των σταδίων' : 'Εμφάνιση μόνο αυτού του σταδίου'}
                                disabled={count === 0}
                                onClick={() => setFocusKey(active ? null : lane.key)}
                                className="flex h-full w-full flex-col gap-1 px-2.5 py-2 text-left transition-colors enabled:hover:bg-slate-50 xl:px-3"
                            >
                                <span className="flex items-center gap-1.5">
                                    <span className={`hidden shrink-0 xl:block [&>svg]:h-4 [&>svg]:w-4 ${count > 0 ? lane.tint : 'text-slate-400'}`} aria-hidden>{lane.icon}</span>
                                    <span className={`text-lg font-semibold leading-6 tabular-nums ${count > 0 ? 'text-slate-900' : 'text-slate-400'}`}>{formatNumber(count)}</span>
                                    {lane.late > 0 && (
                                        <span className="ml-auto inline-flex items-center gap-0.5 text-[11px] font-semibold tabular-nums text-red-700" title="Σε καθυστέρηση"><Clock size={11} aria-hidden />{formatNumber(lane.late)}</span>
                                    )}
                                </span>
                                <span className={`line-clamp-2 text-xs leading-tight ${count > 0 ? 'font-medium text-slate-700' : 'text-slate-500'}`}>{lane.label}</span>
                            </button>
                            {count > 0 && <span className={`absolute inset-x-0 bottom-0 h-0.5 ${lane.bar}`} aria-hidden />}
                        </div>
                    );
                })}
            </div>

            {visible.length === 0 ? emptyBoard : (
                <div className="custom-scrollbar flex min-h-0 flex-1 gap-3 overflow-x-auto">
                    {visible.map((lane) => {
                        const moving = lane.busy || lane.batches.some((batch) => movingBatchIds.has(batch.id));
                        return (
                            <section
                                key={lane.key}
                                aria-label={lane.label}
                                {...dropHandlers(lane)}
                                // Το στάδιο με την περισσότερη δουλειά παίρνει και τον περισσότερο χώρο.
                                style={{ flexGrow: Math.max(1, Math.round(Math.sqrt(lane.batches.length))) }}
                                className={`relative flex min-h-0 min-w-80 shrink-0 basis-80 flex-col overflow-hidden rounded-2xl border transition-colors ${dropKey === lane.key ? DROP_TARGET : 'border-slate-200 bg-slate-100'} ${getMovementStageSurfaceClass(moving)}`}
                            >
                                <div className={`h-1 shrink-0 ${lane.bar}`} aria-hidden />
                                <header className="flex min-h-12 shrink-0 items-center gap-2 px-3 py-2">
                                    <span className={`shrink-0 [&>svg]:h-[18px] [&>svg]:w-[18px] ${lane.tint}`} aria-hidden>{lane.icon}</span>
                                    <h2 className="flex min-w-0 flex-1 gap-1.5 text-sm font-semibold text-slate-900">
                                        <span className="truncate">{lane.label}</span>
                                        <span className="shrink-0 font-medium tabular-nums text-slate-500">{formatNumber(lane.batches.length)}</span>
                                    </h2>
                                    {focused && <Button size="sm" variant="quiet" onClick={() => setFocusKey(null)}>Όλα τα στάδια</Button>}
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
                                    renderBatch={lane.renderBatch}
                                    className="min-h-0 flex-1 px-2"
                                    emptyState={lane.emptyState}
                                />
                            </section>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
