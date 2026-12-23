import { slimOrderItems } from '../orders/orderLineProduct';
import { withProtectedWrites } from '../../lib/appUpdates';
import type { Offer, Order, SupplierOrder, Warehouse } from '../../types';
import { SYSTEM_IDS, isLocalMode, supabase } from '../../lib/supabase';
import { repairGreekMojibake, toInventoryOperationError } from './greek';
import type {
  ConvertOfferInventoryInput,
  InventoryAdjustmentInput,
  InventoryAvailability,
  InventoryCountSessionBatchInput,
  InventoryCountSessionAbandonInput,
  InventoryCountSessionCompleteInput,
  InventoryCountSessionPostedEntry,
  InventoryCountSessionRecord,
  InventoryCountSessionStartInput,
  InventoryCountSessionStartResult,
  InventoryEvent,
  InventoryPostingInput,
  InventoryPostingResult,
  InventoryReconciliationStatus,
  InventoryReconciliationIssue,
  InventoryReorderPolicyInput,
  InventoryReservation,
  ReverseInventoryEventInput,
  ReverseInventoryEventResult,
  InventoryTransferInput,
  SaveOrderInventoryResult,
  ShipOrderInventoryInput,
  RevertShipmentInventoryInput,
} from './types';
import { normalizeInventorySizeInfo } from './posting';
import {
  loadAllInventoryAvailabilityPages,
  type InventoryAvailabilityPage,
} from './availabilityPagination';

type AvailabilityRow = {
  product_sku: string;
  variant_suffix: string;
  size_info: string;
  warehouse_id: string;
  warehouse_name: string;
  warehouse_type: string;
  on_hand: number | string;
  reserved: number | string;
  available: number | string;
  incoming: number | string;
  outstanding_demand: number | string;
  production_demand: number | string;
  purchase_demand: number | string;
  projected_available: number | string;
  open_order_quantity?: number | string;
  shipped_quantity?: number | string;
  remaining_order_quantity?: number | string;
  allocated_quantity?: number | string;
  latest_shipped_at?: string | null;
  reorder_point: number | string;
  preferred_supplier_id: string | null;
  updated_at: string;
};

function operationKey(prefix: string): string {
  return `${prefix}:${crypto.randomUUID()}`;
}

function assertOnline(): void {
  const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;
  if (isLocalMode || isOffline) {
    throw new Error('Οι μεταβολές αποθέματος απαιτούν ενεργή σύνδεση. Τα διαθέσιμα στοιχεία παραμένουν μόνο για ανάγνωση.');
  }
}

export function normalizeOrderInventoryIdentities(order: Order): Order {
  const writableOrder = { ...order };
  delete writableOrder.item_count;
  delete writableOrder.item_total_qty;

  return {
    ...writableOrder,
    items: slimOrderItems(order.items).map((item) => ({
      ...item,
      size_info: normalizeInventorySizeInfo(item.size_info) || undefined,
    })),
  };
}

function mapAvailability(row: AvailabilityRow): InventoryAvailability {
  return {
    productSku: row.product_sku,
    variantSuffix: row.variant_suffix || '',
    sizeInfo: normalizeInventorySizeInfo(row.size_info),
    warehouseId: row.warehouse_id,
    warehouseName: row.warehouse_name,
    warehouseType: row.warehouse_type,
    onHand: Number(row.on_hand || 0),
    reserved: Number(row.reserved || 0),
    available: Number(row.available || 0),
    incoming: Number(row.incoming || 0),
    outstandingDemand: Number(row.outstanding_demand || 0),
    productionDemand: Number(row.production_demand || 0),
    purchaseDemand: Number(row.purchase_demand || 0),
    projectedAvailable: Number(row.projected_available || 0),
    openOrderQuantity: Number(row.open_order_quantity || 0),
    shippedQuantity: Number(row.shipped_quantity || 0),
    remainingOrderQuantity: Number(row.remaining_order_quantity || 0),
    allocatedQuantity: Number(row.allocated_quantity || 0),
    latestShippedAt: row.latest_shipped_at || null,
    reorderPoint: Number(row.reorder_point || 0),
    preferredSupplierId: row.preferred_supplier_id,
    updatedAt: row.updated_at,
  };
}

/**
 * Almost every balance is zero in every column (17 of 7.270 hold pieces), and the view is computed again
 * for each page. Only the others are read. The count is verified on the same filter, so a balance that is
 * missing from a complete answer is a real zero.
 */
const BALANCE_SAYS_SOMETHING = ['on_hand', 'reserved', 'incoming', 'outstanding_demand', 'open_order_quantity', 'reorder_point']
  .map((column) => `${column}.neq.0`)
  .join(',');

function availabilityRowIdentity(row: AvailabilityRow): string {
  return [
    row.product_sku,
    row.variant_suffix || '',
    normalizeInventorySizeInfo(row.size_info),
    row.warehouse_id,
  ].join('\u001f');
}

function mapInventoryPostingResult(data: unknown): InventoryPostingResult {
  const result = (data || {}) as any;
  return {
    postedCount: Number(result.posted_count || 0),
    changedCount: Number(result.changed_count || 0),
    countedZeroCount: Number(result.counted_zero_count || 0),
    idempotent: Boolean(result.idempotent),
    balances: Array.isArray(result.balances)
      ? result.balances.map((row: any) => ({
        productSku: String(row.product_sku || ''),
        variantSuffix: String(row.variant_suffix || ''),
        sizeInfo: normalizeInventorySizeInfo(row.size_info),
        warehouseId: String(row.warehouse_id || ''),
        onHand: Number(row.on_hand || 0),
        reserved: Number(row.reserved || 0),
        available: Number(row.available || 0),
      }))
      : [],
  };
}

function mapInventoryEvent(row: any): InventoryEvent {
  return {
    id: row.id,
    sequenceNo: Number(row.sequence_no || 0),
    operationType: row.operation_type,
    productSku: row.product_sku,
    variantSuffix: row.variant_suffix || '',
    sizeInfo: normalizeInventorySizeInfo(row.size_info),
    warehouseId: row.warehouse_id,
    onHandDelta: Number(row.on_hand_delta || 0),
    reservedDelta: Number(row.reserved_delta || 0),
    onHandAfter: Number(row.on_hand_after || 0),
    reservedAfter: Number(row.reserved_after || 0),
    referenceType: row.reference_type,
    referenceId: row.reference_id,
    referenceLineId: row.reference_line_id,
    transferGroupId: row.transfer_group_id,
    reversalOf: row.reversal_of,
    actorUserId: row.actor_user_id,
    actorName: row.actor_name ? repairGreekMojibake(row.actor_name) : null,
    reason: repairGreekMojibake(row.reason),
    createdAt: row.created_at,
  };
}

export const inventoryRepository = withProtectedWrites({
  /** Every balance that is not zero. A code or place without a row has nothing. */
  async getAvailability(): Promise<InventoryAvailability[]> {
    const rows = await loadAllInventoryAvailabilityPages<AvailabilityRow>(
      async (from, to, includeCount): Promise<InventoryAvailabilityPage<AvailabilityRow>> => {
        const { data, error, count } = await supabase
          .from('inventory_availability_v')
          .select('*', includeCount ? { count: 'exact' } : undefined)
          .or(BALANCE_SAYS_SOMETHING)
          .order('product_sku')
          .order('variant_suffix')
          .order('size_info')
          .order('warehouse_id')
          .range(from, to);
        if (error) throw toInventoryOperationError('availability-read', error);
        return {
          rows: (data || []) as AvailabilityRow[],
          totalCount: includeCount ? count : null,
        };
      },
      availabilityRowIdentity,
    );
    return rows.map(mapAvailability);
  },

  async getMovementHistory(limit = 250): Promise<InventoryEvent[]> {
    const { data, error } = await supabase
      .from('inventory_events')
      .select('*')
      .order('created_at', { ascending: false })
      .order('sequence_no', { ascending: false })
      .limit(limit);
    if (error) throw toInventoryOperationError('availability-read', error);
    return (data || []).map(mapInventoryEvent);
  },

  async getItemMovementHistory(productSku: string, variantSuffix: string, limit = 20): Promise<InventoryEvent[]> {
    const { data, error } = await supabase
      .from('inventory_events')
      .select('*')
      .eq('product_sku', productSku)
      .eq('variant_suffix', variantSuffix)
      .order('created_at', { ascending: false })
      .order('sequence_no', { ascending: false })
      .limit(limit);
    if (error) throw toInventoryOperationError('availability-read', error);
    return (data || []).map(mapInventoryEvent);
  },

  async getOrderReservations(orderId: string): Promise<InventoryReservation[]> {
    const { data, error } = await supabase
      .from('inventory_reservations')
      .select('*')
      .eq('order_id', orderId)
      .order('created_at');
    if (error) throw toInventoryOperationError('save-order', error);
    return (data || []).map((row: any) => ({
      id: row.id,
      orderId: row.order_id,
      orderLineId: row.order_line_id,
      productSku: row.product_sku,
      variantSuffix: row.variant_suffix || '',
      sizeInfo: normalizeInventorySizeInfo(row.size_info),
      warehouseId: row.warehouse_id,
      initialQuantity: Number(row.initial_quantity || 0),
      quantity: Number(row.quantity || 0),
      state: row.state,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  },

  async getReconciliationStatus(): Promise<InventoryReconciliationStatus> {
    const { data, error } = await supabase
      .from('inventory_reconciliation_status_v')
      .select('*')
      .single();
    if (error) throw toInventoryOperationError('adjustment', error);
    return {
      blockingCount: Number(data?.blocking_count || 0),
      warningCount: Number(data?.warning_count || 0),
      lastCheckedAt: data?.last_checked_at || null,
    };
  },

  async getReconciliationIssues(): Promise<InventoryReconciliationIssue[]> {
    const { data, error } = await supabase
      .from('inventory_reconciliation_issues')
      .select('*')
      .is('resolved_at', null)
      .order('severity')
      .order('created_at');
    if (error) throw toInventoryOperationError('adjustment', error);
    return (data || []).map((row: any) => ({
      id: row.id,
      issueType: row.issue_type,
      severity: row.severity,
      productSku: row.product_sku,
      variantSuffix: row.variant_suffix || '',
      sizeInfo: normalizeInventorySizeInfo(row.size_info),
      warehouseId: row.warehouse_id,
      expectedQuantity: row.expected_quantity == null ? null : Number(row.expected_quantity),
      actualQuantity: row.actual_quantity == null ? null : Number(row.actual_quantity),
      details: row.details || {},
      createdAt: row.created_at,
    }));
  },

  async resolveReconciliationIssue(input: { issueId: string; resolutionNote: string; targetOnHand?: number | null; targetWarehouseId?: string | null }): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('resolve_inventory_reconciliation_issue_v1', {
      p_issue_id: input.issueId,
      p_resolution_note: input.resolutionNote,
      p_target_on_hand: input.targetOnHand ?? null,
      p_idempotency_key: operationKey(`reconciliation:${input.issueId}`),
      p_target_warehouse_id: input.targetWarehouseId ?? null,
    });
    if (error) throw toInventoryOperationError('adjustment', error);
  },

  async saveOrderAndReserve(order: Order, idempotencyKey = operationKey(`order:${order.id}`)): Promise<SaveOrderInventoryResult> {
    assertOnline();
    const { data, error } = await supabase.rpc('save_order_with_inventory_v1', {
      p_order: normalizeOrderInventoryIdentities(order),
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw toInventoryOperationError('save-order', error);
    return data as SaveOrderInventoryResult;
  },

  async releaseOrder(orderId: string, reason: string, idempotencyKey = operationKey(`order-release:${orderId}`)): Promise<number> {
    assertOnline();
    const { data, error } = await supabase.rpc('release_order_inventory_v1', {
      p_order_id: orderId,
      p_reason: reason,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw toInventoryOperationError('release-order', error);
    return Number(data || 0);
  },

  async setOrderStatus(orderId: string, status: string, idempotencyKey = operationKey(`order-status:${orderId}:${status}`)): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('set_order_status_with_inventory_v1', {
      p_order_id: orderId,
      p_status: status,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw toInventoryOperationError('set-order-status', error);
  },

  async deleteOrder(orderId: string, idempotencyKey = operationKey(`order-delete:${orderId}`)): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('delete_order_with_inventory_v1', {
      p_order_id: orderId,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw toInventoryOperationError('delete-order', error);
  },

  async adjustStock(input: InventoryAdjustmentInput): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('adjust_inventory_stock_v1', {
      p_product_sku: input.productSku,
      p_variant_suffix: input.variantSuffix || '',
      p_size_info: normalizeInventorySizeInfo(input.sizeInfo),
      p_warehouse_id: input.warehouseId,
      p_mode: input.mode,
      p_quantity: input.quantity,
      p_reason: input.reason,
      p_idempotency_key: input.idempotencyKey || operationKey(`adjustment:${input.productSku}`),
    });
    if (error) throw toInventoryOperationError('adjustment', error);
  },

  async postInventoryEntries(input: InventoryPostingInput): Promise<InventoryPostingResult> {
    assertOnline();
    const idempotencyKey = input.idempotencyKey || operationKey('inventory-posting');
    const { data, error } = await supabase.rpc('post_inventory_entries_v1', {
      p_mode: input.mode,
      p_lines: input.lines.map((line) => ({
        product_sku: line.productSku,
        variant_suffix: line.variantSuffix || '',
        size_info: normalizeInventorySizeInfo(line.sizeInfo),
        warehouse_id: line.warehouseId,
        quantity: line.quantity,
      })),
      p_reason: input.reason,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw toInventoryOperationError('inventory-posting', error);
    return mapInventoryPostingResult(data);
  },

  async startInventoryCountSession(
    input: InventoryCountSessionStartInput,
  ): Promise<InventoryCountSessionStartResult> {
    assertOnline();
    const { data, error } = await supabase.rpc('start_inventory_count_session_v1', {
      p_name: input.name,
      p_reason: input.reason,
      p_warehouse_ids: input.warehouseIds,
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw toInventoryOperationError('count-session-start', error);
    const payload = (data || {}) as any;
    const session = payload.session || {};
    if (!session.id) {
      throw toInventoryOperationError(
        'count-session-start',
        new Error('Η Συνεδρία Απογραφής δημιουργήθηκε χωρίς έγκυρη επιβεβαίωση. Δεν μεταβλήθηκε κανένα απόθεμα. Ανανεώστε τη σελίδα πριν δοκιμάσετε ξανά.'),
      );
    }
    return {
      sessionId: String(session.id),
      sessionCode: String(session.session_code || ''),
      totalTargetCount: Number(session.total_target_count || 0),
      countedTargetCount: Number(session.counted_target_count || 0),
      status: session.status === 'completed'
        ? 'completed'
        : session.status === 'abandoned'
          ? 'abandoned'
          : 'active',
      idempotent: Boolean(payload.idempotent),
    };
  },

  async postInventoryCountBatch(
    input: InventoryCountSessionBatchInput,
  ): Promise<InventoryPostingResult> {
    assertOnline();
    const { data, error } = await supabase.rpc('post_inventory_count_batch_v1', {
      p_session_id: input.sessionId,
      p_lines: input.lines.map((line) => ({
        product_sku: line.productSku,
        variant_suffix: line.variantSuffix || '',
        size_info: normalizeInventorySizeInfo(line.sizeInfo),
        warehouse_id: line.warehouseId,
        quantity: line.quantity,
      })),
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw toInventoryOperationError('count-session-batch', error);
    return mapInventoryPostingResult(data);
  },

  async completeInventoryCountSession(
    input: InventoryCountSessionCompleteInput,
  ): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('complete_inventory_count_session_v1', {
      p_session_id: input.sessionId,
      p_idempotency_key: input.idempotencyKey,
      p_allow_partial: Boolean(input.allowPartial),
    });
    if (error) throw toInventoryOperationError('count-session-complete', error);
  },

  async listCountSessions(status: InventoryCountSessionRecord['status'] = 'active'): Promise<InventoryCountSessionRecord[]> {
    const { data, error } = await supabase
      .from('inventory_count_sessions')
      .select('id, session_code, name, reason, status, warehouse_ids, total_target_count, counted_target_count, counted_line_count, posted_batch_count, created_at, updated_at')
      .eq('status', status)
      .order('created_at', { ascending: false })
      .limit(50);
    if (error) throw toInventoryOperationError('count-session-read', error);
    return (data || []).map((row: any) => ({
      id: String(row.id),
      sessionCode: String(row.session_code || ''),
      name: String(row.name || ''),
      reason: String(row.reason || ''),
      status: row.status,
      warehouseIds: Array.isArray(row.warehouse_ids) ? row.warehouse_ids.map(String) : [],
      totalTargetCount: Number(row.total_target_count || 0),
      countedTargetCount: Number(row.counted_target_count || 0),
      countedLineCount: Number(row.counted_line_count || 0),
      postedBatchCount: Number(row.posted_batch_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  },

  async getCountSessionPostedEntries(sessionId: string): Promise<InventoryCountSessionPostedEntry[]> {
    const pageSize = 1000;
    const entries: InventoryCountSessionPostedEntry[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from('inventory_count_entries')
        .select('id, product_sku, variant_suffix, size_info, warehouse_id, counted_quantity, on_hand_before, counted_at')
        .eq('session_id', sessionId)
        .order('id')
        .range(from, from + pageSize - 1);
      if (error) throw toInventoryOperationError('count-session-read', error);
      const rows = data || [];
      rows.forEach((row: any) => entries.push({
        productSku: String(row.product_sku),
        variantSuffix: String(row.variant_suffix || ''),
        sizeInfo: normalizeInventorySizeInfo(row.size_info),
        warehouseId: String(row.warehouse_id),
        countedQuantity: Number(row.counted_quantity || 0),
        onHandBefore: Number(row.on_hand_before || 0),
        countedAt: row.counted_at,
      }));
      if (rows.length < pageSize) break;
    }
    return entries;
  },

  async abandonInventoryCountSession(input: InventoryCountSessionAbandonInput): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('abandon_inventory_count_session_v1', {
      p_session_id: input.sessionId,
      p_reason: input.reason.trim(),
      p_idempotency_key: input.idempotencyKey,
    });
    if (error) throw toInventoryOperationError('count-session-abandon', error);
  },

  async batchAdjustStock(
    items: Array<{ productSku: string; variantSuffix?: string; sizeInfo?: string; quantity: number }>,
    warehouseId: string,
    reason: string,
    idempotencyKey = operationKey('batch-adjustment'),
  ): Promise<number> {
    assertOnline();
    const { data, error } = await supabase.rpc('batch_adjust_inventory_stock_v1', {
      p_items: items.map((item) => ({
        product_sku: item.productSku,
        variant_suffix: item.variantSuffix || '',
        size_info: normalizeInventorySizeInfo(item.sizeInfo),
        quantity: item.quantity,
      })),
      p_warehouse_id: warehouseId,
      p_reason: reason,
      p_idempotency_key: idempotencyKey,
    });
    if (error) throw toInventoryOperationError('adjustment', error);
    return Number(data || 0);
  },

  async transferStock(input: InventoryTransferInput): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('transfer_inventory_stock_v1', {
      p_product_sku: input.productSku,
      p_variant_suffix: input.variantSuffix || '',
      p_size_info: normalizeInventorySizeInfo(input.sizeInfo),
      p_source_warehouse_id: input.sourceWarehouseId,
      p_destination_warehouse_id: input.destinationWarehouseId,
      p_quantity: input.quantity,
      p_reason: input.reason,
      p_idempotency_key: input.idempotencyKey || operationKey(`transfer:${input.productSku}`),
    });
    if (error) throw toInventoryOperationError('transfer', error);
  },

  async reverseMovementEvent(input: ReverseInventoryEventInput): Promise<ReverseInventoryEventResult> {
    assertOnline();
    const { data, error } = await supabase.rpc('reverse_inventory_event_v1', {
      p_event_id: input.eventId,
      p_reason: input.reason.trim(),
      p_idempotency_key: input.idempotencyKey || operationKey(`movement-reversal:${input.eventId}`),
    });
    if (error) throw toInventoryOperationError('reverse-movement', error);
    const result = (data || {}) as any;
    return {
      reversedEventIds: Array.isArray(result.reversed_event_ids) ? result.reversed_event_ids.map(String) : [],
      reversalEventIds: Array.isArray(result.reversal_event_ids) ? result.reversal_event_ids.map(String) : [],
      idempotent: Boolean(result.idempotent),
    };
  },

  async setReorderPolicy(input: InventoryReorderPolicyInput): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('set_inventory_reorder_policy_v1', {
      p_product_sku: input.productSku,
      p_variant_suffix: input.variantSuffix || '',
      p_size_info: normalizeInventorySizeInfo(input.sizeInfo),
      p_warehouse_id: input.warehouseId,
      p_reorder_point: input.reorderPoint,
      p_preferred_supplier_id: input.preferredSupplierId || null,
    });
    if (error) throw toInventoryOperationError('reorder-policy', error);
  },

  async receiveSupplierOrder(order: SupplierOrder, warehouseId = order.receipt_warehouse_id || SYSTEM_IDS.CENTRAL): Promise<void> {
    assertOnline();
    const { error } = await supabase.rpc('receive_supplier_order_inventory_v1', {
      p_order_id: order.id,
      p_warehouse_id: warehouseId,
      p_idempotency_key: operationKey(`supplier-receipt:${order.id}`),
    });
    if (error) throw toInventoryOperationError('supplier-receipt', error);
  },

  async shipOrder(input: ShipOrderInventoryInput): Promise<Record<string, unknown>> {
    assertOnline();
    const { data, error } = await supabase.rpc('create_partial_shipment_v2', {
      p_order_id: input.orderId,
      p_shipped_by: input.shippedBy,
      p_items: input.items.map((item) => ({
        ...item,
        size_info: normalizeInventorySizeInfo(item.size_info) || null,
      })),
      p_delivery_plan_id: input.deliveryPlanId || null,
      p_notes: input.notes || null,
      p_next_plan: input.nextPlan || null,
      p_next_reminders: input.nextReminders || [],
      p_idempotency_key: input.idempotencyKey || operationKey(`shipment:${input.orderId}`),
    });
    if (error) throw toInventoryOperationError('ship-order', error);
    return (data || {}) as Record<string, unknown>;
  },

  async revertShipment(input: RevertShipmentInventoryInput): Promise<Record<string, unknown>> {
    assertOnline();
    const { data, error } = await supabase.rpc('revert_partial_shipment_v2', {
      p_order_id: input.orderId,
      p_shipment_id: input.shipmentId,
      p_idempotency_key: input.idempotencyKey || `shipment-revert:${input.shipmentId}`,
    });
    if (error) throw toInventoryOperationError('revert-shipment', error);
    return (data || {}) as Record<string, unknown>;
  },

  async convertOfferToOrder(input: ConvertOfferInventoryInput): Promise<{ orderId: string }> {
    assertOnline();
    const { data, error } = await supabase.rpc('convert_offer_to_order_v1', {
      p_offer_id: input.offer.id,
      p_order: normalizeOrderInventoryIdentities(input.order),
      p_idempotency_key: input.idempotencyKey || operationKey(`offer:${input.offer.id}`),
    });
    if (error) throw toInventoryOperationError('offer-conversion', error);
    return { orderId: String((data as any)?.order_id || input.order.id) };
  },

  async saveWarehouse(
    warehouse: Partial<Warehouse> & {
      name: string;
      type: Warehouse['type'];
      category: string;
    },
  ): Promise<void> {
    assertOnline();
    const payload: Record<string, unknown> = {
      name: warehouse.name.trim(),
      type: warehouse.type,
      category: warehouse.category.trim(),
      address: warehouse.address?.trim() || null,
    };
    const query = warehouse.id
      ? supabase.from('warehouses').update(payload).eq('id', warehouse.id)
      : supabase.from('warehouses').insert({
        ...payload,
        id: crypto.randomUUID(),
        is_system: false,
      });
    const { error } = await query;
    if (error) throw toInventoryOperationError('warehouse-save', error);
  },

  async deleteWarehouse(warehouseId: string): Promise<void> {
    assertOnline();
    if (warehouseId === SYSTEM_IDS.CENTRAL || warehouseId === SYSTEM_IDS.SHOWROOM) {
      throw new Error('Οι αποθήκες συστήματος δεν μπορούν να διαγραφούν.');
    }
    const { error } = await supabase.from('warehouses').delete().eq('id', warehouseId);
    if (error) throw toInventoryOperationError('warehouse-delete', error);
  },
});

export function withOfferSource(order: Order, offer: Offer): Order {
  return { ...order, source_offer_id: offer.id };
}
