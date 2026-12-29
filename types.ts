
export enum Gender {
  Men = 'Men',
  Women = 'Women',
  Unisex = 'Unisex'
}

export enum MaterialType {
  Stone = 'Stone',
  Cord = 'Cord',
  Component = 'Component',
  Enamel = 'Enamel',
  Leather = 'Leather'
}

export enum PlatingType {
  None = 'None',
  GoldPlated = 'Gold-Plated',
  TwoTone = 'Two-Tone',
  Platinum = 'Platinum'
}

export enum ProductionType {
  InHouse = 'InHouse', // Manufactured (Casting, Recipe)
  Imported = 'Imported' // Bought finished (Resale)
}

export enum VatRegime {
  Standard = 0.24,
  Reduced = 0.17,
  Zero = 0.00
}

export type ProductOptionColor = 'black' | 'red' | 'blue';

export interface Supplier {
  id: string;
  name: string;
  contact_person?: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  /** Προμηθευτής, συνεργάτης (καρφωτής, χρυσωτής), πάροχος (ΔΕΗ), υπηρεσία ή πρόσωπο. */
  kind?: 'supplier' | 'worker' | 'utility' | 'service' | 'person';
  vat_number?: string | null;
  iban?: string | null;
  payment_terms_days?: number | null;
  default_category_id?: string | null;
  default_billing?: 'T' | 'X' | null;
  color?: string | null;
  is_active?: boolean;
  website?: string | null;
  /** Public logo image (R2); falls back to coloured initials. */
  logo_url?: string | null;
  /** Tax details for issuing documents to this partner (e.g. delivery notes to the foundry). */
  legal_profile?: SupplierLegalProfile | null;
}

export interface SupplierLegalProfile {
  /** Counterpart code sent to SBZ (CounterpartCode); defaults to a stable code from the id. */
  code?: string | null;
  profession?: string | null;
  tax_office?: string | null;
  country?: string | null;
  address?: LegalPartyAddress | null;
  verified_at?: string | null;
}

export interface Material {
  id: string;
  name: string;
  description?: string; // NEW: Specific description (e.g. "8mm Matte", "Faceted")
  type: MaterialType;
  cost_per_unit: number;
  unit: string;
  variant_prices?: Record<string, number>;
  supplier_id?: string; // Link to Supplier
  stock_qty?: number;   // Track raw material stock
  stones_per_strand?: number; // If sold as strand, how many stones per strand
  /** Physical weight for one recipe unit. Null/undefined means unknown; zero is a known weightless unit. */
  unit_weight_g?: number | null;
}

export interface Mold {
  code: string;
  location: string;
  description: string;
  weight_g?: number; // NEW: Standard weight of the casting from this mold
}

export interface ProductMold {
  code: string;
  quantity: number;
}

export type RecipeItem =
  | { type: 'raw'; id: string; quantity: number; itemDetails?: Material }
  | { type: 'component'; sku: string; quantity: number; itemDetails?: Product };

export interface LaborCost {
  casting_cost: number;
  setter_cost: number;
  technician_cost: number;
  stone_setting_cost: number; // New: For Imported items requiring stones
  plating_cost_x: number;
  plating_cost_d: number;
  subcontract_cost: number;
  casting_cost_manual_override?: boolean;
  technician_cost_manual_override?: boolean;
  plating_cost_x_manual_override?: boolean;
  plating_cost_d_manual_override?: boolean;
}

export interface ProductVariant {
  suffix: string;
  description: string;
  stock_qty: number;
  stock_by_size?: Record<string, number>; // e.g. { "52": 10, "54": 5 }
  location_stock?: Record<string, number>;
  /** Canonical reserved quantity in the Central warehouse. */
  reserved_qty?: number;
  /** Canonical available quantity in the Central warehouse. */
  available_qty?: number;
  location_reserved?: Record<string, number>;
  location_available?: Record<string, number>;
  active_price?: number | null;
  selling_price?: number | null;
  selling_price_manual_override?: boolean;
}

export interface Collection {
  id: number;
  name: string;
  description?: string;
}

/** Membership of a master SKU in a curated set (Συνδεδεμένα Προϊόντα). Rows sharing group_id form one set. */
export interface ProductLinkMembership {
  group_id: string;
  position: number;
}

export interface Product {
  /** Calculated from the complete server-side recipe; never recompute from a reduced catalogue. */
  resolved_invoice_weight?: { value: number | null; source: 'automatic' | 'manual' | 'missing'; missingItems: string[] };
  sku: string;
  prefix: string;
  category: string;
  description?: string; // New field for STX description
  created_at?: string;
  gender: Gender;
  image_url: string | null;
  weight_g: number;
  secondary_weight_g?: number;
  /** Manual total weight used only on legal documents. Null/undefined keeps automatic calculation enabled. */
  invoice_total_weight_g?: number | null;
  plating_type: PlatingType;

  // Production Strategy
  production_type: ProductionType;
  supplier_id?: string | null; // Link to Supplier
  supplier_sku?: string | null; // New: Supplier's Product Code
  supplier_cost?: number | null;
  supplier_details?: Supplier; // Joined Data

  // Pricing
  active_price: number;
  draft_price: number;
  selling_price: number;
  wholesale_locked?: boolean;
  wholesale_locked_suffixes?: string[];
  selling_price_manual_override?: boolean;

  // Inventory
  stock_qty: number;
  sample_qty: number;
  stock_by_size?: Record<string, number>;
  sample_stock_by_size?: Record<string, number>;

  location_stock?: Record<string, number>;
  /** Canonical reserved quantity in the Central warehouse. */
  reserved_qty?: number;
  /** Canonical available quantity in the Central warehouse. */
  available_qty?: number;
  location_reserved?: Record<string, number>;
  location_available?: Record<string, number>;

  // Manufacturing
  molds: ProductMold[];
  is_component: boolean;
  /** True when created with «Χωρίς χύτευση»: no casting weight, recipe supplies physical weight. */
  skip_casting?: boolean;
  variants?: ProductVariant[];
  recipe: RecipeItem[];
  labor: LaborCost;

  // Organization
  collections?: number[];
  /** Sets this master SKU belongs to (Συνδεδεμένα Προϊόντα). */
  link_groups?: ProductLinkMembership[];
}

export interface PricingRules {
  casting_rate: number;
  plating_rate: number;
  stx_technician_rate: number;
  technician_threshold_1: number;
  technician_threshold_2: number;
  technician_threshold_3: number;
  technician_rate_1: number;
  technician_rate_2: number;
  technician_rate_3: number;
  technician_rate_4: number;
  ilios_labor_material_multiplier: number;
  ilios_weight_surcharge: number;
  retail_multiplier: number;
  price_rounding_step: number;
}

/** How the suggested wholesale price is derived from the shared cost. */
export type WholesalePricingMethod = 'ilios_formula' | 'cost_multiplier';

export interface GlobalSettings {
  silver_price_gram: number;
  loss_percentage: number;
  barcode_width_mm: number;
  barcode_height_mm: number;
  retail_barcode_width_mm: number; // New
  retail_barcode_height_mm: number; // New
  last_calc_silver_price: number; // Historical anchor for last mass update
  pricing_rules?: Partial<PricingRules>;
  /** Missing in legacy or offline records, which use the Ilios Formula. */
  wholesale_pricing_method?: WholesalePricingMethod;
}

export interface PriceSnapshot {
  id: string;
  created_at: string;
  notes?: string;
  item_count: number;
}

export interface PriceSnapshotItem {
  id: string;
  snapshot_id: string;
  product_sku: string;
  variant_suffix: string | null;
  price: number;
}

export interface Warehouse {
  id: string;
  name: string;
  type: 'Central' | 'Showroom' | 'Store' | 'Other';
  is_system?: boolean;
  category?: string;
  address?: string;
  updated_at?: string;
  updated_by?: string;
}

export interface WarehouseStock {
  warehouse_id: string;
  product_sku: string;
  variant_suffix?: string;
  quantity: number;
  size_info?: string;
}

export enum OrderStatus {
  Pending = 'Pending',
  InProduction = 'In Production',
  Ready = 'Ready',
  PartiallyDelivered = 'Partially Delivered',
  Delivered = 'Delivered',
  Cancelled = 'Cancelled'
}

export interface OrderItem {
  sku: string;
  variant_suffix?: string;
  quantity: number;
  price_at_order: number;
  price_override?: boolean;
  /** Catalog price basis; absent on legacy wholesale lines. */
  price_mode?: 'wholesale' | 'retail';
  product_details?: Product;
  size_info?: string; // e.g., "58" or "19cm"
  cord_color?: ProductOptionColor;
  enamel_color?: ProductOptionColor;
  notes?: string;
  /** Stable row id for systemic SKU SP so multiple special lines never merge. */
  line_id?: string;
  /** Explicit fulfillment warehouse; Central is used when omitted on legacy rows. */
  warehouse_id?: string;
  /** Business treatment of the line. Consignment lines are not payable at order creation. */
  fulfillment_mode?: 'sale' | 'consignment';
}

export interface Order {
  id: string;
  customer_id?: string;
  customer_name: string;
  customer_phone?: string;
  seller_id?: string; // Track which seller created this order
  seller_name?: string; // Display name of seller (Πλάσιε) for display everywhere
  seller_commission_percent?: number | null; // Ποσοστό προμήθειας πλασιέ στην παραγγελία
  created_at: string;
  status: OrderStatus;
  items: OrderItem[];
  total_price: number;
  notes?: string;
  custom_silver_rate?: number; // New: Locks in the silver price used at the time of order
  vat_rate?: number; // 0.24, 0.17, 0.00
  discount_percent?: number; // New: Discount percentage 0-100

  // NEW FEATURES
  tags?: string[]; // E.g. ['Exhibition A', 'Seller B']
  is_archived?: boolean;
  price_change_log?: PriceChangeRecord[];
  /** Offer that created this order through the atomic conversion workflow. */
  source_offer_id?: string;
  /** Populated on list queries that omit the items JSON blob. */
  item_count?: number;
  item_total_qty?: number;
}

/** Tracks a single SKU price delta when order prices are synced with the catalog. */
export interface ItemPriceDelta {
  lineKey: string;
  sku: string;
  variantSuffix?: string;
  oldPrice: number;
  newPrice: number;
  quantity?: number;
  sizeInfo?: string;
}

/** Tracks an item that will be skipped during price sync with reason. */
export interface SkippedPriceItem {
  lineKey: string;
  sku: string;
  variantSuffix?: string;
  currentPrice: number;
  reason: 'manual_override' | 'gift_zero_eur' | 'already_shipped';
  quantity?: number;
  sizeInfo?: string;
}

/** Preview of price sync changes before applying. */
export interface PriceSyncPreview {
  itemsToChange: ItemPriceDelta[];
  itemsToSkip: SkippedPriceItem[];
  totalsBefore: { subtotal: number; net: number; vat: number; total: number };
  totalsAfter: { subtotal: number; net: number; vat: number; total: number };
  updatedCount: number;
  skippedCount: number;
}

/** A record of a price-sync event on an order, with per-SKU and aggregate totals. */
export interface PriceChangeRecord {
  timestamp: string;
  itemChanges: ItemPriceDelta[];
  totalsBefore: { subtotal: number; net: number; vat: number; total: number };
  totalsAfter: { subtotal: number; net: number; vat: number; total: number };
}

export type DeliveryPlanStatus = 'active' | 'completed' | 'cancelled';
export type DeliveryPlanningMode = 'exact' | 'month' | 'custom_period' | 'holiday_anchor';
export type DeliveryHolidayAnchor = 'orthodox_easter' | 'orthodox_christmas';
export type DeliveryReminderAction = 'call_client' | 'message_client' | 'confirm_ready' | 'arrange_delivery' | 'internal_followup';
export type DeliveryReminderSource = 'auto' | 'manual';
export type DeliveryUrgency = 'overdue' | 'today' | 'soon' | 'upcoming' | 'scheduled' | 'completed';

export interface OrderDeliveryPlan {
  id: string;
  order_id: string;
  plan_status: DeliveryPlanStatus;
  planning_mode: DeliveryPlanningMode;
  target_at?: string | null;
  window_start?: string | null;
  window_end?: string | null;
  holiday_anchor?: DeliveryHolidayAnchor | null;
  holiday_year?: number | null;
  holiday_offset_days?: number | null;
  contact_phone_override?: string | null;
  internal_notes?: string | null;
  snoozed_until?: string | null;
  completed_at?: string | null;
  cancelled_at?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderDeliveryReminder {
  id: string;
  plan_id: string;
  trigger_at: string;
  action_type: DeliveryReminderAction;
  reason: string;
  sort_order: number;
  source: DeliveryReminderSource;
  acknowledged_at?: string | null;
  completed_at?: string | null;
  completion_note?: string | null;
  completed_by?: string | null;
  snoozed_until?: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeliverySuggestion {
  id: string;
  category: 'date' | 'holiday' | 'reason' | 'warning' | 'nameday';
  label: string;
  description?: string;
  suggested_mode?: DeliveryPlanningMode;
  suggested_date?: string;
  suggested_holiday?: DeliveryHolidayAnchor;
  suggested_reason?: string;
}

export interface NamedayMatch {
  id: string;
  matched_name: string;
  canonical_name: string;
  label: string;
  date: string;
  days_until: number;
  is_today: boolean;
  is_upcoming: boolean;
}

export interface CalendarDayEvent {
  id: string;
  date: string;
  type: 'nameday' | 'major_event';
  title: string;
  subtitle?: string;
  priority: number;
}

export interface ShipmentGroup {
  time_key: string;
  shipment_index: number;
  /** Πλήθος παρτίδων (για εσωτερική λογική· το UI προτιμά total_qty). */
  total: number;
  /** Παρτίδες σε στάδιο Έτοιμα. */
  ready: number;
  /** Σύνολο τεμαχίων σε αυτή την ομαδοποίηση αποστολής. */
  total_qty: number;
  /** Τεμάχια που είναι ήδη στο στάδιο Έτοιμα. */
  ready_qty: number;
  is_ready: boolean;
  not_ready_batches: Array<{ sku: string; variant_suffix?: string; current_stage: ProductionStage; size_info?: string; cord_color?: ProductOptionColor; enamel_color?: ProductOptionColor; product_image?: string | null; gender?: Gender }>;
}

export interface ShipmentReadinessSummary {
  total_batches: number;
  ready_batches: number;
  /** Σύνολο τεμαχίων σε όλες τις παρτίδες της παραγγελίας (βάρος ποσοτήτων). */
  total_qty: number;
  /** Τεμάχια σε στάδιο Έτοιμα. */
  ready_qty: number;
  ready_fraction: number;
  is_fully_ready: boolean;
  is_partially_ready: boolean;
  shipments: ShipmentGroup[];
}

export interface EnrichedDeliveryItem {
  order: Order;
  customer?: Customer;
  plan: OrderDeliveryPlan;
  reminders: OrderDeliveryReminder[];
  next_reminder?: OrderDeliveryReminder;
  pending_reminders: OrderDeliveryReminder[];
  phone?: string | null;
  is_ready: boolean;
  needs_call: boolean;
  call_reasons: string[];
  /** When order is not ready: which batches are still in progress (for info pane). */
  readiness_detail?: { not_ready_batches: Array<{ sku: string; variant_suffix?: string; current_stage: ProductionStage; size_info?: string; cord_color?: ProductOptionColor; enamel_color?: ProductOptionColor; product_image?: string | null; gender?: Gender }> };
  urgency: DeliveryUrgency;
  suggestions: DeliverySuggestion[];
  matched_keywords: string[];
  nameday_matches: NamedayMatch[];
  next_nameday?: NamedayMatch | null;
  shipment_readiness?: ShipmentReadinessSummary;
  target_date?: string | null;
  window_start?: string | null;
  window_end?: string | null;
  shipment_history?: OrderShipment[];
}

// ─── Shipment Tracking ─────────────────────────────────────────────────────

export interface OrderShipment {
  id: string;
  order_id: string;
  shipment_number: number;
  shipped_at: string;
  shipped_by: string;
  delivery_plan_id?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface OrderShipmentItem {
  id: string;
  shipment_id: string;
  sku: string;
  variant_suffix?: string | null;
  size_info?: string | null;
  cord_color?: ProductOptionColor | null;
  enamel_color?: ProductOptionColor | null;
  quantity: number;
  price_at_order: number;
  line_id?: string | null;
}

export interface BatchStageHistoryEntry {
  id: string;
  batch_id: string;
  from_stage?: ProductionStage | null;
  to_stage: ProductionStage;
  moved_by: string;
  moved_at: string;
  notes?: string | null;
}

export type ProductionTimingStatus = 'normal' | 'attention' | 'delayed' | 'critical';

export interface SyncOfflineResult {
  syncedCount: number;
  failedCount: number;
  remainingCount: number;
  wasQueueEmpty: boolean;
  syncedTables?: string[];
}

export type OfferStatus = 'Pending' | 'Accepted' | 'Declined';

export interface Offer {
  id: string;
  customer_id?: string;
  customer_name: string;
  customer_phone?: string;
  created_at: string;
  status: OfferStatus;
  custom_silver_price: number;
  hide_silver_price_in_pdf?: boolean;
  hide_offer_validity_in_pdf?: boolean;
  offer_validity_days?: number;
  discount_percent: number;
  items: OrderItem[];
  total_price: number; // Final price after discount
  notes?: string;
  vat_rate?: number; // 0.24, 0.17, 0.00
  /** Populated once the offer is atomically converted; prevents duplicate orders. */
  converted_order_id?: string;
}

export interface Customer {
  id: string;
  customer_code?: string;
  full_name: string;
  phone?: string;
  mobile_phone?: string | null;
  landline_phone?: string | null;
  /** Legacy numbers that cannot safely be classified automatically. */
  phone_unclassified?: string | null;
  email?: string;
  address?: string;
  vat_number?: string;
  profession?: string;
  tax_office?: string;
  vat_rate?: number; // New: 0.24, 0.17, 0.00
  vat_exemption_category?: number | null;
  vat_exemption_legal_note?: string | null;
  notes?: string;
  /** Manual map position; null means "derive from the address". */
  latitude?: number | null;
  longitude?: number | null;
  /** ISO-3166 alpha-2 country of the fiscal seat (`address`). Defaults to GR. */
  country?: string | null;
  /** Real shop locations (υποκαταστήματα). `address` remains the fiscal seat (φορολογική έδρα). */
  branches?: CustomerBranch[] | null;
  /** Commercial profile (social media, contacts, shop profile, terms, exclusivity). Stored as JSON. */
  profile?: CustomerProfile | null;
  created_at: string;
}

export type CustomerSocialKey = 'instagram' | 'facebook' | 'tiktok' | 'website' | 'eshop' | 'google_maps' | 'pinterest' | 'youtube';

export interface CustomerContact {
  id: string;
  name: string;
  /** e.g. Ιδιοκτήτης, Υπεύθυνος αγορών */
  role?: string | null;
  phone?: string | null;
  email?: string | null;
  notes?: string | null;
}

/** Scope of an exclusivity agreement: a collection id, a jewellery kind or a single product SKU. */
export interface CustomerExclusivityScope {
  kind: 'collection' | 'jewelry_kind' | 'sku';
  key: string;
}

export interface CustomerExclusivity {
  enabled: boolean;
  /** Protected radius around each of the customer's shops. */
  radius_km: number;
  /** Empty scope list = everything the customer buys is protected. */
  scopes: CustomerExclusivityScope[];
  /** ISO date; the agreement stops counting after it. */
  until?: string | null;
  notes?: string | null;
}

export interface CustomerProfile {
  /** Social links, stored as full URLs. */
  socials?: Partial<Record<CustomerSocialKey, string>>;
  viber?: string | null;
  whatsapp?: string | null;
  contacts?: CustomerContact[];
  /** e.g. Κοσμηματοπωλείο, Concept store, Τουριστικό */
  shop_type?: string | null;
  positioning?: 'economy' | 'mid' | 'premium' | null;
  clientele?: 'tourists' | 'locals' | 'mixed' | null;
  /** Seasonal shops: 1-12 months open, inclusive (may wrap around the new year). */
  season?: { mode: 'year_round' | 'seasonal'; open_month?: number | null; close_month?: number | null } | null;
  opening_hours?: string | null;
  payment_method?: string | null;
  credit_days?: number | null;
  credit_limit?: number | null;
  /** Free-form labels used for search and grouping. */
  tags?: string[];
  exclusivity?: CustomerExclusivity | null;
}

/** A customer's shop / υποκατάστημα. Stored as JSON on the customer row. */
export interface CustomerBranch {
  id: string;
  /** e.g. «Κατάστημα Οίας» */
  label: string;
  /** Οδός & αριθμός */
  street?: string | null;
  postal_code?: string | null;
  city?: string | null;
  /** ISO-3166 alpha-2; falls back to the customer's country. */
  country?: string | null;
  phone?: string | null;
  contact_person?: string | null;
  notes?: string | null;
  /** Manual map position; null = derive from the address. */
  latitude?: number | null;
  longitude?: number | null;
  /** Default delivery point (δελτία αποστολής) and the customer's main region. */
  is_primary?: boolean;
}

export enum ProductionStage {
  AwaitingDelivery = 'Αναμονή Παραλαβής',
  Waxing = 'Waxing',
  Casting = 'Casting',
  Setting = 'Setting',
  Polishing = 'Polishing',
  Assembly = 'Assembly',
  Labeling = 'Labeling',
  Ready = 'Ready'
}

export type BatchType = 'Νέα' | 'Φρεσκάρισμα' | 'Από Stock';

export interface ProductionBatch {
  id: string;
  order_id?: string;
  /** Present when batch is enriched from order / UI (e.g. production boards, stage PDF). */
  customer_name?: string;
  /** UI-only retail classification resolved from the originating order. */
  customer_is_retail?: boolean;
  sku: string;
  variant_suffix?: string;
  quantity: number;
  current_stage: ProductionStage;
  created_at: string;
  updated_at: string;
  priority: 'Normal' | 'High';
  type?: BatchType;
  notes?: string;

  requires_setting: boolean;
  requires_assembly?: boolean; // NEW: computed from SKU - determines if Assembly stage is needed
  size_info?: string; // Added size info for production tracking
  cord_color?: ProductOptionColor;
  enamel_color?: ProductOptionColor;
  /** Matches order line `line_id` (required for multiple SP rows). */
  line_id?: string | null;
  /** Identifies whether shipment is backed by production, a live reservation, or a legacy early issue. */
  fulfillment_source?: 'production' | 'inventory_reserved' | 'legacy_inventory_issued';
  /** True only for pre-migration stock batches whose quantity was deducted before shipment. */
  legacy_inventory_issued?: boolean;

  product_image?: string | null;
  product_details?: Product;

  diffHours?: number;
  isDelayed?: boolean;

  on_hold?: boolean; // New: Batch is paused
  on_hold_reason?: string; // New: Reason for hold

  pending_dispatch?: boolean; // Batch is awaiting physical dispatch to technician (Polishing stage sub-status)

  /** Source workflow rendered through the central Greek presentation dictionary. */
  workflow_kind?: 'order' | 'consignment' | 'repair';
  consignment_line_id?: string | null;
  repair_item_id?: string | null;
  repair_cycle_id?: string | null;
  /** Enriched presentation field for repair batches. */
  repair_code?: string;
  /** Enriched presentation field for consignment batches. */
  consignment_code?: string;
}

export type ConsignmentStatus =
  | 'draft'
  | 'pending_handoff'
  | 'active'
  | 'partially_settled'
  | 'completed'
  | 'cancelled';

export type FinancialStatus = 'not_due' | 'due' | 'partial' | 'paid';

export interface Consignment {
  id: string;
  code: string;
  customer_id: string;
  seller_id?: string | null;
  source_order_id?: string | null;
  source_warehouse_id: string;
  status: ConsignmentStatus;
  financial_status: FinancialStatus;
  offer_total?: number | null;
  offer_reason?: string | null;
  deleted_at?: string | null;
  deletion_reason?: string | null;
  review_due_at: string;
  handed_off_at?: string | null;
  completed_at?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsignmentLine {
  id: string;
  consignment_id: string;
  order_line_id?: string | null;
  product_sku: string;
  variant_suffix: string;
  size_info: string;
  cord_color?: string | null;
  enamel_color?: string | null;
  quantity: number;
  sold_quantity: number;
  returned_quantity: number;
  pending_quantity: number;
  locked_unit_cost: number;
  locked_unit_price: number;
  /** Allocated share of the whole-consignment offer; original unit price is retained. */
  offer_line_total?: number | null;
  /** Pieces covered when the offer was agreed (excludes earlier returns). */
  offer_quantity?: number | null;
  price_override_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsignmentAllocation {
  id: string;
  consignment_line_id: string;
  production_batch_id: string;
  quantity: number;
  created_at: string;
}

export interface ConsignmentSettlement {
  id: string;
  consignment_line_id: string;
  quantity: number;
  unit_price: number;
  total_amount: number;
  paid_amount: number;
  status: 'due' | 'partial' | 'paid' | 'reversed';
  price_override_reason?: string | null;
  legal_document_id?: string | null;
  sold_at: string;
  created_at: string;
  updated_at: string;
}

export interface ConsignmentPayment {
  id: string;
  settlement_id: string;
  amount: number;
  payment_method?: string | null;
  notes?: string | null;
  paid_at: string;
  created_at: string;
}

export interface ConsignmentReturn {
  id: string;
  consignment_line_id: string;
  quantity: number;
  status: 'inspection' | 'restocked' | 'production' | 'damaged' | 'reversed';
  destination_warehouse_id?: string | null;
  production_batch_id?: string | null;
  received_at: string;
  resolved_at?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsignmentEvent {
  id: string;
  consignment_id: string;
  consignment_line_id?: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  actor_user_id?: string | null;
  created_at: string;
}

export type RepairOriginType = 'recorded_sale' | 'legacy_own' | 'third_party';
export type RepairStatus =
  | 'received'
  | 'in_production'
  | 'quality_check'
  | 'ready_for_return'
  | 'delivered'
  | 'on_hold'
  | 'irreparable'
  | 'cancelled';

export interface RepairIntake {
  id: string;
  code: string;
  customer_id: string;
  seller_id?: string | null;
  status: 'open' | 'completed' | 'cancelled';
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepairItem {
  id: string;
  code: string;
  intake_id: string;
  customer_id: string;
  seller_id?: string | null;
  origin_type: RepairOriginType;
  source_order_id?: string | null;
  source_order_line_id?: string | null;
  source_consignment_settlement_id?: string | null;
  product_sku?: string | null;
  variant_suffix: string;
  size_info: string;
  description: string;
  intake_condition?: string | null;
  accessories?: string | null;
  status: RepairStatus;
  current_cycle_number: number;
  previous_repair_item_id?: string | null;
  /** Presentation alias for the intake timestamp; persisted rows use created_at. */
  received_at?: string;
  delivered_at?: string | null;
  is_archived?: boolean;
  created_at: string;
  updated_at: string;
}

export interface RepairCycle {
  id: string;
  repair_item_id: string;
  cycle_number: number;
  production_batch_id: string;
  quality_status: 'pending' | 'passed' | 'failed';
  quality_notes?: string | null;
  started_at: string;
  completed_at?: string | null;
  created_at: string;
}

export interface RepairCostLine {
  id: string;
  repair_item_id: string;
  repair_cycle_id?: string | null;
  cost_type: 'labor' | 'material' | 'component' | 'external';
  description: string;
  quantity: number;
  unit_cost: number;
  product_sku?: string | null;
  warehouse_id?: string | null;
  inventory_event_id?: string | null;
  created_at: string;
}

export interface RepairCharge {
  id: string;
  repair_item_id: string;
  charge_type: 'warranty' | 'chargeable' | 'unrecorded';
  amount: number;
  paid_amount: number;
  payment_status: FinancialStatus;
  legal_document_id?: string | null;
  notes?: string | null;
  created_at: string;
  updated_at: string;
}

export interface RepairAttachment {
  id: string;
  repair_item_id: string;
  storage_path: string;
  file_name: string;
  content_type?: string | null;
  attachment_type: 'intake' | 'quality' | 'other';
  created_at: string;
}

export interface RepairEvent {
  id: string;
  repair_item_id: string;
  repair_cycle_id?: string | null;
  event_type: string;
  payload: Record<string, unknown>;
  actor_user_id?: string | null;
  created_at: string;
}

export interface EnhancedProductionBatch extends ProductionBatch {
  product_details?: Product;
  product_image?: string | null;
  diffHours?: number;
  isDelayed?: boolean;
  stageEnteredAt?: string;
  timeInStageHours?: number;
  timingStatus?: ProductionTimingStatus;
  timingLabel?: string;
  /** Why the batch has this timing status, in words. */
  timingReason?: string;
  reminderKey?: string;
  /** Price from the originating order item when it was manually overridden (or for SP items). Used to print the correct price on χονδρική labels. */
  overridden_price?: number;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  is_approved: boolean;
  role: 'admin' | 'user' | 'seller'; // Added seller
  commission_percent?: number; // Ποσοστό προμήθειας πλασιέ (0-100)
}

export interface AggregatedBatch extends ProductionBatch {
  cost_per_piece: number;
  total_cost: number;
}

export interface AggregatedData {
  molds: Map<string, { code: string; location: string; description: string; usedIn: Set<string> }>;
  materials: Map<string, { name: string; unit: string; totalQuantity: number; totalCost: number; usedIn: Map<string, number> }>;
  components: Map<string, { sku: string; totalQuantity: number; totalCost: number; usedIn: Map<string, number> }>;
  totalSilverWeight: number;
  batches: AggregatedBatch[];
  totalProductionCost: number;
  totalSilverCost: number;
  totalMaterialsCost: number;
  totalInHouseLaborCost: number;
  totalImportedLaborCost: number;
  totalSubcontractCost: number;
  orderId?: string;
  customerName?: string;
  // Optional: Imported items (not counted in in-house production totals)
  importedBatches?: AggregatedBatch[];
  importedTotalCost?: number;
}

export interface AssemblyPrintRow {
  id: string;
  order_id: string;
  customer_name: string;
  sku: string;
  variant_suffix?: string;
  size_info?: string;
  cord_color?: ProductOptionColor;
  enamel_color?: ProductOptionColor;
  quantity: number;
  notes?: string; // SKU notes from order item
}

export interface AssemblyPrintData {
  rows: AssemblyPrintRow[];
  selected_order_ids: string[];
  generated_at: string;
}

export interface StageBatchPrintData {
  stageName: string;
  stageId: string;
  customerName: string;
  orderId: string;
  batches: ProductionBatch[];
  generatedAt: string;
}

export type LegalDocumentKind = 'invoice' | 'delivery_note' | 'invoice_delivery' | 'credit';
export const AADE_DOCUMENT_TYPES = [
  '1.1', '1.2', '1.3', '1.4', '1.5', '1.6',
  '2.1', '2.2', '2.3', '2.4',
  '3.1', '3.2',
  '4',
  '5.1', '5.2',
  '6.1', '6.2',
  '7.1',
  '8.1', '8.2', '8.4', '8.5', '8.6',
  '9.1', '9.2', '9.3',
  '10.1', '10.2',
  '11.1', '11.2', '11.3', '11.4', '11.5',
  '12',
  '13.1', '13.2', '13.3', '13.4', '13.30', '13.31',
  '14.1', '14.2', '14.3', '14.4', '14.5', '14.30', '14.31',
  '15.1',
  '16.1',
  '17.1', '17.2', '17.3', '17.4', '17.5', '17.6',
] as const;
export type AadeDocumentType = typeof AADE_DOCUMENT_TYPES[number];

export const AADE_ISSUABLE_DOCUMENT_TYPES = ['1.1', '2.1', '9.3', '5.1', '5.2'] as const;
export type AadeIssuableDocumentType = typeof AADE_ISSUABLE_DOCUMENT_TYPES[number];
export type LegalDocumentStatus = 'draft' | 'submitted' | 'issued' | 'failed' | 'cancelled';
export type LegalEnvironment = 'dev' | 'prod';
export type LegalSourceKind = 'order' | 'shipment' | 'manual' | 'aade_sync' | 'proforma';
export type LegalDeliveryActorRole = 'issuer' | 'carrier' | 'receiver';
export type LegalDeliveryEventType = 'register_transfer' | 'confirm_delivery' | 'failed_delivery' | 'reject_delivery' | 'status_poll';
export type LegalExternalSource = 'ilios' | 'aade_sync';
export type LegalSyncStatus = 'success' | 'failed' | 'partial';
export type ProformaStatus = 'draft' | 'converted' | 'void';

export interface AadeEnvironmentCredentialStatus {
  userId: boolean;
  subscriptionKey: boolean;
  ready: boolean;
  missing?: string[];
}

export interface AadeCredentialStatus {
  dev: AadeEnvironmentCredentialStatus;
  prod: AadeEnvironmentCredentialStatus;
  registry: AadeRegistryCredentialStatus;
  workerCanStoreSecrets: boolean;
  missingWorkerSecretManager: string[];
  missingAadeCredentials: string[];
  missingRegistryCredentials: string[];
  checkedAt?: string;
}

export interface AadeCredentialSavePayload {
  environment: LegalEnvironment;
  userId: string;
  subscriptionKey: string;
  /** One-time bootstrap when Worker secret manager is not configured yet. */
  cloudflareApiToken?: string;
  cloudflareAccountId?: string;
}

export interface AadeRegistryCredentialStatus {
  username: boolean;
  password: boolean;
  ready: boolean;
  missing?: string[];
}

export interface LegalRegistryConnectionStatus {
  configured: boolean;
  verified: boolean;
  verifiedAt?: string | null;
  message?: string | null;
  result?: AadeVatRegistryResult | null;
}

export interface AadeRegistryCredentialSavePayload {
  username: string;
  password: string;
  /** One-time bootstrap when Worker secret manager is not configured yet. */
  cloudflareApiToken?: string;
  cloudflareAccountId?: string;
}

export interface AadeVatRegistryActivity {
  code: string;
  description: string;
  kind?: string | null;
  kindDescription?: string | null;
}

export type VatLookupSource = 'aade_registry' | 'vies' | 'vatcomply';

export interface PublicVatLookupResult {
  source: Exclude<VatLookupSource, 'aade_registry'>;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
}

export interface CustomerVatLookupResult {
  /** Lookup evidence only; never a sales VAT rate or an exemption certificate. */
  vatNumber?: string;
  normalVatRegime?: boolean | null;
  source: VatLookupSource;
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  profession: string | null;
  taxOffice: string | null;
  active: boolean | null;
  /** Business status derived from the registry fields and status words in the name. */
  status?: VatRegistryStatus;
  fallbackReason?: string | null;
}

export type VatRegistryStatusKind = 'active' | 'liquidation' | 'bankruptcy' | 'closed' | 'inactive' | 'non_business' | 'unknown';

export interface VatRegistryStatus {
  kind: VatRegistryStatusKind;
  label: string;
  /** Liquidation, bankruptcy, cessation or deactivated AFM: confirm before applying or saving. */
  blocking: boolean;
  /** dd/mm/yyyy of the cessation (AADE stop_date), when known. */
  stopDate: string | null;
  /** Registry texts that led to the status, e.g. «ΑΠΕΝΕΡΓΟΠΟΙΗΜΕΝΟΣ ΑΦΜ». */
  evidence: string[];
}

export interface AadeVatRegistryResult {
  source?: VatLookupSource;
  vatNumber: string;
  referenceDate: string;
  callSequenceId?: string | null;
  active: boolean | null;
  activeDescription?: string | null;
  taxOfficeCode?: string | null;
  taxOfficeDescription?: string | null;
  personType?: string | null;
  businessStatus?: string | null;
  businessName?: string | null;
  tradeName?: string | null;
  legalStatus?: string | null;
  registrationDate?: string | null;
  stopDate?: string | null;
  normalVatRegime: boolean | null;
  phone?: string | null;
  email?: string | null;
  address: {
    street?: string | null;
    number?: string | null;
    postalCode?: string | null;
    city?: string | null;
  };
  activities: AadeVatRegistryActivity[];
}

export interface LegalPartyAddress {
  street?: string | null;
  number?: string | null;
  postal_code?: string | null;
  city?: string | null;
}

export interface LegalParty {
  customer_code?: string | null;
  vat_number?: string | null;
  country?: string;
  branch?: number;
  name?: string | null;
  address?: LegalPartyAddress | null;
  phone?: string | null;
  email?: string | null;
  profession?: string | null;
  tax_office?: string | null;
  /** Set when the counterpart is a partner from «Προμηθευτές & Συνεργάτες» instead of a customer. */
  supplier_id?: string | null;
}

export interface LegalIssuerSettings extends LegalParty {
  business_name?: string | null;
  trade_name?: string | null;
  activity?: string | null;
  doy?: string | null;
  legal_form?: string | null;
  gemi?: string | null;
  registry_verified_at?: string | null;
}

export interface LegalDeliveryDetails {
  dispatch_date?: string | null;
  dispatch_time?: string | null;
  move_purpose?: number | null;
  move_purpose_title?: string | null;
  dispatch_method?: string | null;
  vehicle_number?: string | null;
  loading_address?: LegalPartyAddress | null;
  delivery_address?: LegalPartyAddress | null;
  carrier_id?: string | null;
  carrier_name?: string | null;
  carrier_vat_number?: string | null;
  carrier_vehicle_number?: string | null;
  notes?: string | null;
}

export interface LegalTotals {
  net: number;
  vat: number;
  gross: number;
  quantity: number;
}

export interface LegalIncomeClassification {
  classification_category: string;
  classification_type?: string | null;
  amount: number;
}

export interface LegalSettings {
  inspection_evidence_sources?: import('./features/inspection/types').InspectionEvidenceSource[];
  id: string;
  environment: LegalEnvironment;
  issuer: LegalIssuerSettings;
  default_payment_method: number;
  default_vat_exemption_category?: number | null;
  default_income_classification_category: string;
  default_income_classification_type: string;
  inhouse_income_classification_category: string;
  inhouse_income_classification_type: string;
  imported_income_classification_category: string;
  imported_income_classification_type: string;
  default_move_purpose: number;
  loading_address?: LegalPartyAddress | null;
  require_aade_credentials: boolean;
  /** User-defined system item codes (beside the built-in 000/001). */
  system_items?: LegalSystemItem[];
  updated_at?: string;
}

/** A free system code for document lines (e.g. ΑΦΟΣ = Ασήμι 999° σε γραμμάρια). */
export interface LegalSystemItem {
  code: string;
  description: string;
  /** Unit the line opens in; «g» is stored/transmitted as Κιλά (2). */
  unit: import('./utils/legalUnits').LegalLineUnit;
  /** Default price per displayed unit (e.g. per gram); null = enter on the line. */
  default_price?: number | null;
  is_active: boolean;
}

export interface LegalNumberingSequence {
  environment?: LegalEnvironment;
  id: string;
  document_kind: LegalDocumentKind;
  aade_document_type: AadeIssuableDocumentType;
  series: string;
  next_aa: number;
  is_active: boolean;
  updated_at?: string;
}

export interface LegalNumberingAlignmentEntry {
  sequence_id: string;
  document_kind: LegalDocumentKind;
  aade_document_type: AadeIssuableDocumentType;
  series: string;
  series_key: string;
  current_next_aa: number;
  max_aa?: number | null;
  proposed_next_aa: number;
  document_count: number;
}

export interface LegalNumberingHistoricalSeries {
  active_sequence_id: string;
  document_kind: LegalDocumentKind;
  aade_document_type: AadeIssuableDocumentType;
  active_series: string;
  series: string;
  series_key: string;
  document_count: number;
  max_aa?: number | null;
  status_counts: Partial<Record<LegalDocumentStatus, number>>;
  is_no_series_namespace: boolean;
}

export interface LegalNumberingAlignmentPreview {
  preview_token: string;
  generated_at: string;
  changes: LegalNumberingAlignmentEntry[];
  already_safe: LegalNumberingAlignmentEntry[];
  new_namespaces: LegalNumberingAlignmentEntry[];
  historical_series: LegalNumberingHistoricalSeries[];
}

export interface LegalNumberingAlignmentAppliedEntry {
  sequence_id: string;
  series: string;
  old_next_aa: number;
  new_next_aa: number;
}

export interface LegalNumberingAlignmentResult {
  applied: LegalNumberingAlignmentAppliedEntry[];
  preview: LegalNumberingAlignmentPreview;
}

export interface LegalCarrier {
  id: string;
  name: string;
  vat_number?: string | null;
  vehicle_number?: string | null;
  phone?: string | null;
  notes?: string | null;
  is_default?: boolean;
  created_at?: string;
  /** Same entity in «Προμηθευτές & Συνεργάτες» (logo, address, invoices). */
  supplier_id?: string | null;
}

export interface LegalDocumentLine {
  credited_line_id?: string | null;
  id: string;
  document_id: string;
  line_number: number;
  sku: string;
  variant_suffix?: string | null;
  description: string;
  quantity: number;
  unit_price: number;
  net_value: number;
  vat_category: number;
  vat_amount: number;
  gross_value: number;
  measurement_unit: number;
  item_code?: string | null;
  income_classification: LegalIncomeClassification;
  source_order_line_key?: string | null;
  line_id?: string | null;
  source_metadata?: {
    item_description?: string | null;
    line_comments?: string | null;
    raw_item_code?: string | null;
    original_unit_price?: number | null;
    discount_percent?: number | null;
    income_classification_source?: 'automatic' | 'manual';
    income_classifications?: LegalIncomeClassification[];
    parser_version?: number;
    invoice_total_weight_g?: number | null;
    invoice_total_weight_source?: 'automatic' | 'manual' | 'missing';
    invoice_total_weight_missing_items?: string[];
    /** Shown/typed in grams; stored and transmitted as Κιλά (measurement_unit 2). */
    display_unit?: 'g' | null;
  } | null;
  created_at?: string;
}

export interface LegalDocument {
  provider?: 'sbz' | 'legacy';
  environment?: LegalEnvironment | null;
  provider_state?: 'idle' | 'sending' | 'unknown' | 'accepted' | 'rejected';
  provider_invoice_url?: string | null;
  provider_mydata_url?: string | null;
  provider_units?: string | null;
  provider_attachment_state?: 'idle' | 'sending' | 'unknown' | 'accepted' | 'rejected';
  credited_document_id?: string | null;
  correlated_mark?: string | null;
  id: string;
  order_id?: string | null;
  order_link_mode?: LegalOrderLinkMode;
  order_line_allocations?: LegalOrderLineAllocation[];
  counterpart_customer_id?: string | null;
  counterpart_seller_id?: string | null;
  related_delivery_document_id?: string | null;
  shipment_id?: string | null;
  source_kind: LegalSourceKind;
  document_kind: LegalDocumentKind;
  aade_document_type: AadeDocumentType;
  status: LegalDocumentStatus;
  series?: string | null;
  aa?: string | null;
  issue_date: string;
  issuer: LegalIssuerSettings;
  counterpart: LegalParty;
  delivery?: LegalDeliveryDetails | null;
  payment_method_code: number;
  currency: string;
  vat_rate?: number | null;
  vat_exemption_category?: number | null;
  vat_exemption_legal_note?: string | null;
  revenue_classification: LegalIncomeClassification[];
  totals: LegalTotals;
  aade_uid?: string | null;
  aade_mark?: string | null;
  cancellation_mark?: string | null;
  authentication_code?: string | null;
  qr_url?: string | null;
  last_error?: string | null;
  raw_xml?: string | null;
  locked_at?: string | null;
  submitted_at?: string | null;
  cancelled_at?: string | null;
  printed_at?: string | null;
  external_source?: LegalExternalSource | null;
  synced_at?: string | null;
  sync_run_id?: string | null;
  archive_parse_version?: number;
  local_notes?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  lines?: LegalDocumentLine[];
}

/** Result returned after atomic number allocation and issuer snapshotting. */
export type LegalSubmissionPreparationResult = LegalDocument;

export interface ProformaDocumentLine extends LegalDocumentLine {
  proforma_id: string;
}

export interface ProformaDocument {
  id: string;
  order_id?: string | null;
  order_link_mode?: LegalOrderLinkMode;
  order_line_allocations?: LegalOrderLineAllocation[];
  counterpart_customer_id?: string | null;
  shipment_id?: string | null;
  source_kind: LegalSourceKind;
  document_kind: 'proforma';
  status: ProformaStatus;
  series?: string | null;
  aa?: string | null;
  issue_date: string;
  valid_until?: string | null;
  issuer: LegalIssuerSettings;
  counterpart: LegalParty;
  payment_method_code: number;
  currency: string;
  vat_rate?: number | null;
  vat_exemption_category?: number | null;
  vat_exemption_legal_note?: string | null;
  revenue_classification: LegalIncomeClassification[];
  totals: LegalTotals;
  notes?: string | null;
  converted_legal_document_id?: string | null;
  converted_at?: string | null;
  voided_at?: string | null;
  aade_mark?: null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
  lines?: ProformaDocumentLine[];
}

export interface LegalPayment {
  id: string;
  document_id: string;
  payment_method_code: number;
  amount: number;
  payment_method_mark?: string | null;
  submitted_at?: string | null;
  created_at?: string;
}

export interface LegalTransmission {
  id: string;
  document_id?: string | null;
  action: string;
  endpoint: string;
  environment: LegalEnvironment;
  status: 'success' | 'failed';
  request_payload?: string | null;
  response_payload?: string | null;
  error_message?: string | null;
  created_at: string;
}

export interface LegalDeliveryEvent {
  id: string;
  document_id: string;
  event_type: LegalDeliveryEventType;
  aade_status?: string | null;
  actor_role: LegalDeliveryActorRole;
  event_payload?: Record<string, unknown> | null;
  event_mark?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface LegalSyncRun {
  id: string;
  environment: LegalEnvironment;
  date_from?: string | null;
  date_to?: string | null;
  mark_from?: string | null;
  status: LegalSyncStatus;
  imported_count: number;
  updated_count: number;
  error_message?: string | null;
  next_partition_key?: string | null;
  next_row_key?: string | null;
  created_by?: string | null;
  started_at: string;
  finished_at?: string | null;
}

export interface LegalSyncParams {
  environment: LegalEnvironment;
  dateFrom?: string | null;
  dateTo?: string | null;
  markFrom?: string | null;
  entityVatNumber?: string | null;
  receiverVatNumber?: string | null;
  invType?: string | null;
  maxMark?: string | null;
  userName?: string | null;
}

export interface AadeTransmittedLine {
  lineNumber: number;
  netValue: number;
  vatCategory: number;
  vatAmount: number;
  itemCode?: string | null;
  itemDescription?: string | null;
  lineComments?: string | null;
  quantity?: number | null;
  measurementUnit?: number | null;
  incomeClassification?: LegalIncomeClassification | null;
  incomeClassifications?: LegalIncomeClassification[];
}

export interface AadeTransmittedDocument {
  mark: string;
  uid?: string;
  qrUrl?: string;
  series?: string;
  aa?: string;
  issueDate?: string;
  invoiceType: AadeDocumentType | string;
  issuer?: LegalParty;
  counterpart?: LegalParty;
  issuerVat?: string;
  counterpartVat?: string;
  cancelledByMark?: string | null;
  totals: LegalTotals;
  lines: AadeTransmittedLine[];
  rawXml: string;
}

export type LegalArchiveSource = 'legal' | 'proforma';
export type LegalArchiveMatchState = 'matched' | 'partial' | 'unmatched' | 'ambiguous' | 'operational';
export type LegalArchiveDatePreset =
  | 'all'
  | 'today'
  | 'current_month'
  | 'previous_month'
  | 'last_3_months'
  | 'last_6_months'
  | 'last_12_months'
  | 'specific_month'
  | 'custom';
export type LegalArchiveSort =
  | 'date_desc'
  | 'date_asc'
  | 'gross_desc'
  | 'gross_asc'
  | 'customer_asc';

export interface LegalExternalItemAlias {
  id: string;
  external_source: string;
  normalized_item_code: string;
  raw_item_code: string;
  product_sku: string;
  variant_suffix?: string | null;
  created_by?: string | null;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface LegalArchiveFilterState {
  scope: 'all' | LegalArchiveSource | 'drafts';
  query: string;
  datePreset: LegalArchiveDatePreset;
  dateFrom: string;
  dateTo: string;
  month: string;
  customerId: string;
  customerQuery: string;
  documentKind: 'all' | LegalDocumentKind | 'proforma';
  status: 'all' | LegalDocumentStatus | ProformaStatus;
  externalSource: 'all' | LegalExternalSource | 'proforma';
  matchState: 'all' | LegalArchiveMatchState;
  productSku: string;
  sort: LegalArchiveSort;
}

export interface LegalArchiveCustomerMatch {
  state: 'matched' | 'unmatched' | 'ambiguous';
  customer?: Customer;
  candidates: Customer[];
  recommendedCustomer?: Customer;
  method: 'manual' | 'vat' | 'vat_name' | 'none';
  explanation?: string;
}

export type LegalOrderLinkMode = 'whole' | 'partial';

export interface LegalOrderLineAllocation {
  orderLineKey: string;
  sku: string;
  variantSuffix?: string | null;
  quantity: number;
}

export interface LegalArchiveSellerMatch {
  state: 'matched' | 'suggested' | 'unmatched' | 'not_applicable';
  seller?: UserProfile;
  candidates: UserProfile[];
  method: 'manual' | 'name' | 'none';
}

export interface LegalArchiveLineMatch {
  line: LegalDocumentLine | ProformaDocumentLine;
  product?: Product;
  masterSku?: string;
  variantSuffix?: string;
  method: 'legal_service' | 'alias' | 'catalog' | 'order' | 'none';
  alias?: LegalExternalItemAlias;
  rawItemCode?: string | null;
  virtualLabel?: string;
}

export interface LegalArchiveDeliveryLink {
  document: LegalDocument;
  lines: LegalDocumentLine[];
  lineMatches: LegalArchiveLineMatch[];
  uniqueItemCount: number;
  totalQuantity: number;
}

export interface LegalArchiveRecord {
  id: string;
  key: string;
  source: LegalArchiveSource;
  document: LegalDocument | ProformaDocument;
  lines: Array<LegalDocumentLine | ProformaDocumentLine>;
  customerMatch: LegalArchiveCustomerMatch;
  sellerMatch: LegalArchiveSellerMatch;
  lineMatches: LegalArchiveLineMatch[];
  matchState: LegalArchiveMatchState;
  linkedOrder?: Order;
  autoOrderCandidate?: Order;
  autoSellerCandidate?: UserProfile;
  linkedDeliveryNote?: LegalArchiveDeliveryLink;
  deliveryNoteCandidate?: LegalArchiveDeliveryLink;
  customerOrders: Order[];
  suggestedOrders: Order[];
  searchText: string;
}

export interface AadeTransmittedCancellation {
  invoiceMark: string;
  cancellationMark?: string;
  cancellationDate?: string;
}

export interface AadeTransmittedDocsParseResult {
  documents: AadeTransmittedDocument[];
  providerDocuments?: Array<{
    issuerVat?: string;
    mark: string;
    uid?: string;
    authenticationCode?: string;
  }>;
  cancellations: AadeTransmittedCancellation[];
  nextPartitionKey?: string;
  nextRowKey?: string;
}

export interface LegalValidationIssue {
  field: string;
  severity: 'error' | 'warning';
  message: string;
}

export interface AadeProxyResult {
  ok: boolean;
  status: number;
  endpoint: string;
  responseText: string;
  parsed?: {
    statusCode?: string;
    invoiceUid?: string;
    invoiceMark?: string;
    classificationMark?: string;
    cancellationMark?: string;
    authenticationCode?: string;
    qrUrl?: string;
    errors?: string[];
  };
}

// --- NEW SUPPLIER ORDER TYPES ---

export type SupplierOrderType = 'Product' | 'Material';

export type SupplierOrderSourceType = 'production_batch' | 'customer_order';

/** Exact demand reserved by a supplier-order line. Stored inside the items JSON payload. */
export interface SupplierOrderSourceAllocation {
  id: string;
  source_type: SupplierOrderSourceType;
  source_id: string;
  order_id?: string;
  line_id?: string | null;
  customer: string;
  quantity: number;
  order_created_at?: string;
  order_note?: string;
  item_note?: string;
  production_note?: string;
}

export interface SupplierOrderItem {
  id: string;
  item_type: SupplierOrderType;
  item_id: string; // SKU for Product, ID for Material
  item_name: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  notes?: string;
  size_info?: string; // New: Store size for ring orders
  /** Explicit identity for new rows; legacy rows derive this from item_name. */
  variant_suffix?: string | null;
  cord_color?: ProductOptionColor | null;
  enamel_color?: ProductOptionColor | null;
  /** Deliberate quantity not backed by a smart-list requirement. */
  manual_quantity?: number;
  /** Source reservations backing the derived/smart quantity. */
  source_allocations?: SupplierOrderSourceAllocation[];
  /** Customer names when the line comes from production/pending needs (order demand). */
  customer_reference?: string;
}

export interface SupplierOrder {
  id: string;
  supplier_id: string;
  supplier_name: string;
  created_at: string;
  status: 'Pending' | 'Received' | 'Cancelled';
  total_amount: number;
  items: SupplierOrderItem[];
  notes?: string;
  received_at?: string;
  /** Warehouse selected for the physical receipt; defaults to Central for legacy orders. */
  receipt_warehouse_id?: string;
}

export interface AuditLog {
  id: string;
  user_name: string;
  action: string;
  details?: any;
  created_at: string;
}
