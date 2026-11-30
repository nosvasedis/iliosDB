import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, Search, X } from 'lucide-react';
import type { Product } from '../../../types';
import {
  buildCustomerIndex,
  formatGreekNumber,
  matchesSearch,
  phoneticText,
  searchCustomers,
  type CustomerSearchSource,
  type CustomerServiceStats,
} from '../../../features/customerService';
import { CustomerAvatar } from '../../customers/customerUi';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import { TAIL_TAB_CONTAINER, tailTabButtonCompact } from '../../ui/designTokens';
import AnchoredPopover, { useScrollIntoView } from './AnchoredPopover';
import { CustomerStatChips, Highlight, SkuCode, customerCaption } from './visuals';

export interface ToolbarView<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export interface SkuRef {
  sku: string;
  variantSuffix: string;
}

/** Μια εγγραφή που μπορεί να βρεθεί από τη γραμμή αναζήτησης. */
export interface SearchRecord {
  id: string;
  code: string;
  customerId: string;
  caption: string;
  pieces: SkuRef[];
}

export interface ServiceFilters {
  query: string;
  customerId: string;
  /** Πλήρης κωδικός (μητρώο + παραλλαγή). */
  sku: string;
}

export const EMPTY_FILTERS: ServiceFilters = { query: '', customerId: '', sku: '' };

export const fullSku = (piece: SkuRef): string => `${piece.sku}${piece.variantSuffix || ''}`;

export function matchesFilters(
  record: { customerId: string; pieces: SkuRef[] },
  filters: ServiceFilters,
  haystack: Array<string | null | undefined>,
): boolean {
  if (filters.customerId && record.customerId !== filters.customerId) return false;
  if (filters.sku && !record.pieces.some((piece) => fullSku(piece) === filters.sku)) return false;
  return matchesSearch(haystack, filters.query);
}

type Suggestion =
  | { kind: 'customer'; key: string; customer: CustomerSearchSource }
  | { kind: 'record'; key: string; record: SearchRecord }
  | { kind: 'sku'; key: string; piece: SkuRef; count: number };

const SECTION_TITLES = { customer: 'Πελάτες', record: 'Εγγραφές', sku: 'Κωδικοί' } as const;

/** Ο χρήστης πληκτρολογεί ήδη αλλού ή υπάρχει ανοιχτό παράθυρο. */
function isBusyElsewhere(): boolean {
  const element = document.activeElement as HTMLElement | null;
  if (element && (element.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(element.tagName))) return true;
  return Boolean(document.querySelector('[role="dialog"]'));
}

/**
 * Μία γραμμή αναζήτησης για όλα: προτείνει πελάτες, εγγραφές και κωδικούς
 * καθώς πληκτρολογείτε. Ό,τι διαλέξετε μένει ως ετικέτα-φίλτρο.
 */
function SmartSearch({
  filters,
  onChange,
  placeholder,
  customers,
  stats,
  focus,
  records,
  products,
  onOpenRecord,
}: {
  filters: ServiceFilters;
  onChange: (filters: ServiceFilters) => void;
  placeholder: string;
  customers: CustomerSearchSource[];
  stats: Map<string, CustomerServiceStats>;
  focus: 'consignments' | 'repairs';
  records: SearchRecord[];
  products: Map<string, Product>;
  onOpenRecord: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const query = filters.query.trim();

  // Μόνο πελάτες που έχουν κάτι να δείξουν σε αυτή τη σελίδα.
  const index = useMemo(() => {
    const withRecords = new Set(records.map((record) => record.customerId));
    return buildCustomerIndex(customers.filter((customer) => withRecords.has(customer.id)));
  }, [customers, records]);
  const customerById = useMemo(() => new Map(customers.map((customer) => [customer.id, customer])), [customers]);

  const suggestions = useMemo<Suggestion[]>(() => {
    if (!open) return [];
    const list: Suggestion[] = [];
    if (!filters.customerId) {
      const found = query
        ? searchCustomers(index, query, 5)
        : index
          .map((entry) => ({ customer: entry.customer, weight: weightOf(stats.get(entry.customer.id), focus) }))
          .filter((entry) => entry.weight > 0)
          .sort((a, b) => b.weight - a.weight)
          .slice(0, 6)
          .map((entry) => entry.customer);
      found.forEach((customer) => list.push({ kind: 'customer', key: `c-${customer.id}`, customer }));
    }
    if (!query) return list;
    const upper = query.toUpperCase();
    records
      .filter((record) => (!filters.customerId || record.customerId === filters.customerId) && record.code.toUpperCase().includes(upper))
      .slice(0, 4)
      .forEach((record) => list.push({ kind: 'record', key: `r-${record.id}`, record }));
    if (!filters.sku && upper.length >= 2) {
      const latin = phoneticText(query);
      const counts = new Map<string, { piece: SkuRef; count: number }>();
      for (const record of records) {
        if (filters.customerId && record.customerId !== filters.customerId) continue;
        for (const code of new Set(record.pieces.map(fullSku))) {
          const piece = record.pieces.find((candidate) => fullSku(candidate) === code)!;
          if (!code.toUpperCase().includes(upper) && !phoneticText(code).includes(latin)) continue;
          const entry = counts.get(code) || { piece, count: 0 };
          entry.count += 1;
          counts.set(code, entry);
        }
      }
      [...counts.entries()]
        .sort(([a], [b]) => Number(!a.startsWith(upper)) - Number(!b.startsWith(upper)) || a.localeCompare(b))
        .slice(0, 5)
        .forEach(([code, entry]) => list.push({ kind: 'sku', key: `s-${code}`, piece: entry.piece, count: entry.count }));
    }
    return list;
  }, [filters.customerId, filters.sku, focus, index, open, query, records, stats]);

  useEffect(() => { setActive(0); }, [query, filters.customerId, filters.sku]);
  useScrollIntoView(popoverRef, active, open);

  // «/» φέρνει την εστίαση στην αναζήτηση από οπουδήποτε στη σελίδα.
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey || isBusyElsewhere()) return;
      event.preventDefault();
      inputRef.current?.focus();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  const choose = (suggestion: Suggestion) => {
    if (suggestion.kind === 'customer') onChange({ ...filters, query: '', customerId: suggestion.customer.id });
    else if (suggestion.kind === 'sku') onChange({ ...filters, query: '', sku: fullSku(suggestion.piece) });
    else onOpenRecord(suggestion.record.id);
    setOpen(false);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (suggestions.length === 0 ? 0 : (current + step + suggestions.length) % suggestions.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (open && suggestions[active]) choose(suggestions[active]);
      else setOpen(false);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      if (open) setOpen(false);
      else onChange({ ...filters, query: '' });
    } else if (event.key === 'Backspace' && !filters.query) {
      if (filters.sku) onChange({ ...filters, sku: '' });
      else if (filters.customerId) onChange({ ...filters, customerId: '' });
    }
  };

  const customer = filters.customerId ? customerById.get(filters.customerId) : undefined;
  const skuPiece = filters.sku ? records.flatMap((record) => record.pieces).find((piece) => fullSku(piece) === filters.sku) : undefined;
  const hasFilter = Boolean(filters.query || filters.customerId || filters.sku);

  return (
    <div className="min-w-0 flex-1">
      <div ref={anchorRef} className="flex min-h-12 flex-wrap items-center gap-1.5 rounded-2xl border-2 border-slate-200 bg-white py-1.5 pl-3.5 pr-2 transition focus-within:border-slate-900 focus-within:ring-4 focus-within:ring-slate-900/5">
        <Search size={18} className="shrink-0 text-slate-400" />
        {customer && (
          <span className="inline-flex max-w-full items-center gap-1.5 rounded-xl bg-slate-100 py-1 pl-1 pr-1.5 text-xs font-black text-slate-800">
            <CustomerAvatar name={customer.full_name} seed={customer.id} size={22} />
            <span className="truncate">{customer.full_name}</span>
            <button type="button" aria-label="Αφαίρεση φίλτρου πελάτη" onClick={() => onChange({ ...filters, customerId: '' })} className="rounded-md p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800"><X size={12} /></button>
          </span>
        )}
        {filters.sku && (
          <span className="inline-flex items-center gap-1.5 rounded-xl bg-slate-100 py-1 pl-2 pr-1.5">
            <SkuCode sku={skuPiece?.sku || filters.sku} suffix={skuPiece?.variantSuffix} gender={products.get(skuPiece?.sku || '')?.gender} size="sm" />
            <button type="button" aria-label="Αφαίρεση φίλτρου κωδικού" onClick={() => onChange({ ...filters, sku: '' })} className="rounded-md p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-800"><X size={12} /></button>
          </span>
        )}
        <input
          ref={inputRef}
          value={filters.query}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-label="Αναζήτηση"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          placeholder={customer || filters.sku ? 'Προσθέστε λέξεις…' : placeholder}
          onChange={(event) => { onChange({ ...filters, query: event.target.value }); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeyDown}
          className="min-w-[160px] flex-1 bg-transparent py-1 text-sm font-bold text-slate-900 outline-hidden placeholder:font-medium placeholder:text-slate-400"
        />
        {hasFilter
          ? <button type="button" onClick={() => onChange(EMPTY_FILTERS)} aria-label="Καθαρισμός αναζήτησης" className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X size={15} /></button>
          : <kbd className="hidden shrink-0 rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-400 lg:block" title="Πατήστε / για αναζήτηση">/</kbd>}
      </div>

      <AnchoredPopover anchorRef={anchorRef} popoverRef={popoverRef} id={listId} open={open && suggestions.length > 0} minWidth={420}>
        {suggestions.map((suggestion, position) => {
          const highlighted = position === active;
          const heading = position === 0 || suggestions[position - 1].kind !== suggestion.kind
            ? (suggestion.kind === 'customer' && !query ? 'Πελάτες με εκκρεμότητες' : SECTION_TITLES[suggestion.kind])
            : null;
          const row = `flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition ${highlighted ? 'bg-slate-100' : 'hover:bg-slate-50'}`;
          return (
            <React.Fragment key={suggestion.key}>
              {heading && <div className="px-2.5 pb-1 pt-2 text-[10px] font-black uppercase tracking-widest text-slate-400">{heading}</div>}
              <button type="button" role="option" data-index={position} aria-selected={highlighted} onMouseEnter={() => setActive(position)} onClick={() => choose(suggestion)} className={row}>
                {suggestion.kind === 'customer' && (
                  <>
                    <CustomerAvatar name={suggestion.customer.full_name} seed={suggestion.customer.id} size={34} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-slate-900"><Highlight text={suggestion.customer.full_name} query={query} /></span>
                      <span className="block truncate text-[11px] text-slate-500">{Object.values(customerCaption(suggestion.customer)).filter(Boolean).join(' · ')}</span>
                      <span className="mt-0.5 block empty:hidden"><CustomerStatChips stats={stats.get(suggestion.customer.id)} focus={focus} /></span>
                    </span>
                  </>
                )}
                {suggestion.kind === 'record' && (
                  <>
                    <ConsignmentSkuThumb product={products.get(suggestion.record.pieces[0]?.sku || '')} sku={suggestion.record.pieces[0]?.sku || suggestion.record.code} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block font-mono text-sm font-black text-slate-900"><Highlight text={suggestion.record.code} query={query} /></span>
                      <span className="block truncate text-[11px] text-slate-500">{customerById.get(suggestion.record.customerId)?.full_name} · {suggestion.record.caption}</span>
                    </span>
                  </>
                )}
                {suggestion.kind === 'sku' && (
                  <>
                    <ConsignmentSkuThumb product={products.get(suggestion.piece.sku)} sku={suggestion.piece.sku} size="sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block"><SkuCode sku={suggestion.piece.sku} suffix={suggestion.piece.variantSuffix} gender={products.get(suggestion.piece.sku)?.gender} /></span>
                      <span className="block text-[11px] text-slate-500">σε {formatGreekNumber(suggestion.count)} {suggestion.count === 1 ? 'εγγραφή' : 'εγγραφές'}</span>
                    </span>
                  </>
                )}
                {highlighted && <CornerDownLeft size={14} className="shrink-0 text-slate-400" />}
              </button>
            </React.Fragment>
          );
        })}
      </AnchoredPopover>
    </div>
  );
}

function weightOf(stats: CustomerServiceStats | undefined, focus: 'consignments' | 'repairs'): number {
  if (!stats) return 0;
  return focus === 'consignments'
    ? stats.overdue * 1000 + (stats.consignmentDue > 0 ? 500 : 0) + stats.openConsignments * 10 + stats.piecesOut
    : stats.readyRepairs * 1000 + stats.openRepairs * 10;
}

export default function ServiceToolbar<T extends string>({
  views,
  view,
  onView,
  extra,
  ...search
}: React.ComponentProps<typeof SmartSearch> & {
  views: Array<ToolbarView<T>>;
  view: T;
  onView: (value: T) => void;
  extra?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
      <SmartSearch {...search} />
      <div className="flex items-center gap-2 overflow-x-auto">
        {extra}
        <div className={TAIL_TAB_CONTAINER} role="group" aria-label="Προβολή">
          {views.map((entry) => (
            <button key={entry.value} type="button" aria-pressed={view === entry.value} className={`${tailTabButtonCompact(view === entry.value)} min-h-9 whitespace-nowrap`} onClick={() => onView(entry.value)}>
              {entry.icon} {entry.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
