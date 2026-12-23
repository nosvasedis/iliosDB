import { describe, expect, it } from 'vitest';
import { groupMovementStories, movementDayLabel, movementTitle, pairInventoryMovements, type InventoryEvent } from '../../features/inventory';

let next = 0;
const event = (over: Partial<InventoryEvent>): InventoryEvent => ({
  id: `e${next += 1}`, sequenceNo: 1, operationType: 'adjustment', productSku: 'RN001', variantSuffix: 'P', sizeInfo: '', warehouseId: 'central',
  onHandDelta: 1, reservedDelta: 0, onHandAfter: 1, reservedAfter: 0, referenceType: null, referenceId: null, referenceLineId: null,
  transferGroupId: null, reversalOf: null, actorUserId: null, actorName: null, reason: '', createdAt: '2026-12-01T10:00:00Z', ...over,
});

describe('movement stories', () => {
  it('tells the two halves of a transfer once and offers the arriving one', () => {
    const events = [
      event({ id: 'out', operationType: 'transfer_out', transferGroupId: 't', onHandDelta: -3 }),
      event({ id: 'in', operationType: 'transfer_in', transferGroupId: 't', warehouseId: 'show', onHandDelta: 3 }),
    ];
    expect(pairInventoryMovements(events)).toMatchObject([{ event: { id: 'in' }, direction: 'move', from: 'central', to: 'show', quantity: 3 }]);
  });

  it('never joins halves that do not cancel each other out', () => {
    const lone = [event({ transferGroupId: 't', onHandDelta: -1 }), event({ transferGroupId: 't', warehouseId: 'show', onHandDelta: 2 })];
    expect(pairInventoryMovements(lone).map(({ direction, quantity }) => [direction, quantity])).toEqual([['out', 1], ['in', 2]]);
  });

  it('shows order holds only where they are asked for', () => {
    const hold = [event({ operationType: 'order_reservation', onHandDelta: 0, reservedDelta: 2 })];
    expect(pairInventoryMovements(hold)).toEqual([]);
    expect(pairInventoryMovements(hold, { withHolds: true })).toMatchObject([{ direction: 'hold', quantity: 2 }]);
  });

  it('puts the same act of the same day in one story and keeps cancelled ones apart', () => {
    const movements = pairInventoryMovements([
      event({ productSku: 'A' }), event({ productSku: 'B', onHandDelta: 4 }), event({ productSku: 'C', onHandDelta: -1 }),
      event({ id: 'gone', productSku: 'D' }), event({ productSku: 'E', createdAt: '2026-11-20T10:00:00Z' }),
    ]);
    const days = groupMovementStories(movements, (movement) => movement.id === 'gone');
    expect(days.map(({ day, stories }) => [day, stories.map((story) => [story.direction, story.quantity, story.reversed])])).toEqual([
      ['2026-12-01', [['in', 5, false], ['out', 1, false], ['in', 1, true]]],
      ['2026-11-20', [['in', 1, false]]],
    ]);
    expect(groupMovementStories(movements, undefined, 1).flatMap((day) => day.stories)).toHaveLength(1);
  });

  it('finishes the stories it tells even when no new one fits', () => {
    const movements = pairInventoryMovements([
      event({ productSku: 'A' }), event({ productSku: 'B', onHandDelta: -1 }), event({ productSku: 'C', onHandDelta: 4 }),
    ]);
    expect(groupMovementStories(movements, undefined, 1).flatMap((day) => day.stories).map((story) => [story.direction, story.quantity])).toEqual([['in', 5]]);
  });

  it('uses plain words and falls back to the ledger label', () => {
    expect(movementTitle('consignment_return_in')).toBe('Επιστροφή από πελάτη');
    expect(movementTitle('repair_consumption')).toBe('Ανάλωση υλικού επισκευής');
    const now = new Date(2026, 11, 23, 9);
    expect([movementDayLabel('2026-12-23', now), movementDayLabel('2026-12-22', now)]).toEqual(['Σήμερα', 'Χθες']);
    expect(movementDayLabel('2025-10-26', now)).toContain('2025');
  });
});
