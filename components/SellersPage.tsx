import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import OrderCustomerName from './orders/OrderCustomerName';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';
import React, { useState, useMemo } from 'react';
import { UserCheck, Plus, Pencil, Eye, EyeOff, KeyRound, ArrowUpRight, ArrowDownRight, Minus, Power, PowerOff } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/supabase';
import { useOrdersList } from '../hooks/api/useOrders';
import { useUI } from './UIProvider';
import { useSellers, sellerKeys } from '../hooks/api/useSellers';
import { useProducts } from '../hooks/api/useProducts';
import { useFinanceAnalytics } from '../hooks/api/useFinanceAnalytics';
import { UserProfile, Order, OrderStatus } from '../types';
import { formatCurrency } from '../utils/pricingEngine';
import DesktopPageHeader, { HeaderPrimaryButton } from './DesktopPageHeader';
import IliosLoader from './ui/IliosLoader';
import EmptyState from './ui/EmptyState';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, INPUT, MetricStrip, OVERLAY, SearchField, StatusPill, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW, type Tone } from './ui/kit';
import { CustomerAvatar } from './customers/customerUi';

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
  [OrderStatus.PartiallyDelivered]: 'Μερική Παράδοση',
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

export default function SellersPage() {
  const queryClient = useQueryClient();
  const { showToast, confirm } = useUI();
  const { data: sellers, isLoading } = useSellers();
  const { data: orders } = useOrdersList();
  const { data: products } = useProducts();
  const { analytics: financeStats, isLoading: financeLoading } = useFinanceAnalytics({
    products: products || [],
    period: { mode: 'all_time' },
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingSeller, setEditingSeller] = useState<UserProfile | null>(null);
  const [detailSeller, setDetailSeller] = useState<UserProfile | null>(null);
  const [form, setForm] = useState<SellerFormState>(emptyForm);
  const [showPassword, setShowPassword] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [showResetField, setShowResetField] = useState(false);
  const { dirty } = useRestartDraft('Στοιχεία πλασιέ', { form, resetPassword }, { enabled: showCreateModal, identity: editingSeller?.id, busy: isSaving });

  const closeForm = () => { setShowCreateModal(false); setEditingSeller(null); };
  /** Escape and a click outside are easy to hit by accident: ask before dropping what was typed. */
  const dismissForm = async () => {
    if (isSaving) return;
    if (dirty && !await confirm({ title: 'Απόρριψη αλλαγών;', message: 'Τα στοιχεία του πλασιέ δεν έχουν αποθηκευτεί.', confirmText: 'Απόρριψη', cancelText: 'Συνέχεια επεξεργασίας', isDestructive: true })) return;
    closeForm();
  };
  useEscapeToClose(() => setDetailSeller(null), !detailSeller);
  useEscapeToClose(dismissForm, !showCreateModal || isSaving);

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
    const lower = searchTerm.toLowerCase();
    return sellers.filter(s => s.full_name.toLowerCase().includes(lower) || s.email.toLowerCase().includes(lower));
  }, [sellers, searchTerm]);

  const activeSellers = filteredSellers.filter(s => s.is_approved);
  const inactiveSellers = filteredSellers.filter(s => !s.is_approved);

  const openCreate = () => { setForm(emptyForm); setEditingSeller(null); setShowCreateModal(true); setShowPassword(false); };

  const openEdit = (seller: UserProfile) => {
    setEditingSeller(seller);
    setForm({ full_name: seller.full_name, email: seller.email, password: '', commission_percent: seller.commission_percent != null ? String(seller.commission_percent) : '' });
    setShowCreateModal(true); setShowPassword(false); setResetPassword(''); setShowResetField(false);
  };

  const handleCreate = async () => {
    if (!form.full_name.trim() || !form.email.trim() || !form.password.trim()) { showToast('Συμπληρώστε όνομα, email και κωδικό.', 'error'); return; }
    setIsSaving(true);
    try {
      await api.createSeller({ email: form.email.trim(), password: form.password, full_name: form.full_name.trim(), commission_percent: form.commission_percent ? Number(form.commission_percent) : undefined });
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      setShowCreateModal(false); setForm(emptyForm);
      showToast('Ο πλασιέ δημιουργήθηκε επιτυχώς.', 'success');
    } catch (e: any) { showToast(e.message || 'Σφάλμα δημιουργίας', 'error'); } finally { setIsSaving(false); }
  };

  const handleUpdate = async () => {
    if (!editingSeller) return;
    if (!form.full_name.trim()) { showToast('Το όνομα είναι υποχρεωτικό.', 'error'); return; }
    setIsSaving(true);
    try {
      await api.updateSeller({ id: editingSeller.id, full_name: form.full_name.trim(), commission_percent: form.commission_percent !== '' ? Number(form.commission_percent) : null, ...(resetPassword ? { new_password: resetPassword } : {}) });
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      setShowCreateModal(false); setEditingSeller(null); setForm(emptyForm);
      showToast('Ο πλασιέ ενημερώθηκε.', 'success');
    } catch (e: any) { showToast(e.message || 'Σφάλμα ενημέρωσης', 'error'); } finally { setIsSaving(false); }
  };

  const handleToggleActive = async (seller: UserProfile) => {
    const action = seller.is_approved ? 'απενεργοποίηση' : 'ενεργοποίηση';
    if (!await confirm({ title: seller.is_approved ? 'Απενεργοποίηση' : 'Ενεργοποίηση', message: `Θέλετε σίγουρα ${action} του πλασιέ "${seller.full_name}";` })) return;
    try {
      await api.updateSeller({ id: seller.id, is_approved: !seller.is_approved });
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      showToast(`Ο πλασιέ ${seller.is_approved ? 'απενεργοποιήθηκε' : 'ενεργοποιήθηκε'}.`, 'success');
    } catch (e: any) { showToast(e.message || 'Σφάλμα', 'error'); }
  };

  const handleDelete = async (seller: UserProfile) => {
    if (!await confirm({ title: 'Απενεργοποίηση Πλασιέ', message: `Θέλετε σίγουρα να απενεργοποιήσετε τον πλασιέ "${seller.full_name}";`, isDestructive: true })) return;
    try {
      await api.deleteSeller(seller.id);
      queryClient.invalidateQueries({ queryKey: sellerKeys.all });
      showToast('Ο πλασιέ απενεργοποιήθηκε.', 'info');
    } catch (e: any) { showToast(e.message || 'Σφάλμα', 'error'); }
  };

  const detailStats = detailSeller ? sellerStatsMap.get(detailSeller.id) : null;

  if (isLoading || financeLoading || !financeStats) {
    return <IliosLoader withHeader variant="section" detail="Πλασιέ" />;
  }

  const ledger = (rows: UserProfile[], inactive = false) => (
    <SellerLedger
      sellers={rows}
      statsById={sellerStatsMap}
      inactive={inactive}
      onDetail={setDetailSeller}
      onEdit={openEdit}
      onToggle={handleToggleActive}
    />
  );

  return (
    <div className="space-y-5">
      <DesktopPageHeader
        icon={UserCheck}
        title="Πλασιέ"
        tail={
          <>
            <SearchField className="w-64" label="Αναζήτηση πλασιέ" value={searchTerm} onChange={setSearchTerm} placeholder="Όνομα ή email…" />
            <HeaderPrimaryButton icon={Plus} onClick={openCreate}>Νέος πλασιέ</HeaderPrimaryButton>
          </>
        }
      />

      {globalStats && (
        <MetricStrip label="Σύνοψη πλασιέ" items={[
          { id: 'active', label: 'Ενεργοί πλασιέ', value: formatNumber(globalStats.activeSellers) },
          { id: 'orders', label: 'Παραγγελίες', value: formatNumber(globalStats.totalOrders), hint: 'χωρίς τις ακυρωμένες' },
          { id: 'revenue', label: 'Πραγματοποιημένα έσοδα', value: formatCurrency(globalStats.totalRevenue) },
          { id: 'earned', label: 'Κερδισμένες προμήθειες', value: formatCurrency(globalStats.totalCommission) },
          { id: 'pending', label: 'Εκκρεμείς προμήθειες', value: formatCurrency(globalStats.pendingCommission) },
        ]} />
      )}

      {activeSellers.length > 0 && (
        <section aria-labelledby="sellers-active">
          <SectionHeading id="sellers-active" count={activeSellers.length}>Ενεργοί πλασιέ</SectionHeading>
          {ledger(activeSellers)}
        </section>
      )}

      {inactiveSellers.length > 0 && (
        <section aria-labelledby="sellers-inactive">
          <SectionHeading id="sellers-inactive" count={inactiveSellers.length}>Ανενεργοί πλασιέ</SectionHeading>
          {ledger(inactiveSellers, true)}
        </section>
      )}

      {filteredSellers.length === 0 && (
        <EmptyState
          icon={UserCheck}
          title={searchTerm ? 'Δεν βρέθηκαν πλασιέ' : 'Κανένας πλασιέ'}
          hint={searchTerm ? 'Δοκιμάστε διαφορετική αναζήτηση.' : 'Προσθέστε τον πρώτο πλασιέ για να ξεκινήσετε.'}
          action={searchTerm ? undefined : <Button variant="primary" icon={Plus} onClick={openCreate}>Νέος πλασιέ</Button>}
        />
      )}

      {/* ── One seller ── */}
      {detailSeller && detailStats && (
        <div className={`fixed inset-0 z-100 flex items-center justify-center p-4 ${OVERLAY}`} onMouseDown={e => { if (e.target === e.currentTarget) setDetailSeller(null); }}>
          <div className={`${DIALOG} w-full max-w-3xl`} role="dialog" aria-modal="true" aria-labelledby="seller-detail-title">
            <DialogHeader
              titleId="seller-detail-title"
              title={detailSeller.full_name}
              description={<>{detailSeller.email} · Προμήθεια {formatNumber(detailSeller.commission_percent ?? 0)}%</>}
              onClose={() => setDetailSeller(null)}
            />

            <div className="custom-scrollbar min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
              <MetricStrip label="Αποτελέσματα πλασιέ" items={[
                { id: 'revenue', label: 'Πραγματοποιημένα έσοδα', value: formatCurrency(detailStats.totalRevenue), hint: `μέσος όρος ${formatCurrency(detailStats.avgOrderValue)}` },
                { id: 'earned', label: 'Κερδισμένες προμήθειες', value: formatCurrency(detailStats.totalCommission), hint: `${formatDecimal(detailStats.avgCommissionRate, 1)}% στα έσοδα` },
                { id: 'pending', label: 'Εκκρεμείς προμήθειες', value: formatCurrency(detailStats.pendingCommission), hint: `${formatCurrency(detailStats.pendingRevenue)} εκκρεμής αξία` },
              ]} />

              <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">
                <section>
                  <h3 className="text-sm font-semibold text-slate-900">Τελευταίες 30 ημέρες</h3>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="text-lg font-semibold tabular-nums text-slate-900">{formatCurrency(detailStats.last30DaysRevenue)}</span>
                    <Trend current={detailStats.last30DaysRevenue} previous={detailStats.prev30DaysRevenue} />
                  </div>
                  <p className="text-xs text-slate-500">{formatCount(detailStats.last30DaysOrders, 'παραγγελία', 'παραγγελίες')} με αποστολή</p>
                </section>

                <section>
                  <h3 className="text-sm font-semibold text-slate-900">
                    Παραγγελίες <span className="font-normal tabular-nums text-slate-500">{formatNumber(detailStats.totalOrders)} · {formatNumber(detailStats.activeOrders)} ενεργές</span>
                  </h3>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {Object.entries(detailStats.ordersByStatus).map(([status, count]) => (
                      <StatusPill key={status} tone={statusTones[status] ?? 'neutral'}>
                        {statusLabels[status] || status} <span className="tabular-nums">{formatNumber(count)}</span>
                      </StatusPill>
                    ))}
                    {Object.keys(detailStats.ordersByStatus).length === 0 && (
                      <p className="text-sm text-slate-500">Δεν υπάρχουν παραγγελίες</p>
                    )}
                  </div>
                </section>
              </div>

              {detailStats.recentOrders.length > 0 && (
                <section>
                  <h3 className="mb-2 text-sm font-semibold text-slate-900">Πρόσφατες παραγγελίες</h3>
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full min-w-[600px] text-sm">
                      <thead className={TABLE_HEAD}>
                        <tr>
                          <th scope="col" className="px-4 py-2">Πελάτης</th>
                          <th scope="col" className="px-3 py-2">Κατάσταση</th>
                          <th scope="col" className="px-3 py-2 text-right">Έσοδα</th>
                          <th scope="col" className="px-3 py-2 text-right">Κερδισμένες</th>
                          <th scope="col" className="px-4 py-2 text-right">Εκκρεμείς</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detailStats.recentOrders.map(order => {
                          const orderFinance = detailStats.realizedByOrder[order.id] || { revenue: 0, commission: 0, pendingRevenue: 0, pendingCommission: 0 };
                          return (
                            <tr key={order.id} className={TABLE_ROW}>
                              <td className="max-w-56 px-4 py-2">
                                <div className="truncate font-medium text-slate-900"><OrderCustomerName order={order} /></div>
                                <div className="text-xs tabular-nums text-slate-500">{new Date(order.created_at).toLocaleDateString('el-GR')}</div>
                              </td>
                              <td className="px-3 py-2"><StatusPill tone={statusTones[order.status] ?? 'neutral'}>{statusLabels[order.status] || order.status}</StatusPill></td>
                              <td className={`px-3 py-2 ${TABLE_NUMBER} ${amountColour(orderFinance.revenue)}`}>{formatCurrency(orderFinance.revenue)}</td>
                              <td className={`px-3 py-2 ${TABLE_NUMBER} ${amountColour(orderFinance.commission)}`}>{formatCurrency(orderFinance.commission)}</td>
                              <td className={`px-4 py-2 ${TABLE_NUMBER} ${amountColour(orderFinance.pendingCommission)}`}>{formatCurrency(orderFinance.pendingCommission)}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── Create / edit ── */}
      {showCreateModal && (
        <div className={`fixed inset-0 z-100 flex items-center justify-center p-4 ${OVERLAY}`} onMouseDown={e => { if (e.target === e.currentTarget) void dismissForm(); }}>
          <div className={`${DIALOG} w-full max-w-md`} role="dialog" aria-modal="true" aria-labelledby="seller-form-title">
            <DialogHeader titleId="seller-form-title" icon={UserCheck} title={editingSeller ? 'Επεξεργασία πλασιέ' : 'Νέος πλασιέ'} onClose={closeForm} closeDisabled={isSaving} />
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5">
              <Field label="Ονοματεπώνυμο">
                <input value={form.full_name} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))} className={INPUT} placeholder="π.χ. Γιάννης Παπαδόπουλος" autoFocus />
              </Field>
              <Field label="Ηλ. ταχυδρομείο">
                <input value={form.email} onChange={e => setForm(p => ({ ...p, email: e.target.value }))} className={INPUT} placeholder="seller@example.com" type="email" disabled={!!editingSeller} />
              </Field>
              {!editingSeller ? (
                <PasswordField label="Κωδικός" placeholder="Τουλάχιστον 6 χαρακτήρες" value={form.password} onChange={password => setForm(p => ({ ...p, password }))} visible={showPassword} onToggleVisible={() => setShowPassword(!showPassword)} />
              ) : showResetField ? (
                <PasswordField label="Νέος κωδικός" placeholder="Νέος κωδικός" value={resetPassword} onChange={setResetPassword} visible={showPassword} onToggleVisible={() => setShowPassword(!showPassword)} />
              ) : (
                <Button size="sm" icon={KeyRound} onClick={() => setShowResetField(true)}>Αλλαγή κωδικού</Button>
              )}
              <Field label="Προμήθεια (%)" hint="Μπορεί να αλλαχτεί ανά παραγγελία">
                <input value={form.commission_percent} onChange={e => { const val = e.target.value.replace(/[^0-9.,]/g, ''); setForm(p => ({ ...p, commission_percent: val })); }} className={`${INPUT} tabular-nums`} placeholder="π.χ. 5" inputMode="decimal" />
              </Field>
            </div>
            <DialogFooter>
              <Button onClick={closeForm} disabled={isSaving}>Ακύρωση</Button>
              <Button variant="primary" onClick={editingSeller ? handleUpdate : handleCreate} disabled={isSaving}>
                {isSaving ? <Spinner size={17} /> : null}
                {isSaving ? 'Αποθήκευση...' : (editingSeller ? 'Αποθήκευση' : 'Δημιουργία')}
              </Button>
            </DialogFooter>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Sub-components ── */

const amountColour = (value: number) => (value ? 'text-slate-900' : 'text-slate-400');

function SectionHeading({ id, count, children }: { id: string; count: number; children: React.ReactNode }) {
  return (
    <h2 id={id} className="mb-2 text-sm font-semibold text-slate-900">
      {children} <span className="ml-1 text-xs font-normal tabular-nums text-slate-500">{formatNumber(count)}</span>
    </h2>
  );
}

function PasswordField({ label, placeholder, value, onChange, visible, onToggleVisible }: { label: string; placeholder: string; value: string; onChange: (value: string) => void; visible: boolean; onToggleVisible: () => void }) {
  return (
    <div className="flex items-end gap-1">
      <Field label={label} className="min-w-0 flex-1">
        <input value={value} onChange={e => onChange(e.target.value)} className={INPUT} placeholder={placeholder} type={visible ? 'text' : 'password'} autoComplete="new-password" />
      </Field>
      <IconButton icon={visible ? EyeOff : Eye} label={visible ? 'Απόκρυψη κωδικού' : 'Εμφάνιση κωδικού'} onClick={onToggleVisible} />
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
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-semibold tabular-nums ${colour}`} title="Σε σύγκριση με τις προηγούμενες 30 ημέρες">
      <Icon size={13} aria-hidden />
      {steady ? 'Σταθερά' : isNew ? 'Νέο' : `${change > 0 ? '+' : ''}${formatDecimal(change, 0)}%`}
    </span>
  );
}

/** One line per person, so commission and results line up and compare. */
function SellerLedger({ sellers, statsById, inactive, onDetail, onEdit, onToggle }: {
  sellers: UserProfile[];
  statsById: Map<string, SellerStats>;
  inactive: boolean;
  onDetail: (seller: UserProfile) => void;
  onEdit: (seller: UserProfile) => void;
  onToggle: (seller: UserProfile) => void;
}) {
  return (
    <div className="@container">
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
        <table className="w-full table-fixed text-sm">
          <thead className={TABLE_HEAD}>
            <tr>
              <th scope="col" className="py-2.5 pl-4 pr-3">Πλασιέ</th>
              <th scope="col" className="w-22 px-3 py-2.5 text-right">Προμήθεια</th>
              <th scope="col" className="hidden w-26 px-3 py-2.5 text-right @3xl:table-cell">Παραγγελίες</th>
              <th scope="col" className="w-30 px-3 py-2.5 text-right" title="Πραγματοποιημένα έσοδα">Έσοδα</th>
              <th scope="col" className="hidden w-28 px-3 py-2.5 text-right @5xl:table-cell">30 ημέρες</th>
              <th scope="col" className="w-27 px-3 py-2.5 text-right" title="Κερδισμένες προμήθειες">Κερδισμένες</th>
              <th scope="col" className="hidden w-26 px-3 py-2.5 text-right @4xl:table-cell" title="Εκκρεμείς προμήθειες">Εκκρεμείς</th>
              <th scope="col" className="w-20 px-2 py-2.5"><span className="sr-only">Ενέργειες</span></th>
            </tr>
          </thead>
          <tbody>
            {sellers.map(seller => {
              const stats = statsById.get(seller.id);
              return (
                <tr key={seller.id} onClick={() => onDetail(seller)} className={`cursor-pointer ${TABLE_ROW}`}>
                  <td className="py-2.5 pl-4 pr-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <CustomerAvatar name={seller.full_name} seed={seller.id} size={36} className={inactive ? 'opacity-60' : ''} />
                      <div className="min-w-0">
                        <button type="button" onClick={e => { e.stopPropagation(); onDetail(seller); }} title={`Λεπτομέρειες: ${seller.full_name}`} className={`line-clamp-2 max-w-full text-left font-semibold leading-snug ${inactive ? 'text-slate-600' : 'text-slate-900'}`}>
                          {seller.full_name}
                        </button>
                        <p className="truncate text-xs text-slate-500" title={seller.email}>{seller.email}</p>
                      </div>
                    </div>
                  </td>
                  <td className={`px-3 py-2.5 text-slate-700 ${TABLE_NUMBER}`}>{formatNumber(seller.commission_percent ?? 0)}%</td>
                  <td className={`hidden px-3 py-2.5 @3xl:table-cell ${TABLE_NUMBER}`}>
                    {stats && <>
                      <div className="text-slate-900">{formatNumber(stats.totalOrders)}</div>
                      <div className="text-xs text-slate-500">{formatNumber(stats.activeOrders)} ενεργές</div>
                    </>}
                  </td>
                  <td className={`px-3 py-2.5 font-semibold ${TABLE_NUMBER} ${amountColour(stats?.totalRevenue ?? 0)}`}>{stats && formatCurrency(stats.totalRevenue)}</td>
                  <td className={`hidden px-3 py-2.5 @5xl:table-cell ${TABLE_NUMBER}`}>
                    {stats && <>
                      <div className={amountColour(stats.last30DaysRevenue)}>{formatCurrency(stats.last30DaysRevenue)}</div>
                      <Trend current={stats.last30DaysRevenue} previous={stats.prev30DaysRevenue} />
                    </>}
                  </td>
                  <td className={`px-3 py-2.5 font-semibold ${TABLE_NUMBER} ${amountColour(stats?.totalCommission ?? 0)}`}>{stats && formatCurrency(stats.totalCommission)}</td>
                  <td className={`hidden px-3 py-2.5 @4xl:table-cell ${TABLE_NUMBER} ${amountColour(stats?.pendingCommission ?? 0)}`}>{stats && formatCurrency(stats.pendingCommission)}</td>
                  <td className="px-2 py-2.5">
                    <div className="flex justify-end gap-0.5">
                      <IconButton icon={Pencil} size="sm" label="Επεξεργασία" onClick={e => { e.stopPropagation(); onEdit(seller); }} />
                      <IconButton icon={seller.is_approved ? PowerOff : Power} size="sm" label={seller.is_approved ? 'Απενεργοποίηση' : 'Ενεργοποίηση'} danger={seller.is_approved} onClick={e => { e.stopPropagation(); onToggle(seller); }} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
