import React, { useId } from 'react';
import RetailBadge from './RetailBadge';

interface Props {
    value: string;
    onChange: (value: string) => void;
    onChangeCustomer: () => void;
}

/** Edit the real client directly while preserving the retail account behind the scenes. */
export default function RetailClientField({ value, onChange, onChangeCustomer }: Props) {
    const id = useId();
    return <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
            <label htmlFor={id} className="text-xs font-semibold text-slate-600">Ονοματεπώνυμο πελάτη</label>
            <button type="button" onClick={onChangeCustomer} className="text-xs font-medium text-slate-500 underline underline-offset-2 hover:text-slate-800">Αλλαγή πελάτη</button>
        </div>
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 transition-colors hover:border-slate-300 focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15">
            <input id={id} value={value} onChange={event => onChange(event.target.value)}
                aria-describedby={`${id}-hint`} autoComplete="name" placeholder="π.χ. Μαρία Παπαδοπούλου"
                className="min-w-0 flex-1 bg-transparent py-2 text-sm font-semibold text-slate-900 outline-hidden placeholder:font-normal" />
            <RetailBadge />
        </div>
        <p id={`${id}-hint`} className="text-xs text-slate-500">Αυτό το όνομα εμφανίζεται στην παραγγελία και στα PDF.</p>
    </div>;
}
