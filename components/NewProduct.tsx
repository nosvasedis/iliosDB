import Spinner from './ui/Spinner';
import { formatNumber } from '../utils/numberFormat';
import React from 'react';
import { Product, Material, Mold, ProductionType } from '../types';
import { useUI } from './UIProvider';
import { useNewProductState } from '../hooks/useNewProductState';
import { StepBasicInfo } from './NewProduct/StepBasicInfo';
import { StepRecipe } from './NewProduct/StepRecipe';
import { StepLaborCosts } from './NewProduct/StepLaborCosts';
import { StepVariants } from './NewProduct/StepVariants';
import { StepReview } from './NewProduct/StepReview';
import { RecipeItemSelectorModal } from './ProductRegistry/RecipeItemSelectorModal';
import { ArrowLeft, ArrowRight, Check, ImageIcon } from 'lucide-react';
import { useSettings } from '../hooks/api/useSettings';
import { useSuppliers } from '../hooks/api/useSuppliers';
import { formatCurrency, formatDecimal } from '../utils/pricingEngine';
import { Button } from './ui/kit';

/** What the product costs so far, beside every step that changes it. */
function RunningSummary({ state, onJump }: { state: ReturnType<typeof useNewProductState>['state']; onJump: (step: number) => void }) {
    const parts = [
        { label: 'Ασήμι', value: state.costBreakdown?.silver || 0 },
        { label: 'Υλικά', value: state.costBreakdown?.materials || 0 },
        { label: 'Εργατικά', value: state.costBreakdown?.labor || 0 },
    ];
    return (
        <aside aria-label="Σύνοψη νέου προϊόντος" className="custom-scrollbar hidden w-60 shrink-0 overflow-y-auto border-l border-slate-200 bg-slate-50/60 p-5 xl:block">
            {state.currentStep > 1 && (
                <div className="mb-5 flex items-center gap-3">
                    <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-white text-slate-300 ring-1 ring-slate-200">
                        {state.imagePreview ? <img src={state.imagePreview} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={20} aria-hidden />}
                    </div>
                    <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-slate-900">{state.category || '—'}</div>
                        <div className="truncate text-xs text-slate-500">{state.genderLabel || '—'}</div>
                    </div>
                </div>
            )}
            <h3 className="text-sm font-semibold text-slate-900">Κόστος έως τώρα</h3>
            <dl className="mt-2 text-sm">
                {parts.map(part => (
                    <div key={part.label} className="flex justify-between gap-3 py-1.5">
                        <dt className="text-slate-500">{part.label}</dt>
                        <dd className="tabular-nums text-slate-800">{formatCurrency(part.value)}</dd>
                    </div>
                ))}
                <div className="mt-1 flex items-baseline justify-between gap-3 border-t border-slate-300 pt-2.5">
                    <dt className="font-semibold text-slate-900">Σύνολο</dt>
                    <dd className="text-xl font-semibold tabular-nums text-slate-900">{formatCurrency(state.masterEstimatedCost)}</dd>
                </div>
            </dl>
            <dl className="mt-5 border-t border-slate-200 pt-3 text-sm">
                <div className="flex justify-between gap-3 py-1.5">
                    <dt className="text-slate-500">Βάρος</dt>
                    <dd className="tabular-nums text-slate-800">{formatDecimal(state.weight + state.secondaryWeight)}g</dd>
                </div>
                <div className="flex justify-between gap-3 py-1.5">
                    <dt className="text-slate-500">Παραλλαγές</dt>
                    <dd className="tabular-nums text-slate-800">{formatNumber(state.variants.length)}</dd>
                </div>
            </dl>
            {state.missingFields.length > 0 && (
                <div className="mt-4 border-t border-slate-200 pt-4 text-sm">
                    <p className="text-slate-500">Για να αποθηκευτεί, λείπουν:</p>
                    <ul className="mt-1">
                        {state.missingFields.map(field => (
                            <li key={field.label}>
                                <button type="button" onClick={() => onJump(field.step)} className="-ml-2 min-h-8 rounded-lg px-2 font-semibold text-laurel-700 transition-colors hover:bg-laurel-50">{field.label}</button>
                            </li>
                        ))}
                    </ul>
                </div>
            )}
        </aside>
    );
}

interface Props {
    products: Product[];
    materials: Material[];
    molds?: Mold[];
    onCancel?: () => void;
    duplicateTemplate?: Product;
    /** Phones: the form fills the screen instead of sitting in a card. */
    fullScreen?: boolean;
}

export default function NewProduct({ products, materials, molds = [], onCancel, duplicateTemplate, fullScreen = false }: Props) {
    const { showToast, confirm } = useUI();
    const { data: settings } = useSettings();
    const { data: suppliers } = useSuppliers();

    const formState = useNewProductState({
        products,
        materials,
        molds,
        settings,
        suppliers,
        duplicateTemplate,
        showToast,
        confirm,
        onCancel
    });

    const { state, setters, actions } = formState;

    const renderStepContent = () => {
        switch (state.currentStep) {
            case 1:
                return <StepBasicInfo formState={formState} suppliers={suppliers} products={products} />;
            case 2:
                return <StepRecipe formState={formState} materials={materials} products={products} settings={settings} />;
            case 3:
                if (state.productionType === ProductionType.InHouse) return <StepLaborCosts formState={formState} allProducts={products} />;
                return <StepVariants formState={formState} settings={settings} materials={materials} products={products} />;
            case 4:
                if (state.productionType === ProductionType.InHouse) return <StepVariants formState={formState} settings={settings} materials={materials} products={products} />;
                return <StepReview formState={formState} settings={settings} materials={materials} products={products} />;
            case 5:
                return <StepReview formState={formState} settings={settings} materials={materials} products={products} />;
            default:
                return null;
        }
    };

    const trimmedSku = state.sku.trim();

    // The steps do not all fit on a phone: bring the current one into view.
    const stepRail = React.useRef<HTMLElement>(null);
    React.useEffect(() => {
        const rail = stepRail.current;
        const current = rail?.querySelector<HTMLElement>('[aria-current="step"]');
        if (rail && current) rail.scrollLeft = current.offsetLeft - (rail.clientWidth - current.offsetWidth) / 2;
    }, [state.currentStep]);

    // One tap must not throw away work that was never saved.
    const handleCancel = async () => {
        const hasWork = !!trimmedSku || state.recipe.length > 0 || state.variants.length > 0 || !!state.imagePreview;
        if (hasWork && !await confirm({ title: 'Να κλείσει χωρίς αποθήκευση;', message: 'Όσα γράψατε για το νέο προϊόν θα χαθούν.', confirmText: 'Ναι, κλείστε το', cancelText: 'Συνέχεια' })) return;
        onCancel?.();
    };
    // The imported costing step and the review carry the full cost analysis themselves.
    const showSummary = state.currentStep < state.finalStepId
        && !(state.currentStep === 2 && state.productionType === ProductionType.Imported);
    const nextStepTitle = state.STEPS.find(s => s.id === state.currentStep + 1)?.title;

    return (
        <div className={`relative isolate flex flex-col overflow-hidden bg-white ${fullScreen ? 'h-full' : 'h-[calc(100dvh-8rem)] min-h-[32rem] rounded-2xl border border-slate-200 md:h-[calc(100dvh-4rem)]'}`}>
            <header className="shrink-0 border-b border-slate-200">
                <div className="flex items-center justify-between gap-4 px-5 pt-4 sm:px-6">
                    <h2 className="flex min-w-0 items-baseline gap-3 font-display text-xl font-bold text-slate-900">
                        <span className="shrink-0">Νέο Προϊόν</span>
                        <span
                            className={`min-w-0 truncate font-mono text-base font-semibold ${trimmedSku ? 'text-laurel-700' : 'text-slate-400'}`}
                            title={trimmedSku ? `Κωδικός: ${trimmedSku}` : 'Γράψτε τον κωδικό στο πρώτο βήμα'}
                            aria-live="polite"
                        >
                            {trimmedSku || '—'}
                        </span>
                    </h2>
                    {onCancel && <Button variant="quiet" onClick={handleCancel} className="max-sm:h-11">Ακύρωση</Button>}
                </div>

                <nav ref={stepRail} className="ilios-no-scrollbar relative mt-2 flex items-center gap-2 overflow-x-auto px-5 sm:px-6" aria-label="Βήματα">
                    {state.STEPS.map((step, idx) => {
                        const isPast = state.currentStep > step.id;
                        const isCurrent = state.currentStep === step.id;
                        // A step left behind with something missing says so instead of showing a tick.
                        const missing = isPast ? state.missingFields.filter(field => field.step === step.id).map(field => field.label) : [];
                        return (
                            <React.Fragment key={step.id}>
                                {idx > 0 && <span className={`h-px w-5 shrink-0 ${isPast || isCurrent ? 'bg-laurel-500' : 'bg-slate-200'}`} aria-hidden />}
                                <button
                                    type="button"
                                    onClick={() => setters.setCurrentStep(step.id)}
                                    aria-current={isCurrent ? 'step' : undefined}
                                    title={missing.length > 0 ? `Λείπουν: ${missing.join(', ')}` : undefined}
                                    className={`flex h-12 shrink-0 items-center gap-2 whitespace-nowrap border-b-2 px-1 text-sm font-semibold transition-colors ${isCurrent ? 'border-laurel-500 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
                                >
                                    <span className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs tabular-nums ${isCurrent ? 'bg-laurel-600 text-white' : missing.length > 0 ? 'bg-amber-100 text-amber-800' : isPast ? 'bg-laurel-100 text-laurel-700' : 'bg-slate-100 text-slate-600'}`}>
                                        {missing.length > 0 ? '!' : isPast ? <Check size={13} strokeWidth={3} aria-hidden /> : formatNumber(step.id)}
                                    </span>
                                    {step.title}
                                </button>
                            </React.Fragment>
                        );
                    })}
                </nav>
            </header>

            <div className="flex min-h-0 flex-1">
                <div key={state.currentStep} className="custom-scrollbar min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-5 sm:p-6">
                    <div className="mx-auto max-w-6xl">{renderStepContent()}</div>
                </div>
                {showSummary && <RunningSummary state={state} onJump={setters.setCurrentStep} />}
            </div>

            <footer className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-3 sm:px-6">
                <Button variant="quiet" icon={ArrowLeft} onClick={setters.prevStep} disabled={state.currentStep === 1} className="max-sm:h-11">Πίσω</Button>

                <div className="flex min-w-0 items-center gap-4">
                    <span className={`hidden items-baseline gap-2 text-sm text-slate-500 sm:flex ${showSummary ? 'xl:hidden' : ''}`}>
                        Κόστος <span className="text-base font-semibold tabular-nums text-slate-900">{formatCurrency(state.masterEstimatedCost)}</span>
                    </span>
                    {state.currentStep < state.finalStepId ? (
                        <Button variant="primary" onClick={setters.nextStep} className="max-sm:h-11">
                            Επόμενο
                            {nextStepTitle && <span className="hidden font-medium text-slate-300 md:inline">· {nextStepTitle}</span>}
                            <ArrowRight size={17} aria-hidden />
                        </Button>
                    ) : (
                        <Button variant="primary" onClick={actions.handleSubmit} disabled={state.isUploading} aria-busy={state.isUploading} className="max-sm:h-11">
                            {state.isUploading ? <Spinner size={17} aria-hidden /> : <Check size={17} aria-hidden />}
                            Αποθήκευση
                        </Button>
                    )}
                </div>
            </footer>

            {/* Modals */}
            {state.isRecipeModalOpen && (
                <RecipeItemSelectorModal
                    type={state.isRecipeModalOpen}
                    productCategory={state.category}
                    allMaterials={materials}
                    allProducts={products}
                    onClose={() => setters.setIsRecipeModalOpen(false)}
                    onSelect={actions.handleSelectRecipeItem}
                />
            )}
        </div>
    );
}
