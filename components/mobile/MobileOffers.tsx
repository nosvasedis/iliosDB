import { useRestartDraft } from '../../hooks/useRestartBlocker';
import SetCompletionHints from '../products/SetCompletionHints';
import { orderItemsDraftSnapshot } from '../../lib/editorSnapshots';
import { INTERNAL_CUSTOMER_ID } from '../../utils/retailConstants';
import { buildOrderCustomerFields, getRetailClientName, isRetailCustomerOrder } from '../../utils/orderCustomer';
import RetailClientField from '../orders/RetailClientField';
import { getOrderCustomerName } from '../../utils/orderCustomer';
import { formatNumber } from '../../utils/numberFormat';

import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, CLOUDFLARE_WORKER_URL, workerAuthHeaders, RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME } from '../../lib/supabase';
import { Offer, OfferStatus, Customer, OrderItem, VatRegime } from '../../types';
import { DEFAULT_OFFER_VALIDITY_DAYS } from '../../constants';
import { ArrowLeft, ChevronDown, FileBadge, FolderKanban, Image as ImageIcon, Minus, Percent, Plus, RefreshCw, Save, ScanBarcode, X } from 'lucide-react';
import { useUI } from '../UIProvider';
import MobileScreenHeader, { MOBILE_HEADER_SURFACE } from './MobileScreenHeader';
import { Button, Field, IconButton, INPUT, SearchField, SegmentedControl } from '../ui/kit';
import { formatCurrency, formatDecimal, calculateProductCost, calculateSuggestedWholesalePrice, findProductByScannedCode, expandSkuRange } from '../../utils/pricingEngine';
import { normalizedIncludes } from '../../utils/greekSearch';
import { generateOrderId } from '../../utils/orderUtils';
import BarcodeScanner from '../BarcodeScanner';
import { extractRetailClientFromNotes } from '../../utils/retailNotes';
import IliosLoader from '../ui/IliosLoader';
import SpecialCreationNote from '../SpecialCreationNote';
import InventoryAvailabilityNote from '../inventory/InventoryAvailabilityNote';

import OfferList, { offerStatusChoices } from '../offers/OfferList';

interface Props {
    onPrintOffer: (offer: Offer) => void;
}

/** 44px high with 16px text, so that iOS does not zoom in on focus. */
const PHONE_INPUT = `h-11 text-base! ${INPUT}`;

function SwitchRow({ label, hint, checked, onToggle }: { label: string; hint: string; checked: boolean; onToggle: () => void }) {
    return (
        <button type="button" role="switch" aria-checked={checked} onClick={onToggle} className="flex min-h-13 w-full items-center justify-between gap-3 py-1.5 text-left">
            <span className="min-w-0">
                <span className="block text-sm font-medium text-slate-900">{label}</span>
                <span className="block text-xs text-slate-500">{hint}</span>
            </span>
            <span className={`flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors ${checked ? 'justify-end bg-laurel-600' : 'justify-start bg-slate-300'}`} aria-hidden>
                <span className="h-5 w-5 rounded-full bg-white" />
            </span>
        </button>
    );
}

export default function MobileOffers({ onPrintOffer }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();

    // Data Queries
    const { data: offers, isLoading: loadingOffers } = useQuery({ queryKey: ['offers'], queryFn: api.getOffers });
    const { data: customers } = useQuery({ queryKey: ['customers'], queryFn: api.getCustomers });
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });
    const { data: settings } = useQuery({ queryKey: ['settings'], queryFn: api.getSettings });
    const { data: collections } = useQuery({ queryKey: ['collections'], queryFn: api.getCollections });

    // UI State
    const [view, setView] = useState<'list' | 'builder'>('list');
    const [search, setSearch] = useState('');
    const [filterStatus, setFilterStatus] = useState<OfferStatus>('Pending');

    // --- BUILDER STATE ---
    const [editingId, setEditingId] = useState<string | null>(null);
    const [customerName, setCustomerName] = useState('');
    const [customerPhone, setCustomerPhone] = useState('');
    const [customerId, setCustomerId] = useState<string | null>(null);
    const [customSilverPrice, setCustomSilverPrice] = useState<number>(0);
    const [hideSilverPriceInPdf, setHideSilverPriceInPdf] = useState(false);
    const [hideOfferValidityInPdf, setHideOfferValidityInPdf] = useState(false);
    const [offerValidityDays, setOfferValidityDays] = useState(DEFAULT_OFFER_VALIDITY_DAYS);
    const [discountPercent, setDiscountPercent] = useState<number>(0);
    const [vatRate, setVatRate] = useState<number>(VatRegime.Standard);
    const [notes, setNotes] = useState('');
    const [retailClientLabel, setRetailClientLabel] = useState('');
    const [items, setItems] = useState<OrderItem[]>([]);

    // --- BUILDER UI STATE ---
    const [showScanner, setShowScanner] = useState(false);
    const [skuInput, setSkuInput] = useState('');
    const [qtyInput, setQtyInput] = useState(1);
    const [showSettings, setShowSettings] = useState(false); // Toggle for pricing settings
    const [isFetchingPrice, setIsFetchingPrice] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const { dirty } = useRestartDraft('Προσφορά', { customerName, customerPhone, customerId, customSilverPrice, hideSilverPriceInPdf, hideOfferValidityInPdf, offerValidityDays, discountPercent, vatRate, notes, retailClientLabel, items: orderItemsDraftSnapshot(items), skuInput, qtyInput }, { enabled: view === 'builder', identity: editingId, busy: isSaving });

    // Convert-after-edit state
    const [pendingConvertOffer, setPendingConvertOffer] = useState<Offer | null>(null);

    // Customer Search State
    const [showCustSuggestions, setShowCustSuggestions] = useState(false);

    // Collection Import State
    const [showCollectionImport, setShowCollectionImport] = useState(false);

    // Initialize Builder
    const initBuilder = (offer?: Offer) => {
        if (offer) {
            const parsedNotes = extractRetailClientFromNotes(offer.notes);
            setEditingId(offer.id);
            setCustomerName(offer.customer_name);
            setCustomerPhone(offer.customer_phone || '');
            setCustomerId(offer.customer_id || null);
            setCustomSilverPrice(offer.custom_silver_price);
            setHideSilverPriceInPdf(offer.hide_silver_price_in_pdf === true);
            setHideOfferValidityInPdf(offer.hide_offer_validity_in_pdf === true);
            setOfferValidityDays(offer.offer_validity_days && offer.offer_validity_days > 0 ? Math.floor(offer.offer_validity_days) : DEFAULT_OFFER_VALIDITY_DAYS);
            setDiscountPercent(offer.discount_percent);
            setVatRate(offer.vat_rate !== undefined ? offer.vat_rate : VatRegime.Standard);
            setNotes(parsedNotes.cleanNotes || '');
            setRetailClientLabel(isRetailCustomerOrder(offer) ? getRetailClientName(offer) : '');
            const syncedItems = (offer.items || []).map(item => {
                const product = products?.find(p => p.sku === item.sku);
                return {
                    ...item,
                    product_details: product || item.product_details
                };
            });
            setItems(syncedItems);
        } else {
            setEditingId(null);
            setCustomerName('');
            setCustomerPhone('');
            setCustomerId(null);
            setCustomSilverPrice(settings?.silver_price_gram || 0);
            setHideSilverPriceInPdf(false);
            setHideOfferValidityInPdf(false);
            setOfferValidityDays(DEFAULT_OFFER_VALIDITY_DAYS);
            setDiscountPercent(0);
            setVatRate(VatRegime.Standard);
            setNotes('');
            setRetailClientLabel('');
            setItems([]);
        }
        // Only «convert → edit first» sets this again, right after this call.
        setPendingConvertOffer(null);
        setView('builder');
        setShowSettings(false);
    };

    // Filter Logic
    const filteredOffers = useMemo(() => {
        if (!offers) return [];
        return offers.filter(o => {
            const matchesSearch = (getOrderCustomerName(o) + ' ' + o.customer_name).toLowerCase().includes(search.toLowerCase()) || o.id.includes(search);
            return matchesSearch;
        });
    }, [offers, search]);

    const filteredCustomers = useMemo(() => {
        if (!customers || !customerName) return [];
        return customers.filter(c => c.id !== INTERNAL_CUSTOMER_ID && (normalizedIncludes(c.full_name, customerName) || (c.phone && c.phone.includes(customerName)))).slice(0, 5);
    }, [customers, customerName]);

    const isRetailCustomer = customerId === RETAIL_CUSTOMER_ID || customerName.trim() === RETAIL_CUSTOMER_NAME;

    // --- ACTIONS ---

    const handleSelectCustomer = (c: Customer) => {
        if (c.id === RETAIL_CUSTOMER_ID || c.full_name === RETAIL_CUSTOMER_NAME) {
            handleUseRetailCustomer();
            return;
        }
        setCustomerId(c.id);
        setCustomerName(c.full_name);
        setCustomerPhone(c.phone || '');
        if (c.vat_rate !== undefined && c.vat_rate !== null) {
            setVatRate(c.vat_rate);
        } else {
            setVatRate(VatRegime.Standard);
        }
        setShowCustSuggestions(false);
    };

    const handleUseRetailCustomer = () => {
        setCustomerId(RETAIL_CUSTOMER_ID);
        setCustomerName(RETAIL_CUSTOMER_NAME);
        setCustomerPhone('');
        setVatRate(VatRegime.Standard);
        setShowCustSuggestions(false);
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

            const price = parseFloat(data.price.toFixed(3));
            setCustomSilverPrice(price);
            showToast(`Τιμή: ${formatDecimal(price, 3)} €/g`, 'success');
        } catch {
            showToast('Η τιμή αργύρου δεν ενημερώθηκε. Η προηγούμενη τιμή παραμένει αμετάβλητη. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.', "error");
        } finally {
            setIsFetchingPrice(false);
        }
    };

    const handleAddItem = (code: string) => {
        if (!products || !materials || !settings) return;

        const expandedSkus = expandSkuRange(code.toUpperCase());
        let addedCount = 0;
        const newItems = [...items];

        for (const rawSku of expandedSkus) {
            const match = findProductByScannedCode(rawSku, products);
            if (match && !match.product.is_component) {
                const { product, variant } = match;

                // Calculate Dynamic Price based on Offer's Silver Price
                const tempSettings = { ...settings, silver_price_gram: customSilverPrice };
                const costCalc = calculateProductCost(product, tempSettings, materials, products);
                const weight = costCalc.breakdown.details?.total_weight || (product.weight_g + (product.secondary_weight_g || 0));
                const unitPrice = calculateSuggestedWholesalePrice(weight, costCalc.breakdown.silver, costCalc.breakdown.labor, costCalc.breakdown.materials, settings);

                // Check if exists
                const existingIdx = newItems.findIndex(i => i.sku === product.sku && i.variant_suffix === variant?.suffix);
                if (existingIdx >= 0) {
                    newItems[existingIdx].quantity += qtyInput;
                } else {
                    newItems.push({
                        sku: product.sku,
                        variant_suffix: variant?.suffix,
                        quantity: qtyInput,
                        price_at_order: unitPrice,
                        product_details: product
                    });
                }
                addedCount++;
            }
        }

        if (addedCount > 0) {
            setItems(newItems);
            setSkuInput('');
            setQtyInput(1);
            showToast(`Προστέθηκαν ${formatNumber(addedCount)} είδη.`, 'success');
        } else {
            showToast('Δεν βρέθηκαν κωδικοί.', 'error');
        }
    };

    const handleImportCollection = (collectionId: number) => {
        if (!products || !materials || !settings) return;
        const collectionProducts = products.filter(p => p.collections?.includes(collectionId) && !p.is_component);

        if (collectionProducts.length === 0) {
            showToast("Η συλλογή είναι κενή.", "info");
            return;
        }

        const newItems = [...items];
        let addedCount = 0;

        collectionProducts.forEach(p => {
            const tempSettings = { ...settings, silver_price_gram: customSilverPrice };
            const costCalc = calculateProductCost(p, tempSettings, materials, products);
            const weight = costCalc.breakdown.details?.total_weight || (p.weight_g + (p.secondary_weight_g || 0));
            const unitPrice = calculateSuggestedWholesalePrice(weight, costCalc.breakdown.silver, costCalc.breakdown.labor, costCalc.breakdown.materials, settings);

            if (p.variants && p.variants.length > 0) {
                p.variants.forEach(v => {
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
        setShowCollectionImport(false);
        showToast(`Εισήχθησαν ${formatNumber(addedCount)} είδη.`, "success");
    };

    const recalculateAllPrices = () => {
        if (!products || !materials || !settings) return;
        const updatedItems = items.map(item => {
            const product = products.find(p => p.sku === item.sku);
            if (!product) return item;

            const tempSettings = { ...settings, silver_price_gram: customSilverPrice };
            const costCalc = calculateProductCost(product, tempSettings, materials, products);
            const weight = costCalc.breakdown.details?.total_weight || (product.weight_g + (product.secondary_weight_g || 0));
            const newPrice = calculateSuggestedWholesalePrice(weight, costCalc.breakdown.silver, costCalc.breakdown.labor, costCalc.breakdown.materials, settings);

            return { ...item, price_at_order: newPrice };
        });
        setItems(updatedItems);
        showToast("Οι τιμές ενημερώθηκαν.", "success");
    };

    const removeItem = (index: number) => {
        setItems(prev => prev.filter((_, i) => i !== index));
    };

    // Calculate totals for rendering (prevent crash)
    const subtotal = items.reduce((acc, item) => acc + (item.price_at_order * item.quantity), 0);
    const discountAmount = subtotal * (discountPercent / 100);
    const vatAmount = (subtotal - discountAmount) * vatRate;
    const grandTotal = (subtotal - discountAmount) + vatAmount;

    const handleSave = async () => {
        if (!customerName) { showToast("Εισάγετε όνομα πελάτη.", "error"); return; }
        if (items.length === 0) { showToast("Προσθέστε τουλάχιστον ένα είδος.", "error"); return; }

        setIsSaving(true);
        const customerFields = buildOrderCustomerFields({ customer_id: customerId, customer_name: customerName, customer_phone: customerPhone, notes: notes }, retailClientLabel);

        const payload: Offer = {
            id: editingId || crypto.randomUUID(),
            items: items,
            custom_silver_price: customSilverPrice,
            discount_percent: discountPercent,
            vat_rate: vatRate,
            total_price: grandTotal,
            status: editingId ? (offers?.find(o => o.id === editingId)?.status || 'Pending') : 'Pending',
            created_at: editingId ? (offers?.find(o => o.id === editingId)?.created_at || new Date().toISOString()) : new Date().toISOString(),
            hide_silver_price_in_pdf: hideSilverPriceInPdf,
            hide_offer_validity_in_pdf: hideOfferValidityInPdf,
            offer_validity_days: offerValidityDays,
            ...customerFields
        };

        try {
            if (editingId) await api.updateOffer(payload);
            else await api.saveOffer(payload);

            await queryClient.invalidateQueries({ queryKey: ['offers'] });

            // Check if we need to convert to order after saving
            if (pendingConvertOffer) {
                const offerToConvert = {
                    ...pendingConvertOffer,
                    ...payload,
                    items: items,
                    total_price: grandTotal
                };
                setView('list');
                setPendingConvertOffer(null);
                await performConvertToOrder(offerToConvert);
            } else {
                showToast("Η προσφορά αποθηκεύτηκε.", "success");
                setView('list');
            }
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleConvert = async (offer: Offer) => {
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
            initBuilder(offer);
            setPendingConvertOffer(offer);
        } else if (choice === false) {
            // User wants direct conversion
            await performConvertToOrder(offer);
        }
        // null: cancelled or Escape — nothing changes
    };

    const performConvertToOrder = async (offer: Offer) => {
        try {
            const orderId = generateOrderId();
            const orderPayload = {
                id: orderId,
                created_at: new Date().toISOString(),
                status: 'Pending',
                items: offer.items,
                total_price: offer.total_price,
                vat_rate: offer.vat_rate,
                discount_percent: offer.discount_percent,
                custom_silver_rate: offer.custom_silver_price,
                ...buildOrderCustomerFields(offer)
            } as any;
            await api.convertOfferToOrder(offer, orderPayload);
            queryClient.invalidateQueries({ queryKey: ['offers'] });
            queryClient.invalidateQueries({ queryKey: ['orders'] });
            showToast("Η παραγγελία δημιουργήθηκε και το διαθέσιμο απόθεμα δεσμεύτηκε.", "success");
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

    const closeBuilder = async () => {
        if (dirty && !await confirm({ title: 'Κλείσιμο χωρίς αποθήκευση;', message: 'Οι αλλαγές σε αυτή την προσφορά θα χαθούν.', confirmText: 'Κλείσιμο', cancelText: 'Συνέχεια', isDestructive: true })) return;
        setPendingConvertOffer(null);
        setView('list');
    };

    // ---------------- UI RENDERING ----------------

    if (loadingOffers) return <IliosLoader withHeader variant="section" detail="Προσφορές" />;

    // BUILDER VIEW
    if (view === 'builder') {
        return (
            <div className="flex h-full min-h-0 flex-col bg-slate-50">
                <div className={`flex items-center gap-1 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top,0px))] ${MOBILE_HEADER_SURFACE}`}>
                    <IconButton icon={ArrowLeft} label="Ακύρωση και επιστροφή" size="lg" onClick={closeBuilder} />
                    <h1 className="min-w-0 truncate font-display text-xl font-bold text-slate-900">{editingId ? 'Επεξεργασία προσφοράς' : 'Νέα προσφορά'}</h1>
                </div>

                <div className="min-h-0 flex-1 divide-y divide-slate-200 overflow-y-auto overscroll-contain bg-white">
                    <section className="space-y-3 p-4" aria-label="Πελάτης">
                        <h2 className="font-display text-lg font-bold text-slate-900">Πελάτης</h2>
                        {isRetailCustomer ? <RetailClientField
                            value={retailClientLabel} onChange={setRetailClientLabel}
                            onChangeCustomer={() => { setCustomerId(null); setCustomerName(''); setRetailClientLabel(''); setCustomerPhone(''); }}
                        /> : <>
                            <div className="relative z-20">
                                <input
                                    value={customerName}
                                    onChange={e => { setCustomerName(e.target.value); setShowCustSuggestions(true); setCustomerId(null); }}
                                    placeholder="Αναζήτηση ή όνομα..."
                                    aria-label="Πελάτης"
                                    autoComplete="off"
                                    className={`font-semibold ${PHONE_INPUT}`}
                                    onFocus={() => setShowCustSuggestions(true)}
                                />
                                {showCustSuggestions && customerName && !customerId && filteredCustomers.length > 0 && (
                                    <div className="absolute inset-x-0 top-full z-30 mt-1 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
                                        {filteredCustomers.map(c => (
                                            <button key={c.id} type="button" onClick={() => { handleSelectCustomer(c); }} className="flex min-h-11 w-full items-center px-3 py-2 text-left text-base font-medium text-slate-900 active:bg-slate-50">
                                                {c.full_name}
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                            <Button onClick={handleUseRetailCustomer} className="h-11 w-full">Χρήση λιανικής</Button>
                        </>}
                        <input type="tel" value={customerPhone} onChange={e => setCustomerPhone(e.target.value)} placeholder="Τηλέφωνο" aria-label="Τηλέφωνο" className={PHONE_INPUT} />
                    </section>

                    <section className="space-y-3 p-4" aria-label="Είδη">
                        <h2 className="font-display text-lg font-bold text-slate-900">Είδη {items.length > 0 ? <span className="font-normal tabular-nums text-slate-500">{formatNumber(items.length)}</span> : null}</h2>
                        <p className="-mt-2 text-xs text-slate-500">Η προσφορά δεν δεσμεύει απόθεμα.</p>
                        <div className="flex gap-2">
                            <input
                                value={skuInput}
                                onChange={e => setSkuInput(e.target.value.toUpperCase())}
                                onKeyDown={e => e.key === 'Enter' && handleAddItem(skuInput)}
                                placeholder="SKU ή εύρος..."
                                aria-label="SKU ή εύρος"
                                autoCapitalize="characters"
                                autoComplete="off"
                                spellCheck={false}
                                className={`min-w-0 flex-1 font-mono font-semibold uppercase placeholder:font-sans placeholder:font-normal placeholder:normal-case ${PHONE_INPUT}`}
                            />
                            <IconButton icon={ScanBarcode} label="Σάρωση κωδικού" size="lg" bordered onClick={() => setShowScanner(true)} />
                        </div>
                        <div className="flex gap-2">
                            <label className="flex w-32 shrink-0 items-center gap-2">
                                <span className="text-xs font-semibold text-slate-600">Ποσότητα</span>
                                <input type="number" inputMode="numeric" min="1" value={qtyInput} onChange={e => setQtyInput(parseInt(e.target.value) || 1)} className={`min-w-0 flex-1 px-1! text-center font-semibold tabular-nums ${PHONE_INPUT}`} />
                            </label>
                            <Button icon={Plus} onClick={() => handleAddItem(skuInput)} className="h-11 min-w-0 flex-1">Προσθήκη</Button>
                        </div>
                        <Button variant="quiet" icon={FolderKanban} aria-expanded={showCollectionImport} onClick={() => setShowCollectionImport(!showCollectionImport)} className="h-11 w-full">Εισαγωγή από συλλογή</Button>
                        {showCollectionImport && (
                            <div className="max-h-56 divide-y divide-slate-100 overflow-y-auto overscroll-contain rounded-xl border border-slate-200">
                                {collections?.map(c => (
                                    <button key={c.id} type="button" onClick={() => handleImportCollection(c.id)} className="block min-h-11 w-full truncate px-3 text-left text-sm font-medium text-slate-900 active:bg-slate-50">
                                        {c.name}
                                    </button>
                                ))}
                            </div>
                        )}

                        <SetCompletionHints products={products} items={items} onChoose={(product, suffix) => setSkuInput(product.sku + (suffix || ''))} />
                        {items.length === 0 ? (
                            <p className="py-6 text-center text-sm text-slate-500">Η λίστα είναι κενή.</p>
                        ) : (
                            <div className="divide-y divide-slate-100 border-t border-slate-100">
                                {items.map((item, idx) => (
                                    <div key={idx} className="flex gap-3 py-3">
                                        <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
                                            {item.product_details?.image_url ? <img src={item.product_details.image_url} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={18} className="text-slate-400" aria-hidden />}
                                        </div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-start justify-between gap-2">
                                                <div className="min-w-0">
                                                    <p className="wrap-break-word font-mono text-base font-semibold leading-tight text-slate-900">{item.sku}{item.variant_suffix}</p>
                                                    <p className="text-xs tabular-nums text-slate-500">{formatCurrency(item.price_at_order)} /τεμ.</p>
                                                </div>
                                                <IconButton icon={X} label={`Αφαίρεση ${item.sku}${item.variant_suffix || ''}`} danger size="lg" onClick={() => removeItem(idx)} className="-mr-3 -mt-2.5" />
                                            </div>
                                            <SpecialCreationNote sku={item.sku} note={item.notes} compact className="mt-1" />
                                            <InventoryAvailabilityNote item={item} product={item.product_details} mode="offer" compact />
                                            <div className="mt-1.5 flex items-center justify-between gap-3">
                                                <div className="flex items-center rounded-xl border border-slate-200">
                                                    <IconButton icon={Minus} label="Μείωση ποσότητας" size="lg" onClick={() => setItems(prev => { const n = [...prev]; n[idx].quantity = Math.max(1, n[idx].quantity - 1); return n; })} />
                                                    <span className="min-w-8 text-center text-base font-semibold tabular-nums text-slate-900">{formatNumber(item.quantity)}</span>
                                                    <IconButton icon={Plus} label="Αύξηση ποσότητας" size="lg" onClick={() => setItems(prev => { const n = [...prev]; n[idx].quantity += 1; return n; })} />
                                                </div>
                                                <span className="text-base font-semibold tabular-nums text-slate-900">{formatCurrency(item.price_at_order * item.quantity)}</span>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>

                    <section className="px-4" aria-label="Τιμολόγηση">
                        <button type="button" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)} className="flex min-h-14 w-full items-center justify-between gap-3 text-left">
                            <span>
                                <span className="block text-base font-semibold text-slate-900">Τιμολόγηση</span>
                                {!showSettings && (
                                    <span className="block text-xs tabular-nums text-slate-500">
                                        Ασήμι {formatDecimal(customSilverPrice, 3)} €/g · Έκπτωση {formatNumber(discountPercent)}% · ΦΠΑ {formatDecimal((vatRate * 100), 0)}%
                                    </span>
                                )}
                            </span>
                            <ChevronDown size={18} className={`shrink-0 text-slate-500 transition-transform ${showSettings ? 'rotate-180' : ''}`} aria-hidden />
                        </button>

                        {showSettings && (
                            <div className="space-y-3 pb-4">
                                <div>
                                    <span className="mb-1.5 block text-xs font-semibold text-slate-600">Τιμή ασημιού (€/g)</span>
                                    <div className="flex gap-2">
                                        <input
                                            type="number" step="0.01" inputMode="decimal"
                                            aria-label="Τιμή ασημιού (€/g)"
                                            value={customSilverPrice}
                                            onChange={e => setCustomSilverPrice(parseFloat(e.target.value) || 0)}
                                            className={`min-w-0 flex-1 font-semibold tabular-nums ${PHONE_INPUT}`}
                                        />
                                        <Button icon={RefreshCw} onClick={fetchLivePrice} disabled={isFetchingPrice} className="h-11 px-3!">{isFetchingPrice ? 'Ενημέρωση…' : 'Τρέχουσα τιμή'}</Button>
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 gap-3">
                                    <Field label="Έκπτωση">
                                        <span className="relative block">
                                            <input type="number" inputMode="decimal" value={discountPercent} onChange={e => setDiscountPercent(parseFloat(e.target.value) || 0)} className={`pr-8 font-semibold tabular-nums ${PHONE_INPUT} ${discountPercent > 0 ? 'border-amber-300! bg-amber-50! text-amber-900!' : ''}`} />
                                            <Percent size={14} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
                                        </span>
                                    </Field>
                                    <Field label="ΦΠΑ">
                                        <select value={vatRate} onChange={e => setVatRate(parseFloat(e.target.value))} className={`font-semibold ${PHONE_INPUT}`}>
                                            <option value={VatRegime.Standard}>24%</option>
                                            <option value={VatRegime.Reduced}>17%</option>
                                            <option value={VatRegime.Zero}>0%</option>
                                        </select>
                                    </Field>
                                </div>
                                <Button icon={RefreshCw} onClick={recalculateAllPrices} className="h-11 w-full">Επαναϋπολογισμός τιμών</Button>
                                <div className="divide-y divide-slate-100 border-t border-slate-100">
                                    <SwitchRow
                                        label="Απόκρυψη τιμής ασημιού από PDF"
                                        hint="Η επιλογή αποθηκεύεται στην προσφορά."
                                        checked={hideSilverPriceInPdf}
                                        onToggle={() => setHideSilverPriceInPdf(prev => !prev)}
                                    />
                                    <SwitchRow
                                        label="Εμφάνιση ισχύος προσφοράς στο PDF"
                                        hint="Απενεργοποιήστε το για να μην εμφανίζεται."
                                        checked={!hideOfferValidityInPdf}
                                        onToggle={() => setHideOfferValidityInPdf(prev => !prev)}
                                    />
                                </div>
                                {!hideOfferValidityInPdf && (
                                    <Field label="Διάρκεια ισχύος (ημέρες)">
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            min="1"
                                            step="1"
                                            value={offerValidityDays}
                                            onChange={e => setOfferValidityDays(Math.max(1, parseInt(e.target.value, 10) || 1))}
                                            className={`font-semibold tabular-nums ${PHONE_INPUT}`}
                                        />
                                    </Field>
                                )}
                            </div>
                        )}
                    </section>

                    <section className="p-4">
                        <Field label="Σημειώσεις">
                            <textarea value={notes} onChange={e => setNotes(e.target.value)} className={`h-24 resize-none text-base! ${INPUT}`} placeholder="Εσωτερικές σημειώσεις..." />
                        </Field>
                    </section>
                </div>

                <div className="shrink-0 space-y-2 border-t border-slate-200 bg-white px-4 py-3">
                    <div className="flex items-end justify-between gap-3">
                        <p className="min-w-0 text-xs tabular-nums leading-5 text-slate-500">
                            Υποσύνολο {formatCurrency(subtotal)}
                            {discountPercent > 0 && <span className="block text-amber-800">Έκπτωση ({formatNumber(discountPercent)}%) −{formatCurrency(discountAmount)}</span>}
                            <span className="block">ΦΠΑ ({formatDecimal((vatRate * 100), 0)}%) {formatCurrency(vatAmount)}</span>
                        </p>
                        <p className="shrink-0 text-right">
                            <span className="block text-xs text-slate-500">Σύνολο</span>
                            <span className="block text-2xl font-semibold leading-tight tabular-nums text-slate-900">{formatCurrency(grandTotal)}</span>
                        </p>
                    </div>
                    <Button variant="primary" size="lg" icon={Save} onClick={handleSave} disabled={isSaving} className="w-full">
                        {isSaving ? 'Αποθήκευση…' : pendingConvertOffer ? 'Αποθήκευση και μετατροπή' : 'Αποθήκευση'}
                    </Button>
                </div>

                {showScanner && <BarcodeScanner onScan={handleAddItem} onClose={() => setShowScanner(false)} />}
            </div>
        );
    }

    // LIST VIEW
    return (
        <div className="flex min-h-full flex-col bg-slate-50">
            <div className={`sticky top-0 z-10 space-y-2 px-4 pb-2.5 pt-[max(0.5rem,env(safe-area-inset-top,0px))] ${MOBILE_HEADER_SURFACE}`}>
                <MobileScreenHeader embedded icon={FileBadge} title="Προσφορές" />
                <SearchField label="Αναζήτηση προσφοράς" placeholder="Αναζήτηση πελάτη ή αριθμού..." value={search} onChange={setSearch} className="h-11! [&>input]:text-base!" />
                <SegmentedControl<OfferStatus> label="Κατάσταση προσφορών" value={filterStatus} options={offerStatusChoices(filteredOffers)} onChange={setFilterStatus} className="[&>button]:h-9" />
            </div>

            <div className="p-4">
                <OfferList
                    offers={filteredOffers}
                    total={offers?.length || 0}
                    status={filterStatus}
                    onStatus={setFilterStatus}
                    products={products || []}
                    onNew={() => initBuilder()}
                    onOpen={initBuilder}
                    onConvert={handleConvert}
                    onDecline={handleDeclineOffer}
                    onPrint={onPrintOffer}
                    onDelete={(offer) => handleDeleteOffer(offer.id)}
                />
            </div>

            {/* The empty screen offers its own first step. */}
            {(offers?.length ?? 0) > 0 && <div className="pointer-events-none sticky bottom-0 z-10 mt-auto flex justify-end px-4 pb-4 pt-3">
                <Button variant="primary" size="lg" icon={Plus} onClick={() => initBuilder()} className="pointer-events-auto shadow-lg">Νέα προσφορά</Button>
            </div>}
        </div>
    );
}
