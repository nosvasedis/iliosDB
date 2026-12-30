import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, ChevronDown, type LucideIcon } from 'lucide-react';
import Spinner from '../ui/Spinner';
import { Button } from '../ui/kit';

/** The parts every settings screen is made of, on a desktop and on a phone. */

export const isPositive = (value: number) => Number.isFinite(value) && value > 0;
export const numberInputValue = (value: number) => (Number.isFinite(value) ? value : '');
export const parseNumberInput = (raw: string) => (raw === '' ? NaN : Number(raw));

export function SettingsSection({ title, description, danger = false, children }: {
    title: string; description?: string; danger?: boolean; children: React.ReactNode;
}) {
    return (
        <section className={`overflow-hidden rounded-2xl border bg-white ${danger ? 'border-red-300' : 'border-slate-200'}`}>
            <div className={`border-b px-5 py-3.5 ${danger ? 'border-red-200 bg-red-50' : 'border-slate-100'}`}>
                <h2 className={`font-display flex items-center gap-2 text-lg font-bold ${danger ? 'text-red-800' : 'text-slate-900'}`}>
                    {danger ? <AlertTriangle size={17} aria-hidden /> : null}{title}
                </h2>
                {description ? <p className={`mt-0.5 text-sm ${danger ? 'text-red-800' : 'text-slate-500'}`}>{description}</p> : null}
            </div>
            <div className="divide-y divide-slate-100">{children}</div>
        </section>
    );
}

const ROW = 'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-5 py-4 sm:flex-nowrap';

function RowText({ title, description }: { title: string; description?: string }) {
    return (
        <span className="block min-w-0 flex-1 basis-56">
            <span className="block text-sm font-semibold text-slate-900">{title}</span>
            {description ? <span className="mt-0.5 block max-w-2xl text-sm leading-relaxed text-slate-500">{description}</span> : null}
        </span>
    );
}

/** One setting: its name, what it does, and its control on the right. */
export function SettingRow({ title, description, control, disabled }: { title: string; description?: string; control: React.ReactNode; disabled?: boolean }) {
    return (
        <div className={`${ROW} ${disabled ? 'opacity-50' : ''}`}>
            <RowText title={title} description={description} />
            <div className="min-w-0 max-w-full shrink-0 max-sm:w-full">{control}</div>
        </div>
    );
}

export function NumberField({ label, name, value, unit, onChange, step = '0.01', min = 0, invalid }: {
    label: string; /** Accessible name, when the visible label alone is not unique. */ name?: string; value: number; unit: string; onChange: (value: number) => void; step?: string; min?: number; invalid?: boolean;
}) {
    return (
        <label className="block text-xs font-semibold text-slate-600">
            {label}
            <span className={`mt-1.5 flex h-10 items-center gap-2 rounded-xl border bg-white px-3 transition-colors max-md:h-11 focus-within:ring-3 ${invalid ? 'border-red-400 focus-within:border-red-500 focus-within:ring-red-500/15' : 'border-slate-200 focus-within:border-laurel-500 focus-within:ring-laurel-500/15 hover:border-slate-300'}`}>
                <input
                    type="number" min={min} step={step}
                    value={numberInputValue(value)}
                    onChange={event => onChange(parseNumberInput(event.target.value))}
                    aria-label={name}
                    aria-invalid={invalid || undefined}
                    className="h-full w-full min-w-0 bg-transparent text-right text-sm font-semibold tabular-nums text-slate-900 outline-hidden max-md:text-base"
                />
                <span className="shrink-0 text-xs font-medium text-slate-500">{unit}</span>
            </span>
        </label>
    );
}

export function ToggleRow({ title, description, checked, onChange, disabled }: {
    title: string; description?: string; checked: boolean; onChange: (checked: boolean) => void; disabled?: boolean;
}) {
    return (
        <label className={`flex items-center justify-between gap-6 px-5 py-4 transition-colors ${disabled ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50'}`}>
            <RowText title={title} description={description} />
            <span className="relative inline-flex shrink-0">
                <input type="checkbox" role="switch" className="peer sr-only" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} />
                <span className="h-6 w-11 rounded-full bg-slate-300 transition-colors peer-checked:bg-laurel-600 peer-focus-visible:ring-3 peer-focus-visible:ring-laurel-500/40" />
                <span className="pointer-events-none absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white transition-transform peer-checked:translate-x-5" />
            </span>
        </label>
    );
}

export function Segmented<T extends string>({ label, value, options, onChange, disabled }: {
    label: string; value: T; options: Array<{ value: T; label: string }>; onChange: (value: T) => void; disabled?: boolean;
}) {
    return (
        <div role="radiogroup" aria-label={label} className="inline-flex items-center gap-0.5 rounded-xl bg-slate-200/60 p-1 max-sm:w-full">
            {options.map(option => (
                <button
                    key={option.value}
                    type="button"
                    role="radio"
                    aria-checked={value === option.value}
                    disabled={disabled}
                    onClick={() => onChange(option.value)}
                    className={`h-8 min-w-24 rounded-lg px-3 text-sm max-md:h-10 max-sm:flex-1 font-semibold transition-colors ${value === option.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                >
                    {option.label}
                </button>
            ))}
        </div>
    );
}

export function ActionRow({ icon: Icon, title, description, action, onClick, disabled, busy, status, primary, danger }: {
    icon: LucideIcon; title: string; description: string; /** Text of the button. */ action: string; onClick: () => void; disabled?: boolean; busy?: boolean; status?: React.ReactNode; primary?: boolean; danger?: boolean;
}) {
    return (
        <div className={ROW}>
            <RowText title={title} description={description} />
            <div className="flex shrink-0 items-center gap-3 max-sm:w-full max-sm:flex-wrap">
                {status}
                <Button
                    variant={primary ? 'primary' : 'secondary'}
                    onClick={onClick}
                    disabled={disabled}
                    className={`max-sm:flex-1 ${danger ? 'border-red-300 text-red-700 hover:border-red-400 hover:bg-red-50' : ''}`}
                >
                    {busy ? <Spinner size={16} aria-hidden /> : <Icon size={16} className={primary ? 'text-white/85' : undefined} aria-hidden />}
                    {action}
                </Button>
            </div>
        </div>
    );
}

export function InfoRow({ label, value, ok }: { label: string; value: React.ReactNode; ok?: boolean }) {
    return (
        <div className="flex items-center justify-between gap-6 px-5 py-3">
            <span className="shrink-0 text-sm text-slate-600">{label}</span>
            <span className={`flex min-w-0 items-center gap-1.5 text-sm font-semibold tabular-nums ${ok === false ? 'text-amber-800' : 'text-slate-900'}`}>
                {ok === true ? <CheckCircle2 size={15} className="shrink-0 text-emerald-600" aria-hidden /> : ok === false ? <AlertCircle size={15} className="shrink-0 text-amber-600" aria-hidden /> : null}
                <span className="truncate">{value}</span>
            </span>
        </div>
    );
}

/** A part that opens on request. Closed, it still says what is set. */
export function FoldSection({ title, value, invalid = false, danger = false, children }: {
    title: string; value?: React.ReactNode; invalid?: boolean; danger?: boolean; children: React.ReactNode;
}) {
    return (
        <details className="group">
            <summary className="flex min-h-14 cursor-pointer list-none items-center gap-3 px-5 py-3 transition-colors active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${danger ? 'text-red-800' : 'text-slate-900'}`}>{title}</span>
                    {invalid ? <span className="mt-0.5 block text-sm font-medium text-red-700">Χρειάζεται διόρθωση</span>
                        : value ? <span className="mt-0.5 block truncate text-sm tabular-nums text-slate-500">{value}</span> : null}
                </span>
                <ChevronDown size={18} className="shrink-0 text-slate-400 transition-transform group-open:rotate-180" aria-hidden />
            </summary>
            {children}
        </details>
    );
}
