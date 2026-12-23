import { useOpenRequest } from '../../features/navigation/openRequest';
import { extractRetailClientFromNotes } from '../../utils/retailNotes';
import OrderCustomerName from '../orders/OrderCustomerName';
import { getOrderCustomerName } from '../../utils/orderCustomer';
import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';

import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { productionKeys, productionRepository } from '../../features/production';
import { api } from '../../lib/supabase';
import { Order, OrderShipment, OrderShipmentItem, OrderStatus, Product, ProductVariant, ProductionBatch, ProductionStage } from '../../types';
import { Archive, ArchiveRestore, ArrowRightLeft, Ban, BarChart3, BookOpen, Calendar, Check, CheckCircle, CheckCircle2, CheckSquare, Clock, Edit, FileText, Flame, Gem, Globe, Hammer, Hash, History, Image as ImageIcon, Layers, Package, PackageCheck, Plus, Printer, Settings, ShoppingCart, SlidersHorizontal, StickyNote, Tag, Trash2, Truck, UserCheck, X } from 'lucide-react';
import MobileSheet from './MobileSheet';
import MobileScreenHeader, { MOBILE_HEADER_SURFACE } from './MobileScreenHeader';
import type { LucideIcon } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { useUI } from '../UIProvider';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import ConsignmentBadge from '../consignments/ConsignmentBadge';
import { getOrderItemProductionStageBreakdown, groupBatchesByShipment, isOrderReady, isOrderReadyForShipment } from '../../utils/orderReadiness';
import { OrderListProgressBar, OrderStageBreakdown } from '../orders/OrderListProgressBar';
import {
  POLISHING_PENDING_PRODUCTION_STAGE_STYLES,
  UNBATCHED_PRODUCTION_STAGE_STYLES,
} from '../orders/orderProductionBarStyles';
import { buildItemIdentityKey } from '../../utils/itemIdentity';
import { useOrdersWithItems } from '../../hooks/api/useOrders';
import { getOrderStatusLabel } from '../../features/orders/statusPresentation';
import { OrderStatusPill } from '../orders/OrderStatusPill';
import { WindowAction, WindowActionGroup } from '../orders/OrderWindow';
import { Button, INPUT, SegmentedControl, StatusPill } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { getTagColor } from '../../features/orders/tagColors';
import { OrdersFilterPanel, OrderFilters, DATE_PRESETS, DEFAULT_FILTERS, countActiveFilters } from '../orders/OrdersFilterPanel';
import { useTagColorOverrides } from '../../hooks/api/useTagColorOverrides';
import { invalidateOrdersAndBatches } from '../../lib/queryInvalidation';
import { withResolvedOrderSeller } from '../../utils/orderSeller';
import { PRODUCTION_STAGE_COLORS, getProductionStageLabel } from '../../utils/deliveryLabels';
import { buildOrderLabelPrintItems, buildSyntheticAggregatedBatches, buildOrderRevisions, getShipmentPrintDecision, orderMatchesSearch, canOfferRemainingTransfer } from '../../features/orders';
import DebouncedSearchInput from '../orders/DebouncedSearchInput';
import { CircularSelectButton } from '../orders/CircularSelectButton';
import { OrderBulkActionBar } from '../orders/OrderBulkActionBar';
import { OrderBulkTagModal } from '../orders/OrderBulkTagModal';
import { OrderBulkSellerModal } from '../orders/OrderBulkSellerModal';
import { getSelectAllState, pruneSelectedIds, selectedOrdersFromIds, selectVisibleIds, toggleSelectedId } from '../../features/orders/bulkSelection';
import { useOrderBulkActions } from '../../hooks/useOrderBulkActions';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { SellerPicker } from '../OrderBuilder/SellerPicker';
import { useSellers } from '../../hooks/api/useSellers';
import SkuOrderSearchModal from '../orders/SkuOrderSearchModal';
import ShipmentSelectorModal from '../ShipmentSelectorModal';
import { useAllShipmentItems, useAllShipments } from '../../hooks/api/useOrders';
import TransferRemainingItemsModal from '../TransferRemainingItemsModal';
import IliosLoader from '../ui/IliosLoader';

const STAGE_ICON_MAP: Record<ProductionStage, LucideIcon> = {
    [ProductionStage.AwaitingDelivery]: Globe,
    [ProductionStage.Waxing]: Package,
    [ProductionStage.Casting]: Flame,
    [ProductionStage.Setting]: Gem,
    [ProductionStage.Polishing]: Hammer,
    [ProductionStage.Assembly]: Layers,
    [ProductionStage.Labeling]: Tag,
    [ProductionStage.Ready]: CheckCircle2,
};

/** Where some pieces of a line are. The stage colours are the ones of the production board. */
const StageBadge: React.FC<{ stage: ProductionStage; quantity: number; pendingDispatch?: boolean }> = ({ stage, quantity, pendingDispatch }) => {
    const Icon = STAGE_ICON_MAP[stage];
    const isPendingPolishing = stage === ProductionStage.Polishing && pendingDispatch === true;
    const stageColors = isPendingPolishing
        ? POLISHING_PENDING_PRODUCTION_STAGE_STYLES
        : (PRODUCTION_STAGE_COLORS[stage] ?? PRODUCTION_STAGE_COLORS[ProductionStage.Waxing]);
    const label = stage === ProductionStage.Polishing
        ? (pendingDispatch ? 'Τεχν. • Αναμονή' : 'Τεχν. • Στον Τεχν.')
        : getProductionStageLabel(stage);

    return (
        <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${stageColors.bg} ${stageColors.text}`}>
            <Icon size={12} aria-hidden />
            <span className="font-semibold tabular-nums">{formatNumber(quantity)}</span>
            {label}
        </span>
    );
};

const UnbatchedBadge: React.FC<{ quantity: number }> = ({ quantity }) => (
    <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-medium ${UNBATCHED_PRODUCTION_STAGE_STYLES.bg} ${UNBATCHED_PRODUCTION_STAGE_STYLES.text}`}>
        <Clock size={12} aria-hidden />
        <span className="font-semibold tabular-nums">{formatNumber(quantity)}</span>
        Χωρίς παρτίδα παραγωγής
    </span>
);

/** Customer and number under the title of every window of an order. */
const OrderLine: React.FC<{ order: Order }> = ({ order }) => (
    <span className="flex min-w-0 items-center gap-1.5">
        <span className="min-w-0"><OrderCustomerName order={order} /></span>
        <span className="shrink-0 font-mono">#{order.id.slice(-6)}</span>
    </span>
);

const OrderPartSelectorSheet: React.FC<{
    order: Order;
    batches: ProductionBatch[];
    onBack: () => void;
    onClose: () => void;
    onConfirm: (selectedBatches: ProductionBatch[]) => void;
    onPrintAll: () => void;
}> = ({ order, batches, onBack, onClose, onConfirm, onPrintAll }) => {
    const shipments = useMemo(() => groupBatchesByShipment(batches), [batches]);
    const [selectedShipments, setSelectedShipments] = useState<Set<string>>(() => new Set(shipments.map(([key]) => key)));

    React.useEffect(() => {
        setSelectedShipments(new Set(shipments.map(([key]) => key)));
    }, [shipments]);

    const selectedBatches = useMemo(
        () => shipments.filter(([key]) => selectedShipments.has(key)).flatMap(([, grouped]) => grouped),
        [shipments, selectedShipments]
    );

    return (
        <MobileSheet
            title="Μερική εκτύπωση παραγγελίας"
            description={<OrderLine order={order} />}
            icon={Printer}
            onClose={onClose}
            layer="z-120"
            bodyClassName="space-y-3 p-4"
            footer={(
                <div className="w-full space-y-2">
                    <Button variant="primary" size="lg" icon={Printer} onClick={() => onConfirm(selectedBatches)} disabled={selectedBatches.length === 0} className="w-full px-3! text-sm!">
                        Εκτύπωση επιλεγμένων ({formatNumber(selectedBatches.reduce((sum, batch) => sum + batch.quantity, 0))} τεμ.)
                    </Button>
                    <div className="grid grid-cols-2 gap-2">
                        <Button onClick={onBack} className="h-11">Πίσω</Button>
                        <Button onClick={onPrintAll} className="h-11">Όλη η παραγγελία</Button>
                    </div>
                </div>
            )}
        >
                <p className="text-sm text-slate-600">
                    Η παραγγελία έχει χωριστεί σε {formatNumber(shipments.length)} τμήματα παραγωγής. Επιλέξτε ποια θα περιληφθούν στο παραστατικό.
                </p>
                <div className="grid grid-cols-2 gap-2">
                    <Button onClick={() => setSelectedShipments(new Set(shipments.map(([key]) => key)))} className="h-11">Επιλογή όλων</Button>
                    <Button onClick={() => setSelectedShipments(new Set())} className="h-11">Καμία επιλογή</Button>
                </div>

                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
                    {shipments.map(([shipmentKey, shipmentBatches]) => {
                        const selected = selectedShipments.has(shipmentKey);
                        const totalQuantity = shipmentBatches.reduce((sum, batch) => sum + batch.quantity, 0);
                        const label = new Date(shipmentKey).toLocaleString('el-GR', {
                            day: '2-digit',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                        });

                        return (
                            <button
                                key={shipmentKey}
                                onClick={() => {
                                    setSelectedShipments((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(shipmentKey)) next.delete(shipmentKey);
                                        else next.add(shipmentKey);
                                        return next;
                                    });
                                }}
                                type="button"
                                aria-pressed={selected}
                                className={`flex w-full items-start gap-3 px-4 py-3 text-left transition-colors ${selected ? 'bg-laurel-50' : 'bg-white active:bg-slate-50'}`}
                            >
                                <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-md border ${selected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden>
                                    {selected ? <Check size={13} strokeWidth={3} /> : null}
                                </span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm font-semibold text-slate-900">{label}</span>
                                    <span className="block text-xs text-slate-500">
                                        {formatCount(shipmentBatches.length, 'παρτίδα', 'παρτίδες')} · {formatNumber(totalQuantity)} τεμ.
                                    </span>
                                    <span className="mt-1 block text-xs text-slate-600">
                                        {shipmentBatches.slice(0, 6).map((batch) => `${batch.sku}${batch.variant_suffix || ''} ×${formatNumber(batch.quantity)}`).join(' · ')}
                                        {shipmentBatches.length > 6 ? ` · +${formatNumber(shipmentBatches.length - 6)} ακόμη` : ''}
                                    </span>
                                </span>
                            </button>
                        );
                    })}
                </div>
        </MobileSheet>
    );
};

const OrderPrintSheet: React.FC<{
    order: Order;
    products: Product[];
    batches?: ProductionBatch[] | null;
    showToast: (message: string, type?: 'success' | 'error' | 'info') => void;
    onClose: () => void;
    onPrintOrder?: (order: Order) => void;
    onPrintRemainingOrder?: (order: Order) => void;
    onPrintShipment?: (payload: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, format?: 'standard' | 'simple' | 'retail' }[]) => void;
    onPrintAggregated?: (batches: ProductionBatch[], orderDetails?: { orderId: string; customerName: string }) => void;
    onPrintPreparation?: (batches: ProductionBatch[]) => void;
    onPrintTechnician?: (batches: ProductionBatch[]) => void;
    onPrintAnalytics?: (order: Order) => void;
    onPrintPartialOrder?: (order: Order, selectedBatches: ProductionBatch[]) => void;
    onPrintShipments?: (payloads: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }>) => void;
}> = ({
    order,
    products,
    batches,
    showToast,
    onClose,
    onPrintOrder,
    onPrintRemainingOrder,
    onPrintShipment,
    onPrintLabels,
    onPrintAggregated,
    onPrintPreparation,
    onPrintTechnician,
    onPrintAnalytics,
    onPrintPartialOrder,
    onPrintShipments,
}) => {
    const [showPartSelector, setShowPartSelector] = useState(false);
    const [showVersionSelector, setShowVersionSelector] = useState(false);
    const [showShipmentSelector, setShowShipmentSelector] = useState(false);
    const shipmentsQuery = useQuery({
        queryKey: ['order-shipments', order.id],
        queryFn: () => api.getShipmentsForOrder(order.id),
        enabled: !!order.id,
    });

    const orderBatches = useMemo(() => (batches || []).filter((batch) => batch.order_id === order.id), [batches, order.id]);
    const shipments = useMemo(() => groupBatchesByShipment(orderBatches), [orderBatches]);
    const hasMultipleShipments = shipments.length > 1;
    const shipmentPrintDecision = useMemo(() => getShipmentPrintDecision(order, shipmentsQuery.data), [order, shipmentsQuery.data]);
    const latestShipmentData = shipmentPrintDecision.latestShipmentData;
    const shipmentPrintPayloads = shipmentPrintDecision.shipmentPrintPayloads;
    const orderRevisions = useMemo(() => buildOrderRevisions(order), [order]);
    const shouldOfferShipmentPrint = shipmentPrintDecision.kind === 'single_partial' || shipmentPrintDecision.kind === 'multi_part';
    const hasMultiShipments = shipmentPrintDecision.kind === 'multi_part';

    const handlePrintLabelsAction = () => {
        const itemsToPrint = buildOrderLabelPrintItems(order, products);
        if (itemsToPrint.length === 0) {
            showToast('Δεν βρέθηκαν είδη για εκτύπωση ετικετών.', 'info');
            return;
        }
        onPrintLabels?.(itemsToPrint);
        showToast(`Στάλθηκαν ${formatNumber(itemsToPrint.reduce((sum, item) => sum + item.quantity, 0))} τεμάχια για εκτύπωση ετικετών.`, 'success');
        onClose();
    };

    const handleProductionSheet = (type: 'aggregated' | 'preparation' | 'technician') => {
        if (type === 'aggregated' && orderBatches.length === 0) {
            const syntheticBatches = buildSyntheticAggregatedBatches(order);
            if (syntheticBatches.length === 0) {
                showToast('Η παραγγελία δεν έχει είδη για εκτύπωση.', 'info');
                return;
            }
            onPrintAggregated?.(syntheticBatches, { orderId: order.id, customerName: getOrderCustomerName(order) });
            onClose();
            return;
        }

        if (orderBatches.length === 0) {
            showToast('Η παραγγελία δεν έχει σταλεί ακόμη στην παραγωγή.', 'info');
            return;
        }

        if (type === 'aggregated') onPrintAggregated?.(orderBatches, { orderId: order.id, customerName: getOrderCustomerName(order) });
        if (type === 'preparation') onPrintPreparation?.(orderBatches);
        if (type === 'technician') onPrintTechnician?.(orderBatches);
        onClose();
    };

    if (showPartSelector) {
        return (
            <OrderPartSelectorSheet
                order={order}
                batches={orderBatches}
                onBack={() => setShowPartSelector(false)}
                onClose={onClose}
                onConfirm={(selectedBatches) => {
                    onPrintPartialOrder?.(order, selectedBatches);
                    onClose();
                }}
                onPrintAll={() => {
                    onPrintOrder?.(order);
                    onClose();
                }}
            />
        );
    }

    if (showVersionSelector && orderRevisions.length > 0) {
        return (
            <MobileSheet
                title="Εκδόσεις παραστατικού"
                description={`${formatNumber(orderRevisions.length)} εκδόσεις λόγω αλλαγών τιμών`}
                icon={History}
                onClose={() => setShowVersionSelector(false)}
                layer="z-120"
                bodyClassName="p-4"
            >
                    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
                        {orderRevisions.map((rev) => {
                            const isCurrent = rev.revisionNumber === orderRevisions.length;
                            const revisionSuffix = rev.revisionNumber === 1 ? '' : `/${rev.revisionNumber}`;
                            return (
                                <button
                                    key={rev.revisionNumber}
                                    onClick={() => {
                                        const printOrder = {
                                            ...rev.order,
                                            _revisionSuffix: revisionSuffix,
                                        };
                                        onPrintOrder?.(printOrder as Order);
                                        setShowVersionSelector(false);
                                        onClose();
                                    }}
                                    type="button"
                                    className={`flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${isCurrent ? 'bg-laurel-50' : 'bg-white active:bg-slate-50'}`}
                                >
                                    <span className="min-w-0">
                                        <span className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                                            {rev.label}
                                            {isCurrent && <StatusPill tone="brand">Τρέχουσα</StatusPill>}
                                        </span>
                                        <span className="mt-0.5 block text-xs text-slate-500">
                                            {rev.timestamp ? new Date(rev.timestamp).toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''}
                                        </span>
                                    </span>
                                    <span className="shrink-0 text-right tabular-nums">
                                        <span className="block text-sm font-semibold text-slate-900">{formatDecimal(rev.order.total_price, 2)}€</span>
                                        {rev.totalDiff !== null && rev.totalDiff !== 0 && (
                                            <span className={`block text-xs font-medium ${rev.totalDiff > 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                                                {rev.totalDiff > 0 ? '+' : ''}{formatDecimal(rev.totalDiff, 2)}€
                                            </span>
                                        )}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
            </MobileSheet>
        );
    }

    return (
        <>
        <MobileSheet
            title="Επιλογές εκτύπωσης"
            description={<OrderLine order={order} />}
            icon={Printer}
            onClose={onClose}
            layer="z-120"
            bodyClassName="space-y-4 p-4"
        >
                {shipmentsQuery.isLoading && (
                    <p className="text-sm text-slate-500" role="status">Έλεγχος μερικών αποστολών...</p>
                )}

                {shouldOfferShipmentPrint && (
                    <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900">
                        {hasMultiShipments
                            ? `Η παραγγελία έχει ${formatNumber(shipmentPrintPayloads.length)} αποστολές. Μπορείτε να επιλέξετε μία, όλες ή καμία.`
                            : `Η παραγγελία έχει ήδη αποστολή #${formatNumber(shipmentPrintPayloads[0].shipment.shipment_number)}. Μπορείτε να εκτυπώσετε το παραστατικό της ή μόνο τα υπόλοιπα.`}
                    </p>
                )}

                <WindowActionGroup title="Παραστατικά">
                    <WindowAction
                        icon={Printer}
                        label={hasMultipleShipments ? 'Εκτύπωση παραγγελίας / τμημάτων' : 'Ολόκληρη παραγγελία'}
                        hint={hasMultipleShipments ? 'Όλη η παραγγελία ή μόνο συγκεκριμένα τμήματα' : undefined}
                        badge={orderRevisions.length > 0 && !hasMultipleShipments ? <StatusPill>{formatNumber(orderRevisions.length)} εκδ.</StatusPill> : undefined}
                        opensMore={hasMultipleShipments || orderRevisions.length > 0}
                        onClick={() => {
                            if (hasMultipleShipments && onPrintPartialOrder) {
                                setShowPartSelector(true);
                                return;
                            }
                            if (orderRevisions.length > 0) {
                                setShowVersionSelector(true);
                                return;
                            }
                            onPrintOrder?.(order);
                            onClose();
                        }}
                    />
                    {shouldOfferShipmentPrint && (
                        <WindowAction
                            icon={Truck}
                            tone="warning"
                            label={hasMultiShipments ? 'Επιλογή μερικής αποστολής' : 'Μερική αποστολή'}
                            hint={hasMultiShipments
                                ? `${formatNumber(shipmentsQuery.data!.shipments.length)} αποστολές — επιλέξτε ποια να εκτυπώσετε`
                                : `Μόνο τα είδη της αποστολής #${formatNumber(shipmentPrintPayloads[0].shipment.shipment_number)}`}
                            opensMore={hasMultiShipments}
                            onClick={() => {
                                if (hasMultiShipments) {
                                    setShowShipmentSelector(true);
                                    return;
                                }
                                onPrintShipment?.(shipmentPrintPayloads[0]);
                                onClose();
                            }}
                        />
                    )}
                    {latestShipmentData && (
                        <WindowAction
                            icon={PackageCheck}
                            label="Υπόλοιπα είδη"
                            hint="Μόνο όσα είδη δεν έχουν σταλεί ακόμη"
                            onClick={() => {
                                onPrintRemainingOrder?.(latestShipmentData.remainingOrder);
                                onClose();
                            }}
                        />
                    )}
                    <WindowAction icon={Tag} label="Ετικέτες παραγγελίας" hint="Για όλα τα είδη της παραγγελίας" onClick={handlePrintLabelsAction} disabled={!onPrintLabels} />
                    <WindowAction
                        icon={BarChart3}
                        label="Οικονομική αναφορά"
                        onClick={() => {
                            onPrintAnalytics?.(order);
                            onClose();
                        }}
                        disabled={!onPrintAnalytics}
                    />
                </WindowActionGroup>

                <WindowActionGroup title="Παραγωγή">
                    <WindowAction icon={FileText} label="Συγκεντρωτική παραγωγής" onClick={() => handleProductionSheet('aggregated')} disabled={!onPrintAggregated} />
                    <WindowAction icon={BookOpen} label="Φύλλο προετοιμασίας" hint="Για κερί και χύτευση" onClick={() => handleProductionSheet('preparation')} disabled={!onPrintPreparation} />
                    <WindowAction icon={Hammer} label="Φύλλο τεχνίτη" onClick={() => handleProductionSheet('technician')} disabled={!onPrintTechnician} />
                </WindowActionGroup>
        </MobileSheet>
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
                onSelectMultiple={onPrintShipments ? (payloads) => {
                    onPrintShipments(payloads);
                    setShowShipmentSelector(false);
                    onClose();
                } : undefined}
            />
        )}
        </>
    );
};

/** One order in the list: who, how much, in what state. Everything else opens with a tap. */
const OrderRow: React.FC<{
    order: Order;
    batches?: ProductionBatch[] | null;
    isReady: boolean;
    shippedQty?: number;
    tagColorOverrides: Record<string, number>;
    isSelected: boolean;
    onToggleSelect: () => void;
    onOpen: () => void;
}> = ({ order, batches, isReady, shippedQty, tagColorOverrides, isSelected, onToggleSelect, onOpen }) => {
    const isCancelled = order.status === OrderStatus.Cancelled;
    const isDelivered = order.status === OrderStatus.Delivered;
    const activeVat = order.vat_rate !== undefined ? order.vat_rate : 0.24;
    const netValue = order.total_price / (1 + activeVat);
    const showReady = isReady && order.status !== OrderStatus.Ready && !isDelivered && !isCancelled;
    const isConsignment = (order.items || []).some(item => item.fulfillment_mode === 'consignment');

    return (
        <div className={`flex ${isSelected ? 'bg-laurel-50' : 'bg-white'}`}>
            {/* The whole strip selects, so a thumb does not open the order by mistake. */}
            <div className="flex w-12 shrink-0 cursor-pointer justify-center pt-3.5" onClick={onToggleSelect}>
                <CircularSelectButton selected={isSelected} onToggle={onToggleSelect} />
            </div>
            <button type="button" onClick={onOpen} className={`min-w-0 flex-1 py-3 pr-4 text-left transition-colors ${isSelected ? '' : 'active:bg-slate-50'}`}>
                <span className="flex items-center justify-between gap-3">
                    <span className={`min-w-0 text-base font-semibold ${isCancelled ? 'text-slate-500' : 'text-slate-900'}`}><OrderCustomerName order={order} /></span>
                    <span className={`shrink-0 text-base font-semibold tabular-nums ${isCancelled ? 'text-slate-500 line-through' : 'text-slate-900'}`}>{formatCurrency(netValue)}</span>
                </span>
                <span className="mt-1 flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-xs text-slate-500">
                        <span className="font-mono">#{order.id.slice(-6)}</span> · {new Date(order.created_at).toLocaleDateString('el-GR')} · {formatCount(order.items.length, 'είδος', 'είδη')}
                    </span>
                    <OrderStatusPill status={order.status} />
                </span>
                {!isReady && (
                    <span className="mt-1.5 block empty:hidden">
                        <OrderListProgressBar order={order} batches={batches} ready={isReady} density="mobile" shippedQty={shippedQty} />
                    </span>
                )}
                {(showReady || isConsignment || (order.tags?.length ?? 0) > 0 || order.seller_name) && (
                    <span className="mt-1.5 flex flex-wrap items-center gap-1">
                        {showReady && <StatusPill tone="success" icon={CheckCircle}>Έτοιμη για παράδοση</StatusPill>}
                        {isConsignment && <ConsignmentBadge compact />}
                        {order.tags?.map(t => {
                            const c = getTagColor(t, tagColorOverrides);
                            return <span key={t} className={`rounded-md px-1.5 py-0.5 text-xs font-medium leading-tight ${c.bg} ${c.text}`}>{t}</span>;
                        })}
                        {order.seller_name && <span className="text-xs text-slate-500">Πλασιέ: {order.seller_name}</span>}
                    </span>
                )}
            </button>
        </div>
    );
};

const SheetAction: React.FC<{ icon: LucideIcon; label: string; onClick: () => void }> = ({ icon: Icon, label, onClick }) => (
    <button type="button" onClick={onClick} className="flex h-14 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl text-slate-800 transition-colors active:bg-slate-200/60">
        <Icon size={20} strokeWidth={1.75} className="text-slate-600" aria-hidden />
        <span className="text-xs font-semibold leading-none">{label}</span>
    </button>
);

/** An open order: its lines and where they are, with the actions fixed under the thumb. */
const OrderDetailSheet: React.FC<{
    order: Order;
    products: Product[];
    batches?: ProductionBatch[] | null;
    isReady: boolean;
    shippedQty?: number;
    onClose: () => void;
    onEdit: (o: Order) => void;
    onManage: (o: Order) => void;
    onComplete: (o: Order) => void;
    onPrint: (o: Order) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, format?: 'standard' | 'simple' | 'retail' }[]) => void;
}> = ({ order, products, batches, isReady, shippedQty, onClose, onEdit, onManage, onComplete, onPrint, onPrintLabels }) => {
    const orderBatches = useMemo(() => batches ?? [], [batches]);
    const itemStageBreakdownByKey = useMemo(() => {
        return new Map(
            order.items.map((item) => [
                buildItemIdentityKey(item),
                getOrderItemProductionStageBreakdown(item, orderBatches),
            ])
        );
    }, [order.items, orderBatches]);

    const handlePrintLabels = () => {
        if (!onPrintLabels) return;
        const itemsToPrint: any[] = [];
        for (const item of order.items) {
            const product = products.find(p => p.sku === item.sku);
            if (product) {
                const variant = product.variants?.find(v => v.suffix === item.variant_suffix);
                itemsToPrint.push({
                    product,
                    variant,
                    quantity: item.quantity,
                    size: item.size_info,
                    format: 'standard'
                });
            }
        }
        if (itemsToPrint.length > 0) {
            onPrintLabels(itemsToPrint);
        }
    };

    const isCancelled = order.status === OrderStatus.Cancelled;
    const isDelivered = order.status === OrderStatus.Delivered;
    const activeVat = order.vat_rate !== undefined ? order.vat_rate : 0.24;
    const netValue = order.total_price / (1 + activeVat);
    const notes = extractRetailClientFromNotes(order.notes).cleanNotes;

    return (
        <MobileSheet
            title={<OrderCustomerName order={order} />}
            description={<><span className="font-mono">#{order.id.slice(-6)}</span> · {new Date(order.created_at).toLocaleDateString('el-GR')}</>}
            onClose={onClose}
            layer="z-60"
            bodyClassName="px-4 pb-4"
            footer={(
                <div className="w-full">
                    <div className="flex gap-1">
                        <SheetAction icon={Settings} label="Διαχείριση" onClick={() => onManage(order)} />
                        {onPrintLabels && <SheetAction icon={Tag} label="Ετικέτες" onClick={handlePrintLabels} />}
                        <SheetAction icon={Printer} label="Εκτύπωση" onClick={() => onPrint(order)} />
                        <SheetAction icon={Edit} label="Επεξεργασία" onClick={() => onEdit(order)} />
                    </div>
                    {isReady && !isDelivered && !isCancelled && (
                        <Button variant="primary" size="lg" icon={CheckSquare} onClick={() => onComplete(order)} className="mt-2 w-full">Ολοκλήρωση</Button>
                    )}
                </div>
            )}
        >
            <div className="flex items-center justify-between gap-3 py-3">
                <OrderStatusPill status={order.status} />
                <p className="text-right">
                    <span className="text-xl font-semibold tabular-nums text-slate-900">{formatCurrency(netValue)}</span>
                    <span className="block text-xs text-slate-500">χωρίς ΦΠΑ</span>
                </p>
            </div>
            {order.seller_name && (
                <p className="pb-3 text-sm text-slate-600">Πλασιέ: {order.seller_name}{order.seller_commission_percent != null ? ` (${order.seller_commission_percent}%)` : ''}</p>
            )}
            {notes && (
                <p className="mb-3 flex gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
                    <StickyNote size={16} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
                    <span className="min-w-0 wrap-break-word">{notes}</span>
                </p>
            )}
            {(order.status === OrderStatus.InProduction || order.status === OrderStatus.PartiallyDelivered) && (
                <div className="border-t border-slate-100 py-3 empty:hidden">
                    <OrderStageBreakdown order={order} batches={batches} shippedQty={shippedQty} />
                </div>
            )}

            <div className="divide-y divide-slate-100 border-t border-slate-100">
                {order.items.map((item, idx) => {
                    const product = products.find(p => p.sku === item.sku);
                    const itemStageBreakdown = itemStageBreakdownByKey.get(buildItemIdentityKey(item)) || [];
                    const isSP = isSpecialCreationSku(item.sku);
                    return (
                        <div key={idx} className="flex gap-3 py-3">
                            <div className={`grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg ${isSP ? 'bg-violet-100' : 'bg-slate-100'}`}>
                                {isSP ? (
                                    <span className="text-xs font-semibold text-violet-700">SP</span>
                                ) : product?.image_url ? (
                                    <img src={product.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
                                ) : (
                                    <ImageIcon size={18} className="text-slate-400" aria-hidden />
                                )}
                            </div>
                            <div className="min-w-0 flex-1">
                                <div className="flex items-baseline justify-between gap-3">
                                    <SkuColorizedText sku={item.sku} suffix={item.variant_suffix} gender={product?.gender} className="min-w-0 wrap-break-word text-base font-semibold" masterClassName={isSP ? 'text-violet-900' : 'text-slate-800'} />
                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(item.price_at_order * item.quantity)}</span>
                                </div>
                                <p className="text-sm tabular-nums text-slate-600">
                                    <span className="font-semibold text-slate-900">{formatNumber(item.quantity)} τεμ.</span>
                                    {item.size_info ? ` · Μέγεθος ${item.size_info}` : ''}
                                </p>
                                <SpecialCreationNote sku={item.sku} note={item.notes} compact className="mt-1" />
                                {item.notes && !isSP && (
                                    <p className="mt-0.5 flex items-start gap-1 text-xs text-slate-600">
                                        <StickyNote size={12} className="mt-0.5 shrink-0" aria-hidden />{item.notes}
                                    </p>
                                )}
                                {order.status === OrderStatus.InProduction && (
                                    itemStageBreakdown.length > 0 ? (
                                        <div className="mt-1.5 flex flex-wrap gap-1">
                                            {itemStageBreakdown.map((entry, stageIndex) => (
                                                entry.kind === 'stage' ? (
                                                    <StageBadge key={`${entry.stage}-${entry.pendingDispatch}-${stageIndex}`} stage={entry.stage} quantity={entry.quantity} pendingDispatch={entry.pendingDispatch} />
                                                ) : (
                                                    <UnbatchedBadge key={`unbatched-${stageIndex}`} quantity={entry.quantity} />
                                                )
                                            ))}
                                        </div>
                                    ) : (
                                        <p className="mt-1 text-xs text-slate-500">Χωρίς ενεργή παρτίδα παραγωγής ακόμη.</p>
                                    )
                                )}
                            </div>
                        </div>
                    );
                })}
            </div>
        </MobileSheet>
    );
};

/** A filter in use; a tap removes it. */
const AppliedFilter: React.FC<{ label: string; dot?: string; onRemove: () => void }> = ({ label, dot, onRemove }) => (
    <button type="button" onClick={onRemove} aria-label={`Αφαίρεση φίλτρου ${label}`} className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-slate-200 bg-white pl-3 pr-2 text-xs font-semibold text-slate-700 active:bg-slate-100">
        {dot ? <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden /> : null}
        {label}
        <X size={14} className="text-slate-500" aria-hidden />
    </button>
);

interface MobileOrdersProps {
    onCreate?: () => void;
    onEdit?: (order: Order) => void;
    onPrint?: (order: Order) => void;
    onPrintRemainingOrder?: (order: Order) => void;
    onPrintShipment?: (payload: { order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }) => void;
    onPrintShipments?: (payloads: Array<{ order: Order; shipment: OrderShipment; shipmentItems: OrderShipmentItem[] }>) => void;
    onPrintLabels?: (items: { product: Product; variant?: ProductVariant; quantity: number, format?: 'standard' | 'simple' | 'retail' }[]) => void;
    onPrintAggregated?: (batches: ProductionBatch[], orderDetails?: { orderId: string; customerName: string }) => void;
    onPrintPreparation?: (batches: ProductionBatch[]) => void;
    onPrintTechnician?: (batches: ProductionBatch[]) => void;
    onPrintAnalytics?: (order: Order) => void;
    onPrintPartialOrder?: (order: Order, selectedBatches: ProductionBatch[]) => void;
    products?: Product[];
    onOpenDeliveries?: (order: Order) => void;
    onPrintOrders?: (orders: Order[]) => void;
}

export default function MobileOrders({
    onCreate,
    onEdit,
    onPrint,
    onPrintRemainingOrder,
    onPrintShipment,
    onPrintShipments,
    onPrintLabels,
    onPrintAggregated,
    onPrintPreparation,
    onPrintTechnician,
    onPrintAnalytics,
    onPrintPartialOrder,
    products = [],
    onOpenDeliveries,
    onPrintOrders,
}: MobileOrdersProps) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: orders, isLoading } = useOrdersWithItems();
    const { data: batches } = useQuery({
        queryKey: productionKeys.batches(),
        queryFn: productionRepository.getProductionBatches,
    });
    const { data: allShipments } = useAllShipments();
    const { data: allShipmentItems } = useAllShipmentItems();
    const { overrides: tagColorOverrides, changeTagColor: handleChangeTagColor } = useTagColorOverrides();

    const shipmentItemsByOrderId = useMemo(() => {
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
    const shippedQtyByOrderId = useMemo(() => {
        const map = new Map<string, number>();
        shipmentItemsByOrderId.forEach((items, orderId) => {
            map.set(orderId, items.reduce((sum, item) => sum + item.quantity, 0));
        });
        return map;
    }, [shipmentItemsByOrderId]);

    const [activeTab, setActiveTab] = useState<'active' | 'archived'>('active');
    const [multiSelectIds, setMultiSelectIds] = useState<Set<string>>(new Set());
    const [filters, setFilters] = useState<OrderFilters>(DEFAULT_FILTERS);
    const [searchFilter, setSearchFilter] = useState('');
    const handleSearchFilterChange = useCallback((value: string) => setSearchFilter(value), []);
    const [openOrderId, setOpenOrderId] = useState<string | null>(null);
    useOpenRequest('order', !!orders, ({ id }) => setOpenOrderId(id));
    const [managingOrder, setManagingOrder] = useState<Order | null>(null);
    const [printModalOrder, setPrintModalOrder] = useState<Order | null>(null);
    const [tagInput, setTagInput] = useState('');
    const [filtersSheetOpen, setFiltersSheetOpen] = useState(false);
    const [skuSearchOpen, setSkuSearchOpen] = useState(false);
    const [transferOrder, setTransferOrder] = useState<Order | null>(null);
    const [sellerAssignOrder, setSellerAssignOrder] = useState<Order | null>(null);
    const [assignSellerId, setAssignSellerId] = useState<string | null>(null);
    const [assignSellerName, setAssignSellerName] = useState<string | null>(null);
    const [assignCommission, setAssignCommission] = useState<number | undefined>(undefined);
    const { data: sellers } = useSellers();

    const allTags = useMemo(() => {
        if (!orders) return [];
        const tagSet = new Set<string>();
        orders.forEach(o => o.tags?.forEach(t => tagSet.add(t)));
        return Array.from(tagSet).sort((a, b) => a.localeCompare(b, 'el'));
    }, [orders]);

    const allSellers = useMemo(() => {
        if (!orders) return [];
        const sellerSet = new Set<string>();
        orders.forEach(o => { if (o.seller_name) sellerSet.add(o.seller_name); });
        return Array.from(sellerSet).sort((a, b) => a.localeCompare(b, 'el'));
    }, [orders]);

    const batchesByOrderId = useMemo(() => {
        const map = new Map<string, NonNullable<typeof batches>>();
        (batches ?? []).forEach((batch) => {
            if (!batch.order_id) return;
            const existing = map.get(batch.order_id);
            if (existing) existing.push(batch);
            else map.set(batch.order_id, [batch]);
        });
        return map;
    }, [batches]);

    const filteredOrders = useMemo(() => {
        if (!orders) return [];

        const now = new Date();
        const todayStr = now.toISOString().slice(0, 10);
        const weekAgo = new Date(now); weekAgo.setDate(now.getDate() - 7);
        const monthAgo = new Date(now); monthAgo.setMonth(now.getMonth() - 1);
        const normalizedSearch = searchFilter.trim().toLocaleLowerCase('el');
        const hasSearch = normalizedSearch.length > 0;

        return orders.filter(o => {
            const isArchived = o.is_archived === true;
            const relaxArchive =
                filters.statuses.has(OrderStatus.Ready) ||
                filters.statuses.has(OrderStatus.Delivered);
            // When searching on "Ενεργές", include archived matches too.
            // (Keep existing "relaxArchive" behavior for Ready/Delivered.)
            if (!relaxArchive && !(hasSearch && activeTab === 'active')) {
                if (activeTab === 'active' && isArchived) return false;
                if (activeTab === 'archived' && !isArchived) return false;
            }

            if (filters.statuses.size > 0) {
                const inSet = filters.statuses.has(o.status as OrderStatus);
                const readyExtra = filters.statuses.has(OrderStatus.Ready) && isOrderReady(o, batchesByOrderId.get(o.id));
                if (!inSet && !readyExtra) return false;
            }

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

            if (filters.sellers.size > 0) {
                const sellerName = o.seller_name ?? '';
                if (!filters.sellers.has(sellerName)) return false;
            }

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
    }, [orders, batchesByOrderId, activeTab, searchFilter, filters]);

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

    const handleDeleteOrder = async (order: Order) => {
        const yes = await confirm({
            title: 'Οριστική Διαγραφή',
            message: 'ΠΡΟΣΟΧΗ: Διαγραφή οριστικά της παραγγελίας και όλων των δεδομένων της. Δεν αναιρείται.',
            isDestructive: true,
            confirmText: 'Διαγραφή'
        });

        if (yes) {
            try {
                await api.deleteOrder(order.id);
                void invalidateOrdersAndBatches(queryClient);
                showToast('Η παραγγελία διαγράφηκε.', 'success');
                if (managingOrder?.id === order.id) setManagingOrder(null);
            } catch (err: any) {
                showToast('Σφάλμα διαγραφής.', 'error');
            }
        }
    };

    const handleCancelOrder = async (order: Order) => {
        const yes = await confirm({
            title: 'Ακύρωση Παραγγελίας',
            message: 'Η παραγγελία θα σημειωθεί ως Ακυρωμένη αλλά θα παραμείνει στο ιστορικό.',
            isDestructive: true,
            confirmText: 'Ακύρωση'
        });

        if (yes) {
            try {
                await api.updateOrderStatus(order.id, OrderStatus.Cancelled);
                void invalidateOrdersAndBatches(queryClient);
                showToast('Η παραγγελία ακυρώθηκε.', 'info');
                if (managingOrder?.id === order.id) setManagingOrder(null);
            } catch (err: any) {
                showToast('Σφάλμα ακύρωσης.', 'error');
            }
        }
    };

    const handleCompleteOrder = async (order: Order) => {
        const yes = await confirm({
            title: 'Ολοκλήρωση Παραγγελίας',
            message: 'Η παραγγελία θα σημειωθεί ως "Παραδόθηκε" και τα τεμάχια θα αφαιρεθούν από την παραγωγή.',
            confirmText: 'Ολοκλήρωση'
        });
        if (yes) {
            try {
                await api.updateOrderStatus(order.id, OrderStatus.Delivered);
                void invalidateOrdersAndBatches(queryClient);
                showToast("Η παραγγελία ολοκληρώθηκε!", "success");
                if (managingOrder?.id === order.id) setManagingOrder(null);
            } catch (e) {
                showToast("Σφάλμα ολοκλήρωσης.", "error");
            }
        }
    };

    const handleArchiveOrder = async (order: Order, archive: boolean) => {
        try {
            await api.archiveOrder(order.id, archive);
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            showToast(archive ? "Αρχειοθετήθηκε." : "Ανακτήθηκε.", "success");
            if (managingOrder?.id === order.id) setManagingOrder(null);
        } catch (e) {
            showToast("Σφάλμα.", "error");
        }
    };

    const handleAddTag = async () => {
        if (!managingOrder || !tagInput.trim()) return;
        const currentTags = managingOrder.tags || [];
        if (currentTags.includes(tagInput.trim())) return;

        const newTags = [...currentTags, tagInput.trim()];
        try {
            await api.updateOrder({ ...managingOrder, tags: newTags });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            setManagingOrder(prev => prev ? ({ ...prev, tags: newTags }) : null);
            setTagInput('');
        } catch (e) {
            showToast("Σφάλμα.", "error");
        }
    };

    const handleRemoveTag = async (tag: string) => {
        if (!managingOrder) return;
        const newTags = (managingOrder.tags || []).filter(t => t !== tag);
        try {
            await api.updateOrder({ ...managingOrder, tags: newTags });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            setManagingOrder(prev => prev ? ({ ...prev, tags: newTags }) : null);
        } catch (e) {
            showToast("Σφάλμα.", "error");
        }
    };

    const closeSellerAssign = async () => {
        if (!sellerAssignOrder) return;
        const changed = assignSellerId !== (sellerAssignOrder.seller_id || null)
            || (assignCommission ?? null) !== (sellerAssignOrder.seller_commission_percent ?? null);
        if (changed && !await confirm({
            title: 'Έξοδος χωρίς αποθήκευση',
            message: 'Η αλλαγή του πλασιέ δεν έχει αποθηκευτεί. Θέλετε να κλείσετε το παράθυρο;',
            confirmText: 'Έξοδος',
        })) return;
        setSellerAssignOrder(null);
    };

    if (isLoading) return <IliosLoader withHeader variant="section" detail="Παραγγελίες" />;

    const activeFilterCount = countActiveFilters(filters);
    // Always the current version of the order, so the open sheet follows every change.
    const openOrder = openOrderId ? orders?.find(o => o.id === openOrderId) : undefined;

    return (
        <div className="flex min-h-full flex-col bg-slate-50">

            {/* Sticky Header Group */}
            <div className={`sticky top-0 z-10 ${MOBILE_HEADER_SURFACE}`}>
                <div className="space-y-2 px-4 pb-2.5 pt-[max(0.5rem,env(safe-area-inset-top,0px))]">
                <MobileScreenHeader
                    embedded
                    icon={ShoppingCart}
                    title="Παραγγελίες"
                    right={<Button icon={Hash} onClick={() => setSkuSearchOpen(true)} aria-label="Αναζήτηση SKU" title="Αναζήτηση SKU" className="h-11 px-3!">SKU</Button>}
                />
                <div className="flex gap-2">
                    <DebouncedSearchInput
                        value={searchFilter}
                        onDebouncedChange={handleSearchFilterChange}
                        placeholder="Αναζήτηση πελάτη, ID ή ετικέτας..."
                        className="relative min-w-0 flex-1 [&>input]:h-11! [&>input]:text-base!"
                    />
                    <Button icon={SlidersHorizontal} onClick={() => setFiltersSheetOpen(true)} className="h-11 px-3!">
                        Φίλτρα
                        {activeFilterCount > 0 && (
                            <span className="rounded-md bg-laurel-100 px-1.5 text-xs tabular-nums text-laurel-700">{formatNumber(activeFilterCount)}</span>
                        )}
                    </Button>
                </div>

                {activeFilterCount > 0 && (
                    <div className="scrollbar-hide -mx-4 flex items-center gap-1.5 overflow-x-auto px-4" aria-label="Ενεργά φίλτρα" role="group">
                        {Array.from(filters.statuses).map(s => (
                            <AppliedFilter key={s} label={getOrderStatusLabel(s)} onRemove={() => { const next = new Set(filters.statuses); next.delete(s); setFilters(f => ({ ...f, statuses: next })); }} />
                        ))}
                        {filters.datePreset !== 'all' && (
                            <AppliedFilter
                                label={filters.datePreset === 'custom'
                                    ? `${filters.dateFrom ?? '…'} — ${filters.dateTo ?? '…'}`
                                    : DATE_PRESETS.find(preset => preset.id === filters.datePreset)?.label ?? ''}
                                onRemove={() => setFilters(f => ({ ...f, datePreset: 'all', dateFrom: null, dateTo: null }))}
                            />
                        )}
                        {Array.from(filters.sellers).map(seller => (
                            <AppliedFilter key={seller} label={seller} onRemove={() => { const next = new Set(filters.sellers); next.delete(seller); setFilters(f => ({ ...f, sellers: next })); }} />
                        ))}
                        {Array.from(filters.tags).map(tag => (
                            <AppliedFilter key={tag} label={tag} dot={getTagColor(tag, tagColorOverrides).activeBg} onRemove={() => { const next = new Set(filters.tags); next.delete(tag); setFilters(f => ({ ...f, tags: next })); }} />
                        ))}
                        <Button variant="quiet" size="sm" onClick={() => setFilters(DEFAULT_FILTERS)} className="h-9">Καθαρισμός</Button>
                    </div>
                )}
                </div>
            </div>

            {/* List */}
            <div className="flex min-h-13 items-center gap-1 pr-4">
                {filteredOrders.length > 0 ? (
                    <div className="flex h-11 w-12 shrink-0 items-center justify-center">
                        <CircularSelectButton
                            selected={selectAllState === 'all'}
                            someSelected={selectAllState === 'some'}
                            onToggle={() => setMultiSelectIds((prev) => selectVisibleIds(prev, filteredOrders))}
                            title={selectAllState === 'all' ? 'Αποεπιλογή όλων' : 'Επιλογή όλων'}
                        />
                    </div>
                ) : <span className="w-4 shrink-0" />}
                <span className="min-w-0 flex-1 truncate text-sm tabular-nums text-slate-600">
                    {formatNumber(filteredOrders.length)} {filteredOrders.length === 1 ? 'παραγγελία' : 'παραγγελίες'}
                </span>
                <SegmentedControl
                    label="Ενεργές ή αρχείο"
                    value={activeTab}
                    options={[{ value: 'active', label: 'Ενεργές' }, { value: 'archived', label: 'Αρχείο' }]}
                    onChange={(tab) => { setActiveTab(tab); setMultiSelectIds(new Set()); }}
                    className="[&>button]:h-9"
                />
            </div>
            {filteredOrders.length > 0 ? (
                <div className="divide-y divide-slate-100 border-y border-slate-200 bg-white">
                    {filteredOrders.map(order => (
                        <OrderRow
                            key={order.id}
                            order={order}
                            batches={batchesByOrderId.get(order.id)}
                            isReady={isOrderReady(order, batchesByOrderId.get(order.id))}
                            shippedQty={shippedQtyByOrderId.get(order.id)}
                            tagColorOverrides={tagColorOverrides}
                            isSelected={multiSelectIds.has(order.id)}
                            onToggleSelect={() => setMultiSelectIds((prev) => toggleSelectedId(prev, order.id))}
                            onOpen={() => setOpenOrderId(order.id)}
                        />
                    ))}
                </div>
            ) : (
                <div className="px-4">
                    <EmptyState
                        icon={ShoppingCart}
                        title="Δεν βρέθηκαν παραγγελίες."
                        action={activeFilterCount > 0 ? <Button onClick={() => setFilters(DEFAULT_FILTERS)} className="h-11">Καθαρισμός φίλτρων</Button> : undefined}
                    />
                </div>
            )}

            {/* The selection toolbar takes this place while orders are selected. */}
            {multiSelectIds.size > 0 ? (
                <div className="h-20 shrink-0" aria-hidden />
            ) : onCreate ? (
                <div className="pointer-events-none sticky bottom-0 z-10 mt-auto flex justify-end px-4 pb-4 pt-3">
                    <Button variant="primary" size="lg" icon={Plus} onClick={onCreate} className="pointer-events-auto shadow-lg">Νέα παραγγελία</Button>
                </div>
            ) : null}

            {openOrder && (
                <OrderDetailSheet
                    order={openOrder}
                    products={products}
                    batches={batchesByOrderId.get(openOrder.id)}
                    isReady={isOrderReady(openOrder, batchesByOrderId.get(openOrder.id))}
                    shippedQty={shippedQtyByOrderId.get(openOrder.id)}
                    onClose={() => setOpenOrderId(null)}
                    onEdit={onEdit || (() => { })}
                    onManage={setManagingOrder}
                    onComplete={handleCompleteOrder}
                    onPrint={setPrintModalOrder}
                    onPrintLabels={onPrintLabels}
                />
            )}

            {managingOrder && (
                <MobileSheet
                    title="Διαχείριση παραγγελίας"
                    description={<OrderLine order={managingOrder} />}
                    icon={Settings}
                    onClose={() => setManagingOrder(null)}
                    layer="z-65"
                    bodyClassName="space-y-4 p-4"
                    footer={isOrderReady(managingOrder, batches) && managingOrder.status !== OrderStatus.Delivered ? (
                        <Button variant="primary" size="lg" icon={CheckSquare} onClick={() => handleCompleteOrder(managingOrder)} className="w-full">Ολοκλήρωση & παράδοση</Button>
                    ) : undefined}
                >
                    <WindowActionGroup title="Παράδοση και ανάθεση">
                        <WindowAction icon={Calendar} label="Προγραμματισμός παράδοσης" onClick={() => { onOpenDeliveries?.(managingOrder); setManagingOrder(null); }} />
                        <WindowAction
                            icon={UserCheck}
                            label="Ανάθεση πλασιέ"
                            hint={managingOrder.seller_name || 'Χωρίς ανάθεση'}
                            opensMore
                            onClick={() => {
                                setSellerAssignOrder(managingOrder);
                                setAssignSellerId(managingOrder.seller_id || null);
                                setAssignSellerName(managingOrder.seller_name || null);
                                setAssignCommission(managingOrder.seller_commission_percent ?? undefined);
                                setManagingOrder(null);
                            }}
                        />
                        {canOfferRemainingTransfer(
                            managingOrder,
                            shipmentItemsByOrderId.get(managingOrder.id) || [],
                            isOrderReadyForShipment(managingOrder, batchesByOrderId.get(managingOrder.id), shippedQtyByOrderId.get(managingOrder.id)),
                        ) && (
                            <WindowAction
                                icon={ArrowRightLeft}
                                label="Μεταφορά υπολοίπου"
                                opensMore
                                onClick={() => {
                                    setTransferOrder(managingOrder);
                                    setManagingOrder(null);
                                }}
                            />
                        )}
                    </WindowActionGroup>

                    <section>
                        <h3 className="mb-1.5 px-1 text-xs font-semibold text-slate-500">Ετικέτες</h3>
                        <div className="flex gap-2">
                            <input
                                value={tagInput}
                                onChange={e => setTagInput(e.target.value)}
                                onKeyDown={e => e.key === 'Enter' && handleAddTag()}
                                aria-label="Νέα ετικέτα"
                                placeholder="Προσθήκη ετικέτας..."
                                className={`h-11 min-w-0 flex-1 text-base! ${INPUT}`}
                            />
                            <Button onClick={handleAddTag} disabled={!tagInput.trim()} className="h-11">Προσθήκη</Button>
                        </div>
                        {(managingOrder.tags?.length ?? 0) > 0 && (
                            <div className="mt-2 flex flex-wrap gap-2">
                                {managingOrder.tags!.map(t => {
                                    const c = getTagColor(t, tagColorOverrides);
                                    return (
                                        <span key={t} className={`inline-flex h-9 items-center rounded-full pl-3 text-sm font-medium ${c.bg} ${c.text}`}>
                                            {t}
                                            <button type="button" onClick={() => handleRemoveTag(t)} aria-label={`Αφαίρεση ετικέτας ${t}`} className="grid h-11 w-10 place-items-center">
                                                <X size={15} aria-hidden />
                                            </button>
                                        </span>
                                    );
                                })}
                            </div>
                        )}
                    </section>

                    <WindowActionGroup title="Κατάσταση και αρχείο">
                        <WindowAction
                            icon={managingOrder.is_archived ? ArchiveRestore : Archive}
                            label={managingOrder.is_archived ? 'Ανάκτηση από αρχείο' : 'Αρχειοθέτηση'}
                            onClick={() => handleArchiveOrder(managingOrder, !managingOrder.is_archived)}
                        />
                        {managingOrder.status !== OrderStatus.Cancelled && managingOrder.status !== OrderStatus.Delivered && (
                            <WindowAction icon={Ban} tone="danger" label="Ακύρωση παραγγελίας" onClick={() => handleCancelOrder(managingOrder)} />
                        )}
                        <WindowAction icon={Trash2} tone="danger" label="Οριστική διαγραφή" onClick={() => handleDeleteOrder(managingOrder)} />
                    </WindowActionGroup>
                </MobileSheet>
            )}

            {transferOrder && (
                <TransferRemainingItemsModal
                    orderA={transferOrder}
                    onClose={() => setTransferOrder(null)}
                    onSuccess={(updatedOrderB) => {
                        setTransferOrder(null);
                        onPrint?.(updatedOrderB);
                    }}
                />
            )}

            {/* SELLER ASSIGNMENT MODAL */}
            {sellerAssignOrder && (
                <MobileSheet
                    title="Ανάθεση πλασιέ"
                    description={<OrderLine order={sellerAssignOrder} />}
                    icon={UserCheck}
                    onClose={() => { void closeSellerAssign(); }}
                    layer="z-65"
                    // Room for the list of the picker to open without leaving the sheet.
                    bodyClassName="min-h-88 p-4"
                    footer={(
                        <Button
                            variant="primary"
                            size="lg"
                            className="w-full"
                            onClick={async () => {
                                try {
                                    const updated = withResolvedOrderSeller({
                                        ...sellerAssignOrder,
                                        seller_id: assignSellerId || undefined,
                                        seller_name: assignSellerName || undefined,
                                        seller_commission_percent: assignCommission ?? null,
                                    }, sellers);
                                    await api.updateOrder(updated);
                                    invalidateOrdersAndBatches(queryClient);
                                    showToast('Ο πλασιέ ανατέθηκε.', 'success');
                                    setSellerAssignOrder(null);
                                } catch (e: any) {
                                    showToast(e.message || 'Σφάλμα', 'error');
                                }
                            }}
                        >
                            Αποθήκευση
                        </Button>
                    )}
                >
                        <SellerPicker
                            compact
                            selectedSellerId={assignSellerId || undefined}
                            selectedSellerName={assignSellerName || undefined}
                            commissionPercent={assignCommission}
                            onSellerChange={(id, name, defaultCommission) => {
                                setAssignSellerId(id || null);
                                setAssignSellerName(name || null);
                                setAssignCommission(defaultCommission);
                            }}
                            onCommissionChange={setAssignCommission}
                        />
                </MobileSheet>
            )}

            {printModalOrder && (
                <OrderPrintSheet
                    order={printModalOrder}
                    products={products}
                    batches={batches}
                    showToast={showToast}
                    onClose={() => setPrintModalOrder(null)}
                    onPrintOrder={onPrint}
                    onPrintRemainingOrder={onPrintRemainingOrder}
                    onPrintShipment={onPrintShipment}
                    onPrintShipments={onPrintShipments}
                    onPrintLabels={onPrintLabels}
                    onPrintAggregated={onPrintAggregated}
                    onPrintPreparation={onPrintPreparation}
                    onPrintTechnician={onPrintTechnician}
                    onPrintAnalytics={onPrintAnalytics}
                    onPrintPartialOrder={onPrintPartialOrder}
                />
            )}

            {filtersSheetOpen && (
                <MobileSheet
                    title="Φίλτρα"
                    icon={SlidersHorizontal}
                    onClose={() => setFiltersSheetOpen(false)}
                    layer="z-60"
                    bodyClassName=""
                    footer={(
                        <div className="grid w-full grid-cols-2 gap-2">
                            <Button size="lg" onClick={() => setFilters(DEFAULT_FILTERS)} className="px-3! text-sm!">Καθαρισμός όλων</Button>
                            <Button variant="primary" size="lg" onClick={() => setFiltersSheetOpen(false)}>Έτοιμο</Button>
                        </div>
                    )}
                >
                            <OrdersFilterPanel
                                variant="embedded"
                                alwaysShowTagPalette
                                allTags={allTags}
                                allSellers={allSellers}
                                filters={filters}
                                onChange={setFilters}
                                tagColorOverrides={tagColorOverrides}
                                onChangeTagColor={handleChangeTagColor}
                            />
                </MobileSheet>
            )}

            {skuSearchOpen && (
                <SkuOrderSearchModal
                    onClose={() => setSkuSearchOpen(false)}
                    orders={orders || []}
                    products={products}
                    batches={batches || []}
                    shipments={allShipments || []}
                    shipmentItems={allShipmentItems || []}
                    mobile={true}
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
