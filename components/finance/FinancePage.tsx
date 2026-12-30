import { isOpenRequested, useOpenRequest } from '../../features/navigation/openRequest';
import React, { useState } from 'react';
import { BarChart3, ChevronDown, Handshake, HandCoins, Plus, Receipt, Sun, Wallet } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import type { GlobalSettings, Product } from '../../types';
import type { AdminPage } from '../../surfaces/pageIds';
import DesktopPageHeader from '../DesktopPageHeader';
import AnalyticsView from '../AnalyticsView';
import IliosLoader from '../ui/IliosLoader';
import PageErrorState from '../ui/PageErrorState';
import { useFinanceHub } from '../../hooks/api/useFinanceHub';
import { legalKeys } from '../../features/legal/keys';
import { legalRepository } from '../../features/legal/repository';
import { resolvePeriod, toIsoDate, type FinancePeriodPreset } from '../../features/finance/financeMath';
import { periodLabel, periodOpening } from '../../features/finance/periodLabels';
import type { NextStep } from '../../features/finance/nextSteps';
import type { FinanceBilling } from '../../features/finance/types';
import FinanceWindows, { windowForStep, type FinanceWindow } from './FinanceWindows';
import ExpensesTab, { type ExpensesView } from './ExpensesTab';
import IncomeTab, { type IncomeView } from './IncomeTab';
import OverviewTab from './OverviewTab';
import PartnersTab, { type PartnersFocus } from './PartnersTab';
import PeriodBar from './PeriodBar';
import ResourceQuantitiesPanel from './ResourceQuantitiesPanel';
import { Button, PageTabs } from '../ui/kit';
import { BillingToggle } from './financeUi';

export type FinanceTab = 'overview' | 'income' | 'expenses' | 'partners' | 'analytics';

const TABS: Array<{ value: FinanceTab; label: string; icon: typeof Wallet }> = [
  { value: 'overview', label: 'Με μια ματιά', icon: Sun },
  { value: 'income', label: 'Πελάτες & εισπράξεις', icon: HandCoins },
  { value: 'expenses', label: 'Έξοδα', icon: Receipt },
  { value: 'partners', label: 'Συνεργάτες & πληρωμές', icon: Handshake },
  { value: 'analytics', label: 'Στατιστικά', icon: BarChart3 },
];

interface Props {
  products: Product[];
  settings?: GlobalSettings | null;
  initialTab?: FinanceTab;
  onNavigate: (page: AdminPage) => void;
  onPrintAnalytics: (data: any) => void;
}

/** Έσοδα & έξοδα: what came in, what went out, who owes whom, and the statistics, in one place. */
export default function FinancePage({ products, settings, initialTab = 'overview', onNavigate, onPrintAnalytics }: Props) {
  const [tab, setTab] = useState<FinanceTab>(() => (isOpenRequested('receipt') ? 'income' : initialTab));
  const [preset, setPreset] = useState<FinancePeriodPreset>('month');
  const [anchor, setAnchor] = useState(toIsoDate(new Date()));
  const [incomeView, setIncomeView] = useState<IncomeView>('orders');
  const [expensesView, setExpensesView] = useState<ExpensesView>('list');
  const [billingFilter, setBillingFilter] = useState<FinanceBilling | 'all'>('all');
  const [open, setOpen] = useState<FinanceWindow | null>(null);
  const [partnersFocus, setPartnersFocus] = useState<PartnersFocus | null>(null);
  const period = resolvePeriod(preset, anchor);
  const hub = useFinanceHub({ products, settings, period, billingFilter });
  const legalQuery = useQuery({ queryKey: legalKeys.documents(), queryFn: legalRepository.getDocuments });

  const isAnalytics = tab === 'analytics';
  const ready = Boolean(hub.workspace && hub.derived);
  const derived = hub.derived;

  useOpenRequest('receipt', ready && !hub.isLoading, ({ orderId }) => {
    const income = derived?.orderIncome.find((row) => row.order.id === orderId);
    if (income) setOpen({ kind: 'receipt', income });
  });

  const act = (step: NextStep) => {
    if (!hub.workspace || !derived) return;
    const { action } = step;
    if (action.kind === 'charge-work') {
      setPartnersFocus({ partyId: action.partyId, view: 'settlement' });
      setTab('partners');
    } else if (action.kind === 'commissions') {
      setPartnersFocus({ section: 'sellers' });
      setTab('partners');
    } else if (action.kind === 'review-customers') {
      setIncomeView('customers');
      setTab('income');
    } else {
      setOpen(windowForStep(step, hub.workspace.expenses, derived.partyBalances, derived.openBills));
    }
  };
  const goTo = (next: FinanceTab) => {
    setPartnersFocus(null);
    setTab(next);
  };

  const showsPeriod = tab === 'overview' || (tab === 'expenses' && expensesView === 'list') || (tab === 'income' && incomeView === 'receipts');
  const showsBilling = tab === 'overview' || (tab === 'expenses' && expensesView === 'list') || tab === 'income';

  return (
    <div className="flex flex-col gap-5 pb-20">
      <DesktopPageHeader
        icon={Wallet}
        title="Έσοδα & έξοδα"
        subtitle="Τι μπήκε, τι βγήκε και τι μένει να κάνετε"
        tail={isAnalytics ? undefined : (
          <>
            <Button icon={HandCoins} onClick={() => setOpen({ kind: 'receipt' })} disabled={!ready}>Είσπραξη</Button>
            <Button icon={Wallet} onClick={() => setOpen({ kind: 'payment' })} disabled={!ready}>Πληρωμή</Button>
            <Button variant="primary" icon={Plus} onClick={() => setOpen({ kind: 'expense' })} disabled={!ready}>Νέο έξοδο</Button>
          </>
        )}
        below={<PageTabs<FinanceTab> value={tab} options={TABS} onChange={goTo} label="Ενότητες εσόδων και εξόδων" />}
      />

      {showsPeriod || showsBilling ? (
        <div className="flex flex-wrap items-center gap-3">
          {showsPeriod ? <PeriodBar preset={preset} anchor={anchor} today={hub.today} onPreset={setPreset} onAnchor={setAnchor} /> : null}
          {showsBilling ? <div className="ml-auto"><BillingToggle value={billingFilter} onChange={setBillingFilter} allowAll /></div> : null}
        </div>
      ) : null}

      {isAnalytics ? (
        // Same page header as every other tab; analytics brings only its own toolbar.
        <AnalyticsView products={products} onNavigate={onNavigate} onPrint={onPrintAnalytics} embedded />
      ) : hub.error ? (
        <PageErrorState title="Τα έσοδα και έξοδα δεν φόρτωσαν" message={(hub.error as Error).message} onRetry={hub.refetch} />
      ) : hub.isLoading || !hub.workspace || !hub.derived ? (
        <div className="flex justify-center py-24"><IliosLoader /></div>
      ) : (
        <>
          {tab === 'overview' && (
            <OverviewTab
              workspace={hub.workspace}
              receiptSummary={hub.derived.receiptSummary}
              previousReceiptSummary={hub.derived.previousReceiptSummary}
              expenseSummary={hub.derived.expenseSummary}
              delivered={hub.derived.delivered}
              pipeline={hub.derived.pipeline}
              customerBalances={hub.derived.customerBalances}
              partyBalances={hub.derived.partyBalances}
              cash={hub.derived.cash}
              forecast={hub.derived.forecast}
              billsWithoutParty={hub.derived.billsWithoutParty}
              nextSteps={hub.derived.nextSteps}
              onAct={act}
              onOpen={setOpen}
              insights={hub.derived.insights}
              billingFilter={billingFilter}
              periodOpening={periodOpening(preset, anchor, hub.today)}
              today={hub.today}
              onNavigate={goTo}
            />
          )}
          {tab === 'income' && (
            <IncomeTab
              view={incomeView}
              onViewChange={setIncomeView}
              workspace={hub.workspace}
              orderIncome={hub.derived.orderIncome}
              customerBalances={hub.derived.customerBalances}
              onReceive={(from) => setOpen({ kind: 'receipt', ...from })}
              period={period}
              billingFilter={billingFilter}
            />
          )}
          {tab === 'overview' && (hub.resourcesError ? <PageErrorState title="Οι ποσότητες υλικών δεν φόρτωσαν" message="Ελέγξτε τη σύνδεση και δοκιμάστε ξανά." onRetry={hub.refetchResources} /> : hub.resourcesLoading ? <p className="p-4 text-sm text-slate-500">Φόρτωση ποσοτήτων υλικών…</p> : (
            <details className="group">
              <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-xl px-1 text-sm font-semibold text-slate-700 hover:text-slate-900">
                Πέτρες, υλικά και εξαρτήματα αναλυτικά
                <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
              </summary>
              <div className="mt-3"><ResourceQuantitiesPanel realized={hub.resourceQuantities.realized} backlog={hub.resourceQuantities.backlog} periodLabel={periodLabel(preset, anchor)} note="Μετράνε όλα τα κομμάτια, με τιμολόγιο ή μετρητά." /></div>
            </details>
          ))}
          {tab === 'expenses' && (
            <ExpensesTab
              view={expensesView}
              onViewChange={setExpensesView}
              materials={hub.materials}
              products={products}
              workspace={hub.workspace}
              summary={hub.derived.expenseSummary}
              parties={hub.parties}
              openBills={hub.derived.openBills}
              onOpen={setOpen}
              period={period}
              billingFilter={billingFilter}
              today={hub.today}
            />
          )}
          {tab === 'partners' && (
            <PartnersTab
              billsWithoutParty={hub.derived.billsWithoutParty}
              workspace={hub.workspace}
              parties={hub.parties}
              partyBalances={hub.derived.partyBalances}
              commissions={hub.derived.commissions}
              products={products}
              materials={hub.materials}
              batches={hub.batches}
              focus={partnersFocus}
              onOpen={setOpen}
            />
          )}
        </>
      )}

      {hub.workspace && derived ? (
        <FinanceWindows
          window={open}
          onClose={() => setOpen(null)}
          workspace={hub.workspace}
          parties={hub.parties}
          settings={settings}
          partyBalances={derived.partyBalances}
          billsWithoutParty={derived.billsWithoutParty}
          customerBalances={derived.customerBalances}
          customers={hub.customers}
          legalDocuments={legalQuery.data || []}
        />
      ) : null}
    </div>
  );
}
