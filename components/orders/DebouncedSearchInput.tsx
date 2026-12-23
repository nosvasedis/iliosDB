import React, { useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { INPUT } from '../ui/kit';

type Props = {
    value: string;
    onDebouncedChange: (value: string) => void;
    debounceMs?: number;
    placeholder?: string;
    className?: string;
    inputClassName?: string;
    iconSize?: number;
};

/**
 * Search field with local state so parent list/filter logic does not re-run on every keystroke.
 */
export default function DebouncedSearchInput({
    value,
    onDebouncedChange,
    debounceMs = 220,
    placeholder,
    className = 'relative',
    inputClassName,
    iconSize = 16,
}: Props) {
    const [localValue, setLocalValue] = useState(value);

    useEffect(() => {
        setLocalValue(value);
    }, [value]);

    useEffect(() => {
        const handle = window.setTimeout(() => onDebouncedChange(localValue), debounceMs);
        return () => window.clearTimeout(handle);
    }, [localValue, debounceMs, onDebouncedChange]);

    return (
        <div className={className}>
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={iconSize} aria-hidden />
            <input
                type="text"
                placeholder={placeholder}
                value={localValue}
                onChange={(e) => setLocalValue(e.target.value)}
                aria-label={placeholder}
                className={inputClassName ?? `h-10 pl-9 pr-9 ${INPUT}`}
            />
            {!inputClassName && localValue ? (
                <button
                    type="button"
                    onClick={() => setLocalValue('')}
                    aria-label="Καθαρισμός αναζήτησης"
                    title="Καθαρισμός αναζήτησης"
                    className="absolute right-1.5 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                    <X size={15} aria-hidden />
                </button>
            ) : null}
        </div>
    );
}
