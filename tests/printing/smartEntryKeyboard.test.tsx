// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BatchPrintPage from '../../components/BatchPrintPage';
import MobileBatchPrint from '../../components/mobile/MobileBatchPrint';
import OffersPage from '../../components/OffersPage';
import { INITIAL_SETTINGS } from '../../constants';
import { Gender, PlatingType, ProductionType, type Product } from '../../types';

const { showToast } = vi.hoisted(() => ({ showToast: vi.fn() }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast, confirm: vi.fn() }) }));
vi.mock('../../lib/supabase', () => ({
  api: {}, CLOUDFLARE_WORKER_URL: '', AUTH_KEY_SECRET: '', RETAIL_CUSTOMER_ID: 'retail', RETAIL_CUSTOMER_NAME: 'Λιανική',
}));
vi.mock('../../lib/gemini', () => ({ extractSkusFromImage: vi.fn() }));
vi.mock('pdfjs-dist/build/pdf.worker.min.mjs?url', () => ({ default: '' }));
vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));
vi.mock('../../components/BarcodeScanner', () => ({ default: () => null }));
vi.mock('../../components/printing/LabelPreview', () => ({ default: ({ size }: { size?: string }) => <span data-barcode-size={size ?? ''} /> }));
vi.mock('../../components/inventory/InventoryAvailabilityNote', () => ({ default: () => null }));
vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: any) => ({
    data: queryKey[0] === 'settings' ? INITIAL_SETTINGS : queryKey[0] === 'products' ? products : [],
    isLoading: false,
  }),
  useQueryClient: () => ({ invalidateQueries: vi.fn() }),
}));

const products = ['DA10', 'DA11'].map(sku => ({
  sku, prefix: 'DA', category: 'Δαχτυλίδι', gender: Gender.Women,
  production_type: ProductionType.InHouse, plating_type: PlatingType.None,
  weight_g: 1, recipe: [], labor: {}, selling_price: 10,
  variants: [{ suffix: 'X', description: 'Επίχρυσο', stock_qty: 0 }],
})) as Product[];
products.push({
  ...products[0], sku: 'RN36', prefix: 'RN', gender: Gender.Men,
  variants: [['PKR', 'Πατίνα - Κορνεόλη'], ['PLA', 'Πατίνα - Λάπις'], ['PQN', 'Πατίνα - Όνυχας'], ['XLA', 'Επίχρυσο - Λάπις']]
    .map(([suffix, description]) => ({ suffix, description, stock_qty: 0 })),
} as Product);

let view: ReturnType<typeof render>;
beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

type Surface = 'desktop' | 'mobile' | 'offers';
function mount(surface: Surface, skusText = '') {
  const setSkusText = vi.fn();
  const setPrintItems = vi.fn();
  view = render(surface === 'desktop'
    ? <BatchPrintPage allProducts={products} allCollections={[]} skusText={skusText} setSkusText={setSkusText} setPrintItems={setPrintItems} onPrintPhotoCatalog={vi.fn()} />
    : surface === 'mobile' ? <MobileBatchPrint />
      : <OffersPage products={products} materials={[]} collections={[]} settings={INITIAL_SETTINGS} onPrintOffer={vi.fn()} />);
  if (surface === 'offers') {
    fireEvent.click(buttons().find(button => (button.textContent ?? '').includes('Νέα προσφορά'))!);
  }
  return { setSkusText, setPrintItems };
}
const buttons = () => Array.from(view.container.querySelectorAll('button'));
const inputs = () => Array.from(view.container.querySelectorAll('input'));
const queuedQuantities = () => inputs().filter(input => input.getAttribute('aria-label')?.startsWith('Ποσότητα ')).map(input => input.value);
const skuInput = () => inputs().find(input => input.placeholder?.startsWith('Πληκτρολογήστε') || input.placeholder === 'π.χ. DA100 ή 1005...')!;
const qtyInput = () => inputs().find(input => input.type === 'number' && input.className.includes('font-black text-xl'))!;
const type = (input: HTMLInputElement, value: string) => fireEvent.change(input, { target: { value } });
/** Returns true when the handler called preventDefault. */
function press(input: HTMLInputElement, key = 'Enter', modifiers = {}) {
  return !fireEvent.keyDown(input, { key, ctrlKey: false, metaKey: false, ...modifiers });
}

describe.each<Surface>(['desktop', 'mobile', 'offers'])('%s smart entry keyboard', surface => {
  it.each(['quantity', 'sku', 'button'])('adds the entered quantity once using %s', source => {
    const { setSkusText } = mount(surface);
    type(skuInput(), 'DA10X');
    type(qtyInput(), '7');
    if (source === 'button') {
      fireEvent.click(buttons().find(button => button.className.includes('h-[58px]') || (button.textContent ?? '').includes(' Προσθήκη'))!);
    } else {
      press(source === 'quantity' ? qtyInput() : skuInput());
    }
    expect(skuInput().value).toBe('');
    expect(showToast).toHaveBeenCalledTimes(1);
    if (surface === 'desktop') {
      expect(setSkusText).toHaveBeenCalledExactlyOnceWith('DA10X 7');
      expect(qtyInput().value).toBe('1');
    } else if (surface === 'offers') {
      expect(inputs().some(input => input.type === 'number' && input.value === '7')).toBe(true);
      expect(qtyInput().value).toBe('1');
    } else {
      expect(queuedQuantities()).toEqual(['7']);
    }
  });

  it('keeps range expansion and applies the quantity to every entry', () => {
    const { setSkusText } = mount(surface);
    type(skuInput(), 'DA10X-DA11X');
    type(qtyInput(), '3');
    expect(press(qtyInput())).toBe(true);
    if (surface === 'desktop') expect(setSkusText).toHaveBeenCalledExactlyOnceWith('DA10X 3\nDA11X 3');
    else if (surface === 'offers') expect(inputs().filter(input => input.type === 'number' && input.value === '3')).toHaveLength(2);
    else expect(queuedQuantities()).toEqual(['3', '3']);
  });

  it('leaves other keys alone and preserves invalid SKU feedback', () => {
    const { setSkusText } = mount(surface);
    type(skuInput(), 'UNKNOWN');
    expect(press(qtyInput(), 'ArrowUp')).toBe(false);
    expect(showToast).not.toHaveBeenCalled();
    press(qtyInput());
    expect(skuInput().value).toBe(surface === 'offers' ? '' : 'UNKNOWN');
    expect(setSkusText).not.toHaveBeenCalled();
    expect(showToast).toHaveBeenCalledWith(expect.any(String), 'error');
  });
});

describe('desktop batch print shortcut', () => {
  it('passes an inline size and quantity to the label renderer from the text queue', () => {
    const { setPrintItems } = mount('desktop', 'DA10X-52 62\nDA11X-54 2\nDA10X-99 1');
    press(qtyInput(), 'Enter', { ctrlKey: true });
    act(() => vi.runAllTimers());
    expect(setPrintItems).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ product: products[0], size: '52', quantity: 62 }),
      expect.objectContaining({ product: products[1], size: '54', quantity: 2 }),
    ]);
  });
  it.each(['sku', 'quantity'])('preserves Ctrl/Cmd+Enter printing from %s without adding the draft', source => {
    for (const modifiers of [{ ctrlKey: true }, { metaKey: true }]) {
      const { setSkusText, setPrintItems } = mount('desktop', 'DA11X 2');
      type(skuInput(), 'DA10X');
      const prevented = press(source === 'sku' ? skuInput() : qtyInput(), 'Enter', modifiers);
      act(() => vi.runAllTimers());
      expect(prevented).toBe(true);
      expect(setSkusText).not.toHaveBeenCalled();
      expect(setPrintItems).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ product: products[1], quantity: 2 })]);
      view.unmount();
    }
  });
});

describe.each<Surface>(['desktop', 'mobile'])('%s sized smart entry', surface => {
  it('highlights the size and adds the requested quantity', () => {
    const { setSkusText } = mount(surface);
    type(skuInput(), 'DA10X-52');
    expect(view.container.querySelector('[title="Μέγεθος 52"]')!.className).toContain('text-blue-600');
    type(qtyInput(), '62');
    press(qtyInput());
    if (surface === 'desktop') expect(setSkusText).toHaveBeenCalledExactlyOnceWith('DA10X-52 62');
    else {
      type(skuInput(), 'DA10X-54');
      press(qtyInput());
      fireEvent.click(buttons().find(b => (b.textContent ?? '').includes(' Προεπισκόπηση & Εκτύπωση'))!);
      const labels = Array.from(document.body.querySelectorAll('[data-barcode-size]'));
      // One picture per label with the number of copies under it.
      expect(labels.map(label => [label.getAttribute('data-barcode-size'), label.closest('li')!.textContent]).sort())
        .toEqual([['52', '62 ετικέτες'], ['54', '1 ετικέτα']]);
    }
  });
});

describe('desktop queue', () => {
  function Host({ initial = '', setPrintItems = vi.fn() }: { initial?: string; setPrintItems?: (items: any[]) => void }) {
    const [text, setText] = React.useState(initial);
    return <BatchPrintPage allProducts={products} allCollections={[]} skusText={text} setSkusText={setText} setPrintItems={setPrintItems} onPrintPhotoCatalog={vi.fn()} />;
  }
  const labels = (prefix: string) => buttons().map(b => b.getAttribute('aria-label') || '').filter(label => label.startsWith(prefix));

  it('adds every variant of a finish, removes one with ×, undoes it and prints what is left', () => {
    const setPrintItems = vi.fn();
    view = render(<Host setPrintItems={setPrintItems} />);
    type(skuInput(), 'RN36P');
    type(qtyInput(), '2');
    press(skuInput());
    const all = ['Αφαίρεση RN36PKR', 'Αφαίρεση RN36PLA', 'Αφαίρεση RN36PQN'];
    expect(labels('Αφαίρεση RN36')).toEqual(all);

    fireEvent.click(view.getByRole('button', { name: 'Αφαίρεση RN36PLA' }));
    expect(labels('Αφαίρεση RN36')).toEqual([all[0], all[2]]);
    fireEvent.click(view.getByRole('button', { name: 'Αναίρεση' }));
    expect(labels('Αφαίρεση RN36')).toEqual(all);
    fireEvent.click(view.getByRole('button', { name: 'Αφαίρεση RN36PLA' }));

    press(skuInput(), 'Enter', { ctrlKey: true });
    act(() => vi.runAllTimers());
    expect(setPrintItems.mock.calls[0][0].map((item: any) => [item.variant.suffix, item.quantity])).toEqual([['PKR', 2], ['PQN', 2]]);
  });

  it('adds only the variant that is pressed under the field', () => {
    view = render(<Host />);
    type(skuInput(), 'RN36P');
    fireEvent.click(view.getByTitle(/^Πατίνα - Λάπις/));
    expect(labels('Αφαίρεση RN36')).toEqual(['Αφαίρεση RN36PLA']);
    expect(skuInput().value).toBe('RN36P');
  });
});

it('mobile adds every variant of a finish and removes one with ×', () => {
  mount('mobile');
  type(skuInput(), 'RN36P');
  fireEvent.click(buttons().find(button => button.textContent === ' Προσθήκη 3')!);
  expect(queuedQuantities()).toEqual(['1', '1', '1']);
  fireEvent.click(view.getByRole('button', { name: 'Αφαίρεση RN36PLA' }));
  expect(queuedQuantities()).toEqual(['1', '1']);
});
