import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';

import React, { useMemo, useState } from 'react';
import SpecialCreationNote from '../SpecialCreationNote';
import SkuColorizedText from '../SkuColorizedText';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { productionKeys, productionRepository } from '../../features/production';
import { api } from '../../lib/supabase';
import { ProductionBatch, ProductionStage } from '../../types';
import { Factory, MoveRight } from 'lucide-react';
import { useUI } from '../UIProvider';
import { invalidateOrdersAndBatches, invalidateRepairs } from '../../lib/queryInvalidation';
import { isRepairProductionBatch, repairRepository } from '../../features/repairs';
import IliosLoader from '../ui/IliosLoader';
import EmptyState from '../ui/EmptyState';
import { StatusPill } from '../ui/kit';
import PageHeader from '../shell/PageHeader';
import { useViewport } from '../shell/viewport';

type ColumnKey = 'arriving' | 'assembly' | 'packaging' | 'ready';

interface ColumnDef {
    key: ColumnKey;
    stage: ProductionStage;
    title: string;
    short: string;
    empty: string;
    /** Same stage colours as the workshop's production board. */
    dot: string;
}

// Store clerks handle: Polishing → Labeling (receive), Assembly → Labeling, Labeling → Ready.
const COLUMNS: ColumnDef[] = [
    { key: 'arriving', stage: ProductionStage.Polishing, title: 'Αναμονή από τεχνίτη', short: 'Αναμονή', empty: 'Κανένα προϊόν σε αναμονή.', dot: 'bg-blue-500' },
    { key: 'assembly', stage: ProductionStage.Assembly, title: 'Συναρμολόγηση', short: 'Συναρμολ.', empty: 'Κανένα προϊόν προς συναρμολόγηση.', dot: 'bg-pink-500' },
    { key: 'packaging', stage: ProductionStage.Labeling, title: 'Συσκευασία & barcode', short: 'Συσκευασία', empty: 'Κανένα προϊόν στη συσκευασία.', dot: 'bg-yellow-500' },
    { key: 'ready', stage: ProductionStage.Ready, title: 'Έτοιμα για παράδοση', short: 'Έτοιμα', empty: 'Τίποτα έτοιμο ακόμη.', dot: 'bg-emerald-500' },
];

const READY_LIMIT = 12;

const NEXT_ACTION: Partial<Record<ProductionStage, { target: ProductionStage; label: string }>> = {
    [ProductionStage.Assembly]: { target: ProductionStage.Labeling, label: 'Ολοκλήρωση συναρμολόγησης' },
    [ProductionStage.Polishing]: { target: ProductionStage.Labeling, label: 'Παραλαβή για συσκευασία' },
    [ProductionStage.Labeling]: { target: ProductionStage.Ready, label: 'Έτοιμο για παράδοση' },
};

const ClerkBatchRow = React.memo<{ batch: ProductionBatch; busy: boolean; onMove: (b: ProductionBatch, target: ProductionStage) => void }>(({ batch, busy, onMove }) => {
    const isRepair = isRepairProductionBatch(batch);
    const next = NEXT_ACTION[batch.current_stage];
    const action = next && isRepair && next.target === ProductionStage.Ready ? { ...next, label: 'Στον έλεγχο επισκευής' } : next;
    return (
        <li className="px-4 py-3">
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <SkuColorizedText sku={batch.sku} suffix={batch.variant_suffix || ''} className="block truncate text-[15px] leading-tight" />
                    <SpecialCreationNote sku={batch.sku} note={batch.notes} compact className="mt-1" />
                    <span className="mt-1 flex flex-wrap items-center gap-2 text-xs tabular-nums text-slate-500">
                        {isRepair && <StatusPill tone="info">Επισκευή</StatusPill>}
                        {new Date(batch.updated_at).toLocaleDateString('el-GR')}
                    </span>
                </div>
                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatNumber(batch.quantity)} τεμ.</span>
            </div>
            {action && (
                <button
                    type="button"
                    onClick={() => onMove(batch, action.target)}
                    disabled={busy}
                    className="mt-2.5 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-sm font-semibold leading-tight text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 disabled:opacity-50 lg:min-h-9 lg:text-xs"
                >
                    {busy ? <Spinner size={16} className="shrink-0" aria-hidden /> : <MoveRight size={16} className="shrink-0 text-laurel-600" aria-hidden />}
                    {action.label}
                </button>
            )}
        </li>
    );
});
ClerkBatchRow.displayName = 'ClerkBatchRow';

export default function EmployeeProduction() {
    const { data: batches, isLoading } = useQuery({
        queryKey: productionKeys.batches(),
        queryFn: productionRepository.getProductionBatches,
    });
    const queryClient = useQueryClient();
    const { showToast } = useUI();
    const { isDesktop } = useViewport();
    const [processingId, setProcessingId] = useState<string | null>(null);
    const [activeColumn, setActiveColumn] = useState<ColumnKey | null>(null);

    const grouped = useMemo(() => {
        const map: Record<ColumnKey, ProductionBatch[]> = { arriving: [], assembly: [], packaging: [], ready: [] };
        const byStage = new Map(COLUMNS.map((c) => [c.stage, c.key]));
        (batches || []).forEach((b) => {
            if (b.order_id) return;
            const key = byStage.get(b.current_stage);
            if (key) map[key].push(b);
        });
        return map;
    }, [batches]);

    const handleMoveStage = React.useCallback(async (batch: ProductionBatch, targetStage: ProductionStage) => {
        setProcessingId(batch.id);
        try {
            if (isRepairProductionBatch(batch) && targetStage === ProductionStage.Ready) {
                // A repair leaves production through its own record, otherwise it would stay open there.
                if (!batch.repair_item_id) throw new Error('Η επισκευή δεν έχει συνδεδεμένη καρτέλα.');
                await repairRepository.completeRepairProduction(batch.repair_item_id);
                await Promise.all([invalidateOrdersAndBatches(queryClient), invalidateRepairs(queryClient)]);
                showToast('Η επισκευή περιμένει έλεγχο στις Επισκευές.', 'success');
                return;
            }
            await api.updateBatchStage(batch.id, targetStage);
            await invalidateOrdersAndBatches(queryClient);
            showToast('Η κατάσταση ενημερώθηκε.', 'success');
        } catch (e) {
            showToast(e instanceof Error ? e.message : 'Σφάλμα ενημέρωσης.', 'error');
        } finally {
            setProcessingId(null);
        }
    }, [queryClient, showToast]);

    if (isLoading && !batches) return <IliosLoader shape="board" withHeader variant="section" detail="Παραγωγή" className="h-full" />;

    const total = COLUMNS.reduce((sum, col) => sum + grouped[col.key].length, 0);
    // Until a stage is chosen, open on the first one with work in it.
    const shownColumn = activeColumn ?? COLUMNS.find((col) => grouped[col.key].length > 0)?.key ?? 'arriving';

    const renderColumnBody = (col: ColumnDef) => {
        const items = grouped[col.key];
        if (items.length === 0) return <p className="px-4 py-10 text-center text-sm text-slate-500">{col.empty}</p>;
        if (col.key === 'ready') {
            return (
                <>
                    <ul className="divide-y divide-slate-100">
                        {items.slice(0, READY_LIMIT).map((b) => (
                            <li key={b.id} className="flex min-h-11 items-center justify-between gap-3 px-4 py-2">
                                <SkuColorizedText sku={b.sku} suffix={b.variant_suffix || ''} className="truncate text-sm" />
                                <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatNumber(b.quantity)} τεμ.</span>
                            </li>
                        ))}
                    </ul>
                    {items.length > READY_LIMIT && <p className="border-t border-slate-100 px-4 py-3 text-center text-xs text-slate-500">…και {formatNumber(items.length - READY_LIMIT)} ακόμη</p>}
                </>
            );
        }
        return (
            <ul className="divide-y divide-slate-100">
                {items.map((b) => <ClerkBatchRow key={b.id} batch={b} busy={processingId === b.id} onMove={handleMoveStage} />)}
            </ul>
        );
    };

    const stageTabs = (
        <div role="group" aria-label="Στάδιο" className="grid grid-cols-4 gap-0.5 rounded-xl bg-slate-200/60 p-1">
            {COLUMNS.map((col) => {
                const active = col.key === shownColumn;
                return (
                    <button
                        key={col.key}
                        type="button"
                        aria-pressed={active}
                        aria-label={`${col.title}: ${formatNumber(grouped[col.key].length)}`}
                        onClick={() => setActiveColumn(col.key)}
                        className={`flex min-h-12 min-w-0 flex-col items-center justify-center rounded-lg transition-colors ${active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'}`}
                    >
                        <span className="flex items-center gap-1.5 text-base font-semibold leading-tight tabular-nums">
                            <span className={`h-2 w-2 rounded-full ${col.dot}`} aria-hidden />
                            {formatNumber(grouped[col.key].length)}
                        </span>
                        <span className={`w-full truncate text-center text-xs tracking-tight ${active ? 'font-semibold' : 'font-medium'}`}>{col.short}</span>
                    </button>
                );
            })}
        </div>
    );
    const activeDef = COLUMNS.find((c) => c.key === shownColumn)!;

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <PageHeader
                icon={Factory}
                title="Ροή Παραγωγής"
                below={isDesktop || total === 0 ? undefined : stageTabs}
            />
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
                {total === 0 ? (
                    <div className="p-3 min-[400px]:p-4 lg:px-0 lg:pt-5">
                        <EmptyState icon={Factory} title="Τίποτα στη ροή αυτή τη στιγμή" hint="Εδώ έρχονται κομμάτια χωρίς παραγγελία: από τον τεχνίτη, για συναρμολόγηση ή για συσκευασία." />
                    </div>
                ) : isDesktop ? (
                    <div className="grid grid-cols-4 items-start gap-3 pb-6 pt-5 xl:gap-4">
                        {COLUMNS.map((col) => (
                            <section key={col.key} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                                <h2 className="flex min-h-12 items-center gap-2 border-b border-slate-200 px-4 py-2 text-sm font-semibold leading-tight text-slate-900">
                                    <span className={`h-2 w-2 shrink-0 rounded-full ${col.dot}`} aria-hidden />
                                    <span className="min-w-0">{col.title}</span>
                                    <span className="ml-auto shrink-0 font-medium tabular-nums text-slate-500">{formatNumber(grouped[col.key].length)}</span>
                                </h2>
                                {renderColumnBody(col)}
                            </section>
                        ))}
                    </div>
                ) : (
                    <section aria-label={activeDef.title} className="border-b border-slate-200 bg-white">
                        {renderColumnBody(activeDef)}
                    </section>
                )}
            </div>
        </div>
    );
}
