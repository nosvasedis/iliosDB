import React from 'react';
import { Check } from 'lucide-react';
import { RETAIL_ROLLS, type RetailRoll } from '../../features/printing/retailRolls';
import type { Product } from '../../types';
import LabelPreview from './LabelPreview';

/** Any code will do: it only shows where things are printed. */
const SAMPLE = { sku: 'SK245X' } as Product;

export default function RetailRollPicker({ value, onChange }: { value: RetailRoll; onChange: (roll: RetailRoll) => void }) {
    return (
        <div role="radiogroup" aria-label="Ρολό λιανικής" className="grid gap-3 p-5 max-sm:p-4 sm:grid-cols-2">
            {([1, 2] as const).map(roll => {
                const { title, tail, size } = RETAIL_ROLLS[roll];
                const selected = value === roll;
                return (
                    <button
                        key={roll}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        aria-label={`Ρολό ${roll}, ${title}, ${tail}, ${size}`}
                        onClick={() => onChange(roll)}
                        className={`min-w-0 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-hidden focus-visible:ring-3 focus-visible:ring-laurel-500/30 ${selected ? 'border-laurel-500 bg-laurel-50 ring-1 ring-laurel-500' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                    >
                        <span className="flex items-center gap-3">
                            <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl font-bold ${selected ? 'bg-laurel-600 text-white' : 'bg-slate-100 text-slate-700'}`}>{roll}</span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-sm font-semibold text-slate-900">{title}</span>
                                <span className="block text-xs text-slate-500">{tail} · {size}</span>
                            </span>
                            {selected && <Check size={20} className="shrink-0 text-laurel-700" aria-hidden="true" />}
                        </span>
                        <span className="mt-3 block rounded-lg bg-slate-200 p-2"><LabelPreview format="retail" roll={roll} product={SAMPLE} /></span>
                    </button>
                );
            })}
        </div>
    );
}
