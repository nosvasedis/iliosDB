import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { INTERNAL_CUSTOMER_ID } from '../../utils/retailConstants';

import React, { useState, useMemo, useDeferredValue } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/supabase';
import { Plus, Save, Trash2, Users } from 'lucide-react';
import { useUI } from '../UIProvider';
import { normalizedIncludes } from '../../utils/greekSearch';
import { ordersRepository } from '../../features/orders';
import { useCustomers } from '../../hooks/api/useOrders';
import { useSuppliers } from '../../hooks/api/useSuppliers';
import { useConsignmentData } from '../../hooks/api/useConsignments';
import { useRepairData } from '../../hooks/api/useRepairs';
import { buildConsignmentAccounts, bundleConsignments } from '../../features/consignments';
import { isRepairClosed } from '../../features/repairs';
import { customerPhones, withCustomerPhones } from '../../features/customers/customerPhones';
import { formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import type { EmployeePage } from '../../surfaces/pageIds';
import ContactSheet, { contactNumbers, type ContactRecords } from './ContactSheet';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import EmptyState from '../ui/EmptyState';
import { Button, DialogFooter, DialogHeader, Field, INPUT, OVERLAY, PageTabs } from '../ui/kit';
import { ContactRow, LIST_FRAME } from '../seller/ContactList';
import { HeaderPrimaryButton } from '../DesktopPageHeader';
import PageHeader, { SearchField } from '../shell/PageHeader';
import { useIncrementalList } from '../shell/useIncrementalList';

const nameCollator = new Intl.Collator('el', { sensitivity: 'base' });
/** 44px and 16px text on touch screens, else iOS zooms into the field. */
const FORM_INPUT = `${INPUT} max-lg:min-h-11 max-lg:text-base`;

interface Props {
    onNavigate: (page: EmployeePage) => void;
}

export default function EmployeeCustomers({ onNavigate }: Props) {
    const { data: customers } = useCustomers();
    const { data: suppliers } = useSuppliers();
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    
    const [tab, setTab] = useState<'customers' | 'suppliers'>('customers');
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    
    const [openId, setOpenId] = useState<string | null>(null);
    const { data: consignmentData } = useConsignmentData(true);
    const { data: repairData } = useRepairData(true);
    /** What each customer holds or has left with us, in words. */
    const recordsByCustomer = useMemo(() => {
        const map = new Map<string, ContactRecords>();
        buildConsignmentAccounts(bundleConsignments(consignmentData)).forEach((account) => {
            const parts = [
                account.pieces > 0 ? `Κρατά ${formatNumber(account.pieces)} τεμ. αξίας ${formatCurrency(account.value)}` : '',
                account.due > 0 ? `οφείλει ${formatCurrency(account.due)}` : '',
            ].filter(Boolean);
            if (parts.length) map.set(account.customerId, { consignment: parts.join(' · ') });
        });
        const openRepairs = new Map<string, number>();
        (repairData?.repairItems || []).forEach((item) => {
            if (!item.is_archived && !isRepairClosed(item)) openRepairs.set(item.customer_id, (openRepairs.get(item.customer_id) || 0) + 1);
        });
        openRepairs.forEach((count, id) => map.set(id, { ...map.get(id), repairs: `${formatNumber(count)} ${count === 1 ? 'ανοιχτή επισκευή' : 'ανοιχτές επισκευές'}` }));
        return map;
    }, [consignmentData, repairData]);

    // Edit/Create State
    const [isEditing, setIsEditing] = useState(false);
    const [editType, setEditType] = useState<'customer' | 'supplier'>('customer');
    const [editData, setEditData] = useState<any>(null); // Polymorphic object
    const { dirty } = useRestartDraft('Στοιχεία επαφής', editData, { enabled: isEditing, identity: editData?.id });
    const [isSaving, setIsSaving] = useState(false);

    const customerCount = useMemo(() => (customers || []).filter((c) => c.id !== INTERNAL_CUSTOMER_ID).length, [customers]);

    const filteredList = useMemo(() => {
        const q = deferredSearch.trim();
        if (tab === 'customers') {
            if (!customers) return [];
            return customers.filter(c => c.id !== INTERNAL_CUSTOMER_ID).filter(c =>
                !q || normalizedIncludes(c.full_name, q) ||
                (c.phone && c.phone.includes(q))
            ).sort((a, b) => nameCollator.compare(a.full_name, b.full_name));
        } else {
            if (!suppliers) return [];
            const lower = q.toLowerCase();
            return suppliers.filter(s =>
                !lower || s.name.toLowerCase().includes(lower) ||
                s.contact_person?.toLowerCase().includes(lower)
            ).sort((a, b) => nameCollator.compare(a.name, b.name));
        }
    }, [customers, suppliers, tab, deferredSearch]);

    const openContact = openId ? (tab === 'customers' ? customers : suppliers)?.find((item) => item.id === openId) : undefined;
    const { visible, hasMore, sentinelRef } = useIncrementalList<any>(filteredList, `${tab}|${deferredSearch}`);

    const handleCreate = () => {
        setEditType(tab === 'customers' ? 'customer' : 'supplier');
        setEditData(tab === 'customers' ? { full_name: '', mobile_phone: '', landline_phone: '', email: '', address: '', vat_number: '', notes: '' } : { name: '', contact_person: '', phone: '', email: '', address: '', notes: '' });
        setIsEditing(true);
    };

    const handleEdit = (item: any) => {
        setEditType(tab === 'customers' ? 'customer' : 'supplier');
        // The labelled numbers are what the rest of the app reads; editing only `phone` left them behind.
        setEditData(tab === 'customers' ? { ...item, ...customerPhones(item) } : { ...item });
        setOpenId(null);
        setIsEditing(true);
    };

    const handleSave = async () => {
        if (editType === 'customer' && !editData.full_name) { showToast('Το όνομα είναι υποχρεωτικό', 'error'); return; }
        if (editType === 'supplier' && !editData.name) { showToast('Η επωνυμία είναι υποχρεωτική', 'error'); return; }

        setIsSaving(true);
        try {
            if (editType === 'customer') {
                if (editData.id) await ordersRepository.updateCustomer(editData.id, withCustomerPhones(editData));
                else await ordersRepository.saveCustomer(editData);
                queryClient.invalidateQueries({ queryKey: ['customers'] });
            } else {
                await api.saveSupplier(editData);
                queryClient.invalidateQueries({ queryKey: ['suppliers'] });
            }
            setIsEditing(false);
            showToast("Αποθηκεύτηκε επιτυχώς.", "success");
        } catch (e) {
            showToast("Σφάλμα αποθήκευσης.", "error");
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async () => {
        if (!editData.id) return;
        if (await confirm({ title: 'Διαγραφή', message: 'Είστε σίγουροι;', isDestructive: true })) {
            try {
                if (editType === 'customer') await ordersRepository.deleteCustomer(editData.id);
                else await api.deleteSupplier(editData.id);
                
                queryClient.invalidateQueries({ queryKey: [editType === 'customer' ? 'customers' : 'suppliers'] });
                setIsEditing(false);
                showToast("Διαγράφηκε.", "success");
            } catch (e) {
                showToast("Σφάλμα διαγραφής.", "error");
            }
        }
    };

    const closeEditor = async () => {
        if (dirty && !(await confirm({
            title: 'Απόρριψη αλλαγών;',
            message: 'Τα στοιχεία που συμπληρώσατε δεν έχουν αποθηκευτεί.',
            confirmText: 'Απόρριψη',
            cancelText: 'Συνέχεια συμπλήρωσης',
            isDestructive: true,
        }))) return;
        setIsEditing(false);
    };
    useEscapeToClose(() => { void closeEditor(); }, !isEditing || isSaving);

    const setField = (key: string, value: string) => setEditData({ ...editData, [key]: value });
    const nameKey = editType === 'customer' ? 'full_name' : 'name';
    const editorTitle = editData?.id
        ? (editType === 'customer' ? 'Επεξεργασία πελάτη' : 'Επεξεργασία προμηθευτή')
        : (editType === 'customer' ? 'Νέος πελάτης' : 'Νέος προμηθευτής');

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <PageHeader
                icon={Users}
                title="Επαφές"
                actions={
                    <HeaderPrimaryButton icon={Plus} onClick={handleCreate} className="max-lg:min-h-11">{tab === 'customers' ? 'Νέος πελάτης' : 'Νέος προμηθευτής'}</HeaderPrimaryButton>
                }
                below={
                    <>
                        <PageTabs<"customers" | "suppliers">
                            label="Είδος επαφής"
                            value={tab}
                            onChange={setTab}
                            options={[
                                { value: 'customers', label: 'Πελάτες', count: customerCount },
                                { value: 'suppliers', label: 'Προμηθευτές', count: suppliers?.length || 0 },
                            ]}
                        />
                        <div className="mt-3 flex"><SearchField value={search} onChange={setSearch} placeholder={tab === 'customers' ? 'Όνομα ή τηλέφωνο…' : 'Επωνυμία ή υπεύθυνος…'} /></div>
                    </>
                }
            />

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
                {filteredList.length > 0 ? (
                    <div className={LIST_FRAME}>
                        {visible.map((item: any) => (
                            <ContactRow
                                key={item.id}
                                name={item.full_name || item.name || ''}
                                detail={[item.contact_person, item.address || item.phone].filter(Boolean).join(' · ')}
                                aside={tab === 'customers' ? [recordsByCustomer.get(item.id)?.consignment && 'Παρακαταθήκη', recordsByCustomer.get(item.id)?.repairs && 'Επισκευή'].filter(Boolean).join(' · ') : undefined}
                                phone={contactNumbers(item, tab === 'customers' ? 'customer' : 'supplier').join(' / ')}
                                email={item.email}
                                onOpen={() => setOpenId(item.id)}
                            />
                        ))}
                    </div>
                ) : (
                    <EmptyState icon={Users} variant="plain" title={(tab === 'customers' ? customers : suppliers) ? 'Δεν βρέθηκαν αποτελέσματα.' : 'Φόρτωση…'} />
                )}
                {hasMore && <div ref={sentinelRef} className="h-10" />}
            </div>

            {openContact && !isEditing && (
                <ContactSheet
                    contact={openContact}
                    kind={tab === 'customers' ? 'customer' : 'supplier'}
                    records={tab === 'customers' ? recordsByCustomer.get(openContact.id) : undefined}
                    onNavigate={onNavigate}
                    onEdit={() => handleEdit(openContact)}
                    onClose={() => setOpenId(null)}
                />
            )}

            {isEditing && (
                <div className="fixed inset-0 z-80 flex items-end justify-center sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label={editorTitle}>
                    <button type="button" aria-label="Κλείσιμο" tabIndex={-1} onClick={() => void closeEditor()} disabled={isSaving} className={`absolute inset-0 ${OVERLAY}`} />
                    <div className="relative flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in slide-in-from-bottom-4 fade-in duration-200 sm:rounded-3xl">
                        <DialogHeader title={editorTitle} onClose={() => void closeEditor()} closeDisabled={isSaving} />
                        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5">
                            <Field label={editType === 'customer' ? 'Ονοματεπώνυμο / Επωνυμία *' : 'Επωνυμία *'}>
                                <input value={editData[nameKey]} onChange={e => setField(nameKey, e.target.value)} className={FORM_INPUT} />
                            </Field>
                            {editType === 'supplier' && (
                                <Field label="Υπεύθυνος επικοινωνίας">
                                    <input value={editData.contact_person || ''} onChange={e => setField('contact_person', e.target.value)} className={FORM_INPUT} />
                                </Field>
                            )}
                            <div className="grid gap-4 sm:grid-cols-2">
                                {editType === 'customer' ? (
                                    <>
                                        <Field label="Κινητό">
                                            <input type="tel" value={editData.mobile_phone || ''} onChange={e => setField('mobile_phone', e.target.value)} className={FORM_INPUT} />
                                        </Field>
                                        <Field label="Σταθερό">
                                            <input type="tel" value={editData.landline_phone || ''} onChange={e => setField('landline_phone', e.target.value)} className={FORM_INPUT} />
                                        </Field>
                                        {editData.phone_unclassified ? (
                                            <Field label="Άλλο τηλέφωνο">
                                                <input type="tel" value={editData.phone_unclassified || ''} onChange={e => setField('phone_unclassified', e.target.value)} className={FORM_INPUT} />
                                            </Field>
                                        ) : null}
                                    </>
                                ) : (
                                    <Field label="Τηλέφωνο">
                                        <input type="tel" value={editData.phone || ''} onChange={e => setField('phone', e.target.value)} className={FORM_INPUT} />
                                    </Field>
                                )}
                                <Field label="Ηλ. ταχυδρομείο">
                                    <input inputMode="email" autoCapitalize="none" value={editData.email || ''} onChange={e => setField('email', e.target.value)} className={FORM_INPUT} />
                                </Field>
                            </div>
                            <Field label="Διεύθυνση">
                                <input value={editData.address || ''} onChange={e => setField('address', e.target.value)} className={FORM_INPUT} />
                            </Field>
                            {editType === 'customer' && (
                                <Field label="ΑΦΜ">
                                    <input inputMode="numeric" value={editData.vat_number || ''} onChange={e => setField('vat_number', e.target.value)} className={FORM_INPUT} />
                                </Field>
                            )}
                            <Field label="Σημειώσεις">
                                <textarea rows={3} value={editData.notes || ''} onChange={e => setField('notes', e.target.value)} className={`${FORM_INPUT} resize-none`} />
                            </Field>
                        </div>
                        <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                            {editData.id && (
                                <Button variant="danger-quiet" icon={Trash2} onClick={handleDelete} disabled={isSaving} className="mr-auto min-h-11">Διαγραφή</Button>
                            )}
                            <Button variant="primary" icon={Save} onClick={handleSave} disabled={isSaving} className="min-h-11 max-sm:flex-1">
                                {isSaving ? 'Αποθήκευση…' : 'Αποθήκευση'}
                            </Button>
                        </DialogFooter>
                    </div>
                </div>
            )}
        </div>
    );
}
