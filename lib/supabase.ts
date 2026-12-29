import { createSharedReads } from './sharedReads';
import { withSlimOrderItems } from '../features/orders/orderLineProduct';
import type { LegalDocumentLink } from '../features/dashboard/todayTasks';
import { requestAppRestart, protectOperation, withProtectedWrites } from './appUpdates';
import { withCustomerPhones } from '../features/customers/customerPhones';
import { INTERNAL_CUSTOMER_ID, INTERNAL_CUSTOMER_NAME, isReservedCustomerName, isSystemCustomerId, RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME } from '../utils/retailConstants';
import { pricingRulesMatch, validatePricingRules, getWholesaleMethod } from '../utils/pricingRules';

import { createClient } from '@supabase/supabase-js';
import { CalendarDayEvent, GlobalSettings, Material, Product, Mold, ProductVariant, RecipeItem, Gender, PlatingType, Collection, Order, OrderItem, ProductionBatch, OrderStatus, ProductionStage, Customer, Warehouse, Supplier, BatchType, MaterialType, PriceSnapshot, PriceSnapshotItem, ProductionType, Offer, SupplierOrder, AuditLog, VatRegime, OrderDeliveryPlan, OrderDeliveryReminder, OrderShipment, OrderShipmentItem, BatchStageHistoryEntry, SyncOfflineResult, LegalSettings, LegalSystemItem, LegalEnvironment, LegalNumberingSequence, LegalNumberingAlignmentPreview, LegalNumberingAlignmentResult, LegalCarrier, LegalDocument, LegalDocumentLine, LegalTransmission, LegalDeliveryEvent, AadeProxyResult, AadeCredentialStatus, AadeCredentialSavePayload, AadeRegistryCredentialSavePayload, AadeVatRegistryResult, PublicVatLookupResult, LegalRegistryConnectionStatus, ProformaDocument, ProformaDocumentLine, LegalSyncParams, LegalSyncRun, AadeDocumentType, LegalExternalItemAlias, LegalOrderLinkMode, LegalOrderLineAllocation } from '../types';
import { INITIAL_SETTINGS, MOCK_MATERIALS, requiresAssemblyStage, requiresSettingStage } from '../constants';
import { getVariantComponents } from '../utils/pricingEngine';
import { variantStoneNeedsSetting, ZIRCON_CODES } from '../features/products/multicolorStones';
import { CATALOG_IMAGE_PREPARE_HEADER, CatalogPrepareFailedError, compressImage } from '../utils/imageHelpers';
import { offlineDb } from './offlineDb';
import {
    BACKUP_TABLE_REGISTRY,
    BackupEnvelope,
    BackupExportOptions,
    BackupRestoreOptions,
    ProgressCallback,
    RestoreOptions,
    RestoreResult,
    getDefaultExportOptions,
    getDefaultRestoreOptions,
    getRegistryEntry,
    readConfigForExport,
    readLocalExtras,
    writeLocalExtras,
} from './backupConfig';
import {
    exportProductImages,
    patchLocalProductImages,
    prepareExportPlan,
    prepareRestorePlan,
    restoreProductImagesToCloud,
    buildRestoreImpact,
    mergeRowsByConflict,
} from './backupEngine';
import { buildBackupV4, migrateBackupToV4, verifyBackupV4 } from './backupV4';
import { syncPlanStatusWithOrder } from '../utils/deliveryScheduling';
import { getOrthodoxCelebrationsForYear } from '../utils/orthodoxHoliday';
import { buildItemIdentityKey } from '../utils/itemIdentity';
import { formatShipmentIssueLine, hasBlockingShipmentIssues, validateReadyMatchesRemainingForTransfer, validateShipmentRequest } from '../utils/shipmentSafety';
import { isSpecialCreationSku } from '../utils/specialCreationSku';
import { assignMissingOrderLineIds } from '../utils/orderItemMatch';
import { orderNeedsProductionEditDialog } from '../features/production/orderProductionEdit';
import { buildOrderShipmentItemKey, checkStockForOrderItems as checkStockForOrderItemsHelper, getOrderShipmentsSnapshotFromTables } from '../features/orders/supabaseHelpers';
import { planShipmentBatchRestores } from '../features/orders/shipmentRevertHelpers';
import { buildTransferPlan } from '../features/orders/transferHelpers';
import { buildInitialBatchHistoryEntry, canMoveBatchToStage as canMoveBatchToStageHelper } from '../features/production/supabaseHelpers';
import { getProductionSendOrderStatus } from '../features/production/productionSendPlanner';
import {
    bindProductionLineIds,
    bindLegacyBatchLineIds,
    buildNaturalKeyDemandCount,
    buildShippedByDemandKey,
    demandKeyForItem,
    planLineIdIdentityMorphs,
    planNonDuplicateProductionSendItems,
    planSameSkuIdentitySubstitutions,
    supplyKeyForBatch,
    resolveUniqueOrderLineId,
    type ReconcileCatalogItem,
} from '../features/production/orderBatchReconcile';
import { mapCatalogProductsWithRelations, mapProductsWithRelations, resolveProductImageUrl, attachSuppliersToProductRows } from '../features/products/mappers';
import { isVisibleProductCatalogRow } from '../features/products/catalogVisibility';
import { getRegisteredQueryClient } from './queryClientRegistry';
import {
    assertInspectionRpcAllowed,
    assertInspectionMutationAllowed,
    assertInspectionTableAllowed,
    assertInspectionWorkerRouteAllowed,
    isInspectionModeActive,
} from './inspectionMode';
import { addReceivedSizeQuantity, resolveSupplierOrderProductReceiptTarget, supplierOrderInventoryReceiptQuantity } from '../features/suppliers/receiptHelpers';
import { getGreekOperationalErrorMessage } from '../features/inventory/greek';
import { AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES, buildAadeInvoiceXml, buildAadeTransmittedDocsQuery, DEFAULT_LEGAL_SETTINGS, formatGreekRetryDuration, getAadeProxyErrorMessage, getAadeRateLimitRetrySeconds, getHighestAadeMark, groupIncomeClassifications, isEmptyTransmittedDocsResponse, isLegalReservedItemCode, isWholesaleAadeDocumentType, LEGAL_SETTINGS_ID, getDocumentKindFromAadeType, normalizeVatNumber, parseAadeResponseXml, parseTransmittedDocumentsXml, resolveLegalIncomeClassification, resolveWholesaleAadeSyncDocumentTypes, roundMoney, serializeLegalDocumentForDb, serializeLegalDocumentLineForDb, serializeProformaDocumentForDb, validateLegalDocument } from '../utils/legalDocuments';
import { sanitizeLegalSystemItems } from '../utils/legalSystemItems';
import {
    buildArchivedDocumentEnrichment,
    buildLegalCounterpartKnowledge,
    isMeaningfulLegalCounterpartName,
    LEGAL_ARCHIVE_PARSE_VERSION,
    resolveLegalCounterpartIdentity,
} from '../features/legal/archive';

// Use the Cloudflare Worker as the public URL for reliable image serving instead of public r2.dev
export const R2_PUBLIC_URL = 'https://ilios-image-handler.iliosdb.workers.dev';
export const CLOUDFLARE_WORKER_URL = 'https://ilios-image-handler.iliosdb.workers.dev';

const envUrl = (import.meta as any).env?.VITE_SUPABASE_URL;
const envKey = (import.meta as any).env?.VITE_SUPABASE_ANON_KEY;
const envGeminiKey = (import.meta as any).env?.VITE_GEMINI_API_KEY;
const getLocalStorageItem = (key: string): string | null => {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
};

const AADE_RATE_LIMIT_COOLDOWN_PREFIX = 'ILIOS_AADE_RATE_LIMIT_UNTIL_';

const getAadeRateLimitCooldownSeconds = (environment: string): number => {
    const key = `${AADE_RATE_LIMIT_COOLDOWN_PREFIX}${environment === 'prod' ? 'prod' : 'dev'}`;
    const cooldownUntil = Number(getLocalStorageItem(key) || 0);
    if (!Number.isFinite(cooldownUntil) || cooldownUntil <= Date.now()) {
        if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
        return 0;
    }
    return Math.max(1, Math.ceil((cooldownUntil - Date.now()) / 1000));
};

const rememberAadeRateLimitCooldown = (environment: string, retryAfterSeconds: number): void => {
    if (typeof localStorage === 'undefined') return;
    const key = `${AADE_RATE_LIMIT_COOLDOWN_PREFIX}${environment === 'prod' ? 'prod' : 'dev'}`;
    const requestedUntil = Date.now() + Math.max(1, retryAfterSeconds) * 1000;
    const existingUntil = Number(localStorage.getItem(key) || 0);
    localStorage.setItem(key, String(Math.max(requestedUntil, existingUntil)));
};

/** Accepts an address typed without https://. One that still cannot work counts as empty, so the setup screen opens again. */
const normalizeDatabaseUrl = (value: string): string => {
    const typed = value.trim();
    if (!typed) return '';
    const url = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    try { return new URL(url).host ? url : ''; } catch { return ''; }
};

const SUPABASE_URL = normalizeDatabaseUrl(envUrl || getLocalStorageItem('VITE_SUPABASE_URL') || '');
const SUPABASE_KEY = envKey || getLocalStorageItem('VITE_SUPABASE_ANON_KEY') || '';
export const GEMINI_API_KEY = envGeminiKey || getLocalStorageItem('VITE_GEMINI_API_KEY') || '';

export const isLocalMode = getLocalStorageItem('ILIOS_LOCAL_MODE') === 'true';

/** Read-only view of how this device is connected, for the Settings page. */
export const getConnectionSummary = () => {
    let databaseHost = '';
    try { databaseHost = SUPABASE_URL ? new URL(SUPABASE_URL).host : ''; } catch { databaseHost = SUPABASE_URL; }
    return {
        localMode: isLocalMode,
        databaseHost,
        geminiKeyFromEnv: !!envGeminiKey,
    };
};
export const isConfigured = (!!SUPABASE_URL && !!SUPABASE_KEY) || isLocalMode;

const rawSupabase = createClient(
    SUPABASE_URL || 'https://placeholder.supabase.co',
    SUPABASE_KEY || 'placeholder'
);

export const supabase = new Proxy(rawSupabase, {
    get(target, prop, receiver) {
        if (prop === 'from') {
            return (tableName: string) => {
                assertInspectionTableAllowed(tableName);
                const builder = target.from(tableName);
                return new Proxy(builder, {
                    get(source, method) {
                        const value = Reflect.get(source, method);
                        if (typeof value !== 'function') return value;
                        return (...args: unknown[]) => {
                            if (['insert', 'update', 'upsert', 'delete'].includes(String(method))) {
                                assertInspectionMutationAllowed(tableName, String(method).toUpperCase());
                            }
                            return value.apply(source, args);
                        };
                    },
                });
            };
        }
        if (prop === 'rpc') {
            return (fn: string, args?: Record<string, unknown>, options?: Record<string, unknown>) => {
                assertInspectionRpcAllowed(fn);
                return target.rpc(fn, args, options);
            };
        }
        return Reflect.get(target, prop, receiver);
    },
});

/** The signed-in session authorises worker calls; no shared secret ships in the browser. */
export async function workerAuthHeaders(): Promise<Record<string, string>> {
    const { data, error } = await rawSupabase.auth.getSession();
    if (error || !data.session?.access_token) {
        throw new Error('Απαιτείται ενεργή σύνδεση χρήστη.');
    }
    return { 'Authorization': `Bearer ${data.session.access_token}` };
}

async function getWorkerAdminHeaders(): Promise<Record<string, string>> {
    const { data, error } = await rawSupabase.auth.getSession();
    if (error || !data.session?.access_token) {
        throw new Error('Απαιτείται ενεργή συνεδρία διαχειριστή.');
    }
    return {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${data.session.access_token}`,
    };
}

/**
 * SMART URL RESOLVER
 */
export const resolveImageUrl = (url: string | null | undefined): string | null =>
    resolveProductImageUrl(url, R2_PUBLIC_URL);

/**
 * STRIPPER
 */
const sanitizeProductData = (data: any) => {
    const validColumns = [
        'sku', 'prefix', 'category', 'description', 'gender', 'image_url',
        'weight_g', 'secondary_weight_g', 'invoice_total_weight_g', 'plating_type', 'production_type',
        'active_price', 'draft_price', 'selling_price', 'stock_qty', 'sample_qty',
        'is_component', 'skip_casting', 'supplier_id', 'supplier_sku', 'supplier_cost',
        'labor_casting', 'labor_setter', 'labor_technician', 'labor_plating_x',
        'labor_plating_d', 'labor_subcontract', 'labor_stone_setting',
        'labor_casting_manual_override', 'labor_technician_manual_override',
        'labor_plating_x_manual_override', 'labor_plating_d_manual_override',
        'selling_price_manual_override'
    ];

    const sanitized: any = {};
    validColumns.forEach(col => {
        if (data[col] !== undefined) sanitized[col] = data[col];
    });

    if (data.labor) {
        if (data.labor.casting_cost !== undefined) sanitized.labor_casting = data.labor.casting_cost;
        if (data.labor.setter_cost !== undefined) sanitized.labor_setter = data.labor.setter_cost;
        if (data.labor.technician_cost !== undefined) sanitized.labor_technician = data.labor.technician_cost;
        if (data.labor.plating_cost_x !== undefined) sanitized.labor_plating_x = data.labor.plating_cost_x;
        if (data.labor.with_gold_plating !== undefined) sanitized.labor_plating_x = data.labor.with_gold_plating;
        if (data.labor.plating_cost_d !== undefined) sanitized.labor_plating_d = data.labor.plating_cost_d;
        if (data.labor.subcontract_cost !== undefined) sanitized.labor_subcontract = data.labor.subcontract_cost;
        if (data.labor.stone_setting_cost !== undefined) sanitized.labor_stone_setting = data.labor.stone_setting_cost;
    }

    return sanitized;
};

const sanitizeMaterialData = (data: any) => {
    const validColumns = [
        'id', 'name', 'description', 'type', 'cost_per_unit', 'unit',
        'variant_prices', 'supplier_id', 'stock_qty', 'stones_per_strand', 'unit_weight_g'
    ];
    const sanitized: any = {};
    validColumns.forEach(col => {
        if (data?.[col] !== undefined) sanitized[col] = data[col];
    });
    return sanitized;
};

// Batch Sanitizer for Production
const sanitizeBatchData = (data: any) => {
    const validColumns = [
        'id', 'order_id', 'sku', 'variant_suffix', 'quantity', 'current_stage',
        'created_at', 'updated_at', 'priority', 'type', 'notes', 'requires_setting', 'requires_assembly',
        'size_info', 'cord_color', 'enamel_color', 'line_id', 'on_hold', 'on_hold_reason', 'pending_dispatch',
        'fulfillment_source', 'legacy_inventory_issued', 'workflow_kind', 'consignment_line_id',
        'repair_item_id', 'repair_cycle_id'
    ];
    const sanitized: any = {};
    validColumns.forEach(col => {
        if (data[col] !== undefined) sanitized[col] = data[col];
    });
    return sanitized;
};

const sanitizeDeliveryPlanData = (data: any) => {
    const validColumns = [
        'id', 'order_id', 'plan_status', 'planning_mode', 'target_at', 'window_start', 'window_end',
        'holiday_anchor', 'holiday_year', 'holiday_offset_days', 'contact_phone_override',
        'internal_notes', 'snoozed_until', 'completed_at', 'cancelled_at', 'created_by',
        'updated_by', 'created_at', 'updated_at'
    ];
    const sanitized: any = {};
    validColumns.forEach(col => {
        if (data?.[col] !== undefined) sanitized[col] = data[col];
    });
    return sanitized;
};

const sanitizeDeliveryReminderData = (data: any) => {
    const validColumns = [
        'id', 'plan_id', 'trigger_at', 'action_type', 'reason', 'sort_order', 'source',
        'acknowledged_at', 'completed_at', 'completion_note', 'completed_by',
        'snoozed_until', 'created_at', 'updated_at'
    ];
    const sanitized: any = {};
    validColumns.forEach(col => {
        if (data?.[col] !== undefined) sanitized[col] = data[col];
    });
    return sanitized;
};

const sanitizeOrderItemData = (item: any): OrderItem => {
    const validColumns = [
        'sku', 'variant_suffix', 'quantity', 'price_at_order', 'price_override', 'price_mode',
        'size_info', 'cord_color', 'enamel_color', 'notes', 'line_id', 'warehouse_id',
        'fulfillment_mode'
    ];
    const sanitized: any = {};
    validColumns.forEach(col => {
        if (item?.[col] !== undefined) sanitized[col] = item[col];
    });
    return sanitized;
};

const sanitizeOrderData = (data: any, options?: { preserveLightweightItems?: boolean }) => {
    const validColumns = [
        'id', 'customer_name', 'customer_phone', 'status', 'total_price', 'items',
        'notes', 'created_at', 'customer_id', 'seller_id', 'custom_silver_rate',
        'vat_rate', 'discount_percent', 'tags', 'is_archived', 'seller_name',
        'price_change_log', 'seller_commission_percent'
    ];
    const sanitized: any = {};
    validColumns.forEach(col => {
        if (data?.[col] !== undefined) sanitized[col] = data[col];
    });

    if (Array.isArray(data?.items)) {
        const isLightweightListRow =
            options?.preserveLightweightItems &&
            data.items.length === 0 &&
            Number(data.item_count ?? 0) > 0;
        if (isLightweightListRow) delete sanitized.items;
        else sanitized.items = data.items.map(sanitizeOrderItemData);
    }

    return sanitized;
};

/**
 * Production activation (sbz_*) is set only by the worker after the provider checks, and the PIN
 * hash only by its RPC; DB triggers reject any client write of them (an upsert fires the INSERT
 * guard even when the row exists). Strip them from every settings write — including queued ones,
 * which are re-sanitized on replay — so saving issuer details never gets stuck in the sync queue.
 */
export function stripServerManagedLegalSettings(row: any) {
    if (!row || typeof row !== 'object') return row;
    const { sbz_production_enabled: _enabled, sbz_activation_checks: _checks, inspection_exit_pin_hash: _pin, ...rest } = row;
    return rest;
}

const sanitizeMutationData = (tableName: string, rawData: any, options?: { preserveLightweightItems?: boolean }) => {
    if (!rawData) return rawData;
    const sanitizeOne = (row: any) => {
        if (tableName === 'products') return sanitizeProductData(row);
        if (tableName === 'materials') return sanitizeMaterialData(row);
        if (tableName === 'orders') return sanitizeOrderData(row, options);
        if (tableName === 'production_batches') return sanitizeBatchData(row);
        if (tableName === 'order_delivery_plans') return sanitizeDeliveryPlanData(row);
        if (tableName === 'order_delivery_reminders') return sanitizeDeliveryReminderData(row);
        if (tableName === 'legal_documents') return serializeLegalDocumentForDb(row as LegalDocument);
        if (tableName === 'legal_settings') return stripServerManagedLegalSettings(row);
        if (tableName === 'legal_document_lines') {
            const documentId = row?.document_id;
            if (!documentId) return row;
            return serializeLegalDocumentLineForDb(row, documentId);
        }
        return row;
    };
    return Array.isArray(rawData) ? rawData.map(sanitizeOne) : sanitizeOne(rawData);
};

function buildPartialShipmentRpcItems(
    items: Array<{
        sku: string;
        variant_suffix?: string | null;
        size_info?: string | null;
        cord_color?: string | null;
        enamel_color?: string | null;
        quantity: number;
        price_at_order: number;
        line_id?: string | null;
    }>
) {
    return items.map((item) => ({
        sku: item.sku,
        variant_suffix: item.variant_suffix ?? '',
        size_info: item.size_info ?? '',
        cord_color: item.cord_color ?? '',
        enamel_color: item.enamel_color ?? '',
        line_id: item.line_id ?? '',
        quantity: item.quantity,
        price_at_order: item.price_at_order,
    }));
}

function mapRpcPartialShipmentResult(data: Record<string, unknown>): OrderShipment {
    return {
        id: String(data.id),
        order_id: String(data.order_id),
        shipment_number: Number(data.shipment_number),
        shipped_at: String(data.shipped_at),
        shipped_by: String(data.shipped_by),
        delivery_plan_id: (data.delivery_plan_id as string | null) ?? null,
        notes: (data.notes as string | null) ?? null,
        created_at: String(data.created_at),
    };
}

async function fetchWithTimeout(query: any, timeoutMs: number = 3000, signal?: AbortSignal): Promise<any> {
    if (signal?.aborted) {
        throw new Error('TIMEOUT');
    }
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeoutPromise = new Promise((_, reject) => {
        timer = setTimeout(() => {
            timedOut = true;
            reject(new Error('TIMEOUT'));
        }, timeoutMs);
    });
    try {
        const builder = signal && typeof query?.abortSignal === 'function'
            ? query.abortSignal(signal)
            : query;
        return await Promise.race([builder, timeoutPromise]);
    } catch (err) {
        if (timedOut || (err instanceof Error && err.message === 'TIMEOUT')) {
            throw new Error('TIMEOUT');
        }
        if (signal?.aborted) {
            throw new Error('TIMEOUT');
        }
        throw err;
    } finally {
        if (timer) clearTimeout(timer);
    }
}

/** Exported for unit tests — races a thenable against a timeout and aborts via AbortController. */
export async function fetchWithTimeoutAndAbort(
    start: (signal: AbortSignal) => Promise<any>,
    timeoutMs: number,
): Promise<any> {
    const controller = new AbortController();
    try {
        return await fetchWithTimeout(start(controller.signal), timeoutMs, controller.signal);
    } catch (err) {
        if (!controller.signal.aborted) {
            controller.abort();
        }
        throw err;
    }
}

function readSettingsNumber(
    value: unknown,
    localValue: number | undefined,
    fallback: number,
): number {
    if (value !== null && value !== undefined && value !== '') {
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    if (localValue !== null && localValue !== undefined) {
        const parsed = Number(localValue);
        if (Number.isFinite(parsed)) return parsed;
    }
    return fallback;
}

function mergeGlobalSettingsFromDb(
    data: Record<string, unknown>,
    local: GlobalSettings | null,
): GlobalSettings {
    return {
        ...((data.pricing_rules ?? local?.pricing_rules) && !validatePricingRules((data.pricing_rules ?? local?.pricing_rules) as GlobalSettings['pricing_rules']) ? { pricing_rules: (data.pricing_rules ?? local?.pricing_rules) as GlobalSettings['pricing_rules'] } : {}),
        wholesale_pricing_method: getWholesaleMethod({ wholesale_pricing_method: data.wholesale_pricing_method ?? local?.wholesale_pricing_method }),
        silver_price_gram: Number(data.silver_price_gram),
        loss_percentage: Number(data.loss_percentage),
        barcode_width_mm: readSettingsNumber(data.barcode_width_mm, local?.barcode_width_mm, INITIAL_SETTINGS.barcode_width_mm),
        barcode_height_mm: readSettingsNumber(data.barcode_height_mm, local?.barcode_height_mm, INITIAL_SETTINGS.barcode_height_mm),
        retail_barcode_width_mm: readSettingsNumber(data.retail_barcode_width_mm, local?.retail_barcode_width_mm, INITIAL_SETTINGS.retail_barcode_width_mm),
        retail_barcode_height_mm: readSettingsNumber(data.retail_barcode_height_mm, local?.retail_barcode_height_mm, INITIAL_SETTINGS.retail_barcode_height_mm),
        last_calc_silver_price: Number(data.last_calc_silver_price ?? local?.last_calc_silver_price ?? 1.00),
    };
}

async function parseWorkerJsonResponse(response: Response): Promise<any> {
    const text = await response.text().catch(() => '');
    if (!text) return {};
    try {
        return JSON.parse(text);
    } catch {
        return { error: text };
    }
}

/** Stable pagination order — without this, newly inserted rows land on later pages and vanish when a page times out. */
const TABLE_DEFAULT_ORDER: Record<string, (query: any) => any> = {
    products: (q) => q.order('sku'),
    product_variants: (q) => q.order('product_sku').order('suffix'),
    recipes: (q) => q.order('parent_sku'),
    product_molds: (q) => q.order('product_sku').order('mold_code'),
    product_collections: (q) => q.order('product_sku').order('collection_id'),
    product_link_members: (q) => q.order('group_id').order('product_sku'),
    product_stock: (q) => q.order('product_sku').order('variant_suffix', { nullsFirst: true }),
    legal_documents: (q) => q.order('created_at', { ascending: false }),
    legal_document_lines: (q) => q.order('line_number'),
    legal_external_item_aliases: (q) => q.order('normalized_item_code'),
    legal_transmissions: (q) => q.order('created_at', { ascending: false }),
    legal_delivery_events: (q) => q.order('created_at', { ascending: false }),
    legal_sync_runs: (q) => q.order('started_at', { ascending: false }),
    proforma_documents: (q) => q.order('created_at', { ascending: false }),
    proforma_document_lines: (q) => q.order('line_number'),
};

const TABLE_PAGE_TIMEOUT_MS: Record<string, number> = {
    orders: 12000,
    products: 12000,
    product_variants: 12000,
    recipes: 10000,
    product_stock: 10000,
    // Every document carries its XML.
    legal_documents: 12000,
};

export function getTablePageTimeoutMs(tableName: string): number {
    return TABLE_PAGE_TIMEOUT_MS[tableName] ?? 4000;
}

const FETCH_PAGE_RETRIES = 3;

/** A read that timed out gets longer the next time: asking again at once with the same limit only adds load. */
export function getPageAttemptTimeoutMs(tableName: string, attempt: number): number {
    return getTablePageTimeoutMs(tableName) * Math.min(attempt + 1, 2);
}

const shareRead = createSharedReads();

function blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onloadend = () => {
            if (typeof reader.result === 'string') resolve(reader.result);
            else reject(new Error('Failed to convert blob'));
        };
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

function getConflictKeys(onConflict?: string): string[] {
    return (onConflict || '').split(',').map((key) => key.trim()).filter(Boolean);
}

function findMatchingRowIndex(rows: any[], item: any, onConflict?: string): number {
    const conflictKeys = getConflictKeys(onConflict);
    if (conflictKeys.length > 0) {
        return rows.findIndex((row) => conflictKeys.every((key) => row[key] === item[key]));
    }
    return rows.findIndex((row) => {
        if (row.id && item.id) return row.id === item.id;
        if (row.sku && item.sku) return row.sku === item.sku;
        return false;
    });
}

async function safeMutate(
    tableName: string,
    method: 'INSERT' | 'UPDATE' | 'DELETE' | 'UPSERT',
    data: any,
    options?: { match?: Record<string, any>, onConflict?: string, ignoreDuplicates?: boolean, noSelect?: boolean }
): Promise<{ data: any, error: any, queued: boolean, queueId?: number }> {
    assertInspectionTableAllowed(tableName);
    assertInspectionMutationAllowed(tableName, method);
    const mutationData = method === 'DELETE'
        ? data
        : sanitizeMutationData(tableName, data, { preserveLightweightItems: method === 'UPDATE' });

    if (isLocalMode) {
        const table = await offlineDb.getTable(tableName) || [];
        let newTable = [...table];
        const payload = Array.isArray(mutationData) ? mutationData : (mutationData ? [mutationData] : []);

        if (method === 'INSERT') {
            newTable = [...newTable, ...payload];
        }
        else if (method === 'UPDATE' || method === 'UPSERT') {
            if (options?.match) {
                const matchEntries = Object.entries(options.match);
                newTable = newTable.map(row => {
                    const isMatch = matchEntries.every(([k, v]) => row[k] === v);
                    return isMatch ? { ...row, ...payload[0] } : row;
                });
            } else {
                payload.forEach(item => {
                    const idx = findMatchingRowIndex(newTable, item, options?.onConflict);
                    if (idx >= 0) {
                        if (method === 'UPSERT' && options?.ignoreDuplicates) return;
                        newTable[idx] = { ...newTable[idx], ...item };
                    }
                    else if (method === 'UPSERT') newTable.push(item);
                });
            }
        }
        else if (method === 'DELETE') {
            if (options?.match) newTable = newTable.filter(row => !Object.entries(options.match!).every(([k, v]) => row[k] === v));
            else if (mutationData) {
                const targets = Array.isArray(mutationData) ? mutationData : [mutationData];
                newTable = newTable.filter(row => !targets.some(t => (t.id && row.id === t.id) || (t.sku && row.sku === t.sku)));
            }
        }

        await offlineDb.saveTable(tableName, newTable);
        return { data: mutationData, error: null, queued: false, queueId: undefined };
    }

    const queueId = await offlineDb.enqueue({
        type: 'MUTATION',
        table: tableName,
        method,
        data: mutationData,
        match: options?.match,
        onConflict: options?.onConflict,
        ignoreDuplicates: options?.ignoreDuplicates,
        noSelect: options?.noSelect
    });

    if (!navigator.onLine) {
        return { data: null, error: null, queued: true, queueId };
    }

    inFlightQueueIds.add(queueId);
    try {
        let query;
        if (method === 'INSERT') {
            query = options?.noSelect
                ? supabase.from(tableName).insert(mutationData)
                : supabase.from(tableName).insert(mutationData).select();
        } else if (method === 'UPDATE') {
            query = options?.noSelect
                ? supabase.from(tableName).update(mutationData).match(options?.match || { id: mutationData.id || mutationData.sku })
                : supabase.from(tableName).update(mutationData).match(options?.match || { id: mutationData.id || mutationData.sku }).select();
        } else if (method === 'DELETE') {
            query = supabase.from(tableName).delete().match(options?.match || { id: mutationData.id || mutationData.sku });
        } else if (method === 'UPSERT') {
            query = options?.noSelect
                ? supabase.from(tableName).upsert(mutationData, {
                    onConflict: options?.onConflict,
                    ignoreDuplicates: options?.ignoreDuplicates
                })
                : supabase.from(tableName).upsert(mutationData, {
                    onConflict: options?.onConflict,
                    ignoreDuplicates: options?.ignoreDuplicates
                }).select();
        }

        const { data: resData, error } = await query!;
        if (error) throw error;
        await offlineDb.dequeue(queueId);
        return { data: Array.isArray(resData) ? resData[0] : resData, error: null, queued: false, queueId };
    } catch (err) {
        const errCode = (err as { code?: string })?.code || '';
        const isPermanentFailure = isPermanentMutationError(err, method);
        if (isPermanentFailure) {
            await offlineDb.dequeue(queueId);
            console.warn(`Cloud mutation rejected permanently for ${tableName} (${errCode}). Removed from sync queue.`, err);
        } else {
            console.warn(`Cloud mutation failed. Keeping in queue for retry:`, err);
        }
        return { data: null, error: err, queued: !isPermanentFailure, queueId };
    } finally {
        inFlightQueueIds.delete(queueId);
    }
}

/**
 * True when the database definitively rejected a write, so retrying can never succeed.
 * PGRST0xx (database unreachable) and PGRST3xx (expired session token) are recoverable:
 * dropping those would silently discard a valid edit, e.g. after a laptop wakes from sleep.
 */
export function isPermanentMutationError(error: unknown, method?: string): boolean {
    const errCode = (error as { code?: string })?.code || '';
    if (errCode.startsWith('PGRST')) return !/^PGRST[03]/.test(errCode);
    // A missing parent may still be waiting in the queue, but a row that others reference
    // will not become deletable by itself.
    if (errCode === '23503') return method === 'DELETE';
    return errCode.startsWith('42')
        || errCode.startsWith('22')
        || errCode === 'P0001'
        || errCode === '23505'
        || errCode === '23502'
        || errCode === '23514';
}

/** Queue rows whose first network attempt is still running; the background sync must not send them again. */
const inFlightQueueIds = new Set<number>();

function toMutationError(error: any, tableName: string): Error {
    const code = String(error?.code || '');
    const fallback = code === '23503'
        ? 'Η εγγραφή χρησιμοποιείται από άλλα στοιχεία και δεν μπορεί να διαγραφεί.'
        : code === '23505'
            ? 'Υπάρχει ήδη εγγραφή με τα ίδια στοιχεία.'
            : code === '42501'
                ? 'Δεν έχετε δικαίωμα για αυτή την ενέργεια.'
                : `Η αλλαγή δεν αποθηκεύτηκε (${tableName}${code ? `, ${code}` : ''}).`;
    return Object.assign(new Error(getGreekOperationalErrorMessage(error, fallback)), { code, cause: error });
}

/**
 * The default way to write from the API: a change the database rejected is thrown, so screens
 * never report success for something that was not saved. Changes queued for a retry still resolve.
 */
async function commitMutation(...args: Parameters<typeof safeMutate>): ReturnType<typeof safeMutate> {
    const result = await safeMutate(...args);
    if (result.error && !result.queued) throw toMutationError(result.error, args[0]);
    return result;
}

async function requireCloudMutation(
    tableName: string,
    method: 'INSERT' | 'UPDATE' | 'DELETE' | 'UPSERT',
    data: any,
    options?: { match?: Record<string, any>, onConflict?: string, ignoreDuplicates?: boolean, noSelect?: boolean }
): Promise<void> {
    const result = await safeMutate(tableName, method, data, options);
    if (!result.error && !result.queued) return;
    // The caller is told this failed (and may roll back), so it must not be applied later by the sync queue.
    if (result.queued && result.queueId !== undefined) await offlineDb.dequeue(result.queueId);
    if (!result.error) throw new Error('Η ενέργεια απαιτεί ενεργή σύνδεση. Δεν πραγματοποιήθηκε καμία μεταβολή.');
    throw toMutationError(result.error, tableName);
}

async function fetchFullTable(
    tableName: string,
    select: string = '*',
    filter?: (query: any) => any,
    options?: {
        bypassInspectionCheck?: boolean;
        /** Same condition as `filter`, for cached rows. Such a partial read never replaces the full offline copy. */
        rowFilter?: (row: any) => boolean;
        /** Throw instead of falling back to the offline copy (backups must not contain stale rows). */
        strict?: boolean;
    },
): Promise<any[]> {
    const rowFilter = options?.rowFilter;
    const matching = (rows: any[]) => (rowFilter ? rows.filter(rowFilter) : rows);
    if (isInspectionModeActive() && ['orders','customers','order_shipments','order_shipment_items'].includes(tableName)) {
        const { loadInspectionSupport } = await import('../features/inspection/repository');
        return (await loadInspectionSupport())[tableName];
    }
    if (!options?.bypassInspectionCheck) {
        assertInspectionTableAllowed(tableName);
    }
    const isFullRowSelect = select.trim() === '*';
    if (isLocalMode) {
        const localData = await offlineDb.getTable(tableName);
        return matching(localData || []);
    }

    let baseData: any[] = [];
    if (!navigator.onLine) {
        if (options?.strict) throw new Error('Δεν υπάρχει σύνδεση στο διαδίκτυο.');
        baseData = matching(await offlineDb.getTable(tableName) || []);
    } else {
        const applyOrder = filter ?? TABLE_DEFAULT_ORDER[tableName];
        const readAllPages = async (): Promise<any[]> => {
            let allData: any[] = [];
            let from = 0;
            let to = 999;
            let hasMore = true;

            while (hasMore) {
                let lastErr: unknown = null;
                let pageData: any[] | null = null;
                for (let attempt = 0; attempt < FETCH_PAGE_RETRIES; attempt++) {
                    const controller = new AbortController();
                    try {
                        let query = supabase.from(tableName).select(select).range(from, to);
                        if (applyOrder) query = applyOrder(query);
                        const { data, error } = await fetchWithTimeout(query, getPageAttemptTimeoutMs(tableName, attempt), controller.signal);
                        if (error) throw error;
                        pageData = data;
                        lastErr = null;
                        break;
                    } catch (err) {
                        if (!controller.signal.aborted) {
                            controller.abort();
                        }
                        lastErr = err;
                    }
                }
                if (lastErr) throw lastErr;

                if (pageData && pageData.length > 0) {
                    allData = [...allData, ...pageData];
                    if (pageData.length < 1000) hasMore = false;
                    else { from += 1000; to += 1000; }
                } else hasMore = false;
            }
            if (isFullRowSelect && !rowFilter && !isInspectionModeActive()) {
                void offlineDb.saveTable(tableName, allData)
                    .catch((error) => console.warn(`Offline copy not saved [${tableName}]:`, error));
            }
            return allData;
        };
        try {
            // The address of the request says everything about it: table, columns, filters and order.
            const firstPage: any = supabase.from(tableName).select(select).range(0, 999);
            const address = (applyOrder ? applyOrder(firstPage) : firstPage)?.url?.href as string | undefined;
            baseData = address && !options?.strict
                ? [...await shareRead(`${isInspectionModeActive()}|${Boolean(rowFilter)}|${address}`, readAllPages)]
                : await readAllPages();
        } catch (err) {
            if (isInspectionModeActive() || options?.strict) throw err;
            console.warn(`fetchFullTable fallback to offline cache [${tableName}]:`, err);
            baseData = matching(await offlineDb.getTable(tableName) || []);
        }
    }

    if (isInspectionModeActive()) return baseData;
    const queue = await offlineDb.getQueue();
    const pendingOps = queue.filter(op => op.table === tableName);
    if (pendingOps.length === 0) return baseData;

    let mergedData = [...baseData];
    pendingOps.forEach(op => {
        const payload = Array.isArray(op.data) ? op.data : (op.data ? [op.data] : []);
        if (op.method === 'INSERT') {
            // Skip items already present in the live server data (by id) to avoid phantom
            // duplicates when an INSERT succeeded in Supabase but failed to dequeue locally.
            const existingIds = new Set(mergedData.map((row: any) => row.id).filter(Boolean));
            const newItems = payload.filter((item: any) => !item.id || !existingIds.has(item.id));
            mergedData = [...mergedData, ...newItems];
        }
        else if (op.method === 'UPDATE' || op.method === 'UPSERT') {
            if (op.match) {
                const matchEntries = Object.entries(op.match);
                mergedData = mergedData.map(row => {
                    const isMatch = matchEntries.every(([k, v]) => row[k] === v);
                    return isMatch ? { ...row, ...payload[0] } : row;
                });
            } else {
                payload.forEach((item: any) => {
                    const idx = findMatchingRowIndex(mergedData, item, op.onConflict);
                    if (idx >= 0) {
                        if (op.method === 'UPSERT' && op.ignoreDuplicates) return;
                        mergedData[idx] = { ...mergedData[idx], ...item };
                    }
                    else if (op.method === 'UPSERT') mergedData.push(item);
                });
            }
        }
        else if (op.method === 'DELETE') {
            if (op.match) {
                mergedData = mergedData.filter((row: any) => !Object.entries(op.match).every(([k, v]) => row[k] === v));
            } else if (op.data) {
                const targets = payload;
                mergedData = mergedData.filter((row: any) => !targets.some((t: any) => (t.id && row.id === t.id) || (t.sku && row.sku === t.sku)));
            }
        }
    });

    return matching(mergedData);
}

const ORDER_LIST_SELECT = [
    'id', 'customer_id', 'customer_name', 'customer_phone', 'seller_id', 'seller_name',
    'status', 'total_price', 'notes', 'created_at', 'vat_rate', 'discount_percent',
    'tags', 'is_archived', 'custom_silver_rate', 'seller_commission_percent',
    'item_count', 'item_total_qty',
].join(',');

async function fetchRowsByFilter(
    tableName: string,
    select: string,
    applyFilter: (query: any) => any,
    options?: {
        single?: boolean;
        order?: (query: any) => any;
        localFilter?: (row: any) => boolean;
    },
): Promise<any> {
    assertInspectionTableAllowed(tableName);
    if (isInspectionModeActive() && ['orders','customers','order_shipments','order_shipment_items'].includes(tableName)) {
        const { loadInspectionSupport } = await import('../features/inspection/repository');
        let rows = (await loadInspectionSupport())[tableName];
        if (options?.localFilter) rows = rows.filter(options.localFilter);
        return options?.single ? rows[0] ?? null : rows;
    }
    if (isLocalMode || !navigator.onLine) {
        let rows = (await offlineDb.getTable(tableName)) || [];
        if (options?.localFilter) rows = rows.filter(options.localFilter);
        if (options?.single) return rows[0] ?? null;
        return rows;
    }

    try {
        let query = supabase.from(tableName).select(select);
        query = applyFilter(query);
        if (options?.order) query = options.order(query);
        const timeoutMs = getTablePageTimeoutMs(tableName);
        const { data, error } = await fetchWithTimeout(
            options?.single ? query.maybeSingle() : query,
            timeoutMs,
        );
        if (error) throw error;
        return data ?? (options?.single ? null : []);
    } catch (err) {
        if (isInspectionModeActive()) throw err;
        console.warn(`fetchRowsByFilter fallback [${tableName}]:`, err);
        let rows = (await offlineDb.getTable(tableName)) || [];
        if (options?.localFilter) rows = rows.filter(options.localFilter);
        if (options?.single) return rows[0] ?? null;
        return rows;
    }
}

async function fetchBatchesByIds(batchIds: string[]): Promise<ProductionBatch[]> {
    if (batchIds.length === 0) return [];
    if (isLocalMode || !navigator.onLine) {
        const all = (await offlineDb.getTable('production_batches')) || [];
        const idSet = new Set(batchIds);
        return all.filter((batch: ProductionBatch) => idSet.has(batch.id));
    }
    const { data, error } = await supabase.from('production_batches').select('*').in('id', batchIds);
    if (error) throw error;
    return (data || []) as ProductionBatch[];
}

async function fetchBatchesByOrderId(orderId: string): Promise<ProductionBatch[]> {
    return fetchRowsByFilter(
        'production_batches',
        '*',
        (query) => query.eq('order_id', orderId),
        { localFilter: (row) => row.order_id === orderId },
    ) as Promise<ProductionBatch[]>;
}

async function fetchBatchesByOrderIds(orderIds: string[]): Promise<ProductionBatch[]> {
    if (orderIds.length === 0) return [];
    const unique = Array.from(new Set(orderIds));
    if (isLocalMode || !navigator.onLine) {
        const idSet = new Set(unique);
        const all = (await offlineDb.getTable('production_batches')) || [];
        return all.filter((batch: ProductionBatch) => idSet.has(batch.order_id));
    }
    const { data, error } = await supabase.from('production_batches').select('*').in('order_id', unique);
    if (error) throw error;
    return (data || []) as ProductionBatch[];
}

function mapOrderListRow(row: Record<string, unknown>): Order {
    return {
        ...(row as unknown as Order),
        items: [],
        item_count: Number(row.item_count ?? 0),
        item_total_qty: Number(row.item_total_qty ?? 0),
    };
}

async function getCachedProducts(): Promise<Product[] | null> {
    return getRegisteredQueryClient()?.getQueryData<Product[]>(['products']) ?? null;
}

async function getCachedMaterials(): Promise<Material[] | null> {
    return getRegisteredQueryClient()?.getQueryData<Material[]>(['materials']) ?? null;
}

async function getOrderShipmentsSnapshot(orderId: string): Promise<{ shipments: OrderShipment[]; items: OrderShipmentItem[] }> {
    const shipments = await fetchRowsByFilter(
        'order_shipments',
        '*',
        (query) => query.eq('order_id', orderId),
        {
            order: (query) => query.order('created_at', { ascending: true }),
            localFilter: (row) => row.order_id === orderId,
        },
    ) as OrderShipment[];

    const shipmentIds = shipments.map((shipment) => shipment.id);
    if (shipmentIds.length === 0) {
        return { shipments, items: [] };
    }

    let items: OrderShipmentItem[] = [];
    if (isLocalMode || !navigator.onLine) {
        const allItems = (await offlineDb.getTable('order_shipment_items')) || [];
        const idSet = new Set(shipmentIds);
        items = allItems.filter((item: OrderShipmentItem) => idSet.has(item.shipment_id));
    } else {
        const { data, error } = await supabase.from('order_shipment_items').select('*').in('shipment_id', shipmentIds);
        if (error) throw error;
        items = (data || []) as OrderShipmentItem[];
    }

    return getOrderShipmentsSnapshotFromTables(shipments, items, orderId);
}

async function getBatchSnapshot(batchId: string): Promise<ProductionBatch | null> {
    return fetchRowsByFilter(
        'production_batches',
        '*',
        (query) => query.eq('id', batchId),
        { single: true, localFilter: (row) => row.id === batchId },
    ) as Promise<ProductionBatch | null>;
}

async function getOrderSnapshot(orderId: string): Promise<Order | null> {
    return fetchRowsByFilter(
        'orders',
        '*',
        (query) => query.eq('id', orderId),
        { single: true, localFilter: (row) => row.id === orderId },
    ) as Promise<Order | null>;
}

function buildBatchInsertFromOrderItem(
    orderId: string,
    item: ReconcileCatalogItem,
    quantity: number,
    product: Product | undefined,
    allMaterials: Material[],
    createdAt: string,
): Record<string, unknown> | null {
    const nowUpdated = new Date().toISOString();

    if (isSpecialCreationSku(item.sku)) {
        return {
            id: crypto.randomUUID(),
            order_id: orderId,
            sku: item.sku,
            variant_suffix: item.variant_suffix || null,
            quantity,
            current_stage: ProductionStage.Waxing,
            size_info: item.size_info || null,
            cord_color: item.cord_color || null,
            enamel_color: item.enamel_color || null,
            notes: item.notes || null,
            line_id: item.line_id ?? null,
            workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
            priority: 'Normal',
            type: 'Νέα',
            requires_setting: false,
            requires_assembly: false,
            created_at: createdAt,
            updated_at: nowUpdated,
        };
    }

    if (!product) return null;

    const suffix = item.variant_suffix || '';
    const stone = getVariantComponents(suffix, product.gender).stone;
    const hasZirconsFromSuffix = variantStoneNeedsSetting(stone?.code, suffix, product, (id) => allMaterials.find((m) => m.id === id));
    const hasZirconsFromRecipe = product.recipe.some((r: RecipeItem) => {
        if (r.type !== 'raw') return false;
        const material = allMaterials.find((m) => m.id === r.id);
        return material?.type === MaterialType.Stone && ZIRCON_CODES.some((code) => material.name.includes(code));
    });
    const hasZircons = hasZirconsFromSuffix || hasZirconsFromRecipe || requiresSettingStage(item.sku);
    const stage = product.production_type === ProductionType.Imported ? ProductionStage.AwaitingDelivery : ProductionStage.Waxing;

    return {
        id: crypto.randomUUID(),
        order_id: orderId,
        sku: item.sku,
        variant_suffix: item.variant_suffix || null,
        quantity,
        current_stage: stage,
        size_info: item.size_info || null,
        cord_color: item.cord_color || null,
        enamel_color: item.enamel_color || null,
        notes: item.notes || null,
        line_id: item.line_id ?? null,
        workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
        priority: 'Normal',
        type: 'Νέα',
        requires_setting: hasZircons,
        requires_assembly: requiresAssemblyStage(item.sku),
        created_at: createdAt,
        updated_at: nowUpdated,
    };
}

function buildBatchIdentityPayloadFromOrderItem(
    item: ReconcileCatalogItem,
    product: Product | undefined,
    allMaterials: Material[],
): Record<string, unknown> {
    const payload: Record<string, unknown> = {
        sku: item.sku,
        variant_suffix: item.variant_suffix || null,
        size_info: item.size_info || null,
        cord_color: item.cord_color || null,
        enamel_color: item.enamel_color || null,
        notes: item.notes ?? null,
        line_id: item.line_id ?? null,
        workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
        updated_at: new Date().toISOString(),
    };

    if (isSpecialCreationSku(item.sku)) {
        payload.requires_setting = false;
        payload.requires_assembly = false;
        return payload;
    }

    if (!product) return payload;

    const suffix = item.variant_suffix || '';
    const stone = getVariantComponents(suffix, product.gender).stone;
    const hasZirconsFromSuffix = variantStoneNeedsSetting(stone?.code, suffix, product, (id) => allMaterials.find((m) => m.id === id));
    const hasZirconsFromRecipe = product.recipe.some((r: RecipeItem) => {
        if (r.type !== 'raw') return false;
        const material = allMaterials.find((m) => m.id === r.id);
        return material?.type === MaterialType.Stone && ZIRCON_CODES.some((code) => material.name.includes(code));
    });
    payload.requires_setting = hasZirconsFromSuffix || hasZirconsFromRecipe || requiresSettingStage(item.sku);
    payload.requires_assembly = requiresAssemblyStage(item.sku);
    return payload;
}

async function deleteProductionBatchWithInventory(batchId: string): Promise<string | null> {
    const { data, error } = await supabase.rpc('delete_production_batch_inventory_v1', {
        p_batch_id: batchId,
        p_idempotency_key: `production-batch-delete:${batchId}:${crypto.randomUUID()}`,
    });
    if (error) {
        const { toInventoryOperationError } = await import('../features/inventory');
        throw toInventoryOperationError('release-order', error);
    }
    return data ? String(data) : null;
}

async function deleteProductionBatchFromOrderWithInventory(batchId: string, plannedOrder: Order): Promise<Order> {
    if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) {
        throw new Error('Η διαγραφή από την παραγγελία δεν καταχωρίστηκε. Απαιτείται ενεργή σύνδεση και δεν πραγματοποιήθηκε καμία μεταβολή. Συνδεθείτε και δοκιμάστε ξανά.');
    }

    const { normalizeOrderInventoryIdentities } = await import('../features/inventory/repository');
    const payload = normalizeOrderInventoryIdentities({
        ...plannedOrder,
        items: assignMissingOrderLineIds(plannedOrder.items),
    });
    const { data, error } = await supabase.rpc('delete_production_batch_from_order_v1', {
        p_batch_id: batchId,
        p_order: payload,
        p_idempotency_key: `production-batch-order-delete:${batchId}:${crypto.randomUUID()}`,
    });
    if (error) {
        const { toInventoryOperationError } = await import('../features/inventory');
        throw toInventoryOperationError('save-order', error);
    }

    const savedOrder = (data && typeof data === 'object' && 'order' in data)
        ? (data as { order?: Order }).order
        : undefined;
    return savedOrder && Array.isArray(savedOrder.items) ? savedOrder : payload;
}

async function syncOrderStatusAfterBatchChange(orderId?: string): Promise<void> {
    if (!orderId) return;

    const [order, batches] = await Promise.all([
        getOrderSnapshot(orderId),
        fetchBatchesByOrderId(orderId),
    ]);

    if (!order) return;

    const remainingBatches = batches as ProductionBatch[];

    if (remainingBatches.length === 0) {
        if (order.status === OrderStatus.InProduction || order.status === OrderStatus.Ready) {
            await safeMutate('orders', 'UPDATE', { status: OrderStatus.Pending }, { match: { id: orderId }, noSelect: true });
        }
        return;
    }

    const hasInProgressBatch = remainingBatches.some((batch) => batch.current_stage !== ProductionStage.Ready);
    if (hasInProgressBatch && order.status === OrderStatus.Ready) {
        await safeMutate('orders', 'UPDATE', { status: OrderStatus.InProduction }, { match: { id: orderId }, noSelect: true });
        return;
    }

    if (order.status === OrderStatus.Pending) {
        await safeMutate('orders', 'UPDATE', { status: OrderStatus.InProduction }, { match: { id: orderId }, noSelect: true });
    }
}

async function insertBatchStageHistory(entry: BatchStageHistoryEntry): Promise<void> {
    await safeMutate('batch_stage_history', 'INSERT', {
        ...entry,
        notes: entry.notes ?? null
    }, { noSelect: true });
}

export const saveConfiguration = (url: string, key: string, geminiKey: string) => {
    localStorage.setItem('VITE_SUPABASE_URL', normalizeDatabaseUrl(url) || url.trim());
    localStorage.setItem('VITE_SUPABASE_ANON_KEY', key.trim());
    localStorage.removeItem('VITE_WORKER_AUTH_KEY');
    localStorage.setItem('VITE_GEMINI_API_KEY', geminiKey);
    localStorage.removeItem('ILIOS_LOCAL_MODE');
    requestAppRestart('Οι αλλαγές θα εφαρμοστούν μετά την επανεκκίνηση.');
};

export const clearConfiguration = () => {
    localStorage.removeItem('VITE_SUPABASE_URL');
    localStorage.removeItem('VITE_SUPABASE_ANON_KEY');
    localStorage.removeItem('VITE_WORKER_AUTH_KEY');
    localStorage.removeItem('VITE_GEMINI_API_KEY');
    localStorage.removeItem('ILIOS_LOCAL_MODE');
    requestAppRestart('Οι αλλαγές θα εφαρμοστούν μετά την επανεκκίνηση.');
};

export const SYSTEM_IDS = {
    CENTRAL: '00000000-0000-0000-0000-000000000001',
    SHOWROOM: '00000000-0000-0000-0000-000000000002',
    CONSIGNMENTS: '00000000-0000-0000-0000-000000000003',
    RETURN_INSPECTION: '00000000-0000-0000-0000-000000000004'
};

type BulkBatchStageUpdateSummary = {
    movedCount: number;
    skippedCount: number;
    impactedOrderIds: string[];
};

export { INTERNAL_CUSTOMER_ID, INTERNAL_CUSTOMER_NAME, RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME, RETAIL_NOTE_PREFIX } from '../utils/retailConstants';

const getRetailCustomerPayload = (): Partial<Customer> => ({
    id: RETAIL_CUSTOMER_ID,
    full_name: RETAIL_CUSTOMER_NAME,
    vat_number: '',
    profession: '',
    tax_office: '',
    phone: '',
    vat_rate: VatRegime.Standard,
    notes: '',
    created_at: new Date(0).toISOString()
});

const buildCatalogImageFileName = (sku: string, suffix: string): string => {
    const safeSku = sku.replace(/[^a-zA-Z0-9-\u0370-\u03FF]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    return `${safeSku.toUpperCase()}_${suffix}`;
};

// Per-device preference: global_settings has no column for it, so it lives with the other local config.
export const LOCAL_IMAGE_STORAGE_KEY = 'ILIOS_LOCAL_IMAGE_STORAGE';
export const getLocalImageStoragePreference = (): boolean => getLocalStorageItem(LOCAL_IMAGE_STORAGE_KEY) === 'true';
export const setLocalImageStoragePreference = (enabled: boolean): void => {
    if (typeof localStorage === 'undefined') return;
    if (enabled) localStorage.setItem(LOCAL_IMAGE_STORAGE_KEY, 'true');
    else localStorage.removeItem(LOCAL_IMAGE_STORAGE_KEY);
};

export const shouldStoreImageLocally = async (): Promise<boolean> => {
    if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) return true;
    return getLocalImageStoragePreference();
};

export const uploadProductImage = async (file: Blob, sku: string): Promise<string | null> => {
    return protectOperation(async () => {

    if (await shouldStoreImageLocally()) {
        const compact = await compressImage(file);
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
                if (typeof reader.result === 'string') {
                    resolve(reader.result);
                } else {
                    reject(new Error("Failed to convert image to Base64"));
                }
            };
            reader.onerror = reject;
            reader.readAsDataURL(compact);
        });
    }

    const fileName = buildCatalogImageFileName(sku, `${Date.now()}.jpg`);
    const response = await fetch(`${CLOUDFLARE_WORKER_URL}/${encodeURIComponent(fileName)}`, {
        method: 'POST',
        mode: 'cors',
        headers: { 'Content-Type': 'image/jpeg', ...(await workerAuthHeaders()) },
        body: file,
    });
    if (!response.ok) throw new Error(`Status ${response.status}`);
    return `${R2_PUBLIC_URL}/${encodeURIComponent(fileName)}`;

    });
};

export const segmentProductImage = async (file: Blob, sku: string): Promise<Blob> => {
    return protectOperation(async () => {

    if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) {
        throw new CatalogPrepareFailedError(0);
    }
    const fileName = buildCatalogImageFileName(sku, `segment_${Date.now()}.png`);
    let response: Response;
    try {
        response = await fetch(`${CLOUDFLARE_WORKER_URL}/${encodeURIComponent(fileName)}`, {
            method: 'POST',
            mode: 'cors',
            headers: {
                'Content-Type': 'image/jpeg',
                ...(await workerAuthHeaders()),
                [CATALOG_IMAGE_PREPARE_HEADER]: '1',
            },
            body: file,
        });
    } catch {
        throw new CatalogPrepareFailedError(0);
    }
    if (!response.ok) {
        throw new CatalogPrepareFailedError(response.status);
    }
    return await response.blob();

    });
};

export const deleteProduct = async (sku: string, imageUrl?: string | null): Promise<{ success: boolean; error?: string }> => {
    return protectOperation(async () => {

    try {
        if (!isLocalMode) {
            const { error: inventoryGuardError } = await supabase.rpc('assert_product_inventory_retirable_v1', {
                p_product_sku: sku,
                p_operation: 'delete',
            });
            if (inventoryGuardError) throw inventoryGuardError;
        }
        const relations: Array<[string, string]> = [
            ['product_variants', 'product_sku'], ['recipes', 'parent_sku'], ['product_molds', 'product_sku'],
            ['product_collections', 'product_sku'], ['product_link_members', 'product_sku'], ['product_stock', 'product_sku'],
        ];
        // Kept so a product that turns out to be in use does not lose its variants and recipe.
        const removed: Array<[string, any[]]> = [];
        try {
            for (const [table, column] of relations) {
                if (!isLocalMode && navigator.onLine) {
                    const { data, error } = await supabase.from(table).select('*').eq(column, sku);
                    if (error && table !== 'product_link_members') throw error;
                    if (data?.length) removed.push([table, data]);
                }
                const deletion = requireCloudMutation(table, 'DELETE', null, { match: { [column]: sku } });
                await (table === 'product_link_members' ? deletion.catch(() => undefined) : deletion);
            }
            await requireCloudMutation('products', 'DELETE', null, { match: { sku } });
        } catch (error) {
            for (const [table, rows] of removed) {
                const { error: restoreError } = await supabase.from(table).upsert(rows, { ignoreDuplicates: true });
                if (restoreError) console.error(`Product relations not restored [${table}]`, restoreError);
            }
            throw error;
        }
        return { success: true };
    } catch (e: any) {
        return {
            success: false,
            error: getGreekOperationalErrorMessage(
                e,
                'Το προϊόν δεν διαγράφηκε. Δεν πραγματοποιήθηκε καμία μεταβολή αποθέματος. Ελέγξτε τις συνδεδεμένες κινήσεις και δοκιμάστε ξανά.',
            ),
        };
    }

    });
};

/** Check stock availability for order items (pure function, no DB call — reads from in-memory products). */
export function checkStockForOrderItems(
    itemsToSend: { sku: string; variant: string | null; qty: number; size_info?: string; cord_color?: string | null; enamel_color?: string | null; line_id?: string | null }[],
    allProducts: Product[]
): Array<{ sku: string; variant_suffix: string | null; size_info: string | null; cord_color?: string | null; enamel_color?: string | null; line_id?: string | null; requested_qty: number; available_in_stock: number }> {
    return checkStockForOrderItemsHelper(itemsToSend, allProducts);
}

let getProductsInFlight: Promise<Product[]> | null = null;

async function getProductsUncached(): Promise<Product[]> {
    if (isInspectionModeActive()) {
        const [{ loadLegalCatalog }, { legalCatalogProducts }] = await Promise.all([
            import('../features/inspection/repository'), import('../features/inspection/catalog'),
        ]);
        return legalCatalogProducts((await loadLegalCatalog()).items);
    }

    // None of these needs the products first, so they load side by side.
    const relations = Promise.all([
        fetchFullTable('product_variants', '*', (q) => q.order('product_sku').order('suffix')),
        fetchFullTable('recipes', '*', (q) => q.order('parent_sku')),
        fetchFullTable('product_molds', '*', (q) => q.order('product_sku').order('mold_code')),
        fetchFullTable('product_collections', '*', (q) => q.order('product_sku').order('collection_id')),
        // Sets are additive metadata: a missing table (migration not yet applied) must never block the catalogue.
        fetchFullTable('product_link_members', '*', (q) => q.order('group_id').order('product_sku')).catch(() => []),
        fetchFullTable('inventory_balances', '*', (q) => q.order('product_sku').order('variant_suffix').order('size_info'))
            .catch(() => fetchFullTable('product_stock', '*', (q) => q.order('product_sku').order('variant_suffix', { nullsFirst: true }))),
    ]);
    relations.catch(() => undefined); // Reported by the await below; an empty catalogue returns before it.

    const [prodData, suppliersData] = await Promise.all([
        fetchFullTable('products', '*', (q) => q.order('sku')),
        fetchFullTable('suppliers', '*', (q) => q.order('name')),
    ]);
    if (!prodData || prodData.length === 0) return [];
    const visibleProdData = (prodData as any[]).filter(isVisibleProductCatalogRow);
    if (visibleProdData.length === 0) return [];

    const prodWithSuppliers = attachSuppliersToProductRows(visibleProdData, suppliersData as any[]);

    const [varData, recData, prodMoldsData, prodCollData, linkData, stockData] = await relations;
    return mapProductsWithRelations(
        prodWithSuppliers as any,
        {
            variants: varData as any,
            recipes: recData as any,
            molds: prodMoldsData as any,
            collections: prodCollData as any,
            links: (linkData || []) as any,
            stock: stockData as any,
        },
        {
            publicImageBaseUrl: R2_PUBLIC_URL,
            centralWarehouseId: SYSTEM_IDS.CENTRAL,
            showroomWarehouseId: SYSTEM_IDS.SHOWROOM,
        },
    );
}

const apiMethods = {
    lookupAfm: async (afm: string): Promise<PublicVatLookupResult | null> => {
        // Strip any country prefix and whitespace/dashes the user may have typed
        const cleanAfm = afm.replace(/^EL/i, '').replace(/[-\s]/g, '').trim();

        if (!cleanAfm || cleanAfm.length !== 9 || !/^\d{9}$/.test(cleanAfm)) {
            throw new Error("Μη έγκυρο ΑΦΜ: πρέπει να αποτελείται από 9 ψηφία.");
        }

        // Call our Cloudflare Worker proxy — it runs server-side so there are no CORS issues.
        const proxyUrl = `${CLOUDFLARE_WORKER_URL}/vat-lookup?afm=${cleanAfm}`;
        try {
            const response = await fetch(proxyUrl);
            const data = await response.json() as any;

            if (!response.ok) {
                // Worker returned a 404 (no data found) or 400 (bad request)
                const msg = data?.error || "Δεν βρέθηκαν στοιχεία για το ΑΦΜ αυτό.";
                throw new Error(msg);
            }

            if (data.name) {
                return {
                    source: data.source === 'VATComply' ? 'vatcomply' : 'vies',
                    name: data.name,
                    address: data.address || null,
                    phone: data.phone || null,
                    email: data.email || null,
                };
            }

            throw new Error("Δεν βρέθηκαν στοιχεία. Ελέγξτε το ΑΦΜ ή τη σύνδεση.");
        } catch (err: any) {
            // Re-throw with the original message so the UI can display it
            throw new Error(err.message || "Σφάλμα κατά την αναζήτηση ΑΦΜ.");
        }
    },


    getLegalSettings: async (): Promise<LegalSettings> => {
        if (isInspectionModeActive()) {
            const { loadInspectionSupport } = await import('../features/inspection/repository');
            const row = (await loadInspectionSupport()).legal_settings[0];
            if (!row) throw new Error('Δεν έχουν ανακτηθεί οι πραγματικές ρυθμίσεις εκδότη.');
            return row;
        }
        const mapRow = (row: any): LegalSettings => {
            const { inspection_exit_pin_hash: _pinHash, ...safeRow } = row || {};
            return {
                ...DEFAULT_LEGAL_SETTINGS,
                ...safeRow,
                issuer: { ...DEFAULT_LEGAL_SETTINGS.issuer, ...(safeRow.issuer || {}) },
                loading_address: safeRow.loading_address || DEFAULT_LEGAL_SETTINGS.loading_address,
                system_items: sanitizeLegalSystemItems(safeRow.system_items),
            } as LegalSettings;
        };

        if (isLocalMode) {
            const rows = await offlineDb.getTable('legal_settings');
            const row = (rows || []).find((item: any) => item.id === LEGAL_SETTINGS_ID) || rows?.[0];
            return row ? mapRow(row) : { ...DEFAULT_LEGAL_SETTINGS };
        }

        try {
            const { data, error } = await fetchWithTimeout(
                supabase.from('legal_settings').select('*').eq('id', LEGAL_SETTINGS_ID).maybeSingle(),
                8000,
            );
            if (error) throw error;
            if (data) {
                offlineDb.saveTable('legal_settings', [data]);
                return mapRow(data);
            }
            return { ...DEFAULT_LEGAL_SETTINGS };
        } catch (err) {
            console.warn('getLegalSettings fallback to offline cache:', err);
            const rows = await offlineDb.getTable('legal_settings') || [];
            const row = rows.find((item: any) => item.id === LEGAL_SETTINGS_ID) || rows[0];
            return row ? mapRow(row) : { ...DEFAULT_LEGAL_SETTINGS };
        }
    },

    saveLegalSettings: async (settings: LegalSettings): Promise<void> => {
        await commitMutation('legal_settings', 'UPSERT', {
            ...settings,
            id: settings.id || LEGAL_SETTINGS_ID,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'id', noSelect: true });
    },

    /** Switches the issuing environment on its own, so it never depends on saving the whole settings form. */
    saveLegalEnvironment: async (environment: LegalEnvironment): Promise<void> => {
        if (environment !== 'dev' && environment !== 'prod') throw new Error('Μη έγκυρο περιβάλλον.');
        if (isLocalMode || !navigator.onLine) throw new Error('Η αλλαγή περιβάλλοντος απαιτεί σύνδεση.');
        const { error } = await supabase.from('legal_settings').update({ environment, updated_at: new Date().toISOString() }).eq('id', LEGAL_SETTINGS_ID);
        if (error) throw new Error(error.message || 'Δεν άλλαξε το περιβάλλον.');
    },

    /** Writes only the system codes, so unsaved edits elsewhere in the settings form are not persisted. */
    saveLegalSystemItems: async (items: LegalSystemItem[]): Promise<LegalSystemItem[]> => {
        const system_items = sanitizeLegalSystemItems(items);
        await commitMutation('legal_settings', 'UPDATE', { system_items, updated_at: new Date().toISOString() }, { match: { id: LEGAL_SETTINGS_ID }, noSelect: true });
        return system_items;
    },

    getLegalNumberingSequences: async (): Promise<LegalNumberingSequence[]> => {
        const rows = await fetchFullTable('legal_numbering_sequences', '*', (q) => q.order('document_kind').order('series'));
        return rows as LegalNumberingSequence[];
    },

    saveLegalNumberingSequence: async (sequence: LegalNumberingSequence): Promise<void> => {
        await commitMutation('legal_numbering_sequences', 'UPSERT', {
            ...sequence,
            updated_at: new Date().toISOString(),
        }, { onConflict: 'id', noSelect: true });
    },

    previewLegalNumberingAlignment: async (): Promise<LegalNumberingAlignmentPreview> => {
        if (isLocalMode || !navigator.onLine) {
            throw new Error('Η ευθυγράμμιση απαιτεί ζωντανή σύνδεση με το Supabase.');
        }
        assertInspectionRpcAllowed('preview_legal_numbering_alignment');
        const { data, error } = await supabase.rpc('preview_legal_numbering_alignment');
        if (error) throw new Error(error.message || 'Δεν δημιουργήθηκε η προεπισκόπηση αρίθμησης.');
        return data as LegalNumberingAlignmentPreview;
    },

    applyLegalNumberingAlignment: async (
        expectedPreviewToken: string,
    ): Promise<LegalNumberingAlignmentResult> => {
        if (isLocalMode || !navigator.onLine) {
            throw new Error('Η ευθυγράμμιση απαιτεί ζωντανή σύνδεση με το Supabase.');
        }
        assertInspectionRpcAllowed('apply_legal_numbering_alignment');
        const { data, error } = await supabase.rpc('apply_legal_numbering_alignment', {
            p_expected_preview_token: expectedPreviewToken,
        });
        if (error) throw new Error(error.message || 'Δεν εφαρμόστηκε η ευθυγράμμιση αρίθμησης.');
        return data as LegalNumberingAlignmentResult;
    },

    getLegalCarriers: async (): Promise<LegalCarrier[]> => {
        const rows = await fetchFullTable('legal_carriers', '*', (q) => q.order('is_default', { ascending: false }).order('name'));
        return rows as LegalCarrier[];
    },

    saveLegalCarrier: async (carrier: LegalCarrier): Promise<void> => {
        await commitMutation('legal_carriers', 'UPSERT', carrier, { onConflict: 'id', noSelect: true });
    },

    getLegalDocuments: async (): Promise<LegalDocument[]> => {
        const rows = await fetchFullTable(
            'legal_documents',
            '*',
            (q) => q
                .in('aade_document_type', [...AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES])
                .order('created_at', { ascending: false }),
        );
        return (rows as LegalDocument[]).filter((document) =>
            isWholesaleAadeDocumentType(document.aade_document_type),
        );
    },

    /** What the revenue figures compare against; the XML, over four fifths of each document, stays on the server. */
    getLegalDocumentTotals: async (): Promise<LegalDocument[]> => {
        const rows = await fetchFullTable(
            'legal_documents',
            'id,environment,document_kind,aade_document_type,status,issue_date,created_at,order_id,totals',
            (q) => q
                .in('aade_document_type', [...AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES])
                .order('created_at', { ascending: false }),
        );
        return (rows as LegalDocument[]).filter((document) => isWholesaleAadeDocumentType(document.aade_document_type));
    },

    /** Only what tells whether a recent shipment has its document; the documents themselves stay on the server. */
    getLegalDocumentLinks: async (sinceDate: string): Promise<LegalDocumentLink[]> => {
        const rows = await fetchFullTable(
            'legal_documents',
            'id,environment,order_id,shipment_id,order_link_mode,order_line_allocations,document_kind,status,issue_date,counterpart_customer_id,counterpart_vat:counterpart->>vat_number',
            (q) => q.gte('issue_date', sinceDate).order('id'),
            { rowFilter: (row) => String(row.issue_date) >= sinceDate },
        );
        return rows.map((row) => ({
            id: row.id,
            environment: row.environment ?? null,
            order_id: row.order_id ?? null,
            shipment_id: row.shipment_id ?? null,
            order_link_mode: row.order_link_mode ?? null,
            order_line_allocations: row.order_line_allocations ?? null,
            document_kind: row.document_kind,
            status: row.status,
            issue_date: row.issue_date,
            counterpart_customer_id: row.counterpart_customer_id ?? null,
            counterpart_vat: row.counterpart_vat ?? row.counterpart?.vat_number ?? null,
        }));
    },

    getLegalDocumentLines: async (documentId: string): Promise<LegalDocumentLine[]> => {
        const rows = await fetchRowsByFilter(
            'legal_document_lines',
            '*',
            (q) => q.eq('document_id', documentId),
            {
                order: (q) => q.order('line_number', { ascending: true }),
                localFilter: (row) => row.document_id === documentId,
            }
        );
        return rows as LegalDocumentLine[];
    },

    getAllLegalDocumentLines: async (): Promise<LegalDocumentLine[]> => {
        const wholesaleDocumentIds = new Set(
            (await api.getLegalDocuments()).map((document) => document.id),
        );
        if (!wholesaleDocumentIds.size) return [];
        const rows = await fetchFullTable(
            'legal_document_lines',
            '*, legal_documents!inner(aade_document_type)',
            (q) => q
                .in('legal_documents.aade_document_type', [...AADE_WHOLESALE_ARCHIVE_DOCUMENT_TYPES])
                .order('document_id')
                .order('line_number', { ascending: true }),
        );
        const wholesaleLines = rows
            .filter((row) => wholesaleDocumentIds.has(row.document_id))
            .map(({ legal_documents: _documentType, ...line }) => line as LegalDocumentLine)
            .sort((left, right) =>
                left.document_id.localeCompare(right.document_id)
                || left.line_number - right.line_number,
            );
        if (!isLocalMode && navigator.onLine) {
            await offlineDb.saveTable('legal_document_lines', wholesaleLines);
        }
        return wholesaleLines;
    },

    getLegalExternalItemAliases: async (): Promise<LegalExternalItemAlias[]> => {
        const rows = await fetchFullTable(
            'legal_external_item_aliases',
            '*',
            (q) => q.order('normalized_item_code', { ascending: true }),
        );
        return rows as LegalExternalItemAlias[];
    },

    saveLegalExternalItemAlias: async (
        alias: LegalExternalItemAlias,
        userName?: string | null,
    ): Promise<void> => {
        const now = new Date().toISOString();
        await commitMutation('legal_external_item_aliases', 'UPSERT', {
            ...alias,
            updated_by: userName || alias.updated_by || null,
            updated_at: now,
            created_by: alias.created_by || userName || null,
            created_at: alias.created_at || now,
        }, { onConflict: 'external_source,normalized_item_code', noSelect: true });
        await safeMutate('legal_audit_log', 'INSERT', {
            document_id: null,
            action: 'archive_item_alias_saved',
            user_name: userName || null,
            details: {
                external_source: alias.external_source,
                item_code: alias.raw_item_code,
                product_sku: alias.product_sku,
                variant_suffix: alias.variant_suffix || null,
            },
        }, { noSelect: true });
    },

    deleteLegalExternalItemAlias: async (
        alias: LegalExternalItemAlias,
        userName?: string | null,
    ): Promise<void> => {
        await commitMutation('legal_external_item_aliases', 'DELETE', null, { match: { id: alias.id }, noSelect: true });
        await safeMutate('legal_audit_log', 'INSERT', {
            document_id: null,
            action: 'archive_item_alias_deleted',
            user_name: userName || null,
            details: {
                external_source: alias.external_source,
                item_code: alias.raw_item_code,
                product_sku: alias.product_sku,
                variant_suffix: alias.variant_suffix || null,
            },
        }, { noSelect: true });
    },

    linkLegalArchiveCustomer: async (
        source: 'legal' | 'proforma',
        documentId: string,
        customerId: string | null,
        userName?: string | null,
    ): Promise<void> => {
        const table = source === 'legal' ? 'legal_documents' : 'proforma_documents';
        await commitMutation(table, 'UPDATE', {
            counterpart_customer_id: customerId,
            updated_at: new Date().toISOString(),
        }, { match: { id: documentId }, noSelect: true });
        await safeMutate('legal_audit_log', 'INSERT', {
            document_id: source === 'legal' ? documentId : null,
            action: customerId ? 'archive_customer_linked' : 'archive_customer_unlinked',
            user_name: userName || null,
            details: { source, source_document_id: documentId, customer_id: customerId },
        }, { noSelect: true });
    },

    linkLegalArchiveOrder: async (
        source: 'legal' | 'proforma',
        documentId: string,
        orderId: string | null,
        userName?: string | null,
        method: 'automatic' | 'manual' = 'manual',
        linkMode: LegalOrderLinkMode = 'whole',
        allocations: LegalOrderLineAllocation[] = [],
    ): Promise<void> => {
        const table = source === 'legal' ? 'legal_documents' : 'proforma_documents';
        await commitMutation(table, 'UPDATE', {
            order_id: orderId,
            order_link_mode: orderId ? linkMode : 'whole',
            order_line_allocations: orderId && linkMode === 'partial' ? allocations : [],
            updated_at: new Date().toISOString(),
        }, { match: { id: documentId }, noSelect: true });
        await safeMutate('legal_audit_log', 'INSERT', {
            document_id: source === 'legal' ? documentId : null,
            action: orderId ? 'archive_order_linked' : 'archive_order_unlinked',
            user_name: userName || null,
            details: {
                source,
                source_document_id: documentId,
                order_id: orderId,
                method,
                link_mode: orderId ? linkMode : null,
                allocations: orderId && linkMode === 'partial' ? allocations : [],
            },
        }, { noSelect: true });
    },

    linkLegalArchiveSeller: async (
        documentId: string,
        sellerId: string | null,
        userName?: string | null,
        method: 'automatic' | 'manual' = 'manual',
    ): Promise<void> => {
        await commitMutation('legal_documents', 'UPDATE', {
            counterpart_seller_id: sellerId,
            updated_at: new Date().toISOString(),
        }, { match: { id: documentId }, noSelect: true });
        await safeMutate('legal_audit_log', 'INSERT', {
            document_id: documentId,
            action: sellerId ? 'archive_seller_linked' : 'archive_seller_unlinked',
            user_name: userName || null,
            details: { seller_id: sellerId, method },
        }, { noSelect: true });
    },

    linkLegalArchiveDeliveryNote: async (
        documentId: string,
        deliveryDocumentId: string | null,
        userName?: string | null,
    ): Promise<void> => {
        await commitMutation('legal_documents', 'UPDATE', {
            related_delivery_document_id: deliveryDocumentId,
            updated_at: new Date().toISOString(),
        }, { match: { id: documentId }, noSelect: true });
        await safeMutate('legal_audit_log', 'INSERT', {
            document_id: documentId,
            action: deliveryDocumentId
                ? 'archive_delivery_note_linked'
                : 'archive_delivery_note_unlinked',
            user_name: userName || null,
            details: { related_delivery_document_id: deliveryDocumentId },
        }, { noSelect: true });
    },

    enrichLegalArchiveDocuments: async (): Promise<number> => {
        const [documents, allLines] = await Promise.all([
            api.getLegalDocuments(),
            api.getAllLegalDocumentLines(),
        ]);
        const pending = documents.filter((document) =>
            document.external_source === 'aade_sync'
            && !!document.raw_xml
            && Number(document.archive_parse_version || 0) < LEGAL_ARCHIVE_PARSE_VERSION,
        );
        if (!pending.length) return 0;

        const linesByDocument = new Map<string, LegalDocumentLine[]>();
        allLines.forEach((line) => {
            linesByDocument.set(line.document_id, [...(linesByDocument.get(line.document_id) || []), line]);
        });
        const counterpartKnowledge = buildLegalCounterpartKnowledge(documents);

        let enrichedCount = 0;
        for (let offset = 0; offset < pending.length; offset += 25) {
            const batch = pending.slice(offset, offset + 25);
            const enrichedBatch = batch.map((document) => {
                const vat = normalizeVatNumber(document.counterpart?.vat_number);
                const enriched = buildArchivedDocumentEnrichment(
                    document,
                    linesByDocument.get(document.id) || [],
                    vat ? counterpartKnowledge.get(vat) : null,
                );
                return enriched ? { document, enriched } : null;
            }).filter((item): item is NonNullable<typeof item> => !!item);
            if (!enrichedBatch.length) continue;

            assertInspectionRpcAllowed('apply_legal_archive_reindex_batch');
            const { data, error } = await supabase.rpc('apply_legal_archive_reindex_batch', {
                p_documents: enrichedBatch.map(({ document, enriched }) => ({
                    id: document.id,
                    counterpart: enriched.document.counterpart,
                    archive_parse_version: LEGAL_ARCHIVE_PARSE_VERSION,
                })),
                p_lines: enrichedBatch.flatMap(({ document, enriched }) =>
                    enriched.lines.map((line) => serializeLegalDocumentLineForDb(line, document.id))),
            });
            if (error) throw new Error(error.message || 'Αποτυχία ομαδικής επανευρετηρίασης Αρχείου.');
            enrichedCount += Number(data || enrichedBatch.length);
        }
        return enrichedCount;
    },

    getLegalTransmissions: async (documentId: string): Promise<LegalTransmission[]> => {
        const rows = await fetchRowsByFilter(
            'legal_transmissions',
            '*',
            (q) => q.eq('document_id', documentId),
            {
                order: (q) => q.order('created_at', { ascending: false }),
                localFilter: (row) => row.document_id === documentId,
            }
        );
        return rows as LegalTransmission[];
    },

    getLegalDeliveryEvents: async (documentId: string): Promise<LegalDeliveryEvent[]> => {
        const rows = await fetchRowsByFilter(
            'legal_delivery_events',
            '*',
            (q) => q.eq('document_id', documentId),
            {
                order: (q) => q.order('created_at', { ascending: false }),
                localFilter: (row) => row.document_id === documentId,
            }
        );
        return rows as LegalDeliveryEvent[];
    },

    getLegalSyncRuns: async (): Promise<LegalSyncRun[]> => {
        const rows = await fetchFullTable('legal_sync_runs', '*', (q) => q.order('started_at', { ascending: false }).limit(50));
        return rows as LegalSyncRun[];
    },

    clearLegalSyncRuns: async (): Promise<void> => {
        if (isLocalMode) {
            await offlineDb.saveTable('legal_sync_runs', []);
            return;
        }
        const { error } = await supabase
            .from('legal_sync_runs')
            .delete()
            .neq('id', '00000000-0000-0000-0000-000000000000');
        if (error) throw error;
    },

    getProformaDocuments: async (): Promise<ProformaDocument[]> => {
        const rows = await fetchFullTable('proforma_documents', '*', (q) => q.order('created_at', { ascending: false }));
        return rows as ProformaDocument[];
    },

    getProformaDocumentLines: async (proformaId: string): Promise<ProformaDocumentLine[]> => {
        const rows = await fetchRowsByFilter(
            'proforma_document_lines',
            '*',
            (q) => q.eq('proforma_id', proformaId),
            {
                order: (q) => q.order('line_number', { ascending: true }),
                localFilter: (row) => row.proforma_id === proformaId,
            }
        );
        return (rows || []).map((row: any) => ({
            ...row,
            document_id: row.document_id || row.proforma_id,
        })) as ProformaDocumentLine[];
    },

    getAllProformaDocumentLines: async (): Promise<ProformaDocumentLine[]> => {
        const rows = await fetchFullTable(
            'proforma_document_lines',
            '*',
            (q) => q.order('proforma_id').order('line_number', { ascending: true }),
        );
        return (rows || []).map((row: any) => ({
            ...row,
            document_id: row.document_id || row.proforma_id,
        })) as ProformaDocumentLine[];
    },

    saveProformaDraft: async (document: ProformaDocument, lines: ProformaDocumentLine[]): Promise<void> => {
        if (document.status !== 'draft') {
            throw new Error('Το προτιμολόγιο είναι κλειδωμένο και δεν μπορεί να επεξεργαστεί.');
        }
        const normalizedDocument = {
            ...serializeProformaDocumentForDb(document),
            aade_mark: null,
        };
        await commitMutation('proforma_documents', 'UPSERT', normalizedDocument, { onConflict: 'id', noSelect: true });
        await commitMutation('proforma_document_lines', 'DELETE', null, { match: { proforma_id: document.id } });
        if (lines.length > 0) {
            await commitMutation('proforma_document_lines', 'INSERT', lines.map((line) => {
                const { document_id: _documentId, lines: _lines, ...row } = line as any;
                return { ...row, proforma_id: document.id };
            }), { noSelect: true });
        }
    },

    voidProformaDocument: async (documentId: string): Promise<void> => {
        await commitMutation('proforma_documents', 'UPDATE', {
            status: 'void',
            voided_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        }, { match: { id: documentId }, noSelect: true });
    },

    deleteProformaDocument: async (documentId: string, userName?: string | null): Promise<void> => {
        const proformas = await api.getProformaDocuments();
        const document = proformas.find((item) => item.id === documentId);
        if (!document) throw new Error('Το προτιμολόγιο δεν βρέθηκε.');

        await requireCloudMutation('proforma_document_lines', 'DELETE', null, { match: { proforma_id: documentId }, noSelect: true });
        await requireCloudMutation('proforma_documents', 'DELETE', null, { match: { id: documentId }, noSelect: true });
        await requireCloudMutation('legal_audit_log', 'INSERT', {
            document_id: null,
            action: 'proforma_deleted',
            user_name: userName || null,
            details: {
                proforma_id: documentId,
                series: document.series,
                aa: document.aa,
                status: document.status,
            },
        }, { noSelect: true });
    },

    deleteLegalDocument: async (documentId: string, userName?: string | null): Promise<void> => {
        if (isLocalMode || !navigator.onLine) {
            throw new Error('Η διαγραφή παραστατικών απαιτεί σύνδεση στο διαδίκτυο και στο Supabase.');
        }
        const documents = await api.getLegalDocuments();
        const document = documents.find((item) => item.id === documentId);
        if (!document) throw new Error('Το παραστατικό δεν βρέθηκε.');

        if (document.aa || !['draft', 'failed'].includes(document.status)) throw new Error('Το παραστατικό διατηρείται στο αρχείο και δεν διαγράφεται.');
        await supabase.from('legal_audit_log').insert({
            document_id: null,
            action: 'document_deleted',
            user_name: userName || null,
            details: {
                document_id: documentId,
                series: document.series,
                aa: document.aa,
                status: document.status,
                aade_mark: document.aade_mark,
                document_kind: document.document_kind,
            },
        });
        await requireCloudMutation('legal_documents', 'DELETE', null, { match: { id: documentId }, noSelect: true });
    },

    markProformaConverted: async (proformaId: string, legalDocumentId: string): Promise<void> => {
        await requireCloudMutation('proforma_documents', 'UPDATE', {
            status: 'converted',
            converted_legal_document_id: legalDocumentId,
            converted_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
        }, { match: { id: proformaId }, noSelect: true });
    },

    saveLegalDraft: async (document: LegalDocument, lines: LegalDocumentLine[]): Promise<void> => {
        if (isLocalMode || !navigator.onLine) throw new Error('Η αποθήκευση παραστατικού απαιτεί σύνδεση.');
        if (!['draft', 'failed'].includes(document.status)) throw new Error('Το παραστατικό είναι κλειδωμένο.');
        const settings = await api.getLegalSettings();
        assertInspectionRpcAllowed('save_sbz_draft');
        const { error } = await supabase.rpc('save_sbz_draft', {
            p_document: serializeLegalDocumentForDb({ ...document, environment: document.environment || settings.environment }),
            p_lines: lines.map(line => serializeLegalDocumentLineForDb(line, document.id)),
        });
        if (error) throw new Error(error.message);
    },

    syncTransmittedLegalDocuments: async (params: LegalSyncParams): Promise<LegalSyncRun> => api.callSbz('/sbz/sync', params),

    submitLegalDocument: async (documentId: string, userName?: string | null): Promise<LegalDocument> => api.callSbz('/sbz/submit', { documentId }),

    cancelLegalDocument: async (documentId: string, userName?: string | null): Promise<LegalDocument> => api.callSbz('/sbz/cancel-delivery', { documentId }),

    reconcileLegalDocument: async (documentId: string): Promise<LegalDocument> => api.callSbz('/sbz/reconcile', { documentId }),

    markLegalDocumentPrinted: async (documentId: string): Promise<void> => {
        const now = new Date().toISOString();
        await commitMutation('legal_documents', 'UPDATE', { printed_at: now, updated_at: now }, { match: { id: documentId }, noSelect: true });
    },

    registerLegalTransfer: async (documentId: string, userName?: string | null): Promise<void> => {
        await api.sendLegalDeliveryEvent(documentId, 'register_transfer', '/aade/register-transfer', userName);
    },

    confirmLegalDelivery: async (documentId: string, userName?: string | null, failed = false): Promise<void> => {
        await api.sendLegalDeliveryEvent(documentId, failed ? 'failed_delivery' : 'confirm_delivery', '/aade/confirm-delivery-outcome', userName, { failed });
    },

    pollLegalDeliveryStatus: async (documentId: string, userName?: string | null): Promise<void> => {
        await api.sendLegalDeliveryEvent(documentId, 'status_poll', '/aade/get-delivery-note-status', userName);
    },

    sendLegalDeliveryEvent: async (documentId: string, eventType: LegalDeliveryEvent['event_type'], route: string, userName?: string | null, extraPayload?: Record<string, unknown>): Promise<void> => {
        throw new Error('Η ενημέρωση διακίνησης αναμένει υποστήριξη από την SBZ. Δεν πραγματοποιείται απευθείας διαβίβαση.');

    },

    getAadeCredentialStatus: async (): Promise<AadeCredentialStatus> => {
        assertInspectionWorkerRouteAllowed('/aade/credential-status');
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/aade/credential-status`, {
            method: 'GET',
            headers: await getWorkerAdminHeaders(),
        });
        const data = await parseWorkerJsonResponse(response);
        if (!response.ok) throw new Error(data?.error || `Αποτυχία ανάγνωσης AADE credentials (${response.status}).`);
        return (data?.status || data) as AadeCredentialStatus;
    },

    saveAadeCredentials: async (payload: AadeCredentialSavePayload): Promise<AadeCredentialStatus> => {
        assertInspectionWorkerRouteAllowed('/aade/configure-credentials');
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/aade/configure-credentials`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(await workerAuthHeaders()) },
            body: JSON.stringify(payload),
        });
        const data = await parseWorkerJsonResponse(response);
        if (!response.ok) throw new Error(data?.error || `Αποτυχία αποθήκευσης AADE credentials (${response.status}).`);
        return (data?.status || data) as AadeCredentialStatus;
    },

    saveAadeRegistryCredentials: async (
        payload: AadeRegistryCredentialSavePayload,
    ): Promise<AadeCredentialStatus> => {
        assertInspectionWorkerRouteAllowed('/aade/configure-registry-credentials');
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/aade/configure-registry-credentials`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify(payload),
        });
        const data = await parseWorkerJsonResponse(response);
        if (!response.ok) throw new Error(data?.error || `Αποτυχία αποθήκευσης κωδικών Μητρώου ΑΑΔΕ (${response.status}).`);
        return (data?.status || data) as AadeCredentialStatus;
    },

    testAadeRegistryConnection: async (
        requestedByVat: string,
    ): Promise<LegalRegistryConnectionStatus> => {
        assertInspectionWorkerRouteAllowed('/aade/test-registry-connection');
        const normalizedVat = requestedByVat.replace(/^EL/i, '').replace(/\D/g, '');
        if (!/^\d{9}$/.test(normalizedVat)) {
            throw new Error('Συμπληρώστε έγκυρο ΑΦΜ εκδότη πριν τον έλεγχο σύνδεσης.');
        }
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/aade/test-registry-connection`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify({ requestedByVat: normalizedVat }),
        });
        const data = await parseWorkerJsonResponse(response);
        if (!response.ok) {
            throw new Error(data?.error || `Ο έλεγχος σύνδεσης Μητρώου ΑΑΔΕ απέτυχε (${response.status}).`);
        }
        return {
            configured: true,
            verified: true,
            verifiedAt: data?.verifiedAt || new Date().toISOString(),
            message: 'Η σύνδεση με το Μητρώο ΑΑΔΕ επαληθεύτηκε.',
            result: (data?.result || null) as AadeVatRegistryResult | null,
        };
    },

    lookupAadeVatRegistry: async (payload: {
        vatNumber: string;
        requestedByVat?: string | null;
        referenceDate?: string | null;
    }): Promise<AadeVatRegistryResult> => {
        assertInspectionWorkerRouteAllowed('/aade/lookup-vat-registry');
        const vatNumber = payload.vatNumber.replace(/^EL/i, '').replace(/\D/g, '');
        if (!/^\d{9}$/.test(vatNumber)) throw new Error('Το ΑΦΜ πρέπει να αποτελείται από 9 ψηφία.');
        if (payload.referenceDate) {
            const referenceDate = new Date(`${payload.referenceDate}T00:00:00.000Z`);
            const today = new Date();
            const todayUtc = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
            const earliest = new Date(todayUtc);
            earliest.setUTCFullYear(earliest.getUTCFullYear() - 3);
            if (
                Number.isNaN(referenceDate.getTime())
                || referenceDate.toISOString().slice(0, 10) !== payload.referenceDate
                || referenceDate > todayUtc
                || referenceDate < earliest
            ) {
                throw new Error('Η ημερομηνία αναφοράς πρέπει να είναι από σήμερα έως και τρία έτη πίσω.');
            }
        }
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/aade/lookup-vat-registry`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify({
                vatNumber,
                requestedByVat: payload.requestedByVat || undefined,
                referenceDate: payload.referenceDate || undefined,
            }),
        });
        const data = await parseWorkerJsonResponse(response);
        if (!response.ok) throw new Error(data?.error || `Ο έλεγχος ΑΦΜ στην ΑΑΔΕ απέτυχε (${response.status}).`);
        return {
            ...((data?.result || data) as AadeVatRegistryResult),
            source: 'aade_registry',
        };
    },

    getInspectionSessionState: async (): Promise<boolean> => {
        if (isLocalMode) return false;
        const { data, error } = await supabase.rpc('inspection_session_state');
        if (error) throw new Error('Δεν επιβεβαιώθηκε η κατάσταση κλειδώματος της συνεδρίας. Ελέγξτε την εγκατάσταση του migration κλειδώματος.');
        return data === true;
    },
    getInspectionProfile: async (): Promise<import('../types').UserProfile | null> => {
        const { data, error } = await supabase.rpc('inspection_current_profile');
        if (error) throw new Error('Δεν ανακτήθηκε το προφίλ της κλειδωμένης συνεδρίας.');
        return data as import('../types').UserProfile | null;
    },
    enterInspectionSession: async (vault?: { id: string; key: string }): Promise<void> => {
        const { data, error } = await supabase.rpc('enter_inspection_session', vault ? { p_vault_id: vault.id, p_vault_key: vault.key } : {});
        if (error || data !== true) throw new Error('Δεν ενεργοποιήθηκε το κλείδωμα στον server. Ελέγξτε τη σύνδεση και το PIN εξόδου.');
    },
    exitInspectionSession: async (pin: string, vaultId?: string): Promise<{ unlocked: boolean; vaultKey?: string }> => {
        const { data, error } = await supabase.rpc('exit_inspection_session', { p_pin: pin, p_vault_id: vaultId || null });
        if (error) throw new Error('Δεν επιβεβαιώθηκε η έξοδος από τον server. Η προβολή παραμένει κλειδωμένη.');
        return { unlocked: data?.unlocked === true, vaultKey: data?.vaultKey || undefined };
    },
    hasInspectionExitPin: async (): Promise<boolean> => {
        if (isLocalMode) return false;
        const { data, error } = await supabase.rpc('has_inspection_exit_pin');
        if (error) throw new Error(error.message || 'Αποτυχία ελέγχου κωδικού εξόδου.');
        return !!data;
    },

    setInspectionExitPin: async (pin: string): Promise<void> => {
        if (isLocalMode) throw new Error('Η ρύθμιση κωδικού εξόδου απαιτεί cloud σύνδεση.');
        const { error } = await supabase.rpc('set_inspection_exit_pin', { pin });
        if (error) throw new Error(error.message || 'Αποτυχία αποθήκευσης κωδικού εξόδου.');
    },

    verifyInspectionExitPin: async (pin: string): Promise<boolean> => {
        if (isLocalMode) return false;
        const { data, error } = await supabase.rpc('verify_inspection_exit_pin', { pin });
        if (error) throw new Error(error.message || 'Αποτυχία επαλήθευσης κωδικού.');
        return !!data;
    },

    /** Ψηφιακό Δελτίο Αποστολής: lifecycle status read from myDATA through the worker (admin only). */
    getLegalDeliveryStatus: async (target: string | { documentId?: string; qrUrl?: string }): Promise<any> => api.callSbz('/legal/delivery-status', typeof target === 'string' ? { documentId: target } : target),

    /** Ψηφιακό Δελτίο Αποστολής: start / deliver / return (own notes) or receive / reject (scanned notes). */
    sendLegalDeliveryAction: async (payload: Record<string, unknown>): Promise<any> => api.callSbz('/legal/delivery-action', payload),

    callSbz: async (route: string, payload?: unknown, signal?: AbortSignal): Promise<any> => {
        if (isLocalMode || !navigator.onLine) throw new Error('Η ενέργεια απαιτεί σύνδεση στο διαδίκτυο.');
        assertInspectionWorkerRouteAllowed(route);
        const { data: { session } } = await supabase.auth.getSession();
        if (!session) throw new Error('Συνδεθείτε ξανά για να συνεχίσετε.');
        const response = await fetch(CLOUDFLARE_WORKER_URL + route, {
            method: payload === undefined ? 'GET' : 'POST',
            headers: { Authorization: 'Bearer ' + session.access_token, ...(payload instanceof FormData ? {} : { 'Content-Type': 'application/json' }) },
            body: payload === undefined ? undefined : payload instanceof FormData ? payload : JSON.stringify(payload),
            signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Η ενέργεια δεν ολοκληρώθηκε.');
        if (['/sbz/submit','/sbz/cancel-delivery','/sbz/reconcile','/sbz/sync'].includes(route)) {
            void getRegisteredQueryClient()?.invalidateQueries({ queryKey: ['inspection'] });
        }
        return result;
    },

    callAadeProxy: async (route: string, payload: Record<string, unknown>): Promise<AadeProxyResult> => {
        assertInspectionWorkerRouteAllowed(route);
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}${route}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', ...(await workerAuthHeaders()) },
            body: JSON.stringify(payload),
        });
        const data = await response.json().catch(async () => {
            const text = await response.text().catch(() => '');
            return { ok: false, status: response.status, endpoint: route, responseText: text };
        });
        const result = data as AadeProxyResult;
        const retryAfterSeconds = getAadeRateLimitRetrySeconds(result);
        if (retryAfterSeconds !== null) {
            rememberAadeRateLimitCooldown(String(payload.environment || 'dev'), retryAfterSeconds);
        }
        return result;
    },


    getSettings: async (): Promise<GlobalSettings> => {
        const local = await offlineDb.getTable('global_settings');
        const localSettings = (local && local.length > 0) ? local[0] as GlobalSettings : null;

        if (isLocalMode) {
            return localSettings
                ? { ...INITIAL_SETTINGS, ...localSettings }
                : { ...INITIAL_SETTINGS, last_calc_silver_price: 1.00 };
        }

        try {
            const { data, error } = await fetchWithTimeout(supabase.from('global_settings').select('*').single(), 3000);
            if (error || !data) throw new Error('Data Error');
            const settings = mergeGlobalSettingsFromDb(data, localSettings);
            await offlineDb.saveTable('global_settings', [settings]);
            return settings;
        } catch (e) {
            if (localSettings) {
                return { ...INITIAL_SETTINGS, ...localSettings };
            }
            return { ...INITIAL_SETTINGS, last_calc_silver_price: 1.00 };
        }
    },

    updateSettings: async (settings: GlobalSettings): Promise<void> => {
        if (settings.pricing_rules) {
            const validationError = validatePricingRules(settings.pricing_rules);
            if (validationError) throw new Error(validationError);
        }
        const payload: Partial<GlobalSettings> & { id: number; local_image_storage?: unknown } = { ...settings, id: 1 };
        // Legacy device-only field; the table has no such column.
        delete payload.local_image_storage;
        const cached = await offlineDb.getTable('global_settings');
        const pricingChanged = !pricingRulesMatch(cached?.[0]?.pricing_rules, settings.pricing_rules);
        const cachedMethod = getWholesaleMethod(cached?.[0]);
        const method = getWholesaleMethod(settings);
        const methodChanged = cachedMethod !== method;
        if ((pricingChanged || methodChanged) && !isLocalMode) {
            if (!navigator.onLine) throw new Error('Η αποθήκευση παραμέτρων τιμολόγησης απαιτεί σύνδεση.');
            // Send and guard only what this device changed, so the other half of the
            // policy keeps whatever another device saved meanwhile.
            if (pricingChanged) payload.pricing_rules = settings.pricing_rules ?? {};
            else delete payload.pricing_rules;
            if (methodChanged) payload.wholesale_pricing_method = method;
            else delete payload.wholesale_pricing_method;
            let request = supabase.from('global_settings').update(payload).eq('id', 1);
            if (pricingChanged) request = request.eq('pricing_rules', JSON.stringify(cached?.[0]?.pricing_rules ?? {}));
            if (methodChanged) request = request.eq('wholesale_pricing_method', cachedMethod);
            const { data, error } = await request.select('*').single();
            // Compare structurally: PostgreSQL jsonb may reorder keys.
            if (error || !data
                || (pricingChanged && !pricingRulesMatch(data.pricing_rules, settings.pricing_rules))
                || (methodChanged && data.wholesale_pricing_method !== method)) {
                throw error || new Error('Οι ρυθμίσεις άλλαξαν σε άλλη συσκευή. Φορτώστε ξανά πριν την αποθήκευση.');
            }
            await offlineDb.saveTable('global_settings', [settings]);
            return;
        }
        // General settings edits and offline queue replays must not replace a
        // pricing policy changed by another device.
        if (!isLocalMode) {
            delete payload.pricing_rules;
            delete payload.wholesale_pricing_method;
        }
        // Mirror locally first so reload keeps user values even if cloud sync is pending.
        await offlineDb.saveTable('global_settings', [settings]);
        const result = await commitMutation('global_settings', 'UPSERT', payload, { onConflict: 'id' });
        if (result.error && !result.queued) {
            throw result.error;
        }
    },

    getMaterials: async (): Promise<Material[]> => {
        const data = await fetchFullTable('materials');
        return data.map((m: any) => ({
            id: m.id,
            name: m.name,
            description: m.description || '', // Map description
            type: m.type,
            cost_per_unit: Number(m.cost_per_unit),
            unit: m.unit,
            variant_prices: m.variant_prices || {},
            supplier_id: m.supplier_id || null,
            stock_qty: Number(m.stock_qty || 0),
            stones_per_strand: m.stones_per_strand ? Number(m.stones_per_strand) : undefined,
            unit_weight_g: m.unit_weight_g !== null && m.unit_weight_g !== undefined ? Number(m.unit_weight_g) : null
        }));
    },

    saveMaterial: async (m: Material) => {
        return commitMutation('materials', m.id ? 'UPDATE' : 'INSERT', m, m.id ? { match: { id: m.id } } : undefined);
    },

    getMolds: async (): Promise<Mold[]> => {
        const data = await fetchFullTable('molds');
        return data.map((m: any) => ({
            code: m.code,
            location: m.location,
            description: m.description,
            weight_g: m.weight_g ? Number(m.weight_g) : undefined // New column mapping
        }));
    },

    getSuppliers: async (): Promise<Supplier[]> => {
        return fetchFullTable('suppliers', '*', (q) => q.order('name'));
    },

    getSupplierOrders: async (): Promise<SupplierOrder[]> => {
        return fetchFullTable('supplier_orders', '*', (q) => q.order('created_at', { ascending: false }));
    },

    saveSupplierOrder: async (order: SupplierOrder): Promise<void> => {
        const hasSmartAllocations = order.items.some((item) => (item.source_allocations?.length || 0) > 0);
        if (!isLocalMode && navigator.onLine && hasSmartAllocations) {
            const { error } = await supabase.rpc('save_supplier_order_validated', { p_order: order });
            if (error) throw error;
            return;
        }
        await commitMutation('supplier_orders', 'INSERT', order);
    },

    updateSupplierOrder: async (order: SupplierOrder): Promise<void> => {
        const hasSmartAllocations = order.items.some((item) => (item.source_allocations?.length || 0) > 0);
        if (!isLocalMode && navigator.onLine && hasSmartAllocations) {
            const { error } = await supabase.rpc('save_supplier_order_validated', { p_order: order });
            if (error) throw error;
            return;
        }
        await commitMutation('supplier_orders', 'UPDATE', order, { match: { id: order.id } });
    },

    receiveSupplierOrder: async (order: SupplierOrder, warehouseId?: string): Promise<void> => {
        const { inventoryRepository } = await import('../features/inventory/repository');
        await inventoryRepository.receiveSupplierOrder(order, warehouseId);
    },

    deleteSupplierOrder: async (id: string): Promise<void> => {
        await commitMutation('supplier_orders', 'DELETE', null, { match: { id } });
    },

    getCollections: async (): Promise<Collection[]> => {
        return fetchFullTable('collections', '*', (q) => q.order('name'));
    },

    saveCollection: async (name: string): Promise<void> => {
        const payload: any = { name };
        if (isLocalMode) payload.id = Date.now();
        await commitMutation('collections', 'INSERT', payload);
    },

    updateCollection: async (id: number, updates: Partial<Collection>): Promise<void> => {
        await commitMutation('collections', 'UPDATE', updates, { match: { id } });
    },

    deleteCollection: async (id: number): Promise<void> => {
        await commitMutation('collections', 'DELETE', null, { match: { id } });
    },

    getProducts: async (): Promise<Product[]> => {
        if (getProductsInFlight) return getProductsInFlight;
        getProductsInFlight = (async () => {
            try {
                return await getProductsUncached();
            } finally {
                getProductsInFlight = null;
            }
        })();
        return getProductsInFlight;
    },

    getProductsCatalog: async (params: { limit?: number; offset?: number } = {}): Promise<{ products: Product[]; hasMore: boolean }> => {
        const limit = Math.min(params.limit ?? 60, 100);
        const offset = params.offset ?? 0;
        if (isLocalMode || !navigator.onLine) {
            throw new Error('The legacy paginated catalogue is unavailable offline.');
        }
        try {
            const [prodRes, suppliersRes] = await Promise.all([
                fetchWithTimeout(
                    supabase.from('products').select('*').order('sku').range(offset, offset + limit - 1),
                    6000,
                ),
                fetchFullTable('suppliers', '*', (q) => q.order('name')),
            ]);
            const { data: prodData, error: prodErr } = prodRes;
            if (prodErr) throw prodErr;
            if (!prodData || prodData.length === 0) return { products: [], hasMore: false };
            const hasMore = prodData.length === limit;
            const visibleProdData = (prodData as any[]).filter(isVisibleProductCatalogRow);
            if (visibleProdData.length === 0) return { products: [], hasMore };
            const prodWithSuppliers = attachSuppliersToProductRows(visibleProdData, suppliersRes as any[]);
            const skus = prodWithSuppliers.map((p: any) => p.sku);
            const [varRes, collRes, linkRes, stockRes] = await Promise.all([
                supabase.from('product_variants').select('*').in('product_sku', skus),
                supabase.from('product_collections').select('*').in('product_sku', skus),
                supabase.from('product_link_members').select('*').in('product_sku', skus),
                supabase.from('inventory_balances').select('*').in('product_sku', skus)
            ]);
            const products: Product[] = mapCatalogProductsWithRelations(
                prodWithSuppliers as any,
                {
                    variants: varRes.data || [],
                    collections: collRes.data || [],
                    links: linkRes.error ? [] : (linkRes.data || []),
                    stock: stockRes.error
                      ? ((await supabase.from('product_stock').select('*').in('product_sku', skus)).data || [])
                      : (stockRes.data || []),
                },
                {
                    publicImageBaseUrl: R2_PUBLIC_URL,
                    centralWarehouseId: SYSTEM_IDS.CENTRAL,
                    showroomWarehouseId: SYSTEM_IDS.SHOWROOM,
                }
            );
            return { products, hasMore };
        } catch (err) {
            console.warn('Legacy getProductsCatalog page fetch failed.', err);
            throw err;
        }
    },

    getWarehouses: async (): Promise<Warehouse[]> => {
        const data = await fetchFullTable('warehouses', '*', (q) => q.order('created_at'));
        if (!data || data.length === 0) return [
            { id: SYSTEM_IDS.CENTRAL, name: 'Κεντρική Αποθήκη', type: 'Central', category: 'Κεντρική λειτουργία', is_system: true },
            { id: SYSTEM_IDS.SHOWROOM, name: 'Δειγματολόγιο', type: 'Showroom', category: 'Δειγματολόγιο πλασιέ', is_system: true },
        ];
        return data as Warehouse[];
    },

    getCustomers: async (): Promise<Customer[]> => {
        await api.ensureRetailCustomer();
        await api.ensureInternalCustomer();
        const list = await fetchFullTable('customers', '*', (q) => q.order('full_name'));
        return (list as Customer[]).map(c => withCustomerPhones(c)).sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '', 'el', { sensitivity: 'base' }));
    },

    getOrdersList: async (): Promise<Order[]> => {
        const rows = await fetchFullTable(
            'orders',
            ORDER_LIST_SELECT,
            (q) => q.order('created_at', { ascending: false }),
        );
        return rows.map((row) => mapOrderListRow(row));
    },

    getOrderById: async (orderId: string): Promise<Order | null> => {
        return getOrderSnapshot(orderId);
    },

    getOrders: async (): Promise<Order[]> => {
        const rows = await fetchFullTable('orders', '*', (q) => q.order('created_at', { ascending: false }));
        return (rows as Order[]).map(withSlimOrderItems);
    },

    /** Same request as `getOrders`, so the two lists share one download when both are needed. */
    getProductionBoardOrders: async (): Promise<Order[]> => {
        return (await api.getOrders()).map((order) => ({
            id: order.id,
            customer_id: order.customer_id,
            customer_name: order.customer_name,
            status: order.status,
            notes: order.notes,
            items: order.items,
            created_at: order.created_at,
            is_archived: order.is_archived,
            vat_rate: order.vat_rate,
            discount_percent: order.discount_percent,
        }) as Order);
    },

    getOrderDeliveryPlans: async (): Promise<OrderDeliveryPlan[]> => {
        return fetchFullTable('order_delivery_plans', '*', (q) => q.order('updated_at', { ascending: false }));
    },

    getOrderDeliveryReminders: async (): Promise<OrderDeliveryReminder[]> => {
        return fetchFullTable('order_delivery_reminders', '*', (q) => q.order('trigger_at', { ascending: true }));
    },

    /** Fetches Orthodox calendar events for a year. Expects worker GET /orthodox-calendar?year=YYYY returning { events: CalendarDayEvent[] } or CalendarDayEvent[]; falls back to local generator on failure. */
    getOrthodoxCalendarEvents: async (year: number): Promise<CalendarDayEvent[]> => {
        if (isInspectionModeActive()) {
            return getOrthodoxCelebrationsForYear(year);
        }
        try {
            const response = await fetch(`${CLOUDFLARE_WORKER_URL}/orthodox-calendar?year=${year}`);
            if (!response.ok) throw new Error(`Orthodox calendar fetch failed: ${response.status}`);
            const data = await response.json();
            if (Array.isArray(data?.events)) return data.events as CalendarDayEvent[];
            if (Array.isArray(data)) return data as CalendarDayEvent[];
            throw new Error('Invalid orthodox calendar response');
        } catch (error) {
            console.warn('Orthodox calendar fetch failed, using local fallback:', error);
            return getOrthodoxCelebrationsForYear(year);
        }
    },

    getProductionBatches: async (): Promise<ProductionBatch[]> => {
        return fetchFullTable('production_batches', '*', (q) => q.order('created_at', { ascending: false }));
    },

    getProductionBoardBatches: async (): Promise<ProductionBatch[]> => {
        return fetchFullTable(
            'production_batches',
            'id,order_id,sku,variant_suffix,quantity,current_stage,created_at,updated_at,priority,type,notes,requires_setting,requires_assembly,size_info,cord_color,enamel_color,line_id,on_hold,on_hold_reason,pending_dispatch,fulfillment_source,legacy_inventory_issued,workflow_kind,consignment_line_id,repair_item_id,repair_cycle_id',
            (q) => q.order('created_at', { ascending: false })
        );
    },

    getBatchStageHistoryEntries: async (): Promise<BatchStageHistoryEntry[]> => {
        return fetchFullTable('batch_stage_history', '*', (q) => q.order('moved_at', { ascending: false }));
    },

    getProductionBoardBatchStageHistoryEntries: async (): Promise<BatchStageHistoryEntry[]> => {
        return fetchFullTable(
            'batch_stage_history',
            'id,batch_id,from_stage,to_stage,moved_at,moved_by,notes',
            (q) => q.order('moved_at', { ascending: false })
        );
    },

    getPriceSnapshots: async (): Promise<PriceSnapshot[]> => {
        return fetchFullTable('price_snapshots', '*', (q) => q.order('created_at', { ascending: false }));
    },

    getPriceSnapshotItems: async (snapshotId: string): Promise<PriceSnapshotItem[]> => {
        return fetchFullTable('price_snapshot_items', '*', (q) => q.eq('snapshot_id', snapshotId).order('id'), {
            rowFilter: (row) => row.snapshot_id === snapshotId,
            strict: true,
        });
    },

    saveProduct: async (productData: any) => {
        const sanitized = sanitizeProductData(productData);
        if (isLegalReservedItemCode(sanitized.sku) || isLegalReservedItemCode(sanitized.prefix)) {
            throw new Error('Οι κωδικοί 000 και 001 είναι δεσμευμένοι αποκλειστικά για υπηρεσίες στα Παραστατικά και δεν μπορούν να αποθηκευτούν ως προϊόντα.');
        }
        // Stock belongs to the inventory ledger, which keeps these columns up to date. Sending the
        // number an open card was loaded with would undo any movement made in the meantime.
        delete sanitized.stock_qty;
        delete sanitized.sample_qty;
        return commitMutation('products', 'UPSERT', sanitized, { onConflict: 'sku' });
    },

    /** Changes the photo and nothing else, so unsaved edits in an open card are never stored with it. */
    updateProductImage: async (sku: string, imageUrl: string | null) =>
        commitMutation('products', 'UPDATE', { image_url: imageUrl }, { match: { sku }, noSelect: true }),

    renameProduct: async (oldSku: string, newSku: string): Promise<void> => {
        if (isLegalReservedItemCode(oldSku) || isLegalReservedItemCode(newSku)) {
            throw new Error('Οι κωδικοί 000 και 001 είναι δεσμευμένοι αποκλειστικά για υπηρεσίες στα Παραστατικά και δεν μπορούν να χρησιμοποιηθούν στο Μητρώο Κωδικών.');
        }
        if (isLocalMode) {
            // ... (Same as before)
            return;
        }

        const { error: inventoryGuardError } = await supabase.rpc('assert_product_inventory_retirable_v1', {
            p_product_sku: oldSku,
            p_operation: 'rename',
        });
        if (inventoryGuardError) {
            throw new Error(getGreekOperationalErrorMessage(
                inventoryGuardError,
                'Ο κωδικός προϊόντος δεν μετονομάστηκε. Δεν πραγματοποιήθηκε καμία μεταβολή. Ελέγξτε το απόθεμα και το ιστορικό κινήσεων και δοκιμάστε ξανά.',
            ));
        }

        // Supabase reports failures as a value; without this check a failed copy was followed by deleting the original.
        const must = async <T,>(request: PromiseLike<{ data: T; error: any }>): Promise<T> => {
            const { data, error } = await request;
            if (error) throw toMutationError(error, 'products');
            return data;
        };
        const product = await must<any>(supabase.from('products').select('*').eq('sku', oldSku).single());
        if (!product) throw new Error('Ο αρχικός κωδικός δεν βρέθηκε.');

        /** Rows owned by the product: copied to the new SKU, then removed from the old one. */
        const owned: Array<{ table: string; column: string; drop: string }> = [
            { table: 'product_variants', column: 'product_sku', drop: 'id' },
            { table: 'recipes', column: 'parent_sku', drop: 'id' },
            { table: 'product_molds', column: 'product_sku', drop: 'id' },
            { table: 'product_collections', column: 'product_sku', drop: 'id' },
            { table: 'product_link_members', column: 'product_sku', drop: 'created_at' },
            { table: 'product_stock', column: 'product_sku', drop: 'id' },
        ];
        /** Rows elsewhere that only point at the product. */
        const references: Array<{ table: string; column: string }> = [
            { table: 'recipes', column: 'component_sku' },
            { table: 'production_batches', column: 'sku' },
            { table: 'stock_movements', column: 'product_sku' },
        ];
        const ownedRows = await Promise.all(owned.map(({ table, column }) =>
            must<any[]>(supabase.from(table).select('*').eq(column, oldSku))));

        const { id: _id, ...productData } = product;
        await must(supabase.from('products').insert({ ...productData, sku: newSku }));

        const repointed: typeof references = [];
        try {
            for (const [index, { table, column, drop }] of owned.entries()) {
                const rows = ownedRows[index] || [];
                if (!rows.length) continue;
                await must(supabase.from(table).insert(rows.map(({ [drop]: _dropped, ...row }) => ({ ...row, [column]: newSku }))));
            }
            for (const reference of references) {
                await must(supabase.from(reference.table).update({ [reference.column]: newSku }).eq(reference.column, oldSku));
                repointed.push(reference);
            }
        } catch (err) {
            // Nothing was removed from the original yet: point references back and discard the copy.
            for (const { table, column } of repointed) await supabase.from(table).update({ [column]: oldSku }).eq(column, newSku);
            for (const { table, column } of owned) await supabase.from(table).delete().eq(column, newSku);
            await supabase.from('products').delete().eq('sku', newSku);
            throw err;
        }

        // The new SKU is complete from here on, so a failure below must never discard it.
        for (const { table, column } of owned) await must(supabase.from(table).delete().eq(column, oldSku));
        await must(supabase.from('products').delete().eq('sku', oldSku));
    },

    saveProductVariant: async (variantData: any) => {
        // Stock columns are maintained by the inventory ledger (see saveProduct).
        const { location_stock, stock_by_size, stock_qty, ...cleanVariant } = variantData;
        return commitMutation('product_variants', 'UPSERT', cleanVariant, { onConflict: 'product_sku, suffix' });
    },
    getProductVariants: async (sku: string): Promise<ProductVariant[]> => {
        return fetchRowsByFilter(
            'product_variants',
            '*',
            (query) => query.eq('product_sku', sku).order('suffix'),
            { localFilter: (row) => row.product_sku === sku },
        ) as Promise<ProductVariant[]>;
    },
    deleteProductVariant: async (sku: string, suffix: string) => {
        return commitMutation('product_variants', 'DELETE', null, { match: { product_sku: sku, suffix } });
    },
    deleteProductVariants: async (sku: string) => { return commitMutation('product_variants', 'DELETE', null, { match: { product_sku: sku } }); },
    deleteProductRecipes: async (sku: string) => { return commitMutation('recipes', 'DELETE', null, { match: { parent_sku: sku } }); },
    insertRecipe: async (recipeData: any) => { return commitMutation('recipes', 'INSERT', recipeData); },
    deleteProductMolds: async (sku: string) => { return commitMutation('product_molds', 'DELETE', null, { match: { product_sku: sku } }); },
    insertProductMold: async (moldData: any) => { return commitMutation('product_molds', 'INSERT', moldData); },

    saveWarehouse: async (wh: Partial<Warehouse>): Promise<void> => { await commitMutation('warehouses', 'INSERT', wh); },
    updateWarehouse: async (id: string, updates: Partial<Warehouse>): Promise<void> => { await commitMutation('warehouses', 'UPDATE', updates, { match: { id } }); },
    deleteWarehouse: async (id: string): Promise<void> => { await commitMutation('warehouses', 'DELETE', null, { match: { id } }); },
    saveSupplier: async (s: Partial<Supplier>): Promise<void> => { await commitMutation('suppliers', s.id ? 'UPDATE' : 'INSERT', s, s.id ? { match: { id: s.id } } : undefined); },
    deleteSupplier: async (id: string): Promise<void> => { await commitMutation('suppliers', 'DELETE', null, { match: { id } }); },

    // --- Seller / Πλασιέ Management ---
    getSellers: async (): Promise<import('../types').UserProfile[]> => {
        if (isInspectionModeActive()) {
            const { loadInspectionSupport } = await import('../features/inspection/repository');
            return (await loadInspectionSupport()).profiles as import('../types').UserProfile[];
        }
        const { data, error } = await supabase.from('profiles').select('*').eq('role', 'seller').order('full_name');
        if (error) throw error;
        return (data || []) as import('../types').UserProfile[];
    },
    createSeller: async (payload: { email: string; password: string; full_name: string; commission_percent?: number }): Promise<any> => {
        assertInspectionWorkerRouteAllowed('/admin/create-seller');
        const res = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/create-seller`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Σφάλμα δημιουργίας πλασιέ');
        return json;
    },
    updateSeller: async (payload: { id: string; full_name?: string; commission_percent?: number | null; is_approved?: boolean; new_password?: string }): Promise<void> => {
        assertInspectionWorkerRouteAllowed('/admin/update-seller');
        const res = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/update-seller`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify(payload),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Σφάλμα ενημέρωσης πλασιέ');
    },
    deleteSeller: async (id: string): Promise<void> => {
        assertInspectionWorkerRouteAllowed('/admin/delete-seller');
        const res = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/delete-seller`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify({ id }),
        });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Σφάλμα απενεργοποίησης πλασιέ');
    },

    saveCustomer: async (c: Partial<Customer>): Promise<Customer | null> => {
        if (c.id === RETAIL_CUSTOMER_ID) {
            throw new Error('Η γενική καρτέλα Λιανική δεν είναι φυσικό πρόσωπο και δεν μπορεί να τροποποιηθεί. Δημιουργήστε ξεχωριστή καρτέλα για τον πελάτη.');
        }
        if (c.id === INTERNAL_CUSTOMER_ID) {
            throw new Error('Η καρτέλα «Εσωτερική παραγγελία» είναι του συστήματος και δεν τροποποιείται.');
        }
        // Robust Save: Use UPSERT and ensure empty IDs are handled to allow auto-generation if needed.
        const payload = ['phone', 'mobile_phone', 'landline_phone', 'phone_unclassified'].some(key => key in c)
            ? withCustomerPhones({ ...c }) : { ...c };
        if (isReservedCustomerName(payload.full_name) && !isSystemCustomerId(payload.id)) {
            throw new Error(`Το όνομα '${(payload.full_name || '').trim()}' είναι δεσμευμένο από το σύστημα.`);
        }
        if (payload.vat_rate === 0 && !payload.vat_exemption_category) {
            throw new Error('Ο πελάτης με 0% ΦΠΑ χρειάζεται συγκεκριμένη αιτία απαλλαγής myDATA.');
        }
        if (payload.vat_rate !== undefined && Math.abs(payload.vat_rate) >= 0.001) {
            payload.vat_exemption_category = null;
            payload.vat_exemption_legal_note = null;
        }
        if (payload.id === '') delete payload.id;
        if (isInspectionModeActive()) return api.callSbz('/inspection/customer', payload);

        const result = await commitMutation('customers', 'UPSERT', payload, { onConflict: 'id' });
        return result.data;
    },

    ensureRetailCustomer: async (): Promise<Customer> => {
        const retailDefaults = getRetailCustomerPayload();
        const customers = await fetchFullTable('customers', '*', (q) => q.eq('id', RETAIL_CUSTOMER_ID), { rowFilter: (row) => row.id === RETAIL_CUSTOMER_ID });
        const existing = (customers || [])[0] as Customer | undefined;

        const needsUpsert = !existing || existing.full_name !== RETAIL_CUSTOMER_NAME
            || Boolean(existing.vat_number || existing.profession || existing.tax_office);
        if (needsUpsert) {
            // Only this initializer may write the shared account; never copy a person's tax identity.
            const payload = existing
                ? { id: RETAIL_CUSTOMER_ID, full_name: RETAIL_CUSTOMER_NAME, vat_number: '', profession: '', tax_office: '' }
                : retailDefaults;
            if (isInspectionModeActive()) await api.callSbz('/inspection/customer', payload);
            else await safeMutate('customers', 'UPSERT', payload, { onConflict: 'id' });
        }

        return {
            ...(existing || {}),
            ...retailDefaults
        } as Customer;
    },

    /** The internal-orders account: created by migration; recreated here if it is ever missing. */
    ensureInternalCustomer: async (): Promise<void> => {
        if (isInspectionModeActive()) return;
        const existing = await fetchFullTable('customers', 'id,full_name', (q) => q.eq('id', INTERNAL_CUSTOMER_ID), { rowFilter: (row) => row.id === INTERNAL_CUSTOMER_ID });
        const row = (existing || [])[0] as Pick<Customer, 'id' | 'full_name'> | undefined;
        if (row && row.full_name === INTERNAL_CUSTOMER_NAME) return;
        await safeMutate('customers', 'UPSERT', {
            id: INTERNAL_CUSTOMER_ID, full_name: INTERNAL_CUSTOMER_NAME, vat_number: '', profession: '', tax_office: '',
            phone: '', notes: '', vat_rate: VatRegime.Standard,
        }, { onConflict: 'id' });
    },

    fillCustomerTaxFields: async (customer: Customer, fields: Pick<Customer, 'profession' | 'tax_office'>) => {
        if (isInspectionModeActive() || isSystemCustomerId(customer.id) || !customer.vat_number) {
            throw new Error('Δεν επιτρέπεται η ενημέρωση της καρτέλας.');
        }
        // Compare with the values seen before the lookup, including NULL vs empty strings.
        let query = supabase.from('customers').update(fields).eq('id', customer.id).eq('vat_number', customer.vat_number);
        for (const key of ['profession', 'tax_office'] as const) {
            if (!fields[key]) continue;
            if (customer[key]?.trim()) throw new Error('Το πεδίο έχει ήδη συμπληρωθεί.');
            query = customer[key] == null ? query.is(key, null) : query.eq(key, customer[key]);
        }
        const { error } = await query.select('id').single();
        if (error) throw error;
    },

    updateCustomer: async (id: string, updates: Partial<Customer>): Promise<void> => {
        if (id === RETAIL_CUSTOMER_ID) {
            throw new Error('Ο πελάτης Λιανική είναι προστατευμένος και δεν μπορεί να τροποποιηθεί.');
        }
        if (id === INTERNAL_CUSTOMER_ID) {
            throw new Error('Η καρτέλα «Εσωτερική παραγγελία» είναι του συστήματος και δεν τροποποιείται.');
        }
        if (isReservedCustomerName(updates.full_name)) {
            throw new Error(`Το όνομα '${(updates.full_name || '').trim()}' είναι δεσμευμένο από το σύστημα.`);
        }
        if (updates.vat_rate === 0 && !updates.vat_exemption_category) {
            throw new Error('Ο πελάτης με 0% ΦΠΑ χρειάζεται συγκεκριμένη αιτία απαλλαγής myDATA.');
        }
        if (updates.vat_rate !== undefined && Math.abs(updates.vat_rate) >= 0.001) {
            updates = { ...updates, vat_exemption_category: null, vat_exemption_legal_note: null };
        }
        if (isInspectionModeActive()) { await api.callSbz('/inspection/customer', { ...updates, id }); return; }
        await commitMutation('customers', 'UPDATE', updates, { match: { id } });
    },

    deleteCustomer: async (id: string): Promise<void> => {
        if (id === RETAIL_CUSTOMER_ID) {
            throw new Error('Ο πελάτης Λιανική είναι προστατευμένος και δεν μπορεί να διαγραφεί.');
        }
        if (id === INTERNAL_CUSTOMER_ID) {
            throw new Error('Η καρτέλα «Εσωτερική παραγγελία» είναι του συστήματος και δεν μπορεί να διαγραφεί.');
        }
        await commitMutation('customers', 'DELETE', null, { match: { id } });
    },
    saveOrder: async (o: Order): Promise<void> => {
        const normalizedOrder = { ...o, items: assignMissingOrderLineIds(o.items) };
        const { inventoryRepository } = await import('../features/inventory/repository');
        await inventoryRepository.saveOrderAndReserve(normalizedOrder);
    },

    saveOrderDeliveryPlan: async (plan: OrderDeliveryPlan, reminders: OrderDeliveryReminder[]): Promise<void> => {
        await commitMutation('order_delivery_plans', 'UPSERT', sanitizeDeliveryPlanData(plan), { onConflict: 'id', noSelect: true });
        await commitMutation('order_delivery_reminders', 'DELETE', null, { match: { plan_id: plan.id } });
        if (reminders.length > 0) {
            await commitMutation('order_delivery_reminders', 'UPSERT', reminders.map(sanitizeDeliveryReminderData), { onConflict: 'id', noSelect: true });
        }
    },

    updateOrderDeliveryPlan: async (plan: OrderDeliveryPlan, reminders: OrderDeliveryReminder[]): Promise<void> => {
        await commitMutation('order_delivery_plans', 'UPSERT', sanitizeDeliveryPlanData(plan), { onConflict: 'id', noSelect: true });
        await commitMutation('order_delivery_reminders', 'DELETE', null, { match: { plan_id: plan.id } });
        if (reminders.length > 0) {
            await commitMutation('order_delivery_reminders', 'UPSERT', reminders.map(sanitizeDeliveryReminderData), { onConflict: 'id', noSelect: true });
        }
    },

    deleteOrderDeliveryPlan: async (planId: string): Promise<void> => {
        await commitMutation('order_delivery_reminders', 'DELETE', null, { match: { plan_id: planId } });
        await commitMutation('order_delivery_plans', 'DELETE', null, { match: { id: planId } });
    },

    acknowledgeDeliveryReminder: async (reminderId: string): Promise<void> => {
        const now = new Date().toISOString();
        await commitMutation('order_delivery_reminders', 'UPDATE', {
            acknowledged_at: now,
            updated_at: now
        }, { match: { id: reminderId }, noSelect: true });
    },

    completeDeliveryReminder: async (reminderId: string, completionNote?: string, completedBy?: string): Promise<void> => {
        const now = new Date().toISOString();
        await commitMutation('order_delivery_reminders', 'UPDATE', {
            completed_at: now,
            completion_note: completionNote || null,
            completed_by: completedBy || null,
            updated_at: now
        }, { match: { id: reminderId }, noSelect: true });
    },

    snoozeDeliveryReminder: async (reminderId: string, until: string): Promise<void> => {
        await commitMutation('order_delivery_reminders', 'UPDATE', {
            snoozed_until: until,
            updated_at: new Date().toISOString()
        }, { match: { id: reminderId }, noSelect: true });
    },

    completeOrderDeliveryPlan: async (planId: string, orderId: string): Promise<void> => {
        const now = new Date().toISOString();
        await commitMutation('order_delivery_plans', 'UPDATE', {
            plan_status: 'completed',
            completed_at: now,
            updated_at: now
        }, { match: { id: planId }, noSelect: true });
        await commitMutation('order_delivery_reminders', 'UPDATE', {
            completed_at: now,
            updated_at: now
        }, { match: { plan_id: planId }, noSelect: true });
        await api.updateOrderStatus(orderId, OrderStatus.Delivered);
    },

    cancelOrderDeliveryPlan: async (planId: string): Promise<void> => {
        const now = new Date().toISOString();
        await commitMutation('order_delivery_plans', 'UPDATE', {
            plan_status: 'cancelled',
            cancelled_at: now,
            updated_at: now
        }, { match: { id: planId }, noSelect: true });
    },

    // ─── Shipment Tracking ─────────────────────────────────────────────────────

    getOrderShipments: async (): Promise<OrderShipment[]> => {
        return fetchFullTable('order_shipments', '*', (q) => q.order('created_at', { ascending: false }));
    },

    getOrderShipmentItems: async (shipmentId: string): Promise<OrderShipmentItem[]> => {
        return fetchRowsByFilter(
            'order_shipment_items',
            '*',
            (query) => query.eq('shipment_id', shipmentId),
            { localFilter: (row) => row.shipment_id === shipmentId },
        ) as Promise<OrderShipmentItem[]>;
    },

    getAllOrderShipmentItems: async (): Promise<OrderShipmentItem[]> => {
        return fetchFullTable('order_shipment_items');
    },

    getShipmentsForOrder: async (orderId: string): Promise<{ shipments: OrderShipment[]; items: OrderShipmentItem[] }> => {
        return getOrderShipmentsSnapshot(orderId);
    },

    createPartialShipment: async (params: {
        orderId: string;
        orderItems: Array<{ sku: string; variant_suffix?: string; quantity: number; price_at_order: number; size_info?: string; cord_color?: string | null; enamel_color?: string | null; line_id?: string | null }>;
        items: Array<{ sku: string; variant_suffix?: string | null; size_info?: string | null; cord_color?: string | null; enamel_color?: string | null; quantity: number; price_at_order: number; line_id?: string | null }>;
        shippedBy: string;
        deliveryPlanId?: string | null;
        notes?: string | null;
        allBatches: ProductionBatch[];
    }): Promise<OrderShipment> => {
        if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) {
            throw new Error('Η αποστολή δεν καταχωρίστηκε. Οι κινήσεις αποθέματος απαιτούν ενεργή σύνδεση. Δεν πραγματοποιήθηκε καμία μεταβολή. Συνδεθείτε και δοκιμάστε ξανά.');
        }
        const now = new Date().toISOString();
        const existingShipmentSnapshot = await getOrderShipmentsSnapshot(params.orderId);
        const orderSnapshot = await getOrderSnapshot(params.orderId);
        if (!orderSnapshot) throw new Error('Η παραγγελία δεν βρέθηκε. Δεν έγινε αποστολή.');
        const effectiveItems = params.items.map((item) => (
            item.line_id
                ? item
                : { ...item, line_id: resolveUniqueOrderLineId(item, orderSnapshot.items) }
        ));
        const effectiveBatches = bindLegacyBatchLineIds(orderSnapshot.items, params.allBatches).batches;
        const shipmentNumber = existingShipmentSnapshot.shipments.reduce(
            (maxNumber, shipment) => Math.max(maxNumber, shipment.shipment_number || 0),
            0
        ) + 1;
        const shipmentId = crypto.randomUUID();
        const shipment: OrderShipment = {
            id: shipmentId,
            order_id: params.orderId,
            shipment_number: shipmentNumber,
            shipped_at: now,
            shipped_by: params.shippedBy,
            delivery_plan_id: params.deliveryPlanId || null,
            notes: params.notes || null,
            created_at: now
        };
        const shipmentItems: OrderShipmentItem[] = effectiveItems.map(item => ({
            id: crypto.randomUUID(),
            shipment_id: shipmentId,
            sku: item.sku,
            variant_suffix: item.variant_suffix || null,
            size_info: item.size_info || null,
            cord_color: (item.cord_color || null) as OrderShipmentItem['cord_color'],
            enamel_color: (item.enamel_color || null) as OrderShipmentItem['enamel_color'],
            quantity: item.quantity,
            price_at_order: item.price_at_order,
            line_id: item.line_id || null
        }));

        const shipmentIssues = validateShipmentRequest(
            orderSnapshot,
            existingShipmentSnapshot.items,
            effectiveBatches,
            effectiveItems,
        );
        if (hasBlockingShipmentIssues(shipmentIssues)) {
            throw new Error([
                'Δεν μπορεί να γίνει αποστολή ακόμα, γιατί τα Έτοιμα/υπόλοιπα δεν ταιριάζουν με ασφάλεια.',
                ...shipmentIssues.map((issue) => `- ${issue.title}: ${formatShipmentIssueLine(issue)}`),
                'Διορθώστε την ποσότητα ή ελέγξτε το ιστορικό πριν συνεχίσετε.'
            ].join('\n'));
        }

        const orderBatches = effectiveBatches.filter(b => b.order_id === params.orderId);
        const batchMutations: Array<{ method: 'UPDATE' | 'DELETE'; data: any; match: Record<string, any> }> = [];
        for (const item of effectiveItems) {
            let remainingToShip = item.quantity;
            const matchingReadyBatches = orderBatches
                .filter(b =>
                    b.sku === item.sku &&
                    (b.variant_suffix || null) === (item.variant_suffix || null) &&
                    (b.size_info || null) === (item.size_info || null) &&
                    (b.cord_color || null) === (item.cord_color || null) &&
                    (b.enamel_color || null) === (item.enamel_color || null) &&
                    (b.line_id || null) === (item.line_id || null) &&
                    b.current_stage === ProductionStage.Ready
                )
                .sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()); // FIFO

            for (const batch of matchingReadyBatches) {
                if (remainingToShip <= 0) break;
                if (batch.quantity <= remainingToShip) {
                    batchMutations.push({ method: 'DELETE', data: null, match: { id: batch.id } });
                    remainingToShip -= batch.quantity;
                } else {
                    batchMutations.push({ method: 'UPDATE', data: {
                        quantity: batch.quantity - remainingToShip,
                        updated_at: now
                    }, match: { id: batch.id } });
                    remainingToShip = 0;
                }
            }
        }

        const shippedMap = new Map<string, number>();
        existingShipmentSnapshot.items.forEach((row) => {
            const key = buildOrderShipmentItemKey(row.sku, row.variant_suffix, row.size_info, row.cord_color, row.enamel_color, row.line_id);
            shippedMap.set(key, (shippedMap.get(key) || 0) + row.quantity);
        });
        shipmentItems.forEach((row) => {
            const key = buildOrderShipmentItemKey(row.sku, row.variant_suffix, row.size_info, row.cord_color, row.enamel_color, row.line_id);
            shippedMap.set(key, (shippedMap.get(key) || 0) + row.quantity);
        });

        let hasRemaining = false;
        const orderItemsForRemainingCheck = Array.isArray(orderSnapshot.items) ? orderSnapshot.items : params.orderItems;
        for (const orderItem of orderItemsForRemainingCheck) {
            const key = buildOrderShipmentItemKey(orderItem.sku, orderItem.variant_suffix, orderItem.size_info, orderItem.cord_color, orderItem.enamel_color, orderItem.line_id);
            const shipped = shippedMap.get(key) || 0;
            if (shipped < orderItem.quantity) {
                hasRemaining = true;
                break;
            }
        }

        // Never auto-create follow-up delivery plans or reminders after a partial
        // shipment. Remaining items stay unscheduled until assigned manually in Ημερολόγιο.

        // Online: one Postgres transaction (row locks + server-side ready-stock check)
        if (!isLocalMode && navigator.onLine) {
            const { data, error } = await supabase.rpc('create_partial_shipment_v2', {
                p_order_id: params.orderId,
                p_shipped_by: params.shippedBy,
                p_items: buildPartialShipmentRpcItems(effectiveItems),
                p_delivery_plan_id: params.deliveryPlanId || null,
                p_notes: params.notes || null,
                p_next_plan: null,
                p_next_reminders: [],
                p_idempotency_key: `shipment:${shipmentId}`,
            });
            if (error) {
                throw new Error(getGreekOperationalErrorMessage(
                    error,
                    'Η αποστολή δεν ολοκληρώθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή σε απόθεμα, παραγωγή ή παραγγελία. Ελέγξτε τις έτοιμες ποσότητες και δοκιμάστε ξανά.',
                ));
            }
            return mapRpcPartialShipmentResult((data || {}) as Record<string, unknown>);
        }

        const newStatus = hasRemaining ? OrderStatus.PartiallyDelivered : OrderStatus.Delivered;
        try {
            await commitMutation('order_shipments', 'INSERT', shipment, { noSelect: true });
            if (shipmentItems.length > 0) {
                await commitMutation('order_shipment_items', 'INSERT', shipmentItems, { noSelect: true });
            }
            if (batchMutations.length > 0) {
                await Promise.all(
                    batchMutations.map((mutation) =>
                        commitMutation('production_batches', mutation.method, mutation.data, { match: mutation.match, noSelect: true })
                    )
                );
            }
            await commitMutation('orders', 'UPDATE', { status: newStatus }, { match: { id: params.orderId }, noSelect: true });
        } catch (err) {
            await commitMutation('order_shipment_items', 'DELETE', null, { match: { shipment_id: shipmentId } });
            await commitMutation('order_shipments', 'DELETE', null, { match: { id: shipmentId } });
            throw err;
        }

        if (params.deliveryPlanId) {
            await commitMutation('order_delivery_plans', 'UPDATE', {
                plan_status: 'completed',
                completed_at: now,
                updated_at: now
            }, { match: { id: params.deliveryPlanId }, noSelect: true });
            await commitMutation('order_delivery_reminders', 'UPDATE', {
                completed_at: now,
                updated_at: now
            }, { match: { plan_id: params.deliveryPlanId }, noSelect: true });
        }

        if (!hasRemaining) {
            await commitMutation('production_batches', 'DELETE', null, { match: { order_id: params.orderId } });
        }

        return shipment;
    },

    revertPartialShipment: async (params: {
        shipmentId: string;
        orderId: string;
        revertedBy: string;
    }): Promise<void> => {
        if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) {
            throw new Error('Η αναίρεση αποστολής δεν καταχωρίστηκε. Οι κινήσεις αποθέματος απαιτούν ενεργή σύνδεση. Δεν πραγματοποιήθηκε καμία μεταβολή. Συνδεθείτε και δοκιμάστε ξανά.');
        }
        const now = new Date().toISOString();

        const snapshot = await getOrderShipmentsSnapshot(params.orderId);
        const allOrderShipments = snapshot.shipments.sort((a, b) => b.shipment_number - a.shipment_number);
        const targetShipment = allOrderShipments.find((s) => s.id === params.shipmentId);
        if (!targetShipment) throw new Error('Η αποστολή δεν βρέθηκε.');

        const shipmentItems = snapshot.items.filter((i) => i.shipment_id === params.shipmentId);
        const itemCount = shipmentItems.reduce((sum, i) => sum + i.quantity, 0);

        if (!isLocalMode && navigator.onLine) {
            const { error } = await supabase.rpc('revert_partial_shipment_v2', {
                p_order_id: params.orderId,
                p_shipment_id: params.shipmentId,
                p_idempotency_key: `shipment-revert:${params.shipmentId}`,
            });
            if (error) {
                throw new Error(getGreekOperationalErrorMessage(
                    error,
                    'Η αναίρεση αποστολής δεν ολοκληρώθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή σε απόθεμα, παραγωγή ή παραγγελία. Ελέγξτε ότι πρόκειται για την τελευταία αποστολή και δοκιμάστε ξανά.',
                ));
            }
            await api.logAction(params.revertedBy, 'Αναίρεση Μερικής Αποστολής', {
                orderId: params.orderId,
                shipmentId: params.shipmentId,
                shipmentNumber: targetShipment.shipment_number,
                itemCount,
            });
            return;
        }

        const latestShipment = allOrderShipments[0];
        if (latestShipment.id !== params.shipmentId) {
            throw new Error('Μπορείτε να αναιρέσετε μόνο την τελευταία αποστολή.');
        }

        const local = await offlineDb.getTable('production_batches');
        const existingBatches = (local || []).filter((b: ProductionBatch) => b.order_id === params.orderId);

        const { inserts: batchesToRestore, updates: batchRestoreUpdates } = planShipmentBatchRestores(
            shipmentItems,
            existingBatches,
            params.orderId,
            now,
        );

        for (const update of batchRestoreUpdates) {
            await commitMutation('production_batches', 'UPDATE', {
                quantity: update.quantity,
                current_stage: update.current_stage,
                updated_at: update.updated_at,
            }, { match: { id: update.id }, noSelect: true });
        }
        if (batchesToRestore.length > 0) {
            await commitMutation('production_batches', 'INSERT', batchesToRestore, { noSelect: true });
            await safeMutate(
                'batch_stage_history',
                'INSERT',
                batchesToRestore.map((batch) => buildInitialBatchHistoryEntry(batch)),
                { noSelect: true }
            );
        }

        await commitMutation('order_shipment_items', 'DELETE', null, { match: { shipment_id: params.shipmentId } });
        await commitMutation('order_shipments', 'DELETE', null, { match: { id: params.shipmentId } });

        const remainingShipments = allOrderShipments.filter((s) => s.id !== params.shipmentId);
        const newStatus = remainingShipments.length > 0 ? OrderStatus.PartiallyDelivered : OrderStatus.InProduction;
        await commitMutation('orders', 'UPDATE', { status: newStatus }, { match: { id: params.orderId }, noSelect: true });

        const allPlans = (await fetchFullTable('order_delivery_plans') as OrderDeliveryPlan[])
            .filter((p) => p.order_id === params.orderId);
        const autoCreatedPlan = allPlans.find(
            (p) =>
                p.plan_status === 'active' &&
                p.internal_notes?.includes(`Αυτόματο πλάνο για υπόλοιπο παραγγελίας μετά από αποστολή #${targetShipment.shipment_number}`)
        );
        if (autoCreatedPlan) {
            await commitMutation('order_delivery_plans', 'UPDATE', {
                plan_status: 'cancelled',
                cancelled_at: now,
                updated_at: now,
            }, { match: { id: autoCreatedPlan.id }, noSelect: true });
        }

        if (targetShipment.delivery_plan_id) {
            await commitMutation('order_delivery_plans', 'UPDATE', {
                plan_status: 'active',
                completed_at: null,
                updated_at: now,
            }, { match: { id: targetShipment.delivery_plan_id }, noSelect: true });
            await commitMutation('order_delivery_reminders', 'UPDATE', {
                completed_at: null,
                completion_note: null,
                completed_by: null,
                updated_at: now,
            }, { match: { plan_id: targetShipment.delivery_plan_id } });
        }

        await api.logAction(params.revertedBy, 'Αναίρεση Μερικής Αποστολής', {
            orderId: params.orderId,
            shipmentId: params.shipmentId,
            shipmentNumber: targetShipment.shipment_number,
            itemCount,
        });
    },

    // NEW: Modified updateOrder to check for production batch sync
    updateOrder: async (o: Order, isNewPart?: boolean): Promise<void> => {
        const normalizedOrder = { ...o, items: assignMissingOrderLineIds(o.items) };
        const { inventoryRepository } = await import('../features/inventory/repository');
        await inventoryRepository.saveOrderAndReserve(normalizedOrder);

        const reconcileIsNewPart = isNewPart ?? (
            orderNeedsProductionEditDialog(normalizedOrder.status) ? false : undefined
        );
        await api.reconcileOrderBatches(normalizedOrder, reconcileIsNewPart);
    },

    deleteOrder: async (id: string): Promise<void> => {
        const { inventoryRepository } = await import('../features/inventory/repository');
        await inventoryRepository.deleteOrder(id);
    },

    updateBatchStage: async (id: string, stage: ProductionStage, userName?: string, pendingDispatch?: boolean): Promise<void> => {
        const now = new Date().toISOString();
        const currentBatch = await getBatchSnapshot(id);
        if (!currentBatch) {
            throw new Error('Η παρτίδα δεν βρέθηκε.');
        }
        if (!canMoveBatchToStageHelper(currentBatch, stage)) {
            throw new Error('Η παρτίδα δεν μπορεί να μετακινηθεί στο επιλεγμένο στάδιο.');
        }

        const updatePayload: Record<string, any> = { current_stage: stage, updated_at: now };
        if (
            stage === ProductionStage.Assembly
            && !isSpecialCreationSku(currentBatch.sku)
            && requiresAssemblyStage(currentBatch.sku)
        ) {
            updatePayload.requires_assembly = true;
        }
        // Auto-flag pending_dispatch when entering Polishing (Τεχνίτης)
        if (stage === ProductionStage.Polishing) {
            updatePayload.pending_dispatch = pendingDispatch ?? true;
        }
        // Clear pending_dispatch when leaving Polishing
        if (currentBatch.current_stage === ProductionStage.Polishing && stage !== ProductionStage.Polishing) {
            updatePayload.pending_dispatch = false;
        }

        await commitMutation('production_batches', 'UPDATE', updatePayload, { match: { id } });
        await insertBatchStageHistory({
            id: crypto.randomUUID(),
            batch_id: id,
            from_stage: currentBatch?.current_stage || null,
            to_stage: stage,
            moved_by: userName || 'Σύστημα',
            moved_at: now
        });
        await syncOrderStatusAfterBatchChange(currentBatch?.order_id);
    },
    bulkUpdateBatchStages: async (batchIds: string[], stage: ProductionStage, userName?: string, pendingDispatch?: boolean): Promise<BulkBatchStageUpdateSummary> => {
        const uniqueIds = Array.from(new Set(batchIds.filter(Boolean)));
        if (uniqueIds.length === 0) {
            return { movedCount: 0, skippedCount: 0, impactedOrderIds: [] };
        }

        const now = new Date().toISOString();
        const selectedBatches = await fetchBatchesByIds(uniqueIds);

        const movableBatches = selectedBatches.filter((batch) => canMoveBatchToStageHelper(batch, stage));
        if (movableBatches.length === 0) {
            return {
                movedCount: 0,
                skippedCount: uniqueIds.length,
                impactedOrderIds: []
            };
        }

        const impactedOrderIds = Array.from(new Set(movableBatches.map((batch) => batch.order_id).filter(Boolean))) as string[];

        await Promise.all(movableBatches.map((batch) =>
            commitMutation(
                'production_batches',
                'UPDATE',
                {
                    current_stage: stage,
                    updated_at: now,
                    ...(stage === ProductionStage.Assembly && !isSpecialCreationSku(batch.sku) && requiresAssemblyStage(batch.sku)
                        ? { requires_assembly: true } : {}),
                    // Auto-flag pending_dispatch when entering Polishing
                    ...(stage === ProductionStage.Polishing ? { pending_dispatch: pendingDispatch ?? true } : {}),
                    // Clear pending_dispatch when leaving Polishing
                    ...(batch.current_stage === ProductionStage.Polishing && stage !== ProductionStage.Polishing ? { pending_dispatch: false } : {}),
                },
                { match: { id: batch.id } }
            )
        ));

        await safeMutate(
            'batch_stage_history',
            'INSERT',
            movableBatches.map((batch) => ({
                id: crypto.randomUUID(),
                batch_id: batch.id,
                from_stage: batch.current_stage || null,
                to_stage: stage,
                moved_by: userName || 'Σύστημα',
                moved_at: now,
                notes: null
            })),
            { noSelect: true }
        );

        await Promise.all(impactedOrderIds.map((orderId) => syncOrderStatusAfterBatchChange(orderId)));

        return {
            movedCount: movableBatches.length,
            skippedCount: uniqueIds.length - movableBatches.length,
            impactedOrderIds
        };
    },
    deleteProductionBatch: async (id: string): Promise<void> => {
        const batch = await getBatchSnapshot(id);
        if (!batch) return;

        await deleteProductionBatchWithInventory(id);
        await syncOrderStatusAfterBatchChange(batch.order_id);
    },

    deleteProductionBatchFromOrder: async (batchId: string, plannedOrder: Order): Promise<Order> => {
        const savedOrder = await deleteProductionBatchFromOrderWithInventory(batchId, plannedOrder);
        await syncOrderStatusAfterBatchChange(plannedOrder.id);
        return savedOrder;
    },

    // Batch History
    getBatchHistory: async (batchId: string): Promise<BatchStageHistoryEntry[]> => {
        const history = await fetchRowsByFilter(
            'batch_stage_history',
            '*',
            (query) => query.eq('batch_id', batchId),
            {
                order: (query) => query.order('moved_at', { ascending: true }),
                localFilter: (row) => row.batch_id === batchId,
            },
        ) as BatchStageHistoryEntry[];
        return history.sort((a, b) => new Date(a.moved_at).getTime() - new Date(b.moved_at).getTime());
    },

    logBatchHistory: async (batchId: string, fromStage: ProductionStage | null, toStage: ProductionStage, userName: string, notes?: string): Promise<void> => {
        await insertBatchStageHistory({
            id: crypto.randomUUID(),
            batch_id: batchId,
            from_stage: fromStage,
            to_stage: toStage,
            moved_by: userName,
            moved_at: new Date().toISOString(),
            notes: notes ?? null
        });
    },

    // NEW: Toggle Hold Status
    toggleBatchHold: async (id: string, isHeld: boolean, reason?: string): Promise<void> => {
        await commitMutation('production_batches', 'UPDATE', {
            on_hold: isHeld,
            on_hold_reason: reason || null,
            updated_at: new Date().toISOString()
        }, { match: { id } });
    },

    // Mark batches as dispatched to technician (pending_dispatch = false)
    markBatchesDispatched: async (batchIds: string[], userName?: string): Promise<number> => {
        const uniqueIds = Array.from(new Set(batchIds.filter(Boolean)));
        if (uniqueIds.length === 0) return 0;

        const now = new Date().toISOString();
        await Promise.all(uniqueIds.map((id) =>
            commitMutation('production_batches', 'UPDATE', {
                pending_dispatch: false,
                updated_at: now,
            }, { match: { id }, noSelect: true })
        ));

        // Log history entries for audit trail
        await safeMutate(
            'batch_stage_history',
            'INSERT',
            uniqueIds.map((id) => ({
                id: crypto.randomUUID(),
                batch_id: id,
                from_stage: ProductionStage.Polishing,
                to_stage: ProductionStage.Polishing,
                moved_by: userName || 'Σύστημα',
                moved_at: now,
                notes: 'Αποστολή στον Τεχνίτη'
            })),
            { noSelect: true }
        );

        return uniqueIds.length;
    },

    // Recall batches back to pending dispatch (pending_dispatch = true)
    markBatchesPendingDispatch: async (batchIds: string[], userName?: string): Promise<number> => {
        const uniqueIds = Array.from(new Set(batchIds.filter(Boolean)));
        if (uniqueIds.length === 0) return 0;

        const now = new Date().toISOString();
        await Promise.all(uniqueIds.map((id) =>
            commitMutation('production_batches', 'UPDATE', {
                pending_dispatch: true,
                updated_at: now,
            }, { match: { id }, noSelect: true })
        ));

        // Log history entries for audit trail
        await safeMutate(
            'batch_stage_history',
            'INSERT',
            uniqueIds.map((id) => ({
                id: crypto.randomUUID(),
                batch_id: id,
                from_stage: ProductionStage.Polishing,
                to_stage: ProductionStage.Polishing,
                moved_by: userName || 'Σύστημα',
                moved_at: now,
                notes: 'Επιστροφή σε Αναμονή Αποστολής'
            })),
            { noSelect: true }
        );

        return uniqueIds.length;
    },

    reopenCompletedOrderToReady: async (id: string, userName?: string): Promise<void> => {
        const order = await getOrderSnapshot(id);
        if (!order) throw new Error('Η παραγγελία δεν βρέθηκε.');
        if (order.status !== OrderStatus.Delivered) {
            throw new Error('Η επαναφορά σε Έτοιμα επιτρέπεται μόνο σε παραγγελία που έχει σημειωθεί ως Παραδόθηκε.');
        }

        const shipmentSnapshot = await getOrderShipmentsSnapshot(id);
        if (shipmentSnapshot.shipments.length > 0) {
            throw new Error('Η παραγγελία έχει καταχωρημένες αποστολές. Χρησιμοποιήστε την αναίρεση αποστολής για να μη χαλάσει το ιστορικό.');
        }
        if (!order.items || order.items.length === 0) {
            throw new Error('Δεν υπάρχουν τεμάχια στην παραγγελία για επαναφορά.');
        }

        const [allProducts, allMaterials] = await Promise.all([
            getCachedProducts().then((cached) => cached ?? api.getProducts()),
            getCachedMaterials().then((cached) => cached ?? api.getMaterials()),
        ]);
        const productsBySku = new Map(allProducts.map((product) => [product.sku, product]));
        const materialsById = new Map(allMaterials.map((material) => [material.id, material]));
        const now = new Date().toISOString();

        const batches: any[] = order.items
            .filter((item) => (item.quantity || 0) > 0)
            .map((item) => {
                const product = isSpecialCreationSku(item.sku) ? null : productsBySku.get(item.sku);
                const suffix = item.variant_suffix || '';
                const stone = product ? getVariantComponents(suffix, product.gender).stone : null;
                const hasZirconsFromSuffix = variantStoneNeedsSetting(stone?.code, suffix, product, (id) => materialsById.get(id));
                const hasZirconsFromRecipe = !!product?.recipe.some((recipeItem: any) => {
                    if (recipeItem.type !== 'raw') return false;
                    const material = materialsById.get(recipeItem.id);
                    return material?.type === MaterialType.Stone && ZIRCON_CODES.some((code) => material.name.includes(code));
                });

                return {
                    id: crypto.randomUUID(),
                    order_id: order.id,
                    sku: item.sku,
                    variant_suffix: item.variant_suffix || null,
                    quantity: item.quantity,
                    current_stage: ProductionStage.Ready,
                    created_at: now,
                    updated_at: now,
                    priority: 'Normal',
                    type: 'Νέα',
                    notes: item.notes || null,
                    requires_setting: hasZirconsFromSuffix || hasZirconsFromRecipe || requiresSettingStage(item.sku),
                    requires_assembly: !isSpecialCreationSku(item.sku) && requiresAssemblyStage(item.sku),
                    size_info: item.size_info || null,
                    cord_color: item.cord_color || null,
                    enamel_color: item.enamel_color || null,
                    line_id: item.line_id ?? null,
                    workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
                };
            });

        await commitMutation('production_batches', 'DELETE', null, { match: { order_id: id }, noSelect: true });
        await commitMutation('orders', 'UPDATE', { status: OrderStatus.Ready }, { match: { id }, noSelect: true });
        await commitMutation('order_delivery_plans', 'UPDATE', {
            plan_status: 'active',
            completed_at: null,
            cancelled_at: null,
            updated_at: now,
            updated_by: userName || null,
        }, { match: { order_id: id }, noSelect: true });

        if (batches.length > 0) {
            await commitMutation('production_batches', 'INSERT', batches, { noSelect: true });
            await safeMutate(
                'batch_stage_history',
                'INSERT',
                batches.map((batch) => ({
                    id: crypto.randomUUID(),
                    batch_id: batch.id,
                    from_stage: null,
                    to_stage: ProductionStage.Ready,
                    moved_by: userName || 'Σύστημα',
                    moved_at: now,
                    notes: 'Επαναφορά ολοκληρωμένης παραγγελίας σε Έτοιμα'
                })),
                { noSelect: true }
            );
        }
    },

    updateOrderStatus: async (id: string, status: OrderStatus): Promise<void> => {
        const { inventoryRepository } = await import('../features/inventory/repository');
        await inventoryRepository.setOrderStatus(id, status);
        if (status === OrderStatus.Delivered || status === OrderStatus.Cancelled) {
            const now = new Date().toISOString();
            const planUpdate: Record<string, any> = {
                plan_status: syncPlanStatusWithOrder(status),
                updated_at: now
            };
            if (status === OrderStatus.Delivered) planUpdate.completed_at = now;
            if (status === OrderStatus.Cancelled) planUpdate.cancelled_at = now;
            await commitMutation('order_delivery_plans', 'UPDATE', planUpdate, { match: { order_id: id }, noSelect: true });
        }
        // PartiallyDelivered must NOT delete batches — remaining items are still in production
        if (status === OrderStatus.Delivered || status === OrderStatus.Cancelled || status === OrderStatus.Pending) {
            await commitMutation('production_batches', 'DELETE', null, { match: { order_id: id } });
        }
    },

    setProductCollections: async (sku: string, collectionIds: number[]): Promise<void> => {
        await commitMutation('product_collections', 'DELETE', null, { match: { product_sku: sku } });
        if (collectionIds.length > 0) {
            const inserts = collectionIds.map(id => ({ product_sku: sku, collection_id: id }));
            await commitMutation('product_collections', 'INSERT', inserts);
        }
    },

    /**
     * Replace the members of one set (Συνδεδεμένα Προϊόντα). `groupId` null creates a new set.
     * Fewer than two distinct SKUs removes the set entirely. Returns the set id, or null when removed.
     */
    saveProductLinkGroup: async (groupId: string | null, skus: string[]): Promise<string | null> => {
        const members = Array.from(new Set(skus.map((sku) => sku.trim()).filter(Boolean)));
        const id = groupId || crypto.randomUUID();
        if (groupId) {
            const { error } = await commitMutation('product_link_members', 'DELETE', null, { match: { group_id: groupId } });
            if (error) throw error;
        }
        if (members.length < 2) return null;
        const { error } = await commitMutation(
            'product_link_members',
            'INSERT',
            members.map((product_sku, position) => ({ group_id: id, product_sku, position })),
        );
        if (error) throw error;
        return id;
    },

    deleteProductLinkGroup: async (groupId: string): Promise<void> => {
        const { error } = await commitMutation('product_link_members', 'DELETE', null, { match: { group_id: groupId } });
        if (error) throw error;
    },

    addProductsToCollection: async (items: { product_sku: string, collection_id: number }[]): Promise<void> => {
        if (items.length === 0) return;
        await commitMutation('product_collections', 'UPSERT', items, {
            onConflict: 'product_sku, collection_id',
            ignoreDuplicates: true
        });
    },

    createPriceSnapshot: async (notes: string, products: Product[]): Promise<void> => {
        if (isLocalMode) return;
        const items: any[] = [];
        products.forEach(p => {
            if (p.is_component) return;
            if (p.variants?.length) {
                p.variants.forEach(v => { items.push({ product_sku: p.sku, variant_suffix: v.suffix, price: v.selling_price || 0 }); });
            } else {
                items.push({ product_sku: p.sku, variant_suffix: null, price: p.selling_price || 0 });
            }
        });

        // A snapshot without its item rows cannot be restored, so it is never queued offline.
        if (!navigator.onLine) throw new Error('Το αντίγραφο τιμών απαιτεί ενεργή σύνδεση.');

        const { error } = await supabase.rpc('create_price_snapshot_v2', { p_notes: notes, p_items: items });
        if (error) throw error;
    },

    deletePriceSnapshot: async (id: string): Promise<void> => {
        await commitMutation('price_snapshot_items', 'DELETE', null, { match: { snapshot_id: id } });
        await commitMutation('price_snapshots', 'DELETE', null, { match: { id } });
    },

    revertToPriceSnapshot: async (id: string): Promise<void> => {
        // Reads every page: a plain select stops at 1.000 rows and would restore only part of the catalogue.
        const items = await api.getPriceSnapshotItems(id);
        if (items.length === 0) throw new Error('Το αντίγραφο δεν περιέχει τιμές.');
        for (let offset = 0; offset < items.length; offset += 20) {
            await Promise.all(items.slice(offset, offset + 20).map((item) => (item.variant_suffix
                ? commitMutation('product_variants', 'UPDATE', { selling_price: item.price }, { match: { product_sku: item.product_sku, suffix: item.variant_suffix }, noSelect: true })
                : commitMutation('products', 'UPDATE', { selling_price: item.price }, { match: { sku: item.product_sku }, noSelect: true }))));
        }
    },

    // NEW: Bulletproof Reconciliation Function
    // This function handles additions, quantity reductions, and item removals for orders already in production.
    // isNewPart=true  → new batches get a fresh timestamp (appear as a separate part in history)
    // isNewPart=false → new batches inherit the earliest existing batch timestamp (stay in same group)
    // isNewPart=undefined → fresh timestamp (legacy / called without user choice)
    reconcileOrderBatches: async (
        order: Order,
        isNewPart?: boolean,
        deps?: { products?: Product[]; materials?: Material[] },
    ): Promise<void> => {
        // 1. Fetch existing batches
        let existingBatches: ProductionBatch[] = [];
        if (isLocalMode) {
            const local = await offlineDb.getTable('production_batches');
            existingBatches = (local?.filter((b) => b.order_id === order.id) || []) as ProductionBatch[];
        } else {
            const { data, error } = await supabase.from('production_batches').select('*').eq('order_id', order.id);
            // Treating a failed read as "no batches" would recreate the whole order in production.
            if (error) throw toMutationError(error, 'production_batches');
            existingBatches = (data || []) as ProductionBatch[];
        }

        if (
            existingBatches.length === 0
            && order.status !== OrderStatus.InProduction
            && order.status !== OrderStatus.Ready
            && order.status !== OrderStatus.PartiallyDelivered
        ) {
            return;
        }

        const allProducts = deps?.products ?? (await getCachedProducts()) ?? await api.getProducts();
        const allMaterials = deps?.materials ?? (await getCachedMaterials()) ?? await api.getMaterials();

        // 2. Bind stable line_id values between order rows and legacy batches.
        const lineBinding = bindProductionLineIds(order.items, existingBatches);
        let workingOrder = order;
        if (
            lineBinding.batchLineIdUpdates.length > 0 ||
            lineBinding.items.some((item, index) => item.line_id !== order.items[index]?.line_id)
        ) {
            workingOrder = { ...order, items: lineBinding.items };
            await commitMutation('orders', 'UPDATE', { items: lineBinding.items }, { match: { id: order.id }, noSelect: true });
            if (lineBinding.batchLineIdUpdates.length > 0) {
                const now = new Date().toISOString();
                await Promise.all(
                    lineBinding.batchLineIdUpdates.map((update) =>
                        commitMutation('production_batches', 'UPDATE', { line_id: update.line_id, updated_at: now }, { match: { id: update.batchId }, noSelect: true })
                    ),
                );
                existingBatches = existingBatches.map((batch) => {
                    const update = lineBinding.batchLineIdUpdates.find((entry) => entry.batchId === batch.id);
                    return update ? { ...batch, line_id: update.line_id } : batch;
                });
            }
        }

        // 3. For PartiallyDelivered orders, subtract already-shipped quantities from demand.
        let shippedByDemandKey: Record<string, number> = {};
        if (workingOrder.status === OrderStatus.PartiallyDelivered) {
            const shipmentSnapshot = await getOrderShipmentsSnapshot(workingOrder.id);
            shippedByDemandKey = buildShippedByDemandKey(workingOrder.items, shipmentSnapshot.items);
        }

        // 4. Morph existing batches when catalog identity changes on the same logical line.
        // Skip morphing when the user explicitly chose "Νέο Τμήμα" — they want a separate batch group.
        const lineIdMorphs = isNewPart === true
            ? []
            : planLineIdIdentityMorphs(workingOrder.items, existingBatches);
        const batchesForSubstitution = existingBatches.filter(
            (batch) => !lineIdMorphs.some((morph) => morph.batchId === batch.id),
        );
        const substitutionMorphs = isNewPart === true
            ? []
            : planSameSkuIdentitySubstitutions(
                workingOrder.items,
                batchesForSubstitution,
                shippedByDemandKey,
            );
        const morphedBatchIds = new Set([
            ...lineIdMorphs.map((morph) => morph.batchId),
            ...substitutionMorphs.flatMap((morph) => morph.batchIds),
        ]);

        if (lineIdMorphs.length > 0 || substitutionMorphs.length > 0) {
            await Promise.all([
                ...lineIdMorphs.map((morph) => {
                    const product = allProducts.find((entry) => entry.sku === morph.item.sku);
                    const payload = buildBatchIdentityPayloadFromOrderItem(morph.item, product, allMaterials);
                    return commitMutation('production_batches', 'UPDATE', payload, { match: { id: morph.batchId }, noSelect: true });
                }),
                ...substitutionMorphs.flatMap((morph) => {
                    const product = allProducts.find((entry) => entry.sku === morph.item.sku);
                    const payload = buildBatchIdentityPayloadFromOrderItem(morph.item, product, allMaterials);
                    return morph.batchIds.map((batchId) =>
                        commitMutation('production_batches', 'UPDATE', payload, { match: { id: batchId }, noSelect: true })
                    );
                }),
            ]);
            existingBatches = existingBatches.map((batch) => {
                const lineMorph = lineIdMorphs.find((morph) => morph.batchId === batch.id);
                if (lineMorph) {
                    const product = allProducts.find((entry) => entry.sku === lineMorph.item.sku);
                    return { ...batch, ...buildBatchIdentityPayloadFromOrderItem(lineMorph.item, product, allMaterials) } as ProductionBatch;
                }
                const substitution = substitutionMorphs.find((morph) => morph.batchIds.includes(batch.id));
                if (substitution) {
                    const product = allProducts.find((entry) => entry.sku === substitution.item.sku);
                    return { ...batch, ...buildBatchIdentityPayloadFromOrderItem(substitution.item, product, allMaterials) } as ProductionBatch;
                }
                return batch;
            });
        }

        const batchesForReconcile = existingBatches;
        const naturalKeyDemandCount = buildNaturalKeyDemandCount(workingOrder.items);
        const keyOptions = { naturalKeyDemandCount };

        const demandMap: Record<string, { qty: number; item: ReconcileCatalogItem }> = {};
        for (const item of workingOrder.items) {
            const key = demandKeyForItem(item, keyOptions);
            if (!demandMap[key]) demandMap[key] = { qty: 0, item };
            demandMap[key].qty += item.quantity;
        }
        for (const key of Object.keys(shippedByDemandKey)) {
            if (demandMap[key]) {
                demandMap[key].qty = Math.max(0, demandMap[key].qty - shippedByDemandKey[key]);
            }
        }

        const supplyMap: Record<string, ProductionBatch[]> = {};
        for (const batch of batchesForReconcile) {
            const key = supplyKeyForBatch(batch, keyOptions);
            if (!supplyMap[key]) supplyMap[key] = [];
            supplyMap[key].push(batch);
        }

        const batchCreatedAt = (isNewPart === false && existingBatches.length > 0)
            ? existingBatches.reduce(
                (earliest, batch) => (batch.created_at < earliest ? batch.created_at : earliest),
                existingBatches[0].created_at as string,
            )
            : new Date().toISOString();

        const allKeys = new Set([...Object.keys(demandMap), ...Object.keys(supplyMap)]);
        const batchesToInsert: Record<string, unknown>[] = [];
        const batchIdsToDelete: string[] = [];
        const batchUpdates: {
            id: string;
            quantity: number;
            updated_at: string;
            notes?: string | null;
            size_info?: string | null;
            cord_color?: string | null;
            enamel_color?: string | null;
            line_id?: string | null;
        }[] = [];
        const batchMetadataUpdates: {
            id: string;
            notes: string | null;
            size_info: string | null;
            cord_color: string | null;
            enamel_color: string | null;
            line_id: string | null;
            updated_at: string;
        }[] = [];

        for (const key of allKeys) {
            const targetQty = demandMap[key]?.qty || 0;
            const existingList = supplyMap[key] || [];
            const currentQty = existingList.reduce((sum, batch) => sum + batch.quantity, 0);
            const demandItem = demandMap[key]?.item;

            if (targetQty > currentQty) {
                const diff = targetQty - currentQty;
                const product = allProducts.find((entry) => entry.sku === demandItem.sku);
                const insertRow = buildBatchInsertFromOrderItem(
                    workingOrder.id,
                    demandItem,
                    diff,
                    product,
                    allMaterials,
                    batchCreatedAt,
                );
                if (insertRow) batchesToInsert.push(insertRow);
            } else if (currentQty > targetQty) {
                let surplus = currentQty - targetQty;
                const sortedSupply = [...existingList].sort((a, b) => {
                    const stages = Object.values(ProductionStage);
                    return stages.indexOf(a.current_stage) - stages.indexOf(b.current_stage);
                });

                for (const batch of sortedSupply) {
                    if (surplus <= 0) break;
                    if (batch.quantity <= surplus) {
                        batchIdsToDelete.push(batch.id);
                        surplus -= batch.quantity;
                    } else {
                        const now = new Date().toISOString();
                        batchUpdates.push({
                            id: batch.id,
                            quantity: batch.quantity - surplus,
                            updated_at: now,
                            notes: demandItem ? (demandItem.notes != null ? demandItem.notes : (batch.notes ?? null)) : undefined,
                            size_info: demandItem ? (demandItem.size_info ?? null) : undefined,
                            cord_color: demandItem ? (demandItem.cord_color ?? null) : undefined,
                            enamel_color: demandItem ? (demandItem.enamel_color ?? null) : undefined,
                            line_id: demandItem ? (demandItem.line_id ?? null) : undefined,
                        });
                        surplus = 0;
                    }
                }
            }

            if (targetQty === currentQty && demandItem && existingList.length > 0) {
                const now = new Date().toISOString();
                const size_info = demandItem.size_info ?? null;
                const cord_color = demandItem.cord_color ?? null;
                const enamel_color = demandItem.enamel_color ?? null;
                const line_id = demandItem.line_id ?? null;
                for (const batch of existingList) {
                    const notes = demandItem.notes != null ? demandItem.notes : (batch.notes ?? null);
                    batchMetadataUpdates.push({ id: batch.id, notes, size_info, cord_color, enamel_color, line_id, updated_at: now });
                }
            }
        }

        let changed = lineBinding.batchLineIdUpdates.length > 0 || morphedBatchIds.size > 0;

        if (batchIdsToDelete.length > 0) {
            changed = true;
            await Promise.all(batchIdsToDelete.map((id) => deleteProductionBatchWithInventory(id)));
        }

        if (batchUpdates.length > 0) {
            changed = true;
            await Promise.all(batchUpdates.map((update) => {
                const payload: Record<string, unknown> = { quantity: update.quantity, updated_at: update.updated_at };
                if (update.notes !== undefined) payload.notes = update.notes;
                if (update.size_info !== undefined) payload.size_info = update.size_info;
                if (update.cord_color !== undefined) payload.cord_color = update.cord_color;
                if (update.enamel_color !== undefined) payload.enamel_color = update.enamel_color;
                if (update.line_id !== undefined) payload.line_id = update.line_id;
                return commitMutation('production_batches', 'UPDATE', payload, { match: { id: update.id }, noSelect: true });
            }));
        }

        if (batchMetadataUpdates.length > 0) {
            changed = true;
            await Promise.all(batchMetadataUpdates.map((update) =>
                commitMutation(
                    'production_batches',
                    'UPDATE',
                    {
                        notes: update.notes,
                        size_info: update.size_info,
                        cord_color: update.cord_color,
                        enamel_color: update.enamel_color,
                        line_id: update.line_id,
                        updated_at: update.updated_at,
                    },
                    { match: { id: update.id }, noSelect: true },
                )
            ));
        }

        if (batchesToInsert.length > 0) {
            changed = true;
            await commitMutation('production_batches', 'INSERT', batchesToInsert);
            await safeMutate(
                'batch_stage_history',
                'INSERT',
                batchesToInsert.map((batch) => buildInitialBatchHistoryEntry(batch as unknown as ProductionBatch)),
                { noSelect: true },
            );
        }

        if (changed) {
            await syncOrderStatusAfterBatchChange(workingOrder.id);
        }
    },

    sendOrderToProduction: async (orderId: string, allProducts: Product[], allMaterials: Material[]): Promise<void> => {
        if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) {
            throw new Error('Η αποστολή προς παραγωγή δεν καταχωρίστηκε. Απαιτείται ενεργή σύνδεση και δεν πραγματοποιήθηκε καμία μεταβολή. Συνδεθείτε και δοκιμάστε ξανά.');
        }
        let order: Order | null = null;
        try {
            const { data } = await supabase.from('orders').select('*').eq('id', orderId).single();
            order = data;
        } catch (e) {
            const localOrders = await offlineDb.getTable('orders');
            order = localOrders?.find(o => o.id === orderId) || null;
        }

        if (!order) throw new Error('Η παραγγελία δεν βρέθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή.');

        const { data: reservationRows, error: reservationError } = await supabase
            .from('inventory_reservations')
            .select('order_line_id,quantity')
            .eq('order_id', orderId)
            .eq('state', 'active');
        if (reservationError) {
            throw new Error(getGreekOperationalErrorMessage(
                reservationError,
                'Η αποστολή προς παραγωγή δεν ολοκληρώθηκε, επειδή δεν ήταν δυνατή η ανάγνωση των δεσμεύσεων αποθέματος. Δεν πραγματοποιήθηκε καμία μεταβολή.',
            ));
        }
        const reservedByLine = new Map<string, number>();
        for (const row of reservationRows || []) {
            reservedByLine.set(row.order_line_id, (reservedByLine.get(row.order_line_id) || 0) + Number(row.quantity || 0));
        }
        const itemsToSend = order.items.map((item) => ({
            sku: item.sku,
            variant: item.variant_suffix || null,
            qty: item.quantity,
            size_info: item.size_info,
            cord_color: item.cord_color,
            enamel_color: item.enamel_color,
            notes: item.notes,
            line_id: item.line_id || null,
            fulfillment_mode: item.fulfillment_mode || 'sale',
        }));
        const stockFulfilledItems = order.items.flatMap((item) => {
            const quantity = item.line_id ? Math.min(item.quantity, reservedByLine.get(item.line_id) || 0) : 0;
            return quantity > 0 ? [{
                sku: item.sku,
                variant_suffix: item.variant_suffix || null,
                qty: quantity,
                size_info: item.size_info || null,
                cord_color: item.cord_color || null,
                enamel_color: item.enamel_color || null,
                line_id: item.line_id || null,
            }] : [];
        });
        await api.sendPartialOrderToProduction(
            orderId,
            itemsToSend,
            allProducts,
            allMaterials,
            stockFulfilledItems,
        );
    },

    // NEW: PARTIAL SEND TO PRODUCTION
    sendPartialOrderToProduction: async (
        orderId: string,
        itemsToSend: { sku: string, variant: string | null, qty: number, size_info?: string, cord_color?: string | null, enamel_color?: string | null, notes?: string, line_id?: string | null, fulfillment_mode?: 'sale' | 'consignment' }[],
        allProducts: Product[],
        allMaterials: Material[],
        stockFulfilledItems?: { sku: string, variant_suffix: string | null, qty: number, size_info?: string | null, cord_color?: string | null, enamel_color?: string | null, line_id?: string | null }[]
    ): Promise<void> => {
        if (itemsToSend.length === 0) return;
        if (isLocalMode || typeof navigator === 'undefined' || !navigator.onLine) {
            throw new Error('Η αποστολή προς παραγωγή δεν καταχωρίστηκε. Απαιτείται ενεργή σύνδεση και δεν πραγματοποιήθηκε καμία μεταβολή. Συνδεθείτε και δοκιμάστε ξανά.');
        }

        // Starting another production part must not erase existing shipment
        // history from the order status. This was the source of shipped pieces
        // appearing as "unbatched" on the Orders screen.
        const shipmentSnapshot = await getOrderShipmentsSnapshot(orderId);
        const nextOrderStatus = getProductionSendOrderStatus(shipmentSnapshot.shipments.length);

        const batches: any[] = [];
        const existingBatches = await fetchBatchesByOrderId(orderId);
        const plannedItemsToSend = planNonDuplicateProductionSendItems(itemsToSend, existingBatches);
        const plannedQtyByStockKey = new Map<string, number>();
        const existingInventoryQtyByStockKey = new Map<string, number>();
        for (const batch of existingBatches) {
            if (batch.fulfillment_source !== 'inventory_reserved') continue;
            const key = buildItemIdentityKey({
                sku: batch.sku,
                variant_suffix: batch.variant_suffix,
                size_info: batch.size_info,
                cord_color: batch.cord_color as any,
                enamel_color: batch.enamel_color as any,
                line_id: batch.line_id ?? null,
            });
            existingInventoryQtyByStockKey.set(key, (existingInventoryQtyByStockKey.get(key) || 0) + batch.quantity);
        }
        for (const item of plannedItemsToSend) {
            const key = buildItemIdentityKey({
                sku: item.sku,
                variant_suffix: item.variant,
                size_info: item.size_info,
                cord_color: item.cord_color as any,
                enamel_color: item.enamel_color as any,
                line_id: item.line_id ?? null
            });
            plannedQtyByStockKey.set(key, (plannedQtyByStockKey.get(key) || 0) + item.qty);
        }
        const plannedStockFulfilledItems = (stockFulfilledItems ?? []).flatMap((item) => {
            const key = buildItemIdentityKey({
                sku: item.sku,
                variant_suffix: item.variant_suffix,
                size_info: item.size_info,
                cord_color: item.cord_color as any,
                enamel_color: item.enamel_color as any,
                line_id: item.line_id ?? null
            });
            const remaining = plannedQtyByStockKey.get(key) || 0;
            const undispatchedReservation = Math.max(0, item.qty - (existingInventoryQtyByStockKey.get(key) || 0));
            const qty = Math.min(undispatchedReservation, remaining);
            plannedQtyByStockKey.set(key, Math.max(0, remaining - qty));
            return qty > 0 ? [{ ...item, qty }] : [];
        });

        // Build stock-fulfilled lookup
        const stockMap = new Map<string, number>();
        for (const sf of plannedStockFulfilledItems) {
            const key = buildItemIdentityKey({
                sku: sf.sku,
                variant_suffix: sf.variant_suffix,
                size_info: sf.size_info,
                cord_color: sf.cord_color as any,
                enamel_color: sf.enamel_color as any,
                line_id: sf.line_id ?? null
            });
            stockMap.set(key, (stockMap.get(key) || 0) + sf.qty);
        }

        for (const item of plannedItemsToSend) {
            if (item.qty <= 0) continue;

            const stockKey = buildItemIdentityKey({
                sku: item.sku,
                variant_suffix: item.variant,
                size_info: item.size_info,
                cord_color: item.cord_color as any,
                enamel_color: item.enamel_color as any,
                line_id: item.line_id ?? null
            });
            const fromStock = stockMap.get(stockKey) || 0;
            const toProduce = item.qty - fromStock;
            const now = new Date().toISOString();

            if (isSpecialCreationSku(item.sku)) {
                if (item.qty > 0) {
                    batches.push({
                        id: crypto.randomUUID(),
                        order_id: orderId,
                        sku: item.sku,
                        variant_suffix: item.variant || null,
                        quantity: item.qty,
                        current_stage: ProductionStage.Waxing,
                        size_info: item.size_info || null,
                        cord_color: item.cord_color || null,
                        enamel_color: item.enamel_color || null,
                        notes: item.notes || null,
                        line_id: item.line_id ?? null,
                        workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
                        priority: 'Normal',
                        type: 'Νέα',
                        requires_setting: false,
                        requires_assembly: false,
                        created_at: now,
                        updated_at: now
                    });
                }
                continue;
            }

            const product = allProducts.find(p => p.sku === item.sku);
            if (!product) continue;

            const suffix = item.variant || '';
            const stone = getVariantComponents(suffix, product.gender).stone;
            const hasZirconsFromSuffix = variantStoneNeedsSetting(stone?.code, suffix, product, (id) => allMaterials.find((m) => m.id === id));
            const hasZirconsFromRecipe = product.recipe.some(r => {
                if (r.type !== 'raw') return false;
                const material = allMaterials.find(m => m.id === r.id);
                return material?.type === MaterialType.Stone && ZIRCON_CODES.some(code => material.name.includes(code));
            });
            const hasZircons = hasZirconsFromSuffix || hasZirconsFromRecipe || requiresSettingStage(item.sku);

            const normalStage = product.production_type === ProductionType.Imported ? ProductionStage.AwaitingDelivery : ProductionStage.Waxing;
            const requires_assembly = requiresAssemblyStage(item.sku);

            // Create Ready batch for stock-fulfilled quantity
            if (fromStock > 0) {
                batches.push({
                    id: crypto.randomUUID(),
                    order_id: orderId,
                    sku: item.sku,
                    variant_suffix: item.variant || null,
                    quantity: fromStock,
                    current_stage: ProductionStage.Ready,
                    size_info: item.size_info || null,
                    cord_color: item.cord_color || null,
                    enamel_color: item.enamel_color || null,
                    notes: item.notes || null,
                    line_id: item.line_id ?? null,
                    workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
                    priority: 'Normal',
                    type: 'Από Stock' as BatchType,
                    fulfillment_source: 'inventory_reserved',
                    legacy_inventory_issued: false,
                    requires_setting: hasZircons,
                    requires_assembly,
                    created_at: now,
                    updated_at: now
                });
            }

            // Create normal production batch for remaining quantity
            if (toProduce > 0) {
                batches.push({
                    id: crypto.randomUUID(),
                    order_id: orderId,
                    sku: item.sku,
                    variant_suffix: item.variant || null,
                    quantity: toProduce,
                    current_stage: normalStage,
                    size_info: item.size_info || null,
                    cord_color: item.cord_color || null,
                    enamel_color: item.enamel_color || null,
                    notes: item.notes || null,
                    line_id: item.line_id ?? null,
                    workflow_kind: item.fulfillment_mode === 'consignment' ? 'consignment' : 'order',
                    priority: 'Normal',
                    type: 'Νέα',
                    fulfillment_source: 'production',
                    legacy_inventory_issued: false,
                    requires_setting: hasZircons,
                    requires_assembly,
                    created_at: now,
                    updated_at: now
                });
            }
        }

        const { error } = await supabase.rpc('dispatch_order_to_production_inventory_v1', {
            p_order_id: orderId,
            p_batches: batches,
            p_order_status: nextOrderStatus,
            p_idempotency_key: `production-dispatch:${orderId}:${crypto.randomUUID()}`,
        });
        if (error) {
            throw new Error(getGreekOperationalErrorMessage(
                error,
                'Η αποστολή προς παραγωγή δεν ολοκληρώθηκε. Δεν δημιουργήθηκε καμία παρτίδα και η παραγγελία παρέμεινε αμετάβλητη. Ελέγξτε τις δεσμεύσεις και δοκιμάστε ξανά.',
            ));
        }
    },

    // NEW: REVERT FROM PRODUCTION
    revertOrderFromProduction: async (orderId: string): Promise<void> => {
        const shipmentSnapshot = await getOrderShipmentsSnapshot(orderId);
        if (shipmentSnapshot.shipments.length > 0) {
            throw new Error('Δεν μπορεί να γίνει πλήρης επαναφορά παραγωγής σε παραγγελία με καταχωρημένες αποστολές.');
        }

        const { error } = await supabase.rpc('revert_order_production_inventory_v1', {
            p_order_id: orderId,
            p_idempotency_key: `production-order-revert:${orderId}:${crypto.randomUUID()}`,
        });
        if (error) {
            const { toInventoryOperationError } = await import('../features/inventory');
            throw toInventoryOperationError('release-order', error);
        }
    },

    revertProductionBatch: async (batchId: string): Promise<void> => {
        const batch = await getBatchSnapshot(batchId);
        if (!batch) throw new Error('Η παρτίδα δεν βρέθηκε.');

        await deleteProductionBatchWithInventory(batchId);
        await syncOrderStatusAfterBatchChange(batch.order_id);
    },

    splitBatch: async (originalBatchId: string, originalNewQty: number, newBatchData: any, userName?: string): Promise<void> => {
        const sanitizedNew = sanitizeBatchData(newBatchData);
        const now = new Date().toISOString();
        await commitMutation('production_batches', 'UPDATE', { quantity: originalNewQty, updated_at: now }, { match: { id: originalBatchId } });
        try {
            await commitMutation('production_batches', 'INSERT', sanitizedNew);
        } catch (error) {
            await commitMutation('production_batches', 'UPDATE', { quantity: originalNewQty + Number(sanitizedNew.quantity || 0), updated_at: now }, { match: { id: originalBatchId } });
            throw error;
        }
        await insertBatchStageHistory({
            id: crypto.randomUUID(),
            batch_id: sanitizedNew.id,
            from_stage: null,
            to_stage: sanitizedNew.current_stage,
                    moved_by: userName || 'Σύστημα',
            moved_at: now,
            notes: `Διαχωρισμός από παρτίδα ${originalBatchId} (ποσότητα: ${sanitizedNew.quantity})`
        });
    },

    mergeBatches: async (targetBatchId: string, sourceBatchIds: string[], totalQty: number): Promise<void> => {
        // Update target
        await commitMutation('production_batches', 'UPDATE', { quantity: totalQty, updated_at: new Date().toISOString() }, { match: { id: targetBatchId } });
        // Delete sources
        for (const id of sourceBatchIds) {
            await commitMutation('production_batches', 'DELETE', null, { match: { id } });
        }
    },

    // Merge multiple production-history "parts" into one by reusing a single created_at timestamp.
    // This makes groupBatchesByShipment treat them all as the same shipment group.
    mergeBatchParts: async (batchIds: string[], targetCreatedAt: string): Promise<void> => {
        const now = new Date().toISOString();
        for (const id of batchIds) {
            await commitMutation(
                'production_batches',
                'UPDATE',
                { created_at: targetCreatedAt, updated_at: now },
                { match: { id } }
            );
        }
    },

    syncOfflineData: async (): Promise<SyncOfflineResult> => {
        if (isInspectionModeActive()) {
            const remainingCount = await offlineDb.getQueueCount();
            return {
                syncedCount: 0,
                failedCount: 0,
                remainingCount,
                wasQueueEmpty: remainingCount === 0,
            };
        }

        if (isLocalMode) {
            const remainingCount = await offlineDb.getQueueCount();
            return {
                syncedCount: 0,
                failedCount: 0,
                remainingCount,
                wasQueueEmpty: remainingCount === 0
            };
        }

        const queue = (await offlineDb.getQueue()).filter((item) => !inFlightQueueIds.has(item.id));
        if (queue.length === 0) {
            return {
                syncedCount: 0,
                failedCount: 0,
                remainingCount: 0,
                wasQueueEmpty: true
            };
        }
        if (!navigator.onLine) {
            return {
                syncedCount: 0,
                failedCount: 0,
                remainingCount: queue.length,
                wasQueueEmpty: false
            };
        }

        let syncedCount = 0;
        let failedCount = 0;
        const syncedTables = new Set<string>();
        // Rows this run already wrote: their newer server timestamp is our own, not another user's.
        const rowsWrittenHere = new Set<string>();
        for (const item of queue) {
            try {
                let query;
                const rawData = item.data;
                const cleanData = item.method === 'DELETE'
                    ? rawData
                    : sanitizeMutationData(item.table, rawData, { preserveLightweightItems: item.method === 'UPDATE' });
                const matchTarget = item.match || { id: rawData?.id || rawData?.sku };

                const rowKey = `${item.table}:${JSON.stringify(item.match || { id: cleanData?.id })}`;
                if (!rowsWrittenHere.has(rowKey) && ['UPDATE', 'UPSERT', 'DELETE'].includes(item.method) && cleanData && cleanData.id && cleanData.updated_at) {
                    try {
                        const { data: serverData, error: fetchErr } = await supabase.from(item.table).select('updated_at').match(item.match || { id: cleanData.id }).single();
                        if (!fetchErr && serverData && serverData.updated_at) {
                            const localTime = new Date(cleanData.updated_at).getTime();
                            const serverTime = new Date(serverData.updated_at).getTime();

                            if (serverTime > localTime + 1000) {
                                await offlineDb.dequeue(item.id);
                                window.dispatchEvent(new CustomEvent('ilios-sync-error', {
                                    detail: {
                                        message: `Διαφωνία δεδομένων στον πίνακα ${item.table}. Η αλλαγή σας απορρίφθηκε επειδή τα δεδομένα τροποποιήθηκαν από άλλον χρήστη.`
                                    }
                                }));
                                failedCount++;
                                continue;
                            }
                        }
                    } catch (e) {
                        console.warn("Ο έλεγχος σύγκρουσης παραλείφθηκε:", e);
                    }
                }

                if (item.method === 'INSERT') query = supabase.from(item.table).insert(cleanData);
                else if (item.method === 'UPDATE') query = supabase.from(item.table).update(cleanData).match(matchTarget);
                else if (item.method === 'DELETE') query = supabase.from(item.table).delete().match(matchTarget);
                else if (item.method === 'UPSERT') query = supabase.from(item.table).upsert(cleanData, { onConflict: item.onConflict, ignoreDuplicates: item.ignoreDuplicates });

                const { error } = await query!;
                if (!error) {
                    await offlineDb.dequeue(item.id);
                    syncedCount++;
                    syncedTables.add(item.table);
                    rowsWrittenHere.add(rowKey);
                } else {
                    failedCount++;
                    if (isPermanentMutationError(error, item.method)) {
                        const errCode = error.code || '';
                        await offlineDb.dequeue(item.id);
                        window.dispatchEvent(new CustomEvent('ilios-sync-error', { detail: { message: `Αποτυχία συγχρονισμού για ${item.table} (${errCode}). Η μη έγκυρη εγγραφή αφαιρέθηκε από την ουρά.` } }));
                    }
                }
            } catch (err) {
                failedCount++;
                console.error("Σφάλμα συγχρονισμού:", err);
                window.dispatchEvent(new CustomEvent('ilios-sync-error', {
                    detail: { message: `Αποτυχία συγχρονισμού για ${item.table}. Η αλλαγή παραμένει στην ουρά.` }
                }));
            }
        }
        return {
            syncedCount,
            failedCount,
            remainingCount: await offlineDb.getQueueCount(),
            wasQueueEmpty: false,
            syncedTables: [...syncedTables],
        };
    },

    getBackupTableStats: async (): Promise<Record<string, number>> => {
        const stats: Record<string, number> = {};
        for (const entry of BACKUP_TABLE_REGISTRY) {
            try {
                if (isLocalMode || !navigator.onLine) {
                    const data = await offlineDb.getTable(entry.table);
                    stats[entry.table] = data?.length ?? 0;
                } else {
                    const { count, error } = await supabase
                        .from(entry.table)
                        .select('*', { count: 'exact', head: true });
                    stats[entry.table] = error ? 0 : (count ?? 0);
                }
            } catch {
                stats[entry.table] = 0;
            }
        }
        return stats;
    },

    listAutomaticBackups: async (): Promise<{
        backups: import('./backupConfig').AutomaticBackupRecord[];
        retention: { daily: number; monthly: number };
    }> => {
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups`, {
            headers: await getWorkerAdminHeaders(),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Αδυναμία ανάγνωσης αυτόματων backup.');
        return body;
    },

    createAutomaticBackup: async (): Promise<{ key: string }> => {
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Αποτυχία δημιουργίας server backup.');
        return body;
    },

    verifyAutomaticBackup: async (key: string): Promise<import('./backupConfig').BackupVerificationReport> => {
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups/verify`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify({ key }),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Αποτυχία επαλήθευσης backup.');
        const errors = body.errors ?? [];
        return {
            valid: body.valid,
            complete: body.manifest?.complete === true,
            errors,
            warnings: [],
            verifiedTables: Object.keys(body.manifest?.tables ?? {}).filter((table) => !errors.includes(table)),
        };
    },

    downloadAutomaticBackup: async (key: string): Promise<BackupEnvelope> => {
        const response = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups/download?key=${encodeURIComponent(key)}`, {
            headers: await getWorkerAdminHeaders(),
        });
        const body = await response.json();
        if (!response.ok) throw new Error(body.error || 'Αποτυχία λήψης αυτόματου backup.');
        return body;
    },

    getSystemExport: async (exportOptions?: BackupExportOptions, onProgress?: ProgressCallback): Promise<BackupEnvelope> => {
        const options = exportOptions ?? getDefaultExportOptions();
        const { tables, includeImages } = prepareExportPlan(options);
        if (!isLocalMode && tables.length === BACKUP_TABLE_REGISTRY.length) {
            onProgress?.({ phase: 'validation', current: 0, total: 1, message: 'Έλεγχος πλήρους κάλυψης βάσης...' });
            const schemaResponse = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups/schema`, {
                headers: await getWorkerAdminHeaders(),
            });
            const coverage = await schemaResponse.json();
            if (!schemaResponse.ok || !coverage.complete) {
                const missing = coverage.missing?.join(', ') || '—';
                const unregistered = coverage.unregistered?.join(', ') || '—';
                throw new Error(`Το πλήρες backup μπλοκαρίστηκε: ελλείποντες πίνακες ${missing}; μη καταχωρημένοι πίνακες ${unregistered}.`);
            }
        }
        const tableData: Record<string, any[]> = {};
        const failedTables: Array<{ table: string; message: string }> = [];
        const totalTables = tables.length;
        let authUsers: import('./backupConfig').BackupAuthUser[] = [];

        for (let i = 0; i < totalTables; i++) {
            const tableName = tables[i];
            const entry = getRegistryEntry(tableName);
            onProgress?.({
                phase: 'tables',
                current: i + 1,
                total: totalTables,
                tableName,
                message: `Εξαγωγή ${entry?.displayName ?? tableName} (${i + 1}/${totalTables})...`,
            });
            try {
                tableData[tableName] = await fetchFullTable(tableName, '*', undefined, { bypassInspectionCheck: true, strict: !isLocalMode });
            } catch (err: any) {
                failedTables.push({ table: tableName, message: err?.message || String(err) });
            }
        }

        let images: Record<string, string> = {};
        let failedImages: string[] = [];
        if (includeImages) {
            const imgResult = await exportProductImages(tableData['products'] || [], R2_PUBLIC_URL, onProgress);
            images = imgResult.images;
            failedImages = imgResult.failedImages;
        }

        if (options.includeConfig) {
            onProgress?.({ phase: 'config', current: 1, total: 1, message: 'Αποθήκευση ρυθμίσεων σύνδεσης...' });
        }
        const config = readConfigForExport(options);

        let syncQueue: any[] = [];
        if (options.includeSyncQueue) {
            onProgress?.({ phase: 'sync_queue', current: 1, total: 1, message: 'Αποθήκευση ουράς συγχρονισμού...' });
            syncQueue = await offlineDb.getQueue();
        }

        let extras: Record<string, unknown> = {};
        if (options.includeLocalExtras) {
            onProgress?.({ phase: 'extras', current: 1, total: 1, message: 'Αποθήκευση τοπικών ρυθμίσεων...' });
            extras = readLocalExtras();
        }

        if (!isLocalMode && tables.includes('profiles') && options.includeConfig) {
            onProgress?.({ phase: 'config', current: 1, total: 1, message: 'Αποθήκευση ταυτοτήτων χρηστών...' });
            const authResponse = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups/auth-users`, {
                headers: await getWorkerAdminHeaders(),
            });
            const authBody = await authResponse.json();
            if (!authResponse.ok) {
                throw new Error(authBody.error || 'Αποτυχία εξαγωγής χρηστών Auth');
            } else {
                authUsers = authBody.users ?? [];
            }
        }

        return buildBackupV4({
            tables: tableData,
            requestedTables: tables,
            failedTables,
            options,
            images,
            failedImages,
            config,
            extras,
            syncQueue,
            authUsers,
            isLocalMode,
            source: {
                appVersion: '1.0.0',
                schemaVersion: '20260701075651',
            },
        });
    },

    getFullSystemExport: async (onProgress?: ProgressCallback): Promise<BackupEnvelope> => {
        return api.getSystemExport(getDefaultExportOptions(), onProgress);
    },

    restoreSystem: async (
        backupData: BackupEnvelope | Record<string, any[]>,
        options: BackupRestoreOptions,
    ): Promise<RestoreResult> => {
        const onProgress = options.onProgress;
        const normalizedBackup = await migrateBackupToV4(backupData);
        const verification = await verifyBackupV4(normalizedBackup);
        if (!verification.valid) {
            throw new Error(`Backup verification failed: ${verification.errors.join('; ')}`);
        }
        const availableTables = Object.keys(normalizedBackup.tables).filter((table) => Array.isArray(normalizedBackup.tables[table]));
        const mode = options.mode ?? (options.tables.length === availableTables.length ? 'exact' : 'merge');
        if (mode === 'exact' && !verification.complete) {
            throw new Error('Η ακριβής επαναφορά απαιτεί πλήρες backup χωρίς αποτυχημένους πίνακες ή εικόνες.');
        }
        const impact = buildRestoreImpact(availableTables, options.tables, mode);
        const effectiveOptions = { ...options, tables: impact.applyTables };
        const { orderedEntries, envelope, tablesObj, includeImages } = prepareRestorePlan(normalizedBackup, effectiveOptions);
        const errors: RestoreResult['errors'] = [];
        const imageFailures: string[] = [];
        const restoredTables: string[] = [];
        const restoredSet = new Set(orderedEntries.map((e) => e.table));
        const skippedTables = BACKUP_TABLE_REGISTRY.map((e) => e.table).filter((t) => !restoredSet.has(t));
        const destructiveSet = new Set(impact.destructiveTables);

        if (isLocalMode || !SUPABASE_URL) {
            const stagedTables: Record<string, any[]> = {};
            for (let i = 0; i < orderedEntries.length; i++) {
                const entry = orderedEntries[i];
                const data = tablesObj[entry.table];
                if (Array.isArray(data)) {
                    if (mode === 'exact' || destructiveSet.has(entry.table)) {
                        stagedTables[entry.table] = data;
                    } else {
                        const existing = await offlineDb.getTable(entry.table) || [];
                        stagedTables[entry.table] = mergeRowsByConflict(
                            existing,
                            data,
                            entry.conflictTarget ?? entry.primaryKey,
                        );
                    }
                    restoredTables.push(entry.table);
                }
                onProgress?.({
                    phase: 'tables',
                    current: i + 1,
                    total: orderedEntries.length,
                    tableName: entry.table,
                    message: `Επαναφορά ${entry.displayName} (${i + 1}/${orderedEntries.length})...`,
                });
            }
            await offlineDb.saveTablesAtomic(stagedTables);

            if (includeImages && envelope?._images) {
                await patchLocalProductImages(
                    envelope._images,
                    async () => (await offlineDb.getTable('products')) || [],
                    async (products) => { await offlineDb.saveTable('products', products); },
                );
            }

            if (options.restoreConfig && envelope?._config) {
                onProgress?.({ phase: 'config', current: 1, total: 1, message: 'Επαναφορά ρυθμίσεων σύνδεσης...' });
                for (const [key, val] of Object.entries(envelope._config)) {
                    localStorage.setItem(key, val);
                }
            }

            if (options.includeSyncQueue && envelope?._sync_queue?.length) {
                onProgress?.({ phase: 'sync_queue', current: 1, total: 1, message: 'Επαναφορά ουράς συγχρονισμού...' });
                for (const item of envelope._sync_queue) {
                    const { id, ...rest } = item;
                    await offlineDb.enqueue(rest);
                }
            }

            if (options.includeLocalExtras && envelope?._extras) {
                onProgress?.({ phase: 'extras', current: 1, total: 1, message: 'Επαναφορά τοπικών ρυθμίσεων...' });
                writeLocalExtras(envelope._extras);
            }

            localStorage.setItem('ILIOS_LOCAL_MODE', 'true');
            return { errors, restoredTables, skippedTables, imageFailures, auth: { recreated: [], passwordResetRequired: [] } };
        }

        onProgress?.({
            phase: 'validation',
            current: 1,
            total: 2,
            message: 'Έλεγχος και προετοιμασία transactional restore...',
        });
        const restoreTables = Object.fromEntries(
            orderedEntries.map((entry) => [entry.table, tablesObj[entry.table] ?? []]),
        );
        const restoreResponse = await fetch(`${CLOUDFLARE_WORKER_URL}/admin/backups/restore`, {
            method: 'POST',
            headers: await getWorkerAdminHeaders(),
            body: JSON.stringify({
                manifest: normalizedBackup._manifest,
                tables: restoreTables,
                authUsers: normalizedBackup._auth_users ?? [],
                mode,
                requestedTables: impact.destructiveTables,
            }),
        });
        const restoreResult = await restoreResponse.json();
        if (!restoreResponse.ok) {
            throw new Error(restoreResult.error || 'Transactional restore failed.');
        }
        onProgress?.({
            phase: 'tables',
            current: 2,
            total: 2,
            message: 'Η βάση επαναφέρθηκε και επαληθεύτηκε transactional.',
        });
        restoredTables.push(...orderedEntries.map((entry) => entry.table));

        if (includeImages && envelope?._images) {
            const imgResult = await restoreProductImagesToCloud(
                envelope._images,
                async (filename, blob) => {
                    const uploadUrl = `${CLOUDFLARE_WORKER_URL}/${encodeURIComponent(filename)}`;
                    const resp = await fetch(uploadUrl, {
                        method: 'POST',
                        mode: 'cors',
                        headers: { 'Content-Type': 'image/jpeg', ...(await workerAuthHeaders()) },
                        body: blob,
                    });
                    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
                },
                onProgress,
            );
            imageFailures.push(...imgResult.failures);
            for (const f of imgResult.failures) {
                errors.push({ table: '_images', message: `Αποτυχία εικόνας: ${f}` });
            }
        }

        if (options.restoreConfig && envelope?._config) {
            onProgress?.({ phase: 'config', current: 1, total: 1, message: 'Επαναφορά ρυθμίσεων σύνδεσης...' });
            for (const [key, val] of Object.entries(envelope._config)) {
                localStorage.setItem(key, val);
            }
        }

        if (options.includeSyncQueue && envelope?._sync_queue?.length) {
            const currentUrl = localStorage.getItem('VITE_SUPABASE_URL') || '';
            const backupUrl = envelope._config?.VITE_SUPABASE_URL || '';
            if (currentUrl === backupUrl || !currentUrl) {
                onProgress?.({ phase: 'sync_queue', current: 1, total: 1, message: 'Επαναφορά ουράς συγχρονισμού...' });
                for (const item of envelope._sync_queue) {
                    const { id, ...rest } = item;
                    await offlineDb.enqueue(rest);
                }
            }
        }

        if (options.includeLocalExtras && envelope?._extras) {
            onProgress?.({ phase: 'extras', current: 1, total: 1, message: 'Επαναφορά τοπικών ρυθμίσεων...' });
            writeLocalExtras(envelope._extras);
        }

        return {
            errors,
            restoredTables,
            skippedTables,
            imageFailures,
            auth: restoreResult.auth ?? { recreated: [], passwordResetRequired: [] },
        };
    },

    restoreFullSystem: async (
        backupData: BackupEnvelope | Record<string, any[]>,
        options?: RestoreOptions,
    ): Promise<RestoreResult> => {
        const isEnvelope = !!(backupData as BackupEnvelope)._meta;
        const envelope = isEnvelope ? (backupData as BackupEnvelope) : null;
        const restoreOpts: BackupRestoreOptions = {
            tables: options?.tables ?? getDefaultRestoreOptions().tables,
            includeImages: options?.includeImages ?? true,
            restoreConfig: options?.restoreConfig ?? false,
            includeSyncQueue: options?.includeSyncQueue ?? !!(envelope?._sync_queue?.length),
            includeLocalExtras: options?.includeLocalExtras ?? true,
            onProgress: options?.onProgress,
        };
        return api.restoreSystem(backupData, restoreOpts);
    },

    getOffers: async (): Promise<Offer[]> => { return fetchFullTable('offers', '*', (q) => q.order('created_at', { ascending: false })); },
    saveOffer: async (offer: Offer): Promise<void> => { await commitMutation('offers', 'INSERT', offer); },
    updateOffer: async (offer: Offer): Promise<void> => { await commitMutation('offers', 'UPDATE', offer, { match: { id: offer.id } }); },
    deleteOffer: async (id: string): Promise<void> => { await commitMutation('offers', 'DELETE', null, { match: { id } }); },
    convertOfferToOrder: async (offer: Offer, order: Order): Promise<string> => {
        const { inventoryRepository } = await import('../features/inventory/repository');
        const result = await inventoryRepository.convertOfferToOrder({ offer, order });
        return result.orderId;
    },

    // Archive an order
    archiveOrder: async (orderId: string, archive: boolean): Promise<void> => {
        await commitMutation('orders', 'UPDATE', { is_archived: archive }, { match: { id: orderId } });
    },

    // --- AUDIT LOGS ---
    getAuditLogs: async (): Promise<AuditLog[]> => {
        if (isLocalMode) return [];
        const { data, error } = await supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200);
        if (error) {
            console.error("Failed to fetch audit logs:", error);
            return [];
        }
        return data || [];
    },

    logAction: async (user_name: string, action: string, details?: any): Promise<void> => {
        if (isLocalMode) return; // Simple skipping for local mode
        try {
            await supabase.from('audit_logs').insert({
                user_name,
                action,
                details
            });
        } catch (e) {
            console.warn("Failed to log action:", e);
        }
    },

    // ─── TRANSFER REMAINING ITEMS ────────────────────────────────────────────────────
    /**
     * Transfers all remaining (unshipped) items of Order A to Order B.
     *
     * Execution sequence (strictly ordered, with rollback on early steps):
     *   1. Re-point all batchesToRepoint from order_id=A → order_id=B  (rollback if any fail)
     *   2. Update Order B (add transferred items, new total, append note) → triggers reconcileOrderBatches
     *      (which sees supply=demand → no-op)                            (rollback step 1 if fails)
     *   3. Close Order A (status→Delivered, total→shipped-only, append note)
     *   4. Cancel all active delivery plans on Order A
     *   5. Audit log (fire-and-forget)
     *
     * Steps 3–5 are best-effort: if they fail the transfer has still succeeded
     * (batches + Order B updated) and the caller receives a partial-failure signal.
     */
    transferRemainingItemsToOrder: async (params: {
        orderA: Order;
        orderB: Order;
        batchesToRepoint: ProductionBatch[];
        newOrderBItems: OrderItem[];
        newOrderBTotal: number;
        recalculatedOrderATotal: number;
        /**
         * Order A's items[] trimmed to ONLY the shipped items.
         * MUST be written to the DB so analytics (Dashboard, businessAnalytics) that
         * iterate order.items[] on Delivered orders do not double-count the transferred
         * items alongside Order B.
         */
        shippedOnlyOrderAItems: OrderItem[];
        activeDeliveryPlanIdsA: string[];
        userName: string;
    }): Promise<{
        success: boolean;
        rolledBack: boolean;
        partialFailureStep?: 'close_order_a' | 'cancel_plans';
        error?: string;
    }> => {
        const freshOrderA = await getOrderSnapshot(params.orderA.id);
        const freshOrderB = await getOrderSnapshot(params.orderB.id);
        if (!freshOrderA || !freshOrderB) {
            return { success: false, rolledBack: true, error: 'Η μεταφορά μπλοκαρίστηκε: δεν βρέθηκε μία από τις δύο παραγγελίες.' };
        }
        const freshSnapshotA = await getOrderShipmentsSnapshot(params.orderA.id);
        const freshBatches = await fetchBatchesByOrderIds([params.orderA.id, params.orderB.id]);
        const transferIssues = validateReadyMatchesRemainingForTransfer(freshOrderA, freshSnapshotA.items, freshBatches);
        if (hasBlockingShipmentIssues(transferIssues)) {
            return {
                success: false,
                rolledBack: true,
                error: [
                    'Η μεταφορά μπλοκαρίστηκε για ασφάλεια: το υπόλοιπο δεν ταιριάζει ακριβώς με τις Έτοιμες παρτίδες.',
                    ...transferIssues.map((issue) => `- ${issue.title}: ${formatShipmentIssueLine(issue)}`),
                ].join('\n'),
            };
        }
        const safePlan = buildTransferPlan(freshOrderA, freshOrderB, freshSnapshotA, freshBatches);
        if (!safePlan.isValid) {
            return { success: false, rolledBack: true, error: 'Η μεταφορά μπλοκαρίστηκε: το πλάνο άλλαξε και δεν είναι πλέον ασφαλές.' };
        }

        const now = new Date().toISOString();
        const dateLabel = new Date().toLocaleDateString('el-GR');
        const transferredCount = safePlan.batchesToRepoint.reduce((s, b) => s + b.quantity, 0);
        const noteA = `\n\n[ΜΕΤΑΦΟΡΑ ${dateLabel}] Υπόλοιπο ${transferredCount} τεμ. μεταφέρθηκε → παρ. #${freshOrderB.id.slice(-6)} | ${params.userName}`;
        const noteB = `\n\n[ΜΕΤΑΦΟΡΑ ${dateLabel}] Ελήφθησαν ${transferredCount} τεμ. από παρ. #${freshOrderA.id.slice(-6)} | ${params.userName}`;

        // ── STEP 1: Re-point batches ──────────────────────────────────────────────────
        const repointedIds: string[] = [];
        /** Returns false when any batch is still on Order B (or its return only waits in the offline queue). */
        const moveBatchesBack = async (): Promise<boolean> => {
            let allReturned = true;
            for (const batchId of repointedIds) {
                try {
                    const result = await commitMutation(
                        'production_batches',
                        'UPDATE',
                        { order_id: freshOrderA.id, updated_at: now },
                        { match: { id: batchId }, noSelect: true },
                    );
                    if (result.queued) allReturned = false;
                } catch {
                    allReturned = false;
                    console.error(`[transferRemainingItemsToOrder] Rollback failed for batch ${batchId}`);
                }
            }
            return allReturned;
        };
        try {
            for (const batch of safePlan.batchesToRepoint) {
                await requireCloudMutation(
                    'production_batches',
                    'UPDATE',
                    { order_id: freshOrderB.id, updated_at: now },
                    { match: { id: batch.id }, noSelect: true },
                );
                repointedIds.push(batch.id);
            }
        } catch (err) {
            // Rollback: re-point already-moved batches back to Order A.
            return { success: false, rolledBack: await moveBatchesBack(), error: String(err) };
        }

        // ── STEP 2: Update Order B ────────────────────────────────────────────────────
        try {
            const updatedOrderB: Order = {
                ...freshOrderB,
                items: safePlan.newOrderBItems,
                total_price: safePlan.newOrderBTotal,
                notes: ((freshOrderB.notes ?? '') + noteB).trimStart(),
            };
            // updateOrder triggers reconcileOrderBatches internally.
            // Because we re-pointed the batches first, reconcile sees supply=demand → no new batches created.
            await api.updateOrder(updatedOrderB);
        } catch (err) {
            // Rollback: re-point all batches back to Order A.
            return { success: false, rolledBack: await moveBatchesBack(), error: String(err) };
        }

        // ── STEP 3: Close Order A (best-effort) ────────────────────────────────────────
        // Also replaces Order A's items[] with the shipped-only subset.
        // This is ESSENTIAL: analytics code (Dashboard, businessAnalytics) iterates
        // order.items[] on Delivered orders. Without this replacement, the transferred
        // items would be counted in both Order A (Delivered) and Order B, causing
        // double-counting of revenue, silver weight, and items-sold statistics.
        try {
            await requireCloudMutation(
                'orders',
                'UPDATE',
                {
                    status: OrderStatus.Delivered,
                    items: safePlan.shippedOnlyOrderAItems,
                    total_price: safePlan.recalculatedOrderATotal,
                    notes: ((freshOrderA.notes ?? '') + noteA).trimStart(),
                },
                { match: { id: freshOrderA.id }, noSelect: true },
            );
        } catch (err) {
            console.error('[transferRemainingItemsToOrder] Failed to close Order A:', err);
            // Transfer succeeded — Order B updated, batches re-pointed — but A not closed.
            return { success: true, rolledBack: false, partialFailureStep: 'close_order_a' };
        }

        // ── STEP 4: Cancel active delivery plans on Order A (best-effort) ────────────────
        let planCancelFailed = false;
        for (const planId of params.activeDeliveryPlanIdsA) {
            try {
                await api.cancelOrderDeliveryPlan(planId);
            } catch (err) {
                console.error(`[transferRemainingItemsToOrder] Failed to cancel plan ${planId}:`, err);
                planCancelFailed = true;
            }
        }
        if (planCancelFailed) {
            return { success: true, rolledBack: false, partialFailureStep: 'cancel_plans' };
        }

        // ── STEP 5: Audit log (fire-and-forget) ──────────────────────────────────────────
        void api.logAction(params.userName, 'ΜΕΤΑΦΟΡΑ ΥΠΟΛΟΙΠΟΥ ΠΑΡΑΓΓΕΛΙΑΣ', {
            from_order_id: params.orderA.id,
            to_order_id: params.orderB.id,
            transferred_item_count: safePlan.newOrderBItems.length - freshOrderB.items.length + safePlan.batchesToRepoint.length,
            batch_count: safePlan.batchesToRepoint.length,
            transferred_qty: transferredCount,
        });

        return { success: true, rolledBack: false };
    },
};

export const api = withProtectedWrites(apiMethods);
