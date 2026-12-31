// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { callSbz, saveCredentials } = vi.hoisted(() => ({ callSbz: vi.fn(), saveCredentials: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ api: { callSbz }, supabase: {}, isLocalMode: false }));
vi.mock('../../features/legal/repository', () => ({ legalRepository: { saveCredentials } }));
import SbzSettings from '../../components/legal/SbzSettings';
import { useSaveAadeCredentials } from '../../hooks/api/useLegalDocuments';
import { legalKeys } from '../../features/legal/keys';

const PRODUCTION = 'Ενεργοποίηση πραγματικών παραστατικών';
let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
const show = (status: object) => {
  callSbz.mockImplementation(async (path: string) => path === '/sbz/status' ? status : {});
  render(<SbzSettings currentEnvironment="dev" />, { wrapper });
};
const writes = () => callSbz.mock.calls.filter(([path]) => path !== '/sbz/status');

beforeEach(() => { vi.clearAllMocks(); client = new QueryClient({ defaultOptions: { queries: { retry: false } } }); });
afterEach(cleanup);

it('activates production only after every check is ticked', async () => {
  show({ prod: { configured: true }, productionEnabled: false });
  const activate = await screen.findByRole<HTMLButtonElement>('button', { name: PRODUCTION, hidden: true });
  expect(activate.closest('details')!.open).toBe(false);
  const checks = screen.getAllByRole('checkbox', { hidden: true });
  expect(checks.length).toBe(4);
  for (const check of checks) {
    expect(activate.disabled).toBe(true);
    fireEvent.click(check);
  }
  fireEvent.click(activate);
  await waitFor(() => expect(writes()).toEqual([['/sbz/activate', {
    enabled: true, checks: { sbz_approved: true, numbering_reviewed: true, backup_completed: true, delivery_confirmed: true },
  }]]));
});

it.each([
  { why: 'production is already active', status: { prod: { configured: true }, productionEnabled: true } },
  { why: 'production has no key yet', status: { prod: { configured: false }, productionEnabled: false } },
])('hides the activation when $why', async ({ status }) => {
  show(status);
  await waitFor(() => expect(client.getQueryData(['legal_sbz_status'])).toEqual(status));
  expect(screen.queryByRole('button', { name: PRODUCTION, hidden: true })).toBeNull();
});

it('choosing a key to set up does not change where documents are issued', async () => {
  show({});
  fireEvent.change(await screen.findByRole('combobox'), { target: { value: 'prod' } });
  expect(writes()).toEqual([]);
});

it('uses the confirmed answer of a saved connection at once', async () => {
  const status = { prod: { ready: true } };
  saveCredentials.mockResolvedValue(status);
  const { result } = renderHook(() => useSaveAadeCredentials(), { wrapper });
  await result.current.mutateAsync({} as never);
  expect(client.getQueryData(legalKeys.credentials())).toEqual(status);
});
