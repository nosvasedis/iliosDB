import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { formatCurrency } from '../../utils/pricingEngine';
import { CalcFigure, CalcSign, getMarginTone } from './detailsUi';

/** The price of the record (or the variant in view), readable as one sum: κόστος + κέρδος = χονδρική × πολλαπλασιαστής = λιανική. */
export default function DetailsKpiStrip({
    isComponent,
    scopeLabel,
    cost,
    price,
    margin,
    retailMultiplier,
    profitLabel = 'Μικτό κέρδος',
    metalWeight,
    weightBreakdown,
    invoiceWeight,
    variantCount,
    moldCount,
    usageCount,
}: {
    isComponent: boolean;
    scopeLabel: string;
    cost: number;
    price: number;
    margin: number;
    retailMultiplier: number;
    profitLabel?: string;
    metalWeight: number;
    weightBreakdown: string;
    /** Full weight incl. recipe materials; `null` = incomplete, `undefined` = same as metal. */
    invoiceWeight?: number | null;
    variantCount: number;
    moldCount: number;
    usageCount: number;
}) {
    const profit = price - cost;
    const tone = getMarginTone(margin);
    const hasPrice = price > 0;

    const weight = (
        <CalcFigure
            label="Βάρος μετάλλου"
            value={`${formatDecimal(metalWeight, 2)} g`}
            hint={(
                <>
                    {weightBreakdown}
                    {invoiceWeight !== undefined && (
                        <span className={`block ${invoiceWeight === null ? 'font-semibold text-amber-700' : ''}`}>
                            Σύνολο {invoiceWeight === null ? '— ελλιπές' : `${formatDecimal(invoiceWeight, 2)} g`}
                        </span>
                    )}
                </>
            )}
        />
    );

    return (
        <div className="flex shrink-0 flex-wrap items-start gap-x-10 gap-y-3 border-b border-slate-200 bg-slate-50 px-5 py-3 md:px-6">
            {isComponent ? (
                <>
                    <CalcFigure label="Κόστος" value={formatCurrency(cost)} hint={scopeLabel} strong />
                    <CalcFigure label="Χρήση σε συνταγές" value={formatNumber(usageCount)} hint={usageCount === 1 ? 'κωδικός' : 'κωδικοί'} />
                    <CalcFigure label="Παραλλαγές" value={formatNumber(variantCount)} />
                </>
            ) : (
                <>
                    <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                        <CalcFigure label="Κόστος" value={formatCurrency(cost)} hint={<span className="block max-w-36 truncate" title={scopeLabel}>{scopeLabel}</span>} />
                        {hasPrice ? (
                            <>
                                <CalcSign>+</CalcSign>
                                <CalcFigure
                                    label={profitLabel}
                                    value={formatCurrency(profit)}
                                    valueClass={profit >= 0 ? 'text-slate-900' : 'text-red-700'}
                                    hint={`Markup ×${formatDecimal(cost > 0 ? price / cost : 0, 2)}`}
                                />
                                <CalcSign>=</CalcSign>
                                <CalcFigure label="Χονδρική" value={formatCurrency(price)} strong hint="ανά τεμάχιο" />
                                <CalcSign>×{formatDecimal(retailMultiplier, 2)} =</CalcSign>
                                <CalcFigure label="Λιανική" value={formatCurrency(price * retailMultiplier)} />
                            </>
                        ) : (
                            <CalcFigure label="Χονδρική" value="—" valueClass="text-amber-700" hint={<span className="font-semibold text-amber-700">Δεν έχει οριστεί</span>} />
                        )}
                    </div>
                    {hasPrice && (
                        <CalcFigure label="Περιθώριο" value={`${formatDecimal(margin, 1)}%`} valueClass={tone.text} strong hint="κέρδος ÷ χονδρική" />
                    )}
                </>
            )}
            {weight}
            <CalcFigure label="Λάστιχα" value={formatNumber(moldCount)} />
        </div>
    );
}
