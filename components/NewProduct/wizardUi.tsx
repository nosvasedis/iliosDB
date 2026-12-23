import React from 'react';
import { Gender } from '../../types';
import { getVariantComponents } from '../../utils/pricingEngine';
import { getSkuFinishBadgeSurface } from '../../utils/skuColoring';
import SkuColorizedText from '../SkuColorizedText';

// Shared building blocks for the Νέο Προϊόν wizard so every step reads as one surface.

export const npInputClass =
    'h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-500';

export const npMonoInputClass = `${npInputClass} font-mono uppercase placeholder:font-sans placeholder:normal-case`;

export const npLabelClass = 'mb-1.5 block text-xs font-semibold text-slate-600';

type Tone = 'emerald' | 'amber' | 'slate' | 'rose';

const VALUE_TONE: Record<Tone, string> = {
    emerald: 'text-emerald-700',
    amber: 'text-amber-700',
    slate: 'text-slate-900',
    rose: 'text-red-700',
};

/** Title of the current step. The rail above already shows its number. */
export function StepHeader({ title, subtitle, aside }: { title: string; subtitle?: string; aside?: React.ReactNode }) {
    return (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
                <h3 className="text-xl font-semibold tracking-tight text-slate-900">{title}</h3>
                {subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}
            </div>
            {aside && <div className="flex flex-wrap items-center gap-x-5 gap-y-2">{aside}</div>}
        </div>
    );
}

interface PanelProps {
    title?: string;
    subtitle?: string;
    actions?: React.ReactNode;
    className?: string;
    bodyClassName?: string;
    children: React.ReactNode;
}

/** One group of decisions: a heading on a hairline, no frame of its own. */
export function Panel({ title, subtitle, actions, className = '', bodyClassName = '', children }: PanelProps) {
    return (
        <section className={`min-w-0 ${className}`}>
            {title && (
                <div className="mb-4 flex min-h-11 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200 pb-2.5">
                    <div className="min-w-0">
                        <h4 className="text-base font-semibold leading-snug text-slate-900">{title}</h4>
                        {subtitle && <p className="text-xs text-slate-500">{subtitle}</p>}
                    </div>
                    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
                </div>
            )}
            <div className={bodyClassName}>{children}</div>
        </section>
    );
}

interface ToggleProps {
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: string;
    description?: string;
    id: string;
}

export function Toggle({ checked, onChange, label, description, id }: ToggleProps) {
    return (
        <label htmlFor={id} className="flex cursor-pointer select-none items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-slate-50">
            <button
                id={id}
                type="button"
                role="switch"
                aria-checked={checked}
                onClick={() => onChange(!checked)}
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-laurel-600' : 'bg-slate-300'}`}
            >
                <span className={`absolute left-0.5 top-0.5 h-4 w-4 rounded-full bg-white transition-transform ${checked ? 'translate-x-4' : ''}`} />
            </button>
            <span className="min-w-0">
                <span className="block text-sm font-semibold text-slate-800">{label}</span>
                {description && <span className="block text-xs text-slate-500">{description}</span>}
            </span>
        </label>
    );
}

/** One figure next to a step title. */
export function StatPill({ label, value, tone = 'slate' }: { label: string; value: React.ReactNode; tone?: Tone }) {
    return (
        <div className="flex items-baseline gap-2">
            <span className="text-sm text-slate-500">{label}</span>
            <span className={`text-lg font-semibold tabular-nums ${VALUE_TONE[tone]}`}>{value}</span>
        </div>
    );
}

interface VariantSuffixBadgeProps {
    suffix: string;
    gender?: Gender | '';
    /** Master SKU shown before the suffix; omit for a suffix-only badge. */
    sku?: string;
    size?: 'sm' | 'md' | 'lg';
    className?: string;
}

const BADGE_SIZE: Record<NonNullable<VariantSuffixBadgeProps['size']>, string> = {
    sm: 'h-7 min-w-12 px-2 text-xs rounded-lg',
    md: 'h-9 min-w-16 px-2.5 text-sm rounded-lg',
    lg: 'h-12 min-w-22 px-3 text-lg rounded-xl',
};

/** Finish-tinted surface with finish/stone coloured letters, matching the registry cards. */
export function VariantSuffixBadge({ suffix, gender, sku, size = 'md', className = '' }: VariantSuffixBadgeProps) {
    const resolvedGender = (gender || Gender.Unisex) as Gender;
    const { finish } = getVariantComponents(suffix, resolvedGender);
    const surface = getSkuFinishBadgeSurface(finish.code);
    return (
        <span className={`inline-flex shrink-0 items-center justify-center border font-mono ${surface} ${BADGE_SIZE[size]} ${className}`}>
            {suffix || sku ? (
                <SkuColorizedText sku={sku || ''} suffix={suffix} gender={resolvedGender} mono />
            ) : (
                <span className="font-semibold text-slate-400">BAS</span>
            )}
        </span>
    );
}
