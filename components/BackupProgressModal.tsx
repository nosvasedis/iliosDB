import Spinner from './ui/Spinner';
import { formatNumber } from '../utils/numberFormat';

import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, Database, Image as ImageIcon, Settings, RefreshCw, Shield, Trash2, HardDrive } from 'lucide-react';
import { BackupProgress, BackupProgressPhase } from '../lib/backupConfig';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, OVERLAY, ProgressBar } from './ui/kit';

interface BackupProgressModalProps {
    isOpen: boolean;
    title: string;
    progress: BackupProgress | null;
    isComplete: boolean;
    summary?: string;
    errors?: Array<{ table: string; message: string }>;
    onClose: () => void;
}

const PHASE_LABELS: Record<BackupProgressPhase, { label: string; icon: React.ReactNode }> = {
    tables:     { label: 'Πίνακες Δεδομένων',     icon: <Database size={16} /> },
    images:     { label: 'Εικόνες Προϊόντων',      icon: <ImageIcon size={16} /> },
    config:     { label: 'Ρυθμίσεις Σύνδεσης',     icon: <Settings size={16} /> },
    sync_queue: { label: 'Ουρά Συγχρονισμού',      icon: <RefreshCw size={16} /> },
    extras:     { label: 'Τοπικά Extras',          icon: <HardDrive size={16} /> },
    validation: { label: 'Επαλήθευση',             icon: <Shield size={16} /> },
    cleanup:    { label: 'Εκκαθάριση',             icon: <Trash2 size={16} /> },
};

export default function BackupProgressModal({ isOpen, title, progress, isComplete, summary, errors, onClose }: BackupProgressModalProps) {
    const [elapsed, setElapsed] = useState(0);
    const [startTime] = useState(Date.now());

    useEffect(() => {
        if (!isOpen || isComplete) return;
        const interval = setInterval(() => setElapsed(Math.floor((Date.now() - startTime) / 1000)), 1000);
        return () => clearInterval(interval);
    }, [isOpen, isComplete, startTime]);

    // While it runs there is no way out; Escape works only once it has finished.
    useEscapeToClose(onClose, !isOpen || !isComplete);

    if (!isOpen) return null;

    const pct = progress && progress.total > 0 ? Math.round((progress.current / progress.total) * 100) : 0;
    const phaseInfo = progress ? PHASE_LABELS[progress.phase] : null;
    const hasErrors = errors && errors.length > 0;

    const formatElapsed = (s: number) => {
        const mins = Math.floor(s / 60);
        const secs = s % 60;
        return mins > 0 ? `${formatNumber(mins)}λ ${formatNumber(secs)}δ` : `${formatNumber(secs)}δ`;
    };

    return (
        <div className={`fixed inset-0 z-50 flex items-center justify-center p-4 ${OVERLAY}`}>
            <div role="dialog" aria-modal="true" aria-labelledby="backup-progress-title" className={`${DIALOG} w-full max-w-md`}>
                <div className="flex shrink-0 items-center gap-3 border-b border-slate-200 px-5 py-4">
                    {isComplete
                        ? (hasErrors ? <AlertTriangle size={20} className="shrink-0 text-amber-600" aria-hidden /> : <CheckCircle2 size={20} className="shrink-0 text-emerald-700" aria-hidden />)
                        : <Spinner size={20} className="shrink-0 text-slate-500" aria-hidden />}
                    <h2 id="backup-progress-title" className="font-display text-lg font-bold leading-snug text-slate-900">{title}</h2>
                </div>

                <div className="min-h-0 space-y-4 overflow-y-auto p-5">
                    {!isComplete && progress && (
                        <div>
                            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                                <span className="text-slate-500" aria-hidden>{phaseInfo?.icon}</span>
                                {phaseInfo?.label}
                                <span className="ml-auto tabular-nums">{formatNumber(pct)}%</span>
                            </p>
                            <ProgressBar value={pct} label={title} tone="brand" className="mt-3" />
                            <p className="mt-2 flex justify-between gap-3 text-xs tabular-nums text-slate-500">
                                <span>{formatNumber(progress.current)} / {formatNumber(progress.total)}</span>
                                <span>{formatElapsed(elapsed)}</span>
                            </p>
                            <p className="mt-3 text-sm text-slate-600">{progress.message}</p>
                        </div>
                    )}

                    {isComplete && (
                        <>
                            {summary && (
                                <p role="status" className={`rounded-xl px-4 py-3 text-sm font-medium ${hasErrors ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800'}`}>
                                    {summary}
                                </p>
                            )}
                            {hasErrors && (
                                <ul className="max-h-48 divide-y divide-red-100 overflow-y-auto rounded-xl bg-red-50 px-4">
                                    {errors!.map((e, i) => (
                                        <li key={i} className="py-2 text-xs text-red-700">
                                            <span className="font-semibold">{e.table}:</span> {e.message}
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </>
                    )}

                    {!isComplete && (
                        <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-center text-sm font-medium text-amber-900">
                            Παρακαλώ μην κλείσετε τον browser
                        </p>
                    )}
                </div>

                {isComplete && (
                    <DialogFooter>
                        <Button variant="primary" onClick={onClose}>Κλείσιμο</Button>
                    </DialogFooter>
                )}
            </div>
        </div>
    );
}
