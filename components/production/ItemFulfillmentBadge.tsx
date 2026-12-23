import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { Truck, PackageCheck, Factory } from 'lucide-react';
import { ItemFulfillmentKind, ItemShipmentAllocation } from '../../utils/shipmentUtils';
import { StatusPill } from '../ui/kit';

interface Props {
    kind: ItemFulfillmentKind;
    shippedQty: number;
    quantity: number;
    shipmentAllocations: ItemShipmentAllocation[];
    inProductionQty: number;
}

function formatShipmentNumbers(allocations: ItemShipmentAllocation[]): string {
    if (allocations.length === 0) return '';
    return allocations.map((allocation) => `#${allocation.shipmentNumber}`).join(', ');
}

/** Where an item with nothing left to send stands: shipped, partly shipped or in the workshop. */
export function ItemFulfillmentBadge({ kind, shippedQty, quantity, shipmentAllocations, inProductionQty }: Props) {
    if (kind === 'remaining') return null;

    const shipmentLabel = formatShipmentNumbers(shipmentAllocations);
    const box = 'flex flex-wrap items-center gap-x-2 gap-y-1 text-xs tabular-nums text-slate-500';

    if (kind === 'fully_delivered') {
        return (
            <div className={box}>
                <StatusPill tone="success" icon={Truck}>{shipmentLabel ? `Παράδοση ${shipmentLabel}` : 'Παραδόθηκε'}</StatusPill>
                <span>{formatNumber(shippedQty)}/{formatNumber(quantity)} τεμ.</span>
            </div>
        );
    }

    if (kind === 'partially_delivered') {
        return (
            <div className={box}>
                <StatusPill tone="warning" icon={PackageCheck}>{shipmentLabel ? `Μερική παράδοση ${shipmentLabel}` : 'Μερική παράδοση'}</StatusPill>
                <span>Παραδόθηκαν {formatNumber(shippedQty)}/{formatNumber(quantity)} τεμ.</span>
                {inProductionQty > 0 ? <span>Υπόλοιπο σε παραγωγή: {formatNumber(inProductionQty)}</span> : null}
            </div>
        );
    }

    return (
        <div className={box}>
            <StatusPill tone="info" icon={Factory}>Στην παραγωγή</StatusPill>
            <span>{formatNumber(inProductionQty)}/{formatNumber(quantity)} τεμ.</span>
        </div>
    );
}
