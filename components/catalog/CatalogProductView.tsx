import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronLeft, ChevronRight, ImageIcon, X, ZoomIn } from 'lucide-react';
import type { Gender } from '../../types';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { formatCurrency } from '../../utils/pricingEngine';
import { formatNumber } from '../../utils/numberFormat';
import CatalogSetLinks from '../products/CatalogSetLinks';
import ImageZoomLightbox from '../products/ImageZoomLightbox';
import SkuColorizedText from '../SkuColorizedText';
import { OVERLAY } from '../ui/kit';
import { PHOTO_TRANSITION } from '../ui/viewTransition';
import { stockOf, type CatalogCardProduct, type CatalogCardVariant } from './CatalogProductCard';
import { VariantDot, describeVariant, variantLabel } from './VariantDot';

const GENDER_LABEL: Record<string, string> = { Women: 'Γυναικείο', Men: 'Ανδρικό', Unisex: 'Unisex' };
const ROUND = 'grid h-11 w-11 place-items-center rounded-full bg-white/95 text-slate-700 shadow-sm outline-hidden transition-[background-color,color,scale] hover:text-slate-900 active:scale-95 focus-visible:ring-2 focus-visible:ring-laurel-600';

interface Props<T extends CatalogCardProduct, V extends CatalogCardVariant> {
    product: T & { variants?: V[] };
    products: T[];
    variantIndex?: number;
    priceMultiplier?: number;
    priceLabel: string;
    onSelectProduct: (product: T, variantIndex: number) => void;
    onClose: () => void;
    onStep?: (delta: 1 | -1) => void;
    position?: { at: number; of: number };
    /** Extra facts beside the stock, e.g. pieces in the showroom. */
    facts?: React.ReactNode;
    /** What this role does with the chosen variant; stays within reach at the bottom. */
    actions?: (variant: V | null) => React.ReactNode;
}

const Choice = ({ active, muted, onClick, label, children }: { active: boolean; muted?: boolean; onClick: () => void; label: string; children: React.ReactNode }) => (
    <button
        type="button"
        aria-pressed={active}
        title={label}
        onClick={onClick}
        className={`inline-flex min-h-11 items-center gap-2 rounded-full border pl-2 pr-3.5 text-sm font-medium outline-hidden transition-[border-color,background-color,color,scale] duration-200 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-laurel-600 lg:min-h-9 ${active ? 'border-laurel-600 bg-laurel-50 text-slate-900' : `border-slate-200 bg-white hover:border-slate-400 ${muted ? 'text-slate-400' : 'text-slate-700'}`}`}
    >
        {children}
    </button>
);

/**
 * One piece, for the seller and the store: a large photo, then metal and stone chosen separately, with the
 * price and stock of exactly that combination. Arrow keys walk through the list it was opened from.
 */
export default function CatalogProductView<T extends CatalogCardProduct, V extends CatalogCardVariant>({ product, products, variantIndex = 0, priceMultiplier = 1, priceLabel, onSelectProduct, onClose, onStep, position, facts, actions }: Props<T, V>) {
    const variants: V[] = product.variants ?? [];
    const [index, setIndex] = useState(variantIndex);
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    const [zoomed, setZoomed] = useState(false);
    const [showAll, setShowAll] = useState(false);
    const swipe = useRef<{ x: number; y: number } | null>(null);
    const closeRef = useRef<HTMLButtonElement>(null);
    useEffect(() => { setIndex(variantIndex); setZoomed(false); }, [product.sku, variantIndex]);
    useEffect(() => { closeRef.current?.focus({ preventScroll: true }); }, []);
    useEscapeToClose(onClose, zoomed);

    useEffect(() => {
        if (!onStep || zoomed) return undefined;
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'ArrowRight') onStep(1);
            else if (event.key === 'ArrowLeft') onStep(-1);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onStep, zoomed]);

    const parts = useMemo(() => variants.map((variant) => describeVariant(variant.suffix, product.gender, product)), [variants, product]);
    const at = Math.min(index, Math.max(0, variants.length - 1));
    const current = variants[at] ?? null;
    const chosen = parts[at];
    const metals = [...new Map(parts.map((part) => [part.metal, part])).values()];
    const stones = [...new Map(parts.map((part) => [part.stone, part])).values()];
    const find = (metal: string, stone: string) => parts.findIndex((part) => part.metal === metal && part.stone === stone);
    const chooseMetal = (metal: string) => { const same = find(metal, chosen.stone); setIndex(same >= 0 ? same : parts.findIndex((part) => part.metal === metal)); };
    const chooseStone = (stone: string) => { const same = find(chosen.metal, stone); setIndex(same >= 0 ? same : parts.findIndex((part) => part.stone === stone)); };

    const priceOf = (variant: V | null) => ((variant ? variant.selling_price || product.selling_price : product.selling_price) || 0) * priceMultiplier;
    const price = priceOf(current);
    const stock = stockOf(current ?? product);
    const elsewhere = variants.length ? stockOf(product) + variants.reduce((total, variant) => total + (variant === current ? 0 : stockOf(variant)), 0) : 0;
    const few = variants.length <= 6;
    const imageUrl = product.image_url && failedUrl !== product.image_url ? product.image_url : null;

    return (
        <div className="fixed inset-0 z-100 flex items-stretch justify-center lg:items-center lg:p-8" role="dialog" aria-modal="true" aria-label={product.sku}>
            <button type="button" aria-label="Κλείσιμο" tabIndex={-1} onClick={onClose} className={`absolute inset-0 hidden lg:block ${OVERLAY}`} />
            {onStep ? (
                <>
                    <button type="button" onClick={() => onStep(-1)} aria-label="Προηγούμενο προϊόν" className={`${ROUND} absolute left-[calc(50%-36rem)] top-1/2 z-10 hidden -translate-y-1/2 xl:grid`}><ChevronLeft size={22} aria-hidden /></button>
                    <button type="button" onClick={() => onStep(1)} aria-label="Επόμενο προϊόν" className={`${ROUND} absolute right-[calc(50%-36rem)] top-1/2 z-10 hidden -translate-y-1/2 xl:grid`}><ChevronRight size={22} aria-hidden /></button>
                </>
            ) : null}

            <div className="relative flex h-full w-full flex-col overflow-hidden bg-white lg:grid lg:h-[min(42rem,calc(100dvh-4rem))] lg:max-w-5xl lg:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)] lg:rounded-3xl lg:shadow-2xl">
                {/* Phones: the photo scrolls away under the choices, the actions stay. */}
                <div className="contents max-lg:block max-lg:min-h-0 max-lg:flex-1 max-lg:overflow-y-auto max-lg:overscroll-contain">
                    <div
                        className="relative aspect-square max-h-[56dvh] w-full overflow-hidden bg-slate-50 lg:aspect-auto lg:h-full lg:max-h-none"
                        onTouchStart={(event) => { swipe.current = { x: event.touches[0].clientX, y: event.touches[0].clientY }; }}
                        onTouchEnd={(event) => {
                            const start = swipe.current;
                            swipe.current = null;
                            if (!start || !onStep) return;
                            const dx = event.changedTouches[0].clientX - start.x;
                            const dy = event.changedTouches[0].clientY - start.y;
                            if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) onStep(dx < 0 ? 1 : -1);
                        }}
                    >
                        <button type="button" disabled={!imageUrl} onClick={() => setZoomed(true)} aria-label={`Μεγέθυνση φωτογραφίας ${product.sku}`} className="block h-full w-full cursor-zoom-in overflow-hidden bg-white outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-600 disabled:cursor-default" style={{ viewTransitionName: PHOTO_TRANSITION }}>
                            {imageUrl
                                ? <img key={imageUrl} src={imageUrl} alt={product.sku} decoding="async" draggable={false} onError={() => setFailedUrl(imageUrl)} className="ilios-photo-in h-full w-full object-contain" />
                                : <span className="grid h-full place-items-center text-slate-300"><ImageIcon size={56} strokeWidth={1.25} aria-hidden /></span>}
                        </button>
                        {imageUrl ? <span className="pointer-events-none absolute bottom-4 right-4 grid h-10 w-10 place-items-center rounded-full bg-white/95 text-slate-700 shadow-sm"><ZoomIn size={18} aria-hidden /></span> : null}
                        {position ? <span className="pointer-events-none absolute bottom-5 left-4 rounded-full bg-white/95 px-3 py-1 text-xs font-medium tabular-nums text-slate-600 shadow-sm">{formatNumber(position.at)} από {formatNumber(position.of)}</span> : null}
                    </div>

                    <div className="flex min-h-0 min-w-0 flex-col lg:h-full">
                        <div key={product.sku} className="ilios-panel-in min-h-0 flex-1 space-y-6 px-5 pb-6 pt-5 lg:overflow-y-auto lg:px-8 lg:pt-8 custom-scrollbar">
                            <header className="lg:pr-12">
                                <h2><SkuColorizedText sku={product.sku} suffix={current?.suffix || ''} gender={product.gender} className="block break-all font-display text-3xl leading-none" masterClassName="text-slate-900" /></h2>
                                <p className="mt-2 text-sm text-slate-500">{[product.category, GENDER_LABEL[product.gender as Gender]].filter(Boolean).join(' · ')}</p>
                            </header>

                            <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
                                <div>
                                    <p className="text-xs text-slate-500">{priceLabel}</p>
                                    <p key={price} className="ilios-value-in text-4xl font-semibold leading-tight tracking-tight tabular-nums text-slate-900">{price > 0 ? formatCurrency(price) : '—'}</p>
                                </div>
                                <div className="text-right text-sm" aria-live="polite">
                                    <p className={`flex items-center justify-end gap-2 font-semibold tabular-nums ${stock > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>
                                        <span className={`h-2 w-2 rounded-full ${stock > 0 ? 'bg-emerald-600' : 'bg-slate-300'}`} aria-hidden />
                                        {stock > 0 ? `${formatNumber(stock)} ${stock === 1 ? 'διαθέσιμο' : 'διαθέσιμα'}` : 'Χωρίς απόθεμα'}
                                    </p>
                                    {elsewhere > 0 ? <p className="mt-0.5 text-xs tabular-nums text-slate-500">{formatNumber(elsewhere)} σε άλλες παραλλαγές</p> : null}
                                    {facts}
                                </div>
                            </div>

                            {metals.length > 1 || (metals.length === 1 && variants.length > 0 && stones.length < 2) ? (
                                <section>
                                    <h3 className="mb-2 text-sm font-semibold text-slate-900">Μέταλλο</h3>
                                    <div className="flex flex-wrap gap-2">
                                        {metals.map((part) => <Choice key={part.metal} active={part.metal === chosen.metal} label={part.metalName} onClick={() => chooseMetal(part.metal)}><VariantDot metal={part.metal} size={20} />{part.metalName}</Choice>)}
                                    </div>
                                </section>
                            ) : null}
                            {stones.length > 1 ? (
                                <section>
                                    <h3 className="mb-2 text-sm font-semibold text-slate-900">Πέτρα</h3>
                                    <div className="flex flex-wrap gap-2">
                                        {stones.map((part) => {
                                            const name = part.stoneName || 'Χωρίς πέτρα';
                                            return <Choice key={part.stone} active={part.stone === chosen.stone} muted={find(chosen.metal, part.stone) < 0} label={name} onClick={() => chooseStone(part.stone)}><VariantDot stone={part.stone || undefined} size={18} />{name}</Choice>;
                                        })}
                                    </div>
                                </section>
                            ) : null}

                            <CatalogSetLinks<CatalogCardProduct>
                                product={product}
                                products={products}
                                suffix={current?.suffix}
                                onSelect={(mate, suffix) => onSelectProduct(mate as T, Math.max(0, (mate.variants ?? []).findIndex((variant) => variant.suffix === suffix)))}
                            />

                            {variants.length > 1 ? (
                                <section className="border-t border-slate-200">
                                    {few ? <h3 className="pb-2 pt-4 text-sm font-semibold text-slate-900">Τιμές και απόθεμα</h3> : (
                                        <button type="button" aria-expanded={showAll} onClick={() => setShowAll((open) => !open)} className="flex min-h-12 w-full items-center justify-between text-left text-sm font-semibold text-slate-900">
                                            Τιμές και απόθεμα όλων ({formatNumber(variants.length)})
                                            <ChevronDown size={18} className={`text-slate-500 transition-transform duration-200 ${showAll ? 'rotate-180' : ''}`} aria-hidden />
                                        </button>
                                    )}
                                    {showAll || few ? (
                                        <ul className="ilios-panel-in -mx-2">
                                            {variants.map((variant, i) => (
                                                <li key={variant.suffix || i}>
                                                    <button type="button" onClick={() => setIndex(i)} aria-pressed={i === at} className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm transition-colors lg:min-h-9 ${i === at ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}>
                                                        <VariantDot metal={parts[i].metal} stone={parts[i].stone} size={18} />
                                                        <span className="min-w-0 flex-1 truncate text-slate-700">{variantLabel(variant.suffix, product.gender, product)}</span>
                                                        <span className={`shrink-0 tabular-nums ${stockOf(variant) > 0 ? 'font-semibold text-emerald-700' : 'text-slate-400'}`}>{stockOf(variant) > 0 ? `${formatNumber(stockOf(variant))} τεμ.` : '—'}</span>
                                                        <span className="w-20 shrink-0 text-right font-semibold tabular-nums text-slate-900">{priceOf(variant) > 0 ? formatCurrency(priceOf(variant)) : '—'}</span>
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : null}
                                </section>
                            ) : null}
                        </div>
                        {actions ? <div className="hidden shrink-0 gap-2 border-t border-slate-200 px-8 py-4 lg:flex">{actions(current)}</div> : null}
                    </div>
                </div>
                {actions ? <div className="flex shrink-0 gap-2 border-t border-slate-200 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] lg:hidden">{actions(current)}</div> : null}

                <button ref={closeRef} type="button" onClick={onClose} aria-label="Κλείσιμο προϊόντος" className={`${ROUND} absolute left-3 top-[max(0.75rem,env(safe-area-inset-top))] lg:left-auto lg:right-4 lg:top-4 lg:bg-slate-100 lg:shadow-none`}>
                    <ArrowLeft size={20} className="lg:hidden" aria-hidden /><X size={20} className="hidden lg:block" aria-hidden />
                </button>
            </div>
            {zoomed && imageUrl ? <ImageZoomLightbox imageUrl={imageUrl} sku={product.sku} onClose={() => setZoomed(false)} /> : null}
        </div>
    );
}
