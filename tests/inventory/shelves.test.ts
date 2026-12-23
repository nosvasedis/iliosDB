import { describe, expect, it } from 'vitest';
import { buildInventoryItems, buildShelves, buildWantedEntries, type InventoryAvailability } from '../../features/inventory';

const row = (over: Partial<InventoryAvailability>): InventoryAvailability => ({
  productSku: 'RN001', variantSuffix: 'P', sizeInfo: '', warehouseId: 'central', warehouseName: 'Κεντρική', warehouseType: 'Central',
  onHand: 0, reserved: 0, available: 0, incoming: 0, outstandingDemand: 0, productionDemand: 0, purchaseDemand: 0,
  projectedAvailable: 0, reorderPoint: 0, preferredSupplierId: null, updatedAt: '', ...over,
});
const places = [{ id: 'central', name: 'Κεντρική' }, { id: 'show', name: 'Δειγματολόγιο' }];

describe('warehouse shelves', () => {
  it('shows each place with only the pieces that are there and never mixes in what customers hold', () => {
    const items = buildInventoryItems([
      row({ sizeInfo: '52', onHand: 2, available: 1, reserved: 1 }),
      row({ sizeInfo: '54', onHand: 1, available: 1 }),
      row({ warehouseId: 'show', warehouseName: 'Δειγματολόγιο', onHand: 4, available: 4 }),
      row({ warehouseId: 'customers', onHand: 5, available: 5 }),
    ], new Map(), 'customers');
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ onHand: 7, available: 6, reserved: 1, atCustomers: 5 });
    const shelves = buildShelves(items, places);
    expect(shelves.map((shelf) => [shelf.id, shelf.quantity, shelf.entries.length])).toEqual([['central', 3, 1], ['show', 4, 1]]);
    expect(shelves[0].entries[0]).toMatchObject({ quantity: 3, reserved: 1 });
  });

  it('keeps an empty place, so that it can receive its first piece', () => {
    expect(buildShelves([], places).map((shelf) => shelf.entries)).toEqual([[], []]);
  });

  const wanted = (...rows: Array<Partial<InventoryAvailability>>) => buildWantedEntries(buildInventoryItems(rows.map(row), new Map(), 'customers'))
    .map((entry) => [entry.quantity, entry.rows.map((line) => [line.warehouseId, line.sizeInfo, line.onHand])]);

  it('calls a code wanted only when a free piece can serve an open order', () => {
    expect(wanted({ onHand: 1, available: 1, outstandingDemand: 2 })).toEqual([[1, [['central', '', 1]]]]);
    expect(wanted({ onHand: 1, reserved: 1, outstandingDemand: 2 })).toEqual([]);
    expect(wanted({ onHand: 1, available: 1 })).toEqual([]);
    expect(wanted({ warehouseId: 'customers', onHand: 1, available: 1, outstandingDemand: 2 })).toEqual([]);
  });

  it('never offers one size for an order of another', () => {
    expect(wanted({ sizeInfo: '52', onHand: 5, available: 5 }, { sizeInfo: '60', outstandingDemand: 2 })).toEqual([]);
  });

  it('counts no more pieces than the orders ask, across places and spellings of a size', () => {
    expect(wanted({ sizeInfo: '52', onHand: 5, available: 5, outstandingDemand: 2 })).toEqual([[2, [['central', '52', 2]]]]);
    expect(wanted(
      { sizeInfo: '17 cm', onHand: 1, available: 1, outstandingDemand: 3 },
      { sizeInfo: '17cm', warehouseId: 'show', onHand: 4, available: 4 },
    )).toEqual([[3, [['central', '17 cm', 1], ['show', '17cm', 2]]]]);
  });
});
