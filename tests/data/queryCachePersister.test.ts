// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearPersistedQueryCache, queryCachePersister } from '../../lib/queryCachePersister';

const snapshot = { timestamp: 1, buster: '', clientState: { mutations: [], queries: [] } };
const save = async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  queryCachePersister.persistClient(snapshot);
  vi.runAllTimers();
  vi.useRealTimers();
  await vi.waitFor(async () => expect(await queryCachePersister.restoreClient()).toEqual(snapshot));
};

describe('saved screen data', () => {
  beforeEach(() => { vi.stubGlobal('indexedDB', new IDBFactory()); localStorage.clear(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('comes back on the next visit and removes the old localStorage copy', async () => {
    localStorage.setItem('ilios-react-query-cache', '{}');
    await save();
    expect(localStorage.getItem('ilios-react-query-cache')).toBeNull();
  });

  it('is gone after sign-out, including a save still waiting', async () => {
    await save();
    queryCachePersister.persistClient(snapshot);
    await clearPersistedQueryCache();
    expect(await queryCachePersister.restoreClient()).toBeUndefined();
  });

  it('is neither kept nor shown in inspection mode', async () => {
    await save();
    localStorage.setItem('_ilm', '1');
    expect(await queryCachePersister.restoreClient()).toBeUndefined();
    localStorage.clear();
    expect(await queryCachePersister.restoreClient()).toBeUndefined();
  });
});
