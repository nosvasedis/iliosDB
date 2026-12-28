import React from 'react';
import { Lock, Unlock } from 'lucide-react';
import { formatDecimal, formatCurrency } from '../../utils/pricingEngine';

export interface LaborCostFormulaRowProps {
  icon: React.ReactNode;
  label: string;
  rate: number;
  weightBasis: number;
  total: number;
  isOverridden: boolean;
  onRateChange: (rate: number) => void;
  onWeightChange: (weight: number) => void;
  onTotalChange: (total: number) => void;
  onToggleOverride: () => void;
  weightUnit?: string;
  hint?: string;
  /** When true, weight input is read-only (e.g. derived from recipe). */
  weightReadOnly?: boolean;
  /** Read-only row (e.g. technician rule for selected non-D variant). */
  readOnly?: boolean;
  /** Shown after label — e.g. finish name from header variant selection. */
  contextLabel?: string;
  footer?: React.ReactNode;
}

export const LaborCostFormulaRow: React.FC<LaborCostFormulaRowProps> = React.memo(({
  icon,
  label,
  rate,
  weightBasis,
  total,
  isOverridden,
  onRateChange,
  onWeightChange,
  onTotalChange,
  onToggleOverride,
  weightUnit = 'g',
  hint,
  weightReadOnly = false,
  readOnly = false,
  contextLabel,
  footer,
}) => {
  const parseNum = (raw: string) => parseFloat(raw.replace(',', '.')) || 0;
  const inputsDisabled = readOnly;

  const manual = isOverridden && !readOnly;
  const inputBase = 'h-9 rounded-lg border px-2 text-sm tabular-nums outline-hidden transition-colors';
  const editable = 'border-slate-200 bg-white text-slate-900 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15';
  const locked = 'cursor-default border-transparent bg-slate-50 text-slate-600';

  return (
    <div className="border-b border-slate-100 py-3 last:border-b-0">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-40 flex-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="shrink-0 text-slate-400" aria-hidden>{icon}</span>
            <span className="text-sm font-semibold text-slate-800">{label}</span>
            {contextLabel && <span className="text-xs text-slate-500">· {contextLabel}</span>}
            {!readOnly && (
              <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${manual ? 'bg-amber-50 text-amber-800' : 'text-slate-500'}`}>
                {isOverridden ? 'χειροκίνητο' : 'αυτόματο'}
              </span>
            )}
          </div>
          {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
          {!hint && manual && (
            <p className="mt-0.5 text-xs text-amber-800">
              Σύνολο: {formatCurrency(total)} ({formatDecimal(rate, 2)} × {formatDecimal(weightBasis, 2)}{weightUnit})
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5 max-sm:gap-1">
          <input
            type="number"
            step="0.01"
            aria-label={`${label}: τιμή ανά ${weightUnit}`}
            value={rate}
            disabled={inputsDisabled}
            onChange={(e) => onRateChange(parseNum(e.target.value))}
            className={`${inputBase} w-20 max-sm:w-16 text-right ${inputsDisabled ? locked : editable}`}
          />
          <span className="text-slate-400" aria-hidden>×</span>
          <input
            type="number"
            step="0.01"
            aria-label={`${label}: βάρος`}
            value={weightBasis}
            readOnly={weightReadOnly || inputsDisabled}
            disabled={inputsDisabled && !weightReadOnly}
            onChange={weightReadOnly || inputsDisabled ? undefined : (e) => onWeightChange(parseNum(e.target.value))}
            className={`${inputBase} w-20 max-sm:w-16 text-right ${weightReadOnly || inputsDisabled ? locked : editable}`}
          />
          <span className="text-xs text-slate-500">{weightUnit}</span>
          <span className="text-slate-400" aria-hidden>=</span>
          <input
            type="number"
            step="0.01"
            aria-label={`${label}: σύνολο`}
            value={total}
            disabled={inputsDisabled}
            onChange={(e) => onTotalChange(parseNum(e.target.value))}
            className={`${inputBase} w-24 max-sm:w-20 text-right font-semibold ${inputsDisabled ? locked : manual ? 'border-amber-300 bg-amber-50 text-amber-900 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15' : editable}`}
          />
          <span className="w-3 text-sm text-slate-500">€</span>
          <span className="grid h-8 w-8 place-items-center">
            {!readOnly && (
              <button
                type="button"
                onClick={onToggleOverride}
                aria-pressed={isOverridden}
                aria-label={isOverridden ? 'Επιστροφή σε αυτόματο υπολογισμό' : 'Χειροκίνητη επεξεργασία'}
                title={isOverridden ? 'Επιστροφή σε αυτόματο υπολογισμό' : 'Χειροκίνητη επεξεργασία'}
                className={`grid h-8 w-8 place-items-center rounded-lg transition-colors ${isOverridden ? 'bg-amber-50 text-amber-800 hover:bg-amber-100' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900'}`}
              >
                {isOverridden ? <Unlock size={15} /> : <Lock size={15} />}
              </button>
            )}
          </span>
        </div>
      </div>
      {footer}
    </div>
  );
});

LaborCostFormulaRow.displayName = 'LaborCostFormulaRow';
