import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ShoppingBag, X } from 'lucide-react';
import {
  EMPTY_PURCHASE_FILTER,
  FACET_META,
  facetItemLabel,
  purchaseFacetOptions,
  searchSkuOptions,
  WINDOW_OPTIONS,
  type AssortmentIndex,
  type FacetOption,
  type PurchaseFacet,
  type PurchaseFilter,
  type PurchaseFilterItem,
} from '../../features/customers/customerAssortment';
import { formatNumber } from '../../utils/numberFormat';
import { placeKey } from '../../features/customers/customerLocation';
import { Button, IconButton, PageTabs, SearchField, SegmentedControl } from '../ui/kit';
import { ProductThumb, TOOL_SELECT, toolButton } from './customerUi';

interface Props {
  index: AssortmentIndex | null;
  value: PurchaseFilter;
  onChange: (next: PurchaseFilter) => void;
  /** Customers matching right now (shown on the button / footer). */
  matchCount?: number;
}

const FACETS: PurchaseFacet[] = ['kind', 'collection', 'category', 'sku'];

const sameItem = (a: PurchaseFilterItem, b: PurchaseFilterItem) => a.facet === b.facet && a.key === b.key;

export function purchaseFilterSummary(index: AssortmentIndex | null, filter: PurchaseFilter): string {
  if (!index || filter.items.length === 0) return '';
  const names = filter.items.map(item => facetItemLabel(index, item));
  const joined = names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(filter.match === 'all' ? ' και ' : ' ή ');
  const period = filter.window === 'all' ? '' : ` · ${WINDOW_OPTIONS.find(o => o.id === filter.window)?.short}`;
  return `${filter.mode === 'bought' ? 'Πήραν' : 'Δεν πήραν'}: ${joined}${period}`;
}

/** «Αγορές» filter: customers that bought (or never bought) kinds, collections, categories or SKUs. */
export default function CustomerPurchaseFilter({ index, value, onChange, matchCount }: Props) {
  const [open, setOpen] = useState(false);
  const [facet, setFacet] = useState<PurchaseFacet>('collection');
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);

  const facetOptions = useMemo(() => (index && open ? purchaseFacetOptions(index, value.window) : null), [index, open, value.window]);
  const options: FacetOption[] = useMemo(() => {
    if (!index || !open) return [];
    if (facet === 'sku') return searchSkuOptions(index, query, value.window, 40);
    const list = facetOptions?.[facet] ?? [];
    const q = placeKey(query);
    return q ? list.filter(o => placeKey(o.label).includes(q)) : list;
  }, [index, open, facet, query, value.window, facetOptions]);

  const active = value.items.length > 0;
  const toggle = (item: PurchaseFilterItem) => {
    const exists = value.items.some(i => sameItem(i, item));
    onChange({ ...value, items: exists ? value.items.filter(i => !sameItem(i, item)) : [...value.items, item] });
  };

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className={toolButton(active || open)}
        title="Φίλτρο με βάση τι έχουν αγοράσει"
      >
        <ShoppingBag size={16} aria-hidden /> Αγορές
        {active && <span className="text-xs tabular-nums text-laurel-700">{value.items.length}</span>}
      </button>

      {open && (
        <div role="dialog" aria-label="Τι έχουν αγοράσει" className="absolute left-0 top-full z-50 mt-2 flex max-h-[min(70vh,560px)] w-[min(92vw,440px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl animate-in fade-in slide-in-from-top-1 duration-200">
          <div className="space-y-3 px-4 pb-3 pt-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Τι έχουν αγοράσει</h3>
              <IconButton icon={X} label="Κλείσιμο" size="sm" onClick={() => setOpen(false)} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                label="Τύπος φίλτρου"
                value={value.mode}
                onChange={mode => onChange({ ...value, mode })}
                options={[{ value: 'bought', label: 'Έχουν πάρει' }, { value: 'not_bought', label: 'Δεν έχουν πάρει' }]}
              />
              <select value={value.window} onChange={e => onChange({ ...value, window: e.target.value as PurchaseFilter['window'] })}
                className={TOOL_SELECT} aria-label="Περίοδος">
                {WINDOW_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
              </select>
              {value.items.length > 1 && (
                <select value={value.match} onChange={e => onChange({ ...value, match: e.target.value as PurchaseFilter['match'] })}
                  className={TOOL_SELECT} aria-label="Συνδυασμός">
                  <option value="any">{value.mode === 'bought' ? 'τουλάχιστον ένα' : 'λείπει έστω ένα'}</option>
                  <option value="all">{value.mode === 'bought' ? 'όλα μαζί' : 'κανένα από αυτά'}</option>
                </select>
              )}
            </div>
            {value.items.length > 0 && index && (
              <div className="flex flex-wrap gap-1.5">
                {value.items.map(item => (
                  <span key={`${item.facet}:${item.key}`} className="inline-flex items-center gap-1 rounded-full bg-laurel-600 py-1 pl-2.5 pr-1 text-xs font-medium text-white">
                    <span className="text-slate-300">{FACET_META[item.facet].label}:</span> {facetItemLabel(index, item)}
                    <button type="button" onClick={() => toggle(item)} className="grid h-5 w-5 place-items-center rounded-full hover:bg-white/20" aria-label="Αφαίρεση"><X size={12} /></button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <PageTabs
            className="mx-4 shrink-0"
            label="Είδος φίλτρου"
            value={facet}
            onChange={f => { setFacet(f); setQuery(''); }}
            options={FACETS.map(f => ({ value: f, label: FACET_META[f].plural }))}
          />
          <div className="px-4 pt-3">
            <SearchField autoFocus value={query} onChange={setQuery} label={`Αναζήτηση σε ${FACET_META[facet].plural.toLowerCase()}`}
              placeholder={facet === 'sku' ? 'Πληκτρολογήστε κωδικό ή περιγραφή…' : `Αναζήτηση σε ${FACET_META[facet].plural.toLowerCase()}…`} />
          </div>
          <div className="min-h-[120px] flex-1 overflow-y-auto px-2 py-2 custom-scrollbar">
            {!index ? (
              <p className="py-8 text-center text-sm text-slate-500">Φόρτωση καταλόγου…</p>
            ) : options.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">{facet === 'sku' && !query.trim() ? 'Γράψτε για να βρείτε κωδικό.' : 'Δεν βρέθηκαν αποτελέσματα.'}</p>
            ) : options.map(option => {
              const item = { facet: option.facet, key: option.key };
              const selected = value.items.some(i => sameItem(i, item));
              return (
                <button key={`${option.facet}:${option.key}`} type="button" aria-pressed={selected} onClick={() => toggle(item)}
                  className={`flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left transition-colors sm:min-h-9 ${selected ? 'bg-laurel-50' : 'hover:bg-slate-100'}`}>
                  <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${selected ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`}>{selected && <Check size={11} strokeWidth={3} />}</span>
                  {option.facet === 'sku' && <ProductThumb sku={option.key} src={option.image ?? null} size={32} />}
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate text-sm font-medium text-slate-900 ${option.facet === 'sku' ? 'font-mono' : ''}`}>{option.label}</span>
                    {option.sub && <span className="block truncate text-xs text-slate-500">{option.sub}</span>}
                  </span>
                  <span className="shrink-0 text-xs tabular-nums text-slate-500" title="Πελάτες που το αγόρασαν στην περίοδο">{formatNumber(option.customerCount)}</span>
                </button>
              );
            })}
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2.5">
            <Button size="sm" variant="quiet" disabled={!active} onClick={() => onChange({ ...EMPTY_PURCHASE_FILTER, window: value.window, mode: value.mode })}>Καθαρισμός</Button>
            <Button size="sm" variant="primary" onClick={() => setOpen(false)}>
              {active && matchCount !== undefined ? `Εμφάνιση ${formatNumber(matchCount)} πελατών` : 'Κλείσιμο'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
