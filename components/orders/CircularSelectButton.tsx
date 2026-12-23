import React from 'react';
import { Check, Minus } from 'lucide-react';

export const ORDER_BULK_SELECTED_ROW_CLASS =
    'border-laurel-500 bg-laurel-50 ring-1 ring-laurel-500';

export function CircularSelectButton({
    selected,
    someSelected = false,
    onToggle,
    title,
    className = '',
}: {
    selected: boolean;
    someSelected?: boolean;
    onToggle: () => void;
    title?: string;
    className?: string;
}) {
    const label = title ?? (selected ? 'Αποεπιλογή' : 'Επιλογή παραγγελίας');
    return (
        <button
            type="button"
            onClick={(event) => {
                event.stopPropagation();
                onToggle();
            }}
            // The invisible `after` area makes the small box easy to hit.
            className={`relative grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors after:absolute after:-inset-2.5 after:content-[''] ${
                selected || someSelected
                    ? 'border-laurel-300 bg-laurel-100 text-laurel-800'
                    : 'border-slate-300 bg-white text-transparent hover:border-slate-500'
            } ${className}`}
            title={label}
            aria-label={label}
            aria-pressed={selected ? true : someSelected ? 'mixed' : false}
        >
            {selected ? <Check size={13} strokeWidth={3} aria-hidden /> : someSelected ? <Minus size={13} strokeWidth={3} aria-hidden /> : null}
        </button>
    );
}
