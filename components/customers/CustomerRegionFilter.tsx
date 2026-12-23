import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, MapPinOff, X } from 'lucide-react';
import { GREEK_PERIFERIES, GREEK_REGIONAL_UNITS } from '../../features/customers/greekRegions';
import { NO_REGION_KEY, type RegionCounts, type RegionFilterKey } from '../../features/customers/customerLocation';
import { normalizedIncludes } from '../../utils/greekSearch';
import { Button, SearchField } from '../ui/kit';

interface Props {
  counts: RegionCounts;
  selection: RegionFilterKey[];
  onChange: (next: RegionFilterKey[]) => void;
  className?: string;
}

const unitsOf = (periferiaId: string) => GREEK_REGIONAL_UNITS.filter(u => u.periferiaId === periferiaId);

/** Applies a Περιφέρεια / ΠΕ toggle while keeping the selection minimal (whole region ↔ its units). */
export function toggleRegionKey(selection: RegionFilterKey[], key: RegionFilterKey, counts: RegionCounts): RegionFilterKey[] {
  if (key === NO_REGION_KEY || key.startsWith('p:')) {
    const id = key.slice(2);
    const withoutChildren = key === NO_REGION_KEY
      ? selection
      : selection.filter(k => !unitsOf(id).some(u => k === `u:${u.id}`));
    return withoutChildren.includes(key) ? withoutChildren.filter(k => k !== key) : [...withoutChildren, key];
  }

  const unitId = key.slice(2);
  const unitInfo = GREEK_REGIONAL_UNITS.find(u => u.id === unitId);
  if (!unitInfo) return selection;
  const parentKey = `p:${unitInfo.periferiaId}`;
  const siblings = unitsOf(unitInfo.periferiaId).filter(u => (counts.units[u.id] ?? 0) > 0).map(u => `u:${u.id}`);

  if (selection.includes(parentKey)) {
    // Whole region was selected: deselect just this unit.
    return [...selection.filter(k => k !== parentKey), ...siblings.filter(k => k !== key)];
  }
  const next = selection.includes(key) ? selection.filter(k => k !== key) : [...selection, key];
  const allSiblingsSelected = siblings.length > 1 && siblings.every(k => next.includes(k));
  return allSiblingsSelected ? [...next.filter(k => !siblings.includes(k)), parentKey] : next;
}

function Tick({ state }: { state: 'on' | 'off' | 'partial' }) {
  return (
    <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
      state === 'on' ? 'border-laurel-300 bg-laurel-100 text-laurel-800'
        : state === 'partial' ? 'border-laurel-600 bg-white' : 'border-slate-300 bg-white group-hover:border-slate-400'}`}
    >
      {state === 'on' && <Check size={11} strokeWidth={3.5} />}
      {state === 'partial' && <span className="h-0.5 w-2 bg-laurel-600" />}
    </span>
  );
}

export default function CustomerRegionFilter({ counts, selection, onChange, className = '' }: Props) {
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showEmpty, setShowEmpty] = useState(false);

  const total = useMemo(
    () => Object.values(counts.periferia).reduce((a, b) => a + b, 0) + counts.none,
    [counts],
  );

  const regions = useMemo(() => GREEK_PERIFERIES
    .map(p => ({
      ...p,
      count: counts.periferia[p.id] ?? 0,
      units: unitsOf(p.id).map(u => ({ ...u, count: counts.units[u.id] ?? 0 })),
    }))
    .filter(p => showEmpty || p.count > 0 || selection.includes(`p:${p.id}`))
    .filter(p => !query || normalizedIncludes(p.label, query) || p.units.some(u => normalizedIncludes(u.label, query)))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'el')),
  [counts, showEmpty, selection, query]);

  const toggle = (key: RegionFilterKey) => onChange(toggleRegionKey(selection, key, counts));

  return (
    <div className={`flex min-h-0 flex-col ${className}`}>
      <div className="flex min-h-8 items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Περιοχές</h2>
        {selection.length > 0 && <Button size="sm" variant="quiet" icon={X} onClick={() => onChange([])}>Καθαρισμός</Button>}
      </div>

      <SearchField className="mt-2 shrink-0" label="Εύρεση περιοχής" value={query} onChange={setQuery} placeholder="Εύρεση περιοχής…" />

      <div className="custom-scrollbar -mx-2 mt-2 min-h-0 flex-1 overflow-y-auto px-2">
        <button
          type="button"
          aria-pressed={selection.length === 0}
          onClick={() => onChange([])}
          className={`mb-1 flex min-h-11 w-full items-center justify-between rounded-lg px-2 text-sm transition-colors sm:min-h-9 ${selection.length === 0 ? 'bg-laurel-50 font-semibold text-slate-900' : 'font-medium text-slate-600 hover:bg-slate-100'}`}
        >
          Όλες οι περιοχές
          <span className="text-xs tabular-nums text-slate-500">{total}</span>
        </button>

        {regions.map(region => {
          const regionKey = `p:${region.id}`;
          const regionOn = selection.includes(regionKey);
          const someUnits = region.units.some(u => selection.includes(`u:${u.id}`));
          const isOpen = expanded[region.id] ?? (someUnits || Boolean(query));
          const visibleUnits = region.units.filter(u => (showEmpty || u.count > 0 || selection.includes(`u:${u.id}`))
            && (!query || normalizedIncludes(u.label, query) || normalizedIncludes(region.label, query)));
          return (
            <div key={region.id}>
              <div className="flex items-center">
                <button
                  type="button"
                  aria-pressed={regionOn}
                  onClick={() => toggle(regionKey)}
                  className={`group flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2 text-left text-sm transition-colors sm:min-h-9 ${regionOn ? 'bg-laurel-50' : 'hover:bg-slate-100'}`}
                >
                  <Tick state={regionOn ? 'on' : someUnits ? 'partial' : 'off'} />
                  <span className={`min-w-0 flex-1 truncate ${regionOn || someUnits ? 'font-semibold' : 'font-medium'} ${region.count ? 'text-slate-800' : 'text-slate-400'}`} title={region.label}>{region.label}</span>
                  <span className="text-xs tabular-nums text-slate-500">{region.count}</span>
                </button>
                {visibleUnits.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setExpanded(prev => ({ ...prev, [region.id]: !isOpen }))}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 sm:h-9 sm:w-8"
                    aria-expanded={isOpen}
                    aria-label={isOpen ? `Σύμπτυξη: ${region.label}` : `Ανάπτυξη: ${region.label}`}
                  >
                    <ChevronDown size={15} className={`transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                  </button>
                ) : <span className="w-11 shrink-0 sm:w-8" />}
              </div>
              {isOpen && visibleUnits.length > 0 && (
                <div className="mb-1 ml-4 mr-11 border-l border-slate-200 pl-2 sm:mr-8">
                  {visibleUnits.map(u => {
                    const unitOn = regionOn || selection.includes(`u:${u.id}`);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        aria-pressed={unitOn}
                        onClick={() => toggle(`u:${u.id}`)}
                        className="group flex min-h-11 w-full items-center gap-2 rounded-lg px-2 text-left text-xs transition-colors hover:bg-slate-100 sm:min-h-8"
                      >
                        <Tick state={unitOn ? 'on' : 'off'} />
                        <span className={`min-w-0 flex-1 truncate ${u.count ? 'text-slate-700' : 'text-slate-400'}`} title={u.label}>{u.label}</span>
                        <span className="tabular-nums text-slate-500">{u.count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}

        {(counts.none > 0 || selection.includes(NO_REGION_KEY)) && !query && (
          <button
            type="button"
            aria-pressed={selection.includes(NO_REGION_KEY)}
            onClick={() => toggle(NO_REGION_KEY)}
            className={`group mt-1 flex min-h-11 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm transition-colors sm:min-h-9 ${selection.includes(NO_REGION_KEY) ? 'bg-laurel-50' : 'hover:bg-slate-100'}`}
          >
            <Tick state={selection.includes(NO_REGION_KEY) ? 'on' : 'off'} />
            <MapPinOff size={14} className="shrink-0 text-amber-600" />
            <span className="flex-1 font-medium text-slate-700">Χωρίς περιοχή</span>
            <span className="text-xs tabular-nums text-slate-500">{counts.none}</span>
          </button>
        )}

        {regions.length === 0 && <p className="py-6 text-center text-sm text-slate-500">Δεν βρέθηκε περιοχή.</p>}
      </div>

      <Button size="sm" variant="quiet" className="mt-2 w-full" onClick={() => setShowEmpty(v => !v)}>
        {showEmpty ? 'Απόκρυψη κενών περιοχών' : 'Εμφάνιση όλων των περιοχών'}
      </Button>
    </div>
  );
}
