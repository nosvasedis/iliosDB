import StoneCodeText from '../StoneCodeText';
import { formatNumber } from '../../utils/numberFormat';
import React, { useMemo, useState } from 'react';
import { Search, ArrowDownAZ, Camera, Plus, Minus, Trash2, Box, RefreshCw, Save, Pencil, Check, ChevronDown, ImageIcon, AlertTriangle } from 'lucide-react';
import { FINISH_CODES } from '../../constants';
import { OrderItem, PriceChangeRecord, PriceSyncPreview } from '../../types';
import { formatCurrency, formatDecimal, getVariantComponents, getVariantSuffixDisplayCodes } from '../../utils/pricingEngine';
import { getSizingInfo } from '../../utils/sizing';
import { useOrderState, FINISH_COLORS, STONE_TEXT_COLORS } from '../../hooks/useOrderState';
import { PRODUCT_OPTION_COLORS, PRODUCT_OPTION_COLOR_LABELS, getProductOptionColorLabel, isXrCordEnamelSku } from '../../utils/xrOptions';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { getOrderItemMatchKey } from '../../utils/orderItemMatch';
import PriceSyncPreviewModal from '../PriceSyncPreviewModal';
import { useUI } from '../UIProvider';
import InventoryAvailabilityNote from '../inventory/InventoryAvailabilityNote';
import FulfillmentModeToggle from '../consignments/FulfillmentModeToggle';
import ConsignmentBadge from '../consignments/ConsignmentBadge';
import ProductImageZoom from './ProductImageZoom';
import EmptyState from '../ui/EmptyState';
import { LiveCurrency } from '../ui/LiveNumber';
import { Button, Field, IconButton, INPUT, SearchField, TABLE_HEAD } from '../ui/kit';
import { OrderWindow } from '../orders/OrderWindow';

/** Two lines per item in the side column; one line with aligned columns when the list has the room. */
const LINE_GRID = 'grid items-center gap-x-3 gap-y-1.5 px-4 grid-cols-[2.75rem_auto_minmax(0,1fr)_5.5rem] @3xl:grid-cols-[2.75rem_minmax(10rem,1fr)_7rem_9rem_7rem_4.25rem]';
const LINE_ATTRIBUTE = 'rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-slate-700';
const EDIT_SELECT = `h-10 font-medium ${INPUT}`;

/** Change against the previous total. */
function Difference({ value }: { value: number | undefined }) {
    if (!value) return null;
    return <span className={`text-xs font-medium tabular-nums ${value > 0 ? 'text-emerald-700' : 'text-red-700'}`}>{value > 0 ? '+' : ''}{formatCurrency(value)}</span>;
}

interface Props {
    orderState: ReturnType<typeof useOrderState>;
    onOpenScanner: () => void;
}

export const OrderItemsPanel: React.FC<Props> = ({ orderState, onOpenScanner }) => {
    const { state, setters, actions } = orderState;
    const { showToast } = useUI();
    const totalPieces = useMemo(
        () => state.selectedItems.reduce((sum, item) => sum + item.quantity, 0),
        [state.selectedItems],
    );
    const [priceEditLineKey, setPriceEditLineKey] = useState<string | null>(null);
    const [priceInputStr, setPriceInputStr] = useState<string>('');
    const [editingItem, setEditingItem] = useState<OrderItem | null>(null);
    const [editFinish, setEditFinish] = useState('');
    const [editVariantSuffix, setEditVariantSuffix] = useState('');
    const [editSizeInfo, setEditSizeInfo] = useState('');
    const [editCordColor, setEditCordColor] = useState<OrderItem['cord_color']>();
    const [editEnamelColor, setEditEnamelColor] = useState<OrderItem['enamel_color']>();
    const [showPriceHistory, setShowPriceHistory] = useState(false);
    const [priceSyncPreviewModalOpen, setPriceSyncPreviewModalOpen] = useState(false);
    const [priceSyncPreview, setPriceSyncPreview] = useState<PriceSyncPreview | null>(null);
    const [isApplyingPriceSync, setIsApplyingPriceSync] = useState(false);
    const [imagePreview, setImagePreview] = useState<{ imageUrl: string; sku: string } | null>(null);

    const commitPriceEdit = (item: OrderItem) => {
        const trimmed = priceInputStr.trim();
        if (trimmed === '' && !isSpecialCreationSku(item.sku)) {
            actions.revertItemToCatalogPrice(item);
        } else {
            const val = parseFloat(trimmed.replace(',', '.'));
            if (!isNaN(val)) {
                actions.updateItemUnitPrice(item, val);
            }
        }
        setPriceEditLineKey(null);
    };

    const handleSyncPricesClick = () => {
        const preview = actions.generatePriceSyncPreview();
        if (!preview) {
            showToast('Οι τιμές είναι ήδη επίκαιρες.', 'info');
            return;
        }
        setPriceSyncPreview(preview);
        setPriceSyncPreviewModalOpen(true);
    };

    const handleApplyPriceSync = () => {
        if (!priceSyncPreview || priceSyncPreview.updatedCount === 0) return;
        setIsApplyingPriceSync(true);
        try {
            actions.applyPriceSyncPreview(priceSyncPreview);
            setPriceSyncPreviewModalOpen(false);
            setPriceSyncPreview(null);
        } finally {
            setIsApplyingPriceSync(false);
        }
    };

    const editProduct = editingItem?.product_details;
    const editVariants = editProduct?.variants || [];

    const editSizeMode = useMemo(() => {
        if (!editProduct) return null;
        return getSizingInfo(editProduct);
    }, [editProduct]);

    const editVariantsByFinish = useMemo(() => {
        if (!editProduct || editVariants.length === 0) return {} as Record<string, typeof editVariants>;
        const map: Record<string, typeof editVariants> = {};
        const order = ['', 'P', 'X', 'D', 'H'];

        editVariants.forEach(v => {
            const { finish } = getVariantComponents(v.suffix, editProduct.gender);
            const code = finish.code ?? '';
            if (!map[code]) map[code] = [];
            map[code].push(v);
        });

        order.forEach(code => {
            if (map[code]) map[code].sort((a, b) => a.suffix.localeCompare(b.suffix));
        });

        return map;
    }, [editProduct, editVariants]);

    const editFinishOptions = useMemo(() => {
        const order = ['', 'P', 'X', 'D', 'H'];
        const preferred = order.filter(code => editVariantsByFinish[code]?.length);
        const extras = Object.keys(editVariantsByFinish).filter(code => !order.includes(code));
        return [...preferred, ...extras];
    }, [editVariantsByFinish]);

    const editStoneOptions = useMemo(() => {
        return editVariantsByFinish[editFinish] || [];
    }, [editVariantsByFinish, editFinish]);

    const openEditItem = (item: OrderItem) => {
        if (isSpecialCreationSku(item.sku)) return;
        setEditingItem(item);
        const product = item.product_details;
        const variants = product?.variants || [];

        if (variants.length > 0) {
            const currentSuffix = item.variant_suffix ?? '';
            const safeSuffix = variants.some(v => v.suffix === currentSuffix) ? currentSuffix : variants[0].suffix;
            const { finish } = getVariantComponents(safeSuffix, product?.gender);
            setEditVariantSuffix(safeSuffix);
            setEditFinish(finish.code ?? '');
        } else {
            setEditVariantSuffix('');
            setEditFinish('');
        }

        setEditSizeInfo(item.size_info || '');
        setEditCordColor(item.cord_color);
        setEditEnamelColor(item.enamel_color);
    };

    const handleEditFinishChange = (finishCode: string) => {
        setEditFinish(finishCode);
        const options = editVariantsByFinish[finishCode] || [];
        if (options.length === 0) return;
        const hasCurrent = options.some(v => v.suffix === editVariantSuffix);
        setEditVariantSuffix(hasCurrent ? editVariantSuffix : options[0].suffix);
    };

    const closeEditModal = () => {
        setEditingItem(null);
        setEditFinish('');
        setEditVariantSuffix('');
        setEditSizeInfo('');
        setEditCordColor(undefined);
        setEditEnamelColor(undefined);
    };

    const handleConfirmEdit = () => {
        if (!editingItem) return;
        const nextVariant = editVariants.length > 0 ? editVariantSuffix : undefined;
        actions.updateItemVariantAndSize(editingItem, nextVariant, editSizeInfo || undefined, editCordColor, editEnamelColor);
        closeEditModal();
    };

    const hasItems = state.selectedItems.length > 0;

    return (
        <>
            <section className="flex flex-col rounded-2xl border border-slate-200 bg-white lg:min-h-0 lg:overflow-hidden" aria-label="Είδη παραγγελίας">
                <div className="flex shrink-0 items-center justify-between gap-3 px-4 pb-2 pt-3">
                    <h3 className="text-sm font-semibold text-slate-900">
                        Είδη
                        <span className="ml-2 text-xs font-medium tabular-nums text-slate-500">
                            {formatNumber(state.selectedItems.length)} {state.selectedItems.length === 1 ? 'γραμμή' : 'γραμμές'} · {formatNumber(totalPieces)} τεμ.
                        </span>
                    </h3>
                    <div className="flex shrink-0 items-center gap-0.5">
                        <IconButton size="sm" icon={RefreshCw} label="Συγχρονισμός τιμών με τον κατάλογο" onClick={handleSyncPricesClick} disabled={!hasItems} />
                        <IconButton
                            size="sm"
                            icon={ArrowDownAZ}
                            label={state.sortOrder === 'input' ? 'Ταξινόμηση: χρονολογική · πατήστε για αλφαβητική' : 'Ταξινόμηση: αλφαβητική · πατήστε για χρονολογική'}
                            aria-pressed={state.sortOrder === 'alpha'}
                            active={state.sortOrder === 'alpha'}
                            onClick={() => setters.setSortOrder(prev => prev === 'input' ? 'alpha' : 'input')}
                        />
                        <IconButton size="sm" icon={Camera} label="Σάρωση barcode" onClick={onOpenScanner} />
                    </div>
                </div>

                {(hasItems || state.itemSearchTerm) && (
                    <div className="shrink-0 px-4 pb-3">
                        <SearchField skuAware
                            label="Αναζήτηση στα είδη της εντολής"
                            value={state.itemSearchTerm}
                            onChange={setters.setItemSearchTerm}
                            onKeyDown={e => { if (e.key === 'Escape') setters.setItemSearchTerm(''); }}
                            placeholder="Αναζήτηση στα είδη της εντολής..."
                        />
                    </div>
                )}

                {/* Items */}
                <div className="@container min-h-0 flex-1 border-t border-slate-200 lg:overflow-y-auto">
                    {state.displayItems.length > 0 && (
                        <div className="sticky top-0 z-10 hidden @3xl:block" aria-hidden>
                            <div className={`py-2 ${TABLE_HEAD} ${LINE_GRID}`}>
                                <span />
                                <span>Είδος</span>
                                <span className="text-center">Ποσότητα</span>
                                <span className="text-right">Τιμή μονάδας</span>
                                <span className="text-right">Σύνολο</span>
                                <span />
                            </div>
                        </div>
                    )}
                    <div className="divide-y divide-slate-100">
                        {state.displayItems.map((item, index) => {
                            const lineKey = getOrderItemMatchKey(item);
                            const isPriceEditing = priceEditLineKey === lineKey;
                            const itemDelta = state.priceDiffs?.itemDeltas?.find(d => d.lineKey === lineKey);
                            const isSpecial = isSpecialCreationSku(item.sku);
                            const imageUrl = item.product_details?.image_url;
                            const isNoteMissing = isSpecial && !item.notes?.trim();
                            const { finishCode, stoneCode } = getVariantSuffixDisplayCodes(
                                item.variant_suffix,
                                item.product_details?.gender,
                                item.product_details,
                            );
                            return (
                                <div
                                    key={item.line_id || `${item.sku}-${item.variant_suffix || ''}-${item.size_info || ''}-${item.cord_color || ''}-${item.enamel_color || ''}-${index}`}
                                    className={`py-3 animate-in fade-in duration-200 ${LINE_GRID}`}
                                >
                                    <div className="row-span-2 h-11 w-11 self-start overflow-hidden rounded-lg bg-slate-100 @3xl:row-span-1">
                                        {isSpecial ? (
                                            <div className="grid h-full w-full place-items-center bg-violet-50 text-xs font-semibold text-violet-800">SP</div>
                                        ) : imageUrl ? (
                                            <button
                                                type="button"
                                                onClick={() => setImagePreview({ imageUrl, sku: item.sku })}
                                                aria-label={`Μεγέθυνση φωτογραφίας ${item.sku}`}
                                                title="Πατήστε για μεγέθυνση"
                                                className="h-full w-full cursor-zoom-in"
                                            >
                                                <img src={imageUrl} className="h-full w-full object-cover" alt="" loading="lazy" />
                                            </button>
                                        ) : (
                                            <div className="grid h-full w-full place-items-center"><ImageIcon size={16} className="text-slate-300" aria-hidden /></div>
                                        )}
                                    </div>

                                    <div className="col-span-2 min-w-0 @3xl:col-span-1">
                                        <div className="font-mono text-sm font-semibold leading-snug wrap-anywhere">
                                            {isSpecial ? (
                                                <span className="text-violet-900">{item.sku}</span>
                                            ) : (
                                                <>
                                                    <span className="text-slate-900">{item.sku}</span>
                                                    {finishCode ? <span className={FINISH_COLORS[finishCode] || FINISH_COLORS['']}>{finishCode}</span> : null}
                                                    {stoneCode ? <span className={STONE_TEXT_COLORS[stoneCode] || 'text-emerald-500'}><StoneCodeText code={stoneCode} /></span> : null}
                                                </>
                                            )}
                                        </div>
                                        {isSpecial && (
                                            <div className="text-xs text-violet-800 wrap-anywhere">{item.product_details?.category || 'Ειδική δημιουργία'}</div>
                                        )}
                                        {(item.fulfillment_mode === 'consignment' || item.size_info || item.cord_color || item.enamel_color) && (
                                            <div className="mt-1 flex flex-wrap items-center gap-1">
                                                {item.fulfillment_mode === 'consignment' && <ConsignmentBadge compact />}
                                                {item.size_info && <span className={LINE_ATTRIBUTE}>Μέγεθος: {item.size_info}</span>}
                                                {item.cord_color && <span className={LINE_ATTRIBUTE}>Κορδόνι: {getProductOptionColorLabel(item.cord_color)}</span>}
                                                {item.enamel_color && <span className={LINE_ATTRIBUTE}>Σμάλτο: {getProductOptionColorLabel(item.enamel_color)}</span>}
                                            </div>
                                        )}
                                    </div>

                                    <div className="flex items-center justify-end self-start @3xl:order-last @3xl:self-center">
                                        {!isSpecial && (
                                            <IconButton size="sm" icon={Pencil} label={`Επεξεργασία ${item.sku}`} onClick={() => openEditItem(item)} />
                                        )}
                                        <IconButton size="sm" danger icon={Trash2} label={`Αφαίρεση ${item.sku}`} onClick={() => actions.handleRemoveItem(item)} />
                                    </div>

                                    <div className="flex items-center rounded-lg border border-slate-200 @3xl:justify-self-center">
                                        <button
                                            type="button"
                                            onClick={() => actions.updateQuantity(item, item.quantity - 1)}
                                            title={item.quantity <= 1 ? 'Αφαίρεση' : 'Μείωση'}
                                            aria-label={item.quantity <= 1 ? `Αφαίρεση ${item.sku}` : 'Μείωση ποσότητας'}
                                            className="grid h-8 w-8 place-items-center rounded-l-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                        >
                                            <Minus size={14} aria-hidden />
                                        </button>
                                        <span className="min-w-8 px-0.5 text-center text-sm font-semibold tabular-nums text-slate-900" aria-label="Ποσότητα">{formatNumber(item.quantity)}</span>
                                        <button
                                            type="button"
                                            onClick={() => actions.updateQuantity(item, item.quantity + 1)}
                                            title="Αύξηση"
                                            aria-label="Αύξηση ποσότητας"
                                            className="grid h-8 w-8 place-items-center rounded-r-lg text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                        >
                                            <Plus size={14} aria-hidden />
                                        </button>
                                    </div>

                                    <div className="min-w-0 text-right">
                                        {isPriceEditing ? (
                                            <div className="ml-auto flex h-8 max-w-36 items-center gap-1 rounded-lg border border-laurel-500 bg-white pl-2 pr-0.5 ring-3 ring-laurel-500/15">
                                                <span className="shrink-0 text-sm text-slate-500">€</span>
                                                <input
                                                    type="number"
                                                    min={0}
                                                    step={0.01}
                                                    autoFocus
                                                    aria-label="Τιμή μονάδας"
                                                    value={priceInputStr}
                                                    onFocus={e => e.target.select()}
                                                    onChange={e => setPriceInputStr(e.target.value)}
                                                    onBlur={() => commitPriceEdit(item)}
                                                    onKeyDown={e => {
                                                        if (e.key === 'Enter') { e.preventDefault(); commitPriceEdit(item); }
                                                        if (e.key === 'Escape') setPriceEditLineKey(null);
                                                    }}
                                                    className="w-full min-w-0 flex-1 bg-transparent text-right text-sm font-semibold tabular-nums text-slate-900 outline-hidden"
                                                />
                                                <button
                                                    type="button"
                                                    onMouseDown={e => e.preventDefault()}
                                                    onClick={() => commitPriceEdit(item)}
                                                    title={priceInputStr.trim() === '' && !isSpecial ? 'Επαναφορά τιμής καταλόγου' : 'Επιβεβαίωση τιμής'}
                                                    aria-label={priceInputStr.trim() === '' && !isSpecial ? 'Επαναφορά τιμής καταλόγου' : 'Επιβεβαίωση τιμής'}
                                                    className="grid h-7 w-7 shrink-0 place-items-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                                >
                                                    <Check size={15} aria-hidden />
                                                </button>
                                            </div>
                                        ) : (
                                            <button
                                                type="button"
                                                onClick={() => { setPriceEditLineKey(lineKey); setPriceInputStr(item.price_at_order > 0 ? String(item.price_at_order) : ''); }}
                                                title="Πατήστε για αλλαγή τιμής"
                                                className="-mr-1.5 rounded-lg px-1.5 py-1 text-right transition-colors hover:bg-slate-100"
                                            >
                                                <span className={`block whitespace-nowrap text-sm tabular-nums underline decoration-slate-300 decoration-dotted underline-offset-4 ${item.price_override && !isSpecial ? 'font-semibold text-amber-800' : 'text-slate-600'}`}>
                                                    {formatDecimal(item.price_at_order, 2)}€
                                                </span>
                                                {item.price_override && !isSpecial && (
                                                    <span className="mt-0.5 block text-[11px] font-medium leading-tight text-amber-800">εκτός καταλόγου</span>
                                                )}
                                            </button>
                                        )}
                                        {itemDelta && (
                                            <div className="text-[11px] tabular-nums leading-tight text-slate-500">
                                                <span className="line-through">{formatDecimal(itemDelta.oldPrice, 2)}€</span> → {formatDecimal(itemDelta.newPrice, 2)}€{' '}
                                                <span className={`font-medium ${itemDelta.newPrice > itemDelta.oldPrice ? 'text-emerald-700' : 'text-red-700'}`}>
                                                    ({itemDelta.newPrice > itemDelta.oldPrice ? '+' : ''}{formatDecimal(itemDelta.newPrice - itemDelta.oldPrice, 2)}€/τεμ.)
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    <div className="whitespace-nowrap text-right text-sm font-semibold tabular-nums text-slate-900">
                                        {formatDecimal(item.price_at_order * item.quantity, 2)}€
                                    </div>

                                    {/* Stock · sale or consignment · line note */}
                                    <div className="col-[2/-1] space-y-1.5 @3xl:order-last">
                                        {!isSpecial && (
                                            <InventoryAvailabilityNote
                                                item={item}
                                                product={item.product_details}
                                                mode="order"
                                                orderId={state.orderId || undefined}
                                                compact
                                            />
                                        )}
                                        <div className="flex flex-wrap items-center gap-2">
                                            <FulfillmentModeToggle
                                                value={item.fulfillment_mode || 'sale'}
                                                onChange={(mode) => actions.updateItemFulfillmentMode(item, mode)}
                                                compact
                                            />
                                            <input
                                                type="text"
                                                value={item.notes || ''}
                                                onChange={e => actions.updateItemNotes(item, e.target.value)}
                                                required={isSpecial}
                                                aria-invalid={isNoteMissing}
                                                aria-label="Παρατήρηση είδους"
                                                placeholder={isSpecial ? 'Υποχρεωτική περιγραφή ειδικής δημιουργίας…' : 'Παρατήρηση είδους...'}
                                                className={`h-8 min-w-32 flex-1 rounded-lg border px-2 text-xs text-slate-900 outline-hidden transition-colors placeholder:text-slate-500 focus:border-laurel-500 focus:bg-white focus:ring-3 focus:ring-laurel-500/15 ${
                                                    isNoteMissing
                                                        ? 'border-red-300 bg-red-50'
                                                        : item.notes
                                                          ? 'border-slate-200 bg-white'
                                                          : 'border-transparent bg-slate-50 hover:border-slate-200'
                                                }`}
                                            />
                                        </div>
                                        {isNoteMissing && (
                                            <p className="flex items-center gap-1 text-xs font-semibold text-red-700"><AlertTriangle size={13} aria-hidden /> SP χωρίς σημείωση: απαιτείται πριν την αποθήκευση.</p>
                                        )}
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                    {!hasItems && (
                        <EmptyState icon={Box} variant="plain" title="Η παραγγελία δεν έχει είδη ακόμα." hint="Πληκτρολογήστε κωδικό στην προσθήκη ειδών ή σαρώστε barcode." />
                    )}
                    {hasItems && state.displayItems.length === 0 && (
                        <EmptyState
                            icon={Search}
                            variant="plain"
                            size="compact"
                            title="Κανένα είδος δεν ταιριάζει στην αναζήτηση."
                            action={<Button size="sm" onClick={() => setters.setItemSearchTerm('')}>Καθαρισμός αναζήτησης</Button>}
                        />
                    )}
                </div>

                {/* Price change history */}
                {state.priceChangeLog && state.priceChangeLog.length > 0 && (
                    <div className="shrink-0 border-t border-slate-200">
                        <button
                            type="button"
                            onClick={() => setShowPriceHistory(prev => !prev)}
                            aria-expanded={showPriceHistory}
                            className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                        >
                            <span className="flex-1">Ιστορικό αλλαγών τιμών ({formatNumber(state.priceChangeLog.length)})</span>
                            <ChevronDown size={15} className={`text-slate-400 transition-transform ${showPriceHistory ? 'rotate-180' : ''}`} aria-hidden />
                        </button>
                        {showPriceHistory && (
                            <div className="max-h-56 divide-y divide-slate-200 overflow-y-auto border-t border-slate-100 px-4">
                                {state.priceChangeLog.map((record: PriceChangeRecord, idx: number) => {
                                    const totalDiff = record.totalsAfter.total - record.totalsBefore.total;
                                    return (
                                        <div key={idx} className="space-y-1 py-3 text-xs">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className="text-slate-500">
                                                    {new Date(record.timestamp).toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                                </span>
                                                <span className={`font-semibold tabular-nums ${totalDiff > 0 ? 'text-emerald-700' : totalDiff < 0 ? 'text-red-700' : 'text-slate-500'}`}>
                                                    Σύνολο: {totalDiff > 0 ? '+' : ''}{formatCurrency(totalDiff)}
                                                </span>
                                            </div>
                                            {record.itemChanges.map((delta, dIdx) => (
                                                <div key={dIdx} className="flex items-center justify-between gap-2">
                                                    <span className="truncate font-mono font-semibold text-slate-900">
                                                        {delta.sku}{delta.variantSuffix ? delta.variantSuffix : ''}
                                                    </span>
                                                    <span className="shrink-0 tabular-nums text-slate-600">
                                                        <span className="line-through">{formatDecimal(delta.oldPrice, 2)}€</span> → {formatDecimal(delta.newPrice, 2)}€{' '}
                                                        <span className={`font-medium ${delta.newPrice > delta.oldPrice ? 'text-emerald-700' : 'text-red-700'}`}>
                                                            ({delta.newPrice > delta.oldPrice ? '+' : ''}{formatDecimal(delta.newPrice - delta.oldPrice, 2)}€)
                                                        </span>
                                                    </span>
                                                </div>
                                            ))}
                                            <div className="flex flex-wrap gap-x-3 tabular-nums text-slate-500">
                                                <span>Καθαρή: {formatCurrency(record.totalsBefore.net)} → {formatCurrency(record.totalsAfter.net)}</span>
                                                <span>ΦΠΑ: {formatCurrency(record.totalsBefore.vat)} → {formatCurrency(record.totalsAfter.vat)}</span>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* Totals: always in view, also when the page itself scrolls. */}
                <div className="sticky bottom-0 z-10 shrink-0 rounded-b-2xl border-t border-slate-200 bg-slate-50 px-4 py-3">
                    {state.consignmentSubtotal > 0 && (
                        <div className="mb-2.5 border-b border-slate-200 pb-2.5">
                            <div className="flex items-center justify-between gap-2 text-sm font-semibold text-violet-800">
                                <span>Αξία σε παρακαταθήκη</span>
                                <span className="tabular-nums">{formatCurrency(state.consignmentValue)}</span>
                            </div>
                            <p className="mt-0.5 text-xs text-slate-600">Δεν αποτελεί πώληση ή απαίτηση τώρα. Η χρέωση δημιουργείται μόνο όταν δηλωθεί πώληση.</p>
                        </div>
                    )}
                    <dl className="space-y-1 text-sm text-slate-600">
                        <div className="flex items-baseline justify-between gap-2">
                            <dt>Καθαρή αξία</dt>
                            <dd className="flex items-baseline gap-1.5 tabular-nums text-slate-900"><Difference value={state.priceDiffs?.net} /><LiveCurrency value={state.subtotal} /></dd>
                        </div>
                        {state.discountPercent > 0 && (
                            <div className="flex items-baseline justify-between gap-2 font-medium text-amber-800">
                                <dt>Έκπτωση ({formatNumber(state.discountPercent)}%)</dt>
                                <dd className="tabular-nums"><LiveCurrency prefix="-" value={state.discountAmount} /></dd>
                            </div>
                        )}
                        <div className="flex items-baseline justify-between gap-2">
                            <dt>ΦΠΑ ({formatDecimal((state.vatRate * 100), 0)}%)</dt>
                            <dd className="flex items-baseline gap-1.5 tabular-nums text-slate-900"><Difference value={state.priceDiffs?.vat} /><LiveCurrency value={state.vatAmount} /></dd>
                        </div>
                    </dl>
                    <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-200 pt-2.5">
                        <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-600">Σύνολο</div>
                            <div className="flex flex-wrap items-baseline gap-x-2">
                                <span className="text-2xl font-semibold leading-tight tracking-tight tabular-nums text-slate-900"><LiveCurrency value={state.grandTotal} /></span>
                                <Difference value={state.priceDiffs?.total} />
                            </div>
                        </div>
                        <Button variant="primary" icon={Save} onClick={actions.handleSaveOrder} disabled={state.isSaving} title="Αποθήκευση (Ctrl+S)">
                            {state.isSaving ? 'Αποθήκευση…' : 'Αποθήκευση'}
                        </Button>
                    </div>
                </div>
            </section>

            {editingItem && (
                <OrderWindow
                    title="Επεξεργασία SKU"
                    description={<span className="font-mono">{editingItem.sku}</span>}
                    icon={Pencil}
                    onClose={closeEditModal}
                    closeOnBackdrop
                    layer="z-50"
                    width="max-w-md"
                    bodyClassName="space-y-4 p-5"
                    footer={(
                        <>
                            <Button variant="quiet" onClick={closeEditModal}>Ακύρωση</Button>
                            <Button variant="primary" onClick={handleConfirmEdit}>Αποθήκευση</Button>
                        </>
                    )}
                >
                    {editVariants.length > 0 && (
                        <>
                            <Field label="Μέταλλο">
                                <select value={editFinish} onChange={e => handleEditFinishChange(e.target.value)} className={EDIT_SELECT}>
                                    {editFinishOptions.map(code => (
                                        <option key={code} value={code}>
                                            {FINISH_CODES[code] || code || 'Λουστρέ'}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Πέτρα">
                                <select value={editVariantSuffix} onChange={e => setEditVariantSuffix(e.target.value)} className={EDIT_SELECT}>
                                    {editStoneOptions.map(v => {
                                        const { stone } = getVariantComponents(v.suffix, editProduct?.gender, v.description);
                                        const stoneLabel = stone.name && stone.code
                                            ? `${stone.name} (${stone.code})`
                                            : (stone.name || stone.code || 'Χωρίς πέτρα');
                                        return (
                                            <option key={v.suffix} value={v.suffix}>
                                                {stoneLabel}
                                            </option>
                                        );
                                    })}
                                </select>
                            </Field>
                        </>
                    )}

                    {editSizeMode && (
                        <Field label={editSizeMode.type}>
                            <select value={editSizeInfo} onChange={e => setEditSizeInfo(e.target.value)} className={EDIT_SELECT}>
                                <option value="">Χωρίς {editSizeMode.type}</option>
                                {editSizeMode.sizes.map(size => (
                                    <option key={size} value={size}>{size}</option>
                                ))}
                            </select>
                        </Field>
                    )}

                    {editProduct && isXrCordEnamelSku(editProduct) && (
                        <>
                            <Field label="Χρώμα κορδονιού">
                                <select value={editCordColor || ''} onChange={e => setEditCordColor((e.target.value || undefined) as OrderItem['cord_color'])} className={EDIT_SELECT}>
                                    <option value="">Χωρίς επιλογή</option>
                                    {PRODUCT_OPTION_COLORS.map(color => (
                                        <option key={`edit-cord-${color}`} value={color}>
                                            {PRODUCT_OPTION_COLOR_LABELS[color]}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Χρώμα σμάλτου">
                                <select value={editEnamelColor || ''} onChange={e => setEditEnamelColor((e.target.value || undefined) as OrderItem['enamel_color'])} className={EDIT_SELECT}>
                                    <option value="">Χωρίς επιλογή</option>
                                    {PRODUCT_OPTION_COLORS.map(color => (
                                        <option key={`edit-enamel-${color}`} value={color}>
                                            {PRODUCT_OPTION_COLOR_LABELS[color]}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                        </>
                    )}
                </OrderWindow>
            )}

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

            {imagePreview && <ProductImageZoom key={imagePreview.imageUrl} imageUrl={imagePreview.imageUrl} sku={imagePreview.sku} onClose={() => setImagePreview(null)} />}
        </>
    );
};
