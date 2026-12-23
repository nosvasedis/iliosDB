import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button } from '../ui/kit';

export interface ToolbarMenuItem {
    id: string;
    label: string;
    hint?: string;
    icon: LucideIcon;
    onSelect: () => void;
    disabled?: boolean;
}

interface Section {
    title: string;
    items: ToolbarMenuItem[];
}

function MenuList({ sections, onClose }: { sections: Section[]; onClose: () => void }) {
    useEscapeToClose(onClose);
    return (
        <div role="menu" className="absolute right-0 top-full z-50 mt-1.5 w-72 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xl animate-in fade-in duration-150">
            {sections.map((section, index) => (
                <div key={section.title} className={index > 0 ? 'mt-1.5 border-t border-slate-100 pt-1.5' : ''}>
                    <p className="px-2.5 py-1 text-xs font-medium text-slate-500">{section.title}</p>
                    {section.items.map(({ id, label, hint, icon: Icon, onSelect, disabled }) => (
                        <button
                            key={id}
                            type="button"
                            role="menuitem"
                            disabled={disabled}
                            onClick={() => { onClose(); onSelect(); }}
                            className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
                        >
                            <Icon size={17} className="shrink-0 text-slate-500" aria-hidden />
                            <span className="min-w-0">
                                <span className="block text-sm font-medium text-slate-800">{label}</span>
                                {hint ? <span className="block text-xs text-slate-500">{hint}</span> : null}
                            </span>
                        </button>
                    ))}
                </div>
            ))}
        </div>
    );
}

/** Rare tools and prints of a page, behind one labelled button. */
export default function ToolbarMenu({ label, icon, sections }: { label: string; icon: LucideIcon; sections: Section[] }) {
    const [isOpen, setIsOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);
    const close = useCallback(() => setIsOpen(false), []);

    useEffect(() => {
        if (!isOpen) return undefined;
        const onDown = (event: MouseEvent) => {
            if (!rootRef.current?.contains(event.target as Node)) setIsOpen(false);
        };
        document.addEventListener('mousedown', onDown);
        return () => document.removeEventListener('mousedown', onDown);
    }, [isOpen]);

    return (
        <div ref={rootRef} className="relative shrink-0">
            <Button icon={icon} aria-haspopup="menu" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
                {label}
                <ChevronDown size={15} className="text-slate-400" aria-hidden />
            </Button>
            {isOpen ? <MenuList sections={sections} onClose={close} /> : null}
        </div>
    );
}
