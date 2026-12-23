import { isSystemCustomerId } from './retailConstants';
import {
  AadeDocumentType,
  AadeIssuableDocumentType,
  AadeProxyResult,
  AadeTransmittedDocsParseResult,
  AadeVatRegistryResult,
  Customer,
  Gender,
  LegalDeliveryDetails,
  LegalDocument,
  LegalDocumentKind,
  LegalDocumentLine,
  LegalNumberingAlignmentPreview,
  LegalNumberingSequence,
  LegalIncomeClassification,
  LegalParty,
  LegalPartyAddress,
  LegalSettings,
  LegalIssuerSettings,
  LegalSystemItem,
  Supplier,
  SupplierLegalProfile,
  LegalSyncParams,
  LegalTotals,
  LegalValidationIssue,
  Material,
  Order,
  OrderItem,
  OrderShipment,
  OrderShipmentItem,
  PlatingType,
  Product,
  ProductionType,
  PublicVatLookupResult,
  ProformaDocument,
  ProformaDocumentLine,
} from '../types';
import { STONE_CODES_MEN, STONE_CODES_WOMEN } from '../constants';
import { resolveInvoiceTotalWeight } from './invoiceTotalWeight';
import { composeBranchAddress, primaryBranch } from '../features/customers/customerLocation';
import { formatDecimal, getVariantComponents } from './pricingEngine';
import {
  isLegalRepairItemCode,
  isLegalReservedItemCode,
  isLegalShippingItemCode,
  LEGAL_REPAIR_ITEM_CODE,
  LEGAL_REPAIR_ITEM_DESCRIPTION,
  LEGAL_REPAIR_ITEM_NAME,
  LEGAL_SHIPPING_ITEM_CODE,
  LEGAL_SHIPPING_ITEM_DESCRIPTION,
} from './legalItemCodes';
import { findLegalSystemItem, legalSystemItemProducts, normalizeLegalSystemCode } from './legalSystemItems';
import { getLegalLineUnit, getLegalLineUnitMeta } from './legalUnits';

export {
  isLegalRepairItemCode,
  isLegalReservedItemCode,
  isLegalShippingItemCode,
  LEGAL_REPAIR_ITEM_CODE,
  LEGAL_REPAIR_ITEM_DESCRIPTION,
  LEGAL_REPAIR_ITEM_NAME,
  LEGAL_SHIPPING_ITEM_CODE,
  LEGAL_SHIPPING_ITEM_DESCRIPTION,
} from './legalItemCodes';

export const LEGAL_SETTINGS_ID = '00000000-0000-0000-0000-000000000091';

export const AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES = [
  '1.1', '1.2', '1.3', '1.4', '1.5', '1.6',
  '2.1', '2.2', '2.3', '2.4',
  '5.1', '5.2',
  '9.1', '9.2', '9.3',
] as const satisfies readonly AadeDocumentType[];

export type AadeWholesaleArchiveDocumentType =
  typeof AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES[number];

const AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPE_SET = new Set<string>(
  AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES,
);

export function isWholesaleAadeDocumentType(
  value?: string | null,
): value is AadeWholesaleArchiveDocumentType {
  return AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPE_SET.has(String(value || '').trim());
}

export function resolveWholesaleAadeSyncDocumentTypes(
  requestedType?: string | null,
): AadeWholesaleArchiveDocumentType[] {
  const normalizedType = String(requestedType || '').trim();
  if (!normalizedType) return [...AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES];
  if (!isWholesaleAadeDocumentType(normalizedType)) {
    throw new Error(
      `Ο τύπος ΑΑΔΕ ${normalizedType} δεν ανήκει στο αρχείο χονδρικής. `
      + 'Επιτρέπονται μόνο τιμολόγια χονδρικής, πιστωτικά και παραστατικά διακίνησης.',
    );
  }
  return [normalizedType];
}

export function getHighestAadeMark(values: Array<string | number | null | undefined>): string {
  let highest = 0n;
  for (const value of values) {
    const normalized = String(value ?? '').trim();
    if (!/^\d+$/.test(normalized)) continue;
    const candidate = BigInt(normalized);
    if (candidate > highest) highest = candidate;
  }
  return highest.toString();
}

/**
 * A legal-document-only catalog entry. It deliberately has no database row and
 * must never be exposed by the general product registry or inventory modules.
 */
export const LEGAL_VIRTUAL_SHIPPING_PRODUCT: Product = {
  sku: LEGAL_SHIPPING_ITEM_CODE,
  prefix: LEGAL_SHIPPING_ITEM_CODE,
  category: LEGAL_SHIPPING_ITEM_DESCRIPTION,
  description: LEGAL_SHIPPING_ITEM_DESCRIPTION,
  gender: Gender.Unisex,
  image_url: null,
  weight_g: 0,
  plating_type: PlatingType.None,
  production_type: ProductionType.Imported,
  active_price: 6,
  draft_price: 6,
  selling_price: 6,
  stock_qty: 0,
  sample_qty: 0,
  molds: [],
  is_component: false,
  variants: [],
  recipe: [],
  labor: {
    casting_cost: 0,
    setter_cost: 0,
    technician_cost: 0,
    stone_setting_cost: 0,
    plating_cost_x: 0,
    plating_cost_d: 0,
    subcontract_cost: 0,
  },
  collections: [],
};

export const LEGAL_VIRTUAL_REPAIR_PRODUCT: Product = {
  sku: LEGAL_REPAIR_ITEM_CODE,
  prefix: LEGAL_REPAIR_ITEM_CODE,
  category: LEGAL_REPAIR_ITEM_NAME,
  description: LEGAL_REPAIR_ITEM_DESCRIPTION,
  gender: Gender.Unisex,
  image_url: null,
  weight_g: 0,
  plating_type: PlatingType.None,
  production_type: ProductionType.Imported,
  active_price: 1,
  draft_price: 1,
  selling_price: 1,
  stock_qty: 0,
  sample_qty: 0,
  molds: [],
  is_component: false,
  variants: [],
  recipe: [],
  labor: {
    casting_cost: 0,
    setter_cost: 0,
    technician_cost: 0,
    stone_setting_cost: 0,
    plating_cost_x: 0,
    plating_cost_d: 0,
    subcontract_cost: 0,
  },
  collections: [],
};

export function getLegalDocumentCatalogProducts(products: Product[], systemItems: LegalSystemItem[] = []): Product[] {
  const custom = legalSystemItemProducts(systemItems);
  const customCodes = new Set(custom.map((product) => normalizeLegalSystemCode(product.sku)));
  return [
    LEGAL_VIRTUAL_SHIPPING_PRODUCT,
    LEGAL_VIRTUAL_REPAIR_PRODUCT,
    ...custom,
    ...products.filter((product) =>
      !isLegalReservedItemCode(product.sku) && !isLegalReservedItemCode(product.prefix)
      && !customCodes.has(normalizeLegalSystemCode(product.sku))
    ),
  ];
}

/**
 * After a catalogue pick: a user system code opens in its own unit (quantity 1 of
 * that unit, e.g. 1 gr = 0.001 kg); any other product goes back to pieces.
 */
export function applyLegalSystemItemToLine<T extends LegalDocumentLine>(line: T, systemItems: LegalSystemItem[] | null | undefined): T {
  const item = findLegalSystemItem(systemItems, line.sku || line.item_code);
  const { display_unit: _previousUnit, ...metadata } = line.source_metadata || {};
  if (!item) {
    if (getLegalLineUnit(line) === 'pcs') return line;
    return { ...line, measurement_unit: 1, quantity: 1, source_metadata: metadata };
  }
  const meta = getLegalLineUnitMeta(item.unit);
  const hasOriginalPrice = metadata.original_unit_price !== undefined && metadata.original_unit_price !== null;
  // System codes are not catalogue products: no «Συνολικό Βάρος» applies (a gram line is its own weight).
  delete metadata.invoice_total_weight_g;
  delete metadata.invoice_total_weight_source;
  delete metadata.invoice_total_weight_missing_items;
  return {
    ...line,
    sku: item.code,
    item_code: item.code,
    description: item.description,
    measurement_unit: meta.aadeCode,
    quantity: meta.factor,
    source_metadata: {
      ...metadata,
      ...(item.unit === 'g' ? { display_unit: 'g' as const } : {}),
      ...(hasOriginalPrice ? { original_unit_price: line.unit_price } : {}),
    },
  };
}

export function isLegalDocumentEditable(document: Pick<LegalDocument, 'status'>): boolean {
  return document.status === 'draft' || document.status === 'failed';
}

export const DEFAULT_LEGAL_SETTINGS: LegalSettings = {
  id: LEGAL_SETTINGS_ID,
  environment: 'dev',
  issuer: {
    country: 'GR',
    branch: 0,
    business_name: 'ILIOS KOSMIMA',
    vat_number: '',
    address: {
      street: '',
      number: '',
      postal_code: '',
      city: '',
    },
    phone: '2104905405',
    email: 'ilioskosmima@gmail.com',
  },
  default_payment_method: 5,
  default_vat_exemption_category: null,
  default_income_classification_category: 'category1_1',
  default_income_classification_type: 'E3_561_001',
  inhouse_income_classification_category: 'category1_1',
  inhouse_income_classification_type: 'E3_561_001',
  imported_income_classification_category: 'category1_1',
  imported_income_classification_type: 'E3_561_001',
  default_move_purpose: 1,
  loading_address: {
    street: '',
    number: '',
    postal_code: '',
    city: '',
  },
  require_aade_credentials: true,
};

export const LEGAL_DOCUMENT_KIND_LABELS: Record<LegalDocumentKind, string> = {
  invoice: 'Τιμολόγιο Πώλησης',
  delivery_note: 'Δελτίο Αποστολής',
  invoice_delivery: 'Τιμολόγιο - Δελτίο Αποστολής',
  credit: 'Πιστωτικό Τιμολόγιο',
};

export function getLegalDocumentKindLabel(kind: LegalDocumentKind, aadeDocumentType?: string | null): string {
  if (aadeDocumentType === '2.1') return 'Τιμολόγιο Παροχής Υπηρεσιών';
  if (aadeDocumentType === '5.1') return 'Πιστωτικό Τιμολόγιο / Συσχετιζόμενο';
  if (aadeDocumentType === '5.2') return 'Πιστωτικό Τιμολόγιο / Μη Συσχετιζόμενο';
  return LEGAL_DOCUMENT_KIND_LABELS[kind];
}

export const PAYMENT_METHOD_LABELS: Record<number, string> = {
  1: 'Επαγ. λογαριασμός ημεδαπής',
  2: 'Επαγ. λογαριασμός αλλοδαπής',
  3: 'Μετρητά',
  4: 'Επιταγή',
  5: 'Επί πιστώσει',
  6: 'Web Banking',
  7: 'POS / e-POS',
  8: 'Άμεσες πληρωμές IRIS',
};

export const PAYMENT_METHOD_CODES = [5, 1, 2, 3, 4, 6, 7, 8];

export const SBZ_OWN_MEANS_DISPATCH_METHOD = 'Ίδια μέσα';
/** Third-party carrier — a transport company or a courier (ACS, Speedex…). Brings its own vehicle. */
export const SBZ_CARRIER_DISPATCH_METHOD = 'Μεταφορική';
/** Retired separate «Courier» choice; stored documents with it read as «Μεταφορική». */
export const LEGACY_COURIER_DISPATCH_METHOD = 'Courier / ταχυμεταφορά';
export const SBZ_DISPATCH_METHODS = [SBZ_CARRIER_DISPATCH_METHOD, SBZ_OWN_MEANS_DISPATCH_METHOD] as const;

/** Carrier label for print/UI: a named carrier, else «Ίδια μέσα» only when that is the dispatch method. */
export function resolveLegalCarrierLabel(delivery?: Pick<LegalDeliveryDetails, 'dispatch_method' | 'carrier_name'> | null): string | null {
  const name = String(delivery?.carrier_name ?? '').trim();
  if (name) return name;
  return resolveSbzDispatchMethod(delivery) === SBZ_OWN_MEANS_DISPATCH_METHOD ? SBZ_OWN_MEANS_DISPATCH_METHOD : null;
}
export const DEFAULT_SBZ_DISPATCH_METHOD = 'Μεταφορική';
export const SBZ_DISPATCH_PLACE_FROM = 'Έδρα μας';

export function resolveSbzDispatchMethod(delivery?: Pick<LegalDeliveryDetails, 'dispatch_method'> | null): string {
  const value = String(delivery?.dispatch_method ?? '').trim();
  if (value === LEGACY_COURIER_DISPATCH_METHOD) return SBZ_CARRIER_DISPATCH_METHOD;
  return value || DEFAULT_SBZ_DISPATCH_METHOD;
}

/**
 * «Όχημα» for print/UI. Own means: our plate (null = missing). A third-party carrier
 * declares its vehicle when it scans the QR (RegisterTransfer), so unless a plate is
 * known the document says so instead of showing an empty field.
 */
export function resolveLegalVehicleLabel(delivery?: Pick<LegalDeliveryDetails, 'dispatch_method' | 'vehicle_number' | 'carrier_vehicle_number'> | null): string | null {
  const plate = String(delivery?.vehicle_number || delivery?.carrier_vehicle_number || '').trim();
  if (plate) return plate;
  return resolveSbzDispatchMethod(delivery) === SBZ_OWN_MEANS_DISPATCH_METHOD ? null : 'Δηλώνεται από τον μεταφορέα';
}

const LEGAL_COUNTRY_CODES = [
  'GR', 'CY', 'DE', 'IT', 'FR', 'ES', 'NL', 'BE', 'AT', 'BG', 'RO', 'PL', 'CZ', 'HU', 'PT',
  'SE', 'DK', 'FI', 'IE', 'LU', 'MT', 'SI', 'SK', 'HR', 'LT', 'LV', 'EE', 'GB', 'US', 'CH',
  'TR', 'AL', 'MK', 'RS', 'BA', 'ME', 'UA', 'CN', 'IN', 'AE', 'IL', 'EG', 'AU', 'CA', 'JP',
] as const;

export function normalizeLegalCountryCode(country?: string | null): string {
  const value = String(country || 'GR').trim().toUpperCase();
  if (!value || value === 'EL' || value === 'GRC') return 'GR';
  return value;
}

export function formatCountryDisplayName(country?: string | null): string {
  const code = normalizeLegalCountryCode(country);
  try {
    return new Intl.DisplayNames(['el'], { type: 'region' }).of(code) || (code === 'GR' ? 'Ελλάδα' : code);
  } catch {
    return code === 'GR' ? 'Ελλάδα' : code;
  }
}

export function listLegalCountryOptions(current?: string | null): Array<{ value: string; label: string }> {
  const extra = ['GR', 'CY'];
  const currentCode = current ? normalizeLegalCountryCode(current) : '';
  const codes = Array.from(new Set([...extra, ...LEGAL_COUNTRY_CODES, currentCode].filter(Boolean)));
  const preferred = new Set(extra);
  const options = codes.map((value) => ({ value, label: formatCountryDisplayName(value) }));
  return [
    ...extra.map((value) => options.find((option) => option.value === value)!),
    ...options.filter((option) => !preferred.has(option.value)).sort((a, b) => a.label.localeCompare(b.label, 'el')),
  ];
}

export function formatSbzDispatchPlace(address?: LegalPartyAddress | null, country?: string | null): string {
  if (!address) return '';
  const street = [address.street, address.number].filter((part) => String(part ?? '').trim()).join(' ').trim();
  const city = [address.postal_code, address.city].filter((part) => String(part ?? '').trim()).join(' ').trim();
  return [street, city, formatCountryDisplayName(country)].filter(Boolean).join(', ');
}

const hasAddress = (address?: LegalPartyAddress | null) => Boolean(address?.street?.trim() || address?.city?.trim());

/** «Από»: the dedicated loading address when filled in settings, otherwise the issuer's seat (έδρα). */
export function resolveLegalLoadingAddress(settings: Pick<LegalSettings, 'loading_address' | 'issuer'>): LegalPartyAddress | null {
  if (hasAddress(settings.loading_address)) return { ...settings.loading_address! };
  return hasAddress(settings.issuer?.address) ? { ...settings.issuer.address! } : null;
}

/**
 * «Προς» after the counterpart changes: a customer's preferred delivery point (or seat),
 * a partner's seat. Loading falls back to the issuer seat when still empty.
 */
export function withCounterpartDeliveryDefaults(document: LegalDocument, settings: LegalSettings, customer?: Customer | null): LegalDocument {
  if (!document.delivery) return document;
  const destination = (customer ? resolveCustomerDeliveryAddress(customer) : null) || document.counterpart.address || null;
  return {
    ...document,
    delivery: {
      ...document.delivery,
      delivery_address: destination ? { ...destination } : document.delivery.delivery_address || null,
      loading_address: hasAddress(document.delivery.loading_address) ? document.delivery.loading_address : resolveLegalLoadingAddress(settings),
    },
  };
}

export const SERVICE_INVOICE_DEFAULT_MOVE_PURPOSE = 7;

export function resolveLegalMovePurpose(
  existing?: number | null,
  settings?: Pick<LegalSettings, 'default_move_purpose'> | null,
  aadeDocumentType?: string | null,
): number {
  if (Number(existing)) return Number(existing);
  if (aadeDocumentType === '2.1') return SERVICE_INVOICE_DEFAULT_MOVE_PURPOSE;
  return settings?.default_move_purpose || 1;
}

export function applyIssuerSettingsToDocument(document: LegalDocument, settings: LegalSettings): LegalDocument {
  if (!isLegalDocumentEditable(document)) return document;
  return { ...document, issuer: { ...settings.issuer } };
}

export function buildPdfDispatchDetails(
  settings: LegalSettings,
  customer?: Customer | null,
  existing?: LegalDeliveryDetails | null,
  counterpartAddress?: LegalPartyAddress | null,
  aadeDocumentType?: string | null,
): LegalDeliveryDetails {
  return {
    dispatch_method: resolveSbzDispatchMethod(existing),
    move_purpose: resolveLegalMovePurpose(existing?.move_purpose, settings, aadeDocumentType),
    delivery_address: existing?.delivery_address
      || resolveCustomerDeliveryAddress(customer)
      || counterpartAddress
      || null,
  };
}

/** Official myDATA vatCategory codes — each code is distinct even when the rate matches (e.g. 6 vs 10). */
export const AADE_VAT_CATEGORY_OPTIONS = [
  { value: 0.24, category: 1, label: '24%' },
  { value: 0.17, category: 4, label: '17%' },
  { value: 0.13, category: 2, label: '13%' },
  { value: 0.09, category: 5, label: '9%' },
  { value: 0.06, category: 3, label: '6%' },
  { value: 0.04, category: 6, label: '4%' },
  { value: 0.03, category: 9, label: '3%' },
  { value: 0, category: 7, label: '0% · Άνευ ΦΠΑ (απαιτεί αιτία)' },
  { value: 0, category: 8, label: 'Λογιστική εγγραφή χωρίς ΦΠΑ (π.χ. μισθοδοσία, αποσβέσεις)' },
  { value: 0.04, category: 10, label: '4% αρ.31 ν.5057/2023' },
];

/** Practical subset for invoice line rows (excludes category 8 — accounting entries, not sales invoices). */
export const AADE_VAT_CATEGORY_LINE_OPTIONS = AADE_VAT_CATEGORY_OPTIONS.filter((option) => option.category !== 8);

/**
 * Official myDATA vatExemptionCategory values.
 * Source: myDATA REST API v2.0.1, Appendix 8.3, current VAT Code (ν. 5144/2024).
 */
export const AADE_VAT_EXEMPTION_CATEGORY_OPTIONS = [
  { category: 1, label: 'Πράξη εκτός πεδίου εφαρμογής ΦΠΑ', guidance: 'Για πράξεις εκτός πεδίου ΦΠΑ. Περιλαμβάνει συναλλαγές προς το ειδικό φορολογικό έδαφος του Αγίου Όρους, μόνο όταν πληρούνται η Π.7395/4269/1987 και τα απαιτούμενα δικαιολογητικά. Δεν είναι γενική απαλλαγή πώλησης.', description: 'Χωρίς ΦΠΑ - άρθρο 2 και 3 του Κώδικα ΦΠΑ' },
  { category: 2, label: 'Πράξη που δεν θεωρείται παράδοση αγαθών', guidance: 'Μόνο όταν η συγκεκριμένη πράξη δεν αποτελεί φορολογητέα παράδοση αγαθών κατά τον Κώδικα ΦΠΑ.', description: 'Χωρίς ΦΠΑ - άρθρο 5 του Κώδικα ΦΠΑ' },
  { category: 3, label: 'Αγαθά με τόπο φορολόγησης εκτός Ελλάδας', guidance: 'Για παράδοση αγαθών της οποίας ο φορολογικός τόπος, βάσει των κανόνων του Κώδικα, δεν είναι η Ελλάδα.', description: 'Χωρίς ΦΠΑ - άρθρο 17 του Κώδικα ΦΠΑ' },
  { category: 4, label: 'Υπηρεσίες με τόπο φορολόγησης εκτός Ελλάδας', guidance: 'Για υπηρεσία που φορολογείται σε άλλη χώρα βάσει των κανόνων τόπου παροχής. Ελέγξτε ιδίως χώρα και ιδιότητα του πελάτη.', description: 'Χωρίς ΦΠΑ - άρθρο 18 του Κώδικα ΦΠΑ' },
  { category: 5, label: 'Ειδική περίπτωση χρόνου γένεσης ΦΠΑ', guidance: 'Τεχνική περίπτωση που συνδέεται με τον χρόνο γένεσης της φορολογικής υποχρέωσης· χρησιμοποιείται μόνο με λογιστική επιβεβαίωση.', description: 'Χωρίς ΦΠΑ - άρθρο 21 του Κώδικα ΦΠΑ' },
  { category: 6, label: 'Ποσό εκτός φορολογητέας αξίας', guidance: 'Για ποσά που ο Κώδικας δεν περιλαμβάνει στη φορολογητέα αξία. Δεν είναι γενικός τρόπος μη χρέωσης ΦΠΑ.', description: 'Χωρίς ΦΠΑ - άρθρο 24 του Κώδικα ΦΠΑ' },
  { category: 7, label: 'Απαλλαγή στο εσωτερικό της χώρας', guidance: 'Για συγκεκριμένες εγχώριες απαλλαγές, ενδεικτικά ορισμένες πράξεις υγείας, εκπαίδευσης, ασφάλισης ή μίσθωσης. Επιβεβαιώστε ότι καλύπτεται η συγκεκριμένη δραστηριότητα.', description: 'Χωρίς ΦΠΑ - άρθρο 27 του Κώδικα ΦΠΑ' },
  { category: 8, label: 'Εξαγωγή εκτός ΕΕ / διεθνής μεταφορά', guidance: 'Για εξαγωγές εκτός ΕΕ και τις συναφείς απαλλασσόμενες πράξεις ή διεθνείς μεταφορές, με τα απαιτούμενα αποδεικτικά.', description: 'Χωρίς ΦΠΑ - άρθρο 29 του Κώδικα ΦΠΑ' },
  { category: 9, label: 'Διεθνής διακίνηση υπό ειδικό καθεστώς', guidance: 'Για ειδικές περιπτώσεις διεθνούς διακίνησης αγαθών, τελωνειακών καθεστώτων ή χώρων που καλύπτει το άρθρο 30.', description: 'Χωρίς ΦΠΑ - άρθρο 30 του Κώδικα ΦΠΑ' },
  { category: 10, label: 'Παράδοση μέσω φορολογικής αποθήκης', guidance: 'Για πράξεις που υπάγονται στο ειδικό καθεστώς φορολογικών αποθηκών εκτός τελωνειακής νομοθεσίας.', description: 'Χωρίς ΦΠΑ - άρθρο 31 του Κώδικα ΦΠΑ' },
  { category: 11, label: 'Ειδική θεσμική ή διεθνής απαλλαγή', guidance: 'Για τις ειδικές απαλλαγές του άρθρου 32. Για πλοία ανοικτής θαλάσσης εξετάστε πρώτα τους ειδικότερους κωδικούς 12 και 13.', description: 'Χωρίς ΦΠΑ - άρθρο 32 του Κώδικα ΦΠΑ' },
  { category: 12, label: 'Πλοίο ανοικτής θαλάσσης', guidance: 'Για την ειδική απαλλαγή πλοίων ανοικτής θαλάσσης, μόνο όταν πληρούνται οι νόμιμες προϋποθέσεις.', description: 'Χωρίς ΦΠΑ - άρθρο 32 του Κώδικα ΦΠΑ - Πλοία Ανοικτής Θαλάσσης του Κώδικα ΦΠΑ' },
  { category: 13, label: 'Πλοία ανοικτής θαλάσσης – ειδική περ. 1γ', guidance: 'Για την ειδικότερη περίπτωση 1γ του άρθρου 32 σχετικά με πλοία ανοικτής θαλάσσης. Χρειάζεται ακριβής έλεγχος της πράξης.', description: 'Χωρίς ΦΠΑ - άρθρο 32.1.γ. του Κώδικα ΦΠΑ - Πλοία Ανοικτής Θαλάσσης του Κώδικα ΦΠΑ' },
  { category: 14, label: 'Ενδοκοινοτική παράδοση αγαθών', guidance: 'Για πώληση αγαθών σε επιχείρηση άλλου κράτους μέλους, όταν πληρούνται οι προϋποθέσεις (π.χ. έγκυρο VAT/VIES και αποδεικτικά μεταφοράς).', description: 'Χωρίς ΦΠΑ - άρθρο 33 του Κώδικα ΦΠΑ' },
  { category: 15, label: 'Απαλλασσόμενο καθεστώς μικρών επιχειρήσεων', guidance: 'Μόνο αν η εκδότρια επιχείρηση έχει πράγματι ενταχθεί στο ειδικό καθεστώς απαλλαγής μικρών επιχειρήσεων.', description: 'Χωρίς ΦΠΑ - άρθρο 44 του Κώδικα ΦΠΑ' },
  { category: 16, label: 'Αντίστροφη χρέωση – ΦΠΑ από τον λήπτη', guidance: 'Για περιπτώσεις όπου υπόχρεος για τον ΦΠΑ είναι ο πελάτης/λήπτης. Δεν εφαρμόζεται σε κάθε συναλλαγή μεταξύ επιχειρήσεων.', description: 'Χωρίς ΦΠΑ - άρθρο 45 του Κώδικα ΦΠΑ' },
  { category: 17, label: 'Κατ’ αποκοπή καταβολή ΦΠΑ', guidance: 'Για το ειδικό καθεστώς κατ’ αποκοπή καταβολής ΦΠΑ του άρθρου 47.', description: 'Χωρίς ΦΠΑ - άρθρο 47 του Κώδικα ΦΠΑ' },
  { category: 18, label: 'Ειδικό καθεστώς αγροτών', guidance: 'Για συναλλαγές που καλύπτονται από το ειδικό καθεστώς αγροτών, όχι γενικά για κάθε πώληση αγροτικού προϊόντος.', description: 'Χωρίς ΦΠΑ - άρθρο 48 του Κώδικα ΦΠΑ' },
  { category: 19, label: 'Επενδυτικός χρυσός', guidance: 'Αφορά επενδυτικό χρυσό που πληροί τις νόμιμες προδιαγραφές· όχι γενικά χρυσά κοσμήματα ή άλλα αντικείμενα χρυσού.', description: 'Χωρίς ΦΠΑ - άρθρο 54 του Κώδικα ΦΠΑ' },
  { category: 20, label: 'Πρακτορεία ταξιδιών – ΦΠΑ εμπεριεχόμενος', guidance: 'Για το ειδικό καθεστώς πρακτορείων ταξιδιών, όπου ο ΦΠΑ εμπεριέχεται και δεν εμφανίζεται ως συνήθης χρέωση.', description: 'ΦΠΑ εμπεριεχόμενος - άρθρο 50 του Κώδικα ΦΠΑ' },
  { category: 21, label: 'Βιομηχανοποιημένα καπνά – ΦΠΑ εμπεριεχόμενος', guidance: 'Για βιομηχανοποιημένα καπνά στο αντίστοιχο ειδικό καθεστώς.', description: 'ΦΠΑ εμπεριεχόμενος - άρθρο 51 του Κώδικα ΦΠΑ' },
  { category: 22, label: 'Μεταχειρισμένα / έργα τέχνης – καθεστώς περιθωρίου', guidance: 'Για μεταπωλητές που εφαρμόζουν νόμιμα το ειδικό καθεστώς περιθωρίου· δεν αφορά αυτόματα κάθε μεταχειρισμένο αντικείμενο.', description: 'ΦΠΑ εμπεριεχόμενος - άρθρο 52 του Κώδικα ΦΠΑ' },
  { category: 23, label: 'Πωλήσεις σε δημοπρασία – ΦΠΑ εμπεριεχόμενος', guidance: 'Για τις ειδικές πράξεις διοργανωτών δημοπρασιών που υπάγονται στο άρθρο 53.', description: 'ΦΠΑ εμπεριεχόμενος - άρθρο 53 του Κώδικα ΦΠΑ' },
  { category: 24, label: 'Παράδοση ακινήτου', guidance: 'Για παράδοση ακινήτου που εμπίπτει στις ειδικές διατάξεις του άρθρου 8. Απαιτεί έλεγχο του συγκεκριμένου ακινήτου και της πράξης.', description: 'Χωρίς ΦΠΑ - άρθρο 8 του Κώδικα ΦΠΑ' },
  { category: 25, label: 'Απαλλαγή βάσει ΠΟΛ.1029/1995', guidance: 'Χρησιμοποιείται μόνο όταν εφαρμόζεται η ειδική διαδικασία και υπάρχουν τα δικαιολογητικά που προβλέπει η ΠΟΛ.1029/1995.', description: 'Χωρίς ΦΠΑ - ΠΟΛ.1029/1995' },
  { category: 26, label: 'Απαλλαγή βάσει ΠΟΛ.1167/2015', guidance: 'Χρησιμοποιείται μόνο όταν εφαρμόζεται η ειδική διαδικασία και υπάρχουν τα δικαιολογητικά που προβλέπει η ΠΟΛ.1167/2015.', description: 'Χωρίς ΦΠΑ - ΠΟΛ.1167/2015' },
  { category: 27, label: 'Λοιπή εξαίρεση ΦΠΑ', guidance: 'Τελευταία επιλογή: χρησιμοποιήστε τη μόνο αν δεν υπάρχει ειδικότερος κωδικός myDATA και έχει επιβεβαιωθεί η νόμιμη βάση.', description: 'Λοιπές Εξαιρέσεις ΦΠΑ' },
  { category: 28, label: 'Tax Free σε ταξιδιώτη εκτός ΕΕ', guidance: 'Για επιλέξιμη λιανική πώληση σε ταξιδιώτη εκτός ΕΕ με την προβλεπόμενη διαδικασία tax-free· όχι για απλή εξαγωγή B2B.', description: 'Χωρίς ΦΠΑ - άρθρο 29 περ. β’ παρ.1 του Κώδικα ΦΠΑ (Tax Free)' },
  { category: 29, label: 'OSS – μη ενωσιακό καθεστώς', guidance: 'Για επιχείρηση εκτός ΕΕ που χρησιμοποιεί το μη ενωσιακό OSS για επιλέξιμες υπηρεσίες προς καταναλωτές στην ΕΕ.', description: 'Χωρίς ΦΠΑ - άρθρο 56 του Κώδικα ΦΠΑ (OSS_μη ενωσιακό καθεστώς)' },
  { category: 30, label: 'OSS – ενωσιακό καθεστώς', guidance: 'Για επιλέξιμες διασυνοριακές B2C πράξεις που δηλώνονται στο ενωσιακό OSS.', description: 'Χωρίς ΦΠΑ - άρθρο 57 του Κώδικα ΦΠΑ (OSS_ενωσιακό καθεστώς)' },
  { category: 31, label: 'IOSS – πωλήσεις εισαγόμενων αγαθών', guidance: 'Για επιλέξιμες εξ αποστάσεως πωλήσεις εισαγόμενων αγαθών που δηλώνονται μέσω IOSS.', description: 'Χωρίς ΦΠΑ - άρθρο 58 του Κώδικα ΦΠΑ (IOSS)' },
] as const;

/** SBZ/myDATA profile for supplies to the special VAT territory of Mount Athos. */
export const MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY = 1;
export const MOUNT_ATHOS_VAT_EXEMPTION_NOTE = 'ΧΩΡΙΣ ΦΠΑ ΩΣ Α.Υ.Ο. Π.7395/4269/5.11.1987';

export function isAadeVatExemptionCategory(value: number | null | undefined): value is number {
  return AADE_VAT_EXEMPTION_CATEGORY_OPTIONS.some((option) => option.category === value);
}

export function getAadeVatExemptionCategoryLabel(value: number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const option = AADE_VAT_EXEMPTION_CATEGORY_OPTIONS.find((item) => item.category === value);
  return option ? `${option.category} - ${option.description}` : `Μη έγκυρος κωδικός ${value}`;
}

export const AADE_REVENUE_CLASSIFICATION_COMBINATIONS: Partial<Record<AadeDocumentType, Array<[string, string]>>> = {
  '1.1': [
    ['category1_1', 'E3_561_001'],
    ['category1_1', 'E3_561_002'],
    ['category1_1', 'E3_561_007'],
    ['category1_2', 'E3_561_001'],
    ['category1_2', 'E3_561_002'],
    ['category1_2', 'E3_561_007'],
    ['category1_3', 'E3_561_001'],
    ['category1_3', 'E3_561_002'],
    ['category1_3', 'E3_561_007'],
    ['category1_3', 'E3_563'],
    ['category1_4', 'E3_880_001'],
    ['category1_5', 'E3_561_007'],
    ['category1_5', 'E3_562'],
    ['category1_5', 'E3_563'],
    ['category1_5', 'E3_564'],
    ['category1_5', 'E3_565'],
    ['category1_5', 'E3_566'],
    ['category1_5', 'E3_567'],
    ['category1_5', 'E3_568'],
    ['category1_5', 'E3_570'],
    ['category1_5', 'E3_561_002'],
    ['category1_7', 'E3_881_001'],
    ['category1_7', 'E3_881_003'],
    ['category1_7', 'E3_881_004'],
    ['category1_95', 'E3_596'],
    ['category1_95', 'E3_597'],
  ],
  '2.1': [
    ['category1_3', 'E3_561_001'],
    ['category1_3', 'E3_561_002'],
    ['category1_3', 'E3_561_007'],
    ['category1_3', 'E3_563'],
    ['category1_5', 'E3_561_007'],
    ['category1_5', 'E3_562'],
    ['category1_5', 'E3_563'],
    ['category1_5', 'E3_564'],
    ['category1_5', 'E3_565'],
    ['category1_5', 'E3_566'],
    ['category1_5', 'E3_567'],
    ['category1_5', 'E3_568'],
    ['category1_5', 'E3_570'],
    ['category1_95', ''],
  ],
  '5.2': [
    ['category1_1', 'E3_561_001'],
    ['category1_1', 'E3_561_002'],
    ['category1_1', 'E3_561_005'],
    ['category1_1', 'E3_561_006'],
    ['category1_1', 'E3_561_007'],
    ['category1_2', 'E3_561_001'],
    ['category1_2', 'E3_561_002'],
    ['category1_2', 'E3_561_005'],
    ['category1_2', 'E3_561_006'],
    ['category1_2', 'E3_561_007'],
    ['category1_3', 'E3_561_001'],
    ['category1_3', 'E3_561_002'],
    ['category1_3', 'E3_561_005'],
    ['category1_3', 'E3_561_006'],
    ['category1_3', 'E3_561_007'],
    ['category1_3', 'E3_563'],
    ['category1_4', 'E3_880_001'],
    ['category1_4', 'E3_880_003'],
    ['category1_4', 'E3_880_004'],
    ['category1_5', 'E3_561_005'],
    ['category1_5', 'E3_561_006'],
    ['category1_5', 'E3_561_007'],
    ['category1_5', 'E3_562'],
    ['category1_5', 'E3_563'],
    ['category1_5', 'E3_564'],
    ['category1_5', 'E3_565'],
    ['category1_5', 'E3_566'],
    ['category1_5', 'E3_567'],
    ['category1_5', 'E3_568'],
    ['category1_5', 'E3_570'],
    ['category1_5', 'E3_561_002'],
    ['category1_7', 'E3_881_001'],
    ['category1_7', 'E3_881_003'],
    ['category1_7', 'E3_881_004'],
    ['category1_95', ''],
  ],
  '9.3': [
    ['category3', ''],
  ],
};

export const AADE_INCOME_CATEGORY_LABELS: Record<string, string> = {
  category1_1: 'Πώληση εμπορευμάτων',
  category1_2: 'Πώληση προϊόντων',
  category1_3: 'Παροχή υπηρεσιών',
  category1_4: 'Πώληση παγίων',
  category1_5: 'Λοιπά έσοδα / κέρδη',
  category1_6: 'Αυτοπαραδόσεις / ιδιοχρησιμοποιήσεις',
  category1_7: 'Έσοδα για λογαριασμό τρίτων',
  category1_8: 'Έσοδα προηγούμενων χρήσεων',
  category1_9: 'Έσοδα επόμενων χρήσεων',
  category1_10: 'Λοιπές εγγραφές τακτοποίησης εσόδων',
  category1_95: 'Λοιπά πληροφοριακά στοιχεία εσόδων',
  category3: 'Διακίνηση χωρίς ενημέρωση Ε3',
};

export const AADE_INCOME_TYPE_LABELS: Record<string, string> = {
  E3_561_001: 'Χονδρικές πωλήσεις σε επαγγελματίες',
  E3_561_002: 'Χονδρικές πωλήσεις άρθρου 39α ΦΠΑ',
  E3_561_005: 'Πωλήσεις εξωτερικού - ενδοκοινοτικές',
  E3_561_006: 'Πωλήσεις εξωτερικού - τρίτες χώρες',
  E3_561_007: 'Λοιπές πωλήσεις αγαθών και υπηρεσιών',
  E3_562: 'Λοιπά συνήθη έσοδα',
  E3_563: 'Πιστωτικοί τόκοι και συναφή έσοδα',
  E3_564: 'Πιστωτικές συναλλαγματικές διαφορές',
  E3_565: 'Έσοδα συμμετοχών',
  E3_566: 'Κέρδη από διάθεση μη κυκλοφορούντων στοιχείων',
  E3_567: 'Κέρδη από αναστροφή προβλέψεων / απομειώσεων',
  E3_568: 'Κέρδη από επιμέτρηση στην εύλογη αξία',
  E3_570: 'Ασυνήθη έσοδα και κέρδη',
  E3_596: 'Επιδοτήσεις - επιχορηγήσεις',
  E3_597: 'Επιχορηγήσεις επενδύσεων / κάλυψη δαπανών',
  E3_880_001: 'Πωλήσεις παγίων χονδρικές',
  E3_880_003: 'Πωλήσεις παγίων ενδοκοινοτικές',
  E3_880_004: 'Πωλήσεις παγίων τρίτων χωρών',
  E3_881_001: 'Πωλήσεις για λογαριασμό τρίτων χονδρικές',
  E3_881_003: 'Πωλήσεις για λογαριασμό τρίτων ενδοκοινοτικές',
  E3_881_004: 'Πωλήσεις για λογαριασμό τρίτων τρίτων χωρών',
};

export const AADE_INCOME_CATEGORY_OPTIONS = Object.entries(AADE_INCOME_CATEGORY_LABELS)
  .map(([value, label]) => ({ value, label: `${label} (${value})` }));

export const AADE_INCOME_TYPE_OPTIONS = Object.entries(AADE_INCOME_TYPE_LABELS)
  .map(([value, label]) => ({ value, label: `${label} (${value})` }));

export function formatAadeIncomeCategoryLabel(code: string | null | undefined): string {
  const value = String(code || '').trim();
  if (!value) return '—';
  const label = AADE_INCOME_CATEGORY_LABELS[value];
  return label ? `${label} (${value})` : value;
}

export function formatAadeIncomeTypeLabel(code: string | null | undefined): string {
  const value = String(code || '').trim();
  if (!value) return '—';
  const label = AADE_INCOME_TYPE_LABELS[value];
  return label ? `${label} (${value})` : value;
}

export function getAllowedIncomeTypeOptions(
  documentType: AadeDocumentType,
  category?: string | null,
): Array<{ value: string; label: string }> {
  const combinations = AADE_REVENUE_CLASSIFICATION_COMBINATIONS[documentType === '5.1' ? '5.2' : documentType];
  if (!combinations) return AADE_INCOME_TYPE_OPTIONS;
  const normalizedCategory = String(category || '').trim();
  const allowedTypes = new Set(
    combinations
      .filter(([cat, type]) => type && (!normalizedCategory || cat === normalizedCategory))
      .map(([, type]) => type),
  );
  if (!allowedTypes.size) {
    return AADE_INCOME_TYPE_OPTIONS.filter((option) =>
      combinations.some(([, type]) => type === option.value),
    );
  }
  return AADE_INCOME_TYPE_OPTIONS.filter((option) => allowedTypes.has(option.value));
}

export function getAllowedIncomeCategoryOptions(
  documentType: AadeDocumentType,
): Array<{ value: string; label: string }> {
  const combinations = AADE_REVENUE_CLASSIFICATION_COMBINATIONS[documentType === '5.1' ? '5.2' : documentType];
  if (!combinations) return AADE_INCOME_CATEGORY_OPTIONS;
  const allowedCategories = new Set(combinations.map(([category]) => category));
  return AADE_INCOME_CATEGORY_OPTIONS.filter((option) => allowedCategories.has(option.value));
}

export function getAadeDocumentTypeForKind(
  kind: LegalDocumentKind,
  aadeDocumentType?: string | null,
): AadeIssuableDocumentType {
  if (kind === 'delivery_note') return '9.3';
  if (kind === 'credit') return aadeDocumentType === '5.1' ? '5.1' : '5.2';
  if (kind === 'invoice_delivery') return '1.1';
  if (kind === 'invoice' && aadeDocumentType === '2.1') return '2.1';
  return '1.1';
}

/** True when myDATA XML should carry dispatch / delivery-note header fields. */
export function documentIncludesDeliveryNote(document: Pick<LegalDocument, 'document_kind'>): boolean {
  return document.document_kind === 'delivery_note' || document.document_kind === 'invoice_delivery';
}

export function applyLegalDocumentDeliveryToggle(
  document: LegalDocument,
  includeDeliveryNote: boolean,
  settings: LegalSettings,
  customer?: Customer | null,
): LegalDocument {
  if (
    document.document_kind === 'delivery_note'
    || document.document_kind === 'credit'
    || document.aade_document_type === '2.1'
  ) {
    return document;
  }
  if (!includeDeliveryNote) {
    return {
      ...document,
      document_kind: 'invoice',
      aade_document_type: '1.1',
      delivery: buildPdfDispatchDetails(settings, customer, document.delivery, document.counterpart.address, '1.1'),
    };
  }
  const defaults = buildDefaultDeliveryDetails(settings, customer, undefined, '1.1');
  return {
    ...document,
    document_kind: 'invoice_delivery',
    aade_document_type: '1.1',
    delivery: {
      ...defaults,
      ...document.delivery,
      dispatch_date: document.delivery?.dispatch_date || defaults.dispatch_date,
      dispatch_time: document.delivery?.dispatch_time || defaults.dispatch_time,
      loading_address: hasAddress(document.delivery?.loading_address) ? document.delivery!.loading_address : defaults.loading_address,
      delivery_address: document.delivery?.delivery_address || defaults.delivery_address,
      dispatch_method: resolveSbzDispatchMethod(document.delivery),
    },
  };
}

export function getDocumentKindFromAadeType(type: AadeDocumentType): LegalDocumentKind {
  if (type === '9.1' || type === '9.2' || type === '9.3') return 'delivery_note';
  if (type === '5.1' || type === '5.2') return 'credit';
  return 'invoice';
}

export function vatRateToAadeCategory(vatRate: number): number {
  if (Math.abs(vatRate - 0.24) < 0.001) return 1;
  if (Math.abs(vatRate - 0.17) < 0.001) return 4;
  if (Math.abs(vatRate - 0.13) < 0.001) return 2;
  if (Math.abs(vatRate - 0.09) < 0.001) return 5;
  if (Math.abs(vatRate - 0.06) < 0.001) return 3;
  if (Math.abs(vatRate - 0.04) < 0.001) return 6;
  if (Math.abs(vatRate - 0.03) < 0.001) return 9;
  if (Math.abs(vatRate) < 0.001) return 7;
  return 1;
}

export function roundMoney(value: number): number {
  return Number((Math.round((Number(value) || 0) * 100) / 100).toFixed(2));
}

export function toIsoDate(value: string | Date): string {
  return value instanceof Date ? value.toISOString().slice(0, 10) : value.slice(0, 10);
}

const ATHENS_DATE_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit' });
const ATHENS_TIME_FORMAT = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });

/** Calendar date (YYYY-MM-DD) in Greece for an instant. Legal dates must not follow UTC. */
export function toAthensIsoDate(value: string | Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? toIsoDate(value) : ATHENS_DATE_FORMAT.format(date);
}

/** Wall-clock time (HH:mm:ss) in Greece for an instant. */
export function toAthensTime(value: string | Date = new Date()): string {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '10:00:00' : ATHENS_TIME_FORMAT.format(date);
}

/** AADE query endpoints (RequestDocs / RequestTransmittedDocs) expect dd/MM/yyyy. */
export function toAadeQueryDate(value?: string | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  const greekMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (greekMatch) return trimmed;
  return trimmed;
}

function toXmlDateTimeDate(value?: string | null): string {
  if (!value) return toAthensIsoDate();
  return value.includes('T') ? toAthensIsoDate(value) : value;
}

function toXmlTime(value?: string | null): string {
  if (!value) return '10:00:00';
  if (value.includes('T')) return toAthensTime(value);
  return value.length === 5 ? `${value}:00` : value;
}

export function normalizeVatNumber(value?: string | null): string {
  return (value || '').replace(/^EL/i, '').replace(/\D/g, '').slice(0, 9);
}

export function isGreekParty(party: Pick<LegalParty, 'country'>): boolean {
  const country = String(party.country || 'GR').trim().toUpperCase();
  return country === 'GR' || country === 'EL';
}

export function isValidGreekVatNumber(value?: string | null): boolean {
  const digits = normalizeVatNumber(value);
  if (!/^\d{9}$/.test(digits) || digits === '000000000') return false;
  let sum = 0;
  for (let index = 0; index < 8; index += 1) {
    sum += Number(digits.charAt(index)) * (2 ** (8 - index));
  }
  const remainder = sum % 11;
  const expectedCheckDigit = remainder % 10;
  return expectedCheckDigit === Number(digits.charAt(8));
}

function collapseAddressWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function parseStreetAndNumber(part: string): Pick<LegalPartyAddress, 'street' | 'number'> {
  const trimmed = collapseAddressWhitespace(part);
  if (!trimmed) return { street: '', number: '' };

  const match = trimmed.match(/^(.+?)\s+(\d+(?:[Α-ΩA-Zα-ωa-z])?(?:\s*-\s*\d+(?:[Α-ΩA-Zα-ωa-z])?)?)$/u);
  if (match) {
    return {
      street: match[1].trim(),
      number: match[2].replace(/\s*-\s*/g, '-'),
    };
  }
  return { street: trimmed, number: '' };
}

function parsePostalAndCity(part: string): Pick<LegalPartyAddress, 'postal_code' | 'city'> {
  const trimmed = collapseAddressWhitespace(part.replace(/,/g, ' '));
  if (!trimmed) return { postal_code: '', city: '' };

  const match = trimmed.match(/^(\d{5})\s*[-–—]?\s*(.+)$/);
  if (match) {
    return { postal_code: match[1], city: match[2].trim() };
  }
  return { postal_code: '', city: trimmed };
}

function parseGreekAddressString(raw: string): LegalPartyAddress {
  const cleaned = raw.replace(/\r\n/g, '\n').trim();
  if (!cleaned) return { street: '', number: '', postal_code: '', city: '' };

  const lines = cleaned.split('\n').map((line) => collapseAddressWhitespace(line)).filter(Boolean);
  if (lines.length >= 2) {
    const streetPart = parseStreetAndNumber(lines[0]);
    const locationPart = parsePostalAndCity(lines.slice(1).join(' '));
    if (locationPart.postal_code || locationPart.city) {
      return { ...streetPart, ...locationPart };
    }
  }

  const singleLine = collapseAddressWhitespace(cleaned.replace(/\n/g, ' ')).replace(/,/g, ' ');
  const fullMatch = singleLine.match(/^(.+?)\s+(\d{5})\s*[-–—]?\s*(.+)$/);
  if (fullMatch) {
    const streetPart = parseStreetAndNumber(fullMatch[1]);
    return {
      ...streetPart,
      postal_code: fullMatch[2],
      city: fullMatch[3].trim(),
    };
  }

  const streetOnly = parseStreetAndNumber(singleLine);
  return { ...streetOnly, postal_code: '', city: '' };
}

/** Parses VIES/AFM-style Greek addresses into structured legal fields. */
export function parseLegalPartyAddress(address?: string | LegalPartyAddress | null): LegalPartyAddress | null {
  if (!address) return null;

  if (typeof address === 'string') {
    const parsed = parseGreekAddressString(address);
    return parsed.street || parsed.postal_code || parsed.city ? parsed : null;
  }

  const { street, number, postal_code, city } = address;
  const hasStructuredFields = Boolean(number || postal_code || city);
  if (street && !hasStructuredFields) {
    return parseGreekAddressString(street);
  }
  if (street && (!number || !postal_code || !city)) {
    const reparsed = parseGreekAddressString(street);
    if (reparsed.postal_code || reparsed.city) {
      return {
        street: reparsed.street || street,
        number: number || reparsed.number || '',
        postal_code: postal_code || reparsed.postal_code || '',
        city: city || reparsed.city || '',
      };
    }
  }
  return {
    street: street || '',
    number: number || '',
    postal_code: postal_code || '',
    city: city || '',
  };
}

export function buildPublicVatLookupResult(
  vatNumber: string,
  result: PublicVatLookupResult,
  referenceDate = new Date().toISOString().slice(0, 10),
): AadeVatRegistryResult {
  const address = parseLegalPartyAddress(result.address);
  return {
    source: result.source,
    vatNumber: normalizeVatNumber(vatNumber),
    referenceDate,
    active: null,
    activeDescription: null,
    taxOfficeCode: null,
    taxOfficeDescription: null,
    personType: null,
    businessStatus: null,
    businessName: result.name,
    tradeName: null,
    legalStatus: null,
    registrationDate: null,
    stopDate: null,
    normalVatRegime: null,
    phone: result.phone,
    email: result.email,
    address: {
      street: address?.street || null,
      number: address?.number || null,
      postalCode: address?.postal_code || null,
      city: address?.city || null,
    },
    activities: [],
  };
}

/**
 * VAT id as myDATA expects it: 9 digits for Greek parties; for foreign parties the
 * national id without the country prefix (e.g. "DE 123 456 789" → "123456789").
 */
export function normalizeCounterpartVatNumber(value: string | null | undefined, country?: string | null): string {
  const code = normalizeLegalCountryCode(country);
  if (code === 'GR') return normalizeVatNumber(value);
  const compact = String(value || '').toUpperCase().replace(/[\s.\-/]/g, '');
  return compact.startsWith(code) ? compact.slice(code.length) : compact;
}

/**
 * Where goods are delivered: the customer's main shop (υποκατάστημα) when registered,
 * otherwise the fiscal seat. The counterpart address on documents always stays the fiscal seat.
 */
export function resolveCustomerDeliveryAddress(customer?: Customer | null, branchId?: string | null): LegalPartyAddress | null {
  if (!customer) return null;
  const branches = Array.isArray(customer.branches) ? customer.branches : [];
  const branch = branchId ? branches.find((b) => b?.id === branchId) : primaryBranch(customer);
  if (branch) {
    const parsed = parseLegalPartyAddress(composeBranchAddress(branch));
    if (parsed) return parsed;
  }
  return customer.address ? parseLegalPartyAddress(customer.address) : null;
}

function buildEmptyCounterpart(): LegalParty {
  return {
    customer_code: null,
    vat_number: '',
    country: 'GR',
    branch: 0,
    name: '',
    address: null,
    phone: null,
    email: null,
    profession: null,
    tax_office: null,
  };
}

export function buildCounterpartFromCustomer(customer?: Customer | null): LegalParty {
  if (!customer || isSystemCustomerId(customer.id)) return buildEmptyCounterpart();
  return {
    customer_code: customer.customer_code || null,
    vat_number: normalizeCounterpartVatNumber(customer.vat_number, customer.country),
    country: normalizeLegalCountryCode(customer.country),
    branch: 0,
    name: customer.full_name,
    address: customer.address ? parseLegalPartyAddress(customer.address) : null,
    phone: customer.phone || null,
    email: customer.email || null,
    profession: customer.profession || null,
    tax_office: customer.tax_office || null,
  };
}

/** Stable SBZ CounterpartCode for a partner without its own code (customers use their ERP code). */
export function supplierCounterpartCode(supplier: Pick<Supplier, 'id' | 'legal_profile'>): string {
  const own = String(supplier.legal_profile?.code || '').trim();
  return own || `ΣΥΝ-${supplier.id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
}

/** A partner («Προμηθευτές & Συνεργάτες») as document counterpart, e.g. the foundry on a delivery note. */
export function buildCounterpartFromSupplier(supplier: Supplier): LegalParty {
  const profile = supplier.legal_profile || {};
  return {
    customer_code: supplierCounterpartCode(supplier),
    vat_number: normalizeCounterpartVatNumber(supplier.vat_number, profile.country),
    country: normalizeLegalCountryCode(profile.country),
    branch: 0,
    name: supplier.name,
    address: profile.address?.street || profile.address?.city ? profile.address : parseLegalPartyAddress(supplier.address || null),
    phone: supplier.phone || null,
    email: supplier.email || null,
    profession: profile.profession || null,
    tax_office: profile.tax_office || null,
    supplier_id: supplier.id,
  };
}

/** Tax details of a counterpart to keep on the partner, so the next document needs no lookup. */
export function supplierLegalProfileFromCounterpart(counterpart: LegalParty, previous?: SupplierLegalProfile | null, verified = false): SupplierLegalProfile {
  return {
    ...(previous || {}),
    profession: counterpart.profession || previous?.profession || null,
    tax_office: counterpart.tax_office || previous?.tax_office || null,
    country: counterpart.country || previous?.country || 'GR',
    address: counterpart.address?.street || counterpart.address?.city ? counterpart.address : previous?.address || null,
    ...(verified ? { verified_at: new Date().toISOString() } : {}),
  };
}

/** Switches a draft to a partner counterpart. Customer VAT exemptions do not carry over. */
export function applySupplierToLegalDocument(
  document: LegalDocument,
  lines: LegalDocumentLine[],
  supplier: Supplier,
  settings: LegalSettings,
): { document: LegalDocument; lines: LegalDocumentLine[] } {
  const counterpart = buildCounterpartFromSupplier(supplier);
  const vatRate = document.vat_rate ?? 0.24;
  return recalculateLegalDocument(withCounterpartDeliveryDefaults({
    ...document,
    counterpart_customer_id: null,
    counterpart,
    vat_exemption_category: vatRate === 0 ? document.vat_exemption_category : null,
    vat_exemption_legal_note: vatRate === 0 ? document.vat_exemption_legal_note : null,
  }, settings), lines, settings);
}

function buildCounterpart(order: Order, customer?: Customer | null): LegalParty {
  return {
    ...buildCounterpartFromCustomer(customer),
    name: customer?.full_name || order.customer_name,
    phone: customer?.phone || order.customer_phone || buildCounterpartFromCustomer(customer).phone,
  };
}

const LEGAL_SILVER_DESCRIPTION_SUFFIX = 'Ασήμι 925°';
const LEGAL_SYNTHETIC_STONE_PHRASE = 'με συνθ. πέτρα';
const LEGAL_KNOWN_STONE_CODES = { ...STONE_CODES_MEN, ...STONE_CODES_WOMEN };

function hasLegalStoneSuffix(suffix?: string | null): boolean {
  const clean = String(suffix || '').trim();
  if (!clean) return false;
  const { stone } = getVariantComponents(clean, Gender.Unisex);
  return Boolean(stone.code && LEGAL_KNOWN_STONE_CODES[stone.code]);
}

/** Invoice/proforma line description: product category from Μητρώο plus the common material. */
export function getLegalProductLineDescription(
  product?: Product | null,
  fallbackSku?: string,
  products: readonly Product[] = [],
  materials: readonly Material[] = [],
  variantSuffix?: string | null,
): string {
  if (isLegalShippingItemCode(product?.sku || fallbackSku)) return LEGAL_SHIPPING_ITEM_DESCRIPTION;
  if (isLegalRepairItemCode(product?.sku || fallbackSku)) return LEGAL_REPAIR_ITEM_DESCRIPTION;

  const baseDescription = String(product?.category || fallbackSku || product?.sku || '').trim();
  if (!baseDescription) return '—';
  if (!product) return baseDescription;
  const kindDescription = hasLegalStoneSuffix(variantSuffix)
    ? `${baseDescription} ${LEGAL_SYNTHETIC_STONE_PHRASE}`
    : baseDescription;
  const silverDescription = kindDescription.endsWith(LEGAL_SILVER_DESCRIPTION_SUFFIX)
    ? kindDescription
    : `${kindDescription} · ${LEGAL_SILVER_DESCRIPTION_SUFFIX}`;
  const totalWeight = resolveInvoiceTotalWeight(product, products, materials);
  if (totalWeight.value === null) return silverDescription;
  return `${silverDescription} · ${formatDecimal(totalWeight.value, 2)}gr`;
}

function getItemDescription(
  item: OrderItem | OrderShipmentItem,
  product: Product | undefined,
  products: readonly Product[],
  materials: readonly Material[],
): string {
  return getLegalProductLineDescription(product, item.sku, products, materials, item.variant_suffix);
}

function getInvoiceWeightSourceMetadata(
  product: Product,
  products: readonly Product[],
  materials: readonly Material[],
): NonNullable<LegalDocumentLine['source_metadata']> {
  if (isLegalReservedItemCode(product.sku)) return {};
  const result = resolveInvoiceTotalWeight(product, products, materials);
  return {
    invoice_total_weight_g: result.value,
    invoice_total_weight_source: result.source,
    invoice_total_weight_missing_items: result.missingItems,
  };
}

function normalizeIncomeClassificationForDocumentType(
  documentType: AadeDocumentType | undefined,
  item: LegalIncomeClassification,
): LegalIncomeClassification {
  if (documentType === '9.3') {
    return {
      classification_category: 'category3',
      classification_type: '',
      amount: item.amount,
    };
  }
  return item;
}

function isAllowedIncomeClassification(documentType: AadeDocumentType, item: LegalIncomeClassification): boolean {
  const combinations = AADE_REVENUE_CLASSIFICATION_COMBINATIONS[documentType === '5.1' ? '5.2' : documentType];
  if (!combinations) return true;
  const category = String(item.classification_category || '').trim();
  const type = String(item.classification_type || '').trim();
  return combinations.some(([allowedCategory, allowedType]) => allowedCategory === category && allowedType === type);
}

export const LEGAL_ITEM_CLASSIFICATION_OVERRIDES: Readonly<Record<string, {
  classification_category: string;
  classification_type: string;
}>> = Object.freeze({
  '000': {
    classification_category: 'category1_3',
    classification_type: 'E3_561_001',
  },
  '001': {
    classification_category: 'category1_3',
    classification_type: 'E3_561_001',
  },
});

export function normalizeLegalItemCode(value?: string | null): string {
  return String(value || '').trim().toUpperCase().replace(/\s+/g, '');
}

export function resolveLegalIncomeClassification(params: {
  settings: LegalSettings;
  amount: number;
  documentType?: AadeDocumentType;
  itemCode?: string | null;
  product?: Product;
  existing?: LegalIncomeClassification | null;
}): LegalIncomeClassification {
  const amount = roundMoney(params.amount);
  if (params.documentType === '9.3') {
    return {
      classification_category: 'category3',
      classification_type: '',
      amount,
    };
  }

  const normalizedItemCode = normalizeLegalItemCode(params.itemCode || params.product?.sku);
  const override = LEGAL_ITEM_CLASSIFICATION_OVERRIDES[normalizedItemCode];
  if (override) return { ...override, amount };

  if (params.documentType === '2.1') {
    if (params.existing && isAllowedIncomeClassification('2.1', { ...params.existing, amount })) {
      return { ...params.existing, amount };
    }
    return {
      classification_category: 'category1_3',
      classification_type: 'E3_561_001',
      amount,
    };
  }

  // Production type describes the operational source of an item, not its
  // myDATA revenue category. The configured normal-item category is applied
  // to every catalog item; reserved legal codes remain services.
  if (params.product) {
    return {
      classification_category: params.settings.default_income_classification_category || 'category1_1',
      classification_type: params.settings.default_income_classification_type || 'E3_561_001',
      amount,
    };
  }

  return normalizeIncomeClassificationForDocumentType(params.documentType, {
    ...(params.existing || {
      classification_category: params.settings.default_income_classification_category,
      classification_type: params.settings.default_income_classification_type,
      amount,
    }),
    amount,
  });
}

export function getLegalCatalogLineDetails(
  product: Product,
  settings: LegalSettings,
  variant_suffix?: string | null,
  aadeDocumentType?: AadeDocumentType,
  products: readonly Product[] = [product],
  materials: readonly Material[] = [],
) {
  const variant = variant_suffix
    ? product.variants?.find((item) => item.suffix === variant_suffix)
    : product.variants?.find((item) => item.suffix === '') || null;
  const suffix = variant?.suffix ?? variant_suffix ?? null;
  const unitPrice = Number(variant?.selling_price ?? product.selling_price ?? product.active_price ?? 0);
  return {
    sku: product.sku,
    variant_suffix: suffix,
    item_code: product.sku + (suffix || ''),
    description: getLegalProductLineDescription(product, product.sku, products, materials, suffix),
    unit_price: unitPrice,
    income_classification: resolveLegalIncomeClassification({
      product,
      settings,
      amount: unitPrice,
      documentType: aadeDocumentType,
      itemCode: product.sku,
    }),
    source_metadata: getInvoiceWeightSourceMetadata(product, products, materials),
  };
}

export function computeLegalTotals(lines: Array<Pick<LegalDocumentLine, 'net_value' | 'vat_amount' | 'gross_value' | 'quantity'>>): LegalTotals {
  return {
    net: roundMoney(lines.reduce((sum, line) => sum + line.net_value, 0)),
    vat: roundMoney(lines.reduce((sum, line) => sum + line.vat_amount, 0)),
    gross: roundMoney(lines.reduce((sum, line) => sum + line.gross_value, 0)),
    quantity: lines.reduce((sum, line) => sum + line.quantity, 0),
  };
}

export function groupIncomeClassifications(lines: Array<Pick<LegalDocumentLine, 'income_classification'>>): LegalIncomeClassification[] {
  const grouped = new Map<string, LegalIncomeClassification>();
  for (const line of lines) {
    const item = line.income_classification;
    const key = `${item.classification_category}::${item.classification_type || ''}`;
    const existing = grouped.get(key);
    if (existing) existing.amount = roundMoney(existing.amount + item.amount);
    else grouped.set(key, { ...item });
  }
  return Array.from(grouped.values());
}

function buildLineId(_documentId: string, _index: number): string {
  return crypto.randomUUID();
}

function buildOrderLineKey(item: Pick<OrderItem, 'sku' | 'variant_suffix' | 'size_info' | 'cord_color' | 'enamel_color' | 'line_id'>): string {
  return [
    item.sku,
    item.variant_suffix || '',
    item.size_info || '',
    item.cord_color || '',
    item.enamel_color || '',
    item.line_id || '',
  ].join('::');
}

/** The VAT a document is issued with: the customer's file decides, the order only when the file says nothing. */
export function resolveLegalVatRate(order: Pick<Order, 'vat_rate'>, customer?: Pick<Customer, 'vat_rate'> | null): number {
  return customer?.vat_rate ?? order.vat_rate ?? 0.24;
}

/** myDATA wants every line rounded on its own, so a document can differ by cents from the order's total. */
export function computeLegalLineAmounts(unitPrice: number, quantity: number, discountPercent: number, vatRate: number): { net: number; vat: number; gross: number } {
  const net = roundMoney(unitPrice * quantity * (1 - discountPercent / 100));
  const vat = roundMoney(net * vatRate);
  return { net, vat, gross: roundMoney(net + vat) };
}

function buildLinesFromOrderItems(params: {
  documentId: string;
  items: Array<OrderItem | OrderShipmentItem>;
  products: Product[];
  materials?: Material[];
  settings: LegalSettings;
  vatRate: number;
  discountPercent?: number;
  aadeDocumentType?: AadeDocumentType;
}): LegalDocumentLine[] {
  // Δελτίο αποστολής 9.3 carries no VAT (category 8), like every other 9.3 line.
  const deliveryNoteOnly = params.aadeDocumentType === '9.3';
  const vatCategory = deliveryNoteOnly ? 8 : vatRateToAadeCategory(params.vatRate);
  const discountFactor = 1 - ((params.discountPercent || 0) / 100);

  return params.items.map((item, index) => {
    const product = params.products.find((p) => p.sku === item.sku);
    const unitPrice = Number((item as OrderItem).price_at_order ?? (item as OrderShipmentItem).price_at_order ?? 0);
    const { net: netValue, vat: vatAmount, gross: grossValue } = deliveryNoteOnly
      ? { net: 0, vat: 0, gross: 0 }
      : computeLegalLineAmounts(unitPrice, item.quantity, params.discountPercent || 0, params.vatRate);
    const incomeClassification = resolveLegalIncomeClassification({
      product,
      settings: params.settings,
      amount: netValue,
      documentType: params.aadeDocumentType,
      itemCode: product?.sku || item.sku,
    });
    return {
      id: buildLineId(params.documentId, index),
      document_id: params.documentId,
      line_number: index + 1,
      sku: item.sku,
      variant_suffix: item.variant_suffix || null,
      description: getItemDescription(item, product, params.products, params.materials || []),
      quantity: item.quantity,
      unit_price: deliveryNoteOnly ? 0 : roundMoney(unitPrice * discountFactor),
      net_value: netValue,
      vat_category: vatCategory,
      vat_amount: vatAmount,
      gross_value: grossValue,
      measurement_unit: 1,
      item_code: item.sku + (item.variant_suffix || ''),
      income_classification: incomeClassification,
      source_order_line_key: buildOrderLineKey(item as OrderItem),
      line_id: item.line_id || null,
      source_metadata: {
        original_unit_price: deliveryNoteOnly ? 0 : roundMoney(unitPrice),
        discount_percent: deliveryNoteOnly ? 0 : params.discountPercent || 0,
        ...(product ? getInvoiceWeightSourceMetadata(product, params.products, params.materials || []) : {}),
      },
      created_at: new Date().toISOString(),
    };
  });
}

function defaultIncomeClassification(settings: LegalSettings, amount: number): LegalIncomeClassification {
  return {
    classification_category: settings.default_income_classification_category,
    classification_type: settings.default_income_classification_type,
    amount: roundMoney(amount),
  };
}

function defaultIncomeClassificationForDocumentType(settings: LegalSettings, amount: number, documentType?: AadeDocumentType): LegalIncomeClassification {
  if (documentType === '2.1') {
    return {
      classification_category: 'category1_3',
      classification_type: 'E3_561_001',
      amount: roundMoney(amount),
    };
  }
  return normalizeIncomeClassificationForDocumentType(documentType, defaultIncomeClassification(settings, amount));
}

function vatCategoryToRate(category: number, fallbackRate: number): number {
  if (category === 1) return 0.24;
  if (category === 4) return 0.17;
  if (category === 2) return 0.13;
  if (category === 5) return 0.09;
  if (category === 3) return 0.06;
  if (category === 6 || category === 10) return 0.04;
  if (category === 9) return 0.03;
  if (category === 7 || category === 8) return 0;
  return fallbackRate;
}

export function recalculateLegalLine(
  line: LegalDocumentLine,
  settings: LegalSettings,
  vatRate?: number | null,
  aadeDocumentType?: AadeDocumentType,
): LegalDocumentLine {
  // Δελτίο αποστολής 9.3: no VAT, category 8, whatever the document's VAT profile.
  const deliveryNoteOnly = aadeDocumentType === '9.3';
  const preserveManualCategory = deliveryNoteOnly || vatRate === undefined || vatRate === null;
  const manualCategory = deliveryNoteOnly ? 8 : Number(line.vat_category) || 1;
  const rate = deliveryNoteOnly ? 0 : preserveManualCategory ? vatCategoryToRate(manualCategory, 0.24) : vatRate;
  const quantity = Number(line.quantity) || 0;
  const hasDiscountPricing = line.source_metadata?.discount_percent !== undefined
    && line.source_metadata?.discount_percent !== null;
  const discountPercent = hasDiscountPricing
    ? Math.min(100, Math.max(0, Number(line.source_metadata?.discount_percent) || 0))
    : 0;
  const storedOriginalUnitPrice = roundMoney(Number(
    hasDiscountPricing
      ? line.source_metadata?.original_unit_price ?? line.unit_price
      : line.unit_price,
  ) || 0);
  const originalUnitPrice = hasDiscountPricing
    && discountPercent === 0
    && roundMoney(Number(line.unit_price) || 0) !== storedOriginalUnitPrice
      ? roundMoney(Number(line.unit_price) || 0)
      : storedOriginalUnitPrice;
  // myDATA: a Δελτίο Αποστολής 9.3 carries quantities only — netValue/totals must be 0.
  const unitPrice = deliveryNoteOnly ? 0 : hasDiscountPricing
    ? roundMoney(originalUnitPrice * (1 - discountPercent / 100))
    : originalUnitPrice;
  const netValue = deliveryNoteOnly ? 0 : hasDiscountPricing
    ? roundMoney(quantity * originalUnitPrice * (1 - discountPercent / 100))
    : roundMoney(quantity * unitPrice);
  const vatAmount = roundMoney(netValue * rate);
  return {
    ...line,
    quantity,
    unit_price: unitPrice,
    net_value: netValue,
    vat_category: preserveManualCategory ? manualCategory : vatRateToAadeCategory(rate),
    vat_amount: vatAmount,
    gross_value: roundMoney(netValue + vatAmount),
    measurement_unit: Number(line.measurement_unit) || 1,
    item_code: line.item_code || line.sku,
    source_metadata: deliveryNoteOnly
      ? { ...(line.source_metadata || {}), original_unit_price: 0, discount_percent: 0 }
      : hasDiscountPricing
      ? {
          ...(line.source_metadata || {}),
          original_unit_price: originalUnitPrice,
          discount_percent: discountPercent,
        }
      : line.source_metadata,
    income_classification: resolveLegalIncomeClassification({
      settings,
      amount: netValue,
      documentType: aadeDocumentType,
      itemCode: line.item_code || line.sku,
      existing: line.income_classification
        || defaultIncomeClassificationForDocumentType(settings, netValue, aadeDocumentType),
    }),
  };
}

/** Reclassifies a line after its SKU/itemCode changes. Reserved 000/001 are automatic service overrides. */
export function applyAutomaticLegalItemClassification(
  line: LegalDocumentLine,
  itemCode: string,
  settings: LegalSettings,
  documentType?: AadeDocumentType,
): LegalDocumentLine {
  return {
    ...line,
    item_code: itemCode,
    income_classification: resolveLegalIncomeClassification({
      settings,
      amount: line.net_value,
      documentType,
      itemCode,
      existing: null,
    }),
    source_metadata: {
      ...(line.source_metadata || {}),
      income_classification_source: 'automatic',
    },
  };
}

export function applyLegalLineDiscount(
  line: LegalDocumentLine,
  originalUnitPrice: number,
  discountPercent: number,
): LegalDocumentLine {
  const safeOriginalUnitPrice = Math.max(0, roundMoney(Number(originalUnitPrice) || 0));
  const safeDiscountPercent = Math.min(100, Math.max(0, Number(discountPercent) || 0));
  return {
    ...line,
    unit_price: roundMoney(safeOriginalUnitPrice * (1 - safeDiscountPercent / 100)),
    source_metadata: {
      ...(line.source_metadata || {}),
      original_unit_price: safeOriginalUnitPrice,
      discount_percent: safeDiscountPercent,
    },
  };
}

export function createManualLegalDocumentLine(params: {
  documentId: string;
  lineNumber: number;
  settings: LegalSettings;
  sku?: string;
  description?: string;
  quantity?: number;
  unitPrice?: number;
  vatRate?: number;
  itemCode?: string | null;
  aadeDocumentType?: AadeDocumentType;
}): LegalDocumentLine {
  const netValue = roundMoney((params.quantity || 1) * (params.unitPrice || 0));
  return recalculateLegalLine({
    id: crypto.randomUUID(),
    document_id: params.documentId,
    line_number: params.lineNumber,
    sku: params.sku || '',
    variant_suffix: null,
    description: params.description || '',
    quantity: params.quantity || 1,
    unit_price: roundMoney(params.unitPrice || 0),
    net_value: netValue,
    vat_category: vatRateToAadeCategory(params.vatRate ?? 0.24),
    vat_amount: roundMoney(netValue * (params.vatRate ?? 0.24)),
    gross_value: roundMoney(netValue * (1 + (params.vatRate ?? 0.24))),
    measurement_unit: 1,
    item_code: params.itemCode || params.sku || '',
    income_classification: defaultIncomeClassificationForDocumentType(params.settings, netValue, params.aadeDocumentType),
    source_order_line_key: null,
    line_id: null,
    created_at: new Date().toISOString(),
  }, params.settings, params.vatRate ?? 0.24, params.aadeDocumentType);
}

export function recalculateLegalDocument(
  document: LegalDocument,
  lines: LegalDocumentLine[] = document.lines || [],
  settings: LegalSettings,
): { document: LegalDocument; lines: LegalDocumentLine[] } {
  const recalculatedLines = lines.map((line, index) =>
    recalculateLegalLine({
      ...line,
      document_id: document.id,
      line_number: index + 1,
    }, settings, undefined, document.aade_document_type)
  );
  const totals = computeLegalTotals(recalculatedLines);
  return {
    lines: recalculatedLines,
    document: {
      ...document,
      totals,
      revenue_classification: groupIncomeClassifications(recalculatedLines),
      updated_at: new Date().toISOString(),
      lines: recalculatedLines,
    },
  };
}

function customerVatExemptionCategory(customer: Customer | null | undefined, vatRate: number): number | null {
  if (Math.abs(vatRate) >= 0.001) return null;
  return isAadeVatExemptionCategory(customer?.vat_exemption_category)
    ? customer.vat_exemption_category
    : null;
}

function customerVatExemptionLegalNote(customer: Customer | null | undefined, vatRate: number): string | null {
  if (Math.abs(vatRate) >= 0.001) return null;
  const note = String(customer?.vat_exemption_legal_note || '').trim();
  return note || null;
}

export function applyCustomerVatProfileToLegalDocument(
  document: LegalDocument,
  lines: LegalDocumentLine[],
  customer: Customer,
  settings: LegalSettings,
): { document: LegalDocument; lines: LegalDocumentLine[] } {
  const vatRate = customer.vat_rate ?? document.vat_rate ?? 0.24;
  const vatCategory = vatRateToAadeCategory(vatRate);
  return recalculateLegalDocument(withCounterpartDeliveryDefaults({
    ...document,
    counterpart_customer_id: customer.id,
    counterpart: buildCounterpartFromCustomer(customer),
    vat_rate: vatRate,
    vat_exemption_category: customerVatExemptionCategory(customer, vatRate),
    vat_exemption_legal_note: customerVatExemptionLegalNote(customer, vatRate),
  }, settings, customer), lines.map((line) => ({ ...line, vat_category: vatCategory })), settings);
}

export function applyCustomerVatProfileToProforma(
  document: ProformaDocument,
  lines: ProformaDocumentLine[],
  customer: Customer,
  settings: LegalSettings,
): { document: ProformaDocument; lines: ProformaDocumentLine[] } {
  const vatRate = customer.vat_rate ?? document.vat_rate ?? 0.24;
  const vatCategory = vatRateToAadeCategory(vatRate);
  return recalculateProforma({
    ...document,
    counterpart_customer_id: customer.id,
    counterpart: buildCounterpartFromCustomer(customer),
    vat_rate: vatRate,
    vat_exemption_category: customerVatExemptionCategory(customer, vatRate),
    vat_exemption_legal_note: customerVatExemptionLegalNote(customer, vatRate),
  }, lines.map((line) => ({ ...line, vat_category: vatCategory })), settings);
}

function toProformaLine(line: LegalDocumentLine, proformaId: string): ProformaDocumentLine {
  return {
    ...line,
    id: crypto.randomUUID(),
    document_id: proformaId,
    proforma_id: proformaId,
  };
}

export function buildManualLegalDocument(params: {
  settings: LegalSettings;
  kind: LegalDocumentKind;
  userName?: string | null;
  customer?: Customer | null;
  aadeDocumentType?: AadeIssuableDocumentType | string | null;
}): LegalDocument {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const vatRate = params.customer?.vat_rate ?? 0.24;
  const aadeDocumentType = getAadeDocumentTypeForKind(params.kind, params.aadeDocumentType);
  const isServiceInvoice = aadeDocumentType === '2.1';
  const line = createManualLegalDocumentLine({
    documentId: id,
    lineNumber: 1,
    settings: params.settings,
    vatRate,
    aadeDocumentType,
    sku: isServiceInvoice ? LEGAL_REPAIR_ITEM_CODE : undefined,
    description: isServiceInvoice ? LEGAL_REPAIR_ITEM_DESCRIPTION : undefined,
    unitPrice: isServiceInvoice ? LEGAL_VIRTUAL_REPAIR_PRODUCT.selling_price : undefined,
    itemCode: isServiceInvoice ? LEGAL_REPAIR_ITEM_CODE : undefined,
  });
  const lines = [line];
  const totals = computeLegalTotals(lines);
  const isDelivery = params.kind === 'delivery_note' || params.kind === 'invoice_delivery';
  return {
    id,
    order_id: null,
    shipment_id: null,
    source_kind: 'manual',
    counterpart_customer_id: params.customer?.id || null,
    document_kind: params.kind,
    aade_document_type: aadeDocumentType,
    status: 'draft',
    issue_date: toAthensIsoDate(now),
    issuer: params.settings.issuer,
    counterpart: buildCounterpartFromCustomer(params.customer),
    delivery: isDelivery
      ? buildDefaultDeliveryDetails(params.settings, params.customer, undefined, aadeDocumentType)
      : buildPdfDispatchDetails(params.settings, params.customer, null, null, aadeDocumentType),
    payment_method_code: params.settings.default_payment_method,
    currency: 'EUR',
    vat_rate: vatRate,
    vat_exemption_category: params.customer
      ? customerVatExemptionCategory(params.customer, vatRate)
      : vatCategoryToExemption(vatRate, params.settings),
    vat_exemption_legal_note: customerVatExemptionLegalNote(params.customer, vatRate),
    revenue_classification: groupIncomeClassifications(lines),
    totals,
    created_by: params.userName || null,
    created_at: now,
    updated_at: now,
    lines,
  };
}

export function buildManualProforma(params: {
  settings: LegalSettings;
  userName?: string | null;
  customer?: Customer | null;
}): ProformaDocument {
  const legalLike = buildManualLegalDocument({
    settings: params.settings,
    kind: 'invoice',
    userName: params.userName,
    customer: params.customer,
  });
  const now = new Date().toISOString();
  const lines = (legalLike.lines || []).map((line) => toProformaLine(line, legalLike.id));
  return {
    id: legalLike.id,
    order_id: null,
    shipment_id: null,
    source_kind: 'manual',
    counterpart_customer_id: params.customer?.id || null,
    document_kind: 'proforma',
    status: 'draft',
    series: null,
    aa: null,
    issue_date: legalLike.issue_date,
    valid_until: null,
    issuer: legalLike.issuer,
    counterpart: legalLike.counterpart,
    payment_method_code: legalLike.payment_method_code,
    currency: legalLike.currency,
    vat_rate: legalLike.vat_rate,
    vat_exemption_category: legalLike.vat_exemption_category,
    vat_exemption_legal_note: legalLike.vat_exemption_legal_note,
    revenue_classification: legalLike.revenue_classification,
    totals: legalLike.totals,
    notes: null,
    converted_legal_document_id: null,
    converted_at: null,
    voided_at: null,
    aade_mark: null,
    created_by: params.userName || null,
    created_at: now,
    updated_at: now,
    lines,
  };
}

export function buildProformaFromOrder(params: {
  order: Order;
  customer?: Customer | null;
  products: Product[];
  materials?: Material[];
  settings: LegalSettings;
  userName?: string | null;
}): ProformaDocument {
  const legalLike = buildLegalDocumentFromOrder({
    order: params.order,
    customer: params.customer,
    products: params.products,
    materials: params.materials,
    settings: params.settings,
    kind: 'invoice',
    userName: params.userName,
  });
  const now = new Date().toISOString();
  const lines = (legalLike.lines || []).map((line) => toProformaLine(line, legalLike.id));
  return {
    id: legalLike.id,
    order_id: params.order.id,
    shipment_id: null,
    source_kind: 'order',
    counterpart_customer_id: params.customer?.id || null,
    document_kind: 'proforma',
    status: 'draft',
    series: null,
    aa: null,
    issue_date: legalLike.issue_date,
    valid_until: null,
    issuer: legalLike.issuer,
    counterpart: legalLike.counterpart,
    payment_method_code: legalLike.payment_method_code,
    currency: legalLike.currency,
    vat_rate: legalLike.vat_rate,
    vat_exemption_category: legalLike.vat_exemption_category,
    vat_exemption_legal_note: legalLike.vat_exemption_legal_note,
    revenue_classification: legalLike.revenue_classification,
    totals: legalLike.totals,
    notes: null,
    converted_legal_document_id: null,
    converted_at: null,
    voided_at: null,
    aade_mark: null,
    created_by: params.userName || null,
    created_at: now,
    updated_at: now,
    lines,
  };
}

export function recalculateProforma(
  proforma: ProformaDocument,
  lines: ProformaDocumentLine[] = proforma.lines || [],
  settings: LegalSettings,
): { document: ProformaDocument; lines: ProformaDocumentLine[] } {
  const recalculatedLines = lines.map((line, index) => ({
    ...recalculateLegalLine({
      ...line,
      document_id: proforma.id,
      line_number: index + 1,
    }, settings, undefined),
    proforma_id: proforma.id,
  }));
  const totals = computeLegalTotals(recalculatedLines);
  return {
    lines: recalculatedLines,
    document: {
      ...proforma,
      totals,
      revenue_classification: groupIncomeClassifications(recalculatedLines),
      updated_at: new Date().toISOString(),
      lines: recalculatedLines,
    },
  };
}

export function canPrintProforma(proforma: ProformaDocument): boolean {
  return proforma.status !== 'void';
}

function normalizeLegalDocumentParty(document: Pick<LegalDocument, 'counterpart' | 'delivery'>) {
  return {
    counterpart: document.counterpart
      ? {
          ...document.counterpart,
          address: parseLegalPartyAddress(document.counterpart.address ?? null),
        }
      : document.counterpart,
    delivery: document.delivery
      ? {
          ...document.delivery,
          loading_address: parseLegalPartyAddress(document.delivery.loading_address ?? null),
          delivery_address: parseLegalPartyAddress(document.delivery.delivery_address ?? null),
        }
      : document.delivery,
  };
}

export function normalizeLegalDocumentAddresses(document: LegalDocument): LegalDocument {
  return { ...document, ...normalizeLegalDocumentParty(document) };
}

export function normalizeProformaDocumentAddresses(document: ProformaDocument): ProformaDocument {
  return {
    ...document,
    counterpart: document.counterpart
      ? {
          ...document.counterpart,
          address: parseLegalPartyAddress(document.counterpart.address ?? null),
        }
      : document.counterpart,
  };
}

export function serializeLegalDocumentForDb(document: LegalDocument): Record<string, unknown> {
  const normalized: Record<string, unknown> = {
    ...document,
    ...normalizeLegalDocumentParty(document),
    updated_at: new Date().toISOString(),
  };
  delete normalized.lines;
  return normalized;
}

export function serializeProformaDocumentForDb(document: ProformaDocument): Record<string, unknown> {
  const normalized: Record<string, unknown> = {
    ...document,
    counterpart: document.counterpart
      ? {
          ...document.counterpart,
          address: parseLegalPartyAddress(document.counterpart.address ?? null),
        }
      : document.counterpart,
    updated_at: new Date().toISOString(),
  };
  delete normalized.lines;
  return normalized;
}

export function serializeLegalDocumentLineForDb(
  line: LegalDocumentLine | ProformaDocumentLine,
  documentId: string,
): Record<string, unknown> {
  const sku = String(line.sku || '').trim();
  const description = String(line.description || '').trim();
  return {
    id: line.id,
    document_id: documentId,
    line_number: line.line_number,
    sku: sku || '—',
    variant_suffix: line.variant_suffix ?? null,
    description: description || '—',
    quantity: line.quantity,
    unit_price: line.unit_price,
    net_value: line.net_value,
    vat_category: line.vat_category,
    vat_amount: line.vat_amount,
    gross_value: line.gross_value,
    measurement_unit: line.measurement_unit,
    item_code: line.item_code ?? null,
    income_classification: line.income_classification,
    source_order_line_key: line.source_order_line_key ?? null,
    ...('document_id' in line && !('proforma_id' in line) ? { credited_line_id: line.credited_line_id ?? null } : {}),
    line_id: line.line_id ?? null,
    source_metadata: line.source_metadata ?? {},
    created_at: line.created_at ?? new Date().toISOString(),
  };
}

export function convertProformaToLegalDraft(params: {
  proforma: ProformaDocument;
  lines: ProformaDocumentLine[];
  settings: LegalSettings;
  kind: LegalDocumentKind;
  userName?: string | null;
  aadeDocumentType?: AadeIssuableDocumentType | string | null;
}): { document: LegalDocument; lines: LegalDocumentLine[] } {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const aadeDocumentType = getAadeDocumentTypeForKind(params.kind, params.aadeDocumentType);
  const lines = params.lines.map((line, index) => {
    const { proforma_id: _proformaId, ...legalLine } = line;
    return recalculateLegalLine({
      ...legalLine,
      id: crypto.randomUUID(),
      document_id: id,
      line_number: index + 1,
      source_order_line_key: line.source_order_line_key || null,
    }, params.settings, undefined, aadeDocumentType);
  });
  const totals = computeLegalTotals(lines);
  const document: LegalDocument = {
    id,
    order_id: params.proforma.order_id ?? null,
    shipment_id: params.proforma.shipment_id ?? null,
    source_kind: 'proforma',
    document_kind: params.kind,
    aade_document_type: aadeDocumentType,
    status: 'draft',
    series: null,
    aa: null,
    issue_date: toAthensIsoDate(now),
    issuer: params.proforma.issuer,
    counterpart: params.proforma.counterpart,
    delivery: params.kind === 'delivery_note' || params.kind === 'invoice_delivery'
      ? buildDefaultDeliveryDetails(params.settings, undefined, undefined, aadeDocumentType)
      : buildPdfDispatchDetails(params.settings, null, null, params.proforma.counterpart.address, aadeDocumentType),
    payment_method_code: params.proforma.payment_method_code,
    currency: params.proforma.currency || 'EUR',
    vat_rate: params.proforma.vat_rate,
    vat_exemption_category: params.proforma.vat_exemption_category,
    vat_exemption_legal_note: params.proforma.vat_exemption_legal_note,
    revenue_classification: groupIncomeClassifications(lines),
    totals,
    aade_uid: null,
    aade_mark: null,
    cancellation_mark: null,
    authentication_code: null,
    qr_url: null,
    last_error: null,
    raw_xml: null,
    locked_at: null,
    submitted_at: null,
    cancelled_at: null,
    printed_at: null,
    external_source: 'ilios',
    synced_at: null,
    sync_run_id: null,
    local_notes: null,
    created_by: params.userName || params.proforma.created_by || null,
    created_at: now,
    updated_at: now,
    lines,
  };
  return { document, lines };
}

export function buildLegalDocumentFromOrder(params: {
  order: Order;
  customer?: Customer | null;
  products: Product[];
  materials?: Material[];
  settings: LegalSettings;
  kind: LegalDocumentKind;
  userName?: string | null;
  delivery?: LegalDeliveryDetails | null;
  aadeDocumentType?: AadeIssuableDocumentType | string | null;
}): LegalDocument {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const vatRate = resolveLegalVatRate(params.order, params.customer);
  const aadeDocumentType = getAadeDocumentTypeForKind(params.kind, params.aadeDocumentType);
  const lines = buildLinesFromOrderItems({
    documentId: id,
    // Consigned pieces are not sold yet: they travel on a delivery note (9.3) and are invoiced from their
    // own settlement. Charging them here as well would bill the customer twice.
    items: (params.order.items || []).filter((item) => aadeDocumentType === '9.3' || item.fulfillment_mode !== 'consignment'),
    products: params.products,
    materials: params.materials,
    settings: params.settings,
    vatRate,
    discountPercent: params.order.discount_percent || 0,
    aadeDocumentType,
  });
  const totals = computeLegalTotals(lines);
  return {
    id,
    order_id: params.order.id,
    shipment_id: null,
    source_kind: 'order',
    counterpart_customer_id: params.customer?.id || null,
    document_kind: params.kind,
    aade_document_type: aadeDocumentType,
    status: 'draft',
    issue_date: toAthensIsoDate(now),
    issuer: params.settings.issuer,
    counterpart: buildCounterpart(params.order, params.customer),
    delivery: params.kind === 'delivery_note' || params.kind === 'invoice_delivery'
      ? params.delivery || buildDefaultDeliveryDetails(params.settings, params.customer, undefined, aadeDocumentType)
      : buildPdfDispatchDetails(params.settings, params.customer, params.delivery, undefined, aadeDocumentType),
    payment_method_code: params.settings.default_payment_method,
    currency: 'EUR',
    vat_rate: vatRate,
    vat_exemption_category: params.customer
      ? customerVatExemptionCategory(params.customer, vatRate)
      : vatCategoryToExemption(vatRate, params.settings),
    vat_exemption_legal_note: customerVatExemptionLegalNote(params.customer, vatRate),
    revenue_classification: groupIncomeClassifications(lines),
    totals,
    created_by: params.userName || null,
    created_at: now,
    updated_at: now,
    lines,
  };
}

export function buildLegalDocumentFromShipment(params: {
  order: Order;
  shipment: OrderShipment;
  shipmentItems: OrderShipmentItem[];
  customer?: Customer | null;
  products: Product[];
  materials?: Material[];
  settings: LegalSettings;
  kind: LegalDocumentKind;
  userName?: string | null;
  delivery?: LegalDeliveryDetails | null;
  aadeDocumentType?: AadeIssuableDocumentType | string | null;
}): LegalDocument {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const vatRate = resolveLegalVatRate(params.order, params.customer);
  const aadeDocumentType = getAadeDocumentTypeForKind(params.kind, params.aadeDocumentType);
  const lines = buildLinesFromOrderItems({
    documentId: id,
    items: params.shipmentItems || [],
    products: params.products,
    materials: params.materials,
    settings: params.settings,
    vatRate,
    discountPercent: params.order.discount_percent || 0,
    aadeDocumentType,
  });
  const totals = computeLegalTotals(lines);
  return {
    id,
    order_id: params.order.id,
    shipment_id: params.shipment.id,
    source_kind: 'shipment',
    counterpart_customer_id: params.customer?.id || null,
    document_kind: params.kind,
    aade_document_type: aadeDocumentType,
    status: 'draft',
    issue_date: toAthensIsoDate(now),
    issuer: params.settings.issuer,
    counterpart: buildCounterpart(params.order, params.customer),
    delivery: params.kind === 'delivery_note' || params.kind === 'invoice_delivery'
      ? params.delivery || buildDefaultDeliveryDetails(params.settings, params.customer, params.shipment, aadeDocumentType)
      : buildPdfDispatchDetails(params.settings, params.customer, params.delivery, undefined, aadeDocumentType),
    payment_method_code: params.settings.default_payment_method,
    currency: 'EUR',
    vat_rate: vatRate,
    vat_exemption_category: params.customer
      ? customerVatExemptionCategory(params.customer, vatRate)
      : vatCategoryToExemption(vatRate, params.settings),
    vat_exemption_legal_note: customerVatExemptionLegalNote(params.customer, vatRate),
    revenue_classification: groupIncomeClassifications(lines),
    totals,
    created_by: params.userName || null,
    created_at: now,
    updated_at: now,
    lines,
  };
}

export function buildDefaultDeliveryDetails(
  settings: LegalSettings,
  customer?: Customer | null,
  shipment?: OrderShipment,
  aadeDocumentType?: string | null,
): LegalDeliveryDetails {
  // Dispatch cannot start in the past (SBZ 280): an older shipment timestamp falls back to now.
  const now = new Date();
  const shippedAt = shipment?.shipped_at ? new Date(shipment.shipped_at) : null;
  const dispatchAt = shippedAt && !Number.isNaN(shippedAt.getTime()) && toAthensIsoDate(shippedAt) >= toAthensIsoDate(now) ? shippedAt : now;
  return {
    dispatch_date: toAthensIsoDate(dispatchAt),
    dispatch_time: toAthensTime(dispatchAt),
    move_purpose: resolveLegalMovePurpose(undefined, settings, aadeDocumentType),
    dispatch_method: DEFAULT_SBZ_DISPATCH_METHOD,
    vehicle_number: '',
    loading_address: resolveLegalLoadingAddress(settings),
    delivery_address: resolveCustomerDeliveryAddress(customer),
    carrier_id: null,
    carrier_name: null,
    carrier_vat_number: null,
    carrier_vehicle_number: null,
    notes: shipment?.notes || null,
  };
}

function vatCategoryToExemption(vatRate: number, settings: LegalSettings): number | null {
  if (Math.abs(vatRate) >= 0.001) return null;
  return isAadeVatExemptionCategory(settings.default_vat_exemption_category)
    ? settings.default_vat_exemption_category
    : null;
}

export function validateLegalDocument(document: LegalDocument, lines: LegalDocumentLine[] = document.lines || []): LegalValidationIssue[] {
  const issues: LegalValidationIssue[] = [];
  const isDelivery = documentIncludesDeliveryNote(document);

  if (!normalizeVatNumber(document.issuer.vat_number)) {
    issues.push({ field: 'issuer.vat_number', severity: 'error', message: 'Συμπληρώστε ΑΦΜ εκδότη στις ρυθμίσεις.' });
  } else if (isGreekParty(document.issuer) && !isValidGreekVatNumber(document.issuer.vat_number)) {
    issues.push({
      field: 'issuer.vat_number',
      severity: 'error',
      message: 'Ο ΑΦΜ εκδότη δεν είναι έγκυρος ελληνικός ΑΦΜ. Στο myDATA Δοκιμών/Παραγωγής χρειάζεται ο πραγματικός ΑΦΜ της εγγραφής API (ίδιος με το αναγνωριστικό χρήστη ΑΑΔΕ).',
    });
  }
  if (!normalizeVatNumber(document.counterpart.vat_number)) {
    issues.push({ field: 'counterpart.vat_number', severity: 'error', message: 'Ο πελάτης χρειάζεται έγκυρο ΑΦΜ για B2B παραστατικό.' });
  } else if (isGreekParty(document.counterpart) && !isValidGreekVatNumber(document.counterpart.vat_number)) {
    issues.push({
      field: 'counterpart.vat_number',
      severity: 'error',
      message: 'Ο ΑΦΜ πελάτη δεν είναι έγκυρος ελληνικός ΑΦΜ. Η ΑΑΔΕ δεν δέχεται πλασματικούς αριθμούς (π.χ. 999999999), ούτε στο περιβάλλον Δοκιμών.',
    });
  }
  if (!document.issue_date) {
    issues.push({ field: 'issue_date', severity: 'error', message: 'Λείπει ημερομηνία έκδοσης.' });
  }
  if (!lines.length) {
    issues.push({ field: 'lines', severity: 'error', message: 'Το παραστατικό δεν έχει γραμμές.' });
  }
  if (document.aade_document_type === '5.1' && (!document.credited_document_id || !document.correlated_mark)) {
    issues.push({ field: 'aade_document_type', severity: 'error', message: 'Επιλέξτε το αρχικό τιμολόγιο από το Αρχείο και πατήστε Έκδοση πιστωτικού.' });
  }
  if (
    document.vat_exemption_category !== null
    && document.vat_exemption_category !== undefined
    && !isAadeVatExemptionCategory(document.vat_exemption_category)
  ) {
    issues.push({
      field: 'vat_exemption_category',
      severity: 'error',
      message: 'Η αιτία απαλλαγής ΦΠΑ πρέπει να είναι επίσημος κωδικός myDATA από 1 έως 31.',
    });
  }

  for (const line of lines) {
    const normalizedItemCode = normalizeLegalItemCode(line.item_code || line.sku);
    if (line.quantity <= 0) issues.push({ field: `line.${line.line_number}.quantity`, severity: 'error', message: `Η γραμμή ${line.line_number} έχει μηδενική ποσότητα.` });
    if (document.aade_document_type !== '9.3' && line.quantity > 0 && line.net_value === 0) {
      issues.push({
        field: `line.${line.line_number}.net_value`,
        severity: 'error',
        message: `Η γραμμή ${line.line_number} έχει μηδενική αξία. Συμπληρώστε τιμή πριν την έκδοση.`,
      });
    }
    if (line.net_value < 0) issues.push({ field: `line.${line.line_number}.net_value`, severity: 'error', message: `Η γραμμή ${line.line_number} έχει αρνητική αξία.` });
    if (line.vat_category === 7 && !document.vat_exemption_category) {
      issues.push({ field: `line.${line.line_number}.vat_exemption`, severity: 'error', message: 'Τα παραστατικά χωρίς ΦΠΑ χρειάζονται αιτία εξαίρεσης ΦΠΑ.' });
    }
    // 9.3 carries no VAT: its lines use category 8 (as on the 9.3 notes already accepted by myDATA).
    if (line.vat_category === 8 && document.aade_document_type !== '9.3') {
      issues.push({ field: `line.${line.line_number}.vat_category`, severity: 'error', message: 'Η κατηγορία ΦΠΑ 8 αφορά λογιστικές εγγραφές και δελτία αποστολής χωρίς αξία ΦΠΑ, όχι τιμολόγια.' });
    }
    if (document.aade_document_type === '9.3' && (Number(line.net_value) !== 0 || Number(line.vat_amount) !== 0)) {
      issues.push({ field: `line.${line.line_number}.net_value`, severity: 'error', message: `Η γραμμή ${line.line_number} του δελτίου αποστολής πρέπει να έχει μηδενική αξία (η myDATA δέχεται μόνο ποσότητες στο 9.3).` });
    }
    if (document.aade_document_type === '9.3' && line.vat_category !== 8) {
      issues.push({ field: `line.${line.line_number}.vat_category`, severity: 'error', message: `Η γραμμή ${line.line_number} του δελτίου αποστολής πρέπει να είναι «Χωρίς ΦΠΑ» (κατηγορία 8).` });
    }
    if (line.measurement_unit === 7) {
      issues.push({ field: `line.${line.line_number}.measurement_unit`, severity: 'error', message: 'Η μονάδα μέτρησης 7 απαιτεί ειδικό πλήθος και τίτλο μονάδας. Επιλέξτε άλλη μονάδα ή συμπληρώστε τα στοιχεία μέσω τεχνικής επέκτασης.' });
    }
    if (!line.income_classification?.classification_category) {
      issues.push({ field: `line.${line.line_number}.classification`, severity: 'error', message: `Η γραμμή ${line.line_number} δεν έχει χαρακτηρισμό εσόδου.` });
    }
    if (document.aade_document_type !== '9.3' && isLegalReservedItemCode(normalizedItemCode) && line.income_classification?.classification_category !== 'category1_3') {
      issues.push({ field: `line.${line.line_number}.classification`, severity: 'error', message: `Ο κωδικός ${normalizedItemCode} της γραμμής ${line.line_number} πρέπει να χαρακτηριστεί ως Παροχή υπηρεσιών.` });
    }
    if (
      document.aade_document_type !== '9.3'
      && document.aade_document_type !== '2.1'
      && !isLegalReservedItemCode(normalizedItemCode)
      && line.income_classification?.classification_category === 'category1_3'
      && line.source_metadata?.income_classification_source !== 'manual'
    ) {
      issues.push({ field: `line.${line.line_number}.classification`, severity: 'error', message: `Η γραμμή ${line.line_number} έχει χαρακτηρισμό υπηρεσίας που δεν αντιστοιχεί σε συστημικό κωδικό υπηρεσίας. Επιλέξτε ρητά τον σωστό χαρακτηρισμό πριν από τη διαβίβαση.` });
    }
    if (line.income_classification?.classification_category && !isAllowedIncomeClassification(document.aade_document_type, line.income_classification)) {
      issues.push({ field: `line.${line.line_number}.classification`, severity: 'error', message: `Ο χαρακτηρισμός της γραμμής ${line.line_number} δεν επιτρέπεται για τύπο ΑΑΔΕ ${document.aade_document_type} σύμφωνα με τους επίσημους συνδυασμούς χαρακτηρισμών.` });
    }
    if (line.source_metadata?.invoice_total_weight_source === 'missing') {
      const missingItems = line.source_metadata.invoice_total_weight_missing_items || [];
      issues.push({
        field: `line.${line.line_number}.invoice_total_weight`,
        severity: 'warning',
        message: `Η γραμμή ${line.line_number} (${line.item_code || line.sku}) δεν έχει Συνολικό Βάρος${missingItems.length ? `: ${missingItems.join(', ')}` : '.'}`,
      });
    }
  }

  if (
    (document.aade_document_type === '1.1' || document.aade_document_type === '2.1')
    && lines.some((line) => line.quantity > 0 && line.net_value === 0)
  ) {
    issues.push({
      field: 'lines.net_value',
      severity: 'warning',
      message: 'Υπάρχουν γραμμές με 0 €. Συμπληρώστε κόστος πριν την έκδοση — η ΑΑΔΕ απορρίπτει τιμολόγια με μηδενική γραμμή.',
    });
  }

  const expectedTotals = computeLegalTotals(lines);
  if (Math.abs(expectedTotals.gross - document.totals.gross) > 0.02) {
    issues.push({ field: 'totals', severity: 'error', message: 'Τα σύνολα δεν συμφωνούν με τις γραμμές.' });
  }

  if (isDelivery) {
    const delivery = document.delivery;
    if (!delivery?.dispatch_date || !delivery?.dispatch_time) {
      issues.push({ field: 'delivery.dispatch', severity: 'error', message: 'Συμπληρώστε ημερομηνία και ώρα διακίνησης.' });
    }
    if (!delivery?.move_purpose) {
      issues.push({ field: 'delivery.move_purpose', severity: 'error', message: 'Συμπληρώστε σκοπό διακίνησης.' });
    }
    if (!delivery?.loading_address?.street || !delivery?.delivery_address?.street) {
      issues.push({ field: 'delivery.addresses', severity: 'error', message: 'Συμπληρώστε διεύθυνση φόρτωσης και παράδοσης.' });
    } else if (
      !delivery.loading_address.city?.trim() || !delivery.loading_address.postal_code?.trim()
      || !delivery.delivery_address.city?.trim() || !delivery.delivery_address.postal_code?.trim()
    ) {
      issues.push({ field: 'delivery.addresses', severity: 'error', message: 'Η ΑΑΔΕ απαιτεί πόλη και Τ.Κ. στη διεύθυνση φόρτωσης και παράδοσης.' });
    }
    const pending = document.status === 'draft' || document.status === 'failed';
    if (pending && delivery?.dispatch_date && delivery.dispatch_date < toAthensIsoDate()) {
      issues.push({ field: 'delivery.dispatch', severity: 'error', message: 'Η έναρξη διακίνησης δεν μπορεί να είναι σε παρελθούσα ημερομηνία. Ενημερώστε ημερομηνία και ώρα.' });
    }
    const dispatchMethod = resolveSbzDispatchMethod(delivery);
    // Only our own vehicle must be on the document; a carrier declares its vehicle when it scans the QR.
    if (dispatchMethod === SBZ_OWN_MEANS_DISPATCH_METHOD && !delivery?.vehicle_number && !delivery?.carrier_vehicle_number) {
      issues.push({ field: 'delivery.vehicle', severity: 'warning', message: 'Συμπληρώστε τον αριθμό κυκλοφορίας του οχήματός σας: τυπώνεται στο δελτίο και ελέγχεται στη διακίνηση.' });
    }
    if (dispatchMethod !== SBZ_OWN_MEANS_DISPATCH_METHOD && !delivery?.carrier_name) {
      issues.push({ field: 'delivery.carrier', severity: 'warning', message: 'Επιλέξτε μεταφορέα (π.χ. ACS) ή ορίστε τρόπο αποστολής «Ίδια μέσα».' });
    }
  }

  return issues;
}

function xmlEscape(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const AADE_INCOME_CLASSIFICATION_NS = 'https://www.aade.gr/myDATA/incomeClassificaton/v1.0';

function xmlTag(name: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  return `<${name}>${xmlEscape(value)}</${name}>`;
}

function iclsTag(name: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '';
  return `<icls:${name}>${xmlEscape(value)}</icls:${name}>`;
}

function xmlMoney(value: number): string {
  return roundMoney(value).toFixed(2);
}

function buildAddressXml(tag: string, address?: LegalPartyAddress | null): string {
  if (!address?.street && !address?.city && !address?.postal_code) return '';
  return `<${tag}>${[
    xmlTag('street', address.street || '-'),
    xmlTag('number', address.number || '0'),
    xmlTag('postalCode', address.postal_code || '00000'),
    xmlTag('city', address.city || '-'),
  ].join('')}</${tag}>`;
}

/**
 * Greek parties normally send only ΑΦΜ/country/branch. A movement document (9.3 or
 * isDeliveryNote=true) must also carry name and address of issuer AND counterpart —
 * myDATA error 204 otherwise (as on the 9.3 notes it already accepted).
 */
function buildPartyXml(tag: string, party: LegalParty, includeAddress = true, movementDocument = false): string {
  const vat = normalizeVatNumber(party.vat_number);
  const greekParty = isGreekParty(party);
  const name = String((party as LegalIssuerSettings).business_name || party.name || '').trim().slice(0, 200);
  const children = [
    xmlTag('vatNumber', vat),
    xmlTag('country', party.country || 'GR'),
    xmlTag('branch', party.branch ?? 0),
    movementDocument && name ? xmlTag('name', name) : '',
    movementDocument || (includeAddress && !greekParty) ? buildAddressXml('address', party.address) : '',
  ].join('');
  return `<${tag}>${children}</${tag}>`;
}

function buildIncomeClassificationXml(item: LegalIncomeClassification): string {
  return `<incomeClassification>${[
    iclsTag('classificationType', item.classification_type),
    iclsTag('classificationCategory', item.classification_category),
    iclsTag('amount', xmlMoney(item.amount)),
  ].join('')}</incomeClassification>`;
}

function buildHeaderXml(document: LegalDocument): string {
  const isDelivery = documentIncludesDeliveryNote(document);
  const isStandaloneDelivery = document.aade_document_type === '9.3';
  const delivery = document.delivery;
  const header = [
    xmlTag('series', document.series?.trim() || '0'),
    xmlTag('aa', document.aa || ''),
    xmlTag('issueDate', document.issue_date),
    xmlTag('invoiceType', document.aade_document_type),
    isStandaloneDelivery ? '' : xmlTag('currency', document.currency || 'EUR'),
    document.aade_document_type === '5.1' ? xmlTag('correlatedInvoices', document.correlated_mark) : '',
    isDelivery ? xmlTag('dispatchDate', toXmlDateTimeDate(delivery?.dispatch_date)) : '',
    isDelivery ? xmlTag('dispatchTime', toXmlTime(delivery?.dispatch_time)) : '',
    isDelivery ? xmlTag('vehicleNumber', delivery?.vehicle_number || delivery?.carrier_vehicle_number) : '',
    isDelivery ? xmlTag('movePurpose', delivery?.move_purpose) : '',
    isDelivery ? `<otherDeliveryNoteHeader>${[
      buildAddressXml('loadingAddress', delivery?.loading_address),
      buildAddressXml('deliveryAddress', delivery?.delivery_address),
    ].join('')}</otherDeliveryNoteHeader>` : '',
    document.document_kind === 'invoice_delivery' && !isStandaloneDelivery ? xmlTag('isDeliveryNote', 'true') : '',
    isDelivery && delivery?.move_purpose === 19 ? xmlTag('otherMovePurposeTitle', delivery?.move_purpose_title || 'Λοιπή διακίνηση') : '',
  ].join('');
  return `<invoiceHeader>${header}</invoiceHeader>`;
}

function buildPaymentXml(document: LegalDocument): string {
  if (document.document_kind === 'delivery_note') return '';
  return `<paymentMethods><paymentMethodDetails>${[
    xmlTag('type', document.payment_method_code),
    xmlTag('amount', xmlMoney(document.totals.gross)),
  ].join('')}</paymentMethodDetails></paymentMethods>`;
}

function buildLineXml(line: LegalDocumentLine, document: LegalDocument): string {
  const canSendDeliveryLineFields = document.document_kind === 'delivery_note' || document.document_kind === 'invoice_delivery';
  return `<invoiceDetails>${[
    xmlTag('lineNumber', line.line_number),
    canSendDeliveryLineFields && line.item_code ? xmlTag('itemCode', line.item_code.slice(0, 50)) : '',
    canSendDeliveryLineFields ? xmlTag('itemDescr', line.description.slice(0, 300)) : '',
    xmlTag('quantity', line.quantity),
    xmlTag('measurementUnit', line.measurement_unit),
    xmlTag('netValue', xmlMoney(line.net_value)),
    xmlTag('vatCategory', line.vat_category),
    xmlTag('vatAmount', xmlMoney(line.vat_amount)),
    line.vat_category === 7 ? xmlTag('vatExemptionCategory', document.vat_exemption_category) : '',
    line.source_metadata?.line_comments
      ? xmlTag('lineComments', line.source_metadata.line_comments)
      : '',
    buildIncomeClassificationXml(line.income_classification),
  ].join('')}</invoiceDetails>`;
}

function buildSummaryXml(document: LegalDocument): string {
  return `<invoiceSummary>${[
    xmlTag('totalNetValue', xmlMoney(document.totals.net)),
    xmlTag('totalVatAmount', xmlMoney(document.totals.vat)),
    xmlTag('totalWithheldAmount', '0.00'),
    xmlTag('totalFeesAmount', '0.00'),
    xmlTag('totalStampDutyAmount', '0.00'),
    xmlTag('totalOtherTaxesAmount', '0.00'),
    xmlTag('totalDeductionsAmount', '0.00'),
    xmlTag('totalGrossValue', xmlMoney(document.totals.gross)),
    document.revenue_classification.map(buildIncomeClassificationXml).join(''),
  ].join('')}</invoiceSummary>`;
}

export function buildAadeInvoiceXml(document: LegalDocument, lines: LegalDocumentLine[] = document.lines || []): string {
  const invoice = [
    buildPartyXml('issuer', document.issuer, true, documentIncludesDeliveryNote(document)),
    buildPartyXml('counterpart', document.counterpart, true, documentIncludesDeliveryNote(document)),
    buildHeaderXml(document),
    buildPaymentXml(document),
    lines.map((line) => buildLineXml(line, document)).join(''),
    buildSummaryXml({ ...document, revenue_classification: groupIncomeClassifications(lines), totals: computeLegalTotals(lines) }),
  ].join('');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<InvoicesDoc xmlns="http://www.aade.gr/myDATA/invoice/v1.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:icls="${AADE_INCOME_CLASSIFICATION_NS}">`,
    `<invoice>${invoice}</invoice>`,
    '</InvoicesDoc>',
  ].join('');
}

export function isEmptyTransmittedDocsResponse(
  result: Pick<AadeProxyResult, 'ok' | 'status' | 'responseText' | 'parsed'>,
  parsed: AadeTransmittedDocsParseResult,
): boolean {
  if (parsed.documents.length > 0 || parsed.cancellations.length > 0) return false;
  if (result.ok || result.status === 404 || result.status === 204) return true;
  const responseText = String(result.responseText || '').trim();
  if (!responseText || /<RequestedDoc\b[^>]*\/>/i.test(responseText) || /<RequestedDoc>\s*<\/RequestedDoc>/i.test(responseText)) {
    return true;
  }
  const parsedResponse = result.parsed?.statusCode
    ? result.parsed
    : parseAadeResponseXml(responseText);
  if (parsedResponse.statusCode === 'NoDocuments') return true;
  const errors = (parsedResponse.errors || []).map((message) => message.toLowerCase());
  return errors.some((message) =>
    message.includes('not found')
    || message.includes('δεν βρέθη')
    || message.includes('no documents')
    || message.includes('requested invoice was not found')
  );
}

export function getAadeProxyErrorMessage(result: Pick<AadeProxyResult, 'status' | 'responseText' | 'parsed'>, fallback: string): string {
  const responseText = String(result.responseText || '');
  const retryAfterSeconds = getAadeRateLimitRetrySeconds(result);
  if (retryAfterSeconds !== null) {
    return `Η ΑΑΔΕ έχει ενεργοποιήσει προσωρινό όριο κλήσεων. Δοκιμάστε ξανά σε ${formatGreekRetryDuration(retryAfterSeconds)}.`;
  }
  const errors = [
    ...(result.parsed?.errors || []),
    ...parseAadeResponseXml(responseText).errors,
  ].map((message) => message.trim()).filter(Boolean);
  if (!errors.length && responseText.trim().startsWith('{')) {
    try {
      const json = JSON.parse(responseText) as { message?: string; statusCode?: number | string };
      if (json.message) errors.push(String(json.message));
      else if (json.statusCode) errors.push(`AADE HTTP ${json.statusCode}`);
    } catch {
      // ignore malformed JSON
    }
  }
  if (errors.length) return errors.join('\n');
  if (result.status === 400) {
    return 'Η ΑΑΔΕ απέρριψε το αίτημα συγχρονισμού. Ελέγξτε τις ημερομηνίες, το MARK και τα προαιρετικά φίλτρα.';
  }
  if (result.status === 401) return 'Τα AADE credentials δεν έγιναν αποδεκτά από την ΑΑΔΕ.';
  if (result.status === 404) return 'Η ΑΑΔΕ δεν απάντησε στο αίτημα (404). Συχνά σημαίνει συντήρηση ή προσωρινή μη διαθεσιμότητα.';
  return fallback;
}

export function getAadeRateLimitRetrySeconds(
  result: Pick<AadeProxyResult, 'status' | 'responseText' | 'parsed'>,
): number | null {
  const messages = [
    String(result.responseText || ''),
    ...(result.parsed?.errors || []),
  ];
  if (result.status !== 429 && !messages.some((message) => /rate\s*limit/i.test(message))) {
    return null;
  }
  for (const message of messages) {
    const match = message.match(/try\s+again\s+in\s+(\d+)\s*(seconds?|minutes?)?/i);
    if (!match) continue;
    const amount = Number(match[1]);
    if (!Number.isFinite(amount) || amount < 0) continue;
    return /minute/i.test(match[2] || '') ? amount * 60 : amount;
  }
  return 300;
}

export function formatGreekRetryDuration(totalSeconds: number): string {
  const safeSeconds = Math.max(1, Math.ceil(Number(totalSeconds) || 0));
  const minutes = Math.floor(safeSeconds / 60);
  const seconds = safeSeconds % 60;
  if (!minutes) return `${seconds} ${seconds === 1 ? 'δευτερόλεπτο' : 'δευτερόλεπτα'}`;
  if (!seconds) return `${minutes} ${minutes === 1 ? 'λεπτό' : 'λεπτά'}`;
  return `${minutes} ${minutes === 1 ? 'λεπτό' : 'λεπτά'} και ${seconds} ${seconds === 1 ? 'δευτερόλεπτο' : 'δευτερόλεπτα'}`;
}

export function buildAadeTransmittedDocsQuery(
  params: LegalSyncParams,
  continuation?: { nextPartitionKey?: string | null; nextRowKey?: string | null },
): Record<string, string> {
  const query: Record<string, string> = {
    mark: String(params.markFrom || '0'),
  };
  const dateFrom = toAadeQueryDate(params.dateFrom);
  const dateTo = toAadeQueryDate(params.dateTo);
  if (dateFrom) query.dateFrom = dateFrom;
  if (dateTo) query.dateTo = dateTo;
  const entityVatNumber = normalizeVatNumber(params.entityVatNumber);
  const receiverVatNumber = normalizeVatNumber(params.receiverVatNumber);
  if (entityVatNumber) query.entityVatNumber = entityVatNumber;
  if (receiverVatNumber) query.receiverVatNumber = receiverVatNumber;
  if (params.invType) query.invType = params.invType;
  if (params.maxMark) query.maxMark = params.maxMark;
  if (continuation?.nextPartitionKey) query.nextPartitionKey = continuation.nextPartitionKey;
  if (continuation?.nextRowKey) query.nextRowKey = continuation.nextRowKey;
  return query;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function findXmlValue(xml: string, tag: string): string | undefined {
  const match = xml.match(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'i'));
  return match?.[1] ? decodeXmlEntities(match[1]).trim() : undefined;
}

export function normalizeAadeResponseXml(raw: string): string {
  let text = String(raw || '').trim();
  if (!text) return text;
  const stringMatch = text.match(/<string[^>]*>([\s\S]*)<\/string>/i);
  if (stringMatch) {
    text = decodeXmlEntities(stringMatch[1]);
  }
  return text;
}

export function parseAadeResponseXml(xml: string) {
  const text = normalizeAadeResponseXml(xml);
  const errorMatches = Array.from(text.matchAll(/<(?:\w+:)?message>([\s\S]*?)<\/(?:\w+:)?message>/gi));
  const errors = errorMatches.map((match) => decodeXmlEntities(match[1]).trim()).filter(Boolean);
  const statusCode = findXmlValue(text, 'statusCode');
  if (!errors.length && statusCode && statusCode !== 'Success') {
    errors.push(statusCode);
  }
  return {
    statusCode,
    invoiceUid: findXmlValue(text, 'invoiceUid'),
    invoiceMark: findXmlValue(text, 'invoiceMark'),
    classificationMark: findXmlValue(text, 'classificationMark'),
    cancellationMark: findXmlValue(text, 'cancellationMark'),
    authenticationCode: findXmlValue(text, 'authenticationCode'),
    qrUrl: findXmlValue(text, 'qrUrl'),
    errors,
  };
}

function findXmlValues(xml: string, tag: string): string[] {
  return Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'gi')))
    .map((match) => match[1]?.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim())
    .filter((value): value is string => !!value);
}

function findXmlBlocks(xml: string, tag: string): string[] {
  return Array.from(xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}\\b[^>]*>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, 'gi')))
    .map((match) => match[0]);
}

function findFirstXmlValue(xml: string, tags: string[]): string | undefined {
  for (const tag of tags) {
    const value = findXmlValue(xml, tag);
    if (value) return value;
  }
  return undefined;
}

function xmlNumber(value: string | undefined, fallback = 0): number {
  if (!value) return fallback;
  const parsed = Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseTransmittedParty(block: string): LegalParty | undefined {
  if (!block) return undefined;
  const addressBlock = findXmlBlocks(block, 'address')[0] || '';
  const party: LegalParty = {
    vat_number: findXmlValue(block, 'vatNumber') || null,
    country: findXmlValue(block, 'country') || 'GR',
    branch: Math.trunc(xmlNumber(findXmlValue(block, 'branch'), 0)),
    name: findFirstXmlValue(block, ['name', 'businessName']) || null,
    address: addressBlock
      ? {
          street: findXmlValue(addressBlock, 'street') || null,
          number: findXmlValue(addressBlock, 'number') || null,
          postal_code: findFirstXmlValue(addressBlock, ['postalCode', 'postal_code']) || null,
          city: findXmlValue(addressBlock, 'city') || null,
        }
      : null,
  };
  return party;
}

export function parseTransmittedDocumentsXml(xml: string): AadeTransmittedDocsParseResult {
  const text = normalizeAadeResponseXml(xml);
  const providerDocuments = findXmlBlocks(text, 'InvoiceProviderType')
    .map((entry) => ({
      issuerVat: findFirstXmlValue(entry, ['issuerVAT', 'issuerVat']),
      mark: findFirstXmlValue(entry, ['invoiceProviderMark', 'invoiceMark', 'mark']) || '',
      uid: findFirstXmlValue(entry, ['invoiceUid', 'uid']),
      authenticationCode: findXmlValue(entry, 'authenticationCode'),
    }))
    .filter((entry) => /^\d+$/.test(entry.mark));
  const invoiceBlocks = findXmlBlocks(text, 'invoice');
  const documents = invoiceBlocks
    .map((invoice) => {
      const invoiceType = findFirstXmlValue(invoice, ['invoiceType']) || '';
      const mark = findFirstXmlValue(invoice, ['mark', 'invoiceMark']) || '';
      const lines = findXmlBlocks(invoice, 'invoiceDetails').map((line) => {
        const netValue = xmlNumber(findXmlValue(line, 'netValue'));
        const vatAmount = xmlNumber(findXmlValue(line, 'vatAmount'));
        const incomeClassifications = findXmlBlocks(line, 'incomeClassification')
          .map((classification): LegalIncomeClassification | null => {
            const classificationCategory = findXmlValue(classification, 'classificationCategory');
            if (!classificationCategory) return null;
            return {
              classification_category: classificationCategory,
              classification_type: findXmlValue(classification, 'classificationType') || '',
              amount: roundMoney(xmlNumber(findXmlValue(classification, 'amount'), netValue)),
            };
          })
          .filter((classification): classification is LegalIncomeClassification => !!classification);
        return {
          lineNumber: Math.trunc(xmlNumber(findXmlValue(line, 'lineNumber'), 1)),
          netValue,
          vatCategory: Math.trunc(xmlNumber(findXmlValue(line, 'vatCategory'), 1)),
          vatAmount,
          itemCode: findXmlValue(line, 'itemCode') || null,
          itemDescription: findXmlValue(line, 'itemDescr') || null,
          lineComments: findXmlValue(line, 'lineComments') || null,
          quantity: xmlNumber(findXmlValue(line, 'quantity'), 0) || null,
          measurementUnit: Math.trunc(xmlNumber(findXmlValue(line, 'measurementUnit'), 0)) || null,
          incomeClassification: incomeClassifications[0] || null,
          incomeClassifications,
        };
      });
      const issuer = parseTransmittedParty(findXmlBlocks(invoice, 'issuer')[0] || '');
      const counterpart = parseTransmittedParty(findXmlBlocks(invoice, 'counterpart')[0] || '');
      const totals: LegalTotals = {
        net: roundMoney(xmlNumber(findXmlValue(invoice, 'totalNetValue'), lines.reduce((sum, line) => sum + line.netValue, 0))),
        vat: roundMoney(xmlNumber(findXmlValue(invoice, 'totalVatAmount'), lines.reduce((sum, line) => sum + line.vatAmount, 0))),
        gross: roundMoney(xmlNumber(findXmlValue(invoice, 'totalGrossValue'), 0)),
        quantity: lines.reduce((sum, line) => sum + (line.quantity || 0), 0),
      };
      if (!totals.gross) totals.gross = roundMoney(totals.net + totals.vat);
      return {
        mark,
        uid: findFirstXmlValue(invoice, ['uid', 'invoiceUid']),
        qrUrl: findFirstXmlValue(invoice, ['qrUrl', 'qrCodeUrl']),
        series: findXmlValue(invoice, 'series'),
        aa: findXmlValue(invoice, 'aa'),
        issueDate: findXmlValue(invoice, 'issueDate'),
        invoiceType,
        issuer,
        counterpart,
        issuerVat: issuer?.vat_number || undefined,
        counterpartVat: counterpart?.vat_number || undefined,
        cancelledByMark: findXmlValue(invoice, 'cancelledByMark') || null,
        totals,
        lines,
        rawXml: invoice,
      };
    })
    .filter((document) => !!document.mark && !!document.invoiceType);

  const cancellations = findXmlBlocks(text, 'cancelledInvoice')
    .map((block) => ({
      invoiceMark: findFirstXmlValue(block, ['invoiceMark', 'mark']) || '',
      cancellationMark: findXmlValue(block, 'cancellationMark'),
      cancellationDate: findXmlValue(block, 'cancellationDate'),
    }))
    .filter((item) => !!item.invoiceMark);

  return {
    documents,
    providerDocuments,
    cancellations,
    nextPartitionKey: findFirstXmlValue(text, ['nextPartitionKey']),
    nextRowKey: findFirstXmlValue(text, ['nextRowKey']),
  };
}

const legalPrintMoneyMatches = (left: number, right: number) =>
  Math.abs(roundMoney(left) - roundMoney(right)) <= 0.01;

export function getLegalOfficialPrintValidationIssues(
  document: LegalDocument,
  suppliedLines?: LegalDocumentLine[],
): LegalValidationIssue[] {
  const issues: LegalValidationIssue[] = [];
  const knownLines = suppliedLines ?? document.lines;
  const lines = knownLines || [];
  const validateLines = Array.isArray(knownLines);
  const issuerName = document.issuer.business_name || document.issuer.name;
  const issuerAddress = document.issuer.address;
  const counterpartRequired = document.document_kind !== 'delivery_note' && document.aade_document_type !== '9.3';

  if (document.status !== 'issued' && document.status !== 'cancelled') {
    issues.push({ field: 'status', severity: 'error', message: 'Το παραστατικό δεν βρίσκεται σε νόμιμη κατάσταση έκδοσης.' });
  }
  if (!document.aade_mark?.trim()) {
    issues.push({ field: 'aade_mark', severity: 'error', message: 'Λείπει το MARK της ΑΑΔΕ.' });
  }
  if (!document.qr_url?.trim()) {
    issues.push({ field: 'qr_url', severity: 'error', message: 'Λείπει το QR της ΑΑΔΕ.' });
  }
  if (document.provider === 'sbz' && !document.aade_uid?.trim()) {
    issues.push({ field: 'aade_uid', severity: 'error', message: 'Λείπει το αναγνωριστικό παραστατικού που επέστρεψε η SBZ.' });
  }
  if (document.provider === 'sbz' && !document.authentication_code?.trim()) {
    issues.push({ field: 'authentication_code', severity: 'error', message: 'Λείπει η υπογραφή παραστατικού που επέστρεψε η SBZ.' });
  }
  if (document.status === 'cancelled' && !document.cancellation_mark?.trim()) {
    issues.push({ field: 'cancellation_mark', severity: 'error', message: 'Λείπει το MARK ακύρωσης.' });
  }
  if (!issuerName?.trim()) {
    issues.push({ field: 'issuer.name', severity: 'error', message: 'Λείπει η επωνυμία του εκδότη.' });
  }
  if (!normalizeVatNumber(document.issuer.vat_number)) {
    issues.push({ field: 'issuer.vat_number', severity: 'error', message: 'Λείπει το ΑΦΜ του εκδότη.' });
  }
  if (!issuerAddress || (!issuerAddress.street?.trim() && !issuerAddress.city?.trim())) {
    issues.push({ field: 'issuer.address', severity: 'error', message: 'Λείπει η διεύθυνση του εκδότη.' });
  }
  if (counterpartRequired) {
    if (!document.counterpart.name?.trim()) {
      issues.push({ field: 'counterpart.name', severity: 'error', message: 'Λείπει η επωνυμία του αντισυμβαλλομένου.' });
    }
    if (!normalizeVatNumber(document.counterpart.vat_number)) {
      issues.push({ field: 'counterpart.vat_number', severity: 'error', message: 'Λείπει το ΑΦΜ του αντισυμβαλλομένου.' });
    }
    if (!document.counterpart.address
      || (!document.counterpart.address.street?.trim() && !document.counterpart.address.city?.trim())) {
      issues.push({ field: 'counterpart.address', severity: 'error', message: 'Λείπει η διεύθυνση του αντισυμβαλλομένου.' });
    }
  }
  if (!document.series?.trim()) {
    issues.push({ field: 'series', severity: 'error', message: 'Λείπει η σειρά του παραστατικού.' });
  }
  if (!document.aa?.trim() || !/^\d+$/.test(document.aa.trim()) || Number(document.aa) < 1) {
    issues.push({ field: 'aa', severity: 'error', message: 'Λείπει έγκυρος Α/Α του παραστατικού.' });
  }
  if (!document.issue_date || Number.isNaN(new Date(document.issue_date).getTime())) {
    issues.push({ field: 'issue_date', severity: 'error', message: 'Λείπει έγκυρη ημερομηνία έκδοσης.' });
  }
  if (validateLines && !lines.length) {
    issues.push({ field: 'lines', severity: 'error', message: 'Το παραστατικό δεν έχει γραμμές.' });
  }

  if (validateLines) lines.forEach((line, index) => {
    const lineLabel = `Γραμμή ${line.line_number || index + 1}`;
    if (!line.description?.trim()) {
      issues.push({ field: `lines.${index}.description`, severity: 'error', message: `${lineLabel}: λείπει η περιγραφή.` });
    }
    if (!Number.isFinite(line.quantity) || line.quantity <= 0) {
      issues.push({ field: `lines.${index}.quantity`, severity: 'error', message: `${lineLabel}: μη έγκυρη ποσότητα.` });
    }
    if (!Number.isInteger(line.measurement_unit) || line.measurement_unit <= 0) {
      issues.push({ field: `lines.${index}.measurement_unit`, severity: 'error', message: `${lineLabel}: λείπει έγκυρη μονάδα μέτρησης.` });
    }
    if (![line.net_value, line.vat_amount, line.gross_value].every(Number.isFinite)
      || !legalPrintMoneyMatches(line.net_value + line.vat_amount, line.gross_value)) {
      issues.push({ field: `lines.${index}.totals`, severity: 'error', message: `${lineLabel}: οι αξίες δεν συμφωνούν.` });
    }
  });

  if (validateLines && lines.length) {
    const lineTotals = lines.reduce((totals, line) => ({
      net: totals.net + line.net_value,
      vat: totals.vat + line.vat_amount,
      gross: totals.gross + line.gross_value,
    }), { net: 0, vat: 0, gross: 0 });
    if (!legalPrintMoneyMatches(lineTotals.net, document.totals.net)
      || !legalPrintMoneyMatches(lineTotals.vat, document.totals.vat)
      || !legalPrintMoneyMatches(lineTotals.gross, document.totals.gross)
      || !legalPrintMoneyMatches(document.totals.net + document.totals.vat, document.totals.gross)) {
      issues.push({ field: 'totals', severity: 'error', message: 'Τα σύνολα δεν συμφωνούν με τις γραμμές του παραστατικού.' });
    }
  }

  return issues;
}

export function isOfficialLegalDocumentPrint(
  document: LegalDocument,
  lines?: LegalDocumentLine[],
): boolean {
  return getLegalOfficialPrintValidationIssues(document, lines).length === 0;
}

export function canPrintLegalDocument(document: LegalDocument, lines?: LegalDocumentLine[]): boolean {
  if (document.status === 'submitted') return false;
  if (isOfficialLegalDocumentPrint(document, lines)) return true;
  if (document.status === 'cancelled') return false;
  return document.status === 'draft' || document.status === 'failed';
}

export function getLegalDocumentDisplayNumber(document: Pick<LegalDocument, 'series' | 'aa' | 'id'>): string {
  if (document.series && document.aa) return `${document.series}-${document.aa}`;
  return document.id.slice(0, 8);
}

export interface LegalDocumentDeletePrompt {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  isDestructive: boolean;
}

export function getLegalDocumentDeletePrompt(document: LegalDocument): LegalDocumentDeletePrompt {
  const number = getLegalDocumentDisplayNumber(document);
  const base = {
    title: 'Διαγραφή παραστατικού',
    confirmText: 'Οριστική διαγραφή',
    cancelText: 'Πίσω',
    isDestructive: true,
  };

  if (document.status === 'draft' || document.status === 'failed') {
    return {
      ...base,
      message: [
        `Να διαγραφεί οριστικά το ${number} από το Ilios;`,
        '',
        document.status === 'failed'
          ? 'Πρόχειρο/αποτυχημένη υποβολή — δεν υπάρχει έγκυρο MARK στην ΑΑΔΕ ή η υποβολή απέτυχε.'
          : 'Πρόχειρο μόνο στο ERP — δεν έχει σταλεί στη myDATA.',
        'Η ενέργεια δεν αναιρείται.',
      ].join('\n'),
    };
  }

  if (document.status === 'submitted') {
    return {
      ...base,
      message: [
        `Να διαγραφεί οριστικά το ${number};`,
        '',
        'Το παραστατικό είναι σε κατάσταση «υποβλήθηκε» και μπορεί να έχει ήδη MARK στην ΑΑΔΕ.',
        'Η διαγραφή αφαιρεί μόνο την εγγραφή από το Ilios — όχι από την ΑΑΔΕ.',
        'Μπορεί να ξαναεμφανιστεί με συγχρονισμό.',
      ].join('\n'),
    };
  }

  if (document.status === 'issued') {
    return {
      ...base,
      title: 'Διαγραφή εκδοθέντος παραστατικού',
      message: [
        `Προσοχή: το ${number} είναι ΕΚΔΟΘΕΝ στη myDATA.`,
        document.aade_mark ? `MARK: ${document.aade_mark}` : '',
        '',
        'Η διαγραφή από το Ilios ΔΕΝ ακυρώνει το παραστατικό στην ΑΑΔΕ.',
        'Το νόμιμο παραστατικό παραμένει ισχύον εκτός αν το έχετε ήδη ακυρώσει στη myDATA.',
        'Μπορεί να ξαναεμφανιστεί στο Αρχείο μετά από συγχρονισμό.',
        '',
        'Προτείνεται πρώτα «Ακύρωση» στη myDATA και μετά διαγραφή για καθάρισμα αρχείου.',
      ].filter(Boolean).join('\n'),
    };
  }

  return {
    ...base,
    message: [
      `Να διαγραφεί οριστικά το ${number} από το Ilios;`,
      document.aade_mark ? `MARK: ${document.aade_mark}` : '',
      document.status === 'cancelled'
        ? 'Το παραστατικό είναι ακυρωμένο στην ΑΑΔΕ — η εγγραφή παραμένει στο ιστορικό της ΑΑΔΕ.'
        : 'Η εγγραφή θα αφαιρεθεί μόνο από το ERP.',
      'Μπορεί να ξαναεισαχθεί με συγχρονισμό από την ΑΑΔΕ.',
      'Η ενέργεια δεν αναιρείται στο Ilios.',
    ].filter(Boolean).join('\n'),
  };
}

export function getProformaDeletePrompt(document: ProformaDocument): LegalDocumentDeletePrompt {
  const number = getLegalDocumentDisplayNumber(document);
  const lines = [
    `Να διαγραφεί οριστικά το προτιμολόγιο ${number};`,
    '',
    'Το προτιμολόγιο δεν είναι νόμιμο παραστατικό και δεν επηρεάζει την ΑΑΔΕ.',
    'Η ενέργεια αφαιρεί την εγγραφή και τις γραμμές της από την εφαρμογή και τη βάση.',
  ];

  if (document.status === 'converted') {
    lines.push('', 'Σημείωση: έχει συνδεθεί με τιμολόγιο — το τιμολόγιο δεν διαγράφεται.');
  }

  return {
    title: 'Διαγραφή προτιμολογίου',
    message: lines.join('\n'),
    confirmText: 'Οριστική διαγραφή',
    cancelText: 'Πίσω',
    isDestructive: true,
  };
}

const GREEK_SERIES_CHAR_MAP: Record<string, string> = {
  Α: 'A',
  Β: 'B',
  Δ: 'D',
  Ε: 'E',
  Ζ: 'Z',
  Η: 'H',
  Ι: 'I',
  Κ: 'K',
  Μ: 'M',
  Ν: 'N',
  Ο: 'O',
  Π: 'P',
  Ρ: 'P',
  Σ: 'S',
  Τ: 'T',
  Υ: 'Y',
  Χ: 'X',
};

/** Normalizes invoice series for comparison (e.g. ΤΙΜ vs TIM). */
export function normalizeLegalSeriesKey(series: string | null | undefined): string {
  return String(series || '0')
    .trim()
    .toUpperCase()
    .split('')
    .map((char) => GREEK_SERIES_CHAR_MAP[char] || char)
    .join('');
}

export function parseLegalDocumentAa(aa: string | null | undefined): number | null {
  const digits = String(aa || '').trim();
  if (!/^\d+$/.test(digits)) return null;
  const parsed = Number.parseInt(digits, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

const LEGAL_NUMBERING_RELEVANT_STATUSES = new Set<LegalDocument['status']>([
  'issued',
  'cancelled',
  'submitted',
  'failed',
]);

export function isLegalDocumentNumberingRelevant(document: Pick<LegalDocument, 'status' | 'series' | 'aa'>): boolean {
  if (!document.series || !document.aa) return false;
  if (LEGAL_NUMBERING_RELEVANT_STATUSES.has(document.status)) return true;
  return document.status === 'draft';
}

export interface LegalNumberingAlignmentProposal {
  sequenceId: string;
  documentKind: LegalDocumentKind;
  series: string;
  currentNextAa: number;
  maxIssuedAa: number;
  proposedNextAa: number;
  documentCount: number;
}

export interface LegalNumberingAlignmentPlan {
  proposals: LegalNumberingAlignmentProposal[];
  notices: string[];
  alreadyAligned: Array<{
    documentKind: LegalDocumentKind;
    series: string;
    nextAa: number;
    documentCount: number;
  }>;
  /** Kept for compatibility; separate historical series are informational, not warnings. */
  warnings: string[];
}

export function buildLegalNumberingAlignmentPlan(
  documents: LegalDocument[],
  sequences: LegalNumberingSequence[],
): LegalNumberingAlignmentPlan {
  const notices: string[] = [];
  const alreadyAligned: LegalNumberingAlignmentPlan['alreadyAligned'] = [];
  const proposals: LegalNumberingAlignmentProposal[] = [];
  const numberingDocuments = documents.filter(isLegalDocumentNumberingRelevant);

  for (const sequence of sequences.filter((item) => item.is_active)) {
    const sequenceKey = normalizeLegalSeriesKey(sequence.series);
    const matching = numberingDocuments.filter((document) =>
      document.document_kind === sequence.document_kind
      && document.aade_document_type === sequence.aade_document_type
      && normalizeLegalSeriesKey(document.series) === sequenceKey,
    );

    const otherSeries = new Map<string, number>();
    numberingDocuments
      .filter((document) =>
        document.document_kind === sequence.document_kind
        && document.aade_document_type === sequence.aade_document_type
        && normalizeLegalSeriesKey(document.series) !== sequenceKey,
      )
      .forEach((document) => {
        const label = document.series || '—';
        otherSeries.set(label, (otherSeries.get(label) || 0) + 1);
      });

    for (const [foreignSeries, count] of otherSeries.entries()) {
      if (normalizeLegalSeriesKey(foreignSeries) === sequenceKey) continue;
      const noSeriesExplanation = normalizeLegalSeriesKey(foreignSeries) === '0'
        ? ' Η σειρά «0» σημαίνει «χωρίς σειρά» σύμφωνα με το myDATA και διατηρείται σε ξεχωριστό namespace αρίθμησης.'
        : ' Η ιστορική σειρά διατηρείται χωριστά και δεν επηρεάζει την ενεργή αρίθμηση.';
      notices.push(
        `${count} ${count === 1 ? 'ιστορικό παραστατικό' : 'ιστορικά παραστατικά'} σειράς «${foreignSeries}» (${LEGAL_DOCUMENT_KIND_LABELS[sequence.document_kind]}) ${count === 1 ? 'διατηρείται' : 'διατηρούνται'} χωριστά από την ενεργή σειρά ERP «${sequence.series}».${noSeriesExplanation}`,
      );
    }

    if (!matching.length) {
      alreadyAligned.push({
        documentKind: sequence.document_kind,
        series: sequence.series,
        nextAa: sequence.next_aa,
        documentCount: 0,
      });
      continue;
    }

    const maxIssuedAa = matching.reduce((max, document) => {
      const parsed = parseLegalDocumentAa(document.aa);
      return parsed && parsed > max ? parsed : max;
    }, 0);

    if (!maxIssuedAa) {
      alreadyAligned.push({
        documentKind: sequence.document_kind,
        series: sequence.series,
        nextAa: sequence.next_aa,
        documentCount: matching.length,
      });
      continue;
    }

    const proposedNextAa = maxIssuedAa + 1;
    if (proposedNextAa <= sequence.next_aa) {
      alreadyAligned.push({
        documentKind: sequence.document_kind,
        series: sequence.series,
        nextAa: sequence.next_aa,
        documentCount: matching.length,
      });
      continue;
    }

    proposals.push({
      sequenceId: sequence.id,
      documentKind: sequence.document_kind,
      series: sequence.series,
      currentNextAa: sequence.next_aa,
      maxIssuedAa,
      proposedNextAa,
      documentCount: matching.length,
    });
  }

  return {
    proposals,
    notices: Array.from(new Set(notices)),
    alreadyAligned,
    warnings: [],
  };
}

export function formatLegalNumberingAlignmentMessage(plan: LegalNumberingAlignmentPlan): string {
  const lines: string[] = [];

  if (plan.proposals.length) {
    lines.push('Αλλαγές αρίθμησης', '');
    plan.proposals.forEach((proposal) => {
      lines.push(
        `${LEGAL_DOCUMENT_KIND_LABELS[proposal.documentKind]} · σειρά ${proposal.series}`,
        `  Μέγιστος αριθμός αρχείου: ${proposal.series}-${proposal.maxIssuedAa} (${proposal.documentCount} εγγραφές)`,
        `  Επόμενο ERP: ${proposal.currentNextAa} → ${proposal.proposedNextAa}`,
        '',
      );
    });
  }

  if (plan.alreadyAligned.length) {
    lines.push('Ήδη ευθυγραμμισμένα');
    plan.alreadyAligned.forEach((item) => {
      lines.push(`• ${LEGAL_DOCUMENT_KIND_LABELS[item.documentKind]} · σειρά ${item.series} · επόμενο ${item.nextAa}`);
    });
    lines.push('');
  }

  if (plan.notices.length) {
    lines.push('Άλλες ιστορικές σειρές');
    plan.notices.forEach((notice) => lines.push(`• ${notice}`));
    lines.push('');
  }

  if (plan.proposals.length) {
    lines.push('Να ενημερωθεί η αρίθμηση; Το «Επόμενο» δεν μειώνεται ποτέ αυτόματα.');
  } else {
    lines.push('Δεν απαιτείται αλλαγή στην ενεργή αρίθμηση ERP.');
  }
  return lines.join('\n');
}

export function formatLegalNumberingAlignmentPreview(
  preview: LegalNumberingAlignmentPreview,
): string {
  const lines: string[] = [];
  const describe = (item: LegalNumberingAlignmentPreview['changes'][number]) =>
    `${LEGAL_DOCUMENT_KIND_LABELS[item.document_kind]} · σειρά «${item.series}» · τύπος ${item.aade_document_type}`;

  lines.push('Αλλαγές', '');
  if (preview.changes.length) {
    preview.changes.forEach((item) => {
      lines.push(
        describe(item),
        `  Αρχείο: μέγιστος Α/Α ${item.max_aa ?? '—'} (${item.document_count} εγγραφές)`,
        `  Επόμενο ERP: ${item.current_next_aa} → ${item.proposed_next_aa}`,
        '',
      );
    });
  } else {
    lines.push('• Δεν απαιτείται καμία αλλαγή.', '');
  }

  lines.push('Ήδη ασφαλείς σειρές', '');
  if (preview.already_safe.length) {
    preview.already_safe.forEach((item) => {
      lines.push(
        `• ${describe(item)} · επόμενο ${item.current_next_aa} · μέγιστος Α/Α ${item.max_aa ?? '—'}`,
      );
    });
  } else {
    lines.push('• Καμία σειρά με υπάρχον ιστορικό.', '');
  }
  lines.push('');

  lines.push('Νέες σειρές χωρίς ιστορικό', '');
  if (preview.new_namespaces.length) {
    preview.new_namespaces.forEach((item) => {
      lines.push(
        `• ${describe(item)} · επόμενο ${item.current_next_aa}. Δεν υπάρχει παραστατικό στον ίδιο χώρο αρίθμησης.`,
      );
    });
  } else {
    lines.push('• Καμία.', '');
  }
  lines.push('');

  lines.push('Άλλες ιστορικές σειρές', '');
  if (preview.historical_series.length) {
    preview.historical_series.forEach((item) => {
      const namespaceText = item.is_no_series_namespace
        ? 'χωρίς σειρά σύμφωνα με το myDATA'
        : 'ξεχωριστός ιστορικός χώρος αρίθμησης';
      const statusLabels: Partial<Record<LegalDocument['status'], string>> = {
        draft: 'Πρόχειρα',
        submitted: 'Σε αποστολή',
        issued: 'Εκδοθέντα',
        failed: 'Αποτυχημένα',
        cancelled: 'Ακυρωμένα',
      };
      const statusText = Object.entries(item.status_counts || {})
        .map(([status, count]) => `${statusLabels[status as LegalDocument['status']] || status}: ${count}`)
        .join(', ');
      lines.push(
        `• ${LEGAL_DOCUMENT_KIND_LABELS[item.document_kind]} · σειρά «${item.series}» · ${item.document_count} εγγραφές · μέγιστος Α/Α ${item.max_aa ?? '—'}`,
        `  ${namespaceText}. Δεν επηρεάζει την ενεργή σειρά «${item.active_series}».${statusText ? ` Καταστάσεις: ${statusText}.` : ''}`,
      );
    });
  } else {
    lines.push('• Καμία.', '');
  }

  if (preview.changes.length) {
    lines.push('', 'Η εφαρμογή επανελέγχει τα τρέχοντα δεδομένα και δεν μειώνει ποτέ το «Επόμενο».');
  } else {
    lines.push('', 'Οι ενεργές σειρές είναι ασφαλείς. Οι νέες σειρές ξεκινούν ανεξάρτητα από τους ιστορικούς χώρους αρίθμησης.');
  }
  return lines.join('\n');
}
