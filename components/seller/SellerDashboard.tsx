import React, { useDeferredValue, useMemo, useState } from 'react';
import { ChevronRight, Phone, Plus } from 'lucide-react';
import { findProducts, newestProducts, type ProductMatch } from '../../features/catalog/codeLookup';
import { isVisibleProductCatalogRow } from '../../features/products/catalogVisibility';
import { sortSellerCatalogVariants } from '../../features/sellerCatalog/selectors';
import type { SellerCatalogProduct } from '../../features/sellerCatalog/types';
import { useCustomers, useOrdersList } from '../../hooks/api/useOrders';
import type { SellerPage } from '../../surfaces/pageIds';
import { formatCount } from '../../utils/numberFormat';
import { findProductByScannedCode, formatCurrency } from '../../utils/pricingEngine';
import { useAuth } from '../AuthContext';
import BarcodeScanner from '../BarcodeScanner';
import { LookupResults, NewestStrip } from '../catalog/ProductLookup';
import { HeaderPrimaryButton } from '../DesktopPageHeader';
import OrderCustomerName from '../orders/OrderCustomerName';
import { OrderStatusPill } from '../orders/OrderStatusPill';
import HomeHeader from '../shell/HomeHeader';
import { useViewport } from '../shell/viewport';
import { useUI } from '../UIProvider';
import { dialNumber } from './ContactList';
import SellerProductView from './SellerProductView';
import { netValueOf, openSellerOrders, quietCustomers, sellerMonthNet } from './sellerHome';
import { isSellerOrder } from './sellerOrderScope';

interface Props {
    products?: SellerCatalogProduct[];
    onNavigate: (page: SellerPage) => void;
    onCreateOrder: () => void;
    onOpenOrder: (id: string) => void;
    onOpenCustomer: (id: string) => void;
}

const NONE: SellerCatalogProduct[] = [];
const ROW = 'flex min-h-16 w-full min-w-0 items-center gap-3 px-4 py-3 text-left outline-hidden transition-colors hover:bg-laurel-50/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-laurel-600';
const PANEL = 'divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white';
const shortDate = new Intl.DateTimeFormat('el-GR', { day: 'numeric', month: 'short' });
const quietFor = (months: number) => (months >= 12 ? 'πάνω από χρόνο' : formatCount(Math.max(3, months), 'μήνα', 'μήνες'));

/** The seller's day: answer about a piece at once, then the orders in motion and who to call. */
export default function SellerDashboard({ products = NONE, onNavigate, onCreateOrder, onOpenOrder, onOpenCustomer }: Props) {
    const { user, profile } = useAuth();
    const { showToast } = useUI();
    const { hasRail } = useViewport();
    const { data: orders } = useOrdersList();
    const { data: customers } = useCustomers();

    const [search, setSearch] = useState('');
    const query = useDeferredValue(search.trim());
    const [scanning, setScanning] = useState(false);
    const [opened, setOpened] = useState<{ product: SellerCatalogProduct; variantIndex: number } | null>(null);

    const catalog = useMemo(() => products.filter(isVisibleProductCatalogRow).map((product) => ({ ...product, variants: sortSellerCatalogVariants(product.variants, product.gender) })), [products]);
    const { matches, total } = useMemo(() => findProducts(catalog, query), [catalog, query]);
    const newest = useMemo(() => newestProducts(catalog), [catalog]);
    const openMatch = (match: ProductMatch<SellerCatalogProduct>) => setOpened({ product: match.product, variantIndex: match.variantIndex });

    const sellerId = profile?.id ?? user?.id;
    const sellerEmail = user?.email ?? '';
    const sellerName = profile?.full_name ?? '';
    const day = useMemo(() => {
        const now = new Date();
        const mine = (orders || []).filter((order) => isSellerOrder(order, { id: sellerId, email: sellerEmail, fullName: sellerName }));
        return {
            open: openSellerOrders(mine),
            monthNet: sellerMonthNet(mine, now),
            quiet: quietCustomers({ mine, orders: orders || [], customers: customers || [], now }),
            last: mine.reduce<string>((latest, order) => (order.created_at > latest ? order.created_at : latest), ''),
        };
    }, [orders, customers, sellerId, sellerEmail, sellerName]);

    const handleScan = (code: string) => {
        const match = findProductByScannedCode(code, catalog);
        if (!match) {
            showToast(`Ο κωδικός ${code} δεν βρέθηκε.`, 'error');
            return;
        }
        setScanning(false);
        setOpened({ product: match.product, variantIndex: Math.max(0, match.product.variants.findIndex((variant) => variant.suffix === (match.variant?.suffix || ''))) });
    };

    const month = new Intl.DateTimeFormat('el-GR', { month: 'long' }).format(new Date());

    return (
        <div className="flex h-full min-h-0 flex-col bg-slate-50">
            <HomeHeader
                search={search}
                onSearch={setSearch}
                onScan={() => setScanning(true)}
                // On phones the bottom bar always carries this action.
                actions={hasRail ? <HeaderPrimaryButton icon={Plus} onClick={onCreateOrder} className="max-lg:min-h-11">Νέα παραγγελία</HeaderPrimaryButton> : undefined}
            />
            <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain">
                <div className="px-3 pb-8 min-[400px]:px-4 lg:px-1">
                    {query ? (
                        <LookupResults matches={matches} total={total} loading={products.length === 0} onOpen={openMatch} onShowAll={() => onNavigate('catalog')} />
                    ) : (
                        <div className="space-y-8 lg:space-y-10">
                            <NewestStrip items={newest} onOpen={openMatch} />
                            <div className="grid items-start gap-8 lg:grid-cols-2 lg:gap-6">
                                <section className="min-w-0">
                                    <div className="mb-3 flex items-baseline justify-between gap-3">
                                        <h2 className="font-display text-lg font-bold text-slate-900">Παραγγελίες σε εξέλιξη</h2>
                                        {day.monthNet > 0 ? <p className="shrink-0 text-sm text-slate-500">{month}: <span className="font-semibold tabular-nums text-slate-900">{formatCurrency(day.monthNet)}</span> καθαρά</p> : null}
                                    </div>
                                    {day.open.length > 0 ? (
                                        <ul className={PANEL}>
                                            {day.open.slice(0, 6).map((order) => (
                                                <li key={order.id}>
                                                    <button type="button" onClick={() => onOpenOrder(order.id)} className={ROW}>
                                                        <span className="min-w-0 flex-1">
                                                            <span className="block truncate text-[15px] font-semibold text-slate-900"><OrderCustomerName order={order} /></span>
                                                            <span className="mt-0.5 block text-xs tabular-nums text-slate-500">{shortDate.format(new Date(order.created_at))} · {formatCurrency(netValueOf(order))}</span>
                                                        </span>
                                                        <OrderStatusPill status={order.status} />
                                                        <ChevronRight size={17} className="shrink-0 text-slate-400" aria-hidden />
                                                    </button>
                                                </li>
                                            ))}
                                        </ul>
                                    ) : (
                                        <div className="rounded-2xl bg-white px-5 py-6">
                                            <p className="font-semibold text-slate-900">{orders ? 'Καμία ανοιχτή παραγγελία' : 'Φόρτωση…'}</p>
                                            {orders ? <p className="mt-0.5 text-sm text-slate-500">{day.last ? `Η τελευταία σας ήταν στις ${new Intl.DateTimeFormat('el-GR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(day.last))}.` : 'Η πρώτη σας παραγγελία θα εμφανιστεί εδώ.'}</p> : null}
                                        </div>
                                    )}
                                    {day.open.length > 6 ? <button type="button" onClick={() => onNavigate('orders')} className="mt-2 min-h-11 px-1 text-sm font-semibold text-laurel-700 hover:text-laurel-900">Όλες οι ανοιχτές ({day.open.length})</button> : null}
                                </section>

                                {day.quiet.length > 0 ? (
                                    <section className="min-w-0">
                                        <h2 className="mb-3 font-display text-lg font-bold text-slate-900">Ώρα για επικοινωνία</h2>
                                        <ul className={PANEL}>
                                            {day.quiet.map(({ customer, months, net }) => {
                                                const dial = dialNumber(customer.phone);
                                                return (
                                                    <li key={customer.id} className="flex items-center pr-2">
                                                        <button type="button" onClick={() => onOpenCustomer(customer.id)} className={ROW}>
                                                            <span className="min-w-0 flex-1">
                                                                <span className="block truncate text-[15px] font-semibold text-slate-900">{customer.full_name}</span>
                                                                <span className="mt-0.5 block truncate text-xs tabular-nums text-slate-500">Χωρίς παραγγελία {quietFor(months)} · {formatCurrency(net)} μέχρι σήμερα</span>
                                                            </span>
                                                        </button>
                                                        {dial ? <a href={`tel:${dial}`} aria-label={`Κλήση ${customer.full_name}`} title={dial} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-laurel-100 text-laurel-800 outline-hidden transition-[background-color,scale] hover:bg-laurel-200 active:scale-95 focus-visible:ring-2 focus-visible:ring-laurel-600"><Phone size={18} aria-hidden /></a> : null}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    </section>
                                ) : null}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {scanning && <BarcodeScanner onScan={handleScan} onClose={() => setScanning(false)} />}
            {opened && <SellerProductView {...opened} products={catalog} onSelectProduct={(product, variantIndex) => setOpened({ product, variantIndex })} onClose={() => setOpened(null)} />}
        </div>
    );
}
