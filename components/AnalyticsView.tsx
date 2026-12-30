import { parseSkuTraits } from '../utils/skuTraits';
import { financeEventMatchesSkuQuery } from '../utils/skuSearchMatch';
import React, { useCallback, useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Coins,
  Eye,
  EyeOff,
  Printer,
  Receipt,
  RefreshCw,
  Sun,
  Users,
} from 'lucide-react';
import { Product } from '../types';
import { formatCount, formatNumber } from '../utils/numberFormat';
import { FinancePeriodMode } from '../utils/financeAnalytics';
import { useFinanceAnalytics } from '../hooks/api/useFinanceAnalytics';
import { requestRegistrySku } from '../utils/registryHandoff';
import type { AdminPage } from '../surfaces/pageIds';
import {
  buildMissingCostRows,
  buildProfitLoss,
  percentDelta,
  resolvePeriodComparison,
  summarizeEventsInWindow,
} from '../features/dashboard/dashboardCommandViewModels';
import {
  buildInsights,
  buildProfitabilityRows,
  buildTrendWithLastYear,
  eventsInWindow,
  forecastPeriod,
  summarizePareto,
  type Insight,
  type ProfitDimension,
} from '../features/analytics/analyticsViewModels';
import { comparisonSentence, PERIOD_OPENING, periodInSentence } from '../features/dashboard/periodStory';
import FinancePeriodSelector from './FinancePeriodSelector';
import DesktopPageHeader from './DesktopPageHeader';
import IliosLoader from './ui/IliosLoader';
import PageErrorState from './ui/PageErrorState';
import { Button, IconButton, PageTabs, SegmentedControl, StoryCard } from './ui/kit';
import { DashboardPrivacyContext, Money, StoryFigures } from './dashboard/DashboardKit';
import MissingCostsModal from './dashboard/MissingCostsModal';
import ResourceQuantitiesPanel from './finance/ResourceQuantitiesPanel';
import {
  CostStructurePanel,
  CustomersPanel,
  InsightsPanel,
  LegalReconciliationPanel,
  ProfitBridgePanel,
  ProfitabilityWorkspace,
  RankedMixPanel,
  RevenueQualityPanel,
  SellersPanel,
  TrendChartPanel,
} from './analytics/AnalyticsPanels';

interface Props {
  products: Product[];
  onBack?: () => void;
  onPrint?: (stats: any) => void;
  onNavigate?: (page: AdminPage) => void;
  /** Inside the finance hub: no page header of its own, so the hub header never moves. */
  embedded?: boolean;
}

type AnalyticsTab = 'overview' | 'profitability' | 'customers' | 'costs';

const TABS: Array<{ id: AnalyticsTab; label: string; icon: typeof Sun }> = [
  { id: 'overview', label: 'Με μια ματιά', icon: Sun },
  { id: 'profitability', label: 'Τι αξίζει περισσότερο', icon: Receipt },
  { id: 'customers', label: 'Πελάτες & πλασιέ', icon: Users },
  { id: 'costs', label: 'Κόστος & τιμολόγια', icon: Coins },
];

const STORAGE = {
  tab: 'ilios.analytics.tab',
  period: 'ilios.analytics.period',
  hidden: 'ilios.analytics.hideAmounts',
  dimension: 'ilios.analytics.dimension',
};

const PERIODS: FinancePeriodMode[] = ['current_month', 'current_quarter', 'current_year', 'all_time'];
const DIMENSIONS: ProfitDimension[] = ['category', 'subcategory', 'theme', 'collection', 'finish', 'stone', 'product', 'customer'];

function readStored<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key);
    return allowed.includes(value as T) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the preference simply won't persist.
  }
}

export default function AnalyticsView({ products, onBack, onPrint, onNavigate, embedded = false }: Props) {
  const [periodMode, setPeriodMode] = useState<FinancePeriodMode>(() => readStored(STORAGE.period, PERIODS, 'current_year'));
  const [activeTab, setActiveTab] = useState<AnalyticsTab>(() => readStored(STORAGE.tab, TABS.map((tab) => tab.id), 'overview'));
  const [dimension, setDimension] = useState<ProfitDimension>(() => readStored(STORAGE.dimension, DIMENSIONS, 'category'));
  const [hideAmounts, setHideAmounts] = useState(() => readStored(STORAGE.hidden, ['true', 'false'] as const, 'false') === 'true');
  const [missingCostsOpen, setMissingCostsOpen] = useState(false);

  useEffect(() => writeStored(STORAGE.period, periodMode), [periodMode]);
  useEffect(() => writeStored(STORAGE.tab, activeTab), [activeTab]);
  useEffect(() => writeStored(STORAGE.dimension, dimension), [dimension]);
  useEffect(() => writeStored(STORAGE.hidden, String(hideAmounts)), [hideAmounts]);

  const period = useMemo(() => ({ mode: periodMode }), [periodMode]);
  const { analytics: stats, allRealizedEvents, isLoading, isError, error, refetch } = useFinanceAnalytics({ products, period });

  // ── Comparison with the same elapsed span of the previous period ─────────
  const comparison = useMemo(() => (stats ? resolvePeriodComparison(stats.period) : null), [stats]);
  const previousEvents = useMemo(
    () => (comparison ? eventsInWindow(allRealizedEvents, comparison.previous) : null),
    [comparison, allRealizedEvents],
  );
  const previous = useMemo(
    () => (comparison ? summarizeEventsInWindow(allRealizedEvents, comparison.previous) : null),
    [comparison, allRealizedEvents],
  );
  const comparisonLabel = comparison?.label ?? null;

  const trend = useMemo(() => buildTrendWithLastYear(allRealizedEvents), [allRealizedEvents]);
  const forecast = useMemo(
    () => (stats ? forecastPeriod(stats.period, stats.totals.realizedNet, stats.totals.estimatedProfit) : null),
    [stats],
  );

  const currentEvents = stats?.events.realized;
  const rowsFor = useCallback(
    (dim: ProfitDimension) => (currentEvents ? buildProfitabilityRows(currentEvents, previousEvents, dim) : []),
    [currentEvents, previousEvents],
  );
  const categoryRows = useMemo(() => rowsFor('category'), [rowsFor]);
  const collectionRows = useMemo(() => rowsFor('collection'), [rowsFor]);
  const productRows = useMemo(() => rowsFor('product'), [rowsFor]);
  const customerRows = useMemo(() => rowsFor('customer'), [rowsFor]);
  // «XLR» in the search is not a name in the list: it narrows the sales themselves, whatever they are split by.
  const [search, setSearch] = useState('');
  const deferredSearch = useDeferredValue(search);
  const searchReads = parseSkuTraits(deferredSearch) !== null;
  const dimensionRows = useMemo(() => {
    if (!currentEvents) return [];
    if (!searchReads) return buildProfitabilityRows(currentEvents, previousEvents, dimension);
    const bought = (events: typeof currentEvents) => events.filter((event) => financeEventMatchesSkuQuery(event, deferredSearch, event.product));
    return buildProfitabilityRows(bought(currentEvents), previousEvents && bought(previousEvents), dimension);
  }, [currentEvents, previousEvents, dimension, deferredSearch, searchReads]);
  const changeDimension = useCallback((next: ProfitDimension) => {
    setDimension(next);
    setSearch((current) => (parseSkuTraits(current) ? current : ''));
  }, []);
  const pareto = useMemo(() => summarizePareto(dimensionRows), [dimensionRows]);

  const missingCostRows = useMemo(
    () => (stats ? buildMissingCostRows(stats.events.realized, stats.events.backlog) : []),
    [stats],
  );
  const profitLoss = useMemo(() => (stats ? buildProfitLoss(stats) : []), [stats]);

  const monthlyRunRate = useMemo(() => {
    const first = trend.findIndex((point) => point.revenue > 0);
    if (first < 0) return 0;
    const active = trend.slice(first);
    return active.reduce((sum, point) => sum + point.revenue, 0) / active.length;
  }, [trend]);

  const insights = useMemo(
    () =>
      stats
        ? buildInsights({
            finance: stats,
            previous,
            comparisonLabel,
            forecast,
            categoryRows,
            customerRows,
            productRows,
            missingCostCount: missingCostRows.length,
            monthlyRunRate,
          })
        : [],
    [stats, previous, comparisonLabel, forecast, categoryRows, customerRows, productRows, missingCostRows.length, monthlyRunRate],
  );

  const deltas = useMemo(() => {
    if (!stats || !previous) return { revenue: null, profit: null, orders: null, margin: null };
    return {
      revenue: percentDelta(stats.totals.realizedNet, previous.revenue),
      profit: percentDelta(stats.totals.estimatedProfit, previous.profit),
      orders: percentDelta(stats.totals.realizedOrderCount, previous.orders),
      margin: previous.revenue > 0 ? stats.totals.margin - previous.margin : null,
    };
  }, [stats, previous]);

  const openProfitability = useCallback((dim: ProfitDimension) => {
    setDimension(dim);
    setActiveTab('profitability');
  }, []);

  const openSku = useCallback(
    (sku: string) => {
      if (!onNavigate) return;
      requestRegistrySku(sku);
      setMissingCostsOpen(false);
      onNavigate('registry');
    },
    [onNavigate],
  );

  const handleInsightAction = useCallback(
    (action: NonNullable<Insight['action']>) => {
      if (action === 'missing-costs') setMissingCostsOpen(true);
      else if (action === 'legal') setActiveTab('costs');
      else if (action === 'profitability-category') openProfitability('category');
      else if (action === 'profitability-customer') openProfitability('customer');
      else openProfitability('product');
    },
    [openProfitability],
  );

  const handlePrint = () => {
    if (!stats) return;
    onPrint?.({ ...stats, title: `Οικονομική Ανάλυση - ${stats.period.label}` });
  };

  if (isError && !stats) {
    return (
      <PageErrorState
        title="Τα στατιστικά δεν φόρτωσαν"
        message={`Ελέγξτε τη σύνδεση και δοκιμάστε ξανά.${(error as Error)?.message ? ` (${(error as Error).message})` : ''}`}
        onRetry={refetch}
      />
    );
  }

  if (isLoading || !stats) {
    return <IliosLoader withHeader variant="section" detail="Οικονομικά" className="min-h-[420px]" />;
  }

  const { totals } = stats;
  // Without sales in the earlier period every line would only say «Νέο».
  const hasComparison = Boolean(previousEvents?.length);
  const opening = PERIOD_OPENING[periodMode];
  const inSentence = periodInSentence(periodMode);

  const amountsLabel = hideAmounts ? 'Δείτε τα ποσά' : 'Κρύψτε τα ποσά';
  const amountsTitle = hideAmounts ? 'Τα ποσά είναι κρυμμένα' : 'Τα ποσά φαίνονται';

  const analyticsControls = (
    <>
      <FinancePeriodSelector value={periodMode} onChange={setPeriodMode} />
      {embedded ? (
        // The finance hub shows its own main action and one more row of tabs: keep this line short.
        <IconButton icon={hideAmounts ? EyeOff : Eye} label={amountsLabel} bordered aria-pressed={hideAmounts} onClick={() => setHideAmounts((value) => !value)} />
      ) : (
        <Button icon={hideAmounts ? EyeOff : Eye} title={amountsTitle} aria-pressed={hideAmounts} onClick={() => setHideAmounts((value) => !value)}>{amountsLabel}</Button>
      )}
      <IconButton icon={RefreshCw} label="Φέρτε τα πιο πρόσφατα" bordered onClick={() => refetch()} />
      <Button variant={embedded ? 'secondary' : 'primary'} icon={Printer} onClick={handlePrint}>Εκτύπωση</Button>
    </>
  );

  const costIssues = missingCostRows.length + (stats.legal.issuedCount > 0 && Math.abs(stats.legal.netGap) >= 1 ? 1 : 0);
  const tabs = TABS.map((tab) => ({
    value: tab.id,
    label: tab.label,
    icon: embedded ? undefined : tab.icon,
    count: tab.id === 'costs' && costIssues > 0 ? costIssues : undefined,
  }));

  return (
    <DashboardPrivacyContext.Provider value={hideAmounts}>
      <div className={`flex flex-col space-y-5 pb-20 print:hidden ${embedded ? '' : 'mx-auto max-w-[1600px]'}`}>
        {embedded ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<AnalyticsTab> value={activeTab} options={tabs} onChange={setActiveTab} label="Ενότητες ανάλυσης" />
            <div className="flex flex-wrap items-center gap-2">{analyticsControls}</div>
          </div>
        ) : (
          <DesktopPageHeader
            icon={BarChart3}
            title="Στατιστικά"
            subtitle="Τι πουλάμε, σε ποιους, και τι μας αφήνει το καθένα"
            leading={onBack ? (
              <IconButton icon={ArrowLeft} label="Πίσω στην αρχική" onClick={onBack} className="-ml-1" />
            ) : undefined}
            tail={analyticsControls}
            tailClassName="flex min-w-0 flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end"
            below={<PageTabs<AnalyticsTab> value={activeTab} options={tabs} onChange={setActiveTab} label="Ενότητες ανάλυσης" />}
          />
        )}

        {activeTab === 'overview' && (
          <StoryCard
            title={totals.realizedNet === 0 ? `${opening} δεν έχει φύγει ακόμη καμία παραγγελία.` : (
              <>{opening} πουλήσαμε <Money live value={totals.realizedNet} decimals={false} />{totals.estimatedProfit >= 0 ? <> και μας έμειναν περίπου <Money live value={totals.estimatedProfit} decimals={false} />.</> : '.'}</>
            )}
            detail={totals.realizedNet === 0 ? undefined : (
              <>
                {comparisonSentence(deltas.revenue, comparisonLabel ?? undefined)}
                {forecast ? <> Αν συνεχίσουμε έτσι, θα κλείσουμε κοντά στα <Money value={forecast.projectedRevenue} decimals={false} />.</> : null}
                {' '}Μετράμε όσα έφυγαν, χωρίς ΦΠΑ.
              </>
            )}
          >
            <StoryFigures
              label="Με λίγα λόγια"
              items={[
                { id: 'left', label: 'Από κάθε 100 € μένουν', value: `${formatNumber(Math.round(totals.margin))} €`, sub: deltas.margin !== null && Math.abs(deltas.margin) >= 1 ? `${formatNumber(Math.round(Math.abs(deltas.margin)))} € ${deltas.margin > 0 ? 'περισσότερα' : 'λιγότερα'} από τότε` : 'μετά το ασήμι, τα εργατικά και τα υλικά' },
                { id: 'orders', label: 'Παραγγελίες που έφυγαν', value: formatNumber(totals.realizedOrderCount), sub: <>{formatNumber(totals.shippedPieces)} κομμάτια · περίπου <Money value={totals.averageOrderValue} decimals={false} /> η καθεμία</> },
                { id: 'open', label: 'Περιμένουν να φύγουν', value: <Money live value={totals.backlogNet} decimals={false} />, sub: `${formatCount(totals.activeOrderCount, 'παραγγελία', 'παραγγελίες')} · ${formatCount(totals.backlogPieces, 'κομμάτι', 'κομμάτια')}`, onClick: onNavigate ? () => onNavigate('orders') : undefined },
              ]}
            />
          </StoryCard>
        )}

        {activeTab === 'overview' && <InsightsPanel insights={insights.filter((insight) => insight.id !== 'forecast')} onAction={handleInsightAction} />}

        {/* ── Workspace ──────────────────────────────────────────────────── */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 gap-5 animate-in fade-in slide-in-from-bottom-2 duration-200 lg:grid-cols-12">
            <TrendChartPanel points={trend} periodStart={stats.period.start} periodEnd={stats.period.end} className="lg:col-span-7 xl:col-span-8" />
            <ProfitBridgePanel lines={profitLoss} className="lg:col-span-5 xl:col-span-4" />
            <RankedMixPanel
              title="Είδη"
              subtitle="Πόσα πουλήσαμε και τι μένει στα 100 €"
              rows={categoryRows}
              onOpenAll={() => openProfitability('category')}
              className="lg:col-span-4"
            />
            <RankedMixPanel
              title="Συλλογές"
              subtitle="Πόσα πουλήσαμε και τι μένει στα 100 €"
              rows={collectionRows}
              onOpenAll={() => openProfitability('collection')}
              className="lg:col-span-4"
            />
            <RankedMixPanel
              title="Κωδικοί που ξεχωρίζουν"
              subtitle="Πόσα πουλήσαμε και τι μένει στα 100 €"
              rows={productRows}
              onOpenAll={() => openProfitability('product')}
              className="lg:col-span-4"
            />
          </div>
        )}

        {activeTab === 'profitability' && (
          <div className="animate-in fade-in slide-in-from-bottom-2 duration-200">
            <ProfitabilityWorkspace
              key={dimension}
              rows={dimensionRows}
              dimension={dimension}
              onDimensionChange={changeDimension}
              query={search}
              onQueryChange={setSearch}
              hasComparison={hasComparison}
              avgMargin={totals.margin}
              pareto={pareto}
              periodLabel={inSentence}
              onOpenSku={onNavigate ? openSku : undefined}
            />
          </div>
        )}

        {activeTab === 'customers' && (
          <div className="grid grid-cols-1 gap-5 animate-in fade-in slide-in-from-bottom-2 duration-200 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CustomersPanel rows={customerRows} hasComparison={hasComparison} onOpenAll={() => openProfitability('customer')} />
            </div>
            <div className="lg:col-span-5">
              <SellersPanel sellers={stats.topSellers} />
            </div>
          </div>
        )}

        {activeTab === 'costs' && (
          <div className="grid grid-cols-1 gap-5 animate-in fade-in slide-in-from-bottom-2 duration-200 lg:grid-cols-2">
            <CostStructurePanel finance={stats} missingCostCount={missingCostRows.length} onOpenMissingCosts={() => setMissingCostsOpen(true)} />
            <ProfitBridgePanel lines={profitLoss} />
            <LegalReconciliationPanel finance={stats} onOpenLegal={onNavigate ? () => onNavigate('legal') : undefined} />
            <RevenueQualityPanel finance={stats} />
            <div className="lg:col-span-2"><ResourceQuantitiesPanel realized={stats.resourceQuantities} backlog={stats.backlogResourceQuantities} periodLabel={inSentence} /></div>
          </div>
        )}

        {missingCostsOpen && (
          <MissingCostsModal
            rows={missingCostRows}
            periodLabel={stats.period.label}
            onOpenRegistry={openSku}
            onOpenOrders={() => {
              setMissingCostsOpen(false);
              onNavigate?.('orders');
            }}
            onClose={() => setMissingCostsOpen(false)}
          />
        )}
      </div>
    </DashboardPrivacyContext.Provider>
  );
}
