import ProductPhoto from '../products/ProductPhoto';
import { formatNumber } from '../../utils/numberFormat';
import React, { memo } from 'react';
import { ChevronRight, ImageIcon } from 'lucide-react';
import { resolveImageUrl } from '../../lib/supabase';
import { formatCurrency } from '../../utils/pricingEngine';
import { Button, FilterChip } from '../ui/kit';
import { EmptyNote } from './DashboardKit';
import {
  ORION_TYPE_CHIPS,
  type OrionDesignRanking,
  type OrionJewelleryType,
} from '../../features/dashboard/orionDesignAnalytics';

const TYPE_DOT: Record<OrionJewelleryType, string> = {
  ring: 'bg-laurel-600',
  bracelet: 'bg-gold-500',
  pendant: 'bg-emerald-600',
};

function TypeMixBar({ row }: { row: OrionDesignRanking }) {
  const total = row.quantity || 1;
  return (
    <div className="mt-1.5 flex h-1 gap-px overflow-hidden rounded-full bg-slate-100">
      {ORION_TYPE_CHIPS.map((chip) => {
        const qty = row.typeMix[chip.id].quantity;
        if (qty <= 0) return null;
        return (
          <div
            key={chip.id}
            className={TYPE_DOT[chip.id]}
            style={{ width: `${(qty / total) * 100}%` }}
            title={`${chip.label}: ${formatNumber(qty)} τεμ.`}
          />
        );
      })}
    </div>
  );
}

const DesignRow = memo(function DesignRow({
  row,
  onSelect,
}: {
  row: OrionDesignRanking;
  onSelect: () => void;
}) {
  const src = resolveImageUrl(row.image);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="group w-full border-b border-slate-100 px-4 py-2.5 text-left transition-colors last:border-b-0 hover:bg-slate-50"
    >
      <div className="flex items-center gap-3">
        <span className="w-6 shrink-0 text-right text-xs tabular-nums text-slate-500">{formatNumber(row.rank)}</span>
        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
          {src ? (
            <ProductPhoto sku={row.displayName} src={src} alt={row.displayName} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              <ImageIcon size={18} />
            </div>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900">{row.displayName}</p>
          <p className="text-xs text-slate-500">Παράσταση {row.label}</p>
          <TypeMixBar row={row} />
        </div>
        <div className="hidden shrink-0 grid-cols-[2.75rem_5.25rem_5.25rem] gap-2 text-right sm:grid">
          {[
            { label: 'Τεμ.', value: formatNumber(row.quantity) },
            { label: 'Έσοδα', value: formatCurrency(row.revenue) },
            { label: 'Κέρδος', value: formatCurrency(row.profit) },
          ].map((cell) => (
            <div key={cell.label}>
              <p className="text-[11px] text-slate-500">{cell.label}</p>
              <p className="truncate text-xs font-semibold tabular-nums text-slate-900">{cell.value}</p>
            </div>
          ))}
        </div>
        <ChevronRight size={16} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-700" />
      </div>
      <div className="mt-2 grid grid-cols-3 gap-2 pl-9 sm:hidden">
        {[
          { label: 'Τεμ.', value: formatNumber(row.quantity) },
          { label: 'Έσοδα', value: formatCurrency(row.revenue) },
          { label: 'Κέρδος', value: formatCurrency(row.profit) },
        ].map((cell) => (
          <div key={cell.label}>
            <p className="text-[11px] text-slate-500">{cell.label}</p>
            <p className="truncate text-xs font-semibold tabular-nums text-slate-900">{cell.value}</p>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 pl-24 text-xs text-slate-500">
        {ORION_TYPE_CHIPS.filter((chip) => row.typeMix[chip.id].quantity > 0).map((chip) => (
          <span key={chip.id} className="inline-flex items-center gap-1">
            <span className={`h-1.5 w-1.5 rounded-full ${TYPE_DOT[chip.id]}`} />
            {chip.label} {formatNumber(row.typeMix[chip.id].quantity)}
          </span>
        ))}
      </div>
    </button>
  );
});

interface Props {
  rows: OrionDesignRanking[];
  jewelleryTypes: Set<OrionJewelleryType>;
  onToggleType: (type: OrionJewelleryType) => void;
  onSelectDesign: (designNo: number) => void;
  onShowSkus: () => void;
}

export default function OrionDesignRankList({
  rows,
  jewelleryTypes,
  onToggleType,
  onSelectDesign,
  onShowSkus,
}: Props) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2.5">
        {ORION_TYPE_CHIPS.map((chip) => {
          const active = jewelleryTypes.size === 0 || jewelleryTypes.has(chip.id);
          return (
            <FilterChip key={chip.id} active={active} dot={TYPE_DOT[chip.id]} onClick={() => onToggleType(chip.id)}>
              {chip.label}
            </FilterChip>
          );
        })}
        {rows.length > 0 && (
          <span className="text-xs tabular-nums text-slate-500">{formatNumber(rows.length)} παραστάσεις</span>
        )}
        <Button variant="quiet" size="sm" onClick={onShowSkus} className="ml-auto">Προβολή κωδικών</Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {rows.length === 0 ? (
          <EmptyNote icon={ImageIcon} message="Δεν βρέθηκαν παραστάσεις με τα τρέχοντα φίλτρα." />
        ) : (
          rows.map((row) => (
            <DesignRow key={row.designNo} row={row} onSelect={() => onSelectDesign(row.designNo)} />
          ))
        )}
      </div>
    </div>
  );
}
