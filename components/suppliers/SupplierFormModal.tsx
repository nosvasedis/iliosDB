import Spinner from '../ui/Spinner';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Check, ImagePlus, Store } from 'lucide-react';
import { useUI } from '../UIProvider';
import { uploadSupplierLogo } from '../../features/suppliers/supplierLogo';
import { PARTY_KIND_META } from '../finance/financeUi';
import type { FinancePartyKind } from '../../features/finance/types';
import type { Supplier } from '../../types';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, FilterChip, INPUT, OVERLAY, SegmentedControl } from '../ui/kit';
import { SupplierAvatar } from './SupplierCard';
import { isValidEmail } from './supplierUi';

interface Props {
    initial: Partial<Supplier>;
    existingSuppliers: Supplier[];
    onClose: () => void;
    onSave: (supplier: Partial<Supplier>) => Promise<void>;
}

/** A titled group of the form; groups are separated by a line, not by boxes. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <section className="space-y-4 border-t border-slate-100 pt-5 first:border-t-0 first:pt-0">
            <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
            {children}
        </section>
    );
}

export default function SupplierFormModal({ initial, existingSuppliers, onClose, onSave }: Props) {
    const [form, setForm] = useState<Partial<Supplier>>(initial);
    const [isSaving, setIsSaving] = useState(false);
    const [triedSave, setTriedSave] = useState(false);
    const isNew = !initial.id;

    useRestartDraft('Στοιχεία προμηθευτή', form, { identity: initial.id, busy: isSaving });
    useEscapeToClose(onClose, isSaving);

    const { showToast } = useUI();
    const [uploadingLogo, setUploadingLogo] = useState(false);
    const handleLogo = async (file: File | undefined) => {
        if (!file) return;
        setUploadingLogo(true);
        try {
            const logo_url = await uploadSupplierLogo(file);
            setForm((previous) => ({ ...previous, logo_url }));
        } catch (error) {
            showToast((error as Error).message, 'error');
        } finally {
            setUploadingLogo(false);
        }
    };

    const set = (field: keyof Supplier) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        setForm((previous) => ({ ...previous, [field]: event.target.value }));

    const name = (form.name || '').trim();
    const email = (form.email || '').trim();
    const nameMissing = !name;
    const emailInvalid = !!email && !isValidEmail(email);
    const duplicate = useMemo(
        () => name && existingSuppliers.find((supplier) => supplier.id !== initial.id && supplier.name.trim().toLowerCase() === name.toLowerCase()),
        [existingSuppliers, initial.id, name],
    );

    const submit = async () => {
        setTriedSave(true);
        if (nameMissing || emailInvalid) return;
        setIsSaving(true);
        try {
            const cleaned: Partial<Supplier> = { ...form };
            (['name', 'contact_person', 'phone', 'email', 'address', 'notes', 'vat_number', 'iban', 'website'] as const).forEach((key) => {
                const value = cleaned[key];
                if (typeof value === 'string') cleaned[key] = value.trim();
            });
            await onSave(cleaned);
        } finally {
            setIsSaving(false);
        }
    };

    const onKeyDown = (event: React.KeyboardEvent) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
            event.preventDefault();
            submit();
        }
    };

    return (
        <div className={`fixed inset-0 z-150 flex items-center justify-center p-4 ${OVERLAY}`} onMouseDown={(event) => { if (event.target === event.currentTarget && !isSaving) onClose(); }}>
            <div role="dialog" aria-modal="true" aria-labelledby="supplier-form-title" onKeyDown={onKeyDown} className={`${DIALOG} w-full max-w-2xl`}>
                <DialogHeader
                    titleId="supplier-form-title"
                    icon={Store}
                    title={isNew ? 'Νέος προμηθευτής' : 'Επεξεργασία προμηθευτή'}
                    description={name || 'Χωρίς επωνυμία'}
                    onClose={onClose}
                    closeDisabled={isSaving}
                />

                <div className="flex-1 space-y-5 overflow-y-auto p-5 custom-scrollbar">
                    <Group title="Ταυτότητα">
                        <Field
                            label="Επωνυμία *"
                            error={triedSave && nameMissing ? 'Η επωνυμία είναι υποχρεωτική.' : null}
                            hint={duplicate ? <span className="flex items-center gap-1 font-medium text-amber-800"><AlertTriangle size={13} aria-hidden="true" /> Υπάρχει ήδη προμηθευτής με αυτή την επωνυμία.</span> : null}
                        >
                            <input autoFocus aria-invalid={triedSave && nameMissing} value={form.name || ''} onChange={set('name')} placeholder="π.χ. Υλικά ΕΠΕ" className={`${INPUT} font-semibold ${triedSave && nameMissing ? 'border-red-400!' : ''}`} />
                        </Field>
                        <div>
                            <span className="mb-1.5 block text-xs font-semibold text-slate-600">Τύπος</span>
                            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Τύπος">
                                {(Object.keys(PARTY_KIND_META) as FinancePartyKind[]).map((kind) => (
                                    <FilterChip key={kind} icon={PARTY_KIND_META[kind].icon} active={(form.kind || 'supplier') === kind} onClick={() => setForm((previous) => ({ ...previous, kind }))}>
                                        {PARTY_KIND_META[kind].label}
                                    </FilterChip>
                                ))}
                            </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-4">
                            <div className="flex items-center gap-3">
                                {name || form.logo_url ? <SupplierAvatar name={name || '?'} logoUrl={form.logo_url} /> : (
                                    <div className="grid h-11 w-11 place-items-center rounded-xl border border-dashed border-slate-300 text-slate-400"><Store size={20} aria-hidden="true" /></div>
                                )}
                                <label className="relative inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15 hover:border-slate-300 hover:bg-slate-50">
                                    {uploadingLogo ? <Spinner size={16} /> : <ImagePlus size={16} aria-hidden="true" />} {form.logo_url ? 'Αλλαγή λογότυπου' : 'Λογότυπο'}
                                    <input type="file" accept="image/*,.svg" className="sr-only" onChange={(event) => { handleLogo(event.target.files?.[0]); event.target.value = ''; }} />
                                </label>
                                {form.logo_url && <Button variant="danger-quiet" onClick={() => setForm((previous) => ({ ...previous, logo_url: null }))}>Αφαίρεση</Button>}
                            </div>
                            <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
                                <input type="checkbox" checked={form.is_active !== false} onChange={(event) => setForm((previous) => ({ ...previous, is_active: event.target.checked }))} className="h-4 w-4 accent-ink" />
                                Ενεργός συνεργάτης
                            </label>
                        </div>
                    </Group>

                    <Group title="Επικοινωνία">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="Υπεύθυνος επικοινωνίας">
                                <input value={form.contact_person || ''} onChange={set('contact_person')} placeholder="Ονοματεπώνυμο" className={INPUT} />
                            </Field>
                            <Field label="Τηλέφωνο">
                                <input type="tel" value={form.phone || ''} onChange={set('phone')} placeholder="+30 ..." className={INPUT} />
                            </Field>
                            <Field label="Ηλ. ταχυδρομείο" error={emailInvalid && (triedSave || email.length > 4) ? 'Μη έγκυρη διεύθυνση.' : null}>
                                <input type="email" aria-invalid={emailInvalid && triedSave} value={form.email || ''} onChange={set('email')} placeholder="info@..." className={`${INPUT} ${emailInvalid && triedSave ? 'border-red-400!' : ''}`} />
                            </Field>
                            <Field label="Ιστότοπος">
                                <input type="url" value={form.website || ''} onChange={set('website')} placeholder="https://..." className={INPUT} />
                            </Field>
                        </div>
                        <Field label="Διεύθυνση">
                            <input value={form.address || ''} onChange={set('address')} placeholder="Οδός, Πόλη, ΤΚ, Χώρα" className={INPUT} />
                        </Field>
                    </Group>

                    <Group title="Οικονομικά">
                        <div className="grid gap-4 sm:grid-cols-2">
                            <Field label="ΑΦΜ">
                                <input value={form.vat_number || ''} onChange={set('vat_number')} placeholder="123456789" className={`${INPUT} tabular-nums`} />
                            </Field>
                            <Field label="IBAN">
                                <input value={form.iban || ''} onChange={set('iban')} placeholder="GR.." className={`${INPUT} tabular-nums`} />
                            </Field>
                            <Field label="Ημέρες πίστωσης">
                                <input type="number" min={0} value={form.payment_terms_days ?? ''} onChange={(event) => setForm((previous) => ({ ...previous, payment_terms_days: event.target.value === '' ? null : Math.max(0, Number(event.target.value)) }))} placeholder="π.χ. 30" className={`${INPUT} tabular-nums`} />
                            </Field>
                            <div>
                                <span className="mb-1.5 block text-xs font-semibold text-slate-600">Συνήθως πληρώνεται</span>
                                <SegmentedControl<'' | 'T' | 'X'>
                                    label="Συνήθως πληρώνεται"
                                    value={(form.default_billing || '') as '' | 'T' | 'X'}
                                    onChange={(value) => setForm((previous) => ({ ...previous, default_billing: (value || null) as Supplier['default_billing'] }))}
                                    options={[
                                        { value: '', label: 'Αδιάφορο' },
                                        { value: 'T', label: 'Τ · τιμολόγιο' },
                                        { value: 'X', label: 'Χ · μετρητά' },
                                    ]}
                                />
                            </div>
                        </div>
                    </Group>

                    <Group title="Σημειώσεις">
                        <textarea aria-label="Σημειώσεις" value={form.notes || ''} onChange={set('notes')} rows={4} placeholder="Όροι πληρωμής, χρόνοι παράδοσης, ελάχιστες ποσότητες..." className={`${INPUT} resize-none leading-relaxed`} />
                    </Group>
                </div>

                <DialogFooter>
                    <span className="mr-auto hidden text-xs text-slate-500 sm:block">Ctrl + Enter για αποθήκευση</span>
                    <Button onClick={onClose} disabled={isSaving}>Άκυρο</Button>
                    <Button variant="primary" onClick={submit} disabled={isSaving}>
                        {isSaving ? <Spinner size={16} /> : <Check size={16} aria-hidden="true" />}
                        {isNew ? 'Δημιουργία' : 'Αποθήκευση'}
                    </Button>
                </DialogFooter>
            </div>
        </div>
    );
}
