
import { GlobalSettings, Material, MaterialType, PlatingType, Product, Gender, ProductionType } from './types';

// Using Cloudflare Worker for reliable image serving instead of public r2.dev
export const APP_LOGO = 'https://ilios-image-handler.iliosdb.workers.dev/logo.png';

export const APP_ICON_ONLY = 'https://ilios-image-handler.iliosdb.workers.dev/collapsed-logo.png';

/** Tab the settings page opens on, per device. */
export const SETTINGS_TAB_KEY = 'ilios:settings-tab:v1';

export const DEFAULT_OFFER_VALIDITY_DAYS = 30;

// Initial Mock Settings
export const INITIAL_SETTINGS: GlobalSettings = {
  silver_price_gram: 0.82,
  loss_percentage: 0.0, // Updated to 0 as requested
  barcode_width_mm: 50,
  barcode_height_mm: 30,
  retail_barcode_width_mm: 72, // Updated to 7.2cm
  retail_barcode_height_mm: 10, // Updated to 1cm
  retail_label_roll: 2,
  last_calc_silver_price: 0.82,
  wholesale_pricing_method: 'ilios_formula',
};

// Stone Codes Dictionaries
export const STONE_CODES_WOMEN: Record<string, string> = {
  'CO': 'Κόπερ',
  'COMG': 'Κόπερ + Μαργαριτάρι',
  'PCO': 'Πράσινο Κόπερ',
  'MCO': 'Μωβ Κόπερ',
  'MG': 'Μαργαριτάρι',
  'PAX': 'Πράσινος Αχάτης',
  'MAX': 'Μπλε Αχάτης',
  'KAX': 'Κόκκινος Αχάτης',
  'AI': 'Αιματίτης',
  'AP': 'Απατίτης',
  'AM': 'Αμαζονίτης',
  'AZM': 'Αζουρίτης - Μαλαχίτης',
  'LR': 'Λαμπραδορίτης',
  'LA': 'Λάπις',
  'FI': 'Φίλντισι',
  'TPR': 'Τριπλέτα Πράσινη',
  'TKO': 'Τριπλέτα Κόκκινη',
  'TMP': 'Τριπλέτα Μπλε',
  'SB': 'Swiss Blue',
  'MP': 'Μπλέ Ζιργκόν',
  'LE': 'Λευκά Ζιργκόν',
  'PR': 'Πράσινα Ζιργκόν',
  'KO': 'Κόκκινα Ζιργκόν',
  'MV': 'Μωβ Ζιργκόν',
  'RZ': 'Ροζ Ζιργκόν',
  'AK': 'Άκουα Ζιργκόν',
  'CI': 'Κίτρινα Ζιργκόν',
  // Either several Διπλέτες or several Ζιργκόν: see features/products/multicolorStones.ts
  'MUL': 'Πολύχρωμες Πέτρες',
  'XAL': 'Χαλκηδόνιο'
};

export const STONE_CODES_MEN: Record<string, string> = {
  'KR': 'Κορνεόλη',
  'LA': 'Λάπις',
  'LE': 'Χαολίτης',
  'AX': 'Πράσινος Αχάτης',
  'TG': 'Μάτι Τίγρης',
  'QN': 'Όνυχας',
  'TY': 'Τυρκουάζ',
  'IA': 'Ίασπης', // Added Jasper
  'BSU': 'Μαύρος Σουλεμάνης',
  'GSU': 'Πράσινος Σουλεμάνης',
  'RSU': 'Κόκκινος Σουλεμάνης',
  'MA': 'Μαλαχίτης',
  'FI': 'Φίλντισι',
  'OP': 'Οπάλιο',
  'NF': 'Νεφρίτης',
  'SD': 'Σοδαλίτης'
};

export const FINISH_CODES: Record<string, string> = {
  '': 'Λουστρέ',
  'P': 'Πατίνα',
  'X': 'Επίχρυσο',
  'D': 'Δίχρωμο', // Two-tone
  'H': 'Επιπλατινωμένο'
};

// Initial Mock Materials (Translated)
export const MOCK_MATERIALS: Material[] = [
  { id: '1', name: 'Ζιργκόν Λευκό 1.5mm', type: MaterialType.Stone, cost_per_unit: 0.05, unit: 'Τεμ' },
  { id: '2', name: 'Ζιργκόν Μαύρο 2mm', type: MaterialType.Stone, cost_per_unit: 0.08, unit: 'Τεμ' },
  { id: '3', name: 'Κορδόνι Δερμάτινο Μαύρο', type: MaterialType.Cord, cost_per_unit: 0.50, unit: 'Τεμ' },
  { id: '4', name: 'Κούμπωμα Παπαγαλάκι 9mm', type: MaterialType.Component, cost_per_unit: 1.20, unit: 'Τεμ' }, // Generic bought component
];

// Initial Mock Products
export const MOCK_PRODUCTS: Product[] = [
  {
    sku: 'STX-505',
    prefix: 'STX',
    category: 'Εξάρτημα (Μοτίφ)',
    gender: Gender.Unisex,
    image_url: 'https://picsum.photos/300/300?random=10',
    weight_g: 2.5,
    plating_type: PlatingType.None,
    production_type: ProductionType.InHouse,
    active_price: 5.50,
    draft_price: 5.50,
    selling_price: 0,
    stock_qty: 100,
    sample_qty: 5,
    molds: [{ code: 'A-12', quantity: 1 }],
    is_component: true,
    recipe: [
      { type: 'raw', id: '1', quantity: 1 } // Uses 1 Zircon
    ],
    // @FIX: 'plating_cost' does not exist on type 'LaborCost'. Replaced with 'plating_cost_x' and 'plating_cost_d'.
    // @FIX: Add missing 'subcontract_cost' property.
    labor: {
      casting_cost: 1.5,
      setter_cost: 0.5,
      technician_cost: 1.0,
      plating_cost_x: 0,
      plating_cost_d: 0,
      stone_setting_cost: 0,
      subcontract_cost: 0
    }
  },
  {
    sku: 'DA1005',
    prefix: 'DA',
    category: 'Δαχτυλίδι',
    gender: Gender.Women,
    image_url: 'https://picsum.photos/300/300?random=1',
    weight_g: 3.5,
    plating_type: PlatingType.GoldPlated,
    production_type: ProductionType.InHouse,
    active_price: 18.50,
    draft_price: 18.50,
    selling_price: 45.00,
    stock_qty: 10,
    sample_qty: 1,
    molds: [{ code: 'B-05', quantity: 1 }],
    is_component: false,
    variants: [
      { suffix: 'P', description: 'Πατίνα (Σκέτο)', stock_qty: 2 },
      { suffix: 'X', description: 'Επίхρυσο', stock_qty: 3 }
    ],
    recipe: [
      { type: 'raw', id: '1', quantity: 10 }
    ],
    // @FIX: 'plating_cost' does not exist on type 'LaborCost'. Replaced with 'plating_cost_x' and 'plating_cost_d'.
    // @FIX: Add missing 'subcontract_cost' property.
    labor: {
      casting_cost: 2.0,
      setter_cost: 3.5,
      technician_cost: 2.0,
      plating_cost_x: 1.5,
      plating_cost_d: 0,
      stone_setting_cost: 0,
      subcontract_cost: 0
    }
  },
  {
    sku: 'XR2020',
    prefix: 'XR',
    category: 'Βραχιόλι',
    gender: Gender.Men,
    image_url: 'https://picsum.photos/300/300?random=2',
    weight_g: 12.0,
    plating_type: PlatingType.None,
    production_type: ProductionType.InHouse,
    active_price: 45.00,
    draft_price: 48.20,
    selling_price: 120.00,
    stock_qty: 5,
    sample_qty: 1,
    molds: [{ code: 'C-01', quantity: 1 }, { code: 'C-02', quantity: 1 }],
    is_component: false,
    variants: [
      { suffix: 'PKR', description: 'Πατίνα - Κορνεόλη', stock_qty: 2 },
      { suffix: 'TG', description: 'Λουστρέ - Μάτι Τίγρης', stock_qty: 3 }
    ],
    recipe: [
      { type: 'raw', id: '3', quantity: 1 },
      { type: 'component', sku: 'STX-505', quantity: 2 }
    ],
    // @FIX: 'plating_cost' does not exist on type 'LaborCost'. Replaced with 'plating_cost_x' and 'plating_cost_d'.
    // @FIX: Add missing 'subcontract_cost' property.
    labor: {
      casting_cost: 5.0,
      setter_cost: 0,
      technician_cost: 4.0,
      plating_cost_x: 0,
      plating_cost_d: 0,
      stone_setting_cost: 0,
      subcontract_cost: 0
    }
  }
];

export const SKU_RULES = {
  MEN: {
    XR: 'Βραχιόλι',
    CR: 'Σταυρός',
    RN: 'Δαχτυλίδι',
    PN: 'Μενταγιόν'
  },
  WOMEN: {
    DA: 'Δαχτυλίδι',
    SK: 'Σκουλαρίκια',
    MN: 'Μενταγιόν',
    BR: 'Βραχιόλι'
  }
};

// SKUs that require assembly stage after technician (Τελική Συναρμολόγηση)
export const ASSEMBLY_SKU_PATTERNS = {
  // XR ranges
  XR_RANGES: [
    { min: 1100, max: 1199 },
    { min: 1200, max: 1299 },
    { min: 600, max: 630 },
    { min: 1, max: 100 },
    { min: 201, max: 480 },
  ],
  // All RZ (any SKU starting with RZ)
  RZ_PREFIX: 'RZ',
  // KL ranges
  KL_RANGES: [
    { min: 201, max: 260 },
    { min: 262, max: 262 },  // Single item
    { min: 264, max: 322 },
  ],
  // SK ranges (Σκουλαρίκια)
  SK_RANGES: [
    { min: 201, max: 235 },
  ],
  // BR ranges (Βραχιόλι)
  BR_RANGES: [
    { min: 300, max: 350 },
  ],
  // BR specific SKUs
  BR_SPECIFIC: [297, 310],
};

// SKUs that explicitly require the Setting stage (Καρφωτής) regardless of stone/zircon detection
export const SETTING_STAGE_SKUS: ReadonlySet<string> = new Set([
  'RN102', 'RN104', 'RN106', 'RN108', 'RN110', 'RN112', 'RN114', 'RN116',
]);

/**
 * Check if a SKU explicitly requires the Setting stage (Καρφωτής).
 * Use this alongside zircon detection — either condition is sufficient.
 */
export function requiresSettingStage(sku: string): boolean {
  return SETTING_STAGE_SKUS.has((sku || '').toUpperCase());
}

/**
 * Check if a SKU requires the Assembly stage (Τελική Συναρμολόγηση)
 * Products in these ranges need to go through assembly after the external technician
 */
export function requiresAssemblyStage(sku: string): boolean {
  if (!sku || sku.length < 2) return false;
  
  const prefix = sku.substring(0, 2).toUpperCase();
  const numPart = parseInt(sku.substring(2).split('-')[0]) || 0;
  
  // Check RZ prefix (all RZ products require assembly)
  if (prefix === 'RZ') return true;
  
  // Check XR ranges
  if (prefix === 'XR') {
    for (const range of ASSEMBLY_SKU_PATTERNS.XR_RANGES) {
      if (numPart >= range.min && numPart <= range.max) return true;
    }
  }
  
  // Check KL ranges
  if (prefix === 'KL') {
    for (const range of ASSEMBLY_SKU_PATTERNS.KL_RANGES) {
      if (numPart >= range.min && numPart <= range.max) return true;
    }
  }

  // Check SK ranges (SK201–SK235)
  if (prefix === 'SK' && ASSEMBLY_SKU_PATTERNS.SK_RANGES) {
    for (const range of ASSEMBLY_SKU_PATTERNS.SK_RANGES) {
      if (numPart >= range.min && numPart <= range.max) return true;
    }
  }

  // Check BR ranges and specific SKUs
  if (prefix === 'BR') {
    for (const range of ASSEMBLY_SKU_PATTERNS.BR_RANGES) {
      if (numPart >= range.min && numPart <= range.max) return true;
    }
    if (ASSEMBLY_SKU_PATTERNS.BR_SPECIFIC.includes(numPart)) return true;
  }
  
  return false;
}
