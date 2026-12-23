import React from 'react';
import { HandHeart, Mail, MapPin, Pencil, Phone, Wrench } from 'lucide-react';
import type { Customer, Supplier } from '../../types';
import type { EmployeePage } from '../../surfaces/pageIds';
import { customerPhones } from '../../features/customers/customerPhones';
import { DrawerSection, RecordDrawer } from '../records/recordUi';
import { Button } from '../ui/kit';

/** What the store keeps for a customer right now. */
export interface ContactRecords {
    consignment?: string;
    repairs?: string;
}

interface Props {
    contact: Customer | Supplier;
    kind: 'customer' | 'supplier';
    records?: ContactRecords;
    onNavigate: (page: EmployeePage) => void;
    onEdit: () => void;
    onClose: () => void;
}

const LINK = 'flex min-h-12 w-full items-center gap-3 rounded-xl px-2 -mx-2 text-left text-sm font-medium text-slate-900 outline-hidden transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-laurel-500';

/** The numbers of a contact, one by one, so each can be called. */
export function contactNumbers(contact: Customer | Supplier, kind: 'customer' | 'supplier'): string[] {
    const all = kind === 'customer'
        ? Object.values(customerPhones(contact as Customer)).filter(Boolean).join(' / ')
        : contact.phone || '';
    return [...new Set(all.split(/[,;/\n]+/).map((part) => part.trim()).filter(Boolean))];
}

export const dialable = (phone: string) => phone.replace(/\([^)]*\)/g, '').replace(/[^\d+]/g, '');

export default function ContactSheet({ contact, kind, records, onNavigate, onEdit, onClose }: Props) {
    const customer = kind === 'customer' ? (contact as Customer) : null;
    const supplier = kind === 'supplier' ? (contact as Supplier) : null;
    const numbers = contactNumbers(contact, kind);
    const reachable = numbers.length > 0 || contact.email || contact.address;

    return (
        <RecordDrawer
            eyebrow={customer ? 'Πελάτης' : 'Προμηθευτής'}
            title={customer?.full_name || supplier?.name || ''}
            subtitle={supplier?.contact_person || (customer?.vat_number ? `ΑΦΜ ${customer.vat_number}` : undefined)}
            onClose={onClose}
            footer={<Button icon={Pencil} onClick={onEdit} className="min-h-11">Επεξεργασία στοιχείων</Button>}
        >
            <DrawerSection title="Επικοινωνία">
                {reachable ? (
                    <div>
                        {numbers.map((phone) => (
                            <a key={phone} href={`tel:${dialable(phone)}`} className={`${LINK} tabular-nums`}><Phone size={18} className="shrink-0 text-slate-500" aria-hidden />{phone}</a>
                        ))}
                        {contact.email && <a href={`mailto:${contact.email}`} className={`${LINK} break-all`}><Mail size={18} className="shrink-0 text-slate-500" aria-hidden />{contact.email}</a>}
                        {contact.address && (
                            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(contact.address)}`} target="_blank" rel="noreferrer" className={LINK}>
                                <MapPin size={18} className="shrink-0 text-slate-500" aria-hidden />{contact.address}
                            </a>
                        )}
                    </div>
                ) : <p className="text-sm text-slate-500">Δεν υπάρχουν στοιχεία επικοινωνίας.</p>}
            </DrawerSection>
            {(records?.consignment || records?.repairs) && (
                <DrawerSection title="Σε εξέλιξη">
                    {records.consignment && <button type="button" onClick={() => onNavigate('consignments')} className={LINK}><HandHeart size={18} className="shrink-0 text-slate-500" aria-hidden />{records.consignment}</button>}
                    {records.repairs && <button type="button" onClick={() => onNavigate('repairs')} className={LINK}><Wrench size={18} className="shrink-0 text-slate-500" aria-hidden />{records.repairs}</button>}
                </DrawerSection>
            )}
            {contact.notes && <DrawerSection title="Σημειώσεις"><p className="whitespace-pre-line text-sm text-slate-700">{contact.notes}</p></DrawerSection>}
        </RecordDrawer>
    );
}
