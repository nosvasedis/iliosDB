import React, { useEffect, useRef } from 'react';
import { ImageIcon, Plus } from 'lucide-react';
import type { OrderItem, Product } from '../../types';
import type { SkuTyping, SkuTypingRow } from '../../features/orders/skuTypingSuggestions';
import { getVariantComponents } from '../../utils/pricingEngine';
import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import { isXrCordEnamelSku } from '../../utils/xrOptions';
import ProductPhoto from '../products/ProductPhoto';
import SkuColorizedText from '../SkuColorizedText';
import SkuSearchHint from '../SkuSearchHint';

const Thumb = ({ product }: { product?: Product }) => (
    <span className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
        {product?.image_url
            ? <ProductPhoto tabIndex={-1} sku={product.sku} src={product.image_url} alt="" className="h-full w-full object-cover" loading="lazy" decoding="async" />
            : <ImageIcon size={18} className="text-slate-400" aria-hidden />}
    </span>
);

const describe = ({ product, variant, choices }: SkuTypingRow) => {
    if (choices > 0) return `${product.category} · ${formatNumber(choices)} παραλλαγές`;
    if (!variant) return product.category;
    const { finish, stone } = getVariantComponents(variant.suffix, product.gender, variant.description);
    return [finish.name || 'Λουστρέ', stone.name].filter(Boolean).join(' · ');
};

interface Props {
    input: string;
    typing: SkuTyping;
    items: OrderItem[];
    priceOf: (row: SkuTypingRow) => number;
    onOpen: (row: SkuTypingRow) => void;
    /** Straight into the order, one piece. */
    onAdd: (row: SkuTypingRow) => void;
    onInputChange: (value: string) => void;
}

/**
 * What the code being typed can be, above the field and the keyboard. The best row stands right over
 * the field, where the eyes and the thumb already are, and the rest go upwards from it.
 */
export default function SkuTypingList({ input, typing, items, priceOf, onOpen, onAdd, onInputChange }: Props) {
    const term = input.trim();
    const { rows, enter } = typing;
    // Every letter starts again at the best row.
    const listRef = useRef<HTMLDivElement>(null);
    useEffect(() => { if (listRef.current) listRef.current.scrollTop = 0; }, [term]);

    if (term.length < 2) {
        return (
            <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain px-4 pb-2">
                <p className="shrink-0 py-3 text-center text-sm text-slate-500">Γράψτε κωδικό, φινίρισμα ή πέτρα, π.χ. SK005 ή XLR</p>
                {items.map((item, index) => (
                    <div key={item.line_id ?? `${item.sku}|${item.variant_suffix ?? ''}|${item.size_info ?? ''}|${index}`} className="flex shrink-0 items-center gap-3 border-t border-slate-100 py-2">
                        <Thumb product={item.product_details} />
                        <span className="min-w-0 flex-1">
                            <SkuColorizedText sku={item.sku} suffix={item.variant_suffix ?? ''} gender={item.product_details?.gender} mono className="block truncate text-base leading-tight" />
                            <span className="block truncate text-xs text-slate-500">{item.size_info ? `Μέγεθος ${item.size_info}` : item.product_details?.category}</span>
                        </span>
                        <span className="shrink-0 text-base font-semibold tabular-nums text-slate-700">×{formatNumber(item.quantity)}</span>
                    </div>
                ))}
                {items.length > 0 && <p className="shrink-0 pb-1 pt-3 text-xs font-semibold text-slate-600">Στην παραγγελία</p>}
            </div>
        );
    }

    return (
        <div ref={listRef} className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto overscroll-contain px-2 pb-2">
            <SkuSearchHint query={term} onChange={onInputChange} className="shrink-0 px-2 py-2" />
            {rows.length === 0 && (
                <p role="status" className="shrink-0 px-2 py-4 text-center text-sm text-slate-600">
                    Κανένας κωδικός δεν ταιριάζει με «{term}»
                </p>
            )}
            {rows.map((row) => {
                const isEnter = enter?.key === row.key;
                const inOrder = items.reduce((sum, item) => item.sku === row.product.sku && (row.choices > 0 || (item.variant_suffix ?? '') === (row.variant?.suffix ?? '')) ? sum + item.quantity : sum, 0);
                const code = `${row.product.sku}${row.variant?.suffix ?? ''}`;
                return (
                    <div key={row.key} className={`flex shrink-0 items-center gap-1 rounded-2xl pl-2 transition-colors ${isEnter ? 'bg-laurel-100' : ''}`}>
                        <Thumb product={row.product} />
                        <button type="button" onClick={() => onOpen(row)} className="flex min-h-[4.25rem] min-w-0 flex-1 items-center gap-2 rounded-xl px-2 py-1.5 text-left active:bg-slate-900/5">
                            <span className="min-w-0 flex-1">
                                <span className="flex min-w-0 items-center gap-2">
                                    <SkuColorizedText sku={row.product.sku} suffix={row.variant?.suffix ?? ''} gender={row.product.gender} mono className="truncate text-xl leading-tight" />
                                    {isEnter && typing.size ? <span className="shrink-0 font-mono text-xl font-bold leading-tight text-blue-600">-{typing.size}</span> : null}
                                    {inOrder > 0 && <span className="shrink-0 rounded-md bg-laurel-700 px-1.5 text-xs font-semibold leading-5 tabular-nums text-white" aria-label={`${formatNumber(inOrder)} στην παραγγελία`}>×{formatNumber(inOrder)}</span>}
                                </span>
                                <span className="mt-0.5 line-clamp-2 text-sm leading-tight text-slate-600">{describe(row)}</span>
                            </span>
                            {row.choices === 0 && <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-800">{formatDecimal(priceOf(row), 2)} €</span>}
                        </button>
                        {/* A cord and an enamel have to be chosen first. */}
                        {row.choices === 0 && !isXrCordEnamelSku(row.product.sku) && !(isEnter && typing.sizeToken && !typing.size) && (
                            <button type="button" onClick={() => onAdd(row)} aria-label={`Προσθήκη ${code}${isEnter && typing.size ? ` μέγεθος ${typing.size}` : ''}`} className="grid h-14 w-12 shrink-0 place-items-center">
                                <span className={`grid h-10 w-10 place-items-center rounded-full ${isEnter ? 'bg-laurel-700 text-white' : 'bg-laurel-100 text-laurel-800'}`}><Plus size={20} strokeWidth={2.5} aria-hidden /></span>
                            </button>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/** Sizes of the typed piece, one tap instead of a dash and two digits. */
export function SkuTypingSizes({ typing, onInputChange }: Pick<Props, 'typing' | 'onInputChange'>) {
    if (!typing.sizing || !typing.enter) return null;
    if (typing.sizes.length === 0) {
        return typing.sizeToken && !typing.size
            ? <p role="alert" className="px-4 pt-2 text-sm font-medium text-red-700">Δεν υπάρχει μέγεθος {typing.sizeToken} για αυτόν τον κωδικό</p>
            : null;
    }
    return (
        <div role="group" aria-label={typing.sizing.type} className="flex shrink-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain px-3 pt-2 [scrollbar-width:none]">
            <span className="shrink-0 pr-1 text-xs font-semibold text-slate-600">{typing.sizing.type}</span>
            {typing.sizes.map((size) => (
                <button key={size} type="button" onClick={() => onInputChange(`${typing.code}-${size.toUpperCase()}`)} className="h-11 min-w-12 shrink-0 rounded-xl border border-slate-200 bg-white px-3 text-base font-semibold tabular-nums text-slate-800 active:bg-slate-100">
                    {size}
                </button>
            ))}
        </div>
    );
}
