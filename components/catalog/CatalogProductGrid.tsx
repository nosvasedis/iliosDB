import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { getLinkedSkus, useProductLinkIndex } from '../../features/products/productLinks';
import { matchCatalogVariant, type CatalogQuery } from '../../features/catalog/catalogSearch';
import ImageZoomLightbox from '../products/ImageZoomLightbox';
import { morphPhoto } from '../ui/viewTransition';
import CatalogProductCard, { type CatalogCardDensity, type CatalogCardProduct } from './CatalogProductCard';

export interface OpenedProduct<T> {
    product: T;
    variantIndex: number;
    close: () => void;
    show: (product: T, variantIndex: number) => void;
    /** The neighbours in the list as it is filtered now. */
    step?: (delta: 1 | -1) => void;
    position?: { at: number; of: number };
}

interface Props<T extends CatalogCardProduct> {
    products: readonly T[];
    allProducts?: readonly T[];
    /** Changes whenever the result set is re-filtered; scrolls back to the top. */
    resetKey?: string;
    empty?: React.ReactNode;
    priceMultiplier?: number;
    /** What was searched, so a card opens on the variant that answers it. */
    query?: CatalogQuery | null;
    dense?: boolean;
    /** Floats over the grid and slides away while scrolling down; a function learns whether it is folded. */
    header?: (state: { folded: boolean }) => React.ReactNode;
    renderProduct: (opened: OpenedProduct<T>) => React.ReactNode;
    onAddToOrder?: (product: T, variantSuffix?: string) => void;
}

interface GridMetrics {
    columns: number;
    gap: number;
    cardWidth: number;
    density: CatalogCardDensity;
}

/** Column count follows the real container width, not the window. */
function computeMetrics(width: number, dense: boolean): GridMetrics {
    const gap = width < 600 ? 12 : width < 1024 ? 16 : 22;
    const target = width < 600 ? (dense ? 100 : 150) : dense ? 140 : 205;
    const columns = Math.max(2, Math.floor((width + gap) / (target + gap)));
    const cardWidth = (width - gap * (columns - 1)) / columns;
    return { columns, gap, cardWidth, density: cardWidth < 145 ? 'compact' : 'regular' };
}

const estimateRowHeight = (m: GridMetrics) => m.cardWidth + (m.density === 'compact' ? 102 : 86) + m.gap;

/** Virtualised catalogue: only the rows near the viewport exist, so thousands of codes scroll like twenty. */
export default function CatalogProductGrid<T extends CatalogCardProduct>({ products, allProducts = products, resetKey, empty, priceMultiplier, query = null, dense = false, header, renderProduct, onAddToOrder }: Props<T>) {
    const links = useProductLinkIndex(allProducts);
    const linkedSkusBySku = useMemo(() => new Map([...links.bySku.keys()].map((sku) => [sku, getLinkedSkus(sku, links)])), [links]);
    const scrollRef = useRef<HTMLDivElement>(null);
    const innerRef = useRef<HTMLDivElement>(null);
    const headerRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(0);
    const [headerHeight, setHeaderHeight] = useState(0);
    const [folded, setFolded] = useState(false);
    const [photo, setPhoto] = useState<{ imageUrl: string; sku: string } | null>(null);
    const [opened, setOpened] = useState<{ product: T; variantIndex: number } | null>(null);
    const [arriving, setArriving] = useState(true);

    useLayoutEffect(() => {
        const inner = innerRef.current;
        if (!inner) return undefined;
        const read = () => {
            const style = getComputedStyle(inner);
            const next = Math.round(inner.clientWidth - parseFloat(style.paddingLeft || '0') - parseFloat(style.paddingRight || '0'));
            if (next > 0) setWidth(next);
        };
        read();
        const observer = new ResizeObserver(read);
        observer.observe(inner);
        return () => observer.disconnect();
    }, []);

    // Only the open header reserves room; folding it must not move the cards.
    const foldedRef = useRef(false);
    const settlesAt = useRef(0);
    useLayoutEffect(() => {
        const top = headerRef.current;
        if (!top) return undefined;
        const read = () => { if (!foldedRef.current && performance.now() >= settlesAt.current && top.offsetHeight > 0) setHeaderHeight(top.offsetHeight); };
        read();
        const observer = new ResizeObserver(read);
        observer.observe(top);
        return () => observer.disconnect();
    }, [header !== undefined]);

    const metrics = computeMetrics(width || 360, dense);
    const rowCount = Math.ceil(products.length / metrics.columns);
    const virtualizer = useVirtualizer({
        count: rowCount,
        getScrollElement: () => scrollRef.current,
        estimateSize: () => estimateRowHeight(metrics),
        overscan: 2,
        scrollMargin: headerHeight,
    });

    // Column changes reshape every row; drop cached measurements. Rows already on screen are measured
    // again here: their size did not change afterwards, so the observer would never report them and
    // they would stay at the estimate, one row covering the prices of the one above.
    useLayoutEffect(() => {
        virtualizer.measure();
        // Recompute first: resizeItem compares with the last computed size and ignores an equal one.
        virtualizer.getTotalSize();
        innerRef.current?.querySelectorAll<HTMLElement>('[data-index]').forEach((row) => {
            if (row.offsetHeight > 0) virtualizer.resizeItem(Number(row.dataset.index), row.offsetHeight);
        });
    }, [metrics.columns, metrics.cardWidth, virtualizer]);

    // A new result arrives card by card; rows met while scrolling are simply there.
    useLayoutEffect(() => {
        scrollRef.current?.scrollTo?.({ top: 0 });
        foldedRef.current = false;
        setFolded(false);
        setArriving(true);
        const timer = window.setTimeout(() => setArriving(false), 900);
        return () => window.clearTimeout(timer);
    }, [resetKey]);

    const lastTop = useRef(0);
    const onScroll = () => {
        const top = scrollRef.current?.scrollTop ?? 0;
        const delta = top - lastTop.current;
        if (Math.abs(delta) < 6) return;
        lastTop.current = top;
        const next = top > headerHeight && delta > 0 ? true : delta < -6 || top <= headerHeight ? false : foldedRef.current;
        if (next !== foldedRef.current) {
            foldedRef.current = next;
            // While it opens its height is on the way; the last size reported is the real one.
            settlesAt.current = next ? 0 : performance.now() + 260;
            setFolded(next);
        }
    };

    const photoOf = (sku: string) => scrollRef.current?.querySelector<HTMLElement>(`[data-catalog-photo="${CSS.escape(sku)}"]`);
    const open = useCallback((product: T, variantIndex: number) => {
        morphPhoto(() => setOpened({ product, variantIndex }), { from: photoOf(product.sku) });
    }, []);
    const show = useCallback((product: T, variantIndex: number) => setOpened({ product, variantIndex }), []);
    const close = () => {
        const sku = opened?.product.sku;
        morphPhoto(() => setOpened(null), { to: () => (sku ? photoOf(sku) : null) });
    };

    const openedAt = opened ? products.findIndex((product) => product.sku === opened.product.sku) : -1;
    const step = openedAt >= 0 && products.length > 1 ? (delta: 1 | -1) => {
        const at = (openedAt + delta + products.length) % products.length;
        virtualizer.scrollToIndex(Math.floor(at / metrics.columns), { align: 'center' });
        show(products[at], Math.max(0, matchCatalogVariant(products[at], query, priceMultiplier)));
    } : undefined;

    return (
        <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
            {header ? <div ref={headerRef} className="absolute inset-x-0 top-0 z-20">{header({ folded })}</div> : null}
            <div ref={scrollRef} onScroll={onScroll} className="custom-scrollbar h-full overflow-y-auto overscroll-contain">
                <div ref={innerRef} className="px-3 pb-8 min-[400px]:px-4 lg:px-1" style={{ paddingTop: headerHeight }}>
                    {products.length === 0 ? empty : (
                        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
                            {virtualizer.getVirtualItems().map((row) => {
                                const start = row.index * metrics.columns;
                                return (
                                    <div
                                        key={row.key}
                                        data-index={row.index}
                                        ref={virtualizer.measureElement}
                                        className="absolute left-0 top-0 grid w-full"
                                        style={{
                                            transform: `translate3d(0,${row.start - headerHeight}px,0)`,
                                            gridTemplateColumns: `repeat(${metrics.columns}, minmax(0, 1fr))`,
                                            columnGap: metrics.gap,
                                            paddingBottom: metrics.gap,
                                        }}
                                    >
                                        {products.slice(start, start + metrics.columns).map((product, i) => (
                                            <CatalogProductCard
                                                key={product.sku}
                                                product={product}
                                                density={metrics.density}
                                                priority={start + i < metrics.columns * 2}
                                                priceMultiplier={priceMultiplier}
                                                initialVariant={Math.max(0, matchCatalogVariant(product, query, priceMultiplier))}
                                                enterIndex={arriving ? start + i : undefined}
                                                onOpen={open}
                                                onZoomPhoto={setPhoto}
                                                onAddToOrder={onAddToOrder}
                                                linkedSkus={linkedSkusBySku.get(product.sku)}
                                            />
                                        ))}
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            </div>
            {opened ? renderProduct({ ...opened, close, show, step, position: openedAt >= 0 ? { at: openedAt + 1, of: products.length } : undefined }) : null}
            {photo ? <ImageZoomLightbox {...photo} onClose={() => setPhoto(null)} /> : null}
        </div>
    );
}
