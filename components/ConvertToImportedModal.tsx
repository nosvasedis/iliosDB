import { useRestartDraft } from '../hooks/useRestartBlocker';
import { formatNumber } from '../utils/numberFormat';
import { getPricingRules } from '../utils/pricingRules';
import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { GlobalSettings, Material, Product, Supplier } from '../types';
import { formatCurrency, formatDecimal } from '../utils/pricingEngine';
import { computeImportedConversion, type ImportedConversionInput } from '../features/products/convertToImported';
import { AlertTriangle, ArrowLeft, ArrowRight, Check, Globe, Weight } from 'lucide-react';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, INPUT, OVERLAY } from './ui/kit';

interface Props {
    product: Product;
    settings: GlobalSettings;
    allMaterials: Material[];
    allProducts: Product[];
    suppliers?: Supplier[];
    persistOnConfirm?: boolean;
    onConfirm: (newProduct: Product) => void;
    onClose: () => void;
}

const STEPS = [
    { id: 1, label: 'Στοιχεία εισαγωγής' },
    { id: 2, label: 'Κοστολόγηση' },
    { id: 3, label: 'Επιβεβαίωση' },
];

const numberOrEmpty = (value: number | null | undefined) => (value == null || Number.isNaN(value) ? '' : String(value));

export default function ConvertToImportedModal({
    product,
    settings,
    allMaterials,
    allProducts,
    suppliers = [],
    persistOnConfirm = false,
    onConfirm,
    onClose,
}: Props) {
    const [step, setStep] = useState(1);
    const [supplierId, setSupplierId] = useState(product.supplier_id || '');
    const [supplierSku, setSupplierSku] = useState(product.supplier_sku || '');
    const [supplierCost, setSupplierCost] = useState<number | ''>(product.supplier_cost ?? '');
    const [technicianCostPerGram, setTechnicianCostPerGram] = useState<number | ''>('');
    const [platingCostPerGram, setPlatingCostPerGram] = useState<number | ''>(getPricingRules(settings).plating_rate);
    const [stoneSettingCost, setStoneSettingCost] = useState<number | ''>(product.labor.stone_setting_cost || '');
    const [weightG, setWeightG] = useState<number | ''>(product.weight_g || '');
    const [secondaryWeightG, setSecondaryWeightG] = useState<number | ''>(product.secondary_weight_g || '');
    useRestartDraft('Μετατροπή SKU', { supplierId, supplierSku, supplierCost, technicianCostPerGram, platingCostPerGram, stoneSettingCost, weightG, secondaryWeightG });


    const conversionInput: ImportedConversionInput = useMemo(() => ({
        supplierId,
        supplierSku,
        supplierCost: supplierCost === '' ? null : Number(supplierCost),
        technicianCostPerGram: technicianCostPerGram === '' ? 0 : Number(technicianCostPerGram),
        platingCostPerGram: platingCostPerGram === '' ? 0 : Number(platingCostPerGram),
        stoneSettingCost: stoneSettingCost === '' ? 0 : Number(stoneSettingCost),
        weightG: weightG === '' ? 0 : Number(weightG),
        secondaryWeightG: secondaryWeightG === '' ? 0 : Number(secondaryWeightG),
        supplierDetails: suppliers.find((supplier) => supplier.id === supplierId) || null,
    }), [platingCostPerGram, secondaryWeightG, stoneSettingCost, supplierCost, supplierId, supplierSku, suppliers, technicianCostPerGram, weightG]);

    const preview = useMemo(
        () => computeImportedConversion(product, settings, allMaterials, allProducts, conversionInput),
        [allMaterials, allProducts, conversionInput, product, settings],
    );

    useEscapeToClose(onClose);

    const zeroWeight = (Number(weightG) || 0) <= 0;
    const recipeCount = product.recipe?.length || 0;
    const moldCount = product.molds?.length || 0;

    const numberInput = (value: number | '', onChange: (value: number | '') => void) => (
        <input
            type="number"
            step="0.01"
            value={numberOrEmpty(value === '' ? null : Number(value))}
            onChange={(event) => onChange(event.target.value === '' ? '' : Number(event.target.value))}
            className={`${INPUT} h-10 text-right font-semibold tabular-nums`}
        />
    );

    return createPortal(
        <div
            className={`fixed inset-0 z-9999 flex items-center justify-center p-4 ${OVERLAY}`}
            onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
        >
            <div role="dialog" aria-modal="true" aria-labelledby="convert-imported-title" className={`${DIALOG} w-full max-w-2xl`}>
                <DialogHeader icon={Globe} title="Μετατροπή σε Εισαγωγή" titleId="convert-imported-title" description={<span className="font-mono font-semibold">{product.sku}</span>} onClose={onClose} />

                <ol className="flex shrink-0 flex-wrap gap-x-6 border-b border-slate-200 px-5">
                    {STEPS.map((item) => (
                        <li key={item.id} aria-current={step === item.id ? 'step' : undefined} className={`flex items-center gap-2 border-b-2 py-3 text-sm font-semibold ${step === item.id ? 'border-laurel-500 text-slate-900' : 'border-transparent text-slate-500'}`}>
                            <span className={`grid h-6 w-6 place-items-center rounded-full text-xs tabular-nums ${step === item.id ? 'bg-laurel-600 text-white' : step > item.id ? 'bg-laurel-100 text-laurel-700' : 'bg-slate-100 text-slate-600'}`}>
                                {step > item.id ? <Check size={13} strokeWidth={3} aria-hidden /> : formatNumber(item.id)}
                            </span>
                            {item.label}
                        </li>
                    ))}
                </ol>

                <div className="flex-1 space-y-5 overflow-y-auto p-5">
                    {step === 1 && (
                        <>
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                <Field label="Προμηθευτής">
                                    <select value={supplierId} onChange={(event) => setSupplierId(event.target.value)} className={`${INPUT} h-10`}>
                                        <option value="">Επιλογή...</option>
                                        {suppliers.map((supplier) => (
                                            <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                                        ))}
                                    </select>
                                </Field>
                                <Field label="Κωδικός προμηθευτή">
                                    <input value={supplierSku} onChange={(event) => setSupplierSku(event.target.value)} className={`${INPUT} h-10 font-mono`} placeholder="π.χ. ITEM-123" />
                                </Field>
                            </div>

                            {(zeroWeight || product.skip_casting) && (
                                <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4">
                                    <Weight size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
                                    <div className="flex-1">
                                        <p className="text-sm font-semibold text-amber-900">Το βάρος χύτευσης είναι 0</p>
                                        <p className="mt-0.5 text-sm text-amber-800">Για σωστή κοστολόγηση εισαγωγής συμπληρώστε βάρος. Η τιμή πώλησης μένει ως έχει.</p>
                                        <div className="mt-3 grid grid-cols-2 gap-3">
                                            <Field label="Βάρος (g)">{numberInput(weightG, setWeightG)}</Field>
                                            <Field label="Β' βάρος (g)">{numberInput(secondaryWeightG, setSecondaryWeightG)}</Field>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {(recipeCount > 0 || moldCount > 0) && (
                                <div className="flex items-start gap-3 rounded-xl border border-red-200 bg-red-50 p-4">
                                    <AlertTriangle size={18} className="mt-0.5 shrink-0 text-red-700" aria-hidden />
                                    <div>
                                        <p className="text-sm font-semibold text-red-800">Συνταγή και λάστιχα θα αδειάσουν</p>
                                        <p className="mt-0.5 text-sm text-red-700">
                                            {recipeCount > 0 ? `${formatNumber(recipeCount)} υλικά συνταγής` : 'Χωρίς συνταγή'}
                                            {' · '}
                                            {moldCount > 0 ? `${formatNumber(moldCount)} λάστιχα` : 'Χωρίς λάστιχα'}
                                            . Τα εισαγόμενα δεν κρατούν συνταγή εργαστηρίου.
                                        </p>
                                    </div>
                                </div>
                            )}
                        </>
                    )}

                    {step === 2 && (
                        <>
                            <p className="text-sm text-slate-600">Η τιμή χονδρικής δεν αλλάζει. Τα εργατικά εισαγωγής είναι €/g, τα καρφωτικά σταθερά.</p>
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Field label="Κόστος προμηθευτή (€)">{numberInput(supplierCost, setSupplierCost)}</Field>
                                <Field label="Εργατικά (€/g)">{numberInput(technicianCostPerGram, setTechnicianCostPerGram)}</Field>
                                <Field label="Επιμετάλλωση (€/g)">{numberInput(platingCostPerGram, setPlatingCostPerGram)}</Field>
                                <Field label="Καρφωτικά (€)">{numberInput(stoneSettingCost, setStoneSettingCost)}</Field>
                            </div>
                        </>
                    )}

                    {step === 3 && (
                        <>
                            <section>
                                <h3 className="font-display text-lg font-bold text-slate-900">Κόστος — παλιό vs νέο</h3>
                                <dl className="mt-2 text-sm">
                                    <div className="flex items-baseline justify-between border-b border-slate-100 py-2">
                                        <dt className="text-slate-600">Ιδιοπαραγωγή</dt>
                                        <dd className="tabular-nums text-slate-500 line-through">{formatCurrency(preview.oldCost.total)}</dd>
                                    </div>
                                    <div className="flex items-baseline justify-between border-b border-slate-100 py-2">
                                        <dt className="font-semibold text-slate-900">Εισαγωγή</dt>
                                        <dd className="text-xl font-semibold tabular-nums text-slate-900">{formatCurrency(preview.newCost.total)}</dd>
                                    </div>
                                    <div className="flex items-baseline justify-between py-2 text-slate-600">
                                        <dt>Προτεινόμενη χονδρική</dt>
                                        <dd className="tabular-nums">{formatCurrency(preview.oldSuggested)} → {formatCurrency(preview.newSuggested)}</dd>
                                    </div>
                                </dl>
                            </section>
                            <section className="border-t border-slate-200 pt-4">
                                <h3 className="font-display text-lg font-bold text-slate-900">Τι αλλάζει</h3>
                                <ul className="mt-2 list-outside list-disc space-y-1 pl-5 text-sm text-slate-700">
                                    <li>Ο τύπος γίνεται <strong>Εισαγωγή</strong> — φεύγουν Συνταγή και Εργατικά εργαστηρίου</li>
                                    <li>Συνταγή και λάστιχα αδειάζουν</li>
                                    <li>Η τιμή πώλησης μένει {formatCurrency(product.selling_price)}</li>
                                    <li>Βάρος: {formatDecimal(preview.newProduct.weight_g)}g</li>
                                    <li className="font-semibold">{persistOnConfirm ? 'Η αλλαγή αποθηκεύεται αμέσως με την εφαρμογή.' : 'Η αλλαγή δεν αποθηκεύεται μέχρι να πατήσετε Αποθήκευση.'}</li>
                                    <li>Αν υπάρχουν ανοιχτές παρτίδες εργαστηρίου, παραμένουν στο παλιό flow μέχρι να κλείσουν.</li>
                                </ul>
                            </section>
                        </>
                    )}
                </div>

                <DialogFooter className="justify-between">
                    <Button icon={step === 1 ? undefined : ArrowLeft} onClick={step === 1 ? onClose : () => setStep((current) => current - 1)}>
                        {step === 1 ? 'Ακύρωση' : 'Πίσω'}
                    </Button>
                    {step < 3 ? (
                        <Button key="next" variant="primary" onClick={() => setStep((current) => current + 1)}>
                            Επόμενο <ArrowRight size={17} aria-hidden />
                        </Button>
                    ) : (
                        <Button key="apply" variant="primary" icon={Globe} onClick={() => onConfirm(preview.newProduct)}>Εφαρμογή Μετατροπής</Button>
                    )}
                </DialogFooter>
            </div>
        </div>,
        document.body,
    );
}
