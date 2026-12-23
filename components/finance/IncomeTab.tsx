import { useOpenRequest } from '../../features/navigation/openRequest';
import React, { useMemo, useState } from 'react';
import { AlertTriangle, Percent, Trash2 } from 'lucide-react';
import { OrderStatus, type LegalDocument } from '../../types';
import { useUI } from '../UIProvider';
import { useFinanceMutation } from '../../hooks/api/useFinance';
import { financeRepository } from '../../features/finance/repository';
import { formatEuro, inPeriod, PAYMENT_METHOD_LABELS } from '../../features/finance/financeMath';
import {
  AGING_LABELS,
  type AgingBucket,
  type CustomerBalance,
  type OrderIncome,
} from '../../features/finance/incomeLedger';
import type { FinanceBilling, FinancePeriod, FinanceWorkspace } from '../../features/finance/types';
import { CustomerTermsModal, OrderBillingModal, ReceiptModal } from './IncomeModals';
import { Button, IconButton, SearchField, SegmentedControl, StatusPill, TABLE_HEAD, TABLE_ROW } from '../ui/kit';
import { BILLING_TONE, BillingBadge, BillingPair, EmptyNote, SectionCard, SplitBar, TD, TH, formatDay } from './financeUi';

type View = 'orders' | 'customers' | 'receipts';
type OrderFilter = 'owed' | 'open' | 'settled' | 'all';

const STATUS_LABELS: Partial<Record<OrderStatus, string>> = {
  [OrderStatus.Pending]: 'Εκκρεμεί',
  [OrderStatus.InProduction]: 'Παραγωγή',
  [OrderStatus.Ready]: 'Έτοιμη',
  [OrderStatus.PartiallyDelivered]: 'Μερική παράδοση',
  [OrderStatus.Delivered]: 'Παραδόθηκε',
};

/** The older the debt, the louder the number. */
const AGING_TONES: Record<AgingBucket, string> = {
  current: 'text-slate-700',
  d30: 'text-amber-700',
  d60: 'text-amber-700',
  d90: 'text-red-700',
  d90plus: 'font-semibold text-red-700',
};
const AGING_BUCKETS = Object.keys(AGING_LABELS) as AgingBucket[];

const ORDER_FILTERS: Array<{ value: OrderFilter; label: string }> = [
  { value: 'owed', label: 'Οφειλόμενες' },
  { value: 'open', label: 'Με υπόλοιπο' },
  { value: 'settled', label: 'Εξοφλημένες' },
  { value: 'all', label: 'Όλες' },
];

const splitLabel = (income: OrderIncome) =>
  income.split.mode === 'T' ? 'Τ' : income.split.mode === 'X' ? 'Χ' : `${Math.round(income.split.tPercent)}/${Math.round(100 - income.split.tPercent)}`;

export default function IncomeTab({ workspace, orderIncome, customerBalances, legalDocuments, period, billingFilter }: {
  workspace: FinanceWorkspace;
  orderIncome: OrderIncome[];
  customerBalances: CustomerBalance[];
  legalDocuments: LegalDocument[];
  period: FinancePeriod;
  billingFilter: FinanceBilling | 'all';
}) {
  const { showToast, confirm } = useUI();
  const [view, setView] = useState<View>('orders');
  const [filter, setFilter] = useState<OrderFilter>('owed');
  const [search, setSearch] = useState('');
  const [receiptFor, setReceiptFor] = useState<{ income?: OrderIncome; balance?: CustomerBalance } | null>(null);
  useOpenRequest('receipt', orderIncome.length > 0, ({ orderId }) => {
    const income = orderIncome.find((row) => row.order.id === orderId);
    if (income) setReceiptFor({ income });
  });
  const [billingFor, setBillingFor] = useState<OrderIncome | null>(null);
  const [termsFor, setTermsFor] = useState<CustomerBalance | null>(null);
  const removeReceipt = useFinanceMutation((id: string) => financeRepository.deleteReceipt(id));

  const term = search.trim().toLocaleLowerCase('el');
  const pick = (value: { T: number; X: number }) => (billingFilter === 'all' ? value.T + value.X : value[billingFilter]);

  const orders = useMemo(() => orderIncome
    .filter((income) => {
      const owed = pick(income.outstanding);
      const remaining = pick(income.remaining);
      if (filter === 'owed' && owed <= 0.01) return false;
      if (filter === 'open' && remaining <= 0.01) return false;
      if (filter === 'settled' && remaining > 0.01) return false;
      if (!term) return true;
      return `${income.order.id} ${income.customerName}`.toLocaleLowerCase('el').includes(term);
    })
    .sort((a, b) => b.daysOverdue - a.daysOverdue || b.order.created_at.localeCompare(a.order.created_at)),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [orderIncome, filter, term, billingFilter]);

  const customers = customerBalances.filter((balance) => Math.abs(balance.total) > 0.01 && (!term || balance.customerName.toLocaleLowerCase('el').includes(term)));
  const receipts = workspace.receipts
    .filter((receipt) => inPeriod(receipt.received_at, period) && (billingFilter === 'all' || receipt.billing === billingFilter))
    .sort((a, b) => b.received_at.localeCompare(a.received_at));
  const incomeByOrder = useMemo(() => new Map(orderIncome.map((income) => [income.order.id, income])), [orderIncome]);

  const deleteReceipt = async (id: string) => {
    const ok = await confirm({ title: 'Διαγραφή είσπραξης', message: 'Η είσπραξη θα αφαιρεθεί από το υπόλοιπο του πελάτη.', confirmText: 'Διαγραφή', isDestructive: true });
    if (ok) await removeReceipt.mutateAsync(id).catch((error) => showToast(error.message, 'error'));
  };

  const views: Array<{ value: View; label: string; count?: number }> = [
    { value: 'orders', label: 'Παραγγελίες', count: orderIncome.filter((income) => income.outstanding.T + income.outstanding.X > 0.01).length || undefined },
    { value: 'customers', label: 'Πελάτες', count: customerBalances.filter((balance) => balance.total > 0.01).length || undefined },
    { value: 'receipts', label: 'Εισπράξεις', count: receipts.length || undefined },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <SegmentedControl<View> value={view} options={views} onChange={setView} label="Προβολή εσόδων" />
        {view === 'receipts' ? null : (
          <SearchField value={search} onChange={setSearch} label="Αναζήτηση πελάτη ή παραγγελίας" placeholder={view === 'orders' ? 'Πελάτης ή παραγγελία…' : 'Πελάτης…'} className="ml-auto w-full sm:w-72" />
        )}
      </div>

      {view === 'orders' && (
        <SectionCard
          title="Χ/Τ ανά παραγγελία"
          subtitle="Η μπάρα δείχνει Τ (σκούρο) και Χ (χρυσό)· το έντονο χρώμα είναι ό,τι έχει εισπραχθεί."
          actions={<SegmentedControl<OrderFilter> value={filter} options={ORDER_FILTERS} onChange={setFilter} label="Φίλτρο παραγγελιών" size="sm" />}
          bodyClassName="border-t border-slate-200"
        >
          {orders.length === 0 ? <EmptyNote title="Καμία παραγγελία σε αυτό το φίλτρο" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-3xl text-sm">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className={TH}>Παραγγελία</th>
                    <th className={`${TH} text-right`}>Τ από σύνολο</th>
                    <th className={`${TH} text-right`}>Χ από σύνολο</th>
                    <th className={`${TH} text-right`}>Οφείλει</th>
                    <th className={TH}><span className="sr-only">Ενέργειες</span></th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 300).map((income) => (
                    <tr key={income.order.id} className={TABLE_ROW}>
                      <td className={`w-full max-w-0 ${TD}`}>
                        <div className="flex items-start gap-2">
                          <span className="line-clamp-2 wrap-break-word font-medium text-slate-900" title={income.customerName}>{income.customerName}</span>
                          {income.daysOverdue > 0 && <StatusPill tone="danger" icon={AlertTriangle} className="h-5 shrink-0">{income.daysOverdue} ημ.</StatusPill>}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          <span className="font-mono">{income.order.id}</span> · {formatDay(income.order.created_at)} · {STATUS_LABELS[income.order.status] || income.order.status}
                          {income.deliveredRatio > 0 && income.deliveredRatio < 1 ? ` · ${Math.round(income.deliveredRatio * 100)}% παραδομένο` : ''}
                        </div>
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums ${BILLING_TONE.T.text}`}>{formatEuro(income.collected.T, 0)} / {formatEuro(income.expected.T, 0)}</td>
                      <td className={`${TD} whitespace-nowrap text-right tabular-nums ${BILLING_TONE.X.text}`}>{formatEuro(income.collected.X, 0)} / {formatEuro(income.expected.X, 0)}</td>
                      <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums ${pick(income.outstanding) > 0.01 ? 'text-slate-900' : 'text-emerald-700'}`}>
                        {formatEuro(Math.max(0, pick(income.outstanding)))}
                        <div className="mt-1.5 ml-auto w-20"><SplitBar t={income.expected.T} x={income.expected.X} collectedT={income.collected.T} collectedX={income.collected.X} height="h-1" /></div>
                      </td>
                      <td className={TD}>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            size="sm"
                            variant={income.explicitSplit ? 'secondary' : 'quiet'}
                            icon={Percent}
                            onClick={() => setBillingFor(income)}
                            title={income.explicitSplit ? 'Όροι Χ/Τ · ειδικοί για αυτή την παραγγελία' : 'Όροι Χ/Τ · όπως ο πελάτης'}
                          >
                            {splitLabel(income)}
                          </Button>
                          <Button size="sm" onClick={() => setReceiptFor({ income })}>Είσπραξη</Button>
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
        <SectionCard title="Υπόλοιπα πελατών" subtitle="Ενηλικίωση οφειλών με βάση την ημερομηνία παράδοσης και τις ημέρες πίστωσης" bodyClassName="border-t border-slate-200">
          {customers.length === 0 ? <EmptyNote title="Κανένα ανοιχτό υπόλοιπο" /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-5xl text-sm">
                <thead>
                  <tr className={TABLE_HEAD}>
                    <th className={TH}>Πελάτης</th>
                    {AGING_BUCKETS.map((bucket) => <th key={bucket} className={`${TH} text-right`}>{AGING_LABELS[bucket]}</th>)}
                    <th className={`${TH} text-right`}>Υπόλοιπο</th>
                    <th className={TH}><span className="sr-only">Ενέργειες</span></th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((balance) => (
                    <tr key={balance.customerId} className={TABLE_ROW}>
                      <td className={`w-full max-w-0 ${TD}`}>
                        <div className="flex items-center gap-2">
                          <span className="line-clamp-2 wrap-break-word font-medium text-slate-900" title={balance.customerName}>{balance.customerName}</span>
                          {balance.overCreditLimit && <StatusPill tone="danger" className="h-5">Πάνω από όριο</StatusPill>}
                        </div>
                        <div className="truncate text-xs text-slate-500">
                          {balance.orders.length} παραγγελίες{balance.lastReceiptAt ? ` · τελ. είσπραξη ${formatDay(balance.lastReceiptAt)}` : ' · καμία είσπραξη'}
                        </div>
                      </td>
                      {AGING_BUCKETS.map((bucket) => (
                        <td key={bucket} className={`${TD} whitespace-nowrap text-right tabular-nums ${balance.aging[bucket] > 0.01 ? AGING_TONES[bucket] : 'text-slate-400'}`}>
                          {balance.aging[bucket] > 0.01 ? formatEuro(balance.aging[bucket], 0) : '—'}
                        </td>
                      ))}
                      <td className={`${TD} whitespace-nowrap text-right`}>
                        <div className="font-semibold tabular-nums text-slate-900">{formatEuro(billingFilter === 'all' ? balance.total : balance.balance[billingFilter])}</div>
                        <BillingPair t={balance.balance.T} x={balance.balance.X} className="text-xs" />
                      </td>
                      <td className={TD}>
                        <div className="flex justify-end gap-1.5">
                          {!balance.customerId.startsWith('name:') && <Button size="sm" variant="quiet" icon={Percent} title="Προεπιλογή Χ/Τ πελάτη" onClick={() => setTermsFor(balance)}>Όροι</Button>}
                          <Button size="sm" onClick={() => setReceiptFor({ balance })}>Είσπραξη</Button>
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

      {view === 'receipts' && (
        <SectionCard title="Εισπράξεις περιόδου" subtitle={`${receipts.length} κινήσεις`} bodyClassName="border-t border-slate-200">
          {receipts.length === 0 ? <EmptyNote title="Καμία είσπραξη στην περίοδο" /> : (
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
                          <div className="truncate text-xs text-slate-500">{receipt.order_id ? <span className="font-mono">{receipt.order_id}</span> : 'έναντι'}{receipt.notes ? ` · ${receipt.notes}` : ''}</div>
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

      {receiptFor && <ReceiptModal income={receiptFor.income} balance={receiptFor.balance} legalDocuments={legalDocuments} onClose={() => setReceiptFor(null)} />}
      {billingFor && <OrderBillingModal income={billingFor} onClose={() => setBillingFor(null)} />}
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
