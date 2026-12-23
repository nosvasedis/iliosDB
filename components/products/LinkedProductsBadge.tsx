import React from 'react';
import { Link2 } from 'lucide-react';
import { formatNumber } from '../../utils/numberFormat';
import { formatLinkedSkusTitle } from '../../features/products/productLinks';

interface Props {
    linkedSkus: string[];
    onOpen: (anchor: HTMLElement) => void;
    className?: string;
    /** `dark` sits on photos; `light` sits on white surfaces. */
    tone?: 'dark' | 'light';
    size?: 'sm' | 'md';
}

/** Small «σετ» indicator: opens the fan (βεντάλια) of linked products. */
export default function LinkedProductsBadge({ linkedSkus, onOpen, className = '', tone = 'dark', size = 'md' }: Props) {
    if (linkedSkus.length === 0) return null;
    const toneClass = tone === 'dark'
        ? 'border-white/20 bg-ink/80 text-white hover:bg-ink'
        : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900';
    const sizeClass = size === 'sm' ? 'h-6 min-w-6 px-1.5 text-[11px]' : 'h-7 min-w-7 px-2 text-[11px]';
    return (
        <button
            type="button"
            title={formatLinkedSkusTitle(linkedSkus)}
            aria-label={`Συνδεδεμένα προϊόντα: ${linkedSkus.join(', ')}`}
            aria-haspopup="dialog"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onOpen(event.currentTarget);
            }}
            className={`z-20 inline-flex items-center justify-center gap-1 rounded-full border font-semibold transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-laurel-500 ${toneClass} ${sizeClass} ${className}`}
        >
            <Link2 size={size === 'sm' ? 11 : 12} className={tone === 'dark' ? 'text-laurel-700' : 'text-laurel-600'} strokeWidth={2.75} />
            <span className="tabular-nums">{formatNumber(linkedSkus.length)}</span>
        </button>
    );
}
