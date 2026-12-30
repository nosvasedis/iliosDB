import ProductPhoto from '../products/ProductPhoto';
import React, { useState } from 'react';
import { ArrowDownLeft, ArrowRight, ArrowUpRight, ChevronDown, ImageIcon, LockKeyhole, Repeat2, RotateCcw, type LucideIcon } from 'lucide-react';
import type { Product } from '../../types';
import type { InventoryEvent, InventoryMovement, MovementDay, MovementDirection, MovementStory } from '../../features/inventory';
import { formatInventoryInteger, formatSizeLabel, getInventoryEventReversalState, groupMovementStories, movementDayLabel, movementTitle, pairInventoryMovements } from '../../features/inventory';
import { Button, IconButton, StatusPill } from '../ui/kit';
import Spinner from '../ui/Spinner';
import { ProductThumb, SkuLabel } from './ui/StockControls';

const LOOK: Record<MovementDirection, { icon: LucideIcon; badge: string; number: string; sign: string }> = {
  in: { icon: ArrowDownLeft, badge: 'bg-emerald-100 text-emerald-800', number: 'text-emerald-700', sign: '+' },
  out: { icon: ArrowUpRight, badge: 'bg-red-50 text-red-700', number: 'text-red-700', sign: '−' },
  move: { icon: Repeat2, badge: 'bg-sky-50 text-sky-700', number: 'text-slate-900', sign: '' },
  hold: { icon: LockKeyhole, badge: 'bg-amber-50 text-amber-800', number: 'text-slate-900', sign: '' },
};

type Names = ReadonlyMap<string, string>;
type Products = ReadonlyMap<string, Product>;

function DirectionBadge({ direction }: { direction: MovementDirection }) {
  const { icon: Icon, badge } = LOOK[direction];
  return <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-full ${badge}`}><Icon size={19} aria-hidden="true" /></span>;
}

function Route({ from, to, names }: { from?: string; to?: string; names: Names }) {
  const name = (id: string) => names.get(id) || 'Άγνωστη αποθήκη';
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-sm text-slate-500">
      {from && <span>{name(from)}</span>}
      {from && to && <ArrowRight size={13} className="shrink-0 text-slate-400" aria-label="προς" />}
      {to && <span>{name(to)}</span>}
    </span>
  );
}

function Quantity({ story }: { story: Pick<MovementStory, 'direction' | 'quantity' | 'reversed'> }) {
  const { number, sign } = LOOK[story.direction];
  return (
    <span className={`shrink-0 text-2xl font-semibold leading-none tabular-nums ${story.reversed ? 'text-slate-400 line-through' : number}`}>
      {story.quantity > 0 ? sign : ''}{formatInventoryInteger(story.quantity)}<span className="sr-only"> τεμάχια</span>
    </span>
  );
}

function DayHeading({ day }: { day: string }) {
  return <h3 className="text-sm font-semibold text-slate-500 first-letter:uppercase">{movementDayLabel(day)}</h3>;
}

const codeOf = (event: InventoryEvent) => `${event.productSku}${event.variantSuffix}`;

/** One card per thing that happened, with the pieces it moved. A photograph opens its code. */
function StoryCard({ story, names, products, onOpen }: { story: MovementStory; names: Names; products: Products; onOpen: (event: InventoryEvent) => void }) {
  const pieces = Array.from(new Map(story.movements.map((movement) => [codeOf(movement.event), movement])).values());
  const shown = pieces.length > 4 ? pieces.slice(0, 3) : pieces;
  if (pieces.length === 1) {
    const { event } = pieces[0];
    const { icon: Icon, badge } = LOOK[story.direction];
    const photo = products.get(event.productSku)?.image_url;
    return (
      <li>
        <button type="button" onClick={() => onOpen(event)} className="flex w-full items-center gap-4 rounded-2xl bg-white p-3 pr-4 text-left outline-hidden transition-shadow hover:shadow-md focus-visible:ring-2 focus-visible:ring-laurel-500">
          <span className="relative h-16 w-16 shrink-0">
            <span className="grid h-full w-full place-items-center overflow-hidden rounded-xl bg-slate-100 text-slate-300">
              {photo ? <ProductPhoto sku={event.productSku} src={photo} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageIcon size={20} aria-hidden="true" />}
            </span>
            <span className={`absolute -bottom-1 -right-1.5 grid h-6 w-6 place-items-center rounded-full ring-2 ring-white ${badge}`}><Icon size={13} aria-hidden="true" /></span>
          </span>
          <span className="min-w-0 flex-1">
            <SkuLabel product={products.get(event.productSku)} sku={event.productSku} variantSuffix={event.variantSuffix} className="block text-base" />
            <span className="block text-sm font-medium leading-snug text-slate-800">{story.title}</span>
            <Route from={story.from} to={story.to} names={names} />
            {story.reversed && <StatusPill className="mt-1">Ακυρώθηκε</StatusPill>}
          </span>
          <Quantity story={story} />
        </button>
      </li>
    );
  }
  return (
    <li className="rounded-2xl bg-white p-4">
      <div className="flex items-start gap-3">
        <DirectionBadge direction={story.direction} />
        <div className="min-w-0 flex-1">
          <p className="font-semibold leading-snug text-slate-900">{story.title}</p>
          <Route from={story.from} to={story.to} names={names} />
          {story.reversed && <StatusPill className="mt-1">Ακυρώθηκε</StatusPill>}
        </div>
        <Quantity story={story} />
      </div>
      <ul className="mt-3 grid grid-cols-4 gap-2">
        {shown.map(({ id, event }) => {
          const photo = products.get(event.productSku)?.image_url;
          return (
            <li key={id} className="min-w-0">
              <button type="button" onClick={() => onOpen(event)} className="block w-full rounded-xl text-left outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-500">
                <span className="block aspect-square overflow-hidden rounded-xl bg-slate-100">
                  {photo ? <ProductPhoto sku={event.productSku} corner src={photo} alt="" loading="lazy" className="h-full w-full object-cover" /> : <span className="grid h-full place-items-center text-slate-300"><ImageIcon size={18} aria-hidden="true" /></span>}
                </span>
                <SkuLabel product={products.get(event.productSku)} sku={event.productSku} variantSuffix={event.variantSuffix} className="mt-1 block break-all text-[11px] leading-tight" />
              </button>
            </li>
          );
        })}
        {pieces.length > shown.length && (
          <li className="grid aspect-square place-items-center rounded-xl bg-slate-100 text-sm font-semibold tabular-nums text-slate-600">+{formatInventoryInteger(pieces.length - shown.length)}</li>
        )}
      </ul>
    </li>
  );
}

/** Front of the warehouse: the last few things that happened. */
export function RecentMovements({ events, loading, productsBySku, placeNames, onOpen, onOpenAll }: {
  events: InventoryEvent[];
  loading: boolean;
  productsBySku: Products;
  placeNames: Names;
  onOpen: (event: InventoryEvent) => void;
  onOpenAll: () => void;
}) {
  const days = groupMovementStories(pairInventoryMovements(events), (movement) => getInventoryEventReversalState(movement.event, events, false).isReversed, 4);
  return (
    <aside aria-label="Τελευταίες κινήσεις">
      <div className="mb-2 flex min-h-11 items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold text-slate-900">Τελευταίες κινήσεις</h2>
        {days.length > 0 && <Button variant="quiet" size="sm" onClick={onOpenAll} className="max-sm:h-11">Όλο το ιστορικό</Button>}
      </div>
      {loading ? (
        <p className="flex items-center gap-2 py-3 text-sm text-slate-500"><Spinner size={14} /> Φόρτωση…</p>
      ) : days.length === 0 ? (
        <p className="py-3 text-sm text-slate-500">Ό,τι μπαίνει, βγαίνει ή αλλάζει θέση θα φαίνεται εδώ.</p>
      ) : (
        <div className="space-y-4">
          {days.map(({ day, stories }) => (
            <section key={day} className="space-y-2">
              <DayHeading day={day} />
              <ul className="grid gap-2.5 md:max-xl:grid-cols-2">
                {stories.map((story) => <StoryCard key={story.id} story={story} names={placeNames} products={productsBySku} onOpen={onOpen} />)}
              </ul>
            </section>
          ))}
        </div>
      )}
    </aside>
  );
}

const clock = (value: string) => new Date(value).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });

/** One code inside a story: why, who, when, what was left. */
function MovementDetail({ movement, events, products, isAdmin, onReverse }: { movement: InventoryMovement; events: InventoryEvent[]; products: Products; isAdmin: boolean; onReverse: (event: InventoryEvent) => void }) {
  const { event, quantity, direction } = movement;
  const state = getInventoryEventReversalState(event, events, isAdmin);
  const left = direction === 'hold' ? `Δεσμευμένα μετά: ${formatInventoryInteger(event.reservedAfter)}` : `Υπόλοιπο μετά: ${formatInventoryInteger(event.onHandAfter)}`;
  return (
    <li className="flex items-start gap-3 py-3">
      <ProductThumb product={products.get(event.productSku)} />
      <div className="min-w-0 flex-1 text-sm">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <SkuLabel product={products.get(event.productSku)} sku={event.productSku} variantSuffix={event.variantSuffix} className="text-base" />
          {event.sizeInfo && <span className="text-slate-600">{formatSizeLabel(event.sizeInfo)}</span>}
          <span className="tabular-nums text-slate-600">{formatInventoryInteger(quantity)} τεμ.</span>
        </p>
        {event.reason && <p className="wrap-break-word text-slate-700">{event.reason}</p>}
        <p className="text-xs tabular-nums text-slate-500">{clock(event.createdAt)} · {event.actorName || 'Σύστημα'} · {left}</p>
        {event.referenceId && <p className="truncate text-xs text-slate-500" title={event.referenceId}>Αναφορά {event.referenceId}</p>}
        {!state.canReverse && isAdmin && !state.isReversed && !state.isReversal && <p className="text-xs text-slate-500">Αναιρείται από το έγγραφό της</p>}
      </div>
      {state.canReverse && <Button variant="danger-quiet" size="sm" icon={RotateCcw} onClick={() => onReverse(event)} aria-label={`Ακύρωση κίνησης ${codeOf(event)}`} className="max-sm:h-11">Ακύρωση</Button>}
    </li>
  );
}

function StoryRow({ story, forceOpen, names, products, ...detail }: { story: MovementStory; forceOpen: boolean; names: Names; products: Products; events: InventoryEvent[]; isAdmin: boolean; onReverse: (event: InventoryEvent) => void }) {
  const [opened, setOpened] = useState(false);
  const open = opened || forceOpen;
  const photos = Array.from(new Set(story.movements.map(({ event }) => products.get(event.productSku)?.image_url).filter((url): url is string => Boolean(url)))).slice(0, 4);
  return (
    <li>
      <button type="button" aria-expanded={open} onClick={() => setOpened(!opened)} className="flex w-full items-center gap-3 px-3 py-3 text-left outline-hidden transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 sm:px-4">
        <DirectionBadge direction={story.direction} />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2">
            <span className="font-semibold text-slate-900">{story.title}</span>
            {story.reversed && <StatusPill>Ακυρώθηκε</StatusPill>}
          </span>
          <Route from={story.from} to={story.to} names={names} />
        </span>
        <span className="hidden -space-x-3 sm:flex" aria-hidden="true">
          {photos.map((photo) => <img key={photo} src={photo} alt="" loading="lazy" className="h-10 w-10 rounded-full bg-white object-cover ring-2 ring-white" />)}
        </span>
        <span className="min-w-12 text-right"><Quantity story={story} /></span>
        <ChevronDown size={17} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && (
        <ul className="divide-y divide-slate-100 border-t border-slate-100 bg-slate-50 px-3 sm:pl-17 sm:pr-4">
          {story.movements.map((movement) => <MovementDetail key={movement.id} movement={movement} products={products} {...detail} />)}
        </ul>
      )}
    </li>
  );
}

/** The whole history, day by day. A search opens every story it finds. */
export function MovementDays({ days, forceOpen = false, ...rest }: { days: MovementDay[]; forceOpen?: boolean; names: Names; products: Products; events: InventoryEvent[]; isAdmin: boolean; onReverse: (event: InventoryEvent) => void }) {
  return (
    <div className="space-y-6">
      {days.map(({ day, stories }) => (
        <section key={day} className="space-y-2">
          <DayHeading day={day} />
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
            {stories.map((story) => <StoryRow key={story.id} story={story} forceOpen={forceOpen} {...rest} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** The life of one code, as steps on a line. */
export function ItemMovements({ events, names, isAdmin, onReverse }: { events: InventoryEvent[]; names: Names; isAdmin: boolean; onReverse: (event: InventoryEvent) => void }) {
  const movements = pairInventoryMovements(events, { withHolds: true });
  return (
    <ol>
      {movements.map((movement, index) => {
        const { event, direction, quantity } = movement;
        const state = getInventoryEventReversalState(event, events, isAdmin);
        const from = movement.from ?? (direction === 'out' ? event.warehouseId : undefined);
        const to = movement.to ?? (direction === 'out' ? undefined : event.warehouseId);
        const [date] = groupMovementStories([movement]);
        return (
          <li key={movement.id} className="relative flex items-start gap-3 pb-4 last:pb-0">
            {index < movements.length - 1 && <span className="absolute bottom-0 left-5 top-10 w-px bg-slate-200" aria-hidden="true" />}
            <DirectionBadge direction={direction} />
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-slate-900">
                <span className={state.isReversed ? 'text-slate-500 line-through' : ''}>{movementTitle(event.operationType)}</span>
                {event.sizeInfo && <span className="font-normal text-slate-600">{formatSizeLabel(event.sizeInfo)}</span>}
              </p>
              <Route from={from} to={to} names={names} />
              <p className="text-xs text-slate-500">{movementDayLabel(date.day)}, {clock(event.createdAt)}</p>
            </div>
            <span className="flex min-h-10 items-center"><Quantity story={{ direction, quantity, reversed: state.isReversed }} /></span>
            {state.canReverse && <IconButton icon={RotateCcw} label="Ακύρωση κίνησης" danger onClick={() => onReverse(event)} className="max-sm:h-11 max-sm:w-11" />}
          </li>
        );
      })}
    </ol>
  );
}
