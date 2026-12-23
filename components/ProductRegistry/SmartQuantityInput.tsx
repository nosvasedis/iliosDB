import { formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { Check, RefreshCcw } from 'lucide-react';

interface SmartQuantityInputProps {
    value: number;
    onChange: (val: number) => void;
    stonesPerStrand?: number;
}

export const SmartQuantityInput: React.FC<SmartQuantityInputProps> = React.memo(({
    value,
    onChange,
    stonesPerStrand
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
        <div className="flex items-center gap-2 relative">
            <input
                type="number"
                value={value}
                onChange={(e) => onChange(parseFloat(e.target.value))}
                className="h-9 w-20 rounded-lg border border-slate-200 bg-white px-2 text-center text-sm font-semibold tabular-nums outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
            />
            {stonesPerStrand && stonesPerStrand > 1 && (
                <div className="relative">
                    <button
                        onClick={() => setShowStrandInput(!showStrandInput)}
                        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                        title="Εισαγωγή ως Κορδόνια"
                        aria-label="Εισαγωγή ως Κορδόνια"
                        type="button"
                    >
                        <RefreshCcw size={14} />
                    </button>
                    {showStrandInput && (
                        <div className="absolute top-full right-0 mt-2 z-50 w-52 rounded-xl border border-slate-200 bg-white p-3 text-left shadow-lg animate-in fade-in">
                            <div className="mb-1.5 text-xs font-semibold text-slate-600">Κορδόνια ({formatNumber(stonesPerStrand)} πέτρες)</div>
                            <div className="flex gap-2">
                                <input
                                    type="number"
                                    step="0.1"
                                    placeholder="1,5"
                                    value={strandInput}
                                    onChange={e => setStrandInput(e.target.value)}
                                    className="h-9 w-full rounded-lg border border-slate-200 px-2 text-sm outline-hidden focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15"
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
