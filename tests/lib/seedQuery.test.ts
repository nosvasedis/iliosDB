import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { seedFromQuery } from '../../lib/seedQuery';

describe('starting a list from one already loaded', () => {
  it('has nothing to offer when the other list was never loaded', () => {
    const seed = seedFromQuery(new QueryClient(), ['orders']);
    expect(seed.initialData()).toBeUndefined();
    expect(seed.initialDataUpdatedAt()).toBe(0);
  });

  it('keeps the real age of the rows', () => {
    const client = new QueryClient();
    client.setQueryData(['orders'], ['a'], { updatedAt: 1234 });
    const seed = seedFromQuery(client, ['orders']);
    expect(seed.initialData()).toEqual(['a']);
    expect(seed.initialDataUpdatedAt()).toBe(1234);
  });

  it('asks for a new read when the rows are known to have changed or are being refreshed', async () => {
    const client = new QueryClient();
    client.setQueryData(['orders'], ['a'], { updatedAt: 1234 });
    await client.invalidateQueries({ queryKey: ['orders'], refetchType: 'none' });
    expect(seedFromQuery(client, ['orders']).initialDataUpdatedAt()).toBe(0);

    client.setQueryData(['batches'], ['b'], { updatedAt: 1234 });
    void client.fetchQuery({ queryKey: ['batches'], queryFn: () => new Promise(() => undefined), staleTime: 0 });
    expect(seedFromQuery(client, ['batches']).initialData()).toEqual(['b']);
    expect(seedFromQuery(client, ['batches']).initialDataUpdatedAt()).toBe(0);
  });
});
