import React, { useId } from 'react';
import { Check, Minus, type LucideIcon } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DIALOG, DialogFooter, DialogHeader, OVERLAY } from '../ui/kit';

interface ProductionDialogProps {
    title: React.ReactNode;
    description?: React.ReactNode;
    icon?: LucideIcon;
    onClose: () => void;
    /** Layer of this window, e.g. `z-230`. Windows of the board open over each other. */
    layer: string;
    /** Max width (and a fixed height, if needed), e.g. `max-w-3xl`. */
    size: string;
    /** Saving: the window cannot be closed. */
    busy?: boolean;
    /** Text not yet saved: Escape leaves the window open, the buttons still close it. */
    dirty?: boolean;
    closeOnBackdrop?: boolean;
    headerActions?: React.ReactNode;
    footer?: React.ReactNode;
    children: React.ReactNode;
}

/** Frame of every window of the workshop floor: title, body, main action last. */
export default function ProductionDialog({ title, description, icon, onClose, layer, size, busy = false, dirty = false, closeOnBackdrop = false, headerActions, footer, children }: ProductionDialogProps) {
    const titleId = useId();
    // Stays registered while busy or dirty, so Escape cannot reach the window underneath.
    useEscapeToClose(() => {
        if (!busy && !dirty) onClose();
    });

    return (
        <div className={`fixed inset-0 flex items-center justify-center p-4 ${layer} ${OVERLAY}`} onClick={closeOnBackdrop && !busy ? onClose : undefined}>
            <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`w-full ${size} ${DIALOG}`} onClick={(event) => event.stopPropagation()}>
                <DialogHeader titleId={titleId} title={title} description={description} icon={icon} onClose={onClose} closeDisabled={busy} actions={headerActions} />
                {children}
                {footer ? <DialogFooter>{footer}</DialogFooter> : null}
            </div>
        </div>
    );
}

/** Tick box drawn inside a clickable row. The row or button around it carries the action and its state. */
export function SelectionBox({ checked, partial = false }: { checked: boolean; partial?: boolean }) {
    return (
        <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-md border transition-colors ${checked || partial ? 'border-laurel-600 bg-laurel-600 text-white' : 'border-slate-300 bg-white'}`} aria-hidden>
            {checked ? <Check size={13} strokeWidth={3} /> : partial ? <Minus size={13} strokeWidth={3} /> : null}
        </span>
    );
}
