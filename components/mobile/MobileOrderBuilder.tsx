import ProductPhoto from '../products/ProductPhoto';
import { productTraitTest } from '../../utils/skuTraits';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import SetCompletionHints from '../products/SetCompletionHints';
import { orderItemsDraftSnapshot } from '../../lib/editorSnapshots';
import StoneCodeText from '../StoneCodeText';
import OrderPriceModeToggle from '../OrderBuilder/OrderPriceModeToggle';
import { getOrderCatalogPrice, getOrderPriceMode, setOrderItemsPriceMode, type OrderPriceMode } from '../../utils/orderPricing';
import { buildOrderCustomerFields, getRetailClientName, isRetailCustomerOrder } from '../../utils/orderCustomer';
import RetailClientField from '../orders/RetailClientField';
import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';
import { LiveCurrency } from '../ui/LiveNumber';

import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { Product, ProductVariant, Order, OrderItem, Customer, OrderStatus, VatRegime, Collection } from '../../types';
import {
    ArrowLeft, Save, Plus, Trash2, X, ChevronRight, ChevronDown, Check, AlertCircle, Store, Warehouse,
    ImageIcon, Camera, Minus, Percent, FolderKanban, Hash, Pencil
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { INTERNAL_CUSTOMER_ID, INTERNAL_CUSTOMER_NAME, RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME } from '../../lib/supabase';
import InternalOrderNotice from '../orders/InternalOrderNotice';
import { formatCurrency, getVariantComponents, findProductByScannedCode, resolveScannedVariant } from '../../utils/pricingEngine';
import SkuColorizedText from '../SkuColorizedText';
import FulfillmentModeToggle from '../consignments/FulfillmentModeToggle';
import ConsignmentBadge from '../consignments/ConsignmentBadge';
import { resolveTypedSkuColorParts } from '../../utils/skuProductPicker';
import { FINISH_CODES } from '../../constants';
import { generateOrderId } from '../../utils/orderUtils';
import { getSizingInfo } from '../../utils/sizing';
import { SKU_STONE_TEXT_COLORS } from '../../utils/skuColoring';
import { useUI } from '../UIProvider';
import { useAuth } from '../AuthContext';
import BarcodeScanner from '../BarcodeScanner';
import type { ScanFeedback } from '../../features/scanning/scannerTypes';
import MobileCustomerForm from './MobileCustomerForm';
import { SellerPicker } from '../OrderBuilder/SellerPicker';
import { extractRetailClientFromNotes } from '../../utils/retailNotes';
import { assignMissingOrderLineIds, getOrderItemMatchKey } from '../../utils/orderItemMatch';
import {
    cleanSpecialCreationNote,
    findSpecialCreationItemsMissingNotes,
    getSpecialCreationProductStub,
    isSpecialCreationSku,
    SPECIAL_CREATION_SKU,
} from '../../utils/specialCreationSku';
import { PRODUCT_OPTION_COLORS, PRODUCT_OPTION_COLOR_LABELS, getProductOptionColorLabel, isXrCordEnamelSku } from '../../utils/xrOptions';
import { useCollections } from '../../hooks/api/useCollections';
import { useCustomers } from '../../hooks/api/useOrders';
import { ordersRepository } from '../../features/orders';
import { invalidateAndRefetchAfterOrderMutation } from '../../lib/queryInvalidation';
import {
    allowsNewProductionPartOrderEdit,
    orderNeedsProductionEditDialog,
    PRODUCTION_EDIT_CHOICE_MESSAGE,
    PRODUCTION_EDIT_NEW_PART_HINT,
} from '../../features/production/orderProductionEdit';
import InventoryAvailabilityNote from '../inventory/InventoryAvailabilityNote';
import OrderTerritoryAlert from '../customers/OrderTerritoryAlert';
import {
    addMobileOrderBuilderItem,
    undoMobileOrderBuilderItem,
    buildMobileOrderBuilderCustomerSuggestions,
    buildMobileOrderBuilderEditFinishOptions,
    buildMobileOrderBuilderEditStoneOptions,
    buildMobileOrderBuilderEditVariantsByFinish,
    buildMobileOrderBuilderEditingProduct,
    buildMobileOrderBuilderEditingSizeMode,
    buildMobileOrderBuilderFinishOrder,
    buildMobileOrderBuilderItemEditState,
    buildMobileOrderBuilderItemUpdate,
    buildMobileOrderBuilderItems,
    buildMobileOrderBuilderTotals,
    buildMobileOrderBuilderVariantGroups,
    hydrateMobileOrderBuilderDraft,
    readMobileDraftSession,
    mobileDraftKey,
    LEGACY_MOBILE_DRAFT_KEY,
    serializeMobileOrderBuilderDraft,
} from '../../features/orders/mobileOrderBuilderHelpers';
import { MOBILE_HEADER_SURFACE } from './MobileScreenHeader';
import MobileSheet from './MobileSheet';
import SkuTypingList, { SkuTypingSizes } from './SkuTypingList';
import { buildSkuTyping, type SkuTypingRow } from '../../features/orders/skuTypingSuggestions';
import { useKeyboardViewport } from '../../hooks/useKeyboardViewport';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, Field, IconButton, INPUT, SearchField, SegmentedControl, StatusPill } from '../ui/kit';

interface Props {
    onBack: () => void;
    initialOrder: Order | null;
    products: Product[];
    /** When true (e.g. from SellerApp), always set seller_id/seller_name on save regardless of profile.role */
    attachSeller?: boolean;
    /** Prices a new order starts with. An order that exists, or a draft with items, keeps its own. */
    startPriceMode?: OrderPriceMode;
}

/** 44px high with 16px text, so that iOS does not zoom in on focus. */
const PHONE_INPUT = `h-11 text-base! ${INPUT}`;
const GROUP_LABEL = 'mb-1.5 block text-xs font-semibold text-slate-600';
/** Colour, size, cord and enamel of a line. */
const LINE_ATTRIBUTE = 'rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-medium text-slate-700';

const choiceClass = (active: boolean) => `min-h-11 rounded-xl border text-sm font-semibold transition-colors ${active ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white text-slate-700 active:bg-slate-50'}`;

// ─── Catalog Inline Browser (Seller Only) ─────────────────────────────────────
type CatalogStep = 'collections' | 'products';

interface CatalogBrowserProps {
    products: Product[];
    collections: Collection[];
    onSelectProduct: (product: Product) => void;
    /** Controlled: when provided, parent owns step/collection so state persists across unmount (e.g. after adding item) */
    step?: CatalogStep;
    onStepChange?: (step: CatalogStep) => void;
    selectedCollection?: Collection | null;
    onCollectionSelect?: (col: Collection | null) => void;
    /** When true, catalog takes more space (taller grid, larger cards) for easier selection */
    expanded?: boolean;
}

const CatalogBrowser: React.FC<CatalogBrowserProps> = ({ products, collections, onSelectProduct, step: controlledStep, onStepChange, selectedCollection: controlledCollection, onCollectionSelect, expanded }) => {
    const [internalStep, setInternalStep] = useState<CatalogStep>('collections');
    const [internalCollection, setInternalCollection] = useState<Collection | null>(null);
    const [searchTerm, setSearchTerm] = useState('');

    const step = controlledStep !== undefined ? controlledStep : internalStep;
    const setStep = onStepChange || setInternalStep;
    const selectedCollection = controlledCollection !== undefined ? controlledCollection : internalCollection;
    const setSelectedCollection = (col: Collection | null) => {
        if (onCollectionSelect) onCollectionSelect(col);
        else setInternalCollection(col);
    };

    const filteredProducts = useMemo(() => {
        if (!selectedCollection) return [];
        return products
            .filter(p =>
                p.collections?.includes(selectedCollection.id) &&
                !p.is_component &&
                (searchTerm === '' ||
                    (productTraitTest(searchTerm)?.(p) ?? (p.sku.toLowerCase().includes(searchTerm.toLowerCase()) ||
                    p.category.toLowerCase().includes(searchTerm.toLowerCase()))))
            )
            .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true, sensitivity: 'base' }));
    }, [selectedCollection, products, searchTerm]);

    if (step === 'collections') {
        return (
            <div>
                <p className={GROUP_LABEL}>Επιλέξτε συλλογή</p>
                {collections.length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-500">Δεν υπάρχουν συλλογές.</p>
                ) : (
                    <div className="divide-y divide-slate-100 border-y border-slate-100">
                        {collections.map(col => {
                            const previewProduct = products.find(p => p.collections?.includes(col.id) && p.image_url);
                            const count = products.filter(p => p.collections?.includes(col.id) && !p.is_component).length;
                            return (
                                <button
                                    key={col.id}
                                    type="button"
                                    onClick={() => { setSelectedCollection(col); setStep('products'); setSearchTerm(''); }}
                                    className="flex w-full items-center gap-3 py-2.5 text-left active:bg-slate-50"
                                >
                                    <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
                                        {previewProduct?.image_url
                                            ? <img src={previewProduct.image_url} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" />
                                            : <FolderKanban size={20} className="text-slate-400" aria-hidden />}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                        <span className="block text-base font-semibold leading-tight text-slate-900 wrap-break-word">{col.name}</span>
                                        <span className="block text-xs text-slate-500">{formatCount(count, 'είδος', 'είδη')}</span>
                                    </span>
                                    <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className={`flex flex-col gap-3 ${expanded ? 'min-h-0 flex-1' : ''}`}>
            <div className="flex shrink-0 items-center gap-1">
                <IconButton icon={ArrowLeft} label="Πίσω στις συλλογές" size="lg" className="-ml-2" onClick={() => { setStep('collections'); setSelectedCollection(null); }} />
                <span className="min-w-0 flex-1 truncate text-base font-semibold text-slate-900">{selectedCollection?.name}</span>
                <span className="shrink-0 text-xs text-slate-500">{formatCount(filteredProducts.length, 'είδος', 'είδη')}</span>
            </div>
            <SearchField skuAware label="Αναζήτηση στη συλλογή" placeholder="Αναζήτηση κωδικού..." value={searchTerm} onChange={setSearchTerm} className="h-11! shrink-0 [&>input]:text-base!" />
            <div className={`grid min-h-0 flex-1 grid-cols-3 gap-3 overflow-y-auto pb-1 landscape:grid-cols-4 ${expanded ? 'max-h-[60vh]' : 'max-h-96'}`}>
                {filteredProducts.map(p => (
                    <button key={p.sku} type="button" onClick={() => onSelectProduct(p)} className="min-w-0 text-left active:opacity-70">
                        <span className="grid aspect-square place-items-center overflow-hidden rounded-xl bg-slate-100">
                            {p.image_url
                                ? <ProductPhoto sku={p.sku} corner src={p.image_url} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" />
                                : <ImageIcon size={24} className="text-slate-400" aria-hidden />}
                        </span>
                        <span className="mt-1 block truncate text-sm"><SkuColorizedText sku={p.sku} suffix="" gender={p.gender} mono masterClassName="text-slate-900" /></span>
                        <span className="block truncate text-xs text-slate-500">{p.category}</span>
                    </button>
                ))}
                {filteredProducts.length === 0 && (
                    <p className="col-span-full py-8 text-center text-sm text-slate-500">Δεν βρέθηκαν προϊόντα.</p>
                )}
            </div>
        </div>
    );
};

// ─── Main Component ───────────────────────────────────────────────────────────
export default function MobileOrderBuilder(props: Props) {
    const { user, profile } = useAuth();
    const owner = user?.id || profile?.id || null;
    return <MobileOrderEditor key={JSON.stringify([owner, props.initialOrder?.id])} owner={owner} {...props} />;
}

function MobileOrderEditor({ owner, onBack, initialOrder, products, attachSeller = false, startPriceMode }: Props & { owner: string | null }) {
    const { showToast, confirm } = useUI();
    const { user, profile } = useAuth();
    const queryClient = useQueryClient();
    const { data: customers } = useCustomers();
    const { data: collections } = useCollections();

    const isSeller = profile?.role === 'seller';

    // ── Input Mode (seller only): 'sku' | 'catalog' ─────────────────────────
    const [inputMode, setInputMode] = useState<'sku' | 'catalog'>('sku');

    // ── Catalog browser state (lifted so we stay in same collection after adding item) ──
    const [catalogStep, setCatalogStep] = useState<CatalogStep>('collections');
    const [catalogCollection, setCatalogCollection] = useState<Collection | null>(null);
    const initialRetailNotes = extractRetailClientFromNotes(initialOrder?.notes);
    const initialIsRetailCustomer = !!initialOrder && isRetailCustomerOrder(initialOrder);

    const [opened] = useState(() => readMobileDraftSession(initialOrder ? null : owner));
    const [pendingDraft, setPendingDraft] = useState(opened.pending);
    const working = opened.working;
    const workingNotes = working ? extractRetailClientFromNotes(working.orderNotes || '') : null;
    // ── Order State ──────────────────────────────────────────────────────────
    const [customerName, setCustomerName] = useState(working?.customerName ?? (initialIsRetailCustomer ? RETAIL_CUSTOMER_NAME : (initialOrder?.customer_name || '')));
    const [customerPhone, setCustomerPhone] = useState(working?.customerPhone ?? (initialOrder?.customer_phone || ''));
    const [customerId, setCustomerId] = useState<string | null>(working?.customerId ?? (initialOrder?.customer_id || (initialIsRetailCustomer ? RETAIL_CUSTOMER_ID : null)));
    const [items, setItems] = useState<OrderItem[]>(() => buildMobileOrderBuilderItems(working?.items ?? initialOrder?.items ?? [], products));
    const [priceMode, setPriceMode] = useState<OrderPriceMode>(() => working?.priceMode ?? (initialOrder ? getOrderPriceMode(initialOrder.items || []) : startPriceMode ?? 'wholesale'));
    const handlePriceModeChange = (mode: OrderPriceMode) => {
        setPriceMode(mode);
        setItems(prev => setOrderItemsPriceMode(prev, products, mode));
    };
    const [vatRate, setVatRate] = useState<number>(working?.vatRate ?? initialOrder?.vat_rate ?? VatRegime.Standard);
    const [discountPercent, setDiscountPercent] = useState<number>(working?.discountPercent ?? (initialOrder?.discount_percent || 0));
    const [isSaving, setIsSaving] = useState(false);
    const [orderNotes, setOrderNotes] = useState(workingNotes?.cleanNotes ?? (initialRetailNotes.cleanNotes || ''));
    const [retailClientLabel, setRetailClientLabel] = useState(working?.retailClientLabel ?? workingNotes?.retailClientLabel ?? (initialOrder && isRetailCustomerOrder(initialOrder) ? getRetailClientName(initialOrder) : ''));

    // ── Seller / Πλασιέ State ──────────────────────────────────────────────
    const isAdmin = profile?.role === 'admin';
    const [mobSelectedSellerId, setMobSelectedSellerId] = useState<string | undefined>(
        initialOrder?.seller_id || (isSeller ? (profile?.id ?? user?.id) : undefined)
    );
    const [mobSelectedSellerName, setMobSelectedSellerName] = useState<string | undefined>(
        initialOrder?.seller_name || (isSeller ? (profile?.full_name || user?.email || undefined) : undefined)
    );
    const [mobSellerCommissionPercent, setMobSellerCommissionPercent] = useState<number | undefined>(
        initialOrder?.seller_commission_percent ?? (isSeller ? profile?.commission_percent : undefined)
    );

    const [cartExpanded, setCartExpanded] = useState(true);
    const [editingIndex, setEditingIndex] = useState<number | null>(null);
    const [editFinish, setEditFinish] = useState('');
    const [editVariantSuffix, setEditVariantSuffix] = useState('');
    const [editSizeInfo, setEditSizeInfo] = useState('');
    const [editCordColor, setEditCordColor] = useState<OrderItem['cord_color']>();
    const [editEnamelColor, setEditEnamelColor] = useState<OrderItem['enamel_color']>();

    // ── SKU Input State ──────────────────────────────────────────────────────
    const [input, setInput] = useState('');
    const [activeMaster, setActiveMaster] = useState<Product | null>(null);
    const [sizeMode, setSizeMode] = useState<ReturnType<typeof buildMobileOrderBuilderEditingSizeMode>>(null);
    const [selectedSize, setSelectedSize] = useState('');
    const [selectedCordColor, setSelectedCordColor] = useState<OrderItem['cord_color']>();
    const [selectedEnamelColor, setSelectedEnamelColor] = useState<OrderItem['enamel_color']>();
    const [selectedFinish, setSelectedFinish] = useState<string | null>(null); // step 1: metal (finish) chosen
    const [itemNotes, setItemNotes] = useState('');
    const [qty, setQty] = useState(1);
    const [defaultFulfillmentMode, setDefaultFulfillmentMode] = useState<'sale' | 'consignment'>('sale');
    const [showScanner, setShowScanner] = useState(false);
    const [showCustSuggestions, setShowCustSuggestions] = useState(false);
    const [showCreateClientScreen, setShowCreateClientScreen] = useState(false);
    const [resolvedVariant, setResolvedVariant] = useState<ProductVariant | null>(null);
    const [specialCreationUnitPriceStr, setSpecialCreationUnitPriceStr] = useState('');

    useRestartDraft('Παραγγελία', { customerName, customerPhone, customerId, items: orderItemsDraftSnapshot(items), vatRate, discountPercent, orderNotes, retailClientLabel, priceMode, mobSelectedSellerId, mobSelectedSellerName, mobSellerCommissionPercent, itemNotes, input, qty, selectedFinish, defaultFulfillmentMode, selectedSize, selectedCordColor, selectedEnamelColor, pendingEdit: editingIndex !== null ? { editFinish, editVariantSuffix, editSizeInfo, editCordColor, editEnamelColor } : null, specialCreationUnitPriceStr }, { identity: initialOrder?.id, busy: isSaving });

    const inputRef = useRef<HTMLInputElement>(null);
    // ── Typing codes: the field sits on the keyboard, the suggestions above it ──
    const [isTyping, setIsTyping] = useState(false);
    const [typedNotice, setTypedNotice] = useState<{ text: string; ok: boolean; id: number; added?: OrderItem } | null>(null);
    /** The open code came from the keyboard, so the next one will too. */
    const cameFromTypingRef = useRef(false);
    const keyboard = useKeyboardViewport();
    useEscapeToClose(() => stopTyping(), !isTyping || showScanner);
    useEffect(() => {
        if (!typedNotice) return undefined;
        const timer = window.setTimeout(() => setTypedNotice(null), typedNotice.added ? 5000 : 2600);
        return () => window.clearTimeout(timer);
    }, [typedNotice]);
    const isRetailCustomer = customerId === RETAIL_CUSTOMER_ID || customerName.trim() === RETAIL_CUSTOMER_NAME;

    // Group variants by finish (metal) for two-step selection
    const variantsByFinish = useMemo(() => buildMobileOrderBuilderVariantGroups(activeMaster), [activeMaster]);

    const finishOrder = useMemo(() => {
        return buildMobileOrderBuilderFinishOrder(variantsByFinish);
    }, [variantsByFinish]);

    const variantsForSelectedFinish = selectedFinish !== null ? (variantsByFinish[selectedFinish] || []) : [];

    const typing = useMemo(() => buildSkuTyping(input, products), [input, products]);
    const typedSkuColor = useMemo(() => resolveTypedSkuColorParts(typing.size ? typing.code : input, products), [input, products, typing]);

    const editingItem = editingIndex !== null ? items[editingIndex] : null;
    const territorySkus = useMemo(() => items.map(item => item.sku), [items]);
    const editingProduct = useMemo(() => buildMobileOrderBuilderEditingProduct(editingItem, products), [editingItem, products]);

    const editingVariants = editingProduct?.variants || [];
    const editingSizeMode = useMemo(() => {
        return buildMobileOrderBuilderEditingSizeMode(editingProduct);
    }, [editingProduct]);

    const editVariantsByFinish = useMemo(() => {
        return buildMobileOrderBuilderEditVariantsByFinish(editingProduct);
    }, [editingProduct]);

    const editFinishOptions = useMemo(() => {
        return buildMobileOrderBuilderEditFinishOptions(editVariantsByFinish);
    }, [editVariantsByFinish]);

    const editStoneOptions = useMemo(() => {
        return buildMobileOrderBuilderEditStoneOptions(editVariantsByFinish, editFinish);
    }, [editVariantsByFinish, editFinish]);

    /** Toasts stand where the keyboard is, so while typing the message goes to the top of the page. */
    const tell = (text: string, tone: 'success' | 'error') => {
        if (isTyping) setTypedNotice({ text, ok: tone === 'success', id: Date.now() });
        else showToast(text, tone);
    };

    const stopTyping = () => {
        setIsTyping(false);
        setTypedNotice(null);
        if (items.length > 0) setCartExpanded(true);
        inputRef.current?.blur();
    };

    /** Phones open the keyboard only for a focus inside the tap itself, so the field has to be there at once. */
    const startTyping = () => {
        flushSync(() => { closeActiveMaster(); setInput(''); setInputMode('sku'); setIsTyping(true); });
        inputRef.current?.focus();
    };

    const openTypedRow = (row: SkuTypingRow) => {
        const size = typing.enter?.key === row.key ? typing.size || '' : '';
        cameFromTypingRef.current = true;
        setActiveMaster(row.product);
        setResolvedVariant(row.choices > 0 ? null : row.variant || null);
        setSizeMode(getSizingInfo(row.product));
        setSelectedSize(size);
        setSelectedCordColor(undefined);
        setSelectedEnamelColor(undefined);
        setSelectedFinish(null);
        setItemNotes('');
        setQty(1);
        setInput('');
        setIsTyping(false);
        setTypedNotice(null);
    };

    const addTypedRow = (row: SkuTypingRow) => {
        const size = typing.enter?.key === row.key ? typing.size : undefined;
        const added = addLine(row.product, row.variant || null, { quantity: 1, size_info: size });
        if (navigator.vibrate) navigator.vibrate(30);
        setTypedNotice({ text: `${row.product.sku}${row.variant?.suffix || ''}${size ? `-${size}` : ''} στην παραγγελία`, ok: true, id: Date.now(), added });
        setInput('');
        inputRef.current?.focus();
    };

    const enterTyped = () => {
        if (!input.trim() || input.trim().toUpperCase() === SPECIAL_CREATION_SKU) return;
        if (typing.sizeToken && !typing.size) tell('Το μέγεθος δεν υποστηρίζεται για αυτόν τον κωδικό.', 'error');
        else if (typing.enter) openTypedRow(typing.enter);
        else tell(typing.rows.length > 0 ? 'Πατήστε έναν από τους κωδικούς της λίστας.' : 'Ο κωδικός δεν βρέθηκε.', 'error');
    };

    // ── Autosave draft to sessionStorage (new orders only) ──────────────────
    const restoreDraft = async () => {
        const draft = pendingDraft;
        if (!draft) return;
        if ((items.length > 0 || customerName) && await confirm({
            title: 'Συνέχεια προηγούμενης παραγγελίας',
            message: 'Όσα έχετε βάλει τώρα θα αντικατασταθούν από την προηγούμενη παραγγελία.',
            confirmText: 'Αντικατάσταση',
            cancelText: 'Ακύρωση',
        }) !== true) return;
        const hydrated = hydrateMobileOrderBuilderDraft(draft, products);
        const parsedDraftNotes = extractRetailClientFromNotes(hydrated.orderNotes || '');
        setCustomerName(hydrated.customerName);
        setCustomerPhone(hydrated.customerPhone);
        setCustomerId(hydrated.customerId);
        setItems(hydrated.items);
        setPriceMode((hydrated.items.length === 0 && startPriceMode) || hydrated.priceMode);
        setVatRate(hydrated.vatRate);
        setDiscountPercent(hydrated.discountPercent);
        setOrderNotes(parsedDraftNotes.cleanNotes || '');
        setRetailClientLabel(draft.retailClientLabel !== undefined ? draft.retailClientLabel : parsedDraftNotes.retailClientLabel);
        setPendingDraft(null);
    };

    // The autosave clears or keeps the storage, according to what is on the screen.
    const discardDraft = () => setPendingDraft(null);

    const writeDraft = useCallback((value: string | null, resolveLegacy = false) => {
        if (initialOrder || !owner) return;
        try {
            const key = mobileDraftKey(owner);
            if (value === null) sessionStorage.removeItem(key);
            else sessionStorage.setItem(key, value);
            // Migrate only the exact old snapshot, and only after the new write succeeded.
            if (resolveLegacy && opened.legacy !== null && sessionStorage.getItem(LEGACY_MOBILE_DRAFT_KEY) === opened.legacy) {
                sessionStorage.removeItem(LEGACY_MOBILE_DRAFT_KEY);
            }
        } catch (e) {
            console.warn('Draft autosave skipped:', e);
        }
    }, [initialOrder, owner, opened]);

    useEffect(() => {
        if (initialOrder || !owner) return;
        const active = items.length || customerName
            ? { customerName, customerPhone, customerId, items, vatRate, discountPercent, orderNotes, retailClientLabel, priceMode }
            : null;
        if (opened.legacy && pendingDraft) {
            writeDraft(active ? serializeMobileOrderBuilderDraft(active, null, true) : null);
        } else {
            writeDraft(pendingDraft ? serializeMobileOrderBuilderDraft(pendingDraft, active)
                : active ? serializeMobileOrderBuilderDraft(active) : null, !pendingDraft);
        }
    }, [customerName, customerPhone, customerId, items, vatRate, discountPercent, orderNotes, retailClientLabel, priceMode, initialOrder, owner, pendingDraft, opened, writeDraft]);

    // Saving/discarding the visible order resolves B only; A is still waiting for its own answer.
    const finishActiveDraft = useCallback(() => writeDraft(!opened.legacy && pendingDraft ? serializeMobileOrderBuilderDraft(pendingDraft) : null), [opened, pendingDraft, writeDraft]);

    const handleUseInternalCustomer = () => {
        setCustomerId(INTERNAL_CUSTOMER_ID);
        setCustomerName(INTERNAL_CUSTOMER_NAME);
        setCustomerPhone('');
        setRetailClientLabel('');
        setShowCustSuggestions(false);
    };
    const isInternalCustomer = customerId === INTERNAL_CUSTOMER_ID || customerName.trim() === INTERNAL_CUSTOMER_NAME;

    const handleUseRetailCustomer = () => {
        setCustomerId(RETAIL_CUSTOMER_ID);
        setCustomerName(RETAIL_CUSTOMER_NAME);
        setCustomerPhone('');
        setVatRate(VatRegime.Standard);
        setShowCustSuggestions(false);
    };

    const handleSelectCustomer = (c: Customer) => {
        if (c.id === RETAIL_CUSTOMER_ID || c.full_name === RETAIL_CUSTOMER_NAME) {
            handleUseRetailCustomer();
            return;
        }
        setCustomerId(c.id);
        setCustomerName(c.full_name);
        setCustomerPhone(c.phone || '');
        setVatRate(c.vat_rate !== undefined && c.vat_rate !== null ? c.vat_rate : VatRegime.Standard);
        setShowCustSuggestions(false);
    };

    const handleSelectMaster = (p: Product) => {
        cameFromTypingRef.current = false;
        setIsTyping(false);
        setActiveMaster(p);
        setResolvedVariant(null);
        setInput('');
        setSelectedFinish(null);
        setSizeMode(buildMobileOrderBuilderEditingSizeMode(p));
        setSelectedSize('');
        setSelectedCordColor(undefined);
        setSelectedEnamelColor(undefined);
        setItemNotes('');
        setQty(1);
    };

    const handleAddSpecialCreation = () => {
        const cleanedNote = cleanSpecialCreationNote(itemNotes);
        if (!cleanedNote) {
            tell('Η σημείωση είναι υποχρεωτική για κάθε ειδική δημιουργία (SP).', 'error');
            return;
        }
        const normalized = specialCreationUnitPriceStr.trim().replace(',', '.');
        const unit = parseFloat(normalized);
        if (Number.isNaN(unit) || unit < 0) {
            tell('Καταχωρήστε έγκυρη μονάδα τιμής (€) για το SP.', 'error');
            return;
        }
        const rounded = Math.round(unit * 100) / 100;
        const newItem: OrderItem = {
            sku: SPECIAL_CREATION_SKU,
            quantity: qty,
            price_at_order: rounded,
            product_details: getSpecialCreationProductStub(),
            notes: cleanedNote,
            line_id: crypto.randomUUID(),
            fulfillment_mode: defaultFulfillmentMode,
        };
        setItems(prev => [newItem, ...prev]);
        tell('Προστέθηκε ειδική δημιουργία (SP).', 'success');
        setSpecialCreationUnitPriceStr('');
        setItemNotes('');
        setQty(1);
        setInput('');
        if (isTyping) inputRef.current?.focus();
    };

    const addLine = (product: Product, variant: ProductVariant | null, options: Pick<OrderItem, 'quantity'> & Partial<OrderItem>) => {
        const newItem: OrderItem = {
            sku: product.sku,
            variant_suffix: variant?.suffix,
            price_at_order: getOrderCatalogPrice(product, variant?.suffix, priceMode),
            price_mode: priceMode,
            product_details: product,
            fulfillment_mode: defaultFulfillmentMode,
            ...options,
        };
        setItems(prev => addMobileOrderBuilderItem(prev, newItem));
        return newItem;
    };

    const handleAddItem = (variant: ProductVariant | null) => {
        if (!activeMaster) return;
        const added = addLine(activeMaster, variant, {
            quantity: qty,
            size_info: selectedSize || undefined,
            cord_color: selectedCordColor,
            enamel_color: selectedEnamelColor,
            notes: itemNotes || undefined,
        });
        const code = `${activeMaster.sku}${variant?.suffix || ''}${selectedSize ? `-${selectedSize}` : ''}`;
        // A piece that was typed in full is done: straight on to the next code.
        const typeNext = cameFromTypingRef.current && (!!resolvedVariant || !activeMaster.variants?.length);
        setResolvedVariant(null);
        setSelectedFinish(null);
        setSelectedSize('');
        setSelectedCordColor(undefined);
        setSelectedEnamelColor(undefined);
        setItemNotes('');
        setQty(1);
        setCartExpanded(false);
        if (typeNext) {
            startTyping();
            setTypedNotice({ text: `${code} στην παραγγελία`, ok: true, id: Date.now(), added });
        } else {
            showToast(`${code} προστέθηκε`, 'success');
        }
    };

    // Called from CatalogBrowser when user taps a product
    const handleCatalogSelectProduct = (p: Product) => {
        handleSelectMaster(p);
    };

    /** The scanner stays open, covers the toasts, and shows this answer itself. */
    const handleScan = (code: string): ScanFeedback => {
        if (isSpecialCreationSku(code.trim().toUpperCase())) {
            return { ok: false, message: 'Για SP πληκτρολογήστε SP, τιμή μονάδας και «Προσθήκη SP».' };
        }
        const match = findProductByScannedCode(code, products);
        if (!match) return { ok: false, message: 'Ο κωδικός δεν βρέθηκε. Δεν προστέθηκε.' };
        const { product } = match;
        if (product.is_component) return { ok: false, message: 'Είναι εξάρτημα. Δεν προστέθηκε.' };
        const variant = resolveScannedVariant(product, match.variant);
        if (variant === null) return { ok: false, message: 'Κύριος κωδικός. Σαρώστε την παραλλαγή.' };

        const unitPrice = getOrderCatalogPrice(product, variant?.suffix, priceMode);
        const newItem: OrderItem = { sku: product.sku, variant_suffix: variant?.suffix, quantity: 1, price_at_order: unitPrice, price_mode: priceMode, product_details: product, fulfillment_mode: defaultFulfillmentMode };
        setItems(prev => addMobileOrderBuilderItem(prev, newItem));
        const line = addMobileOrderBuilderItem(items, newItem).find(item => getOrderItemMatchKey(item) === getOrderItemMatchKey(newItem));
        return { ok: true, message: `Στην παραγγελία: ${formatNumber(line?.quantity ?? 1)} τεμ.` };
    };

    const updateItemVariantAndSize = (
        itemIndex: number,
        nextVariantSuffix: string | undefined,
        nextSizeInfo: string | undefined,
        nextCordColor?: OrderItem['cord_color'],
        nextEnamelColor?: OrderItem['enamel_color']
    ) => {
        setItems(prev => buildMobileOrderBuilderItemUpdate(prev, itemIndex, nextVariantSuffix, nextSizeInfo, nextCordColor, nextEnamelColor, products));
    };

    const openItemEditor = (idx: number) => {
        const item = items[idx];
        if (!item) return;
        if (isSpecialCreationSku(item.sku)) return;
        setEditingIndex(idx);

        const editState = buildMobileOrderBuilderItemEditState(item, products);
        setEditFinish(editState.editFinish);
        setEditVariantSuffix(editState.editVariantSuffix);
        setEditSizeInfo(editState.editSizeInfo);
        setEditCordColor(editState.editCordColor);
        setEditEnamelColor(editState.editEnamelColor);
    };

    const handleEditFinishChange = (finishCode: string) => {
        setEditFinish(finishCode);
        const options = buildMobileOrderBuilderEditStoneOptions(editVariantsByFinish, finishCode);
        if (options.length === 0) return;
        const hasCurrent = options.some(v => v.suffix === editVariantSuffix);
        setEditVariantSuffix(hasCurrent ? editVariantSuffix : options[0].suffix);
    };

    const closeItemEditor = () => {
        setEditingIndex(null);
        setEditFinish('');
        setEditVariantSuffix('');
        setEditSizeInfo('');
        setEditCordColor(undefined);
        setEditEnamelColor(undefined);
    };

    /** Escape, a tap outside or the close button: ask before dropping a changed line. */
    const requestCloseItemEditor = async () => {
        if (editingItem) {
            const saved = buildMobileOrderBuilderItemEditState(editingItem, products);
            const changed = saved.editFinish !== editFinish || saved.editVariantSuffix !== editVariantSuffix || saved.editSizeInfo !== editSizeInfo
                || saved.editCordColor !== editCordColor || saved.editEnamelColor !== editEnamelColor;
            if (changed && !await confirm({
                title: 'Έξοδος χωρίς αποθήκευση',
                message: 'Οι αλλαγές στο είδος δεν έχουν αποθηκευτεί. Θέλετε να κλείσετε το παράθυρο;',
                confirmText: 'Έξοδος',
            })) return;
        }
        closeItemEditor();
    };

    const handleConfirmItemEdit = () => {
        if (editingIndex === null) return;
        const nextVariant = editingVariants.length > 0 ? editVariantSuffix : undefined;
        updateItemVariantAndSize(editingIndex, nextVariant, editSizeInfo || undefined, editCordColor, editEnamelColor);
        showToast('Το είδος ενημερώθηκε.', 'success');
        closeItemEditor();
    };

    const { subtotal, discountAmount, netAmount, vatAmount, grandTotal, consignmentSubtotal, consignmentValue } = buildMobileOrderBuilderTotals(items, discountPercent, vatRate);

    const performOrderSave = useCallback(async (customerNameVal: string, customerPhoneVal: string, customerIdVal: string | null, vatRateVal: number) => {
        if (findSpecialCreationItemsMissingNotes(items).length > 0) {
            showToast('Συμπληρώστε σημείωση σε κάθε ειδική δημιουργία (SP) πριν την αποθήκευση.', 'error');
            return;
        }
        const { customer_id: effectiveCustomerId, customer_name: effectiveCustomerName, customer_phone: effectiveCustomerPhone, notes: composedNotes } = buildOrderCustomerFields({ customer_id: customerIdVal, customer_name: customerNameVal, customer_phone: customerPhoneVal, notes: orderNotes }, retailClientLabel);
        const itemsWithLineIds = assignMissingOrderLineIds(items.map((item) => isSpecialCreationSku(item.sku)
            ? { ...item, notes: cleanSpecialCreationNote(item.notes) }
            : item));
        const orderPayload: Order = {
            id: initialOrder?.id || generateOrderId(),
            customer_name: effectiveCustomerName,
            customer_phone: effectiveCustomerPhone,
            customer_id: effectiveCustomerId,
            seller_id: mobSelectedSellerId || ((attachSeller || isSeller) ? (profile?.id ?? user?.id) : undefined),
            seller_name: mobSelectedSellerName || ((attachSeller || isSeller) ? (profile?.full_name || user?.email || undefined) : undefined),
            seller_commission_percent: mobSelectedSellerId ? mobSellerCommissionPercent : undefined,
            items: itemsWithLineIds,
            total_price: grandTotal,
            vat_rate: vatRateVal,
            discount_percent: discountPercent,
            status: initialOrder?.status || OrderStatus.Pending,
            created_at: initialOrder?.created_at || new Date().toISOString(),
            notes: composedNotes,
            tags: initialOrder?.tags || []
        };
        if (initialOrder) {
            let isNewPart: boolean | undefined = undefined;

            if (orderNeedsProductionEditDialog(initialOrder.status)) {
                const allowsNewPart = allowsNewProductionPartOrderEdit(initialOrder, orderPayload);
                const choice = await confirm({
                    title: 'Τύπος Αλλαγής',
                    message: allowsNewPart
                        ? PRODUCTION_EDIT_CHOICE_MESSAGE
                        : `${PRODUCTION_EDIT_CHOICE_MESSAGE} ${PRODUCTION_EDIT_NEW_PART_HINT}`,
                    confirmText: 'Νέο Τμήμα',
                    thirdOptionText: 'Τροποποίηση',
                    cancelText: 'Ακύρωση',
                    confirmDisabled: !allowsNewPart,
                });
                if (choice === null) return;
                isNewPart = choice === true;
            }

            await ordersRepository.updateOrder(orderPayload, isNewPart);
        } else {
            await ordersRepository.saveOrder(orderPayload);
        }
        await invalidateAndRefetchAfterOrderMutation(queryClient);
        await queryClient.refetchQueries({ queryKey: ['customers'], type: 'active' });
        finishActiveDraft();
        onBack();
    }, [initialOrder, items, grandTotal, discountPercent, orderNotes, retailClientLabel, attachSeller, isSeller, profile?.id, profile?.full_name, user?.id, user?.email, queryClient, onBack, confirm, finishActiveDraft, mobSelectedSellerId, mobSelectedSellerName, mobSellerCommissionPercent]);

    const handleSaveOrder = async () => {
        if (findSpecialCreationItemsMissingNotes(items).length > 0) {
            showToast('Συμπληρώστε σημείωση σε κάθε ειδική δημιουργία (SP) πριν την αποθήκευση.', 'error');
            return;
        }
        if (items.length === 0) { showToast('Η παραγγελία είναι κενή.', 'error'); return; }
        if (!customerName) {
            setShowCreateClientScreen(true);
            return;
        }
        setIsSaving(true);
        try {
            await performOrderSave(customerName, customerPhone, customerId, vatRate);
        } catch (e) {
            showToast('Σφάλμα αποθήκευσης', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleCreateClientAndSaveOrder = async (form: Customer) => {
        try {
            const saved = await ordersRepository.saveCustomer(form);
            if (!saved) { showToast('Σφάλμα αποθήκευσης πελάτη.', 'error'); return; }
            setCustomerId(saved.id);
            setCustomerName(saved.full_name);
            setCustomerPhone(saved.phone || '');
            if (saved.vat_rate !== undefined && saved.vat_rate !== null) setVatRate(saved.vat_rate);
            setShowCreateClientScreen(false);
            setIsSaving(true);
            await performOrderSave(saved.full_name, saved.phone || '', saved.id, saved.vat_rate ?? VatRegime.Standard);
        } catch (e) {
            showToast('Σφάλμα αποθήκευσης', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const handleBackNav = async () => {
        if (items.length === 0 && !customerName) { onBack(); return; }
        const choice = await confirm({
            title: 'Αποχώρηση από παραγγελία',
            message: 'Θέλετε να αποθηκεύσετε την παραγγελία πριν φύγετε;',
            isDestructive: false,
            confirmText: 'Αποθήκευση',
            cancelText: 'Απόρριψη και έξοδος'
        });
        if (choice === true) {
            await handleSaveOrder();
        } else if (choice === false) {
            finishActiveDraft();
            onBack();
        }
        // if null/undefined (dialog dismissed) — stay
    };

    const filteredCustomers = useMemo(() => buildMobileOrderBuilderCustomerSuggestions(isSeller ? customers?.filter(c => c.id !== INTERNAL_CUSTOMER_ID) : customers, customerName), [customers, customerName, isSeller]);

    const emptyCustomer: Customer = { id: '', full_name: '', created_at: '' };

    const activeMasterLines = activeMaster ? items.filter(i => i.sku === activeMaster.sku).length : 0;
    const closeActiveMaster = () => { setActiveMaster(null); setSelectedFinish(null); setResolvedVariant(null); setSelectedCordColor(undefined); setSelectedEnamelColor(undefined); };

    return (
        <div className="relative flex h-full min-h-0 flex-col bg-slate-50">

            {/* When saving an order without a customer */}
            {showCreateClientScreen && (
                <MobileCustomerForm
                    customer={emptyCustomer}
                    onSave={handleCreateClientAndSaveOrder}
                    onCancel={() => setShowCreateClientScreen(false)}
                />
            )}

            <div className={`z-20 flex items-center gap-1 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))] ${MOBILE_HEADER_SURFACE}`}>
                <IconButton icon={ArrowLeft} label="Αποχώρηση από την παραγγελία" size="lg" onClick={handleBackNav} />
                <h1 className="min-w-0 truncate font-display text-xl font-bold text-slate-900">
                    {initialOrder ? `Επεξεργασία #${initialOrder.id.slice(-6)}` : 'Νέα παραγγελία'}
                </h1>
            </div>

            {pendingDraft && (
                <div role="status" className="z-10 flex shrink-0 items-center gap-2 border-b border-amber-200 bg-amber-50 py-1.5 pl-4 pr-2">
                    <AlertCircle size={18} className="shrink-0 text-amber-700" aria-hidden />
                    <span className="min-w-0 flex-1 text-sm font-medium leading-tight text-amber-900">Βρέθηκε μη αποθηκευμένη παραγγελία. Συνέχεια;</span>
                    <Button onClick={restoreDraft} className="h-11 px-3!">Ναι</Button>
                    <Button variant="quiet" onClick={discardDraft} className="h-11 px-3!">Όχι</Button>
                </div>
            )}

            <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto overscroll-contain bg-white landscape:mx-auto landscape:w-full landscape:max-w-3xl">

                {/* ── Customer ── */}
                <section className="space-y-3 p-4" aria-label="Πελάτης">
                    {isRetailCustomer ? <RetailClientField
                        value={retailClientLabel} onChange={setRetailClientLabel}
                        onChangeCustomer={() => { setCustomerId(null); setCustomerName(''); setRetailClientLabel(''); setCustomerPhone(''); }}
                    /> : <>
                        <div className="relative">
                            <label htmlFor="mobile-order-customer" className={GROUP_LABEL}>Πελάτης</label>
                            <div className="relative">
                                <input
                                    id="mobile-order-customer"
                                    className={`pr-10 font-semibold ${PHONE_INPUT}`}
                                    placeholder="Όνομα πελάτη..."
                                    autoComplete="off"
                                    value={customerName}
                                    onChange={e => { setCustomerName(e.target.value); setShowCustSuggestions(true); setCustomerId(null); }}
                                    onFocus={() => setShowCustSuggestions(true)}
                                />
                                {customerId && <Check size={18} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-laurel-600" aria-label="Επιλεγμένος πελάτης" />}
                            </div>
                            {showCustSuggestions && customerName && !customerId && filteredCustomers.length > 0 && (
                                <div className="absolute inset-x-0 top-full z-50 mt-1 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                                    {filteredCustomers.map(c => (
                                        <button key={c.id} type="button" onClick={() => handleSelectCustomer(c)} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left active:bg-slate-50">
                                            <span className="min-w-0 text-base font-medium text-slate-900">{c.full_name}</span>
                                            <span className="shrink-0 text-xs tabular-nums text-slate-500">{c.phone}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        {isInternalCustomer ? <InternalOrderNotice /> : !customerId && (
                            <div className="flex gap-2">
                                <Button icon={Store} onClick={handleUseRetailCustomer} className="h-11 flex-1 px-3!">Λιανική</Button>
                                {!isSeller && <Button icon={Warehouse} onClick={handleUseInternalCustomer} className="h-11 flex-1 px-3!">Εσωτερική</Button>}
                            </div>
                        )}
                    </>}
                    {!isRetailCustomer && customerId && <OrderTerritoryAlert customerId={customerId} skus={territorySkus} compact />}
                    <Field label="Τηλέφωνο">
                        <input id="mobile-order-phone" type="tel" autoComplete="tel" value={customerPhone}
                            onChange={event => setCustomerPhone(event.target.value)} placeholder="Τηλέφωνο επικοινωνίας"
                            className={`tabular-nums ${PHONE_INPUT}`} />
                    </Field>
                </section>

                {/* ── Add items ── */}
                <section className="space-y-3 p-4" aria-label="Προσθήκη ειδών">
                    <SetCompletionHints products={products} items={items} activeProduct={activeMaster} activeSuffix={resolvedVariant?.suffix} onChoose={(product, suffix) => {
                        handleSelectMaster(product);
                        setResolvedVariant(product.variants?.find((variant) => variant.suffix === suffix) || null);
                    }} />

                    {!activeMaster && (
                        <>
                            {isSeller && (
                                <SegmentedControl<'sku' | 'catalog'>
                                    label="Τρόπος προσθήκης"
                                    value={inputMode}
                                    onChange={setInputMode}
                                    options={[{ value: 'sku', label: 'Κωδικός', icon: Hash }, { value: 'catalog', label: 'Κατάλογος', icon: FolderKanban }]}
                                    className="w-full [&>button]:h-10 [&>button]:flex-1"
                                />
                            )}

                            {/* SKU mode */}
                            {inputMode === 'sku' && (
                                <div
                                    className={isTyping ? 'ilios-veil-soft fixed inset-x-0 z-60 flex flex-col bg-white' : 'space-y-3'}
                                    style={isTyping ? { top: keyboard?.top ?? 0, height: keyboard?.height ?? '100dvh' } : undefined}
                                    // A tap on a row or a size must not put the keyboard away.
                                    onMouseDown={isTyping ? event => { if (!(event.target as HTMLElement).closest('input, textarea')) event.preventDefault(); } : undefined}
                                    role={isTyping ? 'dialog' : undefined}
                                    aria-modal={isTyping || undefined}
                                    aria-label={isTyping ? 'Πληκτρολόγηση κωδικών' : undefined}
                                >
                                    {isTyping && (
                                        <div key="typing-header" className={`flex items-center gap-2 px-2 pb-1.5 pt-[max(0.375rem,env(safe-area-inset-top,0px))] ${MOBILE_HEADER_SURFACE}`}>
                                            <div className="min-w-0 flex-1 pl-2" aria-live="polite">
                                                {typedNotice ? (
                                                    <p key={typedNotice.id} className={`ilios-panel-in flex items-center gap-2 text-sm font-semibold ${typedNotice.ok ? 'text-laurel-800' : 'text-red-700'}`}>
                                                        {typedNotice.ok ? <Check size={18} strokeWidth={2.5} className="shrink-0" aria-hidden /> : <AlertCircle size={18} className="shrink-0" aria-hidden />}
                                                        <span className="min-w-0">{typedNotice.text}</span>
                                                    </p>
                                                ) : (
                                                    <p className="truncate text-sm font-semibold tabular-nums text-slate-700">
                                                        {items.length > 0 ? `${formatCount(items.reduce((sum, item) => sum + item.quantity, 0), 'τεμάχιο', 'τεμάχια')} · ${formatCurrency(grandTotal)}` : 'Προσθήκη ειδών'}
                                                    </p>
                                                )}
                                            </div>
                                            {typedNotice?.added && (
                                                <Button variant="quiet" className="h-11 shrink-0 px-3!" onClick={() => {
                                                    const { added } = typedNotice;
                                                    if (added) setItems(prev => undoMobileOrderBuilderItem(prev, added));
                                                    setTypedNotice(null);
                                                }}>Αναίρεση</Button>
                                            )}
                                            <Button variant="quiet" onClick={stopTyping} className="h-11 shrink-0 px-4!">Τέλος</Button>
                                        </div>
                                    )}
                                    {isTyping && (input.trim().toUpperCase() === SPECIAL_CREATION_SKU
                                        ? <div key="typing-list" className="min-h-0 flex-1" />
                                        : <SkuTypingList key="typing-list" input={input} typing={typing} items={items} onOpen={openTypedRow} onAdd={addTypedRow} onInputChange={value => { setInput(value.toUpperCase()); inputRef.current?.focus(); }}
                                            priceOf={row => getOrderCatalogPrice(row.product, row.variant?.suffix, priceMode)} />)}
                                    {input.trim().toUpperCase() === SPECIAL_CREATION_SKU && (
                                        <div key="special" className={`space-y-3 rounded-xl bg-violet-50 p-3 ${isTyping ? 'mx-3 max-h-full overflow-y-auto' : ''}`}>
                                            <p className="text-sm font-semibold text-violet-900">Ειδική δημιουργία (SP)</p>
                                            <Field label="Τιμή μονάδας (€)">
                                                <input
                                                    type="text"
                                                    inputMode="decimal"
                                                    value={specialCreationUnitPriceStr}
                                                    onChange={e => setSpecialCreationUnitPriceStr(e.target.value)}
                                                    className={`font-semibold tabular-nums ${PHONE_INPUT}`}
                                                />
                                            </Field>
                                            <Field label="Σημείωση SP (υποχρεωτική)">
                                                <input
                                                    type="text"
                                                    value={itemNotes}
                                                    onChange={e => setItemNotes(e.target.value)}
                                                    required
                                                    aria-label="Υποχρεωτική σημείωση ειδικής δημιουργίας SP"
                                                    placeholder="Περιγράψτε τι ακριβώς είναι αυτή η ειδική δημιουργία…"
                                                    className={PHONE_INPUT}
                                                />
                                            </Field>
                                            <Button icon={Plus} size="lg" onClick={handleAddSpecialCreation} className="w-full">Προσθήκη SP</Button>
                                        </div>
                                    )}
                                    {isTyping && <SkuTypingSizes key="typing-sizes" typing={typing} onInputChange={value => { setInput(value); inputRef.current?.focus(); }} />}
                                    <div key="code" className={`flex gap-2 ${isTyping ? 'shrink-0 px-3 pb-3 pt-2' : ''}`}>
                                        <div className="relative min-w-0 flex-1">
                                            {input.trim() ? (
                                                <div className={`pointer-events-none absolute inset-0 z-20 flex items-center overflow-hidden whitespace-nowrap border border-transparent pl-3 font-mono font-bold tracking-wide ${isTyping ? 'pr-12 text-2xl' : 'pr-3 text-lg'}`} aria-hidden>
                                                    <SkuColorizedText
                                                        sku={typedSkuColor.master || input.trim().toUpperCase()}
                                                        suffix={typedSkuColor.suffix}
                                                        gender={typedSkuColor.gender}
                                                        mono
                                                        masterClassName="text-slate-900"
                                                    />
                                                    {typing.size && <span className="text-blue-600" title={`Μέγεθος ${typing.size}`}>{input.trim().toUpperCase().slice(typing.code.length)}</span>}
                                                </div>
                                            ) : null}
                                            <input
                                                ref={inputRef}
                                                type="text"
                                                value={input}
                                                onChange={e => setInput(e.target.value.toUpperCase())}
                                                onFocus={() => setIsTyping(true)}
                                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); enterTyped(); } }}
                                                placeholder={isTyping ? 'Κωδικός' : 'Κωδικός ή πλήρης κωδ. (π.χ. SK005PAK)'}
                                                aria-label="Κωδικός είδους"
                                                autoComplete="off"
                                                autoCapitalize="characters"
                                                autoCorrect="off"
                                                enterKeyHint="go"
                                                spellCheck={false}
                                                className={`relative z-10 w-full rounded-xl border border-slate-300 bg-white pl-3 font-mono font-bold ${isTyping ? 'h-14 pr-12 text-2xl' : 'h-12 pr-3 text-lg'} uppercase tracking-wide outline-hidden transition-colors placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-500 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 ${input.trim() ? 'text-transparent caret-slate-900' : 'text-slate-900'}`}
                                            />
                                            {isTyping && input ? (
                                                <button type="button" aria-label="Καθαρισμός κωδικού" onClick={() => { setInput(''); inputRef.current?.focus(); }} className="absolute inset-y-0 right-0 z-30 grid w-12 place-items-center text-slate-500">
                                                    <X size={20} aria-hidden />
                                                </button>
                                            ) : null}
                                        </div>
                                        <IconButton icon={Camera} label="Σάρωση κωδικού" size="lg" bordered onClick={() => { inputRef.current?.blur(); setShowScanner(true); }} className={isTyping ? 'h-14! w-14!' : 'h-12! w-12!'} />
                                    </div>
                                </div>
                            )}

                            {/* Catalogue mode (seller only) */}
                            {inputMode === 'catalog' && isSeller && collections && (
                                <div className="flex max-h-[75vh] min-h-[50vh] flex-col overflow-y-auto">
                                    <CatalogBrowser
                                        products={products}
                                        collections={collections}
                                        onSelectProduct={handleCatalogSelectProduct}
                                        step={catalogStep}
                                        onStepChange={setCatalogStep}
                                        selectedCollection={catalogCollection}
                                        onCollectionSelect={setCatalogCollection}
                                        expanded
                                    />
                                </div>
                            )}

                            <div className="[&_button]:min-h-10 [&_button]:text-xs">
                                <FulfillmentModeToggle
                                    value={defaultFulfillmentMode}
                                    onChange={setDefaultFulfillmentMode}
                                    label="Νέα είδη"
                                    compact
                                />
                            </div>
                        </>
                    )}

                    {/* Chosen code: options, then metal and stone, or the variant that was typed in full */}
                    {activeMaster && (
                        <div className="space-y-4">
                            <div className="flex items-start gap-3">
                                <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                                    {activeMaster.image_url
                                        ? <ProductPhoto sku={activeMaster.sku} src={activeMaster.image_url} className="h-full w-full object-cover" alt={activeMaster.sku} />
                                        : <ImageIcon size={26} className="text-slate-400" aria-hidden />}
                                </div>
                                <div className="min-w-0 flex-1">
                                    <p className="text-lg leading-tight wrap-break-word"><SkuColorizedText sku={activeMaster.sku} suffix={resolvedVariant?.suffix ?? ''} gender={activeMaster.gender} mono masterClassName="text-slate-900" /></p>
                                    <p className="mt-0.5 text-xs text-slate-500">{activeMaster.category}</p>
                                    {activeMasterLines > 0 && (
                                        <StatusPill tone="success" icon={Check} className="mt-1.5">{formatNumber(activeMasterLines)} προστέθηκαν</StatusPill>
                                    )}
                                </div>
                                <IconButton icon={X} label="Επιστροφή στην αναζήτηση" size="lg" bordered onClick={() => { if (cameFromTypingRef.current) startTyping(); else closeActiveMaster(); }} />
                            </div>

                            {sizeMode && (
                                <div>
                                    <span className={GROUP_LABEL}>Επιλογή {sizeMode.type} <span className="font-normal text-slate-500">(προαιρετικό)</span></span>
                                    <div className="grid grid-cols-5 gap-1.5 landscape:grid-cols-8">
                                        {sizeMode.sizes.map(s => (
                                            <button key={s} type="button" aria-pressed={selectedSize === s} onClick={() => setSelectedSize(s === selectedSize ? '' : s)} className={`tabular-nums ${choiceClass(selectedSize === s)}`}>
                                                {s}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {isXrCordEnamelSku(activeMaster.sku) && (
                                <>
                                    <div>
                                        <span className={GROUP_LABEL}>Χρώμα κορδονιού</span>
                                        <div className="grid grid-cols-3 gap-1.5">
                                            {PRODUCT_OPTION_COLORS.map(color => (
                                                <button
                                                    key={`cord-${color}`}
                                                    type="button"
                                                    aria-pressed={selectedCordColor === color}
                                                    onClick={() => setSelectedCordColor(selectedCordColor === color ? undefined : color)}
                                                    className={choiceClass(selectedCordColor === color)}
                                                >
                                                    {PRODUCT_OPTION_COLOR_LABELS[color]}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div>
                                        <span className={GROUP_LABEL}>Χρώμα σμάλτου</span>
                                        <div className="grid grid-cols-3 gap-1.5">
                                            {PRODUCT_OPTION_COLORS.map(color => (
                                                <button
                                                    key={`enamel-${color}`}
                                                    type="button"
                                                    aria-pressed={selectedEnamelColor === color}
                                                    onClick={() => setSelectedEnamelColor(selectedEnamelColor === color ? undefined : color)}
                                                    className={choiceClass(selectedEnamelColor === color)}
                                                >
                                                    {PRODUCT_OPTION_COLOR_LABELS[color]}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </>
                            )}

                            <div className="flex items-center justify-between gap-3">
                                <span className="text-sm font-semibold text-slate-700">Ποσότητα</span>
                                <div className="flex items-center rounded-xl border border-slate-200">
                                    <IconButton icon={Minus} label="Μείωση ποσότητας" size="lg" onClick={() => setQty(Math.max(1, qty - 1))} />
                                    <span className="min-w-10 text-center text-lg font-semibold tabular-nums text-slate-900">{formatNumber(qty)}</span>
                                    <IconButton icon={Plus} label="Αύξηση ποσότητας" size="lg" onClick={() => setQty(qty + 1)} />
                                </div>
                            </div>

                            <Field label="Σημείωση γραμμής (προαιρετικό)">
                                <input
                                    type="text"
                                    value={itemNotes}
                                    onChange={e => setItemNotes(e.target.value)}
                                    placeholder="π.χ. χρώμα κορδελάς, αποστολή ξεχωριστά..."
                                    className={PHONE_INPUT}
                                />
                            </Field>

                            {/* Full code typed: only the add button is left */}
                            {resolvedVariant && (
                                <Button variant="primary" size="lg" icon={Plus} onClick={() => handleAddItem(resolvedVariant)} className="w-full">
                                    Προσθήκη · <span className="tabular-nums">{formatCurrency(getOrderCatalogPrice(activeMaster, resolvedVariant.suffix, priceMode))}</span>
                                </Button>
                            )}

                            {!resolvedVariant && (!activeMaster.variants || activeMaster.variants.length === 0) && (
                                <Button variant="primary" size="lg" icon={Plus} onClick={() => handleAddItem(null)} className="w-full">Προσθήκη</Button>
                            )}

                            {cameFromTypingRef.current && activeMasterLines > 0 && !resolvedVariant && (
                                <Button size="lg" icon={Hash} onClick={startTyping} className="w-full">Επόμενος κωδικός</Button>
                            )}

                            {!resolvedVariant && activeMaster.variants && activeMaster.variants.length > 0 && (
                                <>
                                    <div>
                                        <span className={GROUP_LABEL}>1. Μέταλλο</span>
                                        <div className="flex flex-wrap gap-2">
                                            {finishOrder.map(code => {
                                                const label = FINISH_CODES[code] ?? (code || 'Λουστρέ');
                                                const count = variantsByFinish[code]?.length ?? 0;
                                                const isSelected = selectedFinish === code;
                                                return (
                                                    <button
                                                        key={code || 'lustre'}
                                                        type="button"
                                                        aria-pressed={isSelected}
                                                        onClick={() => setSelectedFinish(isSelected ? null : code)}
                                                        className={`px-4 ${choiceClass(isSelected)}`}
                                                    >
                                                        {label}
                                                        {count > 1 && <span className={`ml-1.5 font-medium tabular-nums ${isSelected ? 'text-laurel-700' : 'text-slate-500'}`}>{formatNumber(count)}</span>}
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>

                                    {selectedFinish !== null && (
                                        variantsForSelectedFinish.length === 1 ? (
                                            <Button variant="primary" size="lg" icon={Plus} onClick={() => handleAddItem(variantsForSelectedFinish[0])} className="w-full">
                                                Προσθήκη {variantsForSelectedFinish[0].suffix ? <span className="font-mono">{variantsForSelectedFinish[0].suffix}</span> : null} · <span className="tabular-nums">{formatCurrency(getOrderCatalogPrice(activeMaster, variantsForSelectedFinish[0].suffix, priceMode))}</span>
                                            </Button>
                                        ) : (
                                            <div>
                                                <span className={GROUP_LABEL}>2. Πέτρα <span className="font-normal text-slate-500">· πατήστε για προσθήκη</span></span>
                                                <div className="grid grid-cols-2 gap-2">
                                                    {variantsForSelectedFinish.map(v => {
                                                        const { stone } = getVariantComponents(v.suffix, activeMaster.gender, v.description);
                                                        const price = getOrderCatalogPrice(activeMaster, v.suffix, priceMode);
                                                        const stoneColor = SKU_STONE_TEXT_COLORS[stone.code] || 'text-violet-600';
                                                        return (
                                                            <button
                                                                key={v.suffix}
                                                                type="button"
                                                                onClick={() => handleAddItem(v)}
                                                                className="flex min-h-16 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left active:bg-slate-50"
                                                            >
                                                                <span className="min-w-0 flex-1">
                                                                    <span className={`block text-sm font-semibold leading-tight wrap-break-word ${stoneColor}`}>
                                                                        {stone.name || stone.code || '—'}
                                                                        {stone.name && stone.code && <span className="ml-1 font-mono text-xs"><StoneCodeText code={stone.code} /></span>}
                                                                    </span>
                                                                    <span className="mt-0.5 block text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(price)}</span>
                                                                </span>
                                                                <Plus size={18} className="shrink-0 text-slate-500" aria-hidden />
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )
                                    )}
                                </>
                            )}
                        </div>
                    )}
                </section>

                {/* ── Items of the order ── */}
                <section className="px-4" aria-label="Είδη παραγγελίας">
                    <div className="flex min-h-14 items-center gap-3">
                        <button type="button" aria-expanded={cartExpanded} onClick={() => setCartExpanded(v => !v)} className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left">
                            <ChevronDown size={18} className={`shrink-0 text-slate-500 transition-transform ${cartExpanded ? 'rotate-180' : ''}`} aria-hidden />
                            <span className="text-base font-semibold text-slate-900">Είδη</span>
                            {items.length > 0 && <span className="truncate text-sm tabular-nums text-slate-500">{formatCount(items.length, 'είδος', 'είδη')}</span>}
                        </button>
                        <div className="shrink-0 [&>label]:min-h-11">
                            <OrderPriceModeToggle value={priceMode} onChange={handlePriceModeChange} />
                        </div>
                    </div>

                    {cartExpanded && items.length === 0 && (
                        <p className="pb-5 text-sm text-slate-500">Πληκτρολογήστε ή σαρώστε έναν κωδικό για να προσθέσετε είδη.</p>
                    )}

                    {cartExpanded && items.length > 0 && (
                        <div className="divide-y divide-slate-100 border-t border-slate-100">
                            {items.map((item, idx) => {
                                const isSpecial = isSpecialCreationSku(item.sku);
                                const isNoteMissing = isSpecial && !item.notes?.trim();
                                return (
                                    <div key={item.line_id || `${item.sku}-${idx}`} className="space-y-2.5 py-3">
                                        <div className="flex gap-3">
                                            <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
                                                {isSpecial ? (
                                                    <span className="grid h-full w-full place-items-center bg-violet-50 text-xs font-semibold text-violet-800">SP</span>
                                                ) : item.product_details?.image_url ? (
                                                    <ProductPhoto sku={item.sku} src={item.product_details.image_url} className="h-full w-full object-cover" alt="" loading="lazy" />
                                                ) : (
                                                    <ImageIcon size={18} className="text-slate-400" aria-hidden />
                                                )}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-base leading-tight wrap-break-word">
                                                    {isSpecial ? (
                                                        <span className="font-mono font-semibold text-violet-900">{item.sku}</span>
                                                    ) : (
                                                        <SkuColorizedText sku={item.sku} suffix={item.variant_suffix} gender={item.product_details?.gender} mono masterClassName="text-slate-900" />
                                                    )}
                                                </p>
                                                {isSpecial ? (
                                                    <label className="mt-1 inline-flex items-center gap-2 text-xs font-semibold text-slate-600">
                                                        €/τεμ.
                                                        <input
                                                            type="number"
                                                            inputMode="decimal"
                                                            min={0}
                                                            step={0.01}
                                                            value={item.price_at_order}
                                                            onChange={e => {
                                                                const v = Math.max(0, Math.round((parseFloat(e.target.value) || 0) * 100) / 100);
                                                                setItems(prev => {
                                                                    const n = [...prev];
                                                                    if (n[idx]) n[idx] = { ...n[idx], price_at_order: v };
                                                                    return n;
                                                                });
                                                            }}
                                                            className={`w-28! font-semibold tabular-nums ${PHONE_INPUT}`}
                                                        />
                                                    </label>
                                                ) : (
                                                    <p className="mt-0.5 text-xs tabular-nums text-slate-500">{formatCurrency(item.price_at_order)} /τεμ.</p>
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
                                            <div className="-mr-3 -mt-2 flex shrink-0">
                                                {!isSpecial && <IconButton icon={Pencil} label={`Επεξεργασία ${item.sku}`} size="lg" onClick={() => openItemEditor(idx)} />}
                                                <IconButton icon={Trash2} label={`Αφαίρεση ${item.sku}`} danger size="lg" onClick={() => setItems(items.filter((_, i) => i !== idx))} />
                                            </div>
                                        </div>

                                        <div className="flex items-center justify-between gap-3">
                                            <div className="flex items-center rounded-xl border border-slate-200">
                                                <IconButton icon={Minus} label="Μείωση ποσότητας" size="lg" onClick={() => { const n = [...items]; n[idx].quantity = Math.max(1, n[idx].quantity - 1); setItems(n); }} />
                                                <span className="min-w-8 text-center text-base font-semibold tabular-nums text-slate-900">{formatNumber(item.quantity)}</span>
                                                <IconButton icon={Plus} label="Αύξηση ποσότητας" size="lg" onClick={() => { const n = [...items]; n[idx].quantity += 1; setItems(n); }} />
                                            </div>
                                            <span className="text-base font-semibold tabular-nums text-slate-900">{formatCurrency(item.price_at_order * item.quantity)}</span>
                                        </div>

                                        {!isSpecial && (
                                            <InventoryAvailabilityNote
                                                item={item}
                                                product={item.product_details}
                                                mode="order"
                                                orderId={initialOrder?.id}
                                                compact
                                            />
                                        )}

                                        <input
                                            className={`${PHONE_INPUT} ${isNoteMissing ? 'border-red-300!' : ''}`}
                                            placeholder={isSpecial ? 'Υποχρεωτική περιγραφή ειδικής δημιουργίας…' : 'Σημείωση είδους...'}
                                            aria-label={`Σημείωση ${item.sku}`}
                                            value={item.notes || ''}
                                            required={isSpecial}
                                            aria-invalid={isNoteMissing}
                                            onChange={e => {
                                                const newItems = [...items];
                                                newItems[idx].notes = e.target.value;
                                                setItems(newItems);
                                            }}
                                        />
                                        {isNoteMissing && (
                                            <p className="flex items-center gap-1.5 text-xs font-semibold text-red-700"><AlertCircle size={14} className="shrink-0" aria-hidden /> SP χωρίς σημείωση: απαιτείται πριν την αποθήκευση.</p>
                                        )}

                                        <div className="[&_button]:min-h-10 [&_button]:text-xs">
                                            <FulfillmentModeToggle
                                                value={item.fulfillment_mode || 'sale'}
                                                onChange={(mode) => setItems(current => current.map((entry, itemIndex) => itemIndex === idx ? { ...entry, fulfillment_mode: mode } : entry))}
                                                compact
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </section>

                {/* ── Terms and notes ── */}
                <section className="space-y-3 p-4" aria-label="Όροι και σημειώσεις">
                    <div className="grid grid-cols-2 gap-3">
                        <Field label="ΦΠΑ">
                            <select value={vatRate} onChange={e => setVatRate(parseFloat(e.target.value))} className={`font-semibold ${PHONE_INPUT}`}>
                                <option value={VatRegime.Standard}>24%</option>
                                <option value={VatRegime.Reduced}>17%</option>
                                <option value={VatRegime.Zero}>0%</option>
                            </select>
                        </Field>
                        <Field label="Έκπτωση">
                            <span className="relative block">
                                <input type="number" inputMode="decimal" value={discountPercent} onChange={e => setDiscountPercent(parseFloat(e.target.value) || 0)} className={`pr-8 font-semibold tabular-nums ${PHONE_INPUT} ${discountPercent > 0 ? 'border-amber-300! bg-amber-50! text-amber-900!' : ''}`} />
                                <Percent size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                            </span>
                        </Field>
                    </div>
                    {isAdmin && !attachSeller && (
                        <SellerPicker
                            selectedSellerId={mobSelectedSellerId}
                            selectedSellerName={mobSelectedSellerName}
                            commissionPercent={mobSellerCommissionPercent}
                            onSellerChange={(id, name) => {
                                setMobSelectedSellerId(id);
                                setMobSelectedSellerName(name);
                            }}
                            onCommissionChange={setMobSellerCommissionPercent}
                            compact
                        />
                    )}
                    <Field label="Γενικές σημειώσεις">
                        <textarea value={orderNotes} onChange={e => setOrderNotes(e.target.value)} className={`h-24 resize-none text-base! ${INPUT}`} />
                    </Field>
                </section>
            </div>

            {/* ── Totals and save ── */}
            <div className={`z-20 shrink-0 border-t border-slate-200 bg-white px-4 pt-2.5 ${attachSeller ? 'pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]' : 'pb-3'}`}>
                {consignmentSubtotal > 0 && (
                    <div className="mb-2 flex items-center justify-between gap-3 border-b border-slate-100 pb-2 text-violet-900">
                        <p className="text-xs"><span className="font-semibold">Αξία σε παρακαταθήκη</span><span className="block text-violet-800">Δεν είναι πληρωτέα τώρα</span></p>
                        <p className="text-base font-semibold tabular-nums">{formatCurrency(consignmentValue)}</p>
                    </div>
                )}
                <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                        <p className="text-xs tabular-nums text-slate-500">Καθαρή αξία <LiveCurrency value={netAmount} /></p>
                        <p className="text-2xl font-semibold leading-tight tabular-nums text-slate-900"><LiveCurrency value={grandTotal} /></p>
                        <p className="text-xs tabular-nums text-slate-500">με ΦΠΑ {formatDecimal((vatRate * 100), 0)}%</p>
                    </div>
                    {/* While a code is being added, adding is the main action. */}
                    <Button variant={activeMaster ? 'secondary' : 'primary'} size="lg" icon={Save} onClick={handleSaveOrder} disabled={isSaving} className="shrink-0">
                        {isSaving ? 'Αποθήκευση…' : initialOrder ? 'Ενημέρωση' : 'Αποθήκευση'}
                    </Button>
                </div>
            </div>

            {editingItem && (
                <MobileSheet
                    title="Επεξεργασία είδους"
                    description={<span className="font-mono">{editingItem.sku}</span>}
                    onClose={requestCloseItemEditor}
                    bodyClassName="space-y-4 p-5"
                    footer={<Button variant="primary" size="lg" onClick={handleConfirmItemEdit} className="w-full">Αποθήκευση</Button>}
                >
                    {editingVariants.length > 0 && (
                        <>
                            <Field label="Μέταλλο">
                                <select value={editFinish} onChange={e => handleEditFinishChange(e.target.value)} className={PHONE_INPUT}>
                                    {editFinishOptions.map(code => (
                                        <option key={code} value={code}>
                                            {FINISH_CODES[code] || code || 'Λουστρέ'}
                                        </option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Πέτρα">
                                <select value={editVariantSuffix} onChange={e => setEditVariantSuffix(e.target.value)} className={PHONE_INPUT}>
                                    {editStoneOptions.map(v => {
                                        const { stone } = getVariantComponents(v.suffix, editingProduct?.gender, v.description);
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

                    {editingSizeMode && (
                        <Field label={editingSizeMode.type}>
                            <select value={editSizeInfo} onChange={e => setEditSizeInfo(e.target.value)} className={PHONE_INPUT}>
                                <option value="">Χωρίς {editingSizeMode.type}</option>
                                {editingSizeMode.sizes.map(size => (
                                    <option key={size} value={size}>{size}</option>
                                ))}
                            </select>
                        </Field>
                    )}

                    {editingProduct && isXrCordEnamelSku(editingProduct.sku) && (
                        <>
                            <Field label="Χρώμα κορδονιού">
                                <select value={editCordColor || ''} onChange={e => setEditCordColor((e.target.value || undefined) as OrderItem['cord_color'])} className={PHONE_INPUT}>
                                    <option value="">Χωρίς επιλογή</option>
                                    {PRODUCT_OPTION_COLORS.map(color => (
                                        <option key={`edit-cord-${color}`} value={color}>{PRODUCT_OPTION_COLOR_LABELS[color]}</option>
                                    ))}
                                </select>
                            </Field>
                            <Field label="Χρώμα σμάλτου">
                                <select value={editEnamelColor || ''} onChange={e => setEditEnamelColor((e.target.value || undefined) as OrderItem['enamel_color'])} className={PHONE_INPUT}>
                                    <option value="">Χωρίς επιλογή</option>
                                    {PRODUCT_OPTION_COLORS.map(color => (
                                        <option key={`edit-enamel-${color}`} value={color}>{PRODUCT_OPTION_COLOR_LABELS[color]}</option>
                                    ))}
                                </select>
                            </Field>
                        </>
                    )}
                </MobileSheet>
            )}

            {/* Nothing can be tapped while the order is being saved */}
            {isSaving && (
                <div role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-white/80 text-base font-semibold text-slate-900 animate-in fade-in duration-200">
                    Αποθήκευση…
                </div>
            )}

            {showScanner && <BarcodeScanner continuous products={products} onScan={handleScan} onClose={() => setShowScanner(false)} />}
        </div>
    );
}
