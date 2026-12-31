import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INITIAL_SETTINGS } from '../../constants';

const mocks = vi.hoisted(() => ({
  getTable: vi.fn(), saveTable: vi.fn(), from: vi.fn(),
  update: vi.fn(), eq: vi.fn(), select: vi.fn(), single: vi.fn(),
}));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: mocks.from }) }));
vi.mock('../../lib/offlineDb', () => ({ offlineDb: { getTable: mocks.getTable, saveTable: mocks.saveTable } }));
import { api } from '../../lib/supabase';

describe('pricing policy persistence', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('navigator', { onLine: true });
    const builder = { update: mocks.update, eq: mocks.eq, select: mocks.select, single: mocks.single };
    mocks.from.mockReturnValue(builder); mocks.update.mockReturnValue(builder); mocks.eq.mockReturnValue(builder); mocks.select.mockReturnValue(builder);
    mocks.getTable.mockResolvedValue([{ ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.2 } }]);
    mocks.saveTable.mockResolvedValue(undefined);
  });
  it('writes a changed policy with a JSON equality guard and caches only after successful read-back', async () => {
    mocks.single.mockResolvedValue({ data: { pricing_rules: { plating_rate: 0.4, casting_rate: 0.3 } }, error: null });
    const settings = { ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.3, plating_rate: 0.4 } };
    await api.updateSettings(settings);
    expect(mocks.eq).toHaveBeenCalledWith('pricing_rules', '{"casting_rate":0.2}');
    expect(mocks.saveTable).toHaveBeenCalledWith('global_settings', [settings]);
    expect(mocks.single.mock.invocationCallOrder[0]).toBeLessThan(mocks.saveTable.mock.invocationCallOrder[0]);
  });
  it('does not queue or locally activate a rejected or stale policy', async () => {
    mocks.single.mockResolvedValue({ data: null, error: new Error('stale') });
    await expect(api.updateSettings({ ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.3 } })).rejects.toThrow('stale');
    expect(mocks.saveTable).not.toHaveBeenCalled();
  });
  it('rejects invalid and offline policy edits before any mutation', async () => {
    await expect(api.updateSettings({ ...INITIAL_SETTINGS, pricing_rules: { casting_rate: NaN } })).rejects.toThrow();
    vi.stubGlobal('navigator', { onLine: false });
    await expect(api.updateSettings({ ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.3 } })).rejects.toThrow('σύνδεση');
    expect(mocks.from).not.toHaveBeenCalled(); expect(mocks.saveTable).not.toHaveBeenCalled();
  });
  it('saves a changed method on its own, guarded by the method this device last saw', async () => {
    mocks.single.mockResolvedValue({ data: { wholesale_pricing_method: 'cost_multiplier' }, error: null });
    await api.updateSettings({ ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.2 }, wholesale_pricing_method: 'cost_multiplier' });
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ wholesale_pricing_method: 'cost_multiplier' });
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty('pricing_rules');
    expect(mocks.eq).toHaveBeenCalledWith('wholesale_pricing_method', 'ilios_formula');
    expect(mocks.saveTable).toHaveBeenCalledOnce();
  });
  it('does not send the method with other rule changes, so an older database keeps working', async () => {
    mocks.single.mockResolvedValue({ data: { pricing_rules: { casting_rate: 0.3 } }, error: null });
    await api.updateSettings({ ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.3 } });
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty('wholesale_pricing_method');
  });
  it('sends the label roll only when this device changed it', async () => {
    mocks.single.mockResolvedValue({ data: { pricing_rules: { casting_rate: 0.3 } }, error: null });
    const changed = { ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.3 } };
    await api.updateSettings(changed);
    expect(mocks.update.mock.calls[0][0]).not.toHaveProperty('retail_label_roll');
    await api.updateSettings({ ...changed, retail_label_roll: 1 });
    expect(mocks.update.mock.calls[1][0]).toMatchObject({ retail_label_roll: 1 });
  });
  it('rejects an unconfirmed or offline method change without caching it', async () => {
    const settings = { ...INITIAL_SETTINGS, pricing_rules: { casting_rate: 0.2 }, wholesale_pricing_method: 'cost_multiplier' as const };
    mocks.single.mockResolvedValue({ data: { wholesale_pricing_method: 'ilios_formula' }, error: null });
    await expect(api.updateSettings(settings)).rejects.toThrow('άλλη συσκευή');
    vi.stubGlobal('navigator', { onLine: false });
    await expect(api.updateSettings(settings)).rejects.toThrow('σύνδεση');
    expect(mocks.saveTable).not.toHaveBeenCalled();
  });
  it('reads the stored method back after a reload and defaults legacy rows', async () => {
    const row = { silver_price_gram: 1.5, loss_percentage: 0, pricing_rules: {} };
    mocks.single.mockResolvedValue({ data: { ...row, wholesale_pricing_method: 'cost_multiplier' }, error: null });
    expect((await api.getSettings()).wholesale_pricing_method).toBe('cost_multiplier');
    mocks.single.mockResolvedValue({ data: row, error: null });
    expect((await api.getSettings()).wholesale_pricing_method).toBe('ilios_formula');
  });
});
