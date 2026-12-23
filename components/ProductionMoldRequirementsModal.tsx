import { getOrderCustomerName } from '../utils/orderCustomer';
import OrderCustomerName from './orders/OrderCustomerName';
import { formatCount, formatNumber } from '../utils/numberFormat';
import React, { useState, useMemo } from 'react';
import { ProductionBatch, Order, Product, Mold, OrderStatus, ProductionStage } from '../types';
import { Grid, Layers, AlertCircle } from 'lucide-react';
import { getVariantComponents } from '../utils/pricingEngine';
import { PRODUCTION_STAGE_META } from '../utils/productionStages';
import { FilterChip, SearchField, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from './ui/kit';
import EmptyState from './ui/EmptyState';
import ProductionDialog, { SelectionBox } from './production/ProductionDialog';

// ─── Stage filter types & definitions ────────────────────────────────────────

type StageFilterId =
    | 'AwaitingDelivery'
    | 'Waxing'
    | 'Casting'
    | 'Setting'
    | 'Polishing_pending'
    | 'Polishing_dispatched'
    | 'Assembly';

interface StageDef {
    id: StageFilterId;
    label: string;
    shortLabel: string;
    stage: ProductionStage;
    pendingDispatch: boolean | null; // null = don't filter on pending_dispatch
    dotBg: string;
}

// Labels & colors aligned with ProductionPage STAGE_DISPLAY / production board
const STAGE_DEFS: StageDef[] = [
    {
        id: 'AwaitingDelivery',
        label: PRODUCTION_STAGE_META[ProductionStage.AwaitingDelivery].label,
        shortLabel: 'Αναμονή',
        stage: ProductionStage.AwaitingDelivery, pendingDispatch: null,
        dotBg: 'bg-indigo-500',
    },
    {
        id: 'Waxing',
        label: PRODUCTION_STAGE_META[ProductionStage.Waxing].label,
        shortLabel: 'Διαλογή',
        stage: ProductionStage.Waxing, pendingDispatch: null,
        dotBg: 'bg-slate-500',
    },
    {
        id: 'Casting',
        label: PRODUCTION_STAGE_META[ProductionStage.Casting].label,
        shortLabel: 'Χυτήριο',
        stage: ProductionStage.Casting, pendingDispatch: null,
        dotBg: 'bg-orange-500',
    },
    {
        id: 'Setting',
        label: PRODUCTION_STAGE_META[ProductionStage.Setting].label,
        shortLabel: 'Καρφωτής',
        stage: ProductionStage.Setting, pendingDispatch: null,
        dotBg: 'bg-purple-500',
    },
    {
        id: 'Polishing_pending',
        label: 'Αναμονή Αποστολής',
        shortLabel: 'Αναμ. Αποστ.',
        stage: ProductionStage.Polishing, pendingDispatch: true,
        dotBg: 'bg-teal-500',
    },
    {
        id: 'Polishing_dispatched',
        label: 'Στον Τεχνίτη',
        shortLabel: 'Στον Τεχ.',
        stage: ProductionStage.Polishing, pendingDispatch: false,
        dotBg: 'bg-blue-500',
    },
    {
        id: 'Assembly',
        label: PRODUCTION_STAGE_META[ProductionStage.Assembly].label,
        shortLabel: 'Συναρμ.',
        stage: ProductionStage.Assembly, pendingDispatch: null,
        dotBg: 'bg-pink-500',
    },
];

// Stages excluded from analysis — no waxing/molds needed at these points
const EXCLUDED_STAGES = new Set<ProductionStage>([ProductionStage.Ready, ProductionStage.Labeling]);

// ─── Helpers ──────────────────────────────────────────────────────────────────

function getStageDef(batch: ProductionBatch): StageDef | undefined {
    return STAGE_DEFS.find(def => {
        if (batch.current_stage !== def.stage) return false;
        if (def.pendingDispatch === null) return true;
        if (def.pendingDispatch === true) return !!batch.pending_dispatch;
        return !batch.pending_dispatch; // pendingDispatch === false → dispatched (false or undefined)
    });
}

/** Quantities per stage in one quiet line. */
function StageCounts({ stages, counts }: { stages: StageDef[]; counts: Partial<Record<StageFilterId, number>> }) {
    return (
        <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-600">
            {stages.map(def => (
                <span key={def.id} className="inline-flex items-center gap-1.5" title={def.label}>
                    <span className={`h-2 w-2 shrink-0 rounded-full ${def.dotBg}`} aria-hidden />
                    {def.shortLabel} <span className="font-semibold tabular-nums text-slate-900">{formatNumber(counts[def.id] || 0)}</span>
                </span>
            ))}
        </span>
    );
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
    isOpen: boolean;
    onClose: () => void;
    orders: Order[];
    batches: ProductionBatch[];
    products: Product[];
    molds: Mold[];
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ProductionMoldRequirementsModal({ isOpen, onClose, orders, batches, products, molds }: Props) {
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
    const [selectedStageIds, setSelectedStageIds] = useState<Set<StageFilterId>>(new Set()); // empty = all stages

    // Orders that have at least one non-excluded active batch
    const relevantOrders = useMemo(() => {
        const orderIdsWithActiveBatches = new Set(
            batches
                .filter(b => !EXCLUDED_STAGES.has(b.current_stage) && b.order_id)
                .map(b => b.order_id as string)
        );
        return orders
            .filter(o =>
                orderIdsWithActiveBatches.has(o.id) &&
                o.status !== OrderStatus.Delivered &&
                o.status !== OrderStatus.Cancelled
            )
            .filter(o =>
                (getOrderCustomerName(o) + ' ' + o.customer_name).toLowerCase().includes(searchTerm.toLowerCase()) ||
                o.id.includes(searchTerm)
            )
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    }, [orders, batches, searchTerm]);

    // Per-order stage counts for the mini-indicators in order cards
    const orderStageCounts = useMemo(() => {
        const result: Record<string, Partial<Record<StageFilterId, number>>> = {};
        batches.forEach(b => {
            if (!b.order_id || EXCLUDED_STAGES.has(b.current_stage)) return;
            const def = getStageDef(b);
            if (!def) return;
            if (!result[b.order_id]) result[b.order_id] = {};
            result[b.order_id][def.id] = (result[b.order_id][def.id] || 0) + 1;
        });
        return result;
    }, [batches]);

    // Which stages actually have data for the current order selection
    const activeStagesWithData = useMemo(() => {
        const result = new Set<StageFilterId>();
        if (selectedOrderIds.size === 0) return result;
        batches
            .filter(b => b.order_id && selectedOrderIds.has(b.order_id) && !EXCLUDED_STAGES.has(b.current_stage))
            .forEach(b => {
                const def = getStageDef(b);
                if (def) result.add(def.id);
            });
        return result;
    }, [selectedOrderIds, batches]);

    // Aggregate mold requirements, respecting both order and stage filters
    const aggregation = useMemo(() => {
        const acc: Record<string, {
            code: string; desc: string; loc: string; total: number;
            byFinish: Record<string, number>;
            byStageId: Partial<Record<StageFilterId, number>>;
        }> = {};

        if (selectedOrderIds.size === 0) return [];

        const orderBatches = batches.filter(b => b.order_id && selectedOrderIds.has(b.order_id));
        const activeBatches = orderBatches.filter(b => !EXCLUDED_STAGES.has(b.current_stage));
        const filteredBatches = selectedStageIds.size === 0
            ? activeBatches
            : activeBatches.filter(b => {
                const def = getStageDef(b);
                return def && selectedStageIds.has(def.id);
            });

        filteredBatches.forEach(batch => {
            const product = products.find(p => p.sku === batch.sku);
            if (!product?.molds?.length) return;

            const { finish } = getVariantComponents(batch.variant_suffix || '', product.gender);
            const finishKey = finish.code || 'STD';
            const stageDef = getStageDef(batch);

            product.molds.forEach(pm => {
                if (!acc[pm.code]) {
                    const moldDetails = molds.find(m => m.code === pm.code);
                    acc[pm.code] = {
                        code: pm.code,
                        desc: moldDetails?.description || '',
                        loc: moldDetails?.location || '-',
                        total: 0, byFinish: {}, byStageId: {},
                    };
                }
                const qtyNeeded = pm.quantity * batch.quantity;
                acc[pm.code].total += qtyNeeded;
                acc[pm.code].byFinish[finishKey] = (acc[pm.code].byFinish[finishKey] || 0) + qtyNeeded;
                if (stageDef) {
                    acc[pm.code].byStageId[stageDef.id] = (acc[pm.code].byStageId[stageDef.id] || 0) + qtyNeeded;
                }
            });
        });

        return Object.values(acc).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
    }, [selectedOrderIds, selectedStageIds, batches, products, molds]);

    const totalWaxes = aggregation.reduce((sum, item) => sum + item.total, 0);

    const toggleOrder = (id: string) => {
        const next = new Set(selectedOrderIds);
        if (next.has(id)) next.delete(id); else next.add(id);
        setSelectedOrderIds(next);
    };

    const toggleAll = () => {
        if (selectedOrderIds.size === relevantOrders.length) {
            setSelectedOrderIds(new Set());
        } else {
            setSelectedOrderIds(new Set(relevantOrders.map(o => o.id)));
        }
    };

    const toggleStage = (id: StageFilterId) => {
        const next = new Set(selectedStageIds);
        if (next.has(id)) next.delete(id); else next.add(id);
        setSelectedStageIds(next);
    };

    const getFinishStyle = (key: string) => {
        switch (key) {
            case 'X': return 'bg-amber-100 text-amber-900';
            case 'P': return 'bg-slate-200 text-slate-800';
            case 'D': return 'bg-orange-100 text-orange-900';
            case 'H': return 'bg-cyan-100 text-cyan-900';
            default: return 'bg-slate-100 text-slate-700';
        }
    };

    if (!isOpen) return null;

    const isAllStages = selectedStageIds.size === 0;
    const allSelected = relevantOrders.length > 0 && selectedOrderIds.size === relevantOrders.length;

    return (
        <ProductionDialog
            layer="z-200"
            size="h-[88vh] max-w-7xl"
            icon={Grid}
            title="Ανάλυση κεριών & λαστίχων"
            description="Επιλέξτε παραγγελίες και στάδια. Τα Έτοιμα και τα Καρτελάκια εξαιρούνται αυτόματα."
            onClose={onClose}
        >
            <div className="flex min-h-0 flex-1 flex-col md:flex-row">

                {/* ── Orders ── */}
                <div className="flex max-h-[40%] w-full shrink-0 flex-col border-b border-slate-200 md:max-h-none md:w-72 md:border-b-0 md:border-r lg:w-80">
                    <div className="space-y-1 border-b border-slate-200 p-3">
                        <SearchField label="Αναζήτηση παραγγελίας" placeholder="Αναζήτηση πελάτη ή κωδικού…" value={searchTerm} onChange={setSearchTerm} />
                        <button
                            type="button"
                            role="checkbox"
                            aria-checked={allSelected}
                            onClick={toggleAll}
                            className="flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-sm font-medium text-slate-700 transition-colors hover:bg-slate-100"
                        >
                            <SelectionBox checked={allSelected} partial={!allSelected && selectedOrderIds.size > 0} />
                            Επιλογή όλων
                            <span className="ml-auto text-xs tabular-nums text-slate-500">{formatNumber(relevantOrders.length)}</span>
                        </button>
                    </div>

                    <div className="custom-scrollbar min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
                        {relevantOrders.map(order => {
                            const isSelected = selectedOrderIds.has(order.id);
                            const stageCounts = orderStageCounts[order.id] || {};
                            const stageEntries = STAGE_DEFS.filter(def => (stageCounts[def.id] || 0) > 0);

                            return (
                                <button
                                    key={order.id}
                                    type="button"
                                    role="checkbox"
                                    aria-checked={isSelected}
                                    onClick={() => toggleOrder(order.id)}
                                    className={`flex w-full items-start gap-2.5 px-5 py-2.5 text-left transition-colors ${isSelected ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                                >
                                    <SelectionBox checked={isSelected} />
                                    <span className="min-w-0 flex-1">
                                        <span className="flex items-baseline gap-2">
                                            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900"><OrderCustomerName order={order} /></span>
                                            <span className="shrink-0 font-mono text-xs text-slate-500">#{order.id.slice(0, 8)}</span>
                                        </span>
                                        {stageEntries.length > 0 && <StageCounts stages={stageEntries} counts={stageCounts} />}
                                    </span>
                                </button>
                            );
                        })}
                        {relevantOrders.length === 0 && (
                            <EmptyState icon={AlertCircle} variant="plain" size="compact" title="Δεν βρέθηκαν ενεργές εντολές" />
                        )}
                    </div>
                </div>

                {/* ── Stage filter + results ── */}
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                    <div role="group" aria-label="Φίλτρο σταδίων" className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200 px-4 py-3">
                        <FilterChip active={isAllStages} onClick={() => setSelectedStageIds(new Set())}>Όλα τα στάδια</FilterChip>
                        {STAGE_DEFS.map(def => {
                            const isActive = selectedStageIds.has(def.id);
                            const hasData = activeStagesWithData.has(def.id);
                            return (
                                <FilterChip key={def.id} active={isActive} dot={def.dotBg} onClick={() => toggleStage(def.id)} className={!isActive && !hasData ? 'opacity-50' : ''}>
                                    {def.label}
                                </FilterChip>
                            );
                        })}
                    </div>

                    {aggregation.length > 0 ? (
                        <>
                            <p className="shrink-0 border-b border-slate-200 px-5 py-2.5 text-sm text-slate-500">
                                <strong className="font-semibold tabular-nums text-slate-900">{formatNumber(aggregation.length)}</strong> λάστιχα ·{' '}
                                <strong className="font-semibold tabular-nums text-slate-900">{formatNumber(totalWaxes)}</strong> κεριά
                                {!isAllStages && <> · {formatCount(selectedStageIds.size, 'στάδιο επιλεγμένο', 'στάδια επιλεγμένα')}</>}
                            </p>

                            <div className="custom-scrollbar min-h-0 flex-1 overflow-auto">
                                <table className="w-full min-w-xl text-sm">
                                    <thead className="sticky top-0 z-10">
                                        <tr className={TABLE_HEAD}>
                                            <th className="px-5 py-2 font-semibold">Λάστιχο</th>
                                            <th className="px-3 py-2 font-semibold">Θέση</th>
                                            <th className="px-3 py-2 font-semibold">Ανά φινίρισμα</th>
                                            <th className="px-3 py-2 font-semibold">Ανά στάδιο</th>
                                            <th className={`px-5 py-2 font-semibold ${TABLE_NUMBER}`}>Κεριά</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {aggregation.map(item => {
                                            const stagesPresent = STAGE_DEFS.filter(def => (item.byStageId[def.id] || 0) > 0);
                                            return (
                                                <tr key={item.code} className={TABLE_ROW}>
                                                    <td className="px-5 py-2.5 align-top">
                                                        <span className="font-mono text-base font-semibold text-slate-900">{item.code}</span>
                                                        {item.desc && <span className="block text-xs text-slate-500">{item.desc}</span>}
                                                    </td>
                                                    <td className="px-3 py-2.5 align-top font-medium text-slate-700">{item.loc}</td>
                                                    <td className="px-3 py-2.5 align-top">
                                                        <span className="flex flex-wrap gap-1">
                                                            {Object.entries(item.byFinish).map(([key, qty]) => (
                                                                <span key={key} className={`inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs font-medium ${getFinishStyle(key)}`}>
                                                                    {key === 'STD' ? 'Βασικό' : key}
                                                                    <strong className="font-semibold tabular-nums">{formatNumber(qty)}</strong>
                                                                </span>
                                                            ))}
                                                        </span>
                                                    </td>
                                                    <td className="px-3 py-2.5 align-top"><StageCounts stages={stagesPresent} counts={item.byStageId} /></td>
                                                    <td className={`px-5 py-2.5 align-top text-lg font-semibold text-slate-900 ${TABLE_NUMBER}`}>{formatNumber(item.total)}</td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        </>
                    ) : (
                        <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto">
                            {selectedOrderIds.size === 0 ? (
                                <EmptyState icon={Grid} variant="plain" title="Επιλέξτε παραγγελίες" hint="Επιλέξτε μία ή περισσότερες παραγγελίες από τη λίστα για να δείτε τα απαιτούμενα κεριά και λάστιχα." />
                            ) : (
                                <EmptyState icon={Layers} variant="plain" title="Δεν βρέθηκαν αποτελέσματα" hint="Δεν υπάρχουν παρτίδες στα επιλεγμένα στάδια (εξαιρούνται αυτόματα Έτοιμα και Καρτελάκια)." />
                            )}
                        </div>
                    )}
                </div>
            </div>
        </ProductionDialog>
    );
}
