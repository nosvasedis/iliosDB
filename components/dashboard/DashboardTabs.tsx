import React, { memo, useMemo } from 'react';
import { AlertTriangle, ArrowUpRight, BarChart3, ChevronRight, Package, PackageCheck, Wand2 } from 'lucide-react';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { Gender, Product } from '../../types';
import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';
import type { FinanceAnalytics } from '../../utils/financeAnalytics';
import type { AdminPage } from '../../surfaces/pageIds';
import type { DashboardPieSlice, DashboardVariantRow } from '../../features/dashboard/dashboardAnalysisViewModels';
import type { DemandPressureRow, InventoryRiskRow } from '../../features/dashboard/dashboardMosaicViewModels';
import {
  buildProfitLoss,
  type InventoryValuation,
  type MonthlyTrendPoint,
  type StageLoadRow,
  type StuckBatchRow,
} from '../../features/dashboard/dashboardCommandViewModels';
import { DASHBOARD_TERM_HINTS } from '../../features/dashboard/dashboardTermHints';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import ResourceQuantitiesPanel from '../finance/ResourceQuantitiesPanel';
import { StatusPill, TABLE_ROW } from '../ui/kit';
import { BarList, DeltaBadge, EmptyNote, GroupName, KpiStrip, KpiTile, MiniStat, Money, Panel, PANEL_TD, PANEL_TH, RankRow, Segmented } from './DashboardKit';
import { StageLoadPanel, StuckBatchesPanel } from './DashboardOverviewPanels';

type Navigate = (page: AdminPage) => void;

const TAB_ANIMATION = 'space-y-5 animate-in fade-in slide-in-from-bottom-2 duration-200';
const TH = PANEL_TH;
const TD = PANEL_TD;

// ═══ Πωλήσεις ═══════════════════════════════════════════════════════════════

interface SalesTabProps {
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
  { value: Gender.Women, label: 'Γυν.' },
  { value: Gender.Men, label: 'Ανδρ.' },
  { value: Gender.Unisex, label: 'Unisex' },
];

const toBarRows = (data: DashboardPieSlice[]) => data.map((slice) => ({ key: slice.name, label: slice.name, value: slice.value }));

export const SalesTab = memo(function SalesTab({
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
  const emptySales = `Δεν βρέθηκαν πωλήσεις για ${periodLabel.toLowerCase()}.`;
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
      <KpiStrip label="Βασικά μεγέθη πωλήσεων">
        <KpiTile
          label="Τεμάχια πωληθέντα"
          isLoading={isLoading}
          value={formatNumber(totals?.shippedPieces ?? 0)}
          delta={comparisonLabel ? deltas.pieces : undefined}
          deltaLabel={comparisonLabel}
          sub={<span>{periodLabel}</span>}
        />
        <KpiTile
          label="Παραγγελίες με αποστολή"
          isLoading={isLoading}
          value={formatNumber(totals?.realizedOrderCount ?? 0)}
          delta={comparisonLabel ? deltas.orders : undefined}
          deltaLabel={comparisonLabel}
          sub={<span>{formatDecimal(totals?.averageBasketSize ?? 0, 1)} τεμ. ανά παραγγελία</span>}
        />
        <KpiTile
          label="Μέση αξία παραγγελίας"
          isLoading={isLoading}
          value={<Money value={totals?.averageOrderValue ?? 0} />}
          sub={<span>καθαρή, χωρίς ΦΠΑ</span>}
          hint={DASHBOARD_TERM_HINTS.orderEconomics}
        />
        <KpiTile
          label="Εκπτώσεις"
          isLoading={isLoading}
          value={<Money value={totals?.discount ?? 0} />}
          sub={<span>{formatDecimal(discountShare, 1)}% της αξίας προ έκπτωσης</span>}
          hint={DASHBOARD_TERM_HINTS.discountVat}
        />
      </KpiStrip>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel
          title="Πωλήσεις ανά κατηγορία"
          subtitle="Τεμάχια"
          isLoading={isLoading}
          hint={DASHBOARD_TERM_HINTS.categorySales}
          headerExtra={
            <Segmented
              value={categoryGenderFilter}
              onChange={onCategoryGenderFilterChange}
              options={GENDER_FILTER_OPTIONS}
              ariaLabel="Φίλτρο φύλου"
            />
          }
        >
          {categoryData.length === 0 ? <EmptyNote message={emptySales} /> : <BarList rows={toBarRows(categoryData)} />}
        </Panel>
        <Panel
          title="Πωλήσεις ανά συλλογή"
          subtitle="Τεμάχια · καθαρά έσοδα"
          isLoading={isLoading}
          hint={DASHBOARD_TERM_HINTS.collectionSales}
          action={{ label: 'Συλλογές', onClick: () => onNavigate('collections') }}
        >
          {collectionData.length === 0 ? (
            <EmptyNote message={emptySales} />
          ) : (
            <BarList
              rows={collectionData.map((slice) => ({
                key: slice.name,
                label: <GroupName name={slice.name} />,
                value: slice.value,
                secondary: <Money value={collectionRevenue.get(slice.name) ?? 0} decimals={false} />,
              }))}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="Ανά φύλο" subtitle="Τεμάχια" isLoading={isLoading} hint={DASHBOARD_TERM_HINTS.genderSales}>
          {genderData.length === 0 ? <EmptyNote message={emptySales} /> : <BarList rows={toBarRows(genderData)} />}
        </Panel>
        <Panel title="Ανά φινίρισμα" subtitle="Τεμάχια" isLoading={isLoading} hint={DASHBOARD_TERM_HINTS.finishSales}>
          {finishData.length === 0 ? <EmptyNote message={emptySales} /> : <BarList rows={toBarRows(finishData.slice(0, 8))} />}
        </Panel>
        <Panel
          title="Πωλητές"
          subtitle="Έσοδα & προμήθειες περιόδου"
          isLoading={isLoading}
          className="md:col-span-2 xl:col-span-1"
          action={{ label: 'Πωλητές', onClick: () => onNavigate('sellers') }}
        >
          {sellers.length === 0 ? (
            <EmptyNote message="Καμία πώληση μέσω πωλητών στην περίοδο." />
          ) : (
            <div className="-mx-5 -mb-5 border-t border-slate-100">
              {sellers.slice(0, 6).map((seller, index) => (
                <RankRow
                  key={seller.id}
                  rank={index + 1}
                  title={seller.name}
                  subtitle={`${formatCount(seller.orders, 'παραγγελία', 'παραγγελίες')}`}
                  value={<Money value={seller.revenue} />}
                  valueSub={<span>προμ. <Money value={seller.earnedCommission} /></span>}
                />
              ))}
            </div>
          )}
        </Panel>
      </div>

      <Panel
        title="Ειδικές κατασκευές (SP)"
        subtitle={`Μοναδικά κομμάτια για πελάτες · ${periodLabel}`}
        isLoading={isLoading}
        hint={DASHBOARD_TERM_HINTS.specialCreations}
        action={specialRows.length > 0 ? { label: 'Ανάλυση', onClick: onOpenTopVariants } : undefined}
      >
        {!totals || totals.specialPieces === 0 ? (
          <EmptyNote message={`Καμία ειδική κατασκευή δεν στάλθηκε ${periodLabel.toLowerCase()}.`} icon={Wand2} />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 self-start">
              <MiniStat
                label="Έσοδα SP"
                value={<Money value={totals.specialNet} />}
                sub={`${formatDecimal(totals.realizedNet > 0 ? (totals.specialNet / totals.realizedNet) * 100 : 0, 1)}% των εσόδων`}
              />
              <MiniStat label="Δημιουργίες" value={formatNumber(totals.specialCreations)} sub={`${formatCount(totals.specialPieces, 'τεμάχιο', 'τεμάχια')}`} />
              <MiniStat label="Μέση τιμή τεμαχίου" value={<Money value={totals.specialPieces > 0 ? totals.specialNet / totals.specialPieces : 0} />} />
              <MiniStat
                label="Περιθώριο (εκτίμηση)"
                value={`${formatDecimal(totals.specialNet > 0 ? (totals.specialProfit / totals.specialNet) * 100 : 0, 1)}%`}
                sub={<span>κόστος ≈ <Money value={totals.specialEstimatedCost} decimals={false} /></span>}
              />
            </div>
            <div className="-mb-5 -ml-5 -mr-5 min-w-0 border-t border-slate-100 lg:-mt-1 lg:ml-0 lg:border-l lg:border-t-0">
              {specialRows.slice(0, 5).map((row, index) => (
                <RankRow
                  key={row.key}
                  rank={index + 1}
                  onClick={onOpenTopVariants}
                  title={<SpecialCreationNote sku={row.sku} note={row.itemNote} compact />}
                  subtitle={`${formatNumber(row.quantity)} τεμ.`}
                  value={<Money value={row.revenue} />}
                />
              ))}
              {specialRows.length > 5 ? (
                <p className="px-5 py-2 text-xs text-slate-500">+{formatNumber(specialRows.length - 5)} ακόμη δημιουργίες</p>
              ) : null}
            </div>
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Κορυφαία SKU"
          subtitle={`Τεμάχια, έσοδα και περιθώριο · ${periodLabel}`}
          isLoading={isLoading}
          className="xl:col-span-7"
          hint={DASHBOARD_TERM_HINTS.topVariants}
          action={{ label: 'Πλήρης ανάλυση', onClick: onOpenTopVariants }}
        >
          {topVariants.length === 0 ? (
            <EmptyNote message={emptySales} />
          ) : (
            <div className="-mx-5 -mb-5 overflow-x-auto">
              <table className="w-full min-w-120 text-left text-sm">
                <thead>
                  <tr>
                    <th className={TH}>#</th>
                    <th className={TH}>SKU</th>
                    <th className={`${TH} text-right`}>Τεμ.</th>
                    <th className={`${TH} text-right`}>Έσοδα</th>
                    <th className={`${TH} text-right`}>Περιθώριο</th>
                  </tr>
                </thead>
                <tbody>
                  {topVariants.map((row, index) => (
                    <tr key={row.key} className={`${TABLE_ROW} cursor-pointer`} onClick={onOpenTopVariants}>
                      <td className={`${TD} tabular-nums text-slate-500`}>{index + 1}</td>
                      <td className={TD}>
                        <SkuColorizedText sku={row.sku} suffix={row.variantSuffix} gender={row.gender} className="text-sm" />
                        <SpecialCreationNote sku={row.sku} note={row.itemNote} compact className="mt-0.5" />
                        <span className="block text-xs text-slate-500">{row.category}</span>
                      </td>
                      <td className={`${TD} text-right font-semibold tabular-nums text-slate-900`}>{formatNumber(row.quantity)}</td>
                      <td className={`${TD} whitespace-nowrap text-right text-slate-700`}><Money value={row.revenue} /></td>
                      <td className={`${TD} text-right font-semibold tabular-nums ${row.margin >= 40 ? 'text-emerald-700' : row.margin >= 20 ? 'text-amber-700' : 'text-red-700'}`}>
                        {formatDecimal(row.margin, 0)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel
          title="Κορυφαίοι πελάτες"
          subtitle={`Καθαρά έσοδα · ${periodLabel}`}
          isLoading={isLoading}
          className="xl:col-span-5"
          hint={DASHBOARD_TERM_HINTS.topCustomers}
          action={{ label: 'Πελάτες', onClick: () => onNavigate('customers') }}
        >
          {(finance?.topCustomers.length ?? 0) === 0 ? (
            <EmptyNote message={emptySales} />
          ) : (
            <BarList
              showShare={false}
              formatValue={(value) => formatNumber(value)}
              rows={finance!.topCustomers.slice(0, 8).map((customer) => ({
                key: customer.id,
                label: customer.name,
                value: customer.orders,
                secondary: <Money value={customer.revenue} decimals={false} />,
              }))}
            />
          )}
          {(finance?.topCustomers.length ?? 0) > 0 ? (
            <p className="mt-3 text-xs text-slate-500">Δεξιά: αριθμός παραγγελιών με αποστολή.</p>
          ) : null}
        </Panel>
      </div>
    </div>
  );
});

// ═══ Οικονομικά ═════════════════════════════════════════════════════════════

export type SilverOrderScope = 'active' | 'delivered' | 'all_non_cancelled';

const SILVER_SCOPE_OPTIONS: Array<{ value: SilverOrderScope; label: string }> = [
  { value: 'active', label: 'Ενεργές' },
  { value: 'delivered', label: 'Σταλμένα περιόδου' },
  { value: 'all_non_cancelled', label: 'Όλες' },
];

interface FinanceTabProps {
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
  const bestRevenue = Math.max(0, ...trend.map((point) => point.revenue));

  return (
    <div className={TAB_ANIMATION}>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Αποτελέσματα περιόδου"
          subtitle={`Από αποστολές · ${periodLabel} · χωρίς ΦΠΑ`}
          isLoading={isLoading}
          skeletonRows={8}
          className="xl:col-span-7"
          hint="Κατάσταση αποτελεσμάτων από τα πραγματικά τεμάχια που στάλθηκαν. Το κόστος είναι εκτίμηση από τις συνταγές και τις τρέχουσες τιμές."
        >
          {!totals || totals.realizedNet === 0 ? (
            <EmptyNote message={`Δεν υπάρχουν αποστολές για ${periodLabel.toLowerCase()}.`} />
          ) : (
            <>
              <table className="-mx-5 w-[calc(100%+2.5rem)] text-sm">
                <thead>
                  <tr>
                    <th className={`${TH} text-left`}>Κατάσταση αποτελεσμάτων</th>
                    <th className={`${TH} text-right`}>% εσόδων</th>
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
                        <td className={`${TD} text-right text-xs font-normal tabular-nums text-slate-500`} title="% των καθαρών εσόδων">
                          {totals.realizedNet > 0 ? `${formatDecimal((line.value / totals.realizedNet) * 100, 0)}%` : ''}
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
              <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
                <MiniStat label="Περιθώριο" value={`${formatDecimal(totals.margin, 1)}%`} />
                <MiniStat label="Κόστος / έσοδα" value={`${formatDecimal(totals.realizedNet > 0 ? (totals.estimatedCost / totals.realizedNet) * 100 : 0, 1)}%`} />
                <MiniStat label="ΦΠΑ περιόδου" value={<Money value={totals.vat} />} />
                <MiniStat label="Αξία με ΦΠΑ" value={<Money value={totals.realizedGross} />} />
              </div>
              {totals.specialNet > 0 ? (
                <div className="mt-5 flex items-start gap-2 text-xs leading-relaxed text-slate-600">
                  <Wand2 size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
                  <span>
                    Περιλαμβάνει <b>ειδικές κατασκευές (SP)</b>: <Money value={totals.specialNet} className="font-semibold text-slate-900" /> έσοδα με εκτιμώμενο
                    κόστος <Money value={totals.specialEstimatedCost} className="font-semibold text-slate-900" /> (μέσο ποσοστό κόστους καταλόγου, αφού δεν έχουν συνταγή).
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
                    {formatNumber(missingCostCount)} {missingCostCount === 1 ? 'κωδικός πουλήθηκε' : 'κωδικοί πουλήθηκαν'} χωρίς κόστος — το κέρδος υπερεκτιμάται.
                  </span>
                  <span className="shrink-0 font-semibold">Προβολή</span>
                  <ChevronRight size={16} className="shrink-0" aria-hidden />
                </button>
              ) : null}
            </>
          )}
        </Panel>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:col-span-5 xl:flex xl:flex-col">
          <Panel
            title="Ανοιχτές παραγγελίες"
            subtitle="Αξία που δεν έχει σταλεί ακόμη"
            isLoading={isLoading}
            hint={DASHBOARD_TERM_HINTS.backlogDepth}
            action={{ label: 'Παραγγελίες', onClick: () => onNavigate('orders') }}
          >
            <div className="text-2xl font-semibold tracking-tight text-slate-900"><Money value={totals?.backlogNet ?? 0} /></div>
            <p className="mt-1 text-sm text-slate-500">
              {formatCount(activeOrderCount, 'παραγγελία', 'παραγγελίες')} · {formatCount(totals?.backlogPieces ?? 0, 'τεμάχιο', 'τεμάχια')}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-100 pt-4">
              <MiniStat label="ΦΠΑ" value={<Money value={totals?.backlogVat ?? 0} />} />
              <MiniStat label="Με ΦΠΑ" value={<Money value={totals?.backlogGross ?? 0} />} />
            </div>
          </Panel>

          <Panel
            title="Συμφωνία με παραστατικά"
            subtitle="Έσοδα περιόδου έναντι εκδοθέντων"
            isLoading={isLoading}
            hint={DASHBOARD_TERM_HINTS.documents}
            action={{ label: 'Παραστατικά', onClick: () => onNavigate('legal') }}
          >
            {!legal || legal.issuedCount === 0 ? (
              <EmptyNote message="Δεν έχουν εκδοθεί παραστατικά στην περίοδο." />
            ) : (
              <>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500">Διαφορά</p>
                    <Money value={legal.netGap} className={`text-2xl font-semibold tracking-tight ${legalAligned ? 'text-emerald-700' : 'text-amber-700'}`} />
                  </div>
                  <StatusPill tone={legalAligned ? 'success' : 'warning'}>
                    {legalAligned ? 'Σε συμφωνία' : 'Χρειάζεται έλεγχο'}
                  </StatusPill>
                </div>
                <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-slate-100 pt-4">
                  <MiniStat label="Παραστατικά" value={formatNumber(legal.issuedCount)} />
                  <MiniStat label="Καθαρή αξία" value={<Money value={legal.issuedNet} />} />
                </div>
              </>
            )}
          </Panel>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Μηνιαία απόδοση"
          subtitle="Τελευταίοι 12 μήνες, πιο πρόσφατος πρώτος"
          isLoading={isLoading}
          skeletonRows={8}
          className="xl:col-span-7"
          action={{ label: 'Αναλυτικά', onClick: () => onNavigate('analytics') }}
        >
          <div className="-mx-5 -mb-5 overflow-x-auto">
            <table className="w-full min-w-md text-left text-sm">
              <thead>
                <tr>
                  <th className={TH}>Μήνας</th>
                  <th className={`${TH} text-right`}>Μεταβολή</th>
                  <th className={`${TH} text-right`}>Έσοδα</th>
                  <th className={`${TH} text-right`}>Κέρδος</th>
                  <th className={`${TH} text-right`}>Περιθώριο</th>
                  <th className={`${TH} text-right`}>Τεμ.</th>
                </tr>
              </thead>
              <tbody>
                {reversedTrend.map((point, index) => {
                  const previous = reversedTrend[index + 1];
                  const change = previous && previous.revenue > 0 ? ((point.revenue - previous.revenue) / previous.revenue) * 100 : null;
                  const isBest = point.revenue === bestRevenue && bestRevenue > 0;
                  return (
                    <tr key={point.key} className={TABLE_ROW}>
                      <td className={`${TD} whitespace-nowrap font-medium text-slate-900`}>
                        {point.label}
                        {isBest ? <StatusPill tone="brand" className="ml-2 h-5 font-medium">κορυφή</StatusPill> : null}
                      </td>
                      <td className={`${TD} text-right`}>{index < reversedTrend.length - 1 && point.revenue > 0 ? <DeltaBadge delta={change} /> : null}</td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={point.revenue} decimals={false} className="font-semibold text-slate-900" /></td>
                      <td className={`${TD} whitespace-nowrap text-right`}><Money value={point.profit} decimals={false} className={point.profit < 0 ? 'text-red-700' : 'text-slate-700'} /></td>
                      <td className={`${TD} text-right tabular-nums text-slate-600`}>{point.revenue > 0 ? `${formatDecimal(point.margin, 0)}%` : '—'}</td>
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
                    {trendTotals.revenue > 0 ? `${formatDecimal((trendTotals.profit / trendTotals.revenue) * 100, 0)}%` : '—'}
                  </td>
                  <td className={`${TD} text-right tabular-nums`}>{formatNumber(trendTotals.pieces)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </Panel>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:col-span-5 xl:flex xl:flex-col">
          <Panel title="Υλικά πωλήσεων" subtitle={periodLabel} isLoading={isLoading} hint={DASHBOARD_TERM_HINTS.materials}>
            <div className="grid grid-cols-2 gap-x-6 gap-y-4">
              <MiniStat
                label="Ασήμι πωληθέν"
                value={`${formatDecimal(totals?.silverWeightKg ?? 0, 3)} kg`}
                sub={<span>≈ <Money value={(totals?.silverWeightGrams ?? 0) * silverPrice} decimals={false} /></span>}
              />
              <MiniStat label="Πέτρες" value={`${formatNumber(finance?.resourceQuantities.stonePieces ?? 0)} τεμ.`} sub="από συνταγές αποσταλμένων" />
            </div>
            {finance ? (
              <div className="mt-4 grid grid-cols-3 gap-x-6 border-t border-slate-100 pt-4">
                {[
                  { label: 'Ασήμι', value: finance.costBreakdown.silver },
                  { label: 'Εργατικά', value: finance.costBreakdown.labor },
                  { label: 'Υλικά', value: finance.costBreakdown.materials },
                ].map((item) => {
                  const sum = finance.costBreakdown.silver + finance.costBreakdown.labor + finance.costBreakdown.materials;
                  return (
                    <MiniStat
                      key={item.label}
                      label={item.label}
                      value={`${sum > 0 ? formatDecimal((item.value / sum) * 100, 0) : 0}%`}
                      sub="του κόστους"
                    />
                  );
                })}
              </div>
            ) : null}
          </Panel>

          <Panel
            title="Ασήμι για παραγωγή"
            subtitle="Μόνο in-house είδη, χωρίς εισαγόμενα και εξαρτήματα"
            isLoading={isLoading}
          >
            <Segmented value={silverScope} onChange={onSilverScopeChange} options={SILVER_SCOPE_OPTIONS} ariaLabel="Εύρος παραγγελιών για ασήμι" />
            <div className="mt-4 flex items-end justify-between gap-3">
              <div>
                <p className="text-2xl font-semibold tracking-tight tabular-nums text-slate-900">
                  {formatDecimal(silverForProduction[silverScope] / 1000, 3)} <span className="text-sm font-medium text-slate-500">kg</span>
                </p>
                <p className="text-xs tabular-nums text-slate-500">{formatDecimal(silverForProduction[silverScope], 1)} g</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Αξία σε τρέχουσα τιμή</p>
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
              <span className="block text-base font-semibold text-slate-900">Οικονομική ανάλυση</span>
              <span className="mt-0.5 block text-sm text-slate-500">Τάσεις και πέρσι, ανάλυση ABC, χάρτης κερδοφορίας, πελάτες, παραστατικά</span>
            </span>
            <ArrowUpRight size={18} className="shrink-0 text-slate-400 transition-colors group-hover:text-slate-900" aria-hidden />
          </button>
        </div>
      </div>
      {!isLoading && finance && <ResourceQuantitiesPanel realized={finance.resourceQuantities} backlog={finance.backlogResourceQuantities} periodLabel={periodLabel} />}
    </div>
  );
});

// ═══ Παραγωγή & Αποθήκη ═══════════════════════════════════════════════════════

interface OperationsTabProps {
  batchesLoading: boolean;
  inventoryLoading: boolean;
  stageLoad: StageLoadRow[];
  healthScore: number;
  readyBatches: number;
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
  readyBatches,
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
      <KpiStrip label="Βασικά μεγέθη παραγωγής και αποθήκης">
        <KpiTile
          label="Σε παραγωγή"
          isLoading={batchesLoading}
          value={formatNumber(inProduction.pieces)}
          sub={<span>{formatNumber(inProduction.batches)} ενεργές παρτίδες · {formatNumber(readyBatches)} έτοιμες</span>}
          hint={DASHBOARD_TERM_HINTS.inProduction}
          onClick={() => onNavigate('production')}
        />
        <KpiTile
          label="Υγεία ροής"
          valueClassName={healthScore >= 80 ? undefined : healthScore >= 50 ? 'text-amber-700' : 'text-red-700'}
          isLoading={batchesLoading}
          value={`${formatNumber(healthScore)}%`}
          sub={<span>{formatNumber(delayed)} καθυστερ. · {formatNumber(onHold)} σε αναμονή</span>}
          hint={DASHBOARD_TERM_HINTS.productionPulse}
          onClick={() => onNavigate('production')}
        />
        <KpiTile
          label="Απόθεμα"
          isLoading={inventoryLoading}
          value={formatNumber(valuation.pieces)}
          sub={<span>{formatCount(valuation.skuCount, 'κωδικός', 'κωδικοί')} · {formatNumber(valuation.reserved)} δεσμευμένα</span>}
          onClick={() => onNavigate('inventory')}
        />
        <KpiTile
          label="Αξία αποθέματος"
          isLoading={inventoryLoading}
          value={<Money value={valuation.costValue} />}
          sub={<span>σε κόστος · χονδρική <Money value={valuation.wholesaleValue} decimals={false} /></span>}
          hint="Αξία κόστους των τεμαχίων στην αποθήκη. Η χονδρική αξία βασίζεται στις τρέχουσες τιμές πώλησης."
          onClick={() => onNavigate('inventory')}
        />
      </KpiStrip>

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
          title="Χαμηλό απόθεμα"
          subtitle={lowStock.totalLowStock > 0 ? `${formatCount(lowStock.totalLowStock, 'είδος', 'είδη')} στο ή κάτω από το σημείο αναπαραγγελίας` : 'Σημείο αναπαραγγελίας'}
          isLoading={inventoryLoading}
          hint={DASHBOARD_TERM_HINTS.inventoryRisk}
          action={{ label: 'Αποθήκη', onClick: () => onNavigate('inventory') }}
        >
          {lowStock.rows.length === 0 ? (
            <EmptyNote message="Κανένα είδος κάτω από το σημείο αναπαραγγελίας." icon={PackageCheck} />
          ) : (
            <StockTable
              rows={lowStock.rows.map((row) => ({
                key: `${row.label}`,
                label: row.label,
                category: productBySku.get(row.sku)?.category,
                primary: row.stock,
                status: row.stock <= 0 ? 'Εξαντλήθηκε' : 'Αναπαραγγελία',
                critical: row.stock <= 0,
              }))}
              primaryLabel="Διαθ."
              more={lowStock.totalLowStock - lowStock.rows.length}
            />
          )}
        </Panel>
        <Panel
          title="Ζήτηση πάνω από διαθέσιμο"
          subtitle={demandPressure.totalPressure > 0 ? `${formatNumber(demandPressure.totalPressure)} είδη θα καλυφθούν από παραγωγή` : 'Ανοιχτές παραγγελίες έναντι αποθέματος'}
          isLoading={inventoryLoading}
          hint={DASHBOARD_TERM_HINTS.demandPressure}
          action={{ label: 'Αποθήκη', onClick: () => onNavigate('inventory') }}
        >
          {demandPressure.rows.length === 0 ? (
            <EmptyNote message="Η ζήτηση καλύπτεται από το διαθέσιμο απόθεμα." icon={PackageCheck} />
          ) : (
            <StockTable
              rows={demandPressure.rows.map((row) => ({
                key: row.label,
                label: row.label,
                category: productBySku.get(row.sku)?.category,
                primary: row.gap,
                status: `${formatNumber(row.demand)} ζήτ. / ${formatNumber(row.stock)} διαθ.`,
                critical: false,
              }))}
              primaryLabel="Έλλειμμα"
              more={demandPressure.totalPressure - demandPressure.rows.length}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <Panel
          title="Απόθεμα υψηλής αξίας"
          subtitle="Κωδικοί με τη μεγαλύτερη δεσμευμένη αξία κόστους"
          isLoading={inventoryLoading}
          className="xl:col-span-7"
        >
          {valuation.topValue.length === 0 ? (
            <EmptyNote message="Δεν βρέθηκε απόθεμα." icon={Package} />
          ) : (
            <BarList
              showShare={false}
              formatValue={(value) => `${formatNumber(value)} τεμ.`}
              rows={valuation.topValue.map((row) => ({
                key: row.sku,
                label: <span><span className="font-mono">{row.sku}</span> <span className="text-slate-500">· {row.category}</span></span>,
                value: row.qty,
                secondary: <Money value={row.value} decimals={false} />,
              }))}
            />
          )}
        </Panel>
        <Panel title="Σύνθεση αποθέματος" subtitle="Αξία και δυνητικό περιθώριο" isLoading={inventoryLoading} className="xl:col-span-5">
          <div className="grid grid-cols-2 gap-x-6 gap-y-5">
            <MiniStat label="Αξία κόστους" value={<Money value={valuation.costValue} decimals={false} />} />
            <MiniStat label="Αξία χονδρικής" value={<Money value={valuation.wholesaleValue} decimals={false} />} />
            <MiniStat label="Δυνητικό περιθώριο" value={<Money value={valuation.potentialMargin} decimals={false} />} sub={`${formatDecimal(valuation.marginPercent, 1)}%`} valueClassName={valuation.potentialMargin < 0 ? 'text-red-700' : 'text-emerald-700'} />
            <MiniStat label="Ασήμι σε απόθεμα" value={`${formatDecimal(valuation.silverGrams / 1000, 2)} kg`} sub={`${formatNumber(valuation.incoming)} τεμ. αναμένονται`} />
          </div>
        </Panel>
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
            <th className={TH}>Είδος</th>
            <th className={`${TH} text-right`}>{primaryLabel}</th>
            <th className={`${TH} text-right`}>Κατάσταση</th>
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
