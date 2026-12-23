import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import CustomerPhoneFields from '../customers/CustomerPhoneFields';
import CustomerVatStatusAlert from '../customers/CustomerVatStatusAlert';
import { useCustomerVatLookup } from '../customers/useCustomerVatLookup';
import CustomerVatProfileSuggestion from '../customers/CustomerVatProfileSuggestion';
import React, { useId, useState } from 'react';
import { Customer, VatRegime } from '../../types';
import { Save, Search, UserPlus } from 'lucide-react';
import { useUI } from '../UIProvider';
import CustomerVatExemptionFields from '../CustomerVatExemptionFields';
import { FIELD_INPUT } from '../customers/customerUi';
import { Button, Field } from '../ui/kit';
import MobileSheet from './MobileSheet';

export interface MobileCustomerFormProps {
    /** Initial values (empty for new customer) */
    customer: Customer;
    onSave: (c: Customer) => Promise<void>;
    onCancel: () => void;
}

function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="space-y-4 border-t border-slate-200 pt-5">
            <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
            {children}
        </section>
    );
}

export default function MobileCustomerForm({ customer, onSave, onCancel }: MobileCustomerFormProps) {
    const [form, setForm] = useState<Customer>(customer);
    const [isSaving, setIsSaving] = useState(false);
    const { dirty } = useRestartDraft('Στοιχεία πελάτη', form, { busy: isSaving });
    const formId = useId();
    const isNew = !customer.full_name;

    const { showToast, confirm } = useUI();
    const vatLookup = useCustomerVatLookup(setForm);
    const { isSearching: isSearchingAfm, evidence: vatLookupEvidence } = vatLookup;

    const handleAfmLookup = async () => {
        await vatLookup.lookup(form.vat_number);
    };

    const handleClose = async () => {
        if (dirty && !(await confirm({
            title: isNew ? 'Απόρριψη νέου πελάτη;' : 'Απόρριψη αλλαγών;',
            message: 'Τα στοιχεία που συμπληρώσατε δεν έχουν αποθηκευτεί.',
            confirmText: 'Απόρριψη',
            cancelText: 'Συνέχεια συμπλήρωσης',
            isDestructive: true,
        }))) return;
        onCancel();
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (isSearchingAfm) return;
        if (!form.full_name.trim()) {
            showToast('Το ονοματεπώνυμο είναι υποχρεωτικό.', 'error');
            return;
        }
        if (form.vat_rate === 0 && !form.vat_exemption_category) {
            showToast('Επιλέξτε την πραγματική αιτία απαλλαγής ΦΠΑ.', 'error');
            return;
        }
        if (!(await vatLookup.confirmSave(form.vat_number))) return;
        setIsSaving(true);
        try {
            await onSave(form);
        } catch (err) {
            // onSave may throw; caller can show toast
        } finally {
            setIsSaving(false);
        }
    };

    return (
        <MobileSheet
            tall
            layer="z-200"
            icon={UserPlus}
            title={form.full_name.trim() || 'Νέος πελάτης'}
            description={[
                form.full_name.trim() ? (isNew ? 'Νέος πελάτης' : 'Επεξεργασία πελάτη') : null,
                form.customer_code ? `Κωδικός ${form.customer_code}` : null,
            ].filter(Boolean).join(' · ') || undefined}
            onClose={handleClose}
            closeDisabled={isSaving}
            footer={(
                <>
                    <Button size="lg" onClick={handleClose} disabled={isSaving}>Άκυρο</Button>
                    <Button
                        type="submit"
                        form={formId}
                        size="lg"
                        variant="primary"
                        className="flex-1"
                        disabled={isSaving || isSearchingAfm || !form.full_name.trim()}
                    >
                        {isSaving ? <Spinner size={18} /> : <Save size={18} />}
                        Αποθήκευση
                    </Button>
                </>
            )}
        >
            <form id={formId} onSubmit={handleSubmit} className="space-y-6">
                <Field label="Ονοματεπώνυμο / επωνυμία *">
                    <input
                        type="text"
                        className={FIELD_INPUT}
                        placeholder="π.χ. Γεωργίου Παναγιώτης"
                        value={form.full_name}
                        onChange={e => setForm({ ...form, full_name: e.target.value })}
                        aria-required="true"
                        autoFocus
                    />
                </Field>

                <FormSection title="Επικοινωνία">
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
                    <Field label="Διεύθυνση">
                        <input
                            type="text"
                            className={FIELD_INPUT}
                            placeholder="Οδός, πόλη, ΤΚ"
                            value={form.address || ''}
                            onChange={e => setForm({ ...form, address: e.target.value })}
                        />
                    </Field>
                </FormSection>

                <FormSection title="Φορολογικά">
                    <div>
                        <label htmlFor={`${formId}-afm`} className="mb-1.5 block text-xs font-semibold text-slate-600">ΑΦΜ</label>
                        <div className="flex gap-2">
                            <input
                                id={`${formId}-afm`}
                                type="text"
                                inputMode="numeric"
                                className={`${FIELD_INPUT} min-w-0 flex-1 font-mono`}
                                placeholder="9 ψηφία"
                                value={form.vat_number || ''}
                                onChange={e => setForm({ ...form, vat_number: e.target.value.replace(/\D/g, '').slice(0, 9) })}
                            />
                            <Button
                                className="h-11"
                                onClick={handleAfmLookup}
                                disabled={isSearchingAfm || !form.vat_number || form.vat_number.length < 9}
                            >
                                {isSearchingAfm ? <Spinner size={17} /> : <Search size={17} />}
                                Αναζήτηση
                            </Button>
                        </div>
                        <CustomerVatStatusAlert lookup={vatLookupEvidence} vatNumber={form.vat_number} applied={vatLookup.applied} onApply={vatLookup.applyEvidence} />
                    </div>

                    <Field label="Επάγγελμα / κύρια δραστηριότητα">
                        <input
                            type="text"
                            className={FIELD_INPUT}
                            value={form.profession || ''}
                            onChange={e => setForm({ ...form, profession: e.target.value })}
                        />
                    </Field>
                    <Field label="ΔΟΥ">
                        <input
                            type="text"
                            className={FIELD_INPUT}
                            value={form.tax_office || ''}
                            onChange={e => setForm({ ...form, tax_office: e.target.value })}
                        />
                    </Field>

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
                    <CustomerVatProfileSuggestion customer={form} onChange={setForm} lookup={vatLookupEvidence} />
                    <CustomerVatExemptionFields customer={form} onChange={setForm} />
                </FormSection>

                <FormSection title="Σημειώσεις">
                    <textarea
                        className={`${FIELD_INPUT} min-h-28 resize-none`}
                        aria-label="Σημειώσεις"
                        placeholder="Εσωτερικές σημειώσεις..."
                        value={form.notes || ''}
                        onChange={e => setForm({ ...form, notes: e.target.value })}
                    />
                </FormSection>
            </form>
        </MobileSheet>
    );
}
