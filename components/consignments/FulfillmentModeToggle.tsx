import React from 'react';

type FulfillmentMode = 'sale' | 'consignment';

interface Props {
  value?: FulfillmentMode | null;
  onChange: (mode: FulfillmentMode) => void;
  label?: string;
  compact?: boolean;
}

export default function FulfillmentModeToggle({
  value,
  onChange,
  label,
  compact = false,
}: Props) {
  const mode: FulfillmentMode = value === 'consignment' ? 'consignment' : 'sale';
  const button = compact
    ? 'rounded-md px-2 py-1 text-[11px] font-semibold transition-colors'
    : 'rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors';

  return (
    <div className="flex items-center gap-2">
      {label ? <span className="text-xs font-semibold text-slate-600">{label}</span> : null}
      <div className="flex items-center rounded-lg bg-slate-200/60 p-0.5" role="group" aria-label={label || 'Τρόπος διάθεσης'}>
        <button
          type="button"
          aria-pressed={mode === 'sale'}
          onClick={() => onChange('sale')}
          className={`${button} ${mode === 'sale' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
        >
          Πώληση
        </button>
        <button
          type="button"
          aria-pressed={mode === 'consignment'}
          onClick={() => onChange('consignment')}
          className={`${button} ${
            mode === 'consignment'
              ? 'bg-white text-violet-700 shadow-xs'
              : 'text-slate-500 hover:text-slate-900'
          }`}
        >
          Παρακαταθήκη
        </button>
      </div>
    </div>
  );
}
