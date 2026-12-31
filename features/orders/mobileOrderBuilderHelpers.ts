import { Customer, Order, OrderItem, Product, ProductVariant, VatRegime } from '../../types';
import { normalizedIncludes } from '../../utils/greekSearch';
import { getVariantComponents } from '../../utils/pricingEngine';
import { getSizingInfo, ProductSizingInfo } from '../../utils/sizing';
import { assignMissingOrderLineIds, getOrderItemMatchKey } from '../../utils/orderItemMatch';
import { getSpecialCreationProductStub, isSpecialCreationSku } from '../../utils/specialCreationSku';
import { calculateOrderFinancials } from './orderFinancials';
import { getOrderCatalogPrice, getOrderPriceMode, type OrderPriceMode } from '../../utils/orderPricing';

export interface MobileOrderBuilderDraftState {
  customerName: string;
  customerPhone: string;
  customerId: string | null;
  items: OrderItem[];
  vatRate: number;
  discountPercent: number;
  orderNotes: string;
  retailClientLabel?: string;
  priceMode?: OrderPriceMode;
}

export interface MobileOrderBuilderItemEditState {
  editFinish: string;
  editVariantSuffix: string;
  editSizeInfo: string;
  editCordColor?: OrderItem['cord_color'];
  editEnamelColor?: OrderItem['enamel_color'];
}

/** Adds a line on top, or raises the quantity of the same line when it is already in the order. */
export function addMobileOrderBuilderItem(items: OrderItem[], added: OrderItem): OrderItem[] {
  const key = getOrderItemMatchKey(added);
  const index = items.findIndex((item) => getOrderItemMatchKey(item) === key);
  if (index < 0) return [added, ...items];
  return items.map((item, position) => position === index ? { ...item, quantity: item.quantity + added.quantity } : item);
}

/** Takes back what {@link addMobileOrderBuilderItem} added. */
export function undoMobileOrderBuilderItem(items: OrderItem[], added: OrderItem): OrderItem[] {
  const key = getOrderItemMatchKey(added);
  return items
    .map((item) => getOrderItemMatchKey(item) === key ? { ...item, quantity: item.quantity - added.quantity } : item)
    .filter((item) => item.quantity > 0);
}

export function buildMobileOrderBuilderItems(
  items: OrderItem[],
  products: Product[],
): OrderItem[] {
  return assignMissingOrderLineIds(items).map((item) => {
    if (isSpecialCreationSku(item.sku)) {
      return { ...item, product_details: getSpecialCreationProductStub() };
    }
    const product = products.find((candidate) => candidate.sku === item.sku);
    return { ...item, product_details: product || item.product_details };
  });
}

export function buildMobileOrderBuilderVariantGroups(product: Product | null | undefined) {
  if (!product?.variants?.length) return {} as Record<string, ProductVariant[]>;
  const groups: Record<string, ProductVariant[]> = {};
  const order = ['', 'P', 'X', 'D', 'H'];

  product.variants.forEach((variant) => {
    const { finish } = getVariantComponents(variant.suffix, product.gender);
    const code = finish.code ?? '';
    if (!groups[code]) groups[code] = [];
    groups[code].push(variant);
  });

  order.forEach((code) => {
    if (groups[code]) groups[code].sort((a, b) => a.suffix.localeCompare(b.suffix));
  });
  return groups;
}

export function buildMobileOrderBuilderFinishOrder(variantsByFinish: Record<string, ProductVariant[]>) {
  return ['', 'P', 'X', 'D', 'H'].filter((code) => variantsByFinish[code]?.length);
}

export function buildMobileOrderBuilderEditingProduct(
  editingItem: Order['items'][number] | null | undefined,
  products: Product[],
): Product | null {
  if (!editingItem) return null;
  return products.find((product) => product.sku === editingItem.sku) || editingItem.product_details || null;
}

export function buildMobileOrderBuilderEditingSizeMode(product: Product | null): ProductSizingInfo | null {
  if (!product) return null;
  return getSizingInfo(product);
}

export function buildMobileOrderBuilderEditVariantsByFinish(product: Product | null) {
  return buildMobileOrderBuilderVariantGroups(product);
}

export function buildMobileOrderBuilderEditFinishOptions(editVariantsByFinish: Record<string, ProductVariant[]>) {
  const preferred = ['', 'P', 'X', 'D', 'H'].filter((code) => editVariantsByFinish[code]?.length);
  const extras = Object.keys(editVariantsByFinish).filter((code) => !preferred.includes(code));
  return [...preferred, ...extras];
}

export function buildMobileOrderBuilderEditStoneOptions(
  editVariantsByFinish: Record<string, ProductVariant[]>,
  editFinish: string,
) {
  return editVariantsByFinish[editFinish] || [];
}

export function buildMobileOrderBuilderCustomerSuggestions(customers: Customer[] | undefined, customerName: string) {
  if (!customers || !customerName) return [];
  return customers.filter(
    (customer) =>
      normalizedIncludes(customer.full_name, customerName) ||
      (customer.phone && customer.phone.includes(customerName))
  ).slice(0, 5);
}

export function calculateMobileOrderBuilderTotals(
  items: OrderItem[],
  discountPercent: number,
  vatRate: number,
) {
  const values = calculateOrderFinancials(items, discountPercent, vatRate);
  return {
    subtotal: values.saleSubtotal,
    discountAmount: values.discountAmount,
    netAmount: values.saleNet,
    vatAmount: values.saleVat,
    grandTotal: values.payableNow,
    consignmentSubtotal: values.consignmentSubtotal,
    consignmentValue: values.consignmentValue,
  };
}

export const buildMobileOrderBuilderTotals = calculateMobileOrderBuilderTotals;

export function buildMobileOrderBuilderItemUpdate(
  items: OrderItem[],
  itemIndex: number,
  nextVariantSuffix: string | undefined,
  nextSizeInfo: string | undefined,
  nextCordColor: OrderItem['cord_color'] | undefined,
  nextEnamelColor: OrderItem['enamel_color'] | undefined,
  products: Product[],
) {
  if (itemIndex < 0 || itemIndex >= items.length) return items;

  const current = items[itemIndex];
  if (isSpecialCreationSku(current.sku)) return items;

  const product = products.find((candidate) => candidate.sku === current.sku) || current.product_details;
  const nextPrice = product
    ? getOrderCatalogPrice(product, nextVariantSuffix, current.price_mode)
    : current.price_at_order;

  const edited: OrderItem = {
    ...current,
    variant_suffix: nextVariantSuffix,
    size_info: nextSizeInfo,
    cord_color: nextCordColor,
    enamel_color: nextEnamelColor,
    price_at_order: nextPrice,
    price_override: undefined,
    product_details: product || current.product_details,
  };

  const mergeIdx = items.findIndex(
    (candidate, index) =>
      index !== itemIndex &&
      getOrderItemMatchKey(candidate) === getOrderItemMatchKey(edited)
  );

  if (mergeIdx !== -1) {
    const merged = [...items];
    merged[mergeIdx] = {
      ...merged[mergeIdx],
      quantity: merged[mergeIdx].quantity + edited.quantity,
    };
    merged.splice(itemIndex, 1);
    return merged;
  }

  const updated = [...items];
  updated[itemIndex] = edited;
  return updated;
}

export function buildMobileOrderBuilderItemEditState(
  item: Order['items'][number] | null | undefined,
  products: Product[],
): MobileOrderBuilderItemEditState {
  if (!item) {
    return {
      editFinish: '',
      editVariantSuffix: '',
      editSizeInfo: '',
      editCordColor: undefined,
      editEnamelColor: undefined,
    };
  }

  const product = buildMobileOrderBuilderEditingProduct(item, products);
  const variants = product?.variants || [];

  if (variants.length > 0) {
    const currentSuffix = item.variant_suffix ?? '';
    const safeSuffix = variants.some((variant) => variant.suffix === currentSuffix) ? currentSuffix : variants[0].suffix;
    const { finish } = getVariantComponents(safeSuffix, product?.gender);
    return {
      editFinish: finish.code ?? '',
      editVariantSuffix: safeSuffix,
      editSizeInfo: item.size_info || '',
      editCordColor: item.cord_color,
      editEnamelColor: item.enamel_color,
    };
  }

  return {
    editFinish: '',
    editVariantSuffix: '',
    editSizeInfo: item.size_info || '',
    editCordColor: item.cord_color,
    editEnamelColor: item.enamel_color,
  };
}

function slimDraft(draft: MobileOrderBuilderDraftState) {
  return {
    customerName: draft.customerName,
    customerPhone: draft.customerPhone,
    customerId: draft.customerId,
    items: draft.items.map(({ product_details, ...rest }) => rest),
    vatRate: draft.vatRate,
    discountPercent: draft.discountPercent,
    orderNotes: draft.orderNotes,
    retailClientLabel: draft.retailClientLabel,
    priceMode: draft.priceMode,
  };
}

export function serializeMobileOrderBuilderDraft(draft: MobileOrderBuilderDraftState, working?: MobileOrderBuilderDraftState | null, awaitingLegacy = false) {
  // One setItem replaces the entire pair or neither, including on quota failure.
  return JSON.stringify({ ...slimDraft(draft), ...(working && { working: slimDraft(working) }), ...(awaitingLegacy && { awaitingLegacy: true }) });
}

export function parseMobileOrderBuilderDraft(raw: string): MobileOrderBuilderDraftState | null {
  try {
    const draft = JSON.parse(raw);
    if (!draft || typeof draft !== 'object') return null;
    return {
      customerName: draft.customerName || '',
      customerPhone: draft.customerPhone || '',
      customerId: draft.customerId || null,
      items: Array.isArray(draft.items) ? draft.items : [],
      vatRate: draft.vatRate ?? VatRegime.Standard,
      discountPercent: draft.discountPercent ?? 0,
      orderNotes: draft.orderNotes || '',
      retailClientLabel: draft.retailClientLabel,
      priceMode: draft.priceMode === 'retail' ? 'retail' : getOrderPriceMode(draft.items || []),
    };
  } catch {
    return null;
  }
}

export const LEGACY_MOBILE_DRAFT_KEY = 'seller_order_draft';
export const mobileDraftKey = (owner: string) => `${LEGACY_MOBILE_DRAFT_KEY}:${owner}`;

export function readMobileDraftSession(owner: string | null) {
  const empty = { pending: null, working: null, legacy: null } as {
    pending: MobileOrderBuilderDraftState | null;
    working: MobileOrderBuilderDraftState | null;
    legacy: string | null;
  };
  if (!owner) return empty;
  try {
    const own = sessionStorage.getItem(mobileDraftKey(owner));
    const stored = own ? JSON.parse(own) : null;
    // A legacy draft has no owner. Do not copy it to a login or remove it until
    // someone explicitly answers. Only that login's B may reopen automatically.
    const legacy = own === null || stored?.awaitingLegacy === true
      ? sessionStorage.getItem(LEGACY_MOBILE_DRAFT_KEY) : null;
    const raw = legacy ?? own;
    if (!raw) return empty;
    const pending = parseMobileOrderBuilderDraft(raw);
    if (!pending || (!pending.customerName && !pending.items.length)) return empty;
    const working = legacy && own ? parseMobileOrderBuilderDraft(own)
      : stored?.working ? parseMobileOrderBuilderDraft(JSON.stringify(stored.working)) : null;
    return { pending, working, legacy };
  } catch {
    return empty;
  }
}

export function hydrateMobileOrderBuilderDraft(
  draft: MobileOrderBuilderDraftState,
  products: Product[],
) {
  return {
    customerName: draft.customerName,
    customerPhone: draft.customerPhone,
    customerId: draft.customerId,
    items: buildMobileOrderBuilderItems(draft.items, products),
    vatRate: draft.vatRate,
    discountPercent: draft.discountPercent,
    orderNotes: draft.orderNotes,
    retailClientLabel: draft.retailClientLabel,
    priceMode: draft.priceMode || getOrderPriceMode(draft.items),
  };
}
