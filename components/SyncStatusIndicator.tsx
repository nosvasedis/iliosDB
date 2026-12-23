import { formatNumber } from '../utils/numberFormat';
import React from 'react';
import { RefreshCw, CloudOff, HardDrive } from 'lucide-react';

interface SyncStatusIndicatorProps {
    pendingItems: any[];
    isOnline: boolean;
    isSyncing: boolean;
}

export const SyncStatusIndicator: React.FC<SyncStatusIndicatorProps> = ({ pendingItems, isOnline, isSyncing }) => {
    const pendingCount = pendingItems.length;
    if (pendingCount === 0 && !isSyncing && isOnline) return null;

    const translateMethod = (method: string) => {
        switch (method) {
            case 'INSERT': return 'Εισαγωγή';
            case 'UPDATE': return 'Ενημέρωση';
            case 'DELETE': return 'Διαγραφή';
            case 'UPSERT': return 'Ενημέρωση';
            default: return method;
        }
    };

    const tooltipText = pendingItems.length > 0
        ? pendingItems.slice(0, 10).map((i: any) => `${translateMethod(i.method)}: ${i.table}`).join('\n') + (pendingCount > 10 ? `\n...και ${formatNumber(pendingCount - 10)} ακόμα` : '')
        : '';

    return (
        <div title={tooltipText} className="fixed bottom-4 right-4 z-250 pointer-events-none animate-in slide-in-from-bottom-2 fade-in duration-200 print:hidden">
            <div
                role="status"
                className={`pointer-events-auto flex items-center gap-3 rounded-xl border bg-ink px-3.5 py-2.5 text-white shadow-lg ${!isSyncing && !isOnline ? 'border-amber-500' : 'border-white/15'}`}
            >
                {isSyncing
                    ? <RefreshCw size={17} className="shrink-0 animate-spin text-sky-300 motion-reduce:animate-none" aria-hidden />
                    : !isOnline
                        ? <CloudOff size={17} className="shrink-0 text-amber-300" aria-hidden />
                        : <HardDrive size={17} className="shrink-0 text-gold-300" aria-hidden />}
                <div>
                    <p className={`text-sm font-semibold leading-tight ${!isSyncing && !isOnline ? 'text-amber-200' : ''}`}>
                        {isSyncing ? 'Συγχρονισμός…' : (!isOnline ? 'Εκτός σύνδεσης' : 'Εκκρεμεί συγχρονισμός')}
                    </p>
                    <p className="mt-0.5 text-xs tabular-nums text-white/75">
                        {pendingCount === 1 ? '1 αλλαγή σε αναμονή' : `${formatNumber(pendingCount)} αλλαγές σε αναμονή`}
                    </p>
                </div>
            </div>
        </div>
    );
};
