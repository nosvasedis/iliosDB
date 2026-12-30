import ProductPhoto from '../products/ProductPhoto';
import { formatNumber } from '../../utils/numberFormat';
import React, { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronRight, ImageIcon, Search, X } from 'lucide-react';
import type { Product } from '../../types';
import {
  buildResourceUsageRows, filterResourceUsage, getResourceUsageIndex, placeResourceUsagePopover,
  resourceKey, type ResourceRef, type ResourceUsageEntry,
} from '../../features/resources/resourceUsage';
import SkuColorizedText from '../SkuColorizedText';
import { IconButton } from '../ui/kit';

interface OpenUsage {
  resource: ResourceRef;
  label: string;
  trigger: HTMLButtonElement;
  scopeKey: string;
}

interface UsageContextValue {
  products?: Product[];
  activeKey: string | null;
  dialogId: string;
  open: (resource: ResourceRef, label: string, trigger: HTMLButtonElement) => void;
}

const UsageContext = createContext<UsageContextValue | null>(null);

// A single observer serves all cards. No catalog work happens for distant cards.
const visibilityCallbacks = new Map<Element, () => void>();
let visibilityObserver: IntersectionObserver | undefined;
function observeNearby(element: Element, onVisible: () => void) {
  if (typeof IntersectionObserver === 'undefined') {
    onVisible();
    return () => {};
  }
  visibilityObserver ??= new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const callback = visibilityCallbacks.get(entry.target);
      visibilityCallbacks.delete(entry.target);
      visibilityObserver?.unobserve(entry.target);
      callback?.();
    }
  }, { rootMargin: '120px' });
  visibilityCallbacks.set(element, onVisible);
  visibilityObserver.observe(element);
  return () => {
    visibilityCallbacks.delete(element);
    visibilityObserver?.unobserve(element);
  };
}

function schedulePreview(callback: () => void) {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(callback, { timeout: 500 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(callback, 0);
  return () => window.clearTimeout(id);
}

function UsageImage({ product, size = 36 }: { product: Product; size?: number }) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = product.image_url;
  return (
    <span style={{ width: size, height: size }} className="flex shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-100 bg-slate-50">
      {url && failedUrl !== url ? (
        <ProductPhoto sku={product.sku} src={url} alt={`Εικόνα ${product.sku}`} width={size} height={size} loading="lazy" decoding="async"
          onError={() => setFailedUrl(url)} className="h-full w-full object-contain" />
      ) : <ImageIcon size={size < 30 ? 12 : 16} className="text-slate-300" />}
    </span>
  );
}

export function ResourceUsageProvider({ products, scopeKey, onOpenProduct, children }: {
  products?: Product[];
  scopeKey: string;
  onOpenProduct?: (product: Product, variantSuffix?: string) => void;
  children: React.ReactNode;
}) {
  const [active, setActive] = useState<OpenUsage | null>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const dialogId = useId();
  const close = useCallback(() => {
    const trigger = activeRef.current?.trigger;
    setActive(null);
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, []);
  const open = useCallback((resource: ResourceRef, label: string, trigger: HTMLButtonElement) => {
    if (activeRef.current?.scopeKey === scopeKey &&
      resourceKey(activeRef.current.resource) === resourceKey(resource)) {
      close();
    } else {
      setActive({ resource, label, trigger, scopeKey });
    }
  }, [close, scopeKey]);
  useEffect(() => {
    if (activeRef.current && (!products || activeRef.current.scopeKey !== scopeKey)) close();
  }, [scopeKey, products, close]);
  const visibleActive = products && active?.scopeKey === scopeKey ? active : null;
  const context = useMemo(() => ({
    products, open, dialogId, activeKey: visibleActive ? resourceKey(visibleActive.resource) : null,
  }), [products, open, dialogId, visibleActive]);

  return (
    <UsageContext.Provider value={context}>
      {children}
      {visibleActive && products ? (
        <UsagePopover key={resourceKey(visibleActive.resource)} active={visibleActive} products={products} dialogId={dialogId} onClose={close} onOpenProduct={onOpenProduct} />
      ) : null}
    </UsageContext.Provider>
  );
}

const STRIP_LOOK = {
  /** Bottom edge of a card. */
  card: 'h-11 w-full rounded-b-2xl border-t border-slate-100 bg-white px-3',
  /** Inside a form. */
  field: 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3',
  /** Table cell or a row of small actions: only the count. */
  inline: 'h-8 rounded-lg px-2',
} as const;

export const ResourceUsageStrip = React.memo(function ResourceUsageStrip({ kind, id, label, variant = 'card' }: ResourceRef & { label: string; variant?: keyof typeof STRIP_LOOK }) {
  const context = useContext(UsageContext);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [nearby, setNearby] = useState(false);
  const [resolved, setResolved] = useState<{ products: Product[]; key: string; entries: ResourceUsageEntry[] } | null>(null);
  const products = context?.products;
  useEffect(() => {
    if (!buttonRef.current || nearby) return undefined;
    return observeNearby(buttonRef.current, () => setNearby(true));
  }, [nearby]);
  useEffect(() => {
    if (!nearby || !products) return undefined;
    return schedulePreview(() => {
      setResolved({ products, key: resourceKey({ kind, id }), entries: getResourceUsageIndex(products).getUsage({ kind, id }) });
    });
  }, [nearby, products, kind, id]);
  const entries = resolved?.products === products && resolved?.key === resourceKey({ kind, id }) ? resolved.entries : undefined;
  const count = entries?.length;
  const first = entries?.[0]?.product;
  const expanded = context?.activeKey === resourceKey({ kind, id });
  return (
    <button ref={buttonRef} type="button" disabled={!count} aria-haspopup="dialog" aria-expanded={expanded}
      aria-controls={expanded ? context?.dialogId : undefined}
      aria-label={count === undefined ? `Φόρτωση χρήσης: ${label}` : `${label}: ${count} SKU`}
      onClick={event => {
        event.stopPropagation();
        context?.open({ kind, id }, label, event.currentTarget);
      }}
      className={`flex min-w-0 items-center gap-2 text-left transition-colors hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500 disabled:cursor-default disabled:hover:bg-transparent ${STRIP_LOOK[variant]}`}>
      {count === undefined ? (
        <span className="truncate text-xs text-slate-400">{variant === 'inline' ? '…' : 'Φόρτωση χρήσης…'}</span>
      ) : count === 0 ? (
        <span className="truncate text-xs text-slate-400" title="Δεν χρησιμοποιείται">{variant === 'inline' ? 'Καμία χρήση' : 'Δεν χρησιμοποιείται'}</span>
      ) : variant === 'inline' ? (
        <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium tabular-nums text-slate-600">Σε {formatNumber(count)} SKU <ChevronRight size={12} className="text-slate-400" aria-hidden="true" /></span>
      ) : (
        <>
          <span className="flex shrink-0 -space-x-1.5" aria-hidden="true">
            {entries?.slice(0, 2).map(entry => <UsageImage key={entry.product.sku} product={entry.product} size={24} />)}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs">
            {first ? <SkuColorizedText sku={first.sku} suffix="" gender={first.gender} /> : null}
          </span>
          <span className="shrink-0 whitespace-nowrap text-xs font-medium tabular-nums text-slate-500">Σε {formatNumber(count)} SKU</span>
          <ChevronRight size={12} className="shrink-0 text-slate-400" />
        </>
      )}
    </button>
  );
});

function UsagePopover({ active, products, dialogId, onClose, onOpenProduct }: {
  active: OpenUsage;
  products: Product[];
  dialogId: string;
  onClose: () => void;
  onOpenProduct?: (product: Product, variantSuffix?: string) => void;
}) {
  const popupRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const [expandedSku, setExpandedSku] = useState<string | null>(null);
  const entries = useMemo(() => getResourceUsageIndex(products).getUsage(active.resource), [products, active.resource]);
  const filtered = useMemo(() => filterResourceUsage(entries, search), [entries, search]);
  const rows = useMemo(() => buildResourceUsageRows(filtered, expandedSku, search), [filtered, expandedSku, search]);
  const [placement, setPlacement] = useState<ReturnType<typeof placeResourceUsagePopover> | null>(null);
  const titleId = `${dialogId}-title`;
  const variantsId = `${dialogId}-variants`;
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    getItemKey: index => rows[index].key,
    estimateSize: index => rows[index].kind === 'product' ? 60 : 36,
    overscan: 4,
  });

  useEffect(() => {
    let frame = 0;
    const position = () => {
      if (!active.trigger.isConnected) { onClose(); return; }
      const viewport = window.visualViewport;
      const next = placeResourceUsagePopover(active.trigger.getBoundingClientRect(), {
        width: viewport?.width ?? window.innerWidth,
        height: viewport?.height ?? window.innerHeight,
        left: viewport?.offsetLeft,
        top: viewport?.offsetTop,
      });
      setPlacement(next);
    };
    const reposition = (event: Event) => {
      if (event.target instanceof Node && popupRef.current?.contains(event.target)) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(position);
    };
    const outside = (event: Event) => {
      const target = event.target as Node | null;
      if (target && !popupRef.current?.contains(target) && !active.trigger.contains(target)) onClose();
    };
    position();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, { capture: true, passive: true });
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
    };
  }, [active.trigger, onClose]);

  useEffect(() => {
    if (placement) searchRef.current?.focus({ preventScroll: true });
    // Initial placement only: scrolling/repositioning must not steal keyboard focus.
  }, [Boolean(placement)]);
  useEffect(() => { virtualizer.scrollToOffset(0); }, [search]);

  const focusRow = (index: number) => {
    virtualizer.scrollToIndex(index, { align: 'auto' });
    requestAnimationFrame(() => {
      popupRef.current?.querySelector<HTMLElement>(`[data-usage-row="${index}"]`)?.focus({ preventScroll: true });
    });
  };
  const openProduct = (product: Product, variantSuffix?: string) => {
    onClose();
    onOpenProduct?.(product, variantSuffix);
  };
  if (!placement || typeof document === 'undefined') return null;
  return createPortal(
    <div ref={popupRef} id={dialogId} role="dialog" aria-labelledby={titleId}
      style={{ position: 'fixed', ...placement, zIndex: onOpenProduct ? 160 : 140 }}
      onClick={event => event.stopPropagation()}
      onKeyDown={event => {
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); }
      }}
      className="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
      <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div id={titleId} className="truncate text-sm font-semibold text-slate-900">{active.label}</div>
          <div className="text-xs text-slate-500">Χρησιμοποιείται σε {formatNumber(entries.length)} SKU</div>
        </div>
        <IconButton icon={X} label="Κλείσιμο λίστας SKU" onClick={onClose} />
      </div>
      <div className="relative mx-3 my-2 shrink-0">
        <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input ref={searchRef} value={search} onChange={event => setSearch(event.target.value)} aria-label="Αναζήτηση συνδεδεμένων SKU"
          onKeyDown={event => {
            if (event.key === 'ArrowDown' && rows.length) { event.preventDefault(); focusRow(0); }
          }} placeholder="Αναζήτηση SKU…" className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-2 text-base text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:h-9 sm:text-sm" />
      </div>
      <div ref={scrollRef} id={variantsId} className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar"
        onKeyDown={event => {
          const element = (event.target as HTMLElement).closest<HTMLElement>('[data-usage-row]');
          if (!element || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
          event.preventDefault();
          const index = Number(element.dataset.usageRow);
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1
            : Math.max(0, Math.min(rows.length - 1, index + (event.key === 'ArrowDown' ? 1 : -1)));
          focusRow(next);
        }}>
        {rows.length ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map(item => {
              const row = rows[item.index];
              const { product, direct, viaSku } = row.entry;
              const expanded = expandedSku === product.sku;
              const variants = product.variants || [];
              const toggleVariants = () => setExpandedSku(current => current === product.sku ? null : product.sku);
              const rowStyle: React.CSSProperties = { position: 'absolute', top: 0, left: 0, width: '100%', height: item.size, transform: `translateY(${item.start}px)` };
              if (onOpenProduct && row.kind === 'product') {
                return (
                  <div key={row.key} style={rowStyle} className="flex min-w-0 items-stretch border-b border-slate-100">
                    <button type="button" data-usage-row={item.index} onClick={() => openProduct(product)}
                      className="flex min-w-0 flex-1 items-center gap-2.5 px-3 text-left hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500">
                      <UsageImage product={product} />
                      <span className="min-w-0">
                        <span className="block truncate text-sm"><SkuColorizedText sku={product.sku} suffix="" gender={product.gender} /></span>
                        <span className="block truncate text-xs text-slate-500">{direct ? 'Άμεση χρήση' : `μέσω ${viaSku}`}</span>
                      </span>
                    </button>
                    {variants.length > 0 && (
                      <button type="button" data-usage-row={item.index} aria-expanded={expanded} aria-controls={variantsId} aria-label={`Παραλλαγές ${product.sku}`} onClick={toggleVariants}
                        className="flex shrink-0 items-center gap-1.5 px-3 text-xs text-slate-500 hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500">
                        {formatNumber(variants.length)} παραλλ.
                        <ChevronDown size={13} className={expanded ? 'rotate-180' : undefined} />
                      </button>
                    )}
                  </div>
                );
              }
              return row.kind === 'product' ? (
                <button key={row.key} type="button" data-usage-row={item.index} style={rowStyle}
                  aria-expanded={variants.length ? expanded : undefined} aria-controls={variants.length && expanded ? variantsId : undefined}
                  aria-label={`${product.sku}${!direct ? `, μέσω ${viaSku}` : ''}, ${formatNumber(variants.length)} παραλλαγές`}
                  onClick={toggleVariants}
                  className="flex min-w-0 items-center gap-2.5 border-b border-slate-100 px-3 text-left hover:bg-slate-50 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500">
                  <UsageImage product={product} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm"><SkuColorizedText sku={product.sku} suffix="" gender={product.gender} /></span>
                    <span className="block truncate text-xs text-slate-500">{direct ? 'Άμεση χρήση' : `μέσω ${viaSku}`}</span>
                  </span>
                  {variants.length ? <><span className="shrink-0 text-xs text-slate-500">{formatNumber(variants.length)} παραλλ.</span><ChevronDown size={13} className={`shrink-0 text-slate-400 ${expanded ? 'rotate-180' : ''}`} /></> : null}
                </button>
              ) : onOpenProduct ? (
                <button key={row.key} type="button" data-usage-row={item.index} style={rowStyle}
                  onClick={() => openProduct(product, row.variant.suffix)}
                  className="flex items-center bg-slate-50 pl-14 pr-3 text-left hover:bg-slate-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500">
                  <span className="truncate text-xs"><SkuColorizedText sku={product.sku} suffix={row.variant.suffix} gender={product.gender} /></span>
                </button>
              ) : (
                <div key={row.key}
                  tabIndex={-1} data-usage-row={item.index} style={rowStyle}
                  className="flex items-center gap-2 bg-slate-50 pl-14 pr-3 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500">
                  <span className="min-w-0 flex-1 truncate text-xs"><SkuColorizedText sku={product.sku} suffix={row.variant.suffix} gender={product.gender} /></span>
                </div>
              );
            })}
          </div>
        ) : <p className="px-3 py-8 text-center text-sm text-slate-500">{entries.length ? 'Δεν βρέθηκαν SKU.' : 'Δεν χρησιμοποιείται'}</p>}
      </div>
      <div role="status" aria-live="polite" className="shrink-0 border-t border-slate-100 px-3 py-2 text-xs text-slate-500">{formatNumber(filtered.length)} βασικά SKU{search ? ` από ${formatNumber(entries.length)}` : ''}{onOpenProduct ? '' : ' · Παραλλαγές με πάτημα'}</div>
    </div>, document.body,
  );
}
