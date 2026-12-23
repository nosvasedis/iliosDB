import type {
  RepairAttachment,
  RepairCharge,
  RepairCostLine,
  RepairCycle,
  RepairEvent,
  RepairIntake,
  RepairItem,
  RepairOriginType,
} from '../../types';

export interface RepairData {
  repairIntakes: RepairIntake[];
  repairItems: RepairItem[];
  repairCycles: RepairCycle[];
  repairCostLines: RepairCostLine[];
  repairCharges: RepairCharge[];
  repairAttachments: RepairAttachment[];
  repairEvents: RepairEvent[];
}

export interface RepairItemInput {
  origin_type: RepairOriginType;
  source_order_id?: string | null;
  source_order_line_id?: string | null;
  source_consignment_settlement_id?: string | null;
  product_sku?: string | null;
  variant_suffix?: string;
  size_info?: string;
  description: string;
  intake_condition?: string | null;
  accessories?: string | null;
  previous_repair_item_id?: string | null;
  priority?: 'Normal' | 'High';
  requires_setting?: boolean;
  requires_assembly?: boolean;
}

export interface RepairIntakeInput {
  customerId: string;
  sellerId?: string | null;
  notes?: string | null;
  items: RepairItemInput[];
}
