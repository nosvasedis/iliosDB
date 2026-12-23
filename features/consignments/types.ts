import type {
  Consignment,
  ConsignmentAllocation,
  ConsignmentEvent,
  ConsignmentLine,
  ConsignmentPayment,
  ConsignmentReturn,
  ConsignmentSettlement,
} from '../../types';

export interface ConsignmentData {
  consignments: Consignment[];
  consignmentLines: ConsignmentLine[];
  consignmentAllocations: ConsignmentAllocation[];
  consignmentSettlements: ConsignmentSettlement[];
  consignmentPayments: ConsignmentPayment[];
  consignmentReturns: ConsignmentReturn[];
  consignmentEvents: ConsignmentEvent[];
}

export interface BulkConsignmentLineInput {
  product_sku: string;
  variant_suffix?: string;
  size_info?: string;
  cord_color?: string | null;
  enamel_color?: string | null;
  quantity: number;
  locked_unit_cost: number;
  locked_unit_price: number;
  price_override_reason?: string | null;
  order_line_id?: string | null;
  allocations?: Array<{ production_batch_id: string; quantity: number }>;
}

export interface BulkConsignmentGroupInput {
  customer_id: string;
  seller_id?: string | null;
  source_order_id?: string | null;
  source_warehouse_id: string;
  review_due_at?: string;
  notes?: string | null;
  lines: BulkConsignmentLineInput[];
}

export interface PendingConsignmentLineUpdate {
  id?: string;
  product_sku: string;
  variant_suffix?: string;
  size_info?: string;
  quantity: number;
  locked_unit_cost: number;
  locked_unit_price: number;
}

export interface UpdatePendingConsignmentInput {
  consignmentId: string;
  customerId: string;
  sourceWarehouseId: string;
  reviewDueAt: string;
  notes?: string | null;
  lines: PendingConsignmentLineUpdate[];
}
