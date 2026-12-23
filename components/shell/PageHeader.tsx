import React from 'react';
import { ScanLine, Search, X, type LucideIcon } from 'lucide-react';
import DesktopPageHeader from '../DesktopPageHeader';
import { useViewport } from './viewport';

interface Props {
    icon: LucideIcon;
    title: string;
    subtitle?: string;
    /** Back button or similar, before the icon. */
    leading?: React.ReactNode;
    /** Main action (right side). */
    actions?: React.ReactNode;
    /** Second row: search, tabs, chips. */
    below?: React.ReactNode;
}

/**
 * One header for every seller and store screen: the desktop app's DesktopPageHeader on wide
 * screens, a compact title row on phones. Rendered outside the
 * page's scroll area so it stays put without sticky positioning.
 */
export default function PageHeader({ icon: Icon, title, subtitle, leading, actions, below }: Props) {
    const { isDesktop } = useViewport();

    if (isDesktop) {
        return (
            <DesktopPageHeader
                icon={Icon}
                title={title}
                subtitle={subtitle}
                leading={leading}
                tail={actions}
                below={below}
                padding="compact"
            />
        );
    }

    return (
        <header className="shrink-0 border-b border-slate-200 bg-slate-50 px-3 pb-3 pt-[max(0.5rem,env(safe-area-inset-top,0px))] min-[400px]:px-4">
            <div className="flex min-h-11 items-center gap-2.5">
                {leading ?? (
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-laurel-100 text-laurel-700">
                        <Icon size={18} aria-hidden />
                    </div>
                )}
                <div className="min-w-0 flex-1">
                    <h1 className="truncate font-display text-lg font-bold leading-tight text-slate-900">{title}</h1>
                    {subtitle ? <p className="truncate text-xs text-slate-500">{subtitle}</p> : null}
                </div>
                {actions ? <div className="flex shrink-0 items-center gap-1.5">{actions}</div> : null}
            </div>
            {below ? <div className="mt-2">{below}</div> : null}
        </header>
    );
}

/** Search field of seller and store screens: 44px and 16px text on touch, the kit size on desktop. */
export function SearchField({
    value,
    onChange,
    placeholder,
    trailing,
    autoFocus,
}: {
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    trailing?: React.ReactNode;
    autoFocus?: boolean;
}) {
    return (
        <div className="flex h-11 min-w-0 flex-1 items-center rounded-xl border border-slate-200 bg-white pl-3 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300 lg:h-10">
            <Search size={16} className="shrink-0 text-slate-400" aria-hidden />
            <input
                type="search"
                inputMode="search"
                enterKeyHint="search"
                autoComplete="off"
                autoCorrect="off"
                spellCheck={false}
                autoFocus={autoFocus}
                value={value}
                onChange={(e) => onChange(e.target.value)}
                placeholder={placeholder}
                aria-label={placeholder}
                className="h-full min-w-0 flex-1 bg-transparent px-2 text-base text-slate-900 outline-hidden placeholder:text-slate-400 lg:text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {value ? (
                <button
                    type="button"
                    onClick={() => onChange('')}
                    aria-label="Καθαρισμός αναζήτησης"
                    className="flex h-full w-11 shrink-0 items-center justify-center rounded-xl text-slate-500 transition-colors hover:text-slate-900 lg:w-9"
                >
                    <X size={16} aria-hidden />
                </button>
            ) : null}
            {trailing}
        </div>
    );
}

/** Square icon button beside the search field; `active` marks filters that are on. */
export function IconButton({
    onClick,
    label,
    active = false,
    badge,
    children,
}: {
    onClick: () => void;
    label: string;
    active?: boolean;
    badge?: number;
    children: React.ReactNode;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            title={label}
            className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition-colors lg:h-10 lg:w-10 ${
                active
                    ? 'border-laurel-500 bg-laurel-50 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
            }`}
        >
            {children}
            {badge ? (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-laurel-600 px-1 text-[11px] font-semibold leading-none tabular-nums text-white">
                    {badge}
                </span>
            ) : null}
        </button>
    );
}

/** Barcode scan, inside the end of the search field. */
export function ScanButton({ onClick }: { onClick: () => void }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label="Σάρωση"
            title="Σάρωση"
            className="flex h-full w-11 shrink-0 items-center justify-center rounded-r-xl border-l border-slate-200 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
        >
            <ScanLine size={18} aria-hidden />
        </button>
    );
}
