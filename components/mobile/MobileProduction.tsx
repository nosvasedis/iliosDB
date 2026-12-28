import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import OrderCustomerName, { CustomerNameLabel } from '../orders/OrderCustomerName';
import { formatCount, formatNumber } from '../../utils/numberFormat';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { ProductionBatch, ProductionStage, Product, Material, MaterialType, Order, ProductVariant, AssemblyPrintData, StageBatchPrintData } from '../../types';
import { ArrowLeft, BookOpen, CheckCircle, ChevronRight, Clock, Factory, FileText, Gem, Hammer, ImageIcon, Layers, Minus, MoveRight, Package, PauseCircle, PlayCircle, Plus, Printer, Save, Search, StickyNote, Tag, Truck, type LucideIcon } from 'lucide-react';
import { useStageAssignmentPrompt } from '../finance/StageAssignmentPrompt';
import MobileScreenHeader, { MOBILE_HEADER_SURFACE } from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import { WindowAction } from '../orders/OrderWindow';
import EmptyState from '../ui/EmptyState';
import { Button, Field, IconButton, INPUT, SearchField, SegmentedControl } from '../ui/kit';
import { useUI } from '../UIProvider';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import MobileBatchBuildModal from './MobileBatchBuildModal';
import BatchHistoryModal from '../BatchHistoryModal';
import { formatOrderId } from '../../utils/orderUtils';
import { getVariantComponents } from '../../utils/pricingEngine';
import { requiresAssemblyStage, requiresSettingStage } from '../../constants';
import { getSpecialCreationProductStub, isSpecialCreationSku } from '../../utils/specialCreationSku';
import { getOrderCustomerName, isRetailCustomerOrder } from '../../utils/orderCustomer';
import FinderBatchStageSelector from '../production/FinderBatchStageSelector';
import MobileBatchStageMoveSheet, { STAGE_DOTS } from './MobileBatchStageMoveSheet';
import {
    getMovementSurfaceClass,
    MOVEMENT_BADGE_CLASS,
    MOVEMENT_FEEDBACK_LABEL,
    MOVEMENT_OVERLAY_CLASS,
    MOVEMENT_PROGRESS_BAR_CLASS,
} from '../production/movementFeedback';
import { PRODUCTION_STAGES, getProductionStageLabel } from '../../utils/productionStages';
import {
    buildBatchStageHistoryLookup,
    formatGreekDurationFromMs,
    getProductionTimingInfo,
    getProductionTimingStatusLabel,
} from '../../utils/productionTiming';
import {
  AssemblyOrderCandidate,
  buildAssemblyOrderCandidates,
  buildLabelPrintQueue,
  buildMobileProductionFoundBatches,
  buildMobileSettingStoneBreakdown,
  buildMobileSettingStoneOrderGroups,
  buildMobileSettingStoneOrderList,
  getMobileProductionNextStage,
  groupMobilePrintSelectorBatches,
  LabelPrintSortMode,
} from '../../features/production/workflowSelectors';
import { useMaterials } from '../../hooks/api/useMaterials';
import { useMolds } from '../../hooks/api/useMolds';
import IliosLoader from '../ui/IliosLoader';
import { useOrdersWithItems } from '../../hooks/api/useOrders';
import { useBatchStageHistoryEntries, useProductionBatches, useProductionTimingContext } from '../../hooks/api/useProductionBatches';
import { productionKeys, productionRepository } from '../../features/production';
import { findMatchingOrderItemForBatch } from '../../features/production/boardViewModel';
import { invalidateProductionBatches } from '../../lib/queryInvalidation';

interface Props {
    allProducts: Product[];
    onPrintAggregated: (batches: ProductionBatch[]) => void;
    onPrintPreparation: (batches: ProductionBatch[]) => void;
    onPrintTechnician: (batches: ProductionBatch[]) => void;
    onPrintAssembly?: (data: AssemblyPrintData) => void;
    onPrintStageBatches?: (data: StageBatchPrintData) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, size?: string, format?: 'standard' | 'simple' | 'retail' }[]) => void;
}

const STAGES = PRODUCTION_STAGES.map((stage) => ({
    id: stage.id,
    label: getProductionStageLabel(stage.id),
    color: stage.colorKey
}));

/** One signal for lateness: the time in the stage, coloured, as on the desktop board. */
const TIMING_TEXT: Record<string, string> = {
    normal: 'text-slate-500',
    attention: 'text-amber-700',
    delayed: 'text-red-700',
    critical: 'font-semibold text-red-700',
};

type PrintSelectorType = 'technician' | 'preparation' | 'aggregated' | 'labels' | 'stagePdf';

type MobileBatch = ProductionBatch & { isDelayed?: boolean, customer_name?: string, product_image?: string | null, stageEnteredAt?: string, timingStatus?: 'normal' | 'attention' | 'delayed' | 'critical', timingLabel?: string, reminderKey?: string };

/** What the batch is, for whom and since when. Tap: the whole batch. */
function BatchSummary({ batch, customerName, stage, onClick }: {
    batch: MobileBatch;
    customerName?: string;
    /** Search results come from every stage. */
    stage?: { label: string; dot: string };
    onClick: () => void;
}) {
    const timingStatus = batch.timingStatus || 'normal';
    const timingLabel = batch.timingLabel || formatGreekDurationFromMs(Date.now() - new Date(batch.stageEnteredAt || batch.created_at).getTime());
    return (
        <button type="button" onClick={onClick} className="flex w-full items-start gap-3 text-left">
            <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
                {batch.product_image
                    ? <img src={batch.product_image} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
                    : <ImageIcon size={20} className="text-slate-400" aria-hidden />}
            </span>
            <span className="min-w-0 flex-1">
                <span className="flex items-start justify-between gap-2">
                    <span className="min-w-0 text-base leading-tight wrap-break-word">
                        <SkuColorizedText sku={batch.sku} suffix={batch.variant_suffix || ''} gender={batch.product_details?.gender} mono masterClassName={isSpecialCreationSku(batch.sku) ? 'text-violet-900' : 'text-slate-900'} />
                    </span>
                    <span className="shrink-0 text-lg font-semibold leading-tight tabular-nums text-slate-900">×{formatNumber(batch.quantity)}</span>
                </span>
                <span className="mt-0.5 block truncate text-sm text-slate-700">
                    {batch.size_info && <span className="font-medium">{batch.size_info} · </span>}
                    {(customerName || batch.customer_name) && <CustomerNameLabel name={customerName || batch.customer_name || ''} retail={batch.customer_is_retail} />}
                </span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs">
                    {stage && (
                        <span className="flex items-center gap-1.5 font-medium text-slate-700"><span className={`h-2 w-2 rounded-full ${stage.dot}`} aria-hidden />{stage.label}</span>
                    )}
                    {batch.on_hold ? (
                        <span className="flex items-center gap-1 font-semibold text-amber-800"><PauseCircle size={13} aria-hidden /> Σε αναμονή</span>
                    ) : (
                        <span className={`flex items-center gap-1 tabular-nums ${TIMING_TEXT[timingStatus]}`}>
                            <Clock size={13} aria-hidden /> {timingLabel}{timingStatus !== 'normal' && ` · ${getProductionTimingStatusLabel(timingStatus)}`}
                        </span>
                    )}
                    {batch.order_id && <span className="font-mono text-slate-500">#{formatOrderId(batch.order_id)}</span>}
                </span>
            </span>
        </button>
    );
}

/** Shown over a row while its move is in flight. */
function MovingOverlay() {
    return (
        <div className={`${MOVEMENT_OVERLAY_CLASS} pt-3`} onClick={(e) => { e.stopPropagation(); }} aria-hidden="true">
            <div className={MOVEMENT_BADGE_CLASS}>
                <Spinner size={13} />
                <span>{MOVEMENT_FEEDBACK_LABEL}</span>
            </div>
            <div className={MOVEMENT_PROGRESS_BAR_CLASS} />
        </div>
    );
}

const MobileBatchCard: React.FC<{ 
    batch: MobileBatch,
    onNext: (b: ProductionBatch) => void, 
    onMoveToStage?: (b: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void,
    onToggleHold: (b: ProductionBatch) => void, 
    onClick: (b: ProductionBatch) => void,
    isMoving?: boolean,
}> = ({ batch, onNext, onMoveToStage, onToggleHold, onClick, isMoving = false }) => {
    const isSpecialCreation = isSpecialCreationSku(batch.sku);
    const isReady = batch.current_stage === ProductionStage.Ready;
    const [stageSheetOpen, setStageSheetOpen] = useState(false);
    const lastStageSheetCloseAt = useRef(0);
    const closeStageSheet = useCallback(() => {
        lastStageSheetCloseAt.current = typeof performance !== 'undefined' ? performance.now() : Date.now();
        setStageSheetOpen(false);
    }, []);
    const openStageSheet = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (now - lastStageSheetCloseAt.current < 450) return;
        setStageSheetOpen(true);
    }, []);

    const isAwaiting = batch.current_stage === ProductionStage.AwaitingDelivery;

    return (
        <>
        <div aria-busy={isMoving || undefined} className={`relative px-4 pb-1.5 pt-3 ${batch.on_hold ? 'bg-amber-50' : 'bg-white'} ${getMovementSurfaceClass(isMoving)}`}>
            {isMoving && <MovingOverlay />}
            <BatchSummary batch={batch} onClick={() => onClick(batch)} />
            <SpecialCreationNote sku={batch.sku} note={batch.notes} compact className="mt-2 text-xs!" />

            {batch.on_hold && batch.on_hold_reason && (
                <p className="mt-2 text-sm leading-snug text-amber-900 wrap-break-word"><span className="font-semibold">Λόγος:</span> {batch.on_hold_reason}</p>
            )}

            {batch.notes && !batch.on_hold && !isSpecialCreation && (
                <p className="mt-2 flex items-start gap-1.5 text-sm leading-snug text-slate-700">
                    <StickyNote size={15} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
                    <span className="min-w-0 wrap-break-word">{batch.notes}</span>
                </p>
            )}

            <div className="mt-1.5 flex items-center gap-1">
                {!isReady && !batch.on_hold && (
                    <Button
                        icon={MoveRight}
                        disabled={isMoving}
                        onClick={(e) => {
                            if (isMoving) return;
                            if (onMoveToStage) {
                                openStageSheet(e);
                            } else {
                                onNext(batch);
                            }
                        }}
                        className="h-11"
                    >
                        {isMoving ? MOVEMENT_FEEDBACK_LABEL : isAwaiting ? 'Παραλαβή' : 'Μετακίνηση'}
                    </Button>
                )}
                {batch.on_hold ? (
                    <Button icon={PlayCircle} onClick={() => onToggleHold(batch)} disabled={isMoving} className="h-11">Συνέχιση</Button>
                ) : (
                    <Button variant="quiet" icon={PauseCircle} onClick={() => onToggleHold(batch)} disabled={isMoving} className="h-11 px-3!">Αναμονή</Button>
                )}
                {batch.current_stage === ProductionStage.Polishing && !batch.on_hold && onMoveToStage && (
                    batch.pending_dispatch ? (
                        <IconButton
                            icon={Truck}
                            label="Αποστολή στον Τεχνίτη"
                            size="lg"
                            bordered
                            disabled={isMoving}
                            onClick={() => onMoveToStage(batch, ProductionStage.Polishing, { pendingDispatch: false })}
                            className="ml-auto"
                        />
                    ) : (
                        <IconButton
                            icon={Package}
                            label="Επιστροφή σε Αναμονή Αποστολής"
                            size="lg"
                            bordered
                            disabled={isMoving}
                            onClick={() => onMoveToStage(batch, ProductionStage.Polishing, { pendingDispatch: true })}
                            className="ml-auto"
                        />
                    )
                )}
            </div>
        </div>
        {!isReady && !batch.on_hold && onMoveToStage ? (
            <MobileBatchStageMoveSheet
                isOpen={stageSheetOpen}
                onClose={closeStageSheet}
                batch={batch}
                onMove={(targetStage, options) => onMoveToStage(batch, targetStage, options)}
            />
        ) : null}
        </>
    );
};

const PHONE_INPUT = `h-11 text-base! ${INPUT}`;

/** Search and "select all" row of the print sheets. */
function SelectorToolbar({ label, placeholder, search, onSearch, allSelected, onToggleAll, disabled, children }: {
    label: string;
    placeholder: string;
    search: string;
    onSearch: (value: string) => void;
    allSelected: boolean;
    onToggleAll: () => void;
    disabled: boolean;
    children?: React.ReactNode;
}) {
    return (
        <div className="shrink-0 space-y-2 border-b border-slate-200 px-5 py-3">
            <div className="flex gap-2">
                <SearchField label={label} placeholder={placeholder} value={search} onChange={onSearch} className="h-11! min-w-0 flex-1 [&>input]:text-base!" />
                <Button onClick={onToggleAll} disabled={disabled} className="h-11 shrink-0 px-3!">{allSelected ? 'Καμία' : 'Όλες'}</Button>
            </div>
            {children}
        </div>
    );
}

function CheckRow({ checked, mixed = false, onChange, className = '', children }: { checked: boolean; mixed?: boolean; onChange: () => void; className?: string; children: React.ReactNode }) {
    return (
        <label className={`flex min-h-12 cursor-pointer items-center gap-3 px-5 py-2 ${className}`}>
            <input
                type="checkbox"
                checked={checked}
                ref={(element) => { if (element) element.indeterminate = mixed; }}
                onChange={onChange}
                className="h-5 w-5 shrink-0 accent-ink"
            />
            <span className="min-w-0 flex-1">{children}</span>
        </label>
    );
}

const PrintSelectorModal = ({ isOpen, onClose, onConfirm, batches, title, subtitle, labelSortMode, onLabelSortModeChange }: {
    isOpen: boolean,
    onClose: () => void,
    onConfirm: (selected: ProductionBatch[]) => void,
    batches: (ProductionBatch & { customer_name?: string })[],
    title: string,
    subtitle?: string,
    labelSortMode?: LabelPrintSortMode,
    onLabelSortModeChange?: (mode: LabelPrintSortMode) => void
}) => {
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(batches.map(b => b.id)));
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        if (!isOpen) return;
        setSearchTerm('');
        setSelectedIds(new Set(batches.map(b => b.id)));
    }, [isOpen, batches]);

    const groupedBatches = useMemo(() => groupMobilePrintSelectorBatches(batches, searchTerm), [batches, searchTerm]);

    const visibleBatchIds = useMemo(
        () => groupedBatches.flatMap(([, group]) => group.items.map((b) => b.id)),
        [groupedBatches]
    );

    const allVisibleSelected =
        visibleBatchIds.length > 0 && visibleBatchIds.every((id) => selectedIds.has(id));

    const toggleBatch = (id: string) => {
        const next = new Set(selectedIds);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        setSelectedIds(next);
    };

    const toggleGroup = (batchIds: string[]) => {
        const allSelected = batchIds.every(id => selectedIds.has(id));
        const next = new Set(selectedIds);
        if (allSelected) {
            batchIds.forEach(id => next.delete(id));
        } else {
            batchIds.forEach(id => next.add(id));
        }
        setSelectedIds(next);
    };

    const toggleAllVisibleInView = () => {
        if (visibleBatchIds.length === 0) return;
        if (allVisibleSelected) {
            const next = new Set(selectedIds);
            visibleBatchIds.forEach((id) => next.delete(id));
            setSelectedIds(next);
        } else {
            const next = new Set(selectedIds);
            visibleBatchIds.forEach((id) => next.add(id));
            setSelectedIds(next);
        }
    };

    const handleConfirm = () => {
        const selected = batches.filter(b => selectedIds.has(b.id));
        onConfirm(selected);
        onClose();
    };

    if (!isOpen) return null;

    return (
        <MobileSheet
            layer="z-210"
            title={title}
            description={subtitle}
            onClose={onClose}
            tall
            bodyClassName=""
            toolbar={(
                <SelectorToolbar
                    label="Αναζήτηση παρτίδων"
                    placeholder="Πελάτης, SKU, εντολή..."
                    search={searchTerm}
                    onSearch={setSearchTerm}
                    allSelected={allVisibleSelected}
                    onToggleAll={toggleAllVisibleInView}
                    disabled={visibleBatchIds.length === 0}
                >
                    {labelSortMode && onLabelSortModeChange && (
                        <SegmentedControl<LabelPrintSortMode>
                            label="Σειρά ετικετών"
                            value={labelSortMode}
                            onChange={onLabelSortModeChange}
                            options={[{ value: 'as_sent', label: 'Όπως στάλθηκαν' }, { value: 'customer', label: 'Ανά πελάτη' }]}
                            className="w-full [&>button]:h-10 [&>button]:flex-1"
                        />
                    )}
                </SelectorToolbar>
            )}
            footer={(
                <Button variant="primary" size="lg" icon={Printer} onClick={handleConfirm} disabled={selectedIds.size === 0} className="w-full">
                    Εκτύπωση ({formatNumber(selectedIds.size)})
                </Button>
            )}
        >
            {groupedBatches.map(([key, group]) => {
                const allSelected = group.items.every(b => selectedIds.has(b.id));
                const someSelected = group.items.some(b => selectedIds.has(b.id));
                return (
                    <section key={key} className="border-b border-slate-200">
                        <CheckRow checked={allSelected} mixed={someSelected && !allSelected} onChange={() => toggleGroup(group.items.map(b => b.id))} className="bg-slate-50">
                            <span className="block text-sm font-semibold text-slate-900 wrap-break-word">{group.name}</span>
                            <span className="block text-xs text-slate-500">{formatCount(group.items.length, 'είδος', 'είδη')}</span>
                        </CheckRow>
                        <div className="divide-y divide-slate-100">
                            {group.items.map(item => (
                                <CheckRow key={item.id} checked={selectedIds.has(item.id)} onChange={() => toggleBatch(item.id)}>
                                    <span className="flex items-baseline justify-between gap-3">
                                        <span className="min-w-0 wrap-break-word">
                                            <span className="font-mono text-sm font-semibold text-slate-900">{item.sku}{item.variant_suffix}</span>
                                            {item.size_info ? <span className="text-xs text-slate-500"> · {item.size_info}</span> : null}
                                        </span>
                                        <span className="shrink-0 text-sm tabular-nums text-slate-700">{formatNumber(item.quantity)} τμχ</span>
                                    </span>
                                </CheckRow>
                            ))}
                        </div>
                    </section>
                );
            })}
            {groupedBatches.length === 0 && <EmptyState icon={Search} variant="plain" title="Δεν βρέθηκαν παρτίδες." />}
        </MobileSheet>
    );
};

const AssemblyOrderSelectorSheet = ({
    isOpen,
    onClose,
    candidates,
    onConfirm
}: {
    isOpen: boolean;
    onClose: () => void;
    candidates: AssemblyOrderCandidate[];
    onConfirm: (selectedOrderIds: string[]) => void;
}) => {
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set(candidates.map((candidate) => candidate.order.id)));

    useEffect(() => {
        if (!isOpen) return;
        setSearchTerm('');
        setSelectedOrderIds(new Set(candidates.map((candidate) => candidate.order.id)));
    }, [isOpen, candidates]);

    const filteredCandidates = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        if (!term) return candidates;
        return candidates.filter((candidate) =>
            (getOrderCustomerName(candidate.order) + ' ' + candidate.order.customer_name).toLowerCase().includes(term) ||
            candidate.order.id.toLowerCase().includes(term)
        );
    }, [candidates, searchTerm]);

    const visibleOrderIds = useMemo(
        () => filteredCandidates.map((c) => c.order.id),
        [filteredCandidates]
    );

    const allVisibleOrdersSelected =
        visibleOrderIds.length > 0 && visibleOrderIds.every((id) => selectedOrderIds.has(id));

    const toggleAllVisibleOrders = () => {
        if (visibleOrderIds.length === 0) return;
        if (allVisibleOrdersSelected) {
            setSelectedOrderIds((prev) => {
                const next = new Set(prev);
                visibleOrderIds.forEach((id) => next.delete(id));
                return next;
            });
        } else {
            setSelectedOrderIds((prev) => {
                const next = new Set(prev);
                visibleOrderIds.forEach((id) => next.add(id));
                return next;
            });
        }
    };

    if (!isOpen) return null;

    return (
        <MobileSheet
            layer="z-210"
            title="Εκτύπωση συναρμολόγησης"
            description="Εντολές με εκκρεμή είδη για συναρμολόγηση."
            onClose={onClose}
            tall
            bodyClassName="divide-y divide-slate-100"
            toolbar={(
                <SelectorToolbar
                    label="Αναζήτηση εντολών"
                    placeholder="Πελάτης ή εντολή..."
                    search={searchTerm}
                    onSearch={setSearchTerm}
                    allSelected={allVisibleOrdersSelected}
                    onToggleAll={toggleAllVisibleOrders}
                    disabled={visibleOrderIds.length === 0}
                />
            )}
            footer={(
                <Button
                    variant="primary"
                    size="lg"
                    icon={Printer}
                    onClick={() => {
                        onConfirm(Array.from(selectedOrderIds));
                        onClose();
                    }}
                    disabled={selectedOrderIds.size === 0}
                    className="w-full"
                >
                    Εκτύπωση ({formatNumber(selectedOrderIds.size)})
                </Button>
            )}
        >
            {filteredCandidates.map((candidate) => (
                <CheckRow
                    key={candidate.order.id}
                    checked={selectedOrderIds.has(candidate.order.id)}
                    onChange={() => {
                        setSelectedOrderIds((prev) => {
                            const next = new Set(prev);
                            if (next.has(candidate.order.id)) next.delete(candidate.order.id);
                            else next.add(candidate.order.id);
                            return next;
                        });
                    }}
                >
                    <span className="block text-base font-semibold text-slate-900"><OrderCustomerName order={candidate.order} /></span>
                    <span className="block text-xs tabular-nums text-slate-500">
                        <span className="font-mono">#{formatOrderId(candidate.order.id)}</span> · {formatCount(candidate.assemblySkuCount, 'κωδικός', 'κωδικοί')} · {formatNumber(candidate.totalAssemblyQty)} τμχ
                    </span>
                </CheckRow>
            ))}
            {filteredCandidates.length === 0 && <EmptyState icon={Search} variant="plain" title="Δεν βρέθηκαν επιλέξιμες εντολές." />}
        </MobileSheet>
    );
};

/** Ask before a typed text is lost by a tap outside, Escape or the close button. */
function useCloseGuard(dirty: boolean, onClose: () => void) {
    const { confirm } = useUI();
    return async () => {
        if (dirty && !await confirm({
            title: 'Έξοδος χωρίς αποθήκευση',
            message: 'Το κείμενο που γράψατε δεν έχει αποθηκευτεί. Θέλετε να κλείσετε το παράθυρο;',
            confirmText: 'Έξοδος',
        })) return;
        onClose();
    };
}

const MobileHoldModal = ({ batch, onClose, onConfirm }: { batch: ProductionBatch, onClose: () => void, onConfirm: (reason: string) => void }) => {
    const [reason, setReason] = useState('');
    useRestartDraft('Εργασία παραγωγής', { reason });
    const requestClose = useCloseGuard(reason.trim() !== '', onClose);

    return (
        <MobileSheet
            layer="z-210"
            icon={PauseCircle}
            title="Θέση σε αναμονή"
            description={<span className="font-mono">{batch.sku}{batch.variant_suffix}</span>}
            onClose={requestClose}
            footer={<Button variant="primary" size="lg" icon={PauseCircle} onClick={() => onConfirm(reason)} disabled={!reason.trim()} className="w-full">Σε αναμονή</Button>}
        >
            <Field label={`Γιατί σταματάει η παραγωγή του ${batch.sku};`}>
                <textarea
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    className={`h-32 resize-none text-base! ${INPUT}`}
                    placeholder="π.χ. Έλλειψη, Σπάσιμο..."
                    autoFocus
                />
            </Field>
        </MobileSheet>
    );
};

const EditBatchNoteModal = ({ batch, onClose, onSave, isProcessing }: { batch: ProductionBatch, onClose: () => void, onSave: (notes: string) => void, isProcessing: boolean }) => {
    const [note, setNote] = useState(batch.notes || '');
    useRestartDraft('Εργασία παραγωγής', { note }, { busy: isProcessing });
    const requestClose = useCloseGuard(note !== (batch.notes || ''), onClose);


    return (
        <MobileSheet
            layer="z-210"
            icon={StickyNote}
            title="Σημειώσεις παρτίδας"
            description={<span className="font-mono">{batch.sku}{batch.variant_suffix}</span>}
            onClose={requestClose}
            closeDisabled={isProcessing}
            footer={<Button variant="primary" size="lg" icon={Save} onClick={() => onSave(note)} disabled={isProcessing} className="w-full">{isProcessing ? 'Αποθήκευση…' : 'Αποθήκευση'}</Button>}
        >
            <Field label="Οδηγίες ή παρατηρήσεις">
                <textarea
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    className={`h-36 resize-none text-base! ${INPUT}`}
                    placeholder="Γράψτε εδώ..."
                    autoFocus
                />
            </Field>
        </MobileSheet>
    );
};

const SplitBatchModal = ({ state, onClose, onConfirm, isProcessing }: { state: { batch: ProductionBatch, targetStage: ProductionStage }, onClose: () => void, onConfirm: (qty: number, targetStage: ProductionStage) => void, isProcessing: boolean }) => {
    const { batch, targetStage } = state;
    const [quantity, setQuantity] = useState(batch.quantity);
    const [selectedTarget, setSelectedTarget] = useState<ProductionStage>(targetStage);
    useRestartDraft('Εργασία παραγωγής', { quantity, selectedTarget });


    const handleConfirmClick = () => {
        if (quantity > 0 && quantity <= batch.quantity) {
            onConfirm(quantity, selectedTarget);
        }
    };

    return (
        <MobileSheet
            layer="z-250"
            title="Μετακίνηση παρτίδας"
            description={<><span className="font-mono">{batch.sku}{batch.variant_suffix}</span> · από {getProductionStageLabel(batch.current_stage)}</>}
            onClose={onClose}
            closeDisabled={isProcessing}
            bodyClassName="space-y-5 p-5"
            footer={(
                <Button variant="primary" size="lg" icon={CheckCircle} onClick={handleConfirmClick} disabled={isProcessing} className="w-full">
                    {isProcessing ? 'Μετακίνηση…' : 'Επιβεβαίωση'}
                </Button>
            )}
        >
            <Field label="Στάδιο προορισμού">
                <select value={selectedTarget} onChange={(e) => setSelectedTarget(e.target.value as ProductionStage)} className={`font-semibold ${PHONE_INPUT}`}>
                    {STAGES.map(s => {
                        // Check if stage is disabled for this batch
                        const isStageDisabled =
                            (s.id === ProductionStage.Setting && !batch.requires_setting) ||
                            (s.id === ProductionStage.Assembly && !batch.requires_assembly);

                        return (
                            <option
                                key={s.id}
                                value={s.id}
                                disabled={s.id === batch.current_stage || isStageDisabled}
                            >
                                {s.label}{isStageDisabled ? ' (παραλείπεται)' : ''}
                            </option>
                        );
                    })}
                </select>
            </Field>
            <div>
                <label htmlFor="mobile-split-quantity" className="mb-1.5 block text-xs font-semibold text-slate-600">Ποσότητα για μετακίνηση</label>
                <div className="flex items-center gap-2">
                    <IconButton icon={Minus} label="Μείωση ποσότητας" size="lg" bordered onClick={() => setQuantity(Math.max(1, quantity - 1))} className="h-14! w-14!" />
                    {/* No autofocus: the whole batch is the usual case, and the keyboard would hide the stage. */}
                    <input
                        id="mobile-split-quantity"
                        type="number"
                        inputMode="numeric"
                        value={quantity}
                        onChange={(e) => {
                            const val = parseInt(e.target.value);
                            if (isNaN(val)) setQuantity(1);
                            else if (val > batch.quantity) setQuantity(batch.quantity);
                            else if (val < 1) setQuantity(1);
                            else setQuantity(val);
                        }}
                        onFocus={(e) => e.target.select()}
                        className={`h-14 min-w-0 flex-1 text-center text-2xl! font-semibold tabular-nums ${INPUT}`}
                    />
                    <IconButton icon={Plus} label="Αύξηση ποσότητας" size="lg" bordered onClick={() => setQuantity(Math.min(batch.quantity, quantity + 1))} className="h-14! w-14!" />
                </div>
                <p className="mt-1.5 text-xs tabular-nums text-slate-500">Διαθέσιμα σε αυτή την παρτίδα: {formatNumber(batch.quantity)}</p>
            </div>
        </MobileSheet>
    );
};

// ── SettingStoneModal ────────────────────────────────────────────────────────
const SettingStoneModal: React.FC<{
    batches: Array<ProductionBatch & { requires_setting?: boolean; requires_assembly?: boolean; product_details?: Product; product_image?: string | null; customer_name?: string; isDelayed?: boolean }>;
    orders: Order[];
    allProducts: Product[];
    allMaterials: Material[];
    onClose: () => void;
}> = ({ batches, orders, allProducts, allMaterials, onClose }) => {
    const settingBatches = batches.filter(b => b.current_stage === ProductionStage.Setting);

    const orderGroups = useMemo(() => buildMobileSettingStoneOrderGroups(settingBatches), [settingBatches]);

    const [selectedOrderKey, setSelectedOrderKey] = useState<string | null>(
        () => orderGroups.size === 1 ? Array.from(orderGroups.keys())[0] : null
    );

    const orderList = useMemo(() => buildMobileSettingStoneOrderList(orderGroups, orders), [orderGroups, orders]);

    const stones = useMemo(() => buildMobileSettingStoneBreakdown(orderGroups, selectedOrderKey, allProducts, allMaterials), [selectedOrderKey, orderGroups, allProducts, allMaterials]);

    const selectedBatches = selectedOrderKey ? (orderGroups.get(selectedOrderKey) || []) : [];
    const selectedOrderInfo = orderList.find(o => o.key === selectedOrderKey);

    return (
        <MobileSheet
            layer="z-200"
            icon={Gem}
            title="Πέτρες Καρφωτή"
            description={selectedOrderInfo
                ? selectedOrderInfo.customerName
                : `${formatCount(settingBatches.length, 'παρτίδα', 'παρτίδες')} σε εξέλιξη`}
            onClose={onClose}
            tall
            bodyClassName=""
            toolbar={selectedOrderKey ? (
                <div className="shrink-0 border-b border-slate-200 px-3">
                    <Button variant="quiet" icon={ArrowLeft} onClick={() => setSelectedOrderKey(null)} className="h-11 px-2!">Όλες οι παραγγελίες</Button>
                </div>
            ) : undefined}
        >
            {!selectedOrderKey ? (
                orderList.length === 0 ? (
                    <EmptyState icon={Gem} variant="plain" title="Καμία παρτίδα στον Καρφωτή αυτή τη στιγμή." />
                ) : (
                    <div className="divide-y divide-slate-100">
                        {orderList.map(order => (
                            <button key={order.key} type="button" onClick={() => setSelectedOrderKey(order.key)} className="flex min-h-14 w-full items-center gap-3 px-5 py-2.5 text-left active:bg-slate-50">
                                <span className="min-w-0 flex-1">
                                    <span className="block text-base font-semibold leading-tight text-slate-900">{order.customerName}</span>
                                    {order.orderId && <span className="block font-mono text-xs text-slate-500">#{formatOrderId(order.orderId)}</span>}
                                </span>
                                <span className="shrink-0 text-sm tabular-nums text-slate-500">{formatCount(order.batchCount, 'παρτίδα', 'παρτίδες')}</span>
                                <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                            </button>
                        ))}
                    </div>
                )
            ) : (
                <div className="divide-y divide-slate-200">
                    <section className="px-5 py-4">
                        <h3 className="font-display text-lg font-bold text-slate-900">Απαιτούμενες πέτρες</h3>
                        {stones.length > 0 ? (
                            <div className="mt-1 divide-y divide-slate-100">
                                {stones.map((stone, i) => (
                                    <div key={i} className="flex items-center justify-between gap-3 py-2.5">
                                        <div className="min-w-0">
                                            <p className="text-base font-medium leading-tight text-slate-900">{stone.name}</p>
                                            {stone.description && <p className="mt-0.5 text-xs text-slate-500">{stone.description}</p>}
                                        </div>
                                        <p className="shrink-0 text-2xl font-semibold tabular-nums text-slate-900">{formatNumber(stone.quantity)} <span className="text-xs font-normal text-slate-500">{stone.unit}</span></p>
                                    </div>
                                ))}
                            </div>
                        ) : (
                            <p className="mt-2 rounded-xl bg-amber-50 p-3 text-sm font-medium text-amber-900">Δεν βρέθηκαν πέτρες στη Λίστα Υλικών για αυτή την παραγγελία.</p>
                        )}
                    </section>
                    <section className="px-5 py-4">
                        <h3 className="font-display text-lg font-bold text-slate-900">Παρτίδες</h3>
                        <div className="mt-1 divide-y divide-slate-100">
                            {selectedBatches.map(b => (
                                <div key={b.id} className="flex items-center justify-between gap-3 py-2.5">
                                    <span className="min-w-0 text-base wrap-break-word">
                                        <SkuColorizedText sku={b.sku} suffix={b.variant_suffix || ''} gender={(b as any).product_details?.gender} mono masterClassName="text-slate-900" />
                                        {b.size_info && <span className="text-sm text-slate-500"> · {b.size_info}</span>}
                                    </span>
                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatNumber(b.quantity)} τμχ</span>
                                </div>
                            ))}
                        </div>
                    </section>
                </div>
            )}
        </MobileSheet>
    );
};

export default function MobileProduction({ allProducts, onPrintAggregated, onPrintPreparation, onPrintTechnician, onPrintAssembly, onPrintStageBatches, onPrintLabels }: Props) {
    const { data: batches, isLoading: loadingBatches } = useProductionBatches();
    const { data: batchStageHistoryEntries = [] } = useBatchStageHistoryEntries();
    const { data: materials, isLoading: loadingMaterials } = useMaterials();
    const { data: molds, isLoading: loadingMolds } = useMolds();
    const { data: orders } = useOrdersWithItems();

    const queryClient = useQueryClient();
    const { showToast } = useUI();
    const { promptAssignment, assignmentPrompt } = useStageAssignmentPrompt();
    const [timingNow, setTimingNow] = useState(() => Date.now());
    const timingContext = useProductionTimingContext();

    const [openLane, setOpenLane] = useState<string | null>(null);
    const scrollLaneIntoView = useCallback((node: HTMLButtonElement | null) => { node?.scrollIntoView?.({ block: 'nearest', inline: 'center' }); }, []);
    const [viewBuildBatch, setViewBuildBatch] = useState<ProductionBatch | null>(null);
    const [finderTerm, setFinderTerm] = useState('');
    const deferredFinderTerm = React.useDeferredValue(finderTerm);
    const [holdBatch, setHoldBatch] = useState<ProductionBatch | null>(null);
    const [showSettingStones, setShowSettingStones] = useState(false);
    const [assemblySelectorOpen, setAssemblySelectorOpen] = useState(false);
    const [printMenuOpen, setPrintMenuOpen] = useState(false);

    // Note Saving Handler
    const [editingNoteBatch, setEditingNoteBatch] = useState<ProductionBatch | null>(null);
    const [isSavingNote, setIsSavingNote] = useState(false);

    // Batch History Modal State
    const [historyModalBatch, setHistoryModalBatch] = useState<ProductionBatch | null>(null);
    const [batchHistory, setBatchHistory] = useState<any[]>([]);
    const [, setIsLoadingHistory] = useState(false);

    // Split/Move State
    const [splitModalState, setSplitModalState] = useState<{ batch: ProductionBatch, targetStage: ProductionStage, pendingDispatch?: boolean } | null>(null);
    const [isProcessingSplit, setIsProcessingSplit] = useState(false);

    // Print Modal State
    const [printSelectorState, setPrintSelectorState] = useState<{
        isOpen: boolean,
        type: PrintSelectorType | '',
        batches: (ProductionBatch & { customer_name?: string })[],
        stageMeta?: { stageId: ProductionStage; stageName: string }
    }>({ isOpen: false, type: '', batches: [] });
    const [labelPrintSortMode, setLabelPrintSortMode] = useState<LabelPrintSortMode>('as_sent');
    const batchHistoryLookup = useMemo(() => buildBatchStageHistoryLookup(batchStageHistoryEntries), [batchStageHistoryEntries]);
    const productsMap = useMemo(() => new Map(allProducts.map((product) => [product.sku, product])), [allProducts]);
    const ordersMap = useMemo(() => new Map((orders || []).map((order) => [order.id, order])), [orders]);

    useEffect(() => {
        const intervalId = window.setInterval(() => setTimingNow(Date.now()), 60_000);
        return () => window.clearInterval(intervalId);
    }, []);

    const enrichedBatches = useMemo(() => {
        if (!batches || !allProducts || !materials || !orders) return [];
        const ZIRCON_CODES = ['LE', 'PR', 'AK', 'MP', 'KO', 'MV', 'RZ', 'CI', 'MUL'];
        const NON_ZIRCON_STONE_CODES = ['TKO', 'TPR', 'TMP'];

        return batches.map(b => {
            const prod = isSpecialCreationSku(b.sku) ? getSpecialCreationProductStub() : allProducts.find(p => p.sku === b.sku);
            const suffix = b.variant_suffix || '';
            const stone = getVariantComponents(suffix, prod?.gender).stone;
            const hasZirconsFromSuffix = stone?.code && ZIRCON_CODES.includes(stone.code) && !NON_ZIRCON_STONE_CODES.includes(stone.code);
            const hasZirconsFromRecipe =
                !!prod?.recipe?.some((r) => {
                    if (r.type !== 'raw') return false;
                    const material = materials.find((m) => m.id === r.id);
                    return material?.type === MaterialType.Stone && ZIRCON_CODES.some((code) => material.name.includes(code));
                });
            const hasZircons = hasZirconsFromSuffix || hasZirconsFromRecipe || requiresSettingStage(b.sku);

            const order = orders.find(o => o.id === b.order_id);
            const timingInfo = getProductionTimingInfo(b, batchHistoryLookup.get(b.id), timingNow, timingContext);

            // Check if assembly stage is required based on SKU
            const requires_assembly = isSpecialCreationSku(b.sku) ? false : requiresAssemblyStage(b.sku);

            // Resolve the per-order price override for label printing
            const orderItems = Array.isArray(order?.items) ? order.items : [];
            const matchingOrderItem = findMatchingOrderItemForBatch(b, orderItems);
            const resolvedSizeInfo = b.size_info || matchingOrderItem?.size_info || undefined;
            const overridden_price = (matchingOrderItem && (matchingOrderItem.price_override === true || isSpecialCreationSku(b.sku)))
                ? matchingOrderItem.price_at_order
                : undefined;

            return {
                ...b,
                size_info: resolvedSizeInfo,
                notes: b.notes || matchingOrderItem?.notes,
                requires_setting: hasZircons,
                requires_assembly,
                product_details: prod,
                product_image: prod?.image_url ?? null,
                customer_name: order ? getOrderCustomerName(order) : '',
                customer_is_retail: !!order && isRetailCustomerOrder(order),
                diffHours: timingInfo.timeInStageHours,
                isDelayed: timingInfo.isDelayed,
                stageEnteredAt: timingInfo.stageEnteredAt,
                timeInStageHours: timingInfo.timeInStageHours,
                timingStatus: timingInfo.timingStatus,
                timingLabel: timingInfo.timingLabel,
                timingReason: timingInfo.timingReason,
                reminderKey: timingInfo.reminderKey,
                overridden_price,
            };
        });
    }, [batches, allProducts, materials, orders, batchHistoryLookup, timingNow, timingContext]);

    const assemblyOrderCandidates = useMemo<AssemblyOrderCandidate[]>(() => {
        if (!orders) return [];
        return buildAssemblyOrderCandidates(orders, enrichedBatches);
    }, [orders, enrichedBatches]);

    const foundBatches = useMemo(() => buildMobileProductionFoundBatches(enrichedBatches, deferredFinderTerm), [enrichedBatches, deferredFinderTerm]);
    const [mobileMovingBatchIds, setMobileMovingBatchIds] = useState<Set<string>>(new Set());
    const markMobileMoving = useCallback((ids: string[], isMoving: boolean) => {
        setMobileMovingBatchIds(prev => {
            const next = new Set(prev);
            ids.forEach(id => {
                if (isMoving) next.add(id);
                else next.delete(id);
            });
            return next;
        });
    }, []);

    type MobileBatchCacheSnapshot = {
        batches?: ProductionBatch[];
        boardBatches?: ProductionBatch[];
    };

    const patchMobileBatchCaches = useCallback((patchBatch: (batch: ProductionBatch) => ProductionBatch) => {
        const patchList = (cur: ProductionBatch[] | undefined) => {
            if (!cur) return cur;
            return cur.map(patchBatch);
        };
        queryClient.setQueryData<ProductionBatch[]>(productionKeys.batches(), patchList);
        queryClient.setQueryData<ProductionBatch[]>(productionKeys.boardBatches(), patchList);
    }, [queryClient]);

    const snapshotMobileBatchCaches = useCallback((): MobileBatchCacheSnapshot => ({
        batches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.batches()),
        boardBatches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.boardBatches()),
    }), [queryClient]);

    const rollbackMobileBatchCaches = useCallback((snapshot: MobileBatchCacheSnapshot | undefined) => {
        if (!snapshot) return;
        if (snapshot.batches) {
            queryClient.setQueryData<ProductionBatch[]>(productionKeys.batches(), snapshot.batches);
        }
        if (snapshot.boardBatches) {
            queryClient.setQueryData<ProductionBatch[]>(productionKeys.boardBatches(), snapshot.boardBatches);
        }
    }, [queryClient]);

    const applyMobileOptimisticStage = useCallback((
        batchId: string,
        targetStage: ProductionStage,
        pendingDispatch?: boolean,
    ): MobileBatchCacheSnapshot => {
        const snapshot = snapshotMobileBatchCaches();
        const nowIso = new Date().toISOString();
        patchMobileBatchCaches((batch) => {
            if (batch.id !== batchId) return batch;
            const wasPolishing = batch.current_stage === ProductionStage.Polishing;
            const willBePolishing = targetStage === ProductionStage.Polishing;
            return {
                ...batch,
                current_stage: targetStage,
                pending_dispatch: willBePolishing
                    ? (pendingDispatch ?? true)
                    : (wasPolishing ? false : batch.pending_dispatch),
                updated_at: nowIso,
            };
        });
        return snapshot;
    }, [patchMobileBatchCaches, snapshotMobileBatchCaches]);

    const applyMobileOptimisticPendingDispatch = useCallback((
        batchIds: string[],
        nextValue: boolean,
    ): MobileBatchCacheSnapshot => {
        const snapshot = snapshotMobileBatchCaches();
        const idSet = new Set(batchIds);
        const nowIso = new Date().toISOString();
        patchMobileBatchCaches((batch) => idSet.has(batch.id)
            ? { ...batch, pending_dispatch: nextValue, updated_at: nowIso }
            : batch);
        return snapshot;
    }, [patchMobileBatchCaches, snapshotMobileBatchCaches]);

    const handleNextStage = async (batch: ProductionBatch) => {
        const nextStage = getMobileProductionNextStage(batch);
        if (!nextStage) return;
        markMobileMoving([batch.id], true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyMobileOptimisticStage(batch.id, nextStage, nextStage === ProductionStage.Polishing ? true : undefined);
        try {
            await productionRepository.updateBatchStage(batch.id, nextStage, undefined, nextStage === ProductionStage.Polishing ? true : undefined);
            await invalidateProductionBatches(queryClient);
            showToast(`Το ${batch.sku} μετακινήθηκε στο στάδιο ${STAGES.find(s => s.id === nextStage)?.label}.`, "success");
            if (nextStage === ProductionStage.Setting) promptAssignment([batch], ProductionStage.Setting);
        } catch (error) {
            rollbackMobileBatchCaches(snapshot);
            showToast("Σφάλμα μετακίνησης.", "error");
        } finally {
            markMobileMoving([batch.id], false);
        }
    };

    const handleToggleHold = async (batch: ProductionBatch) => {
        if (batch.on_hold) {
            await productionRepository.toggleBatchHold(batch.id, false);
            await invalidateProductionBatches(queryClient);
            showToast("Η παραγωγή συνεχίζεται.", "success");
        } else {
            setHoldBatch(batch);
        }
    };

    const confirmHold = async (reason: string) => {
        if (!holdBatch) return;
        try {
            await productionRepository.toggleBatchHold(holdBatch.id, true, reason);
            await invalidateProductionBatches(queryClient);
            setHoldBatch(null);
            showToast("Τέθηκε σε αναμονή.", "warning");
        } catch (e) { showToast("Σφάλμα.", "error"); }
    };

    const handleViewHistory = async (batch: ProductionBatch) => {
        setHistoryModalBatch(batch);
        setIsLoadingHistory(true);
        try {
            const history = await productionRepository.getBatchHistory(batch.id);
            setBatchHistory(history);
        } catch (e) {
            console.error('Failed to load batch history:', e);
            setBatchHistory([]);
        } finally {
            setIsLoadingHistory(false);
        }
    };

    const handleMoveBatch = async (batch: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => {
        if (batch.on_hold) {
            showToast("Η παρτίδα είναι σε αναμονή.", "error");
            return;
        }

        // Handle intra-Polishing sub-stage transitions (dispatch / recall)
        if (batch.current_stage === ProductionStage.Polishing && stage === ProductionStage.Polishing) {
            const wantPending = options?.pendingDispatch ?? true;
            const currentlyPending = !!batch.pending_dispatch;
            if (wantPending === currentlyPending) return; // No change
            markMobileMoving([batch.id], true);
            await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
            await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
            const snapshot = applyMobileOptimisticPendingDispatch([batch.id], wantPending);
            try {
                if (wantPending) {
                    await productionRepository.markBatchesPendingDispatch([batch.id]);
                } else {
                    await productionRepository.markBatchesDispatched([batch.id]);
                }
                await invalidateProductionBatches(queryClient);
                showToast(wantPending ? 'Επιστροφή σε Αναμονή Αποστολής' : 'Αποστολή στον Τεχνίτη', 'success');
            } catch (e: any) {
                rollbackMobileBatchCaches(snapshot);
                showToast(`Σφάλμα: ${e.message}`, 'error');
            } finally {
                markMobileMoving([batch.id], false);
            }
            return;
        }

        if (batch.current_stage === stage) return;

        if (batch.current_stage === ProductionStage.AwaitingDelivery) {
            handleImportReceive(batch, stage, options?.pendingDispatch);
            return;
        }

        setSplitModalState({ batch, targetStage: stage, pendingDispatch: options?.pendingDispatch });
    };

    const handleDispatchAllPendingPolishing = async () => {
        const ids = enrichedBatches
            .filter((b) => b.current_stage === ProductionStage.Polishing && b.pending_dispatch && !b.on_hold)
            .map((b) => b.id);
        if (ids.length === 0) return;
        setIsProcessingSplit(true);
        markMobileMoving(ids, true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyMobileOptimisticPendingDispatch(ids, false);
        try {
            const count = await productionRepository.markBatchesDispatched(ids);
            await invalidateProductionBatches(queryClient);
            showToast(`${formatNumber(count)} παρτίδ${count === 1 ? 'α' : 'ες'} στάλθηκ${count === 1 ? 'ε' : 'αν'} στον Τεχνίτη.`, 'success');
            promptAssignment(enrichedBatches.filter((b) => ids.includes(b.id)), ProductionStage.Polishing);
        } catch (e: any) {
            rollbackMobileBatchCaches(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMobileMoving(ids, false);
            setIsProcessingSplit(false);
        }
    };

    const handleImportReceive = async (batch: ProductionBatch, targetStage: ProductionStage, pendingDispatch?: boolean) => {
        const confirmed = window.confirm(`Επιβεβαιώνετε την παραλαβή για την παρτίδα ${batch.sku}${batch.variant_suffix || ''}?`);
        if (confirmed) {
            setIsProcessingSplit(true);
            markMobileMoving([batch.id], true);
            await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
            await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
            const snapshot = applyMobileOptimisticStage(batch.id, targetStage, pendingDispatch);
            try {
                await productionRepository.updateBatchStage(batch.id, targetStage, undefined, pendingDispatch);
                await invalidateProductionBatches(queryClient);
                showToast('Η παρτίδα παρελήφθη.', 'success');
            } catch (e: any) {
                rollbackMobileBatchCaches(snapshot);
                showToast(`Σφάλμα: ${e.message}`, 'error');
            } finally {
                markMobileMoving([batch.id], false);
                setIsProcessingSplit(false);
            }
        }
    };

    const handleConfirmSplit = async (quantityToMove: number, targetStage: ProductionStage) => {
        if (!splitModalState) return;
        const { batch, pendingDispatch } = splitModalState;
        const isWholeMove = quantityToMove >= batch.quantity;

        setIsProcessingSplit(true);
        let snapshot: MobileBatchCacheSnapshot | undefined;
        if (isWholeMove) {
            markMobileMoving([batch.id], true);
            await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
            await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
            snapshot = applyMobileOptimisticStage(batch.id, targetStage, pendingDispatch);
        }
        try {
            if (isWholeMove) {
                await productionRepository.updateBatchStage(batch.id, targetStage, undefined, pendingDispatch);
            } else {
                const originalNewQty = batch.quantity - quantityToMove;
                const { product_details, isDelayed, customer_name, ...dbBatch } = batch as any;

                const newBatchData = {
                    ...dbBatch,
                    id: crypto.randomUUID(),
                    quantity: quantityToMove,
                    current_stage: targetStage,
                    ...(targetStage === ProductionStage.Polishing ? { pending_dispatch: pendingDispatch ?? true } : {}),
                    updated_at: new Date().toISOString()
                };

                await productionRepository.splitBatch(batch.id, originalNewQty, newBatchData);
            }
            await invalidateProductionBatches(queryClient);
            showToast('Η μετακίνηση ολοκληρώθηκε.', 'success');
            setSplitModalState(null);
        } catch (e: any) {
            rollbackMobileBatchCaches(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            if (isWholeMove) {
                markMobileMoving([batch.id], false);
            }
            setIsProcessingSplit(false);
        }
    };

    const handlePrintRequest = (batchesToPrint: (ProductionBatch & { customer_name?: string })[], type: PrintSelectorType) => {
        const validBatches = batchesToPrint.filter(b => !b.on_hold);

        if (validBatches.length === 0) {
            showToast("Δεν υπάρχουν επιλέξιμες παρτίδες για εκτύπωση.", "info");
            return;
        }

        setPrintSelectorState({
            isOpen: true,
            type: type,
            batches: validBatches
        });
    };

    const handlePrintStageLabels = () => {
        const stageBatches = enrichedBatches.filter(b => b.current_stage === ProductionStage.Labeling && !b.on_hold);
        if (stageBatches.length === 0) {
            showToast(`Δεν υπάρχουν παρτίδες στο στάδιο ${getProductionStageLabel(ProductionStage.Labeling)}.`, "info");
            return;
        }

        setLabelPrintSortMode('as_sent');
        setPrintSelectorState({
            isOpen: true,
            type: 'labels',
            batches: stageBatches
        });
    };

    const handleOpenStagePdfBatchPicker = (stageId: ProductionStage) => {
        if (!onPrintStageBatches) return;
        const stageConfig = STAGES.find((stage) => stage.id === stageId);
        const stageBatches = enrichedBatches.filter((batch) => batch.current_stage === stageId && !batch.on_hold);
        if (!stageConfig || stageBatches.length === 0) {
            showToast('Δεν υπάρχουν παρτίδες για εκτύπωση φύλλου σταδίου.', 'info');
            return;
        }

        setPrintSelectorState({
            isOpen: true,
            type: 'stagePdf',
            batches: stageBatches,
            stageMeta: { stageId, stageName: stageConfig.label }
        });
    };

    const handleAssemblyOrderPrintConfirm = (selectedOrderIds: string[]) => {
        if (!onPrintAssembly) return;

        const rows = assemblyOrderCandidates
            .filter((candidate) => selectedOrderIds.includes(candidate.order.id))
            .flatMap((candidate) => candidate.rows);

        if (rows.length === 0) {
            showToast('Δεν βρέθηκαν είδη συναρμολόγησης για τις επιλεγμένες εντολές.', 'info');
            return;
        }

        onPrintAssembly({
            rows,
            selected_order_ids: selectedOrderIds,
            generated_at: new Date().toISOString()
        });
    };

    const executePrint = (selected: ProductionBatch[]) => {
        const type = printSelectorState.type;
        if (type === 'technician') onPrintTechnician(selected);
        else if (type === 'preparation') onPrintPreparation(selected);
        else if (type === 'aggregated') onPrintAggregated(selected);
        else if (type === 'labels') {
            const printQueue = buildLabelPrintQueue(selected as any, labelPrintSortMode, productsMap, ordersMap);
            if (printQueue.length > 0 && onPrintLabels) {
                onPrintLabels(printQueue as any);
                const modeLabel = labelPrintSortMode === 'as_sent' ? 'Σειρά Αποστολής' : 'Ταξινόμηση ανά Πελάτη';
                const totalQuantity = printQueue.reduce((sum, item) => sum + item.quantity, 0);
                showToast(`Στάλθηκαν ${formatNumber(totalQuantity)} τεμάχια για εκτύπωση ετικετών (${modeLabel}).`, "success");
            } else {
                showToast("Δεν βρέθηκαν προϊόντα για τις παρτίδες.", "error");
            }
        } else if (type === 'stagePdf') {
            const meta = printSelectorState.stageMeta;
            if (!meta || !onPrintStageBatches || selected.length === 0) return;
            const orderIds = [...new Set(selected.map(b => (b.order_id || '').trim()).filter(Boolean))];
            let customerName: string;
            let orderId: string;
            if (orderIds.length === 1) {
                orderId = orderIds[0];
                customerName = selected.find(b => (b.order_id || '').trim() === orderId)?.customer_name?.trim() || '—';
            } else if (orderIds.length === 0) {
                orderId = '';
                const names = [...new Set(selected.map(b => (b.customer_name || '').trim()).filter(Boolean))];
                customerName =
                    names.length === 1 ? names[0]
                    : names.length > 1 ? 'Διάφοροι πελάτες (χωρίς εντολή)'
                    : 'Χωρίς εντολή';
            } else {
                orderId = '';
                customerName = `Πολλαπλές εντολές (${formatNumber(orderIds.length)})`;
            }
            onPrintStageBatches({
                stageName: meta.stageName,
                stageId: meta.stageId,
                customerName,
                orderId,
                batches: selected,
                generatedAt: new Date().toISOString(),
            });
        }
    };

    // Note Saving Handler
    const handleSaveNote = async (newNote: string) => {
        if (!editingNoteBatch) return;
        setIsSavingNote(true);
        try {
            const { error } = await productionRepository.updateBatchNotes(editingNoteBatch.id, newNote || null);
            if (error) throw error;
            await invalidateProductionBatches(queryClient);
            showToast("Η σημείωση αποθηκεύτηκε.", "success");
            setEditingNoteBatch(null);
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        } finally {
            setIsSavingNote(false);
        }
    };

    if (loadingBatches || loadingMaterials || !allProducts || !materials || !batches) {
        return <IliosLoader shape="board" withHeader variant="section" detail="Παραγωγή" />;
    }

    const activeBatchesCount = enrichedBatches.filter(b => b.current_stage !== ProductionStage.Ready && !b.on_hold).length;

    const delayedCount = enrichedBatches.filter(b => b.isDelayed && !b.on_hold).length;
    const isSearching = finderTerm.length >= 2;

    type Lane = { key: string; stage: ProductionStage; pendingDispatch?: boolean; label: string; dot: string; batches: typeof enrichedBatches };
    const lanes = STAGES.flatMap((stage): Lane[] => {
        const atStage = enrichedBatches.filter(b => b.current_stage === stage.id);
        if (stage.id !== ProductionStage.Polishing) return [{ key: stage.id, stage: stage.id, label: stage.label, dot: STAGE_DOTS[stage.color], batches: atStage }];
        return [
            { key: 'polishing-pending', stage: stage.id, pendingDispatch: true, label: 'Προς τεχνίτη', dot: 'bg-teal-500', batches: atStage.filter(b => b.pending_dispatch) },
            { key: 'polishing-dispatched', stage: stage.id, pendingDispatch: false, label: 'Στον τεχνίτη', dot: STAGE_DOTS[stage.color], batches: atStage.filter(b => !b.pending_dispatch) },
        ];
    });
    // Χωρίς επιλογή ανοίγει το στάδιο με την περισσότερη δουλειά, εκτός από τα έτοιμα.
    const lane = lanes.find(item => item.key === openLane)
        ?? lanes.reduce((best, item) => (item.stage !== ProductionStage.Ready && item.batches.length > best.batches.length ? item : best), lanes[0]);

    const printActions: Array<{ icon: LucideIcon; label: string; hint: string; disabled?: boolean; onClick: () => void }> = [
        { icon: Layers, label: 'Συναρμολόγηση', hint: 'Εντολές με εκκρεμή είδη για συναρμολόγηση', disabled: !onPrintAssembly || assemblyOrderCandidates.length === 0, onClick: () => setAssemblySelectorOpen(true) },
        { icon: BookOpen, label: 'Προετοιμασία', hint: 'Παρτίδες σε Διαλογή και Χυτήριο', onClick: () => handlePrintRequest(enrichedBatches.filter(b => [ProductionStage.Waxing, ProductionStage.Casting].includes(b.current_stage)), 'preparation') },
        { icon: Hammer, label: 'Τεχνίτης', hint: 'Φύλλο τεχνίτη', onClick: () => handlePrintRequest(enrichedBatches.filter(b => b.current_stage === ProductionStage.Polishing), 'technician') },
        { icon: FileText, label: 'Συγκεντρωτική', hint: 'Όλες οι παρτίδες που δεν είναι έτοιμες', onClick: () => handlePrintRequest(enrichedBatches.filter(b => b.current_stage !== ProductionStage.Ready), 'aggregated') },
        { icon: Tag, label: 'Ετικέτες', hint: `Παρτίδες στο στάδιο ${getProductionStageLabel(ProductionStage.Labeling)}`, onClick: handlePrintStageLabels },
    ];

    return (
        <div className="flex min-h-full flex-col bg-slate-50">
            {assignmentPrompt}
            <div className={`sticky top-0 z-10 space-y-2 px-4 pb-2.5 pt-[max(0.5rem,env(safe-area-inset-top,0px))] ${MOBILE_HEADER_SURFACE}`}>
                <MobileScreenHeader
                    embedded
                    icon={Factory}
                    title="Παραγωγή"
                    right={<Button icon={Printer} onClick={() => setPrintMenuOpen(true)} className="h-11 px-3!">Εκτύπωση</Button>}
                />
                <SearchField
                    label="Εύρεση παρτίδας"
                    placeholder="SKU, εντολή ή πελάτης..."
                    enterKeyHint="search"
                    autoComplete="off"
                    autoCorrect="off"
                    spellCheck={false}
                    value={finderTerm}
                    onChange={setFinderTerm}
                    className="h-11! [&>input]:text-base!"
                />
                {!isSearching && (
                    <div role="tablist" aria-label="Στάδια παραγωγής" className="no-scrollbar -mx-4 flex gap-1.5 overflow-x-auto px-4">
                        {lanes.map(item => {
                            const active = item.key === lane.key;
                            const count = item.batches.length;
                            return (
                                <button
                                    key={item.key}
                                    ref={active ? scrollLaneIntoView : undefined}
                                    type="button"
                                    role="tab"
                                    aria-selected={active}
                                    onClick={() => setOpenLane(item.key)}
                                    className={`relative flex h-11 shrink-0 items-center gap-2 overflow-hidden whitespace-nowrap rounded-xl border px-3 text-sm font-semibold transition-colors ${active ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : count > 0 ? 'border-slate-200 bg-white text-slate-800' : 'border-transparent text-slate-500'}`}
                                >
                                    <span className={`h-2 w-2 shrink-0 rounded-full ${count > 0 || active ? item.dot : 'bg-slate-300'}`} aria-hidden />
                                    {item.label}
                                    {count > 0 && <span className={`tabular-nums ${active ? 'text-laurel-700' : 'text-slate-500'}`}>{formatNumber(count)}</span>}
                                    {item.batches.some(batch => mobileMovingBatchIds.has(batch.id)) && <span className={MOVEMENT_PROGRESS_BAR_CLASS} aria-hidden />}
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            {isSearching ? (
                <section aria-label="Αποτελέσματα" className="pb-6">
                    <p role="status" className="px-4 py-2 text-xs tabular-nums text-slate-500">{formatCount(foundBatches.length, 'παρτίδα', 'παρτίδες')}</p>
                    {foundBatches.length === 0 ? (
                        <div className="px-4"><EmptyState icon={Search} title="Δεν βρέθηκαν παρτίδες." /></div>
                    ) : (
                        <div className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
                            {foundBatches.map(b => {
                                const stage = STAGES.find(s => s.id === b.current_stage);
                                const isPolishing = b.current_stage === ProductionStage.Polishing;
                                const isMoving = mobileMovingBatchIds.has(b.id);
                                return (
                                    <div key={b.id} aria-busy={isMoving || undefined} className={`relative space-y-2 px-4 py-3 ${getMovementSurfaceClass(isMoving)}`}>
                                        {isMoving && <MovingOverlay />}
                                        <BatchSummary
                                            batch={b}
                                            customerName={b.customerName}
                                            stage={{
                                                label: isPolishing
                                                    ? (b.pending_dispatch ? 'Τεχνίτης: αναμονή αποστολής' : 'Τεχνίτης: στον τεχνίτη')
                                                    : (stage?.label || b.current_stage),
                                                dot: isPolishing && b.pending_dispatch ? 'bg-teal-500' : stage ? STAGE_DOTS[stage.color] : 'bg-slate-500',
                                            }}
                                            onClick={() => setViewBuildBatch(b)}
                                        />
                                        <FinderBatchStageSelector
                                            batch={b}
                                            onMoveToStage={(batch, stage, opts) => handleMoveBatch(batch, stage, opts)}
                                            onToggleHold={handleToggleHold}
                                            onEditNote={(b) => setEditingNoteBatch(b)}
                                            isMoving={isMoving}
                                        />
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>
            ) : (
                <section aria-label={lane.label} className="pb-6">
                    <div className="flex min-h-12 flex-wrap items-center gap-2 py-1 pl-4 pr-2">
                        <p className="mr-auto text-sm tabular-nums text-slate-600">
                            {delayedCount > 0
                                ? <><span className="font-semibold text-red-700">{formatNumber(delayedCount)}</span> από {formatNumber(activeBatchesCount)} καθυστερούν</>
                                : activeBatchesCount > 0 ? `${formatCount(activeBatchesCount, 'ενεργή', 'ενεργές')}, όλες στην ώρα τους` : 'Καμία ενεργή παρτίδα'}
                        </p>
                        {lane.pendingDispatch === true && lane.batches.length > 0 && (
                            <Button icon={Truck} disabled={isProcessingSplit} onClick={() => void handleDispatchAllPendingPolishing()} className="h-11 px-3!">
                                {isProcessingSplit ? 'Αποστολή…' : 'Αποστολή όλων'}
                            </Button>
                        )}
                        {lane.stage === ProductionStage.Setting && lane.batches.length > 0 && (
                            <Button icon={Gem} onClick={() => setShowSettingStones(true)} className="h-11 px-3!">Πέτρες Καρφωτή</Button>
                        )}
                        {!!onPrintStageBatches && lane.batches.length > 0 && (
                            <Button variant="quiet" icon={Printer} onClick={() => handleOpenStagePdfBatchPicker(lane.stage)} className="h-11 px-3!">Φύλλο σταδίου</Button>
                        )}
                    </div>
                    {lane.batches.length === 0 ? (
                        <div className="px-4 pt-4"><EmptyState icon={Factory} title={enrichedBatches.length === 0 ? 'Δεν υπάρχει τίποτα στην παραγωγή' : 'Τίποτα σε αυτό το στάδιο'} /></div>
                    ) : (
                        <div className="divide-y divide-slate-200 border-y border-slate-200 bg-white">
                            {lane.batches.map(batch => <MobileBatchCard key={batch.id} batch={batch} onNext={handleNextStage} onMoveToStage={handleMoveBatch} onToggleHold={handleToggleHold} onClick={setViewBuildBatch} isMoving={mobileMovingBatchIds.has(batch.id)} />)}
                        </div>
                    )}
                </section>
            )}

            {printMenuOpen && (
                <MobileSheet layer="z-200" title="Εκτυπώσεις παραγωγής" onClose={() => setPrintMenuOpen(false)} bodyClassName="divide-y divide-slate-100">
                    {printActions.map(({ onClick, ...action }) => (
                        <WindowAction key={action.label} {...action} opensMore onClick={() => { setPrintMenuOpen(false); onClick(); }} />
                    ))}
                </MobileSheet>
            )}

            {holdBatch && <MobileHoldModal batch={holdBatch} onClose={() => setHoldBatch(null)} onConfirm={confirmHold} />}

            {showSettingStones && orders && (
                <SettingStoneModal
                    batches={enrichedBatches}
                    orders={orders}
                    allProducts={allProducts}
                    allMaterials={materials}
                    onClose={() => setShowSettingStones(false)}
                />
            )}

            {viewBuildBatch && molds && (
                <MobileBatchBuildModal
                    batch={viewBuildBatch}
                    allMaterials={materials}
                    allMolds={molds}
                    allProducts={allProducts}
                    onClose={() => setViewBuildBatch(null)}
                    onMove={handleMoveBatch}
                    onEditNote={(b) => setEditingNoteBatch(b)}
                    onToggleHold={handleToggleHold}
                    onViewHistory={handleViewHistory}
                />
            )}

            <BatchHistoryModal
                isOpen={!!historyModalBatch}
                onClose={() => setHistoryModalBatch(null)}
                batch={historyModalBatch}
                history={batchHistory}
            />

            {/* Edit Note Modal */}
            {editingNoteBatch && (
                <EditBatchNoteModal
                    batch={editingNoteBatch}
                    onClose={() => setEditingNoteBatch(null)}
                    onSave={handleSaveNote}
                    isProcessing={isSavingNote}
                />
            )}

            {/* Split Modal */}
            {splitModalState && (
                <SplitBatchModal
                    state={splitModalState}
                    onClose={() => setSplitModalState(null)}
                    onConfirm={handleConfirmSplit}
                    isProcessing={isProcessingSplit}
                />
            )}

            <AssemblyOrderSelectorSheet
                isOpen={assemblySelectorOpen}
                onClose={() => setAssemblySelectorOpen(false)}
                candidates={assemblyOrderCandidates}
                onConfirm={handleAssemblyOrderPrintConfirm}
            />

            {printSelectorState.isOpen && (
                <PrintSelectorModal
                    isOpen={printSelectorState.isOpen}
                    onClose={() => setPrintSelectorState({ ...printSelectorState, isOpen: false })}
                    onConfirm={executePrint}
                    batches={printSelectorState.batches}
                    title={
                        printSelectorState.type === 'technician' ? 'Εκτύπωση τεχνίτη' :
                            printSelectorState.type === 'preparation' ? 'Εκτύπωση προετοιμασίας' :
                                printSelectorState.type === 'labels' ? 'Εκτύπωση ετικετών' :
                                    printSelectorState.type === 'stagePdf'
                                        ? `Φύλλο σταδίου: ${printSelectorState.stageMeta?.stageName ?? ''}`
                                        : 'Συγκεντρωτική εκτύπωση'
                    }
                    subtitle={
                        printSelectorState.type === 'technician'
                            ? 'Παρτίδες για φύλλο τεχνίτη.'
                            : printSelectorState.type === 'preparation'
                                ? 'Παρτίδες για φύλλο προετοιμασίας.'
                                : printSelectorState.type === 'labels'
                                    ? 'Παρτίδες και σειρά εκτύπωσης ετικετών.'
                                    : printSelectorState.type === 'stagePdf'
                                        ? 'Παρτίδες για εκτύπωση λίστας σταδίου.'
                                        : 'Παρτίδες για συγκεντρωτική λίστα παραγωγής.'
                    }
                    labelSortMode={printSelectorState.type === 'labels' ? labelPrintSortMode : undefined}
                    onLabelSortModeChange={printSelectorState.type === 'labels' ? setLabelPrintSortMode : undefined}
                />
            )}
        </div>
    );
}
