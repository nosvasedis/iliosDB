import React, { useCallback, useEffect, useRef, useState } from 'react';
import ReactDOM from 'react-dom';
import { MoreHorizontal, type LucideIcon } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { IconButton } from '../ui/kit';

export interface RowAction {
    id: string;
    label: string;
    icon: LucideIcon;
    onSelect: () => void;
    danger?: boolean;
}

const WIDTH = 208;
const ROW_HEIGHT = 40;

function ActionList({ anchor, actions, onClose }: { anchor: React.RefObject<HTMLButtonElement | null>; actions: RowAction[]; onClose: () => void }) {
    const listRef = useRef<HTMLDivElement>(null);
    const [position, setPosition] = useState<React.CSSProperties | null>(null);
    useEscapeToClose(onClose);

    useEffect(() => {
        const rect = anchor.current?.getBoundingClientRect();
        if (!rect) return undefined;
        const height = actions.length * ROW_HEIGHT + 24;
        const left = Math.max(8, Math.min(rect.right - WIDTH, window.innerWidth - WIDTH - 8));
        setPosition(rect.bottom + height > window.innerHeight
            ? { left, bottom: window.innerHeight - rect.top + 4 }
            : { left, top: rect.bottom + 4 });

        const onDown = (event: MouseEvent) => {
            const target = event.target as Node;
            if (!listRef.current?.contains(target) && !anchor.current?.contains(target)) onClose();
        };
        document.addEventListener('mousedown', onDown);
        window.addEventListener('scroll', onClose, true);
        window.addEventListener('resize', onClose);
        return () => {
            document.removeEventListener('mousedown', onDown);
            window.removeEventListener('scroll', onClose, true);
            window.removeEventListener('resize', onClose);
        };
    }, [actions.length, anchor, onClose]);

    if (!position) return null;

    return ReactDOM.createPortal(
        <div
            ref={listRef}
            role="menu"
            style={{ ...position, width: WIDTH }}
            className="fixed z-9999 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl animate-in fade-in duration-150"
            onClick={(event) => event.stopPropagation()}
        >
            {actions.map(({ id, label, icon: Icon, onSelect, danger }) => (
                <button
                    key={id}
                    type="button"
                    role="menuitem"
                    onClick={() => { onClose(); onSelect(); }}
                    className={`flex min-h-10 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm font-medium transition-colors ${danger ? 'text-red-700 hover:bg-red-50' : 'text-slate-700 hover:bg-slate-100'}`}
                >
                    <Icon size={16} className={danger ? undefined : 'text-slate-500'} aria-hidden />
                    {label}
                </button>
            ))}
        </div>,
        document.body,
    );
}

/** Rare actions of one row. Drawn over the page, so a scrolling list never cuts it off. */
export default function RowActionsMenu({ actions, disabled = false }: { actions: RowAction[]; disabled?: boolean }) {
    const [isOpen, setIsOpen] = useState(false);
    const buttonRef = useRef<HTMLButtonElement>(null);
    const close = useCallback(() => setIsOpen(false), []);

    useEffect(() => {
        if (disabled) setIsOpen(false);
    }, [disabled]);

    return (
        <>
            <IconButton
                ref={buttonRef}
                icon={MoreHorizontal}
                label="Περισσότερα"
                size="sm"
                disabled={disabled}
                active={isOpen}
                aria-haspopup="menu"
                aria-expanded={isOpen}
                onClick={(event) => { event.stopPropagation(); setIsOpen((open) => !open); }}
            />
            {isOpen && !disabled ? <ActionList anchor={buttonRef} actions={actions} onClose={close} /> : null}
        </>
    );
}
