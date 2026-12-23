import React from 'react';
import { Mail, Phone } from 'lucide-react';

/** Contacts as one framed list, shared by the seller and store apps: tap the row to open, call or write at the end. */

/** One frame on desktop, edge to edge on phones. */
export const LIST_FRAME =
    'divide-y divide-slate-100 border-b border-slate-200 bg-white lg:mb-6 lg:mt-4 lg:overflow-hidden lg:rounded-2xl lg:border';

/** Several numbers in one field: the first one, digits only, without the name written beside it. */
export const dialNumber = (phone?: string | null) => ((phone || '').split(/[,;/\n]+/).map((part) => part.replace(/\([^)]*\)/g, '').replace(/[^\d+]/g, '')).find(Boolean) || '');

const initialsOf = (name: string) =>
    name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase() || '?';

const ACTION = 'inline-flex h-11 min-w-11 items-center justify-center gap-2 rounded-xl text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 active:bg-slate-100';

export interface ContactRowProps {
    name: string;
    code?: string | null;
    /** Small word after the name, e.g. "Σύστημα". */
    tag?: string;
    detail?: React.ReactNode;
    /** Second line on phones, own column on desktop. */
    aside?: React.ReactNode;
    phone?: string | null;
    email?: string | null;
    onOpen: () => void;
}

export function ContactRow({ name, code, tag, detail, aside, phone, email, onOpen }: ContactRowProps) {
    const dial = dialNumber(phone);

    return (
        <div
            className="flex items-center gap-1 pr-1.5 transition-colors hover:bg-slate-50 lg:pr-3"
            style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 64px' }}
        >
            <button
                type="button"
                onClick={onOpen}
                className="flex min-h-16 min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500"
            >
                <span className="hidden h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-xs font-semibold text-slate-600 sm:grid" aria-hidden>
                    {initialsOf(name)}
                </span>
                <span className="grid min-w-0 flex-1 gap-0.5 lg:grid-cols-[minmax(0,1fr)_11rem] lg:items-center lg:gap-4">
                    <span className="min-w-0">
                        <span className="flex min-w-0 items-baseline gap-2">
                            <span className="truncate text-[15px] font-semibold text-slate-900 lg:text-sm">{name}</span>
                            {code ? <span className="shrink-0 font-mono text-xs text-slate-500">#{code}</span> : null}
                            {tag ? <span className="shrink-0 text-xs text-slate-500">{tag}</span> : null}
                        </span>
                        {detail ? <span className="block truncate text-xs text-slate-500">{detail}</span> : null}
                    </span>
                    {aside ? <span className="block truncate text-xs text-slate-500">{aside}</span> : null}
                </span>
            </button>
            <div className="flex shrink-0 items-center lg:w-60 lg:justify-end">
                {dial ? (
                    <a href={`tel:${dial}`} aria-label={`Κλήση ${name}`} title={phone || undefined} className={`${ACTION} lg:min-w-0 lg:px-3`}>
                        <Phone size={18} className="shrink-0" aria-hidden />
                        <span className="hidden max-w-36 truncate text-sm tabular-nums lg:inline">{dial}</span>
                    </a>
                ) : null}
                {email ? (
                    <a href={`mailto:${email}`} aria-label={`Email ${name}`} title={email} className={ACTION}>
                        <Mail size={18} aria-hidden />
                    </a>
                ) : null}
            </div>
        </div>
    );
}
