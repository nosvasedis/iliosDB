import { formatCount, formatNumber } from '../../utils/numberFormat';
import React, { useMemo, useState } from 'react';
import { BarChart3, ChevronDown, Printer } from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Product } from '../../types';
import { formatCurrency, formatDecimal } from '../../utils/pricingEngine';
import { FinancePeriodMode } from '../../utils/financeAnalytics';
import { useFinanceAnalytics } from '../../hooks/api/useFinanceAnalytics';
import SpecialCreationNote from '../SpecialCreationNote';
import FinancePeriodSelector from '../FinancePeriodSelector';
import MobileScreenHeader from './MobileScreenHeader';
import IliosLoader from '../ui/IliosLoader';
import ResourceQuantitiesPanel from '../finance/ResourceQuantitiesPanel';
import { AXIS_TICK, CHART } from '../dashboard/DashboardKit';
import PageErrorState from '../ui/PageErrorState';
import { Button, MetricStrip, StatusPill } from '../ui/kit';

interface Props {
  products: Product[];
  onPrint?: (stats: any) => void;
}

/** One subject in one frame: heading, then rows with dividers. */
function Section({ title, description, action, children }: { title: string; description?: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="flex min-h-12 items-center justify-between gap-3 border-b border-slate-100 px-4 py-2">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          {description ? <p className="text-xs text-slate-500">{description}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const Note = ({ text }: { text: string }) => <p className="px-4 py-8 text-center text-sm text-slate-500">{text}</p>;

/** Name with its amount on the right; everything else in one quiet line below. */
function Row({ rank, name, amount, detail, children }: { rank?: number; name: React.ReactNode; amount: string; detail: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex gap-3 px-4 py-2.5">
      {rank !== undefined ? <span className="w-4 shrink-0 text-sm tabular-nums leading-6 text-slate-500">{formatNumber(rank)}</span> : null}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-3">
          <p className="min-w-0 wrap-break-word text-sm font-semibold leading-6 text-slate-900">{name}</p>
          <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{amount}</p>
        </div>
        {children}
        <p className="text-xs tabular-nums text-slate-500">{detail}</p>
      </div>
    </div>
  );
}

const SHORT_LIST = 5;

interface BreakdownRow { id: string; name: string; quantity: number; revenue: number; profit: number }

/** The first rows, the rest on request: a list that scrolls inside the page is hard to use with a thumb. */
function BreakdownList({ rows, empty }: { rows: BreakdownRow[]; empty: string }) {
  const [showAll, setShowAll] = useState(false);
  if (rows.length === 0) return <Note text={empty} />;
  return (
    <div className="divide-y divide-slate-100">
      {(showAll ? rows : rows.slice(0, SHORT_LIST)).map((row) => (
        <Row
          key={row.id}
          name={row.name}
          amount={formatCurrency(row.revenue)}
          detail={`${formatNumber(row.quantity)} τεμ. · Κέρδος ${formatCurrency(row.profit)}`}
        />
      ))}
      {rows.length > SHORT_LIST ? (
        <button type="button" aria-expanded={showAll} onClick={() => setShowAll((value) => !value)} className="flex h-11 w-full items-center justify-center text-sm font-semibold text-slate-600 active:bg-slate-50">
          {showAll ? 'Λιγότερα' : `Εμφάνιση όλων (${formatNumber(rows.length)})`}
        </button>
      ) : null}
    </div>
  );
}

export default function MobileAnalytics({ products, onPrint }: Props) {
  const [periodMode, setPeriodMode] = useState<FinancePeriodMode>('current_year');
  const [categoryDetail, setCategoryDetail] = useState(false);
  const [legalReconciliationOpen, setLegalReconciliationOpen] = useState(false);
  const { analytics: stats, isLoading, isError, error, refetch } = useFinanceAnalytics({
    products,
    period: { mode: periodMode },
  });

  const topProducts = useMemo(() => (stats?.topProducts || []).slice(0, 5), [stats]);
  const topCollections = useMemo(() => (stats?.topCollections || []), [stats]);
  const topCustomers = useMemo(() => (stats?.topCustomers || []).slice(0, 5), [stats]);
  const salesTrend = useMemo(() => (stats?.timeChartData || []).slice(-6), [stats]);

  const handlePrint = () => {
    if (!stats) return;
    onPrint?.({ ...stats, title: `Οικονομική Αναφορά - ${stats.period.label}` });
  };

  if (isError && !stats) {
    return (
      <div className="min-h-full bg-slate-50">
        <MobileScreenHeader icon={BarChart3} title="Οικονομικά" />
        <div className="px-4 pt-4">
          <PageErrorState
            message="Δεν φορτώθηκαν τα οικονομικά στοιχεία."
            detail={(error as Error)?.message || 'Δοκιμάστε ξανά σε λίγο.'}
            onRetry={() => refetch()}
          />
        </div>
      </div>
    );
  }

  if (isLoading || !stats) {
    return <IliosLoader withHeader variant="section" detail="Οικονομικά" />;
  }

  return (
    <div className="min-h-full bg-slate-50 pb-6">
      <MobileScreenHeader
        icon={BarChart3}
        title="Οικονομικά"
        subtitle={`Περίοδος: ${stats.period.label}`}
        right={<Button icon={Printer} onClick={handlePrint} className="h-11">PDF</Button>}
      />

      <div className="space-y-5 px-4 pt-3">
        <div className="[&_button]:h-9">
          <FinancePeriodSelector value={periodMode} onChange={setPeriodMode} />
        </div>

        <MetricStrip
          label="Βασικά μεγέθη"
          items={[
            { id: 'revenue', label: stats.labels.realizedRevenue, value: formatCurrency(stats.totals.realizedNet), hint: `${formatNumber(stats.totals.shippedPieces)} τεμ. απεστάλησαν · χωρίς ΦΠΑ` },
            { id: 'profit', label: stats.labels.grossProfit, value: formatCurrency(stats.totals.estimatedProfit), hint: `Περιθώριο ${formatDecimal(stats.totals.margin, 1)}%`, tone: stats.totals.estimatedProfit < 0 ? 'danger' : 'neutral' },
            { id: 'backlog', label: stats.labels.backlogValue, value: formatCurrency(stats.totals.backlogNet), hint: `${formatNumber(stats.totals.backlogPieces)} τεμ. δεν έχουν φύγει` },
            { id: 'discount', label: stats.labels.discount, value: formatCurrency(stats.totals.discount), hint: 'Αφαιρέθηκε πριν τον ΦΠΑ' },
            { id: 'vat', label: stats.labels.vat, value: formatCurrency(stats.totals.vat), hint: `Μικτή αξία ${formatCurrency(stats.totals.realizedGross)}` },
          ]}
        />

        <Section
          title="Πορεία εσόδων και κέρδους"
          description="Με βάση τις αποστολές"
        >
          {salesTrend.length > 0 ? (
            <div className="px-2 pb-3 pt-3">
              <div className="mb-1 flex gap-4 px-2 text-xs text-slate-600">
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART.revenue }} aria-hidden /> Έσοδα</span>
                <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: CHART.profit }} aria-hidden /> Κέρδος</span>
              </div>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={salesTrend} margin={{ top: 8, right: 12, left: 12, bottom: 0 }}>
                    <CartesianGrid vertical={false} stroke={CHART.grid} />
                    <XAxis dataKey="name" tick={AXIS_TICK} stroke={CHART.grid} tickLine={false} />
                    <YAxis hide />
                    <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: 10, border: '1px solid #dfe3d9', fontSize: 12 }} />
                    <Area type="monotone" dataKey="revenue" stroke={CHART.revenue} strokeWidth={2} fill={CHART.revenue} fillOpacity={0.07} name="Έσοδα" />
                    <Area type="monotone" dataKey="profit" stroke={CHART.profit} strokeWidth={2} fill={CHART.profit} fillOpacity={0.1} name="Κέρδος" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : <Note text="Δεν υπάρχουν αποστολές για την επιλεγμένη περίοδο." />}
        </Section>

        <Section title="Πιο δυνατά προϊόντα">
          {topProducts.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {topProducts.map((product, index) => (
                <Row
                  key={product.key}
                  rank={index + 1}
                  name={<span className="font-mono">{product.sku}</span>}
                  amount={formatCurrency(product.revenue)}
                  detail={`${formatNumber(product.quantity)} τεμ. · Κέρδος ${formatCurrency(product.profit)}`}
                >
                  <SpecialCreationNote sku={product.sku} note={product.itemNote} compact className="mt-1" />
                </Row>
              ))}
            </div>
          ) : <Note text="Δεν υπάρχουν προϊόντα με πραγματοποιημένα έσοδα." />}
        </Section>

        <Section title="Καλύτεροι πελάτες">
          {topCustomers.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {topCustomers.map((customer, index) => (
                <Row
                  key={`${customer.name}-${index}`}
                  rank={index + 1}
                  name={customer.name}
                  amount={formatCurrency(customer.revenue)}
                  detail={formatCount(customer.orders, 'παραγγελία', 'παραγγελίες')}
                />
              ))}
            </div>
          ) : <Note text="Δεν υπάρχουν αρκετά στοιχεία πελατών για κατάταξη." />}
        </Section>

        <Section
          title="Κατηγορίες SKU"
          description={categoryDetail ? 'Ανά αναλυτική κατηγορία' : 'Ανά κύρια κατηγορία'}
          action={(
            <Button aria-pressed={categoryDetail} onClick={() => setCategoryDetail(value => !value)} className="h-11 px-3!">
              {categoryDetail ? 'Κύριες' : 'Αναλυτικά'}
            </Button>
          )}
        >
          <BreakdownList
            rows={(categoryDetail ? stats.subcategoryChartData : stats.categoryChartData).map((row) => ({ ...row, id: row.name }))}
            empty="Δεν υπάρχουν πωλήσεις για την περίοδο."
          />
        </Section>

        <Section title="Θέματα">
          <BreakdownList rows={stats.themeChartData.map((row) => ({ ...row, id: row.name }))} empty="Δεν υπάρχουν πωλήσεις για την περίοδο." />
        </Section>

        <Section title="Συλλογές που ξεχώρισαν" description="Τα είδη χωρίς συλλογή εμφανίζονται ανά φύλο και αναλυτική κατηγορία.">
          <BreakdownList rows={topCollections.map((row) => ({ ...row, id: row.key || String(row.id) }))} empty="Δεν υπάρχουν πωλήσεις για την περίοδο." />
        </Section>

        <ResourceQuantitiesPanel realized={stats.resourceQuantities} backlog={stats.backlogResourceQuantities} periodLabel={stats.period.label} />

        <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <button
            type="button"
            onClick={() => setLegalReconciliationOpen((open) => !open)}
            aria-expanded={legalReconciliationOpen}
            className="flex min-h-13 w-full items-center justify-between gap-3 px-4 text-left active:bg-slate-50"
          >
            <h2 className="text-base font-semibold text-slate-900">Συμφωνία με παραστατικά</h2>
            <ChevronDown size={18} className={`shrink-0 text-slate-500 transition-transform ${legalReconciliationOpen ? 'rotate-180' : ''}`} aria-hidden />
          </button>
          {legalReconciliationOpen && (
            <dl className="divide-y divide-slate-100 border-t border-slate-100 px-4 text-sm">
              {[
                ['Καθαρά', formatCurrency(stats.legal.issuedNet)],
                ['ΦΠΑ', formatCurrency(stats.legal.issuedVat)],
                ['Πλήθος', formatNumber(stats.legal.issuedCount)],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between py-2.5">
                  <dt className="text-slate-600">{label}</dt>
                  <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
                </div>
              ))}
              <div className="flex items-center justify-between py-2.5">
                <dt className="text-slate-600">Διαφορά</dt>
                <dd><StatusPill tone={Math.abs(stats.legal.netGap) < 0.01 ? 'success' : 'warning'} className="tabular-nums">{formatCurrency(stats.legal.netGap)}</StatusPill></dd>
              </div>
            </dl>
          )}
        </section>
      </div>
    </div>
  );
}
