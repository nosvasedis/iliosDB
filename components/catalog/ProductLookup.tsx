import ProductPhoto from '../products/ProductPhoto';
import React, { useState } from 'react';
import { ImageIcon, PackageOpen } from 'lucide-react';
import type { LookupProduct, ProductMatch } from '../../features/catalog/codeLookup';
import { formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import { variantLabel } from './VariantDot';

const FOCUS = 'outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-600';

const priceLabel = <T extends LookupProduct>({ price, from }: ProductMatch<T>, priceMultiplier: number) => (price > 0 ? `${from ? 'από ' : ''}${formatCurrency(price * priceMultiplier)}` : '—');

function Photo({ url, sku, className, corner }: { url?: string | null; sku: string; className: string; corner?: boolean }) {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    return (
        <span className={`grid shrink-0 place-items-center overflow-hidden bg-white text-slate-300 ${className}`}>
            {url && failedUrl !== url
                ? <ProductPhoto sku={sku} corner={corner} src={url} alt="" loading="lazy" decoding="async" onError={() => setFailedUrl(url)} className="h-full w-full object-cover transition-[scale] duration-500 ease-out lg:group-hover:scale-[1.06]" />
                : <ImageIcon size={20} aria-hidden />}
        </span>
    );
}

interface Shared<T extends LookupProduct> {
    priceMultiplier?: number;
    onOpen: (match: ProductMatch<T>) => void;
}

/** "How much is it, and do we have it?", answered on the home page itself. */
export function LookupResults<T extends LookupProduct>({ matches, total, loading, priceMultiplier = 1, onOpen, onShowAll }: Shared<T> & { matches: ProductMatch<T>[]; total: number; loading: boolean; onShowAll: () => void }) {
    if (matches.length === 0) return <EmptyState icon={PackageOpen} size="compact" title={loading ? 'Φόρτωση προϊόντων…' : 'Δεν βρέθηκε κωδικός.'} hint={loading ? undefined : 'Δοκιμάστε κωδικό, είδος, μέταλλο, πέτρα ή τιμή.'} />;
    return (
        <section aria-label="Αποτελέσματα">
            <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3">
                {matches.map((match, index) => {
                    const { product, variant, stock } = match;
                    return (
                        <li key={`${product.sku}|${variant?.suffix ?? ''}`} className="ilios-card-enter min-w-0" style={{ animationDelay: `${Math.min(index, 10) * 25}ms` }}>
                            <button type="button" onClick={() => onOpen(match)} className={`group flex w-full items-center gap-3 rounded-2xl bg-white p-2 pr-4 text-left transition-[box-shadow,scale] duration-200 active:scale-[0.99] lg:hover:shadow-[0_10px_26px_-14px_rgb(36_49_26/0.4)] ${FOCUS}`}>
                                <Photo sku={product.sku} url={product.image_url} className="h-18 w-18 rounded-xl" />
                                <span className="min-w-0 flex-1">
                                    <SkuColorizedText sku={product.sku} suffix={variant?.suffix || ''} gender={product.gender} className="block truncate text-base leading-tight" />
                                    <span className="mt-1 block truncate text-xs text-slate-500">{variant ? variantLabel(variant.suffix, product.gender, product) : product.category}</span>
                                </span>
                                <span className="shrink-0 text-right">
                                    <span className="block text-lg font-semibold leading-tight tabular-nums text-slate-900">{priceLabel(match, priceMultiplier)}</span>
                                    <span className={`mt-0.5 block text-xs font-medium tabular-nums ${stock > 0 ? 'text-emerald-700' : 'text-slate-500'}`}>{stock > 0 ? `${formatNumber(stock)} ${stock === 1 ? 'διαθέσιμο' : 'διαθέσιμα'}` : 'Χωρίς απόθεμα'}</span>
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ul>
            {total > matches.length ? (
                <p className="mt-4 text-center text-sm text-slate-500">
                    Ταιριάζουν ακόμη {formatNumber(total - matches.length)}. Γράψτε περισσότερα ή{' '}
                    <button type="button" onClick={onShowAll} className="min-h-11 font-semibold text-laurel-700 underline decoration-laurel-300 underline-offset-2 hover:decoration-laurel-700 lg:min-h-0">ανοίξτε τον κατάλογο</button>.
                </p>
            ) : null}
        </section>
    );
}

/** The latest pieces, as a tray that slides sideways. */
export function NewestStrip<T extends LookupProduct>({ items, priceMultiplier = 1, onOpen }: Shared<T> & { items: ProductMatch<T>[] }) {
    if (items.length === 0) return null;
    return (
        <section aria-label="Νέα στον κατάλογο" className="min-w-0">
            <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Νέα στον κατάλογο</h2>
            <ul className="ilios-no-scrollbar -mx-3 flex snap-x scroll-px-3 gap-3 overflow-x-auto px-3 pb-1 min-[400px]:-mx-4 min-[400px]:scroll-px-4 min-[400px]:px-4 lg:mx-0 lg:gap-4 lg:px-0">
                {items.map((match, index) => (
                    <li key={match.product.sku} className="ilios-card-enter w-34 shrink-0 snap-start lg:w-auto lg:min-w-0 lg:flex-1" style={{ animationDelay: `${index * 45}ms` }}>
                        <button type="button" onClick={() => onOpen(match)} className={`group block w-full min-w-0 rounded-2xl text-left ${FOCUS}`}>
                            <Photo corner sku={match.product.sku} url={match.product.image_url} className="aspect-square w-full rounded-2xl transition-shadow duration-300 lg:group-hover:shadow-[0_14px_34px_-14px_rgb(36_49_26/0.38)]" />
                            <SkuColorizedText sku={match.product.sku} suffix="" gender={match.product.gender} className="mt-2 block truncate px-0.5 text-sm leading-tight" />
                            <span className="block truncate px-0.5 text-xs tabular-nums text-slate-500">{priceLabel(match, priceMultiplier)}</span>
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}
