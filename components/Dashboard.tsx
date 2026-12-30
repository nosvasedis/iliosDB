import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Eye, EyeOff, Factory, PiggyBank, RefreshCw, ShoppingBag, Sun, type LucideIcon } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { Gender, GlobalSettings, OrderStatus, Product, ProductionStage } from '../types';
import { formatCount, formatNumber } from '../utils/numberFormat';
import { productionKeys, productionRepository } from '../features/production';
import { useAllShipmentItems, useAllShipments, useOrdersWithItems } from '../hooks/api/useOrders';
import { getProductionStageLabel } from '../utils/productionStages';
import { useAuth } from './AuthContext';
import { Button, IconButton, PageTabs, StoryCard } from './ui/kit';
import SilverMarketPanel from './silverMarket/SilverMarketPanel';
import FinancePeriodSelector from './FinancePeriodSelector';
import TopVariantsAnalyticsModal from './dashboard/TopVariantsAnalyticsModal';
import { useTodayTasks } from '../hooks/useTodayTasks';
import type { TodayTask } from '../features/dashboard/todayTasks';
import type { OpenRequest } from '../features/navigation/openRequest';
import { TodayPanel } from './dashboard/TodayPanel';
import { api } from '../lib/supabase';
import {
  buildProductionPulse,
  buildCanonicalInventoryRiskRows,
  buildCanonicalDemandPressureRows,
} from '../features/dashboard/dashboardMosaicViewModels';
import {
  buildAttentionItems,
  buildInventoryValuation,
  buildMissingCostRows,
  type AttentionItem,
  buildMonthlyTrend,
  buildOrderPipeline,
  buildStageLoad,
  buildStuckBatches,
  inHouseSilverGrams,
  percentDelta,
  resolvePeriodComparison,
  summarizeEventsInWindow,
} from '../features/dashboard/dashboardCommandViewModels';
import { useInventoryAvailability } from '../hooks/api/useInventory';
import { comparisonSentence, PERIOD_OPENING, periodInSentence } from '../features/dashboard/periodStory';
import { useSellers } from '../hooks/api/useSellers';
import {
  buildCategoryChartData,
  buildCollectionChartData,
  buildFinishChartData,
  buildGenderChartData,
  buildTopVariantRows,
} from '../features/dashboard/dashboardAnalysisViewModels';
import { useFinanceAnalytics } from '../hooks/api/useFinanceAnalytics';
import { FinancePeriodMode } from '../utils/financeAnalytics';
import { isInternalOrder } from '../utils/orderCustomer';
import PageErrorState from './ui/PageErrorState';
import MissingCostsModal from './dashboard/MissingCostsModal';
import { requestRegistrySku } from '../utils/registryHandoff';
import type { AdminPage } from '../surfaces/pageIds';
import { DashboardPrivacyContext, Money, Shimmer, StoryFigures } from './dashboard/DashboardKit';
import { AttentionStrip, PipelinePanel, TrendPanel } from './dashboard/DashboardOverviewPanels';
import { FinanceTab, OperationsTab, SalesTab, type SilverOrderScope } from './dashboard/DashboardTabs';

interface Props {
  products: Product[];
  settings: GlobalSettings;
  onNavigate?: (page: AdminPage) => void;
  /** Opens the page and, on it, the very thing the line is about. */
  onOpen?: (page: AdminPage, request: OpenRequest) => void;
}

type DashboardTab = 'overview' | 'sales' | 'finance' | 'operations';

const DASHBOARD_TABS: Array<{ id: DashboardTab; label: string; icon: LucideIcon }> = [
  { id: 'overview', label: 'Σήμερα', icon: Sun },
  { id: 'sales', label: 'Πωλήσεις', icon: ShoppingBag },
  { id: 'finance', label: 'Τι μας μένει', icon: PiggyBank },
  { id: 'operations', label: 'Εργαστήριο & αποθήκη', icon: Factory },
];

const PRIVACY_STORAGE_KEY = 'ilios.dashboard.hideAmounts';
const TAB_STORAGE_KEY = 'ilios.dashboard.tab';

function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage can be unavailable (private mode); the preference simply won't persist.
  }
}

function todayLabel(): string {
  const label = new Date().toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

export default function Dashboard({ products, settings, onNavigate, onOpen }: Props) {
  const { profile } = useAuth();
  const firstName = (profile?.full_name || '').trim().split(/\s+/)[0];
  const [activeTab, setActiveTab] = useState<DashboardTab>(() => {
    const stored = readStored(TAB_STORAGE_KEY);
    return DASHBOARD_TABS.some((tab) => tab.id === stored) ? (stored as DashboardTab) : 'overview';
  });
  const [hideAmounts, setHideAmounts] = useState(() => readStored(PRIVACY_STORAGE_KEY) !== 'false');
  const [financePeriodMode, setFinancePeriodMode] = useState<FinancePeriodMode>('current_year');
  const [categoryGenderFilter, setCategoryGenderFilter] = useState<'All' | Gender>('All');
  const [silverOrderScope, setSilverOrderScope] = useState<SilverOrderScope>('active');
  const [topVariantsModalOpen, setTopVariantsModalOpen] = useState(false);
  const [missingCostsOpen, setMissingCostsOpen] = useState(false);

  useEffect(() => writeStored(TAB_STORAGE_KEY, activeTab), [activeTab]);
  useEffect(() => writeStored(PRIVACY_STORAGE_KEY, String(hideAmounts)), [hideAmounts]);

  const ordersQuery = useOrdersWithItems();
  const { data: orders, isLoading: ordersLoading } = ordersQuery;
  const { isLoading: shipmentsLoading } = useAllShipments();
  const { isLoading: shipmentItemsLoading } = useAllShipmentItems();
  const { data: sellers } = useSellers();
  const batchesQuery = useQuery({
    queryKey: productionKeys.batches(),
    queryFn: productionRepository.getProductionBatches,
  });
  const { data: batches, isLoading: batchesLoading } = batchesQuery;
  const { tasks: todayTasks, timing, readyOrders, isLoading: todayLoading } = useTodayTasks();
  const offersQuery = useQuery({ queryKey: ['offers'], queryFn: api.getOffers });
  const { data: offers, isLoading: offersLoading } = offersQuery;
  const { data: inventoryAvailability = [], isLoading: inventoryLoading } = useInventoryAvailability();
  const {
    analytics: finance,
    allRealizedEvents,
    isLoading: financeLoading,
    refetch: refetchFinance,
  } = useFinanceAnalytics({ products, settings, period: { mode: financePeriodMode } });

  const navigate = useCallback((page: AdminPage) => onNavigate?.(page), [onNavigate]);
  const openTopVariants = useCallback(() => setTopVariantsModalOpen(true), []);
  const periodLabel = PERIOD_OPENING[financePeriodMode];

  const productBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);

  // ── Sales & comparisons ──────────────────────────────────────────────────
  const comparison = useMemo(() => (finance ? resolvePeriodComparison(finance.period) : null), [finance]);
  const previous = useMemo(
    () => (comparison ? summarizeEventsInWindow(allRealizedEvents, comparison.previous) : null),
    [comparison, allRealizedEvents],
  );
  const trend = useMemo(() => buildMonthlyTrend(allRealizedEvents), [allRealizedEvents]);

  const totals = finance?.totals;
  const deltas = useMemo(() => {
    if (!totals || !previous) return { revenue: null, profit: null, pieces: null, orders: null };
    return {
      revenue: percentDelta(totals.realizedNet, previous.revenue),
      profit: percentDelta(totals.estimatedProfit, previous.profit),
      pieces: percentDelta(totals.shippedPieces, previous.pieces),
      orders: percentDelta(totals.realizedOrderCount, previous.orders),
    };
  }, [totals, previous]);

  // ── Operations ───────────────────────────────────────────────────────────
  const productionPulse = useMemo(() => buildProductionPulse(batches, timing), [batches, timing]);
  const stageLoad = useMemo(() => buildStageLoad(batches, timing), [batches, timing]);
  const stuckBatches = useMemo(() => buildStuckBatches(batches, timing), [batches, timing]);
  const inProduction = useMemo(() => {
    const active = (batches ?? []).filter((batch) => batch.current_stage !== ProductionStage.Ready);
    return { pieces: active.reduce((sum, batch) => sum + batch.quantity, 0), batches: active.length };
  }, [batches]);

  const lowStock = useMemo(() => buildCanonicalInventoryRiskRows(inventoryAvailability, 8), [inventoryAvailability]);
  const demandPressure = useMemo(() => buildCanonicalDemandPressureRows(inventoryAvailability, 8), [inventoryAvailability]);
  const valuation = useMemo(
    () => buildInventoryValuation(inventoryAvailability, productBySku),
    [inventoryAvailability, productBySku],
  );

  const pipeline = useMemo(
    () =>
      buildOrderPipeline({
        orders,
        offers,
        backlogEvents: finance?.events.backlog ?? [],
        readyOrders,
        realizedOrderCount: totals?.realizedOrderCount ?? 0,
        realizedRevenue: totals?.realizedNet ?? 0,
      }),
    [orders, offers, finance, readyOrders, totals],
  );

  const missingCostRows = useMemo(
    () => (finance ? buildMissingCostRows(finance.events.realized, finance.events.backlog) : []),
    [finance],
  );

  const attentionItems = useMemo(
    () =>
      buildAttentionItems({
        stageLoad,
        lowStockCount: lowStock.totalLowStock,
        demandPressureCount: demandPressure.totalPressure,
        pendingOffers: pipeline[0]?.count ?? 0,
        legalGap: finance && finance.legal.issuedCount > 0 ? finance.legal.netGap : null,
        costWarningCount: missingCostRows.length,
      }),
    [stageLoad, lowStock.totalLowStock, demandPressure.totalPressure, pipeline, finance, missingCostRows.length],
  );

  const handleAttentionSelect = useCallback(
    (item: AttentionItem) => {
      if (item.opens === 'missing-costs') setMissingCostsOpen(true);
      else navigate(item.page);
    },
    [navigate],
  );
  const handleTodaySelect = useCallback(
    (task: TodayTask) => { if (onOpen) onOpen(task.page, task.request); else navigate(task.page); },
    [navigate, onOpen],
  );
  const openRegistryForSku = useCallback(
    (sku: string) => {
      requestRegistrySku(sku);
      setMissingCostsOpen(false);
      navigate('registry');
    },
    [navigate],
  );

  // ── Sales breakdowns ─────────────────────────────────────────────────────
  const realizedEvents = finance?.events.realized;
  const categoryData = useMemo(
    () => (realizedEvents ? buildCategoryChartData(realizedEvents, products, categoryGenderFilter, 10) : []),
    [realizedEvents, products, categoryGenderFilter],
  );
  const collectionData = useMemo(() => (finance ? buildCollectionChartData(finance.topCollections, 10) : []), [finance]);
  const genderData = useMemo(() => (realizedEvents ? buildGenderChartData(realizedEvents, products) : []), [realizedEvents, products]);
  const finishData = useMemo(() => (realizedEvents ? buildFinishChartData(realizedEvents, products) : []), [realizedEvents, products]);
  const topVariants = useMemo(() => (finance ? buildTopVariantRows(finance.topVariants, products, 8) : []), [finance, products]);

  // ── Materials ────────────────────────────────────────────────────────────
  const silverForProduction = useMemo(() => {
    const customer = (orders ?? []).filter((order) => order.status !== OrderStatus.Cancelled);
    const active = customer.filter(
      (order) =>
        order.status === OrderStatus.Pending ||
        order.status === OrderStatus.InProduction ||
        order.status === OrderStatus.Ready ||
        order.status === OrderStatus.PartiallyDelivered,
    );
    return {
      active: inHouseSilverGrams(active, productBySku),
      delivered: totals?.silverWeightGrams ?? 0,
      all_non_cancelled: inHouseSilverGrams(customer, productBySku),
    } satisfies Record<SilverOrderScope, number>;
  }, [orders, productBySku, totals?.silverWeightGrams]);

  const activeOrderCount = useMemo(
    () =>
      totals?.activeOrderCount ??
      (orders ?? []).filter((order) => !isInternalOrder(order) && order.status !== OrderStatus.Delivered && order.status !== OrderStatus.Cancelled).length,
    [totals?.activeOrderCount, orders],
  );

  const isRefreshing = ordersQuery.isFetching || batchesQuery.isFetching || offersQuery.isFetching;
  const refreshAll = () => {
    ordersQuery.refetch();
    batchesQuery.refetch();
    offersQuery.refetch();
    refetchFinance();
  };

  // Kept below every hook so a failed refetch never changes the hook order.
  if (ordersQuery.isError || batchesQuery.isError) {
    const err = ordersQuery.error || batchesQuery.error;
    return (
      <PageErrorState
        message="Δεν μπορέσαμε να φέρουμε τα στοιχεία της αρχικής. Ελέγξτε τη σύνδεση και δοκιμάστε ξανά."
        detail={(err as Error)?.message}
        onRetry={() => { ordersQuery.refetch(); batchesQuery.refetch(); }}
      />
    );
  }

  const opsLoading = ordersLoading || batchesLoading || shipmentsLoading || shipmentItemsLoading;
  const attentionLoading = opsLoading || todayLoading || inventoryLoading;
  const comparisonLabel = comparison?.label;
  const attentionCount = todayTasks.length;
  const tabs = DASHBOARD_TABS.map((tab) => ({
    value: tab.id,
    label: tab.label,
    icon: tab.icon,
    count: tab.id === 'overview' && attentionCount > 0 && !todayLoading ? attentionCount : undefined,
  }));

  const periodSelector = <FinancePeriodSelector value={financePeriodMode} onChange={setFinancePeriodMode} />;

  return (
    <DashboardPrivacyContext.Provider value={hideAmounts}>
      <div className="flex flex-col space-y-5">
        <header>
          <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
            <div className="min-w-0">
              <h1 className="font-display text-3xl font-bold leading-tight text-slate-900">{new Date().getHours() < 12 ? 'Καλημέρα' : 'Καλησπέρα'}{firstName ? `, ${firstName}` : ''}</h1>
              <p className="mt-0.5 text-sm text-slate-500">{todayLabel()}</p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                icon={hideAmounts ? EyeOff : Eye}
                onClick={() => setHideAmounts((value) => !value)}
                aria-pressed={!hideAmounts}
              >
                {hideAmounts ? 'Δείτε τα ποσά' : 'Κρύψτε τα ποσά'}
              </Button>
              <IconButton
                icon={RefreshCw}
                label="Φέρτε τα πιο πρόσφατα στοιχεία"
                bordered
                onClick={refreshAll}
                className={isRefreshing ? '[&>svg]:animate-spin' : ''}
              />
            </div>
          </div>
          <PageTabs<DashboardTab> value={activeTab} options={tabs} onChange={setActiveTab} label="Ενότητες της αρχικής" className="mt-4" />
        </header>

        {activeTab === 'overview' && (
          <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-12">
              <div className="xl:col-span-7">
                <TodayPanel tasks={todayTasks} isLoading={todayLoading} onSelect={handleTodaySelect} renderAmount={(value) => <Money value={value} />} />
              </div>
              <div className="xl:col-span-5">
                <AttentionStrip items={attentionItems} isLoading={attentionLoading} onSelect={handleAttentionSelect} />
              </div>
            </div>

            <StoryCard
              title={financeLoading || !totals ? <Shimmer className="h-7 w-80 max-w-full" /> : totals.realizedNet === 0 ? (
                `${periodLabel} δεν έχει φύγει ακόμη καμία παραγγελία.`
              ) : (
                <>
                  {periodLabel} πουλήσαμε <Money live value={totals.realizedNet} decimals={false} />
                  {totals.estimatedProfit >= 0
                    ? <> και μας έμειναν περίπου <Money live value={totals.estimatedProfit} decimals={false} />.</>
                    : <>, αλλά το κόστος ήταν μεγαλύτερο κατά <Money live value={-totals.estimatedProfit} decimals={false} />.</>}
                </>
              )}
              detail={financeLoading || !totals || totals.realizedNet === 0 ? undefined : (
                <>{comparisonSentence(deltas.revenue, comparisonLabel)} Τα ποσά είναι χωρίς ΦΠΑ. «Μας έμειναν» σημαίνει μετά το ασήμι, τα εργατικά και τα υλικά, αλλά πριν από ενοίκιο, λογαριασμούς και άλλα έξοδα.</>
              )}
              action={periodSelector}
            >
              <StoryFigures
                label="Πώς πάμε"
                isLoading={financeLoading}
                items={[
                  { id: 'left', label: 'Από κάθε 100 € μένουν', value: `${formatNumber(Math.round(totals?.margin ?? 0))} €`, sub: 'δείτε πού πάνε τα υπόλοιπα', onClick: () => setActiveTab('finance') },
                  {
                    id: 'open',
                    label: 'Περιμένουν να φύγουν',
                    value: <Money live value={totals?.backlogNet ?? 0} decimals={false} />,
                    sub: `${formatCount(activeOrderCount, 'παραγγελία', 'παραγγελίες')} · ${formatCount(totals?.backlogPieces ?? 0, 'κομμάτι', 'κομμάτια')}`,
                    onClick: () => navigate('orders'),
                  },
                  {
                    id: 'workshop',
                    label: 'Στο εργαστήριο τώρα',
                    value: formatCount(inProduction.pieces, 'κομμάτι', 'κομμάτια'),
                    sub: productionPulse.healthScore >= 100 ? 'όλα πάνε στην ώρα τους' : `${formatNumber(productionPulse.healthScore)} στις 100 δουλειές είναι στην ώρα τους`,
                    onClick: () => setActiveTab('operations'),
                  },
                ]}
              />
            </StoryCard>

            <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
              <TrendPanel data={trend} isLoading={financeLoading} className="xl:col-span-8" onOpenAnalytics={() => navigate('analytics')} />
              <PipelinePanel steps={pipeline} isLoading={opsLoading || offersLoading || financeLoading} onNavigate={navigate} className="xl:col-span-4" />
            </div>

            <SilverMarketPanel savedPrice={settings.silver_price_gram} />
          </div>
        )}

        {activeTab === 'sales' && (
          <SalesTab
            periodSelector={periodSelector}
            periodText={periodInSentence(financePeriodMode)}
            isLoading={financeLoading}
            periodLabel={periodLabel}
            finance={finance}
            deltas={deltas}
            comparisonLabel={comparisonLabel}
            categoryData={categoryData}
            categoryGenderFilter={categoryGenderFilter}
            onCategoryGenderFilterChange={setCategoryGenderFilter}
            collectionData={collectionData}
            genderData={genderData}
            finishData={finishData}
            topVariants={topVariants}
            onOpenTopVariants={openTopVariants}
            onNavigate={navigate}
          />
        )}

        {activeTab === 'finance' && (
          <FinanceTab
            periodSelector={periodSelector}
            periodText={periodInSentence(financePeriodMode)}
            isLoading={financeLoading}
            periodLabel={periodLabel}
            finance={finance}
            trend={trend}
            activeOrderCount={activeOrderCount}
            silverPrice={settings.silver_price_gram}
            silverForProduction={silverForProduction}
            silverScope={silverOrderScope}
            onSilverScopeChange={setSilverOrderScope}
            missingCostCount={missingCostRows.length}
            onOpenMissingCosts={() => setMissingCostsOpen(true)}
            onNavigate={navigate}
          />
        )}

        {activeTab === 'operations' && (
          <OperationsTab
            batchesLoading={batchesLoading}
            inventoryLoading={inventoryLoading}
            stageLoad={stageLoad}
            healthScore={productionPulse.healthScore}
            readyOrders={readyOrders}
            readyLoading={opsLoading}
            inProduction={inProduction}
            stuckBatches={stuckBatches}
            stageLabel={getProductionStageLabel}
            valuation={valuation}
            lowStock={lowStock}
            demandPressure={demandPressure}
            productBySku={productBySku}
            onNavigate={navigate}
          />
        )}

        {missingCostsOpen && (
          <MissingCostsModal
            rows={missingCostRows}
            periodLabel={periodLabel}
            onOpenRegistry={openRegistryForSku}
            onOpenOrders={() => { setMissingCostsOpen(false); navigate('orders'); }}
            onClose={() => setMissingCostsOpen(false)}
          />
        )}

        {topVariantsModalOpen && (
          <TopVariantsAnalyticsModal
            realizedEvents={finance?.events.realized ?? []}
            backlogEvents={finance?.events.backlog ?? []}
            products={products}
            orders={orders ?? []}
            sellers={sellers ?? []}
            periodLabel={periodLabel}
            periodMode={financePeriodMode}
            onPeriodChange={setFinancePeriodMode}
            onClose={() => setTopVariantsModalOpen(false)}
            onOpenRegistry={onNavigate ? () => { setTopVariantsModalOpen(false); onNavigate('registry'); } : undefined}
          />
        )}
      </div>
    </DashboardPrivacyContext.Provider>
  );
}
