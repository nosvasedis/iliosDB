import OrderCustomerName from '../orders/OrderCustomerName';
import { getOrderCustomerName } from '../../utils/orderCustomer';
import { formatNumber } from '../../utils/numberFormat';

import React, { useDeferredValue, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useOrderDetail, useOrdersList } from '../../hooks/api/useOrders';
import { Order, OrderStatus } from '../../types';
import { useAuth } from '../AuthContext';
import { useUI } from '../UIProvider';
import { orderKeys, ordersRepository } from '../../features/orders';
import { ChevronRight, Edit, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import { formatCurrency } from '../../utils/pricingEngine';
import { OrderStatusPill } from '../orders/OrderStatusPill';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import EmptyState from '../ui/EmptyState';
import { Button, DialogFooter, DialogHeader, FilterChip, OVERLAY } from '../ui/kit';
import IliosLoader from '../ui/IliosLoader';
import SpecialCreationNote from '../SpecialCreationNote';
import SkuColorizedText from '../SkuColorizedText';
import { HeaderPrimaryButton } from '../DesktopPageHeader';
import PageHeader, { SearchField } from '../shell/PageHeader';
import { useViewport } from '../shell/viewport';
import { netValueOf } from './sellerHome';
import { isSellerOrder } from './sellerOrderScope';
import { normalizedIncludes } from '../../utils/greekSearch';

interface Props {
    onCreate: () => void;
    onEdit: (o: Order) => void;
    /** Opens on this order, when a row elsewhere led here. */
    openOrderId?: string;
}

type FilterKey = 'all' | OrderStatus;

const FILTER_TABS: Array<{ key: FilterKey; label: string }> = [
    { key: 'all', label: 'Όλες' },
    { key: OrderStatus.Pending, label: 'Εκκρεμείς' },
    { key: OrderStatus.InProduction, label: 'Σε παραγωγή' },
    { key: OrderStatus.Ready, label: 'Έτοιμες' },
    { key: OrderStatus.Delivered, label: 'Παραδόθηκαν' },
];

const dateFormatter = new Intl.DateTimeFormat('el-GR', { day: '2-digit', month: '2-digit', year: '2-digit' });

/** A partly delivered order still has ready pieces to hand over. */
const filterOf = (order: Order): FilterKey => (order.status === OrderStatus.PartiallyDelivered ? OrderStatus.Ready : order.status);
const monthFormatter = new Intl.DateTimeFormat('el-GR', { month: 'long', year: 'numeric' });

const orderCode = (order: Order) => `#${order.id.slice(-8).toUpperCase()}`;
const itemsLabel = (count: number) => `${formatNumber(count)} ${count === 1 ? 'είδος' : 'είδη'}`;

// ─── Order window: sheet on phones, side panel on desktop (loads the lines only when opened) ─
const OrderSheet: React.FC<{ order: Order; onClose: () => void; onEdit: (o: Order) => void; onDelete: (id: string) => Promise<void> }> = ({ order, onClose, onEdit, onDelete }) => {
    const { data: detail, isLoading, isError, refetch } = useOrderDetail(order.id);
    const [isDeleting, setIsDeleting] = useState(false);
    const canEdit = order.status === OrderStatus.Pending;
    const items = detail?.items ?? [];
    useEscapeToClose(onClose, isDeleting);

    return (
        <div className="fixed inset-0 z-70 flex items-end lg:items-stretch lg:justify-end" role="dialog" aria-modal="true" aria-label={`Παραγγελία ${orderCode(order)}`}>
            <button type="button" aria-label="Κλείσιμο" onClick={onClose} disabled={isDeleting} className={`absolute inset-0 ${OVERLAY}`} />
            <div className="relative flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in duration-300 max-lg:slide-in-from-bottom lg:max-h-none lg:w-[480px] lg:rounded-none lg:slide-in-from-right">
                <DialogHeader
                    title={<OrderCustomerName order={order} />}
                    description={<><span className="font-mono">{orderCode(order)}</span> · {dateFormatter.format(new Date(order.created_at))}</>}
                    onClose={onClose}
                    closeDisabled={isDeleting}
                />
                <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
                    <OrderStatusPill status={order.status} />
                    <span className="text-right">
                        <span className="block text-xs text-slate-500">Καθαρή αξία</span>
                        <span className="block text-lg font-semibold leading-tight tabular-nums text-slate-900">{formatCurrency(netValueOf(order))}</span>
                    </span>
                </div>
                <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 ${canEdit ? '' : 'pb-[env(safe-area-inset-bottom)]'}`}>
                    {isLoading ? (
                        <IliosLoader variant="section" detail="Είδη" />
                    ) : isError ? (
                        <EmptyState icon={ShoppingCart} variant="plain" size="compact" title="Δεν φορτώθηκαν τα είδη." action={<Button size="lg" onClick={() => void refetch()}>Δοκιμή ξανά</Button>} />
                    ) : items.length === 0 ? (
                        <EmptyState icon={ShoppingCart} variant="plain" size="compact" title="Χωρίς είδη." />
                    ) : (
                        <ul className="divide-y divide-slate-100">
                            {items.map((item, idx) => (
                                <li key={item.line_id || idx} className="flex items-start justify-between gap-3 py-3">
                                    <div className="min-w-0">
                                        <SkuColorizedText sku={item.sku} suffix={item.variant_suffix || ''} className="block truncate text-[15px]" />
                                        <SpecialCreationNote sku={item.sku} note={item.notes} compact />
                                        <span className="mt-0.5 block text-xs tabular-nums text-slate-500">
                                            {formatNumber(item.quantity)} τεμ.{item.size_info ? ` · ${item.size_info}` : ''}
                                        </span>
                                    </div>
                                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(item.price_at_order * item.quantity)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>
                {canEdit && (
                    <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                        <Button
                            variant="danger-quiet"
                            icon={Trash2}
                            className="min-h-11"
                            onClick={async () => {
                                setIsDeleting(true);
                                try { await onDelete(order.id); } finally { setIsDeleting(false); }
                            }}
                            disabled={isDeleting}
                        >
                            {isDeleting ? 'Διαγραφή…' : 'Διαγραφή'}
                        </Button>
                        <Button variant="primary" icon={Edit} className="min-h-11 flex-1" onClick={() => detail && onEdit(detail)} disabled={!detail || isDeleting}>
                            Επεξεργασία
                        </Button>
                    </DialogFooter>
                )}
            </div>
        </div>
    );
};

// ─── Order row ────────────────────────────────────────────────────────────────
const SellerOrderRow = React.memo<{ order: Order; onOpen: (id: string) => void }>(({ order, onOpen }) => (
    <button
        type="button"
        onClick={() => onOpen(order.id)}
        className="flex min-h-18 w-full items-center gap-3 px-4 py-3 text-left outline-hidden transition-colors hover:bg-slate-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-500 lg:min-h-15 lg:py-2.5"
        style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 72px' }}
    >
        <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-slate-900 lg:text-sm"><OrderCustomerName order={order} /></span>
            <span className="mt-0.5 block truncate text-xs tabular-nums text-slate-500">
                <span className="font-mono">{orderCode(order)}</span> · {dateFormatter.format(new Date(order.created_at))} · {itemsLabel(order.item_count ?? order.items.length)}
            </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-1 lg:flex-row-reverse lg:items-center lg:gap-5">
            <span className="text-right text-[15px] font-semibold tabular-nums text-slate-900 lg:w-28 lg:text-sm">{formatCurrency(netValueOf(order))}</span>
            <OrderStatusPill status={order.status} />
        </span>
        <ChevronRight size={17} className="hidden shrink-0 text-slate-400 sm:block" aria-hidden />
    </button>
));
SellerOrderRow.displayName = 'SellerOrderRow';

// ─── Main Component ───────────────────────────────────────────────────────────
export default function SellerOrders({ onCreate, onEdit, openOrderId }: Props) {
    const { user, profile } = useAuth();
    const { confirm, showToast } = useUI();
    const { hasRail } = useViewport();
    const queryClient = useQueryClient();
    const { data: orders, isLoading } = useOrdersList();
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search.trim());
    const [activeFilter, setActiveFilter] = useState<FilterKey>('all');
    const [openId, setOpenId] = useState<string | null>(openOrderId ?? null);

    const handleDeleteOrder = React.useCallback(async (id: string) => {
        const yes = await confirm({ title: 'Διαγραφή Παραγγελίας', message: 'Θέλετε να διαγράψετε οριστικά αυτή την παραγγελία;', isDestructive: true });
        if (!yes) return;
        try {
            await ordersRepository.deleteOrder(id);
            queryClient.invalidateQueries({ queryKey: orderKeys.all });
            showToast('Η παραγγελία διαγράφηκε.', 'success');
        } catch (e) {
            showToast('Σφάλμα διαγραφής.', 'error');
        }
    }, [confirm, queryClient, showToast]);

    const sellerId = profile?.id ?? user?.id;
    const sellerEmail = user?.email ?? '';
    const sellerFullName = profile?.full_name ?? '';
    const myOrders = useMemo(
        () => (orders || []).filter((o) => isSellerOrder(o, { id: sellerId, email: sellerEmail, fullName: sellerFullName })),
        [orders, sellerId, sellerEmail, sellerFullName],
    );

    const counts = useMemo(() => {
        const map = new Map<FilterKey, number>([['all', myOrders.length]]);
        myOrders.forEach((o) => map.set(filterOf(o), (map.get(filterOf(o)) || 0) + 1));
        return map;
    }, [myOrders]);

    const filteredOrders = useMemo(() => myOrders.filter((o) => {
        if (activeFilter !== 'all' && filterOf(o) !== activeFilter) return false;
        if (!deferredSearch) return true;
        return normalizedIncludes(`${getOrderCustomerName(o)} ${o.customer_name} ${o.id}`, deferredSearch.replace(/^#/, ''));
    }), [myOrders, activeFilter, deferredSearch]);

    const months = useMemo(() => {
        const groups: Array<{ label: string; orders: Order[] }> = [];
        filteredOrders.forEach((order) => {
            const label = monthFormatter.format(new Date(order.created_at));
            const latest = groups[groups.length - 1];
            if (latest?.label === label) latest.orders.push(order);
            else groups.push({ label, orders: [order] });
        });
        return groups;
    }, [filteredOrders]);

    if (isLoading) return <IliosLoader withHeader variant="section" detail="Παραγγελίες" className="h-full" />;

    // Looked up by id, so the window closes by itself once the order is deleted.
    const openOrder = openId ? myOrders.find((o) => o.id === openId) : undefined;

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <PageHeader
                icon={ShoppingCart}
                title="Οι παραγγελίες μου"
                subtitle={`${formatNumber(myOrders.length)} συνολικά`}
                // On phones the bottom bar always carries this action.
                actions={hasRail ? <HeaderPrimaryButton icon={Plus} onClick={onCreate} className="max-lg:min-h-11">Νέα παραγγελία</HeaderPrimaryButton> : undefined}
                below={
                    <div className="flex flex-col gap-2 xl:flex-row xl:items-center xl:gap-3">
                        <div className="flex min-w-0 flex-1"><SearchField value={search} onChange={setSearch} placeholder="Πελάτης ή κωδικός παραγγελίας…" /></div>
                        <div role="group" aria-label="Κατάσταση παραγγελίας" className="-mx-3 flex gap-1.5 overflow-x-auto px-3 ilios-no-scrollbar min-[400px]:-mx-4 min-[400px]:px-4 lg:mx-0 lg:px-0">
                            {FILTER_TABS.filter((tab) => tab.key === 'all' || tab.key === activeFilter || counts.get(tab.key)).map((tab) => (
                                <FilterChip key={tab.key} active={activeFilter === tab.key} onClick={() => setActiveFilter(tab.key)} count={counts.get(tab.key) || 0} className="max-lg:min-h-11 max-lg:px-3.5">
                                    {tab.label}
                                </FilterChip>
                            ))}
                        </div>
                    </div>
                }
            />

            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain custom-scrollbar">
                {filteredOrders.length > 0 ? (
                    <div className="space-y-6 px-3 pb-8 pt-4 min-[400px]:px-4 lg:px-0">
                        {months.map((month) => (
                            <section key={month.label} aria-label={month.label}>
                                <div className="mb-2 flex items-baseline justify-between gap-3 px-1">
                                    <h2 className="font-display text-base font-bold text-slate-900 first-letter:uppercase">{month.label}</h2>
                                    <span className="text-sm tabular-nums text-slate-500">{formatCurrency(month.orders.reduce((sum, order) => sum + (order.status === OrderStatus.Cancelled ? 0 : netValueOf(order)), 0))} καθαρά</span>
                                </div>
                                <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white">
                                    {month.orders.map((order) => <SellerOrderRow key={order.id} order={order} onOpen={setOpenId} />)}
                                </div>
                            </section>
                        ))}
                    </div>
                ) : (
                    <EmptyState
                        icon={ShoppingCart}
                        variant="plain"
                        title="Δεν βρέθηκαν παραγγελίες."
                        action={myOrders.length === 0 ? <Button variant="primary" size="lg" icon={Plus} onClick={onCreate}>Δημιουργία πρώτης παραγγελίας</Button> : undefined}
                    />
                )}
            </div>

            {openOrder && <OrderSheet key={openOrder.id} order={openOrder} onClose={() => setOpenId(null)} onEdit={onEdit} onDelete={handleDeleteOrder} />}
        </div>
    );
}
