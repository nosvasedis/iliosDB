// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OffersPage from '../../components/OffersPage';
import MobileOffers from '../../components/mobile/MobileOffers';
import { INITIAL_SETTINGS } from '../../constants';
import { Gender, PlatingType, ProductionType, type GlobalSettings, type Material, type Product } from '../../types';
import { getOfferItemPrice } from '../../utils/offerPricing';
import { calculateProductCost, calculateSuggestedWholesalePrice, estimateVariantCost } from '../../utils/pricingEngine';

const { api, data } = vi.hoisted(() => ({
  api: { updateOffer: vi.fn(), saveOffer: vi.fn(), convertOfferToOrder: vi.fn() },
  data: {} as Record<string, any>,
}));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../lib/supabase', () => ({
  api, CLOUDFLARE_WORKER_URL: '', AUTH_KEY_SECRET: '', workerAuthHeaders: vi.fn(), RETAIL_CUSTOMER_ID: 'retail', RETAIL_CUSTOMER_NAME: 'Λιανική',
}));
vi.mock('../../components/inventory/InventoryAvailabilityNote', () => ({ default: () => null }));
vi.mock('../../components/products/SetCompletionHints', () => ({ default: () => null }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: any) => ({ data: data[queryKey[0]] ?? [], isLoading: false }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const product = (sku: string, suffixes: string[], patch: Partial<Product> = {}): Product => ({
  sku, prefix: 'RN', category: 'Δαχτυλίδι', gender: Gender.Women, image_url: null,
  weight_g: 10, secondary_weight_g: 0, plating_type: PlatingType.None, production_type: ProductionType.InHouse,
  active_price: 0, draft_price: 0, selling_price: 0, stock_qty: 0, sample_qty: 0, is_component: false,
  molds: [], recipe: [], collections: [7],
  variants: suffixes.map(suffix => ({ suffix, description: '', stock_qty: 0 })),
  labor: {
    casting_cost: 0, casting_cost_manual_override: true, technician_cost: 10, technician_cost_manual_override: true,
    setter_cost: 0, stone_setting_cost: 0, plating_cost_x: 5, plating_cost_d: 0, subcontract_cost: 0,
  },
  ...patch,
} as Product);

const materials = [{ id: 'stone', name: 'Πέτρα', type: 'Stone', cost_per_unit: 1, unit: 'τεμ', variant_prices: { CO: 4 } }] as unknown as Material[];
const products = [
  product('RN100', ['P', 'X', 'PCO'], { recipe: [{ type: 'raw', id: 'stone', quantity: 2 }] }),
  // A plated import whose empty suffix is the unplated λουστρέ variant.
  product('RN200', ['', 'X'], {
    production_type: ProductionType.Imported, plating_type: PlatingType.GoldPlated,
    labor: { casting_cost: 0, technician_cost: 1, setter_cost: 0, stone_setting_cost: 0, plating_cost_x: 0.5, plating_cost_d: 0, subcontract_cost: 0 },
  }),
  product('RN300', [], { plating_type: PlatingType.GoldPlated }),
];
const settings: GlobalSettings = {
  ...INITIAL_SETTINGS, silver_price_gram: 3,
  pricing_rules: { ilios_labor_material_multiplier: 2, ilios_weight_surcharge: 2, price_rounding_step: 0.1 },
};

/** 10 g: silver 30 (at 3 €/g) + surcharge 20 + twice the labour, plating and stones. */
const EXPECTED: Record<string, number> = {
  RN100P: 74, // labour 10 + stones 2
  RN100X: 84, // + plating 5
  RN100PCO: 86, // stones 8 instead of 2
  RN200: 70, // λουστρέ: labour 10, no plating
  RN200X: 80,
  RN300: 80, // plated master, no variants
};
const prices = (payload: any) => Object.fromEntries(payload.items.map((i: any) => [i.sku + (i.variant_suffix ?? ''), i.price_at_order]));

async function saved(call: ReturnType<typeof vi.fn>) {
  fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
  await waitFor(() => expect(call).toHaveBeenCalledOnce());
  return call.mock.calls[0][0];
}
function startOffer() {
  render(<MobileOffers onPrintOffer={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: 'Πρώτη προσφορά' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'Πελάτης' }), { target: { value: 'Πελάτης Α' } });
}
function add(code: string) {
  fireEvent.change(screen.getByLabelText('SKU ή εύρος'), { target: { value: code } });
  fireEvent.click(screen.getByRole('button', { name: 'Προσθήκη' }));
}

const storedOffer = () => ({
  id: 'offer-a', customer_id: 'c', customer_name: 'Πελάτης Α', customer_phone: '', created_at: '2026-01-01T00:00:00Z',
  status: 'Pending', custom_silver_price: 4, discount_percent: 0, vat_rate: 0.24, total_price: 1, notes: '',
  items: products.flatMap(p => (p.variants?.length ? p.variants.map(v => v.suffix) : [undefined])
    .map(variant_suffix => ({ sku: p.sku, variant_suffix, quantity: 1, price_at_order: 1 }))),
});

describe('phone offer: each line is priced as its own variant', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(data, { products, materials, settings, collections: [{ id: 7, name: 'Άνοιξη' }], offers: [], customers: [] });
  });
  afterEach(cleanup);

  it('when added by code', async () => {
    startOffer();
    Object.keys(EXPECTED).forEach(add);
    const payload = await saved(api.saveOffer);
    expect(prices(payload)).toEqual(EXPECTED);
    expect(payload.items.find((i: any) => i.sku === 'RN200').variant_suffix).toBe('');
  });

  it('when a collection is imported', async () => {
    startOffer();
    fireEvent.click(screen.getByRole('button', { name: 'Εισαγωγή από συλλογή' }));
    fireEvent.click(screen.getByRole('button', { name: 'Άνοιξη' }));
    expect(prices(await saved(api.saveOffer))).toEqual(EXPECTED);
  });

  it('when all prices are recalculated, at the silver price of the offer', async () => {
    data.offers = [storedOffer()];
    render(<MobileOffers onPrintOffer={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Πελάτης Α/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Τιμολόγηση/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Επαναϋπολογισμός τιμών' }));
    // One euro more per gram on 10 g.
    expect(prices(await saved(api.updateOffer))).toEqual(Object.fromEntries(Object.entries(EXPECTED).map(([k, v]) => [k, v + 10])));
  });

  it('but a saved offer keeps its stored prices when nobody asks for a recalculation', async () => {
    data.offers = [storedOffer()];
    render(<MobileOffers onPrintOffer={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /^Πελάτης Α/ }));
    expect(new Set(Object.values(prices(await saved(api.updateOffer))))).toEqual(new Set([1]));
  });
});

describe('desktop offer: stored prices of a saved offer', () => {
  const openSaved = (patch = {}) => {
    data.offers = [{ ...storedOffer(), ...patch }, { ...storedOffer(), id: 'offer-b', customer_name: 'Πελάτης Β', custom_silver_price: 5 }];
    render(<OffersPage products={products} materials={materials} collections={[]} settings={settings} onPrintOffer={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Πελάτης Α' }));
  };
  const setSilver = (value: string) => fireEvent.change(screen.getByLabelText('Τιμή ασημιού (€/g)'), { target: { value } });
  const stored = new Set([1]);
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(data, { offers: [], customers: [] });
  });
  afterEach(cleanup);

  // 4 €/g differs from today's 3 €/g, 3 €/g equals it: neither may reprice.
  it.each([4, 3])('are kept when it is opened and saved (silver %s)', async custom_silver_price => {
    openSaved({ custom_silver_price });
    expect(new Set(Object.values(prices(await saved(api.updateOffer))))).toEqual(stored);
  });

  it('are recalculated per variant once the silver price is changed', async () => {
    openSaved();
    setSilver('3');
    expect(prices(await saved(api.updateOffer))).toEqual(EXPECTED);
  });

  it('are kept in the next offer after the silver price was changed in the previous one', async () => {
    openSaved();
    setSilver('3');
    await saved(api.updateOffer);
    fireEvent.click(await screen.findByRole('button', { name: 'Πελάτης Β' }));
    api.updateOffer.mockClear();
    expect(new Set(Object.values(prices(await saved(api.updateOffer))))).toEqual(stored);
  });

  it('do not stop a new line from getting its own price', async () => {
    openSaved({ items: [{ sku: 'RN300', quantity: 1, price_at_order: 1 }], custom_silver_price: 3 });
    const input = screen.getByLabelText('Κωδικός / SKU / Εύρος');
    fireEvent.change(input, { target: { value: 'RN100X' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(prices(await saved(api.updateOffer))).toEqual({ RN300: 1, RN100X: EXPECTED.RN100X });
  });
});

describe('shared offer price', () => {
  it('equals the calculation the desktop screen used before it was shared', () => {
    const before = (p: Product, suffix: string | null | undefined, silver: number) => {
      const temp = { ...settings, silver_price_gram: silver };
      const { breakdown } = suffix !== undefined && suffix !== null
        ? estimateVariantCost(p, suffix, temp, materials, products)
        : calculateProductCost(p, temp, materials, products);
      const weight = breakdown.details?.total_weight || (p.weight_g + (p.secondary_weight_g || 0));
      return calculateSuggestedWholesalePrice(weight, breakdown.silver, breakdown.labor, breakdown.materials, settings);
    };
    const zeroWeight = product('RN400', [], { weight_g: 0 });
    for (const p of [...products, zeroWeight]) for (const suffix of [undefined, null, '', 'P', 'X', 'H', 'D', 'PCO', 'CO']) for (const silver of [0, 0.87, 3]) {
      expect(getOfferItemPrice(p, suffix, silver, settings, materials, products)).toBe(before(p, suffix, silver));
    }
  });
});
