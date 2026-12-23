import { describe, expect, it } from 'vitest';
import { Order, OrderShipment, OrderShipmentItem } from '../../types';
import { RETAIL_CUSTOMER_ID, RETAIL_CUSTOMER_NAME } from '../../lib/supabase';
import {
  LEGAL_REMAINING_SOURCE_VALUE,
  buildLegalLineSourceOptions,
  buildLegalOrderPickerRows,
  buildOrderWithRemainingItems,
  findOrderByShortId,
  isRetailOrder,
  parseTransferInShortId,
  parseTransferOutShortId,
  shouldOfferLegalRemainingSource,
} from '../../utils/legalOrderSources';
import { DEFAULT_LEGAL_SETTINGS, buildLegalDocumentFromOrder, buildLegalDocumentFromShipment } from '../../utils/legalDocuments';

const baseOrder = (overrides: Partial<Order> = {}): Order => ({
  id: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  customer_id: 'cust-1',
  customer_name: 'Δοκιμαστικός Πελάτης',
  status: 'InProduction' as Order['status'],
  items: [
    { sku: 'STX-1', quantity: 2, price_at_order: 100 },
    { sku: 'STX-2', quantity: 1, price_at_order: 50 },
  ],
  total_price: 300,
  vat_rate: 0.24,
  discount_percent: 0,
  created_at: '2026-06-01T10:00:00.000Z',
  ...overrides,
});

describe('legalOrderSources', () => {
  it('parses transfer notes from order history', () => {
    expect(parseTransferOutShortId('\n\n[ΜΕΤΑΦΟΡΑ 1/6/2026] Υπόλοιπο 5 τεμ. μεταφέρθηκε → παρ. #eeeeee | User')).toBe('eeeeee');
    expect(parseTransferInShortId('\n\n[ΜΕΤΑΦΟΡΑ 1/6/2026] Ελήφθησαν 5 τεμ. από παρ. #aaaaaa | User')).toBe('aaaaaa');
  });

  it('marks emptied transferred orders as non-selectable and links to target order', () => {
    const source = baseOrder({
      id: '11111111-1111-1111-1111-111111111111',
      items: [],
      total_price: 0,
      notes: '[ΜΕΤΑΦΟΡΑ 1/6/2026] Υπόλοιπο 5 τεμ. μεταφέρθηκε → παρ. #eeeeee | User',
    });
    const target = baseOrder({
      id: '22222222-2222-2222-2222-eeeeeeeeeeee',
      items: [{ sku: 'STX-1', quantity: 5, price_at_order: 100 }],
      total_price: 620,
      notes: '[ΜΕΤΑΦΟΡΑ 1/6/2026] Ελήφθησαν 5 τεμ. από παρ. #111111 | User',
    });

    const rows = buildLegalOrderPickerRows([source, target]);
    const sourceRow = rows.find((row) => row.order.id === source.id);
    const targetRow = rows.find((row) => row.order.id === target.id);

    expect(sourceRow?.selectable).toBe(false);
    expect(sourceRow?.redirectOrderId).toBe(target.id);
    expect(targetRow?.selectable).toBe(true);
    expect(targetRow?.transferInShortId).toBe('111111');
    expect(findOrderByShortId([source, target], 'eeeeee')?.id).toBe(target.id);
  });

  it('hides retail orders from the legal order picker', () => {
    const retail = baseOrder({
      customer_id: RETAIL_CUSTOMER_ID,
      customer_name: RETAIL_CUSTOMER_NAME,
    });
    const wholesale = baseOrder({ customer_name: 'Χονδρικός' });

    expect(isRetailOrder(retail)).toBe(true);
    expect(buildLegalOrderPickerRows([retail, wholesale]).map((row) => row.order.id)).toEqual([wholesale.id]);
  });

  it('shows remaining when partial shipments left unshipped items, including with multiple deliveries', () => {
    const order = baseOrder();
    const shipment: OrderShipment = {
      id: 'ship-1',
      order_id: order.id,
      shipment_number: 1,
      shipped_at: '2026-06-05T12:00:00.000Z',
      shipped_by: 'Tester',
      notes: null,
      created_at: '2026-06-05T12:00:00.000Z',
    };
    const partialItem: OrderShipmentItem = {
      id: 'item-1',
      shipment_id: 'ship-1',
      sku: 'STX-1',
      quantity: 1,
      price_at_order: 100,
      created_at: '2026-06-05T12:00:00.000Z',
    };

    expect(shouldOfferLegalRemainingSource(order, [], [])).toBe(false);
    expect(shouldOfferLegalRemainingSource(order, [shipment], [partialItem])).toBe(true);

    const optionsWithOneShipment = buildLegalLineSourceOptions({
      order,
      shipments: [shipment],
      shipmentItems: [partialItem],
    });
    expect(optionsWithOneShipment.map((option) => option.value)).toEqual(['', LEGAL_REMAINING_SOURCE_VALUE, 'ship-1']);

    const twoShipments = [
      shipment,
      { ...shipment, id: 'ship-2', shipment_number: 2, shipped_at: '2026-06-06T12:00:00.000Z' },
    ];
    const optionsWithTwoShipments = buildLegalLineSourceOptions({
      order,
      shipments: twoShipments,
      shipmentItems: [
        partialItem,
        { ...partialItem, id: 'item-2', shipment_id: 'ship-2', sku: 'STX-2', quantity: 1 },
      ],
    });
    expect(optionsWithTwoShipments.map((option) => option.value)).toEqual([
      '',
      LEGAL_REMAINING_SOURCE_VALUE,
      'ship-2',
      'ship-1',
    ]);
  });

  it('shows full order and each shipment for fully delivered orders without remaining', () => {
    const order = baseOrder();
    const shipments: OrderShipment[] = [
      {
        id: 'ship-1',
        order_id: order.id,
        shipment_number: 1,
        shipped_at: '2026-06-05T12:00:00.000Z',
        shipped_by: 'Tester',
        notes: null,
        created_at: '2026-06-05T12:00:00.000Z',
      },
      {
        id: 'ship-2',
        order_id: order.id,
        shipment_number: 2,
        shipped_at: '2026-06-06T12:00:00.000Z',
        shipped_by: 'Tester',
        notes: null,
        created_at: '2026-06-06T12:00:00.000Z',
      },
    ];
    const shipmentItems: OrderShipmentItem[] = [
      {
        id: 'item-1',
        shipment_id: 'ship-1',
        sku: 'STX-1',
        quantity: 2,
        price_at_order: 100,
        created_at: '2026-06-05T12:00:00.000Z',
      },
      {
        id: 'item-2',
        shipment_id: 'ship-2',
        sku: 'STX-2',
        quantity: 1,
        price_at_order: 50,
        created_at: '2026-06-06T12:00:00.000Z',
      },
    ];

    expect(shouldOfferLegalRemainingSource(order, shipments, shipmentItems)).toBe(false);
    const options = buildLegalLineSourceOptions({ order, shipments, shipmentItems });
    expect(options.map((option) => option.value)).toEqual(['', 'ship-2', 'ship-1']);
    expect(options[0]?.label).toContain('Όλη η παραγγελία');
  });

  it('omits remaining when it matches the full order (no shipments yet)', () => {
    const order = baseOrder();
    const options = buildLegalLineSourceOptions({ order, shipments: [], shipmentItems: [] });
    expect(options.map((option) => option.value)).toEqual(['']);
  });

  it('builds a remaining-only order snapshot for legal documents', () => {
    const order = baseOrder();
    const shipmentItems: OrderShipmentItem[] = [{
      id: 'item-1',
      shipment_id: 'ship-1',
      sku: 'STX-1',
      quantity: 1,
      price_at_order: 100,
      created_at: '2026-06-05T12:00:00.000Z',
    }];

    const remainingOrder = buildOrderWithRemainingItems(order, shipmentItems);
    expect(remainingOrder?.items).toHaveLength(2);
    expect(remainingOrder?.items.find((item) => item.sku === 'STX-1')?.quantity).toBe(1);
    expect(remainingOrder?.items.find((item) => item.sku === 'STX-2')?.quantity).toBe(1);
  });

  describe('the amount shown before composing is the amount of the document', () => {
    // 41,70 / 24,90 / 25,70 with 20% off: every line rounds its own VAT.
    const items = [
      { sku: 'A', quantity: 3, price_at_order: 41.7 },
      { sku: 'B', quantity: 3, price_at_order: 24.9 },
      { sku: 'C', quantity: 3, price_at_order: 25.7 },
      { sku: 'D', quantity: 1, price_at_order: 24.8 },
      { sku: 'E', quantity: 1, price_at_order: 23.4 },
    ];
    const shipment = { id: 'ship-1', order_id: 'order-1', shipment_number: 1, shipped_at: '2026-06-05T10:00:00.000Z', shipped_by: 'Admin', created_at: '2026-06-05T10:00:00.000Z' } as OrderShipment;
    const common = { products: [], settings: DEFAULT_LEGAL_SETTINGS, kind: 'invoice' as const };

    it.each([
      ['same VAT', 0.24, 0.24],
      ['order without VAT, customer with 24%', 0, 0.24],
      ['customer with the island rate', 0.24, 0.17],
    ])('%s', (_name, orderVat, customerVat) => {
      const order = baseOrder({ items, vat_rate: orderVat, discount_percent: 20 });
      const customer = { id: 'cust-1', full_name: 'Δοκιμαστικός Πελάτης', vat_rate: customerVat } as any;
      const shipmentItems = [{ id: 'i1', shipment_id: 'ship-1', sku: 'A', quantity: 2, price_at_order: 41.7 }] as OrderShipmentItem[];
      const options = buildLegalLineSourceOptions({ order, customer, shipments: [{ ...shipment, order_id: order.id }], shipmentItems });
      const total = (value: string) => options.find((option) => option.value === value)?.total;

      expect(total('')).toBe(buildLegalDocumentFromOrder({ ...common, order, customer }).totals.gross);
      expect(total('ship-1')).toBe(buildLegalDocumentFromShipment({ ...common, order, customer, shipment, shipmentItems }).totals.gross);
      const remaining = buildOrderWithRemainingItems(order, shipmentItems)!;
      expect(total(LEGAL_REMAINING_SOURCE_VALUE)).toBe(buildLegalDocumentFromOrder({ ...common, order: remaining, customer }).totals.gross);
    });
  });
});
