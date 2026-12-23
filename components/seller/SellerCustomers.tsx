import React, { useState, useMemo, useDeferredValue, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { INTERNAL_CUSTOMER_ID, RETAIL_CUSTOMER_ID } from '../../lib/supabase';
import { isReservedCustomerName } from '../../utils/retailConstants';
import { Customer, VatRegime } from '../../types';
import { Users, UserPlus } from 'lucide-react';
import { useUI } from '../UIProvider';
import CustomerDetailsModal from '../CustomerDetailsModal';
import CreateCustomerModal from '../CreateCustomerModal';
import { normalizedIncludes } from '../../utils/greekSearch';
import { ordersRepository } from '../../features/orders';
import { useCustomers, useOrders } from '../../hooks/api/useOrders';
import { formatCount } from '../../utils/numberFormat';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { HeaderPrimaryButton } from '../DesktopPageHeader';
import { ContactRow, LIST_FRAME } from './ContactList';
import PageHeader, { SearchField } from '../shell/PageHeader';

const PAGE_SIZE = 60;

// Normalize for duplicate check: lowercase, strip accents and spaces
const normalizeStr = (s: string) =>
    s.toLowerCase().replace(/\s+/g, ' ').trim()
        .normalize('NFD').replace(/[̀-ͯ]/g, '');

const nameCollator = new Intl.Collator('el', { sensitivity: 'base' });
const dateFormatter = new Intl.DateTimeFormat('el-GR', { day: '2-digit', month: '2-digit', year: '2-digit' });

const CustomerRow = React.memo<{ customer: Customer; lastOrder?: string; onOpen: (c: Customer) => void }>(({ customer: c, lastOrder, onOpen }) => {
    const isRetail = c.id === RETAIL_CUSTOMER_ID;
    return (
        <ContactRow
            name={c.full_name}
            code={c.customer_code}
            tag={isRetail ? 'Σύστημα' : undefined}
            detail={isRetail ? 'Συλλογικός λογαριασμός· όχι ένα ΑΦΜ/διεύθυνση.' : c.address}
            aside={lastOrder ? `Τελευταία: ${dateFormatter.format(new Date(lastOrder))}` : undefined}
            phone={isRetail ? undefined : c.phone}
            email={isRetail ? undefined : c.email}
            onOpen={() => onOpen(c)}
        />
    );
});
CustomerRow.displayName = 'CustomerRow';

export default function SellerCustomers({ openCustomerId }: { openCustomerId?: string }) {
    const { data: customers } = useCustomers();
    const { data: orders } = useOrders();
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();

    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search.trim());
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
    const [isCreating, setIsCreating] = useState(false);
    const openedFor = useRef<string | undefined>(undefined);
    useEffect(() => {
        const asked = openCustomerId && openedFor.current !== openCustomerId ? customers?.find((c) => c.id === openCustomerId) : undefined;
        if (!asked) return;
        openedFor.current = openCustomerId;
        setSelectedCustomer(asked);
    }, [openCustomerId, customers]);
    const sentinelRef = useRef<HTMLDivElement>(null);

    // Internal orders are an admin concept; sellers never pick that account.
    const sortedCustomers = useMemo(
        () => (customers || []).filter((c) => c.id !== INTERNAL_CUSTOMER_ID).sort((a, b) => nameCollator.compare(a.full_name, b.full_name)),
        [customers],
    );

    const filteredList = useMemo(() => {
        if (!deferredSearch) return sortedCustomers;
        const digits = deferredSearch.replace(/\D/g, '');
        return sortedCustomers.filter((c) =>
            normalizedIncludes(c.full_name, deferredSearch) ||
            (c.phone && (c.phone.includes(deferredSearch) || (digits.length >= 3 && c.phone.replace(/\D/g, '').includes(digits)))) ||
            (c.customer_code && c.customer_code.includes(deferredSearch)) ||
            (c.vat_number && c.vat_number.includes(deferredSearch)) ||
            (c.address && normalizedIncludes(c.address, deferredSearch)),
        );
    }, [sortedCustomers, deferredSearch]);

    useEffect(() => setLimit(PAGE_SIZE), [deferredSearch]);

    // Grow the rendered window as the seller scrolls near the end.
    const hasMore = limit < filteredList.length;
    useEffect(() => {
        const el = sentinelRef.current;
        if (!el || !hasMore) return;
        const io = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) setLimit((prev) => prev + PAGE_SIZE);
        }, { rootMargin: '600px 0px' });
        io.observe(el);
        return () => io.disconnect();
    }, [hasMore, filteredList]);

    const latestOrdersMap = useMemo(() => {
        const map: Record<string, string> = {};
        (orders || []).forEach((o) => {
            const cid = o.customer_id;
            if (cid && (!map[cid] || o.created_at > map[cid])) map[cid] = o.created_at;
        });
        return map;
    }, [orders]);

    const existingNameMatch = (existingName: string, normalized: string) => {
        if (!normalized) return false;
        return normalizeStr(existingName) === normalized;
    };

    const handleCreateCustomer = async (c: Customer) => {
        if (isReservedCustomerName(c.full_name)) {
            showToast(`Το όνομα '${c.full_name.trim()}' είναι δεσμευμένο από το σύστημα.`, 'error');
            return;
        }
        // Duplicate detection
        if (customers) {
            const normalized = normalizeStr(c.full_name);
            const dup = customers.find(existing => {
                if (existingNameMatch(existing.full_name, normalized)) return true;
                if (c.vat_number && existing.vat_number && c.vat_number === existing.vat_number) return true;
                if (c.phone && existing.phone && c.phone.replace(/\D/g, '') === existing.phone.replace(/\D/g, '')) return true;
                return false;
            });
            if (dup) {
                const ok = await confirm({
                    title: 'Πιθανό διπλότυπο',
                    message: `Μοιάζει με υπάρχοντα πελάτη: "${dup.full_name}"${dup.vat_number ? ` (ΑΦΜ: ${dup.vat_number})` : ''}. Θέλετε να συνεχίσετε;`,
                    isDestructive: false,
                    confirmText: 'Ναι, δημιουργία ανεξάρτητα',
                    cancelText: 'Ακύρωση'
                });
                if (!ok) return;
            }
        }
        try {
            await ordersRepository.saveCustomer(c);
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            setSelectedCustomer(null);
            setIsCreating(false);
            showToast('Ο πελάτης δημιουργήθηκε επιτυχώς.', 'success');
        } catch (e) {
            showToast('Σφάλμα δημιουργίας.', 'error');
            throw e;
        }
    };

    const handleUpdateCustomer = async (c: Customer) => {
        try {
            await ordersRepository.updateCustomer(c.id, c);
            queryClient.invalidateQueries({ queryKey: ['customers'] });
            setSelectedCustomer(c);
            showToast('Τα στοιχεία ενημερώθηκαν.', 'success');
        } catch (e) {
            showToast('Σφάλμα ενημέρωσης.', 'error');
            throw e;
        }
    };

    const handleDeleteCustomer = async (id: string) => {
        const yes = await confirm({ title: 'Διαγραφή', message: 'Θέλετε να διαγράψετε οριστικά αυτόν τον πελάτη;', isDestructive: true });
        if (yes) {
            try {
                await ordersRepository.deleteCustomer(id);
                queryClient.invalidateQueries({ queryKey: ['customers'] });
                setSelectedCustomer(null);
                showToast('Διαγράφηκε.', 'success');
            } catch (e) {
                showToast('Σφάλμα διαγραφής.', 'error');
            }
        }
    };

    const openNewCustomer = () => {
        setSelectedCustomer({
            id: crypto.randomUUID(),
            full_name: '',
            phone: '',
            email: '',
            address: '',
            vat_number: '',
            vat_rate: VatRegime.Standard,
            notes: '',
            created_at: new Date().toISOString()
        });
        setIsCreating(true);
    };

    const openCustomer = React.useCallback((c: Customer) => {
        setSelectedCustomer(c);
        setIsCreating(false);
    }, []);

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <PageHeader
                icon={Users}
                title="Πελατολόγιο"
                subtitle={customers ? `${formatCount(sortedCustomers.length, 'πελάτης', 'πελάτες')}` : 'Φόρτωση…'}
                actions={
                    <HeaderPrimaryButton icon={UserPlus} onClick={openNewCustomer} className="max-lg:min-h-11">Νέος πελάτης</HeaderPrimaryButton>
                }
                below={<div className="flex"><SearchField value={search} onChange={setSearch} placeholder="Όνομα, τηλέφωνο, ΑΦΜ, περιοχή…" /></div>}
            />

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
                {!customers ? <IliosLoader variant="section" detail="Πελάτες" /> : null}
                {filteredList.length > 0 && (
                    <div className={LIST_FRAME}>
                        {filteredList.slice(0, limit).map((c) => (
                            <CustomerRow key={c.id} customer={c} lastOrder={latestOrdersMap[c.id]} onOpen={openCustomer} />
                        ))}
                    </div>
                )}
                {hasMore && <div ref={sentinelRef} className="h-10" />}
                {customers && filteredList.length === 0 && (
                    <EmptyState icon={Users} variant="plain" title="Δεν βρέθηκαν πελάτες." />
                )}
            </div>

            {selectedCustomer && !isCreating && orders && (
                <CustomerDetailsModal
                    customer={selectedCustomer}
                    orders={orders}
                    onClose={() => { setSelectedCustomer(null); }}
                    onOpenCustomer={id => { const next = customers?.find(c => c.id === id); if (next) setSelectedCustomer(next); }}
                    onUpdate={handleUpdateCustomer}
                    onDelete={handleDeleteCustomer}
                    onPrintOrder={undefined}
                />
            )}

            {isCreating && selectedCustomer && (
                <CreateCustomerModal
                    draft={selectedCustomer}
                    onSave={handleCreateCustomer}
                    onCancel={() => { setIsCreating(false); setSelectedCustomer(null); }}
                />
            )}
        </div>
    );
}
