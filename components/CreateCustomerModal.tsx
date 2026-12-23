import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import CustomerPhoneFields from './customers/CustomerPhoneFields';
import CustomerVatStatusAlert from './customers/CustomerVatStatusAlert';
import { useCustomerVatLookup } from './customers/useCustomerVatLookup';
import CustomerVatProfileSuggestion from './customers/CustomerVatProfileSuggestion';
import React, { useState, useEffect } from 'react';
import { Customer, VatRegime } from '../types';
import { Save, Search, UserPlus } from 'lucide-react';
import { useUI } from './UIProvider';
import CustomerVatExemptionFields from './CustomerVatExemptionFields';
import { CountryMismatchHint, CountrySelect, CustomerBranchesEditor, OverseasVatSuggestion, withCustomerCountry } from './customers/customerProfileFields';
import { isDomesticCountry, normalizeCountry } from '../features/customers/customerLocation';
import { CustomerProfileEditor } from './customers/customerProfileUi';
import { cleanCustomerProfile } from '../features/customers/customerProfile';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { FIELD_INPUT } from './customers/customerUi';
import { Button, DialogFooter, DialogHeader, Field, OVERLAY, PageTabs } from './ui/kit';

export interface CreateCustomerModalProps {
    draft: Customer;
    onSave: (c: Customer) => Promise<void>;
    onCancel: () => void;
    /** Existing customer tags, offered while typing. */
    tagSuggestions?: string[];
}

type CreateTab = 'general' | 'branches' | 'profile' | 'notes';

export default function CreateCustomerModal({ draft, onSave, onCancel, tagSuggestions = [] }: CreateCustomerModalProps) {
    const [form, setForm] = useState<Customer>(draft);
    const [tab, setTab] = useState<CreateTab>('general');
    const [isSaving, setIsSaving] = useState(false);
    const { dirty } = useRestartDraft('Νέος πελάτης', form, { identity: draft.id, busy: isSaving, initiallyDirty: !!draft.full_name?.trim() });

    const { showToast, confirm } = useUI();
    const vatLookup = useCustomerVatLookup(setForm, { onApplied: () => setTab('general') });
    const { isSearching: isSearchingAfm, evidence: vatLookupEvidence } = vatLookup;
    const isDomestic = isDomesticCountry(form.country);

    useEffect(() => {
        setForm(draft);
        setTab('general');
    }, [draft.id]);

    // Escape is easy to hit by accident, so it never throws away a half-filled form silently.
    useEscapeToClose(async () => {
        if (dirty && !(await confirm({
            title: 'Απόρριψη νέου πελάτη;',
            message: 'Τα στοιχεία που συμπληρώσατε δεν έχουν αποθηκευτεί.',
            confirmText: 'Απόρριψη',
            cancelText: 'Συνέχεια συμπλήρωσης',
            isDestructive: true,
        }))) return;
        onCancel();
    }, isSaving);

    const handleAfmLookup = async () => {
        await vatLookup.lookup(form.vat_number);
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSearchingAfm) return;
        if (!form.full_name.trim()) {
            showToast('Το ονοματεπώνυμο είναι υποχρεωτικό.', 'error');
            setTab('general');
            return;
        }
        if (form.vat_rate === 0 && !form.vat_exemption_category) {
            showToast('Επιλέξτε την πραγματική αιτία απαλλαγής ΦΠΑ.', 'error');
            setTab('general');
            return;
        }
        const branches = (Array.isArray(form.branches) ? form.branches : [])
            .filter(b => b.label?.trim() || b.street?.trim() || b.city?.trim())
            .map((b, index) => ({ ...b, label: b.label?.trim() || `Κατάστημα ${index + 1}` }));
        if (branches.length > 0 && !branches.some(b => b.is_primary)) branches[0] = { ...branches[0], is_primary: true };
        const profile = form.profile ? cleanCustomerProfile(form.profile) : null;
        if (!(await vatLookup.confirmSave(form.vat_number))) return;
        setIsSaving(true);
        try {
            await onSave({
                ...form,
                country: normalizeCountry(form.country),
                vat_number: isDomestic ? form.vat_number : (form.vat_number || '').toUpperCase().replace(/\s+/g, ''),
                branches,
                ...(profile && Object.keys(profile).length ? { profile } : {}),
            });
        } catch {
            // Parent shows error toast
        } finally {
            setIsSaving(false);
        }
    };

    const branchCount = Array.isArray(form.branches) ? form.branches.length : 0;

    return (
        <div className={`fixed inset-0 z-100 flex items-end justify-center sm:items-center sm:p-6 ${OVERLAY}`}>
            <div
                className="flex max-h-[94dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl duration-200 animate-in fade-in slide-in-from-bottom-4 sm:max-h-[calc(100dvh-3rem)] sm:max-w-3xl sm:rounded-3xl"
                role="dialog"
                aria-modal="true"
                aria-labelledby="create-customer-title"
            >
                <DialogHeader
                    titleId="create-customer-title"
                    icon={UserPlus}
                    title={form.full_name.trim() || 'Νέος πελάτης'}
                    description={form.full_name.trim() ? 'Νέος πελάτης' : undefined}
                    onClose={onCancel}
                    closeDisabled={isSaving}
                />

                <PageTabs<CreateTab>
                    label="Ενότητες νέου πελάτη"
                    className="shrink-0 px-5"
                    value={tab}
                    onChange={setTab}
                    options={[
                        { value: 'general', label: 'Στοιχεία' },
                        { value: 'branches', label: 'Καταστήματα', count: branchCount || undefined },
                        { value: 'profile', label: 'Προφίλ' },
                        { value: 'notes', label: 'Σημειώσεις' },
                    ]}
                />

                <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
                    <div className="min-h-0 flex-1 overflow-y-auto p-5 sm:min-h-[26rem] custom-scrollbar">
                        {tab === 'general' && (
                            <div className="space-y-6">
                                {/* The tax number comes first: the registry fills in most of the rest. */}
                                <section aria-label="Αναζήτηση με ΑΦΜ">
                                    <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                                        <Field label="Χώρα φορολογικής έδρας">
                                            <CountrySelect value={form.country} onChange={code => setForm(withCustomerCountry(form, code))} />
                                        </Field>
                                        {isDomestic ? (
                                            <div>
                                                <label htmlFor="create-customer-afm" className="mb-1.5 block text-xs font-semibold text-slate-600">ΑΦΜ</label>
                                                <div className="flex gap-2">
                                                    <input
                                                        id="create-customer-afm"
                                                        type="text"
                                                        inputMode="numeric"
                                                        className={`${FIELD_INPUT} min-w-0 flex-1 font-mono`}
                                                        placeholder="9 ψηφία"
                                                        value={form.vat_number || ''}
                                                        onChange={e => setForm({ ...form, vat_number: e.target.value.replace(/\D/g, '').slice(0, 9) })}
                                                        autoFocus
                                                    />
                                                    <Button
                                                        className="h-11 sm:h-10"
                                                        onClick={handleAfmLookup}
                                                        disabled={isSearchingAfm || !form.vat_number || form.vat_number.length < 9}
                                                    >
                                                        {isSearchingAfm ? <Spinner size={17} /> : <Search size={17} />}
                                                        Αναζήτηση
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <Field label="VAT / Tax ID">
                                                <input
                                                    type="text"
                                                    className={`${FIELD_INPUT} font-mono uppercase`}
                                                    placeholder="π.χ. DE123456789"
                                                    value={form.vat_number || ''}
                                                    onChange={e => setForm({ ...form, vat_number: e.target.value.slice(0, 20) })}
                                                />
                                            </Field>
                                        )}
                                    </div>
                                    {isDomestic && (
                                        <>
                                            <p className="mt-2 text-xs leading-relaxed text-slate-500">
                                                Η αναζήτηση συμπληρώνει όπου είναι διαθέσιμα επωνυμία, διεύθυνση, τηλέφωνο και email.
                                            </p>
                                            <CustomerVatStatusAlert lookup={vatLookupEvidence} vatNumber={form.vat_number} applied={vatLookup.applied} onApply={vatLookup.applyEvidence} />
                                        </>
                                    )}
                                </section>

                                <section className="border-t border-slate-200 pt-5" aria-labelledby="create-customer-identity">
                                    <h3 id="create-customer-identity" className="mb-3 text-sm font-semibold text-slate-900">Ταυτότητα</h3>
                                    <div className="grid gap-4 sm:grid-cols-2">
                                        <Field label="Ονοματεπώνυμο / επωνυμία *" className="sm:col-span-2">
                                            <input
                                                type="text"
                                                className={FIELD_INPUT}
                                                placeholder="π.χ. Γεωργίου Παναγιώτης"
                                                value={form.full_name}
                                                onChange={e => setForm({ ...form, full_name: e.target.value })}
                                                aria-required="true"
                                            />
                                        </Field>
                                        <Field label="Φορολογική έδρα (διεύθυνση παραστατικών)" className="sm:col-span-2">
                                            <input
                                                type="text"
                                                className={FIELD_INPUT}
                                                placeholder="Οδός, πόλη, ΤΚ"
                                                value={form.address || ''}
                                                onChange={e => setForm({ ...form, address: e.target.value })}
                                            />
                                        </Field>
                                        <div className="empty:hidden sm:col-span-2">
                                            <CountryMismatchHint customer={form} onFix={code => setForm(withCustomerCountry(form, code))} />
                                        </div>
                                        <Field label="Επάγγελμα / κύρια δραστηριότητα" className={isDomestic ? '' : 'sm:col-span-2'}>
                                            <input
                                                className={FIELD_INPUT}
                                                placeholder="Συμπληρώνεται από το Μητρώο ΑΑΔΕ"
                                                value={form.profession || ''}
                                                onChange={e => setForm({ ...form, profession: e.target.value })}
                                            />
                                        </Field>
                                        {isDomestic && (
                                            <Field label="ΔΟΥ">
                                                <input
                                                    className={FIELD_INPUT}
                                                    value={form.tax_office || ''}
                                                    onChange={e => setForm({ ...form, tax_office: e.target.value })}
                                                />
                                            </Field>
                                        )}
                                    </div>
                                </section>

                                <section className="border-t border-slate-200 pt-5" aria-labelledby="create-customer-contact">
                                    <h3 id="create-customer-contact" className="mb-3 text-sm font-semibold text-slate-900">Επικοινωνία</h3>
                                    <div className="space-y-4">
                                        <CustomerPhoneFields customer={form} onChange={setForm} />
                                        <Field label="Email">
                                            <input
                                                type="email"
                                                className={FIELD_INPUT}
                                                placeholder="email@example.com"
                                                value={form.email || ''}
                                                onChange={e => setForm({ ...form, email: e.target.value })}
                                            />
                                        </Field>
                                    </div>
                                </section>

                                <section className="border-t border-slate-200 pt-5" aria-labelledby="create-customer-vat">
                                    <h3 id="create-customer-vat" className="mb-3 text-sm font-semibold text-slate-900">ΦΠΑ</h3>
                                    <div className="space-y-3">
                                        <Field label="Καθεστώς ΦΠΑ">
                                            <select
                                                className={`${FIELD_INPUT} cursor-pointer`}
                                                value={form.vat_rate ?? VatRegime.Standard}
                                                onChange={e => {
                                                    const vatRate = parseFloat(e.target.value);
                                                    setForm({ ...form, vat_rate: vatRate, ...(vatRate === 0 ? {} : { vat_exemption_category: null, vat_exemption_legal_note: null }) });
                                                }}
                                            >
                                                <option value={VatRegime.Standard}>24% — Κανονικό</option>
                                                <option value={VatRegime.Reduced}>17% — Μειωμένο</option>
                                                <option value={VatRegime.Zero}>0% — Μηδενικό / απαλλαγή</option>
                                            </select>
                                        </Field>
                                        <OverseasVatSuggestion customer={form} onChange={setForm} />
                                        <CustomerVatProfileSuggestion customer={form} onChange={setForm} lookup={vatLookupEvidence} />
                                        <CustomerVatExemptionFields customer={form} onChange={setForm} />
                                    </div>
                                </section>
                            </div>
                        )}

                        {tab === 'branches' && (
                            <CustomerBranchesEditor customer={form} onChange={next => setForm({ ...form, branches: next })} />
                        )}

                        {tab === 'profile' && (
                            <CustomerProfileEditor
                                value={form.profile ?? {}}
                                onChange={profile => setForm(prev => ({ ...prev, profile }))}
                                mobilePhone={form.mobile_phone || null}
                                tagSuggestions={tagSuggestions}
                                socialsOpen
                            />
                        )}

                        {tab === 'notes' && (
                            <Field label="Εσωτερικές σημειώσεις">
                                <textarea
                                    className={`${FIELD_INPUT} min-h-44 resize-y`}
                                    placeholder="Εσωτερικές σημειώσεις για τον πελάτη..."
                                    value={form.notes || ''}
                                    onChange={e => setForm({ ...form, notes: e.target.value })}
                                />
                            </Field>
                        )}
                    </div>

                    <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                        <Button className="h-11 sm:h-10" onClick={onCancel}>Άκυρο</Button>
                        <Button
                            type="submit"
                            variant="primary"
                            className="h-11 flex-1 sm:h-10 sm:flex-none"
                            disabled={isSaving || isSearchingAfm || !form.full_name.trim()}
                        >
                            {isSaving ? <Spinner size={17} /> : <Save size={17} />}
                            Δημιουργία πελάτη
                        </Button>
                    </DialogFooter>
                </form>
            </div>
        </div>
    );
}
