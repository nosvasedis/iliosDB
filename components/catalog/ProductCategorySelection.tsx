import React, { useMemo } from 'react';
import { Check, Minus } from 'lucide-react';
import { getProductCategoryOptions, matchesProductCategory, toggleProductCategorySelection } from '../../utils/productCategories';

export default function ProductCategorySelection({ available, selected, onChange }: {
  available: string[]; selected: string[]; onChange: (next: string[]) => void;
}) {
  const options = useMemo(() => getProductCategoryOptions(available), [available]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  return <div className="space-y-0.5">
    {options.map((option) => {
      const branch = available.filter((category) => matchesProductCategory(category, option.value));
      const count = branch.filter((category) => selectedSet.has(category)).length;
      const full = count === branch.length && count > 0;
      const partial = count > 0 && !full;
      return <button key={option.value} type="button" role="checkbox" aria-checked={partial ? 'mixed' : full}
        onClick={() => onChange(toggleProductCategorySelection(selected, option.value, available))}
        style={{ paddingLeft: 12 + option.depth * 12 }}
        className={`flex w-full items-center gap-2 min-h-9 rounded-lg px-3 py-1.5 text-left text-sm transition-colors hover:bg-slate-50 ${count ? 'text-slate-900' : 'text-slate-600'}`}>
        <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-sm ${count ? 'bg-laurel-600 text-white' : 'border border-slate-300'}`}>
          {full ? <Check size={12} /> : partial ? <Minus size={12} /> : null}
        </span>
        <span className={option.depth === 0 ? 'font-semibold' : ''}>{option.label}</span>
      </button>;
    })}
  </div>;
}
