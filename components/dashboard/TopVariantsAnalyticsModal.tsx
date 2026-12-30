import ProductPhoto from '../products/ProductPhoto';
import SkuSearchHint, { SKU_SEARCH_EXAMPLE } from '../SkuSearchHint';
import { parseSkuTraits } from '../../utils/skuTraits';
import { isSkuQueryReady } from '../../utils/skuSearchMatch';
import { convertToCSV, downloadFile } from '../../utils/exportUtils';
import Spinner from '../ui/Spinner';
import { getProductCategoryBreadcrumb } from '../../utils/productCategories';
import { productThemeLabel, type ProductTheme } from '../../features/products/productThemes';
import { formatDecimal, formatNumber } from '../../utils/numberFormat';
import React, { memo, useMemo, useState, useCallback, useRef, useDeferredValue, useTransition, useEffect } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  Search,
  Copy,
  Download,
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ImageIcon,
  Gift,
  } from 'lucide-react';
import { Gender, Order, Product, UserProfile } from '../../types';
import { resolveImageUrl } from '../../lib/supabase';
import { formatCurrency, splitSkuComponents } from '../../utils/pricingEngine';
import { FinanceLineEvent, FinancePeriodMode } from '../../utils/financeAnalytics';
import SkuColorizedText from '../SkuColorizedText';
import { Button, SearchField, SegmentedControl } from '../ui/kit';
import { EmptyNote } from './DashboardKit';
import SpecialCreationNote from '../SpecialCreationNote';
import SkuVariantDetailPanel from './SkuVariantDetailPanel';
import SkuModalFiltersPanel from './SkuModalFiltersPanel';
import OrionDesignRankList from './OrionDesignRankList';
import {
  ModalDetailSkeleton,
  ModalListSkeleton,
  SkuModalShell,
  useDeferredModalMount,
} from './SkuModalSkeleton';
import {
  type EnrichedVariantAnalyticsRow,
  type VariantAnalyticsSort,
} from '../../features/dashboard/dashboardAnalysisViewModels';
import {
  buildSkuTraitDetail,
  buildSkuVariantDetail,
  buildSkuVariantDetailFromSelection,
  type SkuVariantDetail,
} from '../../features/dashboard/skuVariantAnalytics';
import {
  buildOrderMetaIndex,
  buildFilterFacets,
  buildSlimEnrichedRowsFromEvents,
  countActiveSkuModalFilters,
  createEmptySkuModalFilters,
  describeNegativeProfit,
  filterFinanceEventsForModal,
  applyOrderMetaToFinanceEvents,
  formatVariantMargin,
  type SkuModalFilterSelection,
} from '../../features/dashboard/skuModalFilters';
import {
  aggregateOrionDesignRankings,
  filterEventsForOrionDesign,
  ORION_TYPE_CHIPS,
  parseOrionDesignFromSku,
  shouldShowOrionDesignView,
  type OrionJewelleryType,
} from '../../features/dashboard/orionDesignAnalytics';
import { buildSkuSalesPrintData, describeSkuModalFilters } from '../../features/dashboard/skuSalesPrint';
import { variantRankingKey } from '../../utils/financeLineSku';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { useCollections } from '../../hooks/api/useCollections';
import { useMolds } from '../../hooks/api/useMolds';
import { usePrint } from '../PrintContext';

const SORT_OPTIONS: { id: VariantAnalyticsSort; label: string }[] = [
  { id: 'quantity', label: 'Τεμάχια' },
  { id: 'revenue', label: 'Έσοδα' },
  { id: 'profit', label: 'Κέρδος' },
  { id: 'margin', label: 'Μένουν στα 100 €' },
];

/** Quantity, revenue, profit, margin: shared by the column heads and every row. */
const METRIC_GRID = 'grid-cols-[2.75rem_5.25rem_5.25rem_3.25rem]';

/** Estimated virtual row slot — rows are measured. */
const ROW_HEIGHT = 78;

function metricValue(row: Pick<EnrichedVariantAnalyticsRow, 'quantity' | 'revenue' | 'profit' | 'margin'>, sort: VariantAnalyticsSort): number {
  if (sort === 'revenue') return row.revenue;
  if (sort === 'profit') return row.profit;
  if (sort === 'margin') return row.margin;
  return row.quantity;
}

interface Props {
  realizedEvents: FinanceLineEvent[];
  backlogEvents: FinanceLineEvent[];
  products: Product[];
  orders: Order[];
  sellers?: UserProfile[];
  periodLabel: string;
  periodMode: FinancePeriodMode;
  onPeriodChange: (mode: FinancePeriodMode) => void;
  onClose: () => void;
  onOpenRegistry?: () => void;
}

const VariantListRow = memo(function VariantListRow({
  row,
  share,
  sort,
  isSelected,
  isCopied,
  onSelect,
  onCopy,
}: {
  row: EnrichedVariantAnalyticsRow;
  /** 0–100: this row's sort metric relative to the leader */
  share: number;
  sort: VariantAnalyticsSort;
  isSelected: boolean;
  isCopied: boolean;
  onSelect: () => void;
  onCopy: () => void;
}) {
  const src = resolveImageUrl(row.image);
  const profitNote = describeNegativeProfit(row);
  const marginLabel = formatVariantMargin(row);
  const negative = row.profit < 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`group relative w-full border-b border-slate-100 px-4 py-2.5 text-left transition-colors ${
        isSelected ? 'bg-laurel-50' : 'bg-white hover:bg-slate-50'
      }`}
    >
      {isSelected ? <span className="absolute inset-y-0 left-0 w-0.5 bg-laurel-500" aria-hidden /> : null}
      <div className="flex items-center gap-3">
        <span className="w-6 shrink-0 text-right text-xs tabular-nums text-slate-500">{formatNumber(row.rank)}</span>

        <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-slate-100">
          {src ? (
            <ProductPhoto sku={row.sku} src={src} alt={row.sku} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <div className="flex h-full w-full items-center justify-center text-slate-400">
              <ImageIcon size={18} />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <SkuColorizedText sku={row.sku} suffix={row.variantSuffix} gender={row.gender} className="truncate text-sm" />
            <span
              role="button"
              tabIndex={0}
              title="Αντιγραφή κωδικού"
              onClick={(e) => { e.stopPropagation(); onCopy(); }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onCopy(); }
              }}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition-opacity hover:bg-slate-200/60 hover:text-slate-700 ${
                isCopied ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
              }`}
            >
              {isCopied ? <Check size={12} className="text-emerald-600" /> : <Copy size={12} />}
            </span>
          </div>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span className="truncate">{getProductCategoryBreadcrumb(row.category)}</span>
            {(row.giftQuantity ?? 0) > 0 && (
              <span className="inline-flex items-center gap-0.5 font-medium text-slate-700" title="Δώρα με τιμή 0€">
                <Gift size={12} aria-hidden />
                {formatNumber(row.giftQuantity)} δώρο
              </span>
            )}
          </div>
          <SpecialCreationNote sku={row.sku} note={row.itemNote} compact className="mt-1" />
          <div className="mt-1.5 h-1 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <div
              className={`h-full rounded-full ${sort === 'profit' && negative ? 'bg-red-600' : 'bg-slate-500'}`}
              style={{ width: `${Math.max(2, share)}%` }}
            />
          </div>
        </div>

        <div className={`hidden shrink-0 items-center gap-2 text-right sm:grid ${METRIC_GRID}`}>
          <Metric label="Τεμ." value={formatNumber(row.quantity)} active={sort === 'quantity'} />
          <Metric label="Έσοδα" value={formatCurrency(row.revenue)} active={sort === 'revenue'} />
          <Metric label="Κέρδος" value={formatCurrency(row.profit)} active={sort === 'profit'} tone={negative ? 'negative' : undefined} title={profitNote ?? undefined} />
          <Metric label="Στα 100 €" value={marginLabel} active={sort === 'margin'} title={profitNote ?? undefined} />
        </div>
      </div>

      <div className="mt-2 grid grid-cols-4 gap-2 sm:hidden">
        <Metric label="Τεμ." value={formatNumber(row.quantity)} active={sort === 'quantity'} labelled />
        <Metric label="Έσοδα" value={formatCurrency(row.revenue)} active={sort === 'revenue'} labelled />
        <Metric label="Κέρδος" value={formatCurrency(row.profit)} active={sort === 'profit'} tone={negative ? 'negative' : undefined} labelled />
        <Metric label="Στα 100 €" value={marginLabel} active={sort === 'margin'} labelled />
      </div>
    </button>
  );
});

function Metric({
  label,
  value,
  active,
  tone,
  title,
  labelled = false,
}: {
  label: string;
  value: string;
  active: boolean;
  tone?: 'negative';
  title?: string;
  /** Phones have no column heads, so each figure carries its own label. */
  labelled?: boolean;
}) {
  return (
    <div title={title}>
      {labelled ? <p className="text-[11px] text-slate-500">{label}</p> : <span className="sr-only">{label} </span>}
      <p
        className={`truncate text-xs tabular-nums ${
          tone === 'negative' ? 'font-semibold text-red-700' : active ? 'font-semibold text-slate-900' : 'text-slate-600'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function SummaryStat({ label, value, tone = 'default' }: { label: string; value: string; tone?: 'default' | 'positive' | 'negative' }) {
  return (
    <div className="min-w-0 px-5 py-2.5">
      <p className="truncate text-xs text-slate-500">{label}</p>
      <p
        className={`truncate text-lg font-semibold tabular-nums ${
          tone === 'negative' ? 'text-red-700' : tone === 'positive' ? 'text-emerald-700' : 'text-slate-900'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function TopVariantsModalBody({
  realizedEvents,
  backlogEvents,
  products,
  orders,
  sellers,
  periodLabel,
  onOpenRegistry,
  onPrintReady,
}: Omit<Props, 'onClose' | 'periodMode' | 'onPeriodChange'> & { onPrintReady: (handler: () => void) => void }) {
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);
  const [sort, setSort] = useState<VariantAnalyticsSort>('quantity');
  const [copiedSku, setCopiedSku] = useState<string | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [filters, setFilters] = useState<SkuModalFilterSelection>(createEmptySkuModalFilters);
  const deferredFilters = useDeferredValue(filters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [isPending, startTransition] = useTransition();
  /** Below `lg` the list and the detail share the screen one at a time. */
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list');
  const listParentRef = useRef<HTMLDivElement>(null);

  const collectionsQuery = useCollections();
  const moldsQuery = useMolds();
  const { setSkuSalesPrintData } = usePrint();
  const collections = collectionsQuery.data || [];
  const molds = moldsQuery.data || [];

  const [jewelleryTypes, setJewelleryTypes] = useState<Set<OrionJewelleryType>>(new Set());
  const [forceSkuList, setForceSkuList] = useState(false);
  const [selectedDesignNo, setSelectedDesignNo] = useState<number | null>(null);

  const orderMeta = useMemo(() => buildOrderMetaIndex(orders, sellers), [orders, sellers]);
  const productsMap = useMemo(() => new Map(products.map((p) => [p.sku, p])), [products]);

  const realizedWithOrderMeta = useMemo(
    () => applyOrderMetaToFinanceEvents(realizedEvents, orderMeta),
    [realizedEvents, orderMeta],
  );

  const facets = useMemo(
    () => buildFilterFacets(realizedWithOrderMeta, orderMeta, products),
    [realizedWithOrderMeta, orderMeta, products],
  );

  const filteredRealized = useMemo(
    () => filterFinanceEventsForModal(realizedEvents, deferredFilters, orderMeta, products),
    [realizedEvents, deferredFilters, orderMeta, products],
  );

  const filteredBacklog = useMemo(
    () => filterFinanceEventsForModal(backlogEvents, deferredFilters, orderMeta, products),
    [backlogEvents, deferredFilters, orderMeta, products],
  );

  const orionEligible = shouldShowOrionDesignView(deferredFilters, filteredRealized, collections);

  useEffect(() => {
    if (!orionEligible) {
      setSelectedDesignNo(null);
      setForceSkuList(false);
      setJewelleryTypes(new Set());
    }
  }, [orionEligible]);

  const typeFilteredRealized = useMemo(() => {
    if (!orionEligible || jewelleryTypes.size === 0) return filteredRealized;
    return filteredRealized.filter((event) => {
      const parsed = parseOrionDesignFromSku(event.sku);
      return parsed ? jewelleryTypes.has(parsed.type) : false;
    });
  }, [filteredRealized, jewelleryTypes, orionEligible]);

  const typeFilteredBacklog = useMemo(() => {
    if (!orionEligible || jewelleryTypes.size === 0) return filteredBacklog;
    return filteredBacklog.filter((event) => {
      const parsed = parseOrionDesignFromSku(event.sku);
      return parsed ? jewelleryTypes.has(parsed.type) : false;
    });
  }, [filteredBacklog, jewelleryTypes, orionEligible]);

  const listRealized = useMemo(
    () => (selectedDesignNo == null ? typeFilteredRealized : filterEventsForOrionDesign(typeFilteredRealized, selectedDesignNo)),
    [selectedDesignNo, typeFilteredRealized],
  );
  const listBacklog = useMemo(
    () => (selectedDesignNo == null ? typeFilteredBacklog : filterEventsForOrionDesign(typeFilteredBacklog, selectedDesignNo)),
    [selectedDesignNo, typeFilteredBacklog],
  );

  const designRankings = useMemo(
    () => aggregateOrionDesignRankings(typeFilteredRealized, products, molds, jewelleryTypes, sort),
    [typeFilteredRealized, products, molds, jewelleryTypes, sort],
  );

  const traits = useMemo(() => parseSkuTraits(deferredQuery), [deferredQuery]);
  const showDesigns = !traits && orionEligible && !forceSkuList && selectedDesignNo == null;
  const selectedDesign = selectedDesignNo == null
    ? null
    : designRankings.find((row) => row.designNo === selectedDesignNo) || null;

  const displayed = useMemo(
    () => buildSlimEnrichedRowsFromEvents(listRealized, products, sort, deferredQuery),
    [listRealized, products, sort, deferredQuery],
  );

  const selectedRow = useMemo(
    () => (selectedKey ? displayed.find((r) => r.key === selectedKey) : null),
    [displayed, selectedKey],
  );

  const inspectDetail = useMemo((): SkuVariantDetail | null => {
    const q = deferredQuery.trim();
    if (traits && !selectedRow) return buildSkuTraitDetail(listRealized, listBacklog, q);
    if (!traits && q.length >= 2) {
      return buildSkuVariantDetail({ realized: listRealized, backlog: listBacklog, query: q });
    }
    if (selectedRow) {
      return buildSkuVariantDetailFromSelection({
        realized: listRealized,
        backlog: listBacklog,
        sku: selectedRow.sku,
        variantSuffix: selectedRow.variantSuffix,
        itemNote: selectedRow.itemNote,
        matchItemNote: isSpecialCreationSku(selectedRow.sku),
        isMasterAggregate: false,
      });
    }
    return null;
  }, [deferredQuery, traits, selectedRow, listRealized, listBacklog]);

  const inspectProduct = inspectDetail ? productsMap.get(inspectDetail.sku) : undefined;

  const virtualizer = useVirtualizer({
    count: showDesigns ? 0 : displayed.length,
    getScrollElement: () => listParentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 5,
  });

  const handleCopy = useCallback(async (fullSku: string) => {
    try {
      await navigator.clipboard.writeText(fullSku);
      setCopiedSku(fullSku);
      window.setTimeout(() => setCopiedSku((c) => (c === fullSku ? null : c)), 1600);
    } catch { /* clipboard unavailable */ }
  }, []);

  const handleSelectRow = useCallback((row: EnrichedVariantAnalyticsRow) => {
    startTransition(() => {
      setSelectedKey(row.key);
      // A finish or stone search keeps its list, so the next row is one click away.
      setQuery((current) => (parseSkuTraits(current) ? current : ''));
    });
    setMobileView('detail');
  }, []);

  const metricMax = useMemo(
    () => Math.max(0.0001, ...displayed.map((row) => Math.abs(metricValue(row, sort)))),
    [displayed, sort],
  );

  const summary = useMemo(() => {
    const source = showDesigns ? designRankings : displayed;
    const totals = source.reduce(
      (acc, row) => ({ quantity: acc.quantity + row.quantity, revenue: acc.revenue + row.revenue, profit: acc.profit + row.profit }),
      { quantity: 0, revenue: 0, profit: 0 },
    );
    return { ...totals, count: source.length, margin: totals.revenue > 0 ? (totals.profit / totals.revenue) * 100 : 0 };
  }, [designRankings, displayed, showDesigns]);

  const handleSelectVariant = useCallback((variantSuffix: string, itemNote?: string | null) => {
    if (!inspectDetail) return;
    startTransition(() => {
      setSelectedKey(variantRankingKey(inspectDetail.sku, variantSuffix, itemNote));
      setQuery('');
    });
  }, [inspectDetail]);

  const previewComponents = useMemo(() => {
    const q = query.trim().toUpperCase();
    if (!q) return { master: '', suffix: '' };
    return splitSkuComponents(q);
  }, [query]);

  const isStale = isPending || deferredQuery !== query || deferredFilters !== filters;

  const handleToggleJewelleryType = useCallback((type: OrionJewelleryType) => {
    setJewelleryTypes((prev) => {
      const current = prev.size === 0 ? new Set(ORION_TYPE_CHIPS.map((chip) => chip.id)) : new Set(prev);
      if (current.has(type)) current.delete(type);
      else current.add(type);
      if (current.size === 0 || current.size === ORION_TYPE_CHIPS.length) return new Set();
      return current;
    });
  }, []);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (deferredFilters.collections.size > 0) {
      const names = facets.collections
        .filter((item) => deferredFilters.collections.has(item.key || (item.id == null ? 'none' : String(item.id))))
        .map((item) => item.name);
      if (names.length) parts.push(`Συλλογή: ${names.join(', ')}`);
    }
    if (deferredFilters.themes?.size) parts.push(`Θέμα: ${[...deferredFilters.themes].map(theme => productThemeLabel(theme as ProductTheme)).join(', ')}`);
    if (jewelleryTypes.size > 0) {
      parts.push(ORION_TYPE_CHIPS.filter((chip) => jewelleryTypes.has(chip.id)).map((chip) => chip.label).join(', '));
    }
    if (selectedDesign) parts.push(`Παράσταση ${selectedDesign.displayName}`);
    if (deferredFilters.categories.size > 0) parts.push(`Κατηγορία: ${[...deferredFilters.categories].join(', ')}`);
    if (deferredFilters.customers.size > 0) parts.push(`${deferredFilters.customers.size} πελάτες`);
    if (deferredFilters.sellers.size > 0) parts.push(`${deferredFilters.sellers.size} πλασιέ`);
    if (traits) parts.unshift(traits.label);
    if (countActiveSkuModalFilters(deferredFilters) === 0 && parts.length === 0) {
      return describeSkuModalFilters([]);
    }
    return describeSkuModalFilters(parts);
  }, [deferredFilters, facets.collections, jewelleryTypes, selectedDesign, traits]);

  const handlePrint = useCallback(() => {
    const sortLabel = SORT_OPTIONS.find((option) => option.id === sort)?.label || 'Τεμάχια';
    const skuRows = displayed.map((row) => ({
      rank: row.rank,
      sku: row.sku,
      variantSuffix: row.variantSuffix,
      name: '',
      quantity: row.quantity,
      revenue: row.revenue,
      profit: row.profit,
    }));
    const designRows = designRankings.map((row) => ({
      rank: row.rank,
      sku: row.label,
      variantSuffix: '',
      name: row.name,
      quantity: row.quantity,
      revenue: row.revenue,
      profit: row.profit,
    }));
    const activeRows = showDesigns ? designRows : skuRows;
    const kpis = activeRows.reduce(
      (acc, row) => {
        acc.quantity += row.quantity;
        acc.revenue += row.revenue;
        acc.profit += row.profit;
        return acc;
      },
      { quantity: 0, revenue: 0, profit: 0, skuCount: activeRows.length },
    );
    setSkuSalesPrintData(buildSkuSalesPrintData({
      periodLabel,
      sortLabel,
      filterSummary,
      view: showDesigns ? 'designs' : 'skus',
      kpis,
      skuRows,
      designRows,
    }));
  }, [designRankings, displayed, filterSummary, periodLabel, setSkuSalesPrintData, showDesigns, sort]);

  const handleExport = () => {
    const rows = showDesigns
      ? designRankings.map((row) => ({ '#': row.rank, 'Παράσταση': row.name || row.label, 'Τεμάχια': row.quantity, 'Έσοδα (€)': row.revenue.toFixed(2), 'Κέρδος (€)': row.profit.toFixed(2) }))
      : displayed.map((row) => ({
        '#': row.rank,
        'Κωδικός': row.fullSku,
        'Βασικός κωδικός': row.sku,
        'Φινίρισμα': isSpecialCreationSku(row.sku) ? '' : row.finishName,
        'Πέτρα': row.stoneName,
        'Είδος': row.category,
        'Τεμάχια': row.quantity,
        'Έσοδα (€)': row.revenue.toFixed(2),
        'Κέρδος (€)': row.profit.toFixed(2),
        'Μένουν στα 100 €': row.margin.toFixed(1),
      }));
    const name = ['pwliseis', traits ? deferredQuery.trim() : '', periodLabel].filter(Boolean).join('-').replace(/[\s/\\]+/g, '-').toLowerCase();
    downloadFile(`\uFEFF${convertToCSV(rows)}`, `${name}.csv`, 'text/csv;charset=utf-8');
  };

  useEffect(() => {
    onPrintReady(handlePrint);
  }, [handlePrint, onPrintReady]);

  const sortLabel = SORT_OPTIONS.find((option) => option.id === sort)?.label ?? 'Τεμάχια';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="grid shrink-0 grid-cols-2 divide-x divide-y divide-slate-100 border-b border-slate-200 bg-white sm:grid-cols-5 sm:divide-y-0">
        <SummaryStat label={showDesigns ? 'Παραστάσεις' : 'Παραλλαγές'} value={formatNumber(summary.count)} />
        <SummaryStat label="Τεμάχια" value={formatNumber(summary.quantity)} />
        <SummaryStat label="Έσοδα" value={formatCurrency(summary.revenue)} />
        <SummaryStat label="Κέρδος" value={formatCurrency(summary.profit)} tone={summary.profit < 0 ? 'negative' : 'positive'} />
        <div className="col-span-2 sm:col-span-1">
          <SummaryStat label="Μένουν στα 100 €" value={summary.revenue > 0 ? `${formatDecimal(summary.margin, 0)} €` : '—'} />
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <section
          className={`min-h-0 min-w-0 flex-1 flex-col border-slate-200 lg:flex lg:max-w-[52%] lg:border-r ${
            mobileView === 'list' ? 'flex' : 'hidden'
          }`}
          aria-label="Κατάταξη"
        >
          <div className="shrink-0 space-y-2.5 border-b border-slate-200 bg-white px-4 py-3">
            <div className="flex items-center gap-2">
              <SearchField
                className="flex-1"
                label="Αναζήτηση κωδικού, φινιρίσματος ή πέτρας"
                placeholder={SKU_SEARCH_EXAMPLE}
                value={query}
                onChange={(value) => {
                  setQuery(value);
                  if (isSkuQueryReady(value)) setSelectedKey(null);
                }}
              />
              <Button icon={Download} onClick={handleExport} disabled={showDesigns ? designRankings.length === 0 : displayed.length === 0} title="Κατεβάστε τη λίστα σε Excel">Excel</Button>
              {onOpenRegistry && (
                <Button icon={ExternalLink} onClick={onOpenRegistry} title="Άνοιγμα Μητρώου Κωδικών">Μητρώο</Button>
              )}
            </div>

            <SkuSearchHint query={query} onChange={(value) => { setQuery(value); setSelectedKey(null); }} />

            {previewComponents.master && !parseSkuTraits(query) && (
              <SkuColorizedText
                sku={previewComponents.master}
                suffix={previewComponents.suffix}
                gender={productsMap.get(previewComponents.master)?.gender}
                className="text-sm"
              />
            )}

            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl<VariantAnalyticsSort>
                size="sm"
                label="Ταξινόμηση"
                value={sort}
                onChange={setSort}
                options={SORT_OPTIONS.map(({ id, label }) => ({ value: id, label }))}
              />
              {orionEligible && (forceSkuList || selectedDesignNo != null) && (
                <Button
                  variant="quiet"
                  size="sm"
                  onClick={() => {
                    setForceSkuList(false);
                    setSelectedDesignNo(null);
                    setSelectedKey(null);
                  }}
                >
                  Παραστάσεις
                </Button>
              )}
              {!showDesigns && displayed.length > 0 && (
                <span className="ml-auto text-xs tabular-nums text-slate-500">
                  {formatNumber(displayed.length)} παραλλαγές · κατά {sortLabel.toLowerCase()}
                </span>
              )}
            </div>

            {selectedDesign && (
              <div className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                <button
                  type="button"
                  onClick={() => { setSelectedDesignNo(null); setSelectedKey(null); }}
                  className="rounded-md px-1.5 py-0.5 font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  Παραστάσεις
                </button>
                <span className="text-slate-300">/</span>
                <span className="font-semibold text-slate-900">{selectedDesign.displayName}</span>
              </div>
            )}
          </div>

          <SkuModalFiltersPanel
            facets={facets}
            filters={filters}
            onChange={setFilters}
            open={filtersOpen}
            onToggle={() => setFiltersOpen((v) => !v)}
          />

          {showDesigns ? (
            <OrionDesignRankList
              rows={designRankings}
              jewelleryTypes={jewelleryTypes}
              onToggleType={handleToggleJewelleryType}
              onSelectDesign={(designNo) => {
                startTransition(() => {
                  setSelectedDesignNo(designNo);
                  setSelectedKey(null);
                  setQuery('');
                });
              }}
              onShowSkus={() => {
                setForceSkuList(true);
                setSelectedDesignNo(null);
                setJewelleryTypes(new Set());
              }}
            />
          ) : (
            <>
            {displayed.length > 0 ? (
              <div className="hidden shrink-0 items-center gap-3 border-b border-slate-200 bg-slate-50 py-1.5 pl-4 pr-6 text-xs text-slate-500 sm:flex" aria-hidden>
                <span className="flex-1 pl-24">Κωδικός</span>
                <span className={`grid gap-2 text-right ${METRIC_GRID}`}>
                  <span className={sort === 'quantity' ? 'font-semibold text-slate-900' : ''}>Τεμ.</span>
                  <span className={sort === 'revenue' ? 'font-semibold text-slate-900' : ''}>Έσοδα</span>
                  <span className={sort === 'profit' ? 'font-semibold text-slate-900' : ''}>Κέρδος</span>
                  <span className={sort === 'margin' ? 'font-semibold text-slate-900' : ''}>Στα 100 €</span>
                </span>
              </div>
            ) : null}
            <div ref={listParentRef} className="relative min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
              {isStale && (
                <div className="pointer-events-none sticky top-0 z-10 flex justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600">
                    <Spinner size={12} />
                    Ενημέρωση…
                  </span>
                </div>
              )}

              {displayed.length === 0 ? (
                <EmptyNote icon={Search} message="Δεν βρέθηκαν αποτελέσματα με τα τρέχοντα φίλτρα." />
              ) : (
                <div style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}>
                  {virtualizer.getVirtualItems().map((virtualRow) => {
                    const row = displayed[virtualRow.index];
                    const rowKey = row.key;
                    return (
                      <div
                        key={rowKey}
                        ref={virtualizer.measureElement}
                        data-index={virtualRow.index}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          transform: `translateY(${virtualRow.start}px)`,
                        }}
                      >
                        <VariantListRow
                          row={row}
                          sort={sort}
                          share={(Math.abs(metricValue(row, sort)) / metricMax) * 100}
                          isSelected={selectedKey === rowKey}
                          isCopied={copiedSku === row.fullSku}
                          onSelect={() => handleSelectRow(row)}
                          onCopy={() => handleCopy(row.fullSku)}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            </>
          )}

          {inspectDetail && (
            <button
              type="button"
              onClick={() => setMobileView('detail')}
              className="flex shrink-0 items-center justify-between gap-3 border-t border-slate-200 bg-white px-4 py-3 text-left lg:hidden"
            >
              <span className="min-w-0">
                <span className="block text-xs text-slate-500">Ανάλυση</span>
                <span className="block truncate font-mono text-sm font-semibold text-slate-900">{inspectDetail.group ? inspectDetail.group.label : `${inspectDetail.sku}${inspectDetail.variantSuffix}`}</span>
              </span>
              <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-laurel-600 px-3 py-2 text-sm font-semibold text-white">
                Προβολή <ChevronRight size={14} />
              </span>
            </button>
          )}
        </section>

        <section
          className={`min-h-0 min-w-0 flex-1 flex-col bg-white lg:flex ${mobileView === 'detail' ? 'flex' : 'hidden'}`}
          aria-label="Ανάλυση κωδικού"
        >
          <button
            type="button"
            onClick={() => setMobileView('list')}
            className="flex shrink-0 items-center gap-1.5 border-b border-slate-200 px-4 py-3 text-sm font-semibold text-slate-700 lg:hidden"
          >
            <ChevronLeft size={15} />
            Πίσω στην κατάταξη
          </button>
          {traits && selectedRow && (
            <button type="button" onClick={() => setSelectedKey(null)} className="flex shrink-0 items-center gap-1.5 border-b border-slate-100 px-5 py-2.5 text-left text-sm font-semibold text-laurel-700 hover:bg-slate-50 max-lg:min-h-11">
              <ChevronLeft size={15} className="shrink-0" />
              Σύνολο: {traits.label}
            </button>
          )}
          <SkuVariantDetailPanel
            key={inspectDetail?.group ? inspectDetail.matchKey : 'code'}
            onRefine={(word) => setQuery(`${query.trim()} ${word}`)}
            canRefine={{ finish: traits?.finishes.size === 0, stone: traits?.stones.size === 0 && !traits.noStone }}
            detail={inspectDetail}
            gender={inspectProduct?.gender as Gender | undefined}
            product={inspectProduct}
            onSelectVariant={handleSelectVariant}
          />
        </section>
      </div>
    </div>
  );
}

export default function TopVariantsAnalyticsModal(props: Props) {
  const contentReady = useDeferredModalMount();
  const printRef = useRef<() => void>(() => {});
  const bindPrint = useCallback((handler: () => void) => {
    printRef.current = handler;
  }, []);

  return (
    <SkuModalShell
      periodLabel={props.periodLabel}
      periodMode={props.periodMode}
      onPeriodChange={props.onPeriodChange}
      onPrint={() => printRef.current()}
      onClose={props.onClose}
    >
      {contentReady ? (
        <TopVariantsModalBody {...props} onPrintReady={bindPrint} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
          <div className="min-h-0 flex-1 overflow-hidden lg:max-w-[52%] lg:border-r lg:border-slate-200">
            <ModalListSkeleton />
          </div>
          <div className="hidden min-h-0 flex-1 bg-white lg:block">
            <ModalDetailSkeleton />
          </div>
        </div>
      )}
    </SkuModalShell>
  );
}
