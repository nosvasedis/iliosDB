// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OffersPage from '../../components/OffersPage';
import { clearOpenRequest, requestOpen } from '../../features/navigation/openRequest';
import { INITIAL_SETTINGS } from '../../constants';
import type { Offer } from '../../types';

const { api, confirm, offers, loading } = vi.hoisted(() => ({
  loading: { offers: false },
  api: { updateOffer: vi.fn(), saveOffer: vi.fn(), convertOfferToOrder: vi.fn() },
  confirm: vi.fn(),
  offers: [] as any[],
}));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm }) }));
vi.mock('../../lib/supabase', () => ({
  api, CLOUDFLARE_WORKER_URL: '', AUTH_KEY_SECRET: '', RETAIL_CUSTOMER_ID: 'retail', RETAIL_CUSTOMER_NAME: 'Λιανική',
}));
vi.mock('../../components/inventory/InventoryAvailabilityNote', () => ({ default: () => null }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: any) => ({ data: queryKey[0] === 'offers' ? offers : [], isLoading: queryKey[0] === 'offers' && loading.offers }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const offer = (id: string, name: string): Offer => ({
  id, customer_id: `c-${id}`, customer_name: name, customer_phone: '', created_at: '2026-01-01T00:00:00Z',
  status: 'Pending', custom_silver_price: 1, discount_percent: 0, vat_rate: 0.24, total_price: 12.4, notes: '',
  items: [{ sku: 'DA10', quantity: 1, price_at_order: 10 }],
} as unknown as Offer);

const settle = () => new Promise(resolve => setTimeout(resolve, 0));
const save = () => fireEvent.click(screen.getByRole('button', { name: /^Αποθήκευση/ }));
const cancel = () => fireEvent.click(screen.getByRole('button', { name: 'Ακύρωση και επιστροφή' }));

/** "Convert" on the first offer, answered with "yes, I want to edit first". */
async function convertWithEditFirst() {
  render(<OffersPage products={[]} materials={[]} collections={[]} settings={INITIAL_SETTINGS} onPrintOffer={vi.fn()} />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Μετατροπή σε παραγγελία' })[0]);
  await screen.findByRole('button', { name: 'Ακύρωση και επιστροφή' });
}

describe('offer: convert after editing', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    confirm.mockResolvedValue(true);
    offers.splice(0, offers.length, offer('offer-a', 'Πελάτης Α'), offer('offer-b', 'Πελάτης Β'));
  });
  afterEach(cleanup);

  it('saves and then converts the offer being edited', async () => {
    await convertWithEditFirst();
    save();
    await waitFor(() => expect(api.convertOfferToOrder).toHaveBeenCalledOnce());
    expect(api.updateOffer).toHaveBeenCalledOnce();
    expect(api.convertOfferToOrder.mock.calls[0][0]).toMatchObject({ id: 'offer-a' });
  });

  it('does not convert the next offer saved after the edit was cancelled', async () => {
    await convertWithEditFirst();
    cancel();
    fireEvent.click(screen.getByRole('button', { name: 'Πελάτης Β' }));
    save();
    await waitFor(() => expect(api.updateOffer).toHaveBeenCalledOnce());
    await settle();
    expect(api.updateOffer.mock.calls[0][0]).toMatchObject({ id: 'offer-b' });
    expect(api.convertOfferToOrder).not.toHaveBeenCalled();
  });

  it('forgets the conversion when a new offer is started', async () => {
    await convertWithEditFirst();
    cancel();
    fireEvent.click(screen.getByRole('button', { name: 'Νέα προσφορά' }));
    expect(screen.getByRole('button', { name: 'Αποθήκευση' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Αποθήκευση και μετατροπή' })).toBeNull();
  });

  it('offers a real cancel, which neither edits nor converts', async () => {
    confirm.mockResolvedValue(null);
    render(<OffersPage products={[]} materials={[]} collections={[]} settings={INITIAL_SETTINGS} onPrintOffer={vi.fn()} />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Μετατροπή σε παραγγελία' })[0]);
    await settle();
    // The dialog reports Escape as null only when a third option exists.
    expect(confirm.mock.calls[0][0]).toMatchObject({ thirdOptionText: 'Όχι, μετατροπή άμεσα', cancelText: 'Ακύρωση' });
    expect(api.convertOfferToOrder).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Ακύρωση και επιστροφή' })).toBeNull();
  });

  it('asks before the back button drops changes', async () => {
    render(<OffersPage products={[]} materials={[]} collections={[]} settings={INITIAL_SETTINGS} onPrintOffer={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Πελάτης Β' }));
    fireEvent.change(screen.getByLabelText('Τηλέφωνο'), { target: { value: '6900000000' } });
    confirm.mockResolvedValue(false);
    cancel();
    await settle();
    expect(confirm).toHaveBeenCalledOnce();
    expect(screen.getByLabelText<HTMLInputElement>('Τηλέφωνο').value).toBe('6900000000');
  });
});

describe('offers: first load', () => {
  afterEach(() => { cleanup(); loading.offers = false; clearOpenRequest(); });

  it('opens a new offer from the search window once the offers have loaded', async () => {
    const page = () => <OffersPage products={[]} materials={[]} collections={[]} settings={INITIAL_SETTINGS} onPrintOffer={vi.fn()} />;
    loading.offers = true;
    requestOpen({ kind: 'new-offer' });
    const view = render(page());
    expect(screen.queryByRole('button', { name: 'Ακύρωση και επιστροφή' })).toBeNull();
    loading.offers = false;
    view.rerender(page());
    expect(await screen.findByRole('button', { name: 'Ακύρωση και επιστροφή' })).toBeTruthy();
  });
});
