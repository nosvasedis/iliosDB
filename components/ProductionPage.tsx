import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { getOrderCustomerName } from '../utils/orderCustomer';
import OrderCustomerName, { CustomerNameLabel } from './orders/OrderCustomerName';
import { formatCount, formatNumber } from '../utils/numberFormat';

import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import ReactDOM from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ProductionBatch, ProductionStage, Product, Material, MaterialType, Mold, ProductionType, Gender, ProductVariant, Order, AssemblyPrintData, AssemblyPrintRow, StageBatchPrintData } from '../types';
import { Factory, Flame, Gem, Hammer, Tag, Package, ChevronRight, Clock, CheckCircle, ImageIcon, Printer, FileText, Layers, ChevronDown, ArrowRight, X, Globe, BookOpen, Truck, AlertTriangle, MoveRight, StickyNote, Save, PauseCircle, CheckSquare, Square, Check, ClipboardList, Grid, Wrench, type LucideIcon } from 'lucide-react';
import { useUI } from './UIProvider';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import { Button, Field, FilterChip, IconButton, INPUT, PageTabs, SearchField, SegmentedControl } from './ui/kit';
import ToolbarMenu from './production/ToolbarMenu';
import ProductionDialog, { SelectionBox } from './production/ProductionDialog';
import EmptyState from './ui/EmptyState';
import IliosLoader from './ui/IliosLoader';
import { useAuth } from './AuthContext';
import SkuColorizedText from './SkuColorizedText';
import SpecialCreationNote from './SpecialCreationNote';
import BatchBuildModal from './BatchBuildModal';
import ProductionSendModal from './ProductionSendModal';
import ShipmentCreationModal, { ShipmentCreationVariant } from './deliveries/ShipmentCreationModal';
import BatchHistoryModal from './BatchHistoryModal';
import ProductionHealthPanel from './production/ProductionHealthPanel';
import { getVariantComponents } from '../utils/pricingEngine';
import { formatOrderId } from '../utils/orderUtils';
import { MemoizedProductionBatchCard as ProductionBatchCard } from './ProductionBatchCard';
import ProductionOverviewModal from './ProductionOverviewModal';
import { EnhancedProductionBatch } from '../types';
import { requiresAssemblyStage } from '../constants';
import { isSpecialCreationSku } from '../utils/specialCreationSku';
import ProductionMoldRequirementsModal from './ProductionMoldRequirementsModal';
import { invalidateOrdersAndBatches, invalidateProductionBatches, invalidateAndRefetchAfterShipmentChange, invalidateRepairs } from '../lib/queryInvalidation';
import { PRODUCTION_STAGES, getPolishingSubStageLabel } from '../utils/productionStages';
import RepairBadge from './repairs/RepairBadge';
import ProductionBatchFinder from './production/ProductionBatchFinder';
import DesktopFinderBatchStageSelector from './production/DesktopFinderBatchStageSelector';
import ProductionBoard, { type ProductionLane } from './production/ProductionBoard';
import {
    getMovementProgressPercent,
    getMovementSurfaceClass,
    MOVEMENT_BADGE_CLASS,
    MOVEMENT_FEEDBACK_LABEL,
    MOVEMENT_OVERLAY_CLASS,
    MOVEMENT_PROGRESS_BAR_CLASS,
} from './production/movementFeedback';
import {
    buildBatchStageHistoryMap,
    getBatchAgeInfo,
    getBatchStageChronologyTimestamp,
} from '../features/production/selectors';
import { useCollections } from '../hooks/api/useCollections';
import { useCustomers, useProductionBoardOrders } from '../hooks/api/useOrders';
import { useConsignmentData } from '../hooks/api/useConsignments';
import { useRepairData } from '../hooks/api/useRepairs';
import { repairRepository } from '../features/repairs/repository';
import { isRepairProductionBatch, REPAIR_READY_CONFIRM, repairReadyConfirmMessage } from '../features/repairs';
import { ordersRepository } from '../features/orders';
import { useProductionBoardBatches, useProductionBoardBatchStageHistoryEntries, useProductionTimingContext } from '../hooks/api/useProductionBatches';
import { productionKeys, productionRepository } from '../features/production';
import { auditRepository } from '../features/audit';
import {
    buildLabelPrintQueue,
    getNextProductionStage,
    groupProductionBatchesByStage,
    groupProductionBatchesForDisplay,
    type LabelPrintSortMode,
} from '../features/production/workflowSelectors';
import {
    buildActiveProductionNotes,
    buildBatchesByOrderId,
    buildProductionAssemblyCandidates,
    buildProductionHealthSummary,
    buildProductionQuickPickEntries,
    buildProductionTimingSnapshots,
    buildTimedProductionBatches,
    enrichProductionBatchesForBoard,
    withProductionTiming,
} from '../features/production/boardViewModel';
import { dispatchLiveActivity } from '../hooks/useLiveActivity';
import PageErrorState from './ui/PageErrorState';
import { useStageAssignmentPrompt } from './finance/StageAssignmentPrompt';

function compareBatchesBySkuAscending(a: ProductionBatch, b: ProductionBatch): number {
    return `${a.sku}${a.variant_suffix || ''}`.localeCompare(
        `${b.sku}${b.variant_suffix || ''}`,
        undefined,
        { numeric: true, sensitivity: 'base' }
    );
}

interface Props {
    products: Product[];
    materials: Material[];
    molds: Mold[];
    onPrintAggregated: (batches: ProductionBatch[]) => void;
    onPrintPreparation: (batches: ProductionBatch[]) => void;
    onPrintTechnician: (batches: ProductionBatch[]) => void;
    onPrintAssembly?: (data: AssemblyPrintData) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, size?: string, format?: 'standard' | 'simple' | 'retail' }[]) => void;
    onPrintStageBatches?: (data: StageBatchPrintData) => void;
}

const STAGE_ICONS: Record<ProductionStage, React.ReactNode> = {
    [ProductionStage.AwaitingDelivery]: <Globe size={20} />,
    [ProductionStage.Waxing]: <Package size={20} />,
    [ProductionStage.Casting]: <Flame size={20} />,
    [ProductionStage.Setting]: <Gem size={20} />,
    [ProductionStage.Polishing]: <Hammer size={20} />,
    [ProductionStage.Assembly]: <Layers size={20} />,
    [ProductionStage.Labeling]: <Tag size={20} />,
    [ProductionStage.Ready]: <CheckCircle size={20} />
};

const STAGES = PRODUCTION_STAGES.map((stage) => ({
    id: stage.id,
    label: stage.label,
    icon: STAGE_ICONS[stage.id],
    color: stage.colorKey
}));

const VIEW_SELECT = `${INPUT} h-8 w-auto! cursor-pointer rounded-lg! py-0! pl-2.5! text-xs! font-semibold`;

// Gender Display Config
const GENDER_CONFIG: Record<string, { label: string, style: string }> = {
    [Gender.Women]: { label: 'Γυναικεία', style: 'bg-pink-50 text-pink-700 border-pink-200 ring-pink-100' },
    [Gender.Men]: { label: 'Ανδρικά', style: 'bg-blue-50 text-blue-700 border-blue-200 ring-blue-100' },
    [Gender.Unisex]: { label: 'Unisex / Άλλα', style: 'bg-slate-100 text-slate-600 border-slate-200 ring-slate-100' },
    'Unknown': { label: 'Ακατηγοριοποίητα', style: 'bg-gray-50 text-gray-600 border-gray-200 ring-gray-100' }
};

const MovementSkeletonStack: React.FC<{ count?: number }> = ({ count = 3 }) => (
    <div className="space-y-2" aria-hidden="true">
        {Array.from({ length: count }).map((_, index) => (
            <div key={index} className="flex gap-3 rounded-xl border border-slate-200 bg-white p-2.5">
                <div className="h-16 w-16 shrink-0 animate-pulse rounded-lg bg-slate-100" />
                <div className="min-w-0 flex-1 space-y-2 pt-1">
                    <div className="h-3 w-2/3 animate-pulse rounded-full bg-slate-200" />
                    <div className="h-2.5 w-1/2 animate-pulse rounded-full bg-slate-100" />
                </div>
            </div>
        ))}
    </div>
);

type PrintSelectorType = 'technician' | 'preparation' | 'aggregated' | 'labels' | 'assembly' | 'stagePdf';

type PrintSelectorState = {
    isOpen: boolean;
    type: PrintSelectorType | '';
    batches: EnhancedProductionBatch[];
    stageMeta?: { stageId: ProductionStage; stageName: string };
};
type ProductionQuickPickEntry = {
    order: Order;
    batchesCount: number;
    totalQty: number;
    readyQty: number;
    inProgressQty: number;
    latestUpdate: number;
    stageBreakdown: Record<string, number>; // stage -> quantity
    /** Quantity paused (Σε Αναμονή) per stage — subset of stageBreakdown */
    onHoldByStage: Record<string, number>;
};

type AssemblyOrderCandidate = {
    order: Order;
    rows: AssemblyPrintRow[];
    assemblySkuCount: number;
    totalAssemblyQty: number;
    stageBreakdown: Partial<Record<ProductionStage, number>>;
    polishingPendingQty: number;
    polishingActiveQty: number;
};

// Alias used before the enrichment fields were added, kept for compatibility
type EnrichedAssemblyCandidate = AssemblyOrderCandidate;

// ── DesktopSettingStoneModal ─────────────────────────────────────────────────
const DesktopSettingStoneModal: React.FC<{
    batches: Array<ProductionBatch & { product_details?: Product; customer_name?: string }>;
    orders: Order[];
    allProducts: Product[];
    allMaterials: Material[];
    onClose: () => void;
}> = ({ batches, orders, allProducts, allMaterials, onClose }) => {
    const settingBatches = batches.filter(b => b.current_stage === ProductionStage.Setting);

    const orderGroups = useMemo(() => {
        const map = new Map<string, typeof settingBatches>();
        settingBatches.forEach(b => {
            const key = b.order_id || '__none__';
            const arr = map.get(key) || [];
            arr.push(b);
            map.set(key, arr);
        });
        return map;
    }, [settingBatches]);

    const orderList = useMemo(() =>
        Array.from(orderGroups.entries()).map(([key, bs]) => {
            const order = key !== '__none__' ? orders.find(o => o.id === key) : null;
            return {
                key,
                orderId: key !== '__none__' ? key : null,
                customerName: (order ? getOrderCustomerName(order) : '') || (bs[0] as any)?.customer_name || 'Χωρίς Πελάτη',
                batchCount: bs.length,
            };
        }), [orderGroups, orders]);

    const [selectedOrderKey, setSelectedOrderKey] = useState<string | null>(
        () => orderGroups.size === 1 ? Array.from(orderGroups.keys())[0] : null
    );

    const stones = useMemo(() => {
        if (!selectedOrderKey) return [];
        const orderBatches = orderGroups.get(selectedOrderKey) || [];
        const stoneMap = new Map<string, { name: string; description?: string; quantity: number; unit: string }>();

        orderBatches.forEach(batch => {
            const product = allProducts.find(p => p.sku === batch.sku);
            if (!product) return;

            let hasRecipeStones = false;
            product.recipe.forEach(item => {
                if (item.type !== 'raw') return;
                const mat = allMaterials.find(m => m.id === item.id);
                if (!mat || mat.type !== MaterialType.Stone) return;
                hasRecipeStones = true;
                const totalQty = item.quantity * batch.quantity;
                const existing = stoneMap.get(mat.id);
                if (existing) existing.quantity += totalQty;
                else stoneMap.set(mat.id, { name: mat.name, description: mat.description, quantity: totalQty, unit: mat.unit || 'τεμ' });
            });

            if (!hasRecipeStones) {
                const { stone } = getVariantComponents(batch.variant_suffix || '', product.gender, product);
                if (stone.code) {
                    const sfxKey = `sfx_${stone.code}_${stone.name}`;
                    const existing = stoneMap.get(sfxKey);
                    if (existing) existing.quantity += batch.quantity;
                    else stoneMap.set(sfxKey, { name: stone.name || stone.code, quantity: batch.quantity, unit: 'τεμ' });
                }
            }
        });
        return Array.from(stoneMap.values()).sort((a, b) => b.quantity - a.quantity);
    }, [selectedOrderKey, orderGroups, allProducts, allMaterials]);

    const selectedBatches = selectedOrderKey ? (orderGroups.get(selectedOrderKey) || []) : [];
    const selectedOrderInfo = orderList.find(o => o.key === selectedOrderKey);

    return (
        <ProductionDialog
            layer="z-200"
            size="h-[80vh] max-w-4xl"
            icon={Gem}
            title="Πέτρες Καρφωτή"
            description={`${formatCount(settingBatches.length, 'παρτίδα', 'παρτίδες')} στο στάδιο Καρφωτής`}
            onClose={onClose}
            closeOnBackdrop
        >
            <div className="flex min-h-0 flex-1">
                <div role="group" aria-label="Παραγγελίες" className="custom-scrollbar w-64 shrink-0 overflow-y-auto border-r border-slate-200 bg-slate-50 p-2">
                    {orderList.map(order => {
                        const active = selectedOrderKey === order.key;
                        return (
                            <button
                                key={order.key}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setSelectedOrderKey(order.key)}
                                className={`w-full rounded-xl border-l-2 px-3 py-2.5 text-left transition-colors ${active ? 'border-laurel-500 bg-white' : 'border-transparent hover:bg-slate-200/50'}`}
                            >
                                <span className="block text-sm font-semibold leading-tight text-slate-900">{order.customerName}</span>
                                <span className="mt-0.5 flex justify-between gap-2 text-xs text-slate-500">
                                    <span className="font-mono">{order.orderId ? `#${formatOrderId(order.orderId)}` : ''}</span>
                                    <span className="tabular-nums">{formatCount(order.batchCount, 'παρτίδα', 'παρτίδες')}</span>
                                </span>
                            </button>
                        );
                    })}
                    {orderList.length === 0 && (
                        <p className="px-3 py-8 text-center text-sm text-slate-500">Κανένα στάδιο Καρφωτή</p>
                    )}
                </div>

                <div className="custom-scrollbar min-w-0 flex-1 overflow-y-auto p-5">
                    {!selectedOrderKey ? (
                        <EmptyState icon={Gem} variant="plain" title="Επιλέξτε παραγγελία για να δείτε τις πέτρες" className="h-full" />
                    ) : (
                        <div className="space-y-6">
                            <section>
                                <h3 className="text-sm font-semibold text-slate-900">Απαιτούμενες πέτρες</h3>
                                {stones.length > 0 ? (
                                    <ul className="mt-2 divide-y divide-slate-100 border-y border-slate-100">
                                        {stones.map((stone, i) => (
                                            <li key={i} className="flex items-center justify-between gap-4 py-2.5">
                                                <div className="min-w-0">
                                                    <p className="text-sm font-medium text-slate-900">{stone.name}</p>
                                                    {stone.description && <p className="text-xs text-slate-500">{stone.description}</p>}
                                                </div>
                                                <p className="shrink-0 text-2xl font-semibold leading-none tabular-nums text-slate-900">
                                                    {formatNumber(stone.quantity)} <span className="text-xs font-medium text-slate-500">{stone.unit}</span>
                                                </p>
                                            </li>
                                        ))}
                                    </ul>
                                ) : (
                                    <p className="mt-2 rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800">
                                        Δεν βρέθηκαν πέτρες στη Λίστα Υλικών για αυτή την παραγγελία.
                                    </p>
                                )}
                            </section>
                            <section>
                                <h3 className="text-sm font-semibold text-slate-900">
                                    Παρτίδες <span className="font-normal text-slate-500">{selectedOrderInfo?.customerName}</span>
                                </h3>
                                <ul className="mt-2 grid grid-cols-1 gap-x-6 md:grid-cols-2">
                                    {selectedBatches.map(b => (
                                        <li key={b.id} className="flex items-center justify-between gap-3 border-b border-slate-100 py-2">
                                            <span className="flex min-w-0 items-baseline gap-2">
                                                <SkuColorizedText sku={b.sku} suffix={b.variant_suffix || ''} gender={(b as any).product_details?.gender} className="text-sm" masterClassName="text-slate-900" />
                                                {b.size_info && <span className="shrink-0 text-xs text-slate-500">{b.size_info}</span>}
                                            </span>
                                            <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-700">{formatNumber(b.quantity)} τμχ</span>
                                        </li>
                                    ))}
                                </ul>
                            </section>
                        </div>
                    )}
                </div>
            </div>
        </ProductionDialog>
    );
};

const PrintSelectorModal = ({ isOpen, onClose, onConfirm, batches, title, type, stageMeta, labelSortMode, onLabelSortModeChange, showPolishingSubstages }: {
    isOpen: boolean,
    onClose: () => void,
    onConfirm: (selected: ProductionBatch[]) => void,
    batches: (ProductionBatch & { customer_name?: string })[],
    title: string,
    type?: PrintSelectorType | '',
    stageMeta?: { stageId: ProductionStage; stageName: string },
    labelSortMode?: LabelPrintSortMode,
    onLabelSortModeChange?: (mode: LabelPrintSortMode) => void,
    showPolishingSubstages?: boolean,
}) => {
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set(batches.map(b => b.id)));
    const [searchTerm, setSearchTerm] = useState('');
    const [substageFilter, setSubstageFilter] = useState<'all' | 'pending' | 'active'>('all');
    const [orderScopeFilter, setOrderScopeFilter] = useState<'all' | 'withOrder' | 'noOrder'>('all');

    useEffect(() => {
        if (isOpen) {
            setSelectedIds(new Set(batches.map(b => b.id)));
            setSearchTerm('');
            setSubstageFilter('all');
            setOrderScopeFilter('all');
        }
    }, [isOpen, batches]);

    // When sub-stage filter changes, auto-select only batches in that sub-stage
    const applySubstageFilter = (filter: 'all' | 'pending' | 'active') => {
        setSubstageFilter(filter);
        if (filter === 'all') {
            setSelectedIds(new Set(batches.map(b => b.id)));
        } else {
            const isPending = filter === 'pending';
            setSelectedIds(new Set(
                batches.filter(b => !!b.pending_dispatch === isPending).map(b => b.id)
            ));
        }
    };

    const pendingCount = showPolishingSubstages ? batches.filter(b => b.pending_dispatch).length : 0;
    const activeCount  = showPolishingSubstages ? batches.filter(b => !b.pending_dispatch).length : 0;

    const showOrderScopeFilters = type === 'aggregated' || type === 'preparation';
    const withOrderCount = showOrderScopeFilters ? batches.filter(b => !!b.order_id).length : 0;
    const noOrderCount = showOrderScopeFilters ? batches.filter(b => !b.order_id).length : 0;

    const applyOrderScopeFilter = (filter: 'all' | 'withOrder' | 'noOrder') => {
        setOrderScopeFilter(filter);
        if (filter === 'all') {
            setSelectedIds(new Set(batches.map(b => b.id)));
            return;
        }
        const wantWithOrder = filter === 'withOrder';
        setSelectedIds(new Set(
            batches
                .filter(b => (!!b.order_id) === wantWithOrder)
                .map(b => b.id)
        ));
    };

    const visibleBatches = useMemo(() => {
        let list = batches;

        if (showPolishingSubstages && substageFilter !== 'all') {
            const isPending = substageFilter === 'pending';
            list = list.filter(b => !!b.pending_dispatch === isPending);
        }

        if (showOrderScopeFilters && orderScopeFilter !== 'all') {
            const wantWithOrder = orderScopeFilter === 'withOrder';
            list = list.filter(b => (!!b.order_id) === wantWithOrder);
        }

        return list;
    }, [batches, showPolishingSubstages, substageFilter, showOrderScopeFilters, orderScopeFilter]);

    const groupedBatches = useMemo(() => {
        const groups: Record<string, { name: string, items: typeof batches }> = {};

        visibleBatches.forEach(b => {
            const key = b.order_id || 'no_order';
            if (!groups[key]) {
                groups[key] = {
                    name: b.customer_name ? `${b.customer_name} (#${formatOrderId(b.order_id)})` : (b.order_id ? `Παραγγελία #${formatOrderId(b.order_id)}` : 'Χωρίς Εντολή'),
                    items: []
                };
            }
            groups[key].items.push(b);
        });

        Object.values(groups).forEach(g => {
            g.items.sort(compareBatchesBySkuAscending);
        });

        return Object.entries(groups)
            .sort((a, b) => b[1].items.length - a[1].items.length)
            .filter(([_, group]) => {
                if (!searchTerm.trim()) return true;
                const term = searchTerm.trim().toLowerCase();
                if (group.name.toLowerCase().includes(term)) return true;
                return group.items.some(i =>
                    (i.sku + (i.variant_suffix || '')).toLowerCase().includes(term) ||
                    (i.size_info || '').toLowerCase().includes(term)
                );
            });
    }, [visibleBatches, searchTerm]);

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

    const toggleAll = () => {
        if (selectedIds.size === visibleBatches.length) {
            setSelectedIds(new Set());
        } else {
            setSelectedIds(new Set(visibleBatches.map(b => b.id)));
        }
    };

    const handleConfirm = () => {
        const selected = batches.filter(b => selectedIds.has(b.id));
        onConfirm(selected);
        onClose();
    };

    if (!isOpen) return null;

    const allVisibleSelected = selectedIds.size === visibleBatches.length && visibleBatches.length > 0;

    return (
        <ProductionDialog
            layer="z-230"
            size="h-[88vh] max-w-2xl"
            icon={Printer}
            title={title}
            description="Επιλέξτε παρτίδες για εκτύπωση"
            onClose={onClose}
            footer={(
                <>
                    <span className="mr-auto text-sm tabular-nums text-slate-600">
                        {selectedIds.size} / {formatCount(visibleBatches.length, 'παρτίδα', 'παρτίδες')} επιλεγμένες
                    </span>
                    <Button onClick={onClose}>Ακύρωση</Button>
                    <Button variant="primary" icon={Printer} onClick={handleConfirm} disabled={selectedIds.size === 0}>
                        Εκτύπωση ({selectedIds.size})
                    </Button>
                </>
            )}
        >
            <div className="shrink-0 space-y-3 border-b border-slate-200 px-5 py-3">
                <div className="flex items-center gap-2">
                    <SearchField value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση παρτίδων" placeholder="Εντολή, πελάτης ή SKU" className="flex-1" />
                    <Button icon={allVisibleSelected ? Square : CheckSquare} onClick={toggleAll}>
                        {allVisibleSelected ? 'Αποεπιλογή' : 'Επιλογή όλων'}
                    </Button>
                </div>

                {/* Polishing sub-stage filter (Τεχνίτης only) */}
                {showPolishingSubstages && (
                    <SegmentedControl
                        size="sm"
                        label="Φίλτρο υπο-σταδίου"
                        value={substageFilter}
                        onChange={applySubstageFilter}
                        options={[
                            { value: 'all' as const, label: 'Όλα', count: batches.length },
                            ...(pendingCount > 0 ? [{ value: 'pending' as const, label: 'Εκκρεμεί αποστολή', count: pendingCount }] : []),
                            ...(activeCount > 0 ? [{ value: 'active' as const, label: 'Στον Τεχνίτη', count: activeCount }] : []),
                        ]}
                    />
                )}

                {/* Order scope filter (Συγκεντρωτική / Προετοιμασία) */}
                {showOrderScopeFilters && (
                    <SegmentedControl
                        size="sm"
                        label="Φίλτρο εντολής"
                        value={orderScopeFilter}
                        onChange={applyOrderScopeFilter}
                        options={[
                            { value: 'all' as const, label: 'Όλες', count: batches.length },
                            ...(withOrderCount > 0 ? [{ value: 'withOrder' as const, label: 'Με εντολή', count: withOrderCount }] : []),
                            ...(noOrderCount > 0 ? [{ value: 'noOrder' as const, label: 'Χωρίς εντολή', count: noOrderCount }] : []),
                        ]}
                    />
                )}

                {/* Label sort mode (only for label print) */}
                {labelSortMode && onLabelSortModeChange && (
                    <div className="flex flex-wrap items-center gap-3">
                        <span className="text-xs font-medium text-slate-600">Σειρά ετικετών</span>
                        <SegmentedControl
                            size="sm"
                            label="Τρόπος εκτύπωσης ετικετών"
                            value={labelSortMode}
                            onChange={(mode) => onLabelSortModeChange(mode)}
                            options={[
                                { value: 'as_sent', label: 'Όπως στάλθηκαν' },
                                { value: 'customer', label: 'Ανά πελάτη' },
                            ]}
                        />
                    </div>
                )}
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pb-2">
                {groupedBatches.map(([key, group]) => {
                    const allSelected = group.items.every(b => selectedIds.has(b.id));
                    const someSelected = group.items.some(b => selectedIds.has(b.id));

                    return (
                        <section key={key}>
                            <button
                                type="button"
                                aria-pressed={allSelected}
                                className="sticky top-0 z-10 flex w-full items-center gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2.5 text-left transition-colors hover:bg-slate-100"
                                onClick={() => toggleGroup(group.items.map(b => b.id))}
                            >
                                <SelectionBox checked={allSelected} partial={someSelected} />
                                <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{group.name}</span>
                                <span className="shrink-0 text-xs tabular-nums text-slate-500">
                                    {formatCount(group.items.length, 'παρτίδα', 'παρτίδες')} · {formatCount(group.items.reduce((s, b) => s + b.quantity, 0), 'τεμάχιο', 'τεμάχια')}
                                </span>
                            </button>
                            {group.items.map(item => {
                                const selected = selectedIds.has(item.id);
                                return (
                                    <button
                                        key={item.id}
                                        type="button"
                                        aria-pressed={selected}
                                        onClick={() => toggleBatch(item.id)}
                                        className="flex w-full items-center gap-3 border-b border-slate-100 py-2 pl-8 pr-5 text-left transition-colors last:border-b-0 hover:bg-slate-50"
                                    >
                                        <SelectionBox checked={selected} />
                                        <span className="font-mono text-sm font-semibold text-slate-900">{item.sku}{item.variant_suffix}</span>
                                        {item.size_info && <span className="shrink-0 text-xs text-slate-500">{item.size_info}</span>}
                                        {showPolishingSubstages && (
                                            <span className="shrink-0 text-xs text-slate-500">{item.pending_dispatch ? 'Εκκρεμεί αποστολή' : 'Στον Τεχνίτη'}</span>
                                        )}
                                        <span className="ml-auto shrink-0 text-sm font-semibold tabular-nums text-slate-700">×{formatNumber(item.quantity)}</span>
                                    </button>
                                );
                            })}
                        </section>
                    );
                })}
                {groupedBatches.length === 0 && (
                    <p className="px-5 py-12 text-center text-sm text-slate-500">Δεν βρέθηκαν παρτίδες.</p>
                )}
            </div>
        </ProductionDialog>
    );
};

const QuickProductionPickerModal = ({
    isOpen,
    onClose,
    entries,
    onSelect
}: {
    isOpen: boolean;
    onClose: () => void;
    entries: ProductionQuickPickEntry[];
    onSelect: (order: Order) => void;
}) => {
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        if (isOpen) setSearchTerm('');
    }, [isOpen]);

    const filteredEntries = useMemo(() => {
        const term = searchTerm.trim().toLowerCase();
        if (!term) return entries;
        return entries.filter(entry =>
            (getOrderCustomerName(entry.order) + ' ' + entry.order.customer_name).toLowerCase().includes(term) ||
            entry.order.id.toLowerCase().includes(term)
        );
    }, [entries, searchTerm]);

    if (!isOpen) return null;

    return (
        <ProductionDialog
            layer="z-220"
            size="h-[85vh] max-w-3xl"
            icon={Factory}
            title="Γρήγορη διαχείριση παραγωγής"
            description="Επιλέξτε εντολή για να δείτε τις παρτίδες ανά στάδιο."
            onClose={onClose}
        >
            <div className="shrink-0 border-b border-slate-200 px-5 py-3">
                <SearchField value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση εντολής" placeholder="Πελάτης ή αριθμός εντολής" autoFocus />
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                {filteredEntries.map(entry => {
                    const activeStages = STAGES.filter(stage => entry.stageBreakdown[stage.id] > 0);
                    return (
                        <button
                            key={entry.order.id}
                            type="button"
                            onClick={() => {
                                onSelect(entry.order);
                            }}
                            className="group flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-slate-50"
                        >
                            <span className="min-w-0 flex-1">
                                <span className="flex items-baseline justify-between gap-3">
                                    <span className="min-w-0 wrap-break-word text-sm font-semibold text-slate-900"><OrderCustomerName order={entry.order} /></span>
                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatNumber(entry.totalQty)} τμχ</span>
                                </span>
                                <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-slate-500">
                                    <span className="font-mono">#{formatOrderId(entry.order.id)}</span>
                                    <span className="tabular-nums">
                                        {formatCount(entry.batchesCount, 'παρτίδα', 'παρτίδες')} · {formatNumber(entry.inProgressQty)} σε ροή
                                        {entry.readyQty > 0 && <span className="font-medium text-emerald-700"> · {formatNumber(entry.readyQty)} έτοιμα</span>}
                                    </span>
                                </span>

                                {entry.totalQty > 0 && (
                                    <span className="mt-2.5 flex h-2 overflow-hidden rounded-full bg-slate-100" title="Κατανομή ποσοτήτων ανά στάδιο παραγωγής">
                                        {activeStages.map(stage => {
                                            const qty = entry.stageBreakdown[stage.id] || 0;
                                            const pct = (qty / entry.totalQty) * 100;
                                            const onHoldQty = entry.onHoldByStage[stage.id] || 0;
                                            const activeQty = Math.max(0, qty - onHoldQty);
                                            const stageTitle =
                                                onHoldQty > 0
                                                    ? `${stage.label}: ${formatNumber(qty)} τμχ (${formatNumber(Math.round(pct))}%) — ${formatNumber(onHoldQty)} σε αναμονή`
                                                    : `${stage.label}: ${formatNumber(qty)} τμχ (${formatNumber(Math.round(pct))}%)`;
                                            return (
                                                <span key={stage.id} className="flex h-full min-w-0 border-r border-white last:border-r-0" style={{ width: `${pct}%` }} title={stageTitle}>
                                                    {activeQty > 0 && <span className={`h-full min-w-0 bg-${stage.color}-500`} style={{ flex: `${activeQty} 1 0%` }} />}
                                                    {onHoldQty > 0 && <span className="h-full min-w-0 bg-amber-400" style={{ flex: `${onHoldQty} 1 0%` }} />}
                                                </span>
                                            );
                                        })}
                                    </span>
                                )}
                                <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                                    {activeStages.map(stage => {
                                        const onHoldQty = entry.onHoldByStage[stage.id] || 0;
                                        return (
                                            <span key={stage.id} className="inline-flex items-center gap-1.5">
                                                <span className={`h-2 w-2 rounded-full bg-${stage.color}-500`} aria-hidden />
                                                {stage.label} <span className="font-semibold tabular-nums text-slate-900">{formatNumber(entry.stageBreakdown[stage.id])}</span>
                                                {onHoldQty > 0 && <span className="font-medium text-amber-800">({formatNumber(onHoldQty)} σε αναμονή)</span>}
                                            </span>
                                        );
                                    })}
                                </span>
                            </span>
                            <ChevronRight size={18} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" aria-hidden />
                        </button>
                    );
                })}
                {filteredEntries.length === 0 && (
                    <p className="px-5 py-12 text-center text-sm text-slate-500">Δεν βρέθηκαν πελάτες σε παραγωγή.</p>
                )}
            </div>
        </ProductionDialog>
    );
};

const AssemblyOrderSelectorModal = ({
    isOpen,
    onClose,
    candidates,
    onConfirm
}: {
    isOpen: boolean;
    onClose: () => void;
    candidates: AssemblyOrderCandidate[];
    onConfirm: (
        selectedOrderIds: string[],
        stageFilter: ProductionStage[] | null,
        opts: { includeInProduction: boolean; includeNotInProduction: boolean }
    ) => void;
}) => {
    const ASSEMBLY_STAGE_CFG: Array<{ id: ProductionStage; shortLabel: string; dotColor: string }> = [
        { id: ProductionStage.AwaitingDelivery, shortLabel: 'Αναμονή', dotColor: 'bg-indigo-500' },
        { id: ProductionStage.Waxing, shortLabel: 'Διαλογή', dotColor: 'bg-slate-500' },
        { id: ProductionStage.Casting, shortLabel: 'Χυτήριο', dotColor: 'bg-orange-500' },
        { id: ProductionStage.Setting, shortLabel: 'Καρφωτής', dotColor: 'bg-purple-500' },
        { id: ProductionStage.Polishing, shortLabel: 'Τεχνίτης', dotColor: 'bg-blue-500' },
        { id: ProductionStage.Assembly, shortLabel: 'Συναρμολόγηση', dotColor: 'bg-pink-500' },
        { id: ProductionStage.Labeling, shortLabel: 'Καρτελάκια', dotColor: 'bg-yellow-500' },
        { id: ProductionStage.Ready, shortLabel: 'Έτοιμα', dotColor: 'bg-emerald-500' },
    ];

    const [searchTerm, setSearchTerm] = useState('');
    const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set(candidates.map(c => c.order.id)));
    const [activeStageFilter, setActiveStageFilter] = useState<Set<ProductionStage>>(new Set());
    const [includeInProduction, setIncludeInProduction] = useState(true);
    const [includeNotInProduction, setIncludeNotInProduction] = useState(true);

    useEffect(() => {
        if (!isOpen) return;
        setSearchTerm('');
        setActiveStageFilter(new Set());
        setSelectedOrderIds(new Set(candidates.map(c => c.order.id)));
        setIncludeInProduction(true);
        setIncludeNotInProduction(true);
    }, [isOpen, candidates]);

    // Stage counts across all candidates (for the filter bar pills).
    // Ready is counted separately — it's opt-in only and not part of "Όλα".
    const stageTotals = useMemo(() => {
        const totals: Partial<Record<ProductionStage, number>> = {};
        candidates.forEach(c => {
            ASSEMBLY_STAGE_CFG.forEach(cfg => {
                const qty = c.stageBreakdown[cfg.id] || 0;
                if (qty > 0) totals[cfg.id] = (totals[cfg.id] || 0) + qty;
            });
        });
        return totals;
    }, [candidates]);

    // Non-ready stages vs the special Ready opt-in pill
    const MAIN_STAGE_CFG = ASSEMBLY_STAGE_CFG.filter(c => c.id !== ProductionStage.Ready);

    const filteredCandidates = useMemo(() => {
        let result = candidates;
        if (activeStageFilter.size > 0) {
            result = result.filter(c =>
                Array.from(activeStageFilter).some(stage => (c.stageBreakdown[stage] || 0) > 0)
            );
        }
        const term = searchTerm.trim().toLowerCase();
        if (term) {
            result = result.filter(c =>
                (getOrderCustomerName(c.order) + ' ' + c.order.customer_name).toLowerCase().includes(term) ||
                c.order.id.toLowerCase().includes(term)
            );
        }
        return result;
    }, [candidates, activeStageFilter, searchTerm]);

    const visibleIds = filteredCandidates.map(c => c.order.id);
    const allVisibleSelected = visibleIds.length > 0 && visibleIds.every(id => selectedOrderIds.has(id));

    const toggleAllVisible = () => {
        const next = new Set(selectedOrderIds);
        if (allVisibleSelected) {
            visibleIds.forEach(id => next.delete(id));
        } else {
            visibleIds.forEach(id => next.add(id));
        }
        setSelectedOrderIds(next);
    };

    const toggleOrder = (orderId: string) => {
        const next = new Set(selectedOrderIds);
        if (next.has(orderId)) next.delete(orderId);
        else next.add(orderId);
        setSelectedOrderIds(next);
    };

    const toggleStageFilter = (stageId: ProductionStage) => {
        const next = new Set(activeStageFilter);
        if (next.has(stageId)) next.delete(stageId);
        else next.add(stageId);
        setActiveStageFilter(next);
    };

    const selectedCount = selectedOrderIds.size;
    const stageFilterArray = activeStageFilter.size > 0 ? Array.from(activeStageFilter) : null;

    if (!isOpen) return null;

    return (
        <ProductionDialog
            layer="z-230"
            size="h-[90vh] max-w-3xl"
            icon={Layers}
            title="Εκτύπωση συναρμολόγησης"
            description="Επιλέξτε εντολές και, αν χρειάζεται, στάδια παραγωγής."
            onClose={onClose}
            footer={(
                <>
                    <span className="mr-auto text-sm tabular-nums text-slate-600">{formatNumber(selectedCount)} επιλεγμένες εντολές</span>
                    <Button onClick={onClose}>Ακύρωση</Button>
                    <Button
                        variant="primary"
                        icon={Printer}
                        onClick={() => {
                            onConfirm(
                                Array.from(selectedOrderIds),
                                stageFilterArray,
                                { includeInProduction, includeNotInProduction }
                            );
                            onClose();
                        }}
                        disabled={selectedCount === 0 || (!includeInProduction && !includeNotInProduction)}
                    >
                        {activeStageFilter.size > 0 ? 'Εκτύπωση επιλεγμένων σταδίων' : 'Εκτύπωση'} ({formatNumber(selectedCount)})
                    </Button>
                </>
            )}
        >
            <div className="shrink-0 space-y-3 border-b border-slate-200 px-5 py-3">
                <div role="group" aria-label="Φίλτρο σταδίου">
                    <div className="flex flex-wrap items-center gap-1.5">
                        {/* "Όλα" = all non-ready stages (ready is always opt-in) */}
                        <FilterChip active={activeStageFilter.size === 0} onClick={() => setActiveStageFilter(new Set())}>Όλα εκτός Έτοιμων</FilterChip>
                        {MAIN_STAGE_CFG.map(cfg => {
                            const total = stageTotals[cfg.id] || 0;
                            if (total === 0) return null;
                            return (
                                <FilterChip key={cfg.id} active={activeStageFilter.has(cfg.id)} dot={cfg.dotColor} count={total} onClick={() => toggleStageFilter(cfg.id)}>
                                    {cfg.shortLabel}
                                </FilterChip>
                            );
                        })}
                        {(stageTotals[ProductionStage.Ready] || 0) > 0 && (
                            <span title={'Τα Έτοιμα δεν περιλαμβάνονται στο "Όλα" — επιλέξτε ρητά αν θέλετε να εκτυπωθούν'}>
                                <FilterChip
                                    active={activeStageFilter.has(ProductionStage.Ready)}
                                    dot="bg-emerald-500"
                                    count={stageTotals[ProductionStage.Ready]}
                                    onClick={() => toggleStageFilter(ProductionStage.Ready)}
                                    className="border-dashed"
                                >
                                    Έτοιμα
                                </FilterChip>
                            </span>
                        )}
                    </div>
                    <p className="mt-1.5 text-xs text-slate-500">
                        {activeStageFilter.size > 0
                            ? 'Εκτύπωση μόνο παρτίδων στα επιλεγμένα στάδια.'
                            : 'Εκτυπώνεται το σύνολο της παραγγελίας μείον τα έτοιμα.'}
                    </p>
                </div>

                <div role="group" aria-label="Περιεχόμενο εκτύπωσης" className="flex flex-wrap items-center gap-1.5">
                    <span className="mr-1 text-xs font-medium text-slate-600">Περιλαμβάνει</span>
                    <span title="Περιλαμβάνει ποσότητες που έχουν ήδη παρτίδες (σε στάδια εκτός Έτοιμων)">
                        <FilterChip active={includeInProduction} onClick={() => setIncludeInProduction(v => !v)} icon={includeInProduction ? Check : undefined}>Σε παραγωγή</FilterChip>
                    </span>
                    <span title="Περιλαμβάνει ποσότητες που υπάρχουν στην εντολή αλλά δεν έχουν ακόμη παρτίδες σε παραγωγή">
                        <FilterChip active={includeNotInProduction} onClick={() => setIncludeNotInProduction(v => !v)} icon={includeNotInProduction ? Check : undefined}>Εκτός παραγωγής</FilterChip>
                    </span>
                </div>

                <div className="flex items-center gap-2">
                    <SearchField value={searchTerm} onChange={setSearchTerm} label="Αναζήτηση εντολής" placeholder="Πελάτης ή αριθμός εντολής" className="flex-1" />
                    <Button icon={allVisibleSelected ? Square : CheckSquare} onClick={toggleAllVisible}>
                        {allVisibleSelected ? 'Αποεπιλογή' : 'Επιλογή όλων'}
                    </Button>
                </div>
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                {filteredCandidates.map((candidate) => {
                    const selected = selectedOrderIds.has(candidate.order.id);
                    const activeStages = ASSEMBLY_STAGE_CFG.filter(cfg => (candidate.stageBreakdown[cfg.id] || 0) > 0);
                    const filteredQty = Array.from(activeStageFilter).reduce((sum, s) => sum + (candidate.stageBreakdown[s] || 0), 0);
                    return (
                        <button
                            key={candidate.order.id}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => toggleOrder(candidate.order.id)}
                            className={`flex w-full items-start gap-3 px-5 py-3.5 text-left transition-colors ${selected ? 'bg-laurel-50/60 hover:bg-laurel-50' : 'hover:bg-slate-50'}`}
                        >
                            <SelectionBox checked={selected} />
                            <span className="min-w-0 flex-1">
                                <span className="flex items-baseline justify-between gap-3">
                                    <span className="min-w-0 wrap-break-word text-sm font-semibold text-slate-900"><OrderCustomerName order={candidate.order} /></span>
                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatNumber(candidate.totalAssemblyQty)} τεμ. εκκρεμούν</span>
                                </span>
                                <span className="mt-0.5 flex items-baseline justify-between gap-3 text-xs text-slate-500">
                                    <span className="font-mono">#{formatOrderId(candidate.order.id)}</span>
                                    <span className="tabular-nums">
                                        {formatNumber(candidate.assemblySkuCount)} κωδ. συναρμ.
                                        {filteredQty > 0 && <span className="font-medium text-slate-700"> · {formatNumber(filteredQty)} τμχ στα επιλεγμένα στάδια</span>}
                                    </span>
                                </span>
                                {activeStages.length > 0 && (
                                    <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
                                        {activeStages.map(cfg => {
                                            const isFilteredStage = activeStageFilter.has(cfg.id);
                                            const isReady = cfg.id === ProductionStage.Ready;
                                            return (
                                                <span key={cfg.id} className={`inline-flex items-center gap-1.5 ${isFilteredStage ? 'font-semibold text-slate-900' : ''}`}>
                                                    <span className={`h-2 w-2 rounded-full ${cfg.dotColor}`} aria-hidden />
                                                    {cfg.shortLabel}
                                                    <span className="font-semibold tabular-nums text-slate-900">{formatNumber(candidate.stageBreakdown[cfg.id] || 0)}</span>
                                                    {/* Ready is opt-in: say so when it is not explicitly selected */}
                                                    {isReady && !isFilteredStage && <span className="text-slate-500">(δεν εκτυπώνεται)</span>}
                                                    {cfg.id === ProductionStage.Polishing && (candidate.polishingPendingQty > 0 || candidate.polishingActiveQty > 0) && (
                                                        <span className="font-normal text-slate-500">
                                                            (εκκρεμεί {formatNumber(candidate.polishingPendingQty)}, ενεργό {formatNumber(candidate.polishingActiveQty)})
                                                        </span>
                                                    )}
                                                </span>
                                            );
                                        })}
                                    </span>
                                )}
                            </span>
                        </button>
                    );
                })}
                {filteredCandidates.length === 0 && (
                    <p className="px-5 py-12 text-center text-sm text-slate-500">
                        {activeStageFilter.size > 0
                            ? 'Καμία εντολή με παρτίδες στα επιλεγμένα στάδια.'
                            : 'Δεν βρέθηκαν επιλέξιμες εντολές.'}
                    </p>
                )}
            </div>
        </ProductionDialog>
    );
};

const EditBatchNoteModal = ({ batch, onClose, onSave, isProcessing }: { batch: ProductionBatch, onClose: () => void, onSave: (notes: string) => void, isProcessing: boolean }) => {
    const [note, setNote] = useState(batch.notes || '');
    useRestartDraft('Εργασία παραγωγής', { note }, { busy: isProcessing });

    return (
        <ProductionDialog
            layer="z-250"
            size="max-w-md"
            icon={StickyNote}
            title="Σημειώσεις παρτίδας"
            description={<span className="font-mono">{batch.sku}{batch.variant_suffix}</span>}
            onClose={onClose}
            dirty={isProcessing || note !== (batch.notes || '')}
            footer={(
                <>
                    <Button onClick={onClose}>Άκυρο</Button>
                    <Button variant="primary" icon={isProcessing ? undefined : Save} onClick={() => onSave(note)} disabled={isProcessing}>
                        {isProcessing ? <Spinner size={16} /> : null} Αποθήκευση
                    </Button>
                </>
            )}
        >
            <div className="p-5">
                <Field label="Οδηγίες ή παρατηρήσεις">
                    <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className={`${INPUT} h-36 resize-none`}
                        placeholder="Γράψτε εδώ..."
                        autoFocus
                    />
                </Field>
            </div>
        </ProductionDialog>
    );
};

const BulkNoteModal = ({ count, onClose, onSave, isProcessing }: { count: number, onClose: () => void, onSave: (notes: string) => void, isProcessing: boolean }) => {
    const [note, setNote] = useState('');
    useRestartDraft('Εργασία παραγωγής', { note }, { busy: isProcessing });

    return (
        <ProductionDialog
            layer="z-350"
            size="max-w-md"
            icon={StickyNote}
            title="Μαζική σημείωση"
            description={`Σε ${formatNumber(count)} επιλεγμένες παρτίδες`}
            onClose={onClose}
            dirty={isProcessing || note !== ''}
            footer={(
                <>
                    <Button onClick={onClose}>Άκυρο</Button>
                    <Button variant="primary" icon={isProcessing ? undefined : Save} onClick={() => onSave(note)} disabled={isProcessing}>
                        {isProcessing ? <Spinner size={16} /> : null} Αποθήκευση
                    </Button>
                </>
            )}
        >
            <div className="space-y-4 p-5">
                <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                    <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
                    Τυχόν υπάρχουσες σημειώσεις θα αντικατασταθούν.
                </p>
                <Field label="Σημείωση">
                    <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className={`${INPUT} h-32 resize-none`}
                        placeholder="Γράψτε εδώ..."
                        autoFocus
                    />
                </Field>
            </div>
        </ProductionDialog>
    );
};

const HoldBatchModal = ({ batch, onClose, onConfirm, isProcessing }: { batch: ProductionBatch, onClose: () => void, onConfirm: (reason: string) => void, isProcessing: boolean }) => {
    const [reason, setReason] = useState('');
    useRestartDraft('Εργασία παραγωγής', { reason });

    return (
        <ProductionDialog
            // Above the lists it can be opened from (inspector 210, quick management 220).
            layer="z-250"
            size="max-w-md"
            icon={PauseCircle}
            title="Θέση σε αναμονή"
            description={<span className="font-mono">{batch.sku}{batch.variant_suffix}</span>}
            onClose={onClose}
            dirty={isProcessing || reason !== ''}
            footer={(
                <>
                    <Button onClick={onClose}>Άκυρο</Button>
                    <Button variant="primary" icon={isProcessing ? undefined : PauseCircle} onClick={() => onConfirm(reason)} disabled={isProcessing || !reason.trim()}>
                        {isProcessing ? <Spinner size={16} /> : null} Σε αναμονή
                    </Button>
                </>
            )}
        >
            <div className="p-5">
                <Field label={`Γιατί σταματάει η παραγωγή του ${batch.sku};`}>
                    <textarea
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                        className={`${INPUT} h-32 resize-none`}
                        placeholder="π.χ. Έλλειψη εξαρτήματος, Σπασμένο λάστιχο..."
                        autoFocus
                    />
                </Field>
            </div>
        </ProductionDialog>
    );
};

const SplitBatchModal = ({ state, onClose, onConfirm, isProcessing }: { state: { batch: ProductionBatch, targetStage: ProductionStage, isReceive?: boolean }, onClose: () => void, onConfirm: (qty: number, targetStage: ProductionStage) => void, isProcessing: boolean }) => {
    const { batch, targetStage, isReceive } = state;
    const [quantity, setQuantity] = useState(batch.quantity);
    const [selectedTarget, setSelectedTarget] = useState<ProductionStage>(targetStage);
    useRestartDraft('Εργασία παραγωγής', { quantity, selectedTarget });

    const sourceStageInfo = STAGES.find(s => s.id === batch.current_stage)!;
    const selectedTargetInfo = STAGES.find(s => s.id === selectedTarget)!;

    const handleConfirmClick = () => {
        if (quantity > 0 && quantity <= batch.quantity) {
            onConfirm(quantity, selectedTarget);
        }
    };

    return (
        <ProductionDialog
            // Above the lists it can be opened from (inspector 210, quick management 220).
            layer="z-240"
            size="max-w-lg"
            icon={MoveRight}
            title={isReceive ? 'Παραλαβή τεμαχίων' : 'Μετακίνηση παρτίδας'}
            description={<span className="font-mono">{batch.sku}{batch.variant_suffix}</span>}
            onClose={onClose}
            busy={isProcessing}
            footer={(
                <>
                    <Button onClick={onClose} disabled={isProcessing}>Ακύρωση</Button>
                    <Button variant="primary" icon={isProcessing ? undefined : CheckCircle} onClick={handleConfirmClick} disabled={isProcessing}>
                        {isProcessing ? <Spinner size={16} /> : null}
                        {isProcessing ? 'Μετακίνηση...' : 'Επιβεβαίωση'}
                    </Button>
                </>
            )}
        >
            <div className="space-y-5 p-5">
                <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
                    <div className="min-w-0">
                        <p className="mb-1.5 text-xs font-semibold text-slate-600">Από</p>
                        <p className="flex min-h-10 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium text-slate-700">
                            <span className={`h-2 w-2 shrink-0 rounded-full bg-${sourceStageInfo.color}-500`} aria-hidden />
                            {sourceStageInfo.label}
                        </p>
                    </div>
                    <ArrowRight size={18} className="mb-3 text-slate-400" aria-hidden />
                    <div className="min-w-0">
                        <p className="mb-1.5 text-xs font-semibold text-slate-600">Προς</p>
                        {/* The target is fixed when receiving from a supplier. */}
                        {isReceive ? (
                            <p className="flex min-h-10 items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm font-medium text-slate-900">
                                <span className={`h-2 w-2 shrink-0 rounded-full bg-${selectedTargetInfo.color}-500`} aria-hidden />
                                {selectedTargetInfo.label}
                            </p>
                        ) : (
                            <div className="relative">
                                <span className={`pointer-events-none absolute left-3 top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-${selectedTargetInfo.color}-500`} aria-hidden />
                                <select
                                    aria-label="Στάδιο προορισμού"
                                    value={selectedTarget}
                                    onChange={(e) => setSelectedTarget(e.target.value as ProductionStage)}
                                    className={`${INPUT} h-10 cursor-pointer pl-7 font-medium`}
                                >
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
                            </div>
                        )}
                    </div>
                </div>

                <Field
                    label={isReceive ? 'Ποσότητα παραληφθέντων' : 'Ποσότητα για μετακίνηση'}
                    hint={isReceive
                        ? `Πόσα από τα ${formatNumber(batch.quantity)} τμχ παραδόθηκαν από τον προμηθευτή;`
                        : `Διαθέσιμα σε αυτή την παρτίδα: ${formatNumber(batch.quantity)}`}
                >
                    <input
                        type="number"
                        value={quantity}
                        onChange={(e) => {
                            const val = parseInt(e.target.value);
                            if (isNaN(val)) setQuantity(1);
                            else if (val > batch.quantity) setQuantity(batch.quantity);
                            else if (val < 1) setQuantity(1);
                            else setQuantity(val);
                        }}
                        className={`${INPUT} h-14 text-center text-2xl font-semibold tabular-nums`}
                        autoFocus
                        onKeyDown={(e) => e.key === 'Enter' && handleConfirmClick()}
                    />
                </Field>
            </div>
        </ProductionDialog>
    );
};

// ── StageInspectorModal ─────────────────────────────────────────────────────
const TIMING_TEXT: Record<string, string> = {
    normal: 'text-slate-500',
    attention: 'text-amber-700',
    delayed: 'text-red-700',
    critical: 'font-semibold text-red-700',
};

const STAGE_LUCIDE: Record<ProductionStage, LucideIcon> = {
    [ProductionStage.AwaitingDelivery]: Globe,
    [ProductionStage.Waxing]: Package,
    [ProductionStage.Casting]: Flame,
    [ProductionStage.Setting]: Gem,
    [ProductionStage.Polishing]: Hammer,
    [ProductionStage.Assembly]: Layers,
    [ProductionStage.Labeling]: Tag,
    [ProductionStage.Ready]: CheckCircle,
};

const StageInspectorModal: React.FC<{
    stage: { id: ProductionStage; label: string; icon: React.ReactNode; color: string };
    batches: EnhancedProductionBatch[];
    onClose: () => void;
    onMoveBatch: (batch: ProductionBatch, targetStage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote?: (batch: ProductionBatch) => void;
    onOpenPdfBatchPicker?: () => void;
    onDispatchBatches?: (batchIds: string[]) => void;
    onRecallBatches?: (batchIds: string[]) => void;
    initialPolishingTab?: 'pending' | 'dispatched';
    movingBatchIds?: Set<string>;
}> = ({ stage, batches, onClose, onMoveBatch, onToggleHold, onEditNote, onOpenPdfBatchPicker, onDispatchBatches, onRecallBatches, initialPolishingTab, movingBatchIds }) => {
    const [sortMode, setSortMode] = useState<'sku' | 'client' | 'oldest' | 'newest'>('sku');
    const [clientFilter, setClientFilter] = useState('');
    const [polishingTab, setPolishingTab] = useState<'pending' | 'dispatched'>(initialPolishingTab ?? 'pending');
    const isPolishing = stage.id === ProductionStage.Polishing;

    const filtered = useMemo(() => {
        let list = [...batches];
        // For Polishing stage, filter by sub-tab
        if (isPolishing) {
            list = list.filter(b => polishingTab === 'pending' ? b.pending_dispatch : !b.pending_dispatch);
        }
        if (clientFilter.trim()) {
            const term = clientFilter.toLowerCase();
            list = list.filter(b =>
                (b.customer_name || '').toLowerCase().includes(term) ||
                b.sku.toLowerCase().includes(term) ||
                (b.order_id || '').toLowerCase().includes(term)
            );
        }
        if (sortMode === 'sku') {
            list.sort((a, b) => {
                const holdCmp = (a.on_hold ? 1 : 0) - (b.on_hold ? 1 : 0);
                if (holdCmp !== 0) return holdCmp;
                return compareBatchesBySkuAscending(a, b);
            });
        } else if (sortMode === 'client') {
            list.sort((a, b) => {
                const cA = (a.customer_name || '').toLocaleLowerCase('el');
                const cB = (b.customer_name || '').toLocaleLowerCase('el');
                const cmp = cA.localeCompare(cB, 'el');
                if (cmp !== 0) return cmp;
                const t = getBatchStageChronologyTimestamp(a) - getBatchStageChronologyTimestamp(b);
                if (t !== 0) return t;
                return compareBatchesBySkuAscending(a, b);
            });
        } else if (sortMode === 'oldest') {
            list.sort((a, b) => {
                const t = getBatchStageChronologyTimestamp(a) - getBatchStageChronologyTimestamp(b);
                if (t !== 0) return t;
                return compareBatchesBySkuAscending(a, b);
            });
        } else {
            list.sort((a, b) => {
                const t = getBatchStageChronologyTimestamp(b) - getBatchStageChronologyTimestamp(a);
                if (t !== 0) return t;
                return compareBatchesBySkuAscending(a, b);
            });
        }
        return list;
    }, [batches, clientFilter, sortMode, isPolishing, polishingTab]);

    const totalQty = batches.reduce((s, b) => s + b.quantity, 0);
    const onHoldCount = batches.filter(b => b.on_hold).length;
    const orderCount = new Set(filtered.map(batch => batch.order_id).filter(Boolean)).size;

    // Polishing sub-tab counts (computed from full batches, not filtered)
    const pendingCount = isPolishing ? batches.filter(b => b.pending_dispatch).length : 0;
    const dispatchedCount = isPolishing ? batches.filter(b => !b.pending_dispatch).length : 0;
    const pendingOnHoldCount = isPolishing ? batches.filter(b => b.pending_dispatch && b.on_hold).length : 0;
    const dispatchedOnHoldCount = isPolishing ? batches.filter(b => !b.pending_dispatch && b.on_hold).length : 0;

    const groupedByClient = useMemo(() => {
        if (sortMode !== 'client') return new Map<string, { totalQty: number }>();
        const groups = new Map<string, EnhancedProductionBatch[]>();
        filtered.forEach(batch => {
            const key = (batch.customer_name || 'Χωρίς Πελάτη').trim() || 'Χωρίς Πελάτη';
            const existing = groups.get(key) || [];
            existing.push(batch);
            groups.set(key, existing);
        });
        const summary = new Map<string, { totalQty: number }>();
        groups.forEach((clientBatches, clientName) => {
            summary.set(clientName, { totalQty: clientBatches.reduce((s, b) => s + b.quantity, 0) });
        });
        return summary;
    }, [filtered, sortMode]);

    const firstOnHoldIndex = sortMode === 'sku' ? filtered.findIndex(b => b.on_hold) : -1;
    const filteredOnHoldCount = filtered.filter(b => b.on_hold).length;

    return (
        <ProductionDialog
            layer="z-210"
            size="h-[90vh] max-w-4xl"
            icon={STAGE_LUCIDE[stage.id]}
            title={stage.label}
            description={(
                <>
                    {formatCount(filtered.length, 'παρτίδα', 'παρτίδες')} · {formatNumber(totalQty)} τεμ. συνολικά · {formatCount(orderCount, 'παραγγελία', 'παραγγελίες')}
                    {onHoldCount > 0 && <span className="font-medium text-amber-800"> · {formatNumber(onHoldCount)} σε αναμονή</span>}
                </>
            )}
            onClose={onClose}
            closeOnBackdrop
            headerActions={onOpenPdfBatchPicker && batches.length > 0 ? (
                <Button size="sm" icon={Printer} title="Εκτύπωση PDF σταδίου (επιλογή παρτίδων)" onClick={(e) => { e.stopPropagation(); onOpenPdfBatchPicker(); }}>
                    Εκτύπωση
                </Button>
            ) : undefined}
        >
            {isPolishing && (
                <PageTabs
                    label="Υπο-στάδιο Τεχνίτη"
                    className="shrink-0 px-5 pt-1"
                    value={polishingTab}
                    onChange={(value) => setPolishingTab(value)}
                    options={[
                        { value: 'pending', label: pendingOnHoldCount > 0 ? `Αναμονή αποστολής (${formatNumber(pendingOnHoldCount)} σε παύση)` : 'Αναμονή αποστολής', icon: Truck, count: pendingCount },
                        { value: 'dispatched', label: dispatchedOnHoldCount > 0 ? `Στον τεχνίτη (${formatNumber(dispatchedOnHoldCount)} σε παύση)` : 'Στον τεχνίτη', icon: Hammer, count: dispatchedCount },
                    ]}
                />
            )}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-5 py-3">
                <SearchField value={clientFilter} onChange={setClientFilter} label="Φιλτράρισμα παρτίδων" placeholder="Πελάτης, SKU ή εντολή" className="min-w-52 flex-1" />
                <SegmentedControl
                    size="sm"
                    label="Ταξινόμηση"
                    value={sortMode}
                    onChange={(value) => setSortMode(value)}
                    options={[
                        { value: 'sku', label: 'Κωδικός' },
                        { value: 'client', label: 'Πελάτης' },
                        { value: 'oldest', label: 'Παλαιότερα' },
                        { value: 'newest', label: 'Νεότερα' },
                    ]}
                />
                {isPolishing && polishingTab === 'pending' && onDispatchBatches && filtered.length > 0 && (
                    <Button icon={Truck} title="Αποστολή όλων στον Τεχνίτη" onClick={() => onDispatchBatches(filtered.map(b => b.id))}>
                        Αποστολή όλων
                    </Button>
                )}
            </div>

            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                {filtered.length === 0 ? (
                    <EmptyState icon={Package} variant="plain" title="Δεν βρέθηκαν παρτίδες." />
                ) : (
                    filtered.map((batch, index) => {
                        const ageInfo = getBatchAgeInfo(batch);
                        const timingStatus = batch.timingStatus || 'normal';
                        const previousCustomer = index > 0 ? ((filtered[index - 1].customer_name || 'Χωρίς Πελάτη').trim() || 'Χωρίς Πελάτη') : null;
                        const currentCustomer = (batch.customer_name || 'Χωρίς Πελάτη').trim() || 'Χωρίς Πελάτη';
                        const showClientDivider = sortMode === 'client' && currentCustomer !== previousCustomer;

                        const variant = batch.product_details?.variants?.find(v => v.suffix === batch.variant_suffix);
                        const descriptor = [variant?.description, batch.product_details?.description, batch.product_details?.category].filter(Boolean).join(' • ');
                        const stageEnteredLabel = new Date(batch.stageEnteredAt || batch.created_at).toLocaleString('el-GR', {
                            day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
                        });
                        const productionTypeLabel = batch.product_details?.production_type === ProductionType.Imported ? 'Εισαγωγής' : 'Παραγωγή';
                        const rowMoving = movingBatchIds?.has(batch.id) ?? false;

                        return (
                            <React.Fragment key={batch.id}>
                                {showClientDivider && (
                                    <div className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-5 py-2">
                                        <span className="min-w-0 truncate text-sm font-semibold text-slate-900">{currentCustomer}</span>
                                        <span className="shrink-0 text-xs tabular-nums text-slate-500">
                                            {formatNumber(groupedByClient.get(currentCustomer)?.totalQty ?? batch.quantity)} τεμ.
                                        </span>
                                    </div>
                                )}

                                {index === firstOnHoldIndex && firstOnHoldIndex > 0 && (
                                    <div className="sticky top-0 z-30 flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-2 text-sm font-semibold text-amber-900">
                                        <PauseCircle size={15} aria-hidden />
                                        Σε αναμονή
                                        <span className="ml-auto text-xs font-medium tabular-nums">{formatNumber(filteredOnHoldCount)} παρτ.</span>
                                    </div>
                                )}

                                <div
                                    className={`relative border-b border-slate-100 px-5 py-3.5 ${batch.on_hold ? 'bg-amber-50/40' : ''} ${getMovementSurfaceClass(rowMoving)}`}
                                    aria-busy={rowMoving || undefined}
                                >
                                    <div className="flex flex-wrap items-start gap-4 md:flex-nowrap">
                                        <div className="grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50">
                                            {batch.product_image ? (
                                                <img src={batch.product_image} className="h-full w-full object-cover" alt="" loading="lazy" />
                                            ) : (
                                                <ImageIcon size={20} className="text-slate-300" />
                                            )}
                                        </div>

                                        <div className="min-w-48 flex-1">
                                            <div className="flex flex-wrap items-baseline gap-x-2">
                                                <SkuColorizedText
                                                    sku={batch.sku}
                                                    suffix={batch.variant_suffix || ''}
                                                    gender={batch.product_details?.gender}
                                                    className="text-base"
                                                    masterClassName="text-slate-900"
                                                />
                                                <span className="text-sm font-semibold tabular-nums text-slate-900">×{formatNumber(batch.quantity)}</span>
                                                {batch.size_info && <span className="text-xs font-medium text-slate-600">{batch.size_info}</span>}
                                                <span className={`ml-auto flex shrink-0 items-center gap-1 text-xs tabular-nums ${TIMING_TEXT[timingStatus] ?? TIMING_TEXT.normal}`} title={`Στο στάδιο από ${stageEnteredLabel}`}>
                                                    <Clock size={12} aria-hidden /> {ageInfo.label}
                                                </span>
                                            </div>
                                            {descriptor && <p className="text-xs leading-relaxed text-slate-500">{descriptor}</p>}
                                            <p className="mt-1 flex flex-wrap gap-x-2 text-xs text-slate-500">
                                                <span className="font-medium text-slate-700">{currentCustomer}</span>
                                                {batch.order_id && <span className="font-mono">#{formatOrderId(batch.order_id)}</span>}
                                                <span>Στο στάδιο από {stageEnteredLabel}</span>
                                                <span>{productionTypeLabel}</span>
                                            </p>
                                            {batch.on_hold && (
                                                <p className="mt-1.5 flex items-start gap-1.5 text-xs font-medium text-amber-900">
                                                    <PauseCircle size={13} className="mt-px shrink-0" aria-hidden />
                                                    Σε αναμονή{batch.on_hold_reason ? `: ${batch.on_hold_reason}` : ''}
                                                </p>
                                            )}
                                            <SpecialCreationNote sku={batch.sku} note={batch.notes} compact className="mt-1.5" />
                                            {/* SP pieces show the same note above as their description. */}
                                            {batch.notes && !isSpecialCreationSku(batch.sku) && (
                                                <p className="mt-1.5 flex items-start gap-1.5 text-xs leading-relaxed text-slate-700">
                                                    <StickyNote size={13} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
                                                    <span className="whitespace-pre-wrap wrap-break-word">{batch.notes}</span>
                                                </p>
                                            )}
                                        </div>
                                        <div className="ml-auto">
                                            <DesktopFinderBatchStageSelector
                                                batch={batch}
                                                onMoveToStage={onMoveBatch}
                                                onToggleHold={onToggleHold}
                                                onEditNote={onEditNote}
                                                isMoving={rowMoving}
                                            />
                                        </div>
                                    </div>
                                    {rowMoving && (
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
                                </div>
                            </React.Fragment>
                        );
                    })
                )}
            </div>
        </ProductionDialog>
    );
};

export default function ProductionPage({ products, materials, molds, onPrintAggregated, onPrintPreparation, onPrintTechnician, onPrintAssembly, onPrintLabels, onPrintStageBatches }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { profile } = useAuth();
    const { promptAssignment, assignmentPrompt } = useStageAssignmentPrompt();
    const { data: batches, isLoading, isError: batchesError, error: batchesErr, refetch: refetchBatches } = useProductionBoardBatches();
    const { data: batchStageHistoryEntries = [] } = useProductionBoardBatchStageHistoryEntries();
    const { data: orders } = useProductionBoardOrders();
    const { data: collections } = useCollections();
    const { data: consignmentData } = useConsignmentData();
    const { data: repairData } = useRepairData();
    const { data: customers = [] } = useCustomers();
    const [timingNow, setTimingNow] = useState(() => Date.now());
    const timingContext = useProductionTimingContext();
    const [showRepairIntake, setShowRepairIntake] = useState(false);
    const [workflowFilter, setWorkflowFilter] = useState<'all' | 'repair' | 'consignment'>('all');

    const [draggedBatchId, setDraggedBatchId] = useState<string | null>(null);
    const [isProcessingSplit, setIsProcessingSplit] = useState(false);

    // Per-batch "in-flight" tracking so the UI can show syncing overlays and
    // block duplicate/conflicting moves without a single global lock.
    const [movingBatchIds, setMovingBatchIds] = useState<Set<string>>(new Set());
    const markMoving = useCallback((ids: string[], isMoving: boolean) => {
        setMovingBatchIds(prev => {
            const next = new Set(prev);
            for (const id of ids) {
                if (isMoving) next.add(id);
                else next.delete(id);
            }
            return next;
        });
    }, []);

    // Note Editing
    const [editingNoteBatch, setEditingNoteBatch] = useState<ProductionBatch | null>(null);
    const [isSavingNote, setIsSavingNote] = useState(false);

    // Bulk Note
    const [bulkNoteOpen, setBulkNoteOpen] = useState(false);
    const [isSavingBulkNote, setIsSavingBulkNote] = useState(false);

    // Hold Batch
    const [holdingBatch, setHoldingBatch] = useState<ProductionBatch | null>(null);

    // Build View (New)
    const [viewBuildBatch, setViewBuildBatch] = useState<ProductionBatch | null>(null);

    // Mobile Accordion State

    // Overview Modal State
    const [overviewModal, setOverviewModal] = useState<{ isOpen: boolean, type: 'active' | 'delayed' | 'onHold' | 'ready' } | null>(null);

    // PRINT SELECTOR MODAL STATE
    const [printSelectorState, setPrintSelectorState] = useState<PrintSelectorState>({ isOpen: false, type: '', batches: [] });
    const [labelPrintSortMode, setLabelPrintSortMode] = useState<LabelPrintSortMode>('as_sent');
    const [assemblyOrderSelectorOpen, setAssemblyOrderSelectorOpen] = useState(false);

    const [splitModalState, setSplitModalState] = useState<{
        batch: ProductionBatch;
        targetStage: ProductionStage;
        isReceive?: boolean;
        pendingDispatch?: boolean;
    } | null>(null);

    // NEW: Sorting State - split into grouping and ordering
    const [groupMode, setGroupMode] = useState<'gender' | 'customer'>('gender');
    const [sortOrder, setSortOrder] = useState<'alpha' | 'newest' | 'oldest'>('alpha');
    const [quickPickerOpen, setQuickPickerOpen] = useState(false);
    const [quickManageOrder, setQuickManageOrder] = useState<Order | null>(null);
    const [shipmentModalOrder, setShipmentModalOrder] = useState<Order | null>(null);
    const [shipmentModalVariant, setShipmentModalVariant] = useState<ShipmentCreationVariant>('partial');

    // Batch History Modal State
    const [historyModalBatch, setHistoryModalBatch] = useState<ProductionBatch | null>(null);
    const [batchHistory, setBatchHistory] = useState<any[]>([]);
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);
    const [isMoldModalOpen, setIsMoldModalOpen] = useState(false);
    const [showSettingStones, setShowSettingStones] = useState(false);
    const [stageInspectorStage, setStageInspectorStage] = useState<ProductionStage | null>(null);
    const [stageInspectorInitialPolishingTab, setStageInspectorInitialPolishingTab] = useState<'pending' | 'dispatched'>('pending');

    // Multi-select & bulk move
    const [multiSelectIds, setMultiSelectIds] = useState<Set<string>>(new Set());
    const [bulkMoveTarget, setBulkMoveTarget] = useState<ProductionStage | null>(null);
    const [bulkMovePendingDispatch, setBulkMovePendingDispatch] = useState<boolean | undefined>(undefined);
    const [isBulkMoving, setIsBulkMoving] = useState(false);
    const [labelingBulkMoveIds, setLabelingBulkMoveIds] = useState<string[]>([]);

    useEffect(() => {
        const intervalId = window.setInterval(() => setTimingNow(Date.now()), 60_000);
        return () => window.clearInterval(intervalId);
    }, []);

    const productsMap = useMemo(() => new Map(products.map(product => [product.sku, product])), [products]);
    const materialsMap = useMemo(() => new Map(materials.map(material => [material.id, material])), [materials]);
    const ordersMap = useMemo(() => new Map((orders || []).map(order => [order.id, order])), [orders]);
    const collectionsMap = useMemo(() => new Map((collections || []).map(collection => [collection.id, collection])), [collections]);
    const batchHistoryLookup = useMemo(() => buildBatchStageHistoryMap(batchStageHistoryEntries), [batchStageHistoryEntries]);

    const customerNameById = useMemo(() => new Map(customers.map(customer => [customer.id, customer.full_name])), [customers]);
    const repairById = useMemo(() => new Map((repairData?.repairItems || []).map(item => [item.id, item])), [repairData?.repairItems]);
    const consignmentLineById = useMemo(() => new Map((consignmentData?.consignmentLines || []).map(line => [line.id, line])), [consignmentData?.consignmentLines]);
    const consignmentById = useMemo(() => new Map((consignmentData?.consignments || []).map(entry => [entry.id, entry])), [consignmentData?.consignments]);
    const allEnhancedBatches = useMemo(() => {
        return enrichProductionBatchesForBoard(batches, productsMap, materialsMap, ordersMap).map(batch => {
            const repair = batch.repair_item_id ? repairById.get(batch.repair_item_id) : undefined;
            if (repair) {
                return {
                    ...batch,
                    workflow_kind: 'repair' as const,
                    repair_code: repair.code,
                    customer_name: customerNameById.get(repair.customer_id) || batch.customer_name,
                };
            }
            const consignmentLine = batch.consignment_line_id ? consignmentLineById.get(batch.consignment_line_id) : undefined;
            const consignment = consignmentLine ? consignmentById.get(consignmentLine.consignment_id) : undefined;
            if (consignment || batch.workflow_kind === 'consignment') {
                return {
                    ...batch,
                    workflow_kind: 'consignment' as const,
                    consignment_code: consignment?.code,
                    customer_name: consignment ? (customerNameById.get(consignment.customer_id) || batch.customer_name) : batch.customer_name,
                };
            }
            return batch;
        }).filter(batch => {
            if (!isRepairProductionBatch(batch) || !batch.repair_item_id) return true;
            return repairById.get(batch.repair_item_id)?.is_archived !== true;
        });
    }, [batches, productsMap, materialsMap, ordersMap, repairById, customerNameById, consignmentLineById, consignmentById]);
    const enhancedBatches = useMemo(
        () => {
            if (workflowFilter === 'repair') return allEnhancedBatches.filter(batch => batch.workflow_kind === 'repair');
            if (workflowFilter === 'consignment') return allEnhancedBatches.filter(batch => batch.workflow_kind === 'consignment');
            return allEnhancedBatches;
        },
        [allEnhancedBatches, workflowFilter]
    );
    const pendingRepairBatches = useMemo(
        () => allEnhancedBatches.filter(batch => batch.workflow_kind === 'repair' && batch.current_stage === ProductionStage.AwaitingDelivery),
        [allEnhancedBatches]
    );
    const consignmentBatchCount = useMemo(
        () => allEnhancedBatches.filter(batch => batch.workflow_kind === 'consignment').length,
        [allEnhancedBatches]
    );

    const timingByBatchId = useMemo(
        () => buildProductionTimingSnapshots(enhancedBatches, batchHistoryLookup, timingNow, timingContext),
        [enhancedBatches, batchHistoryLookup, timingNow, timingContext]
    );

    const timedEnhancedBatches = useMemo(
        () => buildTimedProductionBatches(enhancedBatches, timingByBatchId),
        [enhancedBatches, timingByBatchId]
    );

    const productionHealthSummary = useMemo(
        () => buildProductionHealthSummary(enhancedBatches, timingByBatchId),
        [enhancedBatches, timingByBatchId]
    );

    const batchesByOrderId = useMemo(() => buildBatchesByOrderId(enhancedBatches), [enhancedBatches]);

    const openShipmentModal = useCallback(async (order: Order, variant: ShipmentCreationVariant) => {
        let fullOrder = order;
        if (!Array.isArray(fullOrder.items) || (fullOrder.items.length === 0 && Number(fullOrder.item_count ?? 0) > 0)) {
            try {
                const fresh = await ordersRepository.getOrderById(order.id);
                if (fresh && Array.isArray(fresh.items) && !(fresh.items.length === 0 && Number(fresh.item_count ?? 0) > 0)) {
                    fullOrder = fresh;
                } else {
                    showToast('Τα στοιχεία της παραγγελίας φορτώνουν ακόμα. Δοκιμάστε ξανά.', 'error');
                    return;
                }
            } catch {
                showToast('Τα στοιχεία της παραγγελίας φορτώνουν ακόμα. Δοκιμάστε ξανά.', 'error');
                return;
            }
        }
        setShipmentModalVariant(variant);
        setShipmentModalOrder(fullOrder);
        setQuickManageOrder(null);
    }, [showToast]);

    const handleConfirmShipmentFromProduction = useCallback(async (
        items: Array<{ sku: string; variant_suffix?: string | null; size_info?: string | null; cord_color?: Order['items'][number]['cord_color']; enamel_color?: Order['items'][number]['enamel_color']; quantity: number; price_at_order: number; line_id?: string | null }>,
        notes: string | null
    ) => {
        if (!shipmentModalOrder) return;
        const order = shipmentModalOrder;
        if (!Array.isArray(order.items) || order.items.length === 0) {
            showToast('Τα στοιχεία της παραγγελίας δεν είναι διαθέσιμα.', 'error');
            throw new Error('Order items are not loaded.');
        }
        try {
            await ordersRepository.createPartialShipment({
                orderId: order.id,
                orderItems: order.items.map(i => ({ sku: i.sku, variant_suffix: i.variant_suffix, quantity: i.quantity, price_at_order: i.price_at_order, size_info: i.size_info, cord_color: i.cord_color, enamel_color: i.enamel_color, line_id: i.line_id || null })),
                items: items.map(i => ({ sku: i.sku, variant_suffix: i.variant_suffix, size_info: i.size_info, cord_color: i.cord_color, enamel_color: i.enamel_color, quantity: i.quantity, price_at_order: i.price_at_order, line_id: i.line_id || null })),
                shippedBy: profile?.full_name || 'Σύστημα',
                deliveryPlanId: null,
                notes,
                allBatches: batches || []
            });
            await invalidateAndRefetchAfterShipmentChange(queryClient, order.id);
        } catch (e: any) {
            showToast(e?.message || 'Σφάλμα κατά την αποστολή.', 'error');
            throw e;
        }
    }, [batches, profile?.full_name, queryClient, shipmentModalOrder, shipmentModalVariant, showToast]);

    const activeProductionNotes = useMemo(
        () => buildActiveProductionNotes(orders, batchesByOrderId),
        [orders, batchesByOrderId]
    );

    const stageBatchesByStage = useMemo(() => groupProductionBatchesByStage(enhancedBatches), [enhancedBatches]);

    const quickPickEntries = useMemo(
        () => buildProductionQuickPickEntries(orders, batchesByOrderId),
        [orders, batchesByOrderId]
    );

    const assemblyOrderCandidates = useMemo(
        () => buildProductionAssemblyCandidates(orders, enhancedBatches, batchesByOrderId),
        [orders, enhancedBatches, batchesByOrderId]
    );

    // ── Optimistic cache helpers ────────────────────────────────────────────
    // Update the batches cache in-place so cards jump to their new stage
    // immediately. Returns a snapshot for rollback on error.
    type ProductionBatchCacheSnapshot = {
        batches?: ProductionBatch[];
        boardBatches?: ProductionBatch[];
    };

    const patchProductionBatchCaches = useCallback((patchBatch: (batch: ProductionBatch) => ProductionBatch) => {
        const patchList = (cur: ProductionBatch[] | undefined) => {
            if (!cur) return cur;
            return cur.map(patchBatch);
        };
        queryClient.setQueryData<ProductionBatch[]>(productionKeys.batches(), patchList);
        queryClient.setQueryData<ProductionBatch[]>(productionKeys.boardBatches(), patchList);
    }, [queryClient]);

    const applyOptimisticStage = useCallback((
        batchId: string,
        targetStage: ProductionStage,
        pendingDispatch?: boolean,
    ): ProductionBatchCacheSnapshot => {
        const snapshot = {
            batches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.batches()),
            boardBatches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.boardBatches()),
        };
        const nowIso = new Date().toISOString();
        patchProductionBatchCaches((b) => {
            if (b.id !== batchId) return b;
            const wasPolishing = b.current_stage === ProductionStage.Polishing;
            const willBePolishing = targetStage === ProductionStage.Polishing;
            return {
                ...b,
                current_stage: targetStage,
                pending_dispatch: willBePolishing
                    ? (pendingDispatch ?? true)
                    : (wasPolishing ? false : b.pending_dispatch),
                updated_at: nowIso,
            };
        });
        return snapshot;
    }, [patchProductionBatchCaches, queryClient]);

    // Optimistically flip pending_dispatch for a set of Polishing batches
    // (used by the dispatch/recall flows that do NOT change the stage).
    const applyOptimisticPendingDispatch = useCallback((
        batchIds: string[],
        nextValue: boolean,
    ): ProductionBatchCacheSnapshot => {
        const snapshot = {
            batches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.batches()),
            boardBatches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.boardBatches()),
        };
        const idSet = new Set(batchIds);
        const nowIso = new Date().toISOString();
        patchProductionBatchCaches((b) => idSet.has(b.id)
                ? { ...b, pending_dispatch: nextValue, updated_at: nowIso }
                : b);
        return snapshot;
    }, [patchProductionBatchCaches, queryClient]);

    const rollbackBatchesCache = useCallback((snapshot: ProductionBatchCacheSnapshot | undefined) => {
        if (!snapshot) return;
        if (snapshot.batches) {
            queryClient.setQueryData<ProductionBatch[]>(productionKeys.batches(), snapshot.batches);
        }
        if (snapshot.boardBatches) {
            queryClient.setQueryData<ProductionBatch[]>(productionKeys.boardBatches(), snapshot.boardBatches);
        }
    }, [queryClient]);

    const applyOptimisticRemoveBatches = useCallback((batchIds: string[]): ProductionBatchCacheSnapshot => {
        const snapshot = {
            batches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.batches()),
            boardBatches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.boardBatches()),
        };
        const idSet = new Set(batchIds);
        const drop = (list?: ProductionBatch[]) => list?.filter(batch => !idSet.has(batch.id));
        if (snapshot.batches) {
            queryClient.setQueryData<ProductionBatch[]>(productionKeys.batches(), drop(snapshot.batches));
        }
        if (snapshot.boardBatches) {
            queryClient.setQueryData<ProductionBatch[]>(productionKeys.boardBatches(), drop(snapshot.boardBatches));
        }
        return snapshot;
    }, [queryClient]);

    const repairCodeFor = (batch: ProductionBatch) => {
        const repair = batch.repair_item_id ? repairById.get(batch.repair_item_id) : undefined;
        return repair?.code || batch.repair_code || batch.sku;
    };

    const completeRepairBatches = async (batchesToComplete: ProductionBatch[], options?: { skipConfirm?: boolean }) => {
        const repairs = batchesToComplete.filter(isRepairProductionBatch);
        if (repairs.length === 0) return true;
        if (!options?.skipConfirm) {
            const yes = await confirm({
                title: REPAIR_READY_CONFIRM.title,
                message: repairReadyConfirmMessage(repairs.map(repairCodeFor)),
                confirmText: REPAIR_READY_CONFIRM.confirmText,
            });
            if (!yes) return false;
        }
        if (repairs.some(batch => !batch.repair_item_id)) {
            showToast('Η Επισκευή δεν έχει συνδεδεμένη παρτίδα.', 'error');
            return false;
        }
        const ids = repairs.map(batch => batch.id);
        markMoving(ids, true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyOptimisticRemoveBatches(ids);
        try {
            await Promise.all(repairs.map(batch => repairRepository.completeRepairProduction(batch.repair_item_id!)));
            await Promise.all([invalidateOrdersAndBatches(queryClient), invalidateRepairs(queryClient)]);
            showToast(
                repairs.length === 1
                    ? 'Η Επισκευή μεταφέρθηκε σε Ποιοτικό έλεγχο και αφαιρέθηκε από την Παραγωγή.'
                    : `${formatNumber(repairs.length)} επισκευές μεταφέρθηκαν σε Ποιοτικό έλεγχο και αφαιρέθηκαν από την Παραγωγή.`,
                'success',
            );
            return true;
        } catch (error: any) {
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${error.message}`, 'error');
            return false;
        } finally {
            markMoving(ids, false);
        }
    };

    const handleDragStart = (e: React.DragEvent<HTMLDivElement>, batchId: string) => {
        if (movingBatchIds.has(batchId)) {
            // Block drag-and-drop while the batch is already mid-move so the
            // user cannot queue duplicate transitions.
            e.preventDefault();
            return;
        }
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', batchId);
        setDraggedBatchId(batchId);
    };

    const handleDragEnd = () => {
        setDraggedBatchId(null);
    };

    const attemptMove = (batch: ProductionBatch, targetStage: ProductionStage, skipModal: boolean = false, pendingDispatch?: boolean) => {
        if (batch.on_hold) {
            showToast("Η παρτίδα είναι σε αναμονή. Ξεμπλοκάρετε την πρώτα.", "error");
            return;
        }

        // Per-batch lock: ignore duplicate clicks while a move is already
        // in flight for this batch. Other batches remain freely movable.
        if (movingBatchIds.has(batch.id)) return;

        if (isRepairProductionBatch(batch) && targetStage === ProductionStage.Ready) {
            void completeRepairBatches([batch]);
            return;
        }

        // Handle intra-Polishing sub-stage changes (dispatch / recall)
        if (batch.current_stage === ProductionStage.Polishing && targetStage === ProductionStage.Polishing) {
            if (pendingDispatch === true && !batch.pending_dispatch) {
                handleRecallDispatchBatches([batch.id]);
            } else if (pendingDispatch === false && batch.pending_dispatch) {
                handleDispatchBatches([batch.id]);
            }
            return;
        }

        if (batch.current_stage === targetStage) return;

        if (batch.current_stage === ProductionStage.Casting && targetStage === ProductionStage.Setting && !batch.requires_setting) {
            showToast(`Το ${batch.sku} δεν έχει Ζιργκόν. Προχωρήστε στο επόμενο στάδιο.`, 'info');
            return;
        }

        if (batch.current_stage === ProductionStage.AwaitingDelivery) {
            handleImportReceive(batch, targetStage, pendingDispatch);
            return;
        }

        // If skipModal is true or quantity is 1, move directly without showing modal
        if (skipModal || batch.quantity === 1) {
            handleDirectMove(batch, targetStage, pendingDispatch);
            return;
        }

        setSplitModalState({ batch, targetStage, pendingDispatch });
    };

    const attemptMoveRef = useRef(attemptMove);
    attemptMoveRef.current = attemptMove;

    const handleDirectMove = async (batch: ProductionBatch, targetStage: ProductionStage, pendingDispatch?: boolean) => {
        // Lock this batch, cancel in-flight refetches, apply optimistic jump so
        // the card appears in the target column instantly. Rollback on error.
        markMoving([batch.id], true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyOptimisticStage(batch.id, targetStage, pendingDispatch);
        try {
            await productionRepository.updateBatchStage(batch.id, targetStage, profile?.full_name, pendingDispatch);
            await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Μετακίνηση Παρτίδας', { sku: batch.sku, target_stage: targetStage });
            await invalidateOrdersAndBatches(queryClient);
            showToast('Η παρτίδα μετακινήθηκε.', 'success');
            dispatchLiveActivity({ type: 'batch_moved', userName: profile?.full_name || 'Κάποιος', sku: batch.sku, qty: batch.quantity, fromStage: batch.current_stage, toStage: targetStage });
            if (targetStage === ProductionStage.Setting) promptAssignment([batch], ProductionStage.Setting);
            else if (targetStage === ProductionStage.Polishing && pendingDispatch === false) promptAssignment([batch], ProductionStage.Polishing);
        } catch (e: any) {
            console.error("Move failure:", e);
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving([batch.id], false);
        }
    };

    const handleDrop = async (targetStage: ProductionStage, pendingDispatch?: boolean) => {
        if (!draggedBatchId) return;
        const batch = enhancedBatches.find(b => b.id === draggedBatchId);
        if (!batch) return;
        // Guard: ignore drops for batches already mid-move.
        if (movingBatchIds.has(batch.id)) return;
        attemptMove(batch, targetStage, false, pendingDispatch ?? (targetStage === ProductionStage.Polishing ? true : undefined));
    };

    const handleImportReceive = async (batch: ProductionBatch, targetStage: ProductionStage, pendingDispatch?: boolean) => {
        const targetStageInfo = STAGES.find(s => s.id === targetStage);
        const targetLabel = targetStage === ProductionStage.Polishing
            ? getPolishingSubStageLabel(pendingDispatch === false ? 'dispatched' : 'pending')
            : targetStageInfo?.label;
        const confirmed = await confirm({
            title: 'Παραλαβή Εισαγόμενου',
            message: `Επιβεβαιώνετε την παραλαβή για την παρτίδα ${batch.sku}${batch.variant_suffix || ''} (${formatNumber(batch.quantity)} τμχ) και τη μετακίνηση στο στάδιο "${targetLabel}"?`,
            confirmText: 'Επιβεβαίωση'
        });

        if (!confirmed) return;

        // If batch has more than 1 item, ask how many were actually delivered by the supplier
        if (batch.quantity > 1) {
            setSplitModalState({ batch, targetStage, isReceive: true, pendingDispatch });
            return;
        }

        // Whole-batch receive: optimistic jump + per-batch lock + rollback on error.
        markMoving([batch.id], true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyOptimisticStage(batch.id, targetStage, pendingDispatch);
        try {
            await productionRepository.updateBatchStage(batch.id, targetStage, profile?.full_name, pendingDispatch);
            await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Παραλαβή Εισαγόμενου', { sku: batch.sku, quantity: batch.quantity, target_stage: targetStage });
            await invalidateOrdersAndBatches(queryClient);
            showToast('Η παρτίδα παραλήφθηκε και μετακινήθηκε.', 'success');
            dispatchLiveActivity({ type: 'batch_moved', userName: profile?.full_name || 'Κάποιος', sku: batch.sku, qty: batch.quantity, fromStage: batch.current_stage, toStage: targetStage });
        } catch (e: any) {
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving([batch.id], false);
        }
    };

    const handleConfirmSplit = async (quantityToMove: number, finalTargetStage: ProductionStage) => {
        if (!splitModalState) return;

        const { batch, isReceive } = splitModalState;
        const targetStage = finalTargetStage;

        if (isRepairProductionBatch(batch) && targetStage === ProductionStage.Ready) {
            setSplitModalState(null);
            void completeRepairBatches([batch]);
            return;
        }

        const isWholeMove = quantityToMove >= batch.quantity;

        // Lock the source batch for the duration so the card shows the syncing
        // overlay and cannot be moved again until this resolves.
        markMoving([batch.id], true);
        setIsProcessingSplit(true);

        // Whole-batch path gets an optimistic column jump; the split path keeps
        // the source visible until server reconciliation (we can't easily
        // synthesize the new split row locally with all derived fields).
        let snapshot: ProductionBatchCacheSnapshot | undefined;
        if (isWholeMove) {
            await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
            await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
            snapshot = applyOptimisticStage(batch.id, targetStage, splitModalState?.pendingDispatch);
        }

        try {
            if (isWholeMove) {
                // Move the whole batch
                await productionRepository.updateBatchStage(batch.id, targetStage, profile?.full_name, splitModalState?.pendingDispatch);
                await auditRepository.logAction(profile?.full_name || 'Σύστημα', isReceive ? 'Παραλαβή Εισαγόμενου' : 'Μετακίνηση Παρτίδας', { sku: batch.sku, target_stage: targetStage });
            } else {
                // Split the batch
                const originalNewQty = batch.quantity - quantityToMove;

                // Strictly sanitize the object for DB insertion to avoid column errors
                const {
                    product_details,
                    product_image,
                    diffHours,
                    isDelayed,
                    customer_name,
                    id,
                    requires_setting, // Computed or logic-only property
                    ...dbBatch
                } = batch as any;

                const newBatchData = {
                    ...dbBatch,
                    id: crypto.randomUUID(), // Explicitly generate new ID for the split
                    quantity: quantityToMove,
                    current_stage: targetStage,
                    created_at: batch.created_at,
                    updated_at: new Date().toISOString(),
                    requires_setting: !!requires_setting, // DB now supports this column
                    ...(targetStage === ProductionStage.Polishing ? { pending_dispatch: splitModalState?.pendingDispatch ?? true } : {}),
                };

                await productionRepository.splitBatch(batch.id, originalNewQty, newBatchData, profile?.full_name);
                await auditRepository.logAction(profile?.full_name || 'Σύστημα', isReceive ? 'Μερική Παραλαβή Εισαγόμενου' : 'Διαχωρισμός Παρτίδας', { sku: batch.sku, moving_qty: quantityToMove, target_stage: targetStage });
            }

            await invalidateOrdersAndBatches(queryClient);
            showToast(isReceive ? `Παραλήφθηκαν ${formatNumber(quantityToMove)} τμχ. Τα υπόλοιπα παραμένουν στην Αναμονή.` : 'Η παρτίδα μετακινήθηκε.', 'success');
            dispatchLiveActivity({ type: isWholeMove ? 'batch_moved' : 'batch_split', userName: profile?.full_name || 'Κάποιος', sku: batch.sku, qty: quantityToMove, fromStage: batch.current_stage, toStage: targetStage });
            setSplitModalState(null);

        } catch (e: any) {
            console.error("Split failure:", e);
            if (isWholeMove) rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving([batch.id], false);
            setIsProcessingSplit(false);
        }
    };

    const handleDeleteBatch = async (batch: ProductionBatch) => {
        if (isRepairProductionBatch(batch) && batch.repair_item_id) {
            const yes = await confirm({
                title: 'Διαγραφή Επισκευής',
                message: `Είστε σίγουροι ότι θέλετε να διαγράψετε οριστικά την επισκευή ${repairCodeFor(batch)};`,
                isDestructive: true,
                confirmText: 'Διαγραφή'
            });
            if (!yes) return;
            try {
                await repairRepository.deleteRepairItem(batch.repair_item_id, 'Διαγραφή από Παραγωγή');
                await Promise.all([invalidateOrdersAndBatches(queryClient), invalidateRepairs(queryClient)]);
                showToast('Η Επισκευή διαγράφηκε.', 'success');
            } catch (error: any) {
                showToast(error?.message || 'Σφάλμα κατά τη διαγραφή.', 'error');
            }
            return;
        }

        const yes = await confirm({
            title: 'Διαγραφή Παρτίδας',
            message: `Είστε σίγουροι ότι θέλετε να διαγράψετε την παρτίδα ${batch.sku}${batch.variant_suffix || ''} (${formatNumber(batch.quantity)} τμχ);`,
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });

        if (yes) {
            try {
                await productionRepository.deleteProductionBatch(batch.id);
                await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Διαγραφή Παρτίδας', { sku: batch.sku, quantity: batch.quantity });
                await invalidateOrdersAndBatches(queryClient);
                showToast("Η παρτίδα διαγράφηκε.", "success");
            } catch (e) {
                showToast("Σφάλμα κατά τη διαγραφή.", "error");
            }
        }
    };

    const handleArchiveRepair = async (batch: ProductionBatch) => {
        if (!batch.repair_item_id) return;
        const repair = repairById.get(batch.repair_item_id);
        const archive = repair?.is_archived !== true;
        const yes = await confirm({
            title: archive ? 'Αρχειοθέτηση Επισκευής' : 'Ανάκτηση από Αρχείο',
            message: archive
                ? `Η επισκευή ${repairCodeFor(batch)} θα αρχειοθετηθεί και θα κρυφτεί από τις ενεργές λίστες.`
                : `Η επισκευή ${repairCodeFor(batch)} θα επανέλθει στις ενεργές λίστες.`,
            confirmText: archive ? 'Αρχειοθέτηση' : 'Ανάκτηση',
        });
        if (!yes) return;
        try {
            await repairRepository.archiveRepairItem(batch.repair_item_id, archive);
            await Promise.all([invalidateOrdersAndBatches(queryClient), invalidateRepairs(queryClient)]);
            showToast(archive ? 'Η Επισκευή αρχειοθετήθηκε.' : 'Η Επισκευή ανακτήθηκε από το αρχείο.', 'success');
        } catch (error: any) {
            showToast(error?.message || 'Σφάλμα αρχειοθέτησης.', 'error');
        }
    };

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
            showToast("Σφάλμα αποθήκευσης σημειώσεις.", "error");
        } finally {
            setIsSavingNote(false);
        }
    };

    const handleBulkSaveNote = async (newNote: string) => {
        if (multiSelectIds.size === 0) return;
        setIsSavingBulkNote(true);
        try {
            await Promise.all(
                Array.from(multiSelectIds).map(id =>
                    productionRepository.updateBatchNotes(id, newNote || null)
                )
            );
            await invalidateProductionBatches(queryClient);
            showToast(`Η σημείωση αποθηκεύτηκε σε ${multiSelectIds.size} παρτίδες.`, 'success');
            setBulkNoteOpen(false);
        } catch (e) {
            showToast('Σφάλμα αποθήκευσης σημειώσεων.', 'error');
        } finally {
            setIsSavingBulkNote(false);
        }
    };

    const handleToggleHold = async (batch: ProductionBatch) => {
        if (isRepairProductionBatch(batch) && batch.repair_item_id) {
            if (batch.on_hold) {
                try {
                    await repairRepository.setRepairExceptionState(batch.repair_item_id, 'in_production', 'Συνέχεια παραγωγής');
                    await Promise.all([invalidateProductionBatches(queryClient), invalidateRepairs(queryClient)]);
                    showToast('Η Επισκευή συνεχίζει την Παραγωγή.', 'success');
                    dispatchLiveActivity({ type: 'batch_hold_off', userName: profile?.full_name || 'Κάποιος', sku: batch.sku });
                } catch (error: any) {
                    showToast(error?.message || 'Σφάλμα.', 'error');
                }
                return;
            }
            setHoldingBatch(batch);
            return;
        }
        if (batch.on_hold) {
            // Resume directly
            await productionRepository.toggleBatchHold(batch.id, false);
            await invalidateProductionBatches(queryClient);
            showToast("Η παρτίδα συνεχίζει την παραγωγή.", "success");
            dispatchLiveActivity({ type: 'batch_hold_off', userName: profile?.full_name || 'Κάποιος', sku: batch.sku });
        } else {
            // Open Modal
            setHoldingBatch(batch);
        }
    };

    const confirmHold = async (reason: string) => {
        if (!holdingBatch) return;
        setIsSavingNote(true);
        try {
            if (isRepairProductionBatch(holdingBatch) && holdingBatch.repair_item_id) {
                await repairRepository.setRepairExceptionState(holdingBatch.repair_item_id, 'on_hold', reason);
                await Promise.all([invalidateProductionBatches(queryClient), invalidateRepairs(queryClient)]);
            } else {
                await productionRepository.toggleBatchHold(holdingBatch.id, true, reason);
                await invalidateProductionBatches(queryClient);
            }
            showToast("Η παρτίδα τέθηκε σε αναμονή.", "warning");
            dispatchLiveActivity({ type: 'batch_hold_on', userName: profile?.full_name || 'Κάποιος', sku: holdingBatch.sku, reason });
            setHoldingBatch(null);
        } catch (e) {
            showToast("Σφάλμα.", "error");
        } finally {
            setIsSavingNote(false);
        }
    };

    // ── Dispatch to Technician (pending_dispatch) ────────────────────────────
    const handleDispatchBatches = async (batchIds: string[]) => {
        // Filter out ids that are already mid-move so concurrent clicks don't
        // stack duplicate requests for the same batch.
        const targetIds = batchIds.filter(id => !movingBatchIds.has(id));
        if (targetIds.length === 0) return;
        markMoving(targetIds, true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyOptimisticPendingDispatch(targetIds, false);
        try {
            const count = await productionRepository.markBatchesDispatched(targetIds, profile?.full_name);
            await invalidateProductionBatches(queryClient);
            showToast(`${formatNumber(count)} παρτίδ${count === 1 ? 'α' : 'ες'} στάλθηκ${count === 1 ? 'ε' : 'αν'} στον Τεχνίτη.`, 'success');
            promptAssignment((batches || []).filter((batch) => targetIds.includes(batch.id)), ProductionStage.Polishing);
            dispatchLiveActivity({ type: 'batch_dispatched', userName: profile?.full_name || 'Κάποιος', count });
        } catch (e: any) {
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving(targetIds, false);
        }
    };

    // ── Recall batches back to pending dispatch ──────────────────────────────
    const handleRecallDispatchBatches = async (batchIds: string[]) => {
        const targetIds = batchIds.filter(id => !movingBatchIds.has(id));
        if (targetIds.length === 0) return;
        markMoving(targetIds, true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot = applyOptimisticPendingDispatch(targetIds, true);
        try {
            const count = await productionRepository.markBatchesPendingDispatch(targetIds, profile?.full_name);
            await invalidateProductionBatches(queryClient);
            showToast(`${formatNumber(count)} παρτίδ${count === 1 ? 'α' : 'ες'} επέστρεψ${count === 1 ? 'ε' : 'αν'} σε Αναμονή.`, 'success');
            dispatchLiveActivity({ type: 'batch_recalled', userName: profile?.full_name || 'Κάποιος', count });
        } catch (e: any) {
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving(targetIds, false);
        }
    };

    const handleMoveBatch = (batch: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => {
        attemptMove(batch, stage, false, options?.pendingDispatch);
    }

    const toggleBatchSelect = useCallback((batchId: string) => {
        setMultiSelectIds(prev => {
            const next = new Set(prev);
            if (next.has(batchId)) next.delete(batchId);
            else next.add(batchId);
            return next;
        });
    }, []);

    const toggleFinderSelectAll = useCallback((batchIds: string[], selectAll: boolean) => {
        setMultiSelectIds(prev => {
            const next = new Set(prev);
            if (selectAll) {
                batchIds.forEach(id => next.add(id));
            } else {
                batchIds.forEach(id => next.delete(id));
            }
            return next;
        });
    }, []);

    const handleFinderMoveToStage = useCallback(
        (batch: ProductionBatch, targetStage: ProductionStage, opts?: { pendingDispatch?: boolean }) => {
            attemptMoveRef.current(batch, targetStage, true, opts?.pendingDispatch);
        },
        [],
    );

    const handleToggleHoldRef = useRef(handleToggleHold);
    handleToggleHoldRef.current = handleToggleHold;
    const handleFinderToggleHold = useCallback((batch: ProductionBatch) => {
        void handleToggleHoldRef.current(batch);
    }, []);

    const handleCardMoveToStage = useCallback(
        (batch: ProductionBatch, targetStage: ProductionStage, opts?: { pendingDispatch?: boolean }) => {
            attemptMoveRef.current(batch, targetStage, false, opts?.pendingDispatch);
        },
        [],
    );
    const handleDeleteBatchRef = useRef(handleDeleteBatch);
    handleDeleteBatchRef.current = handleDeleteBatch;
    const handleArchiveRepairRef = useRef(handleArchiveRepair);
    handleArchiveRepairRef.current = handleArchiveRepair;
    const handleViewHistoryRef = useRef<(batch: ProductionBatch) => void>(() => {});
    const handleDispatchBatchesRef = useRef(handleDispatchBatches);
    handleDispatchBatchesRef.current = handleDispatchBatches;
    const handleRecallDispatchBatchesRef = useRef(handleRecallDispatchBatches);
    handleRecallDispatchBatchesRef.current = handleRecallDispatchBatches;

    const handleCardEditNote = useCallback((batch: ProductionBatch) => setEditingNoteBatch(batch), []);
    const handleCardViewBatch = useCallback((batch: ProductionBatch) => setViewBuildBatch(batch), []);
    const handleCardToggleHold = useCallback((batch: ProductionBatch) => {
        void handleToggleHoldRef.current(batch);
    }, []);
    const handleCardDelete = useCallback((batch: ProductionBatch) => {
        void handleDeleteBatchRef.current(batch);
    }, []);
    const handleCardArchive = useCallback((batch: ProductionBatch) => {
        void handleArchiveRepairRef.current(batch);
    }, []);
    const handleCardViewHistory = useCallback((batch: ProductionBatch) => {
        void handleViewHistoryRef.current(batch);
    }, []);
    const handleDispatchOne = useCallback((batchId: string) => {
        void handleDispatchBatchesRef.current([batchId]);
    }, []);
    const handleRecallOne = useCallback((batchId: string) => {
        void handleRecallDispatchBatchesRef.current([batchId]);
    }, []);
    const handleGroupSelect = useCallback((batchIds: string[], selectAll: boolean) => {
        setMultiSelectIds(prev => {
            const next = new Set(prev);
            batchIds.forEach(id => {
                if (selectAll) next.add(id);
                else next.delete(id);
            });
            return next;
        });
    }, []);

    const handleBulkMove = async () => {
        if (!bulkMoveTarget || multiSelectIds.size === 0) return;
        let batchesToMove = enhancedBatches.filter(b => {
            if (!multiSelectIds.has(b.id) || b.on_hold) return false;
            // Skip any that are already mid-move to avoid duplicate requests.
            if (movingBatchIds.has(b.id)) return false;
            if (b.current_stage !== bulkMoveTarget) return true;
            // Same stage is only valid for Polishing sub-stage switching
            if (bulkMoveTarget === ProductionStage.Polishing && bulkMovePendingDispatch !== undefined) {
                return b.pending_dispatch !== bulkMovePendingDispatch;
            }
            return false;
        });
        if (batchesToMove.length === 0) {
            showToast('Δεν υπάρχουν παρτίδες για μετακίνηση.', 'info');
            return;
        }

        if (bulkMoveTarget === ProductionStage.Ready) {
            const repairOnes = batchesToMove.filter(isRepairProductionBatch);
            batchesToMove = batchesToMove.filter(batch => !isRepairProductionBatch(batch));
            if (repairOnes.length > 0) {
                const yes = await confirm({
                    title: REPAIR_READY_CONFIRM.title,
                    message: repairReadyConfirmMessage(repairOnes.map(repairCodeFor)),
                    confirmText: REPAIR_READY_CONFIRM.confirmText,
                });
                if (!yes) return;
                const completed = await completeRepairBatches(repairOnes, { skipConfirm: true });
                if (!completed) return;
            }
            if (batchesToMove.length === 0) {
                setMultiSelectIds(new Set());
                setBulkMoveTarget(null);
                setBulkMovePendingDispatch(undefined);
                return;
            }
        }

        const allIds = batchesToMove.map(b => b.id);

        // Batches that need an actual stage change
        const stageChangeBatches = batchesToMove.filter(b => b.current_stage !== bulkMoveTarget);
        // Batches already at Polishing that only need their pending_dispatch toggled
        const pendingDispatchToggleBatches = batchesToMove.filter(
            b => b.current_stage === ProductionStage.Polishing && bulkMoveTarget === ProductionStage.Polishing
        );

        markMoving(allIds, true);
        setIsBulkMoving(true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });

        // Capture one snapshot of the cache for rollback, then apply all
        // optimistic updates sequentially against the cache. We only need the
        // first snapshot because setQueryData writes replace the whole array.
        const snapshot: ProductionBatchCacheSnapshot = {
            batches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.batches()),
            boardBatches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.boardBatches()),
        };
        stageChangeBatches.forEach(b => {
            applyOptimisticStage(b.id, bulkMoveTarget!, bulkMovePendingDispatch);
        });
        if (pendingDispatchToggleBatches.length > 0) {
            applyOptimisticPendingDispatch(
                pendingDispatchToggleBatches.map(b => b.id),
                bulkMovePendingDispatch === false ? false : true,
            );
        }

        try {
            await Promise.all([
                ...stageChangeBatches.map(b =>
                    productionRepository.updateBatchStage(b.id, bulkMoveTarget!, profile?.full_name, bulkMovePendingDispatch)
                ),
                ...(pendingDispatchToggleBatches.length > 0
                    ? [bulkMovePendingDispatch === false
                        ? productionRepository.markBatchesDispatched(pendingDispatchToggleBatches.map(b => b.id), profile?.full_name)
                        : productionRepository.markBatchesPendingDispatch(pendingDispatchToggleBatches.map(b => b.id), profile?.full_name)]
                    : []
                ),
            ]);
            await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Μαζική Μετακίνηση Παρτίδων', { count: batchesToMove.length, target_stage: bulkMoveTarget });
            await invalidateOrdersAndBatches(queryClient);
            showToast(`${formatNumber(batchesToMove.length)} παρτίδες μετακινήθηκαν.`, 'success');
            if (bulkMoveTarget === ProductionStage.Setting) promptAssignment(stageChangeBatches, ProductionStage.Setting);
            else if (bulkMoveTarget === ProductionStage.Polishing && bulkMovePendingDispatch === false) promptAssignment(batchesToMove, ProductionStage.Polishing);
            dispatchLiveActivity({ type: 'batch_bulk_moved', userName: profile?.full_name || 'Κάποιος', count: batchesToMove.length, toStage: bulkMoveTarget ?? undefined });
            setMultiSelectIds(new Set());
            setBulkMoveTarget(null);
            setBulkMovePendingDispatch(undefined);
        } catch (e: any) {
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving(allIds, false);
            setIsBulkMoving(false);
        }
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
    handleViewHistoryRef.current = handleViewHistory;

    // Determines next logical stage for "Quick Move" button
    const handleQuickNext = (batch: ProductionBatch) => {
        const nextStage = getNextProductionStage(batch.current_stage, batch);
        if (nextStage) attemptMove(batch, nextStage, false, nextStage === ProductionStage.Polishing ? true : undefined);
    };

    const groupedStageBatches = useMemo(() => {
        return STAGES.reduce<Record<string, Record<string, Record<string, (ProductionBatch & { customer_name?: string })[]>>>>((acc, stage) => {
            acc[stage.id] = groupProductionBatchesForDisplay(
                stageBatchesByStage[stage.id] || [],
                collectionsMap,
                groupMode,
                sortOrder,
            );
            return acc;
        }, {});
    }, [stageBatchesByStage, groupMode, sortOrder, collectionsMap]);

    // ── Polishing column sub-groups: pending dispatch vs dispatched ──────────
    const polishingPendingBatches = useMemo(
        () => (stageBatchesByStage[ProductionStage.Polishing] || []).filter(b => b.pending_dispatch),
        [stageBatchesByStage]
    );
    const polishingDispatchedBatches = useMemo(
        () => (stageBatchesByStage[ProductionStage.Polishing] || []).filter(b => !b.pending_dispatch),
        [stageBatchesByStage]
    );
    const groupedPolishingPending = useMemo(
        () => groupProductionBatchesForDisplay(polishingPendingBatches as any, collectionsMap, groupMode, sortOrder),
        [polishingPendingBatches, collectionsMap, groupMode, sortOrder]
    );
    const groupedPolishingDispatched = useMemo(
        () => groupProductionBatchesForDisplay(polishingDispatchedBatches as any, collectionsMap, groupMode, sortOrder),
        [polishingDispatchedBatches, collectionsMap, groupMode, sortOrder]
    );

    const preparationBatches = useMemo(
        () => enhancedBatches.filter(batch => [ProductionStage.Waxing, ProductionStage.Casting].includes(batch.current_stage)),
        [enhancedBatches]
    );

    const technicianBatches = useMemo(
        () => stageBatchesByStage[ProductionStage.Polishing] || [],
        [stageBatchesByStage]
    );

    const labelingBatches = useMemo(
        () => (stageBatchesByStage[ProductionStage.Labeling] || []).filter(batch => !batch.on_hold),
        [stageBatchesByStage]
    );
    const labelingBulkInFlightCount = useMemo(
        () => labelingBulkMoveIds.filter(id => movingBatchIds.has(id)).length,
        [labelingBulkMoveIds, movingBatchIds]
    );
    const labelingBulkTotal = labelingBulkMoveIds.length;
    const isCompletingAllLabeling = isBulkMoving && labelingBulkTotal > 0;
    const labelingBulkProgress = getMovementProgressPercent(
        labelingBulkTotal - labelingBulkInFlightCount,
        labelingBulkTotal
    );
    const visibleLabelingBulkProgress = isCompletingAllLabeling
        ? Math.max(12, labelingBulkProgress)
        : 0;

    // Handle Print Request with Modal (New Logic)
    const handlePrintRequest = (batchesToPrint: EnhancedProductionBatch[], type: PrintSelectorType) => {
        // Filter out completed if needed, but usually we print whatever is passed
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

    const handleCompleteAllLabeling = async () => {
        // Skip any batches already mid-move to avoid conflicting transitions.
        const eligible = labelingBatches.filter(b => !movingBatchIds.has(b.id));
        if (eligible.length === 0) {
            showToast("Δεν υπάρχουν παρτίδες για ολοκλήρωση.", "info");
            return;
        }
        const repairOnes = eligible.filter(isRepairProductionBatch);
        const targetBatches = eligible.filter(b => !isRepairProductionBatch(b));
        if (repairOnes.length > 0) {
            const yes = await confirm({
                title: REPAIR_READY_CONFIRM.title,
                message: repairReadyConfirmMessage(repairOnes.map(repairCodeFor)),
                confirmText: REPAIR_READY_CONFIRM.confirmText,
            });
            if (!yes) return;
            const completed = await completeRepairBatches(repairOnes, { skipConfirm: true });
            if (!completed) return;
        }
        if (targetBatches.length === 0) return;
        const allIds = targetBatches.map(b => b.id);

        // Lock all target batches, cancel in-flight refetches, apply optimistic
        // column jumps immediately so cards appear in Έτοιμα without waiting for
        // the server. Rollback the entire cache on any error.
        markMoving(allIds, true);
        setLabelingBulkMoveIds(allIds);
        setIsBulkMoving(true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        await queryClient.cancelQueries({ queryKey: productionKeys.boardBatches() });
        const snapshot: ProductionBatchCacheSnapshot = {
            batches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.batches()),
            boardBatches: queryClient.getQueryData<ProductionBatch[]>(productionKeys.boardBatches()),
        };
        targetBatches.forEach(b => {
            applyOptimisticStage(b.id, ProductionStage.Ready);
        });

        try {
            // bulkUpdateBatchStages is the safe, authoritative path:
            // • Fetches fresh batch state once from the DB (no N individual fetches)
            // • Runs N UPDATE mutations in parallel
            // • Writes all stage-history rows in a single INSERT
            // • Calls syncOrderStatus once per UNIQUE order_id (deduplication)
            const result = await productionRepository.bulkUpdateBatchStages(
                allIds,
                ProductionStage.Ready,
                profile?.full_name
            );
            await auditRepository.logAction(
                profile?.full_name || 'Σύστημα',
                'Μαζική Ολοκλήρωση Ετικετών',
                { moved: result.movedCount, skipped: result.skippedCount, target_stage: ProductionStage.Ready }
            );
            await invalidateOrdersAndBatches(queryClient);
            showToast(
                result.movedCount > 0
                    ? `${formatNumber(result.movedCount)} παρτίδες ολοκληρώθηκαν.${
                          result.skippedCount > 0 ? ` (${formatNumber(result.skippedCount)} παραλείφθηκαν)` : ''
                      }`
                    : 'Δεν υπήρξαν παρτίδες που μπόρεσαν να μετακινηθούν.',
                result.movedCount > 0 ? 'success' : 'info'
            );
            if (result.movedCount > 0) {
                dispatchLiveActivity({ type: 'batch_labeling_complete', userName: profile?.full_name || 'Κάποιος', count: result.movedCount, toStage: ProductionStage.Ready });
            }
        } catch (e: any) {
            console.error("Complete all labeling failure:", e);
            rollbackBatchesCache(snapshot);
            showToast(`Σφάλμα: ${e.message}`, 'error');
        } finally {
            markMoving(allIds, false);
            setLabelingBulkMoveIds([]);
            setIsBulkMoving(false);
        }
    };

    const handlePrintStageLabels = (stageId: string) => {
        const stageBatches = (stageBatchesByStage[stageId] || []).filter(batch => !batch.on_hold);

        if (stageBatches.length === 0) {
            showToast("Δεν υπάρχουν παρτίδες για εκτύπωση.", "info");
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
        const stageConf = STAGES.find(s => s.id === stageId);
        if (!stageConf) return;
        const list = stageBatchesByStage[stageId] || [];
        if (list.length === 0) {
            showToast('Δεν υπάρχουν παρτίδες για εκτύπωση.', 'info');
            return;
        }
        setPrintSelectorState({
            isOpen: true,
            type: 'stagePdf',
            batches: list,
            stageMeta: { stageId, stageName: stageConf.label },
        });
    };

    const handleAssemblyOrderPrintConfirm = (
        selectedOrderIds: string[],
        stageFilter: ProductionStage[] | null,
        opts: { includeInProduction: boolean; includeNotInProduction: boolean }
    ) => {
        if (!onPrintAssembly) return;

        const includeInProduction = !!opts?.includeInProduction;
        const includeNotInProduction = !!opts?.includeNotInProduction;
        if (!includeInProduction && !includeNotInProduction) {
            showToast("Επιλέξτε τουλάχιστον μία επιλογή: «Σε παραγωγή» ή «Εκτός παραγωγής».", "info");
            return;
        }

        // Base rows are always derived from order items (ordered - ready).
        // Then we can optionally keep only the part that is already in production,
        // and/or the part that exists in the order but is not yet in production.
        const selectedCandidates = assemblyOrderCandidates.filter((candidate) => selectedOrderIds.includes(candidate.order.id));
        const baseRows = selectedCandidates.flatMap((candidate) => candidate.rows);

        // Qty currently in production (any non-Ready stage) per order+sku+variant+size
        const inProductionQtyByKey = new Map<string, number>();
        enhancedBatches.forEach((b) => {
            if (!b.order_id) return;
            if (!selectedOrderIds.includes(b.order_id)) return;
            if (!requiresAssemblyStage(b.sku) || isSpecialCreationSku(b.sku)) return;
            if (b.current_stage === ProductionStage.Ready) return;
            const key = [b.order_id, b.sku, b.variant_suffix || '', b.size_info || ''].join('::');
            inProductionQtyByKey.set(key, (inProductionQtyByKey.get(key) || 0) + (b.quantity || 0));
        });

        // If stage filter is used, "in production" is constrained to those stages.
        const stageFilteredQtyByKey = new Map<string, number>();
        if (stageFilter && stageFilter.length > 0) {
            const stageSet = new Set(stageFilter);
            enhancedBatches.forEach((b) => {
                if (!b.order_id) return;
                if (!selectedOrderIds.includes(b.order_id)) return;
                if (!requiresAssemblyStage(b.sku) || isSpecialCreationSku(b.sku)) return;
                if (!stageSet.has(b.current_stage)) return;
                if (b.on_hold) return; // keep existing behavior for stage-filtered print
                const key = [b.order_id, b.sku, b.variant_suffix || '', b.size_info || ''].join('::');
                stageFilteredQtyByKey.set(key, (stageFilteredQtyByKey.get(key) || 0) + (b.quantity || 0));
            });
        }

        const rows: AssemblyPrintRow[] = [];
        baseRows.forEach((r) => {
            const key = [r.order_id, r.sku, r.variant_suffix || '', r.size_info || ''].join('::');
            const remainingQty = r.quantity || 0;
            if (remainingQty <= 0) return;

            const totalInProd = inProductionQtyByKey.get(key) || 0;
            const cappedInProd = Math.min(remainingQty, Math.max(0, totalInProd));

            const inProdQtyToPrint =
                stageFilter && stageFilter.length > 0
                    ? Math.min(remainingQty, Math.max(0, stageFilteredQtyByKey.get(key) || 0))
                    : cappedInProd;

            const notInProdQtyToPrint = Math.max(0, remainingQty - cappedInProd);

            const finalQty =
                (includeInProduction ? inProdQtyToPrint : 0) +
                (includeNotInProduction ? notInProdQtyToPrint : 0);

            if (finalQty <= 0) return;

            rows.push({
                ...r,
                id: `${r.id}::filtered`,
                quantity: finalQty,
            });
        });

        if (rows.length === 0) {
            showToast(
                stageFilter && stageFilter.length > 0
                    ? "Δεν βρέθηκαν ποσότητες για εκτύπωση με τα επιλεγμένα φίλτρα."
                    : "Δεν βρέθηκαν assembly είδη για τις επιλεγμένες εντολές.",
                "info"
            );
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
            const printQueue = buildLabelPrintQueue(selected as EnhancedProductionBatch[], labelPrintSortMode, productsMap, ordersMap);
            if (printQueue.length > 0 && onPrintLabels) {
                onPrintLabels(printQueue);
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

    const renderBatchCard = useCallback((
        batch: ProductionBatch & { customer_name?: string },
        options?: { onRecallDispatch?: (batchId: string) => void }
    ) => {
        const timedBatch = withProductionTiming(batch as EnhancedProductionBatch, timingByBatchId);
        return (
            <ProductionBatchCard
                batch={timedBatch}
                onDragStart={handleDragStart}
                onMoveToStage={handleCardMoveToStage}
                onEditNote={handleCardEditNote}
                onToggleHold={handleCardToggleHold}
                onDelete={handleCardDelete}
                onArchive={isRepairProductionBatch(batch) ? handleCardArchive : undefined}
                onClick={handleCardViewBatch}
                onViewHistory={handleCardViewHistory}
                isSelected={multiSelectIds.has(batch.id)}
                onToggleSelect={(e) => { e.stopPropagation(); toggleBatchSelect(batch.id); }}
                onDispatch={batch.current_stage === ProductionStage.Polishing && batch.pending_dispatch ? () => handleDispatchOne(batch.id) : undefined}
                onRecallDispatch={options?.onRecallDispatch && batch.current_stage === ProductionStage.Polishing && !batch.pending_dispatch ? () => options.onRecallDispatch!(batch.id) : undefined}
                isMoving={movingBatchIds.has(batch.id)}
            />
        );
    }, [
        timingByBatchId,
        handleDragStart,
        handleCardMoveToStage,
        handleCardEditNote,
        handleCardToggleHold,
        handleCardDelete,
        handleCardArchive,
        handleCardViewBatch,
        handleCardViewHistory,
        multiSelectIds,
        toggleBatchSelect,
        handleDispatchOne,
        movingBatchIds,
    ]);

    /** Τα βήματα της ροής με τη σειρά· ο Τεχνίτης χωρίζεται σε «προς» και «στον». */
    const isDelayed = (batch: ProductionBatch) => !batch.on_hold && !!timingByBatchId.get(batch.id)?.isDelayed;
    const lanes: ProductionLane[] = STAGES.flatMap((stage): ProductionLane[] => {
        if (stage.id === ProductionStage.Polishing) {
            const dispatching = polishingPendingBatches.some(batch => movingBatchIds.has(batch.id));
            return [
                {
                    key: 'polishing-pending',
                    stage: stage.id,
                    pendingDispatch: true,
                    label: 'Προς τεχνίτη',
                    icon: <Truck size={20} />,
                    bar: 'bg-teal-500',
                    tint: 'text-teal-600',
                    batches: polishingPendingBatches,
                    grouped: groupedPolishingPending as ProductionLane['grouped'],
                    late: polishingPendingBatches.filter(isDelayed).length,
                    renderBatch: batch => renderBatchCard(batch),
                    actions: (
                        <Button size="sm" onClick={() => handleDispatchBatches(polishingPendingBatches.map(b => b.id))} disabled={dispatching} title="Αποστολή όλων στον Τεχνίτη">
                            {dispatching ? <Spinner size={14} /> : null}
                            Αποστολή όλων
                        </Button>
                    ),
                },
                {
                    key: 'polishing-dispatched',
                    stage: stage.id,
                    pendingDispatch: false,
                    label: 'Στον τεχνίτη',
                    icon: stage.icon,
                    bar: 'bg-blue-500',
                    tint: 'text-blue-600',
                    batches: polishingDispatchedBatches,
                    grouped: groupedPolishingDispatched as ProductionLane['grouped'],
                    late: polishingDispatchedBatches.filter(isDelayed).length,
                    renderBatch: batch => renderBatchCard(batch, { onRecallDispatch: handleRecallOne }),
                },
            ];
        }
        const stageBatches = stageBatchesByStage[stage.id] || [];
        const completing = stage.id === ProductionStage.Labeling && isCompletingAllLabeling;
        return [{
            key: stage.id,
            stage: stage.id,
            label: stage.label,
            icon: stage.icon,
            bar: `bg-${stage.color}-500`,
            tint: `text-${stage.color}-600`,
            batches: stageBatches,
            grouped: (groupedStageBatches[stage.id] || {}) as ProductionLane['grouped'],
            late: stageBatches.filter(isDelayed).length,
            busy: completing,
            renderBatch: batch => renderBatchCard(batch),
            emptyState: completing ? <div className="p-1"><MovementSkeletonStack count={Math.min(3, Math.max(1, labelingBulkTotal))} /></div> : undefined,
            actions: stage.id === ProductionStage.Setting ? (
                <IconButton icon={ClipboardList} size="sm" label="Πέτρες Καρφωτή" onClick={() => setShowSettingStones(true)} />
            ) : stage.id === ProductionStage.Labeling ? (
                <>
                    <Button size="sm" className="relative overflow-hidden" onClick={() => handleCompleteAllLabeling()} disabled={isBulkMoving || isProcessingSplit} aria-busy={isCompletingAllLabeling || undefined}>
                        {isCompletingAllLabeling ? <Spinner size={14} /> : <CheckCircle size={14} className="text-emerald-700" />}
                        Ολοκλήρωση όλων
                        {isCompletingAllLabeling && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-500 transition-[width] duration-300" style={{ width: `${visibleLabelingBulkProgress}%` }} />}
                    </Button>
                    <IconButton icon={Tag} size="sm" label="Εκτύπωση Ετικετών Σταδίου" onClick={() => handlePrintStageLabels(stage.id)} />
                </>
            ) : undefined,
        }];
    });

    if (isLoading) return <IliosLoader shape="board" withHeader variant="section" detail="Παραγωγή" />;

    if (batchesError) {
        return (
            <PageErrorState
                message="Δεν ήταν δυνατή η φόρτωση παρτίδων παραγωγής."
                detail={(batchesErr as Error)?.message}
                onRetry={() => refetchBatches()}
            />
        );
    }

    return (
        <div className="flex h-full min-h-0 flex-1 flex-col gap-2 overflow-hidden md:gap-3">
            {assignmentPrompt}

            <DesktopPageHeader
                padding="compact"
                icon={Factory}
                title="Παραγωγή"
                tailClassName="relative flex w-full min-w-0 flex-1 flex-wrap items-center gap-2"
                tail={(
                    <>
                        <div className="min-w-60 flex-1 lg:max-w-xl">
                            <ProductionBatchFinder
                                batches={enhancedBatches}
                                multiSelectIds={multiSelectIds}
                                movingBatchIds={movingBatchIds}
                                timingByBatchId={timingByBatchId}
                                onToggleSelect={toggleBatchSelect}
                                onToggleSelectAll={toggleFinderSelectAll}
                                onViewBatch={setViewBuildBatch}
                                onMoveToStage={handleFinderMoveToStage}
                                onToggleHold={handleFinderToggleHold}
                                onEditNote={setEditingNoteBatch}
                            />
                        </div>
                        <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
                            <ToolbarMenu
                                label="Εκτυπώσεις & εργαλεία"
                                icon={Printer}
                                sections={[
                                    {
                                        title: 'Εκτυπώσεις',
                                        items: [
                                            { id: 'preparation', label: 'Εκτύπωση Προετοιμασίας', icon: BookOpen, onSelect: () => handlePrintRequest(preparationBatches, 'preparation') },
                                            { id: 'technician', label: 'Εκτύπωση Τεχνίτη', icon: Hammer, onSelect: () => handlePrintRequest(technicianBatches, 'technician') },
                                            { id: 'assembly', label: 'Συναρμολόγηση', icon: Layers, onSelect: () => setAssemblyOrderSelectorOpen(true), disabled: assemblyOrderCandidates.length === 0 },
                                            { id: 'aggregated', label: 'Συγκεντρωτική Εκτύπωση', icon: FileText, onSelect: () => handlePrintRequest(enhancedBatches, 'aggregated') },
                                        ],
                                    },
                                    {
                                        title: 'Εργαλεία',
                                        items: [
                                            { id: 'molds', label: 'Υπολογισμός Λάστιχων', icon: Grid, onSelect: () => setIsMoldModalOpen(true) },
                                            { id: 'stones', label: 'Πέτρες Καρφωτή', icon: Gem, onSelect: () => setShowSettingStones(true) },
                                        ],
                                    },
                                ]}
                            />
                            <HeaderPrimaryButton
                                icon={ClipboardList}
                                onClick={() => setQuickPickerOpen(true)}
                                disabled={quickPickEntries.length === 0}
                                title={quickPickEntries.length > 0 ? 'Άμεση Διαχείριση Παραγωγής' : 'Δεν υπάρχουν πελάτες σε παραγωγή'}
                            >
                                Άμεση διαχείριση
                            </HeaderPrimaryButton>
                        </div>
                    </>
                )}
                belowClassName="mt-3"
                below={(
                    <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                            <ProductionHealthPanel
                                summary={productionHealthSummary}
                                notes={activeProductionNotes}
                                onFilterClick={(type) => setOverviewModal({ isOpen: true, type })}
                            />
                            {(pendingRepairBatches.length > 0 || showRepairIntake) && (
                                <Button size="sm" icon={Wrench} aria-expanded={showRepairIntake} onClick={() => setShowRepairIntake(value => !value)} className={showRepairIntake ? 'border-slate-300 bg-slate-100' : ''}>
                                    {pendingRepairBatches.length === 1 ? '1 επισκευή περιμένει στάδιο' : `${formatNumber(pendingRepairBatches.length)} επισκευές περιμένουν στάδιο`}
                                    <ChevronDown size={14} className={`text-slate-400 transition-transform ${showRepairIntake ? 'rotate-180' : ''}`} aria-hidden />
                                </Button>
                            )}
                            <div className="ml-auto flex flex-wrap items-center gap-2">
                                <SegmentedControl
                                    size="sm"
                                    label="Ομαδοποίηση παρτίδων"
                                    value={groupMode}
                                    onChange={(value) => setGroupMode(value)}
                                    options={[
                                        { value: 'gender', label: 'Κατά φύλο' },
                                        { value: 'customer', label: 'Ανά πελάτη' },
                                    ]}
                                />
                                <select aria-label="Ταξινόμηση παρτίδων" value={sortOrder} onChange={(e) => setSortOrder(e.target.value as typeof sortOrder)} className={VIEW_SELECT}>
                                    <option value="alpha">Αλφαβητικά</option>
                                    <option value="newest">Νεότερα πρώτα</option>
                                    <option value="oldest">Παλαιότερα πρώτα</option>
                                </select>
                                <select
                                    aria-label="Εμφάνιση παρτίδων"
                                    value={workflowFilter}
                                    onChange={(e) => setWorkflowFilter(e.target.value as typeof workflowFilter)}
                                    className={`${VIEW_SELECT} ${workflowFilter === 'all' ? '' : 'border-laurel-500! bg-laurel-50!'}`}
                                >
                                    <option value="all">Όλες οι παρτίδες</option>
                                    <option value="repair">Μόνο επισκευές</option>
                                    <option value="consignment">Μόνο παρακαταθήκες{consignmentBatchCount > 0 ? ` (${formatNumber(consignmentBatchCount)})` : ''}</option>
                                </select>
                            </div>
                        </div>
                        {showRepairIntake && (
                            <div className="max-h-[45vh] overflow-y-auto rounded-2xl border border-slate-200 bg-white">
                                <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-2.5">
                                    <div>
                                        <h3 className="text-sm font-semibold text-slate-900">Νέες επισκευές προς δρομολόγηση</h3>
                                        <p className="text-xs text-slate-500">Επιλέξτε στάδιο. Η καρτέλα Επισκευής ενημερώνεται αυτόματα.</p>
                                    </div>
                                    <IconButton icon={X} size="sm" label="Κλείσιμο" onClick={() => setShowRepairIntake(false)} />
                                </div>
                                {pendingRepairBatches.length === 0 ? (
                                    <p className="px-4 py-5 text-center text-sm text-slate-500">Δεν υπάρχουν νέες Επισκευές προς δρομολόγηση.</p>
                                ) : (
                                    <div className="divide-y divide-slate-100">
                                        {pendingRepairBatches.map(batch => (
                                            <div key={batch.id} className="flex flex-wrap items-center gap-3 px-4 py-2.5">
                                                {batch.product_image ? (
                                                    <img src={batch.product_image} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-slate-200 object-cover" />
                                                ) : (
                                                    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-slate-100 text-slate-500"><Wrench size={18} /></div>
                                                )}
                                                <div className="w-56 min-w-0">
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <SkuColorizedText sku={batch.sku} suffix={batch.variant_suffix || ''} gender={batch.product_details?.gender} className="text-sm" />
                                                        <span className="text-xs font-semibold tabular-nums text-slate-700">{formatNumber(batch.quantity)} τεμ.</span>
                                                    </div>
                                                    <div className="truncate text-xs text-slate-600"><CustomerNameLabel name={batch.customer_name || 'Χωρίς πελάτη'} retail={batch.customer_is_retail} /></div>
                                                    <RepairBadge compact code={batch.repair_code} className="mt-0.5" />
                                                </div>
                                                <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
                                                    {PRODUCTION_STAGES.filter(stage => stage.id !== ProductionStage.AwaitingDelivery && stage.id !== ProductionStage.Ready).flatMap(stage => {
                                                        if (stage.id !== ProductionStage.Polishing) {
                                                            return [
                                                                <Button key={stage.id} size="sm" onClick={() => handleCardMoveToStage(batch, stage.id)}>
                                                                    <span className={`h-2 w-2 rounded-full bg-${stage.colorKey}-500`} aria-hidden />
                                                                    {stage.label}
                                                                </Button>,
                                                            ];
                                                        }
                                                        return [
                                                            <Button
                                                                key={`${stage.id}-pending`}
                                                                size="sm"
                                                                onClick={() => handleCardMoveToStage(batch, stage.id, { pendingDispatch: true })}
                                                                title={getPolishingSubStageLabel('pending')}
                                                            >
                                                                <span className="h-2 w-2 rounded-full bg-teal-500" aria-hidden />
                                                                Τεχνίτης σε αναμονή
                                                            </Button>,
                                                            <Button
                                                                key={`${stage.id}-dispatched`}
                                                                size="sm"
                                                                onClick={() => handleCardMoveToStage(batch, stage.id, { pendingDispatch: false })}
                                                                title={getPolishingSubStageLabel('dispatched')}
                                                            >
                                                                <span className="h-2 w-2 rounded-full bg-blue-500" aria-hidden />
                                                                Στον τεχνίτη
                                                            </Button>,
                                                        ];
                                                    })}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                )}
            />

            <ProductionBoard
                lanes={lanes}
                groupMode={groupMode}
                sortOrder={sortOrder}
                genderConfig={GENDER_CONFIG}
                multiSelectIds={multiSelectIds}
                movingBatchIds={movingBatchIds}
                dragging={draggedBatchId !== null}
                onToggleGroupSelect={handleGroupSelect}
                onOpenList={(lane) => {
                    if (lane.pendingDispatch !== undefined) setStageInspectorInitialPolishingTab(lane.pendingDispatch ? 'pending' : 'dispatched');
                    setStageInspectorStage(lane.stage);
                }}
                onDrop={(lane) => { void handleDrop(lane.stage, lane.pendingDispatch); }}
                onDragEnd={handleDragEnd}
                emptyBoard={(
                    <EmptyState
                        icon={Factory}
                        title={workflowFilter === 'all' ? 'Δεν υπάρχει τίποτα στην παραγωγή' : 'Καμία παρτίδα με αυτό το φίλτρο'}
                        hint={workflowFilter === 'all' ? 'Στείλτε μια εντολή στην παραγωγή από τις Παραγγελίες και θα εμφανιστεί εδώ.' : 'Επιλέξτε «Όλες οι παρτίδες» για να δείτε τις υπόλοιπες.'}
                    />
                )}
            />

            {splitModalState && (
                <SplitBatchModal
                    state={splitModalState}
                    onClose={() => setSplitModalState(null)}
                    onConfirm={handleConfirmSplit}
                    isProcessing={isProcessingSplit}
                />
            )}

            {editingNoteBatch && (
                <EditBatchNoteModal
                    batch={editingNoteBatch}
                    onClose={() => setEditingNoteBatch(null)}
                    onSave={handleSaveNote}
                    isProcessing={isSavingNote}
                />
            )}

            {bulkNoteOpen && (
                <BulkNoteModal
                    count={multiSelectIds.size}
                    onClose={() => setBulkNoteOpen(false)}
                    onSave={handleBulkSaveNote}
                    isProcessing={isSavingBulkNote}
                />
            )}

            {holdingBatch && (
                <HoldBatchModal
                    batch={holdingBatch}
                    onClose={() => setHoldingBatch(null)}
                    onConfirm={confirmHold}
                    isProcessing={isSavingNote}
                />
            )}

            <QuickProductionPickerModal
                isOpen={quickPickerOpen}
                onClose={() => setQuickPickerOpen(false)}
                entries={quickPickEntries}
                onSelect={setQuickManageOrder}
            />

            {quickManageOrder && collections && (
                <ProductionSendModal
                    order={quickManageOrder}
                    products={products}
                    materials={materials}
                    existingBatches={batchesByOrderId.get(quickManageOrder.id) || []}
                    onClose={() => { setQuickManageOrder(null); setQuickPickerOpen(false); }}
                    onOrderUpdated={setQuickManageOrder}
                    collections={collections}
                    userName={profile?.full_name || 'Σύστημα'}
                    onPrintAggregated={onPrintAggregated}
                    onPrintStageBatches={onPrintStageBatches}
                    onBack={() => setQuickManageOrder(null)}
                    onShipmentRequest={(mode) => {
                        void openShipmentModal(quickManageOrder, mode);
                    }}
                />
            )}

            {shipmentModalOrder && (
                <ShipmentCreationModal
                    order={shipmentModalOrder}
                    batches={enhancedBatches}
                    products={products}
                    deliveryPlanId={null}
                    variant={shipmentModalVariant}
                    userName={profile?.full_name || 'Σύστημα'}
                    onConfirm={handleConfirmShipmentFromProduction}
                    onClose={() => setShipmentModalOrder(null)}
                />
            )}

            {viewBuildBatch && molds && (
                <BatchBuildModal
                    batch={viewBuildBatch}
                    allMaterials={materials}
                    allMolds={molds}
                    allProducts={products}
                    onClose={() => setViewBuildBatch(null)}
                    onMove={handleMoveBatch}
                    onEditNote={(b) => setEditingNoteBatch(b)}
                    onToggleHold={handleToggleHold}
                    onViewHistory={handleViewHistory}
                    isMovingBatch={movingBatchIds.has(viewBuildBatch.id)}
                />
            )}

            {isMoldModalOpen && orders && batches && (
                <ProductionMoldRequirementsModal
                    isOpen={isMoldModalOpen}
                    onClose={() => setIsMoldModalOpen(false)}
                    orders={orders || []}
                    batches={batches || []}
                    products={products}
                    molds={molds}
                />
            )}

            <AssemblyOrderSelectorModal
                isOpen={assemblyOrderSelectorOpen}
                onClose={() => setAssemblyOrderSelectorOpen(false)}
                candidates={assemblyOrderCandidates}
                onConfirm={handleAssemblyOrderPrintConfirm}
            />

            {printSelectorState.isOpen && (
                <PrintSelectorModal
                    isOpen={printSelectorState.isOpen}
                    onClose={() => setPrintSelectorState({ isOpen: false, type: '', batches: [] })}
                    onConfirm={executePrint}
                    batches={printSelectorState.batches}
                    type={printSelectorState.type}
                    stageMeta={printSelectorState.stageMeta}
                    title={
                        printSelectorState.type === 'technician' ? 'Εκτύπωση Τεχνίτη' :
                            printSelectorState.type === 'preparation' ? 'Εκτύπωση Προετοιμασίας' :
                                printSelectorState.type === 'assembly' ? 'Εκτύπωση Συναρμολόγησης' :
                                    printSelectorState.type === 'labels' ? 'Εκτύπωση Ετικετών' :
                                        printSelectorState.type === 'stagePdf'
                                            ? `Φύλλο σταδίου — ${printSelectorState.stageMeta?.stageName ?? ''}`
                                            : 'Συγκεντρωτική Εκτύπωση'
                    }
                    labelSortMode={printSelectorState.type === 'labels' ? labelPrintSortMode : undefined}
                    onLabelSortModeChange={printSelectorState.type === 'labels' ? setLabelPrintSortMode : undefined}
                    showPolishingSubstages={printSelectorState.type === 'technician'}
                />
            )}

            {overviewModal && (
                <ProductionOverviewModal
                    isOpen={overviewModal.isOpen}
                    onClose={() => setOverviewModal(null)}
                    title={
                        overviewModal.type === 'active' ? 'Ενεργές Παρτίδες' :
                            overviewModal.type === 'delayed' ? 'Καθυστερημένες Παρτίδες' :
                                overviewModal.type === 'onHold' ? 'Παρτίδες σε Αναμονή' : 'Έτοιμες Παρτίδες'
                    }
                    filterType={overviewModal.type}
                    batches={timedEnhancedBatches}
                    collections={collections || []}
                    onMoveToStage={(b, stage, opts) => attemptMove(b, stage, false, opts?.pendingDispatch)}
                    onEditNote={(b: ProductionBatch) => setEditingNoteBatch(b)}
                    onToggleHold={(b: ProductionBatch) => handleToggleHold(b)}
                    onDelete={(b: ProductionBatch) => handleDeleteBatch(b)}
                    onClick={(b: ProductionBatch) => setViewBuildBatch(b)}
                    onViewHistory={handleViewHistory}
                    movingBatchIds={movingBatchIds}
                />
            )}

            <BatchHistoryModal
                isOpen={!!historyModalBatch}
                onClose={() => setHistoryModalBatch(null)}
                batch={historyModalBatch}
                history={batchHistory}
            />

            {showSettingStones && orders && (
                <DesktopSettingStoneModal
                    batches={enhancedBatches}
                    orders={orders}
                    allProducts={products}
                    allMaterials={materials}
                    onClose={() => setShowSettingStones(false)}
                />
            )}

            {stageInspectorStage && (() => {
                const stageConf = STAGES.find(s => s.id === stageInspectorStage)!;
                const stageBatches = (stageBatchesByStage[stageInspectorStage] || []).map(batch => withProductionTiming(batch, timingByBatchId));
                return (
                    <StageInspectorModal
                        stage={stageConf}
                        batches={stageBatches}
                        onClose={() => setStageInspectorStage(null)}
                        onMoveBatch={(b, targetStage, opts) => { attemptMove(b, targetStage, false, opts?.pendingDispatch); }}
                        onToggleHold={handleToggleHold}
                        onEditNote={(b) => setEditingNoteBatch(b)}
                        onOpenPdfBatchPicker={
                            onPrintStageBatches && stageInspectorStage
                                ? () => handleOpenStagePdfBatchPicker(stageInspectorStage)
                                : undefined
                        }
                        onDispatchBatches={stageInspectorStage === ProductionStage.Polishing ? handleDispatchBatches : undefined}
                        onRecallBatches={stageInspectorStage === ProductionStage.Polishing ? handleRecallDispatchBatches : undefined}
                        initialPolishingTab={stageInspectorStage === ProductionStage.Polishing ? stageInspectorInitialPolishingTab : undefined}
                        movingBatchIds={movingBatchIds}
                    />
                );
            })()}

            {/* BULK MOVE FLOATING BAR */}
            {(multiSelectIds.size > 0 || isBulkMoving) && ReactDOM.createPortal(
                (() => {
                    // Count of batches from the current selection that are
                    // still mid-move — used so the bar stays visible until
                    // every optimistic bulk operation has reconciled with
                    // the server.
                    const inFlightSelectedCount = Array.from(multiSelectIds).filter(id => movingBatchIds.has(id)).length;
                    const bulkProgress = getMovementProgressPercent(multiSelectIds.size - inFlightSelectedCount, multiSelectIds.size);
                    const visibleBulkProgress = isBulkMoving ? Math.max(12, bulkProgress) : 0;
                    return (
                <div className="fixed bottom-6 inset-x-0 flex justify-center z-300 pointer-events-none px-4">
                    <div role="toolbar" aria-label="Ενέργειες επιλεγμένων παρτίδων" className="pointer-events-auto relative flex w-full max-w-3xl flex-wrap items-center gap-3 overflow-hidden rounded-2xl bg-laurel-900 px-4 py-3 text-white shadow-2xl animate-in slide-in-from-bottom-4 duration-200">
                        {isBulkMoving && (
                            <div
                                className="absolute inset-x-0 bottom-0 h-0.5 bg-emerald-500 transition-[width] duration-300"
                                style={{ width: `${visibleBulkProgress}%` }}
                            />
                        )}
                        <span className="whitespace-nowrap text-sm font-medium">
                            <span className="mr-1 text-base font-semibold tabular-nums">{multiSelectIds.size}</span>
                            {isBulkMoving && inFlightSelectedCount > 0
                                ? `Μετακινείται ${formatNumber(inFlightSelectedCount)}…`
                                : 'επιλεγμένες παρτίδες'}
                        </span>
                        <div className="min-w-48 flex-1">
                            <select
                                aria-label="Στάδιο προορισμού"
                                value={bulkMoveTarget === ProductionStage.Polishing ? (bulkMovePendingDispatch ? 'Polishing__pending' : 'Polishing__dispatched') : (bulkMoveTarget || '')}
                                onChange={e => {
                                    const val = e.target.value;
                                    if (val === 'Polishing__pending') {
                                        setBulkMoveTarget(ProductionStage.Polishing);
                                        setBulkMovePendingDispatch(true);
                                    } else if (val === 'Polishing__dispatched') {
                                        setBulkMoveTarget(ProductionStage.Polishing);
                                        setBulkMovePendingDispatch(false);
                                    } else {
                                        setBulkMoveTarget((val as ProductionStage) || null);
                                        setBulkMovePendingDispatch(undefined);
                                    }
                                }}
                                className="h-10 w-full cursor-pointer rounded-xl border border-white/20 bg-white px-3 text-sm font-medium text-slate-900 outline-hidden focus:ring-3 focus:ring-laurel-500/40"
                            >
                                <option value="" disabled>Επιλογή σταδίου...</option>
                                {STAGES.map(s => {
                                    if (s.id === ProductionStage.Polishing) {
                                        return (
                                            <React.Fragment key={s.id}>
                                                <option value="Polishing__pending">{s.label} • Αναμονή</option>
                                                <option value="Polishing__dispatched">{s.label} • Στον Τεχν.</option>
                                            </React.Fragment>
                                        );
                                    }
                                    return (
                                        <option key={s.id} value={s.id}>{s.label}</option>
                                    );
                                })}
                            </select>
                        </div>
                        <button
                            type="button"
                            onClick={handleBulkMove}
                            disabled={!bulkMoveTarget || isBulkMoving}
                            className="flex h-10 shrink-0 items-center gap-2 rounded-xl bg-white px-4 text-sm font-semibold text-slate-900 transition-colors hover:bg-slate-200 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-white/50"
                        >
                            {isBulkMoving ? <Spinner size={16} /> : <MoveRight size={16} />}
                            Μετακίνηση
                        </button>
                        <button
                            type="button"
                            onClick={() => setBulkNoteOpen(true)}
                            disabled={isBulkMoving}
                            className="flex h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                            title="Σημείωση σε όλες τις επιλεγμένες"
                        >
                            <StickyNote size={16} />
                            Σημείωση
                        </button>
                        <button
                            type="button"
                            onClick={() => { setMultiSelectIds(new Set()); setBulkMoveTarget(null); setBulkMovePendingDispatch(undefined); }}
                            disabled={isBulkMoving}
                            className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white/70 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                            title="Αποεπιλογή όλων"
                            aria-label="Αποεπιλογή όλων"
                        >
                            <X size={18} />
                        </button>
                    </div>
                </div>
                    );
                })(),
                document.body
            )}
        </div>
    );
}
