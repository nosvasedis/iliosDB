import React, { useMemo, useState } from 'react';
import { ChevronRight, Lightbulb, Percent, Trash2 } from 'lucide-react';
import { OrderStatus } from '../../types';
import { formatCount } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { formatEuro, inPeriod, PAYMENT_METHOD_LABELS } from '../../features/finance/financeMath';
import {
  AGING_LABELS, RECEIVABLES_NOTE,
  type AgingBucket,
  type CustomerBalance,
  type OrderIncome,
} from '../../features/finance/incomeLedger';
import { searchText } from '../../features/finance/expenseSuggestions';
import type { FinanceBilling, FinancePeriod, FinanceWorkspace } from '../../features/finance/types';
import { CustomerTermsModal, OrderBillingModal } from './IncomeModals';
import { Button, IconButton, SearchField, SegmentedControl, StatusPill, Tip, TABLE_HEAD, TABLE_ROW } from '../ui/kit';
import { BillingBadge, BillingPair, EmptyNote, SectionCard, SplitBar, TD, TH, formatDay } from './financeUi';

export type IncomeView = 'orders' | 'customers' | 'receipts';
type OrderFilter = 'owed' | 'open' | 'settled' | 'all';

const STATUS_LABELS: Partial<Record<OrderStatus, string>> = {
  [OrderStatus.Pending]: 'Νέα',
  [OrderStatus.InProduction]: 'Στο εργαστήριο',
  [OrderStatus.Ready]: 'Έτοιμη',
  [OrderStatus.PartiallyDelivered]: 'Έφυγε ένα μέρος',
  [OrderStatus.Delivered]: 'Παραδόθηκε',
};

const AGING_BUCKETS = Object.keys(AGING_LABELS) as AgingBucket[];

const ORDER_FILTERS: Array<{ value: OrderFilter; label: string }> = [
  { value: 'owed', label: 'Με υπόλοιπο' },
  { value: 'open', label: 'Και όσες δεν παραδόθηκαν' },
  { value: 'settled', label: 'Χωρίς υπόλοιπο' },
  { value: 'all', label: 'Όλες' },
];

const splitLabel = (income: OrderIncome) =>
  income.split.mode === 'T' ? 'Τιμολόγιο' : income.split.mode === 'X' ? 'Μετρητά' : `Τ/Χ ${Math.round(income.split.tPercent)}/${Math.round(100 - income.split.tPercent)}`;

const positive = (value: { T: number; X: number }) => Math.max(0, value.T) + Math.max(0, value.X);

export default function IncomeTab({ view, onViewChange, workspace, orderIncome, customerBalances, onReceive, period, billingFilter }: {
  /** Held by the page, which shows the period only for the receipts. */
  view: IncomeView;
  onViewChange: (view: IncomeView) => void;
  workspace: FinanceWorkspace;
  orderIncome: OrderIncome[];
  customerBalances: CustomerBalance[];
  onReceive: (from: { income?: OrderIncome; balance?: CustomerBalance }) => void;
  period: FinancePeriod;
  billingFilter: FinanceBilling | 'all';
}) {
  const { showToast, confirm } = useUI();
  const [filter, setFilter] = useState<OrderFilter>('owed');
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [billingFor, setBillingFor] = useState<OrderIncome | null>(null);
  const [termsFor, setTermsFor] = useState<CustomerBalance | null>(null);
  const removeReceipt = useFinanceMutation((id: string) => financeRepository.deleteReceipt(id));

  const term = searchText(search);
  const pick = (value: { T: number; X: number }) => (billingFilter === 'all' ? value.T + value.X : value[billingFilter]);

  const orders = useMemo(() => orderIncome
    .filter((income) => {
      const owed = pick(income.outstanding);
      const remaining = pick(income.remaining);
      if (filter === 'owed' && owed <= 0.01) return false;
      if (filter === 'open' && remaining <= 0.01) return false;
      if (filter === 'settled' && remaining > 0.01) return false;
      if (!term) return true;
      return searchText(`${income.order.id} ${income.customerName}`).includes(term);
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.order.created_at.localeCompare(a.order.created_at)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [orderIncome, filter, term, billingFilter]);

  const customers = customerBalances.filter((balance) => Math.abs(balance.total) > 0.01 && (!term || searchText(balance.customerName).includes(term)));
  const receipts = workspace.receipts
    .filter((receipt) => inPeriod(receipt.received_at, period) && (billingFilter === 'all' || receipt.billing === billingFilter))
    .sort((a, b) => b.received_at.localeCompare(a.received_at));
  const incomeByOrder = useMemo(() => new Map(orderIncome.map((income) => [income.order.id, income])), [orderIncome]);

  const deleteReceipt = async (id: string) => {
    const ok = await confirm({ title: 'Διαγραφή είσπραξης', message: 'Η είσπραξη θα αφαιρεθεί από το υπόλοιπο του πελάτη.', confirmText: 'Διαγραφή', isDestructive: true });
    if (ok) await removeReceipt.mutateAsync(id).catch((error) => showToast(error.message, 'error'));
  };

  const views: Array<{ value: IncomeView; label: string; count?: number }> = [
    { value: 'orders', label: 'Παραγγελίες', count: orderIncome.filter((income) => income.outstanding.T + income.outstanding.X > 0.01).length || undefined },
    { value: 'customers', label: 'Πελάτες', count: customerBalances.filter((balance) => balance.total > 0.01).length || undefined },
    { value: 'receipts', label: 'Εισπράξεις', count: receipts.length || undefined },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<IncomeView> value={view} options={views} onChange={onViewChange} label="Τι θέλετε να δείτε" />
        {view === 'receipts' ? null : (
          <SearchField value={search} onChange={setSearch} label="Αναζήτηση πελάτη ή παραγγελίας" placeholder={view === 'orders' ? 'Πελάτης ή παραγγελία…' : 'Πελάτης…'} className="ml-auto w-full sm:w-72" />
        )}
      </div>

      {view !== 'receipts' ? (
        <Tip icon={Lightbulb}>{RECEIVABLES_NOTE}</Tip>
      ) : null}

      {view === 'orders' && (
        <SectionCard
          title="Υπόλοιπα παραγγελιών βάσει καταχωρίσεων"
          subtitle="Μόλις πληρώσει ο πελάτης, πατήστε «Είσπραξη»."
          actions={<SegmentedControl<OrderFilter> value={filter} options={ORDER_FILTERS} onChange={setFilter} label="Φίλτρο παραγγελιών" size="sm" />}
          bodyClassName="border-t border-slate-200"
        >
          {orders.length === 0 ? <EmptyNote title="Δεν υπάρχει καμία εδώ" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-3xl text-sm">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className={TH}>Παραγγελία</th>
                    <th className={`${TH} text-right`}>Αξία</th>
                    <th className={`${TH} text-right`}>Πήραμε</th>
                    <th className={`${TH} text-right`}>Υπόλοιπο</th>
                    <th className={TH}><span className="sr-only">Ενέργειες</span></th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 300).map((income) => (
                    <tr key={income.order.id} className={TABLE_ROW}>
                      <td className={`w-full max-w-0 ${TD}`}>
                        <div className="flex items-start gap-2">
                          <span className="line-clamp-2 wrap-break-word font-medium text-slate-900" title={income.customerName}>{income.customerName}</span>
                          {pick(income.outstanding) > 0.01 && income.daysOverdue > 0 && <StatusPill tone="neutral" className="h-5 shrink-0">{formatCount(income.daysOverdue, 'μέρα', 'μέρες')} από τη λήξη</StatusPill>}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          <span className="font-mono">{income.order.id}</span> · {formatDay(income.order.created_at)} · {STATUS_LABELS[income.order.status] || income.order.status}
                          {income.deliveredRatio > 0 && income.deliveredRatio < 1 ? ` · ${Math.round(income.deliveredRatio * 100)}% έφυγε` : ''}
                        </div>
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums text-slate-700`}>{formatEuro(pick(income.expected))}</td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums ${pick(income.collected) > 0.01 ? 'text-emerald-700' : 'text-slate-400'}`}>
                        {pick(income.collected) > 0.01 ? formatEuro(pick(income.collected)) : '—'}
                        <div className="ml-auto mt-1.5 w-20"><SplitBar t={income.expected.T} x={income.expected.X} collectedT={income.collected.T} collectedX={income.collected.X} height="h-1" /></div>
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right`}>
                        <div className={`font-semibold tabular-nums ${pick(income.outstanding) > 0.01 ? 'text-slate-900' : 'text-emerald-700'}`}>{formatEuro(Math.max(0, pick(income.outstanding)))}</div>
                        {income.split.mode === 'split' && positive(income.outstanding) > 0.01 ? <BillingPair t={Math.max(0, income.outstanding.T)} x={Math.max(0, income.outstanding.X)} className="text-xs" /> : null}
                      </td>
                      <td className={TD}>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant={income.explicitSplit ? 'secondary' : 'quiet'}
                            icon={Percent}
                            onClick={() => setBillingFor(income)}
                            title={income.explicitSplit ? 'Τιμολόγιο ή μετρητά: ειδικά για αυτή την παραγγελία' : 'Τιμολόγιο ή μετρητά: όπως ο πελάτης'}
                          >
                            {splitLabel(income)}
                          </Button>
                          <Button size="sm" onClick={() => onReceive({ income })}>Είσπραξη</Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {view === 'customers' && (
        <SectionCard title="Υπόλοιπα πελατών προς έλεγχο" subtitle="Πατήστε το όνομα για να δείτε τις παραγγελίες του" bodyClassName="border-t border-slate-200">
          {customers.length === 0 ? <EmptyNote title="Δεν προκύπτει υπόλοιπο από τις καταχωρίσεις" /> : (
            <ul>
              {customers.map((balance) => {
                const opened = openId === balance.customerId;
                const buckets = AGING_BUCKETS.filter((bucket) => balance.aging[bucket] > 0.01);
                const pending = balance.orders.filter((income) => positive(income.outstanding) > 0.01);
                return (
                  <li key={balance.customerId} className="border-b border-slate-100 last:border-b-0">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 transition-colors hover:bg-slate-50">
                      <button type="button" aria-expanded={opened} onClick={() => setOpenId(opened ? null : balance.customerId)} className="flex min-w-0 flex-1 basis-72 items-center gap-3 text-left">
                        <ChevronRight size={16} className={`shrink-0 text-slate-400 transition-transform ${opened ? 'rotate-90' : ''}`} aria-hidden />
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="wrap-break-word font-semibold text-slate-900">{balance.customerName}</span>
                            {balance.overCreditLimit && <StatusPill tone="neutral" className="h-5">Πιθανή υπέρβαση ορίου</StatusPill>}
                          </span>
                          <span className="block text-xs text-slate-500">
                            {formatCount(balance.orders.length, 'παραγγελία', 'παραγγελίες')}{balance.lastReceiptAt ? ` · τελευταία είσπραξη ${formatDay(balance.lastReceiptAt)}` : ' · δεν γράψαμε ακόμη πληρωμή'}
                          </span>
                        </span>
                      </button>
                      <span className="flex flex-wrap gap-1.5" aria-label="Από πότε">
                        {buckets.map((bucket) => <span key={bucket} className="rounded-md bg-slate-100 px-2 py-1 text-xs tabular-nums text-slate-600">{AGING_LABELS[bucket]} <b className="font-semibold text-slate-900">{formatEuro(balance.aging[bucket], 0)}</b></span>)}
                      </span>
                      <span className="ml-auto text-right">
                        <span className="block font-semibold tabular-nums text-slate-900">{formatEuro(billingFilter === 'all' ? balance.total : balance.balance[billingFilter])}</span>
                        <BillingPair t={balance.balance.T} x={balance.balance.X} className="text-xs" />
                      </span>
                      <span className="flex gap-1.5">
                        {!balance.customerId.startsWith('name:') && <Button size="sm" variant="quiet" icon={Percent} title="Πώς πληρώνει συνήθως: τιμολόγιο ή μετρητά" onClick={() => setTermsFor(balance)}>Συνήθεια</Button>}
                        <Button size="sm" aria-label={`Είσπραξη: ${balance.customerName}`} onClick={() => onReceive({ balance })}>Είσπραξη</Button>
                      </span>
                    </div>
                    {opened ? (
                      <ul className="border-t border-slate-100 bg-slate-50 py-1 pl-12 pr-5">
                        {pending.length === 0 ? <li className="py-2 text-sm text-slate-500">Καμία παραγγελία με υπόλοιπο.</li> : pending.map((income) => (
                          <li key={income.order.id} className="flex items-center gap-3 border-b border-slate-200/70 py-2 text-sm last:border-b-0">
                            <span className="min-w-0 flex-1 truncate text-slate-600"><span className="font-mono text-slate-900">{income.order.id}</span> · {formatDay(income.order.created_at)}{income.daysOverdue > 0 ? ` · ${formatCount(income.daysOverdue, 'μέρα', 'μέρες')} από τη λήξη` : ''}</span>
                            <span className="font-semibold tabular-nums text-slate-900">{formatEuro(positive(income.outstanding))}</span>
                            <Button size="sm" variant="quiet" onClick={() => onReceive({ income })}>Είσπραξη</Button>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </SectionCard>
      )}

      {view === 'receipts' && (
        <SectionCard title="Τι πληρώθηκε" subtitle={receipts.length > 0 ? formatCount(receipts.length, 'είσπραξη', 'εισπράξεις') : undefined} bodyClassName="border-t border-slate-200">
          {receipts.length === 0 ? <EmptyNote title="Δεν γράψαμε εισπράξεις σε αυτό το διάστημα" detail="Μόλις σας πληρώσει κάποιος, πατήστε «Είσπραξη» πάνω δεξιά." /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-3xl text-sm">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className={TH}>Ημερομηνία</th>
                    <th className={TH}>Πελάτης</th>
                    <th className={TH}>Τρόπος</th>
                    <th className={TH}>Τ/Χ</th>
                    <th className={`${TH} text-right`}>Ποσό</th>
                    <th className={TH}><span className="sr-only">Ενέργειες</span></th>
                  </tr>
                </thead>
                <tbody>
                  {receipts.map((receipt) => {
                    const income = receipt.order_id ? incomeByOrder.get(receipt.order_id) : undefined;
                    const customer = customerBalances.find((balance) => balance.customerId === receipt.customer_id);
                    return (
                      <tr key={receipt.id} className={TABLE_ROW}>
                        <td className={`${TD} whitespace-nowrap tabular-nums text-slate-500`}>{formatDay(receipt.received_at)}</td>
                        <td className={`w-full max-w-0 ${TD}`}>
                          <div className="truncate font-medium text-slate-900">{income?.customerName || customer?.customerName || '—'}</div>
                          <div className="truncate text-xs text-slate-500">{receipt.order_id ? <span className="font-mono">{receipt.order_id}</span> : 'χωρίς συγκεκριμένη παραγγελία'}{receipt.notes ? ` · ${receipt.notes}` : ''}</div>
                        </td>
                        <td className={`${TD} text-slate-600`}>{PAYMENT_METHOD_LABELS[receipt.method]}</td>
                        <td className={TD}><BillingBadge billing={receipt.billing} compact /></td>
                        <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums text-slate-900`}>{formatEuro(receipt.amount)}</td>
                        <td className={TD}><IconButton icon={Trash2} label="Διαγραφή" size="sm" danger onClick={() => deleteReceipt(receipt.id)} /></td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-400 bg-slate-50 font-semibold text-slate-900">
                    <td colSpan={4} className={TD}>Σύνολο</td>
                    <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{formatEuro(receipts.reduce((sum, receipt) => sum + receipt.amount, 0))}</td>
                    <td className={TD} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </SectionCard>
      )}

      {billingFor && <OrderBillingModal income={billingFor} billing={workspace.orderBilling.find((row) => row.order_id === billingFor.order.id)} onClose={() => setBillingFor(null)} />}
      {termsFor && (
        <CustomerTermsModal
          customerId={termsFor.customerId}
          customerName={termsFor.customerName}
          terms={workspace.customerTerms.find((terms) => terms.customer_id === termsFor.customerId)}
          onClose={() => setTermsFor(null)}
        />
      )}
    </div>
  );
}
