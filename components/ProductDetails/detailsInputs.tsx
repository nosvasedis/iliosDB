import { formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { Check, Hammer, Lock, RefreshCcw, Unlock } from 'lucide-react';

export const SmartQuantityInput = React.memo(({
    value,
    onChange,
    stonesPerStrand
}: {
    value: number,
    onChange: (val: number) => void,
    stonesPerStrand?: number
}) => {
    const [strandInput, setStrandInput] = useState<string>('');
    const [showStrandInput, setShowStrandInput] = useState(false);

    const applyStrands = () => {
        const strands = parseFloat(strandInput);
        if (!isNaN(strands) && stonesPerStrand) {
            onChange(Math.round(strands * stonesPerStrand));
        }
        setShowStrandInput(false);
        setStrandInput('');
    };

    return (
        <div className="relative flex items-center gap-1.5">
            <input
                type="number"
                value={value}
                onChange={(e) => onChange(parseFloat(e.target.value))}
                className="h-9 w-16 rounded-lg border border-slate-200 bg-white px-1.5 text-center text-sm font-semibold text-slate-800 outline-hidden focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/15"
            />
            {stonesPerStrand && stonesPerStrand > 1 && (
                <div className="relative">
                    <button
                        type="button"
                        onClick={() => setShowStrandInput(!showStrandInput)}
                        className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50"
                        aria-label="Εισαγωγή ως Κορδόνια"
                        title="Εισαγωγή ως Κορδόνια"
                    >
                        <RefreshCcw size={13} />
                    </button>
                    {showStrandInput && (
                        <div className="absolute right-0 top-full z-50 mt-2 w-48 rounded-xl border border-slate-200 bg-white p-3 shadow-lg animate-in fade-in">
                            <div className="mb-1.5 text-xs font-semibold text-slate-600">Κορδόνια ({formatNumber(stonesPerStrand)} πέτρες)</div>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    step="0.1"
                                    placeholder="1,5"
                                    value={strandInput}
                                    onChange={e => setStrandInput(e.target.value)}
                                    className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm outline-hidden focus:border-laurel-500"
                                    autoFocus
                                    onKeyDown={e => e.key === 'Enter' && applyStrands()}
                                />
                                <button type="button" onClick={applyStrands} aria-label="Εφαρμογή" className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-laurel-600 text-white hover:bg-laurel-700">
                                    <Check size={14} />
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
});

export const LaborCostInput = React.memo(({ label, value, onChange, override, onToggleOverride, readOnly = false, icon = <Hammer size={14} /> }: { label: string, value: number, onChange: (v: number) => void, override?: boolean, onToggleOverride?: () => void, readOnly?: boolean, icon?: React.ReactNode }) => (
    <div className="flex items-center justify-between gap-3 py-2">
        <span className="flex items-center gap-2 text-sm text-slate-700">
            <span className="text-slate-400">{icon}</span>
            {label}
        </span>
        <div className="flex items-center gap-2">
            <input
                type="number" step="0.01"
                value={value}
                onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
                readOnly={readOnly || (onToggleOverride && !override)}
                className={`h-9 w-24 rounded-lg border border-slate-200 bg-white px-2 text-right text-sm tabular-nums outline-hidden transition-colors focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/15 ${readOnly || (onToggleOverride && !override) ? 'text-slate-400' : 'font-semibold text-slate-800'}`}
            />
            {onToggleOverride && (
                <button type="button" onClick={onToggleOverride} className={`grid h-9 w-9 place-items-center rounded-lg transition-colors ${override ? 'bg-amber-100 text-amber-800 hover:bg-amber-200' : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'}`}>
                    {override ? <Unlock size={14} /> : <Lock size={14} />}
                </button>
            )}
            <span className="text-xs font-medium text-slate-400">€</span>
        </div>
    </div>
));

export const SummaryRow = React.memo(({ label, value, sub, color }: { label: string, value: string, sub?: string, color: string }) => (
    <div className="flex items-center justify-between py-2">
        <div className="flex items-center gap-2">
            <div className={`h-2 w-2 rounded-full ${color}`}></div>
            <span className="text-sm text-slate-700">{label}</span>
        </div>
        <div className="text-right">
            <div className="text-sm font-semibold tabular-nums text-slate-900">{value}</div>
            {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
        </div>
    </div>
));
