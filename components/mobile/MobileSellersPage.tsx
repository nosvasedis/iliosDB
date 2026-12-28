import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import OrderCustomerName from '../orders/OrderCustomerName';
import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';
import React, { useState, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useOrdersList } from '../../hooks/api/useOrders';
import { api } from '../../lib/supabase';
import { ArrowDownRight, ArrowUpRight, ChevronRight, Eye, EyeOff, KeyRound, Minus, Pencil, Plus, Power, PowerOff, UserCheck } from 'lucide-react';
import MobileScreenHeader from './MobileScreenHeader';
import { UserProfile, Order, OrderStatus } from '../../types';
import { useUI } from '../UIProvider';
import { useSellers, sellerKeys } from '../../hooks/api/useSellers';
import { formatCurrency } from '../../utils/pricingEngine';
import { useProducts } from '../../hooks/api/useProducts';
import { useFinanceAnalytics } from '../../hooks/api/useFinanceAnalytics';
import IliosLoader from '../ui/IliosLoader';
import EmptyState from '../ui/EmptyState';
import { Button, Field, IconButton, MetricStrip, SearchField, StatusPill, type Tone } from '../ui/kit';
import { CustomerAvatar, FIELD_INPUT } from '../customers/customerUi';
import MobileSheet from './MobileSheet';

interface SellerFormState {
  full_name: string;
  email: string;
  password: string;
  commission_percent: string;
}

const emptyForm: SellerFormState = { full_name: '', email: '', password: '', commission_percent: '' };

interface SellerStats {
  totalOrders: number;
  activeOrders: number;
  deliveredOrders: number;
  cancelledOrders: number;
  totalRevenue: number;
  totalCommission: number;
  pendingRevenue: number;
  pendingCommission: number;
  avgOrderValue: number;
  avgCommissionRate: number;
  last30DaysOrders: number;
  last30DaysRevenue: number;
  prev30DaysRevenue: number;
  recentOrders: Order[];
  ordersByStatus: Record<string, number>;
  realizedByOrder: Record<string, { revenue: number; commission: number; pendingRevenue: number; pendingCommission: number }>;
}

function computeSellerStats(sellerId: string, orders: Order[], financeStats?: any): SellerStats {
  const sellerOrders = orders.filter(o => o.seller_id === sellerId);
  const nonCancelled = sellerOrders.filter(o => o.status !== OrderStatus.Cancelled);
  const now = Date.now();
  const _30d = 30 * 24 * 60 * 60 * 1000;

  const realizedEvents = (financeStats?.events?.realized || []).filter((event: any) => event.sellerId === sellerId);
  const backlogEvents = (financeStats?.events?.backlog || []).filter((event: any) => event.sellerId === sellerId);
  const realizedOrderIds = new Set(realizedEvents.map((event: any) => event.orderId));
  const totalRevenue = realizedEvents.reduce((sum: number, event: any) => sum + event.net, 0);
  const totalCommission = realizedEvents.reduce((sum: number, event: any) => sum + (event.net * ((event.sellerCommissionPercent || 0) / 100)), 0);
  const pendingRevenue = backlogEvents.reduce((sum: number, event: any) => sum + event.net, 0);
  const pendingCommission = backlogEvents.reduce((sum: number, event: any) => sum + (event.net * ((event.sellerCommissionPercent || 0) / 100)), 0);
  const last30Events = realizedEvents.filter((event: any) => now - new Date(event.date).getTime() < _30d);
  const prev30Events = realizedEvents.filter((event: any) => {
    const t = now - new Date(event.date).getTime();
    return t >= _30d && t < _30d * 2;
  });
  const realizedByOrder: SellerStats['realizedByOrder'] = {};
  [...realizedEvents, ...backlogEvents].forEach((event: any) => {
    const row = realizedByOrder[event.orderId] || { revenue: 0, commission: 0, pendingRevenue: 0, pendingCommission: 0 };
    const commission = event.net * ((event.sellerCommissionPercent || 0) / 100);
    if (event.source === 'backlog') {
      row.pendingRevenue += event.net;
      row.pendingCommission += commission;
    } else {
      row.revenue += event.net;
      row.commission += commission;
    }
    realizedByOrder[event.orderId] = row;
  });

  const statusCounts: Record<string, number> = {};
  sellerOrders.forEach(o => { statusCounts[o.status] = (statusCounts[o.status] || 0) + 1; });

  return {
    totalOrders: sellerOrders.length,
    activeOrders: sellerOrders.filter(o => o.status !== OrderStatus.Delivered && o.status !== OrderStatus.Cancelled).length,
    deliveredOrders: sellerOrders.filter(o => o.status === OrderStatus.Delivered).length,
    cancelledOrders: sellerOrders.filter(o => o.status === OrderStatus.Cancelled).length,
    totalRevenue,
    totalCommission,
    pendingRevenue,
    pendingCommission,
    avgOrderValue: realizedOrderIds.size ? totalRevenue / realizedOrderIds.size : 0,
    avgCommissionRate: totalRevenue > 0 ? (totalCommission / totalRevenue) * 100 : (nonCancelled.length ? (nonCancelled.reduce((s, o) => s + (o.seller_commission_percent ?? 0), 0) / nonCancelled.length) : 0),
    last30DaysOrders: new Set(last30Events.map((event: any) => event.orderId)).size,
    last30DaysRevenue: last30Events.reduce((sum: number, event: any) => sum + event.net, 0),
    prev30DaysRevenue: prev30Events.reduce((sum: number, event: any) => sum + event.net, 0),
    recentOrders: [...sellerOrders].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()).slice(0, 8),
    ordersByStatus: statusCounts,
    realizedByOrder,
  };
}

const statusLabels: Record<string, string> = {
  [OrderStatus.Pending]: 'Εκκρεμεί',
  [OrderStatus.InProduction]: 'Παραγωγή',
  [OrderStatus.Ready]: 'Έτοιμη',
  [OrderStatus.PartiallyDelivered]: 'Μερική παράδοση',
  [OrderStatus.Delivered]: 'Παραδόθηκε',
  [OrderStatus.Cancelled]: 'Ακυρώθηκε',
};

const statusTones: Record<string, Tone> = {
  [OrderStatus.Pending]: 'neutral',
  [OrderStatus.InProduction]: 'info',
  [OrderStatus.Ready]: 'success',
  [OrderStatus.PartiallyDelivered]: 'warning',
  [OrderStatus.Delivered]: 'success',
  [OrderStatus.Cancelled]: 'danger',
};

export default function MobileSellersPage() {
  const queryClient = useQueryClient();
  const { showToast, confirm } = useUI();
  const { data: sellers, isLoading } = useSellers();
  const { data: orders } = useOrdersList();
  const { data: products } = useProducts();
  const { analytics: financeStats } = useFinanceAnalytics({
    products: products || [],
    period: { mode: 'all_time' },
  });

  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingSeller, setEditingSeller] = useState<UserProfile | null>(null);
  const [detailSeller, setDetailSeller] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<SellerFormState>(emptyForm);
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetField, setShowResetField] = useState(false);
  const { dirty } = useRestartDraft('Στοιχεία πλασιέ', { form, resetPassword }, { enabled: showForm, identity: editingSeller?.id, busy: isSaving });

  const closeForm = async () => {
    if (dirty && !await confirm({ title: 'Απόρριψη αλλαγών;', message: 'Τα στοιχεία του πλασιέ δεν έχουν αποθηκευτεί.', confirmText: 'Απόρριψη', cancelText: 'Συνέχεια επεξεργασίας', isDestructive: true })) return;
    setShowForm(false);
    setEditingSeller(null);
  };


  const globalStats = useMemo(() => {
    if (!orders || !sellers) return null;
    const sellerIds = new Set(sellers.map(s => s.id));
    const sellerOrders = orders.filter(o => o.seller_id && sellerIds.has(o.seller_id) && o.status !== OrderStatus.Cancelled);
    const financeSellers = (financeStats?.topSellers || []).filter((row: any) => sellerIds.has(row.id));
    const totalRevenue = financeSellers.reduce((sum: number, row: any) => sum + row.revenue, 0);
    const totalCommission = financeSellers.reduce((sum: number, row: any) => sum + row.earnedCommission, 0);
    const pendingCommission = financeSellers.reduce((sum: number, row: any) => sum + row.pendingCommission, 0);
    return { totalOrders: sellerOrders.length, totalRevenue, totalCommission, pendingCommission, activeSellers: sellers.filter(s => s.is_approved).length };
  }, [financeStats, orders, sellers]);

  const sellerStatsMap = useMemo(() => {
    if (!orders || !sellers) return new Map<string, SellerStats>();
    const map = new Map<string, SellerStats>();
    sellers.forEach(s => map.set(s.id, computeSellerStats(s.id, orders, financeStats)));
    return map;
  }, [financeStats, orders, sellers]);

  const filteredSellers = useMemo(() => {
    if (!sellers) return [];
    const lower = search.toLowerCase();
    return sellers.filter(s => s.full_name.toLowerCase().includes(lower) || s.email.toLowerCase().includes(lower));
  }, [sellers, search]);

  const openCreate = () => { setForm(emptyForm); setEditingSeller(null); setShowForm(true); setShowPassword(false); setResetPassword(''); setShowResetField(false); };

  const openEdit = (seller: UserProfile) => {
    setEditingSeller(seller);
    setForm({ full_name: seller.full_name, email: seller.email, password: '', commission_percent: seller.commission_percent != null ? String(seller.commission_percent) : '' });
    setShowForm(true); setShowPassword(false); setResetPassword(''); setShowResetField(false);
  };

  const handleCreate = async () => {
    if (!form.full_name.trim() || !form.email.trim() || !form.password.trim()) { showToast('Συμπληρώστε όνομα, email και κωδικό.', 'error'); return; }
    setIsSaving(true);
    try {
      await api.createSeller({ email: form.email.trim(), password: form.password, full_name: form.full_name.trim(), commission_percent: form.commission_percent ? Number(form.commission_percent) : undefined });
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      setShowForm(false); showToast('Ο πλασιέ δημιουργήθηκε.', 'success');
    } catch (e: any) { showToast(e.message || 'Σφάλμα', 'error'); } finally { setIsSaving(false); }
  };

  const handleUpdate = async () => {
    if (!editingSeller || !form.full_name.trim()) { showToast('Το όνομα είναι υποχρεωτικό.', 'error'); return; }
    setIsSaving(true);
    try {
      await api.updateSeller({ id: editingSeller.id, full_name: form.full_name.trim(), commission_percent: form.commission_percent !== '' ? Number(form.commission_percent) : null, ...(resetPassword ? { new_password: resetPassword } : {}) });
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      setShowForm(false); setEditingSeller(null); showToast('Ο πλασιέ ενημερώθηκε.', 'success');
    } catch (e: any) { showToast(e.message || 'Σφάλμα', 'error'); } finally { setIsSaving(false); }
  };

  const handleToggleActive = async (seller: UserProfile) => {
    const action = seller.is_approved ? 'απενεργοποίηση' : 'ενεργοποίηση';
    if (!await confirm({ title: seller.is_approved ? 'Απενεργοποίηση' : 'Ενεργοποίηση', message: `${action} του "${seller.full_name}";` })) return;
    try {
      await api.updateSeller({ id: seller.id, is_approved: !seller.is_approved });
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      showToast(`${seller.is_approved ? 'Απενεργοποιήθηκε' : 'Ενεργοποιήθηκε'}.`, 'success');
    } catch (e: any) { showToast(e.message || 'Σφάλμα', 'error'); }
  };

  const detailStats = detailSeller ? sellerStatsMap.get(detailSeller.id) : null;

  const activeSellers = filteredSellers.filter(s => s.is_approved);
  const inactiveSellers = filteredSellers.filter(s => !s.is_approved);

  const sellerRows = (rows: UserProfile[]) => (
    <ul className="divide-y divide-slate-100 border-y border-slate-200 bg-white">
      {rows.map(seller => {
        const stats = sellerStatsMap.get(seller.id);
        return (
          <li key={seller.id}>
            <button type="button" onClick={() => setDetailSeller(seller)} className="flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-slate-50">
              <CustomerAvatar name={seller.full_name} seed={seller.id} size={40} className={seller.is_approved ? '' : 'opacity-60'} />
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-semibold ${seller.is_approved ? 'text-slate-900' : 'text-slate-600'}`}>{seller.full_name}</span>
                <span className="block truncate text-xs text-slate-500">{seller.email}</span>
                <span className="block text-xs tabular-nums text-slate-500">
                  Προμήθεια {seller.commission_percent != null ? `${formatNumber(seller.commission_percent)}%` : '—'}
                  {stats && stats.totalOrders > 0 ? ` · ${formatCount(stats.totalOrders, 'παραγγελία', 'παραγγελίες')}` : ''}
                </span>
              </span>
              {stats && stats.totalOrders > 0 && (
                <span className="shrink-0 text-right tabular-nums">
                  <span className="block text-sm font-semibold text-slate-900">{formatCurrency(stats.totalRevenue)}</span>
                  <span className="block text-xs text-slate-500">κέρδισε {formatCurrency(stats.totalCommission)}</span>
                </span>
              )}
              <ChevronRight size={18} className="shrink-0 text-slate-400" aria-hidden />
            </button>
          </li>
        );
      })}
    </ul>
  );

  // The open record follows the list, so its state is right after activating or editing it.
  const currentDetail = detailSeller ? sellers?.find(s => s.id === detailSeller.id) ?? detailSeller : null;

  return (
    <div className="min-h-full pb-4">
      <MobileScreenHeader
        icon={UserCheck}
        title="Πλασιέ"
        right={<Button variant="primary" className="h-11" onClick={openCreate} aria-label="Νέος πλασιέ"><Plus size={18} aria-hidden /> Νέος</Button>}
      />

      <div className="space-y-4 px-4 pt-3">
        <SearchField size="lg" label="Αναζήτηση πλασιέ" placeholder="Όνομα ή email…" value={search} onChange={setSearch} />
        {globalStats && !search && (
          <MetricStrip label="Σύνοψη πλασιέ" items={[
            { id: 'revenue', label: 'Πούλησαν', value: formatCurrency(globalStats.totalRevenue), hint: 'όσα έφυγαν' },
            { id: 'orders', label: 'Παραγγελίες', value: formatNumber(globalStats.totalOrders), hint: `${formatNumber(globalStats.activeSellers)} ενεργοί πλασιέ` },
            { id: 'earned', label: 'Κέρδισαν', value: formatCurrency(globalStats.totalCommission), hint: 'από προμήθειες' },
            { id: 'pending', label: 'Θα κερδίσουν ακόμη', value: formatCurrency(globalStats.pendingCommission), hint: 'όταν φύγουν όλα' },
          ]} />
        )}
      </div>

      <div className="space-y-5 pt-4">
        {isLoading ? (
          <IliosLoader variant="section" detail="Πλασιέ" className="min-h-[220px]" />
        ) : filteredSellers.length === 0 ? (
          <div className="px-4">
            <EmptyState
              icon={UserCheck}
              title={search ? 'Δεν βρέθηκαν πλασιέ' : 'Κανένας πλασιέ'}
              hint={search ? 'Δοκιμάστε διαφορετική αναζήτηση.' : 'Πατήστε «Νέος» για να προσθέσετε τον πρώτο.'}
            />
          </div>
        ) : (
          <>
            {activeSellers.length > 0 && sellerRows(activeSellers)}
            {inactiveSellers.length > 0 && (
              <section>
                <h2 className="mb-2 px-4 text-sm font-semibold text-slate-900">Ανενεργοί <span className="font-normal tabular-nums text-slate-500">{formatNumber(inactiveSellers.length)}</span></h2>
                {sellerRows(inactiveSellers)}
              </section>
            )}
          </>
        )}
      </div>

      {/* ── One seller ── */}
      {currentDetail && detailStats && (
        <MobileSheet
          tall
          title={currentDetail.full_name}
          description={<span className="wrap-break-word">{currentDetail.email} · Προμήθεια {formatNumber(currentDetail.commission_percent ?? 0)}%</span>}
          onClose={() => setDetailSeller(null)}
          bodyClassName="space-y-6 p-4"
          footer={(
            <>
              <Button size="lg" icon={currentDetail.is_approved ? PowerOff : Power} variant={currentDetail.is_approved ? 'danger-quiet' : 'secondary'} onClick={() => handleToggleActive(currentDetail)}>
                {currentDetail.is_approved ? 'Απενεργοποίηση' : 'Ενεργοποίηση'}
              </Button>
              <Button size="lg" icon={Pencil} className="flex-1" onClick={() => openEdit(currentDetail)}>Επεξεργασία</Button>
            </>
          )}
        >
          <MetricStrip label="Αποτελέσματα πλασιέ" items={[
            { id: 'orders', label: 'Παραγγελίες', value: formatNumber(detailStats.totalOrders), hint: `${formatNumber(detailStats.activeOrders)} ενεργές` },
            { id: 'revenue', label: 'Πούλησε', value: formatCurrency(detailStats.totalRevenue), hint: `μέσος όρος ${formatCurrency(detailStats.avgOrderValue)}` },
            { id: 'earned', label: 'Κέρδισε από προμήθειες', value: formatCurrency(detailStats.totalCommission), hint: `${formatDecimal(detailStats.avgCommissionRate, 1)}% στις πωλήσεις` },
            { id: 'pending', label: 'Θα κερδίσει ακόμη', value: formatCurrency(detailStats.pendingCommission), hint: `${formatCurrency(detailStats.pendingRevenue)} δεν έφυγαν ακόμη` },
          ]} />

          <section>
            <h3 className="text-sm font-semibold text-slate-900">Τελευταίες 30 ημέρες</h3>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <span className="text-lg font-semibold tabular-nums text-slate-900">{formatCurrency(detailStats.last30DaysRevenue)}</span>
              <Trend current={detailStats.last30DaysRevenue} previous={detailStats.prev30DaysRevenue} />
            </div>
            <p className="text-xs text-slate-500">{formatCount(detailStats.last30DaysOrders, 'παραγγελία', 'παραγγελίες')} με αποστολή</p>
          </section>

          {Object.keys(detailStats.ordersByStatus).length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-slate-900">Κατάσταση παραγγελιών</h3>
              <div className="flex flex-wrap gap-1.5">
                {Object.entries(detailStats.ordersByStatus).map(([status, count]) => (
                  <StatusPill key={status} tone={statusTones[status] ?? 'neutral'}>
                    {statusLabels[status] || status} <span className="tabular-nums">{formatNumber(count)}</span>
                  </StatusPill>
                ))}
              </div>
            </section>
          )}

          {detailStats.recentOrders.length > 0 && (
            <section>
              <h3 className="mb-1 text-sm font-semibold text-slate-900">Πρόσφατες παραγγελίες</h3>
              <ul className="divide-y divide-slate-100">
                {detailStats.recentOrders.map(order => {
                  const orderFinance = detailStats.realizedByOrder[order.id] || { revenue: 0, commission: 0, pendingRevenue: 0, pendingCommission: 0 };
                  return (
                    <li key={order.id} className="py-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="truncate text-sm font-medium text-slate-900"><OrderCustomerName order={order} /></div>
                          <div className="text-xs tabular-nums text-slate-500">{new Date(order.created_at).toLocaleDateString('el-GR')}</div>
                        </div>
                        <StatusPill tone={statusTones[order.status] ?? 'neutral'}>{statusLabels[order.status] || order.status}</StatusPill>
                      </div>
                      <p className="mt-1 text-xs tabular-nums text-slate-600">
                        Έσοδα <b className="font-semibold text-slate-900">{formatCurrency(orderFinance.revenue)}</b> · Κερδισμένες {formatCurrency(orderFinance.commission)} · Εκκρεμείς {formatCurrency(orderFinance.pendingCommission)}
                      </p>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}
        </MobileSheet>
      )}

      {/* ── Create / edit ── */}
      {showForm && (
        <MobileSheet
          icon={UserCheck}
          title={editingSeller ? 'Επεξεργασία πλασιέ' : 'Νέος πλασιέ'}
          onClose={closeForm}
          closeDisabled={isSaving}
          bodyClassName="space-y-4 p-5"
          footer={(
            <>
              <Button size="lg" onClick={closeForm} disabled={isSaving}>Ακύρωση</Button>
              <Button size="lg" variant="primary" className="flex-1" onClick={editingSeller ? handleUpdate : handleCreate} disabled={isSaving}>
                {isSaving ? <Spinner size={18} /> : null}
                {isSaving ? 'Αποθήκευση...' : (editingSeller ? 'Αποθήκευση' : 'Δημιουργία')}
              </Button>
            </>
          )}
        >
          <Field label="Ονοματεπώνυμο">
            <input value={form.full_name} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))} className={FIELD_INPUT} placeholder="π.χ. Γιάννης Παπαδόπουλος" autoFocus />
          </Field>
          <Field label="Email">
            <input value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} className={FIELD_INPUT} placeholder="seller@example.com" type="email" disabled={!!editingSeller} />
          </Field>
          {!editingSeller ? (
            <PasswordField label="Κωδικός" placeholder="Τουλάχιστον 6 χαρακτήρες" value={form.password} onChange={password => setForm(p => ({ ...p, password }))} visible={showPassword} onToggleVisible={() => setShowPassword(!showPassword)} />
          ) : showResetField ? (
            <PasswordField label="Νέος κωδικός" placeholder="Νέος κωδικός" value={resetPassword} onChange={setResetPassword} visible={showPassword} onToggleVisible={() => setShowPassword(!showPassword)} />
          ) : (
            <Button className="h-11" icon={KeyRound} onClick={() => setShowResetField(true)}>Αλλαγή κωδικού</Button>
          )}
          <Field label="Προμήθεια (%)" hint="Μπορεί να αλλαχτεί ανά παραγγελία">
            <input value={form.commission_percent} onChange={e => { const val = e.target.value.replace(/[^0-9.,]/g, ''); setForm(p => ({ ...p, commission_percent: val })); }} className={`${FIELD_INPUT} tabular-nums`} placeholder="π.χ. 5" inputMode="decimal" />
          </Field>
        </MobileSheet>
      )}
    </div>
  );
}

/* ── Sub-components ── */

function PasswordField({ label, placeholder, value, onChange, visible, onToggleVisible }: { label: string; placeholder: string; value: string; onChange: (value: string) => void; visible: boolean; onToggleVisible: () => void }) {
  return (
    <div className="flex items-end gap-1">
      <Field label={label} className="min-w-0 flex-1">
        <input value={value} onChange={e => onChange(e.target.value)} className={FIELD_INPUT} placeholder={placeholder} type={visible ? 'text' : 'password'} autoComplete="new-password" />
      </Field>
      <IconButton icon={visible ? EyeOff : Eye} size="lg" label={visible ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'} onClick={onToggleVisible} />
    </div>
  );
}

/** Last 30 days against the 30 before them. */
function Trend({ current, previous }: { current: number; previous: number }) {
  const change = previous === 0 ? 0 : ((current - previous) / previous) * 100;
  const isNew = previous === 0 && current !== 0;
  const steady = !isNew && Math.abs(change) < 1;
  const Icon = steady ? Minus : isNew || change > 0 ? ArrowUpRight : ArrowDownRight;
  const colour = steady ? 'text-slate-500' : isNew || change > 0 ? 'text-emerald-700' : 'text-red-700';
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-semibold tabular-nums ${colour}`}>
      <Icon size={13} aria-hidden />
      {steady ? 'Σταθερά' : isNew ? 'Νέο' : `${change > 0 ? '+' : ''}${formatDecimal(change, 0)}%`}
    </span>
  );
}
