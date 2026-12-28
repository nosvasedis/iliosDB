import OrderCustomerName from '../orders/OrderCustomerName';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { formatOrderId } from '../../utils/orderUtils';
import React, { useMemo, useState } from 'react';
import { Product, GlobalSettings, OrderStatus } from '../../types';
import { CheckCircle, ChevronRight, Eye, EyeOff, Factory, Package, Plus, ScanBarcode, ScrollText, Settings, Users, type LucideIcon } from 'lucide-react';
import MobileScreenHeader from './MobileScreenHeader';
import { formatCurrency } from '../../utils/pricingEngine';
import { useQuery } from '@tanstack/react-query';
import { useOrdersWithItems } from '../../hooks/api/useOrders';
import { productionKeys, productionRepository } from '../../features/production';
import BrandMark from '../ui/BrandMark';
import { useAuth } from '../AuthContext';
import { OrderStatusPill } from '../orders/OrderStatusPill';
import EmptyState from '../ui/EmptyState';
import { Button, MetricStrip } from '../ui/kit';
import { useFinanceAnalytics } from '../../hooks/api/useFinanceAnalytics';
import { useTodayTasks } from '../../hooks/useTodayTasks';
import type { OpenRequest } from '../../features/navigation/openRequest';
import { TodayPanel } from '../dashboard/TodayPanel';
import SilverMarketPanel from '../silverMarket/SilverMarketPanel';

interface Props {
    products: Product[];
    settings: GlobalSettings;
    onNavigate?: (page: string) => void;
    /** Opens the page and, on it, the very thing the line is about. */
    onOpen?: (page: string, request: OpenRequest) => void;
}

/** Pages that are one tap away; the main action has its own button above them. */
const QUICK_LINKS: Array<{ page: string; label: string; icon: LucideIcon }> = [
    { page: 'inventory', label: 'Σάρωση αποθέματος', icon: ScanBarcode },
    { page: 'production', label: 'Παραγωγή', icon: Factory },
    { page: 'registry', label: 'Προϊόντα', icon: Package },
    { page: 'customers', label: 'Πελάτες', icon: Users },
    { page: 'pricelist', label: 'Κατάλογος', icon: ScrollText },
    { page: 'settings', label: 'Ρυθμίσεις', icon: Settings },
];

/** An amount that stays blurred until it is tapped (shared screen, customer next to you). */
const PrivateAmount = ({ value, visible }: { value: number; visible: boolean }) => (
    <span className="flex items-center gap-2">
        <span className={visible ? '' : 'select-none blur-[7px]'} aria-label={visible ? undefined : 'Κρυφό ποσό'}>{formatCurrency(value)}</span>
        {visible ? <EyeOff size={16} className="shrink-0 text-slate-400" aria-hidden /> : <Eye size={16} className="shrink-0 text-slate-400" aria-hidden />}
    </span>
);

export default function MobileDashboard({ products, settings, onNavigate, onOpen }: Props) {
    const { data: orders } = useOrdersWithItems();
    const { data: batches } = useQuery({
        queryKey: productionKeys.batches(),
        queryFn: productionRepository.getProductionBatches,
    });
    const { analytics: financeStats } = useFinanceAnalytics({
        products,
        settings,
        period: { mode: 'current_year' },
    });
    const { tasks, timing, isLoading: tasksLoading } = useTodayTasks();
    const { profile } = useAuth();
    const [showPendingRevenue, setShowPendingRevenue] = useState(false);
    const [showYearRevenue, setShowYearRevenue] = useState(false);

    const stats = useMemo(() => {
        // Inventory Value (Approx)
        const stockValue = products.reduce((acc, p) => acc + (p.active_price * p.stock_qty), 0);

        // Active Orders
        const activeOrders = orders?.filter(o => o.status === OrderStatus.Pending || o.status === OrderStatus.InProduction || o.status === OrderStatus.Ready || o.status === OrderStatus.PartiallyDelivered) || [];

        // Production
        const activeBatches = batches?.filter(b => b.current_stage !== 'Ready') || [];
        const delayedBatches = activeBatches.filter(b => !b.on_hold && timing.get(b.id)?.isDelayed).length;

        // Recent ACTIVE Activity
        const activeRecentOrders = activeOrders
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
            .slice(0, 5);

        return {
            stockValue,
            pendingRevenue: financeStats?.totals.backlogNet ?? 0,
            realizedRevenue: financeStats?.totals.realizedNet ?? 0,
            shippedPieces: financeStats?.totals.shippedPieces ?? 0,
            activeOrdersCount: financeStats?.totals.activeOrderCount ?? activeOrders.length,
            activeBatchesCount: activeBatches.length,
            delayedBatches,
            recentOrders: activeRecentOrders
        };
    }, [products, orders, batches, financeStats, timing]);

    return (
        <div className="min-h-full bg-slate-50 pb-6">
            <MobileScreenHeader
                iconElement={<BrandMark size={36} />}
                iconWrapClassName="border-transparent"
                title="Αρχική"
                subtitle={`${new Date().getHours() < 12 ? 'Καλημέρα' : 'Καλησπέρα'}${profile?.full_name ? `, ${profile.full_name.split(' ')[0]}` : ''}`}
            />

            <div className="space-y-5 px-4 pt-4">
            <TodayPanel
                tasks={tasks}
                isLoading={tasksLoading}
                onSelect={(task) => (onOpen ? onOpen(task.page, task.request) : onNavigate?.(task.page))}
                renderAmount={(value) => (showPendingRevenue ? formatCurrency(value) : <span className="select-none blur-[6px]" aria-label="Κρυφό ποσό">{formatCurrency(value)}</span>)}
            />

            <MetricStrip
                label="Πώς πάμε"
                items={[
                    {
                        id: 'pending',
                        label: 'Περιμένουν να φύγουν',
                        value: <PrivateAmount value={stats.pendingRevenue} visible={showPendingRevenue} />,
                        hint: formatCount(stats.activeOrdersCount, 'παραγγελία', 'παραγγελίες'),
                        onClick: () => setShowPendingRevenue(v => !v),
                    },
                    {
                        id: 'revenue',
                        label: 'Πουλήσαμε φέτος',
                        value: <PrivateAmount value={stats.realizedRevenue} visible={showYearRevenue} />,
                        hint: `${formatNumber(stats.shippedPieces)} κομμάτια έφυγαν`,
                        onClick: () => setShowYearRevenue(v => !v),
                    },
                    {
                        id: 'production',
                        label: 'Στο εργαστήριο',
                        value: formatCount(stats.activeBatchesCount, 'παρτίδα', 'παρτίδες'),
                        hint: stats.delayedBatches > 0
                            ? <span className="font-semibold text-amber-700">{formatCount(stats.delayedBatches, 'παρτίδα αργεί', 'παρτίδες αργούν')}</span>
                            : 'Όλα πάνε στην ώρα τους',
                    },
                ]}
            />

            <section aria-label="Γρήγορες ενέργειες" className="space-y-3">
                <Button variant="primary" size="lg" icon={Plus} onClick={() => onNavigate?.('order-builder')} className="w-full">Νέα παραγγελία</Button>
                {/* 1px gaps over a tinted background draw the dividers. */}
                <div className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl border border-slate-200 bg-slate-200">
                    {QUICK_LINKS.map(({ page, label, icon: Icon }) => (
                        <button
                            key={page}
                            type="button"
                            onClick={() => onNavigate?.(page)}
                            className="flex min-h-19 min-w-0 flex-col items-center justify-center gap-1.5 bg-white px-1.5 py-2 transition-colors active:bg-slate-100"
                        >
                            <Icon size={20} strokeWidth={1.75} className="text-slate-500" aria-hidden />
                            <span className="text-center text-xs font-semibold leading-tight text-slate-800">{label}</span>
                        </button>
                    ))}
                </div>
            </section>

            <section>
                <div className="flex min-h-11 items-center justify-between">
                    <h2 className="font-display px-1 text-lg font-bold text-slate-900">Παραγγελίες που τρέχουν</h2>
                    <button type="button" onClick={() => onNavigate?.('orders')} className="-mr-1 flex h-11 items-center gap-1 px-2 text-sm font-semibold text-slate-600">
                        Όλες <ChevronRight size={16} aria-hidden />
                    </button>
                </div>
                {stats.recentOrders.length === 0 ? (
                    <EmptyState icon={CheckCircle} title="Όλες οι παραγγελίες έφυγαν!" size="compact" />
                ) : (
                    <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                        {stats.recentOrders.map(order => {
                            // FIX: Handle 0% VAT rate correctly
                            const activeVat = order.vat_rate !== undefined ? order.vat_rate : 0.24;
                            const netValue = order.total_price / (1 + activeVat);
                            return (
                                <button
                                    key={order.id}
                                    type="button"
                                    onClick={() => onNavigate?.('orders')}
                                    className="block w-full px-4 py-3 text-left transition-colors active:bg-slate-50"
                                >
                                    <span className="flex items-center justify-between gap-3">
                                        <span className="min-w-0 text-base font-semibold text-slate-900"><OrderCustomerName order={order} /></span>
                                        <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900">{formatCurrency(netValue)}</span>
                                    </span>
                                    <span className="mt-1 flex items-center justify-between gap-3">
                                        <span className="min-w-0 truncate text-xs text-slate-500">
                                            <span className="font-mono">#{formatOrderId(order.id)}</span> · {new Date(order.created_at).toLocaleDateString('el-GR')} · {formatCount(order.items.length, 'είδος', 'είδη')}
                                        </span>
                                        <OrderStatusPill status={order.status} />
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </section>

            <SilverMarketPanel savedPrice={settings.silver_price_gram} />
            </div>
        </div>
    );
}
