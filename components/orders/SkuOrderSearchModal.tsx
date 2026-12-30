import ProductPhoto from '../products/ProductPhoto';
import SkuSearchHint from '../SkuSearchHint';
import { parseSkuTraits } from '../../utils/skuTraits';
import { isSkuQueryReady } from '../../utils/skuSearchMatch';
import StoneCodeText from '../StoneCodeText';
import OrderCustomerName from './OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';
import React, { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Factory,
  Filter,
  Hash,
  Image as ImageIcon,
  Package,
  PackageCheck,
  RotateCcw,
  Search,
  StickyNote,
  Tag,
  Truck,
} from 'lucide-react';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import EmptyState from '../ui/EmptyState';
import { Button, DIALOG, DialogHeader, FilterChip, OVERLAY, SearchField, SHEET, StatusPill } from '../ui/kit';
import { OrderStatusPill } from './OrderStatusPill';
import { Order, OrderShipment, OrderShipmentItem, Product, ProductionBatch, ProductionStage } from '../../types';
import SkuColorizedText from '../SkuColorizedText';
import SpecialCreationNote from '../SpecialCreationNote';
import { formatCurrency, splitSkuComponents } from '../../utils/pricingEngine';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { getSkuFinishTextColor, getSkuStoneTextColor } from '../../utils/skuColoring';
import { getOrderStatusLabel } from '../../features/orders/statusPresentation';
import { ORDER_PRODUCTION_STAGE_BAR_CLASSNAMES, POLISHING_PENDING_PRODUCTION_STAGE_STYLES } from './orderProductionBarStyles';
import {
  buildSkuOrderSearchFacets,
  buildSkuOrderSearchResults,
  countActiveSkuOrderSearchFilters,
  createEmptySkuOrderSearchFilters,
  type SkuOrderSearchFacetItem,
  type SkuOrderSearchFilterSelection,
  type SkuOrderSearchMatchedItem,
} from '../../features/orders/skuOrderSearch';

interface SkuOrderSearchModalProps {
  onClose: () => void;
  orders: Order[];
  products: Product[];
  batches?: ProductionBatch[];
  shipments?: OrderShipment[];
  shipmentItems?: OrderShipmentItem[];
  /** If true, renders a mobile-optimised bottom-sheet layout */
  mobile?: boolean;
}

function cloneAndToggleFilter(
  filters: SkuOrderSearchFilterSelection,
  group: keyof SkuOrderSearchFilterSelection,
  key: string,
): SkuOrderSearchFilterSelection {
  const current = filters[group] as Set<string>;
  const next = new Set(current);
  if (next.has(key)) next.delete(key);
  else next.add(key);
  return { ...filters, [group]: next };
}

function getFilterSet(filters: SkuOrderSearchFilterSelection, group: keyof SkuOrderSearchFilterSelection): Set<string> {
  return filters[group] as Set<string>;
}

function FilterFacetGroup({
  title,
  items,
  selected,
  onToggle,
  formatLabel,
}: {
  title: string;
  items: SkuOrderSearchFacetItem[];
  selected: Set<string>;
  onToggle: (key: string) => void;
  formatLabel?: (item: SkuOrderSearchFacetItem) => React.ReactNode;
}) {
  if (items.length === 0) return null;

  return (
    <div role="group" aria-label={title}>
      <h3 className="mb-1.5 text-xs font-semibold text-slate-600">{title}</h3>
      <div className="flex max-h-28 flex-wrap gap-1.5 overflow-y-auto">
        {items.map((item) => (
          <FilterChip key={item.key} active={selected.has(item.key)} count={item.count} onClick={() => onToggle(item.key)} className="max-w-full">
            {formatLabel ? formatLabel(item) : <span className="truncate">{item.label}</span>}
          </FilterChip>
        ))}
      </div>
    </div>
  );
}

/** The code keeps its plating or stone colour, on white so it also reads on a selected chip. */
function CodeLabel({ code, colorClassName, label }: { code: string; colorClassName: string; label: string }) {
  return (
    <>
      <span className={`rounded-sm bg-white px-1 font-mono font-bold ${colorClassName}`}>{code}</span>
      <span className="truncate">{label}</span>
    </>
  );
}

function SuffixDetails({ match }: { match: SkuOrderSearchMatchedItem }) {
  return (
    <>
      <span>
        <span className={`font-bold ${getSkuFinishTextColor(match.finishCode)}`}>{match.finishCode || 'L'}</span> {match.finishName}
      </span>
      {match.stoneCode ? (
        <span>
          <span className={`font-bold ${getSkuStoneTextColor(match.stoneCode)}`}><StoneCodeText code={match.stoneCode} /></span> {match.stoneName}
        </span>
      ) : (
        <span>χωρίς πέτρα</span>
      )}
    </>
  );
}

function formatShipmentNumbers(match: SkuOrderSearchMatchedItem): string {
  if (match.shipmentAllocations.length === 0) return '';
  return match.shipmentAllocations.map((allocation) => `#${allocation.shipmentNumber}`).join(', ');
}

function formatProductionStageSummary(match: SkuOrderSearchMatchedItem): string {
  if (match.productionStages.length === 0) return '';
  return match.productionStages
    .map((stage) => `${stage.label}${match.productionStages.length > 1 ? ` x${stage.qty}` : ''}`)
    .join(', ');
}

function FulfillmentBadge({ match }: { match: SkuOrderSearchMatchedItem }) {
  const shipmentLabel = formatShipmentNumbers(match);
  const productionStageLabel = formatProductionStageSummary(match);

  if (match.fulfillmentKind === 'fully_delivered') {
    return (
      <StatusPill tone="success" icon={Truck} className="h-auto! min-h-6 max-w-full whitespace-normal!">
        {shipmentLabel ? `Παράδοση ${shipmentLabel}` : 'Παραδόθηκε'}
        <span className="font-medium tabular-nums">{formatNumber(match.shippedQty)}/{formatNumber(match.totalQty)}</span>
      </StatusPill>
    );
  }

  if (match.fulfillmentKind === 'partially_delivered') {
    return (
      <StatusPill tone="warning" icon={PackageCheck} className="h-auto! min-h-6 max-w-full whitespace-normal!">
        {shipmentLabel ? `Μερική παράδοση ${shipmentLabel}` : 'Μερική παράδοση'}
        <span className="font-medium tabular-nums">{formatNumber(match.shippedQty)}/{formatNumber(match.totalQty)}</span>
      </StatusPill>
    );
  }

  if (match.fulfillmentKind === 'in_production') {
    return (
      <StatusPill tone="info" icon={Factory} className="h-auto! min-h-6 max-w-full whitespace-normal!">
        {productionStageLabel ? `Στην παραγωγή: ${productionStageLabel}` : 'Στην παραγωγή'}
        <span className="font-medium tabular-nums">{formatNumber(match.inProductionQty)}/{formatNumber(match.totalQty)}</span>
      </StatusPill>
    );
  }

  if (match.remainingQty > 0) {
    return (
      <StatusPill tone="neutral" icon={Package} className="h-auto! min-h-6 max-w-full whitespace-normal!">
        Υπόλοιπο προς παραγωγή {formatNumber(match.remainingQty)}
      </StatusPill>
    );
  }

  return null;
}

export default function SkuOrderSearchModal({
  onClose,
  orders,
  products,
  batches,
  shipments,
  shipmentItems,
  mobile = false,
}: SkuOrderSearchModalProps) {
  const [rawQuery, setRawQuery] = useState('');
  const [filters, setFilters] = useState<SkuOrderSearchFilterSelection>(() => createEmptySkuOrderSearchFilters());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const query = useDeferredValue(rawQuery);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();

  const productsMap = useMemo(() => new Map(products.map((p) => [p.sku, p])), [products]);

  useEffect(() => {
    const t = window.setTimeout(() => inputRef.current?.focus(), 80);
    return () => window.clearTimeout(t);
  }, []);

  useEscapeToClose(onClose);

  const baseResults = useMemo(
    () => buildSkuOrderSearchResults(orders, products, query, createEmptySkuOrderSearchFilters(), { shipments, shipmentItems, batches }),
    [orders, products, query, shipments, shipmentItems, batches],
  );

  const facets = useMemo(() => buildSkuOrderSearchFacets(baseResults), [baseResults]);

  const results = useMemo(
    () => buildSkuOrderSearchResults(orders, products, query, filters, { shipments, shipmentItems, batches }),
    [orders, products, query, filters, shipments, shipmentItems, batches],
  );

  const { master: previewMaster, suffix: previewSuffix } = useMemo(() => {
    const q = rawQuery.trim().toUpperCase();
    if (!q) return { master: '', suffix: '' };
    return splitSkuComponents(q);
  }, [rawQuery]);

  const totalOrders = results.length;
  const totalQty = results.reduce((s, r) => s + r.totalMatchedQty, 0);
  const totalVariants = useMemo(
    () => new Set(results.flatMap((r) => r.matchedItems.map((m) => m.analyticsKey))).size,
    [results],
  );
  const activeFilters = countActiveSkuOrderSearchFilters(filters);
  const hasQuery = isSkuQueryReady(rawQuery);
  const traits = parseSkuTraits(rawQuery);

  const variantSummary = useMemo(() => {
    const rows = new Map<string, { match: SkuOrderSearchMatchedItem; qty: number; orders: number }>();
    results.forEach((result) => {
      const seenInOrder = new Set<string>();
      result.matchedItems.forEach((match) => {
        const row = rows.get(match.analyticsKey) || { match, qty: 0, orders: 0 };
        row.qty += match.totalQty;
        if (!seenInOrder.has(match.analyticsKey)) {
          row.orders += 1;
          seenInOrder.add(match.analyticsKey);
        }
        rows.set(match.analyticsKey, row);
      });
    });
    return Array.from(rows.values()).sort((a, b) => b.qty - a.qty).slice(0, 5);
  }, [results]);

  const toggleFilter = (group: keyof SkuOrderSearchFilterSelection, key: string) => {
    setFilters((current) => cloneAndToggleFilter(current, group, key));
  };

  const clearFilters = () => setFilters(createEmptySkuOrderSearchFilters());
  const gutter = mobile ? 'px-4' : 'px-5';

  // Search, applied filters and totals stay in place; only the results scroll.
  const toolbar = (
    <div className={`shrink-0 space-y-3 border-b border-slate-200 py-4 ${gutter}`}>
      <div className="flex items-center gap-2">
        <SearchField
          ref={inputRef}
          size="lg"
          label="Κωδικός SKU"
          autoCapitalize="characters"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          value={rawQuery}
          onChange={(value) => { setRawQuery(value); if (!value) inputRef.current?.focus(); }}
          placeholder="π.χ. RN045, RN045D ή XLR"
          className="flex-1 font-semibold"
        />
        {hasQuery && (
          <Button size="lg" icon={Filter} aria-expanded={filtersOpen} onClick={() => setFiltersOpen((v) => !v)} className="px-4! text-sm!">
            Φίλτρα
            {activeFilters > 0 && <span className="rounded-md bg-laurel-100 px-1.5 text-xs tabular-nums text-laurel-700">{formatNumber(activeFilters)}</span>}
          </Button>
        )}
      </div>

      {(previewMaster || traits) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-600">
          <span className="inline-flex items-center gap-2">
            {traits ? <SkuSearchHint query={rawQuery} onChange={setRawQuery} /> : <SkuColorizedText
              sku={previewMaster}
              suffix={previewSuffix}
              gender={productsMap.get(previewMaster)?.gender}
              className="text-sm"
              masterClassName="text-slate-900"
            />}
            {!traits && <SkuSearchHint query={rawQuery} onChange={setRawQuery} />}
            {!traits && previewSuffix === '' && hasQuery && <span className="text-xs text-slate-500">όλες οι παραλλαγές</span>}
          </span>
          {hasQuery && totalOrders > 0 && (
            <span className="tabular-nums" role="status">
              <strong className="font-semibold text-slate-900">{formatNumber(totalOrders)}</strong> {totalOrders === 1 ? 'παραγγελία' : 'παραγγελίες'}
              {' · '}<strong className="font-semibold text-slate-900">{formatNumber(totalQty)}</strong> τεμάχια
              {' · '}<strong className="font-semibold text-slate-900">{formatNumber(totalVariants)}</strong> {totalVariants === 1 ? 'παραλλαγή' : 'παραλλαγές'}
            </span>
          )}
        </div>
      )}
    </div>
  );

  const filterPanel = hasQuery && filtersOpen && (
    <div className={`max-h-[40dvh] shrink-0 overflow-y-auto border-b border-slate-200 bg-slate-50 py-4 ${gutter}`}>
      <div className="grid gap-x-6 gap-y-4 md:grid-cols-2">
        <FilterFacetGroup title="Πελάτες" items={facets.customers} selected={getFilterSet(filters, 'customers')} onToggle={(key) => toggleFilter('customers', key)} />
        <FilterFacetGroup title="Πλασιέ" items={facets.sellers} selected={getFilterSet(filters, 'sellers')} onToggle={(key) => toggleFilter('sellers', key)} />
        <FilterFacetGroup title="Ετικέτες" items={facets.tags} selected={getFilterSet(filters, 'tags')} onToggle={(key) => toggleFilter('tags', key)} />
        <FilterFacetGroup
          title="Κατάσταση"
          items={facets.statuses}
          selected={getFilterSet(filters, 'statuses')}
          onToggle={(key) => toggleFilter('statuses', key)}
          formatLabel={(item) => getOrderStatusLabel(item.key as Order['status'])}
        />
        <FilterFacetGroup
          title="Μέταλλο / φινίρισμα"
          items={facets.finishes}
          selected={getFilterSet(filters, 'finishes')}
          onToggle={(key) => toggleFilter('finishes', key)}
          formatLabel={(item) => <CodeLabel code={item.key || 'L'} colorClassName={getSkuFinishTextColor(item.colorCode || item.key)} label={item.label} />}
        />
        <FilterFacetGroup
          title="Πέτρες"
          items={facets.stones}
          selected={getFilterSet(filters, 'stones')}
          onToggle={(key) => toggleFilter('stones', key)}
          formatLabel={(item) => <CodeLabel code={item.key} colorClassName={getSkuStoneTextColor(item.colorCode || item.key)} label={item.label} />}
        />
      </div>
      <Button variant="quiet" size="sm" icon={RotateCcw} onClick={clearFilters} disabled={activeFilters === 0} className="-ml-2.5 mt-3">Καθαρισμός φίλτρων</Button>
    </div>
  );

  const resultsList = (
    <div className={`min-h-0 flex-1 overflow-y-auto ${mobile ? 'pb-[max(1rem,env(safe-area-inset-bottom))]' : ''}`}>
      {!hasQuery && (
        <EmptyState
          icon={Hash}
          variant="plain"
          title="Γράψτε έναν κωδικό"
          hint="Master SKU ή πλήρης παραλλαγή: θα δείτε πελάτες, ποσότητες, στάδιο παραγωγής, μέταλλο και πέτρα."
        />
      )}

      {hasQuery && results.length === 0 && (
        <EmptyState
          icon={Search}
          variant="plain"
          title="Δεν βρέθηκαν παραγγελίες"
          hint={activeFilters > 0 ? 'Κανένα αποτέλεσμα με αυτό το SKU και τα ενεργά φίλτρα.' : 'Δοκιμάστε master SKU για όλες τις παραλλαγές.'}
          action={activeFilters > 0 ? <Button onClick={clearFilters}>Καθαρισμός φίλτρων</Button> : undefined}
        />
      )}

      {hasQuery && variantSummary.length > 0 && (
        <section className={`border-b border-slate-200 py-3 ${gutter}`} aria-label="Παραλλαγές με τα περισσότερα τεμάχια">
          <ul className="flex flex-wrap gap-x-6 gap-y-1.5">
            {variantSummary.map(({ match, qty, orders: orderCount }) => (
              <li key={match.analyticsKey} className="max-w-full text-xs tabular-nums text-slate-600">
                <SkuColorizedText sku={match.item.sku} suffix={match.item.variant_suffix || ''} className="text-xs" />
                <span className="ml-2">{formatNumber(qty)} τεμ. σε {formatNumber(orderCount)} παρ.</span>
                <SpecialCreationNote sku={match.item.sku} note={match.item.notes} compact className="mt-0.5" />
              </li>
            ))}
          </ul>
        </section>
      )}

      {results.map(({ order, matchedItems, totalMatchedQty, uniqueVariantCount }) => (
        <OrderResultSection
          key={order.id}
          order={order}
          matchedItems={matchedItems}
          totalMatchedQty={totalMatchedQty}
          uniqueVariantCount={uniqueVariantCount}
          productsMap={productsMap}
          mobile={mobile}
        />
      ))}
    </div>
  );

  // The backdrop closes the window: nothing typed here is saved work.
  return (
    <div
      className={`fixed inset-0 z-80 flex ${mobile ? 'flex-col justify-end' : 'items-center justify-center p-4'} ${OVERLAY}`}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={mobile ? SHEET : `h-[min(88dvh,54rem)] w-full max-w-5xl ${DIALOG}`}
        onClick={(e) => e.stopPropagation()}
      >
        <DialogHeader title="Αναζήτηση SKU σε παραγγελίες" icon={mobile ? undefined : Search} onClose={onClose} titleId={titleId} />
        {toolbar}
        {filterPanel}
        {resultsList}
      </div>
    </div>
  );
}

interface OrderResultSectionProps {
  order: Order;
  matchedItems: SkuOrderSearchMatchedItem[];
  totalMatchedQty: number;
  uniqueVariantCount: number;
  productsMap: Map<string, Product>;
  mobile: boolean;
}

function OrderResultSection({ order, matchedItems, totalMatchedQty, uniqueVariantCount, productsMap, mobile }: OrderResultSectionProps) {
  const [expanded, setExpanded] = useState(true);
  const gutter = mobile ? 'px-4' : 'px-5';

  const dateStr = new Date(order.created_at).toLocaleDateString('el-GR', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <section className="border-b border-slate-200 last:border-b-0">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
        className={`flex w-full items-center gap-3 bg-slate-50 py-3 text-left transition-colors hover:bg-slate-100 ${gutter}`}
      >
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${expanded ? '' : '-rotate-90'}`} aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="max-w-full truncate text-sm font-semibold text-slate-900"><OrderCustomerName order={order} /></span>
            <OrderStatusPill status={order.status} />
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-slate-500">
            <span className="font-mono">#{order.id.slice(-8)}</span>
            <span>{dateStr}</span>
            {order.seller_name && <span>Πλασιέ: {order.seller_name}</span>}
            {order.tags?.slice(0, mobile ? 1 : 3).map((tag) => (
              <span key={tag} className="inline-flex min-w-0 items-center gap-1"><Tag size={12} className="shrink-0" aria-hidden /><span className="truncate">{tag}</span></span>
            ))}
          </span>
        </span>
        <span className="shrink-0 text-right tabular-nums">
          <span className="block text-sm font-semibold text-slate-900">{formatNumber(totalMatchedQty)} τεμ.</span>
          <span className="block text-xs text-slate-500">{formatNumber(uniqueVariantCount)} SKU</span>
          <span className="block text-xs text-slate-500" title="Σύνολο παραγγελίας">{formatCurrency(order.total_price)}</span>
        </span>
      </button>

      {expanded && (
        <div className="divide-y divide-slate-100">
          {matchedItems.map((match, idx) => (
            <MatchedItemRow
              key={`${match.item.sku}-${match.item.variant_suffix ?? ''}-${match.item.line_id ?? idx}`}
              match={match}
              product={productsMap.get(match.item.sku)}
              gutter={gutter}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function MatchedItemRow({ match, product, gutter }: { match: SkuOrderSearchMatchedItem; product?: Product; gutter: string }) {
  const item = match.item;

  return (
    <div className={`flex gap-3 py-3 ${gutter}`}>
      <div className="grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-lg bg-slate-100">
        {product?.image_url ? (
          <ProductPhoto sku={item.sku} src={product.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        ) : (
          <ImageIcon size={18} className="text-slate-300" aria-hidden />
        )}
      </div>

      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <SkuColorizedText
            sku={item.sku}
            suffix={item.variant_suffix ?? ''}
            gender={product?.gender}
            className="text-sm font-bold"
            masterClassName="text-slate-900"
          />
          <div className="shrink-0 text-right text-sm tabular-nums">
            <span className="font-semibold text-slate-900">{formatNumber(match.totalQty)} τεμ.</span>
            <span className="ml-2 text-xs text-slate-500">{formatCurrency(item.price_at_order)}/τεμ.</span>
          </div>
        </div>

        <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-slate-500">
          <SuffixDetails match={match} />
          {product?.category && <span>{product.category}</span>}
          {item.size_info && <span>Μέγεθος: {item.size_info}</span>}
        </div>

        {item.notes?.trim() && !isSpecialCreationSku(item.sku) && (
          <p className="mt-1 flex items-start gap-1.5 text-xs font-medium text-amber-800">
            <StickyNote size={13} className="mt-0.5 shrink-0" aria-hidden />
            <span className="min-w-0 wrap-anywhere">{item.notes}</span>
          </p>
        )}
        <SpecialCreationNote sku={item.sku} note={item.notes} className="mt-1.5" />

        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 empty:hidden">
          <FulfillmentBadge match={match} />
          {match.showProductionStageChips && match.productionStages.map((stage) => (
            <span key={stage.key} className="inline-flex items-center gap-1.5 text-xs text-slate-600">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${stage.stage === ProductionStage.Polishing && stage.pendingDispatch ? POLISHING_PENDING_PRODUCTION_STAGE_STYLES.bar : ORDER_PRODUCTION_STAGE_BAR_CLASSNAMES[stage.stage]}`}
                aria-hidden
              />
              {stage.label} <span className="font-semibold tabular-nums text-slate-900">×{formatNumber(stage.qty)}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
