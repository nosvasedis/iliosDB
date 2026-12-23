import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Palette } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { normalizedIncludes } from '../../utils/greekSearch';
import { OrderStatus } from '../../types';
import { getTagColor, TAG_PALETTE_LENGTH, TAG_PALETTE_PREVIEW } from '../../features/orders/tagColors';
import { getOrderStatusLabel } from '../../features/orders/statusPresentation';
import { Button, FilterChip, INPUT, SearchField, SegmentedControl } from '../ui/kit';

export interface OrderFilters {
  statuses: Set<OrderStatus>;
  datePreset: 'all' | 'today' | 'week' | 'month' | 'custom';
  dateFrom: string | null;
  dateTo: string | null;
  sellers: Set<string>;
  tags: Set<string>;
  tagLogic: 'AND' | 'OR';
}

export const DEFAULT_FILTERS: OrderFilters = {
  statuses: new Set(),
  datePreset: 'all',
  dateFrom: null,
  dateTo: null,
  sellers: new Set(),
  tags: new Set(),
  tagLogic: 'AND',
};

export function countActiveFilters(f: OrderFilters): number {
  let count = 0;
  if (f.statuses.size > 0) count += f.statuses.size;
  if (f.datePreset !== 'all') count += 1;
  if (f.sellers.size > 0) count += f.sellers.size;
  if (f.tags.size > 0) count += f.tags.size;
  return count;
}

export function withDatePreset(filters: OrderFilters, preset: OrderFilters['datePreset']): OrderFilters {
  return {
    ...filters,
    datePreset: preset,
    dateFrom: preset === 'custom' ? (filters.dateFrom ?? '') : null,
    dateTo: preset === 'custom' ? (filters.dateTo ?? '') : null,
  };
}

interface OrdersFilterPanelProps {
  allTags: string[];
  allSellers: string[];
  filters: OrderFilters;
  onChange: (f: OrderFilters) => void;
  tagColorOverrides: Record<string, number>;
  onChangeTagColor: (tag: string, paletteIndex: number) => void;
  /** `panel`: framed strip of two rows under the desktop toolbar; long lists open as searchable menus. `embedded`: form only (mobile sheet). */
  variant?: 'panel' | 'embedded';
  /** Show tag palette button without hover (touch devices) */
  alwaysShowTagPalette?: boolean;
  /** The parent already offers the period (toolbar): only the custom from/to dates are shown here. */
  hideDatePresets?: boolean;
}

const ALL_STATUSES: OrderStatus[] = [
  OrderStatus.Pending,
  OrderStatus.InProduction,
  OrderStatus.Ready,
  OrderStatus.PartiallyDelivered,
  OrderStatus.Delivered,
  OrderStatus.Cancelled,
];

const STATUS_DOT: Record<OrderStatus, string> = {
  [OrderStatus.Pending]: 'bg-slate-400',
  [OrderStatus.InProduction]: 'bg-sky-600',
  [OrderStatus.Ready]: 'bg-emerald-600',
  [OrderStatus.PartiallyDelivered]: 'bg-amber-500',
  [OrderStatus.Delivered]: 'bg-emerald-800',
  [OrderStatus.Cancelled]: 'bg-red-600',
};

export const DATE_PRESETS: Array<{ id: OrderFilters['datePreset']; label: string }> = [
  { id: 'all', label: 'Όλες' },
  { id: 'today', label: 'Σήμερα' },
  { id: 'week', label: 'Εβδομάδα' },
  { id: 'month', label: 'Μήνας' },
  { id: 'custom', label: 'Προσαρμοσμένη' },
];

const TAG_LOGIC_OPTIONS: Array<{ value: 'AND' | 'OR'; label: string }> = [
  { value: 'AND', label: 'Με όλες' },
  { value: 'OR', label: 'Με κάποια' },
];

const TAG_LOGIC_HINT = {
  AND: 'Παραγγελίες που έχουν όλες τις επιλεγμένες ετικέτες.',
  OR: 'Παραγγελίες που έχουν τουλάχιστον μία από τις επιλεγμένες ετικέτες.',
} as const;

/** Tags shown on a phone before "show more". */
const TAG_PREVIEW_COUNT = 10;

export function OrdersFilterPanel({
  allTags,
  allSellers,
  filters,
  onChange,
  tagColorOverrides,
  onChangeTagColor,
  variant = 'panel',
  alwaysShowTagPalette = false,
  hideDatePresets = false,
}: OrdersFilterPanelProps) {
  const [pickerState, setPickerState] = useState<{ tag: string; x: number; y: number } | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  // Close picker when clicking outside
  useEffect(() => {
    if (!pickerState) return;
    const handler = (e: MouseEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerState(null);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [pickerState]);

  // Reposition picker on scroll/resize
  useEffect(() => {
    if (!pickerState) return;
    const close = () => setPickerState(null);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [pickerState]);

  const openPicker = useCallback((tag: string, btn: HTMLButtonElement) => {
    const rect = btn.getBoundingClientRect();
    setPickerState({ tag, x: Math.max(8, Math.min(rect.left, window.innerWidth - 200)), y: rect.bottom + 6 });
  }, []);

  const toggleStatus = (s: OrderStatus) => {
    const next = new Set(filters.statuses);
    if (next.has(s)) next.delete(s); else next.add(s);
    onChange({ ...filters, statuses: next });
  };

  const setDatePreset = (preset: OrderFilters['datePreset']) => onChange(withDatePreset(filters, preset));

  const toggleSeller = (seller: string) => {
    const next = new Set(filters.sellers);
    if (next.has(seller)) next.delete(seller); else next.add(seller);
    onChange({ ...filters, sellers: next });
  };

  const toggleTag = (tag: string) => {
    const next = new Set(filters.tags);
    if (next.has(tag)) next.delete(tag); else next.add(tag);
    onChange({ ...filters, tags: next });
  };

  const setTagLogic = (logic: 'AND' | 'OR') => onChange({ ...filters, tagLogic: logic });

  const [showAllTags, setShowAllTags] = useState(false);

  const embedded = variant === 'embedded';
  // Phones get taller targets; the desktop panel stays dense.
  const chip = embedded ? 'h-10 px-3.5' : '';

  // A selected tag is never hidden behind "show more".
  const shownTags = showAllTags ? allTags : allTags.filter((tag, index) => index < TAG_PREVIEW_COUNT || filters.tags.has(tag));

  const togglePicker = (tag: string, button: HTMLButtonElement) => {
    if (pickerState?.tag === tag) setPickerState(null);
    else openPicker(tag, button);
  };

  const customDates = filters.datePreset === 'custom' && (
    <div className={`flex items-center gap-2 ${embedded ? 'w-full max-w-sm' : 'w-80'}`}>
      <input
        type="date"
        aria-label="Από"
        value={filters.dateFrom ?? ''}
        onChange={e => onChange({ ...filters, dateFrom: e.target.value || null })}
        className={`min-w-0 flex-1 max-md:text-base ${INPUT}`}
      />
      <span className="shrink-0 text-sm text-slate-500">έως</span>
      <input
        type="date"
        aria-label="Έως"
        value={filters.dateTo ?? ''}
        onChange={e => onChange({ ...filters, dateTo: e.target.value || null })}
        className={`min-w-0 flex-1 max-md:text-base ${INPUT}`}
      />
    </div>
  );

  const desktopPanel = (
    <div className="relative z-30 space-y-3 rounded-2xl border border-slate-200 bg-white p-3">
      <div role="group" aria-label="Κατάσταση" className="flex flex-wrap items-center gap-1.5">
        {ALL_STATUSES.map(s => (
          <FilterChip key={s} active={filters.statuses.has(s)} onClick={() => toggleStatus(s)} dot={STATUS_DOT[s]} className="px-2.5!">
            {getOrderStatusLabel(s)}
          </FilterChip>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {!hideDatePresets && (
          <SegmentedControl label="Ημερομηνία" size="sm" value={filters.datePreset} options={DATE_PRESETS.map(({ id, label }) => ({ value: id, label }))} onChange={setDatePreset} />
        )}
        {customDates}
        {allSellers.length > 0 && (
          <FacetMenu label="Πλασιέ" options={allSellers} selected={filters.sellers} onToggle={toggleSeller} />
        )}
        {allTags.length > 0 && (
          <>
            <FacetMenu
              label="Ετικέτες"
              options={allTags}
              selected={filters.tags}
              onToggle={toggleTag}
              onClear={() => onChange({ ...filters, tags: new Set() })}
              dotOf={tag => getTagColor(tag, tagColorOverrides).activeBg}
              onPickColor={togglePicker}
              colorPickerTag={pickerState?.tag}
            />
            <SegmentedControl value={filters.tagLogic} options={TAG_LOGIC_OPTIONS} onChange={setTagLogic} label="Συνδυασμός ετικετών" size="sm" />
            {filters.tags.size > 1 && <span className="text-xs text-slate-500">{TAG_LOGIC_HINT[filters.tagLogic]}</span>}
          </>
        )}
      </div>
    </div>
  );

  const embeddedForm = (
    <div className="space-y-5 px-4 pb-4 pt-1">
      <FilterSection label="Κατάσταση">
        {ALL_STATUSES.map(s => (
          <FilterChip key={s} active={filters.statuses.has(s)} onClick={() => toggleStatus(s)} dot={STATUS_DOT[s]} className={chip}>
            {getOrderStatusLabel(s)}
          </FilterChip>
        ))}
      </FilterSection>

      {(!hideDatePresets || filters.datePreset === 'custom') && (
        <FilterSection label="Ημερομηνία">
          {!hideDatePresets && DATE_PRESETS.map(preset => (
            <FilterChip key={preset.id} active={filters.datePreset === preset.id} onClick={() => setDatePreset(preset.id)} className={chip}>
              {preset.label}
            </FilterChip>
          ))}
          {customDates}
        </FilterSection>
      )}

      {allSellers.length > 0 && (
        <FilterSection label="Πλασιέ">
          {allSellers.map(seller => (
            <FilterChip key={seller} active={filters.sellers.has(seller)} onClick={() => toggleSeller(seller)} className={chip}>
              {seller}
            </FilterChip>
          ))}
        </FilterSection>
      )}

      {allTags.length > 0 && (
        <FilterSection
          label="Ετικέτες"
          aside={(
            <span className="flex items-center gap-1">
              {filters.tags.size > 0 && (
                <Button variant="quiet" size="sm" onClick={() => onChange({ ...filters, tags: new Set() })}>Καθαρισμός</Button>
              )}
              <SegmentedControl value={filters.tagLogic} options={TAG_LOGIC_OPTIONS} onChange={setTagLogic} label="Συνδυασμός ετικετών" size="sm" />
            </span>
          )}
          hint={filters.tags.size > 1 ? TAG_LOGIC_HINT[filters.tagLogic] : undefined}
        >
          {shownTags.map(tag => {
            const active = filters.tags.has(tag);
            const c = getTagColor(tag, tagColorOverrides);
            const isPickerOpen = pickerState?.tag === tag;
            return (
              <span
                key={tag}
                className={`group inline-flex items-center rounded-full border text-xs font-semibold transition-colors ${embedded ? 'h-10' : 'h-8'} ${
                  active ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <button
                  type="button"
                  aria-pressed={active}
                  onClick={() => toggleTag(tag)}
                  className="flex h-full items-center gap-1.5 whitespace-nowrap pl-3 pr-1"
                >
                  <span className={`h-2 w-2 rounded-full ${c.activeBg}`} aria-hidden />
                  {tag}
                </button>
                <button
                  type="button"
                  onClick={e => {
                    e.stopPropagation();
                    togglePicker(tag, e.currentTarget);
                  }}
                  title="Αλλαγή χρώματος"
                  aria-label={`Αλλαγή χρώματος ετικέτας ${tag}`}
                  aria-expanded={isPickerOpen}
                  className={`grid h-full w-7 place-items-center rounded-full pr-1 transition-opacity ${alwaysShowTagPalette || isPickerOpen ? 'opacity-70' : 'opacity-0 focus-visible:opacity-100 group-hover:opacity-70'}`}
                >
                  <Palette size={13} aria-hidden />
                </button>
              </span>
            );
          })}
          {allTags.length > TAG_PREVIEW_COUNT && (
            <Button variant="quiet" size="sm" aria-expanded={showAllTags} onClick={() => setShowAllTags(open => !open)} className="h-10!">
              {showAllTags ? 'Λιγότερες' : `Όλες οι ετικέτες (${formatNumber(allTags.length)})`}
            </Button>
          )}
        </FilterSection>
      )}
    </div>
  );

  return (
    <>
    {embedded ? embeddedForm : desktopPanel}

    {/* Colour picker portal: rendered at document.body to escape overflow:hidden */}
    {pickerState && createPortal(
      <div
        ref={pickerRef}
        data-tag-color-picker
        style={{ position: 'fixed', left: pickerState.x, top: pickerState.y, zIndex: 9999 }}
        className="flex w-48 flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-white p-3 shadow-xl"
        onMouseDown={e => e.stopPropagation()}
      >
        <p className="mb-0.5 w-full text-xs font-semibold text-slate-500">Χρώμα ετικέτας</p>
        {Array.from({ length: TAG_PALETTE_LENGTH }, (_, i) => (
          <button
            key={i}
            type="button"
            onClick={() => { onChangeTagColor(pickerState.tag, i); setPickerState(null); }}
            className={`h-6 w-6 rounded-full border-2 transition-shadow hover:ring-2 hover:ring-slate-300 ${TAG_PALETTE_PREVIEW[i]} ${
              (tagColorOverrides[pickerState.tag] === i) ||
              (tagColorOverrides[pickerState.tag] === undefined && getDeterministicIndex(pickerState.tag) === i)
                ? 'border-white ring-2 ring-slate-900'
                : 'border-white'
            }`}
            title={`Χρώμα ${formatNumber(i + 1)}`}
            aria-label={`Χρώμα ${formatNumber(i + 1)}`}
          />
        ))}
      </div>,
      document.body
    )}
    </>
  );
}

/** Returns the deterministic palette index for a tag (mirrors getDeterministicTagColor logic). */
function getDeterministicIndex(tag: string): number {
  let hash = 0;
  for (let i = 0; i < tag.length; i += 1) {
    hash = (hash * 31 + tag.charCodeAt(i)) >>> 0;
  }
  return hash % TAG_PALETTE_LENGTH;
}

function FilterSection({ label, aside, hint, children }: { label: string; aside?: React.ReactNode; hint?: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={label} className="min-w-0">
      <div className="mb-1.5 flex min-h-8 items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-600">{label}</span>
        {aside}
      </div>
      <div className="flex flex-wrap gap-1.5">{children}</div>
      {hint ? <p className="mt-1.5 text-xs text-slate-500">{hint}</p> : null}
    </div>
  );
}

/** A long list of choices behind one button: search on top, check rows below. */
function FacetMenu({ label, options, selected, onToggle, onClear, dotOf, onPickColor, colorPickerTag }: {
  label: string;
  options: string[];
  selected: Set<string>;
  onToggle: (option: string) => void;
  onClear?: () => void;
  /** Class of the colour dot of an option. */
  dotOf?: (option: string) => string;
  onPickColor?: (option: string, button: HTMLButtonElement) => void;
  colorPickerTag?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = () => { setOpen(false); setQuery(''); };

  useEscapeToClose(() => { close(); buttonRef.current?.focus(); }, !open);
  useEffect(() => {
    if (!open) return undefined;
    const handler = (event: MouseEvent) => {
      const target = event.target as Element;
      // The colour picker is drawn outside this menu but belongs to it.
      if (rootRef.current?.contains(target) || target.closest?.('[data-tag-color-picker]')) return;
      setOpen(false);
      setQuery('');
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const matches = query.trim() ? options.filter(option => normalizedIncludes(option, query)) : options;

  return (
    <div ref={rootRef} className="relative">
      <Button ref={buttonRef} size="sm" aria-expanded={open} aria-haspopup="true" onClick={() => (open ? close() : setOpen(true))} className={open ? 'bg-slate-100!' : ''}>
        {label}
        {selected.size > 0 && <span className="rounded-md bg-laurel-100 px-1.5 tabular-nums text-laurel-700">{formatNumber(selected.size)}</span>}
        <ChevronDown size={14} className={`text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </Button>
      {open && (
        <div role="group" aria-label={label} className="absolute left-0 top-full z-40 mt-1.5 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl">
          <div className="flex items-center gap-1 border-b border-slate-100 p-2">
            <SearchField autoFocus value={query} onChange={setQuery} label={`Αναζήτηση: ${label}`} placeholder="Αναζήτηση..." className="flex-1" />
            {onClear && selected.size > 0 && <Button variant="quiet" size="sm" onClick={onClear}>Καθαρισμός</Button>}
          </div>
          <div className="max-h-72 overflow-y-auto py-1">
            {matches.length === 0 && <p className="px-3 py-3 text-sm text-slate-500">Δεν βρέθηκε αποτέλεσμα.</p>}
            {matches.map(option => {
              const checked = selected.has(option);
              return (
                <div key={option} className="group flex items-center pr-2 hover:bg-slate-50">
                  <button type="button" role="checkbox" aria-checked={checked} onClick={() => onToggle(option)} className="flex min-w-0 flex-1 items-center gap-2.5 px-3 py-2 text-left text-sm text-slate-900">
                    <span className={`grid h-4.5 w-4.5 shrink-0 place-items-center rounded-md border ${checked ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden>
                      {checked && <Check size={12} strokeWidth={3} />}
                    </span>
                    {dotOf && <span className={`h-2 w-2 shrink-0 rounded-full ${dotOf(option)}`} aria-hidden />}
                    <span className="truncate" title={option}>{option}</span>
                  </button>
                  {onPickColor && (
                    <button
                      type="button"
                      onClick={event => onPickColor(option, event.currentTarget)}
                      title="Αλλαγή χρώματος"
                      aria-label={`Αλλαγή χρώματος ετικέτας ${option}`}
                      aria-expanded={colorPickerTag === option}
                      className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-500 transition-opacity hover:bg-slate-200/60 focus-visible:opacity-100 group-hover:opacity-100 ${colorPickerTag === option ? 'opacity-100' : 'opacity-0'}`}
                    >
                      <Palette size={14} aria-hidden />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
