// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PricingScenarioNotice from '../../components/PricingScenarioNotice';
import PricingScenarioSettings from '../../components/PricingScenarioSettings';
import { INITIAL_SETTINGS } from '../../constants';
import type { GlobalSettings } from '../../types';

vi.mock('../../lib/supabase', () => ({ CLOUDFLARE_WORKER_URL: 'https://worker.test', isLocalMode: false, workerAuthHeaders: async () => ({}) }));

let market: number;
let client: QueryClient;
const mount = (node: React.ReactNode) => {
  client = new QueryClient();
  return render(<QueryClientProvider client={client}>{node}</QueryClientProvider>);
};
beforeEach(() => {
  localStorage.clear();
  market = 1.5;
  vi.stubGlobal('fetch', vi.fn(async (input: string) => {
    const at = (hours: number) => ({ priceEurPerGram: market, quotedAt: new Date(Date.now() - hours * 3_600_000).toISOString() });
    return Response.json(input.includes('/history') ? { range: '7d', interval: '1h', stale: false, points: [at(20), at(1)] } : { ...at(0), stale: false });
  }));
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); });

const settings: GlobalSettings = { ...INITIAL_SETTINGS, silver_price_gram: 2.5 };

it('proposes the scenario, opens the settings and never changes anything itself', async () => {
  const open = vi.fn();
  mount(<PricingScenarioNotice settings={settings} onOpenSettings={open} />);
  await screen.findByText(/Το ασήμι έπεσε κάτω από 2,00/);
  expect(screen.getByText('«Κόστος × 2,2»')).toBeTruthy();
  expect(screen.getByText(/Ενημερώστε και αυτή την τιμή/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Άνοιγμα ρυθμίσεων' }));
  expect(open).toHaveBeenCalledOnce();
  expect(settings.wholesale_pricing_method).toBe('ilios_formula');
});

it('stays closed after «Όχι τώρα»', async () => {
  const view = mount(<PricingScenarioNotice settings={settings} onOpenSettings={vi.fn()} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Όχι τώρα' }));
  expect(screen.queryByText(/Το ασήμι έπεσε/)).toBeNull();
  view.rerender(<QueryClientProvider client={client}><PricingScenarioNotice settings={{ ...settings }} onOpenSettings={vi.fn()} /></QueryClientProvider>);
  expect(screen.queryByText(/Το ασήμι έπεσε/)).toBeNull();
});

it('is silent when the active scenario already fits', async () => {
  mount(<PricingScenarioNotice settings={{ ...settings, wholesale_pricing_method: 'cost_multiplier' }} onOpenSettings={vi.fn()} />);
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(screen.queryByLabelText('Πρόταση τιμολόγησης')).toBeNull();
});

it('changes only the method when a scenario is chosen in the settings', () => {
  const change = vi.fn();
  mount(<PricingScenarioSettings settings={settings} onChange={change} />);
  expect((screen.getByRole('radio', { name: /Ilios Formula/ }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('radio', { name: /Κόστος × 2,2/ }));
  expect(change).toHaveBeenCalledExactlyOnceWith({ ...settings, wholesale_pricing_method: 'cost_multiplier' });
});
