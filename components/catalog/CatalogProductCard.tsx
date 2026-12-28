import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImageIcon, Link2, ShoppingBag, ZoomIn } from 'lucide-react';
import { Gender, ProductLinkMembership } from '../../types';
import { FINISH_CODES } from '../../constants';
import { formatCurrency, getVariantComponents } from '../../utils/pricingEngine';
import { formatNumber } from '../../utils/numberFormat';
import SkuColorizedText from '../SkuColorizedText';
import { SELLER_FINISH_COLORS, SELLER_STONE_TEXT_COLORS } from '../seller/skuColors';
import { VariantDot, describeVariant, variantLabel } from './VariantDot';

const SWIPE_THRESHOLD = 32;
const TAP_SLOP = 8;
const NEW_FOR_MS = 45 * 86_400_000;

/** The fields a catalogue card reads; both the seller read model and full ERP products satisfy it. */
export interface CatalogCardVariant {
    suffix: string;
    selling_price?: number | null;
    stock_qty?: number;
    available_qty?: number;
}

export interface CatalogCardProduct {
    sku: string;
    category: string;
    gender: Gender;
    image_url?: string | null;
    created_at?: string;
    selling_price?: number | null;
    stock_qty?: number;
    available_qty?: number;
    variants?: readonly CatalogCardVariant[];
    link_groups?: ProductLinkMembership[];
}

export const SuffixBadge = React.memo(({ suffix, gender }: { suffix: string; gender: Gender }) => {
    const { finish, stone } = getVariantComponents(suffix, gender);
    const badgeColor = SELLER_FINISH_COLORS[finish.code] || 'bg-slate-100 text-slate-600 border-slate-200';
    const stoneColor = SELLER_STONE_TEXT_COLORS[stone.code] || 'text-slate-700';
    const finishLabel = FINISH_CODES[finish.code] ?? (finish.code || 'Λουστρέ');
    return (
        <span className={`inline-flex max-w-full items-center gap-1 truncate rounded-md border px-1.5 py-px text-[11px] font-semibold leading-[14px] ${badgeColor}`}>
            <span className="truncate">{finishLabel}</span>
            {stone.code ? (
                <>
                    <span className="opacity-30">|</span>
                    <span className={`truncate ${stoneColor}`}>{stone.name || stone.code}</span>
                </>
            ) : null}
        </span>
    );
});
SuffixBadge.displayName = 'SuffixBadge';

export const stockOf = (item: { available_qty?: number; stock_qty?: number }) => item.available_qty ?? item.stock_qty ?? 0;

export type CatalogCardDensity = 'compact' | 'regular';

export interface CatalogCardProps<T extends CatalogCardProduct> {
    product: T;
    density: CatalogCardDensity;
    priority?: boolean;
    /** Store shows retail (wholesale × 3); sellers see wholesale. */
    priceMultiplier?: number;
    /** The variant that answers the current search. */
    initialVariant?: number;
    /** Position in a fresh result set: the cards arrive one after the other. */
    enterIndex?: number;
    onOpen: (product: T, variantIndex: number) => void;
    onZoomPhoto?: (photo: { imageUrl: string; sku: string }) => void;
    onAddToOrder?: (product: T, variantSuffix?: string) => void;
    linkedSkus?: readonly string[];
}

/**
 * A piece on the tray: the photo is the card, the code and price stand under it, and every variant is a
 * dot with its own metal and stone. Dots change the variant in place; on touch a swipe does the same.
 */
function CatalogProductCardInner<T extends CatalogCardProduct>({ product, density, priority = false, priceMultiplier = 1, initialVariant = 0, enterIndex, onOpen, onZoomPhoto, onAddToOrder, linkedSkus }: CatalogCardProps<T>) {
    const variants = product.variants ?? [];
    const variantCount = variants.length;
    const [viewIndex, setViewIndex] = useState(initialVariant);
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
    const mediaRef = useRef<HTMLSpanElement>(null);
    const touch = useRef<{ x: number; y: number; dx: number; horizontal: boolean | null } | null>(null);
    const suppressClick = useRef(false);

    useEffect(() => setViewIndex(initialVariant), [product, initialVariant]);

    const index = variantCount > 0 ? Math.min(viewIndex, variantCount - 1) : 0;
    const current = variantCount > 0 ? variants[index] : null;
    const price = ((current ? current.selling_price || product.selling_price : product.selling_price) || 0) * priceMultiplier;
    const stock = stockOf(current ?? product);
    const compact = density === 'compact';
    const imageUrl = product.image_url && failedUrl !== product.image_url ? product.image_url : null;
    const isNew = useMemo(() => !!product.created_at && Date.now() - new Date(product.created_at).getTime() < NEW_FOR_MS, [product.created_at]);

    // The chosen dot always stays among the visible ones.
    const room = compact ? 5 : 7;
    const firstDot = variantCount <= room ? 0 : Math.min(Math.max(0, index - room + 2), variantCount - room);
    const dots = variants.slice(firstDot, firstDot + room);

    const step = (delta: number) => {
        if (variantCount > 1) setViewIndex((index + delta + variantCount) % variantCount);
    };

    // Written straight to the DOM, so a swipe never re-renders React.
    const setDrag = (dx: number) => {
        const el = mediaRef.current;
        if (!el) return;
        el.style.transition = dx === 0 ? 'transform 220ms cubic-bezier(.22,1,.36,1)' : 'none';
        el.style.transform = dx === 0 ? '' : `translate3d(${dx * 0.3}px,0,0)`;
    };
    const onTouchStart = (e: React.TouchEvent) => {
        suppressClick.current = false;
        touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, dx: 0, horizontal: null };
    };
    const onTouchMove = (e: React.TouchEvent) => {
        const s = touch.current;
        if (!s || variantCount < 2) return;
        const dx = e.touches[0].clientX - s.x;
        const dy = e.touches[0].clientY - s.y;
        if (s.horizontal === null && (Math.abs(dx) > TAP_SLOP || Math.abs(dy) > TAP_SLOP)) s.horizontal = Math.abs(dx) > Math.abs(dy);
        if (s.horizontal) {
            s.dx = Math.max(-90, Math.min(90, dx));
            setDrag(s.dx);
        }
    };
    const onTouchEnd = () => {
        const s = touch.current;
        touch.current = null;
        if (!s?.horizontal) return;
        setDrag(0);
        suppressClick.current = true;
        if (s.dx <= -SWIPE_THRESHOLD) step(1);
        else if (s.dx >= SWIPE_THRESHOLD) step(-1);
    };

    const open = () => {
        // A swipe ends with a click on some browsers; only a clean tap opens.
        if (suppressClick.current) {
            suppressClick.current = false;
            return;
        }
        onOpen(product, index);
    };

    return (
        <article
            className={`group/card relative flex min-w-0 select-none flex-col ${enterIndex === undefined ? '' : 'ilios-card-enter'}`}
            style={enterIndex === undefined ? undefined : { animationDelay: `${Math.min(enterIndex, 14) * 28}ms` }}
        >
            <div className="relative">
                <button
                    type="button"
                    aria-label={`Λεπτομέρειες ${product.sku}`}
                    onClick={open}
                    onTouchStart={onTouchStart}
                    onTouchMove={onTouchMove}
                    onTouchEnd={onTouchEnd}
                    onTouchCancel={onTouchEnd}
                    style={{ touchAction: 'pan-y' }}
                    className="block aspect-square w-full overflow-hidden rounded-2xl bg-white outline-hidden transition-[transform,box-shadow] duration-300 ease-out active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-laurel-600 focus-visible:ring-offset-2 lg:group-hover/card:shadow-[0_14px_34px_-14px_rgb(36_49_26/0.38)]"
                >
                    <span ref={mediaRef} data-catalog-photo={product.sku} className="block h-full w-full overflow-hidden rounded-2xl">
                        {imageUrl ? (
                            <img
                                src={imageUrl}
                                alt={product.sku}
                                draggable={false}
                                loading={priority ? 'eager' : 'lazy'}
                                fetchPriority={priority ? 'high' : 'low'}
                                decoding="async"
                                ref={(img) => { if (img?.complete && img.naturalWidth > 0 && loadedUrl !== imageUrl) setLoadedUrl(imageUrl); }}
                                onLoad={() => setLoadedUrl(imageUrl)}
                                onError={() => setFailedUrl(imageUrl)}
                                className={`h-full w-full object-cover transition-[opacity,scale] duration-500 ease-out lg:group-hover/card:scale-[1.07] ${loadedUrl === imageUrl ? 'opacity-100' : 'opacity-0'}`}
                            />
                        ) : (
                            <span className="grid h-full w-full place-items-center text-slate-300"><ImageIcon size={compact ? 22 : 30} strokeWidth={1.5} /></span>
                        )}
                    </span>
                </button>

                <span className="pointer-events-none absolute left-2 top-2 flex flex-wrap gap-1">
                    {isNew ? <span className="rounded-full bg-laurel-600 px-2 py-0.5 text-[11px] font-semibold text-white">Νέο</span> : null}
                </span>
                {stock > 0 ? (
                    <span className="pointer-events-none absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-emerald-800 shadow-xs">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-600" aria-hidden />
                        {formatNumber(stock)}{compact ? '' : stock === 1 ? ' διαθέσιμο' : ' διαθέσιμα'}
                    </span>
                ) : null}
                {imageUrl && onZoomPhoto ? (
                    <button
                        type="button"
                        aria-label={`Μεγέθυνση φωτογραφίας ${product.sku}`}
                        onClick={() => onZoomPhoto({ imageUrl, sku: product.sku })}
                        className="absolute bottom-1 right-1 grid h-10 w-10 place-items-center rounded-full text-slate-600 outline-hidden transition-[opacity,background-color,color] hover:text-slate-900 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-laurel-600 [@media(hover:hover)]:bg-white/95 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover/card:opacity-100"
                    >
                        <ZoomIn size={17} aria-hidden />
                    </button>
                ) : null}
            </div>

            <div className="flex min-w-0 flex-1 flex-col px-0.5 pt-2.5">
                <button type="button" tabIndex={-1} aria-hidden onClick={() => onOpen(product, index)} className="min-w-0 text-left">
                    <span className={`flex min-w-0 ${compact ? 'flex-col' : 'items-baseline justify-between gap-2'}`}>
                        <SkuColorizedText sku={product.sku} suffix={current?.suffix || ''} gender={product.gender} className={`block min-w-0 truncate leading-tight ${compact ? 'text-[13px]' : 'text-[15px]'}`} masterClassName="text-slate-900" />
                        <span key={price} className={`ilios-value-in shrink-0 font-semibold tabular-nums text-slate-900 ${compact ? 'text-[13px]' : 'text-[15px]'}`}>{price > 0 ? formatCurrency(price) : '—'}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500">{current ? variantLabel(current.suffix, product.gender, product) : product.category}</span>
                </button>

                {variantCount > 1 ? (
                    <div role="group" aria-label="Παραλλαγές" className="-ml-1.5 mt-0.5 flex items-center">
                        {dots.map((variant, i) => {
                            const at = firstDot + i;
                            const { metal, stone } = describeVariant(variant.suffix, product.gender);
                            return (
                                <button
                                    key={variant.suffix || at}
                                    type="button"
                                    aria-pressed={at === index}
                                    aria-label={variantLabel(variant.suffix, product.gender, product)}
                                    title={variantLabel(variant.suffix, product.gender, product)}
                                    onClick={() => setViewIndex(at)}
                                    className="grid h-8 w-6.5 shrink-0 place-items-center outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-600"
                                >
                                    <span className={`grid place-items-center rounded-full p-[2px] transition-[box-shadow,scale] duration-200 ${at === index ? 'scale-110 shadow-[0_0_0_1.5px_var(--color-laurel-600)]' : 'hover:scale-115'}`}>
                                        <VariantDot metal={metal} stone={stone} size={14} />
                                    </span>
                                </button>
                            );
                        })}
                        {variantCount > dots.length ? <span className="ml-1 text-[11px] font-medium tabular-nums text-slate-500">+{formatNumber(variantCount - dots.length)}</span> : null}
                    </div>
                ) : null}

                {linkedSkus?.length ? (
                    <button type="button" title={`Σετ με: ${linkedSkus.join(', ')}`} onClick={() => onOpen(product, index)} className="mt-0.5 flex min-w-0 items-center gap-1.5 py-1 text-left text-xs font-medium text-laurel-700 hover:text-laurel-900">
                        <Link2 size={13} className="shrink-0" aria-hidden />
                        <span className="truncate">Σετ με {linkedSkus.join(', ')}</span>
                    </button>
                ) : null}
                {onAddToOrder ? (
                    <button type="button" onClick={() => onAddToOrder(product, current?.suffix)} className="mt-2 flex min-h-10 items-center justify-center gap-1.5 rounded-xl bg-laurel-600 px-2 text-xs font-semibold text-white transition-colors hover:bg-laurel-700">
                        <ShoppingBag size={14} aria-hidden /> Προσθήκη
                    </button>
                ) : null}
            </div>
        </article>
    );
}

const CatalogProductCard = React.memo(CatalogProductCardInner) as typeof CatalogProductCardInner;
export default CatalogProductCard;
