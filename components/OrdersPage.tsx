import Spinner from './ui/Spinner';
import { useOpenRequest } from '../features/navigation/openRequest';
import OrderCustomerName from './orders/OrderCustomerName';
import { getOrderCustomerName, getRetailClientProfile, isRetailCustomerOrder } from '../utils/orderCustomer';
import { formatDecimal, formatNumber } from '../utils/numberFormat';

import React, { useState, useMemo, useEffect, useLayoutEffect, useRef, useCallback } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Order, OrderStatus, Product, ProductVariant, ProductionBatch, Material, MaterialType, VatRegime, OrderShipment, OrderShipmentItem, Customer } from '../types';
import { ShoppingCart, Plus, Search, Calendar, Package, X, Printer, Tag, Settings, Edit, Trash2, Ban, BarChart3, Hammer, BookOpen, FileText, ChevronDown, Truck, Factory, RotateCcw, Archive, ArchiveRestore, PackageCheck, FileCheck, History, UserCheck, ArrowRightLeft, HelpCircle, SlidersHorizontal, ScanSearch } from 'lucide-react';
import * as ReactQuery from '@tanstack/react-query';
import { RETAIL_CUSTOMER_ID } from '../lib/supabase';
import { useSellers } from '../hooks/api/useSellers';
import { withResolvedOrderSeller } from '../utils/orderSeller';
import { useUI } from './UIProvider';
import { useAuth } from './AuthContext';
import { formatCurrency, getVariantComponents } from '../utils/pricingEngine';
import DesktopOrderBuilder from './DesktopOrderBuilder';
import CustomerDetailsModal from './CustomerDetailsModal';
import ProductionSendModal from './ProductionSendModal';
import { groupBatchesByShipment, getShipmentReadiness, getOrderReadinessPercent, isOrderReady, isOrderReadyForShipment } from '../utils/orderReadiness';
import { OrderListProgressBar, OrderStageBreakdown } from './orders/OrderListProgressBar';
import { HoverTooltip } from './ui/HoverTooltip';
import ShipmentCreationModal, { ShipmentCreationVariant } from './deliveries/ShipmentCreationModal';
import ShipmentUndoConfirmationModal from './deliveries/ShipmentUndoConfirmationModal';
import { invalidateAndRefetchAfterShipmentChange, invalidateOrdersAndBatches } from '../lib/queryInvalidation';
import { buildPartialOrderFromBatches, buildOrderLabelPrintItems, buildSyntheticAggregatedBatches, getShipmentPrintDecision, getShipmentStageBreakdown, getShipmentSummary, getShipmentValue, buildOrderRevisions, orderMatchesSearch, canOfferRemainingTransfer, orderKeys } from '../features/orders';
import DebouncedSearchInput from './orders/DebouncedSearchInput';
import { CircularSelectButton } from './orders/CircularSelectButton';
import { OrderBulkActionBar } from './orders/OrderBulkActionBar';
import { OrderBulkTagModal } from './orders/OrderBulkTagModal';
import { OrderBulkSellerModal } from './orders/OrderBulkSellerModal';
import { getSelectAllState, pruneSelectedIds, selectedOrdersFromIds, selectVisibleIds, toggleSelectedId } from '../features/orders/bulkSelection';
import { useOrderBulkActions } from '../hooks/useOrderBulkActions';
import { canAccessOrderProductionManagement, getOrderStatusLabel } from '../features/orders/statusPresentation';
import { getTagColor } from '../features/orders/tagColors';
import { OrdersFilterPanel, OrderFilters, DATE_PRESETS, DEFAULT_FILTERS, countActiveFilters, withDatePreset } from './orders/OrdersFilterPanel';
import { useTagColorOverrides } from '../hooks/api/useTagColorOverrides';
import { getSpecialCreationProductStub, isSpecialCreationSku } from '../utils/specialCreationSku';
import SkuOrderSearchModal from './orders/SkuOrderSearchModal';
import TransferRemainingItemsModal from './TransferRemainingItemsModal';
import ShipmentSelectorModal from './ShipmentSelectorModal';
import { useCollections } from '../hooks/api/useCollections';
import { useAllShipmentItems, useAllShipments, useCustomers, useOrderShipmentsForOrder, useOrdersWithItems } from '../hooks/api/useOrders';
import { useProductionBatches } from '../hooks/api/useProductionBatches';
import { ordersRepository } from '../features/orders';
import { buildShippedQtyByOrderId, getShippedQuantitiesForOrderLines, hasUnaccountedProductionQuantity, isOrderFullyShipped, itemKey } from '../utils/shipmentUtils';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import { SellerPicker } from './OrderBuilder/SellerPicker';
import { productionRepository } from '../features/production';
import { getRelevantProductionBatchesForOrderItem } from '../features/production/productionSendPlanner';
import { auditRepository } from '../features/audit';
import { dispatchLiveActivity } from '../hooks/useLiveActivity';
import { usePrint } from './PrintContext';
import { getOrderTransferIndicators } from '../utils/transferIndicators';
import SpecialCreationNote from './SpecialCreationNote';
import ConsignmentBadge from './consignments/ConsignmentBadge';
import PageErrorState from './ui/PageErrorState';
import EmptyState from './ui/EmptyState';
import IliosLoader from './ui/IliosLoader';
import { Button, IconButton, INPUT, ProgressBar, SegmentedControl, StatusPill, TABLE_HEAD, TABLE_NUMBER } from './ui/kit';
import { OrderStatusPill } from './orders/OrderStatusPill';
import { OrderWindow, WindowAction, WindowActionGroup } from './orders/OrderWindow';

interface Props {
    products: Product[];
    onPrintOrder?: (order: Order) => void;
    onPrintRemainingOrder?: (order: Order) => void;
    onPrintShipment?: (payload: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, size?: string, format?: 'standard' | 'simple' | 'retail' }[]) => void;
    materials: Material[];
    onPrintAggregated: (batches: ProductionBatch[], orderDetails?: { orderId: string, customerName: string }) => void;
    onPrintPreparation: (batches: ProductionBatch[]) => void;
    onPrintTechnician: (batches: ProductionBatch[]) => void;
    onPrintAnalytics?: (order: Order) => void;
    onPrintPartialOrder?: (order: Order, selectedBatches: ProductionBatch[]) => void;
    onOpenDeliveries?: (order: Order) => void;
    onPrintOrders?: (orders: Order[]) => void;
}

type OrderSortMode =
    | 'date_newest'
    | 'date_oldest'
    | 'tag_az'
    | 'tag_za'
    | 'readiness_most'
    | 'readiness_less'
    | 'customer_az'
    | 'amount_high'
    | 'amount_low';

const ORDER_SORT_OPTIONS: Array<{ id: OrderSortMode; label: string }> = [
    { id: 'date_newest', label: 'Νεότερες' },
    { id: 'date_oldest', label: 'Παλιότερες' },
    { id: 'tag_az', label: 'Ετικέτα A-Z' },
    { id: 'tag_za', label: 'Ετικέτα Z-A' },
    { id: 'readiness_most', label: 'Πιο έτοιμες' },
    { id: 'readiness_less', label: 'Λιγότερο έτοιμες' },
    { id: 'customer_az', label: 'Πελάτης A-Z' },
    { id: 'amount_high', label: 'Μεγαλύτερο ποσό' },
    { id: 'amount_low', label: 'Μικρότερο ποσό' },
];

const ORDER_TABS = [
    { value: 'active' as const, label: 'Ενεργές' },
    { value: 'archived' as const, label: 'Αρχείο' },
];

const ORDER_DATE_OPTIONS = DATE_PRESETS.map(preset => (preset.id === 'all' ? { id: preset.id, label: 'Κάθε ημερομηνία' } : preset));

/** Columns shared by the header row and every order. Date and pieces move under the code when space is short; state and progress split on a wide screen. */
const ORDER_GRID = 'grid gap-x-3 px-3 grid-cols-[1.25rem_8.5rem_minmax(8rem,1fr)_6rem_10.75rem_8.5rem] @min-[58rem]:grid-cols-[1.25rem_8rem_minmax(9rem,1fr)_5.5rem_3.5rem_6rem_10.75rem_8.5rem] @min-[76rem]:grid-cols-[1.25rem_9rem_minmax(12rem,1fr)_6rem_4rem_7rem_10.75rem_10rem_8.5rem]';
const ORDER_CELL_MEDIUM = 'hidden @min-[58rem]:block';

/** First guess for the virtual list; every row is measured once it is drawn. */
function estimateLedgerRowHeight(order: Order): number {
    const hasBadges = (order.tags?.length ?? 0) > 0 || getOrderTransferIndicators(order.notes).length > 0;
    return hasBadges ? 74 : 69;
}

function formatFilterDate(value: string | null): string {
    return value ? new Date(`${value}T00:00:00`).toLocaleDateString('el-GR') : '…';
}

function ToolbarSelect<T extends string>({ label, value, onChange, options }: {
    label: string;
    value: T;
    onChange: (value: T) => void;
    options: ReadonlyArray<{ id: T; label: string }>;
}) {
    return (
        <div className="relative w-40 shrink-0">
            <select aria-label={label} title={label} value={value} onChange={event => onChange(event.target.value as T)} className={`h-10 appearance-none pr-6! font-medium ${INPUT}`}>
                {options.map(option => <option key={option.id} value={option.id}>{option.label}</option>)}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-slate-400" size={15} aria-hidden />
        </div>
    );
}

/** A filter in effect, with its own way out. */
function AppliedFilter({ label, dot, onRemove }: { label: string; dot?: string; onRemove: () => void }) {
    return (
        <span className="inline-flex h-8 items-center gap-1.5 rounded-full border border-laurel-200 bg-laurel-50 pl-3 pr-1 text-xs font-semibold text-laurel-700">
            {dot ? <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden /> : null}
            {label}
            <button type="button" onClick={onRemove} aria-label={`Αφαίρεση φίλτρου ${label}`} title="Αφαίρεση φίλτρου" className="grid h-6 w-6 place-items-center rounded-full transition-colors hover:bg-laurel-200">
                <X size={13} aria-hidden />
            </button>
        </span>
    );
}

function TransferTag({ label, detail }: { label: string; detail: string }) {
    return (
        <span title={detail} className="inline-flex items-center gap-1 rounded-md bg-violet-50 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-violet-800">
            <ArrowRightLeft size={11} aria-hidden /> {label}
        </span>
    );
}

function getOrderPrimaryTag(order: Order): string {
    return (order.tags || []).map(t => t.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b, 'el'))[0] || '';
}

function hasFullOrderItems(order: Order | null | undefined): boolean {
    if (!order || !Array.isArray(order.items)) return false;
    return !(order.items.length === 0 && Number(order.item_count ?? 0) > 0);
}

function getOrderTotalQuantity(order: Order): number {
    return order.item_total_qty ?? (Array.isArray(order.items) ? order.items.reduce((sum, item) => sum + (item.quantity || 0), 0) : 0);
}

// ── Inline Seller Assignment Modal ──────────────────────────────────────────
function SellerAssignmentModal({ order, onClose, onSaved }: {
    order: Order;
    onClose: () => void;
    onSaved: (updatedOrder: Order) => void;
}) {
    const { showToast } = useUI();
    const { data: sellers } = useSellers();
    const [sellerId, setSellerId] = React.useState<string | undefined>(order.seller_id);
    const [sellerName, setSellerName] = React.useState<string | undefined>(order.seller_name);
    const [commission, setCommission] = React.useState<number | undefined>(order.seller_commission_percent);
    const [isSaving, setIsSaving] = React.useState(false);

    const handleSave = async () => {
        setIsSaving(true);
        try {
            const updated = withResolvedOrderSeller({
                ...order,
                seller_id: sellerId || undefined,
                seller_name: sellerName || undefined,
                seller_commission_percent: sellerId ? commission : undefined,
            }, sellers);
            await ordersRepository.updateOrder(updated);
            showToast('Ο πλασιέ ενημερώθηκε.', 'success');
            onSaved(updated);
            onClose();
        } catch (e: any) {
            showToast(e.message || 'Σφάλμα', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <OrderWindow
            title="Ανάθεση πλασιέ"
            description={<span className="font-mono">#{order.id}</span>}
            icon={UserCheck}
            onClose={onClose}
            closeDisabled={isSaving}
            width="max-w-md"
            // Room for the seller list, which opens under the field.
            bodyClassName="min-h-88 p-5"
            footer={(
                <>
                    <Button variant="quiet" onClick={onClose} disabled={isSaving}>Ακύρωση</Button>
                    <Button variant="primary" onClick={handleSave} disabled={isSaving}>
                        {isSaving ? 'Αποθήκευση…' : 'Αποθήκευση'}
                    </Button>
                </>
            )}
        >
            <SellerPicker
                selectedSellerId={sellerId}
                selectedSellerName={sellerName}
                commissionPercent={commission}
                onSellerChange={(id, name) => { setSellerId(id); setSellerName(name); }}
                onCommissionChange={setCommission}
            />
        </OrderWindow>
    );
}

// Modal for selecting which parts/shipments of an order to print
const OrderPartSelectorModal = ({
    order,
    batches,
    products,
    onClose,
    onPrintSelected,
    onPrintAll
}: {
    order: Order;
    batches: ProductionBatch[];
    products: Product[];
    onClose: () => void;
    onPrintSelected: (selectedBatches: ProductionBatch[]) => void;
    onPrintAll: () => void;
}) => {
    const shipments = useMemo(() => groupBatchesByShipment(batches), [batches]);
    const [selectedShipments, setSelectedShipments] = useState<Set<string>>(new Set(shipments.map(([key]) => key)));

    const toggleShipment = (key: string) => {
        const newSet = new Set(selectedShipments);
        if (newSet.has(key)) {
            newSet.delete(key);
        } else {
            newSet.add(key);
        }
        setSelectedShipments(newSet);
    };

    const selectAll = () => setSelectedShipments(new Set(shipments.map(([key]) => key)));
    const deselectAll = () => setSelectedShipments(new Set());

    const getSelectedBatches = (): ProductionBatch[] => {
        return shipments
            .filter(([key]) => selectedShipments.has(key))
            .flatMap(([, batches]) => batches);
    };

    const selectedBatches = getSelectedBatches();
    const selectedValue = getShipmentValue(order, selectedBatches);
    const allValue = order.total_price;

    const allSelected = selectedShipments.size === shipments.length;

    return (
        <OrderWindow
            title="Επιλογή τμημάτων για εκτύπωση"
            description={<><span className="font-mono">#{order.id.slice(-8)}</span> · <OrderCustomerName order={order} />{order.seller_name ? ` · ${order.seller_name}` : ''}</>}
            icon={Printer}
            onClose={onClose}
            layer="z-160"
            width="max-w-2xl"
            bodyClassName="p-0"
            subheader={(
                <div className="flex shrink-0 items-center justify-between gap-4 border-b border-slate-200 px-5 py-2.5">
                    <p className="text-sm text-slate-600">
                        Η παραγγελία έχει σταλεί στην παραγωγή σε <span className="font-semibold text-slate-900">{formatNumber(shipments.length)} διαφορετικά τμήματα</span>.
                    </p>
                    <div className="flex shrink-0 gap-1">
                        <Button variant="quiet" size="sm" onClick={selectAll} disabled={allSelected}>Επιλογή όλων</Button>
                        <Button variant="quiet" size="sm" onClick={deselectAll} disabled={selectedShipments.size === 0}>Αποεπιλογή όλων</Button>
                    </div>
                </div>
            )}
            footer={(
                <>
                    <div className="mr-auto min-w-0 text-xs text-slate-500">
                        <div>
                            {formatNumber(selectedBatches.length)} παρτίδες ·{' '}
                            <span className="text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(selectedValue)}</span>
                        </div>
                        <div className="tabular-nums">Σύνολο παραγγελίας: {formatCurrency(allValue)}</div>
                    </div>
                    <Button icon={FileCheck} onClick={onPrintAll}>Ολόκληρη παραγγελία</Button>
                    <Button variant="primary" icon={Printer} onClick={() => onPrintSelected(selectedBatches)} disabled={selectedBatches.length === 0}>
                        Εκτύπωση επιλεγμένων ({formatNumber(selectedBatches.reduce((s, b) => s + b.quantity, 0))} τεμ.)
                    </Button>
                </>
            )}
        >
            <div className="divide-y divide-slate-100">
                {shipments.map(([dateKey, shipmentBatches]) => {
                    const summary = getShipmentSummary(shipmentBatches);
                    const value = getShipmentValue(order, shipmentBatches);
                    const isSelected = selectedShipments.has(dateKey);
                    const prettyDate = new Date(dateKey).toLocaleDateString('el-GR', {
                        day: 'numeric',
                        month: 'short',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit'
                    });

                    // Get stage breakdown
                    const stageBreakdown = getShipmentStageBreakdown(shipmentBatches);

                    return (
                        <label
                            key={dateKey}
                            className={`flex w-full cursor-pointer items-start gap-3 px-5 py-3.5 transition-colors ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                        >
                            <input type="checkbox" checked={isSelected} onChange={() => toggleShipment(dateKey)} className="mt-0.5 h-4 w-4 shrink-0 accent-ink" />
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-slate-900">{prettyDate}</span>
                                <span className="mt-0.5 block text-xs text-slate-500">
                                    {formatNumber(summary.totalItems)} τεμ. · {formatNumber(summary.uniqueSkus)} SKU
                                </span>
                                <span className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
                                    {Object.entries(stageBreakdown).map(([stage, qty]) => (
                                        <span key={stage}>{stage}: <span className="font-semibold tabular-nums">{formatNumber(qty)}</span></span>
                                    ))}
                                </span>
                            </span>
                            <span className="shrink-0 text-right">
                                <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(value)}</span>
                                <span className="block text-xs text-slate-500">με ΦΠΑ</span>
                            </span>
                        </label>
                    );
                })}
            </div>
        </OrderWindow>
    );
};

const PrintOptionsModal = ({ order, onClose, onPrintOrder, onPrintRemainingOrder, onPrintShipment, onPrintLabels, products, allBatches, showToast, onPrintAggregated, onPrintPreparation, onPrintTechnician, onPrintAnalytics, onShowPartSelector }: {
    order: Order;
    onClose: () => void;
    onPrintOrder?: (order: Order) => void;
    onPrintRemainingOrder?: (order: Order) => void;
    onPrintShipment?: (payload: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, size?: string, format?: 'standard' | 'simple' | 'retail' }[]) => void;
    onPrintAggregated: (batches: ProductionBatch[], orderDetails?: { orderId: string, customerName: string }) => void;
    onPrintPreparation: (batches: ProductionBatch[]) => void;
    onPrintTechnician: (batches: ProductionBatch[]) => void;
    onPrintAnalytics?: (order: Order) => void;
    products: Product[];
    allBatches: ProductionBatch[] | undefined;
    showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
    onShowPartSelector?: () => void;
}) => {
    const { setShipmentsToPrint, setShipmentToPrint } = usePrint();
    const orderBatches = useMemo(() => allBatches?.filter(b => b.order_id === order.id) || [], [allBatches, order.id]);
    const [showShipmentPrompt, setShowShipmentPrompt] = useState(false);
    const [showShipmentSelector, setShowShipmentSelector] = useState(false);
    const [showVersionSelector, setShowVersionSelector] = useState(false);
    const [showCurrentRevisionDiff, setShowCurrentRevisionDiff] = useState(false);
    const shipmentsQuery = useOrderShipmentsForOrder(order.id);

    // Check if order has multiple shipments (parts)
    const shipments = useMemo(() => groupBatchesByShipment(orderBatches), [orderBatches]);
    const hasMultipleShipments = shipments.length > 1;
    const shipmentPrintDecision = useMemo(() => getShipmentPrintDecision(order, shipmentsQuery.data), [order, shipmentsQuery.data]);
    const latestShipmentData = shipmentPrintDecision.latestShipmentData;
    const shipmentPrintPayloads = shipmentPrintDecision.shipmentPrintPayloads;
    const orderRevisions = useMemo(() => buildOrderRevisions(order), [order]);
    const productsBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
    const shouldShowShipmentPrompt = shipmentPrintDecision.kind === 'single_partial' || shipmentPrintDecision.kind === 'multi_part';
    const hasMultipleOrderShipments = shipmentPrintDecision.kind === 'multi_part';

    const formatOptionColor = (value?: string | { label?: string; name?: string; code?: string } | null) => {
        if (!value) return '';
        if (typeof value === 'string') return value;
        return value.label || value.name || value.code || '';
    };

    const buildRevisionItemKey = (item: Order['items'][number]) => {
        return [
            item.sku,
            item.variant_suffix || '',
            item.size_info || '',
            formatOptionColor(item.cord_color),
            formatOptionColor(item.enamel_color),
            item.line_id || '',
        ].join('::');
    };

    const currentRevisionDiff = useMemo(() => {
        if (orderRevisions.length < 2) return null;

        const previous = orderRevisions[orderRevisions.length - 2];
        const current = orderRevisions[orderRevisions.length - 1];
        const previousMap = new Map(previous.order.items.map((item) => [buildRevisionItemKey(item), item]));
        const currentMap = new Map(current.order.items.map((item) => [buildRevisionItemKey(item), item]));

        const changedItems = current.order.items
            .map((item) => {
                const key = buildRevisionItemKey(item);
                const oldItem = previousMap.get(key);
                const product = item.product_details || productsBySku.get(item.sku);
                const oldPrice = oldItem?.price_at_order ?? null;
                const newPrice = item.price_at_order;
                const oldQuantity = oldItem?.quantity ?? null;
                const newQuantity = item.quantity;

                const oldNote = oldItem?.notes?.trim() || null;
                const newNote = item.notes?.trim() || null;

                if (oldItem && oldPrice === newPrice && oldQuantity === newQuantity && oldNote === newNote) {
                    return null;
                }

                return {
                    key,
                    sku: item.sku,
                    variantSuffix: item.variant_suffix,
                    sizeInfo: item.size_info,
                    imageUrl: product?.image_url || null,
                    productLabel: product?.description || 'Χωρίς περιγραφή',
                    oldPrice,
                    newPrice,
                    oldQuantity,
                    newQuantity,
                    oldNote,
                    newNote,
                    isAdded: !oldItem,
                    isRemoved: false,
                };
            })
            .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

        for (const [key, oldItem] of previousMap.entries()) {
            if (currentMap.has(key)) continue;
            const product = oldItem.product_details || productsBySku.get(oldItem.sku);
            changedItems.push({
                key,
                sku: oldItem.sku,
                variantSuffix: oldItem.variant_suffix,
                sizeInfo: oldItem.size_info,
                imageUrl: product?.image_url || null,
                productLabel: product?.description || 'Χωρίς περιγραφή',
                oldPrice: oldItem.price_at_order,
                newPrice: null,
                oldQuantity: oldItem.quantity,
                newQuantity: null,
                oldNote: oldItem.notes?.trim() || null,
                newNote: null,
                isAdded: false,
                isRemoved: true,
            });
        }

        return {
            previous,
            current,
            changedItems,
            totalBefore: previous.order.total_price,
            totalAfter: current.order.total_price,
        };
    }, [orderRevisions, productsBySku]);

    const handlePrintOrder = () => {
        if (shouldShowShipmentPrompt && onPrintShipment) {
            setShowShipmentPrompt(true);
            return;
        }
        // If order has multiple shipments, show the part selector
        if (hasMultipleShipments && onShowPartSelector) {
            onShowPartSelector();
            return;
        }
        // If order has price change history, show version selector
        if (orderRevisions.length > 0) {
            setShowVersionSelector(true);
            return;
        }
        // Otherwise print the full order
        onPrintOrder?.(order);
        onClose();
    };

    const handlePrintLabelsAction = () => {
        const itemsToPrint = buildOrderLabelPrintItems(order, products);
        if (itemsToPrint.length > 0) {
            onPrintLabels?.(itemsToPrint);
            const totalQuantity = itemsToPrint.reduce((sum, item) => sum + item.quantity, 0);
            showToast(`Στάλθηκαν ${formatNumber(totalQuantity)} τεμάχια για εκτύπωση ετικετών.`, "success");
        }
        onClose();
    };

    const handlePrintProductionSheet = (printFn: (batches: ProductionBatch[], details?: any) => void) => {
        if (orderBatches.length === 0) {
            showToast("Η παραγγελία δεν έχει αποσταλεί στην παραγωγή.", "info");
            return;
        }
        if (printFn === onPrintAggregated) {
            printFn(orderBatches, { orderId: order.id, customerName: getOrderCustomerName(order) });
        } else {
            printFn(orderBatches);
        }
        onClose();
    };

    const productionSheetsDisabled = orderBatches.length === 0;

    const printAggregatedSheet = () => {
        if (orderBatches.length === 0) {
            const syntheticBatches = buildSyntheticAggregatedBatches(order);
            if (syntheticBatches.length === 0) {
                showToast("Η παραγγελία δεν έχει είδη για εκτύπωση.", "info");
                return;
            }
            onPrintAggregated(syntheticBatches, { orderId: order.id, customerName: getOrderCustomerName(order) });
            onClose();
        } else {
            handlePrintProductionSheet(onPrintAggregated);
        }
    };

    const orderBadge = hasMultipleShipments
        ? `${formatNumber(shipments.length)} μέρη`
        : orderRevisions.length > 0 ? `${formatNumber(orderRevisions.length)} εκδόσεις` : undefined;
    const notInProductionHint = productionSheetsDisabled ? 'Διαθέσιμο αφού σταλεί στην παραγωγή' : undefined;
    const closeLabel = 'Κλείσιμο';

    return (
        <>
        <OrderWindow
            title="Επιλογές εκτύπωσης"
            description={<><span className="font-mono">#{order.id}</span>{order.seller_name ? ` · ${order.seller_name}` : ''}</>}
            icon={Printer}
            onClose={onClose}
            layer="z-150"
            width="max-w-md"
            bodyClassName="space-y-4 p-5"
        >
            <WindowActionGroup title="Παραγγελία">
                <WindowAction icon={Printer} label="Εκτύπωση παραγγελίας" onClick={handlePrintOrder} disabled={!onPrintOrder} badge={orderBadge ? <StatusPill>{orderBadge}</StatusPill> : undefined} />
                <WindowAction icon={Tag} label="Εκτύπωση ετικετών" onClick={handlePrintLabelsAction} disabled={!onPrintLabels} />
                <WindowAction icon={BarChart3} label="Οικονομική ανάλυση" onClick={() => { onPrintAnalytics && onPrintAnalytics(order); onClose(); }} disabled={!onPrintAnalytics} />
            </WindowActionGroup>
            <WindowActionGroup title="Παραγωγή">
                <WindowAction icon={FileText} label="Συγκεντρωτική παραγωγής" onClick={printAggregatedSheet} disabled={!onPrintAggregated} />
                <WindowAction icon={BookOpen} label="Φύλλο προετοιμασίας" hint={notInProductionHint} onClick={() => handlePrintProductionSheet(onPrintPreparation)} disabled={productionSheetsDisabled} />
                <WindowAction icon={Hammer} label="Φύλλο τεχνίτη" hint={notInProductionHint} onClick={() => handlePrintProductionSheet(onPrintTechnician)} disabled={productionSheetsDisabled} />
            </WindowActionGroup>
        </OrderWindow>
        {showShipmentPrompt && shouldShowShipmentPrompt && (
            <OrderWindow
                title="Υπάρχει μερική αποστολή"
                description={hasMultipleOrderShipments
                    ? `Η παραγγελία έχει ${formatNumber(shipmentPrintPayloads.length)} καταχωρημένες αποστολές. Επιλέξτε ποια παραστατικά θέλετε να εκτυπωθούν.`
                    : `Η παραγγελία έχει καταχωρημένη αποστολή #${formatNumber(shipmentPrintPayloads[0].shipment.shipment_number)}. Τι θέλετε να εκτυπώσετε;`}
                icon={Truck}
                onClose={() => setShowShipmentPrompt(false)}
                layer="z-170"
                footer={<Button onClick={() => setShowShipmentPrompt(false)}>{closeLabel}</Button>}
            >
                <WindowActionGroup>
                    <WindowAction
                        icon={Truck}
                        label={hasMultipleOrderShipments ? 'Επιλογή μερικής αποστολής' : 'Εκτύπωση μερικής αποστολής'}
                        hint={hasMultipleOrderShipments
                            ? 'Επιλέξτε μία, όλες ή καμία αποστολή από τη λίστα.'
                            : `Μόνο τα προϊόντα που στάλθηκαν στη μερική αποστολή #${formatNumber(shipmentPrintPayloads[0].shipment.shipment_number)}.`}
                        opensMore={hasMultipleOrderShipments}
                        onClick={() => {
                            if (hasMultipleOrderShipments) {
                                setShowShipmentPrompt(false);
                                setShowShipmentSelector(true);
                                return;
                            }
                            onPrintShipment?.(shipmentPrintPayloads[0]);
                            setShowShipmentPrompt(false);
                            onClose();
                        }}
                    />
                    {latestShipmentData && (
                        <WindowAction
                            icon={Package}
                            label="Εκτύπωση υπολοίπων ειδών"
                            hint="Μόνο τα υπόλοιπα είδη που δεν έχουν σταλεί ακόμα."
                            onClick={() => {
                                onPrintRemainingOrder?.(latestShipmentData.remainingOrder);
                                setShowShipmentPrompt(false);
                                onClose();
                            }}
                        />
                    )}
                    <WindowAction
                        icon={FileText}
                        label="Εκτύπωση παραστατικού παραγγελίας"
                        hint="Εκτυπώνει το κανονικό παραστατικό της παραγγελίας."
                        onClick={() => {
                            setShowShipmentPrompt(false);
                            if (hasMultipleShipments && onShowPartSelector) {
                                onShowPartSelector();
                            } else if (orderRevisions.length > 0) {
                                setShowVersionSelector(true);
                            } else {
                                onPrintOrder?.(order);
                                onClose();
                            }
                        }}
                    />
                </WindowActionGroup>
            </OrderWindow>
        )}
        {showShipmentSelector && shipmentsQuery.data?.shipments && shipmentsQuery.data.shipments.length > 0 && (
            <ShipmentSelectorModal
                order={order}
                shipments={shipmentsQuery.data.shipments}
                shipmentItems={shipmentsQuery.data.items || []}
                onClose={() => setShowShipmentSelector(false)}
                onSelect={(payload) => {
                    onPrintShipment?.(payload);
                    setShowShipmentSelector(false);
                    onClose();
                }}
                onSelectMultiple={(payloads) => {
                    // Ensure we use the multi-print channel.
                    setShipmentToPrint(null);
                    setShipmentsToPrint(payloads);
                    setShowShipmentSelector(false);
                    onClose();
                }}
            />
        )}
        {showVersionSelector && orderRevisions.length > 0 && (
            <OrderWindow
                title="Εκδόσεις παραστατικού"
                description={`Η παραγγελία έχει ${formatNumber(orderRevisions.length)} εκδόσεις λόγω αλλαγών τιμών. Επιλέξτε έκδοση για εκτύπωση.`}
                icon={History}
                onClose={() => setShowVersionSelector(false)}
                layer="z-170"
                footer={<Button onClick={() => setShowVersionSelector(false)}>{closeLabel}</Button>}
            >
                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
                    {orderRevisions.map((rev) => {
                        const isCurrent = rev.revisionNumber === orderRevisions.length;
                        const revisionSuffix = rev.revisionNumber === 1 ? '' : `/${rev.revisionNumber}`;
                        return (
                            <div key={rev.revisionNumber} className={`flex items-center gap-1 pr-2 ${isCurrent ? 'bg-laurel-50' : ''}`}>
                                <button
                                    type="button"
                                    onClick={() => {
                                        const printOrder = {
                                            ...rev.order,
                                            _revisionSuffix: revisionSuffix,
                                        };
                                        onPrintOrder?.(printOrder as Order);
                                        setShowVersionSelector(false);
                                        onClose();
                                    }}
                                    className={`flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left transition-colors ${isCurrent ? 'hover:bg-laurel-100' : 'hover:bg-slate-50'}`}
                                >
                                    <span className="min-w-0 flex-1">
                                        <span className="flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-900">
                                            {rev.label}
                                            {isCurrent && <StatusPill tone="brand">Τρέχουσα</StatusPill>}
                                        </span>
                                        <span className="mt-0.5 block text-xs text-slate-500">
                                            {rev.timestamp ? new Date(rev.timestamp).toLocaleDateString('el-GR', {
                                                day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
                                            }) : ''}
                                            {revisionSuffix && <span className="font-mono"> #{order.id}{revisionSuffix}</span>}
                                        </span>
                                    </span>
                                    <span className="shrink-0 text-right text-sm tabular-nums">
                                        <span className="block font-semibold text-slate-900">{formatDecimal(rev.order.total_price, 2)}€</span>
                                        {rev.totalDiff !== null && rev.totalDiff !== 0 && (
                                            <span className={`block text-xs font-medium ${rev.totalDiff > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                                                {rev.totalDiff > 0 ? '+' : ''}{formatDecimal(rev.totalDiff, 2)}€
                                            </span>
                                        )}
                                    </span>
                                </button>
                                {isCurrent && currentRevisionDiff && (
                                    <IconButton icon={HelpCircle} label="Τι άλλαξε στην τρέχουσα έκδοση" onClick={() => setShowCurrentRevisionDiff(true)} />
                                )}
                            </div>
                        );
                    })}
                </div>
            </OrderWindow>
        )}
        {showVersionSelector && showCurrentRevisionDiff && currentRevisionDiff && (
            <OrderWindow
                title="Τι άλλαξε στην τρέχουσα έκδοση"
                description={`Σύγκριση μεταξύ ${currentRevisionDiff.previous.label} και ${currentRevisionDiff.current.label}.`}
                icon={HelpCircle}
                onClose={() => setShowCurrentRevisionDiff(false)}
                layer="z-180"
                width="max-w-3xl"
                bodyClassName="p-0"
                subheader={(
                    <dl className="grid shrink-0 grid-cols-3 gap-4 border-b border-slate-200 px-5 py-3">
                        <div>
                            <dt className="text-xs text-slate-500">Σύνολο πριν</dt>
                            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{formatDecimal(currentRevisionDiff.totalBefore, 2)}€</dd>
                        </div>
                        <div>
                            <dt className="text-xs text-slate-500">Σύνολο μετά</dt>
                            <dd className="mt-0.5 text-lg font-semibold tabular-nums text-slate-900">{formatDecimal(currentRevisionDiff.totalAfter, 2)}€</dd>
                        </div>
                        <div>
                            <dt className="text-xs text-slate-500">Διαφορά</dt>
                            <dd className={`mt-0.5 text-lg font-semibold tabular-nums ${currentRevisionDiff.totalAfter - currentRevisionDiff.totalBefore >= 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                                {currentRevisionDiff.totalAfter - currentRevisionDiff.totalBefore >= 0 ? '+' : ''}
                                {formatDecimal((currentRevisionDiff.totalAfter - currentRevisionDiff.totalBefore), 2)}€
                            </dd>
                        </div>
                    </dl>
                )}
                footer={<Button onClick={() => setShowCurrentRevisionDiff(false)}>{closeLabel}</Button>}
            >
                {currentRevisionDiff.changedItems.length === 0 && (
                    <p className="p-5 text-sm text-slate-600">
                        Δεν βρέθηκαν αλλαγές σε SKU/τιμές/ποσότητες μεταξύ των δύο εκδόσεων.
                    </p>
                )}
                <div className="divide-y divide-slate-100">
                    {currentRevisionDiff.changedItems.map((item) => {
                        const priceDelta = item.oldPrice !== null && item.newPrice !== null ? item.newPrice - item.oldPrice : null;
                        const quantityDelta = item.oldQuantity !== null && item.newQuantity !== null ? item.newQuantity - item.oldQuantity : null;

                        return (
                            <div key={item.key} className="flex items-start gap-3 px-5 py-3.5">
                                <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                                    {item.imageUrl ? (
                                        <img src={item.imageUrl} alt={item.sku} className="h-full w-full object-cover" />
                                    ) : (
                                        <Package size={18} className="text-slate-400" />
                                    )}
                                </div>

                                <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-sm font-semibold text-slate-900">{item.sku}{item.variantSuffix}</span>
                                        {item.isAdded && <StatusPill tone="success">Νέο SKU</StatusPill>}
                                        {item.isRemoved && <StatusPill tone="danger">Αφαιρέθηκε</StatusPill>}
                                    </div>
                                    <div className="mt-0.5 truncate text-sm text-slate-500">
                                        {item.productLabel}{item.sizeInfo ? ` · Μέγεθος: ${item.sizeInfo}` : ''}
                                    </div>
                                    {item.oldNote !== item.newNote ? (
                                        <div className="mt-1 space-y-1 text-xs text-slate-500">
                                            <div>Πριν:<SpecialCreationNote sku={item.sku} note={item.oldNote} compact className="mt-0.5" /></div>
                                            <div>Μετά:<SpecialCreationNote sku={item.sku} note={item.newNote} compact className="mt-0.5" /></div>
                                        </div>
                                    ) : (
                                        <SpecialCreationNote sku={item.sku} note={item.newNote ?? item.oldNote} compact className="mt-1" />
                                    )}
                                </div>

                                <div className="w-36 shrink-0 text-right text-sm tabular-nums">
                                    <div className="text-xs text-slate-500">Τιμή</div>
                                    <div className="text-slate-600">
                                        {item.oldPrice !== null ? `${formatDecimal(item.oldPrice, 2)}€` : '-'} → <span className="font-semibold text-slate-900">{item.newPrice !== null ? `${formatDecimal(item.newPrice, 2)}€` : '-'}</span>
                                    </div>
                                    {priceDelta !== null && priceDelta !== 0 && (
                                        <div className={`text-xs font-medium ${priceDelta > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                                            {priceDelta > 0 ? '+' : ''}{formatDecimal(priceDelta, 2)}€
                                        </div>
                                    )}
                                </div>
                                <div className="w-24 shrink-0 text-right text-sm tabular-nums">
                                    <div className="text-xs text-slate-500">Ποσότητα</div>
                                    <div className="text-slate-600">
                                        {item.oldQuantity !== null ? formatNumber(item.oldQuantity) : '-'} → <span className="font-semibold text-slate-900">{item.newQuantity !== null ? formatNumber(item.newQuantity) : '-'}</span>
                                    </div>
                                    {quantityDelta !== null && quantityDelta !== 0 && (
                                        <div className={`text-xs font-medium ${quantityDelta > 0 ? 'text-red-700' : 'text-emerald-700'}`}>
                                            {quantityDelta > 0 ? '+' : ''}{formatNumber(quantityDelta)}
                                        </div>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </OrderWindow>
        )}
        </>
    );
};

export default function OrdersPage({ products, onPrintOrder, onPrintRemainingOrder, onPrintShipment, onPrintLabels, materials, onPrintAggregated, onPrintPreparation, onPrintTechnician, onPrintAnalytics, onPrintPartialOrder, onOpenDeliveries, onPrintOrders }: Props) {
    const queryClient = ReactQuery.useQueryClient();
    const { showToast, confirm } = useUI();
    const { profile } = useAuth();
    const { data: orders, isLoading: loadingOrders, isError: ordersError, error: ordersErr, refetch: refetchOrders } = useOrdersWithItems();
    const { data: customers } = useCustomers();
    const { data: batches, isLoading: loadingBatches, isError: batchesError, error: batchesErr, refetch: refetchBatches } = useProductionBatches();
    const { data: collections } = useCollections();
    const { data: allShipments } = useAllShipments();
    const { data: allShipmentItems } = useAllShipmentItems();

    const globalShipmentItemsByOrderId = useMemo(() => {
        const map = new Map<string, OrderShipmentItem[]>();
        if (!allShipments || !allShipmentItems) return map;
        const shipmentToOrder = new Map(allShipments.map(s => [s.id, s.order_id]));
        for (const item of allShipmentItems) {
            const orderId = shipmentToOrder.get(item.shipment_id);
            if (!orderId) continue;
            const existing = map.get(orderId);
            if (existing) existing.push(item);
            else map.set(orderId, [item]);
        }
        return map;
    }, [allShipments, allShipmentItems]);

    // Precompute total shipped qty per order (for PartiallyDelivered progress bar stripe)
    const globalShippedQtyByOrderId = useMemo(
        () => buildShippedQtyByOrderId(allShipments, allShipmentItems),
        [allShipments, allShipmentItems],
    );

    // View State
    const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
    const [multiSelectIds, setMultiSelectIds] = useState<Set<string>>(new Set());
    const [searchFilter, setSearchFilter] = useState('');
    const [filters, setFilters] = useState<OrderFilters>(DEFAULT_FILTERS);
    const [filtersOpen, setFiltersOpen] = useState(false);
    /** Orders whose stage breakdown is open under their row. */
    const [expandedOrderIds, setExpandedOrderIds] = useState<Set<string>>(new Set());
    const [sortMode, setSortMode] = useState<OrderSortMode>('date_newest');
    const handleSearchFilterChange = useCallback((value: string) => setSearchFilter(value), []);

    // Tag color overrides — synced via Supabase, shared across all devices
    const { overrides: tagColorOverrides, changeTagColor: handleChangeTagColor } = useTagColorOverrides();

    // Create/Edit/Manage State
    const [isCreating, setIsCreating] = useState(false);
    const [editingOrder, setEditingOrder] = useState<Order | null>(null);
    const [managingOrder, setManagingOrder] = useState<Order | null>(null);
    const [printModalOrder, setPrintModalOrder] = useState<Order | null>(null);
    const [productionModalOrder, setProductionModalOrder] = useState<Order | null>(null);
    const [showPartSelector, setShowPartSelector] = useState(false);
    const [shipmentModalOrder, setShipmentModalOrder] = useState<Order | null>(null);
    const [shipmentModalVariant, setShipmentModalVariant] = useState<ShipmentCreationVariant>('partial');
    const [shipmentUndoRequest, setShipmentUndoRequest] = useState<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] } | null>(null);
    const [isUndoingShipment, setIsUndoingShipment] = useState(false);
    const [showTagsManager, setShowTagsManager] = useState(false);
    const [showSellerAssignment, setShowSellerAssignment] = useState(false);
    const [showTransferModal, setShowTransferModal] = useState(false);
    const [quickSendingOrders, setQuickSendingOrders] = useState<Set<string>>(new Set());
    const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);
    /** The retail order whose person is shown on the card; unnamed orders open the shared account. */
    const [viewingRetailOrder, setViewingRetailOrder] = useState<Order | null>(null);
    const viewingRetailClient = useMemo(
        () => (viewingRetailOrder && orders ? getRetailClientProfile(orders, viewingRetailOrder) : null),
        [orders, viewingRetailOrder],
    );
    const openOrderCustomer = (order: Order, customer: Customer) => {
        setViewingRetailOrder(isRetailCustomerOrder(order) ? order : null);
        setViewingCustomer(customer);
    };
    const [skuSearchOpen, setSkuSearchOpen] = useState(false);

    // Group Management in Modal
    const [tagInput, setTagInput] = useState('');
    const [tagInputFocused, setTagInputFocused] = useState(false);

    useEffect(() => {
        if (managingOrder) return;
        setShowTagsManager(false);
        setShowSellerAssignment(false);
        setShowTransferModal(false);
        setTagInput('');
        setTagInputFocused(false);
    }, [managingOrder]);

    // Keep read-only/order-flow modals in sync when realtime or explicit refetches update orders.
    // Do not sync `editingOrder`: the builder owns an in-progress draft and should not be overwritten.
    useEffect(() => {
        if (!orders) return;
        const ordersById = new Map(orders.map((order) => [order.id, order]));
        const syncOrder = (current: Order | null) => {
            if (!current?.id) return current;
            return ordersById.get(current.id) || current;
        };

        setManagingOrder(syncOrder);
        setPrintModalOrder(syncOrder);
        setProductionModalOrder(syncOrder);
        setShipmentModalOrder(syncOrder);
    }, [orders]);

    const ensureFullOrderItems = useCallback(async (order: Order): Promise<Order | null> => {
        if (hasFullOrderItems(order)) return order;
        try {
            const fresh = await ordersRepository.getOrderById(order.id);
            if (fresh && hasFullOrderItems(fresh)) return fresh;
        } catch {
            // Fall through to the user-facing message below.
        }
        showToast('Order details are still loading. Refresh orders and try again.', 'error');
        return null;
    }, [showToast]);

    const productsMap = useMemo(() => new Map(products.map(product => [product.sku, product])), [products]);
    const materialsMap = useMemo(() => new Map(materials.map(material => [material.id, material])), [materials]);

    const enrichedBatches = useMemo(() => {
        const ZIRCON_CODES = ['LE', 'PR', 'AK', 'MP', 'KO', 'MV', 'RZ', 'CI', 'MUL'];
        const NON_ZIRCON_STONE_CODES = ['TKO', 'TPR', 'TMP'];
        return batches?.map(b => {
            const prod = isSpecialCreationSku(b.sku) ? getSpecialCreationProductStub() : productsMap.get(b.sku);
            const suffix = b.variant_suffix || '';
            const stone = getVariantComponents(suffix, prod?.gender).stone;
            const hasZirconsFromSuffix = stone?.code && ZIRCON_CODES.includes(stone.code) && !NON_ZIRCON_STONE_CODES.includes(stone.code);
            const hasZirconsFromRecipe =
                !!prod?.recipe?.some((r) => {
                    if (r.type !== 'raw') return false;
                    const material = materialsMap.get(r.id);
                    return material?.type === MaterialType.Stone && ZIRCON_CODES.some((code) => material.name.includes(code));
                });
            const hasZircons = hasZirconsFromSuffix || hasZirconsFromRecipe;

            return { ...b, product_details: prod, requires_setting: hasZircons }
        }) || [];
    }, [batches, productsMap, materialsMap]);

    const batchesByOrderId = useMemo(() => {
        const map = new Map<string, typeof enrichedBatches>();
        enrichedBatches.forEach(batch => {
            if (!batch.order_id) return;
            const existing = map.get(batch.order_id);
            if (existing) existing.push(batch);
            else map.set(batch.order_id, [batch]);
        });
        return map;
    }, [enrichedBatches]);

    // The production modal reads shipments through an order-scoped query, while
    // the list normally uses the global shipment cache. On large datasets the
    // global full-table read can fall back to an older offline snapshot, which
    // makes a fully assigned split order appear to have an unbatched remainder.
    // Verify only partial orders whose globally loaded shipments + batches do not
    // account for the full order, then use the scoped result as authoritative.
    const shipmentVerificationOrderIds = useMemo(() => {
        if (!orders) return [];
        const showArchived = activeTab === 'archived';
        return orders
            .filter(order => (order.is_archived === true) === showArchived)
            .filter(order => hasUnaccountedProductionQuantity(
                order,
                batchesByOrderId.get(order.id),
                globalShippedQtyByOrderId.get(order.id),
            ))
            .map(order => order.id);
    }, [orders, activeTab, batchesByOrderId, globalShippedQtyByOrderId]);

    const verifiedShipmentQueries = ReactQuery.useQueries({
        queries: shipmentVerificationOrderIds.map(orderId => ({
            queryKey: orderKeys.shipmentsForOrder(orderId),
            queryFn: () => ordersRepository.getShipmentsForOrder(orderId),
            staleTime: 30_000,
        })),
    });

    const shipmentItemsByOrderId = useMemo(() => {
        const map = new Map(globalShipmentItemsByOrderId);
        verifiedShipmentQueries.forEach((query, index) => {
            if (!query.data) return;
            map.set(shipmentVerificationOrderIds[index], query.data.items);
        });
        return map;
    }, [globalShipmentItemsByOrderId, shipmentVerificationOrderIds, verifiedShipmentQueries]);

    const shippedQtyByOrderId = useMemo(() => {
        const map = new Map(globalShippedQtyByOrderId);
        verifiedShipmentQueries.forEach((query, index) => {
            if (!query.data) return;
            const shippedQty = query.data.items.reduce((sum, item) => sum + (item.quantity || 0), 0);
            map.set(shipmentVerificationOrderIds[index], shippedQty);
        });
        return map;
    }, [globalShippedQtyByOrderId, shipmentVerificationOrderIds, verifiedShipmentQueries]);

    const openShipmentModal = useCallback(async (order: Order, variant: ShipmentCreationVariant = 'partial') => {
        const fullOrder = await ensureFullOrderItems(order);
        if (!fullOrder) return;
        const resolvedVariant: ShipmentCreationVariant =
            variant === 'full' || isOrderReady(fullOrder, batchesByOrderId.get(fullOrder.id) || [])
                ? 'full'
                : 'partial';
        setShipmentModalVariant(resolvedVariant);
        setShipmentModalOrder(fullOrder);
        setManagingOrder(null);
        setProductionModalOrder(null);
    }, [ensureFullOrderItems, batchesByOrderId]);

    const orderMetaById = useMemo(() => {
        const map = new Map<string, { isReady: boolean; fullyShipped: boolean; readinessPercent: number }>();
        orders?.forEach(order => {
            const orderBatches = batchesByOrderId.get(order.id) || [];
            const shippedQty = shippedQtyByOrderId.get(order.id);
            const readinessPercent = getOrderReadinessPercent(order, orderBatches, shippedQty);
            map.set(order.id, {
                isReady: isOrderReadyForShipment(order, orderBatches, shippedQty),
                fullyShipped: isOrderFullyShipped(order, shippedQty),
                readinessPercent
            });
        });
        return map;
    }, [orders, batchesByOrderId, shippedQtyByOrderId]);

    // Derived: All unique tags across all orders (for filter panel + autocomplete)
    const allTags = useMemo(() => {
        if (!orders) return [];
        const tagSet = new Set<string>();
        orders.forEach(o => o.tags?.forEach(t => tagSet.add(t)));
        return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'el'));
    }, [orders]);

    // Derived: All unique sellers across all orders (for filter panel)
    const allSellers = useMemo(() => {
        if (!orders) return [];
        const sellerSet = new Set<string>();
        orders.forEach(o => { if (o.seller_name) sellerSet.add(o.seller_name); });
        return Array.from(sellerSet).sort((a, b) => a.localeCompare(b, 'el'));
    }, [orders]);

    const tagSuggestions = useMemo(() => {
        if (!managingOrder || !tagInputFocused) return [];
        const currentTags = managingOrder.tags || [];
        const normalizedInput = tagInput.toLowerCase();
        return allTags.filter(tag =>
            !currentTags.includes(tag) &&
            (tagInput.trim() === '' || tag.toLowerCase().includes(normalizedInput))
        );
    }, [allTags, managingOrder, tagInput, tagInputFocused]);

    const managingShipmentReadiness = useMemo(() => {
        if (!managingOrder) return null;
        return getShipmentReadiness(managingOrder.id, batchesByOrderId.get(managingOrder.id) || []);
    }, [managingOrder, batchesByOrderId]);

    const managingOrderShipmentsQuery = useOrderShipmentsForOrder(managingOrder?.id || '');
    const managingOrderLatestShipment = useMemo(() => {
        const shipments = managingOrderShipmentsQuery.data?.shipments;
        if (!shipments || shipments.length === 0) return null;
        return shipments.reduce((latest, s) => s.shipment_number > latest.shipment_number ? s : latest);
    }, [managingOrderShipmentsQuery.data]);
    const canOpenManagingOrderProduction = !!managingOrder
        && canAccessOrderProductionManagement(managingOrder.status);
    const canTransferManagingOrder = !!managingOrder && canOfferRemainingTransfer(
        managingOrder,
        shipmentItemsByOrderId.get(managingOrder.id) || [],
        orderMetaById.get(managingOrder.id)?.isReady || false,
    );

    // Derived: Filter orders based on Tab, Search, and all panel Filters
    const filteredOrders = useMemo(() => {
        if (!orders) return [];

        const now = new Date();
        const todayStr = now.toISOString().slice(0, 10);
        const weekAgo = new Date(now); weekAgo.setDate(now.getDate() - 7);
        const monthAgo = new Date(now); monthAgo.setMonth(now.getMonth() - 1);
        const normalizedSearch = searchFilter.trim().toLocaleLowerCase('el');
        const hasSearch = normalizedSearch.length > 0;

        const filtered = orders.filter(o => {
            // Tab Filter
            const isArchived = o.is_archived === true;
            // When searching on "Ενεργές", include archived matches too.
            // When searching on "Αρχείο", keep it archived-only.
            if (!hasSearch) {
                if (activeTab === 'active' && isArchived) return false;
                if (activeTab === 'archived' && !isArchived) return false;
            } else if (activeTab === 'archived' && !isArchived) {
                return false;
            }

            // Status filter (OR)
            if (filters.statuses.size > 0 && !filters.statuses.has(o.status as OrderStatus)) return false;

            // Date filter
            if (filters.datePreset !== 'all') {
                const created = new Date(o.created_at);
                if (filters.datePreset === 'today') {
                    if (o.created_at.slice(0, 10) !== todayStr) return false;
                } else if (filters.datePreset === 'week') {
                    if (created < weekAgo) return false;
                } else if (filters.datePreset === 'month') {
                    if (created < monthAgo) return false;
                } else if (filters.datePreset === 'custom') {
                    if (filters.dateFrom && o.created_at.slice(0, 10) < filters.dateFrom) return false;
                    if (filters.dateTo && o.created_at.slice(0, 10) > filters.dateTo) return false;
                }
            }

            // Seller filter (OR)
            if (filters.sellers.size > 0) {
                const sellerName = o.seller_name ?? '';
                if (!filters.sellers.has(sellerName)) return false;
            }

            // Tag filter (AND or OR)
            if (filters.tags.size > 0) {
                const orderTags = new Set(o.tags || []);
                if (filters.tagLogic === 'AND') {
                    for (const t of filters.tags) {
                        if (!orderTags.has(t)) return false;
                    }
                } else {
                    let anyMatch = false;
                    for (const t of filters.tags) {
                        if (orderTags.has(t)) { anyMatch = true; break; }
                    }
                    if (!anyMatch) return false;
                }
            }

            if (!hasSearch) return true;
            return orderMatchesSearch(o, normalizedSearch);
        });

        const sorted = [...filtered].sort((a, b) => {
            const dateA = new Date(a.created_at).getTime();
            const dateB = new Date(b.created_at).getTime();
            const netA = a.total_price / (1 + (a.vat_rate !== undefined ? a.vat_rate : 0.24));
            const netB = b.total_price / (1 + (b.vat_rate !== undefined ? b.vat_rate : 0.24));
            const readinessA = orderMetaById.get(a.id)?.readinessPercent ?? 0;
            const readinessB = orderMetaById.get(b.id)?.readinessPercent ?? 0;
            const tagA = getOrderPrimaryTag(a);
            const tagB = getOrderPrimaryTag(b);
            const fallback = dateB - dateA;

            switch (sortMode) {
                case 'date_oldest':
                    return dateA - dateB;
                case 'tag_az':
                    return (tagA || 'Ω').localeCompare(tagB || 'Ω', 'el') || fallback;
                case 'tag_za':
                    return (tagB || '').localeCompare(tagA || '', 'el') || fallback;
                case 'readiness_most':
                    return readinessB - readinessA || fallback;
                case 'readiness_less':
                    return readinessA - readinessB || fallback;
                case 'customer_az':
                    return getOrderCustomerName(a).localeCompare(getOrderCustomerName(b), 'el') || fallback;
                case 'amount_high':
                    return netB - netA || fallback;
                case 'amount_low':
                    return netA - netB || fallback;
                case 'date_newest':
                default:
                    return fallback;
            }
        });

        return sorted;
    }, [orders, activeTab, searchFilter, filters, orderMetaById, sortMode]);

    const selectedOrders = useMemo(
        () => selectedOrdersFromIds(multiSelectIds, orders || []),
        [multiSelectIds, orders],
    );
    const selectAllState = useMemo(
        () => getSelectAllState(multiSelectIds, filteredOrders),
        [multiSelectIds, filteredOrders],
    );
    const bulkActions = useOrderBulkActions({
        selectedIds: multiSelectIds,
        setSelectedIds: setMultiSelectIds,
        selectedOrders,
        archive: activeTab === 'active',
        onPrintOrders,
    });

    useEffect(() => {
        if (!orders) return;
        setMultiSelectIds((prev) => {
            const next = pruneSelectedIds(prev, orders);
            if (next.size === prev.size && [...next].every((id) => prev.has(id))) return prev;
            return next;
        });
    }, [orders]);

    const ordersScrollRef = useRef<HTMLDivElement>(null);
    const listFilterKey = `${searchFilter}|${activeTab}|${sortMode}|${filters.statuses.size}|${filters.datePreset}|${filters.sellers.size}|${filters.tags.size}|${filters.tagLogic}`;
    const prevListFilterKeyRef = useRef(listFilterKey);

    const ordersRowVirtualizer = useVirtualizer({
        count: filteredOrders.length,
        getScrollElement: () => ordersScrollRef.current,
        estimateSize: (index) => {
            const order = filteredOrders[index];
            return order ? estimateLedgerRowHeight(order) : 69;
        },
        measureElement: (element) => element.getBoundingClientRect().height,
        overscan: 6,
        getItemKey: (index) => filteredOrders[index]?.id ?? index,
    });

    useLayoutEffect(() => {
        if (prevListFilterKeyRef.current === listFilterKey) return;
        prevListFilterKeyRef.current = listFilterKey;
        ordersScrollRef.current?.scrollTo({ top: 0 });
    }, [listFilterKey]);

    const handleEditOrder = (order: Order) => {
        setEditingOrder(order);
        setIsCreating(true);
    };

    // From the search window. An order being written is never replaced by another one.
    const builderBusy = () => {
        if (!isCreating) return false;
        showToast('Ολοκληρώστε ή κλείστε πρώτα την παραγγελία που έχετε ανοιχτή.', 'info');
        return true;
    };
    useOpenRequest('order', !!orders, ({ id }) => {
        const order = orders?.find(o => o.id === id);
        if (order && !builderBusy()) setManagingOrder(order);
    });
    useOpenRequest('new-order', true, () => {
        if (builderBusy()) return;
        setEditingOrder(null);
        setIsCreating(true);
    });

    const handleSendToProduction = async (orderId: string) => {
        const order = orders?.find(o => o.id === orderId);
        if (order) {
            const fullOrder = await ensureFullOrderItems(order);
            if (!fullOrder) return;
            setProductionModalOrder(fullOrder);
            setManagingOrder(null);
        } else {
            showToast("Σφάλμα εύρεσης παραγγελίας", "error");
        }
    };

    const handleQuickSendToProduction = async (order: Order) => {
        if (quickSendingOrders.has(order.id)) return;
        const fullOrder = await ensureFullOrderItems(order);
        if (!fullOrder) return;
        order = fullOrder;

        const existingBatchesForOrder = batchesByOrderId.get(order.id) || [];

        // For PartiallyDelivered orders, subtract already-shipped quantities
        // so we don't re-send items that have already been delivered to the client.
        let shippedByLine = new Map<string, number>();
        if (order.status === OrderStatus.PartiallyDelivered) {
            try {
                const snapshot = await ordersRepository.getShipmentsForOrder(order.id);
                shippedByLine = getShippedQuantitiesForOrderLines(order.items, snapshot.items);
            } catch { /* proceed without shipped data */ }
        }

        const itemsToSend = order.items
            .map(item => {
                const lineKey = itemKey(item.sku, item.variant_suffix, item.size_info, item.cord_color, item.enamel_color, item.line_id);
                const alreadyInProduction = getRelevantProductionBatchesForOrderItem(
                    item,
                    order.items,
                    existingBatchesForOrder,
                ).reduce((sum, batch) => sum + batch.quantity, 0);
                const alreadyShipped = shippedByLine.get(lineKey) || 0;
                const qty = Math.max(0, item.quantity - alreadyShipped - alreadyInProduction);
                return {
                    sku: item.sku,
                    variant: item.variant_suffix || null,
                    qty,
                    size_info: item.size_info,
                    cord_color: item.cord_color || null,
                    enamel_color: item.enamel_color || null,
                    notes: item.notes,
                    line_id: item.line_id ?? null,
                };
            })
            .filter(i => i.qty > 0);

        if (itemsToSend.length === 0) {
            showToast("Όλα τα τεμάχια έχουν ήδη σταλεί στην παραγωγή.", "info");
            return;
        }

        setQuickSendingOrders(prev => new Set([...prev, order.id]));
        try {
            await ordersRepository.sendPartialOrderToProduction(order.id, itemsToSend, products, materials);
            await invalidateOrdersAndBatches(queryClient);
            const totalQty = itemsToSend.reduce((s, i) => s + i.qty, 0);
            showToast(`Στάλθηκαν ${formatNumber(totalQty)} τεμάχια στην παραγωγή.`, "success");
            dispatchLiveActivity({ type: 'order_sent_to_production', userName: profile?.full_name || 'Κάποιος', customerName: getOrderCustomerName(order), itemCount: totalQty });
        } catch {
            showToast("Σφάλμα κατά την αποστολή στην παραγωγή.", "error");
        } finally {
            setQuickSendingOrders(prev => {
                const next = new Set(prev);
                next.delete(order.id);
                return next;
            });
        }
    };

    const handleRevertFromProduction = async (orderId: string) => {
        // Block full production revert if the order has any persisted shipment history.
        const order = orders?.find(o => o.id === orderId);
        if (order && (order.status === OrderStatus.PartiallyDelivered || order.status === OrderStatus.Delivered)) {
            showToast('Δεν μπορεί να γίνει πλήρης επαναφορά παραγωγής σε παραγγελία με καταχωρημένες αποστολές.', 'error');
            return;
        }

        try {
            const shipmentSnapshot = await ordersRepository.getShipmentsForOrder(orderId);
            if (shipmentSnapshot.shipments.length > 0) {
                showToast('Δεν μπορεί να γίνει πλήρης επαναφορά παραγωγής σε παραγγελία με καταχωρημένες αποστολές.', 'error');
                return;
            }
        } catch (err: any) {
            showToast(`Δεν επιβεβαιώθηκε με ασφάλεια το ιστορικό αποστολών: ${err.message || 'άγνωστο σφάλμα'}`, 'error');
            return;
        }

        const yes = await confirm({
            title: 'Επαναφορά από Παραγωγή',
            message: 'Αυτή η ενέργεια θα ΔΙΑΓΡΑΨΕΙ όλες τις παρτίδες παραγωγής for αυτή την εντολή και θα την επαναφέρει σε κατάσταση "Εκκρεμεί". Συνέχεια;',
            isDestructive: true,
            confirmText: 'Επαναφορά'
        });

        if (yes) {
            try {
                await ordersRepository.revertOrderFromProduction(orderId);
                void invalidateOrdersAndBatches(queryClient);
                setManagingOrder(null);
                showToast('Η παραγγελία επαναφέρθηκε επιτυχώς.', 'success');
                const revertedOrder = orders?.find(o => o.id === orderId);
                dispatchLiveActivity({ type: 'order_reverted', userName: profile?.full_name || 'Κάποιος', customerName: revertedOrder ? getOrderCustomerName(revertedOrder) : undefined });
            } catch (err: any) {
                showToast(`Σφάλμα: ${err.message}`, 'error');
            }
        }
    };

    const handleMarkOrderDelivered = async (order: Order) => {
        const yes = await confirm({
            title: 'Σήμανση ως Παραδόθηκε',
            message: `Όλα τα τεμάχια της παραγγελίας έχουν ήδη καταχωρηθεί σε αποστολές. Θέλετε να ενημερώσετε την κατάσταση σε «Παραδόθηκε»;`,
            confirmText: 'Ναι, παραδόθηκε',
        });
        if (!yes) return;
        try {
            await ordersRepository.updateOrderStatus(order.id, OrderStatus.Delivered);
            await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Ολοκλήρωση Παράδοσης', { order_id: order.id });
            void invalidateOrdersAndBatches(queryClient);
            setManagingOrder((prev) => (prev?.id === order.id ? { ...prev, status: OrderStatus.Delivered } : prev));
            showToast('Η παραγγελία σημειώθηκε ως παραδομένη.', 'success');
        } catch (err: any) {
            showToast(`Σφάλμα: ${err.message}`, 'error');
        }
    };

    const handleCancelOrder = async (orderId: string) => {
        const yes = await confirm({
            title: 'Ακύρωση Παραγγελίας',
            message: 'Είστε σίγουροι ότι θέλετε να ακυρώσετε αυτή την παραγγελία; Η ενέργεια θα αφαιρέσει τυχόν παρτίδες παραγωγής, αλλά θα διατηρήσει το ιστορικό.',
            isDestructive: true,
            confirmText: 'Ακύρωση'
        });

        if (yes) {
            try {
                await ordersRepository.updateOrderStatus(orderId, OrderStatus.Cancelled);
                await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Ακύρωση Παραγγελίας', { order_id: orderId });
                void invalidateOrdersAndBatches(queryClient);
                setManagingOrder(null);
                showToast('Η παραγγελία ακυρώθηκε.', 'info');
            } catch (err: any) {
                showToast(`Σφάλμα: ${err.message}`, 'error');
            }
        }
    };

    const handleDeleteOrder = async (orderId: string) => {
        const yes = await confirm({
            title: 'Διαγραφή Παραγγελίας',
            message: 'ΠΡΟΣΟΧΗ: Αυτή η ενέργεια θα διαγράψει ΟΡΙΣΤΙΚΑ την παραγγελία και όλα τα δεδομένα της. Δεν μπορεί να αναιρεθεί.',
            isDestructive: true,
            confirmText: 'Οριστική Διαγραφή'
        });

        if (yes) {
            try {
                await ordersRepository.deleteOrder(orderId);
                await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Διαγραφή Παραγγελίας', { order_id: orderId });
                void invalidateOrdersAndBatches(queryClient);
                setManagingOrder(null);
                showToast('Η παραγγελία διαγράφηκε οριστικά.', 'success');
            } catch (err: any) {
                showToast(`Σφάλμα: ${err.message}`, 'error');
            }
        }
    };

    // --- NEW ACTIONS ---
    const handleReopenCompletedOrderToReady = async (order: Order) => {
        const yes = await confirm({
            title: 'Επαναφορά σε Έτοιμα',
            message: 'Η παραγγελία θα γυρίσει από "Παραδόθηκε" σε "Έτοιμο" και θα ξαναδημιουργηθούν τα τεμάχια της στα Έτοιμα. Αυτό επιτρέπεται μόνο όταν δεν υπάρχουν καταχωρημένες αποστολές.',
            confirmText: 'Επαναφορά σε Έτοιμα'
        });
        if (!yes) return;

        try {
            await ordersRepository.reopenCompletedOrderToReady(order.id, profile?.full_name || 'Σύστημα');
            await auditRepository.logAction(profile?.full_name || 'Σύστημα', 'Επαναφορά Παραγγελίας σε Έτοιμα', { order_id: order.id, customer: order.customer_name });
            await invalidateOrdersAndBatches(queryClient);
            setManagingOrder(prev => prev?.id === order.id ? { ...prev, status: OrderStatus.Ready } : prev);
            showToast('Η παραγγελία επανήλθε σε Έτοιμα.', 'success');
        } catch (e: any) {
            showToast(e?.message || 'Σφάλμα επαναφοράς σε Έτοιμα.', 'error');
        }
    };

    const handleConfirmShipmentFromOrders = async (
        items: Array<{ sku: string; variant_suffix?: string | null; size_info?: string | null; cord_color?: Order['items'][number]['cord_color']; enamel_color?: Order['items'][number]['enamel_color']; quantity: number; price_at_order: number; line_id?: string | null }>,
        notes: string | null
    ) => {
        if (!shipmentModalOrder) return;
        const order = shipmentModalOrder;
        if (!hasFullOrderItems(order)) {
            showToast('Order details are still loading. Refresh orders and try again.', 'error');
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
    };

    const openShipmentUndoFromOrders = () => {
        if (!managingOrder || !managingOrderLatestShipment) return;
        const shipment = managingOrderLatestShipment;
        const order = managingOrder;
        const shipmentItems = managingOrderShipmentsQuery.data?.items.filter((item) => item.shipment_id === shipment.id) || [];
        setShipmentUndoRequest({ order, shipment, shipmentItems });
    };

    const handleConfirmShipmentUndoFromOrders = async () => {
        if (!shipmentUndoRequest) return;
        const { order, shipment } = shipmentUndoRequest;
        setIsUndoingShipment(true);
        try {
            await ordersRepository.revertPartialShipment({
                shipmentId: shipment.id,
                orderId: order.id,
                revertedBy: profile?.full_name || 'Σύστημα',
            });
            await invalidateAndRefetchAfterShipmentChange(queryClient, order.id);
            showToast(`Η αποστολή #${formatNumber(shipment.shipment_number)} αναιρέθηκε επιτυχώς.`, 'success');
            setShipmentUndoRequest(null);
            setManagingOrder(null);
        } catch (e: any) {
            showToast(e?.message || 'Σφάλμα κατά την αναίρεση αποστολής.', 'error');
        } finally {
            setIsUndoingShipment(false);
        }
    };

    const handleArchiveOrder = async (order: Order, archive: boolean) => {
        try {
            await ordersRepository.archiveOrder(order.id, archive);
            await auditRepository.logAction(profile?.full_name || 'Σύστημα', archive ? 'Αρχειοθέτηση Παραγγελίας' : 'Ανάκτηση Παραγγελίας', { order_id: order.id, customer: order.customer_name });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            if (managingOrder?.id === order.id) setManagingOrder(null);
            showToast(archive ? "Η παραγγελία αρχειοθετήθηκε." : "Η παραγγελία ανακτήθηκε.", "success");
        } catch (e) {
            showToast("Σφάλμα αρχειοθέτησης.", "error");
        }
    };

    const handleAddTag = async () => {
        if (!managingOrder || !tagInput.trim()) return;
        const currentTags = managingOrder.tags || [];
        if (currentTags.includes(tagInput.trim())) return;

        const newTags = [...currentTags, tagInput.trim()];
        try {
            await ordersRepository.updateOrder({ ...managingOrder, tags: newTags });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            setManagingOrder(prev => prev ? ({ ...prev, tags: newTags }) : null);
            setTagInput('');
            showToast("Ετικέτα προστέθηκε.", "success");
        } catch (e) {
            showToast("Σφάλμα.", "error");
        }
    };

    const handleRemoveTag = async (tag: string) => {
        if (!managingOrder) return;
        const newTags = (managingOrder.tags || []).filter(t => t !== tag);
        try {
            await ordersRepository.updateOrder({ ...managingOrder, tags: newTags });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            setManagingOrder(prev => prev ? ({ ...prev, tags: newTags }) : null);
            showToast("Ετικέτα αφαιρέθηκε.", "success");
        } catch (e) {
            showToast("Σφάλμα.", "error");
        }
    };

    if (isCreating) {
        return (
            <div className="flex min-h-[calc(100dvh-8rem)] flex-col animate-in fade-in duration-200 lg:h-[calc(100dvh-3rem)] lg:min-h-0">
                <DesktopOrderBuilder
                    onBack={() => { setIsCreating(false); setEditingOrder(null); }}
                    initialOrder={editingOrder}
                    products={products}
                    customers={customers || []}
                    collections={collections || []}
                />
            </div>
        );
    }

    if (ordersError || batchesError) {
        const err = ordersErr || batchesErr;
        return (
            <div className="space-y-6 flex flex-col">
                <PageErrorState
                    message="Δεν ήταν δυνατή η φόρτωση των παραγγελιών ή των παρτίδων παραγωγής."
                    detail={(err as Error)?.message}
                    onRetry={() => { refetchOrders(); refetchBatches(); }}
                />
            </div>
        );
    }

    const activeFilterCount = countActiveFilters(filters);
    const clearFilters = () => setFilters(DEFAULT_FILTERS);
    const managingMeta = managingOrder ? orderMetaById.get(managingOrder.id) : undefined;
    const managingTransferIndicators = managingOrder ? getOrderTransferIndicators(managingOrder.notes) : [];

    return (
        // The page fills the window, so the list scrolls under its own header row.
        <div className="flex h-[calc(100dvh-3rem)] min-h-128 flex-col gap-4">
            <DesktopPageHeader
                icon={ShoppingCart}
                title="Παραγγελίες"
                subtitle={loadingOrders ? undefined : `${formatNumber(filteredOrders.length)} ${filteredOrders.length === 1 ? 'παραγγελία' : 'παραγγελίες'}`}
                tail={(
                    <>
                        <SegmentedControl
                            label="Ενεργές ή αρχειοθετημένες παραγγελίες"
                            value={activeTab}
                            options={ORDER_TABS}
                            onChange={(tab) => {
                                setActiveTab(tab);
                                setMultiSelectIds(new Set());
                            }}
                        />
                        <HeaderPrimaryButton icon={Plus} onClick={() => { setEditingOrder(null); setIsCreating(true); }}>
                            Νέα παραγγελία
                        </HeaderPrimaryButton>
                    </>
                )}
                below={(
                    <div className="space-y-3">
                        <div className="flex flex-wrap items-center gap-2">
                            <DebouncedSearchInput
                                value={searchFilter}
                                onDebouncedChange={handleSearchFilterChange}
                                placeholder="Παραγγελία, πελάτης ή ετικέτα..."
                                className="relative min-w-56 max-w-2xl flex-1"
                            />
                            <div className="ml-auto flex shrink-0 items-center gap-2">
                                <ToolbarSelect
                                    label="Ημερομηνία παραγγελίας"
                                    value={filters.datePreset}
                                    onChange={(preset) => {
                                        setFilters(f => withDatePreset(f, preset));
                                        // The from/to dates live in the filter panel.
                                        if (preset === 'custom') setFiltersOpen(true);
                                    }}
                                    options={ORDER_DATE_OPTIONS}
                                />
                                <ToolbarSelect
                                    label="Ταξινόμηση παραγγελιών"
                                    value={sortMode}
                                    onChange={(mode) => setSortMode(mode)}
                                    options={ORDER_SORT_OPTIONS}
                                />
                                <Button
                                    icon={SlidersHorizontal}
                                    onClick={() => setFiltersOpen(open => !open)}
                                    aria-expanded={filtersOpen}
                                    className={filtersOpen ? 'bg-slate-100!' : ''}
                                >
                                    Φίλτρα
                                    {activeFilterCount > 0 && (
                                        <span className="grid h-5 min-w-5 place-items-center rounded-full bg-laurel-100 px-1.5 text-xs font-semibold tabular-nums text-laurel-700">{formatNumber(activeFilterCount)}</span>
                                    )}
                                    <ChevronDown size={15} className={`text-slate-400 transition-transform ${filtersOpen ? 'rotate-180' : ''}`} aria-hidden />
                                </Button>
                                <Button icon={ScanSearch} onClick={() => setSkuSearchOpen(true)} aria-label="Αναζήτηση SKU" title="Αναζήτηση SKU σε παραγγελίες" className="px-3!">SKU</Button>
                            </div>
                        </div>

                        {filtersOpen && (
                            <OrdersFilterPanel
                                allTags={allTags}
                                allSellers={allSellers}
                                filters={filters}
                                onChange={setFilters}
                                tagColorOverrides={tagColorOverrides}
                                onChangeTagColor={handleChangeTagColor}
                                hideDatePresets
                            />
                        )}

                        {activeFilterCount > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Ενεργά φίλτρα">
                                {Array.from(filters.statuses).map(s => (
                                    <AppliedFilter key={s} label={getOrderStatusLabel(s)} onRemove={() => { const next = new Set(filters.statuses); next.delete(s); setFilters(f => ({ ...f, statuses: next })); }} />
                                ))}
                                {filters.datePreset !== 'all' && (
                                    <AppliedFilter
                                        label={filters.datePreset === 'custom'
                                            ? `${formatFilterDate(filters.dateFrom)} έως ${formatFilterDate(filters.dateTo)}`
                                            : DATE_PRESETS.find(preset => preset.id === filters.datePreset)?.label ?? ''}
                                        onRemove={() => setFilters(f => withDatePreset(f, 'all'))}
                                    />
                                )}
                                {Array.from(filters.sellers).map(seller => (
                                    <AppliedFilter key={seller} label={seller} onRemove={() => { const next = new Set(filters.sellers); next.delete(seller); setFilters(f => ({ ...f, sellers: next })); }} />
                                ))}
                                {Array.from(filters.tags).map(tag => (
                                    <AppliedFilter
                                        key={tag}
                                        label={tag}
                                        dot={getTagColor(tag, tagColorOverrides).activeBg}
                                        onRemove={() => { const next = new Set(filters.tags); next.delete(tag); setFilters(f => ({ ...f, tags: next })); }}
                                    />
                                ))}
                                <Button variant="quiet" size="sm" onClick={clearFilters}>Καθαρισμός όλων</Button>
                            </div>
                        )}
                    </div>
                )}
            />

            <div ref={ordersScrollRef} className="@container min-h-0 flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white">
                {loadingOrders ? (
                    <div className="grid h-full place-items-center"><IliosLoader /></div>
                ) : filteredOrders.length === 0 ? (
                    <EmptyState
                        icon={ShoppingCart}
                        title="Δεν βρέθηκαν παραγγελίες."
                        variant="plain"
                        action={activeFilterCount > 0 ? <Button onClick={clearFilters}>Καθαρισμός φίλτρων</Button> : undefined}
                    />
                ) : (
                    <div className={`min-w-176 ${multiSelectIds.size > 0 ? 'pb-24' : ''}`} role="table" aria-label="Παραγγελίες" aria-rowcount={filteredOrders.length + 1}>
                        <div role="row" className={`sticky top-0 z-10 h-10 items-center ${TABLE_HEAD} ${ORDER_GRID}`}>
                            <div role="columnheader" aria-label="Επιλογή">
                                <CircularSelectButton
                                    selected={selectAllState === 'all'}
                                    someSelected={selectAllState === 'some'}
                                    onToggle={() => setMultiSelectIds((prev) => selectVisibleIds(prev, filteredOrders))}
                                    title={selectAllState === 'all' ? 'Αποεπιλογή όλων' : 'Επιλογή όλων'}
                                />
                            </div>
                            <div role="columnheader">Κωδικός</div>
                            <div role="columnheader">Πελάτης</div>
                            <div role="columnheader" className={ORDER_CELL_MEDIUM}>Ημερομηνία</div>
                            <div role="columnheader" className={`text-right ${ORDER_CELL_MEDIUM}`}>Τεμάχια</div>
                            <div role="columnheader" className="text-right">Καθαρή αξία</div>
                            <div role="columnheader">Κατάσταση</div>
                            <div role="columnheader" className="hidden @min-[76rem]:block">Πρόοδος</div>
                            <div role="columnheader" className="text-right">Ενέργειες</div>
                        </div>
                        <div role="rowgroup" style={{ height: `${ordersRowVirtualizer.getTotalSize()}px`, position: 'relative', width: '100%' }}>
                            {ordersRowVirtualizer.getVirtualItems().map((virtualRow) => {
                                const order = filteredOrders[virtualRow.index];
                                const activeVat = order.vat_rate !== undefined ? order.vat_rate : 0.24;
                                const netValue = order.total_price / (1 + activeVat);
                                const orderMeta = orderMetaById.get(order.id);
                                const ready = orderMeta?.isReady || false;
                                const transferIndicators = getOrderTransferIndicators(order.notes);
                                const isSelected = multiSelectIds.has(order.id);
                                const isExpanded = expandedOrderIds.has(order.id);
                                const customerId = isRetailCustomerOrder(order) ? RETAIL_CUSTOMER_ID : order.customer_id;
                                const customer = customerId ? customers?.find(c => c.id === customerId) : undefined;
                                const isConsignment = (order.items || []).some(item => item.fulfillment_mode === 'consignment');
                                const createdLabel = new Date(order.created_at).toLocaleDateString('el-GR');
                                const quantityLabel = formatNumber(getOrderTotalQuantity(order));
                                const showsBreakdown = !ready && order.status !== OrderStatus.Delivered && order.status !== OrderStatus.Cancelled;
                                return (
                                    <div
                                        key={order.id}
                                        ref={ordersRowVirtualizer.measureElement}
                                        data-index={virtualRow.index}
                                        className="absolute left-0 top-0 w-full"
                                        style={{ transform: `translateY(${virtualRow.start}px)` }}
                                    >
                                        <div
                                            role="row"
                                            aria-rowindex={virtualRow.index + 2}
                                            className={`items-center border-b border-slate-100 py-2.5 text-sm transition-colors ${ORDER_GRID} ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                                        >
                                            <div role="cell">
                                                <CircularSelectButton
                                                    selected={isSelected}
                                                    onToggle={() => setMultiSelectIds((prev) => toggleSelectedId(prev, order.id))}
                                                />
                                            </div>
                                            <div role="cell" className="min-w-0">
                                                <div className="truncate font-mono text-[13px] font-semibold text-slate-900" title={order.id}>{order.id}</div>
                                                <div className="text-xs tabular-nums text-slate-500 @min-[58rem]:hidden">{createdLabel} · {quantityLabel} τεμ.</div>
                                                {order.seller_name && (
                                                    <div className="truncate text-xs text-slate-500" title={`Πλασιέ: ${order.seller_name}`}>
                                                        {order.seller_name}
                                                        {order.seller_commission_percent != null && ` · ${formatNumber(order.seller_commission_percent)}%`}
                                                    </div>
                                                )}
                                            </div>
                                            <div role="cell" className="min-w-0">
                                                <div className="font-semibold leading-snug text-slate-900 wrap-anywhere">
                                                    {customer ? (
                                                        <button
                                                            type="button"
                                                            onClick={(e) => { e.stopPropagation(); openOrderCustomer(order, customer); }}
                                                            className="text-left underline-offset-2 hover:underline"
                                                        >
                                                            <OrderCustomerName order={order} />
                                                        </button>
                                                    ) : <OrderCustomerName order={order} />}
                                                </div>
                                                {(transferIndicators.length > 0 || isConsignment || (order.tags?.length ?? 0) > 0) && (
                                                    <div className="mt-1 flex flex-wrap items-center gap-1">
                                                        {transferIndicators.map((indicator) => <TransferTag key={indicator.detail} {...indicator} />)}
                                                        {isConsignment && <ConsignmentBadge compact />}
                                                        {order.tags?.map(t => {
                                                            const c = getTagColor(t, tagColorOverrides);
                                                            return <span key={t} className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-tight ${c.bg} ${c.text}`}>{t}</span>;
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                            <div role="cell" className={`tabular-nums text-slate-600 ${ORDER_CELL_MEDIUM}`}>{createdLabel}</div>
                                            <div role="cell" className={`text-slate-600 ${TABLE_NUMBER} ${ORDER_CELL_MEDIUM}`}>{quantityLabel}</div>
                                            <div role="cell" className={`font-semibold text-slate-900 ${TABLE_NUMBER}`}>{formatCurrency(netValue)}</div>
                                            {/* One stacked cell while space is short, two columns on a wide screen. */}
                                            <div className="flex min-w-0 flex-col gap-1 @min-[76rem]:contents">
                                                <div role="cell">
                                                    <HoverTooltip
                                                        label={getOrderStatusLabel(order.status)}
                                                        hint={canAccessOrderProductionManagement(order.status) ? 'Κλικ: Διαχείριση Παραγωγής' : undefined}
                                                    >
                                                        {canAccessOrderProductionManagement(order.status) ? (
                                                            <button
                                                                type="button"
                                                                onClick={(e) => { e.stopPropagation(); handleSendToProduction(order.id); }}
                                                                aria-label={`${getOrderStatusLabel(order.status)} — Διαχείριση Παραγωγής`}
                                                                className="flex rounded-md transition-shadow hover:ring-2 hover:ring-slate-300"
                                                            >
                                                                <OrderStatusPill status={order.status} />
                                                            </button>
                                                        ) : <OrderStatusPill status={order.status} />}
                                                    </HoverTooltip>
                                                </div>
                                                <div role="cell" className="min-w-0 empty:hidden @min-[76rem]:empty:block">
                                                    {ready && order.status !== OrderStatus.Delivered ? (
                                                        <div className="flex h-5 items-center gap-2" title="Όλα τα τεμάχια είναι έτοιμα">
                                                            <ProgressBar value={100} label="Πρόοδος παραγγελίας" className="min-w-14 flex-1" />
                                                            <span className="min-w-9 text-right text-xs font-medium tabular-nums text-emerald-700">100%</span>
                                                        </div>
                                                    ) : showsBreakdown ? (
                                                        <OrderListProgressBar
                                                            order={order}
                                                            batches={batches}
                                                            ready={ready}
                                                            density="desktop"
                                                            shippedQty={shippedQtyByOrderId.get(order.id)}
                                                            percent={Math.max(0, orderMeta?.readinessPercent ?? 0)}
                                                            expanded={isExpanded}
                                                            onToggleExpanded={() => setExpandedOrderIds((prev) => toggleSelectedId(prev, order.id))}
                                                        />
                                                    ) : null}
                                                </div>
                                            </div>
                                            <div role="cell" className="flex flex-wrap items-center justify-end gap-0.5">
                                                {ready && order.status !== OrderStatus.Delivered && (
                                                    <HoverTooltip label="Έτοιμη 100% · Αποστολή" hint="Κλικ: δημιουργία αποστολής">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => { e.stopPropagation(); void openShipmentModal(order, 'full'); }}
                                                            aria-label="Αποστολή παραγγελίας"
                                                            className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-700 text-white transition-colors hover:bg-emerald-800"
                                                        >
                                                            <Truck size={16} aria-hidden />
                                                        </button>
                                                    </HoverTooltip>
                                                )}
                                                {!ready && orderMeta?.fullyShipped && order.status === OrderStatus.PartiallyDelivered && (
                                                    <HoverTooltip label="Όλα τα τεμάχια απεστάλησαν" hint="Κλικ: ολοκλήρωση παραγγελίας">
                                                        <button
                                                            type="button"
                                                            onClick={(e) => { e.stopPropagation(); void handleMarkOrderDelivered(order); }}
                                                            aria-label="Ολοκλήρωση παραγγελίας"
                                                            className="grid h-8 w-8 place-items-center rounded-lg bg-emerald-700 text-white transition-colors hover:bg-emerald-800"
                                                        >
                                                            <PackageCheck size={16} aria-hidden />
                                                        </button>
                                                    </HoverTooltip>
                                                )}
                                                {order.status === OrderStatus.Pending && (
                                                    quickSendingOrders.has(order.id) ? (
                                                        <span className="grid h-8 w-8 place-items-center text-slate-500" role="status" aria-label="Αποστολή στην παραγωγή…">
                                                            <Spinner size={16} aria-hidden />
                                                        </span>
                                                    ) : (
                                                        <IconButton size="sm" icon={Factory} label="Άμεση αποστολή στην παραγωγή" onClick={(e) => { e.stopPropagation(); handleQuickSendToProduction(order); }} />
                                                    )
                                                )}
                                                <IconButton size="sm" icon={Printer} label="Εκτύπωση εντολών" onClick={() => setPrintModalOrder(order)} />
                                                {activeTab === 'active' && (
                                                    <IconButton size="sm" icon={Archive} label="Αρχειοθέτηση" onClick={() => handleArchiveOrder(order, true)} />
                                                )}
                                                <IconButton size="sm" icon={Settings} label="Διαχείριση" onClick={() => setManagingOrder(order)} />
                                            </div>
                                            {showsBreakdown && isExpanded && (
                                                <div className="col-span-full border-t border-slate-100 pl-8 pt-3 empty:hidden">
                                                    <OrderStageBreakdown order={order} batches={batches} shippedQty={shippedQtyByOrderId.get(order.id)} />
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {managingOrder && (
                <OrderWindow
                    title={<OrderCustomerName order={managingOrder} />}
                    description={(
                        <span className="mt-1 flex flex-wrap items-center gap-2">
                            <span className="font-mono">#{managingOrder.id}</span>
                            <OrderStatusPill status={managingOrder.status} />
                            {managingTransferIndicators.map((indicator) => <TransferTag key={indicator.detail} {...indicator} />)}
                        </span>
                    )}
                    icon={Settings}
                    onClose={() => setManagingOrder(null)}
                    layer="z-50"
                    width="max-w-3xl"
                    bodyClassName="grid items-start gap-5 p-5 md:grid-cols-2"
                >
                    <div className="space-y-5">
                        <WindowActionGroup title="Παραγγελία">
                            <WindowAction icon={Edit} label="Επεξεργασία" onClick={() => { handleEditOrder(managingOrder); setManagingOrder(null); }} />
                            <WindowAction
                                icon={Tag}
                                label="Ετικέτες"
                                hint={managingOrder.tags?.length ? managingOrder.tags.join(', ') : 'Καμία ετικέτα'}
                                opensMore
                                onClick={() => setShowTagsManager(true)}
                            />
                            <WindowAction
                                icon={UserCheck}
                                label="Ανάθεση πλασιέ"
                                hint={managingOrder.seller_name || 'Χωρίς ανάθεση'}
                                opensMore
                                onClick={() => setShowSellerAssignment(true)}
                            />
                        </WindowActionGroup>
                        <WindowActionGroup title="Κατάσταση και αρχείο">
                            <WindowAction
                                icon={managingOrder.is_archived ? ArchiveRestore : Archive}
                                label={managingOrder.is_archived ? 'Ανάκτηση από αρχείο' : 'Αρχειοθέτηση'}
                                onClick={() => handleArchiveOrder(managingOrder, !managingOrder.is_archived)}
                            />
                            {managingOrder.status === OrderStatus.Delivered && (
                                <WindowAction icon={RotateCcw} label="Επαναφορά σε Έτοιμα" onClick={() => handleReopenCompletedOrderToReady(managingOrder)} />
                            )}
                            {managingOrder.status !== OrderStatus.Cancelled && managingOrder.status !== OrderStatus.Delivered && (
                                <WindowAction icon={Ban} tone="danger" label="Ακύρωση παραγγελίας" onClick={() => handleCancelOrder(managingOrder.id)} />
                            )}
                            <WindowAction icon={Trash2} tone="danger" label="Οριστική διαγραφή" onClick={() => handleDeleteOrder(managingOrder.id)} />
                        </WindowActionGroup>
                    </div>
                    <WindowActionGroup title="Παράδοση και παραγωγή">
                        {managingMeta?.isReady && managingOrder.status !== OrderStatus.Delivered && (
                            <WindowAction
                                icon={Truck}
                                tone="success"
                                label="Αποστολή"
                                hint={`${formatNumber(managingShipmentReadiness?.ready_qty ?? 0)} τεμ. έτοιμα`}
                                onClick={() => { void openShipmentModal(managingOrder, 'full'); }}
                            />
                        )}
                        {managingShipmentReadiness?.is_partially_ready && managingOrder.status !== OrderStatus.Delivered && managingOrder.status !== OrderStatus.Cancelled && (
                            <WindowAction
                                icon={Truck}
                                tone="warning"
                                label="Μερική αποστολή"
                                hint={`${formatNumber(managingShipmentReadiness.ready_qty)}/${formatNumber(managingShipmentReadiness.total_qty)} τεμ. έτοιμα`}
                                onClick={() => { void openShipmentModal(managingOrder, 'partial'); }}
                            />
                        )}
                        {!managingMeta?.isReady && managingMeta?.fullyShipped && managingOrder.status === OrderStatus.PartiallyDelivered && (
                            <WindowAction
                                icon={PackageCheck}
                                tone="success"
                                label="Σήμανση «Παραδόθηκε»"
                                hint="Όλα τα τεμάχια έχουν ήδη αποσταλεί"
                                onClick={() => { void handleMarkOrderDelivered(managingOrder); }}
                            />
                        )}
                        <WindowAction icon={Calendar} label="Προγραμματισμός παράδοσης" onClick={() => { onOpenDeliveries?.(managingOrder); setManagingOrder(null); }} />
                        {canOpenManagingOrderProduction && (
                            <WindowAction icon={Factory} label="Διαχείριση παραγωγής" onClick={() => handleSendToProduction(managingOrder.id)} />
                        )}
                        {canTransferManagingOrder && (
                            <WindowAction icon={ArrowRightLeft} label="Μεταφορά υπολοίπου σε άλλη παραγγελία" opensMore onClick={() => setShowTransferModal(true)} />
                        )}
                        {managingOrderLatestShipment && managingOrder.status !== OrderStatus.Cancelled && (
                            <WindowAction icon={RotateCcw} tone="danger" label={`Αναίρεση αποστολής #${formatNumber(managingOrderLatestShipment.shipment_number)}`} onClick={openShipmentUndoFromOrders} />
                        )}
                        {managingOrder.status === OrderStatus.InProduction && (
                            <WindowAction icon={RotateCcw} tone="danger" label="Επαναφορά από παραγωγή" hint="Διαγράφει τις παρτίδες παραγωγής" onClick={() => handleRevertFromProduction(managingOrder.id)} />
                        )}
                    </WindowActionGroup>
                </OrderWindow>
            )}

            {managingOrder && showTagsManager && (
                <OrderWindow
                    title="Ετικέτες"
                    description={<span className="font-mono">#{managingOrder.id}</span>}
                    icon={Tag}
                    onClose={() => setShowTagsManager(false)}
                    width="max-w-xl"
                    bodyClassName="min-h-80 space-y-4 p-5"
                >
                    <div className="flex min-h-7 flex-wrap items-center gap-1.5">
                        {managingOrder.tags?.map(t => {
                            const c = getTagColor(t, tagColorOverrides);
                            return (
                                <span key={t} className={`inline-flex h-7 items-center gap-1 rounded-full pl-3 pr-1 text-xs font-semibold ${c.bg} ${c.text}`}>
                                    {t}
                                    <button type="button" onClick={() => handleRemoveTag(t)} aria-label={`Αφαίρεση ετικέτας ${t}`} title="Αφαίρεση" className="grid h-5 w-5 place-items-center rounded-full transition-colors hover:bg-red-100 hover:text-red-700">
                                        <X size={12} aria-hidden />
                                    </button>
                                </span>
                            );
                        })}
                        {!managingOrder.tags?.length && <span className="text-sm text-slate-500">Καμία ετικέτα.</span>}
                    </div>
                    <div>
                        <div className="flex gap-2">
                            <input
                                value={tagInput}
                                onChange={e => setTagInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleAddTag()}
                                onFocus={() => setTagInputFocused(true)}
                                onBlur={() => setTimeout(() => setTagInputFocused(false), 150)}
                                aria-label="Νέα ετικέτα"
                                placeholder="Προσθήκη ετικέτας (π.χ. 'Έκθεση A')..."
                                className={`h-10 ${INPUT}`}
                            />
                            <Button variant="primary" onClick={handleAddTag} disabled={!tagInput.trim()}>Προσθήκη</Button>
                        </div>
                        {tagInputFocused && tagSuggestions.length > 0 && (
                            <div className="mt-2 overflow-hidden rounded-xl border border-slate-200">
                                <div className="px-3 pb-1 pt-2 text-xs font-semibold text-slate-500">Υπάρχουσες ετικέτες</div>
                                <div className="max-h-44 overflow-y-auto">
                                    {tagSuggestions.map(s => (
                                        <button
                                            key={s}
                                            type="button"
                                            onMouseDown={() => { setTagInput(s); }}
                                            className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-900 transition-colors hover:bg-slate-50"
                                        >
                                            <span className={`h-2 w-2 rounded-full ${getTagColor(s, tagColorOverrides).activeBg}`} aria-hidden />
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </OrderWindow>
            )}

            {managingOrder && showSellerAssignment && (
                <SellerAssignmentModal
                    order={managingOrder}
                    onClose={() => setShowSellerAssignment(false)}
                    onSaved={(updatedOrder) => {
                        setManagingOrder(updatedOrder);
                        queryClient.invalidateQueries({ queryKey: ['orders'] });
                    }}
                />
            )}

            {managingOrder && showTransferModal && (
                <TransferRemainingItemsModal
                    orderA={managingOrder}
                    onClose={() => {
                        setShowTransferModal(false);
                    }}
                    onSuccess={(updatedOrderB) => {
                        setShowTransferModal(false);
                        setManagingOrder(null);
                        // Trigger print for Order B if the parent supports it
                        if (onPrintOrder) onPrintOrder(updatedOrderB);
                    }}
                />
            )}

            {printModalOrder && (
                <PrintOptionsModal
                    order={printModalOrder}
                    onClose={() => { setPrintModalOrder(null); setShowPartSelector(false); }}
                    onPrintOrder={onPrintOrder}
                    onPrintRemainingOrder={onPrintRemainingOrder}
                    onPrintShipment={onPrintShipment}
                    onPrintLabels={onPrintLabels}
                    onPrintAggregated={onPrintAggregated}
                    onPrintPreparation={onPrintPreparation}
                    onPrintTechnician={onPrintTechnician}
                    onPrintAnalytics={onPrintAnalytics}
                    onShowPartSelector={() => setShowPartSelector(true)}
                    products={products}
                    allBatches={enrichedBatches}
                    showToast={showToast}
                />
            )}

            {/* Part Selector Modal - shown when order has multiple shipments */}
            {printModalOrder && showPartSelector && (
                <OrderPartSelectorModal
                    order={printModalOrder}
                    batches={batchesByOrderId.get(printModalOrder.id) || []}
                    products={products}
                    onClose={() => { setPrintModalOrder(null); setShowPartSelector(false); }}
                    onPrintSelected={(selectedBatches) => {
                        if (onPrintPartialOrder) {
                            onPrintPartialOrder(printModalOrder, selectedBatches);
                        } else {
                            onPrintOrder?.(buildPartialOrderFromBatches(printModalOrder, selectedBatches));
                        }
                        setPrintModalOrder(null);
                        setShowPartSelector(false);
                    }}
                    onPrintAll={() => {
                        onPrintOrder?.(printModalOrder);
                        setPrintModalOrder(null);
                        setShowPartSelector(false);
                    }}
                />
            )}

            {productionModalOrder && collections && (
                <ProductionSendModal
                    order={productionModalOrder}
                    products={products}
                    materials={materials}
                    existingBatches={batchesByOrderId.get(productionModalOrder.id) || []}
                    onClose={() => setProductionModalOrder(null)}
                    onOrderUpdated={setProductionModalOrder}
                    collections={collections}
                    userName={profile?.full_name || 'Σύστημα'}
                    onPrintAggregated={onPrintAggregated}
                    onPrintShipment={onPrintShipment}
                    onShipmentRequest={(mode) => {
                        void openShipmentModal(productionModalOrder, mode);
                    }}
                />
            )}

            {shipmentModalOrder && (
                <ShipmentCreationModal
                    order={shipmentModalOrder}
                    batches={enrichedBatches}
                    products={products}
                    deliveryPlanId={null}
                    variant={shipmentModalVariant}
                    userName={profile?.full_name || 'Σύστημα'}
                    onConfirm={handleConfirmShipmentFromOrders}
                    onClose={() => setShipmentModalOrder(null)}
                />
            )}

            {shipmentUndoRequest && (
                <ShipmentUndoConfirmationModal
                    order={shipmentUndoRequest.order}
                    shipment={shipmentUndoRequest.shipment}
                    shipmentItems={shipmentUndoRequest.shipmentItems}
                    isSubmitting={isUndoingShipment}
                    onCancel={() => {
                        if (!isUndoingShipment) setShipmentUndoRequest(null);
                    }}
                    onConfirm={handleConfirmShipmentUndoFromOrders}
                />
            )}

            {skuSearchOpen && (
                <SkuOrderSearchModal
                    onClose={() => setSkuSearchOpen(false)}
                    orders={orders || []}
                    products={products}
                    batches={batches || []}
                    shipments={allShipments || []}
                    shipmentItems={allShipmentItems || []}
                    mobile={false}
                />
            )}

            {viewingCustomer && orders && (
                <CustomerDetailsModal
                    customer={viewingCustomer}
                    orders={viewingRetailClient?.orders
                        ?? (viewingCustomer.id === RETAIL_CUSTOMER_ID ? orders.filter(isRetailCustomerOrder) : orders.filter(o => o.customer_id === viewingCustomer.id))}
                    retailClient={viewingRetailClient ?? undefined}
                    onClose={() => { setViewingCustomer(null); setViewingRetailOrder(null); }}
                    onOpenCustomer={id => { const next = customers?.find(c => c.id === id); if (next) setViewingCustomer(next); }}
                    onUpdate={async (c) => {
                        await ordersRepository.updateCustomer(c.id, c);
                        queryClient.invalidateQueries({ queryKey: ['customers'] });
                        setViewingCustomer(c);
                    }}
                    onDelete={async (id) => {
                        const yes = await confirm({ title: 'Διαγραφή', message: 'Θέλετε να διαγράψετε οριστικά αυτόν τον πελάτη;', isDestructive: true });
                        if (yes) {
                            await ordersRepository.deleteCustomer(id);
                            queryClient.invalidateQueries({ queryKey: ['customers'] });
                            setViewingCustomer(null);
                        }
                    }}
                    onPrintOrder={onPrintOrder}
                />
            )}

            {(multiSelectIds.size > 0 || bulkActions.isProcessing) && (
                <OrderBulkActionBar
                    count={multiSelectIds.size}
                    isProcessing={bulkActions.isProcessing}
                    progressPercent={bulkActions.progressPercent}
                    archiveMode={activeTab === 'archived' ? 'restore' : 'archive'}
                    canCancel={bulkActions.canCancel}
                    onArchive={() => void bulkActions.handleArchive()}
                    onPrint={bulkActions.handlePrint}
                    onTag={() => bulkActions.setTagModalOpen(true)}
                    onSeller={() => bulkActions.setSellerModalOpen(true)}
                    onCancel={() => void bulkActions.handleCancel()}
                    onClear={bulkActions.handleClear}
                />
            )}
            {bulkActions.tagModalOpen && (
                <OrderBulkTagModal
                    count={selectedOrders.length}
                    isProcessing={bulkActions.isProcessing}
                    onClose={() => bulkActions.setTagModalOpen(false)}
                    onSave={(tag) => void bulkActions.handleAddTag(tag)}
                />
            )}
            {bulkActions.sellerModalOpen && (
                <OrderBulkSellerModal
                    count={selectedOrders.length}
                    isProcessing={bulkActions.isProcessing}
                    onClose={() => bulkActions.setSellerModalOpen(false)}
                    onSave={(seller) => void bulkActions.handleAssignSeller(seller)}
                />
            )}
        </div>
    );
}
