import { getProductTheme, getReligiousCollectionIds, productThemeLabel, type ProductTheme } from '../features/products/productThemes';
import {
  Collection,
  Gender,
  GlobalSettings,
  LegalDocument,
  Material,
  Order,
  OrderItem,
  OrderShipment,
  OrderShipmentItem,
  OrderStatus,
  Product,
  UserProfile,
} from '../types';
import { calculateProductCost, estimateVariantCost } from './pricingEngine';
import { getShippedQuantitiesForOrderLines, itemKey } from '../utils/shipmentUtils';
import { cleanSpecialCreationNote, isSpecialCreationSku, normalizeSpecialCreationNote } from './specialCreationSku';
import { productRankingKey, resolveFinanceLineSku, variantRankingKey, normalizeVariantSuffix } from './financeLineSku';
import { resolveOrderSeller } from './orderSeller';
import { buildItemIdentityKey } from './itemIdentity';

import { isInternalOrder } from './orderCustomer';
import { createRecipeResourceResolver, summarizeResourceQuantities, type RecipeResources, type ResourceQuantities } from '../features/finance/resourceQuantities';
import { getProductCategoryRoot } from './productCategories';
import { getUnassignedCollectionGroup } from './productCollectionScopes';

const RETAIL_CUSTOMER_ID = '00000000-0000-0000-0000-000000000003';
const RETAIL_CUSTOMER_NAME = 'Λιανική';

export type FinancePeriodMode = 'current_month' | 'current_quarter' | 'current_year' | 'all_time';

export interface FinancePeriodSelection {
  mode: FinancePeriodMode;
}

export interface ResolvedFinancePeriod extends FinancePeriodSelection {
  label: string;
  start: Date | null;
  end: Date | null;
}

export interface FinanceAnalyticsInput {
  orders: Order[];
  shipments: OrderShipment[];
  shipmentItems: OrderShipmentItem[];
  products: Product[];
  materials: Material[];
  settings: GlobalSettings;
  collections?: Collection[];
  sellers?: UserProfile[];
  legalDocuments?: LegalDocument[];
  period?: FinancePeriodSelection;
  now?: Date;
}

export interface FinanceLineEvent {
  /** Current catalogue recipe per finished piece; shared between equivalent lines. */
  recipeResources?: RecipeResources;
  source: 'shipment' | 'legacy_delivered_order' | 'backlog';
  orderId: string;
  shipmentId?: string | null;
  shipmentNumber?: number | null;
  date: string;
  customerId?: string | null;
  customerName: string;
  sellerId?: string | null;
  sellerName?: string | null;
  sellerCommissionPercent: number;
  sku: string;
  variantSuffix?: string | null;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  discount: number;
  net: number;
  vat: number;
  gross: number;
  estimatedUnitCost: number;
  estimatedCost: number;
  profit: number;
  margin: number;
  category: string;
  gender?: Gender;
  /** The catalogue product, for what its codes mean (multicolour stones, plating without variants). */
  product?: Product;
  theme?: ProductTheme;
  collectionId: number | null;
  collectionName: string;
  productImage: string | null;
  silverWeight: number;
  costBreakdown: {
    silver: number;
    labor: number;
    materials: number;
  };
  priceOverride: boolean;
  costWarning?: string;
  /**
   * Where the cost comes from: the product recipe, an estimate for SP special creations
   * (no recipe exists — costed at the catalogue cost/revenue ratio), or missing (no product).
   */
  costSource?: 'catalog' | 'special_estimate' | 'missing';
  /** Note from the originating order line; required to identify SP creations. */
  itemNote?: string | null;
  /** Order line id when sourced from shipment/order item (helps distinguish twin lines). */
  lineId?: string | null;
}

export interface FinanceTotals {
  realizedNet: number;
  realizedGross: number;
  discount: number;
  vat: number;
  estimatedCost: number;
  estimatedProfit: number;
  margin: number;
  backlogNet: number;
  backlogGross: number;
  backlogVat: number;
  shippedPieces: number;
  backlogPieces: number;
  realizedOrderCount: number;
  activeOrderCount: number;
  averageOrderValue: number;
  averageBasketSize: number;
  silverWeightGrams: number;
  silverWeightKg: number;
  /** SP special creations shipped in the period (already included in the totals above). */
  specialNet: number;
  specialPieces: number;
  specialEstimatedCost: number;
  specialProfit: number;
  /** Distinct creations (by order line / note) shipped in the period. */
  specialCreations: number;
}

export interface FinanceRankingBase {
  revenue: number;
  estimatedCost: number;
  profit: number;
  margin: number;
  quantity: number;
}

export interface FinanceProductRanking extends FinanceRankingBase {
  key: string;
  sku: string;
  image: string | null;
  itemNote?: string | null;
}

export interface FinanceVariantRanking extends FinanceRankingBase {
  key: string;
  sku: string;
  variantSuffix: string;
  image: string | null;
  category: string;
  itemNote?: string | null;
}

export interface FinanceCollectionRanking extends FinanceRankingBase {
  key?: string;
  id: number | null;
  name: string;
}

export interface FinanceCustomerRanking {
  id: string;
  name: string;
  revenue: number;
  orders: number;
}

export interface FinanceSellerRanking {
  id: string;
  name: string;
  revenue: number;
  earnedCommission: number;
  pendingRevenue: number;
  pendingCommission: number;
  orders: number;
}

export interface FinanceCategoryRanking extends FinanceRankingBase {
  name: string;
}

export interface FinanceTimePoint {
  name: string;
  revenue: number;
  profit: number;
}

export interface FinanceLegalReconciliation {
  issuedNet: number;
  issuedVat: number;
  issuedGross: number;
  issuedCount: number;
  netGap: number;
}

export interface FinanceAnalytics {
  resourceQuantities: ResourceQuantities;
  backlogResourceQuantities: ResourceQuantities;
  period: ResolvedFinancePeriod;
  labels: Record<
    | 'realizedRevenue'
    | 'backlogValue'
    | 'estimatedCost'
    | 'grossProfit'
    | 'margin'
    | 'discount'
    | 'vat'
    | 'legalReconciliation',
    string
  >;
  totals: FinanceTotals;
  costBreakdown: {
    silver: number;
    labor: number;
    materials: number;
  };
  legal: FinanceLegalReconciliation;
  events: {
    realized: FinanceLineEvent[];
    backlog: FinanceLineEvent[];
  };
  itemsBreakdown: FinanceLineEvent[];
  backlogBreakdown: FinanceLineEvent[];
  topProducts: FinanceProductRanking[];
  topVariants: FinanceVariantRanking[];
  topCollections: FinanceCollectionRanking[];
  topCustomers: FinanceCustomerRanking[];
  topSellers: FinanceSellerRanking[];
  categoryChartData: FinanceCategoryRanking[];
  subcategoryChartData: FinanceCategoryRanking[];
  themeChartData: FinanceCategoryRanking[];
  timeChartData: FinanceTimePoint[];
  costWarnings: string[];
  isSingleOrder: boolean;
  totalRevenue: number;
  totalProfit: number;
  totalCost: number;
  totalItems: number;
  totalItemsSold: number;
  orderCount: number;
  avgOrderValue: number;
  averageOrderValue: number;
  avgBasketSize: number;
  avgMargin: number;
  profitMargin: number;
  cogsPercent: number;
  silverSoldWeight: number;
  silverSoldKg: number;
  silverCostSum: number;
  laborCostSum: number;
  materialCostSum: number;
}

const GREEK_LABELS: FinanceAnalytics['labels'] = {
  realizedRevenue: 'Πραγματοποιημένα έσοδα',
  backlogValue: 'Εκκρεμής αξία παραγγελιών',
  estimatedCost: 'Εκτιμώμενο κόστος',
  grossProfit: 'Μικτό κέρδος',
  margin: 'Περιθώριο',
  discount: 'Έκπτωση',
  vat: 'ΦΠΑ',
  legalReconciliation: 'Συμφωνία με παραστατικά',
};

function roundMoney(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function clampPercent(value?: number | null): number {
  if (!Number.isFinite(value ?? NaN)) return 0;
  return Math.min(100, Math.max(0, Number(value)));
}

function resolvePeriod(selection: FinancePeriodSelection | undefined, now: Date): ResolvedFinancePeriod {
  const mode = selection?.mode || 'current_year';
  const year = now.getFullYear();
  const month = now.getMonth();

  if (mode === 'all_time') return { mode, label: 'Όλα', start: null, end: null };
  if (mode === 'current_month') {
    return {
      mode,
      label: 'Τρέχων μήνας',
      start: new Date(year, month, 1),
      end: new Date(year, month + 1, 1),
    };
  }
  if (mode === 'current_quarter') {
    const quarterStartMonth = Math.floor(month / 3) * 3;
    return {
      mode,
      label: 'Τρέχον τρίμηνο',
      start: new Date(year, quarterStartMonth, 1),
      end: new Date(year, quarterStartMonth + 3, 1),
    };
  }
  return {
    mode: 'current_year',
    label: 'Τρέχον έτος',
    start: new Date(year, 0, 1),
    end: new Date(year + 1, 0, 1),
  };
}

export function getDefaultFinancePeriod(now: Date = new Date()): ResolvedFinancePeriod {
  return resolvePeriod({ mode: 'current_year' }, now);
}

export const FINANCE_PERIOD_OPTIONS: Array<{ mode: FinancePeriodMode; label: string }> = [
  { mode: 'current_month', label: 'Μήνας' },
  { mode: 'current_quarter', label: 'Τρίμηνο' },
  { mode: 'current_year', label: 'Έτος' },
  { mode: 'all_time', label: 'Όλα' },
];

export function isWithinFinancePeriod(dateValue: string | undefined, period: ResolvedFinancePeriod): boolean {
  if (!period.start || !period.end) return true;
  if (!dateValue) return false;
  const time = new Date(dateValue).getTime();
  if (!Number.isFinite(time)) return false;
  return time >= period.start.getTime() && time < period.end.getTime();
}

function resolveShortPeriodWithActivity(period: ResolvedFinancePeriod, events: FinanceLineEvent[]): ResolvedFinancePeriod {
  if (period.mode !== 'current_month' && period.mode !== 'current_quarter') return period;
  if (!period.start || !period.end) return period;
  if (events.some((event) => isWithinFinancePeriod(event.date, period))) return period;

  let latestEventTime = -Infinity;
  events.forEach((event) => {
    const time = new Date(event.date).getTime();
    if (Number.isFinite(time) && time > latestEventTime) latestEventTime = time;
  });

  if (!Number.isFinite(latestEventTime)) return period;
  return resolvePeriod({ mode: period.mode }, new Date(latestEventTime));
}

function monthKey(dateValue: string): string {
  const date = new Date(dateValue);
  const month = date.toLocaleDateString('el-GR', { month: 'short' }).replace('.', '');
  return `${month.charAt(0).toUpperCase()}${month.slice(1)} ${String(date.getFullYear()).slice(-2)}`;
}

function getOrderVatRate(order: Order): number {
  return order.vat_rate !== undefined ? order.vat_rate : 0.24;
}

function getProductUnitCost(params: {
  product?: Product;
  variantSuffix?: string | null;
  order: Order;
  settings: GlobalSettings;
  materials: Material[];
  products: Product[];
  productsMap: Map<string, Product>;
  materialsMap: Map<string, Material>;
}): { total: number; breakdown: { silver: number; labor: number; materials: number }; warning?: string } {
  const { product, variantSuffix, order, settings, materials, products, productsMap, materialsMap } = params;
  if (!product) {
    return {
      total: 0,
      breakdown: { silver: 0, labor: 0, materials: 0 },
      warning: `Δεν βρέθηκε προϊόν για υπολογισμό κόστους.`,
    };
  }

  const effectiveSettings = {
    ...settings,
    silver_price_gram: order.custom_silver_rate || settings.silver_price_gram,
  };

  const result = variantSuffix !== undefined && variantSuffix !== null && variantSuffix !== ''
    ? estimateVariantCost(product, variantSuffix, effectiveSettings, materials, products, undefined, productsMap, materialsMap)
    : calculateProductCost(product, effectiveSettings, materials, products, 0, new Set(), undefined, productsMap, materialsMap);

  return {
    total: Number(result.total || 0),
    breakdown: {
      silver: Number(result.breakdown?.silver || 0),
      labor: Number(result.breakdown?.labor || 0),
      materials: Number(result.breakdown?.materials || 0),
    },
  };
}

function buildLineEvent(params: {
  source: FinanceLineEvent['source'];
  order: Order;
  item: Pick<OrderItem, 'sku' | 'variant_suffix' | 'quantity' | 'price_at_order' | 'size_info' | 'cord_color' | 'enamel_color' | 'line_id' | 'price_override'>;
  quantity: number;
  date: string;
  shipment?: OrderShipment | null;
  product?: Product;
  collectionById: Map<number, Collection>;
  religiousCollectionIds: ReadonlySet<number>;
  settings: GlobalSettings;
  materials: Material[];
  products: Product[];
  productsMap: Map<string, Product>;
  materialsMap: Map<string, Material>;
  sellerById: Map<string, UserProfile>;
  resolveResources: (sku: string) => RecipeResources;
  itemNote?: string | null;
}): FinanceLineEvent {
  const {
    source,
    order,
    item,
    quantity,
    date,
    shipment,
    product,
    collectionById,
    settings,
    materials,
    products,
    productsMap,
    materialsMap,
    sellerById,
    itemNote,
  } = params;

  const discountPercent = clampPercent(order.discount_percent);
  const vatRate = getOrderVatRate(order);
  const subtotal = Number(item.price_at_order || 0) * quantity;
  const discount = subtotal * (discountPercent / 100);
  const net = subtotal - discount;
  const vat = net * vatRate;
  const gross = net + vat;

  const resolvedSku = resolveFinanceLineSku(item, products, productsMap);
  const isSpecialLine = isSpecialCreationSku(resolvedSku.masterSku);
  const effectiveProduct = resolvedSku.product ?? product;
  const effectiveVariantSuffix = resolvedSku.variantSuffix || null;

  const unitCost = getProductUnitCost({
    product: effectiveProduct,
    variantSuffix: effectiveVariantSuffix,
    order,
    settings,
    materials,
    products,
    productsMap,
    materialsMap,
  });
  const estimatedCost = unitCost.total * quantity;
  const profit = net - estimatedCost;
  const { sellerId, sellerName, sellerCommissionPercent } = resolveOrderSeller(order, sellerById);
  const productCollections = effectiveProduct?.collections || product?.collections || [];
  const collectionId = productCollections.length > 0 ? productCollections[0] : null;
  const collectionName = collectionId !== null ? (collectionById.get(collectionId)?.name || 'Χωρίς όνομα') : 'Χωρίς συλλογή';
  const theme = getProductTheme(effectiveProduct || product || {}, params.religiousCollectionIds);
  const category = isSpecialCreationSku(resolvedSku.masterSku)
    ? 'Ειδική δημιουργία'
    : (effectiveProduct?.category || product?.category || 'Χωρίς προϊόν');
  const silverWeight = ((effectiveProduct?.weight_g || product?.weight_g || 0) + (effectiveProduct?.secondary_weight_g || product?.secondary_weight_g || 0)) * quantity;
  const cleanedItemNote = isSpecialCreationSku(resolvedSku.masterSku)
    ? (cleanSpecialCreationNote(itemNote) || null)
    : ((itemNote || '').trim() || null);

  return {
    source,
    recipeResources: isSpecialLine
      // SP special creations have no recipe by design; that is not missing data.
      ? { items: [], warnings: [] }
      : params.resolveResources(resolvedSku.masterSku),
    orderId: order.id,
    shipmentId: shipment?.id || null,
    shipmentNumber: shipment?.shipment_number || null,
    date,
    customerId: order.customer_id || null,
    customerName: order.customer_name,
    sellerId,
    sellerName,
    sellerCommissionPercent,
    sku: resolvedSku.masterSku,
    variantSuffix: effectiveVariantSuffix,
    quantity,
    unitPrice: Number(item.price_at_order || 0),
    subtotal,
    discount,
    net,
    vat,
    gross,
    estimatedUnitCost: unitCost.total,
    estimatedCost,
    profit,
    margin: net > 0 ? (profit / net) * 100 : 0,
    category,
    gender: effectiveProduct?.gender || product?.gender,
    product: effectiveProduct || product || undefined,
    theme,
    collectionId,
    collectionName,
    productImage: effectiveProduct?.image_url || product?.image_url || null,
    silverWeight,
    costBreakdown: {
      silver: unitCost.breakdown.silver * quantity,
      labor: unitCost.breakdown.labor * quantity,
      materials: unitCost.breakdown.materials * quantity,
    },
    priceOverride: Boolean(item.price_override),
    // SP is a custom creation, never a registry product: its cost is estimated later, not "missing".
    costWarning: unitCost.warning && !isSpecialLine ? `${resolvedSku.masterSku}: ${unitCost.warning}` : undefined,
    costSource: isSpecialLine ? 'special_estimate' : unitCost.warning ? 'missing' : 'catalog',
    itemNote: cleanedItemNote,
    lineId: item.line_id || null,
  };
}

function findOriginatingOrderItem(order: Order, item: OrderShipmentItem): OrderItem | undefined {
  const orderItems = Array.isArray(order.items) ? order.items : [];
  if (item.line_id) {
    const byLineId = orderItems.find((candidate) => candidate.line_id === item.line_id);
    if (byLineId) return byLineId;
  }

  const targetKey = buildItemIdentityKey({ ...item, line_id: null });
  const exact = orderItems.filter(
    (candidate) => buildItemIdentityKey({ ...candidate, line_id: null }) === targetKey,
  );
  return exact.length === 1 ? exact[0] : undefined;
}

/** Fingerprint for byte-identical finance rows (duplicate shipment_item rows, etc.). */
export function financeEventDedupKey(event: FinanceLineEvent): string {
  return [
    event.source,
    event.orderId,
    event.shipmentId ?? '',
    event.shipmentNumber ?? '',
    event.lineId ?? '',
    event.sku,
    event.variantSuffix ?? '',
    event.itemNote ?? '',
    event.quantity,
    event.unitPrice,
    event.net,
    event.profit,
    event.date,
    event.customerId ?? event.customerName,
    event.sellerId ?? '',
  ].join('\0');
}

export function dedupeIdenticalFinanceEvents(events: FinanceLineEvent[]): FinanceLineEvent[] {
  const seen = new Set<string>();
  const deduped: FinanceLineEvent[] = [];
  events.forEach((event) => {
    const key = financeEventDedupKey(event);
    if (seen.has(key)) return;
    seen.add(key);
    deduped.push(event);
  });
  return deduped;
}

function addRankingTotals<T extends FinanceRankingBase>(target: T, event: FinanceLineEvent) {
  target.revenue += event.net;
  target.estimatedCost += event.estimatedCost;
  target.profit += event.profit;
  target.quantity += event.quantity;
  target.margin = target.revenue > 0 ? (target.profit / target.revenue) * 100 : 0;
}

function sortRankings<T extends FinanceRankingBase>(values: T[]): T[] {
  return values
    .map((item) => ({ ...item, revenue: roundMoney(item.revenue), estimatedCost: roundMoney(item.estimatedCost), profit: roundMoney(item.profit) }))
    .sort((a, b) => b.revenue - a.revenue);
}

function getShippedQuantityMap(
  order: Order,
  orderShipments: OrderShipment[],
  orderShipmentItems: OrderShipmentItem[],
): Map<string, number> {
  const shipmentIds = new Set(orderShipments.map((shipment) => shipment.id));
  const filteredItems = orderShipmentItems.filter((item) => shipmentIds.has(item.shipment_id));
  return getShippedQuantitiesForOrderLines(order.items, filteredItems);
}

export interface FinanceLineEventBundle {
  realized: FinanceLineEvent[];
  backlog: FinanceLineEvent[];
}

function indexShipmentsForFinance(shipments: OrderShipment[], shipmentItems: OrderShipmentItem[]) {
  const shipmentsById = new Map(shipments.map((shipment) => [shipment.id, shipment]));
  const shipmentsByOrderId = new Map<string, OrderShipment[]>();
  shipments.forEach((shipment) => {
    const rows = shipmentsByOrderId.get(shipment.order_id) || [];
    rows.push(shipment);
    shipmentsByOrderId.set(shipment.order_id, rows);
  });
  const itemsByOrderId = new Map<string, OrderShipmentItem[]>();
  shipmentItems.forEach((item) => {
    const shipment = shipmentsById.get(item.shipment_id);
    if (!shipment) return;
    const rows = itemsByOrderId.get(shipment.order_id) || [];
    rows.push(item);
    itemsByOrderId.set(shipment.order_id, rows);
  });
  return { shipmentsById, shipmentsByOrderId, itemsByOrderId };
}

export function buildFinanceLineEvents(
  input: Pick<FinanceAnalyticsInput, 'orders' | 'shipments' | 'shipmentItems' | 'products' | 'materials' | 'settings' | 'collections' | 'sellers'>,
): FinanceLineEventBundle {
  const orders = input.orders || [];
  const products = input.products || [];
  const materials = input.materials || [];
  const settings = input.settings;
  const shipments = input.shipments || [];
  const shipmentItems = input.shipmentItems || [];
  const productsMap = new Map(products.map((product) => [product.sku, product]));
  const materialsMap = new Map(materials.map((material) => [material.id, material]));
  const resolveResources = createRecipeResourceResolver(products, materials);
  const collectionById = new Map((input.collections || []).map((collection) => [collection.id, collection]));
  const religiousCollectionIds = getReligiousCollectionIds(input.collections || []);
  const sellerById = new Map((input.sellers || []).map((seller) => [seller.id, seller]));
  const { shipmentsById, shipmentsByOrderId, itemsByOrderId } = indexShipmentsForFinance(shipments, shipmentItems);

  const allRealizedEvents: FinanceLineEvent[] = [];
  const backlogEvents: FinanceLineEvent[] = [];

  orders
    // Internal orders (for our own stock) are not sales: no revenue, profit, backlog or commission.
    .filter((order) => order.status !== OrderStatus.Cancelled && !isInternalOrder(order))
    .forEach((order) => {
      const orderShipments = shipmentsByOrderId.get(order.id) || [];
      const orderShipmentItems = itemsByOrderId.get(order.id) || [];
      // Consignment pieces stay ours until they are sold: they are not revenue or pending revenue.
      const orderItems = (Array.isArray(order.items) ? order.items : []).filter((item) => item.fulfillment_mode !== 'consignment');

      orderShipmentItems.forEach((shipmentItem) => {
        const shipment = shipmentsById.get(shipmentItem.shipment_id);
        if (!shipment || shipment.order_id !== order.id) return;
        const product = productsMap.get(shipmentItem.sku);
        allRealizedEvents.push(buildLineEvent({
          source: 'shipment',
          resolveResources,
          order,
          item: shipmentItem,
          quantity: shipmentItem.quantity,
          date: shipment.shipped_at,
          shipment,
          product,
          collectionById,
          religiousCollectionIds,
          settings,
          materials,
          products,
          productsMap,
          materialsMap,
          sellerById,
          itemNote: findOriginatingOrderItem(order, shipmentItem)?.notes,
        }));
      });

      if (order.status === OrderStatus.Delivered && orderShipments.length === 0) {
        orderItems.forEach((item) => {
          allRealizedEvents.push(buildLineEvent({
            source: 'legacy_delivered_order',
            resolveResources,
            order,
            item,
            quantity: item.quantity,
            date: order.created_at,
            shipment: null,
            product: productsMap.get(item.sku),
            collectionById,
          religiousCollectionIds,
            settings,
            materials,
            products,
            productsMap,
            materialsMap,
            sellerById,
            itemNote: item.notes,
          }));
        });
      }

      // Archived or delivered orders are closed: pieces never sent are not pending revenue,
      // however many orders are being analysed.
      if (order.is_archived || order.status === OrderStatus.Delivered) return;

      const shipped = getShippedQuantityMap(order, orderShipments, orderShipmentItems);
      orderItems.forEach((item) => {
        const key = itemKey(item.sku, item.variant_suffix, item.size_info, item.cord_color, item.enamel_color, item.line_id);
        const remainingQty = item.quantity - (shipped.get(key) || 0);
        if (remainingQty <= 0) return;
        backlogEvents.push(buildLineEvent({
          source: 'backlog',
          resolveResources,
          order,
          item,
          quantity: remainingQty,
          date: order.created_at,
          shipment: null,
          product: productsMap.get(item.sku),
          collectionById,
          religiousCollectionIds,
          settings,
          materials,
          products,
          productsMap,
          materialsMap,
          sellerById,
          itemNote: item.notes,
        }));
      });
    });

  return applySpecialCreationCostEstimate({ realized: allRealizedEvents, backlog: backlogEvents });
}

/**
 * SP special creations have no recipe, so their true cost is unknown. Costing them at 0 €
 * would report every SP sale as 100% profit; instead they take the catalogue's average
 * cost/revenue ratio (and its silver/labour/materials split) across all known-cost lines.
 */
export function applySpecialCreationCostEstimate(bundle: FinanceLineEventBundle): FinanceLineEventBundle {
  let catalogNet = 0;
  let catalogCost = 0;
  const catalogBreakdown = { silver: 0, labor: 0, materials: 0 };
  [...bundle.realized, ...bundle.backlog].forEach((event) => {
    if (event.costSource !== 'catalog' || event.net <= 0) return;
    catalogNet += event.net;
    catalogCost += event.estimatedCost;
    catalogBreakdown.silver += event.costBreakdown.silver;
    catalogBreakdown.labor += event.costBreakdown.labor;
    catalogBreakdown.materials += event.costBreakdown.materials;
  });
  if (catalogNet <= 0 || catalogCost <= 0) return bundle;

  const ratio = catalogCost / catalogNet;
  const breakdownTotal = catalogBreakdown.silver + catalogBreakdown.labor + catalogBreakdown.materials;
  const share = (part: number) => (breakdownTotal > 0 ? part / breakdownTotal : 0);

  const estimate = (event: FinanceLineEvent): FinanceLineEvent => {
    if (event.costSource !== 'special_estimate') return event;
    const estimatedCost = Math.max(0, event.net) * ratio;
    const profit = event.net - estimatedCost;
    return {
      ...event,
      estimatedCost,
      estimatedUnitCost: event.quantity > 0 ? estimatedCost / event.quantity : 0,
      profit,
      margin: event.net > 0 ? (profit / event.net) * 100 : 0,
      costBreakdown: {
        silver: estimatedCost * share(catalogBreakdown.silver),
        labor: estimatedCost * share(catalogBreakdown.labor),
        materials: estimatedCost * share(catalogBreakdown.materials),
      },
    };
  };

  return { realized: bundle.realized.map(estimate), backlog: bundle.backlog.map(estimate) };
}

export function rankFinanceAnalyticsFromEvents(
  input: Pick<FinanceAnalyticsInput, 'orders' | 'legalDocuments' | 'period' | 'now'>,
  events: FinanceLineEventBundle,
): FinanceAnalytics {
  const now = input.now || new Date();
  const period = resolvePeriod(input.period, now);
  const orders = input.orders || [];
  const allRealizedEvents = events.realized;
  const backlogEvents = events.backlog;

  const effectivePeriod = resolveShortPeriodWithActivity(period, allRealizedEvents);
  const dedupedRealizedEvents = dedupeIdenticalFinanceEvents(
    allRealizedEvents.filter((event) => isWithinFinancePeriod(event.date, effectivePeriod)),
  );

  const totals = dedupedRealizedEvents.reduce<FinanceTotals>(
    (acc, event) => {
      acc.realizedNet += event.net;
      acc.realizedGross += event.gross;
      acc.discount += event.discount;
      acc.vat += event.vat;
      acc.estimatedCost += event.estimatedCost;
      acc.estimatedProfit += event.profit;
      acc.shippedPieces += event.quantity;
      acc.silverWeightGrams += event.silverWeight;
      if (isSpecialCreationSku(event.sku)) {
        acc.specialNet += event.net;
        acc.specialPieces += event.quantity;
        acc.specialEstimatedCost += event.estimatedCost;
        acc.specialProfit += event.profit;
      }
      return acc;
    },
    {
      realizedNet: 0,
      realizedGross: 0,
      discount: 0,
      vat: 0,
      estimatedCost: 0,
      estimatedProfit: 0,
      margin: 0,
      backlogNet: 0,
      backlogGross: 0,
      backlogVat: 0,
      shippedPieces: 0,
      backlogPieces: 0,
      realizedOrderCount: 0,
      activeOrderCount: 0,
      averageOrderValue: 0,
      averageBasketSize: 0,
      silverWeightGrams: 0,
      silverWeightKg: 0,
      specialNet: 0,
      specialPieces: 0,
      specialEstimatedCost: 0,
      specialProfit: 0,
      specialCreations: 0,
    },
  );
  totals.specialCreations = new Set(
    dedupedRealizedEvents
      .filter((event) => isSpecialCreationSku(event.sku))
      .map((event) => `${event.orderId}::${event.lineId ?? ''}::${normalizeSpecialCreationNote(event.itemNote)}`),
  ).size;

  const backlogOrderIds = new Set<string>();
  backlogEvents.forEach((event) => {
    totals.backlogNet += event.net;
    totals.backlogGross += event.gross;
    totals.backlogVat += event.vat;
    totals.backlogPieces += event.quantity;
    backlogOrderIds.add(event.orderId);
  });

  const realizedOrderIds = new Set(dedupedRealizedEvents.map((event) => event.orderId));
  totals.realizedOrderCount = realizedOrderIds.size;
  totals.activeOrderCount = backlogOrderIds.size;
  totals.averageOrderValue = totals.realizedOrderCount > 0 ? totals.realizedNet / totals.realizedOrderCount : 0;
  totals.averageBasketSize = totals.realizedOrderCount > 0 ? totals.shippedPieces / totals.realizedOrderCount : 0;
  totals.margin = totals.realizedNet > 0 ? (totals.estimatedProfit / totals.realizedNet) * 100 : 0;
  totals.silverWeightKg = totals.silverWeightGrams / 1000;

  const costBreakdown = dedupedRealizedEvents.reduce(
    (acc, event) => {
      acc.silver += event.costBreakdown.silver;
      acc.labor += event.costBreakdown.labor;
      acc.materials += event.costBreakdown.materials;
      return acc;
    },
    { silver: 0, labor: 0, materials: 0 },
  );

  const topProductsMap = new Map<string, FinanceProductRanking>();
  const topVariantsMap = new Map<string, FinanceVariantRanking>();
  const topCollectionsMap = new Map<string, FinanceCollectionRanking>();
  const topCustomersMap = new Map<string, FinanceCustomerRanking>();
  const topSellersMap = new Map<string, FinanceSellerRanking>();
  const categoryMap = new Map<string, FinanceCategoryRanking>();
  const subcategoryMap = new Map<string, FinanceCategoryRanking>();
  const themeMap = new Map<ProductTheme, FinanceCategoryRanking>();
  const timeMap = new Map<string, FinanceTimePoint>();
  const timeOrderMap = new Map<string, number>();

  dedupedRealizedEvents.forEach((event) => {
    const isSpecialLine = isSpecialCreationSku(event.sku);

    const productKey = productRankingKey(event.sku, event.itemNote);
    const productRow = topProductsMap.get(productKey) || {
        key: productKey,
        sku: event.sku,
        image: event.productImage,
        itemNote: event.itemNote,
        revenue: 0,
        estimatedCost: 0,
        profit: 0,
        margin: 0,
        quantity: 0,
      };
    addRankingTotals(productRow, event);
    topProductsMap.set(productKey, productRow);

    const variantKey = variantRankingKey(event.sku, event.variantSuffix || '', event.itemNote);
    const variantRow = topVariantsMap.get(variantKey) || {
        key: variantKey,
        sku: event.sku,
        variantSuffix: normalizeVariantSuffix(event.variantSuffix),
        image: event.productImage,
        category: event.category,
        itemNote: event.itemNote,
        revenue: 0,
        estimatedCost: 0,
        profit: 0,
        margin: 0,
        quantity: 0,
      };
    addRankingTotals(variantRow, event);
    topVariantsMap.set(variantKey, variantRow);

    if (!isSpecialLine) {
      const unassigned = event.collectionId === null ? getUnassignedCollectionGroup(event) : null;
      const collectionKey = unassigned?.id || String(event.collectionId);
      const collectionRow = topCollectionsMap.get(collectionKey) || {
        key: collectionKey,
        id: event.collectionId,
        name: unassigned?.name || event.collectionName,
        revenue: 0,
        estimatedCost: 0,
        profit: 0,
        margin: 0,
        quantity: 0,
      };
      addRankingTotals(collectionRow, event);
      topCollectionsMap.set(collectionKey, collectionRow);

      const root = getProductCategoryRoot(event.category) || 'Χωρίς κατηγορία';
      const categoryRow = categoryMap.get(root) || {
        name: root,
        revenue: 0,
        estimatedCost: 0,
        profit: 0,
        margin: 0,
        quantity: 0,
      };
      addRankingTotals(categoryRow, event);
      categoryMap.set(root, categoryRow);
      const detail = event.category || 'Χωρίς κατηγορία';
      const subcategoryRow = subcategoryMap.get(detail) || {
        name: detail, revenue: 0, estimatedCost: 0, profit: 0, margin: 0, quantity: 0,
      };
      addRankingTotals(subcategoryRow, event);
      subcategoryMap.set(detail, subcategoryRow);
      const theme = event.theme || getProductTheme(event);
      const themeRow = themeMap.get(theme) || { name: productThemeLabel(theme), revenue: 0, estimatedCost: 0, profit: 0, margin: 0, quantity: 0 };
      addRankingTotals(themeRow, event);
      themeMap.set(theme, themeRow);
    }

    const shouldRankCustomer = !(event.customerId === RETAIL_CUSTOMER_ID || event.customerName === RETAIL_CUSTOMER_NAME);
    if (shouldRankCustomer) {
      const customerKey = event.customerId || event.customerName;
      const customerRow = topCustomersMap.get(customerKey) || {
        id: customerKey,
        name: event.customerName,
        revenue: 0,
        orders: 0,
      };
      customerRow.revenue += event.net;
      topCustomersMap.set(customerKey, customerRow);
    }

    if (event.sellerId) {
      const sellerRow = topSellersMap.get(event.sellerId) || {
        id: event.sellerId,
        name: event.sellerName || 'Πλασιέ',
        revenue: 0,
        earnedCommission: 0,
        pendingRevenue: 0,
        pendingCommission: 0,
        orders: 0,
      };
      sellerRow.revenue += event.net;
      sellerRow.earnedCommission += event.net * (event.sellerCommissionPercent / 100);
      topSellersMap.set(event.sellerId, sellerRow);
    }

    const timeKey = monthKey(event.date);
    const timeRow = timeMap.get(timeKey) || { name: timeKey, revenue: 0, profit: 0 };
    timeRow.revenue += event.net;
    timeRow.profit += event.profit;
    timeMap.set(timeKey, timeRow);
    const eventDate = new Date(event.date);
    const monthStart = new Date(eventDate.getFullYear(), eventDate.getMonth(), 1).getTime();
    timeOrderMap.set(timeKey, Math.min(timeOrderMap.get(timeKey) ?? monthStart, monthStart));
  });

  realizedOrderIds.forEach((orderId) => {
    const order = orders.find((item) => item.id === orderId);
    if (order?.seller_id) {
      const sellerRow = topSellersMap.get(order.seller_id);
      if (sellerRow) sellerRow.orders += 1;
    }
  });

  backlogEvents.forEach((event) => {
    if (!event.sellerId) return;
    const sellerRow = topSellersMap.get(event.sellerId) || {
      id: event.sellerId,
      name: event.sellerName || 'Πλασιέ',
      revenue: 0,
      earnedCommission: 0,
      pendingRevenue: 0,
      pendingCommission: 0,
      orders: 0,
    };
    sellerRow.pendingRevenue += event.net;
    sellerRow.pendingCommission += event.net * (event.sellerCommissionPercent / 100);
    topSellersMap.set(event.sellerId, sellerRow);
  });

  dedupedRealizedEvents.forEach((event) => {
    const customerKey = event.customerId || event.customerName;
    const customerRow = topCustomersMap.get(customerKey);
    if (customerRow) customerRow.orders = new Set(dedupedRealizedEvents.filter((row) => (row.customerId || row.customerName) === customerKey).map((row) => row.orderId)).size;
  });

  const legalDocuments = input.legalDocuments || [];
  const issuedLegal = legalDocuments.filter((document) => document.environment !== 'dev' && document.document_kind !== 'delivery_note' && document.status === 'issued' && isWithinFinancePeriod(document.issue_date || document.created_at, effectivePeriod));
  const legal: FinanceLegalReconciliation = {
    issuedNet: roundMoney(issuedLegal.reduce((sum, document) => sum + (document.document_kind === 'credit' ? -1 : 1) * (document.totals?.net || 0), 0)),
    issuedVat: roundMoney(issuedLegal.reduce((sum, document) => sum + (document.document_kind === 'credit' ? -1 : 1) * (document.totals?.vat || 0), 0)),
    issuedGross: roundMoney(issuedLegal.reduce((sum, document) => sum + (document.document_kind === 'credit' ? -1 : 1) * (document.totals?.gross || 0), 0)),
    issuedCount: issuedLegal.length,
    netGap: 0,
  };
  legal.netGap = roundMoney(totals.realizedNet - legal.issuedNet);

  const sortedTime = Array.from(timeMap.values())
    .sort((a, b) => (timeOrderMap.get(a.name) || 0) - (timeOrderMap.get(b.name) || 0))
    .map((item) => ({ ...item, revenue: roundMoney(item.revenue), profit: roundMoney(item.profit) }));

  const roundedTotals: FinanceTotals = {
    ...totals,
    realizedNet: roundMoney(totals.realizedNet),
    realizedGross: roundMoney(totals.realizedGross),
    discount: roundMoney(totals.discount),
    vat: roundMoney(totals.vat),
    estimatedCost: roundMoney(totals.estimatedCost),
    estimatedProfit: roundMoney(totals.estimatedProfit),
    backlogNet: roundMoney(totals.backlogNet),
    backlogGross: roundMoney(totals.backlogGross),
    backlogVat: roundMoney(totals.backlogVat),
    averageOrderValue: roundMoney(totals.averageOrderValue),
    silverWeightGrams: roundMoney(totals.silverWeightGrams),
    silverWeightKg: totals.silverWeightKg,
    specialNet: roundMoney(totals.specialNet),
    specialEstimatedCost: roundMoney(totals.specialEstimatedCost),
    specialProfit: roundMoney(totals.specialProfit),
  };

  const costWarnings = Array.from(new Set([...dedupedRealizedEvents, ...backlogEvents].map((event) => event.costWarning).filter((warning): warning is string => Boolean(warning))));

  return {
    period: effectivePeriod,
    resourceQuantities: summarizeResourceQuantities(dedupedRealizedEvents),
    backlogResourceQuantities: summarizeResourceQuantities(backlogEvents),
    labels: GREEK_LABELS,
    totals: roundedTotals,
    costBreakdown: {
      silver: roundMoney(costBreakdown.silver),
      labor: roundMoney(costBreakdown.labor),
      materials: roundMoney(costBreakdown.materials),
    },
    legal,
    events: {
      realized: dedupedRealizedEvents,
      backlog: backlogEvents,
    },
    itemsBreakdown: dedupedRealizedEvents,
    backlogBreakdown: backlogEvents,
    topProducts: sortRankings(Array.from(topProductsMap.values())),
    topVariants: sortRankings(Array.from(topVariantsMap.values())),
    topCollections: sortRankings(Array.from(topCollectionsMap.values())),
    topCustomers: Array.from(topCustomersMap.values())
      .map((item) => ({ ...item, revenue: roundMoney(item.revenue) }))
      .sort((a, b) => b.revenue - a.revenue),
    topSellers: Array.from(topSellersMap.values())
      .map((item) => ({
        ...item,
        revenue: roundMoney(item.revenue),
        earnedCommission: roundMoney(item.earnedCommission),
        pendingRevenue: roundMoney(item.pendingRevenue),
        pendingCommission: roundMoney(item.pendingCommission),
      }))
      .sort((a, b) => b.revenue + b.pendingRevenue - (a.revenue + a.pendingRevenue)),
    categoryChartData: sortRankings(Array.from(categoryMap.values())),
    subcategoryChartData: sortRankings(Array.from(subcategoryMap.values())),
    themeChartData: sortRankings(Array.from(themeMap.values())),
    timeChartData: sortedTime,
    costWarnings,
    isSingleOrder: orders.filter((order) => order.status !== OrderStatus.Cancelled).length === 1,
    totalRevenue: roundedTotals.realizedNet,
    totalProfit: roundedTotals.estimatedProfit,
    totalCost: roundedTotals.estimatedCost,
    totalItems: roundedTotals.shippedPieces,
    totalItemsSold: roundedTotals.shippedPieces,
    orderCount: roundedTotals.realizedOrderCount,
    avgOrderValue: roundedTotals.averageOrderValue,
    averageOrderValue: roundedTotals.averageOrderValue,
    avgBasketSize: roundedTotals.averageBasketSize,
    avgMargin: roundedTotals.margin,
    profitMargin: roundedTotals.margin,
    cogsPercent: roundedTotals.realizedNet > 0 ? (roundedTotals.estimatedCost / roundedTotals.realizedNet) * 100 : 0,
    silverSoldWeight: roundedTotals.silverWeightGrams,
    silverSoldKg: roundedTotals.silverWeightKg,
    silverCostSum: roundMoney(costBreakdown.silver),
    laborCostSum: roundMoney(costBreakdown.labor),
    materialCostSum: roundMoney(costBreakdown.materials),
  };
}

export function buildFinanceAnalytics(input: FinanceAnalyticsInput): FinanceAnalytics {
  return rankFinanceAnalyticsFromEvents(input, buildFinanceLineEvents(input));
}
