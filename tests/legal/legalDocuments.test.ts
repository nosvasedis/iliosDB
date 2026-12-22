import { describe, expect, it } from 'vitest';
import { AADE_ISSUABLE_DOCUMENT_TYPES, Customer, MaterialType, Order, Product, ProductionType } from '../../types';
import {
  AADE_REVENUE_CLASSIFICATION_COMBINATIONS,
  AADE_VAT_CATEGORY_LINE_OPTIONS,
  AADE_VAT_CATEGORY_OPTIONS,
  AADE_VAT_EXEMPTION_CATEGORY_OPTIONS,
  formatAadeIncomeCategoryLabel,
  formatAadeIncomeTypeLabel,
  formatGreekRetryDuration,
  getAadeProxyErrorMessage,
  getAadeRateLimitRetrySeconds,
  getAadeVatExemptionCategoryLabel,
  getAllowedIncomeTypeOptions,
  applyAutomaticLegalItemClassification,
  applyCustomerVatProfileToLegalDocument,
  applyIssuerSettingsToDocument,
  applyLegalDocumentDeliveryToggle,
  buildAadeInvoiceXml,
  buildAadeTransmittedDocsQuery,
  documentIncludesDeliveryNote,
  formatCountryDisplayName,
  formatSbzDispatchPlace,
  isEmptyTransmittedDocsResponse,
  toAadeQueryDate,
  buildLegalDocumentFromOrder,
  buildLegalDocumentFromShipment,
  buildCounterpartFromCustomer,
  buildManualLegalDocument,
  getAadeDocumentTypeForKind,
  buildManualProforma,
  buildProformaFromOrder,
  buildPublicVatLookupResult,
  canPrintLegalDocument,
  canPrintProforma,
  convertProformaToLegalDraft,
  getLegalOfficialPrintValidationIssues,
  isOfficialLegalDocumentPrint,
  isWholesaleAadeDocumentType,
  serializeLegalDocumentLineForDb,
  createManualLegalDocumentLine,
  DEFAULT_LEGAL_SETTINGS,
  PAYMENT_METHOD_CODES,
  parseAadeResponseXml,
  parseTransmittedDocumentsXml,
  applyLegalLineDiscount,
  recalculateLegalDocument,
  recalculateProforma,
  isAadeVatExemptionCategory,
  isValidGreekVatNumber,
  validateLegalDocument,
  vatRateToAadeCategory,
  buildLegalNumberingAlignmentPlan,
  formatLegalNumberingAlignmentMessage,
  getDocumentKindFromAadeType,
  getLegalDocumentCatalogProducts,
  getLegalDocumentDeletePrompt,
  getLegalDocumentKindLabel,
  getLegalCatalogLineDetails,
  getLegalProductLineDescription,
  getHighestAadeMark,
  LEGAL_VIRTUAL_REPAIR_PRODUCT,
  LEGAL_VIRTUAL_SHIPPING_PRODUCT,
  normalizeLegalSeriesKey,
  parseLegalDocumentAa,
  parseLegalPartyAddress,
  resolveWholesaleAadeSyncDocumentTypes,
  MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY,
  MOUNT_ATHOS_VAT_EXEMPTION_NOTE,
} from '../../utils/legalDocuments';
import type { LegalDocument, LegalNumberingSequence } from '../../types';

const settings = {
  ...DEFAULT_LEGAL_SETTINGS,
  issuer: {
    ...DEFAULT_LEGAL_SETTINGS.issuer,
    business_name: 'ILIOS TEST',
    name: 'ILIOS TEST',
    vat_number: '094259216',
    address: { street: 'Test', number: '1', postal_code: '11111', city: 'Athens' },
  },
  loading_address: { street: 'Test', number: '1', postal_code: '11111', city: 'Athens' },
};

const customer: Customer = {
  id: 'customer-1',
  full_name: 'B2B Customer',
  vat_number: '987654324',
  address: 'Client Street 2 22222 Athens',
  phone: '2100000000',
  created_at: '2026-06-11T08:00:00.000Z',
};

const product: Product = {
  sku: 'RNG001',
  prefix: 'RNG',
  category: 'Δαχτυλίδι',
  description: 'Silver ring',
  gender: 'Unisex' as any,
  image_url: null,
  weight_g: 2,
  plating_type: 'None' as any,
  production_type: ProductionType.InHouse,
  active_price: 100,
  draft_price: 100,
  selling_price: 100,
  stock_qty: 10,
  sample_qty: 0,
  molds: [],
  is_component: false,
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

const baseOrder: Order = {
  id: 'order-1',
  customer_id: customer.id,
  customer_name: customer.full_name,
  customer_phone: customer.phone,
  created_at: '2026-06-11T08:00:00.000Z',
  status: 'Pending' as any,
  total_price: 248,
  vat_rate: 0.24,
  discount_percent: 0,
  items: [
    {
      sku: product.sku,
      quantity: 2,
      price_at_order: 100,
      line_id: 'line-1',
    },
  ],
};

describe('legal document helpers', () => {
  it('distinguishes correlated and non-correlated credit invoice labels', () => {
    expect(getLegalDocumentKindLabel('credit', '5.1')).toBe('Πιστωτικό Τιμολόγιο / Συσχετιζόμενο');
    expect(getLegalDocumentKindLabel('credit', '5.2')).toBe('Πιστωτικό Τιμολόγιο / Μη Συσχετιζόμενο');
    expect(getLegalDocumentKindLabel('invoice', '1.1')).toBe('Τιμολόγιο Πώλησης');
    expect(getLegalDocumentKindLabel('invoice', '2.1')).toBe('Τιμολόγιο Παροχής Υπηρεσιών');
  });

  it('maps Greek VAT rates to AADE VAT categories', () => {
    expect(vatRateToAadeCategory(0.24)).toBe(1);
    expect(vatRateToAadeCategory(0.17)).toBe(4);
    expect(vatRateToAadeCategory(0.09)).toBe(5);
    expect(vatRateToAadeCategory(0.04)).toBe(6);
    expect(vatRateToAadeCategory(0.03)).toBe(9);
    expect(vatRateToAadeCategory(0)).toBe(7);
  });

  it('lists official AADE payment and VAT appendix codes used by the editor', () => {
    expect(PAYMENT_METHOD_CODES).toEqual([5, 1, 2, 3, 4, 6, 7, 8]);
    expect(AADE_VAT_CATEGORY_OPTIONS.map((option) => option.category)).toEqual([1, 4, 2, 5, 3, 6, 9, 7, 8, 10]);
    expect(AADE_VAT_CATEGORY_LINE_OPTIONS.map((option) => option.category)).toEqual([1, 4, 2, 5, 3, 6, 9, 7, 10]);
    expect(AADE_VAT_EXEMPTION_CATEGORY_OPTIONS.map((option) => option.category)).toEqual(
      Array.from({ length: 31 }, (_, index) => index + 1),
    );
    expect(AADE_VAT_EXEMPTION_CATEGORY_OPTIONS.every((option) => option.label.length > 8 && option.guidance.length > 20)).toBe(true);
    expect(getAadeVatExemptionCategoryLabel(16)).toBe('16 - Χωρίς ΦΠΑ - άρθρο 45 του Κώδικα ΦΠΑ');
    expect(getAadeVatExemptionCategoryLabel(31)).toContain('IOSS');
    expect(isAadeVatExemptionCategory(1)).toBe(true);
    expect(isAadeVatExemptionCategory(31)).toBe(true);
    expect(isAadeVatExemptionCategory(0)).toBe(false);
    expect(isAadeVatExemptionCategory(-1)).toBe(false);
    expect(AADE_REVENUE_CLASSIFICATION_COMBINATIONS['1.1']).toContainEqual(['category1_2', 'E3_561_001']);
    expect(AADE_REVENUE_CLASSIFICATION_COMBINATIONS['2.1']).toContainEqual(['category1_3', 'E3_561_001']);
    expect(AADE_REVENUE_CLASSIFICATION_COMBINATIONS['2.1']).toContainEqual(['category1_3', 'E3_561_002']);
    expect(AADE_REVENUE_CLASSIFICATION_COMBINATIONS['2.1']).toContainEqual(['category1_3', 'E3_561_007']);
    expect(AADE_REVENUE_CLASSIFICATION_COMBINATIONS['2.1']).toContainEqual(['category1_3', 'E3_563']);
    expect(AADE_REVENUE_CLASSIFICATION_COMBINATIONS['9.3']).toEqual([['category3', '']]);
    expect(formatAadeIncomeTypeLabel('E3_561_001')).toBe('Χονδρικές πωλήσεις σε επαγγελματίες (E3_561_001)');
    expect(formatAadeIncomeCategoryLabel('category1_2')).toBe('Πώληση προϊόντων (category1_2)');
    expect(getAllowedIncomeTypeOptions('1.1', 'category1_2').map((option) => option.value)).toEqual([
      'E3_561_001',
      'E3_561_002',
      'E3_561_007',
    ]);
  });

  it('adds με συνθ. πέτρα after the product kind only when the variant has a stone suffix', () => {
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'LE')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'XLE')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'AK')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'PAX')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'AI')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'SB')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'AX')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'TG')).toBe(
      'Δαχτυλίδι με συνθ. πέτρα · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'X')).toBe(
      'Δαχτυλίδι · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product, product.sku, [product], [], 'P')).toBe(
      'Δαχτυλίδι · Ασήμι 925° · 2,00gr',
    );
    expect(getLegalProductLineDescription(product)).toBe('Δαχτυλίδι · Ασήμι 925° · 2,00gr');
  });

  it('invoices only sold pieces and keeps consigned pieces on the delivery note', () => {
    const params = {
      order: {
        ...baseOrder,
        discount_percent: 0,
        items: [
          { sku: product.sku, quantity: 1, price_at_order: 100, line_id: 'sale' },
          { sku: product.sku, quantity: 2, price_at_order: 100, line_id: 'cons', fulfillment_mode: 'consignment' as const },
        ],
      },
      customer,
      products: [product],
      settings,
    };
    const invoice = buildLegalDocumentFromOrder({ ...params, kind: 'invoice', aadeDocumentType: '1.1' });
    expect(invoice.lines.map((line) => line.line_id)).toEqual(['sale']);
    expect(invoice.totals.net).toBe(100);
    const note = buildLegalDocumentFromOrder({ ...params, kind: 'delivery_note', aadeDocumentType: '9.3' });
    expect(note.lines.map((line) => line.line_id)).toEqual(['sale', 'cons']);
  });

  it('uses the stone phrase in invoice and catalog lines with a stone suffix', () => {
    const pendant: Product = { ...product, sku: 'PN001', prefix: 'PN', category: 'Μενταγιόν' };
    const document = buildLegalDocumentFromOrder({
      order: {
        ...baseOrder,
        items: [{
          sku: pendant.sku,
          variant_suffix: 'PAK',
          quantity: 1,
          price_at_order: 100,
          line_id: 'line-1',
        }],
      },
      customer,
      products: [pendant],
      settings,
      kind: 'invoice',
    });
    expect(document.lines[0]?.description).toBe('Μενταγιόν με συνθ. πέτρα · Ασήμι 925° · 2,00gr');

    const catalogDetails = getLegalCatalogLineDetails(pendant, settings, 'HAI', '1.1', [pendant], []);
    expect(catalogDetails.description).toBe('Μενταγιόν με συνθ. πέτρα · Ασήμι 925° · 2,00gr');
  });

  it('appends the automatic total weight after the common silver material', () => {
    const details = getLegalProductLineDescription(product);
    expect(details).toBe('Δαχτυλίδι · Ασήμι 925° · 2,00gr');

    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    expect(document.lines[0]?.description).toBe('Δαχτυλίδι · Ασήμι 925° · 2,00gr');
    expect(document.lines[0]?.source_metadata).toMatchObject({
      invoice_total_weight_g: 2,
      invoice_total_weight_source: 'automatic',
    });
  });

  it('formats a manual total weight with two decimals and stores its source', () => {
    const manualProduct = { ...product, invoice_total_weight_g: 5.5 };
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [manualProduct],
      settings,
      kind: 'invoice',
    });

    expect(document.lines[0]?.description).toBe('Δαχτυλίδι · Ασήμι 925° · 5,50gr');
    expect(document.lines[0]?.source_metadata).toMatchObject({
      invoice_total_weight_g: 5.5,
      invoice_total_weight_source: 'manual',
    });
  });

  it('uses the same master weight for catalog selection and shipment drafts', () => {
    const weightedProduct = { ...product, invoice_total_weight_g: 5.5 };
    const catalogDetails = getLegalCatalogLineDetails(weightedProduct, settings, 'X', '1.1', [weightedProduct], []);
    expect(catalogDetails.description).toBe('Δαχτυλίδι · Ασήμι 925° · 5,50gr');
    expect(catalogDetails.source_metadata.invoice_total_weight_source).toBe('manual');

    const document = buildLegalDocumentFromShipment({
      order: baseOrder,
      shipment: {
        id: 'shipment-1',
        order_id: baseOrder.id,
        shipment_number: 1,
        shipped_at: '2026-06-11T09:00:00.000Z',
        shipped_by: 'Tester',
        created_at: '2026-06-11T09:00:00.000Z',
      },
      shipmentItems: [{
        id: 'shipment-item-1',
        shipment_id: 'shipment-1',
        sku: weightedProduct.sku,
        variant_suffix: 'X',
        quantity: 1,
        price_at_order: 100,
        line_id: 'line-1',
      }],
      customer,
      products: [weightedProduct],
      materials: [],
      settings,
      kind: 'delivery_note',
    });
    expect(document.lines[0]?.description).toBe('Δαχτυλίδι · Ασήμι 925° · 5,50gr');
    expect(document.lines[0]?.source_metadata?.invoice_total_weight_source).toBe('manual');
  });

  it('keeps the old description and emits only a warning when recipe weight is unknown', () => {
    const incompleteProduct: Product = {
      ...product,
      recipe: [{ type: 'raw', id: 'material-1', quantity: 2 }],
    };
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [incompleteProduct],
      materials: [{
        id: 'material-1',
        name: 'Κορδόνι',
        type: MaterialType.Cord,
        cost_per_unit: 1,
        unit: 'τεμ',
        unit_weight_g: null,
      }],
      settings,
      kind: 'invoice',
    });

    expect(document.lines[0]?.description).toBe('Δαχτυλίδι · Ασήμι 925°');
    expect(document.lines[0]?.source_metadata?.invoice_total_weight_source).toBe('missing');
    const issues = validateLegalDocument(document, document.lines);
    expect(issues.some((issue) => issue.field.endsWith('invoice_total_weight') && issue.severity === 'warning')).toBe(true);
    expect(issues.some((issue) => issue.field.endsWith('invoice_total_weight') && issue.severity === 'error')).toBe(false);

    const proforma = buildProformaFromOrder({
      order: baseOrder,
      customer,
      products: [incompleteProduct],
      materials: [{
        id: 'material-1',
        name: 'Κορδόνι',
        type: MaterialType.Cord,
        cost_per_unit: 1,
        unit: 'τεμ',
        unit_weight_g: null,
      }],
      settings,
    });
    expect(proforma.lines[0]?.description).toBe('Δαχτυλίδι · Ασήμι 925°');
    expect(proforma.lines[0]?.source_metadata?.invoice_total_weight_source).toBe('missing');
  });

  it('uses Επισκευή Κοσμημάτων and 1 euro as the catalog defaults for code 001', () => {
    const details = getLegalCatalogLineDetails(LEGAL_VIRTUAL_REPAIR_PRODUCT, settings, null, '2.1');

    expect(details).toMatchObject({
      sku: '001',
      item_code: '001',
      description: 'Επισκευή Κοσμημάτων',
      unit_price: 1,
    });
    expect(details.income_classification).toMatchObject({
      classification_category: 'category1_3',
      classification_type: 'E3_561_001',
    });
    expect(getLegalProductLineDescription(LEGAL_VIRTUAL_REPAIR_PRODUCT)).toBe('Επισκευή Κοσμημάτων');
  });

  it('builds an invoice draft with totals and revenue classification', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
      userName: 'Tester',
    });

    expect(document.totals.net).toBe(200);
    expect(document.totals.vat).toBe(48);
    expect(document.totals.gross).toBe(248);
    expect(document.revenue_classification[0].classification_type).toBe('E3_561_001');
    expect(validateLegalDocument(document, document.lines)).toEqual([]);
  });

  it('blocks zero-VAT documents without an exemption category', () => {
    const zeroVatDocument = buildLegalDocumentFromOrder({
      order: { ...baseOrder, vat_rate: 0 },
      customer,
      products: [product],
      settings: { ...settings, default_vat_exemption_category: null },
      kind: 'invoice',
    });

    expect(validateLegalDocument(zeroVatDocument, zeroVatDocument.lines).some((issue) =>
      issue.field.includes('vat_exemption')
    )).toBe(true);
  });

  it('blocks VAT exemption values outside the official myDATA 1-31 list', () => {
    const zeroVatDocument = buildLegalDocumentFromOrder({
      order: { ...baseOrder, vat_rate: 0 },
      customer,
      products: [product],
      settings: { ...settings, default_vat_exemption_category: 16 },
      kind: 'invoice',
    });

    const issues = validateLegalDocument(
      { ...zeroVatDocument, vat_exemption_category: -1 },
      zeroVatDocument.lines,
    );

    expect(issues.some((issue) => issue.field === 'vat_exemption_category')).toBe(true);
  });

  it('builds AADE invoice XML with payment, VAT and classification payloads', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    const xml = buildAadeInvoiceXml({ ...document, series: 'TIM', aa: '1' }, document.lines);

    expect(xml).toContain('<invoiceType>1.1</invoiceType>');
    expect(xml).toContain('<paymentMethods>');
    expect(xml).toContain('<vatCategory>1</vatCategory>');
    expect(xml).toContain('xmlns:icls="https://www.aade.gr/myDATA/incomeClassificaton/v1.0"');
    expect(xml).toContain('<icls:classificationType>E3_561_001</icls:classificationType>');
    expect(xml).not.toContain('<itemCode>');
    expect(xml).not.toMatch(/<issuer>[\s\S]*<address>/);
    expect(xml).not.toMatch(/<counterpart>[\s\S]*<address>/);
    expect(xml.indexOf('<invoiceHeader>')).toBeLessThan(xml.indexOf('<paymentMethods>'));
    expect(xml).not.toContain('<isDeliveryNote>');
    expect(validateLegalDocument(document, document.lines).some((issue) => issue.field.startsWith('delivery'))).toBe(false);
  });

  it('toggles combined invoice-delivery mode without affecting plain invoices', () => {
    const invoice = buildManualLegalDocument({ settings, kind: 'invoice', customer });
    expect(documentIncludesDeliveryNote(invoice)).toBe(false);

    const withDelivery = applyLegalDocumentDeliveryToggle(invoice, true, settings, customer);
    expect(withDelivery.document_kind).toBe('invoice_delivery');
    expect(documentIncludesDeliveryNote(withDelivery)).toBe(true);
    expect(withDelivery.delivery?.dispatch_date).toBeTruthy();

    const backToInvoice = applyLegalDocumentDeliveryToggle(withDelivery, false, settings, customer);
    expect(backToInvoice.document_kind).toBe('invoice');
    expect(documentIncludesDeliveryNote(backToInvoice)).toBe(false);
    expect(backToInvoice.delivery?.dispatch_method).toBe('Μεταφορική');
    expect(backToInvoice.delivery?.dispatch_date).toBeFalsy();

    const serviceInvoice = buildManualLegalDocument({ settings, kind: 'invoice', customer, aadeDocumentType: '2.1' });
    expect(applyLegalDocumentDeliveryToggle(serviceInvoice, true, settings, customer)).toBe(serviceInvoice);
    expect(serviceInvoice.aade_document_type).toBe('2.1');
    expect(documentIncludesDeliveryNote(serviceInvoice)).toBe(false);
  });

  it('shows localized country names while keeping ISO codes for transmission', () => {
    expect(formatCountryDisplayName('GR')).toBe('Ελλάδα');
    expect(formatCountryDisplayName('EL')).toBe('Ελλάδα');
    expect(formatCountryDisplayName('DE')).toBe('Γερμανία');
    expect(formatSbzDispatchPlace({ street: 'Unter den Linden', number: '1', postal_code: '10117', city: 'Berlin' }, 'DE')).toBe('Unter den Linden 1, 10117 Berlin, Γερμανία');
    const document = buildManualLegalDocument({ settings, kind: 'invoice', customer });
    const xml = buildAadeInvoiceXml({ ...document, series: 'TIM', aa: '1' }, document.lines);
    expect(xml).toContain('<country>GR</country>');
    expect(xml).not.toContain('<country>Ελλάδα</country>');
  });

  it('applies saved issuer identity to editable drafts only', () => {
    const draft = buildManualLegalDocument({ settings, kind: 'invoice', customer });
    const nextSettings = {
      ...settings,
      issuer: { ...settings.issuer, activity: 'ΚΑΤΑΣΚΕΥΗ & ΕΜΠΟΡΙΑ ΚΟΣΜΗΜΑΤΩΝ' },
    };
    expect(applyIssuerSettingsToDocument(draft, nextSettings).issuer.activity).toBe('ΚΑΤΑΣΚΕΥΗ & ΕΜΠΟΡΙΑ ΚΟΣΜΗΜΑΤΩΝ');
    expect(applyIssuerSettingsToDocument({ ...draft, status: 'issued' }, nextSettings).issuer.activity).toBe(draft.issuer.activity);
  });

  it('marks combined invoice-delivery documents as delivery notes in XML', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice_delivery',
    });
    const xml = buildAadeInvoiceXml({ ...document, series: 'TDA', aa: '1' }, document.lines);

    expect(xml).toContain('<invoiceType>1.1</invoiceType>');
    expect(xml).toContain('<isDeliveryNote>true</isDeliveryNote>');
    expect(xml).toContain('<dispatchDate>');
    expect(xml).toContain('<itemDescr>Δαχτυλίδι · Ασήμι 925° · 2,00gr</itemDescr>');
    expect(xml).toContain('<itemCode>RNG001</itemCode>');
    expect(xml.indexOf('<itemCode>')).toBeLessThan(xml.indexOf('<itemDescr>'));
    expect(xml.indexOf('<itemDescr>')).toBeLessThan(xml.indexOf('<quantity>'));
    expect(xml.indexOf('<quantity>')).toBeLessThan(xml.indexOf('<incomeClassification>'));
  });

  it('serializes an omitted series as the official no-series namespace 0', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    const xml = buildAadeInvoiceXml({ ...document, series: '', aa: '1' }, document.lines);

    expect(xml).toContain('<series>0</series>');
  });

  it('classifies catalog shipping code 000 centrally as category1_3', () => {
    const shippingOrder = {
      ...baseOrder,
      items: [{ ...baseOrder.items[0], sku: '000', quantity: 1, price_at_order: 5 }],
    };
    const document = buildLegalDocumentFromOrder({
      order: shippingOrder,
      customer,
      products: [LEGAL_VIRTUAL_SHIPPING_PRODUCT],
      settings,
      kind: 'invoice',
    });

    expect(document.lines![0].income_classification).toMatchObject({
      classification_category: 'category1_3',
      classification_type: 'E3_561_001',
      amount: 5,
    });
    expect(document.lines![0].source_metadata?.invoice_total_weight_source).toBeUndefined();
    expect(validateLegalDocument(document, document.lines).some((issue) => issue.field.endsWith('invoice_total_weight'))).toBe(false);
    expect(buildAadeInvoiceXml({ ...document, series: 'TIM', aa: '1' }, document.lines))
      .toContain('<icls:classificationCategory>category1_3</icls:classificationCategory>');
  });

  it('keeps virtual shipping available only in the legal catalog', () => {
    const legalCatalog = getLegalDocumentCatalogProducts([
      product,
      { ...product, sku: '000', prefix: '000', description: 'legacy database row' },
      { ...product, sku: '001', prefix: '001', description: 'legacy repair row' },
    ]);

    expect(legalCatalog.filter((item) => item.sku === '000')).toHaveLength(1);
    expect(legalCatalog.filter((item) => item.sku === '001')).toHaveLength(1);
    expect(legalCatalog[0]).toBe(LEGAL_VIRTUAL_SHIPPING_PRODUCT);
    expect(legalCatalog[1]).toBe(LEGAL_VIRTUAL_REPAIR_PRODUCT);
    expect(legalCatalog[0]).toMatchObject({
      sku: '000',
      category: 'Μεταφορικά',
      description: 'Μεταφορικά',
      selling_price: 6,
      stock_qty: 0,
    });
  });

  it('groups official AADE retail receipts as invoices when reading the archive', () => {
    expect(getDocumentKindFromAadeType('11.1')).toBe('invoice');
    expect(getDocumentKindFromAadeType('9.1')).toBe('delivery_note');
  });

  it('maps credential-free VIES results into the unified VAT lookup model', () => {
    const result = buildPublicVatLookupResult('EL094259216', {
      source: 'vies',
      name: 'ΔΟΚΙΜΑΣΤΙΚΗ ΕΠΙΧΕΙΡΗΣΗ',
      address: 'ΕΡΜΟΥ 1 10563 - ΑΘΗΝΑ',
      phone: null,
      email: null,
    }, '2026-07-29');

    expect(result).toMatchObject({
      source: 'vies',
      vatNumber: '094259216',
      businessName: 'ΔΟΚΙΜΑΣΤΙΚΗ ΕΠΙΧΕΙΡΗΣΗ',
      active: null,
      normalVatRegime: null,
      address: {
        street: 'ΕΡΜΟΥ',
        number: '1',
        postalCode: '10563',
        city: 'ΑΘΗΝΑ',
      },
    });
  });

  it('uses the official non-E3 classification for delivery notes', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'delivery_note',
    });
    const xml = buildAadeInvoiceXml({ ...document, series: 'DA', aa: '1' }, document.lines);
    const errors = validateLegalDocument(document, document.lines).filter((issue) => issue.severity === 'error');

    expect(document.aade_document_type).toBe('9.3');
    expect(document.lines![0].income_classification).toMatchObject({
      classification_category: 'category3',
      classification_type: '',
    });
    expect(xml).toContain('<icls:classificationCategory>category3</icls:classificationCategory>');
    expect(xml).not.toContain('<icls:classificationType>');
    expect(errors).toEqual([]);
  });

  it('rejects fake Greek VAT numbers before AADE submission', () => {
    expect(isValidGreekVatNumber('999999999')).toBe(false);
    expect(isValidGreekVatNumber('094259216')).toBe(true);

    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer: { ...customer, vat_number: '999999999' },
      products: [product],
      settings: {
        ...settings,
        issuer: { ...settings.issuer, vat_number: '999999999' },
      },
      kind: 'invoice',
    });
    const issues = validateLegalDocument(document, document.lines).filter((issue) => issue.severity === 'error');
    expect(issues.some((issue) => issue.field === 'issuer.vat_number')).toBe(true);
    expect(issues.some((issue) => issue.field === 'counterpart.vat_number')).toBe(true);
  });

  it('parses wrapped and encoded AADE error responses', () => {
    const parsed = parseAadeResponseXml(`<string xmlns="http://schemas.microsoft.com/2003/10/Serialization/">&lt;ResponseDoc&gt;&lt;response&gt;&lt;statusCode&gt;XMLSyntaxError&lt;/statusCode&gt;&lt;errors&gt;&lt;error&gt;&lt;message&gt;invalid child element itemCode&lt;/message&gt;&lt;/error&gt;&lt;/errors&gt;&lt;/response&gt;&lt;/ResponseDoc&gt;</string>`);
    expect(parsed.statusCode).toBe('XMLSyntaxError');
    expect(parsed.errors.join(' ')).toContain('invalid child element itemCode');
  });

  it('parses AADE response XML and gates legal printing on MARK plus QR', () => {
    const parsed = parseAadeResponseXml(`
      <ResponseDoc>
        <response>
          <statusCode>Success</statusCode>
          <invoiceUid>UID-1</invoiceUid>
          <invoiceMark>400000001</invoiceMark>
          <authenticationCode>AUTH</authenticationCode>
          <qrUrl>https://example.test/qr</qrUrl>
        </response>
      </ResponseDoc>
    `);

    expect(parsed.statusCode).toBe('Success');
    expect(parsed.invoiceMark).toBe('400000001');

    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    expect(canPrintLegalDocument(document)).toBe(true);
    expect(isOfficialLegalDocumentPrint(document)).toBe(false);
    const issuedDocument = {
      ...document,
      status: 'issued',
      provider: 'sbz',
      series: 'TIM',
      aa: '1',
      aade_mark: parsed.invoiceMark,
      aade_uid: parsed.invoiceUid,
      authentication_code: parsed.authenticationCode,
      qr_url: parsed.qrUrl,
    } as LegalDocument;
    expect(isOfficialLegalDocumentPrint(issuedDocument, document.lines)).toBe(true);
    expect(getLegalOfficialPrintValidationIssues(issuedDocument, document.lines)).toEqual([]);
    expect(canPrintLegalDocument(issuedDocument, document.lines)).toBe(true);
    expect(isOfficialLegalDocumentPrint({
      ...issuedDocument,
      authentication_code: null,
    }, document.lines)).toBe(false);
    expect(isOfficialLegalDocumentPrint({
      ...issuedDocument,
      aade_uid: null,
    }, document.lines)).toBe(false);
    expect(isOfficialLegalDocumentPrint({
      ...issuedDocument,
      totals: { ...issuedDocument.totals, gross: issuedDocument.totals.gross + 1 },
    }, document.lines)).toBe(false);
    expect(isOfficialLegalDocumentPrint({
      ...issuedDocument,
      status: 'cancelled',
      cancellation_mark: '500000001',
    }, document.lines)).toBe(true);
  });

  it('recalculates manually edited document lines and document totals', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    const manualLine = createManualLegalDocumentLine({
      documentId: document.id,
      lineNumber: 2,
      settings,
      sku: 'CUSTOM',
      description: 'Manual service line',
      quantity: 3,
      unitPrice: 10,
      vatRate: 0.24,
    });

    const updated = recalculateLegalDocument(document, [
      { ...document.lines![0], quantity: 1, unit_price: 80 },
      manualLine,
    ], settings);

    expect(updated.lines.map((line) => line.line_number)).toEqual([1, 2]);
    expect(updated.lines[0].net_value).toBe(80);
    expect(updated.lines[0].vat_amount).toBe(19.2);
    expect(updated.lines[1].net_value).toBe(30);
    expect(updated.document.totals).toMatchObject({ net: 110, vat: 26.4, gross: 136.4, quantity: 4 });
    expect(updated.document.revenue_classification.reduce((sum, item) => sum + item.amount, 0)).toBe(110);
    expect(updated.document.revenue_classification).toEqual([
      expect.objectContaining({ classification_category: 'category1_1', amount: 110 }),
    ]);
  });

  it('applies the Mount Athos customer profile over an existing taxable order', () => {
    const athosCustomer: Customer = {
      ...customer,
      id: 'customer-athos',
      vat_rate: 0,
      vat_exemption_category: MOUNT_ATHOS_VAT_EXEMPTION_CATEGORY,
      vat_exemption_legal_note: MOUNT_ATHOS_VAT_EXEMPTION_NOTE,
    };
    const document = buildLegalDocumentFromOrder({
      order: { ...baseOrder, vat_rate: 0.24 },
      customer: athosCustomer,
      products: [product],
      settings,
      kind: 'invoice',
    });

    expect(document.vat_rate).toBe(0);
    expect(document.vat_exemption_category).toBe(1);
    expect(document.vat_exemption_legal_note).toBe(MOUNT_ATHOS_VAT_EXEMPTION_NOTE);
    expect(document.lines.every((line) => line.vat_category === 7 && line.vat_amount === 0)).toBe(true);
    expect(document.totals).toMatchObject({ net: 200, vat: 0, gross: 200 });
    expect(validateLegalDocument(document, document.lines)).toEqual([]);
  });

  it('recalculates every existing line when an exempt customer is selected', () => {
    const taxable = buildLegalDocumentFromOrder({ order: baseOrder, customer, products: [product], settings, kind: 'invoice' });
    const athosCustomer: Customer = {
      ...customer,
      id: 'customer-athos',
      vat_rate: 0,
      vat_exemption_category: 1,
      vat_exemption_legal_note: MOUNT_ATHOS_VAT_EXEMPTION_NOTE,
    };
    const updated = applyCustomerVatProfileToLegalDocument(taxable, taxable.lines, athosCustomer, settings);

    expect(updated.lines.every((line) => line.vat_category === 7 && line.vat_amount === 0)).toBe(true);
    expect(updated.document.totals.gross).toBe(updated.document.totals.net);
    expect(updated.document.counterpart_customer_id).toBe(athosCustomer.id);
  });

  it('reclassifies a former shipping line when its item code changes', () => {
    const line = createManualLegalDocumentLine({
      documentId: 'classification-test',
      lineNumber: 1,
      settings,
      sku: '000',
      itemCode: '000',
      description: 'Μεταφορικά',
      unitPrice: 10,
      aadeDocumentType: '1.1',
    });
    const shipping = applyAutomaticLegalItemClassification(line, '000', settings, '1.1');
    const merchandise = applyAutomaticLegalItemClassification(shipping, 'ΤΕΣΤ0001Χ', settings, '1.1');

    expect(shipping.income_classification.classification_category).toBe('category1_3');
    expect(merchandise.income_classification).toMatchObject({
      classification_category: 'category1_1',
      classification_type: 'E3_561_001',
    });
    expect(merchandise.source_metadata?.income_classification_source).toBe('automatic');
  });

  it('blocks invoice issuance when a positive-quantity line has zero net value', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    const zeroLine = {
      ...document.lines[0],
      unit_price: 0,
      net_value: 0,
      vat_amount: 0,
      gross_value: 0,
      income_classification: { ...document.lines[0].income_classification, amount: 0 },
      source_metadata: {
        ...(document.lines[0].source_metadata || {}),
        original_unit_price: 0,
      },
    };
    const issues = validateLegalDocument({
      ...document,
      totals: { net: 0, vat: 0, gross: 0, quantity: zeroLine.quantity },
    }, [zeroLine]);

    expect(issues).toContainEqual(expect.objectContaining({
      field: `line.${zeroLine.line_number}.net_value`,
      severity: 'error',
      message: `Η γραμμή ${zeroLine.line_number} έχει μηδενική αξία. Συμπληρώστε τιμή πριν την έκδοση.`,
    }));
    expect(issues).toContainEqual(expect.objectContaining({
      field: 'lines.net_value',
      severity: 'warning',
      message: 'Υπάρχουν γραμμές με 0 €. Συμπληρώστε κόστος πριν την έκδοση — η ΑΑΔΕ απορρίπτει τιμολόγια με μηδενική γραμμή.',
    }));
  });

  it('blocks a sticky automatic service classification on a non-shipping code', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    const stickyLine = {
      ...document.lines![0],
      item_code: 'ΤΕΣΤ0001Χ',
      income_classification: {
        ...document.lines![0].income_classification,
        classification_category: 'category1_3',
      },
      source_metadata: {
        ...(document.lines![0].source_metadata || {}),
        income_classification_source: 'automatic' as const,
      },
    };

    expect(validateLegalDocument(document, [stickyLine]).some((issue) =>
      issue.message.includes('συστημικό κωδικό υπηρεσίας')
    )).toBe(true);
  });

  it('recognizes an existing order discount without applying it twice', () => {
    const discountedOrder: Order = {
      ...baseOrder,
      discount_percent: 10,
      total_price: 223.2,
    };
    const document = buildLegalDocumentFromOrder({
      order: discountedOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });

    expect(document.lines![0]).toMatchObject({ unit_price: 90, net_value: 180 });
    expect(document.lines![0].source_metadata).toMatchObject({ original_unit_price: 100, discount_percent: 10 });
    expect(document.totals).toMatchObject({ net: 180, vat: 43.2, gross: 223.2 });

    const recalculated = recalculateLegalDocument(document, document.lines, settings);
    expect(recalculated.lines[0]).toMatchObject({ unit_price: 90, net_value: 180 });
    expect(recalculated.document.totals.gross).toBe(223.2);
  });

  it('applies per-line discounts and keeps document totals consistent', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });
    const discounted = applyLegalLineDiscount(document.lines![0], 125, 20);
    const updated = recalculateLegalDocument(document, [{ ...discounted, quantity: 3 }], settings);

    expect(updated.lines[0]).toMatchObject({ unit_price: 100, net_value: 300 });
    expect(updated.lines[0].source_metadata).toMatchObject({ original_unit_price: 125, discount_percent: 20 });
    expect(updated.document.totals).toMatchObject({ net: 300, vat: 72, gross: 372, quantity: 3 });
  });

  it('preserves manually selected AADE VAT categories when recalculating lines', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });

    const updated = recalculateLegalDocument(document, [
      { ...document.lines![0], quantity: 1, unit_price: 100, vat_category: 10 },
    ], settings);

    expect(updated.lines[0].vat_category).toBe(10);
    expect(updated.lines[0].vat_amount).toBe(4);
    expect(updated.document.totals.gross).toBe(104);
  });

  it('rejects AADE-only line combinations the current legal editor cannot submit safely', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });

    const issues = validateLegalDocument(document, [
      { ...document.lines![0], vat_category: 8, measurement_unit: 7 },
    ]);

    expect(issues.some((issue) => issue.field.includes('vat_category'))).toBe(true);
    expect(issues.some((issue) => issue.field.includes('measurement_unit'))).toBe(true);
  });

  it('rejects manual E3 combinations that are not allowed for the AADE document type', () => {
    const document = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'invoice',
    });

    const issues = validateLegalDocument(document, [
      {
        ...document.lines![0],
        income_classification: {
          ...document.lines![0].income_classification,
          classification_category: 'category1_1',
          classification_type: 'E3_561_005',
        },
      },
    ]);

    expect(issues.some((issue) => issue.field.includes('classification'))).toBe(true);
  });

  it('defaults credits to the non-correlated 5.2 type and blocks unsupported correlated 5.1 drafts', () => {
    const credit = buildLegalDocumentFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      kind: 'credit',
    });

    expect(credit.aade_document_type).toBe('5.2');
    expect(validateLegalDocument(credit, credit.lines).filter((issue) => issue.severity === 'error')).toEqual([]);

    const correlatedCredit = { ...credit, aade_document_type: '5.1' as const };
    expect(validateLegalDocument(correlatedCredit, correlatedCredit.lines).some((issue) =>
      issue.field === 'aade_document_type'
    )).toBe(true);
  });

  it('builds editable proformas that are printable but never AADE legal documents', () => {
    const proforma = buildProformaFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      userName: 'Tester',
    });
    const recalculated = recalculateProforma(proforma, [
      { ...proforma.lines![0], description: 'Editable proforma line', quantity: 1, unit_price: 50 },
    ], settings);

    expect(proforma.document_kind).toBe('proforma');
    expect(proforma.status).toBe('draft');
    expect(proforma.aade_mark).toBeNull();
    expect(canPrintProforma(recalculated.document)).toBe(true);
    expect(recalculated.lines[0].description).toBe('Editable proforma line');
    expect(recalculated.document.totals.gross).toBe(62);
  });

  it('builds manual legal documents and proformas without an order', () => {
    const document = buildManualLegalDocument({
      settings,
      kind: 'invoice',
      userName: 'Tester',
    });

    expect(document.source_kind).toBe('manual');
    expect(document.order_id).toBeNull();
    expect(document.status).toBe('draft');
    expect(document.lines).toHaveLength(1);
    expect(document.counterpart.name).toBe('');
    expect(document.totals.gross).toBe(0);

    const deliveryDocument = buildManualLegalDocument({
      settings,
      kind: 'delivery_note',
      userName: 'Tester',
      customer,
    });
    expect(deliveryDocument.aade_document_type).toBe('9.3');
    expect(deliveryDocument.delivery?.dispatch_date).toBeTruthy();
    expect(deliveryDocument.counterpart.vat_number).toBe('987654324');

    const proforma = buildManualProforma({
      settings,
      userName: 'Tester',
      customer,
    });
    expect(proforma.source_kind).toBe('manual');
    expect(proforma.order_id).toBeNull();
    expect(proforma.document_kind).toBe('proforma');
    expect(proforma.lines).toHaveLength(1);
    expect(proforma.aade_mark).toBeNull();
  });

  it('converts a proforma into a legal draft without copying AADE marks or numbering', () => {
    const proforma = buildProformaFromOrder({
      order: baseOrder,
      customer,
      products: [product],
      settings,
      userName: 'Tester',
    });

    const { document, lines } = convertProformaToLegalDraft({
      proforma: {
        ...proforma,
        series: 'PRO',
        aa: '12',
        aade_mark: 'SHOULD-NOT-COPY',
      },
      lines: proforma.lines!,
      settings,
      kind: 'invoice',
      userName: 'Tester',
    });

    expect(document.document_kind).toBe('invoice');
    expect(document.status).toBe('draft');
    expect(document.series).toBeNull();
    expect(document.aa).toBeNull();
    expect(document.aade_mark).toBeNull();
    expect(document.source_kind).toBe('proforma');
    expect(document.order_id).toBe(baseOrder.id);
    expect(lines).toHaveLength(1);
    expect(lines[0].document_id).toBe(document.id);
    expect(lines[0]).not.toHaveProperty('proforma_id');
    const row = serializeLegalDocumentLineForDb(lines[0], document.id);
    expect(row).not.toHaveProperty('proforma_id');
    expect(row.document_id).toBe(document.id);
  });

  it('serializeLegalDocumentLineForDb drops proforma-only fields from stale line payloads', () => {
    const row = serializeLegalDocumentLineForDb({
      id: 'line-1',
      document_id: 'doc-1',
      proforma_id: 'proforma-1',
      line_number: 1,
      sku: 'SKU-1',
      description: 'Item',
      quantity: 1,
      unit_price: 10,
      net_value: 10,
      vat_category: 1,
      vat_amount: 2.4,
      gross_value: 12.4,
      measurement_unit: 1,
      income_classification: { classification_category: 'category1_1', classification_type: 'E3_561_001', amount: 10 },
    } as any, 'doc-1');
    expect(row).not.toHaveProperty('proforma_id');
    expect(row.document_id).toBe('doc-1');
  });

  it('parses retail receipts wrapped in the AADE <string> serialization envelope', () => {
    const parsed = parseTransmittedDocumentsXml(`<string xmlns="http://schemas.microsoft.com/2003/10/Serialization/">&lt;?xml version="1.0" encoding="utf-8"?&gt;
&lt;RequestedDoc&gt;
  &lt;invoicesDoc&gt;
    &lt;invoice&gt;
      &lt;uid&gt;UID-2&lt;/uid&gt;
      &lt;mark&gt;400001964689732&lt;/mark&gt;
      &lt;cancelledByMark&gt;400001964689778&lt;/cancelledByMark&gt;
      &lt;invoiceHeader&gt;
        &lt;series&gt;ΤΙΜ&lt;/series&gt;
        &lt;aa&gt;2&lt;/aa&gt;
        &lt;issueDate&gt;2026-06-11&lt;/issueDate&gt;
        &lt;invoiceType&gt;11.1&lt;/invoiceType&gt;
      &lt;/invoiceHeader&gt;
      &lt;invoiceDetails&gt;
        &lt;lineNumber&gt;1&lt;/lineNumber&gt;
        &lt;netValue&gt;58&lt;/netValue&gt;
        &lt;vatCategory&gt;1&lt;/vatCategory&gt;
        &lt;vatAmount&gt;13.92&lt;/vatAmount&gt;
      &lt;/invoiceDetails&gt;
      &lt;invoiceSummary&gt;
        &lt;totalNetValue&gt;58&lt;/totalNetValue&gt;
        &lt;totalVatAmount&gt;13.92&lt;/totalVatAmount&gt;
        &lt;totalGrossValue&gt;71.92&lt;/totalGrossValue&gt;
      &lt;/invoiceSummary&gt;
      &lt;qrCodeUrl&gt;https://example.test/qr/2&lt;/qrCodeUrl&gt;
    &lt;/invoice&gt;
  &lt;/invoicesDoc&gt;
&lt;/RequestedDoc&gt;</string>`);

    expect(parsed.documents).toHaveLength(1);
    expect(parsed.documents[0]).toMatchObject({
      mark: '400001964689732',
      series: 'ΤΙΜ',
      aa: '2',
      invoiceType: '11.1',
      cancelledByMark: '400001964689778',
      qrUrl: 'https://example.test/qr/2',
    });
  });

  it('parses transmitted AADE documents, cancellation marks, and pagination keys', () => {
    const parsed = parseTransmittedDocumentsXml(`
      <RequestedDoc>
        <continuationToken>
          <nextPartitionKey>pk-1</nextPartitionKey>
          <nextRowKey>rk-1</nextRowKey>
        </continuationToken>
        <invoicesDoc>
          <invoice>
            <issuer><vatNumber>094259216</vatNumber><country>GR</country><branch>0</branch></issuer>
            <counterpart><vatNumber>987654324</vatNumber><country>GR</country><branch>0</branch></counterpart>
            <invoiceHeader>
              <series>TIM</series>
              <aa>44</aa>
              <issueDate>2026-06-10</issueDate>
              <invoiceType>1.1</invoiceType>
            </invoiceHeader>
            <invoiceDetails>
              <lineNumber>1</lineNumber>
              <netValue>100.00</netValue>
              <vatCategory>1</vatCategory>
              <vatAmount>24.00</vatAmount>
              <itemCode>RNG001</itemCode>
            </invoiceDetails>
            <invoiceSummary>
              <totalNetValue>100.00</totalNetValue>
              <totalVatAmount>24.00</totalVatAmount>
              <totalGrossValue>124.00</totalGrossValue>
            </invoiceSummary>
            <uid>UID-44</uid>
            <mark>400000044</mark>
            <qrUrl>https://example.test/qr/44</qrUrl>
          </invoice>
        </invoicesDoc>
        <cancelledInvoicesDoc>
          <cancelledInvoice>
            <invoiceMark>400000044</invoiceMark>
            <cancellationMark>500000044</cancellationMark>
            <cancellationDate>2026-06-11</cancellationDate>
          </cancelledInvoice>
        </cancelledInvoicesDoc>
      </RequestedDoc>
    `);

    expect(parsed.nextPartitionKey).toBe('pk-1');
    expect(parsed.nextRowKey).toBe('rk-1');
    expect(parsed.documents[0]).toMatchObject({
      mark: '400000044',
      uid: 'UID-44',
      series: 'TIM',
      aa: '44',
      invoiceType: '1.1',
      qrUrl: 'https://example.test/qr/44',
    });
    expect(parsed.documents[0].totals.gross).toBe(124);
    expect(parsed.cancellations[0]).toMatchObject({
      invoiceMark: '400000044',
      cancellationMark: '500000044',
    });
  });

  it('formats transmitted-doc sync dates for AADE query parameters', () => {
    expect(toAadeQueryDate('2026-06-11')).toBe('11/06/2026');
    expect(toAadeQueryDate('11/06/2026')).toBe('11/06/2026');
  });

  it('builds official RequestTransmittedDocs filters and pagination query keys', () => {
    const query = buildAadeTransmittedDocsQuery({
      environment: 'dev',
      dateFrom: '2026-06-01',
      dateTo: '2026-06-30',
      markFrom: '100',
      entityVatNumber: 'EL094259216',
      receiverVatNumber: '987-654-324',
      invType: '1.1',
      maxMark: '999',
    }, {
      nextPartitionKey: 'pk',
      nextRowKey: 'rk',
    });

    expect(query).toEqual({
      mark: '100',
      dateFrom: '01/06/2026',
      dateTo: '30/06/2026',
      entityVatNumber: '094259216',
      receiverVatNumber: '987654324',
      invType: '1.1',
      maxMark: '999',
      nextPartitionKey: 'pk',
      nextRowKey: 'rk',
    });
  });

  it('uses one unfiltered AADE request for the all-wholesale sync and filters types locally', () => {
    const query = buildAadeTransmittedDocsQuery({
      environment: 'prod',
      dateFrom: '2026-08-01',
      dateTo: '2026-08-06',
      markFrom: '0',
      invType: null,
    });

    expect(query).toEqual({
      mark: '0',
      dateFrom: '01/08/2026',
      dateTo: '06/08/2026',
    });
    expect(query).not.toHaveProperty('invType');
    expect(isWholesaleAadeDocumentType('1.1')).toBe(true);
    expect(isWholesaleAadeDocumentType('5.2')).toBe(true);
    expect(isWholesaleAadeDocumentType('9.3')).toBe(true);
    expect(isWholesaleAadeDocumentType('11.1')).toBe(false);
  });

  it('continues cancellation audits from the highest valid official MARK', () => {
    expect(getHighestAadeMark([
      '40000000000042',
      '50000000000001',
      'not-a-mark',
      null,
      17,
    ])).toBe('50000000000001');
    expect(getHighestAadeMark([])).toBe('0');
  });

  it('turns AADE 429 responses into an exact end-user Greek cooldown', () => {
    const result = {
      status: 429,
      responseText: '{ "statusCode": 429, "message": "Rate limit is exceeded. Try again in 289 seconds." }',
      parsed: { errors: [] },
    };

    expect(getAadeRateLimitRetrySeconds(result)).toBe(289);
    expect(formatGreekRetryDuration(289)).toBe('4 λεπτά και 49 δευτερόλεπτα');
    expect(getAadeProxyErrorMessage(result, 'fallback')).toBe(
      'Η ΑΑΔΕ έχει ενεργοποιήσει προσωρινό όριο κλήσεων. Δοκιμάστε ξανά σε 4 λεπτά και 49 δευτερόλεπτα.',
    );
  });

  it('treats empty transmitted-doc responses as a successful sync with zero imports', () => {
    expect(isEmptyTransmittedDocsResponse({
      ok: false,
      status: 404,
      responseText: '<RequestedDoc />',
      parsed: { statusCode: undefined, errors: [] },
    }, { documents: [], cancellations: [] })).toBe(true);

    expect(isEmptyTransmittedDocsResponse({
      ok: false,
      status: 400,
      responseText: '<ResponseDoc><response><statusCode>ValidationError</statusCode><errors><error><message>Requested Invoice was not found</message></error></errors></response></ResponseDoc>',
      parsed: { statusCode: 'ValidationError', errors: ['Requested Invoice was not found'] },
    }, { documents: [], cancellations: [] })).toBe(true);
  });

  it('normalizes Greek and Latin invoice series equivalently', () => {
    expect(normalizeLegalSeriesKey('ΤΙΜ')).toBe('TIM');
    expect(normalizeLegalSeriesKey('tim')).toBe('TIM');
    expect(normalizeLegalSeriesKey('ΤΙΜ ')).toBe('TIM');
    expect(normalizeLegalSeriesKey('ΔΑ')).toBe('DA');
    expect(normalizeLegalSeriesKey('ΤΔΑ')).toBe('TDA');
    expect(normalizeLegalSeriesKey('ΠΙΣ')).toBe('PIS');
  });

  it('restricts archive synchronization to wholesale invoices, credits, and dispatch documents', () => {
    expect(isWholesaleAadeDocumentType('1.1')).toBe(true);
    expect(isWholesaleAadeDocumentType('2.4')).toBe(true);
    expect(isWholesaleAadeDocumentType('5.2')).toBe(true);
    expect(isWholesaleAadeDocumentType('9.3')).toBe(true);
    expect(isWholesaleAadeDocumentType('11.1')).toBe(false);
    expect(isWholesaleAadeDocumentType('11.4')).toBe(false);
    expect(isWholesaleAadeDocumentType('13.4')).toBe(false);
    expect(isWholesaleAadeDocumentType('16.1')).toBe(false);
    expect(resolveWholesaleAadeSyncDocumentTypes('5.2')).toEqual(['5.2']);
    expect(resolveWholesaleAadeSyncDocumentTypes()).not.toContain('11.1');
    expect(() => resolveWholesaleAadeSyncDocumentTypes('11.1')).toThrow(
      /δεν ανήκει στο αρχείο χονδρικής/i,
    );
  });

  it('parses legal document aa values', () => {
    expect(parseLegalDocumentAa('44')).toBe(44);
    expect(parseLegalDocumentAa('0044')).toBe(44);
    expect(parseLegalDocumentAa('')).toBeNull();
  });

  it('proposes numbering alignment only when archive max exceeds next_aa', () => {
    const sequences: LegalNumberingSequence[] = [{
      id: 'seq-1',
      document_kind: 'invoice',
      aade_document_type: '1.1',
      series: 'ΤΙΜ',
      next_aa: 3,
      is_active: true,
    }];
    const documents = [
      { id: '1', document_kind: 'invoice', aade_document_type: '1.1', series: 'TIM', aa: '412', status: 'issued' },
      { id: '2', document_kind: 'invoice', aade_document_type: '1.1', series: 'ΤΙΜ', aa: '2', status: 'issued' },
      { id: '3', document_kind: 'invoice', aade_document_type: '1.1', series: 'ΤΙΜ', aa: '3', status: 'cancelled' },
    ] as LegalDocument[];

    const plan = buildLegalNumberingAlignmentPlan(documents, sequences);
    expect(plan.proposals).toHaveLength(1);
    expect(plan.proposals[0]).toMatchObject({
      maxIssuedAa: 412,
      proposedNextAa: 413,
      currentNextAa: 3,
      documentCount: 3,
    });
    expect(formatLegalNumberingAlignmentMessage(plan)).toContain('413');
  });

  it('warns strongly before deleting issued legal documents', () => {
    const prompt = getLegalDocumentDeletePrompt({
      id: 'doc-1',
      status: 'issued',
      series: 'ΤΙΜ',
      aa: '2',
      aade_mark: '400001964689732',
    } as LegalDocument);
    expect(prompt.isDestructive).toBe(true);
    expect(prompt.message).toContain('ΔΕΝ ακυρώνει');
    expect(prompt.message).toContain('400001964689732');
  });

  it('skips alignment when next_aa is already ahead of archive', () => {
    const sequences: LegalNumberingSequence[] = [{
      id: 'seq-1',
      document_kind: 'invoice',
      aade_document_type: '1.1',
      series: 'ΤΙΜ',
      next_aa: 500,
      is_active: true,
    }];
    const documents = [
      { id: '1', document_kind: 'invoice', series: 'ΤΙΜ', aa: '412', status: 'issued' },
    ] as LegalDocument[];

    expect(buildLegalNumberingAlignmentPlan(documents, sequences).proposals).toHaveLength(0);
  });

  it('parses VIES-style Greek addresses into structured legal fields', () => {
    expect(parseLegalPartyAddress('ΑΡΚΑΔΙΟΥ 88        74100 - ΡΕΘΥΜΝΟ')).toEqual({
      street: 'ΑΡΚΑΔΙΟΥ',
      number: '88',
      postal_code: '74100',
      city: 'ΡΕΘΥΜΝΟ',
    });
    expect(parseLegalPartyAddress('ΛΕΩΦΟΡΟΣ ΣΥΓΓΡΟΥ 190 17671 ΑΘΗΝΑ')).toEqual({
      street: 'ΛΕΩΦΟΡΟΣ ΣΥΓΓΡΟΥ',
      number: '190',
      postal_code: '17671',
      city: 'ΑΘΗΝΑ',
    });
    expect(parseLegalPartyAddress('ΑΡΚΑΔΙΟΥ 88\n74100 - ΡΕΘΥΜΝΟ')).toEqual({
      street: 'ΑΡΚΑΔΙΟΥ',
      number: '88',
      postal_code: '74100',
      city: 'ΡΕΘΥΜΝΟ',
    });
    expect(parseLegalPartyAddress({
      street: 'ΑΡΚΑΔΙΟΥ 88 74100 - ΡΕΘΥΜΝΟ',
      number: '',
      postal_code: '',
      city: '',
    })).toEqual({
      street: 'ΑΡΚΑΔΙΟΥ',
      number: '88',
      postal_code: '74100',
      city: 'ΡΕΘΥΜΝΟ',
    });
  });

  it('builds legal counterpart address from customer AFM lookup string', () => {
    const counterpart = buildCounterpartFromCustomer({
      ...customer,
      address: 'ΑΡΚΑΔΙΟΥ 88        74100 - ΡΕΘΥΜΝΟ',
    });
    expect(counterpart.address).toEqual({
      street: 'ΑΡΚΑΔΙΟΥ',
      number: '88',
      postal_code: '74100',
      city: 'ΡΕΘΥΜΝΟ',
    });
  });

  it('issues 2.1 as Τιμολόγιο Παροχής Υπηρεσιών with service classification and ΤΠΥ numbering type', () => {
    expect(AADE_ISSUABLE_DOCUMENT_TYPES).toEqual(['1.1', '2.1', '9.3', '5.1', '5.2']);
    expect(getAadeDocumentTypeForKind('invoice', '2.1')).toBe('2.1');
    expect(getAllowedIncomeTypeOptions('2.1', 'category1_3').map((option) => option.value)).toEqual([
      'E3_561_001',
      'E3_561_002',
      'E3_561_007',
      'E3_563',
    ]);

    const document = buildManualLegalDocument({
      settings,
      kind: 'invoice',
      customer,
      aadeDocumentType: '2.1',
    });
    expect(document.aade_document_type).toBe('2.1');
    expect(document.document_kind).toBe('invoice');
    expect(document.delivery?.move_purpose).toBe(7);
    expect(document.lines[0]).toMatchObject({
      sku: '001',
      item_code: '001',
      description: 'Επισκευή Κοσμημάτων',
      unit_price: 1,
      income_classification: expect.objectContaining({
        classification_category: 'category1_3',
        classification_type: 'E3_561_001',
      }),
    });

    const priced = recalculateLegalDocument(document, [{
      ...document.lines[0],
      unit_price: 40,
    }], settings);
    const xml = buildAadeInvoiceXml({ ...priced.document, series: 'ΤΠΥ', aa: '1' }, priced.lines);
    expect(xml).toContain('<invoiceType>2.1</invoiceType>');
    expect(xml).toContain('<icls:classificationCategory>category1_3</icls:classificationCategory>');
    expect(xml).not.toContain('<isDeliveryNote>');
  });
});
