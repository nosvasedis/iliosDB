import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import ReactDOM from 'react-dom';
import { Archive, ArchiveRestore, Ban, Printer, Tag, UserCheck, X, type LucideIcon } from 'lucide-react';

export function OrderBulkActionBar({
    count,
    isProcessing,
    progressPercent = 0,
    archiveMode,
    canCancel,
    onArchive,
    onPrint,
    onTag,
    onSeller,
    onCancel,
    onClear,
}: {
    count: number;
    isProcessing: boolean;
    progressPercent?: number;
    archiveMode: 'archive' | 'restore';
    canCancel: boolean;
    onArchive: () => void;
    onPrint: () => void;
    onTag: () => void;
    onSeller: () => void;
    onCancel: () => void;
    onClear: () => void;
}) {
    if (count <= 0 && !isProcessing) return null;

    const visibleProgress = isProcessing ? Math.max(12, progressPercent) : 0;
    const ArchiveIcon = archiveMode === 'restore' ? ArchiveRestore : Archive;
    const archiveLabel = archiveMode === 'restore' ? 'Ανάκτηση' : 'Αρχειοθέτηση';
    const blocked = isProcessing || count === 0;

    return ReactDOM.createPortal(
        <div className="pointer-events-none fixed inset-x-0 bottom-[max(1.5rem,env(safe-area-inset-bottom))] max-md:bottom-[calc(5.5rem+env(safe-area-inset-bottom,0px))] z-300 flex justify-center px-4">
            <div
                role="toolbar"
                aria-label="Ενέργειες επιλεγμένων παραγγελιών"
                className="pointer-events-auto relative flex max-w-full flex-wrap items-center justify-center gap-1 overflow-hidden rounded-2xl bg-laurel-900 p-2 text-white shadow-2xl animate-in fade-in slide-in-from-bottom-4 duration-200"
            >
                {isProcessing && (
                    <div
                        className="absolute left-0 bottom-0 h-0.5 bg-laurel-400 transition-[width] duration-300"
                        style={{ width: `${visibleProgress}%` }}
                    />
                )}
                <div className="flex shrink-0 items-center gap-1.5 whitespace-nowrap px-3 text-sm text-slate-300" aria-live="polite">
                    {isProcessing ? (
                        <><Spinner size={15} aria-hidden /> Επεξεργασία…</>
                    ) : (
                        <><span className="font-semibold tabular-nums text-white">{formatNumber(count)}</span> {count === 1 ? 'επιλεγμένη' : 'επιλεγμένες'}</>
                    )}
                </div>
                <BarButton icon={ArchiveIcon} label={archiveLabel} onClick={onArchive} disabled={blocked} />
                <BarButton icon={Printer} label="Εκτύπωση" title="Εκτύπωση παραγγελιών" onClick={onPrint} disabled={blocked} />
                <BarButton icon={Tag} label="Ετικέτα" title="Προσθήκη ετικέτας" onClick={onTag} disabled={blocked} />
                <BarButton icon={UserCheck} label="Πλασιέ" title="Ανάθεση πλασιέ" onClick={onSeller} disabled={blocked} />
                <BarButton
                    icon={Ban}
                    label="Ακύρωση"
                    title={canCancel ? 'Ακύρωση παραγγελιών' : 'Δεν γίνεται ακύρωση σε παραδοθείσες ή ήδη ακυρωμένες'}
                    onClick={onCancel}
                    disabled={isProcessing || !canCancel}
                    danger
                />
                <button
                    type="button"
                    onClick={onClear}
                    disabled={isProcessing}
                    className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-slate-300 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    title="Αποεπιλογή όλων"
                    aria-label="Αποεπιλογή όλων"
                >
                    <X size={17} aria-hidden />
                </button>
            </div>
        </div>,
        document.body,
    );
}

/** Icon with text on desktop, icon only on a phone. */
function BarButton({ icon: Icon, label, title = label, onClick, disabled, danger = false }: {
    icon: LucideIcon;
    label: string;
    title?: string;
    onClick: () => void;
    disabled: boolean;
    danger?: boolean;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            disabled={disabled}
            title={title}
            aria-label={title}
            className={`inline-flex h-10 min-w-10 shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 md:px-3 ${danger ? 'text-red-300 hover:bg-red-500/20 hover:text-red-200' : 'text-white hover:bg-white/10'}`}
        >
            <Icon size={17} aria-hidden />
            <span className="hidden md:inline">{label}</span>
        </button>
    );
}
