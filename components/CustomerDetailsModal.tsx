import { skuTraitTest } from '../utils/skuTraits';
import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import CustomerPhoneFields from './customers/CustomerPhoneFields';
import CustomerVatStatusAlert from './customers/CustomerVatStatusAlert';
import { useCustomerVatLookup } from './customers/useCustomerVatLookup';
import CustomerVatProfileSuggestion from './customers/CustomerVatProfileSuggestion';
import OrderCustomerName from './orders/OrderCustomerName';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { Customer, Order, OrderShipmentItem, OrderStatus, VatRegime } from '../types';
import {
    Phone,
    Mail,
    Save,
    X,
    ShoppingBag,
    Trash2,
    Printer,
    Trophy,
    Users as UsersIcon,
    ArrowRight,
    Gift,
    Copy,
    Check,
    Search,
    ArrowRightLeft,
    HandHeart,
    Wrench,
    Plus,
    Pencil,
    Navigation,
    Store,
    Globe2,
    Star,
    Warehouse,
} from 'lucide-react';
import { INTERNAL_CUSTOMER_ID, RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME } from '../lib/supabase';
import { useUI } from './UIProvider';
import { formatCurrency } from '../utils/pricingEngine';
import { extractRetailClientFromNotes } from '../utils/retailNotes';
import { getNextNamedayForName } from '../utils/namedays';
import { formatGreekDate } from '../utils/deliveryLabels';
import { OrderStatusPill } from './orders/OrderStatusPill';
import { canOfferRemainingTransfer, getCandidateTransferTargetOrders } from '../features/orders/transferHelpers';
import { useAllShipmentItems, useAllShipments } from '../hooks/api/useOrders';
import { useProductionBatches } from '../hooks/api/useProductionBatches';
import { isOrderReadyForShipment } from '../utils/orderReadiness';
import TransferRemainingItemsModal from './TransferRemainingItemsModal';
import CustomerAssortmentPanel from './customers/CustomerAssortmentPanel';
import { CustomerProfileEditor, CustomerProfileSummary, CustomerSocialsPane, SocialIconRow } from './customers/customerProfileUi';
import { useAssortmentIndex, useTerritoryPrefs } from './customers/useCustomerTerritory';
import { getCustomerAssortment, getCustomerAssortmentForOrders, overlapsForCustomer } from '../features/customers/customerAssortment';
import { cleanCustomerProfile, collectCustomerTags, readCustomerProfile, savedSocials } from '../features/customers/customerProfile';
import { useCustomers } from '../hooks/api/useOrders';
import { useConsignmentData } from '../hooks/api/useConsignments';
import { useRepairData } from '../hooks/api/useRepairs';
import { CONSIGNMENT_STATUS_LABELS, consignmentSaleTotal } from '../features/consignments';
import { REPAIR_ORIGIN_LABELS, findLiveRepairBatch } from '../features/repairs';
import { formatGreekDateOnly, formatGreekMoney } from '../features/records';
import ConsignmentBadge from './consignments/ConsignmentBadge';
import RepairBadge from './repairs/RepairBadge';
import RepairStageBadge from './repairs/RepairStageBadge';
import CustomerConsignmentForm from './consignments/CustomerConsignmentForm';
import CustomerRepairForm from './repairs/CustomerRepairForm';
import SkuColorizedText from './SkuColorizedText';
import CustomerVatExemptionFields from './CustomerVatExemptionFields';
import { ActivityBadge, CustomerAvatar, CustomerCategorySummary, FIELD_INPUT, RegionPill, SeverityPill } from './customers/customerUi';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import EmptyState from './ui/EmptyState';
import { Button, IconButton, MetricStrip, OVERLAY, Panel, ProgressBar, SearchField, StatusPill, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW, type Metric } from './ui/kit';
import {
    addressCountryMismatch,
    CountryMismatchHint,
    CountrySelect,
    CustomerBranchesEditor,
    OverseasVatSuggestion,
    withCustomerCountry,
} from './customers/customerProfileFields';
import {
    summarizeCustomerOrders,
    composeBranchAddress,
    customerBranches,
    formatDaysAgo,
    isDomesticCountry,
    normalizeCountry,
    PRECISION_LABEL,
    resolveBranchLocation,
    resolveCustomerLocation,
} from '../features/customers/customerLocation';
import { countryDisplayName } from '../features/customers/greekRegions';
import { isInspectionModeActive } from '../lib/inspectionMode';

export interface CustomerDetailsModalProps {
    customer: Customer;
    orders: Order[];
    onClose: () => void;
    onUpdate: (c: Customer) => Promise<void>;
    onDelete: (id: string) => Promise<void>;
    onPrintOrder?: (o: Order) => void;
    /** Shown as a "Χάρτης" quick action and on the location card. */
    onShowOnMap?: () => void;
    /** Opens another customer's card (neighbours in «Γκάμα & Περιοχή»). */
    onOpenCustomer?: (customerId: string) => void;
    /** With the Λιανική account: show this one person; `orders` must be only theirs. */
    retailClient?: { name: string; phone?: string };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const CLOSED_CONSIGNMENT_STATUSES = new Set(['completed', 'cancelled']);

const netOf = (o: Order) => o.total_price / (1 + (o.vat_rate ?? 0.24));
const formatDate = (iso: string) => new Date(iso).toLocaleDateString('el-GR');

// ---------------------------------------------------------------------------
// Small building blocks
// ---------------------------------------------------------------------------

function OrderIdRow({ orderId, copied, onCopy }: { orderId: string; copied: boolean; onCopy: () => void }) {
    return (
        <div className="flex min-w-0 items-center gap-1">
            <span className="truncate font-mono text-sm font-semibold text-slate-900" title={orderId}>{orderId}</span>
            <button
                type="button"
                onClick={e => { e.stopPropagation(); onCopy(); }}
                className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
                title="Αντιγραφή κωδικού"
                aria-label="Αντιγραφή κωδικού παραγγελίας"
            >
                {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
            </button>
        </div>
    );
}

/** One group of the client's details; groups are separated by a line, not by frames. */
function DetailGroup({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
    return (
        <section className="py-4 first:pt-0 last:pb-0">
            <div className="mb-2 flex min-h-8 items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
                {action}
            </div>
            {children}
        </section>
    );
}

function InfoRow({ label, value, href, copyValue, mono, onCopy }: {
    label: string; value?: React.ReactNode; href?: string; copyValue?: string; mono?: boolean;
    onCopy?: (value: string, label: string) => void;
}) {
    const empty = value === undefined || value === null || value === '';
    const text = `wrap-break-word text-sm font-medium text-slate-900 ${mono ? 'font-mono' : ''}`;
    return (
        <div className="flex items-start gap-1">
            <div className="min-w-0 flex-1 py-1">
                <div className="text-xs text-slate-500">{label}</div>
                {empty ? (
                    <div className="text-sm text-slate-400">—</div>
                ) : href ? (
                    <a href={href} className={`block underline-offset-2 hover:underline ${text}`}>{value}</a>
                ) : (
                    <div className={text}>{value}</div>
                )}
            </div>
            {copyValue && onCopy && (
                <button
                    type="button"
                    onClick={() => onCopy(copyValue, label)}
                    className="mt-2 grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
                    title={`Αντιγραφή: ${label}`}
                    aria-label={`Αντιγραφή: ${label}`}
                >
                    <Copy size={14} />
                </button>
            )}
        </div>
    );
}

function QuickAction({ icon: Icon, label, href, onClick, disabled, title }: {
    icon: typeof Phone; label: string; href?: string; onClick?: () => void; disabled?: boolean; title?: string;
}) {
    const cls = `flex h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-xl border px-1 text-xs font-semibold transition-colors lg:h-9 ${disabled
        ? 'pointer-events-none border-slate-200 text-slate-400'
        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900'}`;
    if (href && !disabled) {
        return <a href={href} className={cls} title={title ?? label}><Icon size={15} aria-hidden /> {label}</a>;
    }
    return <button type="button" onClick={onClick} disabled={disabled} className={cls} title={title ?? label}><Icon size={15} aria-hidden /> {label}</button>;
}

function FormField({ label, hint, children, className = '' }: { label: string; hint?: React.ReactNode; children: React.ReactNode; className?: string }) {
    return (
        <label className={`block ${className}`}>
            <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
            {children}
            {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
        </label>
    );
}

const EDIT_SECTIONS = [
    { id: 'customer-edit-identity', title: 'Ταυτότητα' },
    { id: 'customer-edit-contact', title: 'Επικοινωνία & διεύθυνση' },
    { id: 'customer-edit-branches', title: 'Καταστήματα / υποκαταστήματα' },
    { id: 'customer-edit-vat', title: 'Τιμολόγηση' },
    { id: 'customer-edit-profile', title: 'Προφίλ, social media & όροι' },
    { id: 'customer-edit-notes', title: 'Σημειώσεις' },
] as const;

function EditSection({ index, children }: { index: number; children: React.ReactNode }) {
    const { id, title } = EDIT_SECTIONS[index];
    return (
        <section id={id} className="scroll-mt-4 p-5" aria-labelledby={`${id}-title`}>
            <h3 id={`${id}-title`} className="font-display mb-4 text-lg font-bold text-slate-900">{title}</h3>
            {children}
        </section>
    );
}

// ---------------------------------------------------------------------------

export default function CustomerDetailsModal({
    customer,
    orders,
    onClose,
    onUpdate,
    onDelete,
    onPrintOrder,
    onShowOnMap,
    onOpenCustomer,
    retailClient,
}: CustomerDetailsModalProps) {
    /** Λιανική specifically (end clients from order notes). */
    const isRetailAccount = customer.id === RETAIL_CUSTOMER_ID;
    /** «Εσωτερική παραγγελία»: our own orders, not sales. */
    const isInternalAccount = customer.id === INTERNAL_CUSTOMER_ID;
    /** Any system account: read-only, no identity, no territory. */
    const isRetailSystemCustomer = isRetailAccount || isInternalAccount;
    /** The whole Λιανική account, as opposed to one person inside it. */
    const isRetailOverview = isRetailAccount && !retailClient;
    const [isEditing, setIsEditing] = useState(false);
    const [editForm, setEditForm] = useState<Customer>(customer);
    const [isSaving, setIsSaving] = useState(false);
    const [copiedOrderId, setCopiedOrderId] = useState<string | null>(null);
    const [transferOrder, setTransferOrder] = useState<Order | null>(null);
    const { showToast } = useUI();
    const vatLookup = useCustomerVatLookup(setEditForm);
    const { isSearching: isSearchingAfm, evidence: vatLookupEvidence } = vatLookup;
    const { data: allShipments } = useAllShipments();
    const { data: allShipmentItems } = useAllShipmentItems();
    const { data: batches } = useProductionBatches();
    const { data: consignmentData } = useConsignmentData();
    const { data: repairData } = useRepairData();
    const { data: allCustomers } = useCustomers();
    const assortmentIndex = useAssortmentIndex();
    const territoryPrefs = useTerritoryPrefs();
    const tagSuggestions = useMemo(() => collectCustomerTags(allCustomers), [allCustomers]);
    /** All-time assortment: «τι αγοράζει» on the overview. */
    const assortment = useMemo(
        () => {
            if (!assortmentIndex) return null;
            return retailClient
                ? getCustomerAssortmentForOrders(assortmentIndex, customer.id, new Set(orders.map(o => o.id)), 'all')
                : getCustomerAssortment(assortmentIndex, customer.id, 'all');
        },
        [assortmentIndex, customer.id, retailClient, orders],
    );
    const territoryOverlaps = useMemo(
        () => (assortmentIndex && !isRetailSystemCustomer
            ? overlapsForCustomer(assortmentIndex, customer.id, { radiusKm: territoryPrefs.radiusKm, window: territoryPrefs.window, ignored: territoryPrefs.ignoredSet })
            : []),
        [assortmentIndex, isRetailSystemCustomer, customer.id, territoryPrefs.radiusKm, territoryPrefs.window, territoryPrefs.ignoredSet],
    );
    const customerLocation = useMemo(() => resolveCustomerLocation(customer), [customer]);
    const draftLocation = useMemo(() => resolveCustomerLocation(editForm), [editForm]);
    const branches = useMemo(() => customerBranches(customer), [customer]);
    const isDomestic = isDomesticCountry(customer.country);
    const draftIsDomestic = isDomesticCountry(editForm.country);
    const countryName = countryDisplayName(normalizeCountry(customer.country));
    const inspectionLocked = isInspectionModeActive();
    /** Main place for the location card: main shop, else fiscal seat. */
    const mainBranch = branches[0] ?? null;
    const mainLocation = useMemo(
        () => (mainBranch ? resolveBranchLocation(customer, mainBranch) : customerLocation),
        [customer, mainBranch, customerLocation],
    );

    const customerConsignments = useMemo(
        () => (consignmentData?.consignments || []).filter(entry => entry.customer_id === customer.id),
        [consignmentData?.consignments, customer.id]
    );
    const customerRepairs = useMemo(
        () => (repairData?.repairItems || []).filter(entry => entry.customer_id === customer.id),
        [repairData?.repairItems, customer.id]
    );
    const openConsignments = customerConsignments.filter(c => !CLOSED_CONSIGNMENT_STATUSES.has(c.status)).length;
    const openRepairs = customerRepairs.filter(r => !r.is_archived).length;

    const shipmentItemsByOrderId = useMemo(() => {
        const map = new Map<string, OrderShipmentItem[]>();
        if (!allShipments || !allShipmentItems) return map;
        const shipmentToOrder = new Map(allShipments.map(shipment => [shipment.id, shipment.order_id]));
        for (const item of allShipmentItems) {
            const orderId = shipmentToOrder.get(item.shipment_id);
            if (!orderId) continue;
            const existing = map.get(orderId);
            if (existing) existing.push(item);
            else map.set(orderId, [item]);
        }
        return map;
    }, [allShipments, allShipmentItems]);

    const shippedQtyByOrderId = useMemo(() => {
        const map = new Map<string, number>();
        shipmentItemsByOrderId.forEach((items, orderId) => {
            map.set(orderId, items.reduce((sum, item) => sum + item.quantity, 0));
        });
        return map;
    }, [shipmentItemsByOrderId]);

    const batchesByOrderId = useMemo(() => {
        const map = new Map<string, NonNullable<typeof batches>>();
        (batches ?? []).forEach(batch => {
            if (!batch.order_id) return;
            const existing = map.get(batch.order_id);
            if (existing) existing.push(batch);
            else map.set(batch.order_id, [batch]);
        });
        return map;
    }, [batches]);

    type NormalTab = 'overview' | 'details' | 'orders' | 'assortment' | 'consignments' | 'repairs';
    type RetailTab = 'overview' | 'end_clients' | 'categories' | 'orders';
    const [activeTab, setActiveTab] = useState<NormalTab | RetailTab>('overview');
    const [assortmentSection, setAssortmentSection] = useState<'range' | 'territory' | 'ideas'>('range');
    const openAssortment = (section: 'range' | 'territory' | 'ideas') => { setAssortmentSection(section); setActiveTab('assortment'); };
    /** Open the social pane of the editor directly. */
    const [editFocus, setEditFocus] = useState<'socials' | null>(null);
    const [serviceForm, setServiceForm] = useState<'consignment' | 'repair' | null>(null);
    const [orderQuery, setOrderQuery] = useState('');

    useEffect(() => {
        setEditForm(customer);
        setIsEditing(false);
        setActiveTab('overview');
        setAssortmentSection('range');
        setOrderQuery('');
    }, [customer.id]);

    useEffect(() => {
        if (!isEditing) setEditForm(customer);
    }, [customer, isEditing]);

    useEffect(() => {
        if (!isEditing || editFocus !== 'socials') return;
        const id = window.setTimeout(() => document.getElementById('customer-edit-profile')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
        return () => window.clearTimeout(id);
    }, [isEditing, editFocus]);

    // Esc closes the card, but never discards an edit in progress or the card under another window.
    useEscapeToClose(() => {
        if (isEditing || transferOrder || serviceForm) return;
        onClose();
    });

    const stats = useMemo(() => {
        const customerOrders = orders
            .filter(
                o =>
                    o.status !== OrderStatus.Cancelled &&
                    (o.customer_id === customer.id || o.customer_name === customer.full_name)
            )
            .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

        const totalSpent = customerOrders.reduce((acc, o) => acc + netOf(o), 0);
        // Use the directory's customer-id association for the category as well.
        const summary = summarizeCustomerOrders(orders.filter(o => o.customer_id === customer.id));
        const orderCount = customerOrders.length;
        const avgOrderValue = orderCount > 0 ? totalSpent / orderCount : 0;

        const totalItems = customerOrders.reduce((acc, o) => acc + o.items.reduce((sum, item) => sum + (item.quantity || 0), 0), 0);

        const latestOrder = customerOrders[0];
        const oldestOrder = customerOrders[customerOrders.length - 1];
        const daysSinceLast = latestOrder ? Math.max(0, Math.floor((Date.now() - new Date(latestOrder.created_at).getTime()) / DAY_MS)) : null;

        let activeMonths = 0;
        if (latestOrder && oldestOrder) {
            activeMonths = Math.max(
                1,
                Math.round((new Date(latestOrder.created_at).getTime() - new Date(oldestOrder.created_at).getTime()) / (DAY_MS * 30))
            );
        }

        const yearAgo = Date.now() - 365 * DAY_MS;
        const last12mSpent = customerOrders
            .filter(o => new Date(o.created_at).getTime() >= yearAgo)
            .reduce((acc, o) => acc + netOf(o), 0);

        return {
            totalSpent,
            last12mSpent,
            orderCount,
            avgOrderValue,
            history: customerOrders,
            totalItems,
            latestOrder,
            firstOrder: oldestOrder,
            daysSinceLast,
            summary,
            activeMonths,
        };
    }, [customer, orders]);

    const canTransferOrderFromCustomerList = useCallback((order: Order) => {
        const candidateTargets = getCandidateTransferTargetOrders(order, stats.history);
        if (candidateTargets.length === 0) return false;
        return canOfferRemainingTransfer(
            order,
            shipmentItemsByOrderId.get(order.id) || [],
            isOrderReadyForShipment(order, batchesByOrderId.get(order.id), shippedQtyByOrderId.get(order.id)),
        );
    }, [batchesByOrderId, shipmentItemsByOrderId, shippedQtyByOrderId, stats.history]);

    const filteredOrders = useMemo(() => {
        const q = orderQuery.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        if (!q) return stats.history;
        const hasTraits = skuTraitTest(orderQuery);
        return stats.history.filter(o => {
            if (hasTraits) return o.items.some(item => hasTraits({ sku: item.sku, suffix: item.variant_suffix, product: item.product_details }));
            if (o.id.toLowerCase().includes(q)) return true;
            const dateStr = new Date(o.created_at).toLocaleDateString('el-GR');
            if (dateStr.toLowerCase().includes(q)) return true;
            if (o.items.some(item => {
                const haystack = [
                    item.sku,
                    item.variant_suffix,
                    item.product_details?.category,
                    item.product_details?.description,
                    item.notes,
                ]
                    .filter(Boolean)
                    .join(' ')
                    .toLowerCase()
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '');
                return haystack.includes(q);
            })) return true;
            if (isRetailAccount) {
                const raw = extractRetailClientFromNotes(o.notes).retailClientLabel || '';
                const label = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
                if (label.includes(q)) return true;
            }
            return false;
        });
    }, [stats.history, orderQuery, isRetailAccount]);

    const retailOrdersWithLabels = useMemo(() => (isRetailAccount
        ? stats.history.map(o => ({ order: o, retailClientLabel: extractRetailClientFromNotes(o.notes).retailClientLabel }))
        : []), [isRetailAccount, stats.history]);

    const retailClientStats = useMemo(() => {
        if (!isRetailAccount) return [];
        const clientMap: Record<string, { name: string; orderCount: number; totalRevenue: number }> = {};
        retailOrdersWithLabels.forEach(({ order, retailClientLabel }) => {
            const label = retailClientLabel || 'Χωρίς τελικό πελάτη';
            if (!clientMap[label]) clientMap[label] = { name: label, orderCount: 0, totalRevenue: 0 };
            clientMap[label].orderCount += 1;
            clientMap[label].totalRevenue += netOf(order);
        });
        return Object.values(clientMap).sort((a, b) => b.totalRevenue - a.totalRevenue).slice(0, 10);
    }, [retailOrdersWithLabels, isRetailAccount]);

    const handleSave = async () => {
        if (isRetailSystemCustomer) {
            showToast('Ο πελάτης Λιανική είναι μόνο για ανάγνωση.', 'error');
            return;
        }
        if (!editForm.full_name.trim()) {
            showToast('Το ονοματεπώνυμο είναι υποχρεωτικό.', 'error');
            return;
        }
        if (editForm.vat_rate === 0 && !editForm.vat_exemption_category) {
            showToast('Επιλέξτε την πραγματική αιτία απαλλαγής ΦΠΑ.', 'error');
            return;
        }
        const cleanBranches = (Array.isArray(editForm.branches) ? editForm.branches : [])
            .filter(b => b.label?.trim() || b.street?.trim() || b.city?.trim())
            .map((b, index) => ({ ...b, label: b.label?.trim() || `Κατάστημα ${index + 1}` }));
        if (cleanBranches.length > 0 && !cleanBranches.some(b => b.is_primary)) cleanBranches[0] = { ...cleanBranches[0], is_primary: true };
        const payload: Customer = {
            ...editForm,
            country: normalizeCountry(editForm.country),
            vat_number: draftIsDomestic
                ? editForm.vat_number
                : (editForm.vat_number || '').toUpperCase().replace(/\s+/g, ''),
            branches: cleanBranches,
            profile: cleanCustomerProfile(editForm.profile ?? {}),
        };
        // Customers that never had a profile don't send an empty one.
        if (customer.profile === undefined && Object.keys(payload.profile ?? {}).length === 0) delete payload.profile;
        if (!(await vatLookup.confirmSave(editForm.vat_number))) return;
        setIsSaving(true);
        try {
            await onUpdate(payload);
            setIsEditing(false);
        } catch (e) {
            console.error('Save error:', e);
        } finally {
            setIsSaving(false);
        }
    };

    const handleAfmLookup = async () => {
        await vatLookup.lookup(editForm.vat_number);
    };

    const copyOrderId = useCallback(
        async (orderId: string) => {
            try {
                await navigator.clipboard.writeText(orderId);
                setCopiedOrderId(orderId);
                showToast('Ο κωδικός παραγγελίας αντιγράφηκε', 'success');
                window.setTimeout(() => setCopiedOrderId(id => (id === orderId ? null : id)), 2000);
            } catch {
                showToast('Δεν ήταν δυνατή η αντιγραφή', 'error');
            }
        },
        [showToast]
    );

    const copyValue = useCallback(async (value: string, label: string) => {
        try {
            await navigator.clipboard.writeText(value);
            showToast(`${label}: αντιγράφηκε`, 'success');
        } catch {
            showToast('Δεν ήταν δυνατή η αντιγραφή', 'error');
        }
    }, [showToast]);

    const startEditing = (focus: 'socials' | null = null) => {
        setEditForm({ ...customer, profile: readCustomerProfile(customer) });
        setEditFocus(focus);
        setIsEditing(true);
    };
    const cancelEditing = () => {
        setEditForm(customer);
        setIsEditing(false);
    };

    const retailTabList: { id: RetailTab; label: string; count?: number }[] = [
        { id: 'overview', label: 'Επισκόπηση' },
        { id: 'end_clients', label: 'Τελικοί πελάτες' },
        { id: 'categories', label: 'Είδη' },
        { id: 'orders', label: 'Παραγγελίες', count: stats.orderCount },
    ];
    const normalTabList: { id: NormalTab; label: string; shortLabel?: string; count?: number; narrowOnly?: boolean }[] = [
        { id: 'overview', label: 'Επισκόπηση' },
        { id: 'details', label: 'Στοιχεία', narrowOnly: true },
        { id: 'orders', label: 'Παραγγελίες', count: stats.orderCount },
        { id: 'assortment', label: 'Γκάμα & Περιοχή', shortLabel: 'Γκάμα', count: territoryOverlaps.length || undefined },
        { id: 'consignments', label: 'Παρακαταθήκες', count: customerConsignments.length },
        { id: 'repairs', label: 'Επισκευές', count: customerRepairs.length },
    ];
    const tabList = isRetailOverview ? retailTabList : isRetailSystemCustomer ? retailTabList.filter(t => t.id !== 'end_clients') : normalTabList;

    /** Λιανική is a bucket for many real clients — no single identity, nameday, or "VIP" person. */
    const nextNameday =
        !isRetailSystemCustomer && customer.full_name && customer.full_name !== RETAIL_CUSTOMER_NAME
            ? getNextNamedayForName(customer.full_name)
            : null;
    const isVip = stats.summary.tier === 'top' && !isRetailSystemCustomer;
    const vatPercent = formatDecimal(((customer.vat_rate ?? 0.24) * 100), 0);

    // -----------------------------------------------------------------------
    // Sections
    // -----------------------------------------------------------------------

    /** One-click fix when the address names another country than the «Χώρα» field. */
    const [isFixingCountry, setIsFixingCountry] = useState(false);
    useRestartDraft('Στοιχεία πελάτη', editForm, { enabled: isEditing, identity: customer.id, busy: isSaving });

    const fixCountry = async (code: string) => {
        setIsFixingCountry(true);
        try {
            await onUpdate(withCustomerCountry(customer, code));
        } catch (e) {
            console.error('Country fix error:', e);
        } finally {
            setIsFixingCountry(false);
        }
    };

    const savedProfile = readCustomerProfile(customer);
    const hasProfileSummary = Boolean(
        savedProfile.contacts?.length || savedProfile.shop_type || savedProfile.positioning || savedProfile.clientele
        || savedProfile.season || savedProfile.opening_hours || savedProfile.payment_method || savedProfile.credit_days
        || savedProfile.credit_limit || savedProfile.tags?.length || savedProfile.exclusivity,
    );

    const editLink = (label: string) => <Button size="sm" variant="quiet" className="-mr-2.5" onClick={() => startEditing()}>{label}</Button>;

    const detailsSections = (
        <div className="divide-y divide-slate-200">
            {!isRetailSystemCustomer && addressCountryMismatch(customer) && !inspectionLocked && (
                <div className="pb-4"><CountryMismatchHint customer={customer} onFix={fixCountry} busy={isFixingCountry} /></div>
            )}
            <DetailGroup title="Επικοινωνία">
                <InfoRow label="Κινητό" value={customer.mobile_phone} copyValue={customer.mobile_phone} onCopy={copyValue} />
                <InfoRow label="Σταθερό" value={customer.landline_phone} copyValue={customer.landline_phone} onCopy={copyValue} />
                {customer.phone_unclassified && <InfoRow label="Τηλέφωνο προς έλεγχο" value={customer.phone_unclassified} />}
                <InfoRow label="Email" value={customer.email} href={customer.email ? `mailto:${customer.email}` : undefined} copyValue={customer.email} onCopy={copyValue} />
                <InfoRow
                    label="Φορολογική έδρα · παραστατικά"
                    value={customer.address ? (
                        <span className="block">
                            {customer.address}
                            {!isDomestic && <span className="block text-xs text-slate-600">{countryName}</span>}
                            {branches.length === 0 && <span className="mt-1 flex font-normal"><RegionPill location={customerLocation} /></span>}
                        </span>
                    ) : (!isDomestic ? countryName : undefined)}
                    copyValue={customer.address}
                    onCopy={copyValue}
                />
            </DetailGroup>
            <DetailGroup title="Φορολογικά στοιχεία">
                {isRetailSystemCustomer ? <p className="text-sm leading-relaxed text-slate-600">{isInternalAccount
                    ? 'Καρτέλα του συστήματος για παραγγελίες προς δικό μας απόθεμα. Δεν έχει ΑΦΜ και δεν εκδίδονται παραστατικά.'
                    : 'Γενική καρτέλα λιανικών πωλήσεων, χωρίς δικό της ΑΦΜ. Για τιμολόγιο χρησιμοποιήστε ξεχωριστή καρτέλα με τα πραγματικά στοιχεία του πελάτη.'}</p> : <>
                    <InfoRow label={isDomestic ? 'ΑΦΜ' : 'VAT / Tax ID'} value={customer.vat_number} mono copyValue={customer.vat_number} onCopy={copyValue} />
                    {isDomestic
                        ? <InfoRow label="ΔΟΥ" value={customer.tax_office} />
                        : <InfoRow label="Χώρα" value={countryName} />}
                    <InfoRow label="Επάγγελμα" value={customer.profession} />
                    <InfoRow
                        label="Καθεστώς ΦΠΑ"
                        value={customer.vat_rate === 0 ? <StatusPill tone="warning">{vatPercent}% ΦΠΑ</StatusPill> : `${vatPercent}% ΦΠΑ`}
                    />
                    {customer.vat_rate === 0 && (
                        <div className="mt-1 rounded-xl bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-950">
                            <div className="font-semibold">Αιτία απαλλαγής myDATA: {customer.vat_exemption_category || 'δεν έχει οριστεί'}</div>
                            {customer.vat_exemption_legal_note && <div className="mt-0.5">{customer.vat_exemption_legal_note}</div>}
                        </div>
                    )}
                </>}
            </DetailGroup>
            <DetailGroup title={`Καταστήματα${branches.length ? ` (${branches.length})` : ''}`} action={editLink(branches.length ? 'Διαχείριση' : 'Προσθήκη')}>
                {branches.length === 0 ? (
                    <p className="text-xs leading-relaxed text-slate-500">
                        Χωρίς καταχωρημένα καταστήματα — στον χάρτη χρησιμοποιείται η φορολογική έδρα.
                    </p>
                ) : (
                    <ul className="space-y-3">
                        {branches.map(branch => {
                            const location = resolveBranchLocation(customer, branch);
                            const address = composeBranchAddress(branch);
                            return (
                                <li key={branch.id}>
                                    <div className="flex items-center gap-1.5 text-sm">
                                        <span className="truncate font-semibold text-slate-900">{branch.label}</span>
                                        {branch.is_primary && <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-laurel-700"><Star size={12} className="fill-laurel-500 text-laurel-500" aria-hidden /> Κύριο</span>}
                                    </div>
                                    {address && (
                                        <div className="flex items-start gap-1 text-sm text-slate-700">
                                            <span className="min-w-0 flex-1 wrap-break-word">{address}</span>
                                            <button type="button" onClick={() => copyValue(address, branch.label)} className="grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-900" title="Αντιγραφή διεύθυνσης" aria-label={`Αντιγραφή διεύθυνσης: ${branch.label}`}><Copy size={14} /></button>
                                        </div>
                                    )}
                                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                                        <RegionPill location={location} />
                                        {branch.phone && (
                                            <a href={`tel:${branch.phone}`} className="inline-flex items-center gap-1 text-xs font-medium tabular-nums text-slate-700 underline-offset-2 hover:underline">
                                                <Phone size={12} className="text-slate-400" aria-hidden /> {branch.phone}
                                            </a>
                                        )}
                                    </div>
                                    {(branch.contact_person || branch.notes) && (
                                        <div className="mt-1 text-xs text-slate-500">{[branch.contact_person, branch.notes].filter(Boolean).join(' · ')}</div>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </DetailGroup>
            <DetailGroup title="Σημειώσεις" action={editLink('Επεξεργασία')}>
                <p className={`whitespace-pre-wrap wrap-break-word text-sm leading-relaxed ${customer.notes ? 'text-slate-800' : 'text-slate-500'}`}>
                    {customer.notes || 'Καμία σημείωση.'}
                </p>
            </DetailGroup>
            {!isRetailSystemCustomer && hasProfileSummary && (
                <DetailGroup title="Προφίλ & εμπορικοί όροι" action={editLink('Επεξεργασία')}>
                    <CustomerProfileSummary customer={customer} collectionNames={assortmentIndex?.collections} />
                </DetailGroup>
            )}
            {!isRetailSystemCustomer && (
                <div className="pt-4">
                    <CustomerSocialsPane customer={customer} onEdit={inspectionLocked ? undefined : () => startEditing('socials')} />
                </div>
            )}
        </div>
    );

    const recentOrdersCard = (
        <Panel
            flush
            className="min-w-0 self-start overflow-hidden"
            title="Πρόσφατες παραγγελίες"
            actions={stats.orderCount > 0 ? (
                <Button size="sm" variant="quiet" onClick={() => setActiveTab('orders')}>Όλες ({formatNumber(stats.orderCount)}) <ArrowRight size={14} aria-hidden /></Button>
            ) : undefined}
        >
            {stats.history.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                    {stats.history.slice(0, 5).map(o => (
                        <li key={o.id} className="flex items-center gap-3 px-5 py-2.5">
                            <div className="min-w-0 flex-1">
                                <OrderIdRow orderId={o.id} copied={copiedOrderId === o.id} onCopy={() => copyOrderId(o.id)} />
                                <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                                    <span className="tabular-nums">{formatDate(o.created_at)} · {formatCount(o.items.length, 'είδος', 'είδη')}</span>
                                    {isRetailOverview && <span className="text-sm font-medium text-slate-900"><OrderCustomerName order={o} /></span>}
                                </div>
                            </div>
                            <div className="flex shrink-0 flex-col items-end gap-1 @2xl:flex-row @2xl:items-center @2xl:gap-3">
                                <OrderStatusPill status={o.status} />
                                <span className="min-w-24 text-right text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(netOf(o))}</span>
                            </div>
                        </li>
                    ))}
                </ul>
            ) : (
                <EmptyState variant="plain" size="compact" icon={ShoppingBag} title="Δεν υπάρχουν παραγγελίες ακόμα." />
            )}
        </Panel>
    );

    /** Jewellery kinds bought (all time), from the shared assortment index. */
    const categoriesBars = (limit: number) => (
        !assortment ? (
            <div className="space-y-3">{[0, 1, 2].map(i => <div key={i} className="h-7 animate-pulse rounded-lg bg-slate-100" />)}</div>
        ) : assortment.kinds.length > 0 ? (
            <div className="space-y-3">
                {assortment.kinds.slice(0, limit).map(item => (
                    <div key={item.key}>
                        <div className="mb-1.5 flex items-baseline justify-between gap-2">
                            <span className="truncate text-sm font-medium text-slate-900">{item.label}</span>
                            <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatNumber(item.qty)} τεμ. · {formatNumber(item.skuCount)} κωδ.</span>
                        </div>
                        <ProgressBar value={Math.max(4, item.share)} label={`${item.label}: ${Math.round(item.share)}%`} tone="neutral" />
                    </div>
                ))}
                {assortment.collections.length > 0 && (
                    <p className="text-xs leading-relaxed text-slate-500">
                        Συλλογές: {assortment.collections.slice(0, 4).map(c => `${c.label} (${formatNumber(c.qty)})`).join(' · ')}
                    </p>
                )}
            </div>
        ) : (
            <p className="py-4 text-sm text-slate-500">Δεν υπάρχουν δεδομένα αγορών.</p>
        )
    );

    const worstOverlap = territoryOverlaps[0] ?? null;
    const sharedSkuCount = new Set(territoryOverlaps.flatMap(o => o.sharedSkus.map(x => x.sku))).size;

    const priceNote = stats.orderCount > 0 && (
        <p className="text-xs text-slate-500">Τιμές χωρίς ΦΠΑ · Ακυρωμένες παραγγελίες εξαιρούνται</p>
    );

    /** Words, not a figure: smaller, so «πριν 2 μήνες» stays on one line. */
    const lastOrderText = <span className="text-base leading-6">{stats.latestOrder ? formatDaysAgo(stats.daysSinceLast) : '—'}</span>;

    const normalMetrics: Metric[] = [
        { id: 'net', label: 'Καθαρός τζίρος', value: formatCurrency(stats.totalSpent), hint: `${formatCurrency(stats.last12mSpent)} σε 12 μήνες` },
        { id: 'orders', label: 'Παραγγελίες', value: formatNumber(stats.orderCount), hint: `${formatCount(stats.totalItems, 'τεμάχιο', 'τεμάχια')} συνολικά` },
        { id: 'average', label: 'Μέση αξία', value: formatCurrency(stats.avgOrderValue), hint: 'ανά παραγγελία' },
        { id: 'last', label: 'Τελευταία παραγγελία', value: lastOrderText, hint: stats.latestOrder ? formatDate(stats.latestOrder.created_at) : 'Καμία ακόμα' },
    ];

    const normalOverview = (
        <div className="space-y-5">
            <MetricStrip label="Σύνοψη πελάτη" items={normalMetrics} />

            <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1fr)_19rem]">
                <div className="min-w-0 space-y-3">
                    {recentOrdersCard}
                    {priceNote}
                </div>

                <div className="min-w-0 divide-y divide-slate-200 self-start rounded-2xl border border-slate-200 bg-white">
                    <div className="p-4"><CustomerCategorySummary summary={stats.summary} plain /></div>

                    <section className="p-4">
                        <h3 className="mb-3 text-sm font-semibold text-slate-900">Τι αγοράζει</h3>
                        {categoriesBars(4)}
                        {Boolean(assortment?.kinds.length) && (
                            <Button size="sm" variant="quiet" className="-ml-2.5 mt-2" onClick={() => openAssortment('range')}>
                                Γκάμα: κωδικοί & συλλογές <ArrowRight size={14} aria-hidden />
                            </Button>
                        )}
                    </section>

                    <section className="p-4">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                            <h3 className="text-sm font-semibold text-slate-900">Περιοχή</h3>
                            {worstOverlap && <SeverityPill severity={worstOverlap.severity} />}
                        </div>
                        {!assortmentIndex ? (
                            <div className="h-10 animate-pulse rounded-xl bg-slate-100" />
                        ) : !worstOverlap ? (
                            <p className="text-sm leading-relaxed text-slate-600">Κανένας γειτονικός πελάτης σε {territoryPrefs.radiusKm.toLocaleString('el-GR')} km δεν έχει ίδιους κωδικούς ή συλλογές.</p>
                        ) : (
                            <p className="text-sm text-slate-600">
                                <b className="font-semibold text-slate-900">{formatNumber(territoryOverlaps.length)}</b> {territoryOverlaps.length === 1 ? 'γειτονικός πελάτης' : 'γειτονικοί πελάτες'} με κοινή γκάμα
                                {sharedSkuCount ? ` · ${formatNumber(sharedSkuCount)} κοινοί κωδικοί` : ''}.
                            </p>
                        )}
                        <div className="mt-3 flex flex-wrap gap-2">
                            <Button size="sm" onClick={() => openAssortment('territory')}>Επικαλύψεις</Button>
                            <Button size="sm" onClick={() => openAssortment('ideas')}>Προτάσεις</Button>
                        </div>
                    </section>

                    <section className="p-4">
                        <h3 className="mb-1 text-sm font-semibold text-slate-900">Εξυπηρέτηση</h3>
                        {([
                            { kind: 'consignment', tab: 'consignments', label: 'Ενεργές παρακαταθήκες', count: openConsignments, add: 'Νέα παρακαταθήκη' },
                            { kind: 'repair', tab: 'repairs', label: 'Ανοιχτές επισκευές', count: openRepairs, add: 'Νέα επισκευή' },
                        ] as const).map(row => (
                            <div key={row.kind} className="flex items-center gap-1">
                                <button type="button" onClick={() => setActiveTab(row.tab)} className="-ml-2 flex min-h-10 min-w-0 flex-1 items-center justify-between gap-3 rounded-lg px-2 text-left text-sm text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900">
                                    {row.label}
                                    <span className={`font-semibold tabular-nums ${row.count ? 'text-slate-900' : 'text-slate-400'}`}>{formatNumber(row.count)}</span>
                                </button>
                                <IconButton icon={Plus} size="sm" label={row.add} onClick={() => setServiceForm(row.kind)} />
                            </div>
                        ))}
                    </section>

                    <section className="p-4">
                        <h3 className="mb-2 text-sm font-semibold text-slate-900">
                            {branches.length > 1 ? `Καταστήματα (${branches.length})` : mainBranch ? 'Κατάστημα' : 'Τοποθεσία'}
                        </h3>
                        {mainBranch && <div className="mb-0.5 flex items-center gap-1 text-xs font-medium text-laurel-700"><Star size={12} className="shrink-0 fill-laurel-500 text-laurel-500" aria-hidden /> {mainBranch.label}</div>}
                        <div className="text-sm font-medium text-slate-900">{mainLocation.town || mainLocation.unitLabel || 'Άγνωστη περιοχή'}</div>
                        <div className="text-xs text-slate-500">
                            {[mainLocation.unitLabel !== mainLocation.town ? mainLocation.unitLabel : null, mainLocation.periferiaLabel].filter(Boolean).join(' · ') || 'Συμπληρώστε ΤΚ και πόλη στη διεύθυνση.'}
                        </div>
                        <div className="text-xs text-slate-500">{PRECISION_LABEL[mainLocation.precision]}{mainLocation.postalCode ? ` · ΤΚ ${mainLocation.postalCode}` : ''}</div>
                        {branches.length > 1 && (
                            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">
                                {branches.slice(1).map(branch => <RegionPill key={branch.id} location={resolveBranchLocation(customer, branch)} />)}
                            </div>
                        )}
                        {onShowOnMap && mainLocation.coords && (
                            <Button size="sm" icon={Navigation} className="mt-3" onClick={onShowOnMap}>Προβολή στον χάρτη</Button>
                        )}
                    </section>
                </div>
            </div>
        </div>
    );

    const retailOverview = (
        <div className="space-y-5">
            <p className="text-sm leading-relaxed text-slate-600">
                {isInternalAccount ? (
                    <>
                        <b className="font-semibold text-slate-900">Εσωτερικές παραγγελίες.</b> Παραγγελίες που κάνουμε για δικό μας απόθεμα (π.χ. έκθεση, δειγματολόγιο).
                        Περνούν κανονικά από την παραγωγή, αλλά <b className="font-semibold text-slate-900">δεν μετράνε</b> σε πωλήσεις, στατιστικά, προμήθειες πλασιέ, χάρτη πελατών και παραστατικά.
                        Οι αξίες παρακάτω είναι ενδεικτικές τιμές καταλόγου.
                    </>
                ) : retailClient ? (
                    <><b className="font-semibold text-slate-900">Πελάτης λιανικής.</b> Η καρτέλα συγκεντρώνει τις παραγγελίες λιανικής με αυτό το όνομα.</>
                ) : (
                    <>
                        <b className="font-semibold text-slate-900">Συλλογικός λογαριασμός λιανικής.</b> Δεν αντιστοιχεί σε ένα νομικό πρόσωπο — οι τελικοί πελάτες
                        αναδεικνύονται από τις σημειώσεις των παραγγελιών.
                    </>
                )}
            </p>
            <MetricStrip label="Σύνοψη παραγγελιών" items={[
                { id: 'net', label: isInternalAccount ? 'Αξία καταλόγου' : 'Καθαρός τζίρος', value: formatCurrency(stats.totalSpent), hint: `${formatCurrency(stats.last12mSpent)} σε 12 μήνες` },
                { id: 'orders', label: 'Παραγγελίες', value: formatNumber(stats.orderCount), hint: `μέσος όρος ${formatCurrency(stats.avgOrderValue)}` },
                { id: 'items', label: 'Τεμάχια', value: formatNumber(stats.totalItems), hint: `${formatNumber(stats.activeMonths)} ενεργοί μήνες` },
                { id: 'last', label: 'Τελευταία', value: lastOrderText, hint: stats.latestOrder ? formatDate(stats.latestOrder.created_at) : undefined },
            ]} />
            <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1fr)_19rem]">
                <div className="min-w-0 space-y-3">
                    {recentOrdersCard}
                    {priceNote}
                </div>
                <Panel title="Κορυφαία είδη" className="self-start">{categoriesBars(5)}</Panel>
            </div>
        </div>
    );

    const ordersTab = (
        <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <SearchField skuAware
                    className="flex-1"
                    label="Αναζήτηση παραγγελίας"
                    value={orderQuery}
                    onChange={setOrderQuery}
                    placeholder={isRetailOverview ? 'Κωδικός, ημερομηνία, τελικός πελάτης…' : 'Κωδικός, ημερομηνία, SKU ή κατηγορία…'}
                />
                <span className="shrink-0 text-xs tabular-nums text-slate-500" role="status">
                    {filteredOrders.length === stats.history.length
                        ? `${formatCount(stats.history.length, 'παραγγελία', 'παραγγελίες')}`
                        : `${formatNumber(filteredOrders.length)} από ${formatNumber(stats.history.length)}`}
                </span>
            </div>

            {filteredOrders.length > 0 && (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    <table className="w-full table-fixed text-sm">
                        <thead className={TABLE_HEAD}>
                            <tr>
                                <th scope="col" className="py-2.5 pl-4 pr-3">Παραγγελία</th>
                                <th scope="col" className="hidden w-28 px-3 py-2.5 @2xl:table-cell">Ημερομηνία</th>
                                <th scope="col" className="hidden w-40 px-3 py-2.5 @2xl:table-cell">Κατάσταση</th>
                                <th scope="col" className="hidden w-16 px-3 py-2.5 text-right @3xl:table-cell">Είδη</th>
                                <th scope="col" className="hidden w-28 px-3 py-2.5 text-right @3xl:table-cell">Με ΦΠΑ</th>
                                <th scope="col" className="w-28 px-3 py-2.5 text-right">Καθαρή αξία</th>
                                <th scope="col" className="w-20 py-2.5 pr-3"><span className="sr-only">Ενέργειες</span></th>
                            </tr>
                        </thead>
                        <tbody>
                            {filteredOrders.map(o => (
                                <tr key={o.id} className={TABLE_ROW}>
                                    <td className="py-2 pl-4 pr-3">
                                        <OrderIdRow orderId={o.id} copied={copiedOrderId === o.id} onCopy={() => copyOrderId(o.id)} />
                                        {isRetailOverview && <div className="truncate font-medium text-slate-900"><OrderCustomerName order={o} /></div>}
                                        <div className="mt-0.5 space-y-1 text-xs tabular-nums text-slate-500 @3xl:hidden">
                                            <div className="@2xl:hidden">{formatDate(o.created_at)}</div>
                                            <div>{formatCount(o.items.length, 'είδος', 'είδη')} · με ΦΠΑ {formatCurrency(o.total_price)}</div>
                                            <div className="@2xl:hidden"><OrderStatusPill status={o.status} /></div>
                                        </div>
                                    </td>
                                    <td className="hidden px-3 py-2 tabular-nums text-slate-600 @2xl:table-cell">{formatDate(o.created_at)}</td>
                                    <td className="hidden px-3 py-2 @2xl:table-cell"><OrderStatusPill status={o.status} /></td>
                                    <td className={`hidden px-3 py-2 text-slate-600 @3xl:table-cell ${TABLE_NUMBER}`}>{formatNumber(o.items.length)}</td>
                                    <td className={`hidden px-3 py-2 text-slate-600 @3xl:table-cell ${TABLE_NUMBER}`}>{formatCurrency(o.total_price)}</td>
                                    <td className={`px-3 py-2 font-semibold text-slate-900 ${TABLE_NUMBER}`}>{formatCurrency(netOf(o))}</td>
                                    <td className="py-2 pr-3">
                                        <div className="flex justify-end">
                                            {canTransferOrderFromCustomerList(o) && (
                                                <IconButton icon={ArrowRightLeft} size="sm" label="Μεταφορά υπολοίπου σε άλλη παραγγελία" onClick={() => setTransferOrder(o)} />
                                            )}
                                            {onPrintOrder && (
                                                <IconButton icon={Printer} size="sm" label="Εκτύπωση" onClick={() => onPrintOrder(o)} />
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {stats.history.length > 0 && filteredOrders.length === 0 && (
                <EmptyState icon={Search} title={`Κανένα αποτέλεσμα για «${orderQuery}»`} hint="Δοκιμάστε άλλο κείμενο." />
            )}
            {stats.history.length === 0 && <EmptyState icon={ShoppingBag} title="Δεν υπάρχουν παραγγελίες." />}
        </div>
    );

    const consignmentsTab = (
        <Panel
            flush
            className="overflow-hidden"
            title="Παρακαταθήκες"
            description={`${formatNumber(openConsignments)} ενεργές · ${formatNumber(customerConsignments.length)} συνολικά`}
            actions={<Button icon={Plus} onClick={() => setServiceForm('consignment')}>Νέα παρακαταθήκη</Button>}
        >
            {customerConsignments.length === 0 ? (
                <EmptyState variant="plain" icon={HandHeart} title="Δεν υπάρχουν παρακαταθήκες για αυτόν τον πελάτη." />
            ) : (
                <ul className="divide-y divide-slate-100">
                    {customerConsignments.map(entry => {
                        const lines = (consignmentData?.consignmentLines || []).filter(line => line.consignment_id === entry.id);
                        const pending = lines.reduce((sum, line) => sum + line.pending_quantity, 0);
                        const value = lines.reduce((sum, line) => sum + consignmentSaleTotal(line, line.pending_quantity, consignmentData?.consignmentSettlements), 0);
                        return (
                            <li key={entry.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-5 py-3">
                                <div className="min-w-0 flex-1 basis-56">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-sm font-semibold text-slate-900">{entry.code}</span>
                                        <ConsignmentBadge compact />
                                        <StatusPill>{CONSIGNMENT_STATUS_LABELS[entry.status]}</StatusPill>
                                    </div>
                                    <div className="mt-1 text-xs text-slate-500">Επανέλεγχος {formatGreekDateOnly(entry.review_due_at)} · {formatNumber(lines.length)} γραμμές</div>
                                </div>
                                <div className="flex gap-6 text-right tabular-nums">
                                    <div className="w-20"><div className="text-xs text-slate-500">Εκκρεμή τεμ.</div><div className="text-sm font-semibold text-slate-900">{formatNumber(pending)}</div></div>
                                    <div className="w-24"><div className="text-xs text-slate-500">Αξία</div><div className="text-sm font-semibold text-slate-900">{formatGreekMoney(value)}</div></div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Panel>
    );

    const repairsTab = (
        <Panel
            flush
            className="overflow-hidden"
            title="Επισκευές"
            description={`${formatNumber(openRepairs)} ανοιχτές · ${formatNumber(customerRepairs.length)} συνολικά`}
            actions={<Button icon={Plus} onClick={() => setServiceForm('repair')}>Νέα παραλαβή</Button>}
        >
            {customerRepairs.length === 0 ? (
                <EmptyState variant="plain" icon={Wrench} title="Δεν υπάρχουν επισκευές για αυτόν τον πελάτη." />
            ) : (
                <ul className="divide-y divide-slate-100">
                    {customerRepairs.map(item => {
                        const liveBatch = findLiveRepairBatch(item.id, repairData?.repairCycles || [], batches || []);
                        return (
                            <li key={item.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2 px-5 py-3">
                                <div className="min-w-0 flex-1 basis-56">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <span className="font-mono text-sm font-semibold text-slate-900">{item.code}</span>
                                        <RepairBadge compact />
                                        <RepairStageBadge item={item} batch={liveBatch} />
                                        {item.is_archived && <StatusPill>Αρχείο</StatusPill>}
                                        {item.current_cycle_number > 1 && <StatusPill tone="danger">Κύκλος {formatNumber(item.current_cycle_number)}</StatusPill>}
                                    </div>
                                    <p className="mt-1 text-sm text-slate-700">{item.description}</p>
                                    <p className="text-xs text-slate-500">{REPAIR_ORIGIN_LABELS[item.origin_type]}</p>
                                </div>
                                <div className="shrink-0 text-right text-xs text-slate-500">
                                    <div className="text-sm font-semibold text-slate-900">{item.product_sku ? <SkuColorizedText sku={item.product_sku} suffix={item.variant_suffix || ''} /> : 'Χωρίς SKU'}</div>
                                    <div className="tabular-nums">{formatGreekDateOnly(item.created_at)}</div>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            )}
        </Panel>
    );

    const endClientsTab = (
        <Panel title="Κορυφαίοι τελικοί πελάτες" description="Κατάταξη από τις σημειώσεις λιανικής στις παραγγελίες.">
            {retailClientStats.length > 0 ? (
                <ol className="space-y-4">
                    {retailClientStats.map((client, index) => {
                        const maxRevenue = retailClientStats[0]?.totalRevenue || 1;
                        const isUnlabeled = client.name === 'Χωρίς τελικό πελάτη';
                        return (
                            <li key={client.name} className="flex items-baseline gap-3">
                                <span className="w-6 shrink-0 text-right text-xs tabular-nums text-slate-500">{formatNumber(index + 1)}</span>
                                <div className="min-w-0 flex-1">
                                    <div className="mb-1.5 flex items-baseline justify-between gap-3">
                                        <span className={`truncate text-sm ${isUnlabeled ? 'text-slate-500' : 'font-medium text-slate-900'}`}>{client.name}</span>
                                        <span className="flex shrink-0 items-baseline gap-3 text-right tabular-nums">
                                            <span className="text-xs text-slate-500">{formatNumber(client.orderCount)} παρ.</span>
                                            <span className="min-w-24 text-sm font-semibold text-slate-900">{formatCurrency(client.totalRevenue)}</span>
                                        </span>
                                    </div>
                                    <ProgressBar value={(client.totalRevenue / maxRevenue) * 100} label={client.name} tone="neutral" />
                                </div>
                            </li>
                        );
                    })}
                </ol>
            ) : (
                <EmptyState variant="plain" icon={UsersIcon} title="Δεν υπάρχουν δεδομένα τελικών πελατών." />
            )}
        </Panel>
    );

    const categoriesTab = (
        <Panel title="Κορυφαία είδη" description="Κατανομή τεμαχίων ανά είδος κοσμήματος, από όλο το ιστορικό.">
            {categoriesBars(5)}
        </Panel>
    );

    const editFormView = (
        <div className="mx-auto max-w-3xl divide-y divide-slate-200 rounded-2xl border border-slate-200 bg-white">
            <EditSection index={0}>
                <div className="grid gap-4 sm:grid-cols-2">
                    <FormField label="Επωνυμία / Ονοματεπώνυμο *" className="sm:col-span-2">
                        <input
                            className={FIELD_INPUT}
                            value={editForm.full_name}
                            onChange={e => setEditForm({ ...editForm, full_name: e.target.value })}
                            placeholder="π.χ. Κοσμήματα Ήλιος ΟΕ"
                            aria-required="true"
                            autoFocus
                        />
                    </FormField>
                    <FormField label="Χώρα φορολογικής έδρας" hint={draftIsDomestic ? 'Ελληνικός πελάτης — ΑΦΜ και ΔΟΥ από την ΑΑΔΕ.' : 'Πελάτης εξωτερικού — στα παραστατικά δηλώνεται η χώρα και το VAT/Tax ID.'}>
                        <CountrySelect
                            value={editForm.country}
                            onChange={code => setEditForm(withCustomerCountry(editForm, code))}
                        />
                    </FormField>
                    {draftIsDomestic ? (
                        <div>
                            <label htmlFor="customer-edit-afm" className="mb-1.5 block text-xs font-semibold text-slate-600">ΑΦΜ</label>
                            <div className="flex gap-2">
                                <input
                                    id="customer-edit-afm"
                                    className={`${FIELD_INPUT} min-w-0 flex-1 font-mono`}
                                    placeholder="9 ψηφία"
                                    inputMode="numeric"
                                    value={editForm.vat_number || ''}
                                    onChange={e => setEditForm({ ...editForm, vat_number: e.target.value.replace(/\D/g, '').slice(0, 9) })}
                                />
                                <Button className="h-11 sm:h-10" onClick={handleAfmLookup} disabled={isSearchingAfm} title="Αναζήτηση στο μητρώο ΑΑΔΕ">
                                    {isSearchingAfm ? <Spinner size={17} /> : <Search size={17} />} ΑΑΔΕ
                                </Button>
                            </div>
                            <CustomerVatStatusAlert lookup={vatLookupEvidence} vatNumber={editForm.vat_number} applied={vatLookup.applied} onApply={vatLookup.applyEvidence} />
                            <p className="mt-1 text-xs text-slate-500">Πατήστε «ΑΑΔΕ» για αυτόματη συμπλήρωση από το μητρώο.</p>
                        </div>
                    ) : (
                        <FormField label="VAT / Tax ID" hint="Π.χ. DE123456789 ή τοπικός φορολογικός αριθμός.">
                            <input
                                className={`${FIELD_INPUT} font-mono uppercase`}
                                value={editForm.vat_number || ''}
                                onChange={e => setEditForm({ ...editForm, vat_number: e.target.value.slice(0, 20) })}
                                placeholder="VAT number"
                            />
                        </FormField>
                    )}
                    {draftIsDomestic && (
                        <FormField label="ΔΟΥ">
                            <input className={FIELD_INPUT} value={editForm.tax_office || ''} onChange={e => setEditForm({ ...editForm, tax_office: e.target.value })} placeholder="π.χ. Α' Αθηνών" />
                        </FormField>
                    )}
                    <FormField label="Επάγγελμα / κύρια δραστηριότητα" className={draftIsDomestic ? '' : 'sm:col-span-2'}>
                        <input className={FIELD_INPUT} value={editForm.profession || ''} onChange={e => setEditForm({ ...editForm, profession: e.target.value })} />
                    </FormField>
                </div>
            </EditSection>

            <EditSection index={1}>
                <div className="space-y-4">
                    <CustomerPhoneFields customer={editForm} onChange={setEditForm} />
                    <FormField label="Email">
                        <input type="email" className={FIELD_INPUT} value={editForm.email || ''} onChange={e => setEditForm({ ...editForm, email: e.target.value })} placeholder="name@example.gr" />
                    </FormField>
                    <FormField
                        label={draftIsDomestic ? 'Φορολογική έδρα (όπως στην ΑΑΔΕ)' : 'Διεύθυνση έδρας'}
                        hint={(
                            <span className="flex flex-wrap items-center gap-1.5">
                                Εμφανίζεται στα παραστατικά και τις παραγγελίες.{draftIsDomestic ? ' Μορφή: «Οδός αριθμός, ΤΚ - Πόλη».' : ' Μορφή: «Street 1, City».'} Αναγνωρίστηκε:
                                <RegionPill location={draftLocation} />
                            </span>
                        )}
                    >
                        <input className={FIELD_INPUT} value={editForm.address || ''} onChange={e => setEditForm({ ...editForm, address: e.target.value })} placeholder={draftIsDomestic ? 'π.χ. Ερμού 12, 10563 - Αθήνα' : 'e.g. 31-05 Ditmars Blvd, New York'} />
                    </FormField>
                    <div className="empty:hidden">
                        <CountryMismatchHint customer={editForm} onFix={code => setEditForm(withCustomerCountry(editForm, code))} />
                    </div>
                </div>
            </EditSection>

            <EditSection index={2}>
                <CustomerBranchesEditor
                    customer={editForm}
                    onChange={next => setEditForm({ ...editForm, branches: next })}
                    disabled={inspectionLocked}
                    disabledReason="Σε λειτουργία ελέγχου τα καταστήματα δεν τροποποιούνται."
                />
            </EditSection>

            <EditSection index={3}>
                <div className="mb-3 empty:hidden"><OverseasVatSuggestion customer={editForm} onChange={setEditForm} /></div>
                <div role="group" aria-labelledby="customer-edit-vat-label">
                    <span id="customer-edit-vat-label" className="mb-1.5 block text-xs font-semibold text-slate-600">Καθεστώς ΦΠΑ</span>
                    <div className="grid grid-cols-3 gap-2">
                        {[
                            { value: VatRegime.Standard, label: '24%', sub: 'Κανονικό' },
                            { value: VatRegime.Reduced, label: '17%', sub: 'Μειωμένο' },
                            { value: VatRegime.Zero, label: '0%', sub: 'Απαλλαγή' },
                        ].map(opt => {
                            const active = (editForm.vat_rate ?? VatRegime.Standard) === opt.value;
                            return (
                                <button
                                    key={opt.value}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setEditForm({ ...editForm, vat_rate: opt.value, ...(opt.value === 0 ? {} : { vat_exemption_category: null, vat_exemption_legal_note: null }) })}
                                    className={`rounded-xl border px-3 py-2 text-left transition-colors ${active ? 'border-laurel-500 bg-laurel-50' : 'border-slate-200 bg-white hover:border-slate-400'}`}
                                >
                                    <span className="block text-base font-semibold tabular-nums text-slate-900">{opt.label}</span>
                                    <span className="block text-xs text-slate-500">{opt.sub}</span>
                                </button>
                            );
                        })}
                    </div>
                </div>
                <div className="mt-3">
                    <CustomerVatProfileSuggestion customer={editForm} onChange={setEditForm} lookup={vatLookupEvidence} /><CustomerVatExemptionFields customer={editForm} onChange={setEditForm} />
                </div>
            </EditSection>

            <EditSection index={4}>
                <CustomerProfileEditor
                    value={editForm.profile ?? {}}
                    onChange={profile => setEditForm(prev => ({ ...prev, profile }))}
                    mobilePhone={editForm.mobile_phone || null}
                    tagSuggestions={tagSuggestions}
                    socialsOpen={editFocus === 'socials' ? true : undefined}
                />
            </EditSection>

            <EditSection index={5}>
                <textarea
                    className={`${FIELD_INPUT} min-h-32 resize-y`}
                    aria-labelledby="customer-edit-notes-title"
                    placeholder="Εσωτερικές σημειώσεις — ορατές μόνο στην εφαρμογή…"
                    value={editForm.notes || ''}
                    onChange={e => setEditForm({ ...editForm, notes: e.target.value })}
                />
            </EditSection>
        </div>
    );

    const activeContent = (() => {
        if (isEditing) return editFormView;
        switch (activeTab) {
            case 'overview': return isRetailSystemCustomer ? retailOverview : normalOverview;
            case 'details': return <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-4">{detailsSections}</div>;
            case 'orders': return ordersTab;
            case 'assortment': return (
                <CustomerAssortmentPanel
                    key={assortmentSection}
                    customer={customer}
                    initialSection={assortmentSection}
                    onOpenCustomer={onOpenCustomer}
                    onOpenOrders={query => { setOrderQuery(query || ''); setActiveTab('orders'); }}
                />
            );
            case 'consignments': return consignmentsTab;
            case 'repairs': return repairsTab;
            case 'end_clients': return endClientsTab;
            case 'categories': return categoriesTab;
            default: return null;
        }
    })();

    // -----------------------------------------------------------------------
    // Layout
    // -----------------------------------------------------------------------

    return (
        <>
        {!transferOrder && (
        <div
            className={`fixed inset-0 z-100 flex items-center justify-center sm:p-4 lg:p-6 ${OVERLAY}`}
            onMouseDown={e => { if (e.target === e.currentTarget && !isEditing) onClose(); }}
        >
            <div
                className="flex h-dvh w-full max-w-[1320px] flex-col overflow-hidden bg-white shadow-2xl duration-200 animate-in fade-in zoom-in-95 sm:h-[min(calc(100dvh-2rem),980px)] sm:rounded-3xl lg:flex-row"
                role="dialog"
                aria-modal="true"
                aria-labelledby="customer-modal-title"
            >
                {/* ---------------- Who this is ---------------- */}
                <aside className={`shrink-0 flex-col bg-slate-50 lg:flex lg:w-[288px] xl:w-[320px] lg:border-r lg:border-slate-200 ${isEditing ? 'hidden' : 'flex'}`}>
                    <div className="custom-scrollbar flex-1 overflow-y-auto p-4 sm:px-5 lg:py-5">
                        <div className="flex items-start gap-3">
                            {retailClient ? (
                                <CustomerAvatar name={retailClient.name} seed={retailClient.name} size={48} />
                            ) : isRetailSystemCustomer ? (
                                <span className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-slate-700 text-white" aria-hidden>
                                    {isInternalAccount ? <Warehouse size={22} /> : <Store size={22} />}
                                </span>
                            ) : (
                                <CustomerAvatar name={customer.full_name || '?'} seed={customer.id} size={48} />
                            )}
                            <div className="min-w-0 flex-1">
                                <h2 id="customer-modal-title" className="wrap-break-word font-display text-lg font-bold leading-snug text-slate-900">
                                    {retailClient?.name ?? customer.full_name}
                                </h2>
                                {customer.profession && !isRetailSystemCustomer && (
                                    <p className="line-clamp-2 text-xs text-slate-500" title={customer.profession}>{customer.profession}</p>
                                )}
                                {customer.customer_code && !retailClient && (
                                    <p className="font-mono text-xs text-slate-500">#{customer.customer_code}</p>
                                )}
                            </div>
                            {/* Narrow screens: the file's own actions sit next to the name. */}
                            <div className="-mr-1.5 -mt-1 flex shrink-0 lg:hidden">
                                {!isRetailSystemCustomer && (
                                    <>
                                        <IconButton icon={Pencil} size="lg" label="Επεξεργασία στοιχείων" onClick={() => startEditing()} />
                                        <IconButton icon={Trash2} size="lg" danger label="Διαγραφή πελάτη" onClick={() => onDelete(customer.id)} />
                                    </>
                                )}
                                <IconButton icon={X} size="lg" label="Κλείσιμο" onClick={onClose} />
                            </div>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-1.5">
                            {retailClient ? (
                                <StatusPill>Πελάτης λιανικής</StatusPill>
                            ) : isRetailSystemCustomer ? (
                                <StatusPill>Συστημικός · μόνο ανάγνωση</StatusPill>
                            ) : (
                                <ActivityBadge activity={stats.summary.activity} tier={stats.summary.tier} />
                            )}
                            {isVip && <StatusPill tone="brand" icon={Trophy}>VIP</StatusPill>}
                            {!isRetailSystemCustomer && !isDomestic && <StatusPill icon={Globe2}>{countryName}</StatusPill>}
                            {nextNameday && (
                                <StatusPill tone={nextNameday.is_today ? 'brand' : 'neutral'} icon={Gift}>
                                    {nextNameday.is_today
                                        ? `Γιορτάζει σήμερα`
                                        : nextNameday.days_until <= 7
                                          ? `Γιορτή σε ${formatNumber(nextNameday.days_until)} ημ.`
                                          : `${nextNameday.label} ${formatGreekDate(nextNameday.date)}`}
                                </StatusPill>
                            )}
                        </div>

                        {isEditing ? (
                            /* The saved details would only compete with the form: show where each part of it is. */
                            <nav className="mt-5 border-t border-slate-200 pt-3" aria-label="Ενότητες φόρμας">
                                {EDIT_SECTIONS.map(({ id, title }) => (
                                    <button
                                        key={id}
                                        type="button"
                                        onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
                                        className="-mx-2 flex min-h-9 w-[calc(100%+1rem)] items-center rounded-lg px-2 text-left text-sm font-medium text-slate-600 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
                                    >
                                        {title}
                                    </button>
                                ))}
                            </nav>
                        ) : (
                            <>
                                {retailClient?.phone && (
                                    <a
                                        href={`tel:${retailClient.phone}`}
                                        className="mt-3 inline-flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold tabular-nums text-slate-700 transition-colors hover:border-slate-400 lg:h-9"
                                    >
                                        <Phone size={15} aria-hidden /> {retailClient.phone}
                                    </a>
                                )}

                                {!isRetailSystemCustomer && (
                                    <>
                                        <div className="mt-3 flex gap-1.5">
                                            <QuickAction icon={Phone} label="Κλήση" href={customer.phone ? `tel:${customer.phone}` : undefined} disabled={!customer.phone} />
                                            <QuickAction icon={Mail} label="Email" href={customer.email ? `mailto:${customer.email}` : undefined} disabled={!customer.email} />
                                            <QuickAction icon={Navigation} label="Χάρτης" onClick={onShowOnMap} disabled={!onShowOnMap || !mainLocation.coords} title={mainLocation.coords ? 'Προβολή στον χάρτη' : 'Χωρίς τοποθεσία'} />
                                        </div>
                                        <Button size="sm" icon={Pencil} className="mt-1.5 h-9! w-full rounded-xl! max-lg:hidden" onClick={() => startEditing()}>Επεξεργασία στοιχείων</Button>
                                        {savedSocials(savedProfile).length > 0 && (
                                            <div className="mt-3"><SocialIconRow customer={customer} size="md" /></div>
                                        )}
                                    </>
                                )}

                                {/* Details (wide screens; narrow screens use the «Στοιχεία» tab) */}
                                <div className="mt-5 hidden border-t border-slate-200 pt-4 lg:block">
                                    {!isRetailSystemCustomer ? detailsSections : (
                                        <p className="text-sm leading-relaxed text-slate-600">
                                            {isInternalAccount
                                                ? 'Νέα εσωτερική παραγγελία: στη Νέα παραγγελία πατήστε «Εσωτερική παραγγελία». Δεν μετράει στις πωλήσεις.'
                                                : retailClient
                                                    ? 'Ανήκει στον συλλογικό λογαριασμό Λιανική. Όνομα και τηλέφωνο αλλάζουν μέσα από κάθε παραγγελία.'
                                                    : 'Οι παραγγελίες λιανικής καταχωρούνται εδώ· οι τελικοί πελάτες προκύπτουν από τις σημειώσεις κάθε παραγγελίας.'}
                                        </p>
                                    )}
                                </div>
                            </>
                        )}
                    </div>

                    {!isRetailSystemCustomer && !isEditing && (
                        <div className="hidden items-center justify-between gap-2 border-t border-slate-200 py-2 pl-5 pr-3 text-xs text-slate-500 lg:flex">
                            <span>
                                {stats.firstOrder ? `Πελάτης από ${formatDate(stats.firstOrder.created_at)}` : `Καταχωρήθηκε ${formatDate(customer.created_at)}`}
                            </span>
                            <Button size="sm" variant="danger-quiet" icon={Trash2} onClick={() => onDelete(customer.id)}>Διαγραφή</Button>
                        </div>
                    )}
                </aside>

                {/* ---------------- Main panel ---------------- */}
                <section className="flex min-h-0 min-w-0 flex-1 flex-col">
                    {isEditing ? (
                        <header className="flex shrink-0 items-center gap-3 border-b border-t-3 border-b-slate-200 border-t-laurel-500 bg-laurel-50 px-4 py-3 sm:px-5">
                            <div className="min-w-0 flex-1">
                                <div className="text-base font-semibold text-slate-900">Επεξεργασία στοιχείων</div>
                                <div className="truncate text-xs text-slate-600 max-sm:hidden">Οι αλλαγές αποθηκεύονται όταν πατήσετε «Αποθήκευση».</div>
                            </div>
                            <Button className="max-sm:h-11" onClick={cancelEditing}>Άκυρο</Button>
                            <Button variant="primary" className="max-sm:h-11" onClick={handleSave} disabled={isSaving}>
                                {isSaving ? <Spinner size={17} /> : <Save size={17} className="max-sm:hidden" />} Αποθήκευση
                            </Button>
                        </header>
                    ) : (
                        <header className="flex shrink-0 items-end gap-3 border-b border-slate-200 px-4 max-lg:border-t sm:px-5 lg:pt-2">
                            <div className="ilios-no-scrollbar -mb-px flex min-w-0 flex-1 gap-4 overflow-x-auto xl:gap-5" role="tablist" aria-label="Ενότητες καρτέλας πελάτη">
                                {tabList.map(tab => {
                                    const active = activeTab === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={active}
                                            onClick={() => setActiveTab(tab.id)}
                                            className={`flex h-12 shrink-0 items-center gap-1.5 whitespace-nowrap border-b-2 px-0.5 text-sm font-semibold transition-colors ${'narrowOnly' in tab && tab.narrowOnly ? 'lg:hidden' : ''} ${active ? 'border-laurel-500 text-slate-900' : 'border-transparent text-slate-500 hover:text-slate-900'}`}
                                        >
                                            {'shortLabel' in tab && tab.shortLabel ? (
                                                /* The full name needs a wide window; every tab must stay in view. */
                                                <><span className="hidden xl:inline">{tab.label}</span><span className="xl:hidden" title={tab.label}>{tab.shortLabel}</span></>
                                            ) : tab.label}
                                            {tab.count !== undefined && tab.count > 0 && (
                                                <span className="text-xs font-medium tabular-nums text-slate-500">{formatNumber(tab.count)}</span>
                                            )}
                                        </button>
                                    );
                                })}
                            </div>

                            <div className="hidden shrink-0 items-center gap-1 pb-1.5 lg:flex">
                                <IconButton icon={X} label="Κλείσιμο" onClick={onClose} />
                            </div>
                        </header>
                    )}

                    <div className="custom-scrollbar @container min-h-0 flex-1 overflow-y-auto bg-slate-50 p-4 sm:p-5">
                        {activeContent}
                    </div>
                </section>
            </div>
        </div>
        )}
        {transferOrder && (
            <TransferRemainingItemsModal
                orderA={transferOrder}
                onClose={() => setTransferOrder(null)}
                onSuccess={(updatedOrderB) => {
                    setTransferOrder(null);
                    onPrintOrder?.(updatedOrderB);
                }}
            />
        )}
        {serviceForm === 'consignment' && customer.id && (
            <CustomerConsignmentForm customerId={customer.id} onClose={() => setServiceForm(null)} />
        )}
        {serviceForm === 'repair' && customer.id && (
            <CustomerRepairForm customerId={customer.id} onClose={() => setServiceForm(null)} />
        )}
        </>
    );
}
