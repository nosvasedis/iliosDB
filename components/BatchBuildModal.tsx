import { CustomerNameLabel } from './orders/OrderCustomerName';
import { formatNumber } from '../utils/numberFormat';

import React, { useMemo, useState } from 'react';
import { ProductionBatch, Product, Material, Mold, ProductionType, ProductionStage } from '../types';
import { History, ImageIcon, PauseCircle, PlayCircle, StickyNote } from 'lucide-react';
import { formatDecimal } from '../utils/pricingEngine';
import SkuColorizedText from './SkuColorizedText';
import SpecialCreationNote from './SpecialCreationNote';
import { isSpecialCreationSku } from '../utils/specialCreationSku';
import { buildBatchBuildData } from '../utils/batchBuildData';
import { PRODUCTION_STAGES } from '../utils/productionStages';
import { Button, StatusPill, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from './ui/kit';
import PhotoZoom from './production/PhotoZoom';
import ProductionDialog from './production/ProductionDialog';
import StageMoveButton from './production/StageMoveButton';
import { VIBRANT_STAGES } from './production/stageConstants';

interface Props {
    batch: ProductionBatch & { customer_name?: string };
    allMaterials: Material[];
    allMolds: Mold[];
    allProducts: Product[];
    onClose: () => void;
    onMove?: (batch: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onEditNote?: (batch: ProductionBatch) => void;
    onToggleHold?: (batch: ProductionBatch) => void;
    onViewHistory?: (batch: ProductionBatch) => void;
    /** Whether this batch is currently mid-move in the parent. When true the
     *  modal displays a syncing overlay and disables all move controls so the
     *  user can't queue conflicting transitions. */
    isMovingBatch?: boolean;
}

const STAGES = PRODUCTION_STAGES.map((stage) => ({
    id: stage.id,
    label: stage.label,
}));

export default function BatchBuildModal({ batch, allMaterials, allMolds, allProducts, onClose, onMove, onEditNote, onToggleHold, onViewHistory, isMovingBatch = false }: Props) {
    const product = batch.product_details;
    // `isMovingBatch` (from parent) is the source of truth while a server move
    // is in flight. The modal normally closes immediately after invoking
    // onMove, so this overlay is mainly insurance against re-opening the
    // detail view while the previous move is still settling.
    const isMoving = isMovingBatch;
    const [isImageZoomed, setIsImageZoomed] = useState(false);
    
    // Determine which stages should be disabled (skipped)
    const isStageDisabled = (stageId: ProductionStage): boolean => {
        if (stageId === ProductionStage.Setting && !batch.requires_setting) return true;
        if (stageId === ProductionStage.Assembly && !batch.requires_assembly) return true;
        return false;
    };
    
    // Handle stage selection — close immediately after invoking onMove so the
    // user returns to the main view where the source card already reflects
    // the optimistic stage change (emerald ring + "Μετακινείται…" overlay).
    const handleStageSelect = (targetStage: ProductionStage, opts?: { pendingDispatch?: boolean }) => {
        if (isStageDisabled(targetStage)) return;
        if (isMoving) return;
        // For Polishing, allow same-stage move when switching substage
        const isSameStage = targetStage === batch.current_stage;
        const isSameSubstage = isSameStage && targetStage === ProductionStage.Polishing && opts?.pendingDispatch === batch.pending_dispatch;
        if (isSameStage && (targetStage !== ProductionStage.Polishing || isSameSubstage)) return;
        if (onMove) {
            onMove(batch, targetStage, opts);
            onClose();
        }
    };

    const isPendingDispatch = batch.current_stage === ProductionStage.Polishing && !!batch.pending_dispatch;

    const buildData = useMemo(() => {
        if (!product) return null;
        return buildBatchBuildData(batch, product, allMaterials, allMolds, allProducts);
    }, [product, batch, allMaterials, allMolds, allProducts]);

    if (!product || !buildData) return null;

    return (
        <>
            <ProductionDialog
                layer="z-200"
                size="max-w-4xl"
                title={
                    <span className="flex flex-wrap items-baseline gap-x-3">
                        <SkuColorizedText sku={batch.sku} suffix={batch.variant_suffix || ''} gender={product.gender} className="font-mono text-xl font-bold" masterClassName="text-slate-900" />
                        {product.production_type === ProductionType.Imported && product.supplier_sku && (
                            <span className="font-sans text-sm font-medium text-violet-700">Κωδ. προμηθευτή <span className="font-mono">{product.supplier_sku}</span></span>
                        )}
                    </span>
                }
                description={
                    <>
                        {batch.customer_name && <span className="font-medium text-slate-700"><CustomerNameLabel name={batch.customer_name} retail={batch.customer_is_retail} /> · </span>}
                        {buildData.description}
                    </>
                }
                onClose={onClose}
                closeOnBackdrop
                footer={(onViewHistory || onEditNote || onToggleHold || onMove) ? (
                    <>
                        {onViewHistory && <Button variant="quiet" icon={History} onClick={() => onViewHistory(batch)} disabled={isMoving}>Ιστορικό</Button>}
                        {onEditNote && <Button variant="quiet" icon={StickyNote} onClick={() => onEditNote(batch)} disabled={isMoving}>{batch.notes ? 'Επεξεργασία σημείωσης' : 'Σημείωση'}</Button>}
                        {onToggleHold && (
                            <Button variant="quiet" icon={batch.on_hold ? PlayCircle : PauseCircle} onClick={() => onToggleHold(batch)} disabled={isMoving}>
                                {batch.on_hold ? 'Συνέχιση παραγωγής' : 'Θέση σε αναμονή'}
                            </Button>
                        )}
                        {onMove && <StageMoveButton batch={batch} isMoving={isMoving} onMoveToStage={(_, stage, options) => handleStageSelect(stage, options)} label="Μετακίνηση σταδίου" size="md" variant="primary" />}
                    </>
                ) : undefined}
            >
                <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto">
                    {/* What is being made, how many and where it stands */}
                    <div className="flex flex-wrap items-center gap-x-6 gap-y-4 border-b border-slate-200 px-5 py-4">
                        <button
                            type="button"
                            disabled={!product.image_url}
                            aria-label={`Μεγέθυνση φωτογραφίας ${product.sku}`}
                            onClick={() => setIsImageZoomed(true)}
                            className="grid h-28 w-28 shrink-0 place-items-center overflow-hidden rounded-2xl bg-slate-100 enabled:cursor-zoom-in"
                        >
                            {product.image_url
                                ? <img src={product.image_url} className="h-full w-full object-cover" alt="" />
                                : <ImageIcon size={28} className="text-slate-400" aria-hidden />}
                        </button>
                        <dl className="flex min-w-0 flex-1 flex-wrap gap-x-8 gap-y-3">
                            <div>
                                <dt className="text-xs text-slate-500">Ποσότητα παρτίδας</dt>
                                <dd className="text-3xl font-semibold leading-tight tabular-nums text-slate-900">{formatNumber(batch.quantity)}</dd>
                            </div>
                            {batch.size_info && (
                                <div>
                                    <dt className="text-xs text-slate-500">Μέγεθος</dt>
                                    <dd className="text-lg font-semibold text-slate-900">{batch.size_info}</dd>
                                </div>
                            )}
                            <div>
                                <dt className="text-xs text-slate-500">Στάδιο</dt>
                                <dd className="flex items-center gap-2 text-lg font-semibold text-slate-900">
                                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${isPendingDispatch ? 'bg-teal-500' : VIBRANT_STAGES[batch.current_stage] || 'bg-slate-500'}`} aria-hidden />
                                    {STAGES.find(s => s.id === batch.current_stage)?.label || batch.current_stage}
                                </dd>
                                {batch.current_stage === ProductionStage.Polishing && (
                                    <dd className="text-xs text-slate-500">{isPendingDispatch ? 'Αναμονή αποστολής' : 'Στον τεχνίτη'}</dd>
                                )}
                            </div>
                            <div>
                                <dt className="text-xs text-slate-500">Ασήμι 925, χωρίς απώλεια</dt>
                                <dd className="text-lg font-semibold tabular-nums text-slate-900">{formatDecimal(buildData.totalSilverWeight, 1)} gr</dd>
                            </div>
                        </dl>
                        {batch.on_hold && <StatusPill tone="warning" icon={PauseCircle}>Σε αναμονή</StatusPill>}
                    </div>

                    <SpecialCreationNote sku={batch.sku} note={batch.notes} className="mx-5 mt-4" />
                    {batch.notes && !isSpecialCreationSku(batch.sku) && (
                        <p className="flex items-start gap-2 border-b border-slate-200 bg-amber-50 px-5 py-3 text-sm font-medium text-amber-900">
                            <StickyNote size={17} className="mt-0.5 shrink-0" aria-hidden />
                            <span className="wrap-anywhere"><span className="sr-only">Σημείωση παραγωγής: </span>{batch.notes}</span>
                        </p>
                    )}

                    <div className="grid md:grid-cols-5">
                        <section className="border-b border-slate-200 px-5 py-4 md:col-span-2 md:border-b-0 md:border-r">
                            <h3 className="text-sm font-semibold text-slate-900">Απαιτούμενα λάστιχα</h3>
                            {buildData.molds.length > 0 ? (
                                <ul className="mt-1 divide-y divide-slate-100">
                                    {buildData.molds.map(m => (
                                        <li key={m.code} className="flex items-start justify-between gap-3 py-2.5">
                                            <div className="min-w-0">
                                                <p className="font-mono text-base font-semibold text-slate-900">{m.code} <span className="font-sans text-sm font-medium text-slate-500">×{formatNumber(m.quantity)}</span></p>
                                                <p className="text-xs text-slate-500">{m.description}</p>
                                            </div>
                                            <div className="shrink-0 text-right">
                                                <span className="block text-xs text-slate-500">Τοποθεσία</span>
                                                <span className="text-sm font-semibold text-slate-900">{m.location}</span>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="py-3 text-sm text-slate-500">Δεν απαιτούνται λάστιχα.</p>
                            )}
                        </section>

                        <section className="min-w-0 py-4 md:col-span-3">
                            <h3 className="px-5 text-sm font-semibold text-slate-900">Υλικά & εξαρτήματα</h3>
                            <p className="px-5 text-xs text-slate-500">Λίστα συλλογής για {formatNumber(batch.quantity)} τεμάχια.</p>
                            {buildData.recipe.length > 0 ? (
                                <table className="mt-3 w-full text-sm">
                                    <thead>
                                        <tr className={`${TABLE_HEAD} border-t`}>
                                            <th className="px-5 py-2 font-semibold">Υλικό</th>
                                            <th className={`px-3 py-2 font-semibold ${TABLE_NUMBER}`}>Ανά τμχ</th>
                                            <th className={`px-5 py-2 font-semibold ${TABLE_NUMBER}`}>Σύνολο</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {buildData.recipe.map((item, idx) => (
                                            <tr key={idx} className={TABLE_ROW}>
                                                <td className="px-5 py-2.5">
                                                    <span className="font-medium text-slate-900">{item.name}</span>
                                                    {item.type === 'component' && <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">STX</span>}
                                                    {item.description && <span className="block text-xs text-slate-500">{item.description}</span>}
                                                </td>
                                                <td className={`px-3 py-2.5 text-slate-500 ${TABLE_NUMBER}`}>{formatDecimal(item.qtyPerUnit, 2)}</td>
                                                <td className={`whitespace-nowrap px-5 py-2.5 text-base font-semibold text-slate-900 ${TABLE_NUMBER}`}>
                                                    {formatDecimal(item.totalQtyRequired, 2)} <span className="text-xs font-normal text-slate-500">{item.unit}</span>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            ) : (
                                <p className="px-5 py-3 text-sm text-slate-500">Δεν απαιτούνται επιπλέον υλικά.</p>
                            )}
                        </section>
                    </div>
                </div>
            </ProductionDialog>

            {isImageZoomed && product.image_url && <PhotoZoom url={product.image_url} alt={product.sku} onClose={() => setIsImageZoomed(false)} />}
        </>
    );
}
