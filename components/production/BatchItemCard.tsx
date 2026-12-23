import { formatNumber } from '../../utils/numberFormat';
import React, { useState, useMemo } from 'react';
import { Product, ProductionBatch, ProductionStage, Gender, OrderItem, ProductionTimingStatus } from '../../types';
import { ImageIcon, Minus, Plus, StickyNote, Merge, ChevronDown, X } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { getProductOptionColorLabel } from '../../utils/xrOptions';
import ProductionSkuButton from './ProductionSkuButton';
import SpecialCreationNote from '../SpecialCreationNote';
import { getSpecialCreationProductStub, isSpecialCreationSku } from '../../utils/specialCreationSku';
import { groupProductionBatchesByStage } from '../../features/production/workflowSelectors';
import { buildOrderItemIdentityKey } from '../../features/orders/printHelpers';
import { BatchRow } from './BatchRow';
import { STAGES } from './stageConstants';
import { ItemFulfillmentBadge } from './ItemFulfillmentBadge';
import ConsignmentBadge from '../consignments/ConsignmentBadge';
import { Button, IconButton } from '../ui/kit';
import { SelectionBox } from './ProductionDialog';
import { ItemFulfillmentKind, ItemShipmentAllocation } from '../../utils/shipmentUtils';

export interface RowItem extends OrderItem {
    shippedQty: number;
    openOrderQty: number;
    readyQty: number;
    inProgressQty: number;
    remainingQty: number;
    toSendQty: number;
    batchDetails: ProductionBatch[];
    gender?: Gender;
    collectionId?: number;
    price: number;
    originalIndex: number;
    shipmentAllocations: ItemShipmentAllocation[];
    fulfillmentKind: ItemFulfillmentKind;
}

interface BatchItemCardProps {
    row: RowItem;
    product: Product | undefined;
    currentSend: number;
    discountFactor: number;
    isWorking: boolean;
    movingBatchIds?: Set<string>;
    selectedBatchIds: Set<string>;
    getBatchTiming: (batch: ProductionBatch) => { timingLabel: string; timingStatus: ProductionTimingStatus; stageEnteredAt: string };
    rows: RowItem[];
    onUpdateToSend: (originalIdx: number, val: number) => void;
    onToggleBatchSelect: (batchId: string) => void;
    onStageMove: (batch: ProductionBatch, stage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
    onToggleHold: (batch: ProductionBatch) => void;
    onEditNote: (batch: ProductionBatch) => void;
    onViewHistory: (batch: ProductionBatch) => void;
    onRevert: (batch: ProductionBatch) => void;
    onSplit: (batch: ProductionBatch) => void;
    onDelete: (batch: ProductionBatch) => void;
    onMergeBatches: (stage: ProductionStage, batches: ProductionBatch[]) => void;
    onZoomImage: (url: string, alt: string) => void;
    onOpenProduct: (sku: string, suffix?: string) => void;
}

export const BatchItemCard = React.memo(function BatchItemCard({
    row,
    product,
    currentSend,
    discountFactor,
    isWorking,
    movingBatchIds,
    selectedBatchIds,
    getBatchTiming,
    rows,
    onUpdateToSend,
    onToggleBatchSelect,
    onStageMove,
    onToggleHold,
    onEditNote,
    onViewHistory,
    onRevert,
    onSplit,
    onDelete,
    onMergeBatches,
    onZoomImage,
    onOpenProduct,
}: BatchItemCardProps) {
    const spStub = isSpecialCreationSku(row.sku) ? getSpecialCreationProductStub() : null;
    const originalIndex = row.originalIndex;
    const isFullySent = row.remainingQty === 0;
    const hasBatches = row.batchDetails.length > 0;
    const inProductionQty = row.inProgressQty + row.readyQty;

    const isWholeSelected = !isFullySent && currentSend >= row.remainingQty;
    const isSelected = !isFullySent && currentSend > 0;

    const options = [
        row.size_info ? `Μέγεθος ${row.size_info}` : null,
        row.cord_color ? `Κορδόνι: ${getProductOptionColorLabel(row.cord_color)}` : null,
        row.enamel_color ? `Σμάλτο: ${getProductOptionColorLabel(row.enamel_color)}` : null,
    ].filter(Boolean).join(' · ');

    const figures = [
        { label: 'Παραγγελία', value: row.quantity, tone: 'text-slate-900' },
        { label: 'Απεστάλη', value: row.shippedQty, tone: 'text-slate-900' },
        { label: 'Σε εξέλιξη', value: inProductionQty, tone: 'text-sky-700' },
        { label: 'Υπόλοιπο', value: row.remainingQty, tone: 'text-amber-700' },
    ];

    const [batchSectionOpen, setBatchSectionOpen] = useState(row.batchDetails.length <= 2);

    const batchesByStage = useMemo(() => groupProductionBatchesByStage(row.batchDetails), [row.batchDetails]);
    const sortedStages = useMemo(() =>
        Object.keys(batchesByStage).sort((a, b) => {
            const idxA = STAGES.findIndex(s => s.id === a);
            const idxB = STAGES.findIndex(s => s.id === b);
            return idxA - idxB;
        }),
    [batchesByStage]);

    // One batch lives in the item's own row; more of them open underneath.
    const singleBatch = row.batchDetails.length === 1 ? row.batchDetails[0] : null;
    const stageSummary = sortedStages
        .map(stageId => `${STAGES.find(s => s.id === stageId)?.label || stageId} ${formatNumber(batchesByStage[stageId].reduce((sum, b) => sum + b.quantity, 0))}`)
        .join(' · ');

    const renderBatchRow = (batch: ProductionBatch, inline = false) => {
        const batchRow = rows.find(r => buildOrderItemIdentityKey(r) === buildOrderItemIdentityKey(batch));
        const unitPrice = batchRow?.price || 0;
        return (
            <BatchRow
                key={batch.id}
                batch={batch}
                inline={inline}
                hideQuantity={inline && batch.quantity === inProductionQty}
                isSelected={selectedBatchIds.has(batch.id)}
                batchValue={unitPrice * batch.quantity * discountFactor}
                timeInfo={getBatchTiming(batch)}
                isWorking={isWorking}
                isMoving={movingBatchIds?.has(batch.id) ?? false}
                onToggleSelect={onToggleBatchSelect}
                onStageMove={onStageMove}
                onToggleHold={onToggleHold}
                onEditNote={onEditNote}
                onViewHistory={onViewHistory}
                onRevert={onRevert}
                onSplit={onSplit}
                onDelete={onDelete}
            />
        );
    };

    return (
        <div className={`rounded-2xl border bg-white transition-colors ${isSelected ? 'border-laurel-400' : 'border-slate-200'}`}>
            <div className={`flex items-start gap-3 rounded-t-2xl px-3 py-1.5 ${singleBatch || !hasBatches ? 'rounded-b-2xl' : ''} ${isSelected ? 'bg-laurel-50' : ''}`}>
                <button
                    type="button"
                    aria-label={`Μεγέθυνση φωτογραφίας ${row.sku}`}
                    disabled={!product?.image_url}
                    className={`h-18 w-18 shrink-0 overflow-hidden rounded-xl enabled:cursor-zoom-in ${spStub ? 'bg-violet-50' : 'bg-slate-100'}`}
                    onClick={(e) => {
                        e.stopPropagation();
                        if (product?.image_url) onZoomImage(product.image_url, product.sku);
                    }}
                >
                    {product?.image_url ? (
                        <img src={product.image_url} className="h-full w-full object-cover" alt="" />
                    ) : (
                        <span className="grid h-full w-full place-items-center">
                            <ImageIcon size={20} className={spStub ? 'text-violet-500' : 'text-slate-400'} aria-hidden />
                        </span>
                    )}
                </button>
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                        <div className="min-w-0 flex-1 basis-48">
                            <div className="flex flex-wrap items-center gap-x-2">
                                <ProductionSkuButton onOpen={onOpenProduct} sku={row.sku} suffix={row.variant_suffix} gender={row.gender} className="font-mono text-base font-semibold" masterClassName={spStub ? 'text-violet-900' : 'text-slate-900'} />
                                {row.fulfillment_mode === 'consignment' && <ConsignmentBadge compact />}
                                {options ? <span className="text-xs font-medium text-slate-700">{options}</span> : null}
                            </div>
                            <p className="flex gap-1.5 text-xs text-slate-500">
                                <span className="truncate" title={product?.category ?? spStub?.category}>{product?.category ?? spStub?.category}</span>
                                {discountFactor < 1 ? (
                                    <span className="shrink-0 tabular-nums">
                                        <span className="line-through">{formatCurrency(row.price)}</span>{' '}
                                        <span className="font-medium text-emerald-700">{formatCurrency(row.price * discountFactor)} μετά έκπτωση</span>
                                    </span>
                                ) : (
                                    <span className="shrink-0 tabular-nums">{formatCurrency(row.price)}</span>
                                )}
                            </p>
                        </div>
                        <dl className="flex shrink-0 gap-3">
                            {figures.map(({ label, value, tone }) => (
                                <div key={label} className="flex flex-col-reverse text-right">
                                    <dt className="text-[11px] leading-4 text-slate-500">{label}</dt>
                                    <dd className={`text-base font-semibold leading-6 tabular-nums ${value > 0 ? tone : 'text-slate-400'}`}>{formatNumber(value)}</dd>
                                </div>
                            ))}
                        </dl>
                    </div>

                    {isFullySent ? (
                        // «Στην παραγωγή» is already said by the batch itself.
                        row.fulfillmentKind === 'in_production' && hasBatches ? null : (
                            <div className="py-1">
                                <ItemFulfillmentBadge
                                    kind={row.fulfillmentKind}
                                    shippedQty={row.shippedQty}
                                    quantity={row.quantity}
                                    shipmentAllocations={row.shipmentAllocations}
                                    inProductionQty={inProductionQty}
                                />
                            </div>
                        )
                    ) : (
                        <div className="flex flex-wrap items-center gap-x-2">
                            {/* Tick = send the whole remaining quantity */}
                            <button
                                type="button"
                                role="checkbox"
                                aria-checked={isWholeSelected ? true : isSelected ? 'mixed' : false}
                                title={isWholeSelected ? 'Αποεπιλογή είδους' : 'Επιλογή όλου του υπολοίπου'}
                                onClick={() => onUpdateToSend(originalIndex, isWholeSelected ? 0 : row.remainingQty)}
                                className="flex min-h-9 items-center gap-2 rounded-lg px-1.5 text-left text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-200/50"
                            >
                                <SelectionBox checked={isWholeSelected} partial={isSelected && !isWholeSelected} />
                                Όλο το υπόλοιπο προς παραγωγή
                            </button>
                            <div className="ml-auto flex items-center gap-1">
                                {isSelected ? <IconButton icon={X} label="Καθαρισμός επιλογής είδους" size="sm" onClick={() => onUpdateToSend(originalIndex, 0)} /> : null}
                            <div className="flex items-center rounded-xl border border-slate-200 bg-white focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15">
                                <IconButton icon={Minus} label="Μείωση ποσότητας" size="sm" onClick={() => onUpdateToSend(originalIndex, currentSend - 1)} />
                                <input
                                    type="number"
                                    min="0"
                                    max={row.remainingQty}
                                    value={currentSend}
                                    aria-label={`Τεμάχια προς παραγωγή ${row.sku}${row.variant_suffix || ''}`}
                                    onFocus={(e) => e.target.select()}
                                    onChange={(e) => onUpdateToSend(originalIndex, parseInt(e.target.value) || 0)}
                                    className="w-11 bg-transparent text-center text-base font-semibold tabular-nums text-slate-900 outline-hidden [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                                />
                                <IconButton icon={Plus} label="Αύξηση ποσότητας" size="sm" onClick={() => onUpdateToSend(originalIndex, currentSend + 1)} />
                            </div>
                                <span className="text-xs tabular-nums text-slate-500">από {formatNumber(row.remainingQty)}</span>
                            </div>
                        </div>
                    )}

                    {singleBatch ? renderBatchRow(singleBatch, true) : null}

                    {row.notes ? (
                        <div className="py-1">
                            <SpecialCreationNote sku={row.sku} note={row.notes} compact />
                            {!isSpecialCreationSku(row.sku) && (
                                <p className="flex items-start gap-1.5 text-xs text-amber-800">
                                    <StickyNote size={13} className="mt-0.5 shrink-0" aria-hidden />
                                    <span className="wrap-anywhere">{row.notes}</span>
                                </p>
                            )}
                        </div>
                    ) : null}
                </div>
            </div>

            {/* What is already in the workshop */}
            {hasBatches && !singleBatch && (
                <div className="border-t border-slate-200">
                    <button
                        type="button"
                        aria-expanded={batchSectionOpen}
                        onClick={() => setBatchSectionOpen(!batchSectionOpen)}
                        className="flex min-h-9 w-full items-center justify-between px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900"
                    >
                        <span className="min-w-0 truncate">Ενεργές παρτίδες <span className="font-medium tabular-nums text-slate-500">{formatNumber(row.batchDetails.length)}{batchSectionOpen ? '' : ` · ${stageSummary}`}</span></span>
                        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform duration-200 ${batchSectionOpen ? 'rotate-180' : ''}`} aria-hidden />
                    </button>

                    <div className={`grid transition-all duration-300 ease-in-out ${batchSectionOpen ? 'grid-rows-[1fr]' : 'invisible grid-rows-[0fr]'}`}>
                        <div className="overflow-hidden rounded-b-2xl">
                            <div>
                                {sortedStages.map(stageId => {
                                    const stageBatches = batchesByStage[stageId];
                                    const stageLabel = STAGES.find(s => s.id === stageId)?.label || stageId;

                                    return (
                                        <div key={stageId}>
                                            {stageBatches.length > 1 && (
                                                <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-3 py-1">
                                                    <span className="text-xs font-medium text-slate-600">{stageLabel}</span>
                                                    <Button variant="quiet" size="sm" icon={Merge} onClick={() => onMergeBatches(stageId as ProductionStage, stageBatches)}>
                                                        Συγχώνευση ({formatNumber(stageBatches.length)})
                                                    </Button>
                                                </div>
                                            )}

                                            {stageBatches.map(batch => renderBatchRow(batch))}
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
});
