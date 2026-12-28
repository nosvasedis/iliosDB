import { formatNumber } from '../../utils/numberFormat';
import React, { useCallback } from 'react';
import { AlertTriangle, Trash2, Layers } from 'lucide-react';
import { Gender } from '../../types';
import { useNewProductState } from '../../hooks/useNewProductState';
import { isStoneOfOtherGender } from '../../features/products/variantSmartAdd';
import { estimateVariantCost, formatCurrency, getVariantComponents } from '../../utils/pricingEngine';
import SmartVariantBuilder from '../variants/SmartVariantBuilder';
import { Button, IconButton } from '../ui/kit';
import EmptyState from '../ui/EmptyState';
import { Panel, StepHeader, VariantSuffixBadge } from './wizardUi';

/** The suffix holds a stone that only the other gender's list knows (AX on a women's piece). */
const belongsToOtherGender = (suffix: string, gender: Gender) => isStoneOfOtherGender(getVariantComponents(suffix, gender).stone.code, gender);

interface Props {
    formState: ReturnType<typeof useNewProductState>;
    settings?: any;
    materials: any[];
    products: any[];
}

export const StepVariants: React.FC<Props> = ({ formState, settings, materials, products }) => {
    const { state, actions } = formState;
    const gender = (state.gender || Gender.Unisex) as Gender;
    const masterSku = (state.detectedMasterSku || state.sku || '').toUpperCase();

    // eslint-disable-next-line react-hooks/exhaustive-deps
    const plan = useCallback(actions.planVariantBatch, [state.variants, state.detectedMasterSku, state.sku]);
    const estimateCost = useCallback(
        (suffix: string) => estimateVariantCost(state.currentTempProduct, suffix, settings, materials, products).total,
        [state.currentTempProduct, settings, materials, products],
    );

    return (
        <div className="animate-in fade-in duration-200">
            <StepHeader
                title="Παραλλαγές"
                subtitle="Διαλέξτε φινιρίσματα και πέτρες. Προσθέτουμε μόνο όσα λείπουν."
            />

            <div className="grid grid-cols-1 gap-10 min-[1500px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
                {/* Builder */}
                <Panel title="Νέες παραλλαγές" subtitle="Μπορείτε να διαλέξετε πολλά μαζί">
                    <SmartVariantBuilder
                        masterSku={masterSku}
                        gender={gender}
                        initialFinishes={state.selectedFinishes.length > 0 ? state.selectedFinishes : ['']}
                        plan={plan}
                        onCreate={actions.addVariantsBatch}
                        onManualAdd={actions.addManualVariant}
                        estimateCost={estimateCost}
                        recipeStones={state.recipeStones}
                        onGenderChange={actions.changeGender}
                        showGenderChoice
                    />
                </Panel>
                {/* Variant list */}
                <Panel
                    title={`Όσες έχετε προσθέσει${state.variants.length > 0 ? ` · ${formatNumber(state.variants.length)}` : ''}`}
                    subtitle="Η τιμή χονδρικής μπαίνει στο τελευταίο βήμα"
                    bodyClassName="-mt-4 divide-y divide-slate-100"
                    actions={state.variants.length > 0 ? (
                        <Button size="sm" variant="danger-quiet" icon={Trash2} onClick={actions.clearVariants}>Διαγραφή όλων</Button>
                    ) : undefined}
                >
                    {state.costedVariants.map((variant, index) => {
                        const breakdown = estimateVariantCost(state.currentTempProduct, variant.suffix, settings, materials, products);
                        const liveCost = variant.active_price ?? breakdown.total;
                        const diff = liveCost - state.masterEstimatedCost;
                        const details = breakdown.breakdown.details;
                        const platingCost = details.plating_cost || 0;
                        const stoneDiff = details.stone_diff || 0;
                        const wrongGender = belongsToOtherGender(variant.suffix, gender);

                        return (
                            <div key={`${variant.suffix}-${index}`} className="flex items-center gap-3 py-2.5">
                                <VariantSuffixBadge suffix={variant.suffix} gender={gender} size="md" />
                                <div className="min-w-0 flex-1">
                                    <input
                                        type="text"
                                        aria-label={`Περιγραφή ${variant.suffix || 'βασικής'}`}
                                        value={variant.description}
                                        onChange={(e) => actions.updateVariant(index, 'description', e.target.value)}
                                        className="w-full truncate rounded-md bg-transparent px-1 py-0.5 text-sm font-semibold text-slate-800 outline-hidden transition-colors hover:bg-slate-50 focus:bg-white focus:ring-2 focus:ring-laurel-500/40"
                                    />
                                    <div className="mt-0.5 flex flex-wrap items-center gap-x-3 px-1 text-xs tabular-nums text-slate-500">
                                        <span className="font-semibold text-slate-900">{formatCurrency(liveCost)}</span>
                                        {platingCost > 0 && <span>+{formatCurrency(platingCost)} επιμ.</span>}
                                        {Math.abs(stoneDiff) > 0.01 && <span>{stoneDiff > 0 ? '+' : ''}{formatCurrency(stoneDiff)} υλικά</span>}
                                        {platingCost === 0 && Math.abs(stoneDiff) <= 0.01 && Math.abs(diff) > 0.01 && (
                                            <span>{diff > 0 ? '+' : ''}{formatCurrency(diff)}</span>
                                        )}
                                    </div>
                                    {wrongGender && (
                                        <p className="mt-0.5 flex items-center gap-1 px-1 text-xs font-medium text-amber-800">
                                            <AlertTriangle size={12} className="shrink-0" aria-hidden /> Η πέτρα δεν υπάρχει στα {gender === Gender.Women ? 'γυναικεία' : 'ανδρικά'}
                                        </p>
                                    )}
                                </div>
                                <IconButton icon={Trash2} size="sm" danger label={`Διαγραφή ${variant.suffix || 'βασικής'}`} onClick={() => actions.removeVariant(index)} />
                            </div>
                        );
                    })}
                    {state.variants.length === 0 && (
                        <EmptyState
                            icon={Layers}
                            title="Καμία παραλλαγή ακόμη"
                            hint="Μπορείτε να συνεχίσετε και έτσι. Θα αποθηκευτεί μόνο ο βασικός κωδικός."
                            variant="plain"
                            size="compact"
                        />
                    )}
                </Panel>
            </div>
        </div>
    );
};
