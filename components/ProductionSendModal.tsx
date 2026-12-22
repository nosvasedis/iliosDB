import { getProductCollectionOptions, matchesProductCollection } from '../utils/productCollectionScopes';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import { lazyWithChunkRecovery } from '../lib/chunkLoadRecovery';
import { extractRetailClientFromNotes } from '../utils/retailNotes';
import { getOrderCustomerName } from '../utils/orderCustomer';
import OrderCustomerName from './orders/OrderCustomerName';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';
import React, { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import ReactDOM from 'react-dom';
import { Order, Product, ProductionBatch, Material, ProductionStage, OrderItem, Collection, Gender, ProductionType, BatchStageHistoryEntry, StageBatchPrintData, OrderStatus, OrderShipment, OrderShipmentItem, PriceSyncPreview } from '../types';
import { X, Factory, CheckCircle, Loader2, ArrowLeft, Clock, StickyNote, History, Package, PauseCircle, PlayCircle, User, RefreshCw, ImageIcon, Minus, Plus, Filter, Wallet, CheckSquare, Square, Hash, Search, Printer, Scissors, Trash2, Split, Merge, FileText, AlertCircle, Save, Truck, Send, RotateCcw } from 'lucide-react';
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
import { getProductionTimingInfo, getProductionTimingStatusClasses } from '../utils/productionTiming';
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
import { useBatchStageHistoryEntries } from '../hooks/api/useProductionBatches';
import { ordersRepository } from '../features/orders';
import { productionRepository, productionKeys } from '../features/production';
import { invalidateAndRefetchAfterShipmentChange, invalidateOrdersAndBatches, invalidateProductionBatches } from '../lib/queryInvalidation';
import ShipmentUndoConfirmationModal, { getLatestShipmentNumber } from './deliveries/ShipmentUndoConfirmationModal';
import PriceSyncPreviewModal from './PriceSyncPreviewModal';
import { generateOrderPriceSyncPreview, applyOrderPriceSyncPreview, hasUnsavedOrderPriceChanges } from '../utils/productionPricingUtils';

import { STAGES, STAGE_BUTTON_COLORS, VIBRANT_STAGES, getStageColorKey } from './production/stageConstants';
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
        const product = products.find(candidate => candidate.sku === sku)
            || order.items.find(item => item.sku === sku)?.product_details;
        if (!product || isSpecialCreationSku(sku)) {
            showToast('Δεν υπάρχουν στοιχεία καταλόγου για αυτό το SKU.', 'info');
            return;
        }
        setSelectedProductDetails({ product, suffix });
    }, [products, order.items, showToast]);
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
    const [expandedBatches, setExpandedBatches] = useState<Set<string>>(new Set());
    useRestartDraft('Εργασίες παραγωγής', { toSendQuantities, stockDecision, splitStage: splitTarget ? splitStage : null, splitQty: splitTarget ? splitQty : '', noteText: editingNoteBatch ? noteText : '', bulkNoteText: bulkNoteOpen ? bulkNoteText : '', holdReason: holdingBatch ? holdReason : '' }, { busy: isSending || isWorking || isSavingBulkNote || isUndoingShipment || isApplyingPriceSync });


    // ─── Scoped batch history lookup (filtered to this order's batches) ──────
    const orderBatchIds = useMemo(() => new Set(existingBatches.map(b => b.id)), [existingBatches]);
    const batchHistoryLookup = useMemo(() => {
        const filtered = batchStageHistoryEntries.filter(e => orderBatchIds.has(e.batch_id));
        return buildBatchStageHistoryMap(filtered);
    }, [batchStageHistoryEntries, orderBatchIds]);

    const getBatchTiming = useCallback((batch: ProductionBatch) => {
        return getProductionTimingInfo(batch, batchHistoryLookup.get(batch.id));
    }, [batchHistoryLookup]);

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

    // ─── Auto-expand batches (≤2 per item = expanded, ≥3 = collapsed) ───────
    useEffect(() => {
        const next = new Set<string>();
        rows.forEach(row => {
            if (row.batchDetails.length <= 2) {
                row.batchDetails.forEach(b => next.add(b.id));
            }
        });
        setExpandedBatches(next);
    }, [rows]);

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

    const toggleBatchExpand = useCallback((batchId: string) => {
        setExpandedBatches(prev => {
            const next = new Set(prev);
            if (next.has(batchId)) next.delete(batchId); else next.add(batchId);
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
        estimateSize: () => 180,
        overscan: 4,
    });

    const popupVirtualizer = useVirtualizer({
        count: visiblePopupBatches.length,
        getScrollElement: () => popupListParentRef.current,
        estimateSize: () => 220,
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

    // ─── Keyboard: Escape closes the top-most local overlay ─────────────────
    // Skips while a separately-managed modal (history, price sync, shipment
    // undo, image zoom) is open, since those handle their own dismissal.
    useEffect(() => {
        const handler = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            if (selectedProductDetails) { setSelectedProductDetails(null); return; }
            if (zoomImageUrl || historyModalBatch || priceSyncPreviewModalOpen || shipmentUndoRequest) return;
            if (stockDecision) { if (!isSending) setStockDecision(null); return; }
            if (splitTarget) { setSplitTarget(null); return; }
            if (editingNoteBatch) { setEditingNoteBatch(null); return; }
            if (bulkNoteOpen) { if (!isSavingBulkNote) setBulkNoteOpen(false); return; }
            if (holdingBatch) { setHoldingBatch(null); setHoldReason(''); return; }
            if (activeStagePopup) { setActiveStagePopup(null); }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [selectedProductDetails, zoomImageUrl, historyModalBatch, priceSyncPreviewModalOpen, shipmentUndoRequest, stockDecision, isSending, splitTarget, editingNoteBatch, bulkNoteOpen, isSavingBulkNote, holdingBatch, activeStagePopup]);

    const submitOnCtrlEnter = (action: () => void) => (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); action(); }
    };

    const isSplitMoving = splitTarget ? movingBatchIds.has(splitTarget.batch.id) : false;

    // ═════════════════════════════════════════════════════════════════════════
    // RENDER
    // ═════════════════════════════════════════════════════════════════════════

    return (
        <div className="fixed inset-0 z-230 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 animate-in fade-in zoom-in-95">
            <div className="bg-white w-full h-full max-w-[1600px] sm:h-[92vh] sm:rounded-4xl shadow-2xl flex flex-col overflow-hidden border border-slate-200 relative">

                {isWorking && (
                    <div className="absolute inset-0 bg-white/50 backdrop-blur-[2px] z-50 flex items-center justify-center">
                        <Loader2 className="animate-spin text-slate-800" size={48} />
                    </div>
                )}

                {/* ═══ HEADER ═══ */}
                <div className="px-4 py-3 sm:px-6 sm:py-4 border-b border-slate-100 bg-white sticky top-0 z-10 flex justify-between items-start shrink-0 gap-4">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className="p-2.5 bg-[#060b00] text-white rounded-xl shadow-lg hidden sm:block">
                            <Factory size={24} />
                        </div>
                        <div className="min-w-0 flex-1">
                            <h2 className="text-lg sm:text-xl font-black text-slate-900 tracking-tight">Διαχείριση Παραγωγής</h2>
                            <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-500 mt-0.5">
                                <span className="bg-blue-50 text-blue-700 px-2 py-0.5 rounded-sm border border-blue-100 text-xs">#{formatOrderId(order.id)}</span>
                                <span className="flex items-start gap-1 min-w-0 text-slate-600 text-xs">
                                    <User size={13} className="mt-0.5 shrink-0" />
                                    <span className="wrap-break-word"><OrderCustomerName order={order} /></span>
                                </span>
                                {hasUnsavedPrices && (
                                    <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 py-0.5 pl-2 pr-0.5 text-[10px] font-black text-amber-800">
                                        <span className="h-1.5 w-1.5 rounded-full bg-amber-500 animate-pulse" />
                                        Μη αποθηκευμένες τιμές
                                        <button
                                            type="button"
                                            onClick={() => void savePriceChanges()}
                                            disabled={isWorking}
                                            className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2 py-0.5 text-white transition-colors hover:bg-amber-600 disabled:opacity-50"
                                        >
                                            <Save size={10} /> Αποθήκευση
                                        </button>
                                    </span>
                                )}
                            </div>
                            {extractRetailClientFromNotes(order.notes).cleanNotes && (
                                <div className="lg:hidden mt-1.5 flex items-start gap-1.5 rounded-lg border border-yellow-100 bg-yellow-50 px-2 py-1 text-[10px] font-bold leading-snug text-yellow-800">
                                    <AlertCircle size={12} className="shrink-0 mt-px" />
                                    <span className="wrap-break-word line-clamp-2" title={extractRetailClientFromNotes(order.notes).cleanNotes}>{extractRetailClientFromNotes(order.notes).cleanNotes}</span>
                                </div>
                            )}

                            {/* Pipeline Bar */}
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

                    <div className="flex items-start gap-1.5 shrink-0">
                        {extractRetailClientFromNotes(order.notes).cleanNotes && (
                            <div className="hidden lg:flex items-start gap-2 bg-yellow-50 text-yellow-800 px-3 py-1.5 rounded-xl border border-yellow-100 mr-2 max-w-[500px]" title={extractRetailClientFromNotes(order.notes).cleanNotes}>
                                <AlertCircle size={14} className="shrink-0 mt-0.5" />
                                <span className="text-[10px] font-bold wrap-break-word whitespace-normal leading-snug line-clamp-4">{extractRetailClientFromNotes(order.notes).cleanNotes}</span>
                            </div>
                        )}
                        <button
                            onClick={handleSyncPricesClick}
                            title="Συγχρονισμός τιμών με τον κατάλογο"
                            aria-label="Συγχρονισμός τιμών με τον κατάλογο"
                            className="p-2 rounded-xl border border-transparent text-slate-500 hover:border-amber-200 hover:bg-amber-50 hover:text-amber-700 transition-colors"
                        >
                            <RefreshCw size={20} />
                        </button>
                        {onBack && (
                            <button onClick={() => void requestClose(onBack)} aria-label="Πίσω" className="p-2 rounded-xl border border-transparent text-slate-500 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-800 transition-colors" title="Πίσω">
                                <ArrowLeft size={20} />
                            </button>
                        )}
                        <button onClick={() => void requestClose()} aria-label="Κλείσιμο" className="p-2 rounded-xl border border-transparent text-slate-400 hover:border-slate-200 hover:bg-slate-50 hover:text-slate-800 transition-colors" title="Κλείσιμο"><X size={20} /></button>
                    </div>
                </div>

                <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">

                    {/* ═══ LEFT PANEL ═══ */}
                    <div className="flex-1 flex flex-col min-h-0 bg-slate-50/50">

                        {/* Filters */}
                        <div className="px-3 py-2.5 border-b border-slate-100 bg-white flex items-center gap-2 overflow-x-auto scrollbar-hide shrink-0">
                            <div className="flex items-center gap-1.5 bg-slate-50 p-0.5 rounded-lg border border-slate-100 shrink-0">
                                <span className="text-[9px] font-black text-slate-400 uppercase px-1.5 hidden sm:inline"><Filter size={9} className="inline mr-0.5" />Φύλο</span>
                                {['All', Gender.Women, Gender.Men, Gender.Unisex].map(g => (
                                    <button
                                        key={g} onClick={() => setFilterGender(g as any)}
                                        className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition-all whitespace-nowrap ${filterGender === g ? 'bg-white shadow-xs text-slate-900 ring-1 ring-slate-200' : 'text-slate-500 hover:text-slate-700'}`}
                                    >
                                        {g === 'All' ? 'Όλα' : (g === Gender.Women ? 'Γ' : (g === Gender.Men ? 'Α' : 'U'))}
                                    </button>
                                ))}
                            </div>

                            {relevantCollections.length > 0 && (
                                <select
                                    value={filterCollection}
                                    onChange={(e) => setFilterCollection(e.target.value)}
                                    className="bg-white border border-slate-200 text-slate-700 text-[11px] font-bold py-1.5 pl-2.5 pr-7 rounded-lg outline-hidden focus:ring-2 focus:ring-blue-500/20 cursor-pointer shrink-0 max-w-[140px]"
                                >
                                    <option value="All">Συλλογές</option>
                                    {relevantCollections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                            )}

                            <div className="flex items-center gap-1.5 shrink-0 pl-2 border-l border-slate-200">
                                <ProductionSendStageFilters
                                    options={stageFilterOptions}
                                    value={filterStage}
                                    onChange={setFilterStage}
                                />

                                <div className="relative group shrink-0">
                                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-500 transition-colors" size={13} />
                                    <input
                                        type="text"
                                        placeholder="Αναζήτηση..."
                                        value={searchInput}
                                        onChange={(e) => setSearchInput(e.target.value)}
                                        className="pl-7 pr-2.5 py-1.5 bg-white border border-slate-200 rounded-lg text-[11px] font-bold outline-hidden focus:ring-2 focus:ring-blue-500/20 w-28 focus:w-44 transition-all text-slate-700 placeholder:text-slate-400"
                                    />
                                </div>
                            </div>
                        </div>

                        {isLoadingShipments && (
                            <div className="px-3 py-2 bg-blue-50 border-b border-blue-100 flex items-center gap-2 text-xs font-bold text-blue-700">
                                <Loader2 size={14} className="animate-spin" />
                                Φόρτωση ιστορικού αποστολών...
                            </div>
                        )}

                        {/* Virtualized Item List */}
                        <div ref={listParentRef} className="flex-1 overflow-y-auto custom-scrollbar min-h-0">
                            {(sendSelectionSummary.visiblePendingQty > 0 || visibleActiveBatches.length > 0) && (
                                <div className="sticky top-0 z-6 space-y-2 bg-linear-to-b from-slate-50 via-slate-50/95 to-slate-50/0 px-3 pt-3 pb-3">
                                    {sendSelectionSummary.visiblePendingQty > 0 && (
                                        <div className="rounded-xl border border-amber-200 bg-amber-50/95 p-2 shadow-xs backdrop-blur-xs">
                                            <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:justify-between">
                                                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                                                    <span className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-2 py-1 text-[11px] font-black text-white shadow-xs">
                                                        <Factory size={12} /> Εκκρεμή για Παραγωγή
                                                    </span>
                                                    <span className="rounded-lg border border-amber-200 bg-white/80 px-2 py-1 text-[11px] font-black text-amber-800" title="Ορατό υπόλοιπο που δεν έχει σταλεί ακόμη στην παραγωγή">
                                                        Υπόλοιπο <span className="tabular-nums">{formatNumber(sendSelectionSummary.visiblePendingQty)}</span>
                                                    </span>
                                                    <span className={`rounded-lg border px-2 py-1 text-[11px] font-black transition-colors ${sendSelectionSummary.totalSelectedQty > 0 ? 'border-emerald-300 bg-emerald-600 text-white' : 'border-slate-200 bg-white/80 text-slate-500'}`}>
                                                        Επιλεγμένα <span className="tabular-nums">{formatNumber(sendSelectionSummary.totalSelectedQty)}</span> τεμ. · <span className="tabular-nums">{formatNumber(sendSelectionSummary.selectedLineCount)}</span> γραμμ.
                                                    </span>
                                                    {sendSelectionSummary.hiddenSelectedQty > 0 && (
                                                        <span className="rounded-lg border border-orange-200 bg-orange-50 px-2 py-1 text-[11px] font-black text-orange-700">
                                                            +{formatNumber(sendSelectionSummary.hiddenSelectedQty)} κρυφά από φίλτρα
                                                        </span>
                                                    )}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xs divide-x divide-slate-200">
                                                        <button
                                                            onClick={handleSelectVisible}
                                                            disabled={isLoadingShipments || sendSelectionSummary.visiblePendingQty === 0}
                                                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-black text-blue-700 transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                            title="Επιλογή όλου του ορατού υπολοίπου"
                                                        >
                                                            <CheckSquare size={13} /> Επιλογή ορατών
                                                        </button>
                                                        <button
                                                            onClick={handleUnselectVisible}
                                                            disabled={sendSelectionSummary.visibleSelectedQty === 0}
                                                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-black text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                            title="Αποεπιλογή των ορατών γραμμών"
                                                        >
                                                            <Square size={13} /> Αποεπιλογή
                                                        </button>
                                                        <button
                                                            onClick={handleClearSelection}
                                                            disabled={totalToSend === 0}
                                                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-black text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                            title="Καθαρισμός όλων των επιλογών (και των κρυφών)"
                                                        >
                                                            <X size={13} /> Καθαρισμός
                                                        </button>
                                                    </div>
                                                    <button
                                                        onClick={handleSend}
                                                        disabled={isSending || isLoadingShipments || totalToSend === 0}
                                                        className="lg:hidden flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-600 px-3 py-1.5 text-[11px] font-black text-white shadow-xs transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                                                    >
                                                        {isSending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
                                                        Έναρξη επιλεγμένων
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    {visibleActiveBatches.length > 0 && (
                                        <div className="rounded-xl border border-slate-200 bg-white/95 p-2 shadow-xs backdrop-blur-xs">
                                            <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                                                <div className="flex flex-wrap items-center gap-1.5">
                                                    <div className="inline-flex overflow-hidden rounded-lg border border-slate-200 bg-white divide-x divide-slate-200">
                                                        <button
                                                            onClick={() => selectBatchIds(visibleActiveBatches.map(b => b.id))}
                                                            className="px-2.5 py-1 text-[11px] font-black text-blue-700 transition-colors hover:bg-blue-50"
                                                            title="Επιλογή όλων των ορατών παρτίδων"
                                                        >
                                                            Επιλ. όλων
                                                        </button>
                                                        <button
                                                            onClick={() => clearBatchSelection(Array.from(selectedBatchIds))}
                                                            disabled={totalSelectedCount === 0}
                                                            className="px-2.5 py-1 text-[11px] font-black text-slate-600 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                                                        >
                                                            Καθαρ.
                                                        </button>
                                                    </div>
                                                    <span className={`rounded-lg px-2 py-1 text-[11px] font-black transition-colors ${totalSelectedCount > 0 ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-500'}`}>
                                                        <span className="tabular-nums">{formatNumber(totalSelectedCount)}</span> {totalSelectedCount === 1 ? 'παρτίδα' : 'παρτίδες'}
                                                        {(searchTerm || filterStage !== PRODUCTION_SEND_STAGE_FILTER_ALL) && selectedVisibleActiveCount !== totalSelectedCount && (
                                                            <span className="ml-1 opacity-75">({formatNumber(selectedVisibleActiveCount)} ορατές)</span>
                                                        )}
                                                    </span>
                                                    <button
                                                        onClick={handleBulkRevert}
                                                        disabled={isAnySelectedMoving || totalSelectedCount === 0}
                                                        className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-black text-red-700 transition-colors hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                                                        title="Επαναφορά επιλεγμένων παρτίδων από παραγωγή"
                                                    >
                                                        <RotateCcw size={12} strokeWidth={2.5} />
                                                        Επαναφορά
                                                    </button>
                                                    <button
                                                        onClick={() => openBulkNoteModal(Array.from(selectedBatchIds))}
                                                        disabled={isAnySelectedMoving || totalSelectedCount === 0}
                                                        className="flex items-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-700 transition-colors hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-40"
                                                        title="Σημείωση σε όλες τις επιλεγμένες παρτίδες"
                                                    >
                                                        <StickyNote size={12} />
                                                        Σημείωση
                                                    </button>
                                                </div>
                                                <BulkStageActions
                                                    disabled={isAnySelectedMoving || totalSelectedCount === 0}
                                                    onMove={(stage, options) => handleBulkStageMove(stage, Array.from(selectedBatchIds), options)}
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}
                            {filteredRows.length > 0 ? (
                                <div className="px-3 pb-3" style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}>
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
                                                <div className="pb-3">
                                                    <BatchItemCard
                                                        row={displayRow}
                                                        product={product}
                                                        currentSend={currentSend}
                                                        discountFactor={discountFactor}
                                                        isWorking={isWorking}
                                                        movingBatchIds={movingBatchIds}
                                                        selectedBatchIds={selectedBatchIds}
                                                        expandedBatches={expandedBatches}
                                                        getBatchTiming={getBatchTiming}
                                                        rows={rows}
                                                        onUpdateToSend={updateToSend}
                                                        onToggleBatchSelect={toggleBatchSelection}
                                                        onToggleBatchExpand={toggleBatchExpand}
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
                                <div className="text-center py-10 text-slate-400 text-sm">
                                    {filterStage !== PRODUCTION_SEND_STAGE_FILTER_ALL ? (
                                        <div className="flex flex-col items-center gap-2">
                                            <p className="italic">Δεν βρέθηκαν είδη σε αυτό το στάδιο.</p>
                                            <button
                                                type="button"
                                                onClick={() => setFilterStage(PRODUCTION_SEND_STAGE_FILTER_ALL)}
                                                className="text-[11px] font-black text-blue-600 hover:text-blue-800 hover:underline"
                                            >
                                                Εμφάνιση όλων
                                            </button>
                                        </div>
                                    ) : (
                                        <p className="italic">Δεν βρέθηκαν είδη.</p>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* ═══ RIGHT PANEL ═══ */}
                    <div className="w-full lg:w-[420px] bg-white flex flex-col shrink-0 border-t lg:border-t-0 lg:border-l border-slate-100 shadow-[0_-10px_40px_rgba(0,0,0,0.05)] z-20">

                        {/* Send Summary */}
                        <div className="m-3 mb-0 p-4 bg-emerald-50/80 text-slate-900 flex flex-col gap-3 shrink-0 rounded-[1.75rem] border border-emerald-100 shadow-xs">
                            <h3 className="font-bold uppercase text-[10px] tracking-widest text-emerald-700 flex items-center gap-2">
                                <Wallet size={13} /> Τρέχουσα Αποστολή
                            </h3>
                            <div className="flex justify-between items-end">
                                <div>
                                    <div className="text-3xl font-black tracking-tight text-slate-950">{formatNumber(totalToSend)} <span className="text-base font-medium text-slate-500">τεμ</span></div>
                                    <div className="text-[10px] text-slate-500 font-bold mt-0.5">Επιλεγμένα Είδη</div>
                                </div>
                                <div className="text-right">
                                    <div className="text-xl font-black text-emerald-700">{formatCurrency(currentSendValue)}</div>
                                    <div className="text-[9px] text-slate-500 font-bold uppercase">Καθαρή Αξία</div>
                                </div>
                            </div>
                            <button
                                onClick={handleSend}
                                disabled={isSending || isLoadingShipments || totalToSend === 0}
                                className="w-full py-3.5 bg-emerald-600 text-white rounded-2xl font-black text-base shadow-xs hover:bg-emerald-700 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2.5 active:scale-95"
                            >
                                {isSending ? <Loader2 className="animate-spin" size={18} /> : <Factory size={18} />}
                                {isSending ? 'Αποστολή...' : 'Εκκίνηση Παραγωγής'}
                            </button>
                            {totalToSend === 0 && sendSelectionSummary.totalPendingQty > 0 && !isSending && (
                                <p className="-mt-1 text-center text-[10px] font-bold text-emerald-700/80">
                                    Ορίστε ποσότητες στα είδη ή πατήστε «Επιλογή ορατών».
                                </p>
                            )}
                            <div className="grid grid-cols-2 gap-2 text-[10px] font-black">
                                <div className="rounded-2xl border border-emerald-100 bg-white px-2.5 py-2 shadow-xs">
                                    <div className="text-slate-500 uppercase tracking-widest">Γραμμές</div>
                                    <div className="text-slate-950 text-sm">{formatNumber(sendSelectionSummary.selectedLineCount)}</div>
                                </div>
                                <div className="rounded-2xl border border-emerald-100 bg-white px-2.5 py-2 shadow-xs">
                                    <div className="text-slate-500 uppercase tracking-widest">Υπόλοιπο</div>
                                    <div className="text-slate-950 text-sm">{formatNumber(sendSelectionSummary.totalPendingQty)}</div>
                                </div>
                            </div>
                            {sendSelectionSummary.hiddenSelectedQty > 0 && (
                                <div className="flex items-start gap-2 rounded-2xl border border-orange-200 bg-orange-50 px-2.5 py-2 text-[10px] font-bold text-orange-700 leading-snug">
                                    <AlertCircle size={13} className="shrink-0 mt-0.5" />
                                    <span>{formatNumber(sendSelectionSummary.hiddenSelectedQty)} επιλεγμένα τεμ. είναι κρυφά από τα τρέχοντα φίλτρα.</span>
                                </div>
                            )}
                        </div>

                        {/* History/Shipments */}
                        <div className="flex-1 overflow-y-auto p-3 bg-slate-50 border-t border-transparent space-y-4">

                            {canShipReady && (
                                <button
                                    onClick={() => {
                                        const mode = isFullyReadyToShip ? 'full' : 'partial';
                                        if (onShipmentRequest) {
                                            void requestClose(() => onShipmentRequest(mode));
                                        } else if (onPartialShipment) {
                                            void requestClose(onPartialShipment);
                                        }
                                    }}
                                    disabled={isShipmentReadinessLoading}
                                    className={`w-full text-left p-3 rounded-xl flex items-center gap-3 font-bold border-2 transition-colors shadow-xs ${
                                        isFullyReadyToShip
                                            ? 'bg-emerald-50 border-emerald-300 text-emerald-800 hover:bg-emerald-100'
                                            : 'bg-amber-50 border-amber-300 text-amber-800 hover:bg-amber-100'
                                    } disabled:cursor-wait disabled:opacity-60`}
                                >
                                    {isShipmentReadinessLoading
                                        ? <Loader2 size={16} className="shrink-0 animate-spin" />
                                        : <Truck size={16} className="shrink-0" />}
                                    <div className="flex-1 min-w-0">
                                        <div className="text-xs font-black">
                                            {isShipmentReadinessLoading
                                                ? 'Έλεγχος ετοιμότητας…'
                                                : isFullyReadyToShip
                                                    ? 'Αποστολή Παραγγελίας'
                                                    : 'Μερική Αποστολή'}
                                        </div>
                                        <div className={`text-[10px] font-medium ${isFullyReadyToShip ? 'text-emerald-600' : 'text-amber-600'}`}>
                                            {isShipmentReadinessLoading
                                                ? 'Έλεγχος παλαιότερων αποστολών και έτοιμων παρτίδων'
                                                : isFullyReadyToShip
                                                ? `Όλα τα ${formatNumber(readyCount)} τεμ. έτοιμα · ολοκλήρωση παραγγελίας`
                                                : `${formatNumber(readyCount)} τεμ. έτοιμα`}
                                        </div>
                                    </div>
                                    <Send size={12} className={`shrink-0 ${isFullyReadyToShip ? 'text-emerald-500' : 'text-amber-500'}`} />
                                </button>
                            )}

                            {/* Customer Shipments */}
                            <div>
                                <h3 className="font-bold text-slate-500 uppercase text-[10px] tracking-widest flex items-center gap-2 mb-2">
                                    <Truck size={13} /> Αποστολές Πελάτη
                                </h3>
                                {isLoadingShipments ? (
                                    <div className="flex items-center justify-center py-4 text-slate-400 text-xs">
                                        <Loader2 size={14} className="animate-spin mr-2" /> Φόρτωση...
                                    </div>
                                ) : memoizedShipmentFinancials.length > 0 ? (
                                    <div className="space-y-2">
                                        {memoizedShipmentFinancials.map(({ shipment, shipItems, totalQty, net, vat, total }) => {
                                            const prettyDate = new Date(shipment.shipped_at).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
                                            const isLatestShipment = latestShipmentNumber === shipment.shipment_number;
                                            return (
                                                <div key={shipment.id} className="bg-white p-2.5 rounded-xl border border-emerald-200 shadow-xs">
                                                    <div className="flex items-center justify-between mb-1">
                                                        <div className="flex items-center gap-1.5">
                                                            <span className="text-[9px] font-black bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded-full uppercase tracking-wide">#{formatNumber(shipment.shipment_number)}</span>
                                                            <span className="text-[11px] font-bold text-slate-700">{prettyDate}</span>
                                                        </div>
                                                        <span className="text-[10px] font-bold text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-sm">{formatNumber(totalQty)} τεμ.</span>
                                                    </div>
                                                    {shipment.shipped_by && (
                                                        <div className="text-[9px] text-slate-400 mb-1.5 flex items-center gap-1"><User size={9} /> {shipment.shipped_by}</div>
                                                    )}
                                                    <div className="space-y-0.5 text-[11px]">
                                                        <div className="flex justify-between text-slate-500"><span>Καθαρή:</span><span className="font-mono font-bold">{formatCurrency(net)}</span></div>
                                                        <div className="flex justify-between text-slate-500"><span>ΦΠΑ ({formatDecimal((vatRate * 100), 0)}%):</span><span className="font-mono font-bold">{formatCurrency(vat)}</span></div>
                                                        <div className="flex justify-between font-black text-slate-800 border-t border-slate-100 pt-0.5 mt-0.5"><span>Σύνολο:</span><span>{formatCurrency(total)}</span></div>
                                                    </div>
                                                    {onPrintShipment && (
                                                        <button
                                                            onClick={() => onPrintShipment({ order, shipment, shipmentItems: shipItems })}
                                                            className="w-full py-1.5 bg-slate-50 hover:bg-blue-50 text-blue-600 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors mt-1.5"
                                                        >
                                                            <FileText size={11} /> Δελτίο Αποστολής
                                                        </button>
                                                    )}
                                                    {isLatestShipment ? (
                                                        <button
                                                            onClick={() => openShipmentUndo(shipment, shipItems)}
                                                            disabled={isUndoingShipment}
                                                            className="w-full py-1.5 bg-red-50 hover:bg-red-100 text-red-700 border border-red-100 rounded-lg text-[10px] font-black flex items-center justify-center gap-1.5 transition-colors mt-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                                                        >
                                                            {isUndoingShipment ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
                                                            Αναίρεση Αποστολής #{formatNumber(shipment.shipment_number)}
                                                        </button>
                                                    ) : (
                                                        <div className="mt-1.5 rounded-lg bg-slate-50 border border-slate-100 px-2 py-1.5 text-[9px] font-bold text-slate-400 flex items-start gap-1.5">
                                                            <RotateCcw size={10} className="shrink-0 mt-0.5" />
                                                            Πρώτα πρέπει να αναιρεθούν οι νεότερες αποστολές.
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="text-center py-3 text-slate-400 italic text-[10px]">Δεν υπάρχουν αποστολές.</div>
                                )}
                            </div>

                            {/* Production Waves */}
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <h3 className="font-bold text-slate-500 uppercase text-[10px] tracking-widest flex items-center gap-2">
                                        <History size={13} /> Εκκινήσεις Παραγωγής
                                    </h3>
                                    {shipmentHistory.length > 1 && (
                                        <button onClick={handleMergeAllParts} disabled={isWorking || anyOrderBatchMoving}
                                            className="flex items-center gap-1 px-2 py-0.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 rounded-lg text-[10px] font-bold transition-colors disabled:opacity-50">
                                            {anyOrderBatchMoving ? <Loader2 size={10} className="animate-spin" /> : <Merge size={10} />}
                                            Συγχ. Τμημάτων
                                        </button>
                                    )}
                                </div>
                                {memoizedProductionWaves.length > 0 ? memoizedProductionWaves.map(({ dateKey, batches, totalItems, net, vat, total }) => {
                                    const prettyDate = new Date(dateKey).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
                                    return (
                                        <div key={dateKey} className="bg-white p-3 rounded-xl border border-slate-200 shadow-xs hover:border-blue-300 transition-colors mb-2">
                                            <div className="flex justify-between items-start mb-1.5">
                                                <div className="text-[11px] font-black text-slate-800 uppercase tracking-wide">{prettyDate}</div>
                                                <div className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded-sm">{formatNumber(totalItems)} τεμ.</div>
                                            </div>
                                            <div className="space-y-0.5 mb-2 text-[11px]">
                                                <div className="flex justify-between text-slate-500"><span>Καθαρή:</span><span className="font-mono font-bold">{formatCurrency(net)}</span></div>
                                                <div className="flex justify-between text-slate-500"><span>ΦΠΑ ({formatDecimal((vatRate * 100), 0)}%):</span><span className="font-mono font-bold">{formatCurrency(vat)}</span></div>
                                                <div className="flex justify-between text-xs font-black text-slate-800 border-t border-slate-100 pt-0.5 mt-0.5"><span>Σύνολο:</span><span>{formatCurrency(total)}</span></div>
                                            </div>
                                            {onPrintAggregated && (
                                                <button
                                                    onClick={() => onPrintAggregated(batches, { orderId: order.id, customerName: getOrderCustomerName(order) })}
                                                    className="w-full py-1.5 bg-slate-50 hover:bg-blue-50 text-blue-600 rounded-lg text-[10px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                                                >
                                                    <FileText size={12} /> Εκτύπωση Δελτίου
                                                </button>
                                            )}
                                        </div>
                                    );
                                }) : (
                                    <div className="text-center py-3 text-slate-400 italic text-[10px]">Δεν υπάρχουν εκκινήσεις.</div>
                                )}
                            </div>
                        </div>

                        {/* Totals Footer */}
                        <div className="p-3 bg-white border-t border-slate-200">
                            <div className="flex items-baseline justify-between mb-2">
                                <h3 className="font-bold text-slate-500 uppercase text-[10px] tracking-widest">Πρόοδος Παραγγελίας</h3>
                                <span className="text-[11px] font-black text-slate-900 tabular-nums">{formatNumber(orderProgress.ordered)} <span className="font-bold text-slate-400">τεμ.</span></span>
                            </div>
                            <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-slate-100 ring-1 ring-slate-200/70">
                                {([
                                    ['shipped', orderProgress.shipped, 'bg-slate-700'],
                                    ['ready', orderProgress.ready, 'bg-emerald-500'],
                                    ['inProgress', orderProgress.inProgress, 'bg-blue-500'],
                                    ['remaining', orderProgress.remaining, 'bg-amber-400'],
                                ] as const).map(([key, qty, cls]) => qty > 0 && (
                                    <div key={key} className={`${cls} h-full border-r border-white/60 last:border-r-0 transition-[width] duration-300`} style={{ width: `${orderProgress.pct(qty)}%` }} />
                                ))}
                            </div>
                            <div className="mt-2.5 grid grid-cols-4 gap-1.5 text-center">
                                {([
                                    ['Απεστάλη', orderProgress.shipped, 'bg-slate-700', 'text-slate-800'],
                                    ['Έτοιμα', orderProgress.ready, 'bg-emerald-500', 'text-emerald-700'],
                                    ['Σε παραγωγή', orderProgress.inProgress, 'bg-blue-500', 'text-blue-700'],
                                    ['Υπόλοιπο', orderProgress.remaining, 'bg-amber-400', 'text-amber-700'],
                                ] as const).map(([label, qty, dot, text]) => (
                                    <div key={label} className="rounded-lg bg-slate-50 px-1 py-1.5">
                                        <div className={`text-sm font-black tabular-nums leading-none ${qty > 0 ? text : 'text-slate-400'}`}>{formatNumber(qty)}</div>
                                        <div className="mt-1 flex items-center justify-center gap-1 text-[9px] font-bold text-slate-500 leading-none">
                                            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dot}`} />
                                            <span>{label}</span>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* ═══ SUB MODALS ═══ */}

            {/* Split */}
            {splitTarget && (
                <div className="fixed inset-0 z-250 bg-black/60 flex items-center justify-center p-4 animate-in fade-in">
                    <div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl animate-in zoom-in-95 space-y-4">
                        <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                            <div className="min-w-0">
                                <h3 className="font-black text-base text-slate-800 flex items-center gap-2"><Scissors size={18} className="text-blue-500" /> Διαχωρισμός</h3>
                                <ProductionSkuButton onOpen={handleOpenProduct} sku={splitTarget.batch.sku} suffix={splitTarget.batch.variant_suffix || ''} gender={products.find(p => p.sku === splitTarget.batch.sku)?.gender || Gender.Unisex} className="font-black text-xs" masterClassName="text-slate-600" />
                            </div>
                            <button onClick={() => setSplitTarget(null)} aria-label="Κλείσιμο" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"><X size={18} /></button>
                        </div>
                        <div className="text-center">
                            <div className="text-xs font-bold text-slate-400 uppercase mb-1">Μετακίνηση Ποσότητας</div>
                            <div className="flex items-center justify-center gap-4">
                                <button onClick={() => setSplitQty(Math.max(1, splitQty - 1))} disabled={splitQty <= 1} aria-label="Μείωση" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors disabled:opacity-40"><Minus size={16} /></button>
                                <span className="text-3xl font-black text-slate-900 w-16 text-center tabular-nums">{formatNumber(splitQty)}</span>
                                <button onClick={() => setSplitQty(Math.min(splitTarget.maxQty, splitQty + 1))} disabled={splitQty >= splitTarget.maxQty} aria-label="Αύξηση" className="w-9 h-9 rounded-full bg-slate-100 flex items-center justify-center text-slate-600 hover:bg-slate-200 transition-colors disabled:opacity-40"><Plus size={16} /></button>
                            </div>
                            <div className="mt-2 flex items-center justify-center gap-1.5">
                                <span className="text-[10px] text-slate-400 font-bold">από {formatNumber(splitTarget.maxQty)}</span>
                                <button
                                    type="button"
                                    onClick={() => setSplitQty(splitTarget.maxQty)}
                                    className={`rounded-full border px-2 py-0.5 text-[10px] font-black transition-colors ${splitQty === splitTarget.maxQty ? 'border-blue-600 bg-blue-600 text-white' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'}`}
                                >
                                    Όλα
                                </button>
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-2 text-[10px] font-bold">
                                <div className="rounded-xl border border-slate-200 bg-slate-50 px-2 py-1.5">
                                    <div className="text-slate-400 uppercase tracking-wider">Μένουν στο τρέχον</div>
                                    <div className="text-sm font-black text-slate-800 tabular-nums">{formatNumber(splitTarget.maxQty - splitQty)}</div>
                                </div>
                                <div className="rounded-xl border border-blue-200 bg-blue-50 px-2 py-1.5">
                                    <div className="text-blue-500 uppercase tracking-wider">Μετακινούνται</div>
                                    <div className="text-sm font-black text-blue-700 tabular-nums">{formatNumber(splitQty)}</div>
                                </div>
                            </div>
                        </div>
                        <div>
                            <label className="text-xs font-bold text-slate-400 uppercase ml-1 mb-1 block">Σε Στάδιο</label>
                            <select value={splitStage} onChange={(e) => setSplitStage(e.target.value as ProductionStage)}
                                className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl font-bold text-slate-800 outline-hidden text-sm">
                                {STAGES.map(s => {
                                    const dis = (s.id === ProductionStage.Setting && !splitTarget?.batch.requires_setting) || (s.id === ProductionStage.Assembly && !splitTarget?.batch.requires_assembly);
                                    return <option key={s.id} value={s.id} disabled={dis}>{s.label}{dis ? ' (παραλείπεται)' : ''}</option>;
                                })}
                            </select>
                        </div>
                        <button onClick={handleSplit} disabled={isSplitMoving} className="w-full py-2.5 bg-blue-600 text-white rounded-xl font-bold shadow-lg active:scale-95 transition-all hover:bg-blue-700 flex items-center justify-center gap-2 text-sm disabled:opacity-60 disabled:cursor-wait">
                            {isSplitMoving ? <Loader2 size={16} className="animate-spin" /> : <Split size={16} />}
                            {splitQty >= splitTarget.maxQty ? 'Μετακίνηση όλης της παρτίδας' : 'Εκτέλεση'}
                        </button>
                    </div>
                </div>
            )}

            {/* Note */}
            {editingNoteBatch && (
                <div className="fixed inset-0 z-270 bg-black/60 flex items-center justify-center p-4 animate-in fade-in">
                    <div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl animate-in zoom-in-95 space-y-4">
                        <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                            <h3 className="font-black text-base text-slate-800 flex items-center gap-2"><StickyNote className="text-amber-500" /> Σημείωση</h3>
                            <button onClick={() => setEditingNoteBatch(null)} aria-label="Κλείσιμο" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors disabled:opacity-40"><X size={18} /></button>
                        </div>
                        <div className="text-xs font-bold text-slate-500">
                            <ProductionSkuButton onOpen={handleOpenProduct} sku={editingNoteBatch.sku} suffix={editingNoteBatch.variant_suffix || ''} gender={products.find(p => p.sku === editingNoteBatch.sku)?.gender || Gender.Unisex} className="font-black text-xs" masterClassName="text-slate-700" />
                            <span className="ml-1.5 text-slate-400">· {formatNumber(editingNoteBatch.quantity)} τεμ.</span>
                        </div>
                        <textarea value={noteText} onChange={(e) => setNoteText(e.target.value)} onKeyDown={submitOnCtrlEnter(() => { if (!isWorking) void handleSaveNote(); })}
                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 outline-hidden focus:bg-white focus:border-amber-300 focus:ring-4 focus:ring-amber-500/10 transition-all h-28 resize-none text-sm" placeholder="Σημείωση..." autoFocus />
                        <button onClick={handleSaveNote} disabled={isWorking} className="w-full py-2.5 bg-slate-900 text-white rounded-xl font-bold shadow-lg active:scale-95 transition-all hover:bg-slate-800 flex items-center justify-center gap-2 text-sm disabled:opacity-60">
                            {isWorking ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Αποθήκευση
                            <kbd className="ml-1 hidden sm:inline rounded-sm bg-white/15 px-1.5 py-0.5 text-[9px] font-bold text-white/70">Ctrl+Enter</kbd>
                        </button>
                    </div>
                </div>
            )}

            {/* Bulk Note */}
            {bulkNoteOpen && (
                <div className="fixed inset-0 z-275 bg-black/60 flex items-center justify-center p-4 animate-in fade-in">
                    <div className="bg-white w-full max-w-sm rounded-2xl p-5 shadow-2xl animate-in zoom-in-95 space-y-4">
                        <div className="flex justify-between items-center pb-2 border-b border-slate-100">
                            <h3 className="font-black text-base text-slate-800 flex items-center gap-2"><StickyNote className="text-amber-500" /> Μαζική Σημείωση</h3>
                            <button onClick={() => { if (!isSavingBulkNote) setBulkNoteOpen(false); }} disabled={isSavingBulkNote} aria-label="Κλείσιμο" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors disabled:opacity-40"><X size={18} /></button>
                        </div>
                        <p className="text-xs font-bold text-slate-500">Εφαρμογή σε {formatNumber(bulkNoteBatchIds.length)} {bulkNoteBatchIds.length === 1 ? 'παρτίδα' : 'παρτίδες'}.</p>
                        <textarea
                            value={bulkNoteText}
                            onChange={(e) => setBulkNoteText(e.target.value)}
                            onKeyDown={submitOnCtrlEnter(() => { if (!isSavingBulkNote) void handleSaveBulkNote(); })}
                            className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl font-medium text-slate-800 outline-hidden focus:bg-white focus:border-amber-300 focus:ring-4 focus:ring-amber-500/10 transition-all h-28 resize-none text-sm"
                            placeholder="Σημείωση..."
                            autoFocus
                        />
                        <button
                            onClick={handleSaveBulkNote}
                            disabled={isSavingBulkNote}
                            className="w-full py-2.5 bg-slate-900 text-white rounded-xl font-bold shadow-lg active:scale-95 transition-transform flex items-center justify-center gap-2 text-sm disabled:opacity-50"
                        >
                            {isSavingBulkNote ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />} Αποθήκευση
                            <kbd className="ml-1 hidden sm:inline rounded-sm bg-white/15 px-1.5 py-0.5 text-[9px] font-bold text-white/70">Ctrl+Enter</kbd>
                        </button>
                    </div>
                </div>
            )}

            {/* Hold */}
            {holdingBatch && (
                <div className="fixed inset-0 z-260 bg-black/60 flex items-center justify-center p-4 animate-in fade-in">
                    <div className="bg-white w-full max-w-md rounded-2xl p-5 shadow-2xl animate-in zoom-in-95 space-y-4 border border-amber-200">
                        <div className="flex justify-between items-center pb-2 border-b border-amber-100">
                            <h3 className="font-black text-base text-amber-800 flex items-center gap-2"><PauseCircle className="text-amber-500" /> Θέση σε Αναμονή</h3>
                            <button onClick={() => { setHoldingBatch(null); setHoldReason(''); }} aria-label="Κλείσιμο" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors disabled:opacity-40"><X size={18} /></button>
                        </div>
                        <div className="text-xs font-bold text-slate-600 mb-2">Γιατί σταματάει η παραγωγή του {holdingBatch.sku}{holdingBatch.variant_suffix || ''};</div>
                        <textarea value={holdReason} onChange={(e) => setHoldReason(e.target.value)} onKeyDown={submitOnCtrlEnter(() => { if (!movingBatchIds.has(holdingBatch.id)) void confirmHold(); })}
                            className="w-full p-3 bg-white border-2 border-amber-100 rounded-xl outline-hidden focus:border-amber-400 focus:ring-4 focus:ring-amber-500/10 h-28 resize-none text-sm font-bold text-slate-800"
                            placeholder="π.χ. Έλλειψη εξαρτήματος..." autoFocus />
                        {(() => {
                            const holdingMoving = holdingBatch ? movingBatchIds.has(holdingBatch.id) : false;
                            return (
                                <button onClick={confirmHold} disabled={holdingMoving || !holdReason.trim()}
                                    className="w-full py-2.5 bg-amber-500 text-white rounded-xl font-bold shadow-lg active:scale-95 transition-transform flex items-center justify-center gap-2 disabled:opacity-50 text-sm">
                                    {holdingMoving ? <Loader2 size={16} className="animate-spin" /> : <PauseCircle size={16} />} Σε Αναμονή
                                </button>
                            );
                        })()}
                    </div>
                </div>
            )}

            {/* Stage Popup */}
            {activeStagePopup && (() => {
                const isPolishingPopup = activeStagePopup === ProductionStage.Polishing;
                const headerBg = isPolishingPopup
                    ? (polishingPopupTab === 'pending' ? 'bg-teal-500' : 'bg-blue-500')
                    : (VIBRANT_STAGES[activeStagePopup as string] || 'bg-slate-600');
                const subLabel = isPolishingPopup
                    ? (polishingPopupTab === 'pending' ? 'Αναμονή Αποστολής' : 'Στον Τεχνίτη')
                    : null;
                const popupTotalQty = popupBatches.reduce((a, b) => a + b.quantity, 0);
                const visiblePopupTotalQty = visiblePopupBatches.reduce((a, b) => a + b.quantity, 0);
                const isPopupSearchActive = stagePopupSearchTerm.trim().length > 0;
                return (
                <div className="fixed inset-0 z-260 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in" onClick={() => setActiveStagePopup(null)}>
                    <div className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl animate-in zoom-in-95 overflow-hidden flex flex-col max-h-[85vh]" onClick={e => e.stopPropagation()}>
                        {/* Stage popup header */}
                        <div className={`p-4 sm:p-5 flex justify-between items-center ${headerBg} text-white transition-colors`}>
                            <div className="flex items-center gap-3">
                                <div className="p-2 bg-white/20 rounded-xl"><Factory size={22} className="text-white" /></div>
                                <div>
                                    <h3 className="font-black text-xl uppercase tracking-tight">
                                        {STAGES.find(s => s.id === activeStagePopup)?.label}
                                        {subLabel && <span className="ml-2 text-white/80 text-sm font-bold tracking-normal normal-case">• {subLabel}</span>}
                                    </h3>
                                    <p className="text-white/80 text-xs font-bold uppercase tracking-widest">
                                        {isPopupSearchActive
                                            ? `${formatNumber(visiblePopupBatches.length)}/${formatCount(popupBatches.length, 'παρτίδα', 'παρτίδες')} · ${formatNumber(visiblePopupTotalQty)}/${formatCount(popupTotalQty, 'τεμάχιο', 'τεμάχια')}`
                                            : `${formatCount(popupTotalQty, 'τεμάχιο', 'τεμάχια')}`}
                                    </p>
                                </div>
                            </div>
                            <div className="flex items-center gap-2">
                                {onPrintStageBatches && visiblePopupBatches.length > 0 && (
                                    <button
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
                                        className="flex items-center gap-2 bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-all border border-white/30 active:scale-95"
                                    >
                                        <Printer size={15} /><span className="hidden sm:inline">Εκτύπωση</span>
                                    </button>
                                )}
                                <button onClick={() => setActiveStagePopup(null)} aria-label="Κλείσιμο" title="Κλείσιμο (Esc)" className="p-2 rounded-full hover:bg-white/20 transition-colors text-white"><X size={24} /></button>
                            </div>
                        </div>

                        {/* Polishing sub-stage tabs */}
                        {isPolishingPopup && (
                            <div className="bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-1">
                                <button
                                    onClick={() => setPolishingPopupTab('pending')}
                                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black transition-all ${
                                        polishingPopupTab === 'pending'
                                            ? 'bg-teal-600 text-white shadow-xs'
                                            : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                                    }`}
                                >
                                    <Package size={13} />
                                    Αναμονή Αποστολής
                                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${polishingPopupTab === 'pending' ? 'bg-white/25 text-white' : 'bg-teal-100 text-teal-700'}`}>
                                        {formatNumber(polishingSplit.pendingCount)}
                                    </span>
                                    {polishingSplit.pendingOnHold > 0 && (
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black flex items-center gap-0.5 ${polishingPopupTab === 'pending' ? 'bg-amber-300/40 text-amber-100' : 'bg-amber-100 text-amber-700'}`}>
                                            <PauseCircle size={9} className="fill-current shrink-0" />{formatNumber(polishingSplit.pendingOnHold)}
                                        </span>
                                    )}
                                </button>
                                <button
                                    onClick={() => setPolishingPopupTab('dispatched')}
                                    className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-black transition-all ${
                                        polishingPopupTab === 'dispatched'
                                            ? 'bg-blue-600 text-white shadow-xs'
                                            : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                                    }`}
                                >
                                    <Factory size={13} />
                                    Στον Τεχνίτη
                                    <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black ${polishingPopupTab === 'dispatched' ? 'bg-white/25 text-white' : 'bg-blue-100 text-blue-700'}`}>
                                        {formatNumber(polishingSplit.dispatchedCount)}
                                    </span>
                                    {polishingSplit.dispatchedOnHold > 0 && (
                                        <span className={`px-1.5 py-0.5 rounded-full text-[10px] font-black flex items-center gap-0.5 ${polishingPopupTab === 'dispatched' ? 'bg-amber-300/40 text-amber-100' : 'bg-amber-100 text-amber-700'}`}>
                                            <PauseCircle size={9} className="fill-current shrink-0" />{formatNumber(polishingSplit.dispatchedOnHold)}
                                        </span>
                                    )}
                                </button>
                            </div>
                        )}

                        <div className="bg-white border-b border-slate-200 px-4 py-3">
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                                <div className="relative flex-1 group">
                                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-blue-500 transition-colors" size={16} />
                                    <input
                                        type="text"
                                        value={stagePopupSearchInput}
                                        onChange={(e) => setStagePopupSearchInput(e.target.value)}
                                        placeholder="Αναζήτηση σε SKU, πελάτη, παραγγελία, σημειώσεις..."
                                        className="w-full pl-9 pr-9 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm font-bold text-slate-700 outline-hidden focus:bg-white focus:border-blue-300 focus:ring-4 focus:ring-blue-500/10 placeholder:text-slate-400 transition-all"
                                    />
                                    {stagePopupSearchInput && (
                                        <button
                                            type="button"
                                            onClick={() => { setStagePopupSearchInput(''); setStagePopupSearchTerm(''); }}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                                            title="Καθαρισμός αναζήτησης"
                                        >
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <span className="text-[11px] font-black text-slate-500 bg-slate-50 border border-slate-200 rounded-full px-3 py-1.5">
                                        {formatNumber(visiblePopupBatches.length)}/{formatCount(popupBatches.length, 'παρτίδα', 'παρτίδες')}
                                    </span>
                                    {isPopupSearchActive && (
                                        <span className="text-[11px] font-black text-blue-700 bg-blue-50 border border-blue-100 rounded-full px-3 py-1.5">
                                            {formatNumber(visiblePopupTotalQty)} τεμ.
                                        </span>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Stage popup body */}
                        <div ref={popupListParentRef} className="flex-1 overflow-y-auto custom-scrollbar bg-slate-50/50">
                            {popupBatches.length > 0 ? (
                                visiblePopupBatches.length > 0 ? (
                                <>
                                    {/* Sticky bulk bar */}
                                    <div className="sticky top-0 z-5 mx-4 mt-4 mb-2 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl p-2.5 shadow-xs">
                                        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <button onClick={() => selectBatchIds(visiblePopupBatches.map(b => b.id))}
                                                    className="px-2.5 py-1 rounded-md text-[11px] font-black bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors">
                                                    Επιλ. όλων
                                                </button>
                                                <button onClick={() => clearBatchSelection(Array.from(selectedBatchIds))}
                                                    className="px-2.5 py-1 rounded-md text-[11px] font-black bg-white text-slate-600 border border-slate-200 hover:bg-slate-50 transition-colors">
                                                    Καθαρ.
                                                </button>
                                                <span className="text-[11px] font-black text-slate-500">Επιλ: <span className="text-slate-900">{formatNumber(selectedVisiblePopupCount)}</span></span>
                                                <button
                                                    onClick={() => openBulkNoteModal(visiblePopupBatches.filter(b => selectedBatchIds.has(b.id)).map(b => b.id))}
                                                    disabled={isAnyPopupSelectedMoving || selectedVisiblePopupCount === 0}
                                                    className="flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-black bg-amber-50 text-amber-700 border border-amber-200 hover:bg-amber-100 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                                    title="Σημείωση στις επιλεγμένες παρτίδες του σταδίου"
                                                >
                                                    <StickyNote size={12} />
                                                    Σημείωση ({formatNumber(selectedVisiblePopupCount)})
                                                </button>
                                            </div>
                                            <BulkStageActions
                                                disabled={isAnyPopupSelectedMoving || selectedVisiblePopupCount === 0}
                                                onMove={(stage, options) => handleBulkStageMove(stage, visiblePopupBatches.filter(b => selectedBatchIds.has(b.id)).map(b => b.id), options)}
                                            />
                                        </div>
                                    </div>

                                    {/* Virtualized popup batch list */}
                                    <div className="px-4 pb-4" style={{ height: `${popupVirtualizer.getTotalSize()}px`, position: 'relative' }}>
                                        {popupVirtualizer.getVirtualItems().map(virtualRow => {
                                            const batch = visiblePopupBatches[virtualRow.index];
                                            const product = products.find(p => p.sku === batch.sku);
                                            const isSelected = selectedBatchIds.has(batch.id);
                                            const timeInfo = getBatchTiming(batch);
                                            const isRowMoving = movingBatchIds.has(batch.id);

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
                                                    <div className="pb-2.5">
                                                        <div className={`bg-white rounded-xl border shadow-xs overflow-hidden relative transition-all ${isRowMoving ? 'border-emerald-300 ring-2 ring-emerald-400/60 ring-offset-1 shadow-lg animate-pulse' : 'border-slate-200'}`}>
                                                            {isRowMoving && (
                                                                <div className="absolute inset-0 z-20 rounded-xl bg-white/55 backdrop-blur-[1.5px] flex items-start justify-center pt-2 pointer-events-auto cursor-wait">
                                                                    <div className="flex items-center gap-1.5 bg-emerald-600 text-white text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-full shadow-lg ring-2 ring-white">
                                                                        <Loader2 size={11} className="animate-spin" />
                                                                        <span>Μετακινείται…</span>
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {/* Card Header */}
                                                            <div className="p-2.5 flex gap-2.5 border-b border-slate-50">
                                                                <button type="button" onClick={() => toggleBatchSelection(batch.id)}
                                                                    className={`w-8 h-8 mt-1.5 rounded-lg border flex items-center justify-center transition-colors shrink-0 ${isSelected ? 'bg-blue-600 border-blue-600 text-white' : 'bg-white border-slate-200 text-slate-400 hover:border-blue-300 hover:text-blue-600'}`}>
                                                                    {isSelected ? <CheckSquare size={14} /> : <Square size={14} />}
                                                                </button>
                                                                <button type="button"
                                                                    className="w-12 h-12 bg-slate-100 rounded-lg overflow-hidden border border-slate-100 shrink-0"
                                                                    onClick={(e) => { e.stopPropagation(); if (product?.image_url) handleZoomImage(product.image_url, batch.sku); }}>
                                                                    {product?.image_url ? (
                                                                        <img src={product.image_url} className="w-full h-full object-cover" alt="" />
                                                                    ) : (
                                                                        <div className="w-full h-full flex items-center justify-center"><ImageIcon size={18} className="text-slate-300" /></div>
                                                                    )}
                                                                </button>
                                                                <div className="flex-1 min-w-0 flex flex-col justify-center">
                                                                    <div className="text-[9px] font-bold text-slate-400 uppercase truncate">{product?.category || 'Προϊόν'}</div>
                                                                    <ProductionSkuButton onOpen={handleOpenProduct} sku={batch.sku} suffix={batch.variant_suffix || ''} gender={product?.gender || Gender.Unisex} className="font-black text-sm" masterClassName="text-slate-900" />
                                                                    <div className="mt-0.5 flex flex-wrap items-center gap-1">
                                                                        <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-md border ${getProductionTimingStatusClasses(timeInfo.timingStatus)}`}>
                                                                            <Clock size={10} className="inline mr-0.5" />{timeInfo.timingLabel}
                                                                        </span>
                                                                        {batch.on_hold && <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md border bg-amber-50 text-amber-800 border-amber-200"><PauseCircle size={10} className="inline mr-0.5" />Αναμονή</span>}
                                                                        {batch.size_info && <span className="text-[9px] bg-blue-50 text-blue-700 px-1 py-0.5 rounded-sm border border-blue-100 font-bold">#{batch.size_info}</span>}
                                                                        {batch.cord_color && <span className="text-[9px] bg-amber-50 text-amber-700 px-1 py-0.5 rounded-sm border border-amber-100 font-bold">{getProductOptionColorLabel(batch.cord_color)}</span>}
                                                                        {batch.enamel_color && <span className="text-[9px] bg-rose-50 text-rose-700 px-1 py-0.5 rounded-sm border border-rose-100 font-bold">{getProductOptionColorLabel(batch.enamel_color)}</span>}
                                                                    </div>
                                                                </div>
                                                                <div className="flex flex-col items-center justify-center pl-2 border-l border-slate-50">
                                                                    <span className="text-[8px] font-bold text-slate-400 uppercase">Ποσ.</span>
                                                                    <span className="text-lg font-black text-slate-900">{formatNumber(batch.quantity)}</span>
                                                                </div>
                                                            </div>

                                                            {/* Stage Movement */}
                                                            <div className="p-2.5 bg-slate-50/50 border-t border-slate-100">
                                                                <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1.5 flex items-center gap-1">
                                                                    <RefreshCw size={9} /> Μετακίνηση σε Στάδιο
                                                                </div>
                                                                <StageFlowRail batch={batch} disabled={isWorking || isRowMoving} onMove={(stage, options) => handleStageMove(batch, stage, options)} />
                                                            </div>

                                                            {/* Notes/Hold */}
                                                            {(batch.notes || batch.on_hold) && (
                                                                <div className="px-2.5 pb-2.5 space-y-1">
                                                                    {batch.notes && (
                                                                        <div className="flex items-start gap-1.5 text-[10px] font-medium text-amber-900 bg-amber-50 p-1.5 rounded-lg border border-amber-100 leading-snug">
                                                                            <StickyNote size={10} className="shrink-0 mt-0.5 text-amber-500" /><span>{batch.notes}</span>
                                                                        </div>
                                                                    )}
                                                                    {batch.on_hold && (
                                                                        <div className="flex items-start gap-1.5 text-[10px] font-medium text-amber-900 bg-amber-50 p-1.5 rounded-lg border border-amber-200 leading-snug">
                                                                            <PauseCircle size={10} className="shrink-0 mt-0.5 text-amber-600" /><span>{batch.on_hold_reason || 'Σε αναμονή'}</span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            )}

                                                            {/* Actions */}
                                                            <div className="px-2.5 pb-2.5 flex flex-wrap gap-1">
                                                                <button onClick={() => handleToggleHold(batch)} disabled={isRowMoving}
                                                                    className={`px-2 py-1 rounded-lg border text-[10px] font-black transition-colors flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${batch.on_hold ? 'text-emerald-700 bg-emerald-50 border-emerald-200 hover:bg-emerald-100' : 'text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100'}`}>
                                                                    {isRowMoving ? <Loader2 size={11} className="animate-spin" /> : (batch.on_hold ? <PlayCircle size={11} /> : <PauseCircle size={11} />)}
                                                                    {batch.on_hold ? 'Συνέχιση' : 'Αναμονή'}
                                                                </button>
                                                                <button onClick={() => handleViewHistory(batch)} disabled={isRowMoving}
                                                                    className="px-2 py-1 rounded-lg border text-[10px] font-black transition-colors flex items-center gap-1 text-slate-700 bg-white border-slate-200 hover:bg-slate-50 disabled:opacity-50 disabled:cursor-not-allowed">
                                                                    <History size={11} /> Ιστορικό
                                                                </button>
                                                                <button onClick={() => handleEditNote(batch)} disabled={isRowMoving}
                                                                    className={`px-2 py-1 rounded-lg border text-[10px] font-black transition-colors flex items-center gap-1 disabled:opacity-50 disabled:cursor-not-allowed ${batch.notes ? 'text-amber-700 bg-amber-50 border-amber-200 hover:bg-amber-100' : 'text-slate-600 bg-white border-slate-200 hover:bg-slate-50'}`}>
                                                                    <StickyNote size={11} /> Σημειώσεις
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </>
                                ) : (
                                    <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3 py-16">
                                        <div className="p-5 bg-slate-100 rounded-full"><Search size={40} className="opacity-20" /></div>
                                        <p className="font-bold text-base">Δεν βρέθηκαν παρτίδες.</p>
                                        <button
                                            type="button"
                                            onClick={() => { setStagePopupSearchInput(''); setStagePopupSearchTerm(''); }}
                                            className="px-3 py-2 rounded-lg bg-white border border-slate-200 text-xs font-black text-slate-600 hover:bg-slate-50 transition-colors"
                                        >
                                            Καθαρισμός αναζήτησης
                                        </button>
                                    </div>
                                )
                            ) : (
                                <div className="h-full flex flex-col items-center justify-center text-slate-400 gap-3 py-16">
                                    <div className="p-5 bg-slate-100 rounded-full"><Package size={40} className="opacity-20" /></div>
                                    <p className="font-bold text-base">Κανένα είδος.</p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                );
            })()}

            {/* Stock Decision */}
            {stockDecision && (
                <div className="fixed inset-0 z-500 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in" onClick={() => { if (!isSending) setStockDecision(null); }}>
                    <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[85vh] overflow-hidden" onClick={e => e.stopPropagation()}>
                        <div className="px-5 py-4 border-b border-slate-100">
                            <div className="flex items-center justify-between">
                                <div>
                                    <h3 className="text-base font-black text-slate-900">Αυτόματη κατανομή αποθέματος</h3>
                                    <p className="text-xs text-slate-500 font-medium mt-0.5">Το δεσμευμένο απόθεμα θα χρησιμοποιηθεί πρώτο και η υπόλοιπη ποσότητα θα δρομολογηθεί στην παραγωγή ή στην προμήθεια.</p>
                                </div>
                                <button onClick={() => setStockDecision(null)} disabled={isSending} aria-label="Κλείσιμο" className="w-8 h-8 shrink-0 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center transition-colors disabled:opacity-40"><X size={14} /></button>
                            </div>
                        </div>
                        <div className="px-5 py-3 space-y-2.5 overflow-y-auto max-h-[50vh]">
                            {stockDecision.items.map((item, idx) => {
                                const product = products.find(p => p.sku === item.sku);
                                const hasStock = item.available_in_stock > 0;
                                return (
                                    <div key={idx} className={`rounded-xl border p-3 ${hasStock ? 'border-emerald-200 bg-emerald-50/50' : 'border-slate-100 bg-slate-50/50'}`}>
                                        <div className="flex items-center gap-2.5">
                                            {product?.image_url ? <img src={product.image_url} alt="" className="w-9 h-9 rounded-lg object-cover" /> :
                                                <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center"><Package size={14} className="text-slate-400" /></div>}
                                            <div className="flex-1 min-w-0">
                                                <div className="flex items-center gap-1.5">
                                                    <ProductionSkuButton onOpen={handleOpenProduct} sku={item.sku} suffix={item.variant_suffix || ''} gender={product?.gender} className="font-black text-sm" masterClassName="text-slate-900" />
                                                    {item.size_info && <span className="text-[10px] text-slate-500 font-bold">#{item.size_info}</span>}
                                                </div>
                                                <div className="text-[10px] text-slate-500 font-medium">
                                                    Ζητούμενα: <span className="font-bold text-slate-700">{formatNumber(item.requested_qty)}</span> · Δεσμευμένα: <span className={`font-bold ${hasStock ? 'text-emerald-600' : 'text-slate-400'}`}>{formatNumber(item.available_in_stock)}</span>
                                                </div>
                                            </div>
                                        </div>
                                        {hasStock && (
                                            <div className="mt-2 flex items-center gap-2.5">
                                                <span className="text-xs font-bold text-emerald-700">Από δεσμευμένο απόθεμα: {formatNumber(item.fromStock)}</span>
                                                <span className="text-xs text-slate-500 font-medium">Προς παραγωγή/προμήθεια: {formatNumber(item.requested_qty - item.fromStock)}</span>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <div className="px-5 py-3 border-t border-slate-100 flex items-center gap-2.5">
                            <button onClick={handleConfirmStockDecision} disabled={isSending}
                                className="w-full px-3 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 transition-colors disabled:opacity-50 flex items-center justify-center gap-1.5">
                                {isSending ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />} Επιβεβαίωση κατανομής
                            </button>
                        </div>
                    </div>
                </div>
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
                    <div className="fixed inset-0 z-650 flex items-center justify-center bg-slate-900/60 p-4">
                        <div className="rounded-2xl bg-white p-6 text-center shadow-xl" role="status">
                            <Loader2 size={24} className="mx-auto mb-3 animate-spin text-slate-500" />
                            <p className="text-sm font-bold text-slate-700">Φόρτωση στοιχείων SKU…</p>
                            <button type="button" onClick={() => setSelectedProductDetails(null)} className="mt-4 text-sm font-bold text-slate-500">Κλείσιμο</button>
                        </div>
                    </div>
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
            {zoomImageUrl && ReactDOM.createPortal(
                <div className="fixed inset-0 z-600 bg-black/90 flex items-center justify-center" onClick={() => { setZoomImageUrl(null); setZoomImageAlt(''); }}>
                    <button type="button" onClick={(e) => { e.stopPropagation(); setZoomImageUrl(null); setZoomImageAlt(''); }}
                        className="absolute top-4 right-4 w-10 h-10 bg-white/10 hover:bg-white/20 backdrop-blur-xs rounded-full flex items-center justify-center text-white transition-colors">
                        <X size={20} />
                    </button>
                    <img src={zoomImageUrl} alt={zoomImageAlt || 'Product'} className="max-w-[95vw] max-h-[95vh] object-contain rounded-2xl shadow-2xl" onClick={(e) => e.stopPropagation()} />
                </div>,
                document.body
            )}
        </div>
    );
}
