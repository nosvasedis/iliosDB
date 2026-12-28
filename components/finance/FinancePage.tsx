import { isOpenRequested } from '../../features/navigation/openRequest';
import React, { useState } from 'react';
import { BarChart3, ChevronDown, ChevronLeft, ChevronRight, Handshake, HandCoins, Plus, Receipt, Sun, Wallet } from 'lucide-react';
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
import { addMonths, resolvePeriod, toIsoDate, type FinancePeriodPreset } from '../../features/finance/financeMath';
import type { FinanceBilling, FinanceExpense } from '../../features/finance/types';
import type { InsightTarget } from '../../features/finance/insights';
import ExpenseEditor from './ExpenseEditor';
import ExpensesTab from './ExpensesTab';
import IncomeTab, { type IncomeView } from './IncomeTab';
import OverviewTab from './OverviewTab';
import PartnersTab from './PartnersTab';
import ResourceQuantitiesPanel from './ResourceQuantitiesPanel';
import { Button, IconButton, PageTabs, SegmentedControl } from '../ui/kit';
import { BillingToggle } from './financeUi';

export type FinanceTab = 'overview' | 'income' | 'expenses' | 'partners' | 'analytics';

const TABS: Array<{ value: FinanceTab; label: string; icon: typeof Wallet }> = [
  { value: 'overview', label: 'Με μια ματιά', icon: Sun },
  { value: 'income', label: 'Πελάτες & εισπράξεις', icon: HandCoins },
  { value: 'expenses', label: 'Έξοδα', icon: Receipt },
  { value: 'partners', label: 'Συνεργάτες & πληρωμές', icon: Handshake },
  { value: 'analytics', label: 'Στατιστικά', icon: BarChart3 },
];

const PRESETS: Array<{ value: FinancePeriodPreset; label: string; months: number }> = [
  { value: 'month', label: 'Μήνας', months: 1 },
  { value: 'quarter', label: 'Τρίμηνο', months: 3 },
  { value: 'year', label: 'Έτος', months: 12 },
  { value: 'last12', label: '12 μήνες', months: 1 },
];

const MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];

function periodLabel(preset: FinancePeriodPreset, anchor: string): string {
  const year = anchor.slice(0, 4);
  const month = Number(anchor.slice(5, 7)) - 1;
  if (preset === 'month') return `${MONTHS[month]} ${year}`;
  if (preset === 'quarter') return `${Math.floor(month / 3) + 1}ο τρίμηνο ${year}`;
  if (preset === 'year') return year;
  return `Έως ${MONTHS[month]} ${year}`;
}

/** How a sentence about the period begins: «Τον Δεκέμβριο», «Το 2026». */
function periodOpening(preset: FinancePeriodPreset, anchor: string, today: string): string {
  const year = anchor.slice(0, 4);
  const month = Number(anchor.slice(5, 7)) - 1;
  const name = `${MONTHS[month].slice(0, -1)}${year === today.slice(0, 4) ? '' : ` ${year}`}`;
  if (preset === 'month') return `Τον ${name}`;
  if (preset === 'quarter') return `Το ${Math.floor(month / 3) + 1}ο τρίμηνο${year === today.slice(0, 4) ? '' : ` του ${year}`}`;
  if (preset === 'year') return year === today.slice(0, 4) ? 'Φέτος' : `Το ${year}`;
  return anchor.slice(0, 7) === today.slice(0, 7) ? 'Τους τελευταίους 12 μήνες' : `Τους 12 μήνες έως τον ${name}`;
}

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
  const [billingFilter, setBillingFilter] = useState<FinanceBilling | 'all'>('all');
  const [quickExpense, setQuickExpense] = useState<Partial<FinanceExpense> | null>(null);
  const period = resolvePeriod(preset, anchor);
  const hub = useFinanceHub({ products, settings, period, billingFilter });
  const legalQuery = useQuery({ queryKey: legalKeys.documents(), queryFn: legalRepository.getDocuments });

  const isAnalytics = tab === 'analytics';
  const step = PRESETS.find(({ value }) => value === preset)!.months;
  const shift = (direction: -1 | 1) => setAnchor(addMonths(anchor, direction * step, 1));

  return (
    <div className="flex flex-col gap-5 pb-20">
      <DesktopPageHeader
        icon={Wallet}
        title="Έσοδα & έξοδα"
        subtitle="Εισπράξεις, πληρωμές και υπόλοιπα βάσει καταχωρίσεων"
        tail={(
          <>
            <span className={isAnalytics ? 'invisible' : ''} aria-hidden={isAnalytics || undefined}><BillingToggle value={billingFilter} onChange={setBillingFilter} allowAll /></span>
            <Button variant="primary" icon={Plus} onClick={() => setQuickExpense({})} disabled={!hub.workspace}>Νέο έξοδο</Button>
          </>
        )}
        below={<PageTabs<FinanceTab> value={tab} options={TABS} onChange={setTab} label="Ενότητες εσόδων και εξόδων" />}
      />

      {(tab === 'overview' || tab === 'expenses' || (tab === 'income' && incomeView === 'receipts')) && (
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl<FinancePeriodPreset> value={preset} options={PRESETS} onChange={setPreset} label="Διάστημα" />
          <div className="flex items-center rounded-xl border border-slate-200 bg-white">
            <IconButton icon={ChevronLeft} label="Προηγούμενη περίοδος" onClick={() => shift(-1)} />
            <span className="min-w-36 whitespace-nowrap px-1 text-center text-sm font-semibold text-slate-900" aria-live="polite">{periodLabel(preset, anchor)}</span>
            <IconButton icon={ChevronRight} label="Επόμενη περίοδος" onClick={() => shift(1)} />
          </div>
          {anchor.slice(0, 7) !== hub.today.slice(0, 7) && (
            <Button variant="quiet" onClick={() => setAnchor(hub.today)}>Πίσω στο σήμερα</Button>
          )}
        </div>
      )}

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
              insights={hub.derived.insights}
              billingFilter={billingFilter}
              periodOpening={periodOpening(preset, anchor, hub.today)}
              today={hub.today}
              onNavigate={(target: InsightTarget) => setTab(target === 'overview' ? 'overview' : target)}
            />
          )}
          {tab === 'income' && (
            <IncomeTab
              view={incomeView}
              onViewChange={setIncomeView}
              workspace={hub.workspace}
              orderIncome={hub.derived.orderIncome}
              customerBalances={hub.derived.customerBalances}
              legalDocuments={legalQuery.data || []}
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
              materials={hub.materials}
              products={products}
              workspace={hub.workspace}
              summary={hub.derived.expenseSummary}
              parties={hub.parties}
              settings={settings}
              period={period}
              billingFilter={billingFilter}
            />
          )}
          {tab === 'partners' && (
            <PartnersTab
              workspace={hub.workspace}
              parties={hub.parties}
              partyBalances={hub.derived.partyBalances}
              commissions={hub.derived.commissions}
              products={products}
              materials={hub.materials}
              batches={hub.batches}
              settings={settings}
            />
          )}
        </>
      )}

      {quickExpense && hub.workspace && (
        <ExpenseEditor workspace={hub.workspace} parties={hub.parties} settings={settings} initial={quickExpense} onClose={() => setQuickExpense(null)} />
      )}
    </div>
  );
}
