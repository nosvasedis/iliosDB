import { describe, expect, it } from 'vitest';
import { ProductionStage, type OrderDeliveryPlan } from '../../types';
import { buildBatchTimingMap, workingDaysBetween } from '../../utils/productionTiming';
import { INTERNAL_CUSTOMER_ID } from '../../utils/retailConstants';

const NOW = new Date(2026, 11, 23, 12).getTime(); // Wednesday
const at = (month: number, day: number) => new Date(2026, month - 1, day, 9).toISOString();
const batch = (id: string, created: string, extra: Record<string, unknown> = {}) => ({
  id, order_id: `o-${id}`, quantity: 1, priority: 'Normal' as const, current_stage: ProductionStage.Waxing, created_at: created, ...extra,
});
const plan = (orderId: string, target: string) => ({ id: `p-${orderId}`, order_id: orderId, plan_status: 'active', target_at: target }) as unknown as OrderDeliveryPlan;
const verdict = (batches: ReturnType<typeof batch>[], options: Partial<Parameters<typeof buildBatchTimingMap>[0]> = {}) =>
  buildBatchTimingMap({ batches, history: [], now: NOW, ...options });

describe('production delays', () => {
  it('counts working days only', () => {
    expect(workingDaysBetween(new Date(2026, 11, 18).getTime(), new Date(2026, 11, 21).getTime())).toBe(1);
    expect(workingDaysBetween(new Date(2026, 11, 19).getTime(), new Date(2026, 11, 21).getTime())).toBe(0);
    expect(workingDaysBetween(new Date(2026, 11, 23).getTime(), new Date(2026, 11, 22).getTime())).toBe(-1);
  });

  it('is calm after two days and only later calls a batch late', () => {
    const result = verdict([batch('two', at(12, 21)), batch('week', at(12, 14)), batch('ten', at(12, 9)), batch('month', at(11, 23))]);
    expect(['two', 'week', 'ten', 'month'].map((id) => result.get(id)?.timingStatus)).toEqual(['normal', 'attention', 'delayed', 'critical']);
  });

  it('gives a big lot the time one craftsman needs, but not because of work sent later', () => {
    const alone = verdict([batch('a', at(12, 9))]);
    const inLot = verdict([batch('a', at(12, 9)), batch('b', at(12, 9), { quantity: 200 })]);
    const later = verdict([batch('a', at(12, 9)), batch('b', at(12, 18), { quantity: 200 })]);
    expect(alone.get('a')?.isDelayed).toBe(true);
    expect(inLot.get('a')?.timingStatus).toBe('normal');
    expect(later.get('a')?.isDelayed).toBe(true);
  });

  it('keeps the extra time after the rest of the lot has moved on', () => {
    const moved = batch('b', at(12, 9), { quantity: 200, current_stage: ProductionStage.Casting });
    const history = [
      { id: 'h1', batch_id: 'b', from_stage: null, to_stage: ProductionStage.Waxing, moved_at: at(12, 9) },
      { id: 'h2', batch_id: 'b', from_stage: ProductionStage.Waxing, to_stage: ProductionStage.Casting, moved_at: at(12, 22) },
    ] as never;
    expect(verdict([batch('a', at(12, 9)), moved], { history }).get('a')?.isDelayed).toBe(false);
  });

  it('puts the promised date first', () => {
    const batches = [batch('soon', at(12, 22)), batch('passed', at(12, 21)), batch('far', at(11, 23))];
    const result = verdict(batches, { plans: [plan('o-soon', at(12, 24)), plan('o-passed', at(12, 22)), plan('o-far', new Date(2027, 1, 1).toISOString())] });
    expect(result.get('soon')?.timingStatus).toBe('attention');
    expect(result.get('passed')?.timingStatus).toBe('delayed');
    expect(result.get('far')?.timingStatus).toBe('attention');
  });

  it('never calls our own orders late unless they have a date, nor lets them lengthen a customer queue', () => {
    const batches = [batch('own', at(9, 24), { quantity: 244 }), batch('customer', at(12, 9))];
    const orders = [{ id: 'o-own', customer_id: INTERNAL_CUSTOMER_ID, customer_name: 'Εσωτερική παραγγελία' }];
    const result = verdict(batches, { orders });
    expect(result.get('own')?.timingStatus).toBe('normal');
    expect(result.get('customer')?.isDelayed).toBe(true);
    expect(verdict(batches, { orders, plans: [plan('o-own', at(12, 1))] }).get('own')?.isDelayed).toBe(true);
  });

  it('keeps to the end of an agreed period, not to its middle', () => {
    const month = (now: Date) => {
      const batch = { id: 'm', order_id: 'o-m', sku: 'DA1', quantity: 1, current_stage: ProductionStage.Waxing, created_at: now.toISOString(), updated_at: now.toISOString() } as unknown as ProductionBatch;
      const agreed = {
        id: 'p', order_id: 'o-m', plan_status: 'active', planning_mode: 'month', target_at: new Date(2026, 11, 15, 9).toISOString(),
        window_start: new Date(2026, 11, 1).toISOString(), window_end: new Date(2026, 11, 31, 23, 59, 59).toISOString(),
      } as unknown as OrderDeliveryPlan;
      return buildBatchTimingMap({ batches: [batch], history: [], plans: [agreed], now: now.getTime() }).get('m')!;
    };
    expect(month(new Date(2026, 11, 16, 12))).toMatchObject({ isDelayed: false, timingStatus: 'normal' });
    expect(month(new Date(2026, 11, 31, 12)).isDelayed).toBe(false);
    expect(month(new Date(2027, 0, 1, 12)).isDelayed).toBe(true);
  });
});
