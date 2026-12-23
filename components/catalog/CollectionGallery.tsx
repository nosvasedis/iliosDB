import React, { useState } from 'react';
import { FolderKanban, PackageOpen } from 'lucide-react';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { normalizedIncludes } from '../../utils/greekSearch';
import EmptyState from '../ui/EmptyState';
import { SearchField } from '../shell/PageHeader';

export interface CollectionGalleryItem {
    id: number;
    name: string;
    description?: string | null;
    count: number;
    /** Up to three photographs of its pieces. */
    photos: string[];
}

const Photo = ({ url, eager, className = '' }: { url?: string; eager: boolean; className?: string }) => {
    const [failedUrl, setFailedUrl] = useState<string | null>(null);
    return (
        <span className={`block min-h-0 min-w-0 overflow-hidden bg-white ${className}`}>
            {url && failedUrl !== url
                ? <img src={url} alt="" loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setFailedUrl(url)} className="h-full w-full object-cover transition-[scale] duration-700 ease-out lg:group-hover:scale-[1.06]" />
                : <span className="grid h-full w-full place-items-center text-slate-300"><FolderKanban size={24} strokeWidth={1.5} aria-hidden /></span>}
        </span>
    );
};

/** Collections as small arrangements of their own pieces, for the seller and the store. */
export default function CollectionGallery({ items, note, onSelect }: { items: CollectionGalleryItem[]; note?: string; onSelect: (id: number) => void }) {
    const [filter, setFilter] = useState('');
    const shown = items.filter((item) => normalizedIncludes(item.name, filter.trim()));
    return (
        <div className="custom-scrollbar h-full overflow-y-auto overscroll-contain bg-slate-50">
            <header className="flex flex-col gap-3 px-3 pb-4 pt-[max(0.625rem,env(safe-area-inset-top,0px))] min-[400px]:px-4 lg:flex-row lg:items-center lg:justify-between lg:px-1 lg:pt-1">
                <div>
                    <h1 className="font-display text-2xl font-bold leading-tight text-slate-900">Συλλογές</h1>
                    <p className="text-xs text-slate-500">{formatCount(items.length, 'συλλογή', 'συλλογές')}{note ? ` · ${note}` : ''}</p>
                </div>
                {items.length > 6 ? <div className="flex lg:w-80"><SearchField value={filter} onChange={setFilter} placeholder="Αναζήτηση συλλογής…" /></div> : null}
            </header>
            {shown.length === 0 ? (
                <EmptyState icon={PackageOpen} variant="plain" title={items.length === 0 ? 'Δεν υπάρχουν συλλογές.' : 'Καμία συλλογή δεν ταιριάζει.'} />
            ) : (
                <div className="grid grid-cols-1 gap-x-5 gap-y-7 px-3 pb-8 min-[400px]:px-4 sm:grid-cols-2 lg:px-1 xl:grid-cols-3 2xl:grid-cols-4">
                    {shown.map((item, index) => {
                        const [first, second, third] = item.photos;
                        return (
                            <button key={item.id} type="button" onClick={() => onSelect(item.id)} style={{ animationDelay: `${Math.min(index, 10) * 40}ms` }} className="ilios-card-enter group min-w-0 rounded-3xl text-left outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-600 focus-visible:ring-offset-4">
                                <span className="grid aspect-[3/2] w-full gap-1 overflow-hidden rounded-3xl transition-[box-shadow,scale] duration-300 group-active:scale-[0.98] lg:group-hover:shadow-[0_18px_40px_-18px_rgb(36_49_26/0.4)]" style={{ gridTemplateColumns: second ? '2fr 1fr' : '1fr', gridTemplateRows: third ? '1fr 1fr' : '1fr' }}>
                                    <Photo url={first} eager={index < 4} className={third ? 'row-span-2' : ''} />
                                    {second ? <Photo url={second} eager={index < 4} /> : null}
                                    {third ? <Photo url={third} eager={index < 4} /> : null}
                                </span>
                                <span className="mt-3 flex items-baseline justify-between gap-3 px-1">
                                    <span className="min-w-0 truncate font-display text-lg font-bold leading-tight text-slate-900">{item.name}</span>
                                    <span className="shrink-0 text-sm tabular-nums text-slate-500">{formatNumber(item.count)} {item.count === 1 ? 'είδος' : 'είδη'}</span>
                                </span>
                                {item.description ? <span className="mt-1 line-clamp-2 px-1 text-sm leading-snug text-slate-500">{item.description}</span> : null}
                            </button>
                        );
                    })}
                </div>
            )}
        </div>
    );
}
