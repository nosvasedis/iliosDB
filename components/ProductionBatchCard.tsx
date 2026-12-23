import Spinner from './ui/Spinner';
import StoneCodeText from './StoneCodeText';
import { CustomerNameLabel } from './orders/OrderCustomerName';
import { formatNumber } from '../utils/numberFormat';
import React, { useState } from 'react';
import ReactDOM from 'react-dom';
import { ProductionBatch, ProductionStage } from '../types';
import { isSpecialCreationSku } from '../utils/specialCreationSku';
import { Archive, Check, Clock, History, ImageIcon, Package, PauseCircle, PlayCircle, Printer, RefreshCcw, StickyNote, Trash2, Truck, X, type LucideIcon } from 'lucide-react';
import { getVariantComponents } from '../utils/pricingEngine';
import { formatOrderId } from '../utils/orderUtils';
import { formatGreekDurationFromMs, getProductionTimingStatusLabel } from '../utils/productionTiming';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, StatusPill } from './ui/kit';
import StageMoveButton from './production/StageMoveButton';
import {
    getMovementSurfaceClass,
    MOVEMENT_BADGE_CLASS,
    MOVEMENT_FEEDBACK_LABEL,
    MOVEMENT_OVERLAY_CLASS,
    MOVEMENT_PROGRESS_BAR_CLASS,
} from './production/movementFeedback';
import SpecialCreationNote from './SpecialCreationNote';
import ConsignmentBadge from './consignments/ConsignmentBadge';
import RepairBadge from './repairs/RepairBadge';

// Finish/Plating Visuals
export const FINISH_STYLES: Record<string, { style: string, label: string }> = {
    'X': { style: 'bg-amber-100 text-amber-900 border-amber-200', label: 'Επίχρυσο' },
    'P': { style: 'bg-stone-200 text-stone-800 border-stone-300', label: 'Πατίνα' },
    'D': { style: 'bg-orange-100 text-orange-800 border-orange-200', label: 'Δίχρωμο' },
    'H': { style: 'bg-cyan-100 text-cyan-900 border-cyan-200', label: 'Πλατίνα' },
    '': { style: 'bg-slate-100 text-slate-700 border-slate-200', label: 'Λουστρέ' }
};

const TEXT_FINISH_COLORS: Record<string, string> = {
    'X': 'text-amber-500', 'P': 'text-slate-500', 'D': 'text-orange-500', 'H': 'text-cyan-400', '': 'text-slate-400'
};
const TEXT_STONE_COLORS: Record<string, string> = {
    'CI': 'text-yellow-600', 'MUL': 'text-fuchsia-600',
    'KR': 'text-rose-600', 'QN': 'text-slate-900', 'LA': 'text-blue-600', 'TY': 'text-teal-500',
    'TG': 'text-orange-700', 'IA': 'text-red-800', 'BSU': 'text-slate-800', 'GSU': 'text-emerald-800',
    'RSU': 'text-rose-800', 'MA': 'text-emerald-600', 'FI': 'text-slate-400', 'OP': 'text-indigo-500',
    'NF': 'text-green-700', 'CO': 'text-cyan-600', 'TPR': 'text-emerald-500', 'TKO': 'text-rose-600',
    'TMP': 'text-blue-600', 'PCO': 'text-teal-500', 'MCO': 'text-purple-500', 'PAX': 'text-green-600',
    'MAX': 'text-blue-700', 'KAX': 'text-red-700', 'AI': 'text-slate-500', 'AP': 'text-cyan-500',
    'AM': 'text-teal-700', 'AZM': 'text-teal-600', 'LR': 'text-indigo-700', 'SB': 'text-sky-400', 'MP': 'text-blue-400',
    'LE': 'text-slate-400', 'PR': 'text-green-500', 'KO': 'text-red-500', 'MV': 'text-purple-400',
    'RZ': 'text-pink-500', 'AK': 'text-cyan-300', 'XAL': 'text-stone-400', 'SD': 'text-blue-800',
    'AX': 'text-emerald-700'
};

/** One signal for lateness: the time in the stage, coloured. The label stays in the tooltip. */
const TIMING_TEXT: Record<string, string> = {
    normal: 'text-slate-500',
    attention: 'text-amber-700',
    delayed: 'text-red-700',
    critical: 'font-semibold text-red-700',
};

function CardAction({ icon: Icon, label, onClick, className = 'text-slate-500 hover:bg-slate-100 hover:text-slate-900', disabled }: { icon: LucideIcon; label: string; onClick: () => void; className?: string; disabled?: boolean }) {
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            disabled={disabled}
            onClick={(e) => { e.stopPropagation(); onClick(); }}
            className={`grid h-9 w-8 shrink-0 lg:h-7 lg:w-7 place-items-center rounded-lg transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${className}`}
        >
            <Icon size={16} aria-hidden />
        </button>
    );
}

function ImageZoom({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
    useEscapeToClose(onClose);
    return ReactDOM.createPortal(
        <div className="fixed inset-0 z-600 flex items-center justify-center bg-black/90" onClick={(e) => { e.stopPropagation(); onClose(); }}>
            <button
                type="button"
                aria-label="Κλείσιμο"
                onClick={(e) => { e.stopPropagation(); onClose(); }}
                className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
            >
                <X size={22} />
            </button>
            <img src={src} alt={alt} className="max-h-[95vh] max-w-[95vw] rounded-2xl object-contain" onClick={(e) => e.stopPropagation()} />
        </div>,
        document.body,
    );
}

interface BatchCardProps {
    batch: ProductionBatch & { customer_name?: string; stageEnteredAt?: string; timingStatus?: 'normal' | 'attention' | 'delayed' | 'critical'; timingLabel?: string; timingReason?: string; reminderKey?: string };
    onDragStart?: (e: React.DragEvent<HTMLDivElement>, batchId: string) => void;
    onPrint?: (batch: ProductionBatch) => void;
    onNextStage?: (batch: ProductionBatch) => void;
    onMoveToStage?: (batch: ProductionBatch, targetStage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onEditNote: (batch: ProductionBatch) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onDelete: (batch: ProductionBatch) => void;
    onArchive?: (batch: ProductionBatch) => void;
    onClick: (batch: ProductionBatch) => void;
    onViewHistory?: (batch: ProductionBatch) => void;
    // Optional: Hide action footer if used in restrictive views
    hideActions?: boolean;
    // Multi-select support
    isSelected?: boolean;
    onToggleSelect?: (e: React.MouseEvent) => void;
    // Dispatch to technician (pending_dispatch batches only)
    onDispatch?: () => void;
    // Recall from technician back to pending dispatch
    onRecallDispatch?: () => void;
    // Mid-move indicator — when true the card shows a syncing overlay and
    // all move/dispatch actions are disabled until the server confirms.
    isMoving?: boolean;
}

export const ProductionBatchCard: React.FC<BatchCardProps> = ({
    batch,
    onDragStart,
    onPrint,
    onNextStage,
    onMoveToStage,
    onEditNote,
    onToggleHold,
    onDelete,
    onArchive,
    onClick,
    onViewHistory,
    hideActions = false,
    isSelected = false,
    onToggleSelect,
    onDispatch,
    onRecallDispatch,
    isMoving = false,
}) => {
    const isRefurbish = batch.type === 'Φρεσκάρισμα';
    const isAwaiting = batch.current_stage === ProductionStage.AwaitingDelivery;
    const isReady = batch.current_stage === ProductionStage.Ready;
    const isSpecialCreation = isSpecialCreationSku(batch.sku);
    const [isImageZoomed, setIsImageZoomed] = useState(false);

    // Calculate finish for styling
    const { finish, stone } = getVariantComponents(batch.variant_suffix || '', batch.product_details?.gender);
    const finishConfig = FINISH_STYLES[finish.code] || FINISH_STYLES[''];

    const fallbackTimingLabel = formatGreekDurationFromMs(Date.now() - new Date(batch.stageEnteredAt || batch.created_at).getTime());
    const timingStatus = batch.workflow_kind === 'repair' ? 'normal' : (batch.timingStatus || 'normal');
    const timingLabel = batch.timingLabel || fallbackTimingLabel;
    const canMove = !hideActions && !isReady && !batch.on_hold && !!(onMoveToStage || onNextStage);
    const isRepair = batch.workflow_kind === 'repair';
    const hasBadges = isRefurbish || isRepair || batch.workflow_kind === 'consignment';

    return (
        <div
            draggable={!!onDragStart && !isMoving}
            onDragStart={onDragStart ? (e) => onDragStart(e, batch.id) : undefined}
            onClick={() => onClick(batch)}
            aria-busy={isMoving || undefined}
            className={`group/card relative flex cursor-pointer touch-manipulation flex-col rounded-xl border p-2 transition-colors ${
                isSelected
                    ? 'border-laurel-500 bg-laurel-50 ring-1 ring-laurel-500'
                    : batch.on_hold
                      ? 'border-amber-300 bg-amber-50/50 hover:border-amber-400'
                      : isSpecialCreation
                        ? 'border-violet-300 bg-white hover:border-violet-400'
                        : 'border-slate-200 bg-white hover:border-slate-400'
            } ${getMovementSurfaceClass(isMoving)}`}
        >
            {/* Syncing overlay shown while a move is in flight. Keeps the card
                visually "in transit" and blocks accidental double-clicks. */}
            {isMoving && (
                <div
                    className={`${MOVEMENT_OVERLAY_CLASS} pt-3`}
                    onClick={(e) => { e.stopPropagation(); }}
                    aria-hidden="true"
                >
                    <div className={MOVEMENT_BADGE_CLASS}>
                        <Spinner size={13} />
                        <span>{MOVEMENT_FEEDBACK_LABEL}</span>
                    </div>
                    <div className={MOVEMENT_PROGRESS_BAR_CLASS} />
                </div>
            )}

            <div className="flex gap-3">
                <div className="relative h-13 w-13 shrink-0">
                    <button
                        type="button"
                        aria-label={batch.product_image ? `Μεγέθυνση φωτογραφίας ${batch.sku}` : `Χωρίς φωτογραφία ${batch.sku}`}
                        className="h-full w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50"
                        onClick={(e) => {
                            e.stopPropagation();
                            if (batch.product_image) {
                                setIsImageZoomed(true);
                            }
                        }}
                    >
                        {batch.product_image ? (
                            <img
                                src={batch.product_image}
                                className="h-full w-full object-cover"
                                alt=""
                                loading="lazy"
                                decoding="async"
                            />
                        ) : (
                            <span className="grid h-full w-full place-items-center">
                                <ImageIcon size={20} className="text-slate-300" />
                            </span>
                        )}
                    </button>
                    {onToggleSelect && (
                        // The padding makes the 20px box easier to hit; it sits over the corner of the photo.
                        <button
                            type="button"
                            onClick={onToggleSelect}
                            aria-pressed={isSelected}
                            aria-label={isSelected ? 'Αποεπιλογή παρτίδας' : 'Επιλογή παρτίδας'}
                            title={isSelected ? 'Αποεπιλογή' : 'Επιλογή παρτίδας'}
                            className="group/select absolute -left-1.5 -top-1.5 p-1"
                        >
                            <span className={`grid h-5 w-5 place-items-center rounded-md border transition-colors ${
                                isSelected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-400 bg-white group-hover/select:border-laurel-600'
                            }`}>
                                {isSelected && <Check size={13} strokeWidth={3} />}
                            </span>
                        </button>
                    )}
                </div>

                <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                        {/* Base SKU + metal suffix (colour) + stone suffix (colour) */}
                        <p className="min-w-0 wrap-break-word text-sm font-semibold leading-5 text-slate-900">
                            {batch.sku}
                            <span className={TEXT_FINISH_COLORS[finish.code] ?? 'text-slate-400'}>{finish.code}</span>
                            <span className={TEXT_STONE_COLORS[stone.code] ?? 'text-emerald-500'}><StoneCodeText code={stone.code} /></span>
                            <span className="ml-1.5 whitespace-nowrap tabular-nums" title="Τεμάχια">×{formatNumber(batch.quantity)}</span>
                        </p>
                        {batch.on_hold ? (
                            <span className="flex shrink-0 items-center gap-1 text-xs font-semibold leading-5 text-amber-800">
                                <PauseCircle size={13} aria-hidden /> Σε αναμονή
                            </span>
                        ) : (
                            <span
                                className={`flex shrink-0 items-center gap-1 text-xs tabular-nums leading-5 ${TIMING_TEXT[timingStatus] ?? TIMING_TEXT.normal}`}
                                title={`Χρόνος στο στάδιο: ${timingLabel} · ${getProductionTimingStatusLabel(timingStatus)}${batch.timingReason ? ` · ${batch.timingReason}` : ''}`}
                            >
                                <Clock size={12} aria-hidden /> {timingLabel}
                                {timingStatus !== 'normal' && <span className="sr-only">, {getProductionTimingStatusLabel(timingStatus)}</span>}
                            </span>
                        )}
                    </div>
                    <p className="truncate text-xs text-slate-500">
                        {finishConfig.label}
                        {batch.size_info && <span className="font-medium text-slate-700"> · {batch.size_info}</span>}
                    </p>
                    <div className="flex min-w-0 items-baseline gap-2 text-xs">
                        {batch.customer_name && (
                            <span className="min-w-0 truncate font-medium text-slate-700" title={batch.customer_name}>
                                <CustomerNameLabel name={batch.customer_name} retail={batch.customer_is_retail} />
                            </span>
                        )}
                        {batch.order_id && (
                            <span className="ml-auto shrink-0 font-mono text-[11px] text-slate-500">#{formatOrderId(batch.order_id)}</span>
                        )}
                    </div>
                </div>
            </div>

            {hasBadges && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {isRefurbish && <StatusPill tone="info" icon={RefreshCcw}>Φρεσκάρισμα</StatusPill>}
                    {batch.workflow_kind === 'consignment' && <ConsignmentBadge compact code={batch.consignment_code} />}
                    {isRepair && <RepairBadge compact code={batch.repair_code} />}
                </div>
            )}

            <SpecialCreationNote sku={batch.sku} note={batch.notes} compact className="mt-1.5" />

            {batch.on_hold && batch.on_hold_reason && (
                <p className="mt-1.5 wrap-break-word text-xs leading-snug text-amber-900">
                    <span className="font-semibold">Λόγος:</span> {batch.on_hold_reason}
                </p>
            )}

            {batch.notes && !batch.on_hold && !isSpecialCreation && (
                <p className="pointer-events-none mt-2 flex items-start gap-1.5 text-xs leading-snug text-slate-700">
                    <StickyNote size={13} className="mt-px shrink-0 text-amber-600" aria-hidden />
                    <span className="line-clamp-3 min-w-0 wrap-break-word">{batch.notes}</span>
                </p>
            )}

            <div className="mt-auto flex flex-wrap items-center gap-1 pt-1">
                {canMove && (onMoveToStage ? (
                    <StageMoveButton batch={batch} onMoveToStage={onMoveToStage} isMoving={isMoving} label={isAwaiting ? 'Παραλαβή' : 'Μετακίνηση'} className="lg:h-7" />
                ) : (
                    <Button size="sm" className="lg:h-7" disabled={isMoving} onClick={(e) => { e.stopPropagation(); if (!isMoving) onNextStage?.(batch); }}>
                        {isMoving ? MOVEMENT_FEEDBACK_LABEL : (isAwaiting ? 'Παραλαβή' : 'Μετακίνηση')}
                    </Button>
                ))}
                {batch.on_hold && (
                    <Button size="sm" className="lg:h-7" icon={PlayCircle} title="Συνέχιση παραγωγής" onClick={(e) => { e.stopPropagation(); onToggleHold(batch); }}>
                        Συνέχιση
                    </Button>
                )}
                {canMove && onDispatch && (
                    <CardAction icon={Truck} label="Αποστολή στον Τεχνίτη" disabled={isMoving} onClick={onDispatch} className="text-teal-700 hover:bg-teal-50" />
                )}
                {canMove && onRecallDispatch && (
                    <CardAction icon={Package} label="Επιστροφή σε Αναμονή Αποστολής" disabled={isMoving} onClick={onRecallDispatch} className="text-blue-700 hover:bg-blue-50" />
                )}
                {/* Οι σπάνιες ενέργειες φαίνονται στο πέρασμα του δείκτη ή στην εστίαση· σε οθόνη αφής φαίνονται πάντα. */}
                <div className="ml-auto flex items-center transition-opacity [@media(hover:hover)]:opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100">
                    {!batch.on_hold && <CardAction icon={PauseCircle} label="Θέση σε αναμονή" onClick={() => onToggleHold(batch)} />}
                    <CardAction
                        icon={StickyNote}
                        label={batch.notes ? `Σημείωση: ${batch.notes}` : 'Προσθήκη σημείωσης'}
                        onClick={() => onEditNote(batch)}
                        className={batch.notes ? 'text-amber-700 hover:bg-amber-50' : undefined}
                    />
                    {onViewHistory && <CardAction icon={History} label="Ιστορικό παρτίδας" onClick={() => onViewHistory(batch)} />}
                    {onPrint && <CardAction icon={Printer} label="Εκτύπωση εντολής" onClick={() => onPrint(batch)} />}
                    {onArchive && <CardAction icon={Archive} label="Αρχειοθέτηση επισκευής" onClick={() => onArchive(batch)} />}
                    <CardAction
                        icon={Trash2}
                        label={isRepair || batch.repair_item_id ? 'Διαγραφή επισκευής' : 'Διαγραφή παρτίδας'}
                        onClick={() => onDelete(batch)}
                        className="text-slate-500 hover:bg-red-50 hover:text-red-700"
                    />
                </div>
            </div>

            {isImageZoomed && batch.product_image && (
                <ImageZoom src={batch.product_image} alt={batch.sku} onClose={() => setIsImageZoomed(false)} />
            )}
        </div>
    );
};

function batchCardPropsAreEqual(prev: BatchCardProps, next: BatchCardProps): boolean {
    const a = prev.batch;
    const b = next.batch;
    return (
        a.id === b.id &&
        a.order_id === b.order_id &&
        a.sku === b.sku &&
        a.variant_suffix === b.variant_suffix &&
        a.quantity === b.quantity &&
        a.current_stage === b.current_stage &&
        a.priority === b.priority &&
        a.type === b.type &&
        a.updated_at === b.updated_at &&
        a.notes === b.notes &&
        a.requires_setting === b.requires_setting &&
        a.requires_assembly === b.requires_assembly &&
        a.size_info === b.size_info &&
        a.cord_color === b.cord_color &&
        a.enamel_color === b.enamel_color &&
        a.customer_name === b.customer_name &&
        a.customer_is_retail === b.customer_is_retail &&
        a.product_image === b.product_image &&
        a.product_details?.gender === b.product_details?.gender &&
        a.product_details?.production_type === b.product_details?.production_type &&
        a.on_hold === b.on_hold &&
        a.on_hold_reason === b.on_hold_reason &&
        a.pending_dispatch === b.pending_dispatch &&
        a.timingLabel === b.timingLabel &&
        a.timingStatus === b.timingStatus &&
        a.timingReason === b.timingReason &&
        a.stageEnteredAt === b.stageEnteredAt &&
        prev.hideActions === next.hideActions &&
        prev.isSelected === next.isSelected &&
        prev.isMoving === next.isMoving &&
        !!prev.onDispatch === !!next.onDispatch &&
        !!prev.onRecallDispatch === !!next.onRecallDispatch &&
        !!prev.onArchive === !!next.onArchive
    );
}

export const MemoizedProductionBatchCard = React.memo(ProductionBatchCard, batchCardPropsAreEqual);
