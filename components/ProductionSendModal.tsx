import Spinner from './ui/Spinner';
import { getProductCollectionOptions, matchesProductCollection } from '../utils/productCollectionScopes';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { lazyWithChunkRecovery } from '../lib/chunkLoadRecovery';
import { extractRetailClientFromNotes } from '../utils/retailNotes';
import { getOrderCustomerName } from '../utils/orderCustomer';
import OrderCustomerName from './orders/OrderCustomerName';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';
import React, { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import { Order, Product, ProductionBatch, Material, ProductionStage, OrderItem, Collection, Gender, ProductionType, BatchStageHistoryEntry, StageBatchPrintData, OrderStatus, OrderShipment, OrderShipmentItem, PriceSyncPreview } from '../types';
import { Factory, CheckCircle, ArrowLeft, StickyNote, History, Package, PauseCircle, PlayCircle, RefreshCw, ImageIcon, Minus, Plus, CheckSquare, Search, Printer, Split, Merge, AlertCircle, Save, Truck, RotateCcw, ChevronRight } from 'lucide-react';
import { useUI } from './UIProvider';
import { formatCurrency } from '../utils/pricingEngine';
import ProductionSkuButton from './production/ProductionSkuButton';
import { useQueryClient } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { groupBatchesByShipment, isOrderReadyForShipment } from '../utils/orderReadiness';
import { getShippedQuantities, getItemShipmentAllocations, getItemFulfillmentKind, itemKey } from '../utils/shipmentUtils';
import { getProductOptionColorLabel } from '../utils/xrOptions';
import BatchHistoryModal from './BatchHistoryModal';
import { PRODUCTION_STAGES } from '../utils/productionStages';
import { getProductionTimingInfo } from '../utils/productionTiming';
import { formatOrderId } from '../utils/orderUtils';
import { buildBatchStageHistoryMap, isStageNotRequired } from '../features/production/selectors';
import { filterProductionStagePopupBatches, groupProductionBatchesByStage } from '../features/production/workflowSelectors';
import {
    buildProductionSendItemsFromSelection,
    clearProductionSendSelection,
    getProductionSendSelectionSummary,
    getRelevantProductionBatchesForOrderItem,
    selectVisibleProductionSendRows,
    unselectVisibleProductionSendRows,
    updateProductionSendQuantity,
    type ProductionSendQuantityMap,
} from '../features/production/productionSendPlanner';
import {
    PRODUCTION_SEND_STAGE_FILTER_ALL,
    buildProductionSendStageFilterOptions,
    filterBatchesByProductionSendStage,
    filterProductionSendRowsByStage,
    type ProductionSendStageFilter,
} from '../features/production/productionSendStageFilter';
import { planNonDuplicateProductionSendItems } from '../features/production/orderBatchReconcile';
import {
    planRemoveProductionBatchFromOrder,
    REMOVE_BATCH_FROM_ORDER_ERROR_MESSAGES,
} from '../features/production/removeBatchFromOrder';
import { buildOrderItemIdentityKey } from '../features/orders/printHelpers';
import { getSpecialCreationProductStub, isSpecialCreationSku } from '../utils/specialCreationSku';
import { useOrderShipmentsForOrder } from '../hooks/api/useOrders';
import { useBatchStageHistoryEntries, useProductionTimingContext } from '../hooks/api/useProductionBatches';
import { ordersRepository } from '../features/orders';
import { productionRepository, productionKeys } from '../features/production';
import { invalidateAndRefetchAfterShipmentChange, invalidateOrdersAndBatches, invalidateProductionBatches } from '../lib/queryInvalidation';
import ShipmentUndoConfirmationModal, { getLatestShipmentNumber } from './deliveries/ShipmentUndoConfirmationModal';
import PriceSyncPreviewModal from './PriceSyncPreviewModal';
import { generateOrderPriceSyncPreview, applyOrderPriceSyncPreview, hasUnsavedOrderPriceChanges } from '../utils/productionPricingUtils';

import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogHeader, Field, IconButton, INPUT, OVERLAY, PageTabs, SearchField, SegmentedControl } from './ui/kit';
import EmptyState from './ui/EmptyState';
import ProductionDialog, { SelectionBox } from './production/ProductionDialog';
import PhotoZoom from './production/PhotoZoom';
import SkuDetailsNotice from './production/SkuDetailsNotice';
import { MOVEMENT_BADGE_CLASS, MOVEMENT_FEEDBACK_LABEL, MOVEMENT_OVERLAY_CLASS, MOVEMENT_PROGRESS_BAR_CLASS } from './production/movementFeedback';
import { TIMING_TEXT } from './production/BatchRow';
import { STAGES, VIBRANT_STAGES } from './production/stageConstants';
import { StagePipelineBar } from './production/StagePipelineBar';
import { BulkStageActions } from './production/BulkStageActions';
import { StageFlowRail } from './production/StageFlowRail';
import { BatchItemCard, RowItem } from './production/BatchItemCard';
import { ProductionSendStageFilters } from './production/ProductionSendStageFilters';
import { inventoryRepository, reservationQuantityForLine } from '../features/inventory';

const ProductionSkuDetails = lazyWithChunkRecovery(() => import('./production/ProductionSkuDetails'));

interface Props {
    order: Order;
    products: Product[];
    materials: Material[];
    existingBatches: ProductionBatch[];
    collections?: Collection[];
    onClose: () => void;
    /** Keeps parent order state in sync after price sync (modal stays open). */
    onOrderUpdated?: (order: Order) => void;
    onPrintAggregated?: (batches: ProductionBatch[], orderDetails?: { orderId: string, customerName: string }) => void;
    onPrintStageBatches?: (data: StageBatchPrintData) => void;
    onBack?: () => void;
    /** Opens shipment flow; `full` only when the shared order-readiness rules allow completion. */
    onShipmentRequest?: (mode: 'partial' | 'full') => void;
    /** @deprecated Use onShipmentRequest */
    onPartialShipment?: () => void;
    onPrintShipment?: (payload: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }) => void;
    userName?: string;
}

// ─── MAIN COMPONENT ─────────────────────────────────────────────────────────

export default function ProductionSendModal({ order: orderProp, products, materials, existingBatches, collections, onClose, onOrderUpdated, onPrintAggregated, onPrintStageBatches, onBack, onShipmentRequest, onPartialShipment, onPrintShipment, userName = 'Σύστημα' }: Props) {
    const { showToast, confirm } = useUI();
    const queryClient = useQueryClient();
    const [order, setOrder] = useState(orderProp);
    useEffect(() => {
        setOrder(prev => (hasUnsavedOrderPriceChanges(prev, orderProp) ? prev : orderProp));
    }, [orderProp]);
    const { data: shipmentSnapshot, isLoading: isLoadingShipments } = useOrderShipmentsForOrder(order.id);
    const { data: batchStageHistoryEntries = [] } = useBatchStageHistoryEntries();
    const timingContext = useProductionTimingContext();
    const [isSending, setIsSending] = useState(false);
    const [isWorking, setIsWorking] = useState(false);
    // Per-batch in-flight tracking so individual rows show a syncing overlay
    // without blocking unrelated batches. Mirrors the ProductionPage pattern.
    const [movingBatchIds, setMovingBatchIds] = useState<Set<string>>(new Set());
    const markMoving = useCallback((ids: string[], isMoving: boolean) => {
        if (ids.length === 0) return;
        setMovingBatchIds(prev => {
            const next = new Set(prev);
            for (const id of ids) {
                if (isMoving) next.add(id);
                else next.delete(id);
            }
            return next;
        });
    }, []);
    const [zoomImageUrl, setZoomImageUrl] = useState<string | null>(null);
    const [selectedProductDetails, setSelectedProductDetails] = useState<{ product: Product; suffix?: string } | null>(null);
    const handleOpenProduct = useCallback((sku: string, suffix?: string) => {
        const product = products.find(candidate => candidate.sku === sku);
        if (!product || isSpecialCreationSku(sku)) {
            showToast('Δεν υπάρχουν στοιχεία καταλόγου για αυτό το SKU.', 'info');
            return;
        }
        setSelectedProductDetails({ product, suffix });
    }, [products, showToast]);
    const [zoomImageAlt, setZoomImageAlt] = useState<string>('');

    // Filters
    const [filterGender, setFilterGender] = useState<'All' | Gender>('All');
    const [filterCollection, setFilterCollection] = useState<string>('All');
    const [filterStage, setFilterStage] = useState<ProductionSendStageFilter>(PRODUCTION_SEND_STAGE_FILTER_ALL);
    const [searchInput, setSearchInput] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [toSendQuantities, setToSendQuantities] = useState<ProductionSendQuantityMap>({});

    // Debounced search — 300ms
    useEffect(() => {
        const timer = setTimeout(() => setSearchTerm(searchInput), 300);
        return () => clearTimeout(timer);
    }, [searchInput]);

    // Stock Decision State
    const [stockDecision, setStockDecision] = useState<{
        items: Array<{ sku: string; variant_suffix: string | null; size_info: string | null; cord_color?: string | null; enamel_color?: string | null; line_id?: string | null; requested_qty: number; available_in_stock: number; fromStock: number }>;
        originalItemsToSend: Array<{ sku: string; variant: string | null; qty: number; size_info?: string; cord_color?: string | null; enamel_color?: string | null; notes?: string; line_id?: string | null }>;
    } | null>(null);

    // Split Modal State
    const [splitTarget, setSplitTarget] = useState<{ batch: ProductionBatch, maxQty: number } | null>(null);
    const [splitQty, setSplitQty] = useState(1);
    const [splitStage, setSplitStage] = useState<ProductionStage>(ProductionStage.Waxing);

    // Note Editing State
    const [editingNoteBatch, setEditingNoteBatch] = useState<ProductionBatch | null>(null);
    const [noteText, setNoteText] = useState('');
    const [bulkNoteOpen, setBulkNoteOpen] = useState(false);
    const [bulkNoteText, setBulkNoteText] = useState('');
    const [bulkNoteBatchIds, setBulkNoteBatchIds] = useState<string[]>([]);
    const [isSavingBulkNote, setIsSavingBulkNote] = useState(false);
    const [holdingBatch, setHoldingBatch] = useState<ProductionBatch | null>(null);
    const [holdReason, setHoldReason] = useState('');
    const [historyModalBatch, setHistoryModalBatch] = useState<ProductionBatch | null>(null);
    const [batchHistory, setBatchHistory] = useState<BatchStageHistoryEntry[]>([]);
    const [shipmentUndoRequest, setShipmentUndoRequest] = useState<{ shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null>(null);
    const [isUndoingShipment, setIsUndoingShipment] = useState(false);
    const [priceSyncPreviewModalOpen, setPriceSyncPreviewModalOpen] = useState(false);
    const [priceSyncPreview, setPriceSyncPreview] = useState<PriceSyncPreview | null>(null);
    const [isApplyingPriceSync, setIsApplyingPriceSync] = useState(false);

    // Stage Popup State
    const [activeStagePopup, setActiveStagePopup] = useState<ProductionStage | null>(null);
    const [stagePopupSearchInput, setStagePopupSearchInput] = useState('');
    const [stagePopupSearchTerm, setStagePopupSearchTerm] = useState('');
    // Which sub-tab to show when the Polishing (Τεχνίτης) stage popup is open.
    // 'pending'    → Αναμονή Αποστολής (teal)
    // 'dispatched' → Στον Τεχνίτη (blue)
    const [polishingPopupTab, setPolishingPopupTab] = useState<'pending' | 'dispatched'>('pending');
    const handleStagePipelineClick = useCallback(
        (stage: ProductionStage, polishingSubStage?: 'pending' | 'dispatched') => {
            if (stage === ProductionStage.Polishing) {
                setPolishingPopupTab(polishingSubStage ?? 'pending');
            }
            setStagePopupSearchInput('');
            setStagePopupSearchTerm('');
            setActiveStagePopup(stage);
        },
        [],
    );

    useEffect(() => {
        const timer = setTimeout(() => setStagePopupSearchTerm(stagePopupSearchInput), 220);
        return () => clearTimeout(timer);
    }, [stagePopupSearchInput]);

    useEffect(() => {
        if (!activeStagePopup) {
            setStagePopupSearchInput('');
            setStagePopupSearchTerm('');
        }
    }, [activeStagePopup]);

    // ─── OPTIMIZED: Selection as Set<string> ─────────────────────────────────
    const [selectedBatchIds, setSelectedBatchIds] = useState<Set<string>>(new Set());
    useRestartDraft('Εργασίες παραγωγής', { toSendQuantities, stockDecision, splitStage: splitTarget ? splitStage : null, splitQty: splitTarget ? splitQty : '', noteText: editingNoteBatch ? noteText : '', bulkNoteText: bulkNoteOpen ? bulkNoteText : '', holdReason: holdingBatch ? holdReason : '' }, { busy: isSending || isWorking || isSavingBulkNote || isUndoingShipment || isApplyingPriceSync });


    // ─── Scoped batch history lookup (filtered to this order's batches) ──────
    const orderBatchIds = useMemo(() => new Set(existingBatches.map(b => b.id)), [existingBatches]);
    const batchHistoryLookup = useMemo(() => {
        const filtered = batchStageHistoryEntries.filter(e => orderBatchIds.has(e.batch_id));
        return buildBatchStageHistoryMap(filtered);
    }, [batchStageHistoryEntries, orderBatchIds]);

    const getBatchTiming = useCallback((batch: ProductionBatch) => {
        return getProductionTimingInfo(batch, batchHistoryLookup.get(batch.id), Date.now(), timingContext);
    }, [batchHistoryLookup, timingContext]);

    // Order Financials
    const vatRate = order.vat_rate !== undefined ? order.vat_rate : 0.24;
    const discountFactor = 1 - ((order.discount_percent || 0) / 100);

    // Stage counts
    const stageCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        existingBatches.forEach(b => { counts[b.current_stage] = (counts[b.current_stage] || 0) + b.quantity; });
        return counts;
    }, [existingBatches]);

    const stageOnHoldCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        existingBatches.forEach(b => { if (b.on_hold) counts[b.current_stage] = (counts[b.current_stage] || 0) + b.quantity; });
        return counts;
    }, [existingBatches]);

    // Split of the Polishing (Τεχνίτης) stage into its two sub-stages so the
    // pipeline bar can render two discreet segments with the proper colors.
    const polishingSplit = useMemo(() => {
        let pendingCount = 0, dispatchedCount = 0, pendingOnHold = 0, dispatchedOnHold = 0;
        for (const b of existingBatches) {
            if (b.current_stage !== ProductionStage.Polishing) continue;
            if (b.pending_dispatch) {
                pendingCount += b.quantity;
                if (b.on_hold) pendingOnHold += b.quantity;
            } else {
                dispatchedCount += b.quantity;
                if (b.on_hold) dispatchedOnHold += b.quantity;
            }
        }
        return { pendingCount, dispatchedCount, pendingOnHold, dispatchedOnHold };
    }, [existingBatches]);

    const totalInProduction = useMemo(() => existingBatches.reduce((sum, b) => sum + b.quantity, 0), [existingBatches]);
    const readyCount = useMemo(() => existingBatches.filter(b => b.current_stage === ProductionStage.Ready).reduce((sum, b) => sum + b.quantity, 0), [existingBatches]);
    const shippedCount = useMemo(
        () => (shipmentSnapshot?.items || []).reduce((sum, item) => sum + (item.quantity || 0), 0),
        [shipmentSnapshot?.items]
    );
    const isShipmentReadinessLoading = isLoadingShipments && !shipmentSnapshot;
    const isFullyReadyToShip = useMemo(
        () => isOrderReadyForShipment(order, existingBatches, shippedCount),
        [order, existingBatches, shippedCount]
    );
    const canShipReady = readyCount > 0
        && order.status !== OrderStatus.Delivered
        && order.status !== OrderStatus.Cancelled
        && (!!onShipmentRequest || !!onPartialShipment);

    // Popup Batches
    const popupBatches = useMemo(() => {
        if (!activeStagePopup) return [];
        return existingBatches
            .filter(b => {
                if (b.current_stage !== activeStagePopup) return false;
                if (activeStagePopup === ProductionStage.Polishing) {
                    return polishingPopupTab === 'pending' ? !!b.pending_dispatch : !b.pending_dispatch;
                }
                return true;
            })
            .sort((a, b) => {
                const skuCompare = a.sku.localeCompare(b.sku);
                if (skuCompare !== 0) return skuCompare;
                const variantCompare = (a.variant_suffix || '').localeCompare(b.variant_suffix || '');
                if (variantCompare !== 0) return variantCompare;
                return (a.size_info || '').localeCompare(b.size_info || '');
            });
    }, [activeStagePopup, existingBatches, polishingPopupTab]);

    const visiblePopupBatches = useMemo(
        () => filterProductionStagePopupBatches(popupBatches, stagePopupSearchTerm),
        [popupBatches, stagePopupSearchTerm]
    );

    const shippedQuantities = useMemo(
        () => getShippedQuantities(shipmentSnapshot?.items || [], order.items),
        [shipmentSnapshot, order.items]
    );
    const orderShipments = shipmentSnapshot?.shipments || [];
    const orderShipmentItems = shipmentSnapshot?.items || [];

    const rows = useMemo(() => {
        const mapped = order.items.map((item, index) => {
            const product = products.find(p => p.sku === item.sku);
            const key = itemKey(item.sku, item.variant_suffix, item.size_info, item.cord_color, item.enamel_color, item.line_id);
            const shippedQty = shippedQuantities.get(key) || 0;
            const shipmentAllocations = getItemShipmentAllocations(key, orderShipments, orderShipmentItems);
            const relevantBatches = getRelevantProductionBatchesForOrderItem(item, order.items, existingBatches).sort((a, b) => {
                const stages = Object.values(ProductionStage);
                return stages.indexOf(a.current_stage) - stages.indexOf(b.current_stage);
            });
            const readyQty = relevantBatches.filter(b => b.current_stage === ProductionStage.Ready).reduce((s, b) => s + b.quantity, 0);
            const inProgressQty = relevantBatches.filter(b => b.current_stage !== ProductionStage.Ready).reduce((s, b) => s + b.quantity, 0);
            const sentTotal = readyQty + inProgressQty;
            const openOrderQty = Math.max(0, item.quantity - shippedQty);
            const remainingQty = Math.max(0, openOrderQty - sentTotal);
            const fulfillmentKind = getItemFulfillmentKind({ quantity: item.quantity, shippedQty, remainingQty });

            return {
                ...item,
                shippedQty, openOrderQty, readyQty, inProgressQty, remainingQty,
                toSendQty: remainingQty,
                batchDetails: relevantBatches,
                gender: isSpecialCreationSku(item.sku) ? getSpecialCreationProductStub().gender : (product?.gender || Gender.Unisex),
                collectionId: isSpecialCreationSku(item.sku) ? undefined : product?.collections?.[0],
                price: item.price_at_order,
                originalIndex: index,
                shipmentAllocations,
                fulfillmentKind,
            } as RowItem;
        });
        return mapped.sort((a, b) => {
            const modeA = a.fulfillment_mode === 'consignment' ? 1 : 0;
            const modeB = b.fulfillment_mode === 'consignment' ? 1 : 0;
            if (modeA !== modeB) return modeA - modeB;
            const skuA = a.sku + (a.variant_suffix || '');
            const skuB = b.sku + (b.variant_suffix || '');
            return skuA.localeCompare(skuB, undefined, { numeric: true });
        });
    }, [order.items, existingBatches, products, shippedQuantities, orderShipments, orderShipmentItems]);

    const totalRemaining = useMemo(() => rows.reduce((s, r) => s + r.remainingQty, 0), [rows]);
    const shipmentHistory = useMemo(() => groupBatchesByShipment(existingBatches), [existingBatches]);

    const relevantCollections = useMemo(() => {
        if (!collections) return [];
        const ids = new Set<number>();
        order.items.forEach(item => {
            const product = products.find(p => p.sku === item.sku);
            product?.collections?.forEach(id => ids.add(id));
        });
        return getProductCollectionOptions(products.filter(product => order.items.some(item => item.sku === product.sku) && !isSpecialCreationSku(product.sku)), collections.filter(c => ids.has(c.id)));
    }, [collections, order.items, products]);

    // Close zoom overlay on Escape
    useEffect(() => {
        if (!zoomImageUrl) return;
        const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') { setZoomImageUrl(null); setZoomImageAlt(''); } };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [zoomImageUrl]);

    const genderCollectionRows = useMemo(() => {
        return rows.filter(row => {
            if (filterGender !== 'All' && !isSpecialCreationSku(row.sku) && row.gender !== filterGender) return false;
            if (filterCollection !== 'All') {
                if (isSpecialCreationSku(row.sku)) return true;
                const product = products.find(p => p.sku === row.sku);
                if (!product || !matchesProductCollection(product, filterCollection)) return false;
            }
            return true;
        });
    }, [rows, filterGender, filterCollection, products]);

    const stageFilterOptions = useMemo(
        () => buildProductionSendStageFilterOptions(genderCollectionRows.flatMap((row) => row.batchDetails)),
        [genderCollectionRows],
    );

    useEffect(() => {
        if (filterStage === PRODUCTION_SEND_STAGE_FILTER_ALL) return;
        if (!stageFilterOptions.some((option) => option.key === filterStage)) {
            setFilterStage(PRODUCTION_SEND_STAGE_FILTER_ALL);
        }
    }, [filterStage, stageFilterOptions]);

    const filteredRows = useMemo(() => {
        return filterProductionSendRowsByStage(genderCollectionRows, filterStage).filter(row => {
            if (searchTerm) {
                const term = searchTerm.toLowerCase();
                const product = products.find(p => p.sku === row.sku);
                const stub = isSpecialCreationSku(row.sku) ? getSpecialCreationProductStub() : null;
                const combined = (row.sku + (row.variant_suffix || '')).toLowerCase();
                if (
                    !row.sku.toLowerCase().includes(term) &&
                    !(row.variant_suffix || '').toLowerCase().includes(term) &&
                    !combined.includes(term) &&
                    !product?.category?.toLowerCase().includes(term) &&
                    !stub?.description?.toLowerCase().includes(term) &&
                    !(row.notes || '').toLowerCase().includes(term)
                ) return false;
            }
            return true;
        });
    }, [genderCollectionRows, filterStage, products, searchTerm]);

    const visibleActiveBatches = useMemo(
        () => filteredRows.flatMap((row) => filterBatchesByProductionSendStage(row.batchDetails, filterStage)),
        [filteredRows, filterStage]
    );

    const visiblePopupBatchIds = useMemo(
        () => new Set(visiblePopupBatches.map(b => b.id)),
        [visiblePopupBatches]
    );

    const totalSelectedCount = useMemo(
        () => selectedBatchIds.size,
        [selectedBatchIds]
    );

    const selectedVisibleActiveCount = useMemo(
        () => visibleActiveBatches.filter(b => selectedBatchIds.has(b.id)).length,
        [selectedBatchIds, visibleActiveBatches]
    );

    const selectedVisiblePopupCount = useMemo(
        () => visiblePopupBatches.filter(b => selectedBatchIds.has(b.id)).length,
        [selectedBatchIds, visiblePopupBatches]
    );

    // Derived "something in this order is currently syncing" flag — used to
    // disable order-wide controls (merge-all-parts) without reverting to the
    // global lock.
    const anyOrderBatchMoving = useMemo(
        () => existingBatches.some(b => movingBatchIds.has(b.id)),
        [existingBatches, movingBatchIds]
    );
    const isAnySelectedMoving = useMemo(
        () => Array.from(selectedBatchIds).some(id => movingBatchIds.has(id)),
        [selectedBatchIds, movingBatchIds]
    );
    const isAnyPopupSelectedMoving = useMemo(
        () => visiblePopupBatches.some(b => selectedBatchIds.has(b.id) && movingBatchIds.has(b.id)),
        [visiblePopupBatches, selectedBatchIds, movingBatchIds]
    );

    // ─── SELECTION HELPERS ───────────────────────────────────────────────────

    const toggleBatchSelection = useCallback((batchId: string) => {
        setSelectedBatchIds(prev => {
            const next = new Set(prev);
            if (next.has(batchId)) next.delete(batchId); else next.add(batchId);
            return next;
        });
    }, []);

    const selectBatchIds = useCallback((batchIds: string[]) => {
        setSelectedBatchIds(prev => {
            const next = new Set(prev);
            batchIds.forEach(id => next.add(id));
            return next;
        });
    }, []);

    const clearBatchSelection = useCallback((batchIds?: string[]) => {
        if (!batchIds) { setSelectedBatchIds(new Set()); return; }
        setSelectedBatchIds(prev => {
            const next = new Set(prev);
            batchIds.forEach(id => next.delete(id));
            return next;
        });
    }, []);

    // ─── SEND LOGIC ─────────────────────────────────────────────────────────

    const sendSelectionSummary = useMemo(
        () => getProductionSendSelectionSummary(rows, filteredRows, toSendQuantities),
        [rows, filteredRows, toSendQuantities]
    );

    const currentSendValue = useMemo(() => {
        return rows.reduce((sum, row) => {
            const qty = Math.min(row.remainingQty, Math.max(0, toSendQuantities[row.originalIndex] || 0));
            return sum + (qty * row.price_at_order * discountFactor);
        }, 0);
    }, [rows, toSendQuantities, discountFactor]);

    const totalToSend = sendSelectionSummary.totalSelectedQty;

    const updateToSend = useCallback((originalIdx: number, val: number) => {
        const row = rows.find(r => r.originalIndex === originalIdx);
        if (!row) return;
        setToSendQuantities(prev => updateProductionSendQuantity(prev, row, val));
    }, [rows]);

    const handleSelectVisible = useCallback(() => {
        if (isLoadingShipments) { showToast("Περιμένετε να φορτωθεί το ιστορικό αποστολών.", "info"); return; }
        setToSendQuantities(prev => selectVisibleProductionSendRows(prev, filteredRows));
    }, [isLoadingShipments, showToast, filteredRows]);

    const handleUnselectVisible = useCallback(() => {
        setToSendQuantities(prev => unselectVisibleProductionSendRows(prev, filteredRows));
    }, [filteredRows]);

    const handleClearSelection = useCallback(() => setToSendQuantities(clearProductionSendSelection()), []);

    const executeSend = useCallback(async (
        itemsToSend: Array<{ sku: string; variant: string | null; qty: number; size_info?: string; cord_color?: string | null; enamel_color?: string | null; notes?: string; line_id?: string | null }>,
        stockFulfilledItems?: Array<{ sku: string; variant_suffix: string | null; qty: number; size_info?: string | null; cord_color?: string | null; enamel_color?: string | null; line_id?: string | null }>
    ) => {
        setIsSending(true);
        try {
            await ordersRepository.sendPartialOrderToProduction(order.id, itemsToSend, products, materials, stockFulfilledItems);
            await Promise.all([
                invalidateOrdersAndBatches(queryClient),
                queryClient.invalidateQueries({ queryKey: ['products'] })
            ]);
            showToast(`Επιτυχής αποστολή ${formatNumber(itemsToSend.length)} ειδών.`, "success");
            setToSendQuantities({});
            setStockDecision(null);
        } catch (e) {
            showToast("Σφάλμα κατά την αποστολή.", "error");
        } finally {
            setIsSending(false);
        }
    }, [order.id, products, materials, queryClient, showToast]);

    const handleSend = useCallback(async () => {
        if (isLoadingShipments) { showToast("Περιμένετε να φορτωθεί το ιστορικό αποστολών.", "info"); return; }
        const itemsToSend = buildProductionSendItemsFromSelection(rows, toSendQuantities);
        if (itemsToSend.length === 0) { showToast("Δεν επιλέχθηκαν τεμάχια για αποστολή.", "info"); return; }
        const latestBatches = await queryClient.fetchQuery({
            queryKey: productionKeys.batches(),
            queryFn: productionRepository.getProductionBatches,
        });
        const plannedItemsToSend = planNonDuplicateProductionSendItems(
            itemsToSend,
            latestBatches.filter(batch => batch.order_id === order.id),
        );
        if (plannedItemsToSend.length === 0) {
            showToast("Όλα τα τεμάχια έχουν ήδη σταλεί στην παραγωγή.", "info");
            await invalidateOrdersAndBatches(queryClient);
            return;
        }

        const reservations = await inventoryRepository.getOrderReservations(order.id);
        const stockCheck = plannedItemsToSend.map((item) => ({
            sku: item.sku,
            variant_suffix: item.variant,
            size_info: item.size_info || null,
            cord_color: item.cord_color || null,
            enamel_color: item.enamel_color || null,
            line_id: item.line_id || null,
            requested_qty: item.qty,
            available_in_stock: reservationQuantityForLine(
                reservations,
                item.line_id,
                item.sku,
                item.variant,
                item.size_info,
            ),
        }));
        const hasStock = stockCheck.some(s => s.available_in_stock > 0);
        if (hasStock) {
            setStockDecision({
                items: stockCheck.map(s => ({ ...s, fromStock: Math.min(s.available_in_stock, s.requested_qty) })),
                originalItemsToSend: plannedItemsToSend
            });
            return;
        }
        await executeSend(plannedItemsToSend);
    }, [isLoadingShipments, showToast, rows, toSendQuantities, products, executeSend, order.id, queryClient]);

    const handleConfirmStockDecision = useCallback(async () => {
        if (!stockDecision) return;
        const stockFulfilled = stockDecision.items
            .filter(i => i.fromStock > 0)
            .map(i => ({ sku: i.sku, variant_suffix: i.variant_suffix, qty: i.fromStock, size_info: i.size_info, cord_color: i.cord_color || null, enamel_color: i.enamel_color || null, line_id: i.line_id ?? null }));
        await executeSend(stockDecision.originalItemsToSend, stockFulfilled);
    }, [stockDecision, executeSend]);

    // ─── Optimistic cache helpers (mirrors ProductionPage) ──────────────────
    // Instantly jumps a batch to its target stage in the cache, so its row in
    // this modal (and any other consumer of productionKeys.batches()) updates
    // without waiting for the network round-trip. Returns a snapshot used to
    // roll back on error.
    const applyOptimisticStage = useCallback((
        batchId: string,
        targetStage: ProductionStage,
        pendingDispatch?: boolean,
    ): ProductionBatch[] | undefined => {
        const key = productionKeys.batches();
        const prev = queryClient.getQueryData<ProductionBatch[]>(key);
        const nowIso = new Date().toISOString();
        queryClient.setQueryData<ProductionBatch[]>(key, (cur) => {
            if (!cur) return cur;
            return cur.map(b => {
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
        });
        return prev;
    }, [queryClient]);

    const applyOptimisticBulkStage = useCallback((
        batchIds: string[],
        targetStage: ProductionStage,
        pendingDispatch?: boolean,
    ): ProductionBatch[] | undefined => {
        const key = productionKeys.batches();
        const prev = queryClient.getQueryData<ProductionBatch[]>(key);
        const idSet = new Set(batchIds);
        const nowIso = new Date().toISOString();
        queryClient.setQueryData<ProductionBatch[]>(key, (cur) => {
            if (!cur) return cur;
            return cur.map(b => {
                if (!idSet.has(b.id)) return b;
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
        });
        return prev;
    }, [queryClient]);

    const rollbackBatchesCache = useCallback((snapshot: ProductionBatch[] | undefined) => {
        if (!snapshot) return;
        queryClient.setQueryData<ProductionBatch[]>(productionKeys.batches(), snapshot);
    }, [queryClient]);

    // ─── BATCH MANAGEMENT ACTIONS ───────────────────────────────────────────

    const handleStageMove = useCallback(async (batch: ProductionBatch, newStage: ProductionStage, options?: { pendingDispatch?: boolean }) => {
        if (movingBatchIds.has(batch.id)) return;
        if (batch.on_hold) {
            showToast("Η παρτίδα είναι σε αναμονή. Ξεμπλοκάρετε την πρώτα.", "error");
            return;
        }
        const pendingDispatch = newStage === ProductionStage.Polishing ? (options?.pendingDispatch ?? true) : undefined;

        // Intra-Polishing sub-stage toggle (dispatch / recall) — same stage,
        // only flips pending_dispatch. Skip if not changing anything.
        if (batch.current_stage === ProductionStage.Polishing && newStage === ProductionStage.Polishing) {
            if (pendingDispatch === batch.pending_dispatch) return;
        } else if (batch.current_stage === newStage) {
            return;
        }

        markMoving([batch.id], true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        const snapshot = applyOptimisticStage(batch.id, newStage, pendingDispatch);
        try {
            if (batch.current_stage === ProductionStage.Polishing && newStage === ProductionStage.Polishing) {
                // updateBatchStage rejects same-stage moves via canMoveBatchToStage,
                // so use the dedicated dispatch/recall helpers for intra-Polishing moves.
                if (pendingDispatch === false) {
                    await productionRepository.markBatchesDispatched([batch.id]);
                } else {
                    await productionRepository.markBatchesPendingDispatch([batch.id]);
                }
            } else {
                await productionRepository.updateBatchStage(batch.id, newStage, undefined, pendingDispatch);
            }
            await Promise.all([invalidateOrdersAndBatches(queryClient), queryClient.invalidateQueries({ queryKey: ['products'] })]);
            showToast("Η παρτίδα μετακινήθηκε.", "success");
        } catch (e) {
            rollbackBatchesCache(snapshot);
            showToast("Σφάλμα ενημέρωσης.", "error");
        } finally {
            markMoving([batch.id], false);
        }
    }, [movingBatchIds, markMoving, queryClient, applyOptimisticStage, rollbackBatchesCache, showToast]);

    const handleDeleteBatch = useCallback(async (batch: ProductionBatch) => {
        if (movingBatchIds.has(batch.id)) return;
        if (isLoadingShipments) {
            showToast('Οι αποστολές της παραγγελίας φορτώνονται ακόμα. Δοκιμάστε ξανά σε λίγο.', 'info');
            return;
        }

        const shippedByLineId: Record<string, number> = {};
        for (const item of order.items || []) {
            if (!item.line_id) continue;
            const key = itemKey(item.sku, item.variant_suffix, item.size_info, item.cord_color, item.enamel_color, item.line_id);
            shippedByLineId[item.line_id] = shippedQuantities.get(key) || 0;
        }

        const plan = planRemoveProductionBatchFromOrder(order, batch, shippedByLineId);
        if (plan.ok === false) {
            showToast(REMOVE_BATCH_FROM_ORDER_ERROR_MESSAGES[plan.reason], 'error');
            return;
        }

        const skuLabel = `${batch.sku}${batch.variant_suffix || ''}`;
        const lineText = plan.removedLine
            ? 'Η γραμμή θα αφαιρεθεί πλήρως από την παραγγελία.'
            : `Ποσότητα γραμμής: ${formatNumber(plan.previousQty)} → ${formatNumber(plan.nextQty)} τεμ.`;
        if (!await confirm({
            title: 'Διαγραφή από Παραγγελία',
            message: `Η παρτίδα ${skuLabel} (${formatNumber(batch.quantity)} τεμ.) θα διαγραφεί από την παραγωγή και από την παραγγελία του πελάτη. ${lineText} Σύνολο παραγγελίας: ${formatCurrency(order.total_price)} → ${formatCurrency(plan.total_price)}. Η Επαναφορά αφήνει το είδος στην παραγγελία.`,
            isDestructive: true,
            confirmText: 'Διαγραφή από Παραγγελία',
        })) return;

        markMoving([batch.id], true);
        try {
            const savedOrder = await productionRepository.deleteProductionBatchFromOrder(batch.id, {
                ...order,
                items: plan.items,
                total_price: plan.total_price,
            });
            setOrder(savedOrder);
            onOrderUpdated?.(savedOrder);
            clearBatchSelection([batch.id]);
            setToSendQuantities({});
            await Promise.all([invalidateOrdersAndBatches(queryClient), queryClient.invalidateQueries({ queryKey: ['products'] })]);
            showToast('Το είδος διαγράφηκε από την παραγωγή και την παραγγελία.', 'info');
        } catch (e) {
            showToast(e instanceof Error ? e.message : 'Σφάλμα διαγραφής.', 'error');
        } finally {
            markMoving([batch.id], false);
        }
    }, [
        movingBatchIds,
        isLoadingShipments,
        order,
        shippedQuantities,
        markMoving,
        clearBatchSelection,
        onOrderUpdated,
        queryClient,
        showToast,
        confirm,
    ]);

    const handleRevertBatch = useCallback(async (batch: ProductionBatch) => {
        if (movingBatchIds.has(batch.id)) return;
        const batchLabel = [
            `${batch.sku}${batch.variant_suffix || ''}`, batch.size_info,
            batch.cord_color ? `Κορδόνι: ${getProductOptionColorLabel(batch.cord_color)}` : null,
            batch.enamel_color ? `Σμάλτο: ${getProductOptionColorLabel(batch.enamel_color)}` : null
        ].filter(Boolean).join(' / ');
        const stockHint = batch.type === 'Από Stock' ? ' Η ποσότητα θα επιστραφεί και στο Φυσικό Απόθεμα.' : '';
        if (!await confirm({
            title: 'Επαναφορά παρτίδας',
            message: `Η παρτίδα ${batchLabel} (${formatNumber(batch.quantity)} τεμ.) θα αφαιρεθεί από την παραγωγή.${stockHint}`,
            isDestructive: true, confirmText: 'Επαναφορά'
        })) return;
        markMoving([batch.id], true);
        try {
            await productionRepository.revertProductionBatch(batch.id);
            await Promise.all([invalidateOrdersAndBatches(queryClient), queryClient.invalidateQueries({ queryKey: ['products'] })]);
            showToast("Η παρτίδα επανήλθε επιτυχώς.", "success");
        } catch (e) { showToast("Σφάλμα κατά την επαναφορά.", "error"); }
        finally { markMoving([batch.id], false); }
    }, [movingBatchIds, markMoving, queryClient, showToast, confirm]);

    const handleBulkRevert = useCallback(async () => {
        const batchIds = Array.from(selectedBatchIds).filter(id => !movingBatchIds.has(id));
        if (batchIds.length === 0) return;
        if (!await confirm({
            title: 'Μαζική Επαναφορά από Παραγωγή',
            message: `${formatNumber(batchIds.length)} ${batchIds.length === 1 ? 'παρτίδα' : 'παρτίδες'} θα αφαιρεθούν από την παραγωγή. Τυχόν ποσότητες με πηγή το δεσμευμένο απόθεμα θα αποδεσμευτούν σύμφωνα με την κατάσταση εκπλήρωσης.`,
            isDestructive: true, confirmText: 'Επαναφορά',
        })) return;
        markMoving(batchIds, true);
        try {
            for (const id of batchIds) {
                await productionRepository.revertProductionBatch(id);
            }
            await Promise.all([invalidateOrdersAndBatches(queryClient), queryClient.invalidateQueries({ queryKey: ['products'] })]);
            clearBatchSelection(batchIds);
            showToast(`${formatNumber(batchIds.length)} ${batchIds.length === 1 ? 'παρτίδα επανήλθε' : 'παρτίδες επανήλθαν'} επιτυχώς.`, "success");
        } catch (e) { showToast("Σφάλμα κατά τη μαζική επαναφορά.", "error"); }
        finally { markMoving(batchIds, false); }
    }, [selectedBatchIds, movingBatchIds, markMoving, clearBatchSelection, queryClient, showToast, confirm]);

    const handleMergeAllParts = useCallback(async () => {
        if (isWorking || shipmentHistory.length < 2) return;
        if (!await confirm({
            title: 'Συγχώνευση Τμημάτων',
            message: `Τα ${formatNumber(shipmentHistory.length)} τμήματα θα ενοποιηθούν σε ένα.`,
            confirmText: 'Συγχώνευση', cancelText: 'Ακύρωση',
        })) return;
        const earliestGroup = shipmentHistory[shipmentHistory.length - 1];
        const earliestCreatedAt = earliestGroup[1][0].created_at;
        const earliestMinute = earliestGroup[0];
        const batchIdsToMove = shipmentHistory.filter(([k]) => k !== earliestMinute).flatMap(([, bs]) => bs.map(b => b.id));
        if (batchIdsToMove.length === 0) return;
        // Lock every impacted batch so each row shows the syncing indicator.
        markMoving(batchIdsToMove, true);
        try {
            await productionRepository.mergeBatchParts(batchIdsToMove, earliestCreatedAt);
            await invalidateProductionBatches(queryClient);
            showToast('Τα τμήματα συγχωνεύτηκαν επιτυχώς.', 'success');
        } catch (e) { showToast('Σφάλμα συγχώνευσης.', 'error'); }
        finally { markMoving(batchIdsToMove, false); }
    }, [isWorking, shipmentHistory, markMoving, queryClient, showToast, confirm]);

    const handleToggleHold = useCallback(async (batch: ProductionBatch) => {
        if (movingBatchIds.has(batch.id)) return;
        if (batch.on_hold) {
            markMoving([batch.id], true);
            try {
                await productionRepository.toggleBatchHold(batch.id, false);
                await invalidateProductionBatches(queryClient);
                showToast('Η παρτίδα συνεχίζει.', 'success');
            } catch (e) { showToast('Σφάλμα.', 'error'); }
            finally { markMoving([batch.id], false); }
            return;
        }
        setHoldingBatch(batch);
        setHoldReason(batch.on_hold_reason || '');
    }, [movingBatchIds, markMoving, queryClient, showToast]);

    const confirmHold = useCallback(async () => {
        if (!holdingBatch || !holdReason.trim()) return;
        const targetId = holdingBatch.id;
        markMoving([targetId], true);
        try {
            await productionRepository.toggleBatchHold(targetId, true, holdReason.trim());
            await invalidateProductionBatches(queryClient);
            showToast('Σε αναμονή.', 'warning');
            setHoldingBatch(null); setHoldReason('');
        } catch (e) { showToast('Σφάλμα.', 'error'); }
        finally { markMoving([targetId], false); }
    }, [holdingBatch, holdReason, markMoving, queryClient, showToast]);

    const handleBulkStageMove = useCallback(async (newStage: ProductionStage, batchIds: string[], options?: { pendingDispatch?: boolean }) => {
        if (batchIds.length === 0) return;
        // Skip any batches that are already mid-move to avoid conflicting
        // transitions; other selections continue normally.
        const targetIds = batchIds.filter(id => !movingBatchIds.has(id));
        if (targetIds.length === 0) return;
        const pendingDispatch = newStage === ProductionStage.Polishing ? (options?.pendingDispatch ?? true) : undefined;

        markMoving(targetIds, true);
        await queryClient.cancelQueries({ queryKey: productionKeys.batches() });
        const snapshot = applyOptimisticBulkStage(targetIds, newStage, pendingDispatch);
        try {
            // Split target batches: those already in Polishing need the dedicated
            // dispatch/recall helpers because bulkUpdateBatchStages gates on
            // canMoveBatchToStage which rejects same-stage transitions.
            const intraPolishingIds = newStage === ProductionStage.Polishing
                ? targetIds.filter(id => (snapshot || []).find(b => b.id === id)?.current_stage === ProductionStage.Polishing)
                : [];
            const regularIds = targetIds.filter(id => !intraPolishingIds.includes(id));

            let movedCount = 0;
            let skippedCount = 0;

            const ops: Promise<any>[] = [];
            if (intraPolishingIds.length > 0 && pendingDispatch !== undefined) {
                ops.push(
                    pendingDispatch === false
                        ? productionRepository.markBatchesDispatched(intraPolishingIds).then(n => { movedCount += n; })
                        : productionRepository.markBatchesPendingDispatch(intraPolishingIds).then(n => { movedCount += n; })
                );
            }
            if (regularIds.length > 0) {
                ops.push(
                    productionRepository.bulkUpdateBatchStages(regularIds, newStage, undefined, pendingDispatch)
                        .then(summary => { movedCount += summary.movedCount; skippedCount += summary.skippedCount; })
                );
            }
            await Promise.all(ops);
            await Promise.all([invalidateOrdersAndBatches(queryClient), queryClient.invalidateQueries({ queryKey: ['products'] })]);
            clearBatchSelection(targetIds);
            showToast(`${formatNumber(movedCount)} μετακινήθηκαν${skippedCount > 0 ? `, ${formatNumber(skippedCount)} παραλείφθηκαν` : ''}.`, movedCount > 0 ? "success" : "info");
        } catch (e) {
            rollbackBatchesCache(snapshot);
            showToast("Σφάλμα μαζικής μετακίνησης.", "error");
        } finally {
            markMoving(targetIds, false);
        }
    }, [movingBatchIds, markMoving, queryClient, applyOptimisticBulkStage, rollbackBatchesCache, clearBatchSelection, showToast]);

    const handleMergeBatches = useCallback(async (stage: ProductionStage, batchesToMerge: ProductionBatch[]) => {
        if (batchesToMerge.length < 2) return;
        const ids = batchesToMerge.map(b => b.id);
        if (ids.some(id => movingBatchIds.has(id))) return;
        const totalQty = batchesToMerge.reduce((sum, b) => sum + b.quantity, 0);
        if (!await confirm({
            title: 'Συγχώνευση Παρτίδων',
            message: `${formatCount(batchesToMerge.length, 'παρτίδα', 'παρτίδες')} → 1 × ${formatNumber(totalQty)} τεμ.`,
            confirmText: 'Συγχώνευση'
        })) return;
        markMoving(ids, true);
        try {
            await productionRepository.mergeBatches(batchesToMerge[0].id, batchesToMerge.slice(1).map(b => b.id), totalQty);
            await invalidateProductionBatches(queryClient);
            showToast("Επιτυχής συγχώνευση.", "success");
        } catch (e) { showToast("Σφάλμα συγχώνευσης.", "error"); }
        finally { markMoving(ids, false); }
    }, [movingBatchIds, markMoving, queryClient, showToast, confirm]);

    const handleSaveNote = useCallback(async () => {
        if (!editingNoteBatch) return;
        setIsWorking(true);
        try {
            const { error } = await productionRepository.updateBatchNotes(editingNoteBatch.id, noteText || null);
            if (error) throw error;
            await invalidateProductionBatches(queryClient);
            showToast("Σημείωση ενημερώθηκε.", "success");
            setEditingNoteBatch(null);
        } catch (e) { showToast("Σφάλμα.", "error"); }
        finally { setIsWorking(false); }
    }, [editingNoteBatch, noteText, queryClient, showToast]);

    const handleViewHistory = useCallback(async (batch: ProductionBatch) => {
        setHistoryModalBatch(batch);
        try {
            const history = await productionRepository.getBatchHistory(batch.id);
            setBatchHistory(history);
        } catch (e) {
            setBatchHistory([]);
            showToast('Αποτυχία φόρτωσης ιστορικού.', 'error');
        }
    }, [showToast]);

    const openSplitModal = useCallback((batch: ProductionBatch) => {
        if (batch.quantity < 2) return;
        setSplitTarget({ batch, maxQty: batch.quantity });
        setSplitQty(1);
        const currIdx = STAGES.findIndex(s => s.id === batch.current_stage);
        setSplitStage(STAGES[Math.min(STAGES.length - 1, currIdx + 1)].id as ProductionStage);
    }, []);

    const handleSplit = useCallback(async () => {
        if (!splitTarget) return;
        if (splitQty >= splitTarget.maxQty) {
            // Whole-batch path: delegate to handleStageMove so we get the same
            // optimistic jump + rollback behavior as a normal move.
            await handleStageMove(splitTarget.batch, splitStage);
            setSplitTarget(null); return;
        }
        const batch = splitTarget.batch;
        if (movingBatchIds.has(batch.id)) return;
        markMoving([batch.id], true);
        try {
            const newBatchData = {
                id: crypto.randomUUID(), order_id: batch.order_id, sku: batch.sku,
                variant_suffix: batch.variant_suffix, quantity: splitQty, current_stage: splitStage,
                created_at: batch.created_at, updated_at: new Date().toISOString(),
                priority: batch.priority, type: batch.type, notes: batch.notes,
                requires_setting: batch.requires_setting, requires_assembly: batch.requires_assembly,
                size_info: batch.size_info, cord_color: batch.cord_color, enamel_color: batch.enamel_color,
                on_hold: false
            };
            await productionRepository.splitBatch(batch.id, splitTarget.maxQty - splitQty, newBatchData);
            await invalidateProductionBatches(queryClient);
            showToast(`Διαχωρισμός ${formatNumber(splitQty)} τεμ. επιτυχής.`, "success");
            setSplitTarget(null);
        } catch (e) { showToast("Σφάλμα.", "error"); }
        finally { markMoving([batch.id], false); }
    }, [splitTarget, splitQty, splitStage, handleStageMove, movingBatchIds, markMoving, queryClient, showToast]);

    const handleZoomImage = useCallback((url: string, alt: string) => {
        setZoomImageUrl(url); setZoomImageAlt(alt);
    }, []);

    const handleEditNote = useCallback((batch: ProductionBatch) => {
        setEditingNoteBatch(batch); setNoteText(batch.notes || '');
    }, []);

    const openBulkNoteModal = useCallback((batchIds: string[]) => {
        const uniqueIds = Array.from(new Set(batchIds));
        if (uniqueIds.length === 0) return;
        setBulkNoteBatchIds(uniqueIds);
        setBulkNoteText('');
        setBulkNoteOpen(true);
    }, []);

    const handleSaveBulkNote = useCallback(async () => {
        if (bulkNoteBatchIds.length === 0) return;
        setIsSavingBulkNote(true);
        try {
            await Promise.all(
                bulkNoteBatchIds.map(id => productionRepository.updateBatchNotes(id, bulkNoteText || null))
            );
            await invalidateProductionBatches(queryClient);
            showToast(`Η σημείωση αποθηκεύτηκε σε ${formatCount(bulkNoteBatchIds.length, 'παρτίδα', 'παρτίδες')}.`, 'success');
            setBulkNoteOpen(false);
            setBulkNoteText('');
            setBulkNoteBatchIds([]);
        } catch (e) {
            showToast('Σφάλμα αποθήκευσης σημειώσεων.', 'error');
        } finally {
            setIsSavingBulkNote(false);
        }
    }, [bulkNoteBatchIds, bulkNoteText, queryClient, showToast]);

    // ─── VIRTUALIZATION ─────────────────────────────────────────────────────
    const listParentRef = useRef<HTMLDivElement>(null);
    const popupListParentRef = useRef<HTMLDivElement>(null);

    const rowVirtualizer = useVirtualizer({
        count: filteredRows.length,
        getScrollElement: () => listParentRef.current,
        // One row per item (a single batch sits inside it); several batches add a section, open up to two.
        estimateSize: (index) => {
            const count = filteredRows[index]?.batchDetails.length ?? 0;
            return 110 + (count > 1 ? 44 + (count <= 2 ? count * 48 : 0) : 0);
        },
        overscan: 4,
    });

    const popupVirtualizer = useVirtualizer({
        count: visiblePopupBatches.length,
        getScrollElement: () => popupListParentRef.current,
        estimateSize: () => 150,
        overscan: 4,
    });

    // ─── Memoized sidebar financials ────────────────────────────────────────
    const memoizedShipmentFinancials = useMemo(() => {
        if (!shipmentSnapshot) return [];
        return [...shipmentSnapshot.shipments]
            .sort((a, b) => a.shipment_number - b.shipment_number)
            .map(shipment => {
                const shipItems = shipmentSnapshot.items.filter(si => si.shipment_id === shipment.id);
                const totalQty = shipItems.reduce((s, si) => s + si.quantity, 0);
                let net = 0;
                shipItems.forEach(si => { net += si.price_at_order * si.quantity * discountFactor; });
                return { shipment, shipItems, totalQty, net, vat: net * vatRate, total: net + net * vatRate };
            });
    }, [shipmentSnapshot, discountFactor, vatRate]);

    const latestShipmentNumber = useMemo(
        () => getLatestShipmentNumber(shipmentSnapshot?.shipments),
        [shipmentSnapshot?.shipments]
    );

    const openShipmentUndo = useCallback((shipment: OrderShipment, shipmentItems: OrderShipmentItem[]) => {
        if (latestShipmentNumber !== shipment.shipment_number) return;
        setShipmentUndoRequest({ shipment, shipmentItems });
    }, [latestShipmentNumber]);

    const handleConfirmShipmentUndo = useCallback(async () => {
        if (!shipmentUndoRequest) return;
        const { shipment } = shipmentUndoRequest;
        setIsUndoingShipment(true);
        try {
            await ordersRepository.revertPartialShipment({
                shipmentId: shipment.id,
                orderId: order.id,
                revertedBy: userName,
            });
            await invalidateAndRefetchAfterShipmentChange(queryClient, order.id);
            showToast(`Η αποστολή #${formatNumber(shipment.shipment_number)} αναιρέθηκε επιτυχώς.`, 'success');
            setShipmentUndoRequest(null);
        } catch (e: any) {
            showToast(e?.message || 'Σφάλμα κατά την αναίρεση αποστολής.', 'error');
        } finally {
            setIsUndoingShipment(false);
        }
    }, [order.id, queryClient, shipmentUndoRequest, showToast, userName]);

    const memoizedProductionWaves = useMemo(() => {
        return shipmentHistory.map(([dateKey, batches]) => {
            const totalItems = batches.reduce((acc, b) => acc + b.quantity, 0);
            let net = 0;
            batches.forEach(b => {
                const item = order.items.find(i => buildOrderItemIdentityKey(i) === buildOrderItemIdentityKey(b));
                if (item) net += item.price_at_order * b.quantity * discountFactor;
            });
            return { dateKey, batches, totalItems, net, vat: net * vatRate, total: net + net * vatRate };
        });
    }, [shipmentHistory, order.items, discountFactor, vatRate]);

    const handleSyncPricesClick = useCallback(() => {
        const preview = generateOrderPriceSyncPreview(
            order,
            products,
            order.discount_percent || 0,
            vatRate,
            shippedQuantities
        );
        if (!preview) {
            showToast('Οι τιμές είναι ήδη επίκαιρες.', 'info');
            return;
        }
        setPriceSyncPreview(preview);
        setPriceSyncPreviewModalOpen(true);
    }, [order, products, vatRate, shippedQuantities, showToast]);

    const handleApplyPriceSync = useCallback(() => {
        if (!priceSyncPreview || priceSyncPreview.updatedCount === 0) return;
        setIsApplyingPriceSync(true);
        const updatedOrder = applyOrderPriceSyncPreview(order, priceSyncPreview);
        setOrder(updatedOrder);
        setPriceSyncPreviewModalOpen(false);
        setPriceSyncPreview(null);
        setIsApplyingPriceSync(false);
        showToast(
            `Ενημερώθηκαν οι τιμές σε ${formatCount(priceSyncPreview.updatedCount, 'είδος', 'είδη')}. Θα αποθηκευτούν όταν κλείσετε τη διαχείριση παραγωγής.`,
            'info'
        );
    }, [priceSyncPreview, order, showToast]);

    const hasUnsavedPrices = useMemo(() => hasUnsavedOrderPriceChanges(order, orderProp), [order, orderProp]);

    const savePriceChanges = useCallback(async (): Promise<boolean> => {
        setIsWorking(true);
        try {
            await ordersRepository.updateOrder(order);
            await invalidateOrdersAndBatches(queryClient);
            onOrderUpdated?.(order);
            showToast('Οι τιμές αποθηκεύτηκαν.', 'success');
            return true;
        } catch {
            showToast('Σφάλμα κατά την αποθήκευση των τιμών.', 'error');
            return false;
        } finally {
            setIsWorking(false);
        }
    }, [order, onOrderUpdated, queryClient, showToast]);

    const requestClose = useCallback(async (afterClose?: () => void) => {
        const finishClose = () => {
            onClose();
            afterClose?.();
        };

        if (!hasUnsavedPrices) {
            finishClose();
            return;
        }

        const choice = await confirm({
            title: 'Αποθήκευση αλλαγών τιμών',
            message:
                'Έχετε ενημερώσει τιμές που δεν έχουν αποθηκευτεί ακόμα στη βάση. Θέλετε να τις αποθηκεύσετε πριν κλείσετε;',
            confirmText: 'Αποθήκευση',
            thirdOptionText: 'Απόρριψη αλλαγών',
            cancelText: 'Παραμονή',
        });

        if (choice === null) return;

        if (choice === false) {
            setOrder(orderProp);
            finishClose();
            return;
        }

        if (await savePriceChanges()) finishClose();
    }, [hasUnsavedPrices, orderProp, confirm, onClose, savePriceChanges]);

    // ─── Order progress overview (sidebar footer) ───────────────────────────
    const orderProgress = useMemo(() => {
        const ordered = order.items.reduce((s, i) => s + i.quantity, 0);
        const shipped = rows.reduce((s, r) => s + r.shippedQty, 0);
        const ready = rows.reduce((s, r) => s + r.readyQty, 0);
        const inProgress = rows.reduce((s, r) => s + r.inProgressQty, 0);
        const remaining = totalRemaining;
        const base = Math.max(1, ordered, shipped + ready + inProgress + remaining);
        const pct = (qty: number) => (qty / base) * 100;
        return { ordered, shipped, ready, inProgress, remaining, pct };
    }, [order.items, rows, totalRemaining]);

    // ─── Keyboard: every window registers itself, so Escape closes only the top one ───
    // The SKU window and the shipment undo sit outside that list: they are handled here.
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            if (selectedProductDetails) setSelectedProductDetails(null);
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [selectedProductDetails]);

    useEscapeToClose(() => {
        if (selectedProductDetails || priceSyncPreviewModalOpen) return;
        if (shipmentUndoRequest) {
            if (!isUndoingShipment) setShipmentUndoRequest(null);
            return;
        }
        // Quantities or batches already picked are work in progress: only the buttons close the window then.
        if (isWorking || isSending || movingBatchIds.size > 0 || totalToSend > 0 || selectedBatchIds.size > 0) return;
        void requestClose();
    });
    /** A SKU window opened from another window keeps that window open underneath. */
    const unlessSkuOpen = (close: () => void) => () => { if (!selectedProductDetails) close(); };

    const orderNotes = extractRetailClientFromNotes(order.notes).cleanNotes;

    const submitOnCtrlEnter = (action: () => void) => (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); action(); }
    };

    const isSplitMoving = splitTarget ? movingBatchIds.has(splitTarget.batch.id) : false;

    // ═════════════════════════════════════════════════════════════════════════
    // RENDER
    // ═════════════════════════════════════════════════════════════════════════

    return (
        <div className={`fixed inset-0 z-230 flex items-center justify-center p-0 sm:p-3 ${OVERLAY}`}>
            <div role="dialog" aria-modal="true" aria-labelledby="production-send-title" className={`relative h-full w-full max-w-[1600px] max-sm:max-h-none max-sm:rounded-none sm:h-[97vh] ${DIALOG}`}>

                {isWorking && (
                    <div className="absolute inset-0 z-50 flex items-center justify-center bg-white/60" role="status" aria-label="Αποθήκευση">
                        <Spinner className="text-slate-700" size={40} aria-hidden />
                    </div>
                )}

                <DialogHeader
                    titleId="production-send-title"
                    icon={Factory}
                    title="Διαχείριση παραγωγής"
                    description={
                        <span className="flex flex-wrap items-center gap-x-2">
                            <span className="font-mono text-slate-700">#{formatOrderId(order.id)}</span>
                            <span className="font-medium text-slate-700 wrap-break-word"><OrderCustomerName order={order} /></span>
                        </span>
                    }
                    onClose={() => void requestClose()}
                    actions={
                        <div className="flex shrink-0 items-center gap-1">
                            {hasUnsavedPrices && (
                                <div className="mr-1 flex items-center gap-2 rounded-xl bg-amber-50 py-1 pl-3 pr-1 text-xs font-semibold text-amber-800">
                                    <span className="hidden md:inline">Μη αποθηκευμένες τιμές</span>
                                    <Button size="sm" icon={Save} onClick={() => void savePriceChanges()} disabled={isWorking}>Αποθήκευση</Button>
                                </div>
                            )}
                            <Button variant="quiet" size="sm" icon={RefreshCw} onClick={handleSyncPricesClick} title="Συγχρονισμός τιμών με τον κατάλογο" aria-label="Συγχρονισμός τιμών με τον κατάλογο">
                                <span className="hidden lg:inline">Συγχρονισμός τιμών</span>
                            </Button>
                            {onBack && <IconButton icon={ArrowLeft} label="Πίσω" onClick={() => void requestClose(onBack)} />}
                        </div>
                    }
                />

                {/* Where the whole order stands: four totals, then the stages (each opens its batches) */}
                <div className="shrink-0 space-y-1 border-b border-slate-200 px-4 py-2 sm:px-5">
                    {orderNotes && (
                        <p className="flex items-start gap-2 text-sm font-medium text-amber-800" title={orderNotes}>
                            <AlertCircle size={16} className="mt-0.5 shrink-0" aria-hidden />
                            <span className="line-clamp-2 wrap-break-word">{orderNotes}</span>
                        </p>
                    )}
                    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-5">
                        <dl className="flex shrink-0 flex-wrap items-baseline gap-x-4 gap-y-1 text-sm">
                            {([
                                ['Παραγγελία', orderProgress.ordered, 'text-slate-900'],
                                ['Απεστάλη', orderProgress.shipped, 'text-slate-900'],
                                ['Έτοιμα', orderProgress.ready, 'text-emerald-700'],
                                ['Σε παραγωγή', orderProgress.inProgress, 'text-sky-700'],
                                ['Υπόλοιπο', orderProgress.remaining, 'text-amber-700'],
                            ] as const).map(([label, qty, tone]) => (
                                <div key={label} className="flex items-baseline gap-1.5">
                                    <dt className="text-xs text-slate-500">{label}</dt>
                                    <dd className={`text-base font-semibold tabular-nums ${qty > 0 ? tone : 'text-slate-400'}`}>{formatNumber(qty)}</dd>
                                </div>
                            ))}
                        </dl>
                        <div className="min-w-0 flex-1">
                            <StagePipelineBar
                                stageCounts={stageCounts}
                                stageOnHoldCounts={stageOnHoldCounts}
                                totalInProduction={totalInProduction}
                                onStageClick={handleStagePipelineClick}
                                polishingSplit={polishingSplit}
                                unbatchedQty={totalRemaining}
                            />
                        </div>
                    </div>
                </div>

                <div className="flex min-h-0 flex-1 flex-col lg:flex-row">

                    {/* ═══ LEFT PANEL ═══ */}
                    <div className="flex min-h-0 min-w-0 flex-1 flex-col">

                        {/* Filters */}
                        <div className="shrink-0 space-y-1.5 border-b border-slate-200 px-3 py-2 sm:px-4">
                            <div className="flex flex-wrap items-center gap-2">
                                <SearchField label="Αναζήτηση στα είδη της παραγγελίας" placeholder="Αναζήτηση είδους…" value={searchInput} onChange={setSearchInput} className="min-w-32 flex-1" />
                                <SegmentedControl
                                    size="sm"
                                    label="Φύλο"
                                    value={filterGender}
                                    onChange={(value) => setFilterGender(value)}
                                    options={[
                                        { value: 'All', label: 'Όλα' },
                                        { value: Gender.Women, label: 'Γυναικεία' },
                                        { value: Gender.Men, label: 'Ανδρικά' },
                                        { value: Gender.Unisex, label: 'Unisex' },
                                    ]}
                                />
                                {relevantCollections.length > 0 && (
                                    <select
                                        aria-label="Συλλογή"
                                        value={filterCollection}
                                        onChange={(e) => setFilterCollection(e.target.value)}
                                        className={`${INPUT} h-10 w-40! cursor-pointer`}
                                    >
                                        <option value="All">Όλες οι συλλογές</option>
                                        {relevantCollections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                    </select>
                                )}
                            </div>
                            {/* Stages on the left; picking what is left to send, and the batches, on the right */}
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                <ProductionSendStageFilters
                                    options={stageFilterOptions}
                                    value={filterStage}
                                    onChange={setFilterStage}
                                />
                                {sendSelectionSummary.visiblePendingQty > 0 && (
                                    <div className="ml-auto flex flex-wrap items-center gap-1">
                                        <span className="mr-1 text-xs text-slate-600" title="Ορατό υπόλοιπο που δεν έχει σταλεί ακόμη στην παραγωγή">
                                            Εκκρεμή για παραγωγή <strong className="font-semibold tabular-nums text-amber-700">{formatNumber(sendSelectionSummary.visiblePendingQty)} τεμ.</strong>
                                        </span>
                                        <Button size="sm" icon={CheckSquare} onClick={handleSelectVisible} disabled={isLoadingShipments} title="Επιλογή όλου του ορατού υπολοίπου">
                                            Επιλογή ορατών
                                        </Button>
                                        {totalToSend > 0 && (
                                            <>
                                                <Button variant="quiet" size="sm" onClick={handleUnselectVisible} disabled={sendSelectionSummary.visibleSelectedQty === 0} title="Αποεπιλογή των ορατών γραμμών">
                                                    Αποεπιλογή ορατών
                                                </Button>
                                                <Button variant="quiet" size="sm" onClick={handleClearSelection} title="Καθαρισμός όλων των επιλογών (και των κρυφών)">
                                                    Καθαρισμός όλων
                                                </Button>
                                            </>
                                        )}
                                    </div>
                                )}
                                {visibleActiveBatches.length > 0 && (
                                    <div className="ml-auto flex items-center gap-1">
                                        <span className="text-xs text-slate-600">Ενεργές παρτίδες <strong className="font-semibold tabular-nums text-slate-900">{formatNumber(visibleActiveBatches.length)}</strong></span>
                                        <Button variant="quiet" size="sm" onClick={() => selectBatchIds(visibleActiveBatches.map(b => b.id))} title="Επιλογή όλων των ορατών παρτίδων">
                                            Επιλογή όλων
                                        </Button>
                                    </div>
                                )}
                            </div>
                        </div>

                        {isLoadingShipments && (
                            <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-sky-50 px-4 py-2 text-xs font-medium text-sky-800" role="status">
                                <Spinner size={14} aria-hidden />
                                Φόρτωση ιστορικού αποστολών…
                            </div>
                        )}

                        {/* Virtualized Item List */}
                        <div ref={listParentRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-50 pt-2">
                            {filteredRows.length > 0 ? (
                                <div style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
                                    {rowVirtualizer.getVirtualItems().map(virtualRow => {
                                        const row = filteredRows[virtualRow.index];
                                        const displayRow = filterStage === PRODUCTION_SEND_STAGE_FILTER_ALL
                                            ? row
                                            : { ...row, batchDetails: filterBatchesByProductionSendStage(row.batchDetails, filterStage) };
                                        const product = products.find(p => p.sku === row.sku);
                                        const currentSend = Math.min(row.remainingQty, Math.max(0, toSendQuantities[row.originalIndex] || 0));
                                        return (
                                            <div
                                                key={`${buildOrderItemIdentityKey(row)}::idx:${row.originalIndex}`}
                                                data-index={virtualRow.index}
                                                ref={rowVirtualizer.measureElement}
                                                style={{
                                                    position: 'absolute',
                                                    top: 0,
                                                    left: 0,
                                                    width: '100%',
                                                    transform: `translateY(${virtualRow.start}px)`,
                                                }}
                                            >
                                                <div className="px-3 pb-1.5 sm:px-4">
                                                    <BatchItemCard
                                                        row={displayRow}
                                                        product={product}
                                                        currentSend={currentSend}
                                                        discountFactor={discountFactor}
                                                        isWorking={isWorking}
                                                        movingBatchIds={movingBatchIds}
                                                        selectedBatchIds={selectedBatchIds}
                                                        getBatchTiming={getBatchTiming}
                                                        rows={rows}
                                                        onUpdateToSend={updateToSend}
                                                        onToggleBatchSelect={toggleBatchSelection}
                                                        onStageMove={handleStageMove}
                                                        onToggleHold={handleToggleHold}
                                                        onEditNote={handleEditNote}
                                                        onViewHistory={handleViewHistory}
                                                        onRevert={handleRevertBatch}
                                                        onSplit={openSplitModal}
                                                        onDelete={handleDeleteBatch}
                                                        onMergeBatches={handleMergeBatches}
                                                        onZoomImage={handleZoomImage}
                                                        onOpenProduct={handleOpenProduct}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            ) : (
                                <EmptyState
                                    icon={Package}
                                    variant="plain"
                                    title={filterStage !== PRODUCTION_SEND_STAGE_FILTER_ALL ? 'Δεν βρέθηκαν είδη σε αυτό το στάδιο.' : 'Δεν βρέθηκαν είδη.'}
                                    action={filterStage !== PRODUCTION_SEND_STAGE_FILTER_ALL ? (
                                        <Button size="sm" onClick={() => setFilterStage(PRODUCTION_SEND_STAGE_FILTER_ALL)}>Εμφάνιση όλων</Button>
                                    ) : undefined}
                                />
                            )}
                        </div>

                        {/* Actions on the ticked batches */}
                        {totalSelectedCount > 0 && (
                            <div className="shrink-0 space-y-2 border-t border-slate-200 bg-white px-3 py-2.5 sm:px-4">
                                <div className="flex flex-wrap items-center gap-1">
                                    <span className="mr-2 text-sm font-semibold tabular-nums text-slate-900">
                                        {formatCount(totalSelectedCount, 'επιλεγμένη παρτίδα', 'επιλεγμένες παρτίδες')}
                                        {(searchTerm || filterStage !== PRODUCTION_SEND_STAGE_FILTER_ALL) && selectedVisibleActiveCount !== totalSelectedCount && (
                                            <span className="ml-1 font-normal text-slate-500">({formatNumber(selectedVisibleActiveCount)} ορατές)</span>
                                        )}
                                    </span>
                                    <Button variant="quiet" size="sm" onClick={() => clearBatchSelection(Array.from(selectedBatchIds))}>Καθαρισμός</Button>
                                    <span className="flex-1" />
                                    <Button size="sm" icon={StickyNote} onClick={() => openBulkNoteModal(Array.from(selectedBatchIds))} disabled={isAnySelectedMoving} title="Σημείωση σε όλες τις επιλεγμένες παρτίδες">
                                        Σημείωση
                                    </Button>
                                    <Button variant="danger-quiet" size="sm" icon={RotateCcw} onClick={handleBulkRevert} disabled={isAnySelectedMoving} title="Επαναφορά επιλεγμένων παρτίδων από παραγωγή">
                                        Επαναφορά
                                    </Button>
                                </div>
                                <BulkStageActions
                                    disabled={isAnySelectedMoving}
                                    onMove={(stage, options) => handleBulkStageMove(stage, Array.from(selectedBatchIds), options)}
                                />
                            </div>
                        )}
                    </div>

                    {/* ═══ RIGHT PANEL ═══ */}
                    <div className="flex max-h-[45%] w-full shrink-0 flex-col border-t border-slate-200 bg-white lg:max-h-none lg:w-80 lg:border-l lg:border-t-0 xl:w-96">

                        {/* What has already happened */}
                        <div className="custom-scrollbar min-h-0 flex-1 space-y-6 overflow-y-auto p-4">

                            {canShipReady && (
                                <button
                                    type="button"
                                    onClick={() => {
                                        const mode = isFullyReadyToShip ? 'full' : 'partial';
                                        if (onShipmentRequest) {
                                            void requestClose(() => onShipmentRequest(mode));
                                        } else if (onPartialShipment) {
                                            void requestClose(onPartialShipment);
                                        }
                                    }}
                                    disabled={isShipmentReadinessLoading}
                                    className={`flex w-full items-center gap-3 rounded-xl p-3 text-left transition-colors disabled:cursor-wait disabled:opacity-60 ${
                                        isFullyReadyToShip ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100' : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    }`}
                                >
                                    {isShipmentReadinessLoading
                                        ? <Spinner size={18} className="shrink-0" aria-hidden />
                                        : <Truck size={18} className="shrink-0" aria-hidden />}
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-sm font-semibold">
                                            {isShipmentReadinessLoading
                                                ? 'Έλεγχος ετοιμότητας…'
                                                : isFullyReadyToShip
                                                    ? 'Αποστολή παραγγελίας'
                                                    : 'Μερική αποστολή'}
                                        </span>
                                        <span className="block text-xs">
                                            {isShipmentReadinessLoading
                                                ? 'Έλεγχος παλαιότερων αποστολών και έτοιμων παρτίδων'
                                                : isFullyReadyToShip
                                                ? `Όλα τα ${formatNumber(readyCount)} τεμ. έτοιμα · ολοκλήρωση παραγγελίας`
                                                : `${formatNumber(readyCount)} τεμ. έτοιμα`}
                                        </span>
                                    </span>
                                    <ChevronRight size={16} className="shrink-0" aria-hidden />
                                </button>
                            )}

                            {/* Production launches */}
                            <section>
                                <div className="flex min-h-8 items-center justify-between gap-2">
                                    <h3 className="text-sm font-semibold text-slate-900">Εκκινήσεις παραγωγής</h3>
                                    {shipmentHistory.length > 1 && (
                                        <Button variant="quiet" size="sm" icon={anyOrderBatchMoving ? undefined : Merge} onClick={handleMergeAllParts} disabled={isWorking || anyOrderBatchMoving}>
                                            {anyOrderBatchMoving ? <Spinner size={14} aria-hidden /> : null}
                                            Συγχώνευση τμημάτων
                                        </Button>
                                    )}
                                </div>
                                {memoizedProductionWaves.length > 0 ? (
                                    <ul className="divide-y divide-slate-100">
                                        {memoizedProductionWaves.map(({ dateKey, batches, totalItems, net, vat, total }) => {
                                            const prettyDate = new Date(dateKey).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
                                            return (
                                                <li key={dateKey} className="py-2.5">
                                                    <div className="flex items-baseline justify-between gap-3 text-sm">
                                                        <span className="font-medium text-slate-900">{prettyDate}</span>
                                                        <span className="font-semibold tabular-nums text-slate-900">{formatCurrency(total)}</span>
                                                    </div>
                                                    <p className="text-xs tabular-nums text-slate-500">
                                                        {formatNumber(totalItems)} τεμ. · καθαρή {formatCurrency(net)} · ΦΠΑ {formatDecimal((vatRate * 100), 0)}% {formatCurrency(vat)}
                                                    </p>
                                                    {onPrintAggregated && (
                                                        <Button
                                                            variant="quiet"
                                                            size="sm"
                                                            icon={Printer}
                                                            className="-ml-2.5 mt-0.5"
                                                            onClick={() => onPrintAggregated(batches, { orderId: order.id, customerName: getOrderCustomerName(order) })}
                                                        >
                                                            Εκτύπωση δελτίου
                                                        </Button>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                ) : (
                                    <p className="py-2 text-xs text-slate-500">Δεν υπάρχουν εκκινήσεις.</p>
                                )}
                            </section>

                            {/* Customer shipments */}
                            <section>
                                <h3 className="flex min-h-8 items-center text-sm font-semibold text-slate-900">Αποστολές πελάτη</h3>
                                {isLoadingShipments ? (
                                    <p className="flex items-center gap-2 py-2 text-xs text-slate-500"><Spinner size={14} aria-hidden /> Φόρτωση…</p>
                                ) : memoizedShipmentFinancials.length > 0 ? (
                                    <ul className="divide-y divide-slate-100">
                                        {memoizedShipmentFinancials.map(({ shipment, shipItems, totalQty, net, vat, total }) => {
                                            const prettyDate = new Date(shipment.shipped_at).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                                            const isLatestShipment = latestShipmentNumber === shipment.shipment_number;
                                            return (
                                                <li key={shipment.id} className="py-2.5">
                                                    <div className="flex items-baseline justify-between gap-3 text-sm">
                                                        <span className="font-medium text-slate-900"><span className="font-mono text-emerald-700">#{formatNumber(shipment.shipment_number)}</span> {prettyDate}</span>
                                                        <span className="font-semibold tabular-nums text-slate-900">{formatCurrency(total)}</span>
                                                    </div>
                                                    <p className="text-xs tabular-nums text-slate-500">
                                                        {formatNumber(totalQty)} τεμ. · καθαρή {formatCurrency(net)} · ΦΠΑ {formatDecimal((vatRate * 100), 0)}% {formatCurrency(vat)}
                                                        {shipment.shipped_by ? ` · ${shipment.shipped_by}` : ''}
                                                    </p>
                                                    <div className="-ml-2.5 mt-0.5 flex flex-wrap items-center">
                                                        {onPrintShipment && (
                                                            <Button variant="quiet" size="sm" icon={Printer} onClick={() => onPrintShipment({ order, shipment, shipmentItems: shipItems })}>
                                                                Δελτίο αποστολής
                                                            </Button>
                                                        )}
                                                        {isLatestShipment ? (
                                                            <Button
                                                                variant="danger-quiet"
                                                                size="sm"
                                                                icon={isUndoingShipment ? undefined : RotateCcw}
                                                                onClick={() => openShipmentUndo(shipment, shipItems)}
                                                                disabled={isUndoingShipment}
                                                            >
                                                                {isUndoingShipment ? <Spinner size={14} aria-hidden /> : null}
                                                                Αναίρεση αποστολής #{formatNumber(shipment.shipment_number)}
                                                            </Button>
                                                        ) : null}
                                                    </div>
                                                    {isLatestShipment ? null : (
                                                        <p className="mt-0.5 text-xs text-slate-500">Για αναίρεση, πρώτα πρέπει να αναιρεθούν οι νεότερες αποστολές.</p>
                                                    )}
                                                </li>
                                            );
                                        })}
                                    </ul>
                                ) : (
                                    <p className="py-2 text-xs text-slate-500">Δεν υπάρχουν αποστολές.</p>
                                )}
                            </section>
                        </div>

                        {/* The send itself: always in view, below everything picked on the left */}
                        <div className="shrink-0 space-y-2.5 border-t border-slate-200 bg-slate-50 p-4">
                            <div className="flex items-end justify-between gap-3">
                                <div>
                                    <p className="text-xs font-medium text-slate-500">Προς παραγωγή τώρα</p>
                                    <p className="text-2xl font-semibold leading-tight tabular-nums text-slate-900">{formatNumber(totalToSend)} <span className="text-sm font-medium text-slate-500">τεμ.</span></p>
                                </div>
                                <div className="text-right">
                                    <p className="text-lg font-semibold leading-tight tabular-nums text-slate-900">{formatCurrency(currentSendValue)}</p>
                                    <p className="text-xs text-slate-500">καθαρή αξία</p>
                                </div>
                            </div>
                            <p className="text-xs tabular-nums text-slate-500">
                                {formatCount(sendSelectionSummary.selectedLineCount, 'γραμμή', 'γραμμές')} · υπόλοιπο παραγγελίας {formatNumber(sendSelectionSummary.totalPendingQty)} τεμ.
                            </p>
                            {sendSelectionSummary.hiddenSelectedQty > 0 && (
                                <p className="flex items-start gap-2 text-xs font-semibold text-amber-800">
                                    <AlertCircle size={15} className="shrink-0" aria-hidden />
                                    {formatNumber(sendSelectionSummary.hiddenSelectedQty)} επιλεγμένα τεμ. είναι κρυφά από τα τρέχοντα φίλτρα.
                                </p>
                            )}
                            <Button
                                variant="primary"
                                size="lg"
                                className="w-full"
                                icon={isSending ? undefined : Factory}
                                onClick={handleSend}
                                disabled={isSending || isLoadingShipments || totalToSend === 0}
                            >
                                {isSending ? <Spinner size={18} aria-hidden /> : null}
                                {isSending ? 'Αποστολή…' : 'Εκκίνηση παραγωγής'}
                            </Button>
                            {totalToSend === 0 && sendSelectionSummary.totalPendingQty > 0 && !isSending && (
                                <p className="text-center text-xs text-slate-500">
                                    Ορίστε ποσότητες στα είδη ή πατήστε «Επιλογή ορατών».
                                </p>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* ═══ SUB MODALS ═══ */}

            {/* Split */}
            {splitTarget && (
                <ProductionDialog
                    layer="z-250"
                    size="max-w-md"
                    icon={Split}
                    title="Διαχωρισμός παρτίδας"
                    description={<ProductionSkuButton onOpen={handleOpenProduct} sku={splitTarget.batch.sku} suffix={splitTarget.batch.variant_suffix || ''} gender={products.find(p => p.sku === splitTarget.batch.sku)?.gender || Gender.Unisex} className="font-mono text-sm font-semibold" masterClassName="text-slate-700" />}
                    onClose={unlessSkuOpen(() => setSplitTarget(null))}
                    footer={
                        <>
                            <Button variant="quiet" onClick={() => setSplitTarget(null)}>Άκυρο</Button>
                            <Button variant="primary" icon={isSplitMoving ? undefined : Split} onClick={handleSplit} disabled={isSplitMoving}>
                                {isSplitMoving ? <Spinner size={16} aria-hidden /> : null}
                                {splitQty >= splitTarget.maxQty ? 'Μετακίνηση όλης της παρτίδας' : 'Διαχωρισμός'}
                            </Button>
                        </>
                    }
                >
                    <div className="space-y-5 overflow-y-auto p-5">
                        <div>
                            <p className="mb-2 text-xs font-semibold text-slate-600">Τεμάχια που μετακινούνται</p>
                            <div className="flex items-center gap-3">
                                <IconButton icon={Minus} label="Μείωση" bordered onClick={() => setSplitQty(Math.max(1, splitQty - 1))} disabled={splitQty <= 1} />
                                <span className="w-16 text-center text-3xl font-semibold tabular-nums text-slate-900" aria-live="polite">{formatNumber(splitQty)}</span>
                                <IconButton icon={Plus} label="Αύξηση" bordered onClick={() => setSplitQty(Math.min(splitTarget.maxQty, splitQty + 1))} disabled={splitQty >= splitTarget.maxQty} />
                                <span className="text-sm tabular-nums text-slate-500">από {formatNumber(splitTarget.maxQty)}</span>
                                <Button size="sm" className="ml-auto" onClick={() => setSplitQty(splitTarget.maxQty)} disabled={splitQty === splitTarget.maxQty}>Όλα</Button>
                            </div>
                            <p className="mt-3 text-sm text-slate-600">
                                Μένουν στο τρέχον στάδιο <strong className="font-semibold tabular-nums text-slate-900">{formatNumber(splitTarget.maxQty - splitQty)} τεμ.</strong>
                            </p>
                        </div>
                        <Field label="Σε στάδιο">
                            <select value={splitStage} onChange={(e) => setSplitStage(e.target.value as ProductionStage)} className={`${INPUT} h-10`}>
                                {STAGES.map(s => {
                                    const dis = (s.id === ProductionStage.Setting && !splitTarget?.batch.requires_setting) || (s.id === ProductionStage.Assembly && !splitTarget?.batch.requires_assembly);
                                    return <option key={s.id} value={s.id} disabled={dis}>{s.label}{dis ? ' (παραλείπεται)' : ''}</option>;
                                })}
                            </select>
                        </Field>
                    </div>
                </ProductionDialog>
            )}

            {/* Note */}
            {editingNoteBatch && (
                <ProductionDialog
                    layer="z-270"
                    size="max-w-md"
                    icon={StickyNote}
                    title="Σημείωση"
                    description={
                        <span className="flex items-center gap-1.5">
                            <ProductionSkuButton onOpen={handleOpenProduct} sku={editingNoteBatch.sku} suffix={editingNoteBatch.variant_suffix || ''} gender={products.find(p => p.sku === editingNoteBatch.sku)?.gender || Gender.Unisex} className="font-mono text-sm font-semibold" masterClassName="text-slate-700" />
                            <span>· {formatNumber(editingNoteBatch.quantity)} τεμ.</span>
                        </span>
                    }
                    onClose={unlessSkuOpen(() => setEditingNoteBatch(null))}
                    dirty={noteText !== (editingNoteBatch.notes || '')}
                    footer={
                        <>
                            <span className="mr-auto hidden text-xs text-slate-500 sm:inline">Ctrl+Enter για αποθήκευση</span>
                            <Button variant="quiet" onClick={() => setEditingNoteBatch(null)}>Άκυρο</Button>
                            <Button variant="primary" icon={isWorking ? undefined : Save} onClick={handleSaveNote} disabled={isWorking}>
                                {isWorking ? <Spinner size={16} aria-hidden /> : null} Αποθήκευση
                            </Button>
                        </>
                    }
                >
                    <div className="p-5">
                        <textarea
                            aria-label="Σημείωση"
                            value={noteText}
                            onChange={(e) => setNoteText(e.target.value)}
                            onKeyDown={submitOnCtrlEnter(() => { if (!isWorking) void handleSaveNote(); })}
                            className={`${INPUT} h-32 resize-none`}
                            placeholder="Σημείωση…"
                            autoFocus
                        />
                    </div>
                </ProductionDialog>
            )}

            {/* Bulk Note */}
            {bulkNoteOpen && (
                <ProductionDialog
                    layer="z-275"
                    size="max-w-md"
                    icon={StickyNote}
                    title="Μαζική σημείωση"
                    description={`Εφαρμογή σε ${formatCount(bulkNoteBatchIds.length, 'παρτίδα', 'παρτίδες')}.`}
                    onClose={() => setBulkNoteOpen(false)}
                    busy={isSavingBulkNote}
                    dirty={bulkNoteText.trim().length > 0}
                    footer={
                        <>
                            <span className="mr-auto hidden text-xs text-slate-500 sm:inline">Ctrl+Enter για αποθήκευση</span>
                            <Button variant="quiet" onClick={() => setBulkNoteOpen(false)} disabled={isSavingBulkNote}>Άκυρο</Button>
                            <Button variant="primary" icon={isSavingBulkNote ? undefined : Save} onClick={handleSaveBulkNote} disabled={isSavingBulkNote}>
                                {isSavingBulkNote ? <Spinner size={16} aria-hidden /> : null} Αποθήκευση
                            </Button>
                        </>
                    }
                >
                    <div className="p-5">
                        <textarea
                            aria-label="Σημείωση για τις επιλεγμένες παρτίδες"
                            value={bulkNoteText}
                            onChange={(e) => setBulkNoteText(e.target.value)}
                            onKeyDown={submitOnCtrlEnter(() => { if (!isSavingBulkNote) void handleSaveBulkNote(); })}
                            className={`${INPUT} h-32 resize-none`}
                            placeholder="Σημείωση…"
                            autoFocus
                        />
                    </div>
                </ProductionDialog>
            )}

            {/* Hold */}
            {holdingBatch && (() => {
                const holdingMoving = movingBatchIds.has(holdingBatch.id);
                const closeHold = () => { setHoldingBatch(null); setHoldReason(''); };
                return (
                    <ProductionDialog
                        layer="z-270"
                        size="max-w-md"
                        icon={PauseCircle}
                        title="Θέση σε αναμονή"
                        description={`Γιατί σταματάει η παραγωγή του ${holdingBatch.sku}${holdingBatch.variant_suffix || ''};`}
                        onClose={closeHold}
                        dirty={holdReason.trim().length > 0}
                        footer={
                            <>
                                <Button variant="quiet" onClick={closeHold}>Άκυρο</Button>
                                <Button variant="primary" icon={holdingMoving ? undefined : PauseCircle} onClick={confirmHold} disabled={holdingMoving || !holdReason.trim()}>
                                    {holdingMoving ? <Spinner size={16} aria-hidden /> : null} Σε αναμονή
                                </Button>
                            </>
                        }
                    >
                        <div className="p-5">
                            <textarea
                                aria-label="Αιτία αναμονής"
                                value={holdReason}
                                onChange={(e) => setHoldReason(e.target.value)}
                                onKeyDown={submitOnCtrlEnter(() => { if (!holdingMoving) void confirmHold(); })}
                                className={`${INPUT} h-32 resize-none`}
                                placeholder="π.χ. Έλλειψη εξαρτήματος…"
                                autoFocus
                            />
                        </div>
                    </ProductionDialog>
                );
            })()}

            {/* Batches of one stage */}
            {activeStagePopup && (() => {
                const isPolishingPopup = activeStagePopup === ProductionStage.Polishing;
                const subLabel = isPolishingPopup
                    ? (polishingPopupTab === 'pending' ? 'Αναμονή Αποστολής' : 'Στον Τεχνίτη')
                    : null;
                const stageDot = isPolishingPopup && polishingPopupTab === 'pending' ? 'bg-teal-500' : (VIBRANT_STAGES[activeStagePopup] || 'bg-slate-500');
                const popupTotalQty = popupBatches.reduce((a, b) => a + b.quantity, 0);
                const visiblePopupTotalQty = visiblePopupBatches.reduce((a, b) => a + b.quantity, 0);
                const isPopupSearchActive = stagePopupSearchTerm.trim().length > 0;
                const clearPopupSearch = () => { setStagePopupSearchInput(''); setStagePopupSearchTerm(''); };
                const selectedPopupIds = () => visiblePopupBatches.filter(b => selectedBatchIds.has(b.id)).map(b => b.id);
                return (
                <ProductionDialog
                    layer="z-260"
                    size="h-[88vh] max-w-5xl"
                    title={
                        <span className="flex items-center gap-2.5">
                            <span className={`h-3 w-3 shrink-0 rounded-full ${stageDot}`} aria-hidden />
                            {STAGES.find(s => s.id === activeStagePopup)?.label}
                        </span>
                    }
                    description={isPopupSearchActive
                        ? `${formatNumber(visiblePopupBatches.length)}/${formatCount(popupBatches.length, 'παρτίδα', 'παρτίδες')} · ${formatNumber(visiblePopupTotalQty)}/${formatCount(popupTotalQty, 'τεμάχιο', 'τεμάχια')}`
                        : `${formatCount(popupBatches.length, 'παρτίδα', 'παρτίδες')} · ${formatCount(popupTotalQty, 'τεμάχιο', 'τεμάχια')}`}
                    onClose={unlessSkuOpen(() => setActiveStagePopup(null))}
                    closeOnBackdrop
                    headerActions={onPrintStageBatches && visiblePopupBatches.length > 0 ? (
                        <Button
                            size="sm"
                            icon={Printer}
                            onClick={() => {
                                const stageConf = STAGES.find(s => s.id === activeStagePopup);
                                const stageName = isPolishingPopup
                                    ? `${stageConf?.label ?? activeStagePopup} • ${subLabel}`
                                    : (stageConf?.label ?? activeStagePopup);
                                onPrintStageBatches({
                                    stageName, stageId: activeStagePopup,
                                    customerName: getOrderCustomerName(order), orderId: order.id,
                                    batches: visiblePopupBatches, generatedAt: new Date().toISOString(),
                                });
                            }}
                        >
                            Εκτύπωση
                        </Button>
                    ) : undefined}
                >
                    {isPolishingPopup && (
                        <PageTabs
                            label="Υπο-στάδιο Τεχνίτη"
                            className="shrink-0 px-5 pt-1"
                            value={polishingPopupTab}
                            onChange={(value) => setPolishingPopupTab(value)}
                            options={[
                                { value: 'pending', label: polishingSplit.pendingOnHold > 0 ? `Αναμονή αποστολής (${formatNumber(polishingSplit.pendingOnHold)} σε παύση)` : 'Αναμονή αποστολής', icon: Package, count: polishingSplit.pendingCount },
                                { value: 'dispatched', label: polishingSplit.dispatchedOnHold > 0 ? `Στον τεχνίτη (${formatNumber(polishingSplit.dispatchedOnHold)} σε παύση)` : 'Στον τεχνίτη', icon: Factory, count: polishingSplit.dispatchedCount },
                            ]}
                        />
                    )}

                    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-2.5">
                        <SearchField
                            label="Αναζήτηση στις παρτίδες του σταδίου"
                            placeholder="Αναζήτηση σε SKU, πελάτη, παραγγελία, σημειώσεις…"
                            value={stagePopupSearchInput}
                            onChange={(value) => { setStagePopupSearchInput(value); if (!value) setStagePopupSearchTerm(''); }}
                            className="min-w-56 flex-1"
                        />
                        {visiblePopupBatches.length > 0 && (
                            <Button icon={CheckSquare} onClick={() => selectBatchIds(visiblePopupBatches.map(b => b.id))}>Επιλογή όλων</Button>
                        )}
                    </div>

                    <div ref={popupListParentRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                        {visiblePopupBatches.length > 0 ? (
                            <div style={{ height: `${popupVirtualizer.getTotalSize()}px`, position: 'relative' }}>
                                {popupVirtualizer.getVirtualItems().map(virtualRow => {
                                    const batch = visiblePopupBatches[virtualRow.index];
                                    const product = products.find(p => p.sku === batch.sku);
                                    const isSelected = selectedBatchIds.has(batch.id);
                                    const timeInfo = getBatchTiming(batch);
                                    const isRowMoving = movingBatchIds.has(batch.id);
                                    const batchOptions = [
                                        batch.size_info ? `Μέγεθος ${batch.size_info}` : null,
                                        batch.cord_color ? `Κορδόνι: ${getProductOptionColorLabel(batch.cord_color)}` : null,
                                        batch.enamel_color ? `Σμάλτο: ${getProductOptionColorLabel(batch.enamel_color)}` : null,
                                    ].filter(Boolean).join(' · ');

                                    return (
                                        <div
                                            key={batch.id}
                                            data-index={virtualRow.index}
                                            ref={popupVirtualizer.measureElement}
                                            style={{
                                                position: 'absolute', top: 0, left: 0, width: '100%',
                                                transform: `translateY(${virtualRow.start}px)`,
                                            }}
                                        >
                                            <div className={`relative flex gap-3 border-b border-slate-200 px-4 py-3 transition-colors ${isSelected ? 'bg-laurel-50' : 'bg-white'}`}>
                                                {isRowMoving && (
                                                    <div className={`${MOVEMENT_OVERLAY_CLASS} pt-3`}>
                                                        <div className={MOVEMENT_BADGE_CLASS} role="status">
                                                            <Spinner size={13} aria-hidden />
                                                            <span>{MOVEMENT_FEEDBACK_LABEL}</span>
                                                        </div>
                                                        <div className={MOVEMENT_PROGRESS_BAR_CLASS} />
                                                    </div>
                                                )}
                                                <button
                                                    type="button"
                                                    role="checkbox"
                                                    aria-checked={isSelected}
                                                    aria-label="Επιλογή παρτίδας"
                                                    onClick={() => toggleBatchSelection(batch.id)}
                                                    className="grid h-14 w-8 shrink-0 place-items-center rounded-lg transition-colors hover:bg-slate-200/50"
                                                >
                                                    <SelectionBox checked={isSelected} />
                                                </button>
                                                <button
                                                    type="button"
                                                    aria-label={`Μεγέθυνση φωτογραφίας ${batch.sku}`}
                                                    disabled={!product?.image_url}
                                                    className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-slate-100 enabled:cursor-zoom-in"
                                                    onClick={(e) => { e.stopPropagation(); if (product?.image_url) handleZoomImage(product.image_url, batch.sku); }}
                                                >
                                                    {product?.image_url ? (
                                                        <img src={product.image_url} className="h-full w-full object-cover" alt="" />
                                                    ) : (
                                                        <span className="grid h-full w-full place-items-center"><ImageIcon size={20} className="text-slate-400" aria-hidden /></span>
                                                    )}
                                                </button>
                                                <div className="min-w-0 flex-1 space-y-2">
                                                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                                                        <div className="min-w-0">
                                                            <div className="flex flex-wrap items-baseline gap-x-2">
                                                                <ProductionSkuButton onOpen={handleOpenProduct} sku={batch.sku} suffix={batch.variant_suffix || ''} gender={product?.gender || Gender.Unisex} className="font-mono text-base font-semibold" masterClassName="text-slate-900" />
                                                                <span className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(batch.quantity)} τεμ.</span>
                                                            </div>
                                                            <p className="text-xs text-slate-500">
                                                                {product?.category || 'Προϊόν'}
                                                                {batchOptions ? <span className="font-medium text-slate-700"> · {batchOptions}</span> : null}
                                                                {' · '}<span className={`tabular-nums ${TIMING_TEXT[timeInfo.timingStatus]}`}>{timeInfo.timingLabel}</span>
                                                            </p>
                                                        </div>
                                                        <div className="flex flex-wrap items-center gap-1">
                                                            <Button variant="quiet" size="sm" icon={batch.on_hold ? PlayCircle : PauseCircle} onClick={() => handleToggleHold(batch)} disabled={isRowMoving}>
                                                                {batch.on_hold ? 'Συνέχιση' : 'Αναμονή'}
                                                            </Button>
                                                            <Button variant="quiet" size="sm" icon={StickyNote} onClick={() => handleEditNote(batch)} disabled={isRowMoving}>Σημείωση</Button>
                                                            <Button variant="quiet" size="sm" icon={History} onClick={() => handleViewHistory(batch)} disabled={isRowMoving}>Ιστορικό</Button>
                                                        </div>
                                                    </div>
                                                    {batch.notes && (
                                                        <p className="flex items-start gap-1.5 text-xs text-amber-800">
                                                            <StickyNote size={13} className="mt-0.5 shrink-0" aria-hidden /><span className="wrap-anywhere">{batch.notes}</span>
                                                        </p>
                                                    )}
                                                    {batch.on_hold && (
                                                        <p className="flex items-start gap-1.5 text-xs font-semibold text-amber-800">
                                                            <PauseCircle size={13} className="mt-0.5 shrink-0" aria-hidden /><span className="wrap-anywhere">Σε αναμονή{batch.on_hold_reason ? `: ${batch.on_hold_reason}` : ''}</span>
                                                        </p>
                                                    )}
                                                    <StageFlowRail batch={batch} disabled={isWorking || isRowMoving} onMove={(stage, options) => handleStageMove(batch, stage, options)} />
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        ) : popupBatches.length > 0 ? (
                            <EmptyState icon={Search} variant="plain" title="Δεν βρέθηκαν παρτίδες." action={<Button size="sm" onClick={clearPopupSearch}>Καθαρισμός αναζήτησης</Button>} />
                        ) : (
                            <EmptyState icon={Package} variant="plain" title="Κανένα είδος." />
                        )}
                    </div>

                    {selectedVisiblePopupCount > 0 && (
                        <div className="shrink-0 space-y-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-1">
                                <span className="mr-2 text-sm font-semibold tabular-nums text-slate-900">{formatCount(selectedVisiblePopupCount, 'επιλεγμένη παρτίδα', 'επιλεγμένες παρτίδες')}</span>
                                <Button variant="quiet" size="sm" onClick={() => clearBatchSelection(Array.from(selectedBatchIds))}>Καθαρισμός</Button>
                                <Button
                                    size="sm"
                                    icon={StickyNote}
                                    className="ml-auto"
                                    onClick={() => openBulkNoteModal(selectedPopupIds())}
                                    disabled={isAnyPopupSelectedMoving}
                                    title="Σημείωση στις επιλεγμένες παρτίδες του σταδίου"
                                >
                                    Σημείωση
                                </Button>
                            </div>
                            <BulkStageActions
                                disabled={isAnyPopupSelectedMoving}
                                onMove={(stage, options) => handleBulkStageMove(stage, selectedPopupIds(), options)}
                            />
                        </div>
                    )}
                </ProductionDialog>
                );
            })()}

            {/* Stock Decision */}
            {stockDecision && (
                <ProductionDialog
                    layer="z-500"
                    size="max-w-lg"
                    icon={Package}
                    title="Αυτόματη κατανομή αποθέματος"
                    description="Το δεσμευμένο απόθεμα θα χρησιμοποιηθεί πρώτο και η υπόλοιπη ποσότητα θα δρομολογηθεί στην παραγωγή ή στην προμήθεια."
                    onClose={unlessSkuOpen(() => setStockDecision(null))}
                    busy={isSending}
                    closeOnBackdrop
                    footer={
                        <>
                            <Button variant="quiet" onClick={() => setStockDecision(null)} disabled={isSending}>Άκυρο</Button>
                            <Button variant="primary" icon={isSending ? undefined : CheckCircle} onClick={handleConfirmStockDecision} disabled={isSending}>
                                {isSending ? <Spinner size={16} aria-hidden /> : null} Επιβεβαίωση κατανομής
                            </Button>
                        </>
                    }
                >
                    <ul className="custom-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
                        {stockDecision.items.map((item, idx) => {
                            const product = products.find(p => p.sku === item.sku);
                            const hasStock = item.available_in_stock > 0;
                            return (
                                <li key={idx} className="flex items-center gap-3 py-3">
                                    {product?.image_url
                                        ? <img src={product.image_url} alt="" className="h-12 w-12 shrink-0 rounded-xl object-cover" />
                                        : <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-100"><Package size={18} className="text-slate-400" aria-hidden /></span>}
                                    <div className="min-w-0 flex-1 text-xs tabular-nums text-slate-500">
                                        <div className="flex items-center gap-1.5">
                                            <ProductionSkuButton onOpen={handleOpenProduct} sku={item.sku} suffix={item.variant_suffix || ''} gender={product?.gender} className="font-mono text-sm font-semibold" masterClassName="text-slate-900" />
                                            {item.size_info && <span className="font-medium text-slate-700">Μέγεθος {item.size_info}</span>}
                                        </div>
                                        <p>
                                            Ζητούμενα <strong className="font-semibold text-slate-900">{formatNumber(item.requested_qty)}</strong> · Δεσμευμένα <strong className={`font-semibold ${hasStock ? 'text-emerald-700' : 'text-slate-500'}`}>{formatNumber(item.available_in_stock)}</strong>
                                        </p>
                                        {hasStock && (
                                            <p>
                                                <span className="font-semibold text-emerald-700">Από δεσμευμένο απόθεμα: {formatNumber(item.fromStock)}</span> · Προς παραγωγή/προμήθεια: {formatNumber(item.requested_qty - item.fromStock)}
                                            </p>
                                        )}
                                    </div>
                                </li>
                            );
                        })}
                    </ul>
                </ProductionDialog>
            )}

            {shipmentUndoRequest && (
                <ShipmentUndoConfirmationModal
                    order={order}
                    shipment={shipmentUndoRequest.shipment}
                    shipmentItems={shipmentUndoRequest.shipmentItems}
                    isSubmitting={isUndoingShipment}
                    onCancel={() => {
                        if (!isUndoingShipment) setShipmentUndoRequest(null);
                    }}
                    onConfirm={handleConfirmShipmentUndo}
                />
            )}

            {/* Batch History Modal */}
            <BatchHistoryModal
                isOpen={!!historyModalBatch}
                onClose={() => { setHistoryModalBatch(null); setBatchHistory([]); }}
                batch={historyModalBatch}
                history={batchHistory as any}
            />

            {/* Price Sync Preview Modal */}
            <PriceSyncPreviewModal
                isOpen={priceSyncPreviewModalOpen}
                preview={priceSyncPreview}
                onApply={handleApplyPriceSync}
                onCancel={() => {
                    setPriceSyncPreviewModalOpen(false);
                    setPriceSyncPreview(null);
                }}
                isApplying={isApplyingPriceSync}
            />

            {selectedProductDetails && (
                <React.Suspense fallback={
                    <SkuDetailsNotice onClose={() => setSelectedProductDetails(null)} />
                }>
                    <ProductionSkuDetails
                        product={selectedProductDetails.product}
                        initialVariantSuffix={selectedProductDetails.suffix}
                        products={products}
                        materials={materials}
                        collections={collections || []}
                        onClose={() => setSelectedProductDetails(null)}
                    />
                </React.Suspense>
            )}

            {/* Image Zoom */}
            {zoomImageUrl && <PhotoZoom url={zoomImageUrl} alt={zoomImageAlt || 'Product'} onClose={() => { setZoomImageUrl(null); setZoomImageAlt(''); }} />}
        </div>
    );
}
