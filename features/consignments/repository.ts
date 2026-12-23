import { withProtectedWrites } from '../../lib/appUpdates';
import { supabase } from '../../lib/supabase';
import type {
  Consignment,
  ConsignmentAllocation,
  ConsignmentEvent,
  ConsignmentLine,
  ConsignmentPayment,
  ConsignmentReturn,
  ConsignmentSettlement,
} from '../../types';
import { assertOnline, operationKey, readRows, serverErrorMessage } from '../records/serverCall';
import type { BulkConsignmentGroupInput, ConsignmentData, UpdatePendingConsignmentInput } from './types';

export const consignmentRepository = withProtectedWrites({
  async getData(store = false): Promise<ConsignmentData> {
    const [consignments, consignmentLines, consignmentAllocations, consignmentSettlements, consignmentPayments, consignmentReturns, consignmentEvents] = await Promise.all([
      readRows<Consignment>('consignments'),
      readRows<ConsignmentLine>('consignment_lines'),
      readRows<ConsignmentAllocation>('consignment_allocations'),
      readRows<ConsignmentSettlement>('consignment_settlements', 'sold_at'),
      readRows<ConsignmentPayment>('consignment_payments', 'paid_at'),
      readRows<ConsignmentReturn>('consignment_returns', 'received_at'),
      readRows<ConsignmentEvent>('consignment_events'),
    ]);
    return {
      consignments: consignments.filter((entry) => !entry.deleted_at && (!store || !entry.source_order_id)),
      consignmentLines: store ? consignmentLines.filter((line) => !line.order_line_id) : consignmentLines,
      consignmentAllocations,
      consignmentSettlements,
      consignmentPayments,
      consignmentReturns,
      consignmentEvents,
    };
  },

  async createBulkConsignments(groups: BulkConsignmentGroupInput[]) {
    assertOnline();
    const { data, error } = await supabase.rpc('create_bulk_consignments_v1', {
      p_groups: groups,
      p_idempotency_key: operationKey('consignment-bulk'),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async getConsignmentInventoryReconciliation(): Promise<Array<{ product_sku: string; variant_suffix: string; size_info: string; expected_quantity: number; actual_quantity: number; difference: number }>> {
    assertOnline();
    const { data, error } = await supabase.rpc('get_consignment_inventory_reconciliation_v1');
    if (error) throw new Error(serverErrorMessage(error));
    return (data || []) as Array<{ product_sku: string; variant_suffix: string; size_info: string; expected_quantity: number; actual_quantity: number; difference: number }>;
  },

  async handoffConsignment(consignmentId: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('handoff_consignment_v1', {
      p_consignment_id: consignmentId,
      p_idempotency_key: operationKey(`consignment-handoff:${consignmentId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async overrideConsignmentPrice(lineId: string, unitPrice: number, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('override_consignment_line_price_v1', {
      p_line_id: lineId,
      p_new_unit_price: unitPrice,
      p_reason: reason,
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async recordConsignmentSale(input: { lineId: string; quantity: number; unitPrice: number; reason?: string | null }) {
    assertOnline();
    const { data, error } = await supabase.rpc('settle_consignment_sale_v1', {
      p_line_id: input.lineId,
      p_quantity: input.quantity,
      p_unit_price: input.unitPrice,
      p_price_override_reason: input.reason || null,
      p_idempotency_key: operationKey(`consignment-sale:${input.lineId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async recordConsignmentPayment(input: { settlementId: string; amount: number; method?: string; notes?: string }) {
    assertOnline();
    const { data, error } = await supabase.rpc('record_consignment_payment_v1', {
      p_settlement_id: input.settlementId,
      p_amount: input.amount,
      p_payment_method: input.method || null,
      p_notes: input.notes || null,
      p_idempotency_key: operationKey(`consignment-payment:${input.settlementId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async receiveConsignmentReturn(input: { lineId: string; quantity: number; notes?: string }) {
    assertOnline();
    const { data, error } = await supabase.rpc('receive_consignment_return_v1', {
      p_line_id: input.lineId,
      p_quantity: input.quantity,
      p_notes: input.notes || null,
      p_idempotency_key: operationKey(`consignment-return:${input.lineId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async routeConsignmentReturn(input: { returnId: string; resolution: 'restocked' | 'production' | 'damaged'; destinationWarehouseId?: string | null; reason: string }) {
    assertOnline();
    const { data, error } = await supabase.rpc('route_consignment_return_v1', {
      p_return_id: input.returnId,
      p_resolution: input.resolution,
      p_destination_warehouse_id: input.destinationWarehouseId || null,
      p_reason: input.reason,
      p_idempotency_key: operationKey(`consignment-route:${input.returnId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async createConsignmentLegalDraft(settlementId: string): Promise<string> {
    assertOnline();
    const { data, error } = await supabase.rpc('create_consignment_legal_draft_v1', {
      p_settlement_id: settlementId,
    });
    if (error) throw new Error(serverErrorMessage(error));
    return String(data);
  },

  async reverseConsignmentSettlement(settlementId: string, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('reverse_consignment_settlement_v1', {
      p_settlement_id: settlementId,
      p_reason: reason,
      p_idempotency_key: operationKey(`consignment-sale-reversal:${settlementId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async reverseConsignmentReturn(returnId: string, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('reverse_consignment_return_v1', {
      p_return_id: returnId,
      p_reason: reason,
      p_idempotency_key: operationKey(`consignment-return-reversal:${returnId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async updatePendingConsignment(input: UpdatePendingConsignmentInput) {
    assertOnline();
    const { data, error } = await supabase.rpc('update_pending_consignment_v1', {
      p_consignment_id: input.consignmentId,
      p_customer_id: input.customerId,
      p_source_warehouse_id: input.sourceWarehouseId,
      p_review_due_at: input.reviewDueAt,
      p_notes: input.notes || null,
      p_lines: input.lines,
      p_idempotency_key: operationKey(`consignment-update:${input.consignmentId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async cancelConsignment(consignmentId: string, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('cancel_consignment_v1', {
      p_consignment_id: consignmentId,
      p_reason: reason,
      p_idempotency_key: operationKey(`consignment-cancel:${consignmentId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async setConsignmentOffer(input: { consignmentId: string; total: number | null; reason: string }) {
    assertOnline();
    const { data, error } = await supabase.rpc('set_consignment_offer_v1', {
      p_consignment_id: input.consignmentId, p_total: input.total, p_reason: input.reason,
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async deleteConsignment(input: { consignmentId: string; reason: string; returnToStock: boolean }) {
    assertOnline();
    const { data, error } = await supabase.rpc('delete_consignment_v1', {
      p_consignment_id: input.consignmentId, p_reason: input.reason,
      p_return_to_stock: input.returnToStock,
      p_idempotency_key: operationKey(`consignment-delete:${input.consignmentId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },
});
