import ProductPhoto from '../products/ProductPhoto';
import { productTraitTest } from '../../utils/skuTraits';
import React, { useEffect, useMemo, useState } from 'react';
import {
    ArrowRight,
    Box,
    ChevronDown,
    Copy,
    Gem,
    Globe,
    Hash,
    ImageIcon,
    LayoutDashboard,
    Link2,
    Mail,
    MapPin,
    PackageCheck,
    Pencil,
    Phone,
    Plus,
    Printer,
    Search,
    ShoppingCart,
    StickyNote,
    Trash2,
    Unlink,
    Wallet,
    X,
} from 'lucide-react';
import type { Material, Product, Supplier, SupplierOrder } from '../../types';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { getSupplierOrderStatusLabel } from '../../features/suppliers/statusPresentation';
import EmptyState from '../ui/EmptyState';
import { Button, DIALOG, IconButton, MetricStrip, OVERLAY, PageTabs, Panel, SearchField, SegmentedControl, StatusPill, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW, type Tone } from '../ui/kit';
import { useUI } from '../UIProvider';
import SupplierFinancePanel from '../finance/SupplierFinancePanel';
import { SupplierAvatar, SupplierKindBadge } from './SupplierCard';
import { MATERIAL_TYPE_LABELS, formatRelativeDay, orderPieces, orderShortId, supplierContactPerson, type SupplierStats } from './supplierUi';

export type SupplierDetailsTab = 'overview' | 'products' | 'materials' | 'orders' | 'finance';
type OrderFilter = 'all' | SupplierOrder['status'];

interface Props {
    supplier: Supplier;
    stats: SupplierStats;
    products: Product[];
    materials: Material[];
    orders: SupplierOrder[];
    suppliersById: Map<string, Supplier>;
    initialTab?: SupplierDetailsTab;
    focusOrderId?: string | null;
    /** True while a child dialog (form, builder, receipt, print) sits on top. */
    escapeDisabled?: boolean;
    onClose: () => void;
    onEdit: () => void;
    onDelete: () => void;
    onNewOrder: () => void;
    onEditOrder: (order: SupplierOrder) => void;
    onReceiveOrder: (order: SupplierOrder) => void;
    onPrintOrder: (order: SupplierOrder) => void;
    onDeleteOrder: (order: SupplierOrder) => void;
    onLinkProduct: (sku: string) => Promise<void>;
    onUnlinkProduct: (sku: string) => Promise<void>;
}

const STATUS_TONE: Record<SupplierOrder['status'], Tone> = {
    Pending: 'warning',
    Received: 'success',
    Cancelled: 'danger',
};

const OrderStatus = ({ status }: { status: SupplierOrder['status'] }) => <StatusPill tone={STATUS_TONE[status] ?? 'neutral'}>{getSupplierOrderStatusLabel(status)}</StatusPill>;

const Nothing = () => <span className="text-slate-400" aria-label="Κενό">—</span>;

function ProductThumb({ url, sku }: { url?: string | null; sku: string }) {
    return (
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-slate-100 text-slate-400">
            {url ? <ProductPhoto sku={sku} src={url} alt="" loading="lazy" className="h-full w-full object-cover" /> : <ImageIcon size={16} aria-hidden="true" />}
        </span>
    );
}

function OrderCard({
    order,
    expanded,
    onToggle,
    onEdit,
    onReceive,
    onPrint,
    onDelete,
}: {
    order: SupplierOrder;
    expanded: boolean;
    onToggle: () => void;
    onEdit: () => void;
    onReceive: () => void;
    onPrint: () => void;
    onDelete: () => void;
}) {
    const pending = order.status === 'Pending';
    const pieces = orderPieces(order);

    return (
        <div id={`supplier-order-${order.id}`} className="border-b border-slate-100 last:border-b-0">
            <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 py-2 pl-4 pr-3 transition-colors ${expanded ? 'bg-slate-50' : 'hover:bg-slate-50'}`}>
                <button type="button" onClick={onToggle} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={expanded}>
                    <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${expanded ? '' : '-rotate-90'}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                            <span className="font-mono font-semibold text-slate-900">#{orderShortId(order.id)}</span>
                            <OrderStatus status={order.status} />
                            <span className="text-slate-600">{new Date(order.created_at).toLocaleDateString('el-GR')} · {formatRelativeDay(order.created_at)}</span>
                        </span>
                        {(order.received_at || (order.notes && !expanded)) && (
                            <span className="mt-0.5 flex gap-3 text-xs text-slate-500">
                                {order.received_at && <span className="shrink-0">Παραλαβή {new Date(order.received_at).toLocaleDateString('el-GR')}</span>}
                                {order.notes && !expanded && <span className="truncate">{order.notes}</span>}
                            </span>
                        )}
                    </span>
                    <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatNumber(pieces)} τεμ.</span>
                        <span className="block text-xs tabular-nums text-slate-500">{formatNumber(order.items.length)} γραμμές</span>
                    </span>
                </button>
                {/* Fixed places, so the actions line up whatever the state. */}
                <div className="flex shrink-0 items-center justify-end md:w-60">
                    {pending && <Button size="sm" icon={PackageCheck} onClick={onReceive} className="mr-1">Παραλαβή</Button>}
                    {pending && <IconButton size="sm" icon={Pencil} label="Επεξεργασία" onClick={onEdit} />}
                    <IconButton size="sm" icon={Printer} label="Εκτύπωση" onClick={onPrint} />
                    <IconButton size="sm" icon={Trash2} label="Διαγραφή" danger onClick={onDelete} />
                </div>
            </div>

            {expanded && (
                <div className="border-t border-slate-100 pb-2 pl-11 pr-4 pt-2 animate-in fade-in duration-200">
                    {order.notes && (
                        <p className="mb-2 flex gap-2 text-sm text-slate-700">
                            <StickyNote size={15} className="mt-0.5 shrink-0 text-slate-400" aria-label="Σημειώσεις" /> <span className="whitespace-pre-wrap">{order.notes}</span>
                        </p>
                    )}
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="border-b border-slate-200 text-xs font-semibold text-slate-500">
                                <tr>
                                    <th scope="col" className="py-1.5 pr-3 font-semibold">Είδος</th>
                                    <th scope="col" className="px-3 py-1.5 font-semibold">Πελάτης</th>
                                    <th scope="col" className="px-3 py-1.5 font-semibold">Σημείωση</th>
                                    <th scope="col" className="py-1.5 pl-3 text-right font-semibold">Ποσ.</th>
                                </tr>
                            </thead>
                            <tbody>
                                {order.items.map((item, index) => (
                                    <tr key={item.id || index} className="border-b border-slate-100 align-top last:border-b-0">
                                        <td className="py-1.5 pr-3">
                                            <span className={`font-semibold text-slate-900 ${item.item_type === 'Material' ? '' : 'font-mono'}`}>{item.item_name}</span>
                                            {item.size_info && <span className="ml-2 text-xs text-slate-600">Μέγεθος {item.size_info}</span>}
                                            {item.item_type === 'Material' && <span className="ml-2 text-xs text-slate-500">Υλικό</span>}
                                        </td>
                                        <td className="px-3 py-1.5 text-slate-700">{item.customer_reference || <Nothing />}</td>
                                        <td className="px-3 py-1.5 text-slate-600">{item.notes || <Nothing />}</td>
                                        <td className={`py-1.5 pl-3 font-semibold text-slate-900 ${TABLE_NUMBER}`}>{formatNumber(item.quantity)}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}

export default function SupplierDetailsModal({
    supplier,
    stats,
    products,
    materials,
    orders,
    suppliersById,
    initialTab = 'overview',
    focusOrderId = null,
    escapeDisabled = false,
    onClose,
    onEdit,
    onDelete,
    onNewOrder,
    onEditOrder,
    onReceiveOrder,
    onPrintOrder,
    onDeleteOrder,
    onLinkProduct,
    onUnlinkProduct,
}: Props) {
    const { showToast } = useUI();
    const [tab, setTab] = useState<SupplierDetailsTab>(initialTab);
    const [productFilter, setProductFilter] = useState('');
    const [linkOpen, setLinkOpen] = useState(false);
    const [linkSearch, setLinkSearch] = useState('');
    const [busySku, setBusySku] = useState<string | null>(null);
    const [orderFilter, setOrderFilter] = useState<OrderFilter>('all');
    const [expandedOrders, setExpandedOrders] = useState<Set<string>>(() => new Set(focusOrderId ? [focusOrderId] : []));

    useEscapeToClose(onClose, escapeDisabled);

    useEffect(() => {
        setTab(initialTab);
        if (focusOrderId) {
            setExpandedOrders((previous) => new Set(previous).add(focusOrderId));
            requestAnimationFrame(() => document.getElementById(`supplier-order-${focusOrderId}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
        }
    }, [initialTab, focusOrderId]);

    const assignedProducts = useMemo(
        () => products.filter((product) => product.supplier_id === supplier.id).sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true })),
        [products, supplier.id],
    );
    const visibleProducts = useMemo(() => {
        const q = productFilter.trim().toLowerCase();
        if (!q) return assignedProducts;
        const hasTraits = productTraitTest(q);
        return assignedProducts.filter((product) => hasTraits ? hasTraits(product) : [product.sku, product.supplier_sku, product.category].some((value) => value?.toLowerCase().includes(q)));
    }, [assignedProducts, productFilter]);

    const linkCandidates = useMemo(() => {
        const q = linkSearch.trim().toLowerCase();
        if (!q) return [];
        return products
            .filter((product) => product.supplier_id !== supplier.id)
            .filter((product) => productTraitTest(q)?.(product) ?? (product.sku.toLowerCase().includes(q) || product.supplier_sku?.toLowerCase().includes(q)))
            .sort((a, b) => Number(!!a.supplier_id) - Number(!!b.supplier_id) || a.sku.localeCompare(b.sku, undefined, { numeric: true }))
            .slice(0, 30);
    }, [products, supplier.id, linkSearch]);

    const materialGroups = useMemo(() => {
        const groups = new Map<string, Material[]>();
        materials
            .filter((material) => material.supplier_id === supplier.id)
            .sort((a, b) => a.name.localeCompare(b.name, 'el'))
            .forEach((material) => {
                const list = groups.get(material.type) ?? [];
                list.push(material);
                groups.set(material.type, list);
            });
        return [...groups.entries()];
    }, [materials, supplier.id]);

    const sortedOrders = useMemo(
        () => [...orders].sort((a, b) => b.created_at.localeCompare(a.created_at)),
        [orders],
    );
    const orderCounts = useMemo(() => {
        const counts: Record<OrderFilter, number> = { all: orders.length, Pending: 0, Received: 0, Cancelled: 0 };
        orders.forEach((order) => { counts[order.status] += 1; });
        return counts;
    }, [orders]);
    const visibleOrders = orderFilter === 'all' ? sortedOrders : sortedOrders.filter((order) => order.status === orderFilter);

    const toggleOrder = (id: string) => setExpandedOrders((previous) => {
        const next = new Set(previous);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
    });

    const openOrder = (id: string) => {
        setTab('orders');
        setOrderFilter('all');
        setExpandedOrders((previous) => new Set(previous).add(id));
        requestAnimationFrame(() => document.getElementById(`supplier-order-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
    };

    const runProductAction = async (sku: string, action: (sku: string) => Promise<void>) => {
        setBusySku(sku);
        try { await action(sku); } finally { setBusySku(null); }
    };

    const copy = async (value: string, label: string) => {
        try {
            await navigator.clipboard.writeText(value);
            showToast(`${label}: αντιγράφηκε.`, 'success');
        } catch {
            showToast('Η αντιγραφή απέτυχε.', 'error');
        }
    };

    const tabs: { value: SupplierDetailsTab; label: string; icon: typeof Gem; count?: number }[] = [
        { value: 'overview', label: 'Επισκόπηση', icon: LayoutDashboard },
        { value: 'products', label: 'Προϊόντα', icon: Gem, count: assignedProducts.length },
        { value: 'materials', label: 'Υλικά', icon: Box, count: stats.materialCount },
        { value: 'orders', label: 'Εντολές', icon: ShoppingCart, count: orders.length },
        { value: 'finance', label: 'Οικονομικά', icon: Wallet },
    ];

    const contactPerson = supplierContactPerson(supplier);
    const contactRows = [
        { icon: Phone, label: 'Τηλέφωνο', value: supplier.phone, href: supplier.phone ? `tel:${supplier.phone}` : undefined },
        { icon: Mail, label: 'Email', value: supplier.email, href: supplier.email ? `mailto:${supplier.email}` : undefined },
        { icon: MapPin, label: 'Διεύθυνση', value: supplier.address, href: supplier.address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(supplier.address)}` : undefined },
        { icon: Globe, label: 'Ιστότοπος', value: supplier.website?.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''), href: supplier.website || undefined },
        { icon: Hash, label: 'ΑΦΜ', value: supplier.vat_number, href: undefined },
    ].filter((row) => Boolean(row.value));

    /** The left side of the file; narrow windows show it at the end of «Επισκόπηση». */
    const profile = (
        <div className="space-y-6">
            <section>
                <h3 className="mb-1 text-sm font-semibold text-slate-900">Επικοινωνία</h3>
                {contactRows.length === 0 && <p className="text-sm text-slate-500">Δεν έχουν καταχωριστεί στοιχεία επικοινωνίας.</p>}
                <dl>
                    {contactRows.map(({ icon: Icon, label, value, href }) => {
                        const external = label === 'Διεύθυνση' || label === 'Ιστότοπος';
                        return (
                            <div key={label} className="flex items-center gap-2.5 border-b border-slate-100 py-2 last:border-b-0">
                                <Icon size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
                                <div className="min-w-0 flex-1">
                                    <dt className="text-xs text-slate-500">{label}</dt>
                                    <dd className="text-sm font-medium text-slate-900 wrap-anywhere">
                                        {href ? <a href={href} target={external ? '_blank' : undefined} rel="noreferrer" className="hover:underline">{value}</a> : value}
                                    </dd>
                                </div>
                                <IconButton size="sm" icon={Copy} label={`Αντιγραφή: ${label}`} onClick={() => copy(value!, label)} />
                            </div>
                        );
                    })}
                </dl>
            </section>
            <section>
                <h3 className="mb-1.5 text-sm font-semibold text-slate-900">Σημειώσεις</h3>
                {supplier.notes
                    ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-700">{supplier.notes}</p>
                    : <Button size="sm" variant="quiet" icon={Plus} onClick={onEdit} className="-ml-2.5" title="Όροι, χρόνοι παράδοσης…">Προσθήκη σημειώσεων</Button>}
            </section>
        </div>
    );

    return (
        <div className={`fixed inset-0 z-100 flex items-center justify-center p-4 lg:p-8 ${OVERLAY}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
            <div role="dialog" aria-modal="true" aria-label={supplier.name} className={`${DIALOG} h-full max-h-[92vh] w-full max-w-7xl`}>
                <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-200 px-5 py-3.5">
                    <SupplierAvatar name={supplier.name} logoUrl={supplier.logo_url} />
                    <div className="min-w-48 flex-1">
                        <h2 className="truncate font-display text-xl font-bold leading-snug text-slate-900" title={supplier.name}>{supplier.name}</h2>
                        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-slate-500">
                            <SupplierKindBadge kind={supplier.kind} />
                            {(contactPerson || !supplier.contact_person) && <span className="truncate">{contactPerson || 'Χωρίς υπεύθυνο'}</span>}
                            {stats.pendingOrderCount > 0 && <StatusPill tone="warning">{formatCount(stats.pendingOrderCount, 'εκκρεμής εντολή', 'εκκρεμείς εντολές')}</StatusPill>}
                        </div>
                    </div>
                    <IconButton icon={Trash2} label="Διαγραφή προμηθευτή" danger onClick={onDelete} />
                    <Button icon={Pencil} onClick={onEdit}>Επεξεργασία</Button>
                    <Button variant="primary" icon={Plus} onClick={onNewOrder} title="Συγκεντρώνει αυτόματα τις ανάγκες παραγωγής και τις εκκρεμείς παραγγελίες πελατών για αυτόν τον προμηθευτή">Νέα εντολή αγοράς</Button>
                    <IconButton icon={X} label="Κλείσιμο" onClick={onClose} />
                </div>

                <div className="flex min-h-0 flex-1">
                <aside className="hidden w-72 shrink-0 overflow-y-auto border-r border-slate-200 p-5 custom-scrollbar lg:block" aria-label="Στοιχεία προμηθευτή">
                    {profile}
                </aside>

                <div className="flex min-w-0 flex-1 flex-col">
                    <PageTabs<SupplierDetailsTab> label="Καρτέλες προμηθευτή" value={tab} onChange={setTab} options={tabs} className="shrink-0 px-5 pt-1" />

                    <div className="flex-1 overflow-y-auto bg-slate-50 p-5 custom-scrollbar">
                        {tab === 'overview' && (
                            <div className="space-y-5 animate-in fade-in">
                                <MetricStrip
                                    label="Σύνοψη προμηθευτή"
                                    items={[
                                        { id: 'products', label: 'Προϊόντα', value: formatNumber(stats.productCount), onClick: () => setTab('products') },
                                        { id: 'materials', label: 'Υλικά', value: formatNumber(stats.materialCount), onClick: () => setTab('materials') },
                                        { id: 'pending', label: 'Εκκρεμείς εντολές', value: formatNumber(stats.pendingOrderCount), tone: stats.pendingOrderCount > 0 ? 'warning' : 'neutral', onClick: () => { setTab('orders'); setOrderFilter('Pending'); } },
                                        { id: 'pieces', label: 'Τεμάχια σε αναμονή', value: formatNumber(stats.pendingPieces) },
                                    ]}
                                />

                                <Panel
                                    flush
                                    title="Πρόσφατες εντολές"
                                    actions={orders.length > 0 ? <Button size="sm" variant="quiet" onClick={() => setTab('orders')}>Όλες <ArrowRight size={14} aria-hidden="true" /></Button> : undefined}
                                >
                                    {sortedOrders.length === 0 ? (
                                        <EmptyState
                                            icon={ShoppingCart}
                                            title="Δεν υπάρχουν εντολές ακόμη."
                                            hint="Η νέα εντολή συγκεντρώνει αυτόματα τις ανάγκες παραγωγής και τις εκκρεμείς παραγγελίες πελατών για αυτόν τον προμηθευτή."
                                            size="compact"
                                            variant="plain"
                                            action={<Button icon={Plus} onClick={onNewOrder}>Πρώτη εντολή</Button>}
                                        />
                                    ) : (
                                        <div className="divide-y divide-slate-100">
                                            {sortedOrders.slice(0, 5).map((order) => (
                                                <button key={order.id} type="button" onClick={() => openOrder(order.id)} className="grid w-full grid-cols-[5rem_minmax(0,1fr)_6rem_5.5rem_7rem] items-center gap-3 px-5 py-2.5 text-left text-sm transition-colors last:rounded-b-2xl hover:bg-slate-50">
                                                    <span className="font-mono font-semibold text-slate-900">#{orderShortId(order.id)}</span>
                                                    <span className="truncate text-slate-600">{formatRelativeDay(order.created_at)}</span>
                                                    <span className="text-right tabular-nums text-slate-600">{formatNumber(order.items.length)} γραμμές</span>
                                                    <span className="text-right font-semibold tabular-nums text-slate-900">{formatNumber(orderPieces(order))} τεμ.</span>
                                                    <span className="text-right"><OrderStatus status={order.status} /></span>
                                                </button>
                                            ))}
                                        </div>
                                    )}
                                </Panel>

                                <div className="rounded-2xl border border-slate-200 bg-white p-5 lg:hidden">{profile}</div>
                            </div>
                        )}

                        {tab === 'products' && (
                            <div className="space-y-4 animate-in fade-in">
                                <div className="flex flex-wrap items-center gap-2">
                                    <SearchField skuAware
                                        label="Φιλτράρισμα συνδεδεμένων προϊόντων"
                                        placeholder="Κωδικός, ref ή κατηγορία…"
                                        value={productFilter}
                                        onChange={setProductFilter}
                                        className="min-w-56 flex-1"
                                    />
                                    <Button icon={linkOpen ? X : Link2} aria-expanded={linkOpen} onClick={() => { setLinkOpen((open) => !open); setLinkSearch(''); }}>
                                        {linkOpen ? 'Κλείσιμο σύνδεσης' : 'Σύνδεση προϊόντων'}
                                    </Button>
                                </div>

                                {linkOpen && (
                                    <Panel title="Σύνδεση προϊόντων" description="Όσα δεν έχουν προμηθευτή εμφανίζονται πρώτα." className="animate-in fade-in duration-200">
                                        <SearchField skuAware autoFocus label="Αναζήτηση προϊόντος για σύνδεση" placeholder="Κωδικός ή κωδικός προμηθευτή…" value={linkSearch} onChange={setLinkSearch} />
                                        <div className="mt-2 max-h-80 divide-y divide-slate-100 overflow-y-auto custom-scrollbar">
                                            {!linkSearch.trim() && <p className="py-5 text-center text-sm text-slate-500">Πληκτρολογήστε για να βρείτε προϊόντα.</p>}
                                            {linkSearch.trim() && linkCandidates.length === 0 && <p className="py-5 text-center text-sm text-slate-500">Δεν βρέθηκαν διαθέσιμα προϊόντα.</p>}
                                            {linkCandidates.map((product) => {
                                                const current = product.supplier_id ? suppliersById.get(product.supplier_id) : undefined;
                                                return (
                                                    <div key={product.sku} className="flex items-center gap-3 py-2 pr-1">
                                                        <ProductThumb url={product.image_url} sku={product.sku} />
                                                        <div className="min-w-0 flex-1">
                                                            <div className="font-mono text-sm font-semibold text-slate-900">{product.sku}</div>
                                                            <div className="truncate text-xs text-slate-500">{product.category}{product.supplier_sku ? ` · Ref: ${product.supplier_sku}` : ''}</div>
                                                        </div>
                                                        {current
                                                            ? <StatusPill tone="warning"><span className="max-w-48 truncate" title={current.name}>Τώρα: {current.name}</span></StatusPill>
                                                            : <span className="text-xs text-slate-500 max-sm:hidden">Χωρίς προμηθευτή</span>}
                                                        <Button size="sm" icon={Link2} disabled={busySku === product.sku} onClick={() => runProductAction(product.sku, onLinkProduct)} className="w-28">
                                                            {current ? 'Μεταφορά' : 'Σύνδεση'}
                                                        </Button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </Panel>
                                )}

                                {assignedProducts.length === 0 ? (
                                    <EmptyState icon={Gem} title="Δεν υπάρχουν συνδεδεμένα προϊόντα." hint="Συνδέστε προϊόντα για να εμφανίζονται στις εντολές αγοράς αυτού του προμηθευτή." />
                                ) : visibleProducts.length === 0 ? (
                                    <EmptyState icon={Search} title="Κανένα προϊόν δεν ταιριάζει στο φίλτρο." size="compact" />
                                ) : (
                                    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                                        <table className="w-full min-w-[600px] text-sm">
                                            <thead className={TABLE_HEAD}>
                                                <tr>
                                                    <th scope="col" className="py-2.5 pl-4 pr-3 font-semibold">Προϊόν</th>
                                                    <th scope="col" className="px-3 py-2.5 font-semibold">Κωδικός προμηθευτή</th>
                                                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Παραλλαγές</th>
                                                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Κόστος</th>
                                                    <th scope="col" className="w-14 px-3 py-2.5"><span className="sr-only">Ενέργειες</span></th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {visibleProducts.map((product) => (
                                                    <tr key={product.sku} className={TABLE_ROW}>
                                                        <td className="py-1.5 pl-4 pr-3">
                                                            <div className="flex items-center gap-3">
                                                                <ProductThumb url={product.image_url} sku={product.sku} />
                                                                <div className="min-w-0">
                                                                    <div className="font-mono font-semibold text-slate-900">{product.sku}</div>
                                                                    <div className="text-xs text-slate-500">{product.category}</div>
                                                                </div>
                                                            </div>
                                                        </td>
                                                        <td className="px-3 py-1.5 font-mono text-slate-700">{product.supplier_sku || <Nothing />}</td>
                                                        <td className={`px-3 py-1.5 text-slate-700 ${TABLE_NUMBER}`}>{product.variants?.length ? formatNumber(product.variants.length) : <Nothing />}</td>
                                                        <td className={`px-3 py-1.5 font-semibold text-slate-900 ${TABLE_NUMBER}`}>{formatCurrency(product.supplier_cost || product.active_price || 0)}</td>
                                                        <td className="px-3 py-1.5 text-right">
                                                            <IconButton size="sm" icon={Unlink} label="Αποσύνδεση από τον προμηθευτή" danger disabled={busySku === product.sku} onClick={() => runProductAction(product.sku, onUnlinkProduct)} />
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {tab === 'materials' && (
                            <div className="animate-in fade-in">
                                {materialGroups.length === 0 ? (
                                    <EmptyState icon={Box} title="Κανένα συνδεδεμένο υλικό." hint="Ο προμηθευτής ενός υλικού ορίζεται από τη σελίδα Υλικών." />
                                ) : (
                                    <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
                                        <table className="w-full min-w-[480px] text-sm">
                                            <thead className={TABLE_HEAD}>
                                                <tr>
                                                    <th scope="col" className="py-2.5 pl-4 pr-3 font-semibold">Υλικό</th>
                                                    <th scope="col" className="px-3 py-2.5 text-right font-semibold">Απόθεμα</th>
                                                    <th scope="col" className="py-2.5 pl-3 pr-4 text-right font-semibold">Κόστος</th>
                                                </tr>
                                            </thead>
                                            {materialGroups.map(([type, list]) => (
                                                <tbody key={type} className="border-b border-slate-200 last:border-b-0">
                                                    <tr className="border-b border-slate-100">
                                                        <th scope="colgroup" colSpan={3} className="px-4 pb-1.5 pt-3 text-left text-sm font-semibold text-slate-900">
                                                            {MATERIAL_TYPE_LABELS[type] || type} <span className="text-xs font-normal tabular-nums text-slate-500">{formatNumber(list.length)}</span>
                                                        </th>
                                                    </tr>
                                                    {list.map((material) => (
                                                        <tr key={material.id} className={TABLE_ROW}>
                                                            <td className="py-2 pl-4 pr-3">
                                                                <div className="font-medium text-slate-900">{material.name}</div>
                                                                {material.description && <div className="text-xs text-slate-500">{material.description}</div>}
                                                            </td>
                                                            <td className={`px-3 py-2 text-slate-700 ${TABLE_NUMBER}`}>{material.stock_qty !== undefined && material.stock_qty !== null ? formatNumber(material.stock_qty) : <Nothing />}</td>
                                                            <td className={`whitespace-nowrap py-2 pl-3 pr-4 ${TABLE_NUMBER}`}><span className="font-semibold text-slate-900">{formatCurrency(material.cost_per_unit)}</span><span className="text-xs text-slate-500"> / {material.unit}</span></td>
                                                        </tr>
                                                    ))}
                                                </tbody>
                                            ))}
                                        </table>
                                    </div>
                                )}
                            </div>
                        )}

                        {tab === 'finance' && <SupplierFinancePanel supplier={supplier} products={products} />}

                        {tab === 'orders' && (
                            <div className="space-y-4 animate-in fade-in">
                                <SegmentedControl<OrderFilter>
                                    label="Κατάσταση εντολών"
                                    value={orderFilter}
                                    onChange={setOrderFilter}
                                    options={([
                                        ['all', 'Όλες'],
                                        ['Pending', 'Εκκρεμείς'],
                                        ['Received', 'Παραλήφθηκαν'],
                                        ['Cancelled', 'Ακυρώθηκαν'],
                                    ] as [OrderFilter, string][])
                                        .filter(([key]) => key === 'all' || orderCounts[key] > 0 || key === 'Pending')
                                        .map(([value, label]) => ({ value, label, count: orderCounts[value] }))}
                                />
                                {visibleOrders.length === 0 ? (
                                    <EmptyState
                                        icon={ShoppingCart}
                                        title={orders.length === 0 ? 'Δεν υπάρχουν εντολές αγοράς.' : 'Καμία εντολή σε αυτή την κατάσταση.'}
                                        action={orders.length === 0 ? <Button icon={Plus} onClick={onNewOrder}>Νέα εντολή αγοράς</Button> : undefined}
                                    />
                                ) : (
                                    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                                        {visibleOrders.map((order) => (
                                            <OrderCard
                                                key={order.id}
                                                order={order}
                                                expanded={expandedOrders.has(order.id)}
                                                onToggle={() => toggleOrder(order.id)}
                                                onEdit={() => onEditOrder(order)}
                                                onReceive={() => onReceiveOrder(order)}
                                                onPrint={() => onPrintOrder(order)}
                                                onDelete={() => onDeleteOrder(order)}
                                            />
                                        ))}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>
                </div>
                </div>
            </div>
        </div>
    );
}
