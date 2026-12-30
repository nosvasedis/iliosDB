import { formatCount } from '../../utils/numberFormat';
import { matchingTraitSuffixes, parseSkuTraits, skuTraitTest } from '../../utils/skuTraits';
import ProductPhoto from '../products/ProductPhoto';
import React, { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import { ImageIcon, ArrowLeft, CornerDownLeft, History, Search, ShoppingCart, Users, type LucideIcon } from 'lucide-react';
import type { NavArea, SurfaceNavItem } from '../../surfaces/navConfig';
import { useCustomers, useOrdersWithItems } from '../../hooks/api/useOrders';
import { scoreText, searchVariants } from '../../features/navigation/search';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { getOrderCustomerName } from '../../utils/orderCustomer';
import { formatOrderId } from '../../utils/orderUtils';
import type { Product } from '../../types';
import { IconButton, OVERLAY } from '../ui/kit';

export interface SearchAction {
  id: string;
  label: string;
  icon: LucideIcon;
  keywords?: string;
  run: () => void;
}

interface Result {
  key: string;
  icon?: LucideIcon;
  image?: string | null;
  title: string;
  detail?: string;
  run: () => void;
}

interface ResultGroup { title: string; best: number; results: Result[] }

export interface CommandSearchProps<P extends string> {
  areas: NavArea<P>[];
  extraPages?: SurfaceNavItem<P>[];
  recentPages: readonly P[];
  activePage: P;
  actions: SearchAction[];
  products: readonly Product[];
  onNavigate: (page: P) => void;
  /** Left out where the app has no orders and customers (local database). */
  onOpenOrder?: (id: string) => void;
  onOpenCustomer?: (id: string) => void;
  onOpenProduct: (product: Product) => void;
  onClose: () => void;
}

const byBest = <T,>(items: readonly T[], score: (item: T) => number, limit: number): { item: T; score: number }[] => {
  const hits: { item: T; score: number }[] = [];
  for (const item of items) {
    const value = score(item);
    if (value > 0) hits.push({ item, score: value });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, limit);
};

const shortDate = (iso: string) => new Date(iso).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' });

/** One field for the whole app: pages, new records, orders, customers and products. Ctrl+K on a keyboard. */
export default function CommandSearch<P extends string>({
  areas, extraPages, recentPages, activePage, actions, products, onNavigate, onOpenOrder, onOpenCustomer, onOpenProduct, onClose,
}: CommandSearchProps<P>) {
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const deferredQuery = useDeferredValue(query);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const { data: orders, isLoading: loadingOrders } = useOrdersWithItems({ enabled: !!onOpenOrder });
  const { data: customers } = useCustomers({ enabled: !!onOpenCustomer });
  useEscapeToClose(onClose);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    inputRef.current?.focus();
    return () => { if (before?.isConnected) before.focus({ preventScroll: true }); };
  }, []);

  const pages = useMemo(() => [
    ...areas.flatMap((area) => area.items.map((item) => ({ item, area: area.items.length > 1 ? area.title : '' }))),
    ...(extraPages ?? []).map((item) => ({ item, area: '' })),
  ], [areas, extraPages]);
  const newestOrders = useMemo(() => [...(orders ?? [])].sort((a, b) => b.created_at.localeCompare(a.created_at)), [orders]);

  const groups = useMemo<ResultGroup[]>(() => {
    const variants = searchVariants(deferredQuery);
    // X, XLR, LR: a finish or a stone, shown with the variant that has it.
    const traits = skuTraitTest(deferredQuery, { names: true }) ? parseSkuTraits(deferredQuery) : null;
    const pageResult = ({ item, area }: (typeof pages)[number], icon = item.icon): Result => ({
      key: `page-${item.id}`, icon, title: item.label, detail: area, run: () => onNavigate(item.id),
    });
    const actionResult = (action: SearchAction): Result => ({ key: `action-${action.id}`, icon: action.icon, title: action.label, run: action.run });

    if (variants.length === 0) {
      const recent = recentPages.filter((page) => page !== activePage)
        .map((page) => pages.find(({ item }) => item.id === page)).filter((page): page is (typeof pages)[number] => !!page).slice(0, 5);
      return [
        { title: 'Πρόσφατα', best: 0, results: recent.map((page) => pageResult(page)) },
        { title: 'Γρήγορες ενέργειες', best: 0, results: actions.map(actionResult) },
      ].filter((group) => group.results.length > 0);
    }

    const group = <T,>(title: string, hits: { item: T; score: number }[], toResult: (item: T) => Result): ResultGroup =>
      ({ title, best: hits[0]?.score ?? 0, results: hits.map(({ item }) => toResult(item)) });
    const found = [
      group('Σελίδες', byBest(pages, ({ item }) => Math.max(scoreText(item.label, variants), Math.min(2, scoreText(item.keywords, variants))), 5), (page) => pageResult(page)),
      group('Ενέργειες', byBest(actions, (action) => Math.max(scoreText(action.label, variants), Math.min(2, scoreText(action.keywords, variants))), 4), actionResult),
    ];
    if (traits) {
      const fitting = products.map((product) => ({ product, suffixes: matchingTraitSuffixes(traits, product) })).filter(({ suffixes }) => suffixes.length > 0);
      found.push({
        title: `${traits.label} · ${formatCount(fitting.length, 'κωδικός', 'κωδικοί')}`,
        best: 4,
        results: fitting.slice(0, 8).map(({ product, suffixes }) => ({
          key: `product-${product.sku}`, icon: ImageIcon, image: product.image_url, title: `${product.sku}${suffixes[0]}`, detail: product.category, run: () => onOpenProduct(product),
        })),
      });
    }
    // One letter matches half the records; wait for the second.
    if (variants[0].length >= 2) {
      if (!traits) {
        found.push(group('Προϊόντα', byBest(products, (product) => Math.max(scoreText(product.sku, variants), Math.min(1, scoreText(product.description, variants))), 6), (product) => ({
          key: `product-${product.sku}`, icon: ImageIcon, image: product.image_url, title: product.sku, detail: product.category, run: () => onOpenProduct(product),
        })));
      }
      if (onOpenCustomer) {
        found.push(group('Πελάτες', byBest(customers ?? [], (customer) => Math.max(
          scoreText(customer.full_name, variants), Math.min(3, scoreText(customer.vat_number, variants)), Math.min(2, scoreText(customer.phone, variants)),
        ), 5), (customer) => ({
          key: `customer-${customer.id}`, icon: Users, title: customer.full_name, detail: customer.phone || undefined, run: () => onOpenCustomer(customer.id),
        })));
      }
      if (onOpenOrder) {
        found.push(group('Παραγγελίες', byBest(newestOrders, (order) => Math.max(
          scoreText(formatOrderId(order.id), variants), scoreText(order.id, variants), Math.min(2, scoreText(getOrderCustomerName(order), variants)),
        ), 5), (order) => ({
          key: `order-${order.id}`, icon: ShoppingCart, title: getOrderCustomerName(order), detail: `${formatOrderId(order.id)} · ${shortDate(order.created_at)}`, run: () => onOpenOrder(order.id),
        })));
      }
    }
    return found.filter((entry) => entry.results.length > 0).sort((a, b) => b.best - a.best);
  }, [deferredQuery, pages, actions, products, customers, newestOrders, recentPages, activePage, onNavigate, onOpenOrder, onOpenCustomer, onOpenProduct]);

  const flat = groups.flatMap((group) => group.results);
  const current = Math.min(selected, Math.max(0, flat.length - 1));
  const run = (result?: Result) => {
    if (!result) return;
    onClose();
    result.run();
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (flat.length === 0) return;
      const next = (current + (event.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length;
      setSelected(next);
      listRef.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      // The list may still belong to the previous letters.
      if (query === deferredQuery) run(flat[current]);
    }
  };

  let index = -1;
  return (
    <div
      className={`fixed inset-0 z-400 flex justify-center print:hidden md:p-4 md:pt-[12vh] ${OVERLAY}`}
      onPointerDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Αναζήτηση παντού"
        className="flex h-full w-full flex-col overflow-hidden bg-white shadow-2xl animate-in fade-in slide-in-from-bottom-2 duration-150 md:h-auto md:max-h-[min(34rem,76vh)] md:max-w-2xl md:self-start md:rounded-3xl"
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-200 px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] md:gap-3 md:px-5 md:py-3">
          <IconButton icon={ArrowLeft} label="Κλείσιμο αναζήτησης" size="lg" className="md:hidden" onClick={onClose} />
          <Search size={20} className="hidden shrink-0 text-slate-400 md:block" aria-hidden />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded
            aria-controls={listId}
            aria-activedescendant={flat[current] ? `${listId}-${current}` : undefined}
            aria-label="Αναζήτηση σελίδας, παραγγελίας, πελάτη ή προϊόντος"
            placeholder={onOpenOrder ? 'Σελίδα, πελάτης, κωδικός…' : 'Σελίδα ή κωδικός…'}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
            value={query}
            onChange={(event) => { setQuery(event.target.value); setSelected(0); listRef.current?.scrollTo?.({ top: 0 }); }}
            onKeyDown={onKeyDown}
            className="h-11 min-w-0 flex-1 bg-transparent text-base text-slate-900 outline-hidden placeholder:text-slate-400 md:text-lg"
          />
          <kbd className="hidden shrink-0 rounded-md border border-slate-200 px-1.5 py-0.5 font-sans text-xs text-slate-500 md:block">Esc</kbd>
        </div>

        {/* The keyboard of a phone covers the lower part of the list: leave room to scroll past it. */}
        <div ref={listRef} id={listId} role="listbox" aria-label="Αποτελέσματα" className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 max-md:pb-[45dvh]">
          {groups.map((group) => (
            <div key={group.title} role="group" aria-label={group.title} className="pb-1.5">
              <p className="px-3 pb-1 pt-2 text-xs font-medium text-slate-500">{group.title}</p>
              {group.results.map((result) => {
                index += 1;
                const position = index;
                const active = position === current;
                const Icon = result.icon ?? History;
                return (
                  <div
                    key={result.key}
                    id={`${listId}-${position}`}
                    role="option"
                    aria-selected={active}
                    onPointerMove={(event) => { if (event.pointerType === 'mouse' && !active) setSelected(position); }}
                    onClick={() => run(result)}
                    className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-3 py-1.5 active:bg-slate-100 ${active ? 'md:bg-slate-100' : ''}`}
                  >
                    {result.image ? (
                      <ProductPhoto sku={result.title} tabIndex={-1} src={result.image} alt="" loading="lazy" className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-white object-cover" />
                    ) : (
                      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg transition-colors ${active ? 'bg-slate-100 text-slate-600 md:bg-laurel-100 md:text-laurel-700' : 'bg-slate-100 text-slate-600'}`}><Icon size={17} aria-hidden /></span>
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{result.title}</span>
                      {result.detail ? <span className="block truncate text-xs text-slate-500">{result.detail}</span> : null}
                    </span>
                    {active ? <CornerDownLeft size={15} className="hidden shrink-0 text-slate-400 md:block" aria-hidden /> : null}
                  </div>
                );
              })}
            </div>
          ))}
          {flat.length === 0 && query === deferredQuery ? (
            <p role="status" className="px-4 py-10 text-center text-sm text-slate-500">
              {loadingOrders && onOpenOrder ? 'Οι παραγγελίες φορτώνονται ακόμη…' : query.trim() ? `Δεν βρέθηκε κάτι για «${query.trim()}».` : 'Γράψτε τι ψάχνετε.'}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
