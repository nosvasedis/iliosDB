// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gender, MaterialType, PlatingType, ProductionType, type Material, type Product } from '../../types';

const mocks = vi.hoisted(() => ({
  save: vi.fn(async (_graph: any) => ({ anyPartQueued: false })),
  collections: vi.fn(async (_items: any) => undefined),
  createMold: vi.fn(async () => undefined),
}));
vi.mock('../../features/products/repository', () => ({
  saveProductGraph: mocks.save, getExistingProductSnapshot: async () => null, createMoldEntry: mocks.createMold,
}));
vi.mock('../../lib/supabase', () => ({ api: { addProductsToCollection: mocks.collections, saveCollection: vi.fn() } }));
vi.mock('../../features/erpCatalog', () => ({ refreshErpProducts: async () => undefined }));
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ profile: null }) }));
vi.mock('../../hooks/useLiveActivity', () => ({ dispatchLiveActivity: () => undefined }));
vi.mock('../../hooks/useRestartBlocker', () => ({ useRestartDraft: () => ({}) }));
vi.mock('../../utils/catalogPhotoUpload', () => ({ uploadCatalogPhotoWithChoice: vi.fn() }));

import { useNewProductState } from '../../hooks/useNewProductState';

const settings = { silver_price_gram: 2.5, loss_percentage: 0 };
const material = (id: string, name: string): Material => ({ id, name, type: MaterialType.Stone, cost_per_unit: 1, unit: 'Τεμ' } as Material);
const materials = [material('doublet', '8x10 οβάλ Γυναικεία'), material('zircon', '4,00mm ζιργκόν γυναικεία')];

const mount = (duplicateTemplate?: Product, products: Product[] = []) => {
  const client = new QueryClient();
  const showToast = vi.fn();
  const props = { products, materials, molds: [{ code: 'L001', location: '', description: '' }] as any, settings, duplicateTemplate, showToast, confirm: async () => true, onCancel: vi.fn() };
  const view = renderHook(() => useNewProductState(props), { wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
  return { hook: view.result, showToast };
};
type Hook = ReturnType<typeof mount>['hook'];
const run = (hook: Hook, fn: (h: Hook['current']) => unknown) => act(async () => { await fn(hook.current); });

const template = (): Product => ({
  sku: 'ST500', prefix: 'ST', category: 'Σταυρός', gender: Gender.Women, image_url: null, weight_g: 3,
  plating_type: PlatingType.GoldPlated, production_type: ProductionType.InHouse, active_price: 5, draft_price: 5, selling_price: 20,
  stock_qty: 0, sample_qty: 0, is_component: false, recipe: [{ type: 'raw', id: 'doublet', quantity: 1 }],
  variants: [], collections: [7], labor: { casting_cost: 0, setter_cost: 0, technician_cost: 0, plating_cost_x: 0, plating_cost_d: 0, subcontract_cost: 0 } as any,
});

beforeEach(() => { mocks.save.mockClear(); mocks.collections.mockClear(); mocks.createMold.mockClear(); });
afterEach(cleanup);

describe('new product: gender', () => {
  it('keeps a gender chosen before the code is typed, and while it is retyped', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.actions.changeGender(Gender.Women));
    for (const sku of ['S', 'ST', 'ST900', '', 'ST901']) await run(hook, (h) => h.setters.setSku(sku));
    expect(hook.current.state.gender).toBe(Gender.Women);
  });

  it('still guesses from the code when nothing was chosen, and forgets the guess with the code', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.setters.setSku('ST900'));
    expect(hook.current.state.gender).toBe(Gender.Unisex);
    await run(hook, (h) => h.setters.setSku(''));
    expect(hook.current.state.gender).toBe('');
  });

  it('rewrites automatic descriptions, not the ones typed by hand', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.actions.changeGender(Gender.Women));
    await run(hook, (h) => h.setters.setSku('ST900'));
    await run(hook, (h) => h.actions.addVariantsBatch([''], ['LA', 'PAX']));
    await run(hook, (h) => h.actions.updateVariant(0, 'description', 'Δικό μου'));
    expect(hook.current.state.variants[1].description).not.toContain('Πατίνα');
    await run(hook, (h) => h.actions.changeGender(Gender.Men));
    expect(hook.current.state.variants[0].description).toBe('Δικό μου');
    // The same letters mean Πατίνα + AX on a men's piece.
    expect(hook.current.state.variants[1].description).toBe('Πατίνα - Πράσινος Αχάτης');
  });
});

describe('new product: variants', () => {
  it('writes the finish letter once, also when the typed code already ends in a finish', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.setters.setSku('MN900X'));
    expect(hook.current.actions.planVariantBatch(['X', 'P'], ['LA']).map((e) => e.suffix)).toEqual(['PLA', 'XLA']);
  });

  it('renames multicolour variants when the materials change', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.actions.changeGender(Gender.Women));
    await run(hook, (h) => h.setters.setSku('ST900'));
    await run(hook, (h) => h.actions.handleSelectRecipeItem({ type: 'raw', id: 'doublet' }));
    await run(hook, (h) => h.actions.addVariantsBatch(['X'], ['MUL']));
    expect(hook.current.state.variants[0].description).toBe('Επίχρυσο - Πολύχρωμες Διπλέτες');
    await run(hook, (h) => h.actions.updateRecipeItem(0, 'id', 'zircon'));
    expect(hook.current.state.variants[0].description).toBe('Επίχρυσο - Πολύχρωμα Ζιργκόν');
  });
});

describe('new product: copying and saving', () => {
  it('copies gender, finish and collections, and never touches the original', async () => {
    const original = template();
    const { hook } = mount(original, [original]);
    expect(hook.current.state.gender).toBe(Gender.Women);
    expect(hook.current.state.plating).toBe(PlatingType.GoldPlated);
    expect(hook.current.state.collectionIds).toEqual([7]);
    await run(hook, (h) => h.actions.updateRecipeItem(0, 'quantity', '9'));
    expect(hook.current.state.recipe[0].quantity).toBe(9);
    expect(original.recipe[0].quantity).toBe(1);
  });

  it('saves a real plating value, the shown price and the chosen collections', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.actions.changeGender(Gender.Women));
    await run(hook, (h) => h.setters.setSku('ST900'));
    await run(hook, (h) => h.setters.setWeight(3));
    await run(hook, (h) => h.actions.toggleFinish('X'));
    await run(hook, (h) => h.actions.toggleCollection(3));
    expect(hook.current.state.missingFields).toEqual([]);
    const shown = hook.current.state.formulaPricing!.master;
    await run(hook, (h) => h.actions.handleSubmit());
    const { productData } = mocks.save.mock.calls[0][0];
    expect(productData.plating_type).toBe(PlatingType.GoldPlated);
    expect(productData.gender).toBe(Gender.Women);
    expect(shown).toBeGreaterThan(0);
    expect(productData.selling_price).toBe(shown);
    expect(mocks.collections).toHaveBeenCalledWith([{ product_sku: 'ST900', collection_id: 3 }]);
  });

  it('fills the form from a similar piece, leaving code and weight to the new one', async () => {
    const source: Product = { ...template(), variants: [{ suffix: 'XLA', description: 'Επίχρυσο - Λάπις', stock_qty: 9, selling_price: 44 }] };
    const { hook } = mount(undefined, [source]);
    await run(hook, (h) => h.setters.setSku('ST901'));
    await run(hook, (h) => h.actions.startFromProduct(source));
    const { state } = hook.current;
    expect([state.sku, state.weight, state.gender, state.selectedFinishes]).toEqual(['ST901', 0, Gender.Women, ['X']]);
    expect(state.collectionIds).toEqual([7]);
    expect(state.variants).toEqual([{ suffix: 'XLA', description: 'Επίχρυσο - Λάπις', stock_qty: 0 }]);
    expect(state.recipe[0]).not.toBe(source.recipe[0]);
  });

  it('starts own prices from the automatic ones', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.setters.setSku('ST900'));
    await run(hook, (h) => h.setters.setWeight(3));
    const shown = hook.current.state.formulaPricing!.master;
    await run(hook, (h) => h.actions.changePricingMode('manual'));
    expect(hook.current.state.sellingPrice).toBe(shown);
  });

  it('selects a mould that already exists instead of creating it again', async () => {
    const { hook } = mount();
    await run(hook, (h) => h.setters.setNewMoldCode('L001'));
    await run(hook, (h) => h.actions.handleQuickCreateMold());
    expect(mocks.createMold).not.toHaveBeenCalled();
    expect(hook.current.state.selectedMolds.map((m) => m.code)).toEqual(['L001']);
  });
});
