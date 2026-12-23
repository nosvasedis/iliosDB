import React from 'react';
import { Puzzle } from 'lucide-react';
import { formatRegistryWeight, type ProductCardWeightPresentation } from '../../features/products/productCardPresentation';
import type { InvoiceTotalWeightResult } from '../../utils/invoiceTotalWeight';
import { CalcFigure, CalcSign } from './detailsUi';

/** Short one-line weight summary, same reading as the registry card (κύριο + δευτ. + STX = μέταλλο). */
export function describeWeightBreakdown(view: ProductCardWeightPresentation, secondaryLabel = 'δευτ.'): string {
    if (view.skipCasting) {
        return view.stxWeight > 0 ? `Χωρίς χύτευση · STX ${formatRegistryWeight(view.stxWeight)} g` : 'Χωρίς χύτευση';
    }
    if (!view.hasWeightBreakdown) return 'Ασήμι 925';
    const parts = [`${formatRegistryWeight(view.baseWeight)} κύριο`];
    if (view.secondaryWeight > 0) parts.push(`${formatRegistryWeight(view.secondaryWeight)} ${secondaryLabel}`);
    if (view.stxWeight > 0) parts.push(`${formatRegistryWeight(view.stxWeight)} STX`);
    return parts.join(' + ');
}

export function invoiceSourceLabel(invoice: InvoiceTotalWeightResult) {
    return invoice.source === 'manual' ? 'Χειροκίνητο' : invoice.source === 'automatic' ? 'Αυτόματο' : 'Ελλιπές';
}

/**
 * Weight composition for the SKU card: the metal equation (κύριο + δευτερεύον + STX from the
 * recipe) and, when it differs, the full invoice weight including all recipe materials.
 */
export default function WeightComposition({
    view,
    invoice,
    showInvoiceTotal,
    secondaryLabel,
    stxComponents,
}: {
    view: ProductCardWeightPresentation;
    invoice: InvoiceTotalWeightResult;
    showInvoiceTotal: boolean;
    secondaryLabel: string;
    /** STX recipe lines that contribute weight, for the explanation under the equation. */
    stxComponents: { sku: string; quantity: number; weight: number }[];
}) {
    const metalShare = (value: number) => (view.totalWeight > 0 ? `${(value / view.totalWeight) * 100}%` : '0%');

    return (
        <div>
            <div className="flex flex-wrap items-start gap-x-2.5 gap-y-2">
                <CalcFigure label="Κύριο" value={view.skipCasting ? 'Χωρίς χύτευση' : `${formatRegistryWeight(view.baseWeight)} g`} />
                {view.secondaryWeight > 0 && (
                    <><CalcSign>+</CalcSign><CalcFigure label={secondaryLabel} value={`${formatRegistryWeight(view.secondaryWeight)} g`} /></>
                )}
                {view.stxWeight > 0 && (
                    <><CalcSign>+</CalcSign><CalcFigure label="STX συνταγής" value={`${formatRegistryWeight(view.stxWeight)} g`} /></>
                )}
                {(view.hasWeightBreakdown || view.skipCasting) && (
                    <><CalcSign>=</CalcSign><CalcFigure label="Μέταλλο" value={`${formatRegistryWeight(view.totalWeight)} g`} strong /></>
                )}
                {showInvoiceTotal && (
                    <div className="ml-auto border-l border-slate-200 pl-4">
                        <CalcFigure
                            label={`Σύνολο με υλικά · ${invoiceSourceLabel(invoice)}`}
                            value={invoice.value === null ? '—' : `${formatRegistryWeight(invoice.value)} g`}
                            valueClass={invoice.source === 'missing' ? 'text-amber-700' : 'text-slate-900'}
                        />
                    </div>
                )}
            </div>

            {view.hasWeightBreakdown && view.totalWeight > 0 && (
                <div className="mt-2.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                    <div className="h-full bg-slate-500" style={{ width: metalShare(view.skipCasting ? 0 : view.baseWeight) }} />
                    <div className="h-full bg-slate-300" style={{ width: metalShare(view.secondaryWeight) }} />
                    <div className="h-full bg-sky-500" style={{ width: metalShare(view.stxWeight) }} />
                </div>
            )}

            {stxComponents.length > 0 && (
                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                    <Puzzle size={11} className="text-slate-400" />
                    {stxComponents.map(c => (
                        <span key={c.sku}>
                            <span className="font-mono font-semibold text-slate-700">{c.sku}</span>
                            {c.quantity !== 1 ? ` ×${c.quantity}` : ''} {formatRegistryWeight(c.weight * c.quantity)} g
                        </span>
                    ))}
                    <span>· από τη συνταγή, αλλάζει μόνο στο εξάρτημα</span>
                </p>
            )}
        </div>
    );
}
