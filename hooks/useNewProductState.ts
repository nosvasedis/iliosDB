import { formatNumber } from '../utils/numberFormat';
import { laborDraftSnapshot } from '../lib/editorSnapshots';
import { useRestartDraft } from './useRestartBlocker';
import { getPricingRules } from '../utils/pricingRules';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Collection, Product, Material, Gender, PlatingType, RecipeItem, LaborCost, ProductVariant, ProductionType, Mold, ProductMold } from '../types';
import { parseSku, calculateProductCost, analyzeSku, estimateVariantCost } from '../utils/pricingEngine';
import { computeAutoLaborCosts, getPlatingDWeightBasis } from '../utils/laborFormula';
import { shouldUseSplitTechnicianCost } from '../utils/pricingEngine';
import { prepareUploadSource } from '../utils/imageHelpers';
import { uploadCatalogPhotoWithChoice } from '../utils/catalogPhotoUpload';
import { getSteps } from '../components/ProductRegistry/constants';
import { useQueryClient } from '@tanstack/react-query';
import { refreshErpProducts } from '../features/erpCatalog';
import {
    buildCostedVariants,
    buildCurrentTempProduct,
    buildAutoMasterPrice,
    buildAutoPricedVariants,
    createDefaultLaborCost,
    createVariantDescription,
    finishesForPlating,
    resolveMasterPlating,
    getMoldSuggestions,
    getSecondaryWeightLabel,
    getVariantFinishLabel,
    getVariantTypeInfo as buildVariantTypeInfo,
} from '../features/products/newProductHelpers';
import {
    createMoldEntry,
    getExistingProductSnapshot,
    saveProductGraph,
} from '../features/products/repository';
import { findDuplicateSkuIdentity } from '../features/products/skuDuplicateValidation';
import { api } from '../lib/supabase';
import { getRecipeStoneProfile, isMulticolorSuffix, multicolorName, nameMulticolorInDescription, retargetMulticolorDescription, settledMulticolorKind } from '../features/products/multicolorStones';
import { findSimilarProducts, getUsualCategories, getUsualFinishes, getUsualMaterials, suggestNextSkus } from '../features/products/wizardSuggestions';
import { useAuth } from '../components/AuthContext';
import { dispatchLiveActivity } from './useLiveActivity';
import { resolveInvoiceTotalWeight } from '../utils/invoiceTotalWeight';

export interface UseNewProductStateProps {
    products: Product[];
    materials: Material[];
    molds: Mold[];
    settings?: any;
    suppliers?: any[];
    duplicateTemplate?: Product;
    showToast: (msg: string, type?: 'success' | 'error' | 'info') => void;
    confirm: (options: {
        title?: string;
        message: string;
        confirmText?: string;
        cancelText?: string;
        thirdOptionText?: string;
    }) => Promise<boolean | null>;
    onCancel?: () => void;
}

export const useNewProductState = ({ products, materials, molds, settings, suppliers, duplicateTemplate, showToast, confirm, onCancel }: UseNewProductStateProps) => {
    const queryClient = useQueryClient();
    const { profile } = useAuth();

    const [currentStep, setCurrentStep] = useState(1);
    const [productionType, setProductionType] = useState<ProductionType>(ProductionType.InHouse);
    const [sku, setSku] = useState('');
    const [category, setCategory] = useState('');
    const [gender, setGender] = useState<Gender | ''>('');
    const [isCategoryManuallySet, setIsCategoryManuallySet] = useState(false);
    const [isGenderManuallySet, setIsGenderManuallySet] = useState(false);
    const [detectedMasterSku, setDetectedMasterSku] = useState('');
    const [stxDescription, setStxDescription] = useState('');
    const [isAssembly, setIsAssembly] = useState(false);

    const [weight, setWeight] = useState(0);
    const [secondaryWeight, setSecondaryWeight] = useState(0);
    const [invoiceTotalWeight, setInvoiceTotalWeight] = useState<number | null>(null);
    const [detectedPlating, setDetectedPlating] = useState<PlatingType>(PlatingType.None);
    const [selectedFinishes, setSelectedFinishes] = useState<string[]>([]);
    /** Finish added because the typed SKU ends in it; it leaves again when the SKU no longer does. */
    const autoFinishRef = useRef<string | null>(null);
    const [finishPrices, setFinishPrices] = useState<Record<string, number>>({});
    const [bridge, setBridge] = useState('');

    const [supplierId, setSupplierId] = useState<string>('');
    const [supplierSku, setSupplierSku] = useState<string>('');
    const [supplierCost, setSupplierCost] = useState(0);
    const [sellingPrice, setSellingPrice] = useState(0);

    const [recipe, setRecipe] = useState<RecipeItem[]>([]);
    const [isRecipeModalOpen, setIsRecipeModalOpen] = useState<false | 'raw' | 'component'>(false);

    const [labor, setLabor] = useState<LaborCost>(() => createDefaultLaborCost());

    const [variants, setVariants] = useState<ProductVariant[]>([]);
    /** Plating written inside a bridge master's own code (MN050XS → X). */
    const embeddedFinish = (detectedMasterSku || sku).trim().toUpperCase().match(/\d([XDH])S$/)?.[1] || '';
    const plating = useMemo(
        () => resolveMasterPlating(selectedFinishes, detectedPlating, embeddedFinish ? [] : variants, gender),
        [selectedFinishes, detectedPlating, embeddedFinish, variants, gender],
    );
    // Only a bridge master lends its plating to a suffix without a finish letter; elsewhere no letter means Λουστρέ.
    const suffixPlating = embeddedFinish ? plating : PlatingType.None;
    const [newVariantSuffix, setNewVariantSuffix] = useState('');
    const [newVariantDesc, setNewVariantDesc] = useState('');
    const [newVariantPrice, setNewVariantPrice] = useState(0);
    const suffixInputRef = useRef<HTMLInputElement>(null);
    const stoneSuffixRef = useRef<HTMLInputElement>(null);

    const [selectedImage, setSelectedImage] = useState<File | null>(null);
    const [imagePreview, setImagePreview] = useState<string>('');
    const [isUploading, setIsUploading] = useState(false);

    const [selectedMolds, setSelectedMolds] = useState<ProductMold[]>([]);
    const [moldSearch, setMoldSearch] = useState('');

    const [newMoldCode, setNewMoldCode] = useState('L');
    const [newMoldLoc, setNewMoldLoc] = useState('');
    const [newMoldDesc, setNewMoldDesc] = useState('');
    const [isCreatingMold, setIsCreatingMold] = useState(false);

    const [collectionIds, setCollectionIds] = useState<number[]>([]);
    const [newCollectionName, setNewCollectionName] = useState('');
    const [isCreatingCollection, setIsCreatingCollection] = useState(false);

    const [isSTX, setIsSTX] = useState(false);
    const [isSTXManuallySet, setIsSTXManuallySet] = useState(false);
    const [masterEstimatedCost, setMasterEstimatedCost] = useState(0);
    const [costBreakdown, setCostBreakdown] = useState<any>(null);

    const [detectedSuffix, setDetectedSuffix] = useState('');
    const [detectedVariantDesc, setDetectedVariantDesc] = useState('');

    const [showAnalysisHelp, setShowAnalysisHelp] = useState(false);
    const [smartAddStoneSuffix, setSmartAddStoneSuffix] = useState('');
    const [useIliosFormula, setUseIliosFormula] = useState(true);

    useRestartDraft('Νέο SKU', { productionType, sku, category, gender, stxDescription, isAssembly, weight, secondaryWeight, invoiceTotalWeight, plating, selectedFinishes, finishPrices, bridge, supplierId, supplierSku, supplierCost, sellingPrice: useIliosFormula ? null : sellingPrice, recipe, labor: laborDraftSnapshot(labor), variants, image: selectedImage ? [selectedImage.name, selectedImage.size, selectedImage.lastModified] : null, selectedMolds, collectionIds, newCollectionName, newVariantSuffix, newVariantDesc, newMoldCode, newMoldLoc, newMoldDesc, smartAddStoneSuffix, useIliosFormula }, { busy: isUploading || isCreatingMold || isCreatingCollection });

    const STEPS = getSteps(productionType);
    const finalStepId = STEPS[STEPS.length - 1].id;

    // EFFECTS
    useEffect(() => {
        if (isAssembly) {
            setWeight(0);
            setSecondaryWeight(0);
        }
    }, [isAssembly]);

    const syncAutoFinish = (code: string | null) => {
        const previous = autoFinishRef.current;
        if (previous === code) return;
        const kept = previous === null ? selectedFinishes : selectedFinishes.filter(c => c !== previous);
        const isNew = code !== null && !kept.includes(code);
        autoFinishRef.current = isNew ? code : null;
        setSelectedFinishes(isNew ? [...kept, code] : kept);
    };

    useEffect(() => {
        const skuTrimmed = sku.trim();
        if (skuTrimmed.length >= 2) {
            const meta = parseSku(skuTrimmed);
            if (meta.category !== 'Γενικό' && !isCategoryManuallySet) setCategory(meta.category);
            if (meta.gender && !isGenderManuallySet) setGender(meta.gender as Gender);
            if (skuTrimmed.startsWith('STX')) {
                setIsSTX(true);
                setIsSTXManuallySet(false);
            } else if (!isSTXManuallySet) {
                setIsSTX(false);
            }

            const analysis = analyzeSku(skuTrimmed, gender as Gender);

            if (analysis.isVariant) {
                setDetectedMasterSku(analysis.masterSku);
                setDetectedSuffix(analysis.suffix);
                setDetectedVariantDesc(analysis.variantDescription);
                setDetectedPlating(analysis.detectedPlating);
                setBridge(analysis.detectedBridge || '');
                syncAutoFinish(buildVariantTypeInfo(analysis.suffix, gender as Gender).finish.code);
            } else {
                setDetectedMasterSku(skuTrimmed.toUpperCase());
                setDetectedSuffix('');
                setDetectedVariantDesc('');
                setDetectedPlating(analysis.detectedPlating);
                setBridge(analysis.detectedBridge || '');
                syncAutoFinish(null);
            }
        } else {
            // Without a SKU only the guesses go. What the person chose stays, whichever field they filled in first.
            if (!isCategoryManuallySet) setCategory('');
            if (!isGenderManuallySet) setGender('');
            if (!isSTXManuallySet) setIsSTX(false);
            setDetectedMasterSku(''); setDetectedSuffix(''); setDetectedVariantDesc(''); setBridge('');
            setDetectedPlating(PlatingType.None);
            syncAutoFinish(null);
        }
    }, [sku, gender]);

    // Runs after the SKU effect above, whose first pass (empty SKU) would otherwise wipe the copied values.
    useEffect(() => {
        if (duplicateTemplate) {
            setProductionType(duplicateTemplate.production_type);
            setCategory(duplicateTemplate.category);
            setGender(duplicateTemplate.gender);
            setIsCategoryManuallySet(true);
            setIsGenderManuallySet(true);
            setWeight(duplicateTemplate.weight_g);
            setSecondaryWeight(duplicateTemplate.secondary_weight_g || 0);
            setInvoiceTotalWeight(duplicateTemplate.invoice_total_weight_g ?? null);
            setSelectedFinishes(finishesForPlating(duplicateTemplate.plating_type));
            setSupplierId(duplicateTemplate.supplier_id || '');
            setSupplierSku(duplicateTemplate.supplier_sku || '');
            setSupplierCost(duplicateTemplate.supplier_cost || 0);
            setRecipe((duplicateTemplate.recipe || []).map(item => ({ ...item })));
            setLabor(duplicateTemplate.labor ? { ...duplicateTemplate.labor } : createDefaultLaborCost());
            setSelectedMolds(duplicateTemplate.molds || []);
            setStxDescription(duplicateTemplate.description || '');
            setIsSTX(duplicateTemplate.is_component || false);
            setIsSTXManuallySet(true);
            setCollectionIds(duplicateTemplate.collections || []);
            setIsAssembly(!!duplicateTemplate.skip_casting);
            const keepsOwnPrice = !!duplicateTemplate.selling_price_manual_override && duplicateTemplate.selling_price > 0;
            setUseIliosFormula(!keepsOwnPrice);
            if (keepsOwnPrice) setSellingPrice(duplicateTemplate.selling_price);
        }
    }, [duplicateTemplate]);

    useEffect(() => {
        const platingMap: Record<string, string> = {
            [PlatingType.None]: '',
            [PlatingType.GoldPlated]: 'X',
            [PlatingType.TwoTone]: 'D',
            [PlatingType.Platinum]: 'H'
        };
        const masterCode = platingMap[plating] || '';
        if (finishPrices[masterCode] !== undefined) {
            setSellingPrice(finishPrices[masterCode]);
        }
    }, [finishPrices, plating]);

    useEffect(() => { if (detectedSuffix && !variants.some(v => v.suffix === detectedSuffix)) { setNewVariantSuffix(detectedSuffix); setNewVariantDesc(detectedVariantDesc); } }, [detectedSuffix, detectedVariantDesc, variants]);
    useEffect(() => { setNewVariantPrice(sellingPrice); }, [sellingPrice]);
    useEffect(() => { if (isSTX) { setSellingPrice(0); setNewVariantPrice(0); } }, [isSTX]);
    useEffect(() => {
        if (productionType === ProductionType.InHouse) {
            const tempProduct = {
                ...buildCurrentTempProduct({
                sku, detectedMasterSku, category, gender, imagePreview, weight, secondaryWeight,
                plating, productionType, supplierId, supplierSku, supplierCost, sellingPrice,
                selectedMolds, isSTX, skipCasting: isAssembly, stxDescription, recipe, labor,
            }),
                variants,
            };
            const auto = computeAutoLaborCosts(tempProduct, products, shouldUseSplitTechnicianCost(tempProduct), settings);
            setLabor(prev => {
                let changed = false;
                const next = { ...prev };
                for (const [key, val] of Object.entries(auto)) {
                    const k = key as keyof LaborCost;
                    if (next[k] !== val) {
                        (next as Record<string, unknown>)[k] = val;
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        } else if (productionType === ProductionType.Imported) {
            setLabor(prev => {
                let next = prev;
                let changed = false;
                if (!prev.plating_cost_x_manual_override && prev.plating_cost_x === 0) {
                    next = { ...next, plating_cost_x: getPricingRules(settings).plating_rate };
                    changed = true;
                }
                if (!prev.plating_cost_d_manual_override) {
                    const tempProduct = buildCurrentTempProduct({
                        sku, detectedMasterSku, category, gender, imagePreview, weight, secondaryWeight,
                        plating, productionType, supplierId, supplierSku, supplierCost, sellingPrice,
                        selectedMolds, isSTX, skipCasting: isAssembly, stxDescription, recipe, labor: prev,
                    });
                    const dWeight = getPlatingDWeightBasis(tempProduct, products);
                    const costD = parseFloat((dWeight * getPricingRules(settings).plating_rate).toFixed(2));
                    if (prev.plating_cost_d !== costD) {
                        next = { ...next, plating_cost_d: costD };
                        changed = true;
                    }
                }
                return changed ? next : prev;
            });
        }
    }, [weight, secondaryWeight, recipe, products, productionType, isSTX, isAssembly, plating, gender, variants, labor.casting_cost_manual_override, labor.technician_cost_manual_override, labor.plating_cost_x_manual_override, labor.plating_cost_d_manual_override, settings]);

    useEffect(() => {
        if (newVariantSuffix) {
            const desc = createVariantDescription(newVariantSuffix, gender as Gender, suffixPlating);
            if (desc) setNewVariantDesc(desc);
        }
    }, [newVariantSuffix, gender, plating]);

    const currentTempProduct: Product = useMemo(() => ({
        ...buildCurrentTempProduct({
        sku,
        detectedMasterSku,
        category,
        gender,
        imagePreview,
        weight,
        secondaryWeight,
        plating,
        productionType,
        supplierId,
        supplierSku,
        supplierCost,
        sellingPrice,
        selectedMolds,
        isSTX,
        skipCasting: isAssembly,
        stxDescription,
        recipe,
        labor,
    }),
        variants,
        invoice_total_weight_g: invoiceTotalWeight,
    }), [sku, detectedMasterSku, category, gender, imagePreview, weight, secondaryWeight, invoiceTotalWeight, plating, productionType, supplierId, supplierSku, supplierCost, sellingPrice, selectedMolds, isSTX, isAssembly, stxDescription, recipe, labor, variants]);

    const invoiceTotalWeightResult = useMemo(
        () => resolveInvoiceTotalWeight(currentTempProduct, products, materials),
        [currentTempProduct, products, materials],
    );

    useEffect(() => {
        if (!settings) return;
        const cost = calculateProductCost(currentTempProduct, settings, materials, products);
        setMasterEstimatedCost(cost.total);
        setCostBreakdown(cost.breakdown);
    }, [currentTempProduct, settings, materials, products]);

    const costedVariants = useMemo(
        () => settings
            ? buildCostedVariants(variants, currentTempProduct, settings, materials, products)
            : variants,
        [variants, currentTempProduct, settings, materials, products],
    );

    const recipeStones = useMemo(
        () => getRecipeStoneProfile(productionType === ProductionType.InHouse ? recipe : [], (id) => materials.find(m => m.id === id)),
        [recipe, materials, productionType],
    );
    const multicolorKind = settledMulticolorKind(recipeStones);

    // Changing the materials from Διπλέτες to Ζιργκόν (or back) renames the multicolour variants already added.
    useEffect(() => {
        if (!multicolorKind) return;
        setVariants(prev => {
            let changed = false;
            const next = prev.map(v => {
                if (!isMulticolorSuffix(v.suffix)) return v;
                const description = retargetMulticolorDescription(v.description, multicolorKind);
                if (description === v.description) return v;
                changed = true;
                return { ...v, description };
            });
            return changed ? next : prev;
        });
    }, [multicolorKind]);

    // ACTIONS AND LOGIC
    const platingMasterLabel = useMemo(() => getVariantFinishLabel(selectedFinishes, plating), [plating, selectedFinishes]);

    const genderLabel = useMemo(() => {
        const map: Record<string, string> = { [Gender.Men]: 'Ανδρικό', [Gender.Women]: 'Γυναικείο', [Gender.Unisex]: 'Unisex' };
        return map[gender] || gender;
    }, [gender]);

    const recipeTotalCost = useMemo(() => {
        return recipe.reduce((acc, item) => {
            let itemCost = 0;
            if (item.type === 'raw') {
                const mat = materials.find(m => m.id === item.id);
                if (mat) itemCost = mat.cost_per_unit * item.quantity;
            } else {
                const prod = products.find(p => p.sku === item.sku);
                if (prod) itemCost = prod.active_price * item.quantity;
            }
            return acc + itemCost;
        }, 0);
    }, [recipe, materials, products]);

    const handleImageSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
        if (e.target.files && e.target.files[0]) {
            const file = e.target.files[0];
            try {
                const prepared = await prepareUploadSource(file);
                const jpegFile = new File([prepared], file.name.replace(/\.[^.]+$/, '.jpg'), { type: 'image/jpeg' });
                setSelectedImage(jpegFile);
                const previewUrl = URL.createObjectURL(jpegFile);
                setImagePreview(prev => {
                    if (prev.startsWith('blob:')) URL.revokeObjectURL(prev);
                    return previewUrl;
                });
            } catch (error) {
                console.error(error);
                showToast("Δεν ήταν δυνατή η προεπισκόπηση της εικόνας.", "error");
            }
        }
    };

    const handleSelectRecipeItem = (item: { type: 'raw', id: string } | { type: 'component', sku: string }, quantity = 1) => {
        // Picking the same thing twice means one more of it, not a second line.
        const existing = recipe.findIndex(row => row.type === item.type && (row.type === 'raw' ? row.id === (item as { id: string }).id : row.sku === (item as { sku: string }).sku));
        if (existing >= 0) setRecipe(recipe.map((row, index) => index === existing ? { ...row, quantity: row.quantity + quantity } : row));
        else if (item.type === 'raw') setRecipe([...recipe, { type: 'raw', id: item.id, quantity }]);
        else setRecipe([...recipe, { type: 'component', sku: item.sku, quantity }]);
        setIsRecipeModalOpen(false);
    };

    const updateRecipeItem = (index: number, field: string, value: any) => {
        setRecipe(recipe.map((row, i) => {
            if (i !== index) return row;
            if (field === 'quantity') return { ...row, quantity: parseFloat(value) || 0 };
            if (field === 'id' && row.type === 'raw') return { ...row, id: value };
            if (field === 'sku' && row.type === 'component') return { ...row, sku: value };
            return row;
        }));
    };
    /** Fills the form from an existing piece. The code, photo, weight and moulds stay the new piece's own. */
    const startFromProduct = async (source: Product): Promise<boolean> => {
        if (recipe.length > 0 || variants.length > 0) {
            const ok = await confirm({ title: `Να πάρουμε τα στοιχεία του ${source.sku};`, message: 'Θα αντικαταστήσουν τα υλικά και τις παραλλαγές που έχετε βάλει.', confirmText: 'Ναι, πάρτε τα', cancelText: 'Άκυρο' });
            if (!ok) return false;
        }
        setProductionType(source.production_type);
        setCategory(source.category); setIsCategoryManuallySet(true);
        setGender(source.gender); setIsGenderManuallySet(true);
        setSupplierId(source.supplier_id || '');
        setIsAssembly(!!source.skip_casting);
        setRecipe((source.recipe || []).map(item => ({ ...item })));
        // Costs that follow the weight are worked out again for the new piece; only the ones set by hand are kept.
        setLabor(source.labor ? { ...source.labor } : createDefaultLaborCost());
        // The first finish decides the master's plating, so the source's own goes first.
        const offered = new Set((source.variants || []).map(v => buildVariantTypeInfo(v.suffix, source.gender).finish.code));
        const own = finishesForPlating(source.plating_type).filter(code => offered.size === 0 || offered.has(code));
        setSelectedFinishes([...new Set([...own, ...['', 'P', 'X', 'D', 'H'].filter(code => offered.has(code))])]);
        autoFinishRef.current = null;
        setVariants((source.variants || []).map(v => ({ suffix: v.suffix, description: v.description, stock_qty: 0 })));
        setCollectionIds(source.collections || []);
        setUseIliosFormula(true);
        showToast(`Πήραμε τα στοιχεία του ${source.sku}. Συμπληρώστε κωδικό και βάρος.`, 'success');
        return true;
    };

    const similarProducts = useMemo(() => findSimilarProducts(products, category, gender), [products, category, gender]);
    const usualMaterials = useMemo(() => getUsualMaterials(similarProducts, recipe), [similarProducts, recipe]);
    const usualFinishes = useMemo(() => getUsualFinishes(similarProducts), [similarProducts]);
    const usualCategories = useMemo(() => getUsualCategories(products, gender), [products, gender]);
    const nextSkus = useMemo(() => suggestNextSkus(sku, products), [sku, products]);
    const chooseFinishes = (codes: string[]) => { autoFinishRef.current = null; setSelectedFinishes(codes); };

    const removeRecipeItem = (index: number) => { setRecipe(recipe.filter((_, i) => i !== index)); };
    const addMold = (code: string) => { const existing = selectedMolds.find(m => m.code === code); if (existing) return; setSelectedMolds([...selectedMolds, { code, quantity: 1 }]); };
    const updateMoldQuantity = (code: string, delta: number) => { setSelectedMolds(prev => prev.map(m => { if (m.code === code) return { ...m, quantity: Math.max(1, m.quantity + delta) }; return m; })); };
    const removeMold = (code: string) => { setSelectedMolds(prev => prev.filter(m => m.code !== code)); };

    const handleQuickCreateMold = async () => {
        const code = newMoldCode.trim().toUpperCase();
        if (code.length < 2) { showToast("Γράψτε πρώτα τον κωδικό του λάστιχου.", "error"); return; }
        if (molds.some(m => m.code.toUpperCase() === code)) {
            addMold(molds.find(m => m.code.toUpperCase() === code)!.code);
            setNewMoldCode('L'); setNewMoldLoc(''); setNewMoldDesc('');
            showToast(`Το λάστιχο ${code} υπήρχε ήδη και το επιλέξαμε.`, "info");
            return;
        }
        setIsCreatingMold(true);
        try {
            const newMold: Mold = { code, location: newMoldLoc, description: newMoldDesc, weight_g: 0 };
            await createMoldEntry(newMold);
            await queryClient.invalidateQueries({ queryKey: ['molds'] });
            setSelectedMolds(prev => [...prev, { code: newMold.code, quantity: 1 }]);
            setNewMoldCode('L'); setNewMoldLoc(''); setNewMoldDesc('');
            showToast(`Το λάστιχο ${newMold.code} επιλέχθηκε!`, "success");
        } catch (err: any) {
            console.error(err);
            showToast("Δεν μπορέσαμε να φτιάξουμε το λάστιχο. Δοκιμάστε ξανά.", "error");
        } finally { setIsCreatingMold(false); }
    };

    const toggleCollection = (id: number) => setCollectionIds(prev => (prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]));

    const handleQuickCreateCollection = async () => {
        const name = newCollectionName.trim();
        if (!name || isCreatingCollection) return;
        const findByName = () => (queryClient.getQueryData<Collection[]>(['collections']) || [])
            .find(c => c.name.trim().toLocaleLowerCase('el') === name.toLocaleLowerCase('el'));
        const select = (id: number) => setCollectionIds(prev => (prev.includes(id) ? prev : [...prev, id]));
        const existing = findByName();
        if (existing) {
            select(existing.id);
            setNewCollectionName('');
            showToast(`Η συλλογή «${existing.name}» υπήρχε ήδη και την επιλέξαμε.`, 'info');
            return;
        }
        setIsCreatingCollection(true);
        try {
            await api.saveCollection(name);
            await queryClient.invalidateQueries({ queryKey: ['collections'] });
            const created = findByName();
            if (created) select(created.id);
            setNewCollectionName('');
            showToast(created ? `Φτιάξαμε τη συλλογή «${name}» και την επιλέξαμε.` : `Φτιάξαμε τη συλλογή «${name}».`, 'success');
        } catch (err) {
            console.error(err);
            showToast('Δεν μπορέσαμε να φτιάξουμε τη συλλογή. Δοκιμάστε ξανά.', 'error');
        } finally { setIsCreatingCollection(false); }
    };

    const moldsWeight = useMemo(() => {
        const total = selectedMolds.reduce((sum, sm) => sum + ((molds.find(m => m.code === sm.code)?.weight_g || 0) * sm.quantity), 0);
        // Mold weights are decimals: summing them leaves float noise (e.g. 5.1000000000000005).
        return parseFloat(total.toFixed(2));
    }, [selectedMolds, molds]);

    const calculateWeightFromMolds = () => {
        if (moldsWeight > 0) {
            const rounded = moldsWeight;
            setWeight(rounded);
            showToast(`Βάρος ενημερώθηκε: ${formatNumber(rounded)}g`, "success");
        } else {
            showToast("Δεν βρέθηκαν βάρη στα επιλεγμένα λάστιχα.", "info");
        }
    };

    const { suggestedMolds, otherMolds } = useMemo(() => getMoldSuggestions(molds, selectedMolds, sku, moldSearch), [molds, moldSearch, sku, selectedMolds]);

    /** The prices the active pricing method gives right now: what the review shows and what is saved. */
    const formulaPricing = useMemo(() => {
        if (!settings || isSTX) return null;
        const priced = buildAutoPricedVariants(costedVariants, currentTempProduct, settings, materials, products, weight, secondaryWeight);
        const formulaMasterPrice = buildAutoMasterPrice(currentTempProduct, settings, materials, products, weight, secondaryWeight, costBreakdown);
        return { variants: priced, master: priced[0]?.selling_price || formulaMasterPrice };
    }, [costedVariants, currentTempProduct, settings, materials, products, weight, secondaryWeight, costBreakdown, isSTX]);

    /** Switching to own prices starts from the automatic ones, so only what differs has to be typed. */
    const changePricingMode = (mode: 'formula' | 'manual') => {
        if (mode === 'manual' && useIliosFormula && formulaPricing) {
            const prices = new Map(formulaPricing.variants.map(v => [v.suffix, v.selling_price]));
            setVariants(prev => prev.map(v => ({ ...v, selling_price: prices.get(v.suffix) ?? v.selling_price })));
            setSellingPrice(formulaPricing.master);
        }
        setUseIliosFormula(mode === 'formula');
    };

    const applyManualPriceToVariants = () => {
        if (isSTX) return;
        if (variants.length === 0) {
            showToast("Δεν υπάρχουν παραλλαγές για ενημέρωση.", "info");
            return;
        }

        setUseIliosFormula(false);
        setVariants(prev => prev.map(v => ({ ...v, selling_price: sellingPrice, selling_price_manual_override: true })));
        showToast("Βάλαμε την ίδια τιμή σε όλες τις παραλλαγές.", "success");
    };

    /** Adds one variant from a fully typed suffix; an empty description is generated from the suffix. */
    const addManualVariant = (suffix: string, description: string): boolean => {
        if (!suffix) { showToast("Γράψτε πρώτα την κατάληξη.", "error"); return false; }
        const upperSuffix = suffix.toUpperCase();
        if (variants.some(v => v.suffix === upperSuffix)) { showToast("Αυτή η παραλλαγή υπάρχει ήδη.", "error"); return false; }

        const { total: estimatedCost } = estimateVariantCost(currentTempProduct, upperSuffix, settings!, materials, products);

        const newV: ProductVariant = {
            suffix: upperSuffix,
            description: description || nameMulticolorInDescription(createVariantDescription(upperSuffix, gender as Gender, suffixPlating) || upperSuffix, multicolorName(multicolorKind)),
            stock_qty: 0,
            active_price: parseFloat(estimatedCost.toFixed(2)),
            selling_price: isSTX ? 0 : (newVariantPrice > 0 ? newVariantPrice : sellingPrice)
        };
        setVariants([...variants, newV]);
        showToast(`Προστέθηκε η παραλλαγή ${upperSuffix}`, "success");
        return true;
    };

    const handleAddVariant = () => {
        if (addManualVariant(newVariantSuffix, newVariantDesc)) {
            setNewVariantSuffix(''); setNewVariantDesc('');
            if (suffixInputRef.current) suffixInputRef.current.focus();
        }
    };

    /**
     * Plans finish × stone suffix combinations against the current variant list.
     * The suffix always starts with the finish letter, as in the registry (X + AZM → XAZM). The one
     * exception is a bridge master that carries plating in its own code (MN050XS): it accepts only
     * its own finish and never writes the letter again.
     */
    const planVariantBatch = (finishCodes: string[], stoneCodes: string[]) => {
        const masterPlatingCode = embeddedFinish;
        const finishPriority = (c: string) => ({ '': 0, P: 1, D: 2, X: 3, H: 4 } as Record<string, number>)[c] ?? 5;
        const sortedFinishes = [...finishCodes].sort((a, b) => finishPriority(a) - finishPriority(b));
        const stones = stoneCodes.length > 0 ? stoneCodes.map(s => s.toUpperCase().trim()) : [''];
        const existing = new Set(variants.map(v => v.suffix));
        const seen = new Set<string>();
        const plan: { suffix: string; finishCode: string; stoneCode: string; status: 'new' | 'exists' | 'incompatible' }[] = [];

        stones.forEach(stoneCode => {
            sortedFinishes.forEach(finishCode => {
                if (masterPlatingCode && finishCode !== masterPlatingCode) {
                    plan.push({ suffix: `${finishCode}${stoneCode}`, finishCode, stoneCode, status: 'incompatible' });
                    return;
                }
                const suffix = `${!masterPlatingCode ? finishCode : ''}${stoneCode}`;
                if (seen.has(suffix)) return;
                seen.add(suffix);
                plan.push({ suffix, finishCode, stoneCode, status: existing.has(suffix) ? 'exists' : 'new' });
            });
        });
        return plan;
    };

    const addVariantsBatch = (finishCodes: string[], stoneCodes: string[], multicolorLabel?: string) => {
        const plan = planVariantBatch(finishCodes, stoneCodes);
        const toAdd = plan.filter(entry => entry.status === 'new');
        const skippedCount = plan.filter(entry => entry.status === 'incompatible').length;

        const newVariants: ProductVariant[] = toAdd.map(entry => {
            const { total: estimatedCost } = estimateVariantCost(currentTempProduct, entry.suffix, settings!, materials, products);
            const desc = nameMulticolorInDescription(
                createVariantDescription(entry.suffix, gender as Gender, suffixPlating),
                multicolorLabel || multicolorName(multicolorKind),
            );
            const specificPrice = finishPrices[entry.finishCode];
            const finalPrice = (specificPrice !== undefined && specificPrice > 0) ? specificPrice : sellingPrice;
            return {
                suffix: entry.suffix,
                description: desc || entry.suffix || 'Λουστρέ',
                stock_qty: 0,
                active_price: parseFloat(estimatedCost.toFixed(2)),
                selling_price: isSTX ? 0 : finalPrice
            };
        });

        if (newVariants.length > 0) {
            setVariants(prev => {
                const prevSuffixes = new Set(prev.map(v => v.suffix));
                return [...prev, ...newVariants.filter(v => !prevSuffixes.has(v.suffix))];
            });
            showToast(newVariants.length === 1 ? 'Προστέθηκε 1 παραλλαγή' : `Προστέθηκαν ${formatNumber(newVariants.length)} παραλλαγές`, "success");
        } else if (skippedCount > 0) {
            showToast(`Ο κωδικός έχει ήδη δικό του φινίρισμα, οπότε αφήσαμε έξω ${formatNumber(skippedCount)}.`, "info");
        } else {
            showToast("Τις έχετε ήδη προσθέσει.", "info");
        }
        return newVariants.length;
    };

    const handleSmartAddBatch = () => {
        const added = addVariantsBatch(selectedFinishes, [smartAddStoneSuffix]);
        if (added > 0) {
            setSmartAddStoneSuffix('');
            if (stoneSuffixRef.current) stoneSuffixRef.current.focus();
        }
    };

    const updateVariant = (index: number, field: keyof ProductVariant, value: any) => {
        if (field === 'selling_price') setUseIliosFormula(false);
        const updated = [...variants];
        updated[index] = {
            ...updated[index],
            [field]: value,
            ...(field === 'selling_price' ? { selling_price_manual_override: true } : {}),
        };
        setVariants(updated);
    };
    /** Changes the gender and rewrites the automatic descriptions, because the same letters can mean another stone. */
    const changeGender = (next: Gender) => {
        const autoDescription = (suffix: string, forGender: Gender | '') => createVariantDescription(suffix, forGender as Gender, suffixPlating);
        setVariants(prev => prev.map(v => (v.description === autoDescription(v.suffix, gender) ? { ...v, description: autoDescription(v.suffix, next) } : v)));
        setGender(next);
        setIsGenderManuallySet(true);
    };

    const removeVariant = (index: number) => { setVariants(variants.filter((_, i) => i !== index)); };
    const clearVariants = () => { setVariants([]); };

    const handleSubmit = async () => {
        if (!sku) { showToast("Γράψτε πρώτα τον κωδικό.", "error"); setCurrentStep(1); return; }
        if (!category) { showToast("Διαλέξτε κατηγορία.", "error"); setCurrentStep(1); return; }
        if (!gender) { showToast("Διαλέξτε για ποιον είναι: γυναικείο, ανδρικό ή unisex.", "error"); setCurrentStep(1); return; }
        if (!isAssembly && (!weight || weight <= 0)) {
            showToast("Γράψτε το βάρος του κοσμήματος.", "error");
            setCurrentStep(1);
            return;
        }

        if (isAssembly && productionType === ProductionType.InHouse && recipe.length === 0) {
            showToast("Χωρίς χύτευση, το κόσμημα χρειάζεται τουλάχιστον ένα υλικό.", "error");
            setCurrentStep(2);
            return;
        }

        let finalVariants = [...costedVariants];
        let finalSellingPrice = sellingPrice;
        const finalMasterSku = (detectedMasterSku || sku).toUpperCase().trim();
        const duplicateSku = findDuplicateSkuIdentity({
            rawSku: sku,
            finalMasterSku,
            finalVariants,
            products,
        });

        if (duplicateSku) {
            showToast(`Το ${duplicateSku.existingFullSku} υπάρχει ήδη. Γράψτε άλλον κωδικό.`, "error");
            setCurrentStep(1);
            return;
        }

        if (!isSTX) {
            if (useIliosFormula) {
                if (!formulaPricing) {
                    showToast("Δεν φορτώθηκαν ακόμα οι ρυθμίσεις για την αυτόματη τιμή.", "error");
                    setCurrentStep(finalStepId);
                    return;
                }
                finalVariants = formulaPricing.variants.map((variant) => ({ ...variant, selling_price_manual_override: false }));
                finalSellingPrice = formulaPricing.master;
            } else {
                finalVariants = finalVariants.map(v => ({
                    ...v,
                    selling_price: (v.selling_price || 0) > 0 ? v.selling_price : sellingPrice,
                    selling_price_manual_override: true,
                }));

                if (finalSellingPrice <= 0 && finalVariants.length > 0) {
                    finalSellingPrice = finalVariants[0].selling_price || 0;
                }

                if (finalSellingPrice <= 0) {
                    showToast("Γράψτε τιμή ή διαλέξτε την αυτόματη τιμή.", "error");
                    setCurrentStep(finalStepId);
                    return;
                }
            }
        } else {
            finalSellingPrice = 0;
            finalVariants = finalVariants.map(v => ({ ...v, selling_price: 0 }));
        }

        setIsUploading(true);
        let finalImageUrl: string | null = null;
        try {
            const previousProduct = products.find(p => p.sku === finalMasterSku);
            const previousVariantSuffixes = new Set((previousProduct?.variants || []).map(v => v.suffix));
            const addedVariantSuffixes = finalVariants
                .map(v => v.suffix)
                .filter(suffix => !previousVariantSuffixes.has(suffix));
            let existingStockQty = 0; let existingSampleQty = 0;
            try {
                const existingProd = await getExistingProductSnapshot(finalMasterSku);
                if (existingProd) {
                    showToast(`Το ${finalMasterSku} υπάρχει ήδη. Γράψτε άλλον κωδικό.`, "error");
                    setCurrentStep(1);
                    return;
                }
            } catch (e) { console.warn("Could not check existing stock, assuming 0/0"); }
            if (selectedImage) {
                try {
                    finalImageUrl = await uploadCatalogPhotoWithChoice(selectedImage, finalMasterSku, confirm);
                } catch (imgErr) {
                    console.warn("Image upload skipped (offline?)", imgErr);
                    showToast("Η εικόνα δεν ανέβηκε λόγω σύνδεσης.", "info");
                }
            }
            const productData = { sku: finalMasterSku, prefix: finalMasterSku.substring(0, 2), category, description: isSTX ? stxDescription : null, gender, image_url: finalImageUrl, weight_g: Number(weight) || 0, secondary_weight_g: Number(secondaryWeight) || null, invoice_total_weight_g: invoiceTotalWeight && invoiceTotalWeight > 0 ? invoiceTotalWeight : null, plating_type: plating, active_price: masterEstimatedCost, draft_price: masterEstimatedCost, selling_price: finalSellingPrice, selling_price_manual_override: !isSTX && !useIliosFormula, stock_qty: existingStockQty, sample_qty: existingSampleQty, is_component: isSTX, skip_casting: isAssembly, labor_casting: Number(labor.casting_cost), labor_setter: Number(labor.setter_cost), labor_technician: Number(labor.technician_cost), labor_plating_x: Number(labor.plating_cost_x || 0), labor_plating_d: Number(labor.plating_cost_d || 0), labor_subcontract: Number(labor.subcontract_cost || 0), labor_casting_manual_override: labor.casting_cost_manual_override, labor_technician_manual_override: labor.technician_cost_manual_override, labor_plating_x_manual_override: labor.plating_cost_x_manual_override, labor_plating_d_manual_override: labor.plating_cost_d_manual_override, production_type: productionType, supplier_id: (productionType === ProductionType.Imported && supplierId) ? supplierId : null, supplier_sku: productionType === ProductionType.Imported ? supplierSku : null, supplier_cost: productionType === ProductionType.Imported ? supplierCost : null, labor_stone_setting: productionType === ProductionType.Imported ? labor.stone_setting_cost : null };
            const { anyPartQueued } = await saveProductGraph({
                finalMasterSku,
                productData,
                finalVariants,
                productionType,
                recipe,
                selectedMolds,
                isSTX,
            });
            if (collectionIds.length > 0 && !isSTX) {
                try {
                    await api.addProductsToCollection(collectionIds.map(collection_id => ({ product_sku: finalMasterSku, collection_id })));
                } catch (collectionError) {
                    // The product itself is saved; say exactly what is missing instead of reporting a failure.
                    console.error(collectionError);
                    showToast(`Το ${finalMasterSku} αποθηκεύτηκε, αλλά δεν μπήκε στη συλλογή. Προσθέστε το από τις Συλλογές.`, "error");
                }
            }
            await refreshErpProducts(queryClient, [finalMasterSku]);
            if (anyPartQueued) showToast("Το κρατήσαμε εδώ και θα αποθηκευτεί μόλις επανέλθει η σύνδεση.", "info");
            else showToast(`Το προϊόν ${finalMasterSku} αποθηκεύτηκε!`, "success");
            if (!anyPartQueued) {
                const userName = profile?.full_name || 'Κάποιος';
                if (!previousProduct) {
                    dispatchLiveActivity({ type: 'product_created', userName, sku: finalMasterSku });
                } else if (addedVariantSuffixes.length === 1) {
                    dispatchLiveActivity({ type: 'product_variant_created', userName, sku: finalMasterSku, variantSuffix: addedVariantSuffixes[0] });
                } else {
                    dispatchLiveActivity({ type: 'product_updated', userName, sku: finalMasterSku, count: addedVariantSuffixes.length || undefined });
                }
            }
            setVariants(finalVariants);
            setSellingPrice(finalSellingPrice);
            if (onCancel) onCancel();
            else { setSku(''); setWeight(0); setRecipe([]); setSellingPrice(0); setSelectedMolds([]); setSelectedImage(null); setImagePreview(''); setVariants([]); setCurrentStep(1); setSecondaryWeight(0); setInvoiceTotalWeight(null); setSupplierCost(0); setSupplierId(''); setSupplierSku(''); setStxDescription(''); setSelectedFinishes([]); setBridge(''); setFinishPrices({}); setIsAssembly(false); setUseIliosFormula(true); setIsSTXManuallySet(false); setIsSTX(false); setCategory(''); setGender(''); setIsCategoryManuallySet(false); setIsGenderManuallySet(false); setCollectionIds([]); setNewCollectionName(''); setLabor(createDefaultLaborCost()); autoFinishRef.current = null; }
        } catch (error: any) { console.error("Save error:", error); showToast(`Σφάλμα: ${error?.message || error}`, "error"); } finally { setIsUploading(false); }
    };

    const nextStep = () => setCurrentStep(prev => Math.min(prev + 1, finalStepId));
    const prevStep = () => setCurrentStep(prev => Math.max(prev - 1, 1));
    const secondaryWeightLabel = useMemo(() => getSecondaryWeightLabel(gender, category), [gender, category]);

    const getVariantTypeInfo = (suffix: string) => {
        return buildVariantTypeInfo(suffix, gender as Gender);
    };

    const toggleFinish = (code: string) => {
        if (autoFinishRef.current === code) autoFinishRef.current = null;
        setSelectedFinishes(prev => (prev.includes(code) ? prev.filter(c => c !== code) : [...prev, code]));
    };

    const finalStacks = useMemo(() => {
        const stacks: {
            total: number;
            silver: number;
            materials: number;
            baseLabor: number;
            platingCost: number;
            type: 'X' | 'D' | 'Base';
            label: string;
            colorClass: string;
            borderClass: string;
        }[] = [];
        // Read the finish, not the letters: MAX, XAL and SD are stones.
        const finishOf = (v: ProductVariant) => buildVariantTypeInfo(v.suffix, gender as Gender).finish.code;
        const hasX = variants.some(v => ['X', 'H'].includes(finishOf(v))) || [PlatingType.GoldPlated, PlatingType.Platinum].includes(plating);
        const hasD = variants.some(v => finishOf(v) === 'D') || plating === PlatingType.TwoTone;

        const getStackData = (type: 'X' | 'D' | 'Base') => {
            let est;
            if (type === 'Base') {
                est = calculateProductCost(currentTempProduct, settings!, materials, products);
            } else {
                const variant = variants.find(v => {
                    if (type === 'X') return ['X', 'H'].includes(finishOf(v));
                    if (type === 'D') return finishOf(v) === 'D';
                    return false;
                });
                const suffix = variant ? variant.suffix : type;
                est = estimateVariantCost(currentTempProduct, suffix, settings!, materials, products);
            }

            const details = est.breakdown.details || {};
            const platingCost = (details.plating_cost || 0);
            const baseLabor = (est.breakdown.labor || 0) - platingCost;

            return {
                total: est.total,
                silver: est.breakdown.silver || 0,
                materials: est.breakdown.materials || 0,
                baseLabor,
                platingCost,
                type
            };
        };

        if (hasD) {
            stacks.push({ ...getStackData('D'), label: 'Τελικό (D)', colorClass: 'bg-orange-100 text-orange-600', borderClass: 'border-orange-200' });
        }
        if (hasX) {
            stacks.push({ ...getStackData('X'), label: 'Τελικό (X)', colorClass: 'bg-amber-100 text-amber-600', borderClass: 'border-amber-200' });
        }
        if (stacks.length === 0) {
            stacks.push({ ...getStackData('Base'), label: 'Τελικό', colorClass: 'bg-slate-100 text-slate-500', borderClass: 'border-slate-200' });
        }
        return stacks;
    }, [variants, gender, plating, currentTempProduct, settings, materials, products, labor, masterEstimatedCost]);

    const duplicateSku = useMemo(() => (sku.trim() ? findDuplicateSkuIdentity({
        rawSku: sku,
        finalMasterSku: (detectedMasterSku || sku).toUpperCase().trim(),
        finalVariants: variants,
        products,
    }) : null), [sku, detectedMasterSku, variants, products]);

    /** What still has to be filled in before the product can be saved, and where. */
    const missingFields = useMemo(() => {
        const list: { label: string; step: number }[] = [];
        if (!sku.trim()) list.push({ label: 'Κωδικός', step: 1 });
        if (!gender) list.push({ label: 'Φύλο', step: 1 });
        if (!category.trim()) list.push({ label: 'Κατηγορία', step: 1 });
        if (!isAssembly && !(weight > 0)) list.push({ label: 'Βάρος', step: 1 });
        if (isAssembly && productionType === ProductionType.InHouse && recipe.length === 0) list.push({ label: 'Υλικά', step: 2 });
        if (!isSTX && !useIliosFormula && !(sellingPrice > 0) && !variants.some(v => (v.selling_price || 0) > 0)) list.push({ label: 'Τιμή', step: finalStepId });
        return list;
    }, [sku, gender, category, isAssembly, weight, productionType, recipe, isSTX, useIliosFormula, sellingPrice, variants, finalStepId]);


    return {
        state: {
            currentStep, STEPS, finalStepId,
            productionType, isAssembly,
            sku, detectedMasterSku, bridge, detectedSuffix, detectedVariantDesc,
            category, gender, genderLabel,
            imagePreview, selectedImage, isUploading,
            supplierId, supplierSku, supplierCost,
            weight, secondaryWeight, secondaryWeightLabel, invoiceTotalWeight, invoiceTotalWeightResult,
            plating, platingMasterLabel, selectedFinishes, finishPrices,
            sellingPrice, masterEstimatedCost,
            useIliosFormula, formulaPricing,
            labor, recipe, recipeTotalCost, costBreakdown,
            isSTX, stxDescription,
            variants, costedVariants, newVariantSuffix, newVariantDesc, newVariantPrice, smartAddStoneSuffix,
            selectedMolds, moldSearch, otherMolds, suggestedMolds,
            collectionIds, newCollectionName, isCreatingCollection,
            moldsWeight, usualMaterials, usualFinishes, usualCategories, nextSkus, isGenderManuallySet,
            recipeStones, multicolorKind, duplicateSku, missingFields,
            newMoldCode, newMoldLoc, newMoldDesc, isCreatingMold,
            isRecipeModalOpen, showAnalysisHelp,
            finalStacks, currentTempProduct, settings
        },
        setters: {
            setCurrentStep, nextStep, prevStep,
            setProductionType, setIsAssembly,
            setSku, setCategory, setGender, setIsCategoryManuallySet, setIsGenderManuallySet,
            setImagePreview, setSelectedImage,
            setSupplierId, setSupplierSku, setSupplierCost,
            setWeight, setSecondaryWeight, setInvoiceTotalWeight, setFinishPrices,
            setSellingPrice, setLabor, setStxDescription, setIsSTX, setIsSTXManuallySet,
            setUseIliosFormula,
            setNewVariantSuffix, setNewVariantDesc, setNewVariantPrice, setSmartAddStoneSuffix,
            setMoldSearch, setNewMoldCode, setNewMoldLoc, setNewMoldDesc, setNewCollectionName,
            setIsRecipeModalOpen, setShowAnalysisHelp
        },
        actions: {
            handleImageSelect, startFromProduct, chooseFinishes, toggleFinish, changeGender, handleSubmit,
            toggleCollection, handleQuickCreateCollection,
            handleSelectRecipeItem, updateRecipeItem, removeRecipeItem,
            addMold, updateMoldQuantity, removeMold, handleQuickCreateMold, calculateWeightFromMolds,
            handleAddVariant, addManualVariant, handleSmartAddBatch, planVariantBatch, addVariantsBatch, updateVariant, removeVariant, clearVariants, changePricingMode, applyManualPriceToVariants,
            getVariantTypeInfo
        },
        refs: {
            suffixInputRef, stoneSuffixRef
        }
    };
}
