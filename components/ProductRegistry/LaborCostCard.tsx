import React from 'react';
import { Lock, Unlock } from 'lucide-react';

interface LaborCostCardProps {
    icon: React.ReactNode;
    label: string;
    value: number;
    onChange?: (value: number) => void;
    isOverridden?: boolean;
    onToggleOverride?: () => void;
    readOnly?: boolean;
    hint?: string;
}

export const LaborCostCard: React.FC<LaborCostCardProps> = React.memo(({
    icon,
    label,
    value,
    onChange,
    isOverridden,
    onToggleOverride,
    readOnly = false,
    hint
}) => (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-slate-100 py-3 last:border-b-0">
        <div className="min-w-0">
            <span className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <span className="shrink-0 text-slate-400" aria-hidden>{icon}</span> {label}
            </span>
            {hint && <p className="mt-0.5 text-xs text-slate-500">{hint}</p>}
        </div>
        <div className="flex items-center gap-1.5">
            <input
                type="number" step="0.01"
                aria-label={label}
                value={value}
                readOnly={readOnly || (onToggleOverride && !isOverridden)}
                onChange={!readOnly && onChange ? (e => onChange(parseFloat(e.target.value.replace(',', '.')) || 0)) : undefined}
                className={`h-9 w-24 rounded-lg border px-2 text-right text-sm font-semibold tabular-nums outline-hidden transition-colors ${readOnly || (onToggleOverride && !isOverridden) ? 'border-transparent bg-slate-50 text-slate-600' : 'border-slate-200 bg-white text-slate-900 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15'}`}
            />
            <span className="w-3 text-sm text-slate-500">€</span>
            <span className="grid h-8 w-8 place-items-center">
                {onToggleOverride && (
                    <button type="button" onClick={onToggleOverride} aria-label={isOverridden ? 'Επιστροφή σε αυτόματο υπολογισμό' : 'Χειροκίνητη επεξεργασία'} className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900">
                        {isOverridden ? <Unlock size={15} /> : <Lock size={15} />}
                    </button>
                )}
            </span>
        </div>
    </div>
));
