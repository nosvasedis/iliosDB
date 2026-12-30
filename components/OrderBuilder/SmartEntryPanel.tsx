import ProductPhoto from '../products/ProductPhoto';
import { getSkuStoneLetterStyle } from '../../utils/skuColoring';
import StoneCodeText from '../StoneCodeText';
import { formatNumber } from '../../utils/numberFormat';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { X, Plus, ImageIcon, AlertTriangle, CheckCircle2, ZoomIn, Camera, ShoppingBag, CornerDownLeft, ArrowUpDown, SearchX, ListChecks } from 'lucide-react';
import { formatDecimal, getVariantSuffixDisplayCodes } from '../../utils/pricingEngine';
import { useOrderState, FINISH_COLORS, STONE_TEXT_COLORS } from '../../hooks/useOrderState';
import { useInventoryAvailability } from '../../hooks/api/useInventory';
import { SYSTEM_IDS } from '../../lib/supabase';
import { getOrderCatalogPrice } from '../../utils/orderPricing';
import {
    buildAvailabilityIndex,
    buildOrderQuantityIndex,
    catalogPriceRange,
    quantityFor,
} from '../../features/orders/smartEntryInsights';
import { PRODUCT_OPTION_COLORS, PRODUCT_OPTION_COLOR_LABELS, isXrCordEnamelSku } from '../../utils/xrOptions';
import { SPECIAL_CREATION_SKU } from '../../utils/specialCreationSku';
import type { Product } from '../../types';
import FulfillmentModeToggle from '../consignments/FulfillmentModeToggle';
import ProductImageZoom from './ProductImageZoom';
import LinkedProductsStrip from '../products/LinkedProductsStrip';
import { Button, Field, IconButton, INPUT, StatusPill } from '../ui/kit';
import { OrderWindow } from '../orders/OrderWindow';

interface Props {
    orderState: ReturnType<typeof useOrderState>;
    isItemsExpanded?: boolean;
    className?: string;
}

const GROUP_LABEL = 'mb-2 block text-xs font-semibold text-slate-600';
const KEY = 'rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-600';

function collectionLabel(product: Product, collectionNameById: Record<number, string>): string | null {
    const id = product.collections?.[0];
    if (id === undefined) return null;
    return collectionNameById[id] ?? `#${id}`;
}

function optionChipClass(active: boolean): string {
    return `h-9 rounded-lg border px-3 text-sm font-semibold transition-colors ${
        active
            ? 'border-laurel-300 bg-laurel-100 text-laurel-800'
            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400'
    }`;
}

const euro = (value: number) => `${formatDecimal(value, 2)}€`;

function priceRangeLabel(range: { min: number; max: number } | null): string {
    if (!range) return '—';
    return range.min === range.max ? euro(range.min) : `${euro(range.min)} – ${euro(range.max)}`;
}

/** Central-warehouse availability; muted when nothing is free. */
function StockPill({ available }: { available: number }) {
    return (
        <span
            title="Διαθέσιμα στην Κεντρική αποθήκη"
            className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium tabular-nums ${available > 0 ? 'text-emerald-700' : 'text-slate-500'}`}
        >
            <span className={`h-1.5 w-1.5 rounded-full ${available > 0 ? 'bg-emerald-600' : 'bg-slate-300'}`} aria-hidden />
            {available > 0 ? `${formatNumber(available)} διαθ.` : 'Χωρίς απόθεμα'}
        </span>
    );
}

/** "Already on this order" marker, so a code is never added twice by accident. */
function InOrderPill({ qty }: { qty: number }) {
    if (qty <= 0) return null;
    return (
        <span
            title="Ήδη στην παραγγελία"
            className="inline-flex items-center gap-1 rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold leading-tight tabular-nums text-sky-800"
        >
            <ShoppingBag size={11} aria-hidden /> ×{formatNumber(qty)}
        </span>
    );
}

export const SmartEntryPanel: React.FC<Props> = ({ orderState, isItemsExpanded, className = '' }) => {
    const { state, setters, actions, refs } = orderState;
    const [rangeSizesBySku, setRangeSizesBySku] = useState<Record<string, string>>({});
    const [imagePreview, setImagePreview] = useState<{ imageUrl: string; sku: string } | null>(null);
    const [highlightIndex, setHighlightIndex] = useState(-1);
    const matchesListRef = useRef<HTMLDivElement>(null);

    const availabilityQuery = useInventoryAvailability();
    const availability = useMemo(
        () => buildAvailabilityIndex(availabilityQuery.data, SYSTEM_IDS.CENTRAL),
        [availabilityQuery.data],
    );
    const hasAvailability = Boolean(availabilityQuery.data);
    const inOrder = useMemo(() => buildOrderQuantityIndex(state.selectedItems), [state.selectedItems]);

    const matches = !state.activeMaster ? state.skuMatches : null;
    const matchProducts = matches?.products ?? [];

    useEffect(() => {
        setHighlightIndex(-1);
    }, [state.skuMatches]);

    useEffect(() => {
        if (highlightIndex < 0) return;
        matchesListRef.current
            ?.querySelector<HTMLElement>(`[data-match-index="${highlightIndex}"]`)
            ?.scrollIntoView({ block: 'nearest' });
    }, [highlightIndex]);

    useEffect(() => {
        if (!state.pendingOrderRangeReview) {
            setRangeSizesBySku({});
            return;
        }
        setRangeSizesBySku((prev) => {
            const next: Record<string, string> = {};
            state.pendingOrderRangeReview!.rows.forEach((row) => {
                next[row.sku] = prev[row.sku] || '';
            });
            return next;
        });
    }, [state.pendingOrderRangeReview]);

    const clearEntry = () => {
        setters.setActiveMaster(null);
        setters.setScanInput('');
        setters.setFilteredVariants([]);
        setters.setSelectedSize('');
        setters.setSelectedCordColor(undefined);
        setters.setSelectedEnamelColor(undefined);
        setters.setCandidateProducts([]);
        setters.setSkuMatches(null);
        refs.inputRef.current?.focus();
    };

    const handleSkuKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (matchProducts.length > 0 && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            e.preventDefault();
            setHighlightIndex((i) =>
                e.key === 'ArrowDown' ? Math.min(i + 1, matchProducts.length - 1) : Math.max(i - 1, -1),
            );
            return;
        }
        if (e.key === 'Enter') {
            const picked = highlightIndex >= 0 ? matchProducts[highlightIndex] : undefined;
            if (picked) {
                e.preventDefault();
                actions.handleSelectMaster(picked);
                return;
            }
            actions.executeAddItem();
            return;
        }
        // The range review sits on top: Escape belongs to it.
        if (e.key === 'Escape' && !state.pendingOrderRangeReview && (state.scanInput || state.activeMaster)) {
            e.preventDefault();
            clearEntry();
        }
    };

    const productImage = (product: Product | undefined, className: string, iconSize = 16) => {
        if (!product?.image_url) {
            return <div className={`${className} flex items-center justify-center`}><ImageIcon size={iconSize} className="text-slate-300" /></div>;
        }
        const imageUrl = product.image_url;
        return (
            <button
                type="button"
                aria-label={`Μεγέθυνση φωτογραφίας ${product.sku}`}
                title="Πατήστε για μεγέθυνση"
                className={`${className} relative cursor-zoom-in group/image focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-500`}
                onClick={(event) => {
                    event.stopPropagation();
                    setImagePreview({ imageUrl, sku: product.sku });
                }}
            >
                <img src={imageUrl} className="w-full h-full object-cover" alt={product.sku} loading="lazy" />
                <ZoomIn size={12} aria-hidden="true" className="absolute bottom-0.5 right-0.5 text-white bg-black/50 rounded-xs opacity-0 group-hover/image:opacity-100 group-focus-visible/image:opacity-100" />
            </button>
        );
    };

    /** The typed text with the matched part bold, so it is obvious why a code is listed. */
    const highlightedSku = (sku: string, term: string) => {
        const n = Math.min(term.length, sku.length);
        return (
            <>
                <span className="text-slate-900">{sku.slice(0, n)}</span>
                <span className="text-slate-400">{sku.slice(n)}</span>
            </>
        );
    };

    const rangeStatusLabel = (status: string) => {
        if (status === 'ready') return 'Έτοιμο';
        if (status === 'missing_variant') return 'Λείπει παραλλαγή';
        if (status === 'ambiguous_variant') return 'Θέλει παραλλαγή';
        return 'Δεν βρέθηκε';
    };

    const rangePreview = state.orderRangePreview;
    const readyRangeCount = rangePreview?.readyRows.length ?? 0;
    const invalidRangeCount = rangePreview ? rangePreview.rows.length - readyRangeCount : 0;
    const pendingRange = state.pendingOrderRangeReview;
    const pendingReadyCount = pendingRange?.readyRows.length ?? 0;

    const recentLines = state.selectedItems.slice(0, 6);
    const isIdle = !state.scanInput.trim() && !state.activeMaster;

    const master = state.activeMaster;
    const masterInOrder = master ? quantityFor(inOrder, master.sku) : 0;
    const masterAvailable = master ? quantityFor(availability, master.sku) : 0;
    const masterPrice = master ? catalogPriceRange(master, state.priceMode) : null;
    const masterCollection = master ? collectionLabel(master, state.collectionNameById) : null;
    const variantPricesDiffer = Boolean(masterPrice && masterPrice.min !== masterPrice.max);

    // SKU Visualizer: renders the SKU text overlay with colour-coded suffix
    const SkuVisualizer = () => {
        const { masterStr, suffixStr, finish, stone, sizeText } = actions.getSkuComponents(state.scanInput, state.activeMaster);
        const fColor = FINISH_COLORS[finish.code] || 'text-slate-400';
        const sColor = STONE_TEXT_COLORS[stone.code] || 'text-emerald-400';

        const renderSuffixChars = () =>
            suffixStr.split('').map((char, i) => {
                let colorClass = 'text-slate-400';
                if (finish.code && i < finish.code.length) colorClass = fColor;
                else if (stone.code && i >= suffixStr.length - stone.code.length) colorClass = sColor;
                return (
                    <span key={i} className={colorClass} style={getSkuStoneLetterStyle(stone.code, i - (suffixStr.length - stone.code.length))}>
                        {char}
                    </span>
                );
            });

        return (
            <div className="absolute inset-0 px-4 border border-transparent pointer-events-none font-mono text-xl font-bold tracking-wider flex items-center overflow-hidden whitespace-nowrap z-20">
                <span>
                    <span className="text-slate-900">{masterStr}</span>
                    <span>{renderSuffixChars()}</span>
                    {sizeText && <span className="text-blue-600" title={`Μέγεθος ${state.selectedSize}`}>{sizeText}</span>}
                </span>
            </div>
        );
    };

    return (
        <section className={`min-w-0 p-5 ${isItemsExpanded ? 'hidden' : ''} ${className}`} aria-label="Προσθήκη ειδών">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h3 className="text-sm font-semibold text-slate-900">Προσθήκη ειδών</h3>
                <FulfillmentModeToggle
                    value={state.defaultFulfillmentMode}
                    onChange={setters.setDefaultFulfillmentMode}
                    label="Νέα είδη"
                    compact
                />
            </div>

            <div className="space-y-4">
                {/* SKU, quantity, scanner */}
                <div className="grid grid-cols-[minmax(0,1fr)_5.5rem_auto] items-end gap-2">
                    <div className="min-w-0">
                        <span className="mb-1.5 block text-xs font-semibold text-slate-600">Κωδικός / SKU</span>
                        <div className="relative">
                            <SkuVisualizer />
                            <input
                                ref={refs.inputRef}
                                type="text"
                                value={state.scanInput}
                                onChange={actions.handleSmartInput}
                                onKeyDown={handleSkuKeyDown}
                                placeholder="Πληκτρολογήστε..."
                                aria-label="Κωδικός / SKU"
                                aria-autocomplete="list"
                                aria-expanded={matchProducts.length > 0}
                                autoComplete="off"
                                spellCheck={false}
                                className="relative z-10 h-14 w-full rounded-xl border border-slate-300 bg-white px-4 font-mono text-xl font-bold uppercase tracking-wider text-transparent caret-slate-900 outline-hidden transition-colors placeholder:font-sans placeholder:text-base placeholder:font-normal placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                                autoFocus
                            />
                        </div>
                    </div>
                    <Field label="Ποσότητα">
                        <input
                            type="number"
                            min="1"
                            value={state.scanQty}
                            onChange={(e) => setters.setScanQty(parseInt(e.target.value, 10) || 1)}
                            onKeyDown={(e) => e.key === 'Enter' && actions.executeAddItem()}
                            onFocus={(e) => e.target.select()}
                            className="h-14 w-full rounded-xl border border-slate-300 bg-white px-2 text-center text-xl font-bold tabular-nums text-slate-900 outline-hidden transition-colors focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
                        />
                    </Field>
                    <button
                        type="button"
                        onClick={() => setters.setShowScanner(true)}
                        aria-label="Σάρωση barcode"
                        title="Σάρωση barcode"
                        className="grid h-14 w-14 place-items-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
                    >
                        <Camera size={20} aria-hidden />
                    </button>
                </div>

                {/* Συνδεδεμένα Προϊόντα: rest of the set of the line just added */}
                {isIdle && state.missingSetMates.length > 0 && (
                    <LinkedProductsStrip
                        title="Λείπουν από το σετ"
                        items={state.missingSetMates.map((mate) => ({
                            sku: mate.product.sku,
                            suffix: mate.suffix ?? '',
                            imageUrl: mate.product.image_url,
                            gender: mate.product.gender,
                            aside: hasAvailability ? <StockPill available={quantityFor(availability, mate.product.sku)} /> : undefined,
                            onSelect: () => actions.handleSelectMaster(mate.product, mate.suffix),
                            onAdd: () => { actions.addSetMate(mate); },
                            addTitle: mate.suffix === null
                                ? `Επιλογή παραλλαγής για ${mate.product.sku}`
                                : `Προσθήκη ${mate.product.sku}${mate.suffix}`,
                        }))}
                        action={(
                            <span className="flex items-center gap-1">
                                <Button size="sm" icon={Plus} onClick={actions.addAllSetMates}>Προσθήκη όλων</Button>
                                <IconButton size="sm" icon={X} label="Απόκρυψη" onClick={actions.dismissSetHint} />
                            </span>
                        )}
                    />
                )}

                {/* Idle: quick repeat of the latest lines + tips */}
                {isIdle && (
                    recentLines.length > 0 ? (
                        <div>
                            <div className="mb-2 flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-600">Τελευταίες προσθήκες</span>
                                <span className="text-xs text-slate-500">πατήστε για +1</span>
                            </div>
                            <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-2">
                                {recentLines.map((item, i) => {
                                    const { finishCode, stoneCode } = getVariantSuffixDisplayCodes(
                                        item.variant_suffix,
                                        item.product_details?.gender,
                                        item.product_details,
                                    );
                                    const extra = [item.size_info, item.cord_color, item.enamel_color].filter(Boolean).length;
                                    return (
                                        <button
                                            type="button"
                                            key={item.line_id || `${item.sku}-${item.variant_suffix || ''}-${item.size_info || ''}-${i}`}
                                            onClick={() => actions.updateQuantity(item, item.quantity + 1)}
                                            title={`Ακόμη ένα ${item.sku}${item.variant_suffix || ''}${item.size_info ? ` · ${item.size_info}` : ''}`}
                                            className="flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white p-2 text-left transition-colors hover:border-slate-400 hover:bg-slate-50"
                                        >
                                            <div className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
                                                {item.product_details?.image_url
                                                    ? <ProductPhoto sku={item.sku} tabIndex={-1} src={item.product_details.image_url} alt="" className="w-full h-full object-cover" loading="lazy" />
                                                    : <ImageIcon size={14} className="text-slate-300" />}
                                            </div>
                                            <div className="min-w-0 flex-1">
                                                <div className="truncate font-mono text-[13px] font-semibold leading-tight">
                                                    <span className="text-slate-800">{item.sku}</span>
                                                    {finishCode ? <span className={FINISH_COLORS[finishCode] || 'text-slate-400'}>{finishCode}</span> : null}
                                                    {stoneCode ? <span className={STONE_TEXT_COLORS[stoneCode] || 'text-emerald-500'}><StoneCodeText code={stoneCode} /></span> : null}
                                                </div>
                                                <div className="truncate text-xs tabular-nums text-slate-500">
                                                    ×{formatNumber(item.quantity)}{item.size_info ? ` · ${item.size_info}` : ''}{extra > (item.size_info ? 1 : 0) ? ' · επιλογές' : ''}
                                                </div>
                                            </div>
                                            <Plus size={15} className="shrink-0 text-slate-400" aria-hidden />
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ) : (
                        <p className="py-6 text-center text-sm text-slate-500">
                            Πληκτρολογήστε κωδικό για να δείτε παραλλαγές, τιμές και απόθεμα.
                            <span className="mt-1.5 block text-xs"><kbd className={KEY}>Enter</kbd> για άμεση προσθήκη</span>
                        </p>
                    )
                )}

                {rangePreview && (
                    <div className="flex items-center justify-between gap-3 rounded-xl bg-emerald-50 px-4 py-3">
                        <div className="min-w-0">
                            <div className="text-xs font-semibold text-emerald-900">
                                Εύρος προϊόντων
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-sm font-semibold text-emerald-900">
                                <span>{rangePreview.rows[0]?.displaySku}</span>
                                <span className="text-emerald-700">→</span>
                                <span>{rangePreview.rows[rangePreview.rows.length - 1]?.displaySku}</span>
                                <span className="text-emerald-700">· {formatNumber(readyRangeCount)}/{formatNumber(rangePreview.rows.length)} έγκυρα</span>
                                {rangePreview.hasSizableRows && <span className="text-emerald-700">· μεγέθη</span>}
                            </div>
                        </div>
                        {invalidRangeCount > 0 ? (
                            <StatusPill tone="warning" icon={AlertTriangle}>{formatNumber(invalidRangeCount)} μη έγκυρα</StatusPill>
                        ) : (
                            <CheckCircle2 size={18} className="shrink-0 text-emerald-600" />
                        )}
                    </div>
                )}

                {rangePreview && (
                    <Field label="Σημείωση για όλα τα είδη του εύρους">
                        <textarea
                            rows={3}
                            value={state.itemNotes}
                            onChange={(e) => setters.setItemNotes(e.target.value)}
                            placeholder="Σημείωση που θα μπει σε όλα τα είδη του εύρους..."
                            className={`min-h-20 resize-y ${INPUT}`}
                        />
                    </Field>
                )}

                {state.scanInput.trim().split(/\s+/)[0]?.toUpperCase() === SPECIAL_CREATION_SKU && (
                    <div className="space-y-3 rounded-xl bg-violet-50 p-4">
                        <div>
                            <p className="text-sm font-semibold text-violet-900">Ειδική δημιουργία ({SPECIAL_CREATION_SKU})</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-violet-900">
                                Καταχωρήστε την τιμή μονάδας (πριν ΦΠΑ), ποσότητα και την υποχρεωτική περιγραφή της δημιουργίας. Μπορείτε να προσθέσετε πολλές γραμμές SP στην ίδια παραγγελία.
                            </p>
                        </div>
                        <Field label="Τιμή μονάδας (€)">
                            <input
                                type="text"
                                inputMode="decimal"
                                value={state.specialCreationUnitPriceStr}
                                onChange={(e) => setters.setSpecialCreationUnitPriceStr(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && actions.executeAddItem()}
                                placeholder="π.χ. 120 ή 120,50"
                                className={`h-10 font-semibold tabular-nums ${INPUT}`}
                            />
                        </Field>
                        <Field label="Σημείωση SP (υποχρεωτική)">
                            <input
                                type="text"
                                value={state.itemNotes}
                                onChange={(e) => setters.setItemNotes(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && actions.executeAddItem()}
                                required
                                aria-label="Υποχρεωτική σημείωση ειδικής δημιουργίας SP"
                                placeholder="Περιγράψτε τι ακριβώς είναι αυτή η ειδική δημιουργία…"
                                className={`h-10 ${INPUT}`}
                            />
                        </Field>
                    </div>
                )}

                {/* Literal code matches: only SKUs that start with what was typed */}
                {matches && (
                    matchProducts.length > 0 ? (
                        <div className="space-y-2 animate-in fade-in duration-150">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-600">
                                    Κωδικοί «<span className="font-mono text-slate-900">{matches.term}</span>…» · {formatNumber(matches.total)}
                                </span>
                                <span className="hidden items-center gap-1 text-xs text-slate-500 xl:inline-flex">
                                    <ArrowUpDown size={11} /> επιλογή <CornerDownLeft size={11} />
                                </span>
                            </div>
                            <div ref={matchesListRef} role="listbox" aria-label="Κωδικοί που ταιριάζουν" className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                                {matchProducts.map((p, i) => {
                                    const price = catalogPriceRange(p, state.priceMode);
                                    const active = i === highlightIndex;
                                    return (
                                        <div
                                            key={p.sku}
                                            role="option"
                                            aria-selected={active}
                                            data-match-index={i}
                                            onClick={() => actions.handleSelectMaster(p)}
                                            onMouseEnter={() => setHighlightIndex(i)}
                                            className={`flex items-center gap-3 px-2.5 py-2 cursor-pointer transition-colors ${active ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                                        >
                                            {productImage(p, 'w-10 h-10 bg-slate-100 rounded-lg overflow-hidden shrink-0')}
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 min-w-0">
                                                    <span className="truncate font-mono text-sm font-semibold leading-tight">{highlightedSku(p.sku, matches.term)}</span>
                                                    <InOrderPill qty={quantityFor(inOrder, p.sku)} />
                                                </div>
                                                <div className="mt-0.5 truncate text-xs text-slate-500">
                                                    {p.category}
                                                    {p.variants?.length ? <span> · {formatNumber(p.variants.length)} παραλλ.</span> : null}
                                                </div>
                                            </div>
                                            <div className="shrink-0 flex flex-col items-end gap-0.5">
                                                <span className="text-sm font-semibold tabular-nums text-slate-900">{priceRangeLabel(price)}</span>
                                                {hasAvailability && <StockPill available={quantityFor(availability, p.sku)} />}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                            {matches.total > matchProducts.length && (
                                <p className="text-xs text-slate-500">
                                    +{formatNumber(matches.total - matchProducts.length)} ακόμη — συνεχίστε την πληκτρολόγηση για να περιορίσετε.
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="flex items-center gap-3 rounded-xl bg-amber-50 px-4 py-3">
                            <SearchX size={18} className="shrink-0 text-amber-700" />
                            <p className="text-sm font-medium text-amber-900">
                                Κανένας κωδικός δεν ξεκινά με «<span className="font-mono">{matches.term}</span>».
                            </p>
                        </div>
                    )
                )}

                {/* Active master card */}
                {master && (
                    <div className="space-y-4 border-t border-slate-100 pt-4 animate-in fade-in duration-200">
                        <div className="flex justify-between items-start gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                                {productImage(master, 'w-16 h-16 bg-slate-100 rounded-xl overflow-hidden shrink-0', 24)}
                                <div className="min-w-0">
                                    <h3 className="truncate font-mono text-xl font-bold leading-tight text-slate-900">{master.sku}</h3>
                                    <p className="truncate text-sm text-slate-500" title={masterCollection ?? undefined}>
                                        {master.category}{masterCollection ? ` · ${masterCollection}` : ''}
                                    </p>
                                </div>
                            </div>
                            <IconButton icon={X} label="Καθαρισμός επιλογής (Esc)" onClick={clearEntry} />
                        </div>

                        {state.activeMasterSetMates.length > 0 && (
                            <LinkedProductsStrip
                                compact
                                items={state.activeMasterSetMates.map((mate) => ({
                                    sku: mate.sku,
                                    suffix: '',
                                    imageUrl: mate.image_url,
                                    gender: mate.gender,
                                    done: quantityFor(inOrder, mate.sku) > 0,
                                    aside: (
                                        <>
                                            {quantityFor(inOrder, mate.sku) > 0 && <InOrderPill qty={quantityFor(inOrder, mate.sku)} />}
                                            {hasAvailability && <StockPill available={quantityFor(availability, mate.sku)} />}
                                        </>
                                    ),
                                    onSelect: () => actions.handleSelectMaster(mate),
                                }))}
                            />
                        )}

                        {/* Facts: price, stock, already on this order */}
                        <dl className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl bg-slate-50 py-2.5">
                            <div className="min-w-0 px-3">
                                <dt className="text-xs text-slate-500">Τιμή {state.priceMode === 'retail' ? 'λιανικής' : 'χονδρικής'}</dt>
                                <dd className="truncate text-base font-semibold tabular-nums text-slate-900" title={priceRangeLabel(masterPrice)}>
                                    {masterPrice ? (variantPricesDiffer ? `από ${euro(masterPrice.min)}` : euro(masterPrice.min)) : '—'}
                                </dd>
                            </div>
                            <div className="min-w-0 px-3">
                                <dt className="text-xs text-slate-500">Διαθέσιμα</dt>
                                <dd className={`text-base font-semibold tabular-nums ${masterAvailable > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                                    {hasAvailability ? formatNumber(masterAvailable) : '—'}
                                </dd>
                            </div>
                            <div className="min-w-0 px-3">
                                <dt className="truncate text-xs text-slate-500">Στην παραγγελία</dt>
                                <dd className={`text-base font-semibold tabular-nums ${masterInOrder > 0 ? 'text-sky-700' : 'text-slate-500'}`}>{formatNumber(masterInOrder)}</dd>
                            </div>
                        </dl>

                        {/* Size picker */}
                        {state.sizeMode && (
                            <div>
                                <span className={GROUP_LABEL}>
                                    Επιλογή {state.sizeMode.type} <span className="font-normal text-slate-500">(προαιρετικό)</span>
                                </span>
                                <div className="flex flex-wrap gap-1.5">
                                    {state.sizeMode.sizes.map((s) => (
                                        <button
                                            key={s}
                                            onClick={() => setters.setSelectedSize(s === state.selectedSize ? '' : s)}
                                            type="button"
                                            aria-pressed={state.selectedSize === s}
                                            className={`${optionChipClass(state.selectedSize === s)} min-w-11 tabular-nums`}
                                        >
                                            {s}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}

                        {isXrCordEnamelSku(master) && (
                            <div className="grid grid-cols-1 gap-3">
                                <div>
                                    <span className={GROUP_LABEL}>Χρώμα κορδονιού</span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {PRODUCT_OPTION_COLORS.map((color) => (
                                            <button
                                                type="button"
                                                key={`cord-${color}`}
                                                onClick={() =>
                                                    setters.setSelectedCordColor(state.selectedCordColor === color ? undefined : color)
                                                }
                                                className={optionChipClass(state.selectedCordColor === color)}
                                            >
                                                {PRODUCT_OPTION_COLOR_LABELS[color]}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                                <div>
                                    <span className={GROUP_LABEL}>Χρώμα σμάλτου</span>
                                    <div className="flex flex-wrap gap-1.5">
                                        {PRODUCT_OPTION_COLORS.map((color) => (
                                            <button
                                                type="button"
                                                key={`enamel-${color}`}
                                                onClick={() =>
                                                    setters.setSelectedEnamelColor(state.selectedEnamelColor === color ? undefined : color)
                                                }
                                                className={optionChipClass(state.selectedEnamelColor === color)}
                                            >
                                                {PRODUCT_OPTION_COLOR_LABELS[color]}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        )}

                        {/* Variant grid: each button shows its own price, stock and what is already ordered */}
                        {state.filteredVariants.length > 0 && (
                            <div>
                                <span className={GROUP_LABEL}>
                                    Παραλλαγές <span className="font-normal text-slate-500">· πατήστε για προσθήκη</span>
                                </span>
                                <div className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-2">
                                    {state.filteredVariants.map((v) => {
                                        const { finishCode, stoneCode } = getVariantSuffixDisplayCodes(
                                            v.suffix,
                                            master.gender,
                                            master,
                                        );
                                        const label = finishCode || stoneCode ? null : v.suffix?.trim() || '—';
                                        const variantInOrder = quantityFor(inOrder, master.sku, v.suffix);
                                        const variantAvailable = quantityFor(availability, master.sku, v.suffix);
                                        return (
                                            <button
                                                type="button"
                                                key={v.suffix}
                                                onClick={() => actions.handleAddItem(v.variant)}
                                                title={v.desc || undefined}
                                                className={`relative flex min-w-0 flex-col items-center gap-1 rounded-xl border px-2 pb-2 pt-2.5 transition-colors hover:border-laurel-600 hover:bg-slate-50 ${
                                                    variantInOrder > 0 ? 'border-sky-300 bg-white' : 'border-slate-200 bg-white'
                                                }`}
                                            >
                                                {variantInOrder > 0 && (
                                                    <span className="absolute -top-1.5 -right-1.5"><InOrderPill qty={variantInOrder} /></span>
                                                )}
                                                <span className="text-base font-bold flex items-center justify-center gap-0.5 flex-wrap leading-none">
                                                    {finishCode ? (
                                                        <span className={FINISH_COLORS[finishCode] || 'text-slate-400'}>{finishCode}</span>
                                                    ) : null}
                                                    {stoneCode ? (
                                                        <span className={STONE_TEXT_COLORS[stoneCode] || 'text-emerald-500'}><StoneCodeText code={stoneCode} /></span>
                                                    ) : null}
                                                    {label ? <span className="text-slate-500 tabular-nums">{label}</span> : null}
                                                </span>
                                                <span className="w-full truncate text-center text-[11px] text-slate-500">
                                                    {v.desc || 'Variant'}
                                                </span>
                                                {(variantPricesDiffer || hasAvailability) && (
                                                    <span className="flex items-center justify-center gap-1 flex-wrap">
                                                        {variantPricesDiffer && (
                                                            <span className="text-xs font-semibold tabular-nums text-slate-900">
                                                                {euro(getOrderCatalogPrice(master, v.suffix, state.priceMode))}
                                                            </span>
                                                        )}
                                                        {hasAvailability && (
                                                            <span
                                                                title="Διαθέσιμα στην Κεντρική αποθήκη"
                                                                className={`inline-flex items-center gap-1 text-[11px] font-medium tabular-nums ${variantAvailable > 0 ? 'text-emerald-700' : 'text-slate-500'}`}
                                                            >
                                                                <span className={`w-1.5 h-1.5 rounded-full ${variantAvailable > 0 ? 'bg-emerald-600' : 'bg-slate-300'}`} />
                                                                {formatNumber(variantAvailable)}
                                                            </span>
                                                        )}
                                                    </span>
                                                )}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Item notes */}
                        <Field label="Παρατήρηση είδους">
                            <input
                                type="text"
                                value={state.itemNotes}
                                onChange={(e) => setters.setItemNotes(e.target.value)}
                                onKeyDown={(e) => e.key === 'Enter' && actions.executeAddItem()}
                                placeholder="π.χ. Αλλαγή κουμπώματος, Μακρύτερη αλυσίδα..."
                                className={`h-10 ${INPUT}`}
                            />
                        </Field>

                        {/* Add base button (no variants) */}
                        {(!state.activeMaster.variants || state.activeMaster.variants.length === 0) && (
                            <Button icon={Plus} onClick={() => actions.handleAddItem(null)} className="h-12! w-full border-laurel-600! text-slate-900!">Προσθήκη βασικού</Button>
                        )}
                    </div>
                )}
            </div>

            {pendingRange && (
                <OrderWindow
                    title="Έλεγχος εύρους"
                    description={`${formatNumber(pendingReadyCount)}/${formatNumber(pendingRange.rows.length)} έγκυρα · ποσότητα ${formatNumber(state.scanQty)}`}
                    icon={ListChecks}
                    onClose={() => setters.setPendingOrderRangeReview(null)}
                    closeOnBackdrop
                    layer="z-50"
                    width="max-w-3xl"
                    bodyClassName="divide-y divide-slate-100"
                    footer={(
                        <>
                            <Button variant="quiet" onClick={() => setters.setPendingOrderRangeReview(null)}>Ακύρωση</Button>
                            <Button variant="primary" onClick={() => actions.confirmOrderRangeAdd(rangeSizesBySku)} disabled={pendingReadyCount === 0}>
                                Προσθήκη έγκυρων ({formatNumber(pendingReadyCount)})
                            </Button>
                        </>
                    )}
                >
                    {pendingRange.rows.map((row) => {
                        const isReady = row.status === 'ready' && row.product;
                        return (
                            <div
                                key={row.sku}
                                className={`grid grid-cols-[2.75rem_minmax(0,1fr)_minmax(6.5rem,11rem)] items-center gap-3 px-5 py-2.5 ${isReady ? '' : 'bg-amber-50'}`}
                            >
                                {productImage(row.product, 'w-11 h-11 rounded-lg bg-slate-100 overflow-hidden')}
                                <div className="min-w-0">
                                    <div className="truncate font-mono text-sm font-semibold text-slate-900">{row.displaySku}</div>
                                    {row.product?.category && <div className="truncate text-xs text-slate-500">{row.product.category}</div>}
                                    {row.status !== 'ready' && (
                                        <div className="mt-0.5 flex items-center gap-1 text-xs font-semibold text-amber-800">
                                            <AlertTriangle size={12} aria-hidden /> {rangeStatusLabel(row.status)}
                                        </div>
                                    )}
                                </div>
                                {isReady && row.sizing ? (
                                    <select
                                        value={rangeSizesBySku[row.sku] || ''}
                                        onChange={(e) =>
                                            setRangeSizesBySku((prev) => ({ ...prev, [row.sku]: e.target.value }))
                                        }
                                        aria-label={`${row.sizing.type} ${row.displaySku}`}
                                        className={`h-10 ${INPUT}`}
                                    >
                                        <option value="">Χωρίς {row.sizing.type}</option>
                                        {row.sizing.sizes.map((size) => (
                                            <option key={size} value={size}>{size}</option>
                                        ))}
                                    </select>
                                ) : (
                                    <div className="text-right text-xs text-slate-500">{isReady ? 'Χωρίς μέγεθος' : 'Παράλειψη'}</div>
                                )}
                            </div>
                        );
                    })}
                </OrderWindow>
            )}
            {imagePreview && <ProductImageZoom key={imagePreview.imageUrl} imageUrl={imagePreview.imageUrl} sku={imagePreview.sku} onClose={() => setImagePreview(null)} />}
        </section>
    );
};
