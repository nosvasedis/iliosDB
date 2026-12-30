import ProductPhoto from './products/ProductPhoto';
import Spinner from './ui/Spinner';
import { CustomerNameLabel } from './orders/OrderCustomerName';
import { formatCount, formatNumber } from '../utils/numberFormat';

import React, { useMemo } from 'react';
import { ProductionBatch, ProductionStage, ProductionTimingStatus, Collection } from '../types';
import { AlertTriangle, CheckCircle, Factory, ImageIcon, Package, PauseCircle, PlayCircle, StickyNote, type LucideIcon } from 'lucide-react';
import { PRODUCTION_STAGES, getProductionStageLabel } from '../utils/productionStages';
import SkuColorizedText from './SkuColorizedText';
import SpecialCreationNote from './SpecialCreationNote';
import { isSpecialCreationSku } from '../utils/specialCreationSku';
import { getBatchAgeInfo } from '../features/production/selectors';
import { formatOrderId } from '../utils/orderUtils';
import { Button } from './ui/kit';
import EmptyState from './ui/EmptyState';
import ProductionDialog from './production/ProductionDialog';
import StageMoveButton from './production/StageMoveButton';
import { TIMING_TEXT } from './production/BatchRow';
import { VIBRANT_STAGES } from './production/stageConstants';
import { MOVEMENT_BADGE_CLASS, MOVEMENT_FEEDBACK_LABEL, MOVEMENT_OVERLAY_CLASS } from './production/movementFeedback';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    title: string;
    filterType: 'active' | 'delayed' | 'onHold' | 'ready';
    batches: (ProductionBatch & {
        customer_name?: string;
        isDelayed?: boolean;
        product_details?: any;
        product_image?: string | null;
        timingStatus?: string;
        timingLabel?: string;
        stageEnteredAt?: string;
    })[];
    collections: Collection[];
    onNextStage?: (batch: ProductionBatch) => void;
    onMoveToStage?: (batch: ProductionBatch, targetStage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onEditNote: (batch: ProductionBatch) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onDelete: (batch: ProductionBatch) => void;
    onClick: (batch: ProductionBatch) => void;
    onViewHistory?: (batch: ProductionBatch) => void;
    /** Set of batches currently mid-move (server round-trip in flight).
     *  Rows for these batches display the syncing overlay and their move
     *  controls are disabled, matching the main Παραγωγή tab behavior. */
    movingBatchIds?: Set<string>;
}

const STAGES = PRODUCTION_STAGES.map((stage) => ({
    id: stage.id,
    label: getProductionStageLabel(stage.id),
}));

const FILTER_ICON: Record<Props['filterType'], LucideIcon> = {
    active: Factory,
    delayed: AlertTriangle,
    onHold: PauseCircle,
    ready: CheckCircle,
};

export default function ProductionOverviewModal({
    isOpen, onClose, title, filterType, batches,
    onMoveToStage, onEditNote, onToggleHold, onClick,
    movingBatchIds,
}: Props) {

    const filteredBatches = useMemo(() => {
        return batches.filter(b => {
            if (filterType === 'onHold')  return b.on_hold;
            if (filterType === 'ready')   return b.current_stage === ProductionStage.Ready;
            if (filterType === 'delayed') return b.isDelayed && !b.on_hold;
            return !b.on_hold && b.current_stage !== ProductionStage.Ready;
        });
    }, [batches, filterType]);

    const batchesByStage = useMemo(() => {
        const result: Record<string, typeof filteredBatches> = {};
        filteredBatches.forEach(b => {
            if (!result[b.current_stage]) result[b.current_stage] = [];
            result[b.current_stage].push(b);
        });
        const severityOrder: Record<string, number> = { critical: 0, delayed: 1, attention: 2, normal: 3 };
        Object.keys(result).forEach(stage => {
            result[stage].sort((a, b) => {
                if ((a.on_hold ? 1 : 0) !== (b.on_hold ? 1 : 0)) return a.on_hold ? -1 : 1;
                const sA = severityOrder[a.timingStatus || 'normal'] ?? 3;
                const sB = severityOrder[b.timingStatus || 'normal'] ?? 3;
                if (sA !== sB) return sA - sB;
                return (a.sku + (a.variant_suffix || '')).localeCompare(b.sku + (b.variant_suffix || ''));
            });
        });
        return result;
    }, [filteredBatches]);

    const holdsByStage = useMemo(() => {
        const result: Record<string, number> = {};
        batches.forEach(b => {
            if (b.on_hold) result[b.current_stage] = (result[b.current_stage] || 0) + 1;
        });
        return result;
    }, [batches]);

    const totalQty = filteredBatches.reduce((s, b) => s + b.quantity, 0);

    if (!isOpen) return null;

    return (
        <ProductionDialog
            layer="z-150"
            size="h-[90vh] max-w-4xl"
            icon={FILTER_ICON[filterType]}
            title={title}
            description={
                <>
                    {formatCount(filteredBatches.length, 'παρτίδα', 'παρτίδες')} · {formatNumber(totalQty)} τεμ. συνολικά
                    {filterType === 'onHold' && filteredBatches.length > 0 && (
                        <span className="block font-medium text-amber-800">Ελέγξτε τον λόγο αναμονής: επαναφέρετε ή μετακινήστε στάδιο.</span>
                    )}
                </>
            }
            onClose={onClose}
        >
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                {filteredBatches.length === 0 && (
                    <EmptyState icon={Package} variant="plain" title="Δεν βρέθηκαν παρτίδες σε αυτή την κατηγορία." />
                )}

                {STAGES.map(stage => {
                    const stageBatches = batchesByStage[stage.id];
                    if (!stageBatches || stageBatches.length === 0) return null;

                    return (
                        <section key={stage.id}>
                            <div className="sticky top-0 z-10 flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-5 py-2">
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${VIBRANT_STAGES[stage.id]}`} aria-hidden />
                                <h3 className="text-sm font-semibold text-slate-900">{stage.label}</h3>
                                <span className="text-xs tabular-nums text-slate-500">
                                    {formatCount(stageBatches.length, 'παρτίδα', 'παρτίδες')} · {formatNumber(stageBatches.reduce((s, b) => s + b.quantity, 0))} τεμ.
                                </span>
                                {filterType !== 'onHold' && (holdsByStage[stage.id] || 0) > 0 && (
                                    <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-amber-800">
                                        <PauseCircle size={13} aria-hidden />
                                        +{formatNumber(holdsByStage[stage.id])} σε αναμονή
                                    </span>
                                )}
                            </div>

                            <ul className="divide-y divide-slate-100">
                                {stageBatches.map(batch => {
                                    const ageInfo = getBatchAgeInfo(batch as any);
                                    const timingStatus = (batch.timingStatus || 'normal') as ProductionTimingStatus;
                                    const isRowMoving = movingBatchIds?.has(batch.id) ?? false;

                                    return (
                                        <li
                                            key={batch.id}
                                            onClick={() => onClick(batch)}
                                            className="relative flex cursor-pointer flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 transition-colors hover:bg-slate-50"
                                        >
                                            {isRowMoving && (
                                                <div className={`${MOVEMENT_OVERLAY_CLASS} pt-3`} onClick={(e) => e.stopPropagation()}>
                                                    <div className={MOVEMENT_BADGE_CLASS} role="status">
                                                        <Spinner size={13} aria-hidden />
                                                        <span>{MOVEMENT_FEEDBACK_LABEL}</span>
                                                    </div>
                                                </div>
                                            )}
                                            <div className="flex min-w-0 flex-1 basis-72 items-center gap-3">
                                                <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                                                    {batch.product_image ? (
                                                        <ProductPhoto sku={batch.sku} src={batch.product_image} className="h-full w-full object-cover" alt="" loading="lazy" />
                                                    ) : (
                                                        <ImageIcon size={20} className="text-slate-400" aria-hidden />
                                                    )}
                                                </div>
                                                <div className="min-w-0 flex-1">
                                                    <div className="flex flex-wrap items-baseline gap-x-2">
                                                        <button type="button" onClick={(e) => { e.stopPropagation(); onClick(batch); }} className="rounded-sm text-left underline-offset-2 hover:underline">
                                                            <SkuColorizedText
                                                                sku={batch.sku}
                                                                suffix={batch.variant_suffix || ''}
                                                                gender={batch.product_details?.gender}
                                                                className="font-mono text-base font-semibold"
                                                                masterClassName="text-slate-900"
                                                            />
                                                        </button>
                                                        {batch.size_info && <span className="text-xs font-medium text-slate-700">{batch.size_info}</span>}
                                                        <span className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(batch.quantity)} τεμ.</span>
                                                        <span className={`text-xs tabular-nums ${batch.on_hold ? 'font-semibold text-amber-800' : TIMING_TEXT[timingStatus]}`}>
                                                            {batch.on_hold ? 'Σε αναμονή' : ageInfo.label}
                                                        </span>
                                                    </div>
                                                    <p className="truncate text-xs text-slate-500">
                                                        {batch.customer_name && <span className="font-medium text-slate-700"><CustomerNameLabel name={batch.customer_name} retail={batch.customer_is_retail} /></span>}
                                                        {batch.customer_name && batch.order_id ? ' · ' : null}
                                                        {batch.order_id && <span className="font-mono">#{formatOrderId(batch.order_id)}</span>}
                                                    </p>
                                                    <SpecialCreationNote sku={batch.sku} note={batch.notes} compact className="mt-1" />
                                                    {batch.on_hold_reason && (
                                                        <p className="mt-0.5 flex items-start gap-1.5 text-xs font-medium text-amber-800">
                                                            <PauseCircle size={13} className="mt-0.5 shrink-0" aria-hidden />
                                                            <span className="wrap-anywhere">{batch.on_hold_reason}</span>
                                                        </p>
                                                    )}
                                                    {batch.notes && !isSpecialCreationSku(batch.sku) && (
                                                        <p className="mt-0.5 flex items-start gap-1.5 text-xs text-slate-600">
                                                            <StickyNote size={13} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
                                                            <span className="wrap-anywhere">{batch.notes}</span>
                                                        </p>
                                                    )}
                                                </div>
                                            </div>

                                            {onMoveToStage && (
                                                <div className="ml-auto flex shrink-0 items-center gap-1" onClick={e => e.stopPropagation()}>
                                                    <Button variant="quiet" size="sm" icon={batch.on_hold ? PlayCircle : PauseCircle} disabled={isRowMoving} onClick={() => onToggleHold(batch)}>
                                                        {batch.on_hold ? 'Συνέχεια' : 'Αναμονή'}
                                                    </Button>
                                                    <Button variant="quiet" size="sm" icon={StickyNote} onClick={() => onEditNote(batch)}>Σημείωση</Button>
                                                    {batch.current_stage !== ProductionStage.Ready && !batch.on_hold && (
                                                        <StageMoveButton batch={batch} onMoveToStage={onMoveToStage} isMoving={isRowMoving} />
                                                    )}
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    );
                })}
            </div>
        </ProductionDialog>
    );
}
