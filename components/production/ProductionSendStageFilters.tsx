import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import {
  PRODUCTION_SEND_STAGE_FILTER_ALL,
  type ProductionSendStageFilter,
  type ProductionSendStageFilterColorKey,
  type ProductionSendStageFilterOption,
} from '../../features/production/productionSendStageFilter';
import { FilterChip } from '../ui/kit';

const STAGE_DOT: Record<ProductionSendStageFilterColorKey, string> = {
  indigo: 'bg-indigo-500',
  slate: 'bg-slate-500',
  orange: 'bg-orange-500',
  purple: 'bg-purple-500',
  teal: 'bg-teal-500',
  blue: 'bg-blue-500',
  pink: 'bg-pink-500',
  yellow: 'bg-yellow-500',
  emerald: 'bg-emerald-500',
};

interface ProductionSendStageFiltersProps {
  options: ProductionSendStageFilterOption[];
  value: ProductionSendStageFilter;
  onChange: (next: ProductionSendStageFilter) => void;
}

export const ProductionSendStageFilters = React.memo(function ProductionSendStageFilters({
  options,
  value,
  onChange,
}: ProductionSendStageFiltersProps) {
  if (options.length === 0) return null;

  return (
    <div role="group" aria-label="Φίλτρο σταδίου παραγωγής" className="flex flex-wrap items-center gap-1.5">
      <FilterChip active={value === PRODUCTION_SEND_STAGE_FILTER_ALL} onClick={() => onChange(PRODUCTION_SEND_STAGE_FILTER_ALL)}>
        Όλα τα στάδια
      </FilterChip>
      {options.map((option) => {
        const active = value === option.key;
        return (
          <span key={option.key} className="inline-flex" title={`${option.label}: ${formatNumber(option.quantity)} τεμ.`}>
            <FilterChip active={active} dot={STAGE_DOT[option.colorKey]} onClick={() => onChange(active ? PRODUCTION_SEND_STAGE_FILTER_ALL : option.key)}>
              {option.chipLabel}
              <span className={`font-medium tabular-nums ${active ? 'text-laurel-700' : 'text-slate-500'}`}>{formatNumber(option.quantity)}</span>
            </FilterChip>
          </span>
        );
      })}
    </div>
  );
});
