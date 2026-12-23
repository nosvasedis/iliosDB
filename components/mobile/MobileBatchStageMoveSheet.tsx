import { CustomerNameLabel } from '../orders/OrderCustomerName';
import React from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight } from 'lucide-react';
import { ProductionBatch, ProductionStage } from '../../types';
import { PRODUCTION_STAGES, ProductionStageColorKey } from '../../utils/productionStages';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { StatusPill } from '../ui/kit';
import MobileSheet from './MobileSheet';

/** Same dots as the desktop board. */
export const STAGE_DOTS: Record<ProductionStageColorKey, string> = {
    indigo: 'bg-indigo-500',
    slate: 'bg-slate-500',
    orange: 'bg-orange-500',
    purple: 'bg-purple-500',
    blue: 'bg-blue-500',
    pink: 'bg-pink-500',
    yellow: 'bg-yellow-500',
    emerald: 'bg-emerald-500',
};

export type StageMoveBatch = ProductionBatch & {
    customer_name?: string;
    requires_setting?: boolean;
    requires_assembly?: boolean;
    product_details?: { gender?: string };
};

type Props = {
    isOpen: boolean;
    onClose: () => void;
    batch: StageMoveBatch;
    onMove: (targetStage: ProductionStage, options?: { pendingDispatch?: boolean }) => void;
};

export default function MobileBatchStageMoveSheet({ isOpen, onClose, batch, onMove }: Props) {
    const isStageDisabled = (stageId: ProductionStage): boolean => {
        if (stageId === ProductionStage.Setting && batch.requires_setting === false) return true;
        if (stageId === ProductionStage.Assembly && batch.requires_assembly === false) return true;
        return false;
    };

    const tryMove = (targetStage: ProductionStage, options?: { pendingDispatch?: boolean }) => {
        if (isStageDisabled(targetStage)) return;

        if (targetStage === ProductionStage.Polishing && batch.current_stage === ProductionStage.Polishing) {
            const wantPending = options?.pendingDispatch === true;
            if (wantPending && batch.pending_dispatch) return;
            if (!wantPending && !batch.pending_dispatch) return;
        } else if (targetStage === batch.current_stage && targetStage !== ProductionStage.Polishing) {
            return;
        }

        onClose();
        onMove(targetStage, options);
    };

    if (!isOpen) return null;

    const isSpecialCreation = isSpecialCreationSku(batch.sku);

    // The technician stage is two steps: waiting to be sent, and at the technician.
    const targets = PRODUCTION_STAGES.flatMap((stage) => stage.id === ProductionStage.Polishing
        ? [
            { key: 'polishing-pending', stage, label: `${stage.label}: αναμονή αποστολής`, hint: 'Πριν την παράδοση στον τεχνίτη', dot: 'bg-teal-500', pendingDispatch: true as boolean | undefined },
            { key: 'polishing-dispatched', stage, label: `${stage.label}: στον τεχνίτη`, hint: 'Έχει παραδοθεί για εργασία', dot: STAGE_DOTS[stage.colorKey], pendingDispatch: false },
        ]
        : [{ key: stage.id as string, stage, label: stage.label, hint: '', dot: STAGE_DOTS[stage.colorKey], pendingDispatch: undefined }]);

    const sheet = (
        // Taps bubble through the portal to the row that opened the sheet.
        <div onClick={(e) => e.stopPropagation()}>
            <MobileSheet
                layer="z-300"
                title="Μετακίνηση παρτίδας"
                description={
                    <>
                        <SkuColorizedText
                            sku={batch.sku}
                            suffix={batch.variant_suffix || ''}
                            gender={batch.product_details?.gender}
                            mono
                            masterClassName={isSpecialCreation ? 'text-violet-900' : 'text-slate-900'}
                        />
                        {batch.customer_name ? <> · <CustomerNameLabel name={batch.customer_name} retail={batch.customer_is_retail} /></> : null}
                    </>
                }
                onClose={onClose}
                bodyClassName=""
            >
                <SpecialCreationNote sku={batch.sku} note={batch.notes} className="mx-5 mt-3" />
                <div className="divide-y divide-slate-100">
                    {targets.map(({ key, stage, label, hint, dot, pendingDispatch }) => {
                        const isDisabled = isStageDisabled(stage.id);
                        const isCurrent = stage.id === batch.current_stage && (pendingDispatch === undefined || pendingDispatch === !!batch.pending_dispatch);
                        return (
                            <button
                                key={key}
                                type="button"
                                disabled={isDisabled}
                                aria-current={isCurrent ? 'step' : undefined}
                                onClick={() => (pendingDispatch === undefined ? tryMove(stage.id) : tryMove(stage.id, { pendingDispatch }))}
                                className={`flex min-h-14 w-full items-center gap-3 px-5 py-2.5 text-left disabled:text-slate-400 ${isCurrent ? 'bg-laurel-50' : 'text-slate-900 active:bg-slate-50'}`}
                            >
                                <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${isDisabled ? 'bg-slate-200' : dot}`} aria-hidden />
                                <span className="min-w-0 flex-1">
                                    <span className="block text-base font-semibold leading-tight">{label}</span>
                                    {isDisabled || hint ? <span className="mt-0.5 block text-xs text-slate-500">{isDisabled ? 'Δεν εφαρμόζεται' : hint}</span> : null}
                                </span>
                                {isCurrent
                                    ? <StatusPill>Τρέχον στάδιο</StatusPill>
                                    : !isDisabled && <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />}
                            </button>
                        );
                    })}
                </div>
            </MobileSheet>
        </div>
    );

    return typeof document !== 'undefined' ? createPortal(sheet, document.body) : null;
}
