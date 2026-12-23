import { useOpenRequest } from '../features/navigation/openRequest';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import SetCompletionHints from './products/SetCompletionHints';
import { orderItemsDraftSnapshot } from '../lib/editorSnapshots';
import { getSkuStoneLetterStyle } from '../utils/skuColoring';
import StoneCodeText from './StoneCodeText';
import { INTERNAL_CUSTOMER_ID } from '../utils/retailConstants';
import { buildOrderCustomerFields, getRetailClientName, isRetailCustomerOrder } from '../utils/orderCustomer';
import RetailClientField from './orders/RetailClientField';
import { getOrderCustomerName } from '../utils/orderCustomer';
import { formatNumber } from '../utils/numberFormat';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Product, ProductVariant, Customer, Offer, OfferStatus, OrderItem, GlobalSettings, Collection, Material, VatRegime } from '../types';
import { DEFAULT_OFFER_VALIDITY_DAYS } from '../constants';
import { ArrowLeft, FileText, FolderKanban, ImageIcon, Package, Percent, Plus, RefreshCw, Save, Search, Store, Trash2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, CLOUDFLARE_WORKER_URL, workerAuthHeaders, RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME } from '../lib/supabase';
import { useUI } from './UIProvider';
import { formatCurrency, formatDecimal, findProductByScannedCode, calculateProductCost, calculateSuggestedWholesalePrice, expandSkuRange, estimateVariantCost, getVariantComponents, splitSkuComponents } from '../utils/pricingEngine';
import { normalizedIncludes } from '../utils/greekSearch';
import { generateOrderId } from '../utils/orderUtils';
import { extractRetailClientFromNotes } from '../utils/retailNotes';
import OfferList, { offerStatusChoices } from './offers/OfferList';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import DebouncedSearchInput from './orders/DebouncedSearchInput';
import IliosLoader from './ui/IliosLoader';
import SpecialCreationNote from './SpecialCreationNote';
import InventoryAvailabilityNote from './inventory/InventoryAvailabilityNote';
import { OFFER_STATUS_LABELS } from '../features/inventory';
import EmptyState from './ui/EmptyState';
import { Button, Field, IconButton, INPUT, SegmentedControl, TABLE_HEAD } from './ui/kit';

// SKU visualizer colors (synced with BatchPrint / Inventory)
const FINISH_COLORS: Record<string, string> = {
    'X': 'text-amber-500', 'P': 'text-slate-500', 'D': 'text-orange-500', 'H': 'text-cyan-400', '': 'text-slate-400'
};
const STONE_TEXT_COLORS: Record<string, string> = {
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

/** Two lines per item while the list is narrow, aligned columns when it has the room. */
const LINE_GRID = 'grid items-center gap-x-3 gap-y-1.5 px-4 grid-cols-[2.75rem_auto_minmax(0,1fr)_6.5rem] @3xl:grid-cols-[2.75rem_minmax(10rem,1fr)_4rem_5rem_7rem_7rem_2rem]';

function SwitchRow({ label, hint, checked, onChange }: { label: string; hint: string; checked: boolean; onChange: () => void }) {
    return (
        <button type="button" role="switch" aria-checked={checked} onClick={onChange} className="flex w-full items-center justify-between gap-3 text-left">
            <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-900">{label}</span>
                <span className="block text-xs text-slate-500">{hint}</span>
            </span>
            <span className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${checked ? 'bg-laurel-600' : 'bg-slate-300'}`} aria-hidden>
                <span className={`inline-block h-5 w-5 rounded-full bg-white transition-transform ${checked ? 'translate-x-5.5' : 'translate-x-0.5'}`} />
            </span>
        </button>
    );
}

interface Props {
    products: Product[];
    materials: Material[];
    settings: GlobalSettings;
    collections: Collection[];
    onPrintOffer: (offer: Offer) => void;
}

export default function OffersPage({ products, materials, settings, collections, onPrintOffer }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: customers } = useQuery({ queryKey: ['customers'], queryFn: api.getCustomers });
    const { data: offers, isLoading: loadingOffers } = useQuery({ queryKey: ['offers'], queryFn: api.getOffers });

    const [isCreating, setIsCreating] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [editingOffer, setEditingOffer] = useState<Offer | null>(null);
    const [offerSearch, setOfferSearch] = useState('');
    const [listStatus, setListStatus] = useState<OfferStatus>('Pending');

    // Form State
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');
    const [customerId, setCustomerId] = useState<string | null>(null);
    const [customSilverPrice, setCustomSilverPrice] = useState(settings.silver_price_gram);
    const [hideSilverPriceInPdf, setHideSilverPriceInPdf] = useState(false);
    const [hideOfferValidityInPdf, setHideOfferValidityInPdf] = useState(false);
    const [offerValidityDays, setOfferValidityDays] = useState(DEFAULT_OFFER_VALIDITY_DAYS);
    const [discountPercent, setDiscountPercent] = useState(0);
    const [vatRate, setVatRate] = useState<number>(VatRegime.Standard);
    const [offerNotes, setOfferNotes] = useState('');
    const [retailClientLabel, setRetailClientLabel] = useState('');
    const [items, setItems] = useState<OrderItem[]>([]);


    // Convert-after-edit state
    const [pendingConvertOffer, setPendingConvertOffer] = useState<Offer | null>(null);

    // Input State
    const [selectedCollectionId, setSelectedCollectionId] = useState<number | ''>('');
    const [isFetchingPrice, setIsFetchingPrice] = useState(false);
    const [customerSearch, setCustomerSearch] = useState('');
    const [showCustomerResults, setShowCustomerResults] = useState(false);

    // Smart SKU entry (same as Μαζική Εκτύπωση)
    const allProducts = useMemo(() => products.filter(p => !p.is_component), [products]);
    const [scanInput, setScanInput] = useState('');
    const [scanQty, setScanQty] = useState(1);
    const [candidateProducts, setCandidateProducts] = useState<Product[]>([]);
    const [activeMasterProduct, setActiveMasterProduct] = useState<Product | null>(null);
    const [filteredVariants, setFilteredVariants] = useState<{ variant: ProductVariant; suffix: string; desc: string }[]>([]);
    const skuInputRef = useRef<HTMLInputElement>(null);

    useRestartDraft('Προσφορά', { customerName, customerPhone, customerId, customSilverPrice, hideSilverPriceInPdf, hideOfferValidityInPdf, offerValidityDays, discountPercent, vatRate, offerNotes, retailClientLabel, items: orderItemsDraftSnapshot(items), scanInput, scanQty }, { enabled: isCreating, identity: editingOffer?.id, busy: isSaving });

    // Οι τιμές ξαναϋπολογίζονται μόνες τους στο άνοιγμα, άρα δεν μετρούν ως αλλαγή του χρήστη.
    const draftSignature = JSON.stringify([customerName, customerPhone, customerId, customSilverPrice, hideSilverPriceInPdf, hideOfferValidityInPdf, offerValidityDays, discountPercent, vatRate, offerNotes, retailClientLabel, items.map(item => [item.sku, item.variant_suffix, item.quantity, item.notes])]);
    const openedSignature = useRef('');
    useEffect(() => { if (isCreating) openedSignature.current = draftSignature; }, [isCreating, editingOffer?.id]);

    // Filtered Customers for Search
    const filteredCustomers = useMemo(() => {
        if (!customers || !customerName) return [];
        // Offers go to real customers, never to the internal-orders account.
        return customers.filter(c => c.id !== INTERNAL_CUSTOMER_ID && (normalizedIncludes(c.full_name, customerName) || (c.phone && c.phone.includes(customerName)))).slice(0, 5);
    }, [customers, customerName]);

    const filteredOffers = useMemo(() => {
        const list = offers || [];
        const term = offerSearch.trim();
        if (!term) return list;
        return list.filter(offer => {
            const statusLabel = OFFER_STATUS_LABELS[offer.status];
            const dateLabel = new Date(offer.created_at).toLocaleDateString('el-GR');
            return (
                normalizedIncludes(getOrderCustomerName(offer), term) ||
                normalizedIncludes(offer.customer_name, term) ||
                normalizedIncludes(offer.id, term) ||
                normalizedIncludes(statusLabel, term) ||
                normalizedIncludes(dateLabel, term) ||
                (!!offer.customer_phone && offer.customer_phone.includes(term))
            );
        });
    }, [offers, offerSearch]);

    const isRetailCustomer = customerId === RETAIL_CUSTOMER_ID || customerName.trim() === RETAIL_CUSTOMER_NAME;

    const handleUseRetailCustomer = () => {
        setCustomerId(RETAIL_CUSTOMER_ID);
        setCustomerName(RETAIL_CUSTOMER_NAME);
        setCustomerPhone('');
        setVatRate(VatRegime.Standard);
        setShowCustomerResults(false);
    };

    const handleSelectCustomer = (c: Customer) => {
        if (c.id === RETAIL_CUSTOMER_ID || c.full_name === RETAIL_CUSTOMER_NAME) {
            handleUseRetailCustomer();
            return;
        }
        setCustomerId(c.id);
        setCustomerName(c.full_name);
        setCustomerPhone(c.phone || '');
        setShowCustomerResults(false);
    };

    /** `convertAfterSave`: opened from "convert", so saving goes on to create the order. Any other way in clears that. */
    const handleEditOffer = (offer: Offer, convertAfterSave = false) => {
        setPendingConvertOffer(convertAfterSave ? offer : null);
        const parsedNotes = extractRetailClientFromNotes(offer.notes);
        setEditingOffer(offer);
        setCustomerName(offer.customer_name);
        setCustomerPhone(offer.customer_phone || '');
        setCustomerId(offer.customer_id || null);
        setCustomSilverPrice(offer.custom_silver_price);
        setHideSilverPriceInPdf(offer.hide_silver_price_in_pdf === true);
        setHideOfferValidityInPdf(offer.hide_offer_validity_in_pdf === true);
        setOfferValidityDays(offer.offer_validity_days && offer.offer_validity_days > 0 ? Math.floor(offer.offer_validity_days) : DEFAULT_OFFER_VALIDITY_DAYS);
        setDiscountPercent(offer.discount_percent);
        setVatRate(offer.vat_rate !== undefined ? offer.vat_rate : VatRegime.Standard);
        setOfferNotes(parsedNotes.cleanNotes || '');
        setRetailClientLabel(isRetailCustomerOrder(offer) ? getRetailClientName(offer) : '');
        const syncedItems = (offer.items || []).map(item => {
            const product = products.find(p => p.sku === item.sku);
            return {
                ...item,
                product_details: product || item.product_details
            };
        });
        setItems(syncedItems);
        setIsCreating(true);
    };

    const fetchLivePrice = async () => {
        setIsFetchingPrice(true);
        try {
            const response = await fetch(`${CLOUDFLARE_WORKER_URL}/price/silver`, {
                method: 'GET',
                headers: { ...(await workerAuthHeaders()) }
            });
            const data = await response.json();

            if (!response.ok) throw new Error('Η ενημέρωση της τιμής αργύρου δεν ολοκληρώθηκε.');

            const finalPrice = parseFloat(data.price.toFixed(3));
            setCustomSilverPrice(finalPrice);
            showToast(`Τιμή: ${formatDecimal(finalPrice, 3)} €/g`, 'success');
        } catch {
            showToast('Η τιμή αργύρου δεν ενημερώθηκε. Η προηγούμενη τιμή παραμένει αμετάβλητη. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.', 'error');
        } finally {
            setIsFetchingPrice(false);
        }
    };

    // Pricing Calculation Helper
    const calculateItemPrice = (product: Product, variantSuffix: string | undefined) => {
        // Create a temporary settings object with the CUSTOM silver price
        const tempSettings = { ...settings, silver_price_gram: customSilverPrice };

        // Calculate Cost using custom silver
        // FIX: Use estimateVariantCost for variants to handle stone/material diffs
        const costCalc = (variantSuffix !== undefined && variantSuffix !== null)
            ? estimateVariantCost(product, variantSuffix, tempSettings, materials, products)
            : calculateProductCost(product, tempSettings, materials, products);

        let breakdown = costCalc.breakdown;
        let totalWeight = costCalc.breakdown.details?.total_weight || (product.weight_g + (product.secondary_weight_g || 0));

        // Calculate wholesale price based on the Ilios formula
        const suggestedPrice = calculateSuggestedWholesalePrice(totalWeight, breakdown.silver, breakdown.labor, breakdown.materials, settings);
        return suggestedPrice;
    };

    // Recalculate All Prices when Silver Price Changes
    useEffect(() => {
        if (items.length > 0 && isCreating) {
            setItems(prev => prev.map(item => {
                const product = products.find(p => p.sku === item.sku);
                if (!product) return item;
                const newPrice = calculateItemPrice(product, item.variant_suffix);
                return { ...item, price_at_order: newPrice };
            }));
        }
    }, [customSilverPrice, isCreating]);

    // Smart input handlers (same UX as Μαζική Εκτύπωση)
    const handleSmartInput = (e: React.ChangeEvent<HTMLInputElement>) => {
        const val = e.target.value.toUpperCase();
        setScanInput(val);
        if (val.length < 2) {
            setCandidateProducts([]);
            setActiveMasterProduct(null);
            setFilteredVariants([]);
            return;
        }
        if (val.includes('-')) {
            setCandidateProducts([]);
            setActiveMasterProduct(null);
            setFilteredVariants([]);
            return;
        }
        const exactMaster = allProducts.find(p => p.sku === val);
        const potentialMasters = allProducts.filter(p => val.startsWith(p.sku));
        const longestPrefixMaster = potentialMasters.sort((a, b) => b.sku.length - a.sku.length)[0];
        let bestMaster: Product | null = null;
        let suffixPart = '';
        if (exactMaster) {
            bestMaster = exactMaster;
            suffixPart = '';
        } else if (longestPrefixMaster) {
            bestMaster = longestPrefixMaster;
            suffixPart = val.replace(longestPrefixMaster.sku, '');
        }
        let candidates: Product[] = bestMaster ? [bestMaster] : allProducts.filter(p => p.sku.startsWith(val)).slice(0, 6);
        setCandidateProducts(candidates);
        if (bestMaster) {
            setActiveMasterProduct(bestMaster);
            setFilteredVariants(bestMaster.variants
                ? bestMaster.variants.filter(v => v.suffix.startsWith(suffixPart)).map(v => ({ variant: v, suffix: v.suffix, desc: v.description }))
                : []);
        } else {
            setActiveMasterProduct(null);
            setFilteredVariants([]);
        }
    };

    const selectProductCandidate = (product: Product) => {
        setScanInput(product.sku);
        setActiveMasterProduct(product);
        setCandidateProducts([product]);
        setFilteredVariants(product.variants ? product.variants.map(v => ({ variant: v, suffix: v.suffix, desc: v.description })) : []);
        skuInputRef.current?.focus();
    };

    const selectSuffix = (suffix: string) => {
        if (activeMasterProduct) {
            setScanInput(activeMasterProduct.sku + suffix);
            setFilteredVariants([]);
            skuInputRef.current?.focus();
        }
    };

    const executeSmartAdd = () => {
        if (!scanInput.trim()) return;
        const expandedSkus = expandSkuRange(scanInput.toUpperCase());
        let addedCount = 0;
        const newItems = [...items];
        for (const rawSku of expandedSkus) {
            const match = findProductByScannedCode(rawSku, allProducts);
            if (match) {
                const { product, variant } = match;
                const unitPrice = calculateItemPrice(product, variant?.suffix);
                const qty = scanQty;
                const existingIdx = newItems.findIndex(i => i.sku === product.sku && i.variant_suffix === variant?.suffix);
                if (existingIdx >= 0) {
                    newItems[existingIdx].quantity += qty;
                } else {
                    newItems.push({
                        sku: product.sku,
                        variant_suffix: variant?.suffix,
                        quantity: qty,
                        price_at_order: unitPrice,
                        product_details: product
                    });
                }
                addedCount++;
            }
        }
        setItems(newItems);
        setScanInput('');
        setScanQty(1);
        setCandidateProducts([]);
        setActiveMasterProduct(null);
        setFilteredVariants([]);
        skuInputRef.current?.focus();
        if (addedCount > 0) showToast(`Προστέθηκαν ${formatNumber(addedCount)} είδη.`, 'success');
        else showToast('Δεν βρέθηκαν κωδικοί.', 'error');
    };

    const handleAddCollection = () => {
        if (!selectedCollectionId) return;
        const collectionProducts = products.filter(p => p.collections?.includes(selectedCollectionId as number) && !p.is_component);

        if (collectionProducts.length === 0) {
            showToast("Η συλλογή είναι κενή.", "info");
            return;
        }

        const newItems = [...items];
        let addedCount = 0;

        collectionProducts.forEach(p => {
            if (p.variants && p.variants.length > 0) {
                p.variants.forEach(v => {
                    const unitPrice = calculateItemPrice(p, v.suffix);
                    const existingIdx = newItems.findIndex(i => i.sku === p.sku && i.variant_suffix === v.suffix);
                    if (existingIdx === -1) {
                        newItems.push({
                            sku: p.sku,
                            variant_suffix: v.suffix,
                            quantity: 1,
                            price_at_order: unitPrice,
                            product_details: p
                        });
                        addedCount++;
                    }
                });
            } else {
                const unitPrice = calculateItemPrice(p, undefined);
                const existingIdx = newItems.findIndex(i => i.sku === p.sku && !i.variant_suffix);
                if (existingIdx === -1) {
                    newItems.push({
                        sku: p.sku,
                        variant_suffix: undefined,
                        quantity: 1,
                        price_at_order: unitPrice,
                        product_details: p
                    });
                    addedCount++;
                }
            }
        });

        setItems(newItems);
        showToast(`Προστέθηκαν ${formatNumber(addedCount)} είδη από τη συλλογή.`, "success");
        setSelectedCollectionId('');
    };

    const removeItem = (index: number) => {
        setItems(prev => prev.filter((_, i) => i !== index));
    };

    const subtotal = items.reduce((acc, item) => acc + (item.price_at_order * item.quantity), 0);
    const discountAmount = subtotal * (discountPercent / 100);
    const netAmount = subtotal - discountAmount;
    const vatAmount = netAmount * vatRate;
    const grandTotal = netAmount + vatAmount;

    const handleSaveOffer = async () => {
        if (!customerName) { showToast("Παρακαλώ εισάγετε πελάτη.", "error"); return; }
        if (items.length === 0) { showToast("Η προσφορά είναι κενή.", "error"); return; }

        setIsSaving(true);
        const customerFields = buildOrderCustomerFields({ customer_id: customerId, customer_name: customerName, customer_phone: customerPhone, notes: offerNotes }, retailClientLabel);
        const offerPayload: Offer = {
            id: editingOffer ? editingOffer.id : crypto.randomUUID(),
            created_at: editingOffer ? editingOffer.created_at : new Date().toISOString(),
            status: editingOffer ? editingOffer.status : 'Pending',
            custom_silver_price: customSilverPrice,
            hide_silver_price_in_pdf: hideSilverPriceInPdf,
            hide_offer_validity_in_pdf: hideOfferValidityInPdf,
            offer_validity_days: offerValidityDays,
            discount_percent: discountPercent,
            vat_rate: vatRate,
            items: items,
            total_price: grandTotal,
            ...customerFields
        };

        try {
            if (editingOffer) await api.updateOffer(offerPayload);
            else await api.saveOffer(offerPayload);

            queryClient.invalidateQueries({ queryKey: ['offers'] });
            
            // Check if we need to convert to order after saving
            if (pendingConvertOffer) {
                const offerToConvert = {
                    ...pendingConvertOffer,
                    ...offerPayload,
                    items: items,
                    total_price: grandTotal
                };
                setIsCreating(false);
                setEditingOffer(null);
                setPendingConvertOffer(null);
                await performConvertToOrder(offerToConvert);
            } else {
                setIsCreating(false);
                setEditingOffer(null);
                showToast("Η προσφορά αποθηκεύτηκε.", "success");
            }
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleConvertToOrder = async (offer: Offer) => {
        // Show confirmation dialog with edit option
        const choice = await confirm({
            title: 'Έλεγχος Προσφοράς',
            message: 'Υπάρχουν αλλαγές που θέλετε να κάνετε στην προσφορά πριν τη μετατρέψετε σε παραγγελία;',
            confirmText: 'Ναι, θέλω να επεξεργαστώ',
            thirdOptionText: 'Όχι, μετατροπή άμεσα',
            cancelText: 'Ακύρωση'
        });

        if (choice === true) {
            // User wants to edit first - navigate to edit mode
            handleEditOffer(offer, true);
        } else if (choice === false) {
            // User wants direct conversion
            await performConvertToOrder(offer);
        }
        // null: cancelled or Escape — nothing changes
    };

    const performConvertToOrder = async (offer: Offer) => {
        try {
            // 1. Create Order
            const newOrderId = generateOrderId();
            const orderPayload = {
                id: newOrderId,
                created_at: new Date().toISOString(),
                status: 'Pending',
                items: offer.items,
                total_price: offer.total_price,
                ...buildOrderCustomerFields(offer),
                custom_silver_rate: offer.custom_silver_price,
                vat_rate: offer.vat_rate !== undefined ? offer.vat_rate : 0.24,
                discount_percent: offer.discount_percent
            };

            await api.convertOfferToOrder(offer, orderPayload as any);

            queryClient.invalidateQueries({ queryKey: ['orders'] });
            queryClient.invalidateQueries({ queryKey: ['offers'] });
            showToast("Η προσφορά μετατράπηκε σε παραγγελία και το διαθέσιμο απόθεμα δεσμεύτηκε επιτυχώς.", "success");
        } catch (e: any) {
            showToast(e?.message || "Η προσφορά δεν μετατράπηκε. Δεν δημιουργήθηκε παραγγελία και δεν δεσμεύτηκε απόθεμα.", "error");
        }
    };

    const handleDeclineOffer = async (offer: Offer) => {
        if (!await confirm({ title: 'Απόρριψη', message: 'Σήμανση προσφοράς ως απορριφθείσα;', isDestructive: true })) return;
        try {
            await api.updateOffer({ ...offer, status: 'Declined' });
            queryClient.invalidateQueries({ queryKey: ['offers'] });
            showToast("Η προσφορά απορρίφθηκε.", "info");
        } catch { showToast("Η προσφορά δεν απορρίφθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή. Δοκιμάστε ξανά.", "error"); }
    };

    const handleDeleteOffer = async (id: string) => {
        if (!await confirm({ title: 'Διαγραφή', message: 'Οριστική διαγραφή;', isDestructive: true })) return;
        try {
            await api.deleteOffer(id);
            queryClient.invalidateQueries({ queryKey: ['offers'] });
            showToast("Διαγράφηκε.", "success");
        } catch { showToast("Η προσφορά δεν διαγράφηκε. Δεν πραγματοποιήθηκε καμία μεταβολή. Δοκιμάστε ξανά.", "error"); }
    };

    // --- SKU Visualizers (same as Μαζική Εκτύπωση) ---
    const SkuPartVisualizer = ({ text, masterContext }: { text: string; masterContext: Product | null }) => {
        let masterStr = text;
        let suffixStr = '';
        if (masterContext) {
            if (text.startsWith(masterContext.sku)) {
                masterStr = text.slice(0, masterContext.sku.length);
                suffixStr = text.slice(masterContext.sku.length);
            }
        } else {
            const split = splitSkuComponents(text);
            masterStr = split.master;
            suffixStr = split.suffix;
        }
        const { finish, stone } = getVariantComponents(suffixStr, masterContext?.gender);
        const fColor = FINISH_COLORS[finish.code] || 'text-slate-400';
        const sColor = STONE_TEXT_COLORS[stone.code] || 'text-emerald-400';
        const renderSuffixChars = () =>
            suffixStr.split('').map((char, i) => {
                let colorClass = 'text-slate-400';
                if (finish.code && i < finish.code.length) colorClass = fColor;
                else if (stone.code && i >= suffixStr.length - stone.code.length) colorClass = sColor;
                return <span key={i} className={colorClass} style={getSkuStoneLetterStyle(stone.code, i - (suffixStr.length - stone.code.length))}>{char}</span>;
            });
        return (
            <span>
                <span className="text-slate-900">{masterStr}</span>
                <span>{renderSuffixChars()}</span>
            </span>
        );
    };

    const SkuVisualizer = () => {
        if (scanInput.includes('-')) {
            const parts = scanInput.split('-');
            const start = parts[0];
            const end = parts.slice(1).join('-');
            const startMatch = findProductByScannedCode(start, allProducts);
            const endMatch = findProductByScannedCode(end, allProducts) || { product: allProducts.find(p => end.startsWith(p.sku)) || null };
            return (
                <div className="pointer-events-none absolute inset-0 z-20 flex items-center overflow-hidden whitespace-nowrap border border-transparent px-4 font-mono text-xl font-bold tracking-wider">
                    <SkuPartVisualizer text={start} masterContext={startMatch?.product || null} />
                    <span className="text-slate-400">-</span>
                    <SkuPartVisualizer text={end} masterContext={endMatch?.product || null} />
                </div>
            );
        }
        return (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center overflow-hidden whitespace-nowrap border border-transparent px-4 font-mono text-xl font-bold tracking-wider">
                <SkuPartVisualizer text={scanInput} masterContext={activeMasterProduct} />
            </div>
        );
    };

    // ---------------- UI RENDERING ----------------

    const startNewOffer = () => { setPendingConvertOffer(null); setIsCreating(true); setEditingOffer(null); setItems([]); setCustomerName(''); setCustomerId(null); setCustomerPhone(''); setOfferNotes(''); setRetailClientLabel(''); setVatRate(VatRegime.Standard); setHideSilverPriceInPdf(false); setHideOfferValidityInPdf(false); setOfferValidityDays(DEFAULT_OFFER_VALIDITY_DAYS); };
    // From the search window. An offer being written is never replaced.
    useOpenRequest('new-offer', !loadingOffers, () => {
        if (isCreating) showToast('Ολοκληρώστε ή κλείστε πρώτα την προσφορά που έχετε ανοιχτή.', 'info');
        else startNewOffer();
    });

    if (loadingOffers) return <IliosLoader withHeader variant="section" detail="Προσφορές" />;

    if (isCreating) {
        const closeBuilder = async () => {
            if (draftSignature !== openedSignature.current && !await confirm({ title: 'Κλείσιμο χωρίς αποθήκευση;', message: 'Οι αλλαγές σε αυτή την προσφορά θα χαθούν.', confirmText: 'Κλείσιμο', cancelText: 'Συνέχεια', isDestructive: true })) return;
            setPendingConvertOffer(null); setIsCreating(false); setEditingOffer(null); setItems([]); setVatRate(VatRegime.Standard); setOfferNotes(''); setRetailClientLabel(''); setHideSilverPriceInPdf(false); setHideOfferValidityInPdf(false); setOfferValidityDays(DEFAULT_OFFER_VALIDITY_DAYS); };
        const totalPieces = items.reduce((sum, item) => sum + item.quantity, 0);
        return (
            <div className="flex min-h-[calc(100dvh-8rem)] flex-col gap-4 animate-in fade-in duration-200 lg:h-[calc(100dvh-3rem)] lg:min-h-0">
                <DesktopPageHeader
                    icon={FileText}
                    title={editingOffer ? 'Επεξεργασία προσφοράς' : 'Νέα προσφορά'}
                    subtitle={pendingConvertOffer ? 'Μετά την αποθήκευση θα μετατραπεί σε παραγγελία.' : undefined}
                    leading={<IconButton icon={ArrowLeft} label="Ακύρωση και επιστροφή" bordered onClick={closeBuilder} disabled={isSaving} />}
                />

                {/* Τα είδη είναι η προσφορά και παίρνουν τον χώρο· δεξιά για ποιον, με ποιους όρους και το σύνολο. */}
                <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_21rem] lg:grid-rows-[minmax(0,1fr)] xl:grid-cols-[minmax(0,1fr)_25rem]">
                    <section className="flex flex-col rounded-2xl border border-slate-200 bg-white lg:min-h-0 lg:overflow-hidden" aria-label="Είδη προσφοράς">
                        {/* Same smart entry as Μαζική Εκτύπωση: coloured code, photo, variants */}
                        <section className="shrink-0 space-y-4 border-b border-slate-200 p-5 lg:max-h-[55%] lg:overflow-y-auto" aria-label="Προσθήκη ειδών">
                            <div className="@container">
                                <h2 className="mb-3 text-sm font-semibold text-slate-900">Προσθήκη ειδών</h2>
                                {/* In a narrow zone the button goes under the fields, so a whole range stays readable. */}
                                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem] items-end gap-2 @lg:grid-cols-[minmax(0,1fr)_5.5rem_auto]">
                                    <div className="min-w-0">
                                        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Κωδικός / SKU / Εύρος</span>
                                        <div className="relative">
                                            <SkuVisualizer />
                                            <input
                                                ref={skuInputRef}
                                                type="text"
                                                value={scanInput}
                                                onChange={handleSmartInput}
                                                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); executeSmartAdd(); } }}
                                                placeholder="Πληκτρολογήστε..."
                                                aria-label="Κωδικός / SKU / Εύρος"
                                                autoComplete="off"
                                                spellCheck={false}
                                                className="relative z-10 h-14 w-full rounded-xl border border-slate-300 bg-white px-4 font-mono text-xl font-bold uppercase tracking-wider text-transparent caret-slate-900 outline-hidden transition-colors placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                            />
                                        </div>
                                    </div>
                                    <Field label="Ποσότητα">
                                        <input
                                            type="number"
                                            min={1}
                                            value={scanQty}
                                            onChange={e => setScanQty(parseInt(e.target.value) || 1)}
                                            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); executeSmartAdd(); } }}
                                            className="h-14 w-full rounded-xl border border-slate-300 bg-white px-2 text-center font-black text-xl tabular-nums text-slate-900 outline-hidden transition-colors focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                        />
                                    </Field>
                                    <Button icon={Plus} onClick={executeSmartAdd} disabled={!scanInput} className="col-span-2 h-11! border-laurel-600! text-slate-900! @lg:col-span-1 @lg:h-14!"> Προσθήκη</Button>
                                </div>
                            </div>

                            <SetCompletionHints products={products} items={items} activeProduct={activeMasterProduct} activeSuffix={activeMasterProduct && scanInput.startsWith(activeMasterProduct.sku) ? scanInput.slice(activeMasterProduct.sku.length) : null} onChoose={(product, suffix) => {
                                selectProductCandidate(product);
                                if (suffix !== null) {
                                    setScanInput(product.sku + suffix);
                                    setFilteredVariants([]);
                                }
                            }} />
                            {candidateProducts.length > 0 && !scanInput.includes('-') && (
                                <div className="animate-in fade-in duration-150">
                                    <span className="mb-2 block text-xs font-semibold text-slate-600">{activeMasterProduct ? 'Επιλεγμένο προϊόν' : 'Προτάσεις αναζήτησης'}</span>
                                    <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
                                        {candidateProducts.map(p => (
                                            <button
                                                type="button"
                                                key={p.sku}
                                                onClick={() => selectProductCandidate(p)}
                                                className={`flex min-w-0 items-center gap-3 rounded-xl border p-2 text-left transition-colors ${activeMasterProduct?.sku === p.sku ? 'border-laurel-500 bg-laurel-50' : 'border-slate-200 bg-white hover:border-slate-400 hover:bg-slate-50'}`}
                                            >
                                                <span className="grid h-10 w-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
                                                    {p.image_url ? <img src={p.image_url} className="h-full w-full object-cover" alt="" /> : <ImageIcon size={16} className="text-slate-300" aria-hidden />}
                                                </span>
                                                <span className="min-w-0">
                                                    <span className="block truncate font-mono text-sm font-semibold text-slate-900">{p.sku}</span>
                                                    <span className="block truncate text-xs text-slate-500">{p.category}</span>
                                                </span>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            )}

                            {filteredVariants.length > 0 && !scanInput.includes('-') && (
                                <div className="animate-in fade-in duration-150">
                                    <span className="mb-2 block text-xs font-semibold text-slate-600">Διαθέσιμες παραλλαγές</span>
                                    <div className="flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
                                        {filteredVariants.map(s => {
                                            const { finish, stone } = getVariantComponents(s.suffix, activeMasterProduct?.gender);
                                            const fColor = FINISH_COLORS[finish.code] || 'text-slate-400';
                                            const sColor = STONE_TEXT_COLORS[stone.code] || 'text-emerald-400';
                                            return (
                                                <button
                                                    type="button"
                                                    key={s.suffix}
                                                    onClick={() => selectSuffix(s.suffix)}
                                                    className="flex h-9 items-center rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold transition-colors hover:border-laurel-600 hover:bg-slate-50"
                                                    title={s.desc}
                                                >
                                                    <span className={fColor}>{finish.code || 'Λουστρέ'}</span>
                                                    {stone.code && <span className={`ml-1 ${sColor}`}><StoneCodeText code={stone.code} /></span>}
                                                    <span className="ml-2 text-xs font-normal text-slate-500">{s.desc}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <div className="flex gap-2">
                                <select
                                    value={selectedCollectionId}
                                    onChange={e => setSelectedCollectionId(parseInt(e.target.value))}
                                    aria-label="Συλλογή"
                                    className={`h-10 min-w-0 flex-1 cursor-pointer ${INPUT}`}
                                >
                                    <option value="">Επιλογή συλλογής...</option>
                                    {collections.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                                </select>
                                <Button icon={FolderKanban} onClick={handleAddCollection} disabled={!selectedCollectionId}>Προσθήκη συλλογής</Button>
                            </div>
                        </section>

                        <h2 className="shrink-0 border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-900">
                            Είδη
                            <span className="ml-2 text-xs font-medium tabular-nums text-slate-500">
                                {formatNumber(items.length)} {items.length === 1 ? 'γραμμή' : 'γραμμές'} · {formatNumber(totalPieces)} τεμ.
                            </span>
                            <span className="ml-2 text-xs font-normal text-slate-500">Η προσφορά δεν δεσμεύει απόθεμα.</span>
                        </h2>
                        <div className="@container min-h-0 flex-1 lg:overflow-y-auto">
                            {items.length === 0 ? (
                                <EmptyState icon={Package} variant="plain" title="Δεν υπάρχουν είδη." hint="Πληκτρολογήστε κωδικό ή προσθέστε μια ολόκληρη συλλογή." />
                            ) : (
                                <>
                                    <div className="sticky top-0 z-10 hidden @3xl:block" aria-hidden>
                                        <div className={`py-2 ${TABLE_HEAD} ${LINE_GRID}`}>
                                            <span />
                                            <span>Είδος</span>
                                            <span className="text-right">Βάρος</span>
                                            <span className="text-center">Ποσότητα</span>
                                            <span className="text-right">Τιμή μονάδας</span>
                                            <span className="text-right">Σύνολο</span>
                                            <span />
                                        </div>
                                    </div>
                                    <div className="divide-y divide-slate-100">
                                        {items.map((item, idx) => (
                                            <div key={idx} className={`py-3 text-sm ${LINE_GRID}`}>
                                                <div className="row-span-2 grid h-11 w-11 place-items-center self-start overflow-hidden rounded-lg bg-slate-100 @3xl:row-span-1">
                                                    {item.product_details?.image_url
                                                        ? <img src={item.product_details.image_url} className="h-full w-full object-cover" alt="" loading="lazy" />
                                                        : <ImageIcon size={16} className="text-slate-300" aria-hidden />}
                                                </div>
                                                <div className="col-span-2 min-w-0 @3xl:col-span-1">
                                                    <div className="font-mono font-semibold text-slate-900 wrap-anywhere">{item.sku}{item.variant_suffix}</div>
                                                    <div className="truncate text-xs text-slate-500">
                                                        {item.product_details?.category}
                                                        <span className="tabular-nums @3xl:hidden"> · {formatNumber(item.product_details?.weight_g)}g</span>
                                                    </div>
                                                    <SpecialCreationNote sku={item.sku} note={item.notes} compact className="mt-1" />
                                                    <InventoryAvailabilityNote item={item} product={item.product_details} mode="offer" compact />
                                                </div>
                                                <div className="flex justify-end self-start @3xl:order-last @3xl:self-center">
                                                    <IconButton size="sm" danger icon={Trash2} label={`Αφαίρεση ${item.sku}${item.variant_suffix || ''}`} onClick={() => removeItem(idx)} />
                                                </div>
                                                <div className="hidden text-right tabular-nums text-slate-600 @3xl:block">{formatNumber(item.product_details?.weight_g)}g</div>
                                                <input
                                                    type="number" min="1" value={item.quantity}
                                                    aria-label={`Ποσότητα ${item.sku}${item.variant_suffix || ''}`}
                                                    onChange={e => {
                                                        const newQty = parseInt(e.target.value) || 1;
                                                        setItems(prev => prev.map((it, i) => i === idx ? { ...it, quantity: newQty } : it));
                                                    }}
                                                    className="h-8 w-16 rounded-lg border border-slate-200 bg-white text-center font-semibold tabular-nums text-slate-900 outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 @3xl:justify-self-center"
                                                />
                                                <div className="text-right tabular-nums text-slate-600">{formatCurrency(item.price_at_order)}</div>
                                                <div className="text-right font-semibold tabular-nums text-slate-900">{formatCurrency(item.price_at_order * item.quantity)}</div>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </div>
                    </section>

                    <aside className="flex flex-col rounded-2xl border border-slate-200 bg-white lg:min-h-0 lg:overflow-hidden" aria-label="Πελάτης και όροι">
                        <div className="min-h-0 flex-1 divide-y divide-slate-100 lg:overflow-y-auto">
                        {/* Customer */}
                        <section className="space-y-3 p-5" aria-label="Πελάτης">
                            <h2 className="text-sm font-semibold text-slate-900">Πελάτης</h2>
                            {isRetailCustomer ? <RetailClientField
                                value={retailClientLabel} onChange={setRetailClientLabel}
                                onChangeCustomer={() => { setCustomerId(null); setCustomerName(''); setRetailClientLabel(''); setCustomerPhone(''); }}
                            /> : (
                                <div className="flex gap-2">
                                    <div className="relative min-w-0 flex-1">
                                        <Search size={16} className={`pointer-events-none absolute left-3 top-5 z-10 -translate-y-1/2 ${customerId ? 'text-laurel-600' : 'text-slate-400'}`} aria-hidden />
                                        <input
                                            className={`h-10 pl-9 font-semibold placeholder:font-normal ${INPUT} ${customerId ? 'border-laurel-300! bg-laurel-50!' : ''}`}
                                            placeholder="Αναζήτηση πελάτη..."
                                            aria-label="Πελάτης"
                                            autoComplete="off"
                                            value={customerName}
                                            onChange={e => { setCustomerName(e.target.value); setShowCustomerResults(true); setCustomerId(null); }}
                                            onFocus={() => setShowCustomerResults(true)}
                                        />
                                        {showCustomerResults && customerName && !customerId && filteredCustomers.length > 0 && (
                                            <div className="absolute left-0 right-0 top-full z-50 mt-1 max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                                                {filteredCustomers.map(c => (
                                                    <button type="button" key={c.id} onClick={() => handleSelectCustomer(c)} className="block w-full truncate px-3 py-2.5 text-left text-sm font-medium text-slate-900 hover:bg-slate-50">
                                                        {c.full_name}
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                    <Button icon={Store} onClick={handleUseRetailCustomer} title="Χρήση πελάτη λιανικής">Λιανική</Button>
                                </div>
                            )}
                            <Field label="Τηλέφωνο">
                                <input className={`h-10 tabular-nums ${INPUT}`} placeholder="—" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} />
                            </Field>
                        </section>

                        {/* Pricing terms */}
                        <section className="space-y-4 p-5" aria-label="Παράμετροι τιμολόγησης">
                            <h2 className="text-sm font-semibold text-slate-900">Τιμολόγηση</h2>
                            <div className="grid gap-3 sm:grid-cols-2">
                                <div className="sm:col-span-2">
                                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Τιμή ασημιού (€/g)</span>
                                    <div className="flex gap-2">
                                        <input
                                            type="number" step="0.01"
                                            aria-label="Τιμή ασημιού (€/g)"
                                            value={customSilverPrice}
                                            onChange={e => setCustomSilverPrice(parseFloat(e.target.value) || 0)}
                                            className={`h-10 min-w-0 flex-1 font-semibold tabular-nums ${INPUT}`}
                                        />
                                        <Button icon={RefreshCw} onClick={fetchLivePrice} disabled={isFetchingPrice}>{isFetchingPrice ? 'Ενημέρωση…' : 'Τρέχουσα τιμή'}</Button>
                                    </div>
                                    <p className="mt-1 text-xs text-slate-500">Οι τιμές των ειδών θα υπολογιστούν αυτόματα με βάση αυτή την τιμή.</p>
                                </div>
                                <Field label="Έκπτωση">
                                    <span className="relative block">
                                        <input
                                            type="number" min="0" max="100"
                                            value={discountPercent}
                                            onChange={e => setDiscountPercent(parseFloat(e.target.value) || 0)}
                                            className={`h-10 pr-8 font-semibold tabular-nums ${INPUT} ${discountPercent > 0 ? 'border-amber-300! bg-amber-50! text-amber-900!' : ''}`}
                                        />
                                        <Percent size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                                    </span>
                                </Field>
                                <Field label="Καθεστώς ΦΠΑ">
                                    <select
                                        value={vatRate}
                                        onChange={(e) => setVatRate(parseFloat(e.target.value))}
                                        className={`h-10 cursor-pointer font-medium ${INPUT}`}
                                    >
                                        <option value={VatRegime.Standard}>24% (Κανονικό)</option>
                                        <option value={VatRegime.Reduced}>17% (Μειωμένο)</option>
                                        <option value={VatRegime.Zero}>0% (Μηδενικό)</option>
                                    </select>
                                </Field>
                            </div>
                        </section>

                        {/* What the PDF shows */}
                        <section className="space-y-4 p-5" aria-label="PDF και σημειώσεις">
                            <h2 className="text-sm font-semibold text-slate-900">PDF και σημειώσεις</h2>
                            <SwitchRow
                                label="Απόκρυψη τιμής ασημιού από PDF"
                                hint="Η επιλογή αποθηκεύεται στην προσφορά."
                                checked={hideSilverPriceInPdf}
                                onChange={() => setHideSilverPriceInPdf(prev => !prev)}
                            />
                            <SwitchRow
                                label="Εμφάνιση ισχύος προσφοράς στο PDF"
                                hint="Απενεργοποιήστε το για να μην εμφανίζεται."
                                checked={!hideOfferValidityInPdf}
                                onChange={() => setHideOfferValidityInPdf(prev => !prev)}
                            />
                            {!hideOfferValidityInPdf && (
                                <Field label="Διάρκεια ισχύος (ημέρες)">
                                    <input
                                        type="number"
                                        min="1"
                                        step="1"
                                        value={offerValidityDays}
                                        onChange={e => setOfferValidityDays(Math.max(1, parseInt(e.target.value, 10) || 1))}
                                        className={`h-10 tabular-nums ${INPUT}`}
                                    />
                                </Field>
                            )}
                            <Field label="Σημειώσεις">
                                <textarea value={offerNotes} onChange={e => setOfferNotes(e.target.value)} rows={4} className={`resize-y ${INPUT}`} />
                            </Field>
                        </section>
                        </div>

                        {/* Totals: always in view, also when the page itself scrolls. */}
                        <div className="sticky bottom-0 z-10 shrink-0 rounded-b-2xl border-t border-slate-200 bg-slate-50 px-4 py-3">
                            <dl className="space-y-1 text-sm text-slate-600">
                                <div className="flex justify-between gap-2"><dt>Υποσύνολο</dt><dd className="tabular-nums text-slate-900">{formatCurrency(subtotal)}</dd></div>
                                {discountPercent > 0 && (
                                    <div className="flex justify-between gap-2 font-medium text-amber-800"><dt>Έκπτωση ({formatNumber(discountPercent)}%)</dt><dd className="tabular-nums">-{formatCurrency(discountAmount)}</dd></div>
                                )}
                                <div className="flex justify-between gap-2"><dt>ΦΠΑ ({formatDecimal((vatRate * 100), 0)}%)</dt><dd className="tabular-nums text-slate-900">{formatCurrency(vatAmount)}</dd></div>
                            </dl>
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-2.5">
                                <div>
                                    <div className="text-xs font-semibold text-slate-600">Γενικό σύνολο</div>
                                    <div className="text-2xl font-semibold leading-tight tracking-tight tabular-nums text-slate-900">{formatCurrency(grandTotal)}</div>
                                </div>
                                <Button variant="primary" icon={Save} onClick={handleSaveOffer} disabled={isSaving}>
                                    {isSaving ? 'Αποθήκευση…' : pendingConvertOffer ? 'Αποθήκευση και μετατροπή' : 'Αποθήκευση'}
                                </Button>
                            </div>
                        </div>
                    </aside>
                </div>

                {isSaving && (
                    <div className="fixed inset-0 z-300 grid place-items-center bg-white/80 animate-in fade-in duration-200">
                        <IliosLoader label="Αποθήκευση προσφοράς…" />
                    </div>
                )}
            </div>
        );
    }

    // List View
    const pendingValue = (offers || []).filter(offer => offer.status === 'Pending').reduce((sum, offer) => sum + offer.total_price, 0);

    return (
        <div className="space-y-5">
            <DesktopPageHeader
                icon={FileText}
                title="Προσφορές"
                subtitle={pendingValue > 0 ? `${formatCurrency(pendingValue)} περιμένουν απάντηση` : undefined}
                tail={<HeaderPrimaryButton icon={Plus} onClick={startNewOffer}>Νέα προσφορά</HeaderPrimaryButton>}
            />
            {!!offers?.length && (
                <div className="flex flex-wrap items-center gap-3">
                    <SegmentedControl<OfferStatus> label="Κατάσταση προσφορών" value={listStatus} options={offerStatusChoices(filteredOffers)} onChange={setListStatus} />
                    <DebouncedSearchInput
                        value={offerSearch}
                        onDebouncedChange={setOfferSearch}
                        placeholder="Πελάτης, τηλέφωνο, ημερομηνία…"
                        className="relative min-w-64 max-w-md flex-1"
                    />
                </div>
            )}
            <OfferList
                offers={filteredOffers}
                total={offers?.length || 0}
                status={listStatus}
                onStatus={setListStatus}
                products={products}
                onNew={startNewOffer}
                onOpen={handleEditOffer}
                onConvert={handleConvertToOrder}
                onDecline={handleDeclineOffer}
                onPrint={onPrintOffer}
                onDelete={(offer) => handleDeleteOffer(offer.id)}
            />
        </div>
    );
}
