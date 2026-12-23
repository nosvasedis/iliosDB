import { withProtectedWrites } from '../../lib/appUpdates';
import { supabase } from '../../lib/supabase';
import type {
  RepairAttachment,
  RepairCharge,
  RepairCostLine,
  RepairCycle,
  RepairEvent,
  RepairIntake,
  RepairItem,
  RepairStatus,
} from '../../types';
import { assertOnline, operationKey, readRows, serverErrorMessage } from '../records/serverCall';
import type { RepairData, RepairIntakeInput } from './types';

export const repairRepository = withProtectedWrites({
  async getData(store = false): Promise<RepairData> {
    const [repairIntakes, repairItems, repairCycles, repairCostLines, repairCharges, repairAttachments, repairEvents] = await Promise.all([
      readRows<RepairIntake>('repair_intakes'),
      readRows<RepairItem>('repair_items'),
      readRows<RepairCycle>('repair_cycles'),
      readRows<RepairCostLine>('repair_cost_lines'),
      readRows<RepairCharge>('repair_charges'),
      readRows<RepairAttachment>('repair_attachments'),
      readRows<RepairEvent>('repair_events'),
    ]);
    return {
      repairIntakes,
      repairItems: repairItems
        .filter((item) => !store || (!item.source_order_id && !item.source_order_line_id))
        .map((item) => ({ ...item, received_at: item.created_at })),
      repairCycles,
      repairCostLines,
      repairCharges,
      repairAttachments,
      repairEvents,
    };
  },

  async createRepairIntake(input: RepairIntakeInput) {
    assertOnline();
    const { data, error } = await supabase.rpc('create_repair_intake_v1', {
      p_customer_id: input.customerId,
      p_seller_id: input.sellerId || null,
      p_items: input.items,
      p_notes: input.notes || null,
      p_idempotency_key: operationKey('repair-intake'),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async completeRepairQualityCheck(input: { repairItemId: string; passed: boolean; notes?: string; returnStage?: string }) {
    assertOnline();
    const { data, error } = await supabase.rpc('complete_repair_quality_check_v1', {
      p_repair_item_id: input.repairItemId,
      p_passed: input.passed,
      p_notes: input.notes || null,
      p_return_stage: input.returnStage || null,
      p_idempotency_key: operationKey(`repair-quality:${input.repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async markRepairDelivered(repairItemId: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('mark_repair_delivered_v1', {
      p_repair_item_id: repairItemId,
      p_idempotency_key: operationKey(`repair-delivered:${repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async setRepairExceptionState(repairItemId: string, status: Extract<RepairStatus, 'on_hold' | 'irreparable' | 'cancelled' | 'in_production'>, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('set_repair_exception_state_v1', {
      p_repair_item_id: repairItemId,
      p_status: status,
      p_reason: reason,
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async archiveRepairItem(repairItemId: string, archive: boolean, reason?: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('archive_repair_item_v1', {
      p_repair_item_id: repairItemId,
      p_archive: archive,
      p_reason: reason || (archive ? 'Αρχειοθέτηση' : 'Ανάκτηση από αρχείο'),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async deleteRepairItem(repairItemId: string, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('delete_repair_item_v1', {
      p_repair_item_id: repairItemId,
      p_reason: reason,
      p_idempotency_key: operationKey(`repair-delete:${repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async completeRepairProduction(repairItemId: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('complete_repair_production_v1', {
      p_repair_item_id: repairItemId,
      p_idempotency_key: operationKey(`repair-complete:${repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async removeRepairFromProduction(repairItemId: string, reason: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('remove_repair_from_production_v1', {
      p_repair_item_id: repairItemId,
      p_reason: reason,
      p_idempotency_key: operationKey(`repair-remove:${repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async returnRepairToProduction(repairItemId: string) {
    assertOnline();
    const { data, error } = await supabase.rpc('return_repair_to_production_v1', {
      p_repair_item_id: repairItemId,
      p_idempotency_key: operationKey(`repair-return:${repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async recordRepairCost(input: {
    repairItemId: string;
    costType: 'labor' | 'material' | 'component' | 'external';
    description: string;
    quantity: number;
    unitCost: number;
    productSku?: string | null;
    variantSuffix?: string;
    sizeInfo?: string;
    warehouseId?: string | null;
  }) {
    assertOnline();
    const { data, error } = await supabase.rpc('record_repair_cost_line_v1', {
      p_repair_item_id: input.repairItemId,
      p_cost_type: input.costType,
      p_description: input.description,
      p_quantity: input.quantity,
      p_unit_cost: input.unitCost,
      p_product_sku: input.productSku || null,
      p_variant_suffix: input.variantSuffix || '',
      p_size_info: input.sizeInfo || '',
      p_warehouse_id: input.warehouseId || null,
      p_idempotency_key: operationKey(`repair-cost:${input.repairItemId}`),
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async setRepairCharge(input: { repairItemId: string; chargeType: 'warranty' | 'chargeable' | 'unrecorded'; amount: number; paidAmount: number; notes?: string }) {
    assertOnline();
    const { data, error } = await supabase.rpc('set_repair_charge_v1', {
      p_repair_item_id: input.repairItemId,
      p_charge_type: input.chargeType,
      p_amount: input.amount,
      p_paid_amount: input.paidAmount,
      p_notes: input.notes || null,
    });
    if (error) throw new Error(serverErrorMessage(error));
    return data;
  },

  async createRepairLegalDraft(repairItemId: string): Promise<string> {
    assertOnline();
    const { data, error } = await supabase.rpc('create_repair_legal_draft_v1', {
      p_repair_item_id: repairItemId,
    });
    if (error) throw new Error(serverErrorMessage(error));
    return String(data);
  },

  async uploadRepairAttachment(repairItemId: string, file: File, attachmentType: 'intake' | 'quality' | 'other' = 'intake'): Promise<RepairAttachment> {
    assertOnline();
    const { data: slot, error: slotError } = await supabase.rpc('create_repair_attachment_slot_v1', {
      p_repair_item_id: repairItemId,
      p_file_name: file.name,
      p_content_type: file.type,
      p_attachment_type: attachmentType,
    });
    if (slotError) throw new Error(serverErrorMessage(slotError));
    const attachment = slot as RepairAttachment;
    const { error: uploadError } = await supabase.storage
      .from('repair-attachments')
      .upload(attachment.storage_path, file, { contentType: file.type, upsert: false });
    if (uploadError) throw new Error(serverErrorMessage(uploadError));
    return attachment;
  },

  async getAttachmentSignedUrl(path: string): Promise<string> {
    const { data, error } = await supabase.storage.from('repair-attachments').createSignedUrl(path, 900);
    if (error) throw new Error(serverErrorMessage(error));
    return data.signedUrl;
  },
});
