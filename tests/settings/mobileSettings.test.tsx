// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import MobileSettings from '../../components/mobile/MobileSettings';
import { UIProvider } from '../../components/UIProvider';
import { INITIAL_SETTINGS, SETTINGS_TAB_KEY } from '../../constants';
import { LABEL_PRINT_STORAGE_KEYS } from '../../features/printing';
import { appUpdates } from '../../lib/appUpdates';
import type { GlobalSettings } from '../../types';

const mocks = vi.hoisted(() => ({ getSettings: vi.fn(), updateSettings: vi.fn(), syncOfflineData: vi.fn(), clearSyncQueue: vi.fn(), clearAll: vi.fn(), labelsRpc: vi.fn() }));
vi.mock('../../lib/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/supabase')>();
  return { ...actual, api: { ...actual.api, getSettings: mocks.getSettings, updateSettings: mocks.updateSettings, syncOfflineData: mocks.syncOfflineData }, isLocalMode: false };
});
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ profile: { full_name: 'Διαχειριστής' }, signOut: vi.fn() }) }));
vi.mock('../../lib/offlineDb', () => ({ offlineDb: { getQueueCount: async () => 2, clearSyncQueue: mocks.clearSyncQueue, clearAll: mocks.clearAll } }));
vi.mock('../../components/silverMarket/SilverMarketPanel', () => ({ default: ({ controls }: any) => <div>{controls}</div> }));
vi.mock('../../features/printing/stations', async (importOriginal) => ({ ...await importOriginal<object>(), labelsRpc: mocks.labelsRpc }));

let saved: GlobalSettings;
let client: QueryClient;
const mount = async () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={client}><UIProvider><MobileSettings /></UIProvider></QueryClientProvider>);
  await screen.findByRole('group', { name: 'Ενότητες ρυθμίσεων' });
};
const tab = (name: string) => within(screen.getByRole('group', { name: 'Ενότητες ρυθμίσεων' })).getByRole('button', { name });
const silver = () => screen.getByRole('spinbutton', { name: /Επεξεργασία τιμής/ }) as HTMLInputElement;
const wholesaleWidth = () => screen.getByRole('spinbutton', { name: 'Ετικέτα χονδρικής, πλάτος' }) as HTMLInputElement;

beforeEach(() => {
  localStorage.clear();
  saved = { ...INITIAL_SETTINGS, silver_price_gram: 1.1 };
  mocks.getSettings.mockImplementation(async () => saved);
  mocks.updateSettings.mockImplementation(async (next: GlobalSettings) => { saved = next; });
  mocks.labelsRpc.mockResolvedValue({
    profiles: { sato: { enabled: true, online: true }, tsc: { enabled: true, online: false } },
    stations: [{ fingerprint: 'a', title: 'Εργαστήριο', seen: null, devices: [] }], jobs: [],
  });
});
afterEach(() => { cleanup(); client?.clear(); vi.clearAllMocks(); });

describe('phone settings', () => {
  it('has the label printers and the computers that print, in their own section', async () => {
    await mount();
    expect(screen.queryByText('Εκτυπωτές ετικετών')).toBeNull();
    fireEvent.click(tab('Ετικέτες'));
    expect(await screen.findByText('Εκτυπωτές ετικετών')).toBeTruthy();
    expect(screen.getByText('Εργαστήριο')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Δοκιμή' })).toHaveLength(2);
    expect(localStorage.getItem(SETTINGS_TAB_KEY)).toBe('labels');
  });

  it('keeps edits while moving between sections, and saves them together', async () => {
    await mount();
    expect(screen.queryByRole('button', { name: 'Αποθήκευση' })).toBeNull();
    fireEvent.change(silver(), { target: { value: '1.5' } });
    fireEvent.click(tab('Ετικέτες'));
    fireEvent.change(wholesaleWidth(), { target: { value: '30.5' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Λιανική' }));
    fireEvent.click(tab('Τιμές'));
    expect(silver().value).toBe('1.5');
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Αποθήκευση' })).toBeNull());
    expect(mocks.updateSettings).toHaveBeenCalledExactlyOnceWith({ ...INITIAL_SETTINGS, silver_price_gram: 1.5, barcode_width_mm: 30.5 });
    expect(localStorage.getItem(LABEL_PRINT_STORAGE_KEYS.format)).toBe('retail');
  });

  it('shows both retail rolls and saves the chosen one', async () => {
    await mount();
    fireEvent.click(tab('Ετικέτες'));
    expect(await screen.findByText(/Λιανική · Ρολό 2 · 69/)).toBeTruthy();
    const old = screen.getByRole('radio', { name: /Ρολό 1, Παλιό ρολό, Ουρά αριστερά/ });
    expect(screen.getByRole('radio', { name: /Ρολό 2, Νέο ρολό, Ουρά δεξιά/ }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(old);
    expect(old.getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    expect(await screen.findByText(/Λιανική · Ρολό 1 · 78/)).toBeTruthy();
    expect(mocks.updateSettings).toHaveBeenCalledExactlyOnceWith({ ...saved, retail_label_roll: 1 });
  });

  it('opens the section that needs a correction instead of saving', async () => {
    await mount();
    fireEvent.click(tab('Ετικέτες'));
    fireEvent.change(wholesaleWidth(), { target: { value: '' } });
    fireEvent.click(tab('Δεδομένα'));
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    expect(tab('Ετικέτες').getAttribute('aria-pressed')).toBe('true');
    expect(wholesaleWidth().getAttribute('aria-invalid')).toBe('true');
    expect(mocks.updateSettings).not.toHaveBeenCalled();
  });

  it('marks the folded pricing part that is wrong', async () => {
    await mount();
    fireEvent.change(screen.getByRole('spinbutton', { name: /Πολλαπλασιαστής λιανικής/, hidden: true }), { target: { value: '0' } });
    const part = screen.getByText('Τιμή λιανικής στις ετικέτες').closest('summary')!;
    expect(part.textContent).toContain('Χρειάζεται διόρθωση');
    expect(screen.getAllByText('Χρειάζεται διόρθωση')).toHaveLength(1);
  });

  it('keeps the edits when saving fails, and returns to the saved values on request', async () => {
    mocks.updateSettings.mockRejectedValueOnce(new Error('offline'));
    await mount();
    fireEvent.change(silver(), { target: { value: '1.7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
    await screen.findByText(/offline/);
    expect(silver().value).toBe('1.7');
    await waitFor(() => expect((screen.getByRole('button', { name: 'Απόρριψη' }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByRole('button', { name: 'Απόρριψη' }));
    expect(silver().value).toBe('1.1');
    expect(screen.queryByRole('button', { name: 'Αποθήκευση' })).toBeNull();
  });

  it.each([
    ['Διαγραφή τους', mocks.clearSyncQueue],
    ['Διαγραφή μνήμης', mocks.clearAll],
  ] as const)('blocks restart only while %s is running and preserves other unsaved work', async (action, clear) => {
    let finish!: () => void;
    clear.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve; }));
    await mount();
    fireEvent.change(silver(), { target: { value: '1.7' } });
    fireEvent.click(tab('Συσκευή'));
    fireEvent.click(screen.getByRole('button', { name: action, hidden: true }));
    fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Διαγραφή' }));
    const settingsBlocker = () => appUpdates.getSnapshot().blockers.find(b => b.label === 'Ρυθμίσεις');
    await waitFor(() => expect(settingsBlocker()).toMatchObject({ busy: true, dirty: true }));
    expect(await appUpdates.restart()).toBe(false);

    await act(async () => finish());
    await waitFor(() => expect(settingsBlocker()).toMatchObject({ busy: false, dirty: true }));
    expect(appUpdates.getSnapshot().reason).toBeTruthy();
    expect(await appUpdates.restart()).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Απόρριψη' }));
    await waitFor(() => expect(appUpdates.getSnapshot().blockers).toHaveLength(0));
  });

  it.each([
    ['Διαγραφή τους', mocks.clearSyncQueue],
    ['Διαγραφή μνήμης', mocks.clearAll],
  ] as const)('releases %s on failure without requesting a restart', async (action, clear) => {
    clear.mockRejectedValueOnce(new Error('synthetic storage error'));
    const request = vi.spyOn(appUpdates, 'requestRestart');
    try {
      localStorage.setItem(SETTINGS_TAB_KEY, 'maintenance');
      await mount();
      fireEvent.click(screen.getByRole('button', { name: action, hidden: true }));
      fireEvent.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Διαγραφή' }));
      await screen.findByText('Δεν έγινε. Δοκιμάστε ξανά.');
      expect(appUpdates.getSnapshot().blockers).toHaveLength(0);
      expect(request).not.toHaveBeenCalled();
    } finally { request.mockRestore(); }
  });

  it('opens on this device when the desktop was last on maintenance, and asks before deleting', async () => {
    localStorage.setItem(SETTINGS_TAB_KEY, 'maintenance');
    await mount();
    expect(tab('Συσκευή').getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Διαγραφή μνήμης', hidden: true }));
    const dialog = await screen.findByRole('alertdialog');
    expect(mocks.clearAll).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Διαγραφή' }));
    await waitFor(() => expect(mocks.clearAll).toHaveBeenCalledOnce());
    expect(mocks.clearSyncQueue).not.toHaveBeenCalled();
  });
});
