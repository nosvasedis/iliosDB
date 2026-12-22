// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const reply = vi.hoisted(() => ({ value: { data: null as unknown, error: null as unknown }, sent: [] as any[] }));
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
    from: () => {
      const query: any = new Proxy({}, {
        get: (_target, key) => key === 'then'
          ? (resolve: (value: unknown) => void) => Promise.resolve(reply.value).then(resolve)
          : (...args: unknown[]) => { if (key === 'upsert') reply.sent.push(args[0]); return query; },
      });
      return query;
    },
  }),
}));

describe('writes the database answers with an error', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('indexedDB', new IDBFactory());
    localStorage.setItem('VITE_SUPABASE_URL', 'http://localhost:54321');
    localStorage.setItem('VITE_SUPABASE_ANON_KEY', 'test');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });

  const load = async () => ({ ...(await import('../../lib/supabase')), ...(await import('../../lib/offlineDb')) });

  it('throws a rejected change and does not retry it', async () => {
    const { api, offlineDb } = await load();
    reply.value = { data: null, error: { code: '23514', message: 'check constraint' } };
    await expect(api.updateProductImage('RN1', 'photo.jpg')).rejects.toMatchObject({ code: '23514' });
    expect(await offlineDb.getQueueCount()).toBe(0);
  });

  it('keeps a change for later when only the connection failed', async () => {
    const { api, offlineDb } = await load();
    reply.value = { data: null, error: { code: '', message: 'Failed to fetch' } };
    await expect(api.updateProductImage('RN1', 'photo.jpg')).resolves.toMatchObject({ queued: true });
    expect(await offlineDb.getQueueCount()).toBe(1);
  });

  it('retries expired sessions and an unreachable database, but not refused writes', async () => {
    const { isPermanentMutationError } = await load();
    expect(isPermanentMutationError({ code: 'PGRST301' })).toBe(false);
    expect(isPermanentMutationError({ code: 'PGRST002' })).toBe(false);
    expect(isPermanentMutationError({ code: 'PGRST204' })).toBe(true);
    expect(isPermanentMutationError({ code: '42501' })).toBe(true);
    expect(isPermanentMutationError({ code: '23503' }, 'INSERT')).toBe(false);
    expect(isPermanentMutationError({ code: '23503' }, 'DELETE')).toBe(true);
  });

  it('never sends stock with a product or variant, because the inventory ledger owns it', async () => {
    const { api } = await load();
    reply.value = { data: [], error: null };
    reply.sent.length = 0;
    await api.saveProduct({ sku: 'RN1', prefix: 'RN', selling_price: 20, stock_qty: 7, sample_qty: 2 });
    await api.saveProductVariant({ product_sku: 'RN1', suffix: 'P', selling_price: 20, stock_qty: 7 });
    const rows = reply.sent.flat();
    expect(rows).toHaveLength(2);
    rows.forEach((row) => {
      expect(row).toMatchObject({ selling_price: 20 });
      expect(row).not.toHaveProperty('stock_qty');
      expect(row).not.toHaveProperty('sample_qty');
    });
  });

  it('does not replace the full offline copy with a filtered read', async () => {
    const { api, offlineDb } = await load();
    await offlineDb.saveTable('price_snapshot_items', [{ id: 1, snapshot_id: 'a' }, { id: 2, snapshot_id: 'b' }]);
    reply.value = { data: [{ id: 1, snapshot_id: 'a' }], error: null };
    expect(await api.getPriceSnapshotItems('a')).toHaveLength(1);
    expect(await offlineDb.getTable('price_snapshot_items')).toHaveLength(2);
  });
});
