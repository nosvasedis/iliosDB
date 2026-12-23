import { formatNumber } from '../utils/numberFormat';

import React, { useEffect, useMemo, useState } from 'react';
import { BatchStageHistoryEntry, ProductionBatch, ProductionStage, ProductionTimingStatus } from '../types';
import { ArrowRight, History } from 'lucide-react';
import {
    formatGreekDurationFromMs,
    getProductionTimingInfo,
    getProductionTimingStatusLabel,
} from '../utils/productionTiming';
import { getProductionStageLabel } from '../utils/productionStages';
import { useProductionTimingContext } from '../hooks/api/useProductionBatches';
import SpecialCreationNote from './SpecialCreationNote';
import { Button, StatusPill } from './ui/kit';
import EmptyState from './ui/EmptyState';
import ProductionDialog from './production/ProductionDialog';
import { VIBRANT_STAGES } from './production/stageConstants';

interface Props {
    isOpen: boolean;
    onClose: () => void;
    batch: ProductionBatch | null;
    history: BatchStageHistoryEntry[];
}

const stageLabelOf = (stage: ProductionStage) =>
    stage === ProductionStage.AwaitingDelivery ? 'Αναμονή Παραλαβής' : getProductionStageLabel(stage);

const STATUS_TEXT: Record<ProductionTimingStatus, string> = {
    normal: 'text-emerald-700',
    attention: 'text-amber-700',
    delayed: 'text-red-700',
    critical: 'text-red-700',
};

const formatDateTime = (dateStr: string) => {
    const date = new Date(dateStr);
    return {
        date: date.toLocaleDateString('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' }),
        time: date.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' }),
        full: date.toLocaleString('el-GR')
    };
};

const getDurationInStage = (fromDate: string, toDate: string) => {
    const from = new Date(fromDate).getTime();
    const to = new Date(toDate).getTime();
    return formatGreekDurationFromMs(to - from);
};

export default function BatchHistoryModal({ isOpen, onClose, batch, history }: Props) {
    const [nowMs, setNowMs] = useState(() => Date.now());
    const timingContext = useProductionTimingContext();

    useEffect(() => {
        const intervalId = window.setInterval(() => setNowMs(Date.now()), 60_000);
        return () => window.clearInterval(intervalId);
    }, []);

    const timelineHistory = useMemo(() => {
        if (!batch) return [] as BatchStageHistoryEntry[];

        const ascending = [...history].sort((a, b) => new Date(a.moved_at).getTime() - new Date(b.moved_at).getTime());
        const hasCreationEntry = ascending.some((entry) => entry.from_stage === null);

        if (hasCreationEntry) return ascending;

        return [
            {
                id: `synthetic-create-${batch.id}`,
                batch_id: batch.id,
                from_stage: null,
                to_stage: batch.current_stage,
                moved_by: 'Σύστημα',
                moved_at: batch.created_at,
                notes: 'Συντέθηκε από την ημερομηνία δημιουργίας παρτίδας',
            },
            ...ascending,
        ];
    }, [batch, history]);

    const sortedHistory = useMemo(() => {
        return [...timelineHistory].sort((a, b) =>
            new Date(b.moved_at).getTime() - new Date(a.moved_at).getTime()
        );
    }, [timelineHistory]);

    const totalTimeInProduction = useMemo(() => {
        if (sortedHistory.length === 0) return null;
        const firstEntry = sortedHistory[sortedHistory.length - 1];
        const lastEntry = sortedHistory[0];
        const start = new Date(firstEntry.moved_at).getTime();
        const end = new Date(lastEntry.moved_at).getTime();
        const diffMs = end - start;
        const diffHrs = Math.floor(diffMs / (1000 * 60 * 60));
        const diffDays = Math.floor(diffHrs / 24);
        
        return formatGreekDurationFromMs(diffMs);
    }, [sortedHistory]);

    if (!isOpen || !batch) return null;

    const currentTiming = getProductionTimingInfo(batch, timelineHistory, nowMs, timingContext);
    const currentStageLabel = getProductionStageLabel(batch.current_stage);
    const currentStageSinceLabel = formatDateTime(currentTiming.stageEnteredAt);
    const currentStatusLabel = getProductionTimingStatusLabel(currentTiming.timingStatus);

    const summary: Array<{ label: string; value: React.ReactNode; tone?: string }> = [
        { label: 'Τρέχον στάδιο', value: currentStageLabel },
        { label: 'Από πότε', value: `${currentStageSinceLabel.date}, ${currentStageSinceLabel.time}` },
        { label: 'Χρόνος στο στάδιο', value: currentTiming.timingLabel },
        { label: 'Κατάσταση', value: currentStatusLabel, tone: STATUS_TEXT[currentTiming.timingStatus] },
        { label: 'Συνολικός χρόνος', value: totalTimeInProduction ?? '—' },
        { label: 'Μετακινήσεις', value: formatNumber(sortedHistory.length) },
    ];

    return (
        <ProductionDialog
            layer="z-250"
            size="max-w-2xl"
            icon={History}
            title="Ιστορικό παρτίδας"
            description={
                <>
                    <span className="font-mono font-semibold text-slate-900">{batch.sku}{batch.variant_suffix}</span>
                    {batch.size_info ? ` · ${batch.size_info}` : ''} · {formatNumber(batch.quantity)} τεμ.
                </>
            }
            onClose={onClose}
            footer={<Button onClick={onClose}>Κλείσιμο</Button>}
        >
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                <SpecialCreationNote sku={batch.sku} note={batch.notes} className="mx-5 mt-4" />
                <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-slate-200 px-5 py-4 sm:grid-cols-3">
                    {summary.map(({ label, value, tone }) => (
                        <div key={label}>
                            <dt className="text-xs text-slate-500">{label}</dt>
                            <dd className={`text-sm font-semibold tabular-nums ${tone ?? 'text-slate-900'}`}>{value}</dd>
                        </div>
                    ))}
                    {currentTiming.timingReason ? (
                        <div className="col-span-2 sm:col-span-3">
                            <dt className="text-xs text-slate-500">Πώς κρίνεται</dt>
                            <dd className="text-sm tabular-nums text-slate-700">{currentTiming.timingReason}</dd>
                        </div>
                    ) : null}
                </dl>

                {sortedHistory.length === 0 ? (
                    <EmptyState icon={History} variant="plain" title="Δεν υπάρχει ιστορικό" hint="Η παρτίδα δεν έχει καταγεγραμμένες μετακινήσεις." />
                ) : (
                    <ol className="px-5 py-4">
                        {sortedHistory.map((entry, index) => {
                            const dateTime = formatDateTime(entry.moved_at);
                            const isLatest = index === 0;
                            const isLast = index === sortedHistory.length - 1;
                            const isCreation = entry.from_stage === null;
                            const toLabel = stageLabelOf(entry.to_stage);

                            // Calculate time spent in previous stage
                            const timeInPrevStage = !isCreation && entry.from_stage && sortedHistory[index + 1]
                                ? getDurationInStage(sortedHistory[index + 1].moved_at, entry.moved_at)
                                : null;

                            return (
                                <li key={entry.id} className="relative flex gap-4 pb-5 last:pb-0">
                                    {isLast ? null : <span className="absolute bottom-0 left-1.5 top-4 w-px bg-slate-200" aria-hidden />}
                                    <span className={`relative mt-1 h-3 w-3 shrink-0 rounded-full ${VIBRANT_STAGES[entry.to_stage] || 'bg-slate-500'} ${isLatest ? 'ring-3 ring-laurel-200' : ''}`} aria-hidden />
                                    <div className="min-w-0 flex-1 text-xs text-slate-500">
                                        <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-slate-900">
                                            {isCreation ? (
                                                'Δημιουργία παρτίδας'
                                            ) : entry.from_stage ? (
                                                <>
                                                    <span className="font-normal text-slate-500">{stageLabelOf(entry.from_stage)}</span>
                                                    <ArrowRight size={14} className="text-slate-400" aria-label="προς" />
                                                    {toLabel}
                                                </>
                                            ) : toLabel}
                                            {isLatest ? <StatusPill tone="brand">Τρέχουσα κατάσταση</StatusPill> : null}
                                        </p>
                                        <p className="tabular-nums">
                                            {dateTime.date}, {dateTime.time}
                                            {entry.moved_by ? ` · ${entry.moved_by}` : ''}
                                        </p>
                                        {timeInPrevStage && (
                                            <p>Χρόνος στο προηγούμενο στάδιο: <span className="font-medium text-slate-700">{timeInPrevStage}</span></p>
                                        )}
                                        {entry.notes && <p className="mt-1 text-amber-800 wrap-anywhere">{entry.notes}</p>}
                                    </div>
                                </li>
                            );
                        })}
                    </ol>
                )}
            </div>
        </ProductionDialog>
    );
}
