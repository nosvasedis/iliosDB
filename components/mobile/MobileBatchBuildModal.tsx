import { CustomerNameLabel } from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React, { useMemo, useState } from 'react';
import { Box, History, ImageIcon, MoveRight, PauseCircle, Pencil, PlayCircle, StickyNote } from 'lucide-react';
import { formatDecimal } from '../../utils/pricingEngine';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import PhotoZoom from '../production/PhotoZoom';
import { Button, IconButton } from '../ui/kit';
import MobileBatchStageMoveSheet, { STAGE_DOTS } from './MobileBatchStageMoveSheet';
import MobileSheet from './MobileSheet';
import { buildBatchBuildData } from '../../utils/batchBuildData';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { Material, Mold, ProductionBatch, ProductionStage, Product, ProductionType } from '../../types';
import { getProductionStageMeta } from '../../utils/productionStages';

// The phone version of BatchBuildModal: same data helper, plus the actions of the batch.

type Props = {
    batch: ProductionBatch & { customer_name?: string };
    allMaterials: Material[];
    allMolds: Mold[];
    allProducts: Product[];
    onClose: () => void;
    onMove?: (batch: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onEditNote?: (batch: ProductionBatch) => void;
    onToggleHold?: (batch: ProductionBatch) => void;
    onViewHistory?: (batch: ProductionBatch) => void;
};

export default function MobileBatchBuildModal({
    batch,
    allMaterials,
    allMolds,
    allProducts,
    onClose,
    onMove,
    onEditNote,
    onToggleHold,
    onViewHistory,
}: Props) {
    const product = batch.product_details;
    const [isImageZoomed, setIsImageZoomed] = useState(false);
    const [isMoving, setIsMoving] = useState(false);
    const [stageSheetOpen, setStageSheetOpen] = useState(false);

    const buildData = useMemo(() => {
        if (!product) return null;
        return buildBatchBuildData(batch, product, allMaterials, allMolds, allProducts);
    }, [batch, product, allMaterials, allMolds, allProducts]);

    if (!product || !buildData) return null;

    const isStageDisabled = (stageId: ProductionStage): boolean => {
        if (stageId === ProductionStage.Setting && !batch.requires_setting) return true;
        if (stageId === ProductionStage.Assembly && !batch.requires_assembly) return true;
        return false;
    };

    const handleStageSelect = (targetStage: ProductionStage, opts?: { pendingDispatch?: boolean }) => {
        if (!onMove) return;
        if (isStageDisabled(targetStage)) return;
        const isSameStage = targetStage === batch.current_stage;
        const isSameSubstage = isSameStage && targetStage === ProductionStage.Polishing && opts?.pendingDispatch === batch.pending_dispatch;
        if (isSameStage && (targetStage !== ProductionStage.Polishing || isSameSubstage)) return;
        if (batch.on_hold) {
            onMove(batch, targetStage, opts);
            return;
        }
        setIsMoving(true);
        try {
            onMove(batch, targetStage, opts);
        } finally {
            window.setTimeout(() => {
                setIsMoving(false);
                onClose();
            }, 350);
        }
    };

    const stageMeta = getProductionStageMeta(batch.current_stage);
    const isSpecialCreation = isSpecialCreationSku(batch.sku);
    const description = buildData.description || product.description || product.category;

    return (
        <>
            <MobileSheet
                layer="z-200"
                title={<><SkuColorizedText sku={batch.sku} suffix={batch.variant_suffix || ''} gender={product.gender} mono masterClassName={isSpecialCreation ? 'text-violet-900' : 'text-slate-900'} /> <span className="whitespace-nowrap tabular-nums">×{formatNumber(batch.quantity)}</span></>}
                description={batch.customer_name ? <CustomerNameLabel name={batch.customer_name} retail={batch.customer_is_retail} /> : undefined}
                onClose={onClose}
                bodyClassName="divide-y divide-slate-200"
                footer={onMove ? (
                    <div className="flex w-full gap-2">
                        {onToggleHold && (
                            <Button
                                size="lg"
                                variant={batch.on_hold ? 'primary' : 'secondary'}
                                icon={batch.on_hold ? PlayCircle : PauseCircle}
                                disabled={isMoving}
                                onClick={() => { onToggleHold(batch); onClose(); }}
                                className="flex-1"
                            >
                                {batch.on_hold ? 'Συνέχιση παραγωγής' : 'Αναμονή'}
                            </Button>
                        )}
                        {!batch.on_hold && (
                            <Button size="lg" variant="primary" icon={MoveRight} disabled={isMoving} onClick={() => setStageSheetOpen(true)} className="flex-1">
                                {batch.current_stage === ProductionStage.AwaitingDelivery ? 'Παραλαβή' : 'Μετακίνηση'}
                            </Button>
                        )}
                    </div>
                ) : undefined}
            >
                <div className="flex items-start gap-3 px-5 py-4">
                    <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                        {product.image_url ? (
                            <button type="button" aria-label={`Μεγέθυνση φωτογραφίας ${product.sku}`} className="h-full w-full" onClick={() => setIsImageZoomed(true)}>
                                <img src={product.image_url} className="h-full w-full object-cover" alt="" />
                            </button>
                        ) : product.is_component ? (
                            <Box size={24} className="text-slate-400" aria-label="Εξάρτημα STX" />
                        ) : (
                            <ImageIcon size={24} className="text-slate-400" aria-hidden />
                        )}
                    </div>
                    <div className="min-w-0 flex-1 space-y-1.5">
                        {stageMeta && (
                            <p className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${STAGE_DOTS[stageMeta.colorKey]}`} aria-hidden />
                                {stageMeta.label}
                            </p>
                        )}
                        {batch.size_info && <p className="text-sm text-slate-700">Μέγεθος {batch.size_info}</p>}
                        {description && <p className="text-sm leading-snug text-slate-600 wrap-break-word">{description}</p>}
                        {product.production_type === ProductionType.Imported && product.supplier_sku && (
                            <p className="text-xs text-slate-500">Κωδικός προμηθευτή <span className="font-mono font-semibold text-slate-700">{product.supplier_sku}</span></p>
                        )}
                    </div>
                </div>

                {batch.on_hold && (
                    <div className="flex items-start gap-2 bg-amber-50 px-5 py-3 text-sm text-amber-900">
                        <PauseCircle size={18} className="mt-0.5 shrink-0" aria-hidden />
                        <p className="min-w-0 whitespace-pre-wrap wrap-anywhere"><span className="font-semibold">Σε αναμονή{batch.on_hold_reason ? ': ' : ''}</span>{batch.on_hold_reason}</p>
                    </div>
                )}

                {(batch.notes || isSpecialCreation || onEditNote) && (
                    <div className="flex items-center gap-2 px-5 py-2">
                        {isSpecialCreation ? (
                            <SpecialCreationNote sku={batch.sku} note={batch.notes} className="min-w-0 flex-1" />
                        ) : batch.notes ? (
                            <p className="flex min-w-0 flex-1 items-start gap-2 py-1 text-sm text-slate-800">
                                <StickyNote size={17} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
                                <span className="min-w-0 whitespace-pre-wrap wrap-anywhere"><span className="sr-only">Σημείωση: </span>{batch.notes}</span>
                            </p>
                        ) : null}
                        {onEditNote && (batch.notes
                            ? <IconButton icon={Pencil} label="Επεξεργασία σημείωσης" size="lg" onClick={() => onEditNote(batch)} className="-mr-3" />
                            : <Button variant="quiet" icon={StickyNote} onClick={() => onEditNote(batch)} className={`h-11 px-0! ${isSpecialCreation ? 'shrink-0' : ''}`}>Προσθήκη σημείωσης</Button>
                        )}
                    </div>
                )}

                <section className="px-5 py-4">
                    <h3 className="font-display text-lg font-bold text-slate-900">Απαιτούμενα λάστιχα</h3>
                    {buildData.molds.length > 0 ? (
                        <ul className="mt-1 divide-y divide-slate-100">
                            {buildData.molds.map((m) => (
                                <li key={m.code} className="flex items-start justify-between gap-3 py-2.5">
                                    <div className="min-w-0">
                                        <p className="font-mono text-base font-semibold text-slate-900">{m.code} <span className="font-sans text-sm font-medium text-slate-500">×{formatNumber(m.quantity)}</span></p>
                                        {m.description ? <p className="text-xs text-slate-500">{m.description}</p> : null}
                                    </div>
                                    <div className="shrink-0 text-right">
                                        <span className="block text-xs text-slate-500">Τοποθεσία</span>
                                        <span className="text-sm font-semibold text-slate-900">{m.location}</span>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="mt-1 text-sm text-slate-500">Δεν απαιτούνται λάστιχα.</p>
                    )}
                </section>

                <section className="px-5 py-4">
                    <h3 className="font-display text-lg font-bold text-slate-900">Υλικά & εξαρτήματα</h3>
                    <div className="mt-1 divide-y divide-slate-100">
                        <div className="flex items-baseline justify-between gap-3 py-2.5">
                            <span className="text-sm text-slate-700">Ασήμι 925, χωρίς απώλεια</span>
                            <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900">{formatDecimal(buildData.totalSilverWeight, 1)} <span className="text-xs font-normal text-slate-500">gr</span></span>
                        </div>
                        {buildData.recipe.map((item, idx) => (
                            <div key={idx} className="flex items-start justify-between gap-3 py-2.5">
                                <div className="min-w-0">
                                    <p className="text-sm font-medium text-slate-900 wrap-break-word">
                                        {item.name}
                                        {item.type === 'component' && <span className="ml-2 rounded-md bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">STX</span>}
                                    </p>
                                    {item.description && <p className="whitespace-pre-wrap text-xs text-slate-500">{item.description}</p>}
                                </div>
                                <div className="shrink-0 text-right">
                                    <p className="text-base font-semibold tabular-nums text-slate-900">{formatDecimal(item.totalQtyRequired, 2)} <span className="text-xs font-normal text-slate-500">{item.unit}</span></p>
                                    <p className="text-xs tabular-nums text-slate-500">{formatDecimal(item.qtyPerUnit, 2)} ανά τμχ</p>
                                </div>
                            </div>
                        ))}
                    </div>
                    {buildData.recipe.length === 0 && <p className="py-1 text-sm text-slate-500">Δεν απαιτούνται επιπλέον υλικά.</p>}
                </section>

                {onViewHistory && (
                    <div className="px-5 py-2">
                        <Button variant="quiet" icon={History} onClick={() => onViewHistory(batch)} className="h-11 px-0!">Ιστορικό κινήσεων</Button>
                    </div>
                )}
            </MobileSheet>

            {onMove && (
                <MobileBatchStageMoveSheet
                    isOpen={stageSheetOpen}
                    onClose={() => setStageSheetOpen(false)}
                    batch={batch}
                    onMove={handleStageSelect}
                />
            )}

            {isImageZoomed && product.image_url && <PhotoZoom url={product.image_url} alt={product.sku} onClose={() => setIsImageZoomed(false)} />}
        </>
    );
}
