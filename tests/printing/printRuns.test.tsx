// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { context } = vi.hoisted(() => ({ context: { current: {} as any } }));
vi.mock('../../lib/supabase', () => ({ supabase: {}, isLocalMode: true, api: {}, CLOUDFLARE_WORKER_URL: '', AUTH_KEY_SECRET: '', RETAIL_CUSTOMER_ID: 'r', RETAIL_CUSTOMER_NAME: 'Λιανική' }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn(), notify: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('../../components/PrintContext', () => ({ usePrint: () => context.current }));
vi.mock('../../components/OrderInvoiceView', () => ({ default: ({ order }: any) => <p>order {order.id}</p> }));
vi.mock('../../components/OfferPrintView', () => ({ default: ({ offer }: any) => <p>offer {offer.id}</p> }));
vi.mock('../../components/BarcodeView', () => ({ default: ({ product }: any) => <p>label {product.sku}</p> }));
vi.mock('../../components/ProformaPrintView', () => ({ default: ({ document }: any) => <p>proforma {document.id}</p> }));
vi.mock('../../components/LegalDocumentPrintView', () => ({ default: ({ document }: any) => <p data-legal-print-pagination-ready="true">legal {document.id}</p> }));
import { PrintManager } from '../../components/PrintManager';
import LegalOnlyPrintManager from '../../components/LegalOnlyPrintManager';

const names = ['OrderToPrint', 'OrdersToPrint', 'RemainingOrderToPrint', 'ShipmentToPrint', 'ShipmentsToPrint', 'OfferToPrint', 'SupplierOrderToPrint', 'AggregatedPrintData', 'PreparationPrintData', 'TechnicianPrintData', 'AssemblyPrintData', 'PriceListPrintData', 'AnalyticsPrintData', 'SkuSalesPrintData', 'OrderAnalyticsData', 'PhotoCatalogPrintData', 'StageBatchPrintData', 'LegalDocumentToPrint', 'ProformaToPrint'];
let set: Record<string, (value: any) => void>;
let state: Record<string, any>;
function Host({ legalOnly }: { legalOnly?: boolean }) {
  const [settings, setSettings] = useState<any>({});
  const [printItems, setPrintItems] = useState<any[]>([]);
  state = { printItems }; set = { setSettings, setPrintItems };
  for (const name of names) {
    // The list is constant, so the order of hooks is too.
    const [value, setter] = useState<any>(null);
    state[name[0].toLowerCase() + name.slice(1)] = value; set[`set${name}`] = setter;
  }
  context.current = { ...state, ...set };
  return legalOnly ? <LegalOnlyPrintManager /> : <PrintManager {...({ ...state, ...set, settings, products: [], materials: [], molds: [] } as any)} />;
}

let printed: string[];
beforeEach(() => {
  vi.useFakeTimers();
  document.title = 'iliosDB';
  printed = [];
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
/** What reaches the hidden print frame is what the browser prints. */
function mount(node: React.ReactElement) {
  const view = render(node);
  const frame = view.container.querySelector('iframe')!.contentWindow!.document;
  frame.write = (...text: string[]) => {
    printed.push([...text.join('').matchAll(/<p[^>]*>([^<]*)<\/p>/g)].map(match => match[1]).join(' + '));
  };
}
const wait = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const focus = () => act(async () => { window.dispatchEvent(new Event('focus')); });
const change = (run: () => void) => act(async () => run());

it('a late end of an earlier print neither cancels nor repeats the newer one', async () => {
  mount(<Host />);
  await change(() => set.setOrderToPrint({ id: 'A', customer_name: 'A' }));
  await wait(1000);
  await wait(28_500);
  await change(() => set.setOfferToPrint({ id: 'B', customer_name: 'B' }));
  await wait(1000); // the 30 seconds of the first one run out in here
  await wait(5000);
  expect(printed).toEqual(['order A', 'offer B']);
  expect(state.orderToPrint).toBeNull();
  expect(state.offerToPrint).toMatchObject({ id: 'B' });
  await focus();
  await wait(40_000);
  expect(state.offerToPrint).toBeNull();
  expect(printed).toHaveLength(2);
  expect(document.title).toBe('iliosDB');
});

it('returning to the window while the next print is being prepared keeps it', async () => {
  mount(<React.StrictMode><Host /></React.StrictMode>);
  await change(() => set.setOrderToPrint({ id: 'A', customer_name: 'A' }));
  await wait(1000);
  await change(() => set.setOrderToPrint({ id: 'B', customer_name: 'B' }));
  await wait(400);
  await focus();
  await wait(1000);
  expect(printed).toEqual(['order A', 'order B']);
  expect(state.orderToPrint).toMatchObject({ id: 'B' });
});

it('refreshed settings do not print the same thing again, but the user can', async () => {
  mount(<Host />);
  const order = { id: 'A', customer_name: 'A' };
  await change(() => set.setOrderToPrint(order));
  await wait(1000);
  await change(() => set.setSettings({}));
  await wait(2000);
  expect(printed).toEqual(['order A']);
  await focus();
  await change(() => set.setOrderToPrint(order));
  await wait(1000);
  expect(printed).toEqual(['order A', 'order A']);
});

it('browser labels follow one another and survive a document print', async () => {
  mount(<Host />);
  const item = (sku: string) => [{ product: { sku }, quantity: 1, format: 'simple' }];
  await change(() => set.setPrintItems(item('A')));
  await wait(1000);
  await change(() => set.setPrintItems(item('B')));
  await wait(1000);
  await change(() => set.setOrderToPrint({ id: 'C', customer_name: 'C' }));
  await wait(1000);
  await wait(60_000);
  expect(printed).toEqual(['label A', 'label B', 'order C']);
  expect(state.printItems).toEqual([]);
});

it('protects legal documents in inspection mode as well', async () => {
  mount(<Host legalOnly />);
  const doc = (id: string) => ({ document: { id }, lines: [] });
  await change(() => set.setLegalDocumentToPrint(doc('A')));
  await wait(29_500);
  await change(() => set.setProformaToPrint(doc('B')));
  await wait(3000);
  expect(printed).toEqual(['legal A', 'proforma B']);
  expect(state.proformaToPrint).toMatchObject({ document: { id: 'B' } });
});
