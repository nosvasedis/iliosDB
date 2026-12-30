import { FINISH_CODES } from '../../constants';
import { getProductCategoryRoot } from '../../utils/productCategories';
import { parseSkuTraits, skuTraitsOf } from '../../utils/skuTraits';
import { Product } from '../../types';
import { FinanceLineEvent } from '../../utils/financeAnalytics';
import { variantRankingKey } from '../../utils/financeLineSku';
import { financeEventMatchesSkuQuery, normalizeSkuQuery } from '../../utils/skuSearchMatch';
import { splitSkuComponents } from '../../utils/pricingEngine';
import { getSpecialCreationNoteKey, isSpecialCreationSku } from '../../utils/specialCreationSku';

export type SkuVariantCustomerRow = {
  id: string;
  name: string;
  quantity: number;
  revenue: number;
  profit: number;
  orderCount: number;
  quantityShare: number;
};

export type SkuVariantSellerRow = {
  id: string;
  name: string;
  quantity: number;
  revenue: number;
  commission: number;
};

export type SkuVariantTimelinePoint = {
  monthKey: string;
  quantity: number;
  revenue: number;
  profit: number;
};

export type SkuVariantBreakdownRow = {
  key: string;
  variantSuffix: string;
  itemNote?: string | null;
  quantity: number;
  revenue: number;
  profit: number;
};

export type SkuVariantDetailSummary = {
  quantity: number;
  revenue: number;
  profit: number;
  margin: number;
  orderCount: number;
  customerCount: number;
  shipmentCount: number;
  silverWeightGrams: number;
  costBreakdown: { silver: number; labor: number; materials: number };
  priceOverrideCount: number;
  giftQuantity: number;
  belowCostQuantity: number;
};

export type SkuVariantDetail = {
  matchKey: string;
  sku: string;
  variantSuffix: string;
  itemNote?: string | null;
  isMasterAggregate: boolean;
  summary: SkuVariantDetailSummary;
  customers: SkuVariantCustomerRow[];
  sellers: SkuVariantSellerRow[];
  timeline: SkuVariantTimelinePoint[];
  lines: FinanceLineEvent[];
  backlog: { quantity: number; net: number; lines: FinanceLineEvent[] };
  variantBreakdown?: SkuVariantBreakdownRow[];
  /** Set when the search named a finish or stone: the detail is about every code that has it. */
  group?: SkuTraitGroup;
};

export type SkuTraitBreakdownRow = { key: string; label: string; quantity: number; revenue: number; profit: number };

export type SkuTraitGroup = {
  label: string;
  codeCount: number;
  finishes: SkuTraitBreakdownRow[];
  stones: SkuTraitBreakdownRow[];
  categories: SkuTraitBreakdownRow[];
};

function breakdown(lines: FinanceLineEvent[], labelOf: (line: FinanceLineEvent) => string): SkuTraitBreakdownRow[] {
  const map = new Map<string, SkuTraitBreakdownRow>();
  lines.forEach((line) => {
    const label = labelOf(line);
    const row = map.get(label) || { key: label, label, quantity: 0, revenue: 0, profit: 0 };
    row.quantity += line.quantity;
    row.revenue += line.net;
    row.profit += line.profit;
    map.set(label, row);
  });
  return [...map.values()].sort((a, b) => b.quantity - a.quantity);
}

/** «Πόσα πουλήσαμε με αυτή την πέτρα;»: everything about all the sales that answer XLR, LR, X… */
export function buildSkuTraitDetail(realized: FinanceLineEvent[], backlog: FinanceLineEvent[], query: string): SkuVariantDetail | null {
  const traits = parseSkuTraits(query);
  return traits && buildGroup(realized, backlog, query, traits.label);
}

/** The same totals for a code or the start of one, e.g. RN or DA050. */
export function buildSkuCodeGroup(realized: FinanceLineEvent[], backlog: FinanceLineEvent[], query: string): SkuVariantDetail | null {
  return parseSkuTraits(query) ? null : buildGroup(realized, backlog, query, query.trim().toUpperCase());
}

function buildGroup(realized: FinanceLineEvent[], backlog: FinanceLineEvent[], query: string, label: string): SkuVariantDetail | null {
  const lines = realized.filter((event) => financeEventMatchesSkuQuery(event, query, event.product));
  const waiting = backlog.filter((event) => financeEventMatchesSkuQuery(event, query, event.product));
  if (lines.length === 0 && waiting.length === 0) return null;
  const summary = aggregateSummary(lines);
  const traitsOf = (line: FinanceLineEvent) => skuTraitsOf({ suffix: line.variantSuffix, gender: line.gender, product: line.product });
  return {
    matchKey: `traits:${query.trim()}`,
    sku: '',
    variantSuffix: '',
    isMasterAggregate: false,
    summary,
    customers: aggregateCustomers(lines, summary.quantity),
    sellers: aggregateSellers(lines),
    timeline: aggregateTimeline(lines),
    lines: [...lines].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    backlog: { quantity: waiting.reduce((sum, line) => sum + line.quantity, 0), net: waiting.reduce((sum, line) => sum + line.net, 0), lines: waiting },
    group: {
      label,
      codeCount: new Set(lines.map((line) => variantRankingKey(line.sku, line.variantSuffix || '', line.itemNote))).size,
      finishes: breakdown(lines, (line) => FINISH_CODES[traitsOf(line).finish]),
      stones: breakdown(lines, (line) => traitsOf(line).stone || 'Χωρίς πέτρα'),
      categories: breakdown(lines, (line) => getProductCategoryRoot(line.category) || 'Χωρίς κατηγορία'),
    },
  };
}

export type SkuInspectTarget =
  | { kind: 'none' }
  | { kind: 'master'; sku: string; query: string }
  | { kind: 'variant'; sku: string; variantSuffix: string; itemNote?: string | null; query: string };

function monthKey(dateStr: string): string {
  const d = new Date(dateStr);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function formatMonthLabel(monthKeyStr: string): string {
  const [y, m] = monthKeyStr.split('-');
  const months = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μάι', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
  const idx = Number(m) - 1;
  return `${months[idx] ?? m} ${y}`;
}

export { formatMonthLabel };

function filterMatchingEvents(events: FinanceLineEvent[], query: string): FinanceLineEvent[] {
  const q = query.trim();
  if (q.length < 2) return [];
  return events.filter((event) => financeEventMatchesSkuQuery(event, q));
}

function aggregateSummary(lines: FinanceLineEvent[]): SkuVariantDetailSummary {
  const orderIds = new Set<string>();
  const customerKeys = new Set<string>();
  let shipmentCount = 0;
  let priceOverrideCount = 0;
  let giftQuantity = 0;
  let belowCostQuantity = 0;
  const costBreakdown = { silver: 0, labor: 0, materials: 0 };

  let quantity = 0;
  let revenue = 0;
  let profit = 0;
  let silverWeightGrams = 0;

  lines.forEach((line) => {
    quantity += line.quantity;
    revenue += line.net;
    profit += line.profit;
    silverWeightGrams += line.silverWeight;
    costBreakdown.silver += line.costBreakdown.silver;
    costBreakdown.labor += line.costBreakdown.labor;
    costBreakdown.materials += line.costBreakdown.materials;
    orderIds.add(line.orderId);
    customerKeys.add(line.customerId || line.customerName);
    if (line.source === 'shipment') shipmentCount += 1;
    if (line.priceOverride) priceOverrideCount += 1;
    if (line.net <= 0.001) giftQuantity += line.quantity;
    else if (line.profit < 0) belowCostQuantity += line.quantity;
  });

  return {
    quantity,
    revenue,
    profit,
    margin: revenue > 0 ? (profit / revenue) * 100 : 0,
    orderCount: orderIds.size,
    customerCount: customerKeys.size,
    shipmentCount,
    silverWeightGrams,
    costBreakdown,
    priceOverrideCount,
    giftQuantity,
    belowCostQuantity,
  };
}

function aggregateCustomers(lines: FinanceLineEvent[], totalQty: number): SkuVariantCustomerRow[] {
  const map = new Map<string, { id: string; name: string; quantity: number; revenue: number; profit: number; orderIds: Set<string> }>();

  lines.forEach((line) => {
    const id = line.customerId || line.customerName;
    const row = map.get(id) || {
      id,
      name: line.customerName,
      quantity: 0,
      revenue: 0,
      profit: 0,
      orderIds: new Set<string>(),
    };
    row.quantity += line.quantity;
    row.revenue += line.net;
    row.profit += line.profit;
    row.orderIds.add(line.orderId);
    map.set(id, row);
  });

  return Array.from(map.values())
    .map((row) => ({
      id: row.id,
      name: row.name,
      quantity: row.quantity,
      revenue: row.revenue,
      profit: row.profit,
      orderCount: row.orderIds.size,
      quantityShare: totalQty > 0 ? (row.quantity / totalQty) * 100 : 0,
    }))
    .sort((a, b) => b.quantity - a.quantity);
}

function aggregateSellers(lines: FinanceLineEvent[]): SkuVariantSellerRow[] {
  const map = new Map<string, { id: string; name: string; quantity: number; revenue: number; commission: number }>();

  lines.forEach((line) => {
    if (!line.sellerId) return;
    const row = map.get(line.sellerId) || {
      id: line.sellerId,
      name: line.sellerName || 'Πλασιέ',
      quantity: 0,
      revenue: 0,
      commission: 0,
    };
    row.quantity += line.quantity;
    row.revenue += line.net;
    row.commission += line.net * (line.sellerCommissionPercent / 100);
    map.set(line.sellerId, row);
  });

  return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
}

function aggregateTimeline(lines: FinanceLineEvent[]): SkuVariantTimelinePoint[] {
  const map = new Map<string, { quantity: number; revenue: number; profit: number }>();

  lines.forEach((line) => {
    const key = monthKey(line.date);
    const row = map.get(key) || { quantity: 0, revenue: 0, profit: 0 };
    row.quantity += line.quantity;
    row.revenue += line.net;
    row.profit += line.profit;
    map.set(key, row);
  });

  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([monthKeyStr, data]) => ({ monthKey: monthKeyStr, ...data }));
}

function aggregateVariantBreakdown(lines: FinanceLineEvent[]): SkuVariantBreakdownRow[] {
  const map = new Map<string, SkuVariantBreakdownRow>();

  lines.forEach((line) => {
    const suffix = (line.variantSuffix || '').toUpperCase();
    const key = variantRankingKey(line.sku, suffix, line.itemNote);
    const row = map.get(key) || { key, variantSuffix: suffix, itemNote: line.itemNote, quantity: 0, revenue: 0, profit: 0 };
    row.quantity += line.quantity;
    row.revenue += line.net;
    row.profit += line.profit;
    map.set(key, row);
  });

  return Array.from(map.values())
    .sort((a, b) => b.quantity - a.quantity);
}

export function resolveSkuInspectTarget(query: string, realized: FinanceLineEvent[]): SkuInspectTarget {
  const q = query.trim();
  if (q.length < 2 || parseSkuTraits(q)) return { kind: 'none' };

  const matched = filterMatchingEvents(realized, q);
  if (matched.length === 0) return { kind: 'none' };

  const { master, suffix } = splitSkuComponents(normalizeSkuQuery(q));

  if (suffix) {
    const variantSuffix = (matched[0].variantSuffix || '').toUpperCase();
    return { kind: 'variant', sku: master, variantSuffix, query: q };
  }

  const distinctKeys = new Set(matched.map((line) => variantRankingKey(line.sku, line.variantSuffix || '', line.itemNote)));
  if (distinctKeys.size === 1) {
    const line = matched[0];
    return {
      kind: 'variant',
      sku: line.sku,
      variantSuffix: (line.variantSuffix || '').toUpperCase(),
      itemNote: line.itemNote,
      query: q,
    };
  }

  return { kind: 'master', sku: master, query: q };
}

export function buildSkuVariantDetailFromSelection(args: {
  realized: FinanceLineEvent[];
  backlog: FinanceLineEvent[];
  sku: string;
  variantSuffix?: string;
  isMasterAggregate?: boolean;
  itemNote?: string | null;
  matchItemNote?: boolean;
}): SkuVariantDetail | null {
  const { realized, backlog, sku, variantSuffix = '', isMasterAggregate = false, itemNote, matchItemNote = false } = args;
  const wantedNoteKey = getSpecialCreationNoteKey(itemNote);

  const realizedLines = realized.filter((line) => {
    if (line.sku !== sku) return false;
    if (isMasterAggregate) return true;
    if ((line.variantSuffix || '').toUpperCase() !== variantSuffix.toUpperCase()) return false;
    return !matchItemNote || getSpecialCreationNoteKey(line.itemNote) === wantedNoteKey;
  });

  if (realizedLines.length === 0) return null;

  const backlogLines = backlog.filter((line) => {
    if (line.sku !== sku) return false;
    if (isMasterAggregate) return true;
    if ((line.variantSuffix || '').toUpperCase() !== variantSuffix.toUpperCase()) return false;
    return !matchItemNote || getSpecialCreationNoteKey(line.itemNote) === wantedNoteKey;
  });

  const sortedLines = [...realizedLines].sort(
    (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
  );

  const summary = aggregateSummary(realizedLines);
  const backlogQty = backlogLines.reduce((s, l) => s + l.quantity, 0);
  const backlogNet = backlogLines.reduce((s, l) => s + l.net, 0);

  const matchKey = isMasterAggregate ? sku : variantRankingKey(sku, variantSuffix, matchItemNote ? itemNote : undefined);

  return {
    matchKey,
    sku,
    variantSuffix: isMasterAggregate ? '' : variantSuffix.toUpperCase(),
    itemNote: matchItemNote ? itemNote : undefined,
    isMasterAggregate,
    summary,
    customers: aggregateCustomers(realizedLines, summary.quantity),
    sellers: aggregateSellers(realizedLines),
    timeline: aggregateTimeline(realizedLines),
    lines: sortedLines,
    backlog: { quantity: backlogQty, net: backlogNet, lines: backlogLines },
    variantBreakdown: isMasterAggregate ? aggregateVariantBreakdown(realizedLines) : undefined,
  };
}

export function buildSkuVariantDetail(args: {
  realized: FinanceLineEvent[];
  backlog: FinanceLineEvent[];
  query: string;
  products?: Product[];
}): SkuVariantDetail | null {
  const { realized, backlog, query } = args;
  const q = query.trim();
  if (q.length < 2) return null;

  const target = resolveSkuInspectTarget(q, realized);
  if (target.kind === 'none') return null;

  if (target.kind === 'master') {
    return buildSkuVariantDetailFromSelection({
      realized,
      backlog,
      sku: target.sku,
      isMasterAggregate: true,
    });
  }

  return buildSkuVariantDetailFromSelection({
    realized,
    backlog,
    sku: target.sku,
    variantSuffix: target.variantSuffix,
    itemNote: target.itemNote,
    matchItemNote: isSpecialCreationSku(target.sku),
    isMasterAggregate: false,
  });
}
