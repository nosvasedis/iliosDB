import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { ImageIcon } from 'lucide-react';
import type { Product } from '../../types';

const THUMB_SIZES = {
  sm: { box: 'h-10 w-10 rounded-lg', icon: 16, badge: 'text-[9px]' },
  md: { box: 'h-12 w-12 rounded-xl', icon: 18, badge: 'text-[10px]' },
  lg: { box: 'h-16 w-16 rounded-xl', icon: 22, badge: 'text-[11px]' },
  xl: { box: 'h-20 w-20 rounded-2xl', icon: 26, badge: 'text-xs' },
} as const;

export type ThumbSize = keyof typeof THUMB_SIZES;

export default function ConsignmentSkuThumb({
  product,
  sku,
  quantity,
  returnedQuantity = 0,
  size = 'sm',
}: {
  product?: Product | null;
  sku: string;
  quantity?: number;
  returnedQuantity?: number;
  size?: ThumbSize;
}) {
  const dimensions = THUMB_SIZES[size];
  const fullyReturned = quantity === 0 && returnedQuantity > 0;
  const returnLabel = fullyReturned ? 'Επιστράφηκε' : `Επιστράφηκαν ${formatNumber(returnedQuantity)}`;
  return (
    <div title={returnedQuantity > 0 ? `${sku} · ${returnLabel} · ${formatNumber(quantity ?? 0)} στον πελάτη` : sku}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden border ${dimensions.box} ${fullyReturned ? 'border-rose-200 bg-rose-50' : 'border-slate-200/80 bg-slate-50'}`}>
      {product?.image_url ? (
        <img
          src={product.image_url}
          alt={`Εικόνα ${sku}`}
          loading="lazy"
          decoding="async"
          className={`h-full w-full object-cover ${fullyReturned ? 'opacity-40 grayscale' : ''}`}
        />
      ) : (
        <ImageIcon size={dimensions.icon} className="text-slate-300" />
      )}
      {quantity != null && (
        <div aria-label={`${formatNumber(quantity)} στον πελάτη${returnedQuantity > 0 ? ` · ${returnLabel}` : ''}`}
          className={`absolute bottom-0 right-0 rounded-tl-lg px-1.5 py-0.5 font-bold leading-none ${dimensions.badge} ${fullyReturned ? 'bg-rose-100 text-rose-800' : 'bg-slate-900 text-white'}`}>
          x{formatNumber(quantity)}
        </div>
      )}
      {returnedQuantity > 0 && <span aria-hidden="true" className="absolute left-0 top-0 rounded-br bg-rose-100 px-0.5 text-[9px] font-bold leading-tight text-rose-800">↩{formatNumber(returnedQuantity)}</span>}
    </div>
  );
}
