import ProductPhoto from '../products/ProductPhoto';
import React, { useEffect, useState } from 'react';
import { ArrowRight, Building2, Handshake, Image as ImageIcon, Layers, PackagePlus, ShoppingBag, Store, Warehouse as WarehouseIcon, type LucideIcon } from 'lucide-react';
import type { Shelf, ShelfEntry } from '../../features/inventory';
import { formatInventoryInteger, summarizeSizes } from '../../features/inventory';
import { variantLabel } from '../catalog/VariantDot';
import { Button } from '../ui/kit';
import { SkuLabel } from './ui/StockControls';

const FIRST_TILES = 24;

export const PLACE_ICONS: Record<string, LucideIcon> = { all: Layers, wanted: ShoppingBag, customers: Handshake, Central: WarehouseIcon, Showroom: Store, Other: Building2 };

export interface Place {
  id: string;
  name: string;
  quantity: number;
  icon: LucideIcon;
  photos: string[];
  tone?: 'external';
}

/** The places as things to touch: name, pieces and a glimpse of what is there. */
export function PlaceRail({ places, value, onChange }: { places: Place[]; value: string; onChange: (id: string) => void }) {
  return (
    <div role="group" aria-label="Αποθήκη" className="ilios-no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-2.5 overflow-x-auto px-4 py-0.5 sm:mx-0 sm:scroll-px-0 sm:px-0.5">
      {places.map(({ id, name, quantity, icon: Icon, photos, tone }) => {
        const active = id === value;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(id)}
            className={`flex min-w-36 shrink-0 snap-start flex-col gap-3 rounded-2xl p-3 text-left outline-hidden transition-colors focus-visible:ring-2 focus-visible:ring-laurel-500 sm:min-w-44 ${active ? 'bg-laurel-100 ring-1 ring-laurel-300' : 'bg-white hover:bg-slate-100'}`}
          >
            <span className={`flex items-center gap-1.5 whitespace-nowrap text-sm font-medium ${active ? 'text-laurel-800' : 'text-slate-600'}`}>
              <Icon size={15} className="shrink-0" aria-hidden="true" /> {name}
            </span>
            <span className="flex items-end justify-between gap-3">
              <span className={`text-3xl font-semibold leading-none tabular-nums ${quantity === 0 ? 'text-slate-400' : tone === 'external' ? 'text-violet-700' : 'text-slate-900'}`}>{formatInventoryInteger(quantity)}</span>
              <span className="flex -space-x-2.5" aria-hidden="true">
                {photos.map((photo) => (
                  <img key={photo} src={photo} alt="" loading="lazy" className={`h-8 w-8 rounded-full bg-white object-cover ring-2 ${active ? 'ring-laurel-100' : 'ring-white'}`} />
                ))}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}

function StockTile({ entry, external, onOpen }: { entry: ShelfEntry; external: boolean; onOpen: () => void }) {
  const { item, quantity, reserved } = entry;
  const sizes = summarizeSizes(entry.rows);
  const hasSizes = Boolean(sizes) && entry.rows.some((row) => row.sizeInfo);
  return (
    <li>
      <button type="button" onClick={onOpen} className="group flex h-full w-full flex-col overflow-hidden rounded-2xl bg-white text-left outline-hidden transition-colors hover:bg-slate-100 focus-visible:ring-2 focus-visible:ring-laurel-500">
        <span className="grid aspect-4/3 w-full place-items-center overflow-hidden bg-slate-100">
          {item.product?.image_url
            ? <ProductPhoto sku={item.product.sku} corner src={item.product.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
            : <ImageIcon size={28} className="text-slate-300" aria-hidden="true" />}
        </span>
        <span className="flex w-full items-start gap-2 p-3">
          <span className="min-w-0 flex-1">
            <SkuLabel product={item.product} sku={item.productSku} variantSuffix={item.variantSuffix} className="text-sm sm:text-base" />
            {item.product && <span className="mt-0.5 block text-xs leading-snug text-slate-500">{variantLabel(item.variantSuffix, item.product.gender, item.product)}</span>}
            {hasSizes && <span className="block truncate text-xs tabular-nums text-slate-500">{sizes}</span>}
            {reserved > 0 && <span className="block text-xs font-medium text-amber-800">{formatInventoryInteger(reserved)} {reserved === 1 ? 'δεσμευμένο' : 'δεσμευμένα'}</span>}
            {!external && item.demand > 0 && <span className="block text-xs font-medium text-sky-700">{formatInventoryInteger(item.demand)} σε παραγγελίες</span>}
          </span>
          <span className={`text-xl font-semibold leading-tight tabular-nums ${quantity < 0 ? 'text-red-700' : external ? 'text-violet-700' : 'text-slate-900'}`}>
            {formatInventoryInteger(quantity)}<span className="sr-only"> τεμάχια</span>
          </span>
        </span>
      </button>
    </li>
  );
}

export function ShelfSection({ shelf, external = false, onAdd, onOpenPlace, onOpen }: {
  shelf: Shelf;
  external?: boolean;
  onAdd?: () => void;
  /** Consignments are kept on their own page. */
  onOpenPlace?: () => void;
  onOpen: (entry: ShelfEntry) => void;
}) {
  const [all, setAll] = useState(false);
  useEffect(() => setAll(false), [shelf.id]);
  const entries = all ? shelf.entries : shelf.entries.slice(0, FIRST_TILES);
  return (
    <section aria-label={shelf.name}>
      <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-slate-900">{shelf.name}</h2>
        {onAdd && <Button variant="quiet" size="sm" icon={PackagePlus} onClick={onAdd} className="max-sm:h-11">Προσθήκη εδώ</Button>}
        {onOpenPlace && <Button variant="quiet" size="sm" onClick={onOpenPlace} className="max-sm:h-11">Παρακαταθήκες <ArrowRight size={14} aria-hidden="true" /></Button>}
      </div>
      <ul className="grid grid-cols-2 gap-2.5 min-[560px]:grid-cols-3 sm:gap-3 lg:grid-cols-4 min-[1700px]:grid-cols-6">
        {entries.map((entry) => <StockTile key={entry.item.key} entry={entry} external={external} onOpen={() => onOpen(entry)} />)}
      </ul>
      {shelf.entries.length > entries.length && (
        <div className="mt-3 flex justify-center"><Button onClick={() => setAll(true)}>Όλοι οι κωδικοί ({formatInventoryInteger(shelf.entries.length)})</Button></div>
      )}
    </section>
  );
}
