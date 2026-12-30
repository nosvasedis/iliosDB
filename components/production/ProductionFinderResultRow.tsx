import ProductPhoto from '../products/ProductPhoto';
import Spinner from '../ui/Spinner';
import { CustomerNameLabel } from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React, { memo } from 'react';
import {
    Check,
    Clock,
    Image as ImageIcon,
    PauseCircle,
    StickyNote,
} from 'lucide-react';
import { EnhancedProductionBatch, ProductionBatch, ProductionStage } from '../../types';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import ConsignmentBadge from '../consignments/ConsignmentBadge';
import RepairBadge from '../repairs/RepairBadge';
import { formatOrderId } from '../../utils/orderUtils';
import { getBatchAgeInfo } from '../../features/production/selectors';
import { getProductionTimingStatusLabel } from '../../utils/productionTiming';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import DesktopFinderBatchStageSelector from './DesktopFinderBatchStageSelector';
import {
    getMovementSurfaceClass,
    MOVEMENT_BADGE_CLASS,
    MOVEMENT_FEEDBACK_LABEL,
    MOVEMENT_OVERLAY_CLASS,
    MOVEMENT_PROGRESS_BAR_CLASS,
} from './movementFeedback';

const STAGE_DOTS: Record<string, string> = {
    indigo: 'bg-indigo-500',
    slate: 'bg-slate-500',
    orange: 'bg-orange-500',
    purple: 'bg-purple-500',
    blue: 'bg-blue-500',
    pink: 'bg-pink-500',
    yellow: 'bg-yellow-500',
    emerald: 'bg-emerald-500',
};

const TIMING_TEXT: Record<string, string> = {
    normal: 'text-slate-500',
    attention: 'text-amber-700',
    delayed: 'text-red-700',
    critical: 'font-semibold text-red-700',
};

export type FinderStageMeta = {
    id: ProductionStage;
    label: string;
    color: string;
    icon: React.ReactNode;
};

type Props = {
    batch: EnhancedProductionBatch;
    stageMeta: FinderStageMeta | undefined;
    isSelected: boolean;
    isMoving: boolean;
    showTopBorder: boolean;
    onRowClick: (batch: EnhancedProductionBatch) => void;
    onToggleSelect: (batchId: string) => void;
    onMoveToStage: (
        batch: ProductionBatch,
        targetStage: ProductionStage,
        options?: { pendingDispatch?: boolean },
    ) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote: (batch: ProductionBatch) => void;
};

function ProductionFinderResultRow({
    batch,
    stageMeta,
    isSelected,
    isMoving,
    showTopBorder,
    onRowClick,
    onToggleSelect,
    onMoveToStage,
    onToggleHold,
    onEditNote,
}: Props) {
    const isPendingPolishing =
        batch.current_stage === ProductionStage.Polishing && batch.pending_dispatch;
    const age = getBatchAgeInfo(batch);
    const isSpecialBatch = isSpecialCreationSku(batch.sku);
    const timingStatus = batch.workflow_kind === 'repair' ? 'normal' : (batch.timingStatus || 'normal');
    const stageLabel = batch.current_stage === ProductionStage.Polishing
        ? batch.pending_dispatch
            ? 'Τεχνίτης · Αναμονή αποστολής'
            : 'Τεχνίτης · Στον τεχνίτη'
        : stageMeta?.label || batch.current_stage;

    return (
        <div
            onClick={() => onRowClick(batch)}
            aria-busy={isMoving || undefined}
            className={`relative cursor-pointer px-4 py-3 transition-colors ${showTopBorder ? 'border-t border-slate-100' : ''} ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'} ${getMovementSurfaceClass(isMoving)}`}
        >
            <div className="flex flex-wrap items-start justify-end gap-3 md:flex-nowrap">
                <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        onToggleSelect(batch.id);
                    }}
                    aria-pressed={isSelected}
                    aria-label={isSelected ? 'Αποεπιλογή' : 'Επιλογή'}
                    className="-m-1.5 shrink-0 touch-manipulation self-center p-1.5"
                    title={isSelected ? 'Αποεπιλογή' : 'Επιλογή'}
                >
                    <span className={`grid h-5 w-5 place-items-center rounded-md border transition-colors ${isSelected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white hover:border-laurel-600'}`}>
                        {isSelected && <Check size={13} strokeWidth={3} />}
                    </span>
                </button>

                <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                    {batch.product_image ? (
                        <ProductPhoto sku={batch.sku} src={batch.product_image} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                    ) : (
                        <ImageIcon size={18} className="text-slate-300" />
                    )}
                </div>

                <div className="min-w-48 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <SkuColorizedText
                            sku={batch.sku}
                            suffix={batch.variant_suffix || ''}
                            gender={batch.product_details?.gender}
                            className="text-base"
                            masterClassName={isSpecialBatch ? 'text-violet-900' : 'text-slate-900'}
                        />
                        <span className="text-sm font-semibold tabular-nums text-slate-900">×{formatNumber(batch.quantity)}</span>
                        {batch.size_info && <span className="text-xs font-medium text-slate-600">{batch.size_info}</span>}
                        {batch.workflow_kind === 'consignment' && <ConsignmentBadge compact code={batch.consignment_code} />}
                        {batch.workflow_kind === 'repair' && <RepairBadge compact code={batch.repair_code} />}
                    </div>
                    <div className="mt-0.5 flex min-w-0 items-baseline gap-2 text-xs">
                        <span className="min-w-0 truncate font-medium text-slate-700">
                            <CustomerNameLabel name={batch.customer_name || 'Άγνωστος πελάτης'} retail={batch.customer_is_retail} />
                        </span>
                        {batch.order_id && <span className="shrink-0 font-mono text-[11px] text-slate-500">#{formatOrderId(batch.order_id)}</span>}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                        <span className="flex items-center gap-1.5 font-medium text-slate-700">
                            <span className={`h-2 w-2 rounded-full ${isPendingPolishing ? 'bg-teal-500' : STAGE_DOTS[stageMeta?.color ?? 'slate'] ?? STAGE_DOTS.slate}`} aria-hidden />
                            {stageLabel}
                        </span>
                        {batch.on_hold ? (
                            <span className="flex items-center gap-1 font-semibold text-amber-800">
                                <PauseCircle size={13} aria-hidden /> Σε αναμονή{batch.on_hold_reason ? `: ${batch.on_hold_reason}` : ''}
                            </span>
                        ) : (
                            <span className={`flex items-center gap-1 tabular-nums ${TIMING_TEXT[timingStatus] ?? TIMING_TEXT.normal}`} title={getProductionTimingStatusLabel(timingStatus)}>
                                <Clock size={12} aria-hidden /> {age.label}
                            </span>
                        )}
                    </div>
                    {isSpecialBatch ? (
                        <SpecialCreationNote sku={batch.sku} note={batch.notes} compact className="mt-1" />
                    ) : batch.notes ? (
                        <p className="mt-1 flex items-center gap-1.5 text-xs text-slate-700" title={batch.notes}>
                            <StickyNote size={13} className="shrink-0 text-amber-600" aria-hidden />
                            <span className="truncate">{batch.notes}</span>
                        </p>
                    ) : null}
                </div>

                <DesktopFinderBatchStageSelector
                    batch={batch}
                    onMoveToStage={onMoveToStage}
                    onToggleHold={onToggleHold}
                    onEditNote={onEditNote}
                    isMoving={isMoving}
                />
            </div>
            {isMoving && (
                <div
                    className={`${MOVEMENT_OVERLAY_CLASS} pt-2`}
                    onClick={(e) => {
                        e.stopPropagation();
                    }}
                    aria-hidden="true"
                >
                    <div className={MOVEMENT_BADGE_CLASS}>
                        <Spinner size={13} />
                        <span>{MOVEMENT_FEEDBACK_LABEL}</span>
                    </div>
                    <div className={MOVEMENT_PROGRESS_BAR_CLASS} />
                </div>
            )}
        </div>
    );
}

function propsAreEqual(prev: Props, next: Props): boolean {
    const pb = prev.batch;
    const nb = next.batch;
    return (
        pb.id === nb.id &&
        prev.isSelected === next.isSelected &&
        prev.isMoving === next.isMoving &&
        prev.showTopBorder === next.showTopBorder &&
        pb.current_stage === nb.current_stage &&
        pb.pending_dispatch === nb.pending_dispatch &&
        pb.on_hold === nb.on_hold &&
        pb.quantity === nb.quantity &&
        pb.sku === nb.sku &&
        pb.variant_suffix === nb.variant_suffix &&
        pb.customer_name === nb.customer_name &&
        pb.customer_is_retail === nb.customer_is_retail &&
        pb.notes === nb.notes &&
        pb.on_hold_reason === nb.on_hold_reason &&
        pb.size_info === nb.size_info &&
        pb.product_image === nb.product_image &&
        pb.timingLabel === nb.timingLabel &&
        pb.timingStatus === nb.timingStatus &&
        pb.stageEnteredAt === nb.stageEnteredAt &&
        prev.stageMeta?.id === next.stageMeta?.id
    );
}

export default memo(ProductionFinderResultRow, propsAreEqual);
