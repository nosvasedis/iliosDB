import ProductPhoto from '../products/ProductPhoto';
import React from 'react';
import { AlertCircle, Eye, ImageIcon, X } from 'lucide-react';
import type { BatchCodeMatch, BatchFinishGroup, BatchQueueEntry, BatchQueueLine } from '../../features/printing';
import { batchItemCode, batchVariantCodes } from '../../features/printing';
import { FINISH_CODES } from '../../constants';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { getSkuFinishTextColor, getSkuStoneTextColor } from '../../utils/skuColoring';
import StoneCodeText from '../StoneCodeText';
import { IconButton } from '../ui/kit';
import { QtyStepper } from '../inventory/ui/StockControls';

/** One colour per metal finish, the same everywhere on the batch printing screens. */
const FINISH_LOOK: Record<string, { row: string; dot: string; button: string }> = {
  P: { row: 'border-slate-300 bg-slate-100', dot: 'bg-slate-500', button: 'border-slate-300 bg-slate-100 hover:bg-slate-200' },
  X: { row: 'border-amber-200 bg-amber-50', dot: 'bg-amber-500', button: 'border-amber-200 bg-amber-50 hover:bg-amber-100' },
  D: { row: 'border-orange-300 bg-orange-100/70', dot: 'bg-orange-600', button: 'border-orange-300 bg-orange-100/70 hover:bg-orange-200/70' },
  H: { row: 'border-cyan-200 bg-cyan-50', dot: 'bg-cyan-500', button: 'border-cyan-200 bg-cyan-50 hover:bg-cyan-100' },
  '': { row: 'border-slate-200 bg-white', dot: 'border border-slate-400 bg-white', button: 'border-slate-200 bg-white hover:bg-slate-50' },
};
const finishLook = (finish: string) => FINISH_LOOK[finish] || FINISH_LOOK[''];

/** Full code with the finish and the stone in their own colours. */
export function BatchVariantCode({ match, size }: { match: BatchCodeMatch; size?: string }) {
  const suffix = (match.variant?.suffix || '').trim();
  const { finishCode, stoneCode } = batchVariantCodes(match);
  const plain = suffix === finishCode + stoneCode;
  return (
    <span className="font-mono font-bold text-slate-900">
      {match.product.sku}
      {plain ? (
        <>
          {finishCode && <span className={getSkuFinishTextColor(finishCode)}>{finishCode}</span>}
          {stoneCode && <span className={getSkuStoneTextColor(stoneCode)}><StoneCodeText code={stoneCode} /></span>}
        </>
      ) : suffix}
      {size && <span className="text-blue-600">-{size}</span>}
    </span>
  );
}

/** Adds a whole finish, or everything, with one press. */
export function FinishGroupButtons({ groups, onAdd, className = '' }: {
  groups: BatchFinishGroup[];
  onAdd: (matches: BatchCodeMatch[]) => void;
  className?: string;
}) {
  const all = groups.flatMap(group => group.matches);
  if (all.length < 2) return null;
  const base = 'inline-flex h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold text-slate-800 transition-colors max-md:h-11';
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {groups.length > 1 && (
        <button type="button" onClick={() => onAdd(all)} className={`${base} border-slate-300 bg-white hover:bg-slate-50`}>
          Όλες <span className="font-medium tabular-nums text-slate-600">{formatNumber(all.length)}</span>
        </button>
      )}
      {groups.map(group => (
        <button key={group.finish} type="button" onClick={() => onAdd(group.matches)} className={`${base} ${finishLook(group.finish).button}`}>
          <span className={`h-2 w-2 rounded-full ${finishLook(group.finish).dot}`} aria-hidden />
          {group.name} <span className="font-medium tabular-nums text-slate-600">{formatNumber(group.matches.length)}</span>
        </button>
      ))}
    </div>
  );
}

/** Variants of the typed code; each press adds that one only. */
export function VariantAddChips({ matches, onAdd }: { matches: BatchCodeMatch[]; onAdd: (matches: BatchCodeMatch[]) => void }) {
  return (
    <div className="custom-scrollbar flex max-h-44 flex-wrap gap-1.5 overflow-y-auto">
      {matches.map(match => (
        <button
          key={batchItemCode(match)}
          type="button"
          onClick={() => onAdd([match])}
          title={`${match.variant?.description || FINISH_CODES['']} — μόνο αυτή η παραλλαγή στην ουρά`}
          className={`flex h-9 items-center gap-2 rounded-lg border px-2.5 text-sm transition-colors ${finishLook(batchVariantCodes(match).finishCode).button}`}
        >
          <BatchVariantCode match={match} />
          <span className="text-xs text-slate-600">{match.variant?.description}</span>
        </button>
      ))}
    </div>
  );
}

interface ProductGroup {
  key: string;
  items: BatchQueueEntry[];
}

/** Neighbouring lines of one product, so the order on screen is the printing order. */
function groupByProduct(lines: BatchQueueLine[]): ProductGroup[] {
  const groups: ProductGroup[] = [];
  for (const line of lines) {
    if (line.kind !== 'item') continue;
    const last = groups[groups.length - 1];
    if (last && last.items[0].product.sku === line.product.sku) last.items.push(line);
    else groups.push({ key: line.key, items: [line] });
  }
  return groups;
}

export default function BatchQueueList({ lines, onRemove, onQuantity, onEditLabel, isEdited }: {
  lines: BatchQueueLine[];
  onRemove: (keys: string[]) => void;
  onQuantity: (key: string, quantity: number) => void;
  onEditLabel?: (key: string) => void;
  isEdited?: (key: string) => boolean;
}) {
  const missing = lines.filter(line => line.kind === 'missing');
  const groups = groupByProduct(lines);

  return (
    <div className="space-y-2.5">
      {missing.length > 0 && (
        <section aria-label="Κωδικοί που δεν βρέθηκαν" className="rounded-xl border border-red-200 bg-red-50 p-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-red-700">
            <AlertCircle size={16} className="shrink-0" aria-hidden />
            <span className="flex-1">{formatCount(missing.length, 'κωδικός δεν βρέθηκε', 'κωδικοί δεν βρέθηκαν')}</span>
            {missing.length > 1 && (
              <button type="button" onClick={() => onRemove(missing.map(line => line.key))} className="rounded-lg px-2 py-1 text-xs hover:bg-red-100 max-md:min-h-11">
                Αφαίρεση όλων
              </button>
            )}
          </div>
          <ul className="custom-scrollbar mt-2 flex max-h-32 flex-wrap gap-1.5 overflow-y-auto">
            {missing.map(line => (
              <li key={line.key} className="flex items-center rounded-lg border border-red-200 bg-white pl-2.5 font-mono text-sm font-semibold text-red-700">
                {line.token}
                <IconButton icon={X} size="sm" danger label={`Αφαίρεση ${line.token}`} onClick={() => onRemove([line.key])} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {groups.map(({ key, items }) => {
        const { product } = items[0];
        const pieces = items.reduce((sum, item) => sum + item.quantity, 0);
        return (
          <section key={key} aria-label={product.sku} className="overflow-hidden rounded-xl border border-slate-200 bg-white [contain-intrinsic-size:auto_8rem] [content-visibility:auto]">
            <header className="flex items-center gap-2.5 border-b border-slate-100 py-1.5 pl-2 pr-1.5">
              <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
                {product.image_url
                  ? <ProductPhoto sku={product.sku} src={product.image_url} className="h-full w-full object-cover" alt="" loading="lazy" decoding="async" />
                  : <ImageIcon size={16} aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-sm font-bold leading-tight text-slate-900">{product.sku}</span>
                <span className="block truncate text-xs text-slate-500">{product.category}</span>
              </span>
              <span className="shrink-0 text-xs font-medium tabular-nums text-slate-600">{formatCount(pieces, 'ετικέτα', 'ετικέτες')}</span>
              {items.length > 1 && (
                <IconButton icon={X} size="sm" danger label={`Αφαίρεση όλων των ${product.sku}`} onClick={() => onRemove(items.map(item => item.key))} />
              )}
            </header>
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-1.5 p-1.5">
              {items.map(item => {
                const code = batchItemCode(item);
                return (
                  <li key={item.key} className={`flex items-center gap-1 rounded-lg border py-1 pl-2.5 pr-1 ${finishLook(batchVariantCodes(item).finishCode).row}`}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm leading-tight" title={code}><BatchVariantCode match={item} size={item.size} /></span>
                      <span className="block truncate text-xs text-slate-600">
                        {item.variant?.description || product.category}
                        {isEdited?.(item.key) && <span className="font-semibold text-laurel-700"> · Επεξεργασμένη</span>}
                      </span>
                    </span>
                    <QtyStepper size="sm" min={1} value={item.quantity} label={`Ποσότητα ${code}`} onChange={quantity => onQuantity(item.key, quantity)} />
                    {onEditLabel && <IconButton icon={Eye} size="sm" label={`Προεπισκόπηση / επεξεργασία ετικέτας ${code}`} onClick={() => onEditLabel(item.key)} />}
                    <IconButton icon={X} size="sm" danger label={`Αφαίρεση ${code}`} onClick={() => onRemove([item.key])} />
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** How many labels of each finish are waiting; also the legend for the colours. */
export function BatchQueueFinishSummary({ lines }: { lines: BatchQueueLine[] }) {
  const pieces = new Map<string, number>();
  for (const line of lines) {
    if (line.kind !== 'item') continue;
    const { finishCode } = batchVariantCodes(line);
    pieces.set(finishCode, (pieces.get(finishCode) || 0) + line.quantity);
  }
  if (pieces.size === 0) return null;
  return (
    <p className="flex flex-wrap gap-x-3.5 gap-y-1 text-xs text-slate-600">
      {[...pieces].map(([finish, count]) => (
        <span key={finish} className="inline-flex items-center gap-1.5">
          <span className={`h-2 w-2 rounded-full ${finishLook(finish).dot}`} aria-hidden />
          {FINISH_CODES[finish]} <strong className="font-semibold tabular-nums text-slate-900">{formatNumber(count)}</strong>
        </span>
      ))}
    </p>
  );
}
