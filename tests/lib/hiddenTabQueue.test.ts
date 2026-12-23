import { describe, expect, it, vi } from 'vitest';
import { createHiddenTabQueue, type LiveChange } from '../../hooks/api/hiddenTabQueue';
import { invalidateRealtimeDomain } from '../../lib/queryInvalidation';

const setup = () => {
  let hidden = false;
  const applied: LiveChange[] = [];
  const queue = createHiddenTabQueue({
    isHidden: () => hidden,
    keepsRow: (table) => table === 'products',
    fullCatalogueChange: { table: 'collections' },
    apply: (change) => applied.push(change),
  });
  return { queue, applied, hide: () => { hidden = true; }, show: () => { hidden = false; queue.flush(); } };
};

describe('live updates in a hidden tab', () => {
  it('applies changes at once while the tab is visible', () => {
    const { queue, applied } = setup();
    queue.change({ table: 'order_shipments' });
    expect(applied).toHaveLength(1);
  });

  it('holds them while hidden and loses none on return', () => {
    const { queue, applied, hide, show } = setup();
    hide();
    for (let index = 0; index < 5; index += 1) queue.change({ table: 'order_shipments' });
    queue.change({ table: 'products', new: { sku: 'A' } });
    queue.change({ table: 'products', new: { sku: 'B' } });
    expect(applied).toEqual([]);
    show();
    expect(applied).toEqual([
      { table: 'order_shipments' }, { table: 'products', new: { sku: 'A' } }, { table: 'products', new: { sku: 'B' } },
    ]);
    show();
    expect(applied).toHaveLength(3);
  });

  it('asks for the whole catalogue once when too many products changed', () => {
    const { queue, applied, hide, show } = setup();
    hide();
    for (let index = 0; index < 500; index += 1) queue.change({ table: 'products', new: { sku: `S${index}` } });
    show();
    expect(applied).toHaveLength(200);
    expect(applied[0]).toEqual({ table: 'collections' });
  });

  it('runs a reconnect refresh once, on return', () => {
    const { queue, hide, show } = setup();
    const refresh = vi.fn();
    hide();
    queue.task('catch-up', refresh);
    queue.task('catch-up', refresh);
    expect(refresh).not.toHaveBeenCalled();
    show();
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

describe('what a stock-related change downloads', () => {
  const keysFor = async (tables?: string[]) => {
    const client = { invalidateQueries: vi.fn().mockResolvedValue(undefined) };
    await invalidateRealtimeDomain(client as any, 'inventory', tables);
    return client.invalidateQueries.mock.calls.map(([options]) => options.queryKey[0]);
  };

  it('leaves the catalogue alone for shipments and reservations', async () => {
    expect(await keysFor(['order_shipments', 'inventory_reservations'])).toEqual(['inventory']);
  });

  it('refreshes the catalogue when the balances changed or the source is unknown', async () => {
    expect(await keysFor(['inventory_balances'])).toContain('products');
    expect(await keysFor()).toContain('products');
  });
});
