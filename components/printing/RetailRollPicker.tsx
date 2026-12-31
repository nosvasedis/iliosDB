import React from 'react';
import { Check } from 'lucide-react';
import { RETAIL_ROLLS, type RetailRoll } from '../../features/printing/retailRolls';

/** Drawn in millimetres. Both rolls share one scale, so the smaller one also looks smaller. */
const SHAPES: Record<RetailRoll, { frame?: string; tail: string; panes: string; folds: string; qr: number; sun: number; sunSize: number; text: number }> = {
    1: {
        tail: 'M4.5 3h30.5q1 0 1 1v2.7h1.5v3.5H2q-1 0-1-1V7.7q0-1 1-1h1.5V4q0-1 1-1z',
        panes: 'M38 3h41q1 0 1 1v8q0 1-1 1H38q-1 0-1-1V4q0-1 1-1z',
        folds: 'M4 6.7h31M58.5 3v10',
        qr: 40, sun: 53, sunSize: 3.8, text: 69.2,
    },
    2: {
        frame: 'M2 1h70q1 0 1 1v12q0 1-1 1H2q-1 0-1-1V2q0-1 1-1z',
        tail: 'M39 7h31q1 0 1 1t-1 1H39z',
        panes: 'M4 3h34q1 0 1 1v8q0 1-1 1H4q-1 0-1-1V4q0-1 1-1z',
        folds: 'M20.5 3v10',
        qr: 4.8, sun: 16.4, sunSize: 2.7, text: 29.8,
    },
};
const QR_DOTS = 'M0 0h2.6v2.6h-2.6zm.45.45v1.7h1.7v-1.7zm.4.4h.9v.9h-.9zM5.4 0h2.6v2.6h-2.6zm.45.45v1.7h1.7v-1.7zm.4.4h.9v.9h-.9zM0 5.4h2.6v2.6h-2.6zm.45.45v1.7h1.7v-1.7zm.4.4h.9v.9h-.9zM3.5.4h1v1.4h-1zM3.4 3h1.2v1.2H3.4zM5.4 3.6h1.1v1H5.4zM.6 3.6h1.4v.9H.6zM7 4.8h1v1.4H7zM3.6 5.2h1.2v1H3.6zM5.2 6.8h1.4V8H5.2zM3.4 7.2h1V8h-1z';

export function RetailRollPicture({ roll, className }: { roll: RetailRoll; className?: string }) {
    const shape = SHAPES[roll];
    const rays = Array.from({ length: 16 }, (_, i) => {
        const radius = shape.sunSize * (i % 2 ? 0.45 : 1);
        const angle = Math.PI * i / 8;
        return `${(shape.sun + radius * Math.sin(angle)).toFixed(2)},${(8 - radius * Math.cos(angle)).toFixed(2)}`;
    }).join(' ');
    return (
        <svg viewBox="0 0 81 16" className={className} aria-hidden="true">
            {shape.frame && <path d={shape.frame} className="fill-white stroke-slate-300" strokeWidth="0.25" />}
            <path d={shape.tail} className="fill-amber-100 stroke-slate-500" strokeWidth="0.3" />
            <path d={shape.panes} className="fill-white stroke-slate-500" strokeWidth="0.3" />
            <path d={shape.folds} className="fill-none stroke-slate-400" strokeWidth="0.25" strokeDasharray="1 0.6" />
            <path d={QR_DOTS} fillRule="evenodd" transform={`translate(${shape.qr} 4)`} className="fill-slate-900" />
            <polygon points={rays} className="fill-none stroke-slate-900" strokeWidth="0.35" strokeLinejoin="round" />
            <circle cx={shape.sun} cy="8" r={shape.sunSize * 0.2} className="fill-slate-900" />
            <text x={shape.text} y="7.4" textAnchor="middle" fontSize="3.6" fontWeight="700" className="fill-slate-900">SK245</text>
            <text x={shape.text} y="11" textAnchor="middle" fontSize="1.9" fontWeight="700" className="fill-slate-900">ILIOS KOSMIMA</text>
        </svg>
    );
}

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
                        <span className="mt-3 block rounded-lg bg-slate-200 p-2"><RetailRollPicture roll={roll} className="block h-auto w-full" /></span>
                    </button>
                );
            })}
        </div>
    );
}
