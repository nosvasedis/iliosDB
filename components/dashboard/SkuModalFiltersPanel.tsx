import { formatNumber } from '../../utils/numberFormat';
import React, { useMemo } from 'react';
import { Filter, RotateCcw, ChevronDown } from 'lucide-react';
import { Gender } from '../../types';
import { Button, FilterChip } from '../ui/kit';
import {
  type SkuModalFilterFacets,
  type SkuModalFilterSelection,
  countActiveSkuModalFilters,
  createEmptySkuModalFilters,
} from '../../features/dashboard/skuModalFilters';

interface Props {
  facets: SkuModalFilterFacets;
  filters: SkuModalFilterSelection;
  onChange: (filters: SkuModalFilterSelection) => void;
  open: boolean;
  onToggle: () => void;
}

function FilterGroup({
  title,
  items,
  selected,
  onToggle,
  headerActions,
}: {
  title: string;
  items: Array<{ key: string; label: string }>;
  selected: Set<string>;
  onToggle: (key: string) => void;
  headerActions?: React.ReactNode;
}) {
  if (items.length === 0) return null;

  return (
    <div role="group" aria-label={title} className="border-b border-slate-100 py-3 last:border-b-0">
      <div className="mb-2 flex min-h-6 items-center justify-between gap-2">
        <p className="text-xs font-semibold text-slate-700">
          {title}
          {selected.size > 0 ? <span className="ml-1.5 font-medium tabular-nums text-slate-500">{formatNumber(selected.size)} επιλεγμένα</span> : null}
        </p>
        {headerActions}
      </div>
      <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto p-px">
        {items.map((item) => (
          <FilterChip key={item.key} active={selected.has(item.key)} onClick={() => onToggle(item.key)}>
            {item.label}
          </FilterChip>
        ))}
      </div>
    </div>
  );
}

function BulkToggleButtons({ onSelectAll, onDeselectAll }: { onSelectAll: () => void; onDeselectAll: () => void }) {
  return (
    <div className="flex shrink-0 gap-1">
      <Button variant="quiet" size="sm" onClick={onSelectAll}>Όλοι</Button>
      <Button variant="quiet" size="sm" onClick={onDeselectAll}>Κανένας</Button>
    </div>
  );
}

export default function SkuModalFiltersPanel({ facets, filters, onChange, open, onToggle }: Props) {
  const activeCount = countActiveSkuModalFilters(filters);

  const toggleInSet = <T extends string>(set: Set<T>, value: T): Set<T> => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  const customerItems = useMemo(
    () => facets.customers.map((c) => ({ key: c.id, label: c.name })),
    [facets.customers],
  );

  const sellerItems = useMemo(
    () => facets.sellers.map((s) => ({ key: s.id, label: s.name })),
    [facets.sellers],
  );

  const collectionItems = useMemo(
    () => facets.collections.map((c) => ({
      key: c.key || (c.id === null ? 'none' : String(c.id)),
      label: c.name,
    })),
    [facets.collections],
  );

  const genderItems = useMemo(
    () => facets.genders.map((g) => ({ key: g.id, label: g.label })),
    [facets.genders],
  );

  const allCustomerKeys = useMemo(() => new Set(customerItems.map((c) => c.key)), [customerItems]);

  return (
    <div
      className={`border-b border-slate-200 bg-white ${
        open ? 'flex min-h-0 max-h-[min(42vh,24rem)] flex-col overflow-hidden' : 'shrink-0'
      }`}
    >
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full shrink-0 items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors hover:bg-slate-50"
      >
        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-800">
          <Filter size={16} className={activeCount > 0 ? 'shrink-0 text-laurel-600' : 'shrink-0 text-slate-500'} aria-hidden />
          Φίλτρα
          {activeCount > 0 ? (
            <span className="font-medium tabular-nums text-laurel-700">{formatNumber(activeCount)} ενεργά</span>
          ) : (
            <span className="hidden truncate text-xs font-normal text-slate-500 sm:inline">πελάτες, πλασιέ, κατηγορία, συλλογή…</span>
          )}
        </span>
        <ChevronDown size={16} className={`shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain border-t border-slate-100 px-4 pb-3 pt-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500">
              Επιλέξτε τιμές για περιορισμό. Χωρίς επιλογή = όλα.
            </p>
            <Button variant="quiet" size="sm" icon={RotateCcw} onClick={() => onChange(createEmptySkuModalFilters())} disabled={activeCount === 0}>
              Καθαρισμός
            </Button>
          </div>

          <FilterGroup
            title="Πελάτες"
            items={customerItems}
            selected={filters.customers as Set<string>}
            onToggle={(key) => onChange({ ...filters, customers: toggleInSet(filters.customers, key) })}
            headerActions={customerItems.length > 0 ? (
              <BulkToggleButtons
                onSelectAll={() => onChange({ ...filters, customers: new Set(allCustomerKeys) })}
                onDeselectAll={() => onChange({ ...filters, customers: new Set() })}
              />
            ) : undefined}
          />

          <FilterGroup
            title="Περιοχές / Ετικέτες"
            items={facets.tags.map((t) => ({ key: t, label: t }))}
            selected={filters.tags}
            onToggle={(key) => onChange({ ...filters, tags: toggleInSet(filters.tags, key) })}
          />

          <FilterGroup
            title="Πλασιέδες"
            items={sellerItems}
            selected={filters.sellers as Set<string>}
            onToggle={(key) => onChange({ ...filters, sellers: toggleInSet(filters.sellers, key) })}
          />

          <FilterGroup
            title="Κατηγορία"
            items={facets.categories.map((c) => ({ key: c, label: c }))}
            selected={filters.categories}
            onToggle={(key) => onChange({ ...filters, categories: toggleInSet(filters.categories, key) })}
          />

          <FilterGroup title="Θέμα" items={(facets.themes || []).map(theme => ({ key: theme.id, label: theme.label }))} selected={filters.themes || new Set()} onToggle={key => onChange({ ...filters, themes: toggleInSet(filters.themes || new Set(), key) })} />

          <FilterGroup
            title="Συλλογή"
            items={collectionItems}
            selected={filters.collections}
            onToggle={(key) => onChange({ ...filters, collections: toggleInSet(filters.collections, key) })}
          />

          <FilterGroup
            title="Φινίρισμα"
            items={facets.finishes.map((f) => ({ key: f, label: f }))}
            selected={filters.finishes}
            onToggle={(key) => onChange({ ...filters, finishes: toggleInSet(filters.finishes, key) })}
          />

          <FilterGroup
            title="Φύλο"
            items={genderItems}
            selected={filters.genders as unknown as Set<string>}
            onToggle={(key) => onChange({
              ...filters,
              genders: toggleInSet(filters.genders, key as Gender),
            })}
          />
        </div>
      )}
    </div>
  );
}
