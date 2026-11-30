import React from 'react';
import { ArrowRightLeft } from 'lucide-react';
import type { Product } from '../../../types';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import { SkuCode, VariantTags } from './visuals';
import { ROW_BUTTON } from './serviceUi';

/** Το επιλεγμένο τεμάχιο: φωτογραφία, χρωματισμένος κωδικός, μέταλλο και πέτρα. */
export default function PieceCard({
  product,
  sku,
  variantSuffix,
  sizeInfo,
  detail,
  onChange,
  changeLabel = 'Αλλαγή',
}: {
  product?: Product | null;
  sku: string;
  variantSuffix?: string | null;
  sizeInfo?: string | null;
  detail?: React.ReactNode;
  onChange?: () => void;
  changeLabel?: string;
}) {
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
      <ConsignmentSkuThumb product={product} sku={`${sku}${variantSuffix || ''}`} size="lg" />
      <div className="min-w-0 flex-1">
        <SkuCode size="lg" sku={sku} suffix={variantSuffix} gender={product?.gender} />
        <div className="mt-0.5"><VariantTags suffix={variantSuffix} gender={product?.gender} size={sizeInfo} /></div>
        <div className="mt-0.5 truncate text-[11px] text-slate-500">{detail ?? (product ? product.description || product.category : 'Εκτός καταλόγου')}</div>
      </div>
      {onChange && (
        <button type="button" className={ROW_BUTTON} onClick={onChange}><ArrowRightLeft size={13} /> {changeLabel}</button>
      )}
    </div>
  );
}
