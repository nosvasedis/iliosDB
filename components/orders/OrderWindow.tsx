import React, { useId } from 'react';
import { ChevronRight, type LucideIcon } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DIALOG, DialogFooter, DialogHeader, OVERLAY } from '../ui/kit';

interface OrderWindowProps {
    title: React.ReactNode;
    description?: React.ReactNode;
    icon?: LucideIcon;
    onClose: () => void;
    /** While saving: Escape and the close button do nothing. */
    closeDisabled?: boolean;
    /** Literal stacking class of the overlay, e.g. `z-60`. */
    layer?: string;
    /** Literal max-width class, e.g. `max-w-xl`. */
    width?: string;
    footer?: React.ReactNode;
    /** Fixed strip under the title: steps, search, totals. */
    subheader?: React.ReactNode;
    /** Replaces the default padding of the scrolling body. */
    bodyClassName?: string;
    /** A press on the dark area around the window closes it too. Only where nothing typed can be lost. */
    closeOnBackdrop?: boolean;
    children: React.ReactNode;
}

/** The window every order dialog sits in: title, scrolling body, footer. Escape closes the one on top. */
export function OrderWindow({ title, description, icon, onClose, closeDisabled = false, layer = 'z-60', width = 'max-w-lg', footer, subheader, bodyClassName = 'p-5', closeOnBackdrop = false, children }: OrderWindowProps) {
    const titleId = useId();
    useEscapeToClose(onClose, closeDisabled);
    return (
        <div
            className={`fixed inset-0 flex items-center justify-center p-4 ${layer} ${OVERLAY}`}
            onMouseDown={closeOnBackdrop ? (event) => { if (event.target === event.currentTarget) onClose(); } : undefined}
        >
            <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`w-full ${width} ${DIALOG}`}>
                <DialogHeader title={title} description={description} icon={icon} onClose={onClose} closeDisabled={closeDisabled} titleId={titleId} />
                {subheader}
                <div className={`min-h-0 flex-1 overflow-y-auto ${bodyClassName}`}>{children}</div>
                {footer ? <DialogFooter>{footer}</DialogFooter> : null}
            </div>
        </div>
    );
}

const ACTION_TONE = {
    neutral: 'text-slate-900',
    success: 'text-emerald-800',
    warning: 'text-amber-800',
    danger: 'text-red-700',
    external: 'text-violet-800',
} as const;

const ACTION_ICON_TONE = {
    neutral: 'text-slate-500',
    success: 'text-emerald-700',
    warning: 'text-amber-700',
    danger: 'text-red-700',
    external: 'text-violet-700',
} as const;

/** One action of a list inside a window. The list draws the frame and the dividers. */
export function WindowAction({ icon: Icon, label, hint, badge, tone = 'neutral', onClick, disabled, opensMore = false }: {
    icon: LucideIcon;
    label: React.ReactNode;
    hint?: React.ReactNode;
    badge?: React.ReactNode;
    tone?: keyof typeof ACTION_TONE;
    onClick: () => void;
    disabled?: boolean;
    /** Another window follows. */
    opensMore?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${tone === 'danger' ? 'enabled:hover:bg-red-50' : 'enabled:hover:bg-slate-50'}`}
        >
            <Icon size={18} className={`shrink-0 ${ACTION_ICON_TONE[tone]}`} aria-hidden />
            <span className="min-w-0 flex-1">
                <span className={`block text-sm font-semibold ${ACTION_TONE[tone]}`}>{label}</span>
                {hint ? <span className="mt-0.5 block text-xs text-slate-500">{hint}</span> : null}
            </span>
            {badge}
            {opensMore ? <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden /> : null}
        </button>
    );
}

/** Heading and frame of a group of `WindowAction` rows. */
export function WindowActionGroup({ title, children }: { title?: string; children: React.ReactNode }) {
    return (
        <section>
            {title ? <h3 className="mb-1.5 px-1 text-xs font-semibold text-slate-500">{title}</h3> : null}
            <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">{children}</div>
        </section>
    );
}
