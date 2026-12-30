import React, { memo, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, BarChart3, ChevronDown, ChevronRight, Package, PackageCheck, Wand2 } from 'lucide-react';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { Gender, Product } from '../../types';
import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';
import type { FinanceAnalytics } from '../../utils/financeAnalytics';
import type { AdminPage } from '../../surfaces/pageIds';
import type { DashboardPieSlice, DashboardVariantRow } from '../../features/dashboard/dashboardAnalysisViewModels';
import type { DemandPressureRow, InventoryRiskRow, ReadyOrdersSummary } from '../../features/dashboard/dashboardMosaicViewModels';
import {
  buildProfitLoss,
  type InventoryValuation,
  type MonthlyTrendPoint,
  type StageLoadRow,
  type StuckBatchRow,
} from '../../features/dashboard/dashboardCommandViewModels';
import { comparisonSentence, splitHundred } from '../../features/dashboard/periodStory';
import { DASHBOARD_TERM_HINTS } from '../../features/dashboard/dashboardTermHints';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import ResourceQuantitiesPanel from '../finance/ResourceQuantitiesPanel';
import { StatusPill, StoryCard, TABLE_ROW } from '../ui/kit';
import { BarList, CHART, EmptyNote, GroupName, MiniStat, Money, Panel, PANEL_TD, PANEL_TH, RankRow, Segmented, Shimmer, StoryFigures } from './DashboardKit';
import { ReadyOrdersPanel, StageLoadPanel, StuckBatchesPanel } from './DashboardOverviewPanels';

type Navigate = (page: AdminPage) => void;

const TAB_ANIMATION = 'space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-200';
const TH = PANEL_TH;
const TD = PANEL_TD;

// ═══ Πωλήσεις ═══════════════════════════════════════════════════════════════

interface SalesTabProps {
  periodSelector: React.ReactNode;
  /** The period in the middle of a sentence: «φέτος». */
  periodText: string;
  isLoading: boolean;
  periodLabel: string;
  finance: FinanceAnalytics | null;
  deltas: { revenue: number | null; profit: number | null; pieces: number | null; orders: number | null };
  comparisonLabel?: string;
  categoryData: DashboardPieSlice[];
  categoryGenderFilter: 'All' | Gender;
  onCategoryGenderFilterChange: (value: 'All' | Gender) => void;
  collectionData: DashboardPieSlice[];
  genderData: DashboardPieSlice[];
  finishData: DashboardPieSlice[];
  topVariants: DashboardVariantRow[];
  onOpenTopVariants: () => void;
  onNavigate: Navigate;
}

const GENDER_FILTER_OPTIONS: Array<{ value: 'All' | Gender; label: string }> = [
  { value: 'All', label: 'Όλα' },
  { value: Gender.Women, label: 'Γυναικεία' },
  { value: Gender.Men, label: 'Ανδρικά' },
  { value: Gender.Unisex, label: 'Unisex' },
];

type SalesView = 'category' | 'collection' | 'gender' | 'finish';
const SALES_VIEWS: Array<{ value: SalesView; label: string }> = [
  { value: 'category', label: 'Είδος' },
  { value: 'collection', label: 'Συλλογή' },
  { value: 'gender', label: 'Για ποιον' },
  { value: 'finish', label: 'Φινίρισμα' },
];

const toBarRows = (data: DashboardPieSlice[]) => data.map((slice) => ({ key: slice.name, label: slice.name, value: slice.value }));

export const SalesTab = memo(function SalesTab({
  periodSelector,
  periodText,
  isLoading,
  periodLabel,
  finance,
  deltas,
  comparisonLabel,
  categoryData,
  categoryGenderFilter,
  onCategoryGenderFilterChange,
  collectionData,
  genderData,
  finishData,
  topVariants,
  onOpenTopVariants,
  onNavigate,
}: SalesTabProps) {
  const totals = finance?.totals;
  const [view, setView] = useState<SalesView>('category');
  const emptySales = `Δεν έχει φύγει κάτι ${periodText} ακόμη.`;
  const collectionRevenue = useMemo(
    () => new Map((finance?.topCollections ?? []).map((collection) => [collection.name, collection.revenue])),
    [finance?.topCollections],
  );
  const listValue = (totals?.realizedNet ?? 0) + (totals?.discount ?? 0);
  const discountShare = listValue > 0 ? ((totals?.discount ?? 0) / listValue) * 100 : 0;
  const sellers = (finance?.topSellers ?? []).filter((seller) => seller.revenue > 0 || seller.pendingRevenue > 0);
  const specialRows = useMemo(
    () => (finance?.topProducts ?? []).filter((row) => isSpecialCreationSku(row.sku)).sort((a, b) => b.revenue - a.revenue),
    [finance?.topProducts],
  );

  return (
    <div className={TAB_ANIMATION}>
      <StoryCard
        title={isLoading || !totals ? <Shimmer className="h-7 w-80 max-w-full" /> : totals.shippedPieces === 0 ? emptySales : (
          `${periodLabel} έφυγαν ${formatCount(totals.shippedPieces, 'κομμάτι', 'κομμάτια')} σε ${formatCount(totals.realizedOrderCount, 'παραγγελία', 'παραγγελίες')}.`
        )}
        detail={isLoading ? undefined : comparisonSentence(deltas.pieces, comparisonLabel)}
        action={periodSelector}
      >
        <StoryFigures
          label="Οι παραγγελίες με μια ματιά"
          isLoading={isLoading}
          items={[
            { id: 'average', label: 'Μια παραγγελία αξίζει', value: <Money live value={totals?.averageOrderValue ?? 0} decimals={false} />, sub: 'κατά μέσο όρο, χωρίς ΦΠΑ', hint: DASHBOARD_TERM_HINTS.averageOrder },
            { id: 'basket', label: 'και έχει μέσα', value: formatCount(Math.round(totals?.averageBasketSize ?? 0), 'κομμάτι', 'κομμάτια'), sub: 'κατά μέσο όρο' },
            { id: 'discount', label: 'Κάναμε εκπτώσεις', value: <Money live value={totals?.discount ?? 0} decimals={false} />, sub: `${formatDecimal(discountShare, 1)} € στα 100 €` },
          ]}
        />
      </StoryCard>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Τι πουλάει"
          subtitle={view === 'collection' ? `Κομμάτια και αξία · ${periodText}` : `Κομμάτια · ${periodText}`}
          isLoading={isLoading}
          className="xl:col-span-7"
          headerExtra={<Segmented<SalesView> value={view} onChange={setView} options={SALES_VIEWS} ariaLabel="Τι πουλάει ανά" />}
        >
          {view === 'category' ? (
            <div className="mb-3"><Segmented value={categoryGenderFilter} onChange={onCategoryGenderFilterChange} options={GENDER_FILTER_OPTIONS} ariaLabel="Για ποιον" /></div>
          ) : null}
          {view === 'collection' ? (
            collectionData.length === 0 ? <EmptyNote message={emptySales} /> : (
              <>
                <BarList
                  rows={collectionData.map((slice) => ({
                    key: slice.name,
                    label: <GroupName name={slice.name} />,
                    value: slice.value,
                    secondary: <Money value={collectionRevenue.get(slice.name) ?? 0} decimals={false} />,
                  }))}
                />
                <button type="button" onClick={() => onNavigate('collections')} className="-ml-2 mt-2 inline-flex h-9 w-fit items-center gap-0.5 rounded-lg px-2 text-sm font-semibold text-laurel-700 hover:bg-laurel-50">
                  Οι συλλογές μας <ChevronRight size={15} aria-hidden />
                </button>
              </>
            )
          ) : (() => {
            const data = view === 'category' ? categoryData : view === 'gender' ? genderData : finishData.slice(0, 8);
            return data.length === 0 ? <EmptyNote message={emptySales} /> : <BarList rows={toBarRows(data)} />;
          })()}
        </Panel>
        <Panel
          title="Οι καλύτεροι πελάτες μας"
          subtitle={`Σε αξία χωρίς ΦΠΑ · ${periodText}`}
          isLoading={isLoading}
          className="xl:col-span-5"
          hint={DASHBOARD_TERM_HINTS.topCustomers}
          action={{ label: 'Όλοι', onClick: () => onNavigate('customers') }}
        >
          {(finance?.topCustomers.length ?? 0) === 0 ? <EmptyNote message={emptySales} /> : (
            <div className="-mx-5 -mb-5 border-t border-slate-100">
              {finance!.topCustomers.slice(0, 8).map((customer, index) => (
                <RankRow
                  key={customer.id}
                  rank={index + 1}
                  title={customer.name}
                  subtitle={formatCount(customer.orders, 'παραγγελία', 'παραγγελίες')}
                  value={<Money value={customer.revenue} decimals={false} />}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Οι κωδικοί που ξεχωρίζουν"
          subtitle={`Με τα περισσότερα κομμάτια · ${periodText}`}
          isLoading={isLoading}
          className="xl:col-span-7"
          hint={DASHBOARD_TERM_HINTS.topVariants}
          action={{ label: 'Δείτε τους όλους', onClick: onOpenTopVariants }}
        >
          {topVariants.length === 0 ? (
            <EmptyNote message={emptySales} />
          ) : (
            <div className="-mx-5 -mb-5 overflow-x-auto">
              <table className="w-full min-w-120 text-left text-sm">
                <thead>
                  <tr>
                    <th className={TH}>Κωδικός</th>
                    <th className={`${TH} text-right`}>Κομμάτια</th>
                    <th className={`${TH} text-right`}>Πουλήσαμε</th>
                    <th className={`${TH} text-right`}>Μένουν στα 100 €</th>
                  </tr>
                </thead>
                <tbody>
                  {topVariants.map((row) => (
                    <tr key={row.key} className={`${TABLE_ROW} cursor-pointer`} onClick={onOpenTopVariants}>
                      <td className={TD}>
                        <SkuColorizedText sku={row.sku} suffix={row.variantSuffix} gender={row.gender} className="text-sm" />
                        <SpecialCreationNote sku={row.sku} note={row.itemNote} compact className="mt-0.5" />
                        <span className="block text-xs text-slate-500">{row.category}</span>
                      </td>
                      <td className={`${TD} text-right font-semibold tabular-nums text-slate-900`}>{formatNumber(row.quantity)}</td>
                      <td className={`${TD} whitespace-nowrap text-right text-slate-700`}><Money value={row.revenue} decimals={false} /></td>
                      <td className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums ${row.margin >= 40 ? 'text-emerald-700' : row.margin >= 20 ? 'text-amber-700' : 'text-red-700'}`}>
                        {formatNumber(Math.round(row.margin))} €
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel
          title="Οι πλασιέ μας"
          subtitle={`Τι πούλησε ο καθένας και τι προμήθεια κέρδισε · ${periodText}`}
          isLoading={isLoading}
          className="xl:col-span-5"
          action={{ label: 'Όλοι', onClick: () => onNavigate('sellers') }}
        >
          {sellers.length === 0 ? (
            <EmptyNote message={`Καμία πώληση από πλασιέ ${periodText}.`} />
          ) : (
            <div className="-mx-5 -mb-5 border-t border-slate-100">
              {sellers.slice(0, 6).map((seller) => (
                <RankRow
                  key={seller.id}
                  title={seller.name}
                  subtitle={formatCount(seller.orders, 'παραγγελία', 'παραγγελίες')}
                  value={<Money value={seller.revenue} decimals={false} />}
                  valueSub={<span>προμήθεια <Money value={seller.earnedCommission} decimals={false} /></span>}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Ειδικές δημιουργίες"
        subtitle={`Κομμάτια που φτιάξαμε για έναν μόνο πελάτη · ${periodText}`}
        isLoading={isLoading}
        hint={DASHBOARD_TERM_HINTS.specialCreations}
        action={specialRows.length > 0 ? { label: 'Περισσότερα', onClick: onOpenTopVariants } : undefined}
      >
        {!totals || totals.specialPieces === 0 ? (
          <EmptyNote message={`Δεν έφυγε κάποια ειδική δημιουργία ${periodText}.`} icon={Wand2} />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 self-start">
              <MiniStat
                label="Πουλήσαμε"
                value={<Money value={totals.specialNet} />}
                sub={`${formatDecimal(totals.realizedNet > 0 ? (totals.specialNet / totals.realizedNet) * 100 : 0, 1)}% όλων των πωλήσεων`}
              />
              <MiniStat label="Δημιουργίες" value={formatNumber(totals.specialCreations)} sub={`${formatCount(totals.specialPieces, 'κομμάτι', 'κομμάτια')}`} />
              <MiniStat label="Ένα κομμάτι αξίζει" value={<Money value={totals.specialPieces > 0 ? totals.specialNet / totals.specialPieces : 0} />} />
              <MiniStat
                label="Μένουν στα 100 €"
                value={`περίπου ${formatNumber(Math.round(totals.specialNet > 0 ? (totals.specialProfit / totals.specialNet) * 100 : 0))} €`}
                sub={<span>κόστος περίπου <Money value={totals.specialEstimatedCost} decimals={false} /></span>}
              />
            </div>
            <div className="-mb-5 -ml-5 -mr-5 min-w-0 border-t border-slate-100 lg:-mt-1 lg:ml-0 lg:border-l lg:border-t-0">
              {specialRows.slice(0, 5).map((row, index) => (
                <RankRow
                  key={row.key}
                  rank={index + 1}
                  onClick={onOpenTopVariants}
                  title={<SpecialCreationNote sku={row.sku} note={row.itemNote} compact />}
                  subtitle={formatCount(row.quantity, 'κομμάτι', 'κομμάτια')}
                  value={<Money value={row.revenue} decimals={false} />}
                />
              ))}
              {specialRows.length > 5 ? (
                <p className="px-5 py-2 text-xs text-slate-500">+{formatNumber(specialRows.length - 5)} ακόμη δημιουργίες</p>
              ) : null}
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
});

// ═══ Τι μας μένει ═══════════════════════════════════════════════════════════

export type SilverOrderScope = 'active' | 'delivered' | 'all_non_cancelled';

const SILVER_SCOPE_OPTIONS: Array<{ value: SilverOrderScope; label: string }> = [
  { value: 'active', label: 'Όσα περιμένουν' },
  { value: 'delivered', label: 'Όσα έφυγαν' },
  { value: 'all_non_cancelled', label: 'Όλα' },
];

/** Same colours as the charts: what is left is dark laurel, silver is silver, work is gold. */
const HUNDRED_COLOR: Record<string, string> = { left: CHART.profit, silver: '#a3a7a8', labor: CHART.cost, materials: CHART.revenue, other: CHART.revenueMuted };

interface FinanceTabProps {
  periodSelector: React.ReactNode;
  periodText: string;
  isLoading: boolean;
  periodLabel: string;
  finance: FinanceAnalytics | null;
  trend: MonthlyTrendPoint[];
  activeOrderCount: number;
  silverPrice: number;
  silverForProduction: Record<SilverOrderScope, number>;
  silverScope: SilverOrderScope;
  onSilverScopeChange: (scope: SilverOrderScope) => void;
  missingCostCount: number;
  onOpenMissingCosts: () => void;
  onNavigate: Navigate;
}

export const FinanceTab = memo(function FinanceTab({
  periodSelector,
  periodText,
  isLoading,
  periodLabel,
  finance,
  trend,
  activeOrderCount,
  silverPrice,
  silverForProduction,
  silverScope,
  onSilverScopeChange,
  missingCostCount,
  onOpenMissingCosts,
  onNavigate,
}: FinanceTabProps) {
  const totals = finance?.totals;
  const profitLoss = useMemo(() => (finance ? buildProfitLoss(finance) : []), [finance]);
  const legal = finance?.legal;
  const legalAligned = legal ? Math.abs(legal.netGap) < 1 : true;
  const reversedTrend = useMemo(() => [...trend].reverse(), [trend]);
  const trendTotals = useMemo(
    () => trend.reduce((acc, point) => ({ revenue: acc.revenue + point.revenue, profit: acc.profit + point.profit, pieces: acc.pieces + point.pieces }), { revenue: 0, profit: 0, pieces: 0 }),
    [trend],
  );
  const hundred = useMemo(() => {
    if (!finance || finance.totals.realizedNet <= 0) return [];
    const { silver, labor, materials } = finance.costBreakdown;
    const { estimatedCost, estimatedProfit, realizedNet } = finance.totals;
    return splitHundred([
      { id: 'left', label: 'Μας μένουν', value: estimatedProfit },
      { id: 'silver', label: 'Ασήμι', value: silver },
      { id: 'labor', label: 'Εργατικά', value: labor },
      { id: 'materials', label: 'Πέτρες & υλικά', value: materials },
      { id: 'other', label: 'Άλλα κόστη', value: Math.max(0, estimatedCost - silver - labor - materials) },
    ], realizedNet).filter((part) => part.euros > 0);
  }, [finance]);
  const bestRevenue = Math.max(0, ...trend.map((point) => point.revenue));

  return (
    <div className={TAB_ANIMATION}>
      <StoryCard
        title={isLoading || !totals ? <Shimmer className="h-7 w-80 max-w-full" /> : totals.realizedNet <= 0 ? `Δεν έχει φύγει κάτι ${periodText} ακόμη.`
          : totals.margin >= 0 ? `${periodLabel}, από κάθε 100 € που πουλάμε μας μένουν ${formatNumber(Math.round(totals.margin))} €.`
            : `${periodLabel}, το κόστος ήταν μεγαλύτερο από τις πωλήσεις.`}
        detail="Από αυτά πληρώνονται μετά το ενοίκιο, οι λογαριασμοί και τα υπόλοιπα έξοδα της επιχείρησης. Το κόστος το υπολογίζουμε από τις συνταγές και τις σημερινές τιμές, οπότε είναι περίπου."
        action={periodSelector}
      >
        {hundred.length > 0 && totals && totals.margin >= 0 ? (
          <>
            <div className="flex h-5 w-full gap-0.5 overflow-hidden rounded-full" aria-hidden>
              {hundred.map((part) => <div key={part.id} style={{ flexGrow: part.euros, flexBasis: 0, backgroundColor: HUNDRED_COLOR[part.id] }} />)}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-7 gap-y-2" aria-label="Πού πάνε τα 100 €">
              {hundred.map((part) => (
                <li key={part.id} className="flex items-center gap-2 text-sm text-slate-700">
                  <span className="h-3 w-3 shrink-0 rounded-full" style={{ backgroundColor: HUNDRED_COLOR[part.id] }} aria-hidden />
                  {part.label} <span className="font-semibold tabular-nums text-slate-900">{part.euros} €</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </StoryCard>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Ο λογαριασμός, γραμμή γραμμή"
          subtitle={`Για όσα έφυγαν ${periodText}, χωρίς ΦΠΑ`}
          isLoading={isLoading}
          skeletonRows={8}
          className="xl:col-span-7"
        >
          {!totals || totals.realizedNet === 0 ? (
            <EmptyNote message={`Δεν έχει φύγει κάτι ${periodText} ακόμη.`} />
          ) : (
            <>
              <table className="-mx-5 w-[calc(100%+2.5rem)] text-sm">
                <thead>
                  <tr>
                    <th className={`${TH} text-left`}>Τι</th>
                    <th className={`${TH} text-right`}>Στα 100 €</th>
                    <th className={`${TH} text-right`}>Ποσό</th>
                  </tr>
                </thead>
                <tbody>
                  {profitLoss.map((line) => {
                    const isTotal = line.kind === 'subtotal' || line.kind === 'result';
                    const tone = line.kind === 'result'
                      ? line.value < 0 ? 'text-red-700' : 'text-emerald-700'
                      : isTotal ? 'text-slate-900' : 'text-slate-700';
                    return (
                      <tr key={line.id} className={isTotal ? 'border-b border-t border-b-slate-200 border-t-slate-400 font-semibold' : ''}>
                        <td className={`${TD} ${isTotal ? 'text-slate-900' : 'text-slate-600'} ${line.kind === 'minus' ? 'first:pl-9' : ''}`}>{line.label}</td>
                        <td className={`${TD} text-right text-xs font-normal tabular-nums text-slate-500`} >
                          {totals.realizedNet > 0 ? `${formatDecimal((line.value / totals.realizedNet) * 100, 0)} €` : ''}
                        </td>
                        <td className={`${TD} whitespace-nowrap text-right ${tone}`}>
                          {line.kind === 'minus' ? <span aria-label="μείον">− </span> : null}
                          <Money value={line.value} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4">
                <MiniStat label="ΦΠΑ που χρεώσαμε" value={<Money value={totals.vat} />} />
                <MiniStat label="Πωλήσεις μαζί με ΦΠΑ" value={<Money value={totals.realizedGross} />} />
              </div>
              {totals.specialNet > 0 ? (
                <div className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                  <Wand2 size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
                  <span>
                    Μέσα σε αυτά είναι και ειδικές δημιουργίες <Money value={totals.specialNet} decimals={false} className="font-semibold text-slate-900" />. Δεν έχουν συνταγή, οπότε
                    υπολογίσαμε το κόστος τους περίπου: <Money value={totals.specialEstimatedCost} decimals={false} className="font-semibold text-slate-900" />.
                  </span>
                </div>
              ) : null}
              {missingCostCount > 0 ? (
                <button
                  type="button"
                  onClick={onOpenMissingCosts}
                  className="mt-4 flex w-full items-center gap-2.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-left text-sm font-medium text-amber-900 transition-colors hover:bg-amber-100"
                >
                  <AlertTriangle size={16} className="shrink-0 text-amber-700" aria-hidden />
                  <span className="flex-1">
                    {formatNumber(missingCostCount)} {missingCostCount === 1 ? 'κωδικός πουλήθηκε' : 'κωδικοί πουλήθηκαν'} χωρίς κόστος, άρα στην πραγματικότητα μένουν λιγότερα.
                  </span>
                  <span className="shrink-0 font-semibold">Δείτε τους</span>
                  <ChevronRight size={16} className="shrink-0" aria-hidden />
                </button>
              ) : null}
            </>
          )}
        </Panel>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:col-span-5 xl:flex xl:flex-col">
          <Panel
            title="Περιμένουν να φύγουν"
            subtitle="Όσα έχουμε συμφωνήσει και δεν στείλαμε ακόμη"
            isLoading={isLoading}
            action={{ label: 'Παραγγελίες', onClick: () => onNavigate('orders') }}
          >
            <div className="text-2xl font-semibold tracking-tight text-slate-900"><Money value={totals?.backlogNet ?? 0} /></div>
            <p className="mt-1 text-sm text-slate-500">
              {formatCount(activeOrderCount, 'παραγγελία', 'παραγγελίες')} · {formatCount(totals?.backlogPieces ?? 0, 'κομμάτι', 'κομμάτια')}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-100 pt-4">
              <MiniStat label="ΦΠΑ" value={<Money value={totals?.backlogVat ?? 0} />} />
              <MiniStat label="Μαζί με ΦΠΑ" value={<Money value={totals?.backlogGross ?? 0} />} />
            </div>
          </Panel>

          <Panel
            title="Τιμολογήθηκαν όλα;"
            subtitle="Όσα στείλαμε δίπλα σε όσα τιμολογήσαμε"
            isLoading={isLoading}
            hint={DASHBOARD_TERM_HINTS.documents}
            action={{ label: 'Παραστατικά', onClick: () => onNavigate('legal') }}
          >
            {!legal || legal.issuedCount === 0 ? (
              <EmptyNote message={`Δεν βγήκε κάποιο τιμολόγιο ${periodText}.`} />
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">{legalAligned ? 'Διαφορά' : legal.netGap > 0 ? 'Στείλαμε παραπάνω κατά' : 'Τιμολογήσαμε παραπάνω κατά'}</p>
                    <Money value={Math.abs(legal.netGap)} className={`text-2xl font-semibold tracking-tight ${legalAligned ? 'text-emerald-700' : 'text-amber-700'}`} />
                  </div>
                  <StatusPill tone={legalAligned ? 'success' : 'warning'}>
                    {legalAligned ? 'Συμφωνούν' : 'Αξίζει μια ματιά'}
                  </StatusPill>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-100 pt-4">
                  <MiniStat label="Παραστατικά" value={formatNumber(legal.issuedCount)} />
                  <MiniStat label="Αξία τους χωρίς ΦΠΑ" value={<Money value={legal.issuedNet} />} />
                </div>
              </>
            )}
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Μήνα με τον μήνα"
          subtitle="Οι τελευταίοι 12, ο πιο πρόσφατος πρώτος"
          isLoading={isLoading}
          skeletonRows={8}
          className="xl:col-span-7"
          action={{ label: 'Περισσότερα', onClick: () => onNavigate('analytics') }}
        >
          <div className="-mx-5 -mb-5 overflow-x-auto">
            <table className="w-full min-w-md text-left text-sm">
              <thead>
                <tr>
                  <th className={TH}>Μήνας</th>
                  <th className={`${TH} w-1/4`} aria-hidden />
                  <th className={`${TH} text-right`}>Πουλήσαμε</th>
                  <th className={`${TH} text-right`}>Μας έμειναν</th>
                  <th className={`${TH} text-right`}>Στα 100 €</th>
                  <th className={`${TH} text-right`}>Κομμάτια</th>
                </tr>
              </thead>
              <tbody>
                {reversedTrend.map((point) => {
                  const isBest = point.revenue === bestRevenue && bestRevenue > 0;
                  return (
                    <tr key={point.key} className={TABLE_ROW}>
                      <td className={`${TD} whitespace-nowrap font-medium text-slate-900`}>
                        {point.label}
                        {isBest ? <StatusPill tone="brand" className="ml-2 h-5 font-medium">ο καλύτερος</StatusPill> : null}
                      </td>
                      <td className={TD} aria-hidden>
                        {point.revenue > 0 ? <span className="block h-2 rounded-full" style={{ width: `${Math.max(3, (point.revenue / bestRevenue) * 100)}%`, backgroundColor: isBest ? CHART.profit : CHART.revenue }} /> : null}
                      </td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={point.revenue} decimals={false} className="font-semibold text-slate-900" /></td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={point.profit} decimals={false} className={point.profit < 0 ? 'text-red-700' : 'text-slate-700'} /></td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{point.revenue > 0 ? `${formatDecimal(point.margin, 0)} €` : '—'}</td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{formatNumber(point.pieces)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-400 bg-slate-50 font-semibold text-slate-900">
                  <td className={TD}>Σύνολο</td>
                  <td className={TD} />
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={trendTotals.revenue} decimals={false} /></td>
                  <td className={`${TD} whitespace-nowrap text-right`}><Money value={trendTotals.profit} decimals={false} className={trendTotals.profit < 0 ? 'text-red-700' : ''} /></td>
                  <td className={`${TD} text-right tabular-nums`}>
                    {trendTotals.revenue > 0 ? `${formatDecimal((trendTotals.profit / trendTotals.revenue) * 100, 0)} €` : '—'}
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>{formatNumber(trendTotals.pieces)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Panel>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:col-span-5 xl:flex xl:flex-col">
          <Panel title="Τι υλικό έφυγε" subtitle={`Μέσα στα κοσμήματα που στείλαμε ${periodText}`} isLoading={isLoading} hint={DASHBOARD_TERM_HINTS.materials}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4">
              <MiniStat
                label="Ασήμι"
                value={`${formatDecimal(totals?.silverWeightKg ?? 0, 3)} kg`}
                sub={<span>αξίζει περίπου <Money value={(totals?.silverWeightGrams ?? 0) * silverPrice} decimals={false} /></span>}
              />
              <MiniStat label="Πέτρες" value={formatCount(finance?.resourceQuantities.stonePieces ?? 0, 'πέτρα', 'πέτρες')} sub="σύμφωνα με τις συνταγές" />
            </div>
          </Panel>

          <Panel
            title="Πόσο ασήμι χρειαζόμαστε"
            subtitle="Για όσα φτιάχνουμε εμείς, χωρίς τα εισαγόμενα"
            isLoading={isLoading}
          >
            <Segmented value={silverScope} onChange={onSilverScopeChange} options={SILVER_SCOPE_OPTIONS} ariaLabel="Για ποιες παραγγελίες" />
            <div className="mt-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900">
                  {formatDecimal(silverForProduction[silverScope] / 1000, 3)} <span className="text-sm font-medium text-slate-500">kg</span>
                </p>
                <p className="text-xs tabular-nums text-slate-500">{formatDecimal(silverForProduction[silverScope], 1)} g</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Αξίζει σήμερα</p>
                <Money value={silverForProduction[silverScope] * silverPrice} className="text-base font-semibold text-slate-900" />
              </div>
            </div>
          </Panel>

          <button
            type="button"
            onClick={() => onNavigate('analytics')}
            className="group flex items-center gap-4 rounded-2xl border border-slate-200 bg-white px-5 py-4 text-left transition-colors hover:border-slate-300 hover:bg-slate-50"
          >
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-laurel-100 text-laurel-700"><BarChart3 size={18} aria-hidden /></span>
            <span className="min-w-0 flex-1">
              <span className="block text-base font-semibold text-slate-900">Περισσότερα στατιστικά</span>
              <span className="mt-0.5 block text-sm text-slate-500">Σύγκριση με πέρσι, τι αξίζει να προωθήσουμε, ποιοι πελάτες ξεχωρίζουν</span>
            </span>
            <ArrowUpRight size={18} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-900" aria-hidden />
          </button>
        </div>
      </div>
      {!isLoading && finance && (
        <details className="group">
          <summary className="flex min-h-11 w-fit cursor-pointer list-none items-center gap-1.5 rounded-xl px-1 text-sm font-semibold text-slate-700 hover:text-slate-900">
            Πέτρες, υλικά και εξαρτήματα αναλυτικά
            <ChevronDown size={16} className="transition-transform group-open:rotate-180" aria-hidden />
          </summary>
          <div className="mt-3"><ResourceQuantitiesPanel realized={finance.resourceQuantities} backlog={finance.backlogResourceQuantities} periodLabel={periodText} /></div>
        </details>
      )}
    </div>
  );
});

// ═══ Παραγωγή & Αποθήκη ═══════════════════════════════════════════════════════

interface OperationsTabProps {
  batchesLoading: boolean;
  inventoryLoading: boolean;
  stageLoad: StageLoadRow[];
  healthScore: number;
  readyOrders: ReadyOrdersSummary;
  readyLoading: boolean;
  inProduction: { pieces: number; batches: number };
  stuckBatches: { total: number; rows: StuckBatchRow[] };
  stageLabel: (stage: string) => string;
  valuation: InventoryValuation;
  lowStock: { totalLowStock: number; rows: InventoryRiskRow[] };
  demandPressure: { totalPressure: number; rows: DemandPressureRow[] };
  productBySku: Map<string, Product>;
  onNavigate: Navigate;
}

export const OperationsTab = memo(function OperationsTab({
  batchesLoading,
  inventoryLoading,
  stageLoad,
  healthScore,
  readyOrders,
  readyLoading,
  inProduction,
  stuckBatches,
  stageLabel,
  valuation,
  lowStock,
  demandPressure,
  productBySku,
  onNavigate,
}: OperationsTabProps) {
  const delayed = stageLoad.reduce((sum, row) => sum + row.delayed, 0);
  const onHold = stageLoad.reduce((sum, row) => sum + row.onHold, 0);

  return (
    <div className={TAB_ANIMATION}>
      <StoryCard
        title={batchesLoading ? <Shimmer className="h-7 w-80 max-w-full" /> : inProduction.pieces === 0 ? 'Το εργαστήριο είναι άδειο αυτή τη στιγμή.'
          : `Στο εργαστήριο φτιάχνονται ${formatCount(inProduction.pieces, 'κομμάτι', 'κομμάτια')}${delayed === 0 && onHold === 0 ? ' και όλα πάνε στην ώρα τους' : ''}.`}
        detail={batchesLoading || (delayed === 0 && onHold === 0) ? undefined
          : [delayed > 0 ? formatCount(delayed, 'παρτίδα αργεί', 'παρτίδες αργούν') : '', onHold > 0 ? formatCount(onHold, 'είναι σε παύση', 'είναι σε παύση') : ''].filter(Boolean).join(' και ') + '.'}
      >
        <StoryFigures
          label="Η αποθήκη με μια ματιά"
          isLoading={inventoryLoading}
          items={[
            { id: 'stock', label: 'Στην αποθήκη έχουμε', value: formatCount(valuation.pieces, 'κομμάτι', 'κομμάτια'), sub: `${formatCount(valuation.skuCount, 'κωδικός', 'κωδικοί')} · ${formatNumber(valuation.reserved)} κρατημένα για παραγγελίες`, onClick: () => onNavigate('inventory') },
            { id: 'cost', label: 'Μας κόστισαν', value: <Money value={valuation.costValue} decimals={false} />, sub: `με ${formatDecimal(valuation.silverGrams / 1000, 2)} kg ασήμι μέσα τους` },
            { id: 'sale', label: 'Αν πουληθούν όλα χονδρική', value: <Money value={valuation.wholesaleValue} decimals={false} />, sub: valuation.potentialMargin >= 0 ? <>θα μείνουν <Money value={valuation.potentialMargin} decimals={false} /></> : <>θα χάσουμε <Money value={-valuation.potentialMargin} decimals={false} /></> },
          ]}
        />
      </StoryCard>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <StageLoadPanel rows={stageLoad} healthScore={healthScore} isLoading={batchesLoading} onNavigate={onNavigate} className="xl:col-span-7" />
        <StuckBatchesPanel
          total={stuckBatches.total}
          rows={stuckBatches.rows}
          stageLabel={stageLabel}
          isLoading={batchesLoading}
          onNavigate={onNavigate}
          className="xl:col-span-5"
        />
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel
          title="Τελειώνουν"
          subtitle={lowStock.totalLowStock > 0 ? `${formatCount(lowStock.totalLowStock, 'κωδικός χρειάζεται', 'κωδικοί χρειάζονται')} ξαναφτιάξιμο` : 'Κωδικοί που χρειάζονται ξαναφτιάξιμο'}
          isLoading={inventoryLoading}
          hint={DASHBOARD_TERM_HINTS.inventoryRisk}
          action={{ label: 'Αποθήκη', onClick: () => onNavigate('inventory') }}
        >
          {lowStock.rows.length === 0 ? (
            <EmptyNote message="Έχουμε αρκετά από όλα." icon={PackageCheck} />
          ) : (
            <StockTable
              rows={lowStock.rows.map((row) => ({
                key: `${row.label}`,
                label: row.label,
                category: productBySku.get(row.sku)?.category,
                primary: row.stock,
                status: row.stock <= 0 ? 'Τελείωσε' : 'Τελειώνει',
                critical: row.stock <= 0,
              }))}
              primaryLabel="Έχουμε"
              more={lowStock.totalLowStock - lowStock.rows.length}
            />
          )}
        </Panel>
        <Panel
          title="Δεν φτάνουν για τις παραγγελίες"
          subtitle={demandPressure.totalPressure > 0 ? `${formatCount(demandPressure.totalPressure, 'κωδικός', 'κωδικοί')}. Τα υπόλοιπα κομμάτια θα τα φτιάξουμε` : 'Όσα ζητούν δίπλα σε όσα έχουμε'}
          isLoading={inventoryLoading}
          hint={DASHBOARD_TERM_HINTS.demandPressure}
          action={{ label: 'Αποθήκη', onClick: () => onNavigate('inventory') }}
        >
          {demandPressure.rows.length === 0 ? (
            <EmptyNote message="Όσα μας ζήτησαν υπάρχουν ήδη στην αποθήκη." icon={PackageCheck} />
          ) : (
            <StockTable
              rows={demandPressure.rows.map((row) => ({
                key: row.label,
                label: row.label,
                category: productBySku.get(row.sku)?.category,
                primary: row.gap,
                status: `ζητούν ${formatNumber(row.demand)}, έχουμε ${formatNumber(row.stock)}`,
                critical: false,
              }))}
              primaryLabel="Λείπουν"
              more={demandPressure.totalPressure - demandPressure.rows.length}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Πού έχουμε δεμένα χρήματα"
          subtitle="Οι κωδικοί της αποθήκης που μας κόστισαν περισσότερο"
          isLoading={inventoryLoading}
          className="xl:col-span-7"
        >
          {valuation.topValue.length === 0 ? (
            <EmptyNote message="Η αποθήκη είναι άδεια." icon={Package} />
          ) : (
            <BarList
              showShare={false}
              formatValue={(value) => formatCount(value, 'κομμάτι', 'κομμάτια')}
              rows={valuation.topValue.map((row) => ({
                key: row.sku,
                label: <span><span className="font-mono">{row.sku}</span> <span className="text-slate-500">· {row.category}</span></span>,
                value: row.qty,
                secondary: <Money value={row.value} decimals={false} />,
              }))}
            />
          )}
        </Panel>
        <ReadyOrdersPanel summary={readyOrders} isLoading={readyLoading} onNavigate={onNavigate} className="xl:col-span-5" />
      </div>
    </div>
  );
});

function StockTable({
  rows,
  primaryLabel,
  more,
}: {
  rows: Array<{ key: string; label: string; category?: string; primary: number; status: string; critical: boolean }>;
  primaryLabel: string;
  more: number;
}) {
  return (
    <div className="-mx-5 -mb-5 overflow-x-auto">
      <table className="w-full min-w-104 text-left text-sm">
        <thead>
          <tr>
            <th className={TH}>Κωδικός</th>
            <th className={`${TH} text-right`}>{primaryLabel}</th>
            <th className={`${TH} text-right`}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={TABLE_ROW}>
              <td className={TD}>
                <span className="block font-mono font-medium text-slate-900">{row.label}</span>
                {row.category ? <span className="block text-xs text-slate-500">{row.category}</span> : null}
              </td>
              <td className={`${TD} text-right font-semibold tabular-nums ${row.critical ? 'text-red-700' : 'text-slate-900'}`}>{formatNumber(row.primary)}</td>
              <td className={`${TD} text-right`}>
                <StatusPill tone={row.critical ? 'danger' : 'warning'}>{row.status}</StatusPill>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {more > 0 ? <p className="border-t border-slate-100 px-5 py-2 text-xs text-slate-500">+{formatNumber(more)} ακόμη στην Αποθήκη</p> : null}
    </div>
  );
}
