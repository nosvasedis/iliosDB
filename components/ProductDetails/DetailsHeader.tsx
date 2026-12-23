import Spinner from '../ui/Spinner';
import { formatNumber } from '../../utils/numberFormat';
import React from 'react';
import {
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    Copy,
    Edit,
    Factory,
    Globe,
    Puzzle,
    Trash2,
    X,
} from 'lucide-react';
import { Gender, ProductVariant, ProductionType } from '../../types';
import { FINISH_CODES } from '../../constants';
import { SKIP_CASTING_LABEL, canConvertToImported } from '../../features/products/productCardPresentation';
import { getVariantComponents } from '../../utils/pricingEngine';
import SkuColorizedText from '../SkuColorizedText';
import { StatusPill } from '../ui/kit';
import { DetailsButton, DetailsIconButton } from './detailsUi';

export const FINISH_DOTS: Record<string, string> = {
    '': 'bg-slate-400',
    P: 'bg-stone-600',
    X: 'bg-amber-500',
    D: 'bg-orange-500',
    H: 'bg-cyan-500',
};

const GENDER_LABELS: Record<Gender, string> = {
    [Gender.Women]: 'Γυναικείο',
    [Gender.Men]: 'Ανδρικό',
    [Gender.Unisex]: 'Unisex',
};

export default function DetailsHeader({
    displayedSku,
    displayedLabel,
    gender,
    category,
    productionType,
    isComponent,
    skipCasting,
    viewMode,
    isEditingSku,
    tempSku,
    isRenaming,
    showPager,
    variantPickerRef,
    isVariantPickerOpen,
    sortedVariants,
    masterSku,
    normalizedViewIndex,
    maxViews,
    onTempSkuChange,
    onRenameSku,
    onCancelRename,
    onStartRename,
    onToggleVariantPicker,
    onSelectVariant,
    onPrevView,
    onNextView,
    onConvert,
    onDuplicate,
    onDelete,
    onClose,
    isDeleting,
}: {
    displayedSku: string;
    displayedLabel: string;
    gender: Gender;
    category: string;
    productionType: ProductionType;
    isComponent: boolean;
    skipCasting: boolean;
    viewMode: 'registry' | 'warehouse';
    isEditingSku: boolean;
    tempSku: string;
    isRenaming: boolean;
    showPager: boolean;
    variantPickerRef: React.RefObject<HTMLDivElement>;
    isVariantPickerOpen: boolean;
    sortedVariants: ProductVariant[];
    masterSku: string;
    normalizedViewIndex: number;
    maxViews: number;
    onTempSkuChange: (value: string) => void;
    onRenameSku: () => void;
    onCancelRename: () => void;
    onStartRename: () => void;
    onToggleVariantPicker: () => void;
    onSelectVariant: (index: number) => void;
    onPrevView: () => void;
    onNextView: () => void;
    onConvert: () => void;
    onDuplicate?: () => void;
    onDelete: () => void;
    onClose: () => void;
    isDeleting: boolean;
}) {
    const isImported = productionType === ProductionType.Imported;
    const showConvertToImported = canConvertToImported({ production_type: productionType, is_component: isComponent });
    const canStep = maxViews > 1;
    const currentVariant = sortedVariants[normalizedViewIndex];
    const finishCode = currentVariant ? getVariantComponents(currentVariant.suffix, gender).finish.code : '';
    const finishDot = FINISH_DOTS[finishCode] || FINISH_DOTS[''];
    const finishName = FINISH_CODES[finishCode] || FINISH_CODES[''];
    const hasRecordActions = showConvertToImported || isImported || !!onDuplicate || viewMode === 'registry';

    const variantPicker = showPager ? (
        <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-0.5">
            {canStep && (
                <button
                    type="button"
                    onClick={onPrevView}
                    className="grid h-9 w-8 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    title="Προηγούμενη παραλλαγή"
                    aria-label="Προηγούμενη παραλλαγή"
                >
                    <ChevronLeft size={16} />
                </button>
            )}

            <div ref={variantPickerRef} className="relative z-120">
                <button
                    type="button"
                    onClick={onToggleVariantPicker}
                    title={finishName}
                    aria-expanded={isVariantPickerOpen}
                    className="flex h-9 max-w-68 items-center gap-2 rounded-lg px-2.5 text-left transition-colors hover:bg-slate-100"
                >
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${finishDot}`} />
                    <span className="min-w-0 truncate text-sm font-semibold text-slate-900"><span className="sr-only">Παραλλαγή: </span>{displayedLabel}</span>
                    {canStep && (
                        <span className="shrink-0 text-xs tabular-nums text-slate-500">
                            {formatNumber(normalizedViewIndex + 1)}/{formatNumber(maxViews)}
                        </span>
                    )}
                    <ChevronDown size={14} className={`shrink-0 text-slate-400 transition-transform ${isVariantPickerOpen ? 'rotate-180' : ''}`} />
                </button>

                {isVariantPickerOpen && (
                    <div className="absolute right-0 top-full z-140 mt-2 w-72 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
                        <div className="border-b border-slate-100 px-4 py-2.5 text-xs font-semibold text-slate-500">
                            {formatNumber(sortedVariants.length)} παραλλαγές
                        </div>
                        <div className="max-h-80 overflow-y-auto p-2">
                            {sortedVariants.map((variant, index) => {
                                const variantSku = `${masterSku}${variant.suffix}`;
                                const isActive = index === normalizedViewIndex;
                                const variantFinish = getVariantComponents(variant.suffix, gender).finish.code;
                                const variantDot = FINISH_DOTS[variantFinish] || FINISH_DOTS[''];
                                return (
                                    <button
                                        key={variant.suffix || `variant-${index}`}
                                        type="button"
                                        onClick={() => onSelectVariant(index)}
                                        className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${isActive ? 'bg-laurel-50' : 'hover:bg-slate-50'}`}
                                    >
                                        <div className="flex min-w-0 items-start gap-2">
                                            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${variantDot}`} />
                                            <div className="min-w-0">
                                                <SkuColorizedText
                                                    sku={variantSku}
                                                    gender={gender}
                                                    className="block truncate text-[13px]"
                                                    masterClassName="text-slate-900"
                                                />
                                                <div className={`truncate text-xs text-slate-500`}>
                                                    {variant.description || variant.suffix || 'Βασικό'}
                                                </div>
                                            </div>
                                        </div>
                                        {isActive ? <Check size={14} className="shrink-0 text-laurel-600" /> : null}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                )}
            </div>

            {canStep && (
                <button
                    type="button"
                    onClick={onNextView}
                    className="grid h-9 w-8 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
                    title="Επόμενη παραλλαγή"
                    aria-label="Επόμενη παραλλαγή"
                >
                    <ChevronRight size={16} />
                </button>
            )}
        </div>
    ) : null;

    return (
        <header className="z-10 shrink-0 border-b border-slate-200 bg-white px-5 py-3.5 md:px-6">
            <div className="flex flex-wrap items-center gap-4">
                <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                        {isEditingSku ? (
                            <div className="flex items-center gap-2">
                                <input
                                    value={tempSku}
                                    onChange={(e) => onTempSkuChange(e.target.value.toUpperCase())}
                                    aria-label="Νέος κωδικός SKU"
                                    className="h-10 w-48 rounded-xl border border-laurel-500 px-3 text-xl font-semibold text-slate-900 outline-hidden ring-3 ring-laurel-500/15"
                                    autoFocus
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') onRenameSku();
                                        if (e.key === 'Escape') onCancelRename();
                                    }}
                                />
                                <DetailsButton variant="success" icon={isRenaming ? Spinner : Check} onClick={onRenameSku} disabled={isRenaming} className={isRenaming ? '[&>svg]:animate-spin' : ''}>
                                    Μετονομασία
                                </DetailsButton>
                                <DetailsButton variant="ghost" onClick={onCancelRename}>Ακύρωση</DetailsButton>
                            </div>
                        ) : (
                            <h2 className="group flex items-center gap-1.5 text-2xl font-semibold leading-tight tracking-tight">
                                <SkuColorizedText sku={displayedSku} gender={gender} masterClassName="text-slate-900" />
                                {viewMode === 'registry' && (
                                    <button
                                        type="button"
                                        onClick={onStartRename}
                                        aria-label="Μετονομασία SKU"
                                        className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900"
                                        title="Μετονομασία SKU"
                                    >
                                        <Edit size={15} />
                                    </button>
                                )}
                            </h2>
                        )}

                        <StatusPill tone={isImported ? 'external' : 'neutral'} icon={isImported ? Globe : Factory}>
                            {isImported ? 'Εισαγόμενο' : 'Ιδιοπαραγωγή'}
                        </StatusPill>
                        {isComponent && <StatusPill icon={Puzzle}>Εξάρτημα</StatusPill>}
                        {skipCasting && <StatusPill>{SKIP_CASTING_LABEL}</StatusPill>}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-slate-500">
                        <span>{category || 'Χωρίς κατηγορία'}</span>
                        <span aria-hidden>·</span>
                        <span>{GENDER_LABELS[gender] || gender}</span>
                        {showPager && (
                            <>
                                <span aria-hidden>·</span>
                                <span>{formatNumber(sortedVariants.length)} παραλλαγές</span>
                            </>
                        )}
                    </div>
                </div>

                {variantPicker && <div className="flex shrink-0 justify-center">{variantPicker}</div>}

                <div className="flex shrink-0 items-center gap-1.5">
                    {hasRecordActions && (
                        <div className="flex items-center gap-0.5">
                            {showConvertToImported && (
                                <DetailsButton variant="ghost" icon={Globe} onClick={onConvert} title="Μετατροπή σε εισαγωγή" aria-label="Μετατροπή σε εισαγωγή">
                                    <span className="hidden xl:inline">Σε εισαγωγή</span>
                                </DetailsButton>
                            )}
                            {isImported && (
                                <DetailsButton variant="ghost" icon={Factory} onClick={onConvert} title="Μετατροπή σε ιδιοπαραγωγή" aria-label="Μετατροπή σε ιδιοπαραγωγή">
                                    <span className="hidden xl:inline">Σε ιδιοπαραγωγή</span>
                                </DetailsButton>
                            )}
                            {onDuplicate && (
                                <DetailsButton variant="ghost" icon={Copy} onClick={onDuplicate} title="Κλωνοποίηση" aria-label="Κλωνοποίηση">
                                    <span className="hidden xl:inline">Κλωνοποίηση</span>
                                </DetailsButton>
                            )}
                            {viewMode === 'registry' && (
                                <>
                                    {(showConvertToImported || isImported || onDuplicate) && <span className="mx-0.5 h-5 w-px bg-slate-200" aria-hidden="true" />}
                                    <DetailsButton variant="danger" icon={isDeleting ? Spinner : Trash2} onClick={onDelete} disabled={isDeleting} title="Διαγραφή" aria-label="Διαγραφή" className={isDeleting ? '[&>svg]:animate-spin' : ''}>
                                        <span className="hidden xl:inline">Διαγραφή</span>
                                    </DetailsButton>
                                </>
                            )}
                        </div>
                    )}
                    <DetailsIconButton icon={X} label="Κλείσιμο" size="md" variant="ghost" onClick={onClose} />
                </div>
            </div>
        </header>
    );
}
