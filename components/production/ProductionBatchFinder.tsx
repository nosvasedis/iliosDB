import { parseSkuTraits } from '../../utils/skuTraits';
import { formatNumber } from '../../utils/numberFormat';
import React, {
    memo,
    useCallback,
    useDeferredValue,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react';
import { flushSync } from 'react-dom';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { CheckSquare, ChevronDown, ChevronUp, Square } from 'lucide-react';
import { ProductionBatch, ProductionStage } from '../../types';
import { EnhancedProductionBatch } from '../../types';
import {
    buildProductionFinderIndex,
    filterAndSortProductionFinderIndexedBatches,
} from '../../features/production/workflowSelectors';
import { type ProductionTimingSnapshot, withProductionTiming } from '../../features/production/boardViewModel';
import {
    getFinderStageJumpTargets,
    resolveActiveJumpGroupIndex,
    stepJumpGroupIndex,
    type FinderStageJumpTarget,
} from '../../utils/productionFinderStageJump';
import { Button, SearchField } from '../ui/kit';
import ProductionFinderResultRow from './ProductionFinderResultRow';
import { FINDER_STAGE_META_BY_ID } from './productionFinderStageMeta';

/** Initial guess for virtual row height; remeasured after mount for accurate scroll. */
const FINDER_ROW_ESTIMATE_PX = 92;
const FINDER_VIRTUAL_OVERSCAN = 5;

function cloneSelectionSet(source: Set<string>): Set<string> {
    return new Set(source);
}

function setsEqual(a: Set<string>, b: Set<string>): boolean {
    if (a.size !== b.size) return false;
    for (const id of a) {
        if (!b.has(id)) return false;
    }
    return true;
}

const FINDER_LIST_PADDING_TOP_PX = 0;

function estimateAnchorRowIndex(
    scrollTop: number,
    batchCount: number,
    virtualItems: Array<{ index: number; start: number }>,
): number {
    const probe = scrollTop + FINDER_LIST_PADDING_TOP_PX + 12;
    if (virtualItems.length > 0) {
        let anchor = virtualItems[0].index;
        for (const item of virtualItems) {
            if (item.start <= probe) anchor = item.index;
        }
        return anchor;
    }
    if (batchCount <= 0) return 0;
    return Math.min(batchCount - 1, Math.max(0, Math.floor(scrollTop / FINDER_ROW_ESTIMATE_PX)));
}

function scrollFinderListToRow(
    scrollEl: HTMLDivElement,
    virtualizer: Virtualizer<HTMLDivElement, Element>,
    rowIndex: number,
): void {
    virtualizer.scrollToIndex(rowIndex, { align: 'start', behavior: 'auto' });

    const applyScroll = () => {
        const rowEl = scrollEl.querySelector<HTMLElement>(`[data-finder-row-index="${rowIndex}"]`);
        if (rowEl) {
            rowEl.scrollIntoView({ block: 'start', behavior: 'auto' });
            return;
        }
        scrollEl.scrollTop = Math.max(0, rowIndex * FINDER_ROW_ESTIMATE_PX);
    };

    requestAnimationFrame(() => {
        applyScroll();
        requestAnimationFrame(applyScroll);
    });
}

function FinderStageJumpButton({
    target,
    direction,
    onClick,
}: {
    target: FinderStageJumpTarget;
    direction: 'up' | 'down';
    onClick: (e: React.MouseEvent) => void;
}) {
    const verb = direction === 'up' ? 'προηγούμενο' : 'επόμενο';
    return (
        <button
            type="button"
            onClick={onClick}
            title={`Μετάβαση στο ${verb} στάδιο: ${target.label}`}
            aria-label={`Μετάβαση στο ${verb} στάδιο: ${target.label}`}
            className="flex h-8 max-w-56 items-center gap-1 rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
        >
            {direction === 'up' ? <ChevronUp size={14} className="shrink-0" /> : null}
            <span className="truncate">{target.label}</span>
            {direction === 'down' ? <ChevronDown size={14} className="shrink-0" /> : null}
        </button>
    );
}

/** Instant finder checkbox UI; parent multiSelect syncs on the next microtask. */
function useFinderSelectionDisplay(multiSelectIds: Set<string>) {
    const [displayIds, setDisplayIds] = useState(() => cloneSelectionSet(multiSelectIds));

    useEffect(() => {
        setDisplayIds((prev) => (setsEqual(prev, multiSelectIds) ? prev : cloneSelectionSet(multiSelectIds)));
    }, [multiSelectIds]);

    const applyDisplayToggle = useCallback((mutate: (next: Set<string>) => void) => {
        flushSync(() => {
            setDisplayIds((prev) => {
                const next = cloneSelectionSet(prev);
                mutate(next);
                return next;
            });
        });
    }, []);

    const toggleOne = useCallback(
        (batchId: string, onParentToggle: (id: string) => void) => {
            applyDisplayToggle((next) => {
                if (next.has(batchId)) next.delete(batchId);
                else next.add(batchId);
            });
            queueMicrotask(() => onParentToggle(batchId));
        },
        [applyDisplayToggle],
    );

    const toggleAll = useCallback(
        (batchIds: string[], selectAll: boolean, onParentToggleAll: (ids: string[], selectAll: boolean) => void) => {
            applyDisplayToggle((next) => {
                batchIds.forEach((id) => {
                    if (selectAll) next.add(id);
                    else next.delete(id);
                });
            });
            queueMicrotask(() => onParentToggleAll(batchIds, selectAll));
        },
        [applyDisplayToggle],
    );

    return { displayIds, toggleOne, toggleAll };
}

type Props = {
    batches: EnhancedProductionBatch[];
    multiSelectIds: Set<string>;
    movingBatchIds: Set<string>;
    timingByBatchId?: Map<string, ProductionTimingSnapshot>;
    onToggleSelect: (batchId: string) => void;
    onToggleSelectAll: (batchIds: string[], selectAll: boolean) => void;
    onViewBatch: (batch: EnhancedProductionBatch) => void;
    onMoveToStage: (
        batch: ProductionBatch,
        targetStage: ProductionStage,
        options?: { pendingDispatch?: boolean },
    ) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote: (batch: ProductionBatch) => void;
};

/** Lightweight controlled field — must update synchronously (never use startTransition here). */
const ProductionFinderSearchInput = memo(function ProductionFinderSearchInput({
    value,
    onChange,
}: {
    value: string;
    onChange: (value: string) => void;
}) {
    return (
        <SearchField skuAware="names"
            value={value}
            onChange={onChange}
            label="Εύρεση παρτίδας"
            placeholder="SKU, XLR, εντολή ή πελάτης"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
        />
    );
});

type ResultsProps = {
    foundBatches: EnhancedProductionBatch[];
    multiSelectIds: Set<string>;
    movingBatchIds: Set<string>;
    timingByBatchId?: Map<string, ProductionTimingSnapshot>;
    onToggleSelect: (batchId: string) => void;
    onToggleSelectAll: (batchIds: string[], selectAll: boolean) => void;
    onViewBatch: (batch: EnhancedProductionBatch) => void;
    onMoveToStage: (
        batch: ProductionBatch,
        targetStage: ProductionStage,
        options?: { pendingDispatch?: boolean },
    ) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote: (batch: ProductionBatch) => void;
};

const ProductionFinderResults = memo(function ProductionFinderResults({
    foundBatches,
    multiSelectIds,
    movingBatchIds,
    timingByBatchId,
    onToggleSelect,
    onToggleSelectAll,
    onViewBatch,
    onMoveToStage,
    onToggleHold,
    onEditNote,
}: ResultsProps) {
    const { displayIds, toggleOne, toggleAll } = useFinderSelectionDisplay(multiSelectIds);
    const listParentRef = useRef<HTMLDivElement>(null);
    const [activeJumpGroup, setActiveJumpGroup] = useState(0);
    const activeJumpGroupRef = useRef(0);

    const stageJumpTargets = useMemo(
        () => getFinderStageJumpTargets(foundBatches),
        [foundBatches],
    );

    const rowVirtualizer = useVirtualizer({
        count: foundBatches.length,
        getScrollElement: () => listParentRef.current,
        estimateSize: () => FINDER_ROW_ESTIMATE_PX,
        overscan: FINDER_VIRTUAL_OVERSCAN,
    });

    const syncActiveJumpGroup = useCallback(() => {
        const scrollEl = listParentRef.current;
        if (!scrollEl || stageJumpTargets.length === 0) return;

        const anchor = estimateAnchorRowIndex(
            scrollEl.scrollTop,
            foundBatches.length,
            rowVirtualizer.getVirtualItems(),
        );
        const group = resolveActiveJumpGroupIndex(stageJumpTargets, anchor);
        if (group === activeJumpGroupRef.current) return;
        activeJumpGroupRef.current = group;
        setActiveJumpGroup(group);
    }, [foundBatches.length, rowVirtualizer, stageJumpTargets]);

    useEffect(() => {
        activeJumpGroupRef.current = 0;
        setActiveJumpGroup(0);
        const scrollEl = listParentRef.current;
        if (scrollEl) scrollEl.scrollTop = 0;
    }, [foundBatches]);

    useEffect(() => {
        const scrollEl = listParentRef.current;
        if (!scrollEl) return;

        let rafId = 0;
        const onScroll = () => {
            if (rafId) return;
            rafId = requestAnimationFrame(() => {
                rafId = 0;
                syncActiveJumpGroup();
            });
        };

        scrollEl.addEventListener('scroll', onScroll, { passive: true });
        syncActiveJumpGroup();
        return () => {
            scrollEl.removeEventListener('scroll', onScroll);
            if (rafId) cancelAnimationFrame(rafId);
        };
    }, [syncActiveJumpGroup, foundBatches.length]);

    const nextJumpTarget = useMemo(() => {
        if (stageJumpTargets.length <= 1) return null;
        return stageJumpTargets[stepJumpGroupIndex(activeJumpGroup, stageJumpTargets.length, 'next')];
    }, [stageJumpTargets, activeJumpGroup]);

    const previousJumpTarget = useMemo(() => {
        if (stageJumpTargets.length <= 1) return null;
        return stageJumpTargets[stepJumpGroupIndex(activeJumpGroup, stageJumpTargets.length, 'prev')];
    }, [stageJumpTargets, activeJumpGroup]);

    const jumpToGroupIndex = useCallback(
        (groupIndex: number) => {
            const scrollEl = listParentRef.current;
            const target = stageJumpTargets[groupIndex];
            if (!scrollEl || !target) return;
            scrollFinderListToRow(scrollEl, rowVirtualizer, target.index);
            activeJumpGroupRef.current = groupIndex;
            setActiveJumpGroup(groupIndex);
        },
        [stageJumpTargets, rowVirtualizer],
    );

    const handleJumpToNextStage = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            if (stageJumpTargets.length <= 1) return;
            jumpToGroupIndex(stepJumpGroupIndex(activeJumpGroup, stageJumpTargets.length, 'next'));
        },
        [stageJumpTargets, activeJumpGroup, jumpToGroupIndex],
    );

    const handleJumpToPreviousStage = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            if (stageJumpTargets.length <= 1) return;
            jumpToGroupIndex(stepJumpGroupIndex(activeJumpGroup, stageJumpTargets.length, 'prev'));
        },
        [stageJumpTargets, activeJumpGroup, jumpToGroupIndex],
    );

    const handleToggleSelect = useCallback(
        (batchId: string) => {
            toggleOne(batchId, onToggleSelect);
        },
        [toggleOne, onToggleSelect],
    );

    const allFoundSelected =
        foundBatches.length > 0 && foundBatches.every((b) => displayIds.has(b.id));

    const handleSelectAllFound = useCallback(
        (e: React.MouseEvent) => {
            e.stopPropagation();
            const ids = foundBatches.map((b) => b.id);
            toggleAll(ids, !allFoundSelected, onToggleSelectAll);
        },
        [foundBatches, allFoundSelected, toggleAll, onToggleSelectAll],
    );

    return (
        <div className="absolute left-0 top-full z-50 mt-2 flex max-h-[75vh] w-full max-w-[960px] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
            {foundBatches.length > 0 && (
                <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 py-1.5 pl-4 pr-2">
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">
                        {formatNumber(foundBatches.length)} αποτελέσματα
                    </span>
                    <div className="flex min-w-0 flex-wrap items-center justify-end gap-1">
                        {previousJumpTarget && (
                            <FinderStageJumpButton
                                target={previousJumpTarget}
                                direction="up"
                                onClick={handleJumpToPreviousStage}
                            />
                        )}
                        {nextJumpTarget && (
                            <FinderStageJumpButton
                                target={nextJumpTarget}
                                direction="down"
                                onClick={handleJumpToNextStage}
                            />
                        )}
                        <Button size="sm" icon={allFoundSelected ? Square : CheckSquare} onClick={handleSelectAllFound}>
                            {allFoundSelected ? 'Αποεπιλογή όλων' : 'Επιλογή όλων'}
                        </Button>
                    </div>
                </div>
            )}

            <div
                ref={listParentRef}
                className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain"
            >
                {foundBatches.length > 0 ? (
                    <div
                        style={{
                            height: `${rowVirtualizer.getTotalSize()}px`,
                            position: 'relative',
                        }}
                    >
                        {rowVirtualizer.getVirtualItems().map((virtualRow) => {
                            const b = foundBatches[virtualRow.index];
                            const visibleBatch = timingByBatchId ? withProductionTiming(b, timingByBatchId) : b;
                            return (
                                <div
                                    key={b.id}
                                    data-index={virtualRow.index}
                                    data-finder-row-index={virtualRow.index}
                                    ref={rowVirtualizer.measureElement}
                                    style={{
                                        position: 'absolute',
                                        top: 0,
                                        left: 0,
                                        width: '100%',
                                        transform: `translateY(${virtualRow.start}px)`,
                                    }}
                                >
                                    <ProductionFinderResultRow
                                        batch={visibleBatch}
                                        stageMeta={FINDER_STAGE_META_BY_ID.get(b.current_stage)}
                                        isSelected={displayIds.has(b.id)}
                                        isMoving={movingBatchIds.has(b.id)}
                                        showTopBorder={virtualRow.index > 0}
                                        onRowClick={onViewBatch}
                                        onToggleSelect={handleToggleSelect}
                                        onMoveToStage={onMoveToStage}
                                        onToggleHold={onToggleHold}
                                        onEditNote={onEditNote}
                                    />
                                </div>
                            );
                        })}
                    </div>
                ) : (
                    <div className="px-4 py-8 text-center text-sm text-slate-500">
                        Δεν βρέθηκαν ενεργές παρτίδες.
                    </div>
                )}
            </div>
        </div>
    );
}, resultsPropsAreEqual);

function resultsPropsAreEqual(prev: ResultsProps, next: ResultsProps): boolean {
    if (prev.foundBatches !== next.foundBatches) return false;
    if (prev.movingBatchIds !== next.movingBatchIds) return false;
    if (prev.timingByBatchId !== next.timingByBatchId) return false;
    if (!setsEqual(prev.multiSelectIds, next.multiSelectIds)) return false;
    return (
        prev.onToggleSelect === next.onToggleSelect &&
        prev.onToggleSelectAll === next.onToggleSelectAll &&
        prev.onViewBatch === next.onViewBatch &&
        prev.onMoveToStage === next.onMoveToStage &&
        prev.onToggleHold === next.onToggleHold &&
        prev.onEditNote === next.onEditNote
    );
}

function ProductionBatchFinder({
    batches,
    multiSelectIds,
    movingBatchIds,
    timingByBatchId,
    onToggleSelect,
    onToggleSelectAll,
    onViewBatch,
    onMoveToStage,
    onToggleHold,
    onEditNote,
}: Props) {
    const [finderTerm, setFinderTerm] = useState('');
    const deferredFinderTerm = useDeferredValue(finderTerm);

    const onToggleSelectRef = useRef(onToggleSelect);
    const onToggleSelectAllRef = useRef(onToggleSelectAll);
    const onViewBatchRef = useRef(onViewBatch);
    const onMoveToStageRef = useRef(onMoveToStage);
    const onToggleHoldRef = useRef(onToggleHold);
    const onEditNoteRef = useRef(onEditNote);
    useEffect(() => {
        onToggleSelectRef.current = onToggleSelect;
        onToggleSelectAllRef.current = onToggleSelectAll;
        onViewBatchRef.current = onViewBatch;
        onMoveToStageRef.current = onMoveToStage;
        onToggleHoldRef.current = onToggleHold;
        onEditNoteRef.current = onEditNote;
    });

    const stableToggleSelect = useCallback((batchId: string) => {
        onToggleSelectRef.current(batchId);
    }, []);
    const stableToggleSelectAll = useCallback((batchIds: string[], selectAll: boolean) => {
        onToggleSelectAllRef.current(batchIds, selectAll);
    }, []);
    const stableViewBatch = useCallback((batch: EnhancedProductionBatch) => {
        onViewBatchRef.current(batch);
    }, []);
    const stableMoveToStage = useCallback(
        (
            batch: ProductionBatch,
            targetStage: ProductionStage,
            options?: { pendingDispatch?: boolean },
        ) => {
            onMoveToStageRef.current(batch, targetStage, options);
        },
        [],
    );
    const stableToggleHold = useCallback((batch: ProductionBatch) => {
        onToggleHoldRef.current(batch);
    }, []);
    const stableEditNote = useCallback((batch: ProductionBatch) => {
        onEditNoteRef.current(batch);
    }, []);

    const finderIndex = useMemo(() => buildProductionFinderIndex(batches), [batches]);
    const foundBatches = useMemo(
        () => filterAndSortProductionFinderIndexedBatches(finderIndex, deferredFinderTerm) as EnhancedProductionBatch[],
        [finderIndex, deferredFinderTerm],
    );

    const showDropdown = (finderTerm.trim().length >= 2 || parseSkuTraits(finderTerm) !== null);

    // Not `relative`: the results take the width of the toolbar around it, not only of the field.
    return (
        <div className="min-w-0 flex-1">
            <ProductionFinderSearchInput value={finderTerm} onChange={setFinderTerm} />
            {showDropdown ? (
                <ProductionFinderResults
                    foundBatches={foundBatches}
                    multiSelectIds={multiSelectIds}
                    movingBatchIds={movingBatchIds}
                    timingByBatchId={timingByBatchId}
                    onToggleSelect={stableToggleSelect}
                    onToggleSelectAll={stableToggleSelectAll}
                    onViewBatch={stableViewBatch}
                    onMoveToStage={stableMoveToStage}
                    onToggleHold={stableToggleHold}
                    onEditNote={stableEditNote}
                />
            ) : null}
        </div>
    );
}

export default memo(ProductionBatchFinder);
