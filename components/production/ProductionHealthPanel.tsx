import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { ClipboardList } from 'lucide-react';
import { formatOrderId } from '../../utils/orderUtils';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { DIALOG, DialogHeader, OVERLAY } from '../ui/kit';

export type ProductionHealthFilter = 'active' | 'delayed' | 'onHold' | 'ready';

export interface ProductionInstructionNote {
    id: string;
    customer: string;
    note: string;
}

export interface ProductionHealthSummary {
    healthScore: number;
    delayed: number;
    onHold: number;
    inProgress: number;
    ready: number;
}

type Props = {
    summary: ProductionHealthSummary;
    notes: ProductionInstructionNote[];
    onFilterClick: (type: ProductionHealthFilter) => void;
};

function healthTone(score: number) {
    if (score > 80) return 'text-emerald-700';
    if (score > 50) return 'text-amber-700';
    return 'text-red-700';
}

function HealthButton({ label, value, tone = 'text-slate-900', onClick, title }: { label: string; value: number; tone?: string; onClick: () => void; title: string }) {
    return (
        <button type="button" onClick={onClick} title={title} className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2 text-xs font-medium text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900">
            <span className={`text-sm font-semibold tabular-nums ${tone}`}>{formatNumber(value)}</span>
            {label}
        </button>
    );
}

function ProductionNotesDialog({ notes, onClose }: { notes: ProductionInstructionNote[]; onClose: () => void }) {
    useEscapeToClose(onClose);
    return (
        <div className={`fixed inset-0 z-230 flex items-center justify-center p-4 ${OVERLAY}`} onClick={onClose}>
            <div role="dialog" aria-modal="true" aria-labelledby="production-notes-title" className={`w-full max-w-2xl ${DIALOG}`} onClick={(e) => e.stopPropagation()}>
                <DialogHeader
                    titleId="production-notes-title"
                    icon={ClipboardList}
                    title="Οδηγίες παραγωγής"
                    description="Σημειώσεις από τις εντολές που είναι σε παραγωγή"
                    onClose={onClose}
                />
                <ul className="custom-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-5">
                    {notes.map((note) => (
                        <li key={note.id} className="py-4">
                            <div className="flex items-baseline justify-between gap-3">
                                <span className="text-sm font-semibold text-slate-900">{note.customer}</span>
                                <span className="shrink-0 font-mono text-xs text-slate-500">#{formatOrderId(note.id)}</span>
                            </div>
                            <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-slate-700">{note.note}</p>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}

/** Τα νούμερα που ζητούν προσοχή, σε μία ήσυχη γραμμή. Ό,τι είναι μηδέν λείπει· καθένα ανοίγει τη λίστα του. */
export default function ProductionHealthPanel({ summary, notes, onFilterClick }: Props) {
    const [isNotesModalOpen, setIsNotesModalOpen] = useState(false);

    return (
        <>
            <div role="group" aria-label="Εικόνα παραγωγής" className="-ml-2 flex flex-wrap items-center">
                {summary.inProgress > 0 && <HealthButton label="ενεργές" value={summary.inProgress} onClick={() => onFilterClick('active')} title="Προβολή ενεργών παρτίδων" />}
                {summary.delayed > 0 && <HealthButton label="καθυστερούν" value={summary.delayed} tone="text-red-700" onClick={() => onFilterClick('delayed')} title="Προβολή παρτίδων σε καθυστέρηση" />}
                {summary.onHold > 0 && <HealthButton label="σε αναμονή" value={summary.onHold} tone="text-amber-700" onClick={() => onFilterClick('onHold')} title="Προβολή παρτίδων σε αναμονή" />}
                {summary.ready > 0 && <HealthButton label="έτοιμες" value={summary.ready} tone="text-emerald-700" onClick={() => onFilterClick('ready')} title="Προβολή έτοιμων παρτίδων" />}
                {notes.length > 0 && <HealthButton label={notes.length === 1 ? 'οδηγία' : 'οδηγίες'} value={notes.length} onClick={() => setIsNotesModalOpen(true)} title="Άνοιγμα όλων των οδηγιών παραγωγής" />}
                {summary.inProgress > 0 && (
                    <span className="px-2 text-xs text-slate-500" title="Ενεργές παρτίδες μέσα στα χρονικά όρια των σταδίων">
                        <span className={`font-semibold tabular-nums ${healthTone(summary.healthScore)}`}>{formatDecimal(summary.healthScore, 0)}%</span> στην ώρα τους
                    </span>
                )}
            </div>

            {isNotesModalOpen ? <ProductionNotesDialog notes={notes} onClose={() => setIsNotesModalOpen(false)} /> : null}
        </>
    );
}
