import { wholesaleLock } from '../../utils/wholesaleLocks';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import React from 'react';
import { ArrowUpRight, Calculator, Coins, Lock } from 'lucide-react';
import { Product, ProductVariant } from '../../types';
import { FINISH_CODES } from '../../constants';
import { formatCurrency, formatDecimal } from '../../utils/pricingEngine';
import { TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from '../ui/kit';
import { FINISH_DOTS } from './DetailsHeader';
import { DetailsButton, DetailsSection, detailsMonoInputClass, getMarginTone } from './detailsUi';
import type { SkuPricing } from './useSkuPricing';
import { WholesaleLockNote, WholesaleLockSwitch } from './WholesaleLocks';

const HEAD_CELL = 'px-3 py-2 font-semibold';

/** Prices as a calculation, one line per finish: κόστος + κέρδος = χονδρική, then λιανική and περιθώριο. */
export function PriceTable({ firstColumn, showSuggestion = false, retailMultiplier, profitLabel = 'Κέρδος', children }: {
    firstColumn: string;
    showSuggestion?: boolean;
    retailMultiplier: number;
    profitLabel?: string;
    children: React.ReactNode;
}) {
    return (
        <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full min-w-xl text-sm">
                <thead className={TABLE_HEAD}>
                    <tr>
                        <th className={HEAD_CELL}>{firstColumn}</th>
                        <th className={`${HEAD_CELL} text-right`}>Κόστος</th>
                        <th className={`${HEAD_CELL} text-right`}>+ {profitLabel}</th>
                        <th className={`${HEAD_CELL} text-right`}>= Χονδρική</th>
                        <th className={`${HEAD_CELL} text-right`}>Λιανική ×{formatDecimal(retailMultiplier, 2)}</th>
                        <th className={`${HEAD_CELL} text-right`}>Περιθώριο</th>
                        {showSuggestion && <th className={`${HEAD_CELL} text-right`}>Πρόταση</th>}
                    </tr>
                </thead>
                <tbody>{children}</tbody>
            </table>
        </div>
    );
}

export function PriceRow({
    label,
    dotClass,
    price,
    cost,
    variantCount,
    suggested = 0,
    retailMultiplier,
    showSuggestion = false,
    lockedCount = 0,
    locked = false,
    onChange,
}: {
    label: string;
    dotClass?: string;
    price: number;
    cost: number;
    variantCount?: number;
    suggested?: number;
    retailMultiplier: number;
    showSuggestion?: boolean;
    /** Every price of the line is locked: shown, not edited. */
    locked?: boolean;
    /** Locked variants inside a line that can still be edited. */
    lockedCount?: number;
    /** `manual` is false when the user accepts the formula suggestion. */
    onChange: (value: number, manual: boolean) => void;
}) {
    const margin = price > 0 ? ((price - cost) / price) * 100 : 0;
    const tone = getMarginTone(margin);
    const matchesSuggestion = Math.abs(suggested - price) < 0.005;

    return (
        <tr className={TABLE_ROW}>
            <td className="px-3 py-2">
                <span className="flex items-center gap-2 font-medium text-slate-900">
                    {dotClass && <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotClass}`} aria-hidden />}
                    {label}
                    {typeof variantCount === 'number' && (
                        <span className="whitespace-nowrap text-xs font-normal text-slate-500">{formatNumber(variantCount)} κωδ.{!locked && lockedCount > 0 && ` · ${formatCount(lockedCount, 'κλειδωμένη', 'κλειδωμένες')}`}</span>
                    )}
                </span>
            </td>
            <td className={`px-3 py-2 text-slate-700 ${TABLE_NUMBER}`}>{formatCurrency(cost)}</td>
            <td className={`px-3 py-2 ${TABLE_NUMBER} ${price > 0 && price < cost ? 'font-semibold text-red-700' : 'text-slate-700'}`}>{price > 0 ? formatCurrency(price - cost) : '—'}</td>
            <td className="px-3 py-2">
                <div className="relative ml-auto w-28">
                    {locked && <Lock size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />}
                    <input
                        type="number" step="0.01"
                        disabled={locked}
                        title={locked ? 'Κλειδωμένη χονδρική' : undefined}
                        aria-label={`Χονδρική ${label}`}
                        className={`${detailsMonoInputClass} pr-7 text-right`}
                        value={price}
                        onChange={e => onChange(parseFloat(e.target.value) || 0, true)}
                    />
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-xs text-slate-500">€</span>
                </div>
            </td>
            <td className={`px-3 py-2 text-slate-700 ${TABLE_NUMBER}`}>{price > 0 ? formatCurrency(price * retailMultiplier) : '—'}</td>
            <td className={`px-3 py-2 font-semibold ${TABLE_NUMBER} ${price > 0 ? tone.text : 'text-slate-400'}`}>{price > 0 ? `${formatDecimal(margin, 1)}%` : '—'}</td>
            {showSuggestion && (
                <td className="px-3 py-2 text-right">
                    <DetailsButton icon={ArrowUpRight} onClick={() => onChange(suggested, false)} disabled={locked || matchesSuggestion} title="Εφαρμογή προτεινόμενης τιμής">
                        {matchesSuggestion ? 'Ίδια με πρόταση' : `Εφαρμογή ${formatDecimal(suggested, 2)}€`}
                    </DetailsButton>
                </td>
            )}
        </tr>
    );
}

/** Wholesale prices per finish group with optional bulk-repricing tools (in-house SKUs). */
export default function FinishPricingSection({
    product,
    setProduct,
    hasVariants,
    finishGroups,
    sortedFinishCodes,
    masterCost,
    pricing,
    retailMultiplier,
}: {
    product: Product;
    setProduct: React.Dispatch<React.SetStateAction<Product>>;
    hasVariants: boolean;
    finishGroups: Record<string, ProductVariant[]>;
    sortedFinishCodes: string[];
    masterCost: number;
    pricing: SkuPricing;
    retailMultiplier: number;
}) {
    const { showRepriceTool, toggleRepriceTool, targetMargin, setTargetMargin, getSuggestedPriceForFinishGroup, handleApplyAllSuggestions } = pricing;
    const allLocked = !!product.wholesale_locked;
    const showTool = showRepriceTool && !allLocked;

    const setGroupPrice = (group: ProductVariant[], value: number, manual: boolean) => {
        const suffixes = new Set(group.map(v => v.suffix));
        setProduct(prev => ({
            ...prev,
            variants: (prev.variants || []).map(v => !wholesaleLock(prev, v.suffix) && suffixes.has(v.suffix)
                ? { ...v, selling_price: value, selling_price_manual_override: manual }
                : v),
        }));
    };

    return (
        <DetailsSection
                        icon={Coins}
            title="Τιμές χονδρικής"
            subtitle={hasVariants ? 'Ανά φινίρισμα — εφαρμόζεται σε όλες τις παραλλαγές της ομάδας' : 'Βασική τιμή πώλησης'}
            actions={(
                <div className="flex flex-wrap items-center gap-2">
                    <WholesaleLockSwitch product={product} setProduct={setProduct} />
                    <DetailsButton icon={Calculator} pressed={showRepriceTool} disabled={allLocked} onClick={toggleRepriceTool} title="Εργαλείο ανατιμολόγησης">
                        Ανατιμολόγηση
                    </DetailsButton>
                </div>
            )}
        >
            <PriceTable firstColumn="Φινίρισμα" showSuggestion={showTool} retailMultiplier={retailMultiplier} profitLabel={pricing.profitLabel}>
                {!hasVariants && (
                    <PriceRow
                        label={FINISH_CODES['']}
                        dotClass={FINISH_DOTS['']}
                        price={product.selling_price}
                        cost={masterCost}
                        suggested={getSuggestedPriceForFinishGroup('', 'formula', targetMargin)}
                        retailMultiplier={retailMultiplier}
                        showSuggestion={showTool}
                        locked={allLocked}
                        onChange={(value, manual) => setProduct(prev => ({ ...prev, selling_price: value, selling_price_manual_override: manual }))}
                    />
                )}
                {hasVariants && sortedFinishCodes.map(code => {
                    const group = finishGroups[code];
                    // The line shows a price that follows the typing, so a locked variant cannot stand for the group.
                    const shown = group.find(v => !wholesaleLock(product, v.suffix)) ?? group[0];
                    const lockedCount = group.filter(v => wholesaleLock(product, v.suffix)).length;
                    return (
                        <PriceRow
                            key={code}
                            label={FINISH_CODES[code] || (code === '' ? 'Λουστρέ' : code)}
                            dotClass={FINISH_DOTS[code] || FINISH_DOTS['']}
                            price={shown?.selling_price || 0}
                            cost={shown?.active_price || 0}
                            variantCount={group.length}
                            suggested={getSuggestedPriceForFinishGroup(code, 'formula', targetMargin)}
                            retailMultiplier={retailMultiplier}
                            showSuggestion={showTool}
                            locked={lockedCount === group.length}
                            lockedCount={lockedCount}
                            onChange={(value, manual) => setGroupPrice(group, value, manual)}
                        />
                    );
                })}
            </PriceTable>
            <WholesaleLockNote product={product} />

            {showTool && (
                <div className="mt-4 rounded-xl bg-slate-50 p-4 animate-in fade-in">
                    <div className="flex flex-wrap items-end gap-4">
                        <label className="min-w-56 flex-1">
                            <span className="mb-1.5 flex items-center justify-between text-xs font-semibold text-slate-600">
                                Στόχος περιθωρίου <span className="text-sm tabular-nums text-slate-900">{formatNumber(targetMargin)}%</span>
                            </span>
                            <input
                                type="range" min="10" max="90" step="5"
                                value={targetMargin}
                                onChange={e => setTargetMargin(parseInt(e.target.value))}
                                className="block h-10 w-full cursor-pointer accent-laurel-500"
                            />
                        </label>
                        <div className="flex flex-wrap gap-2">
                            <DetailsButton size="md" onClick={() => handleApplyAllSuggestions('margin')}>
                                Εφαρμογή περιθωρίου {formatNumber(targetMargin)}%
                            </DetailsButton>
                            <DetailsButton size="md" icon={Calculator} onClick={() => handleApplyAllSuggestions('formula')}>
                                {pricing.methodName}
                            </DetailsButton>
                        </div>
                    </div>
                    <p className="mt-2 text-xs text-slate-500">Υπολογίζει ξεχωριστά για κάθε παραλλαγή βάσει υλικών & βάρους. Οι αλλαγές ισχύουν μετά την αποθήκευση.</p>
                </div>
            )}
        </DetailsSection>
    );
}
