import ProductPhoto from '../products/ProductPhoto';
import { productTraitTest } from '../../utils/skuTraits';
import { protectOperation } from '../../lib/appUpdates';
import { formatCount, formatNumber } from '../../utils/numberFormat';

import React, { useMemo, useState } from 'react';
import { Material, Product, Supplier, SupplierOrder } from '../../types';
import { Box, ChevronRight, Gem, ImageIcon, Mail, MapPin, PackageCheck, Pencil, Phone, Plus, Printer, SearchX, ShoppingCart, Trash2, Unlink } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, supabase } from '../../lib/supabase';
import MobilePurchaseOrderBuilder from './MobilePurchaseOrderBuilder';
import MobileSheet from './MobileSheet';
import EmptyState from '../ui/EmptyState';
import IliosLoader from '../ui/IliosLoader';
import { Button, IconButton, PageTabs, SearchField, StatusPill, type Tone } from '../ui/kit';
import SkuColorizedText from '../SkuColorizedText';
import { getSupplierOrderStatusLabel } from '../../features/suppliers/statusPresentation';
import { invalidateProductsAndCatalog } from '../../lib/queryInvalidation';
import { useUI } from '../UIProvider';
import SupplierReceiptModal from '../suppliers/SupplierReceiptModal';
import { SupplierKindBadge } from '../suppliers/SupplierCard';

const MATERIAL_TYPE_LABELS: Record<string, string> = {
    Stone: 'Πέτρα',
    Cord: 'Κορδόνι',
    Component: 'Εξάρτημα',
    Enamel: 'Σμάλτο',
    Leather: 'Δέρμα',
};

const ORDER_TONE: Record<SupplierOrder['status'], Tone> = { Pending: 'warning', Received: 'success', Cancelled: 'danger' };

type DetailTab = 'info' | 'orders' | 'products' | 'materials';

const Thumb = ({ url, sku, material = false }: { url?: string | null; sku: string; material?: boolean }) => (
    <span className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-slate-400">
        {url ? <ProductPhoto sku={sku} src={url} alt="" loading="lazy" className="h-full w-full object-cover" /> : material ? <Box size={18} aria-hidden /> : <ImageIcon size={18} aria-hidden />}
    </span>
);

const ContactLink = ({ href, icon: Icon, children }: { href: string; icon: typeof Phone; children: React.ReactNode }) => (
    <a href={href} className="flex min-h-12 items-center gap-3 py-2 text-base font-medium text-slate-900 active:bg-slate-50">
        <Icon size={18} className="shrink-0 text-slate-400" aria-hidden /> <span className="min-w-0 wrap-anywhere">{children}</span>
    </a>
);

interface Props {
    supplier: Supplier;
    onClose: () => void;
    onEditSupplier?: () => void;
    onPrintSupplierOrder?: (order: SupplierOrder) => void;
}

export default function MobileSupplierDetails({ supplier, onClose, onEditSupplier, onPrintSupplierOrder }: Props) {
    const queryClient = useQueryClient();
    const { showToast, confirm } = useUI();
    const { data: orders } = useQuery({ queryKey: ['supplier_orders'], queryFn: api.getSupplierOrders });
    const { data: products } = useQuery({ queryKey: ['products'], queryFn: api.getProducts });
    const { data: materials } = useQuery({ queryKey: ['materials'], queryFn: api.getMaterials });

    const [isCreatingOrder, setIsCreatingOrder] = useState(false);
    const [editingOrder, setEditingOrder] = useState<SupplierOrder | null>(null);
    const [viewTab, setViewTab] = useState<DetailTab>('orders');
    const [viewOrderId, setViewOrderId] = useState<string | null>(null);
    const [productSearchTerm, setProductSearchTerm] = useState('');
    const [receiptOrder, setReceiptOrder] = useState<SupplierOrder | null>(null);

    const supplierOrders = orders?.filter(o => o.supplier_id === supplier.id) || [];

    const assignedProducts = useMemo(
        () =>
            (products?.filter(p => p.supplier_id === supplier.id) || []).sort((a, b) =>
                a.sku.localeCompare(b.sku, undefined, { numeric: true })
            ),
        [products, supplier.id]
    );

    const assignedMaterials = useMemo(
        () =>
            (materials?.filter(m => m.supplier_id === supplier.id) || []).sort((a, b) =>
                a.name.localeCompare(b.name)
            ),
        [materials, supplier.id]
    );

    const availableProductsForLink = useMemo(() => {
        if (!products) return [];
        const lower = productSearchTerm.toLowerCase();
        return products
            .filter(p => p.supplier_id !== supplier.id)
            .filter(p => productTraitTest(lower)?.(p) ?? p.sku.toLowerCase().includes(lower))
            .sort((a, b) => a.sku.localeCompare(b.sku, undefined, { numeric: true }))
            .slice(0, 20);
    }, [products, supplier.id, productSearchTerm]);

    const productBySku = useMemo(() => {
        const m = new Map<string, Product>();
        products?.forEach(p => m.set(p.sku, p));
        return m;
    }, [products]);

    const materialById = useMemo(() => {
        const m = new Map<string, Material>();
        materials?.forEach(mat => m.set(mat.id, mat));
        return m;
    }, [materials]);

    const handleLinkProduct = async (sku: string) => {
        try {
            const { error } = await protectOperation(async () => await supabase.from('products').update({ supplier_id: supplier.id }).eq('sku', sku));

            if (error) throw error;
            await invalidateProductsAndCatalog(queryClient);
            showToast('Προϊόν συνδέθηκε.', 'success');
        } catch {
            showToast('Σφάλμα σύνδεσης.', 'error');
        }
    };

    const handleUnlinkProduct = async (sku: string) => {
        try {
            const { error } = await protectOperation(async () => await supabase.from('products').update({ supplier_id: null }).eq('sku', sku));

            if (error) throw error;
            await invalidateProductsAndCatalog(queryClient);
            showToast('Σύνδεση αφαιρέθηκε.', 'success');
        } catch {
            showToast('Σφάλμα.', 'error');
        }
    };

    const handleDeleteOrder = async (orderId: string) => {
        const yes = await confirm({
            title: 'Διαγραφή Εντολής',
            message: 'Είστε σίγουροι ότι θέλετε να διαγράψετε αυτή την εντολή αγοράς;',
            isDestructive: true,
            confirmText: 'Διαγραφή',
        });
        if (!yes) return;
        try {
            await api.deleteSupplierOrder(orderId);
            queryClient.invalidateQueries({ queryKey: ['supplier_orders'] });
            showToast('Η εντολή διαγράφηκε.', 'success');
        } catch {
            showToast('Σφάλμα διαγραφής.', 'error');
        }
    };

    const handleReceiveOrder = (order: SupplierOrder) => setReceiptOrder(order);

    const confirmSupplierReceipt = async (warehouseId: string) => {
        if (!receiptOrder) return;
        await api.receiveSupplierOrder(receiptOrder, warehouseId);
        await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['supplier_orders'] }),
            invalidateProductsAndCatalog(queryClient),
            queryClient.invalidateQueries({ queryKey: ['materials'] }),
            queryClient.invalidateQueries({ queryKey: ['inventory'] }),
        ]);
        setReceiptOrder(null);
        showToast('Η παραλαβή αποθέματος ολοκληρώθηκε επιτυχώς.', 'success');
    };

    const viewOrder = viewOrderId ? supplierOrders.find(o => o.id === viewOrderId) : undefined;

    if (isCreatingOrder || editingOrder) {
        return (
            <MobilePurchaseOrderBuilder
                supplier={supplier}
                initialOrder={editingOrder}
                onClose={() => {
                    setIsCreatingOrder(false);
                    setEditingOrder(null);
                }}
            />
        );
    }

    return (
        <>
            <MobileSheet
                tall
                title={supplier.name}
                description={(
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <SupplierKindBadge kind={supplier.kind} />
                        {supplier.contact_person && <span className="truncate">{supplier.contact_person}</span>}
                    </span>
                )}
                actions={onEditSupplier ? <IconButton icon={Pencil} label="Επεξεργασία προμηθευτή" onClick={onEditSupplier} /> : undefined}
                onClose={onClose}
                bodyClassName=""
                toolbar={(
                    <PageTabs<DetailTab>
                        label="Καρτέλες προμηθευτή"
                        className="shrink-0 gap-5! px-4 [&>button]:h-12"
                        value={viewTab}
                        onChange={setViewTab}
                        options={[
                            { value: 'orders', label: 'Εντολές', count: supplierOrders.length },
                            { value: 'info', label: 'Στοιχεία' },
                            { value: 'products', label: 'Προϊόντα', count: assignedProducts.length },
                            { value: 'materials', label: 'Υλικά', count: assignedMaterials.length },
                        ]}
                    />
                )}
                footer={<Button variant="primary" size="lg" icon={Plus} className="w-full" onClick={() => setIsCreatingOrder(true)}>Νέα Εντολή Αγοράς</Button>}
            >
                {viewTab === 'info' && (
                    <div className="space-y-6 p-5">
                        <section>
                            <h3 className="mb-1 text-sm font-semibold text-slate-900">Επικοινωνία</h3>
                            <div className="divide-y divide-slate-100">
                                <div className="flex min-h-12 items-center justify-between gap-3 py-2 text-sm">
                                    <span className="text-slate-500">Υπεύθυνος</span>
                                    <span className="text-right font-medium text-slate-900">{supplier.contact_person || '—'}</span>
                                </div>
                                {supplier.phone && <ContactLink href={`tel:${supplier.phone}`} icon={Phone}>{supplier.phone}</ContactLink>}
                                {supplier.email && <ContactLink href={`mailto:${supplier.email}`} icon={Mail}>{supplier.email}</ContactLink>}
                                <div className="flex min-h-12 items-center gap-3 py-2 text-base text-slate-900">
                                    <MapPin size={18} className="shrink-0 text-slate-400" aria-label="Διεύθυνση" /> {supplier.address || '—'}
                                </div>
                            </div>
                        </section>
                        <section className="border-t border-slate-200 pt-5">
                            <h3 className="mb-1 text-sm font-semibold text-slate-900">Σημειώσεις</h3>
                            <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-600">{supplier.notes || 'Καμία σημείωση.'}</p>
                        </section>
                    </div>
                )}

                {viewTab === 'orders' && (
                    !orders ? <IliosLoader variant="section" detail="Εντολές" /> : supplierOrders.length === 0 ? (
                        <EmptyState icon={ShoppingCart} variant="plain" title="Δεν υπάρχουν εντολές ακόμη." />
                    ) : (
                        <ul className="divide-y divide-slate-100">
                            {supplierOrders.map(order => (
                                <li key={order.id} className="flex items-center gap-2 pr-3">
                                    <button type="button" onClick={() => setViewOrderId(order.id)} className="flex min-h-18 min-w-0 flex-1 items-center gap-2 py-3 pl-4 text-left active:bg-slate-50">
                                        <span className="min-w-0 flex-1">
                                            <span className="flex flex-wrap items-center gap-2">
                                                <span className="font-mono text-sm font-semibold text-slate-900">#{order.id.slice(0, 6).toUpperCase()}</span>
                                                <StatusPill tone={ORDER_TONE[order.status] ?? 'neutral'}>{getSupplierOrderStatusLabel(order.status)}</StatusPill>
                                            </span>
                                            <span className="mt-1 block text-xs tabular-nums text-slate-500">
                                                {new Date(order.created_at).toLocaleDateString('el-GR')} · {formatCount(order.items?.length ?? 0, 'είδος', 'είδη')}
                                            </span>
                                        </span>
                                        {order.status !== 'Pending' && <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />}
                                    </button>
                                    {order.status === 'Pending' && <Button icon={PackageCheck} className="h-11" onClick={() => handleReceiveOrder(order)}>Παραλαβή</Button>}
                                </li>
                            ))}
                        </ul>
                    )
                )}

                {viewTab === 'products' && (
                    <>
                        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3">
                            <SearchField skuAware size="lg" label="Αναζήτηση SKU για σύνδεση" placeholder="Αναζήτηση SKU για σύνδεση…" value={productSearchTerm} onChange={setProductSearchTerm} />
                        </div>
                        {productSearchTerm.trim() ? (
                            availableProductsForLink.length === 0 ? (
                                <EmptyState icon={SearchX} variant="plain" size="compact" title="Δεν βρέθηκε κωδικός για σύνδεση" />
                            ) : (
                                <ul className="divide-y divide-slate-100">
                                    {availableProductsForLink.map((p: Product) => (
                                        <li key={p.sku} className="flex items-center gap-3 px-4 py-2">
                                            <Thumb url={p.image_url} sku={p.sku} />
                                            <SkuColorizedText sku={p.sku} suffix="" gender={p.gender} className="min-w-0 flex-1 truncate text-sm" />
                                            <Button className="h-11" onClick={() => handleLinkProduct(p.sku)}>Σύνδεση</Button>
                                        </li>
                                    ))}
                                </ul>
                            )
                        ) : assignedProducts.length === 0 ? (
                            <EmptyState icon={Gem} variant="plain" title="Δεν υπάρχουν συνδεδεμένα προϊόντα." />
                        ) : (
                            <ul className="divide-y divide-slate-100">
                                {assignedProducts.map(p => (
                                    <li key={p.sku} className="flex items-center gap-3 py-2 pl-4 pr-2">
                                        <Thumb url={p.image_url} sku={p.sku} />
                                        <div className="min-w-0 flex-1">
                                            <SkuColorizedText sku={p.sku} suffix="" gender={p.gender} className="text-sm" />
                                            {!!p.category?.trim() && <div className="truncate text-xs text-slate-500">{p.category}</div>}
                                        </div>
                                        <IconButton danger size="lg" icon={Unlink} label={`Αφαίρεση σύνδεσης ${p.sku}`} onClick={() => handleUnlinkProduct(p.sku)} />
                                    </li>
                                ))}
                            </ul>
                        )}
                    </>
                )}

                {viewTab === 'materials' && (
                    assignedMaterials.length === 0 ? (
                        <EmptyState icon={Box} variant="plain" title="Κανένα συνδεδεμένο υλικό." hint="Ορίστε τον προμηθευτή από τη σελίδα Υλικών." />
                    ) : (
                        <ul className="divide-y divide-slate-100">
                            {assignedMaterials.map(m => (
                                <li key={m.id} className="flex min-h-14 items-center justify-between gap-3 px-4 py-2.5">
                                    <div className="min-w-0">
                                        <div className="text-sm font-semibold text-slate-900">{m.name}</div>
                                        <div className="text-xs text-slate-500">{MATERIAL_TYPE_LABELS[m.type] || m.type}</div>
                                    </div>
                                    <span className="shrink-0 text-sm text-slate-600"><span className="sr-only">Μονάδα μέτρησης: </span>{m.unit}</span>
                                </li>
                            ))}
                        </ul>
                    )
                )}
            </MobileSheet>

            {viewOrder && (
                <MobileSheet
                    layer="z-160"
                    title={<>Εντολή <span className="font-mono">#{viewOrder.id.slice(0, 6).toUpperCase()}</span></>}
                    description={`${getSupplierOrderStatusLabel(viewOrder.status)} · ${new Date(viewOrder.created_at).toLocaleDateString('el-GR')} · ${formatCount(viewOrder.items?.length ?? 0, 'είδος', 'είδη')}`}
                    onClose={() => setViewOrderId(null)}
                    bodyClassName=""
                    footer={(
                        <>
                            <IconButton danger size="lg" icon={Trash2} label="Διαγραφή" onClick={() => handleDeleteOrder(viewOrder.id)} />
                            {onPrintSupplierOrder && <IconButton size="lg" icon={Printer} label="Εκτύπωση" onClick={() => onPrintSupplierOrder(viewOrder)} />}
                            <span className="flex-1" />
                            {viewOrder.status === 'Pending' && (
                                <>
                                    <Button className="h-11 px-3" onClick={() => { setViewOrderId(null); setEditingOrder(viewOrder); }}>Επεξεργασία</Button>
                                    <Button variant="primary" icon={PackageCheck} className="h-11 px-3" onClick={() => handleReceiveOrder(viewOrder)}>Παραλαβή</Button>
                                </>
                            )}
                        </>
                    )}
                >
                    {viewOrder.notes && <p className="whitespace-pre-wrap border-b border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-700">{viewOrder.notes}</p>}
                    {(viewOrder.items || []).length === 0 ? (
                        <p className="py-8 text-center text-sm text-slate-500">Δεν υπάρχουν γραμμές σε αυτή την εντολή.</p>
                    ) : (
                        <ul className="divide-y divide-slate-100">
                            {(viewOrder.items || []).map((item, i) => {
                                const isProduct = item.item_type === 'Product';
                                const prod = isProduct ? productBySku.get(item.item_id) : undefined;
                                const mat = !isProduct ? materialById.get(item.item_id) : undefined;
                                return (
                                    <li key={item.id || `${item.item_id}-${i}`} className="flex gap-3 px-4 py-3">
                                        <Thumb url={prod?.image_url} sku={prod?.sku || ''} material={!isProduct} />
                                        <div className="min-w-0 flex-1">
                                            <p className={`text-sm font-semibold leading-snug text-slate-900 ${isProduct ? 'font-mono' : ''}`}>{item.item_name}</p>
                                            <p className="text-xs text-slate-500">
                                                {isProduct ? 'Προϊόν' : 'Υλικό'}
                                                {isProduct && prod?.sku && prod.sku !== item.item_name && <> · <span className="font-mono">{prod.sku}</span></>}
                                                {!isProduct && mat && <> · {MATERIAL_TYPE_LABELS[mat.type] || mat.type}</>}
                                                {item.size_info?.trim() && <> · Μέγεθος: {item.size_info}</>}
                                            </p>
                                            {item.customer_reference?.trim() && <p className="mt-0.5 text-xs text-slate-700"><span className="text-slate-500">Πελάτης:</span> {item.customer_reference}</p>}
                                            {item.notes?.trim() && <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{item.notes}</p>}
                                        </div>
                                        <span className="shrink-0 text-base font-semibold tabular-nums text-slate-900"><span className="sr-only">Ποσότητα: </span>{formatNumber(item.quantity)}</span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </MobileSheet>
            )}
            {receiptOrder && (
                <SupplierReceiptModal
                    order={receiptOrder}
                    onClose={() => setReceiptOrder(null)}
                    onConfirm={confirmSupplierReceipt}
                />
            )}
        </>
    );
}
