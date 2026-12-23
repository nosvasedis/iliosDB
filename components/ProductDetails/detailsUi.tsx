import React from 'react';
import { LucideIcon } from 'lucide-react';

export const detailsInputClass =
    'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500';

export const detailsMonoInputClass = `${detailsInputClass} font-semibold tabular-nums`;

/** Shared margin thresholds for every SKU-card readout (KPI strip, variants table, policy). */
export function getMarginTone(margin: number) {
    if (margin >= 40) return { text: 'text-emerald-700', bg: 'bg-emerald-50', bar: 'bg-emerald-500', ring: 'ring-emerald-200' };
    if (margin >= 20) return { text: 'text-amber-700', bg: 'bg-amber-50', bar: 'bg-amber-500', ring: 'ring-amber-200' };
    return { text: 'text-red-700', bg: 'bg-red-50', bar: 'bg-red-500', ring: 'ring-red-200' };
}

/** A part of the SKU card: heading on a hairline, no frame of its own. */
export function DetailsSection({
    icon: Icon,
    title,
    subtitle,
    actions,
    className = '',
    children,
}: {
    icon: LucideIcon;
    title: React.ReactNode;
    subtitle?: React.ReactNode;
    actions?: React.ReactNode;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <section className={`min-w-0 ${className}`}>
            <div className="mb-4 flex min-h-11 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 pb-2.5">
                <div className="flex min-w-0 flex-1 basis-56 gap-2.5">
                    <Icon size={17} className="mt-0.5 shrink-0 text-slate-400" aria-hidden />
                    <div className="min-w-0">
                        <h4 className="text-base font-semibold leading-snug text-slate-900">{title}</h4>
                        {subtitle ? <p className="text-xs text-slate-500">{subtitle}</p> : null}
                    </div>
                </div>
                {actions}
            </div>
            {children}
        </section>
    );
}

/** One figure of a calculation, with its name above it. Join them with `CalcSign`. */
export function CalcFigure({ label, value, hint, strong = false, valueClass = 'text-slate-900' }: {
    label: React.ReactNode;
    value: React.ReactNode;
    hint?: React.ReactNode;
    strong?: boolean;
    valueClass?: string;
}) {
    return (
        <div className="min-w-0">
            <div className="whitespace-nowrap text-xs text-slate-500">{label}</div>
            <div className={`whitespace-nowrap font-semibold leading-snug tabular-nums ${strong ? 'text-xl' : 'text-lg'} ${valueClass}`}>{value}</div>
            {hint ? <div className="text-[11px] text-slate-500">{hint}</div> : null}
        </div>
    );
}

export const CalcSign = ({ children }: { children: React.ReactNode }) => (
    <span className="mt-4 text-lg leading-snug text-slate-400">{children}</span>
);

export function DetailsField({
    label,
    icon: Icon,
    action,
    className = '',
    children,
}: {
    label: React.ReactNode;
    icon?: LucideIcon;
    action?: React.ReactNode;
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div className={className}>
            <label className="mb-1.5 flex min-h-5 items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                <span className="flex items-center gap-1.5">
                    {Icon ? <Icon size={11} className="text-slate-400" /> : null}
                    {label}
                </span>
                {action}
            </label>
            {children}
        </div>
    );
}

/** Read-only key/value row used in the sidebar record facts. */
export function DetailsFact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-start justify-between gap-3 py-2 text-sm">
            <dt className="shrink-0 text-slate-500">{label}</dt>
            <dd className="min-w-0 text-right font-medium text-slate-900">{children}</dd>
        </div>
    );
}

type ButtonVariant = 'primary' | 'success' | 'secondary' | 'ghost' | 'danger' | 'subtle';
type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_BASE =
    'inline-flex shrink-0 select-none items-center justify-center gap-1.5 whitespace-nowrap font-semibold transition-colors disabled:pointer-events-none disabled:opacity-50';

const BUTTON_SIZES: Record<ButtonSize, string> = {
    sm: 'h-8 rounded-lg px-2.5 text-xs',
    md: 'h-10 rounded-xl px-4 text-sm',
    lg: 'h-10 rounded-xl px-4 text-sm',
};

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
    primary: 'bg-laurel-600 text-white hover:bg-laurel-700',
    success: 'bg-laurel-600 text-white hover:bg-laurel-700',
    secondary: 'border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50',
    subtle: 'bg-slate-100 text-slate-700 hover:bg-slate-200/80 hover:text-slate-900',
    ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
    danger: 'text-red-700 hover:bg-red-50',
};

/** Selected look for toggle buttons (`pressed`), shared by every variant. */
const BUTTON_PRESSED = 'border border-laurel-500 bg-laurel-50 text-slate-900 hover:bg-laurel-100';

export function DetailsButton({
    variant = 'secondary',
    size = 'sm',
    icon: Icon,
    pressed,
    className = '',
    children,
    type = 'button',
    ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    variant?: ButtonVariant;
    size?: ButtonSize;
    icon?: LucideIcon;
    /** Renders as a toggle (aria-pressed) with the shared selected style when true. */
    pressed?: boolean;
    children?: React.ReactNode;
}) {
    const iconSize = size === 'lg' ? 16 : size === 'md' ? 15 : 14;
    return (
        <button
            type={type}
            {...(pressed === undefined ? {} : { 'aria-pressed': pressed })}
            className={`${BUTTON_BASE} ${BUTTON_SIZES[size]} ${pressed ? BUTTON_PRESSED : BUTTON_VARIANTS[variant]} ${className}`}
            {...rest}
        >
            {Icon ? <Icon size={iconSize} className="shrink-0" /> : null}
            {children}
        </button>
    );
}

const ICON_BUTTON_SIZES: Record<'sm' | 'md', string> = { sm: 'h-8 w-8 rounded-lg', md: 'h-10 w-10 rounded-xl' };

export function DetailsIconButton({
    icon: Icon,
    label,
    variant = 'ghost',
    size = 'sm',
    active,
    className = '',
    ...rest
}: Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
    icon: LucideIcon;
    /** Accessible name and tooltip. */
    label: string;
    variant?: 'ghost' | 'danger' | 'subtle';
    size?: 'sm' | 'md';
    active?: boolean;
}) {
    return (
        <button
            type="button"
            title={label}
            aria-label={label}
            className={`${BUTTON_BASE} ${ICON_BUTTON_SIZES[size]} ${active ? 'bg-laurel-50 text-laurel-700' : variant === 'danger' ? 'text-slate-500 hover:bg-red-50 hover:text-red-700' : BUTTON_VARIANTS[variant]} ${className}`}
            {...rest}
        >
            <Icon size={size === 'md' ? 18 : 15} />
        </button>
    );
}

/** On/off switch with a visible label (used for flags such as "Χωρίς χύτευση"). */
export function DetailsSwitch({
    checked,
    onChange,
    label,
}: {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
}) {
    return (
        <button
            type="button"
            role="switch"
            aria-checked={checked}
            onClick={() => onChange(!checked)}
            className={`inline-flex h-8 select-none items-center gap-2 rounded-lg px-2 text-xs font-semibold transition-colors ${checked ? 'text-slate-900' : 'text-slate-500 hover:text-slate-800'} hover:bg-slate-100/80`}
        >
            <span className={`relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full transition-colors duration-200 ${checked ? 'bg-laurel-600' : 'bg-slate-300'}`}>
                <span className={`h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ${checked ? 'translate-x-[15px]' : 'translate-x-0.5'}`} />
            </span>
            {label}
        </button>
    );
}

export function DetailsSubTabs<T extends string>({
    tabs,
    active,
    onChange,
}: {
    tabs: { id: T; label: string; icon?: LucideIcon; hint?: string }[];
    active: T;
    onChange: (id: T) => void;
}) {
    return (
        <div role="tablist" className="inline-flex w-full gap-0.5 rounded-xl bg-slate-200/60 p-1 sm:w-auto">
            {tabs.map((tab) => {
                const isActive = active === tab.id;
                const Icon = tab.icon;
                return (
                    <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={isActive}
                        onClick={() => onChange(tab.id)}
                        className={`flex h-8 min-w-0 flex-1 select-none items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold transition-colors sm:flex-none ${
                            isActive ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'
                        }`}
                    >
                        {Icon ? <Icon size={14} className={isActive ? 'text-laurel-600' : 'text-slate-400'} /> : null}
                        <span className="truncate">{tab.label}</span>
                        {tab.hint ? <span className={`font-mono text-[11px] ${'text-slate-500'}`}>{tab.hint}</span> : null}
                    </button>
                );
            })}
        </div>
    );
}
