import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CONSIGNMENT_EVENT_LABELS, CONSIGNMENT_RETURN_STATUS_LABELS, CONSIGNMENT_STATUS_LABELS, FINANCIAL_STATUS_LABELS, FULFILLMENT_MODE_LABELS, SETTLEMENT_STATUS_LABELS } from '../../features/consignments';
import { REPAIR_CHARGE_TYPE_LABELS, REPAIR_COST_TYPE_LABELS, REPAIR_QUALITY_STATUS_LABELS, REPAIR_ATTACHMENT_TYPE_LABELS, REPAIR_EVENT_LABELS, REPAIR_ORIGIN_LABELS, REPAIR_STATUS_LABELS } from '../../features/repairs';

const dictionaries = [
  CONSIGNMENT_STATUS_LABELS,
  CONSIGNMENT_EVENT_LABELS,
  FINANCIAL_STATUS_LABELS,
  SETTLEMENT_STATUS_LABELS,
  CONSIGNMENT_RETURN_STATUS_LABELS,
  REPAIR_STATUS_LABELS,
  REPAIR_ORIGIN_LABELS,
  REPAIR_EVENT_LABELS,
  REPAIR_ATTACHMENT_TYPE_LABELS,
  REPAIR_QUALITY_STATUS_LABELS,
  REPAIR_CHARGE_TYPE_LABELS,
  REPAIR_COST_TYPE_LABELS,
  FULFILLMENT_MODE_LABELS,
];

const forbiddenVisibleLiterals = [
  '>Repair<', '>Order<', '>Stock<', '>Component<', '>Manual<', '>No Img<',
  '>Unisex<', '>Auth code<', '>Cloud<', '>Local<', '>Email<', '>Master<',
];

const guardedFiles = [
  'components/consignments/BulkConsignmentWorkbench.tsx',
  'components/consignments/ConsignmentBadge.tsx',
  'components/consignments/FulfillmentModeToggle.tsx',
  'components/repairs/RepairBadge.tsx',
  'components/repairs/RepairStageBadge.tsx',
  'components/records/recordUi.tsx',
  'components/consignments/QuickConsignmentForm.tsx',
  'components/consignments/SettleConsignmentModal.tsx',
  'components/consignments/ConsignmentOfferDialog.tsx',
  'components/consignments/DeleteConsignmentDialog.tsx',
  'components/repairs/QuickRepairForm.tsx',
  'components/records/CustomerSearchSelect.tsx',
  'components/consignments/ConsignmentEditModal.tsx',
  'components/records/PieceThumb.tsx',
  'components/consignments/ConsignmentsPage.tsx',
  'components/consignments/CustomerAccount.tsx',
  'components/consignments/ConsignmentNote.tsx',
  'components/consignments/ConsignmentOperations.tsx',
  'components/repairs/RepairsPage.tsx',
  'components/repairs/RepairTicket.tsx',
  'components/repairs/RepairSheet.tsx',
  'components/repairs/RepairOperations.tsx',
  'components/records/operationParts.tsx',
  'components/CustomerDetailsModal.tsx',
  'components/production/ProductionFinderResultRow.tsx',
  'components/ProductionBatchCard.tsx',
  'components/ProductionPage.tsx',
  'components/OrderBuilder/OrderItemsPanel.tsx',
  'components/mobile/MobileOrderBuilder.tsx',
  'components/mobile/MobileSetupScreen.tsx',
  'components/legal/legalPrintShared.tsx',
];

const inventoryFiles = [
  'components/inventory/InventoryWorkspace.tsx',
  'components/inventory/InventoryStockList.tsx',
  'components/inventory/InventoryItemDrawer.tsx',
  'components/inventory/InventoryAdminDialogs.tsx',
  'components/inventory/StockEntryDialog.tsx',
  'components/inventory/ui/StockControls.tsx',
  'components/inventory/InventoryPostingDialog.tsx',
  'components/inventory/InventoryCountSessionDialog.tsx',
  'components/inventory/InventoryAvailabilityNote.tsx',
  'components/suppliers/SupplierReceiptModal.tsx',
  'components/mobile/MobileProductDetails.tsx',
  'components/mobile/MobileDashboard.tsx',
  'components/employee/EmployeeRegistry.tsx',
  'components/mobile/MobileRegistry.tsx',
  'components/ProductRegistry.tsx',
  'components/PriceListPage.tsx',
];

describe('ελληνική παρουσίαση Παρακαταθηκών και Επισκευών', () => {
  it('έχει ελληνική ετικέτα για κάθε δηλωμένη κατάσταση', () => {
    for (const dictionary of dictionaries) {
      expect(Object.keys(dictionary).length).toBeGreaterThan(0);
      for (const label of Object.values(dictionary)) {
        expect(label.trim()).not.toBe('');
        expect(label).toMatch(/[Α-Ωα-ωΆ-Ώά-ώ]/);
      }
    }
    expect(CONSIGNMENT_EVENT_LABELS.updated).toMatch(/[Α-Ωα-ωΆ-Ώά-ώ]/);
  });

  it('απορρίπτει γνωστές αγγλικές ορατές ετικέτες στις κρίσιμες οθόνες', () => {
    const source = guardedFiles
      .map((file) => readFileSync(resolve(process.cwd(), file), 'utf8'))
      .join('\n');

    for (const literal of forbiddenVisibleLiterals) {
      expect(source, `Βρέθηκε μη εγκεκριμένη ορατή ετικέτα ${literal}`).not.toContain(literal);
    }
  });

  it('κρατά την Αποθήκη και το Αρχείο παραστατικών χωρίς αγγλικές ετικέτες', () => {
    const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
    const inventory = inventoryFiles.map(read).join('\n');
    for (const literal of ['No results', 'Add warehouse', 'No Image', 'Start session', 'Submit batch']) {
      expect(inventory, `Βρέθηκε αγγλική ετικέτα ${literal}`).not.toContain(literal);
    }
    expect(inventory).not.toMatch(/["']Scan Stock["']|\|\|\s*["']User["']/);

    const archive = read('components/legal/LegalArchiveWorkspace.tsx');
    for (const literal of ['Ποιότητα match', 'Όλα τα matches', 'Πλήρη matches', 'Μερικά matches', 'Χωρίς match', 'guessing', 'μαθημένο alias', 'χωρίς itemCode', 'χωρίς SKU', 'Proforma']) {
      expect(archive, `Βρέθηκε αγγλική ετικέτα ${literal}`).not.toContain(`'${literal}'`);
      expect(archive, `Βρέθηκε αγγλική ετικέτα ${literal}`).not.toContain(`>${literal}<`);
    }
  });
});
