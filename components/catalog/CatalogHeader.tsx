import React, { useCallback, useMemo, useState } from 'react';
import { Grid2x2, Grid3x3, LayoutGrid, SlidersHorizontal } from 'lucide-react';
import { Gender } from '../../types';
import { formatNumber } from '../../utils/numberFormat';
import { ScanButton, SearchField } from '../shell/PageHeader';
import { useViewport } from '../shell/viewport';
import { getCategoryGroup } from './catalogUi';

const DENSITY_KEY = 'ilios-catalog-dense';

/** Big photos or many codes at once; each device remembers its own. */
export function useCatalogDensity(): [boolean, () => void] {
    const [dense, setDense] = useState(() => { try { return localStorage.getItem(DENSITY_KEY) === '1'; } catch { return false; } });
    const toggle = useCallback(() => setDense((was) => {
        try { localStorage.setItem(DENSITY_KEY, was ? '0' : '1'); } catch { /* private mode: only this visit */ }
        return !was;
    }), []);
    return [dense, toggle];
}

export interface CategoryTile { group: string; count: number; imageUrl?: string | null }
export type GenderChoice = 'All' | Gender;
export interface CatalogSections {
    gender: GenderChoice;
    genders: Array<{ value: GenderChoice; label: string; count: number }>;
    onGender: (gender: GenderChoice) => void;
    tiles: CategoryTile[];
    total: number;
    group: string;
    onGroup: (group: string) => void;
}

const GENDERS: Array<{ value: GenderChoice; label: string }> = [
    { value: 'All', label: 'Όλα' }, { value: Gender.Women, label: 'Γυναικεία' }, { value: Gender.Men, label: 'Ανδρικά' }, { value: Gender.Unisex, label: 'Unisex' },
];

interface Sectioned { category?: string | null; gender: Gender; image_url?: string | null; created_at?: string }

/**
 * First who it is for, then what it is. `matching` holds everything the other filters let through, so each
 * section says how much waits in it; only kinds that exist for the chosen gender are offered, each with a
 * photograph of a piece for that gender.
 */
export function useCatalogSections<T extends Sectioned>({ all, matching, gender, applied, group, onGender, onGroup }: {
    all: readonly T[];
    matching: readonly T[];
    gender: GenderChoice;
    group: string;
    /** The choices the list already shows; typing and taps run a step ahead of it. */
    applied: { gender: GenderChoice; group: string };
    onGender: (gender: GenderChoice) => void;
    onGroup: (group: string) => void;
}): { products: T[]; sections: CatalogSections } {
    const covers = useMemo(() => {
        const newest = new Map<string, T>();
        all.forEach((product) => {
            if (gender !== 'All' && product.gender !== gender) return;
            const kind = getCategoryGroup(product.category || '');
            const held = newest.get(kind);
            if (!held || (product.image_url && (!held.image_url || (product.created_at || '') > (held.created_at || '')))) newest.set(kind, product);
        });
        return newest;
    }, [all, gender]);
    const shown = useMemo(() => (applied.gender === 'All' ? [...matching] : matching.filter((product) => product.gender === applied.gender)), [matching, applied.gender]);
    const products = useMemo(() => (applied.group === 'All' ? shown : shown.filter((product) => getCategoryGroup(product.category || '') === applied.group)), [shown, applied.group]);
    const { tiles, genders } = useMemo(() => {
        const kinds = new Map<string, number>();
        const people = new Map<GenderChoice, number>([['All', matching.length]]);
        shown.forEach((product) => { const kind = getCategoryGroup(product.category || ''); kinds.set(kind, (kinds.get(kind) || 0) + 1); });
        matching.forEach((product) => people.set(product.gender, (people.get(product.gender) || 0) + 1));
        return {
            // The fullest kinds first: that is where most people are heading.
            tiles: [...covers].map(([kind, cover]) => ({ group: kind, count: kinds.get(kind) || 0, imageUrl: cover.image_url }))
                .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group, 'el')),
            genders: GENDERS.map((item) => ({ ...item, count: people.get(item.value) || 0 })),
        };
    }, [covers, shown, matching]);

    const chooseGender = (next: GenderChoice) => {
        onGender(next);
        // A kind that does not exist for the new choice would leave an empty page.
        if (group !== 'All' && next !== 'All' && !all.some((product) => product.gender === next && getCategoryGroup(product.category || '') === group)) onGroup('All');
    };
    return { products, sections: { gender, genders, onGender: chooseGender, tiles, total: shown.length, group, onGroup } };
}

function GenderTabs({ value, options, onChange }: { value: GenderChoice; options: CatalogSections['genders']; onChange: (gender: GenderChoice) => void }) {
    const at = Math.max(0, options.findIndex((option) => option.value === value));
    return (
        <div role="group" aria-label="Για ποιον" className="relative grid grid-cols-4 rounded-2xl bg-slate-200/70 p-1 lg:w-[34rem]">
            <span aria-hidden className="absolute inset-y-1 left-1 w-[calc(25%-0.125rem)] rounded-xl bg-white shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none" style={{ transform: `translateX(${at * 100}%)` }} />
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    aria-pressed={option.value === value}
                    onClick={() => onChange(option.value)}
                    className={`relative flex h-11 min-w-0 items-center justify-center gap-2 rounded-xl px-1 text-sm font-semibold outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-laurel-600 lg:h-10 ${option.value === value ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'}`}
                >
                    <span className="truncate">{option.label}</span>
                    <span className="hidden text-xs font-medium tabular-nums text-slate-500 sm:inline">{formatNumber(option.count)}</span>
                </button>
            ))}
        </div>
    );
}

function CategoryRail({ tiles, total, group: value, onGroup: onChange }: CatalogSections) {
    return (
        <div role="group" aria-label="Κατηγορίες" className="ilios-no-scrollbar -mx-3 flex gap-1 overflow-x-auto px-3 pb-1 pt-3 min-[400px]:-mx-4 min-[400px]:px-4 lg:mx-0 lg:gap-2 lg:px-0">
            {[{ group: 'All', count: total, imageUrl: null } as CategoryTile, ...tiles].map((tile) => {
                const active = tile.group === value;
                return (
                    <button
                        key={tile.group}
                        type="button"
                        aria-pressed={active}
                        disabled={!active && tile.count === 0}
                        onClick={(event) => {
                            onChange(active ? 'All' : tile.group);
                            event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
                        }}
                        className="group/tile flex w-19 shrink-0 flex-col items-center gap-1.5 rounded-2xl py-0.5 text-center outline-hidden transition-opacity disabled:opacity-35 lg:w-22"
                    >
                        <span className={`grid h-14 w-14 place-items-center overflow-hidden rounded-full bg-white text-slate-500 transition-[box-shadow,scale] duration-300 ease-out group-active/tile:scale-95 group-focus-visible/tile:shadow-[0_0_0_2px_var(--color-laurel-600)] lg:h-16 lg:w-16 ${active ? 'shadow-[0_0_0_2px_var(--color-slate-50),0_0_0_4px_var(--color-laurel-600)]' : 'lg:group-hover/tile:scale-105'}`}>
                            {tile.imageUrl
                                ? <img src={tile.imageUrl} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                                : tile.group === 'All' ? <LayoutGrid size={22} strokeWidth={1.75} aria-hidden /> : <span className="font-display text-xl">{tile.group.slice(0, 1)}</span>}
                        </span>
                        <span className={`w-full truncate text-xs leading-tight ${active ? 'font-semibold text-slate-900' : 'font-medium text-slate-600'}`}>{tile.group === 'All' ? 'Όλα' : tile.group}</span>
                        <span className="-mt-1 text-[11px] leading-none tabular-nums text-slate-500">{formatNumber(tile.count)}</span>
                    </button>
                );
            })}
        </div>
    );
}

interface Props {
    title: string;
    count: number;
    note?: string;
    leading?: React.ReactNode;
    description?: string | null;
    search: string;
    onSearch: (value: string) => void;
    placeholder?: string;
    onScan?: () => void;
    filters?: { count: number; open: boolean; onToggle: () => void };
    dense: boolean;
    onDensity: () => void;
    sections?: CatalogSections;
    /** One-tap filters and the ones that are on. */
    quick?: React.ReactNode;
    folded: boolean;
}

const TOOL = 'relative grid h-11 w-11 shrink-0 place-items-center rounded-xl outline-hidden transition-[background-color,color,scale] active:scale-95 focus-visible:ring-2 focus-visible:ring-laurel-600';

/** Top of every catalogue screen. Scrolling down leaves only the search; scrolling up brings the rest back. */
export default function CatalogHeader({ title, count, note, leading, description, search, onSearch, placeholder, onScan, filters, dense, onDensity, sections, quick, folded }: Props) {
    const { isDesktop } = useViewport();
    const heading = (
        <div className="flex min-w-0 items-center gap-2 lg:w-60 lg:shrink-0 xl:w-72">
            {leading}
            <div className="min-w-0 flex-1">
                <h1 className="truncate font-display text-2xl font-bold leading-tight text-slate-900">{title}</h1>
                <p className="truncate text-xs text-slate-500" aria-live="polite"><span key={count} className="ilios-value-in font-semibold tabular-nums text-slate-700">{formatNumber(count)}</span> {count === 1 ? 'κωδικός' : 'κωδικοί'}{note ? ` · ${note}` : ''}</p>
            </div>
        </div>
    );
    return (
        <header className={`bg-slate-50/95 px-3 pb-2.5 pt-[max(0.625rem,env(safe-area-inset-top,0px))] backdrop-blur-xl transition-shadow duration-300 min-[400px]:px-4 lg:px-1 lg:pt-1 ${folded ? 'shadow-[0_1px_0_0_var(--color-slate-200),0_12px_24px_-20px_rgb(36_49_26/0.4)]' : ''}`}>
            <div className="ilios-fold lg:hidden" data-folded={folded}><div><div className="pb-2.5">{heading}</div></div></div>
            <div className="flex items-center gap-2 lg:gap-4">
                <div className="hidden lg:block">{heading}</div>
                <SearchField value={search} onChange={onSearch} placeholder={placeholder ?? (isDesktop ? 'Π.χ. δαχτυλίδι επίχρυσο έως 50' : 'Κωδικός ή είδος…')} trailing={onScan ? <ScanButton onClick={onScan} /> : undefined} />
                <div className="flex shrink-0 gap-1">
                    <button type="button" onClick={onDensity} aria-label={dense ? 'Μεγαλύτερες φωτογραφίες' : 'Περισσότερα ανά σειρά'} title={dense ? 'Μεγαλύτερες φωτογραφίες' : 'Περισσότερα ανά σειρά'} className={`${TOOL} text-slate-600 hover:bg-slate-200/60 hover:text-slate-900`}>
                        {dense ? <Grid2x2 size={19} aria-hidden /> : <Grid3x3 size={19} aria-hidden />}
                    </button>
                    {filters ? (
                        <button type="button" onClick={filters.onToggle} aria-expanded={filters.open} aria-label="Φίλτρα" title="Φίλτρα" className={`${TOOL} ${filters.open || filters.count > 0 ? 'bg-laurel-100 text-laurel-800' : 'text-slate-600 hover:bg-slate-200/60 hover:text-slate-900'}`}>
                            <SlidersHorizontal size={19} aria-hidden />
                            {filters.count > 0 ? <span className="absolute -right-0.5 -top-0.5 grid h-4.5 min-w-4.5 place-items-center rounded-full bg-laurel-600 px-1 text-[11px] font-semibold leading-none tabular-nums text-white">{filters.count}</span> : null}
                        </button>
                    ) : null}
                </div>
            </div>
            {description || sections || quick ? (
                <div className="ilios-fold" data-folded={folded}>
                    <div className="-mx-3 px-3 min-[400px]:-mx-4 min-[400px]:px-4 lg:-mx-1 lg:px-1">
                        {description ? <p title={description} className="line-clamp-2 max-w-3xl pt-2.5 text-sm text-slate-600">{description}</p> : null}
                        {sections ? <><div className="pt-3"><GenderTabs value={sections.gender} options={sections.genders} onChange={sections.onGender} /></div><CategoryRail {...sections} /></> : null}
                        {quick ? <div className="ilios-no-scrollbar -mx-3 flex items-center gap-1.5 overflow-x-auto px-3 pt-2 min-[400px]:-mx-4 min-[400px]:px-4 lg:mx-0 lg:flex-wrap lg:px-0">{quick}</div> : null}
                    </div>
                </div>
            ) : null}
        </header>
    );
}
