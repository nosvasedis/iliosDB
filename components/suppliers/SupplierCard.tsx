import React, { useEffect, useState } from 'react';
import { Globe, Mail, MapPin, Phone, ShoppingCart, Truck, type LucideIcon } from 'lucide-react';
import type { Supplier } from '../../types';
import { formatNumber } from '../../utils/numberFormat';
import { formatEuro } from '../../features/finance/financeMath';
import { IconButton, StatusPill } from '../ui/kit';
import { formatRelativeDay, supplierContactPerson, supplierInitials, type SupplierStats } from './supplierUi';
import { PARTY_KIND_META } from '../finance/financeUi';

const BADGE = 'inline-flex h-5 shrink-0 items-center gap-1 whitespace-nowrap rounded-md bg-slate-100 px-1.5 text-xs font-medium text-slate-600';

/** What the contact is to the workshop. Not a status, so it stays neutral. */
export function SupplierKindBadge({ kind }: { kind: Supplier['kind'] }) {
    const meta = PARTY_KIND_META[kind || 'supplier'];
    const Icon = meta.icon;
    return <span className={BADGE}><Icon size={12} aria-hidden="true" />{meta.label}</span>;
}

export function SupplierCarrierBadge() {
    return <span className={BADGE} title="Χρησιμοποιείται ως μεταφορέας στα δελτία αποστολής"><Truck size={12} aria-hidden="true" />Μεταφορέας</span>;
}

const AVATAR_SIZE = {
    sm: 'h-9 w-9 rounded-xl text-xs',
    md: 'h-11 w-11 rounded-xl text-sm',
    lg: 'h-14 w-14 rounded-2xl text-lg',
} as const;

/** The logo, or initials on the same quiet surface customers have. */
export function SupplierAvatar({ name, logoUrl, size = 'md' }: { name: string; logoUrl?: string | null; size?: keyof typeof AVATAR_SIZE }) {
    const [failed, setFailed] = useState(false);
    useEffect(() => setFailed(false), [logoUrl]);
    if (logoUrl && !failed) {
        return (
            <div className={`flex shrink-0 items-center justify-center overflow-hidden border border-slate-200 bg-white p-1 ${AVATAR_SIZE[size]}`}>
                <img src={logoUrl} alt={name} loading="lazy" onError={() => setFailed(true)} className="h-full w-full object-contain" />
            </div>
        );
    }
    return (
        <div className={`flex shrink-0 items-center justify-center bg-slate-200/70 font-semibold text-slate-700 ${AVATAR_SIZE[size]}`} aria-hidden="true">
            {supplierInitials(name || '?')}
        </div>
    );
}

/** Columns of the directory. The balance exists only for those who can see finances. */
const COLUMNS = {
    withBalance: 'lg:grid-cols-[minmax(0,1fr)_9.5rem_3.75rem_3rem_4.25rem_4.75rem_5.5rem_2.5rem] xl:grid-cols-[minmax(0,1fr)_12rem_4.5rem_4rem_6rem_6.5rem_7.5rem_2.5rem]',
    plain: 'lg:grid-cols-[minmax(0,1fr)_10.5rem_4rem_3.25rem_4.5rem_6rem_2.5rem] xl:grid-cols-[minmax(0,1fr)_13rem_5rem_4.5rem_6.5rem_8rem_2.5rem]',
} as const;

export function SupplierListHead({ showBalance }: { showBalance: boolean }) {
    return (
        <div aria-hidden="true" className={`hidden items-center gap-3 rounded-t-2xl border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-500 lg:grid ${showBalance ? COLUMNS.withBalance : COLUMNS.plain}`}>
            <span>Επωνυμία</span>
            <span>Επικοινωνία</span>
            <span className="text-right">Προϊόντα</span>
            <span className="text-right">Υλικά</span>
            <span className="text-right">Εκκρεμείς</span>
            {showBalance && <span className="text-right">Υπόλοιπο</span>}
            <span className="text-right">Τελευταία εντολή</span>
            <span />
        </div>
    );
}

const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');

function ContactLine({ icon: Icon, href, external, children }: { icon: LucideIcon; href?: string; external?: boolean; children: string }) {
    const body = <><Icon size={12} className="shrink-0 text-slate-400" aria-hidden="true" /><span className="truncate">{children}</span></>;
    const look = 'flex w-fit max-w-full items-center gap-1.5 text-xs text-slate-600';
    return href
        ? <a href={href} title={children} onClick={(event) => event.stopPropagation()} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})} className={`${look} hover:text-slate-900 hover:underline`}>{body}</a>
        : <span title={children} className={look}>{body}</span>;
}

function Amount({ label, value }: { label: string; value: number }) {
    return (
        <span className={`hidden text-right text-sm tabular-nums lg:block ${value ? 'text-slate-700' : 'text-slate-400'}`} aria-label={`${label}: ${formatNumber(value)}`}>
            {value ? formatNumber(value) : '—'}
        </span>
    );
}

interface Props {
    supplier: Supplier;
    stats: SupplierStats;
    onOpen: () => void;
    onNewOrder: () => void;
    /** What the workshop owes; `undefined` when the user cannot see finances. */
    balance?: number;
    /** Linked to a carrier used on delivery notes (legal_carriers.supplier_id). */
    isCarrier?: boolean;
}

/** One line of the directory: who, how to reach them, what they supply, what is open. */
export default function SupplierCard({ supplier, stats, onOpen, onNewOrder, balance, isCarrier }: Props) {
    const showBalance = balance !== undefined;
    const contactPerson = supplierContactPerson(supplier);
    const owes = Math.abs(balance || 0) > 0.01;
    // Two ways to reach them fit in a row; the rest is in the supplier's file.
    const contact = [
        supplier.phone && <ContactLine key="phone" icon={Phone} href={`tel:${supplier.phone}`}>{supplier.phone}</ContactLine>,
        supplier.email && <ContactLine key="email" icon={Mail} href={`mailto:${supplier.email}`}>{supplier.email}</ContactLine>,
        supplier.website && <ContactLine key="website" icon={Globe} href={supplier.website} external>{shortUrl(supplier.website)}</ContactLine>,
        supplier.address && <ContactLine key="address" icon={MapPin}>{supplier.address}</ContactLine>,
    ].filter(Boolean).slice(0, 2);

    return (
        <div
            onClick={onOpen}
            className={`grid cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-b border-slate-100 px-4 py-2.5 transition-colors hover:bg-slate-50 ${showBalance ? COLUMNS.withBalance : COLUMNS.plain}`}
        >
            <div className="flex min-w-0 items-center gap-3">
                <SupplierAvatar name={supplier.name} logoUrl={supplier.logo_url} size="sm" />
                <div className="min-w-0">
                    <button type="button" onClick={(event) => { event.stopPropagation(); onOpen(); }} className="block max-w-full truncate text-left text-sm font-semibold text-slate-900 hover:underline" title={supplier.name}>{supplier.name}</button>
                    <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-slate-500">
                        <SupplierKindBadge kind={supplier.kind} />
                        {isCarrier && <SupplierCarrierBadge />}
                        {contactPerson && <span className="truncate" title={contactPerson}>{contactPerson}</span>}
                    </div>
                </div>
            </div>

            <div className="min-w-0 space-y-0.5 max-lg:order-last max-lg:col-span-2">
                {contact.length ? contact : <span className="text-sm text-slate-400" title="Δεν έχουν καταχωριστεί στοιχεία επικοινωνίας.">—</span>}
                <p className="text-xs tabular-nums text-slate-500 lg:hidden">
                    {formatNumber(stats.productCount)} προϊόντα · {formatNumber(stats.materialCount)} υλικά
                    {stats.pendingOrderCount > 0 && <span className="font-semibold text-amber-800"> · {formatNumber(stats.pendingOrderCount)} εκκρεμείς</span>}
                    {showBalance && owes && ` · υπόλοιπο ${formatEuro(balance)}`}
                </p>
            </div>

            <Amount label="Προϊόντα" value={stats.productCount} />
            <Amount label="Υλικά" value={stats.materialCount} />
            <span className="hidden text-right lg:block">
                {stats.pendingOrderCount > 0
                    ? <StatusPill tone="warning"><span className="tabular-nums" title={`${formatNumber(stats.pendingPieces)} τεμ. σε αναμονή`}>{formatNumber(stats.pendingOrderCount)}</span></StatusPill>
                    : <span className="text-sm text-slate-400" aria-label="Εκκρεμείς: 0">—</span>}
            </span>
            {showBalance && (
                <span className={`hidden truncate text-right text-sm tabular-nums lg:block ${owes ? 'font-semibold text-slate-900' : 'text-slate-400'}`}>{owes ? formatEuro(balance) : '—'}</span>
            )}
            <span className="hidden text-right text-sm text-slate-600 lg:block">{stats.lastOrderAt ? formatRelativeDay(stats.lastOrderAt) : <span className="text-slate-400" title="Καμία εντολή ακόμη">—</span>}</span>

            <IconButton icon={ShoppingCart} label={`Νέα εντολή αγοράς: ${supplier.name}`} onClick={(event) => { event.stopPropagation(); onNewOrder(); }} />
        </div>
    );
}
