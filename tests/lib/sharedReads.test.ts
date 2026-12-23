import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSharedReads } from '../../lib/sharedReads';

describe('shared reads', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('gives one read to everyone who asks at the same moment', async () => {
    const share = createSharedReads();
    const read = vi.fn(async () => 'rows');
    const all = Promise.all([share('orders', read), share('orders', read), share('orders', read)]);
    await vi.advanceTimersByTimeAsync(20);
    expect(await all).toEqual(['rows', 'rows', 'rows']);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('never answers with a read that started before the call', async () => {
    const share = createSharedReads();
    let saved = 'before';
    const read = vi.fn(async () => {
      const seen = saved;
      await new Promise((resolve) => setTimeout(resolve, 500));
      return seen;
    });
    const first = share('orders', read);
    await vi.advanceTimersByTimeAsync(100);
    saved = 'after';
    const later = Promise.all([share('orders', read), share('orders', read)]);
    await vi.advanceTimersByTimeAsync(2000);
    expect(await first).toBe('before');
    expect(await later).toEqual(['after', 'after']);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('does not let a read that hangs block the next one', async () => {
    const share = createSharedReads();
    void share('orders', () => new Promise(() => undefined));
    await vi.advanceTimersByTimeAsync(50);
    const later = share('orders', async () => 'fresh');
    await vi.advanceTimersByTimeAsync(3100);
    expect(await later).toBe('fresh');
  });

  it('reports a failure to those who shared it and starts clean afterwards', async () => {
    const share = createSharedReads();
    const failing = Promise.allSettled([
      share('orders', async () => { throw new Error('down'); }),
      share('orders', async () => 'unused'),
    ]);
    await vi.advanceTimersByTimeAsync(20);
    expect((await failing).map((result) => result.status)).toEqual(['rejected', 'rejected']);
    const again = share('orders', async () => 'rows');
    await vi.advanceTimersByTimeAsync(20);
    expect(await again).toBe('rows');
  });

  it('keeps different requests apart', async () => {
    const share = createSharedReads();
    const both = Promise.all([share('a', async () => 1), share('b', async () => 2)]);
    await vi.advanceTimersByTimeAsync(20);
    expect(await both).toEqual([1, 2]);
  });
});
