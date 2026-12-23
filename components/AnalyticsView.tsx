import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BarChart3,
  Coins,
  Eye,
  EyeOff,
  LayoutDashboard,
  Printer,
  Receipt,
  RefreshCw,
  Users,
} from 'lucide-react';
import { Product } from '../types';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';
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
import { DASHBOARD_TERM_HINTS } from '../features/dashboard/dashboardTermHints';
import FinancePeriodSelector from './FinancePeriodSelector';
import DesktopPageHeader from './DesktopPageHeader';
import IliosLoader from './ui/IliosLoader';
import PageErrorState from './ui/PageErrorState';
import { Button, IconButton, PageTabs, SegmentedControl } from './ui/kit';
import { DashboardPrivacyContext, KpiStrip, KpiTile, Money } from './dashboard/DashboardKit';
import MissingCostsModal from './dashboard/MissingCostsModal';
import ResourceQuantitiesPanel from './finance/ResourceQuantitiesPanel';
import {
  CostStructurePanel,
  CustomersPanel,
  ForecastRow,
  InsightsPanel,
  LegalReconciliationPanel,
  PointsDelta,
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

const TABS: Array<{ id: AnalyticsTab; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'overview', label: 'Επισκόπηση', icon: LayoutDashboard },
  { id: 'profitability', label: 'Κερδοφορία', icon: Receipt },
  { id: 'customers', label: 'Πελάτες & Πλασιέ', icon: Users },
  { id: 'costs', label: 'Κόστος & Παραστατικά', icon: Coins },
];

const STORAGE = {
  tab: 'ilios.analytics.tab',
  period: 'ilios.analytics.period',
  hidden: 'ilios.analytics.hideAmounts',
  dimension: 'ilios.analytics.dimension',
};

const PERIODS: FinancePeriodMode[] = ['current_month', 'current_quarter', 'current_year', 'all_time'];
const DIMENSIONS: ProfitDimension[] = ['category', 'subcategory', 'theme', 'collection', 'product', 'customer'];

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
  const subcategoryRows = useMemo(() => rowsFor('subcategory'), [rowsFor]);
  const themeRows = useMemo(() => rowsFor('theme'), [rowsFor]);
  const collectionRows = useMemo(() => rowsFor('collection'), [rowsFor]);
  const productRows = useMemo(() => rowsFor('product'), [rowsFor]);
  const customerRows = useMemo(() => rowsFor('customer'), [rowsFor]);
  const dimensionRows = { category: categoryRows, subcategory: subcategoryRows, theme: themeRows, collection: collectionRows, product: productRows, customer: customerRows }[dimension];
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
        title="Δεν φορτώθηκαν τα οικονομικά στοιχεία"
        message={`Δοκιμάστε ξανά. Αν συνεχιστεί, ελέγξτε τη σύνδεση και τα δεδομένα παραστατικών. (${(error as Error)?.message || 'Άγνωστο σφάλμα'})`}
        onRetry={refetch}
      />
    );
  }

  if (isLoading || !stats) {
    return <IliosLoader withHeader variant="section" detail="Οικονομικά" className="min-h-[420px]" />;
  }

  const { totals } = stats;

  const amountsLabel = hideAmounts ? 'Ποσά κρυφά' : 'Ποσά ορατά';
  const amountsTitle = hideAmounts ? 'Εμφάνιση ποσών' : 'Απόκρυψη ποσών';

  const analyticsControls = (
    <>
      <FinancePeriodSelector value={periodMode} onChange={setPeriodMode} />
      {embedded ? (
        // The finance hub shows its own main action and one more row of tabs: keep this line short.
        <IconButton icon={hideAmounts ? EyeOff : Eye} label={`${amountsLabel} · ${amountsTitle}`} bordered aria-pressed={hideAmounts} onClick={() => setHideAmounts((value) => !value)} />
      ) : (
        <Button icon={hideAmounts ? EyeOff : Eye} title={amountsTitle} aria-pressed={hideAmounts} onClick={() => setHideAmounts((value) => !value)}>{amountsLabel}</Button>
      )}
      <IconButton icon={RefreshCw} label="Ανανέωση δεδομένων" bordered onClick={() => refetch()} />
      <Button variant={embedded ? 'secondary' : 'primary'} icon={Printer} onClick={handlePrint}>Αναφορά PDF</Button>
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
            title="Οικονομική Ανάλυση"
            subtitle={`${stats.period.label}${comparisonLabel ? ` · σύγκριση ${comparisonLabel}` : ''}`}
            leading={onBack ? (
              <IconButton icon={ArrowLeft} label="Πίσω στον πίνακα ελέγχου" onClick={onBack} className="-ml-1" />
            ) : undefined}
            tail={analyticsControls}
            tailClassName="flex min-w-0 flex-wrap items-center gap-2 lg:shrink-0 lg:justify-end"
            below={<PageTabs<AnalyticsTab> value={activeTab} options={tabs} onChange={setActiveTab} label="Ενότητες ανάλυσης" />}
          />
        )}

        {/* ── Executive summary (always visible) ─────────────────────────── */}
        <KpiStrip label="Βασικά μεγέθη περιόδου" fiveUp footer={forecast ? <ForecastRow forecast={forecast} /> : undefined}>
          <KpiTile
            label="Καθαρά έσοδα"
            hint={DASHBOARD_TERM_HINTS.realizedRevenue}
            value={<Money value={totals.realizedNet} />}
            delta={comparisonLabel ? deltas.revenue : undefined}
            deltaLabel={comparisonLabel ?? undefined}
            sub={<span>{formatNumber(totals.shippedPieces)} τεμ.</span>}
            sparkline={trend.map((point) => point.revenue)}
          />
          <KpiTile
            label="Μικτό κέρδος"
            hint={DASHBOARD_TERM_HINTS.estimatedProfit}
            value={<Money value={totals.estimatedProfit} />}
            valueClassName={totals.estimatedProfit < 0 ? 'text-red-700' : undefined}
            delta={comparisonLabel ? deltas.profit : undefined}
            deltaLabel={comparisonLabel ?? undefined}
            sub={<span>κόστος <Money value={totals.estimatedCost} decimals={false} /></span>}
            sparkline={trend.map((point) => point.profit)}
          />
          <KpiTile
            label="Περιθώριο"
            value={`${formatDecimal(totals.margin, 1)}%`}
            sub={comparisonLabel && deltas.margin !== null ? <PointsDelta points={deltas.margin} /> : <span>κέρδος / καθαρά έσοδα</span>}
            sparkline={trend.map((point) => point.margin)}
          />
          <KpiTile
            label="Παραγγελίες"
            hint={DASHBOARD_TERM_HINTS.orderEconomics}
            value={formatNumber(totals.realizedOrderCount)}
            delta={comparisonLabel ? deltas.orders : undefined}
            deltaLabel={comparisonLabel ?? undefined}
            sub={<span>μ.ο. <Money value={totals.averageOrderValue} decimals={false} /> · {formatDecimal(totals.averageBasketSize, 1)} τεμ.</span>}
            sparkline={trend.map((point) => point.orders)}
          />
          <KpiTile
            label="Ανοιχτές παραγγελίες"
            hint={DASHBOARD_TERM_HINTS.backlogValue}
            value={<Money value={totals.backlogNet} />}
            sub={<span>{formatCount(totals.activeOrderCount, 'παραγγελία', 'παραγγελίες')} · {formatNumber(totals.backlogPieces)} τεμ.</span>}
            onClick={onNavigate ? () => onNavigate('orders') : undefined}
          />
        </KpiStrip>
        <p className="-mt-3 px-1 text-xs text-slate-500">
          {embedded && comparisonLabel && (deltas.revenue !== null || deltas.profit !== null || deltas.orders !== null || deltas.margin !== null) ? `Μεταβολές: ${comparisonLabel} · ` : ''}Έσοδα από αποστολές, μετά την έκπτωση, χωρίς ΦΠΑ · Καμπύλες: τελευταίοι 12 μήνες
        </p>

        {activeTab === 'overview' && <InsightsPanel insights={insights} onAction={handleInsightAction} />}

        {/* ── Workspace ──────────────────────────────────────────────────── */}
        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 gap-5 animate-in fade-in slide-in-from-bottom-2 duration-200 lg:grid-cols-12">
            <TrendChartPanel points={trend} periodStart={stats.period.start} periodEnd={stats.period.end} className="lg:col-span-7 xl:col-span-8" />
            <ProfitBridgePanel lines={profitLoss} className="lg:col-span-5 xl:col-span-4" />
            <RankedMixPanel
              title="Κατηγορίες"
              subtitle="Έσοδα, περιθώριο και μεταβολή"
              rows={categoryRows}
              onOpenAll={() => openProfitability('category')}
              className="lg:col-span-4"
            />
            <RankedMixPanel
              title="Συλλογές"
              subtitle="Έσοδα, περιθώριο και μεταβολή"
              rows={collectionRows}
              onOpenAll={() => openProfitability('collection')}
              className="lg:col-span-4"
            />
            <RankedMixPanel
              title="Κορυφαίοι κωδικοί"
              subtitle="Με κατάταξη ABC"
              rows={productRows}
              showAbc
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
              onDimensionChange={setDimension}
              hasComparison={Boolean(previousEvents)}
              avgMargin={totals.margin}
              pareto={pareto}
              periodLabel={stats.period.label}
              onOpenSku={onNavigate ? openSku : undefined}
            />
          </div>
        )}

        {activeTab === 'customers' && (
          <div className="grid grid-cols-1 gap-5 animate-in fade-in slide-in-from-bottom-2 duration-200 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <CustomersPanel rows={customerRows} hasComparison={Boolean(previousEvents)} onOpenAll={() => openProfitability('customer')} />
            </div>
            <div className="lg:col-span-5">
              <SellersPanel sellers={stats.topSellers} />
            </div>
          </div>
        )}

        {activeTab === 'costs' && (
          <div className="grid grid-cols-1 gap-5 animate-in fade-in slide-in-from-bottom-2 duration-200 lg:grid-cols-2">
            <div className="lg:col-span-2"><ResourceQuantitiesPanel realized={stats.resourceQuantities} backlog={stats.backlogResourceQuantities} periodLabel={stats.period.label} /></div>
            <CostStructurePanel finance={stats} missingCostCount={missingCostRows.length} onOpenMissingCosts={() => setMissingCostsOpen(true)} />
            <ProfitBridgePanel lines={profitLoss} />
            <LegalReconciliationPanel finance={stats} onOpenLegal={onNavigate ? () => onNavigate('legal') : undefined} />
            <RevenueQualityPanel finance={stats} />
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
