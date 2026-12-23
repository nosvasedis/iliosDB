import { describe, expect, it } from 'vitest';
import { buildInventoryItems, buildShelves, isWanted, type InventoryAvailability } from '../../features/inventory';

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

  it('calls a code wanted only when a free piece can serve an open order', () => {
    const wanted = (over: Partial<InventoryAvailability>) => isWanted(buildInventoryItems([row(over)], new Map(), 'customers')[0]);
    expect(wanted({ onHand: 1, available: 1, outstandingDemand: 2 })).toBe(true);
    expect(wanted({ onHand: 1, reserved: 1, outstandingDemand: 2 })).toBe(false);
    expect(wanted({ onHand: 1, available: 1 })).toBe(false);
    expect(wanted({ warehouseId: 'customers', onHand: 1, available: 1, outstandingDemand: 2 })).toBe(false);
  });
});
