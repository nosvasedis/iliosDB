// @vitest-environment jsdom
import React, { useState } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { context, warn } = vi.hoisted(() => ({ context: { current: {} as any }, warn: vi.fn() }));
vi.mock('../../lib/supabase', () => ({ supabase: {}, isLocalMode: true, api: {}, CLOUDFLARE_WORKER_URL: '', AUTH_KEY_SECRET: '', RETAIL_CUSTOMER_ID: 'r', RETAIL_CUSTOMER_NAME: 'Λιανική' }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: warn, confirm: vi.fn(), notify: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('../../components/PrintContext', () => ({ usePrint: () => context.current }));
vi.mock('../../components/OrderInvoiceView', () => ({ default: ({ order }: any) => <p>order {order.id}</p> }));
vi.mock('../../components/OfferPrintView', () => ({ default: ({ offer }: any) => <p>offer {offer.id}</p> }));
vi.mock('../../components/BarcodeView', async (importOriginal) => {
  const { default: BarcodeView } = await importOriginal<typeof import('../../components/BarcodeView')>();
  return { default: (props: React.ComponentProps<typeof BarcodeView>) => props.format !== 'simple'
    ? <BarcodeView {...props} /> : <p>label {props.product.sku}</p> };
});
vi.mock('../../components/ProformaPrintView', () => ({ default: ({ document }: any) => <p>proforma {document.id}</p> }));
vi.mock('../../components/LegalDocumentPrintView', () => ({ default: ({ document }: any) => <p data-legal-print-pagination-ready={String(!document.stillPaginating)}>legal {document.id}</p> }));
import LabelPreview from '../../components/printing/LabelPreview';
import { INITIAL_SETTINGS } from '../../constants';
import { PrintManager } from '../../components/PrintManager';
import LegalOnlyPrintManager from '../../components/LegalOnlyPrintManager';
import { PRINT_PRINTER_TOP_SAFE_INSET } from '../../utils/printPageStyles';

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
let lastHtml: string;
beforeEach(() => {
  warn.mockClear();
  vi.useFakeTimers();
  document.title = 'iliosDB';
  printed = [];
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.useRealTimers(); });
// Execute the actual iframe script with a stub print dialog; jsdom does not implement window.print.
function mount(node: React.ReactElement, { slowFrame = false, failFirst = false, brokenImage = '' } = {}) {
  const view = render(node);
  const dialogs: string[] = [];
  let loaded = () => {};
  const watchFrame = () => {
    const element = view.container.querySelector('iframe')!;
    const target = element.contentWindow!;
    const frame = target.document;
    frame.write = (...text: string[]) => {
      const html = lastHtml = text.join('');
      const content = [...html.matchAll(/<p[^>]*>([^<]*)<\/p>/g)].map(match => match[1]).join(' + ');
      // Model the copied retail images and their load result in jsdom (no image decoder).
      const parsed = new DOMParser().parseFromString(html, 'text/html');
      const images = Array.from(parsed.querySelectorAll<HTMLImageElement>('img[data-retail-print-sku]'));
      if (images.length) {
        const htmlEl = frame.appendChild(frame.createElement('html'));
        htmlEl.appendChild(frame.createElement('body')).append(...images);
      }
      for (const img of images) {
        Object.defineProperty(img, 'complete', { value: true });
        Object.defineProperty(img, 'naturalWidth', { value: img.dataset.retailPrintSku === brokenImage ? 0 : 624 });
      }
      const payload = [...(content ? [content] : []), ...images.map(img => img.dataset.retailPrintSku)].join(' + ');
      printed.push(payload);
      const record = () => {
        if (failFirst) { failFirst = false; throw new Error('dialog unavailable'); }
        dialogs.push(payload);
      };
      target.focus = () => {};
      target.print = record;
      const win = { onload: () => {}, focus: () => {}, print: record, frameElement: element };
      const script = html.match(/<script>([\s\S]*?)<\/script>/)![1];
      new Function('window', 'document', 'setTimeout', script)(win, document.implementation.createHTMLDocument(), setTimeout);
      loaded = () => win.onload();
      if (!slowFrame) loaded();
    };
  };
  watchFrame();
  return { dialogs, load: () => loaded(), currentLoad: () => loaded, watchFrame };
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
  await wait(1500); // 800ms preparation and 500ms before window.print()
  await change(() => set.setPrintItems(item('B')));
  await wait(1500); // 800ms preparation and 500ms before window.print()
  await change(() => set.setOrderToPrint({ id: 'C', customer_name: 'C' }));
  await wait(1500); // 800ms preparation and 500ms before window.print()
  await wait(60_000);
  expect(printed).toEqual(['label A', 'label B', 'order C']);
  expect(state.printItems).toEqual([]);
});

const label = (sku: string) => [{ product: { sku }, quantity: 1, format: 'simple' }];

it('hands off every fallback batch once, in order, even during preparation', async () => {
  const { dialogs } = mount(<React.StrictMode><Host /></React.StrictMode>);
  await change(() => set.setPrintItems(label('A')));
  await wait(210);
  await change(() => set.setPrintItems(label('B')));
  await wait(210);
  // A distinct request for the same SKU must not be deduplicated.
  await change(() => set.setPrintItems(label('A')));
  expect(printed).toEqual([]);
  for (let i = 0; i < 6; i++) await wait(1000);
  await focus();
  await wait(31_000);
  expect(printed).toEqual(['label A', 'label B', 'label A']);
  expect(dialogs).toEqual(printed);
  expect(state.printItems).toEqual([]);
  expect(document.title).toBe('iliosDB');
});

it('keeps waiting labels separate from a document that interrupts their preparation', async () => {
  mount(<Host />);
  await change(() => set.setPrintItems(label('A')));
  await wait(300);
  await change(() => set.setOrderToPrint({ id: 'C', customer_name: 'C' }));
  await wait(100);
  await change(() => set.setPrintItems(label('B')));
  await wait(1000);
  expect(printed).toEqual(['order C']);
  await wait(500);
  await focus(); // returning from the document must not clear either waiting label
  for (let i = 0; i < 4; i++) await wait(1000);
  await focus();
  await wait(31_000);
  expect(printed).toEqual(['order C', 'label A', 'label B']);
  expect(state.orderToPrint).toBeNull();
  expect(document.title).toBe('iliosDB');
});

it('does not replace a slow-loading label frame before the print dialog is invoked', async () => {
  const { dialogs, load } = mount(<Host />, { slowFrame: true });
  await change(() => set.setPrintItems(label('A')));
  await wait(1000);
  await change(() => set.setPrintItems(label('B')));
  await focus();
  await wait(35_000); // even the older run cleanup cannot advance the frame
  expect(printed).toEqual(['label A']);
  expect(dialogs).toEqual([]);
  await change(load);
  await wait(500);
  await wait(1000);
  expect(printed).toEqual(['label A', 'label B']);
  await change(load);
  await wait(500);
  expect(dialogs).toEqual(printed);
});

it('abandons an unresponsive frame with a warning and ignores its late callback', async () => {
  const { dialogs, load, currentLoad } = mount(<Host />, { slowFrame: true });
  await change(() => set.setPrintItems(label('A')));
  await wait(1000);
  const oldLoad = currentLoad();
  await change(() => set.setPrintItems(label('B')));
  await wait(61_000);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('A'), 'warning');
  await wait(1000);
  await change(oldLoad);
  await wait(500);
  expect(dialogs).toEqual([]);
  await change(load);
  await wait(500);
  expect(dialogs).toEqual(['label B']);
});

it('preserves the next batch without retrying when the system print dialog throws', async () => {
  const { dialogs } = mount(<Host />, { failFirst: true });
  await change(() => set.setPrintItems(label('A')));
  await change(() => set.setPrintItems(label('B')));
  for (let i = 0; i < 4; i++) await wait(1000);
  expect(dialogs).toEqual(['label B']);
  expect(printed).toEqual(['label A', 'label B']);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('A'), 'warning');
});

it('never replays an interrupted frame when data and the iframe are remounted', async () => {
  const { dialogs, load, watchFrame } = mount(<Host />, { slowFrame: true });
  await change(() => set.setPrintItems(label('A')));
  await wait(1000);
  await change(() => set.setPrintItems(label('B')));
  await change(() => set.setSettings(null));
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('A'), 'warning');
  await change(() => set.setSettings({}));
  watchFrame();
  await wait(1000);
  await change(load);
  await wait(500);
  expect(dialogs).toEqual(['label B']);
  expect(printed).toEqual(['label A', 'label B']);
});

const retail = (sku: string, override?: string) => ({
  product: { sku }, quantity: 1, format: 'retail', labelOverrides: override ? { displaySku: override } : undefined,
});
function canvasForLabels() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillRect: () => {}, fillText: () => {}, translate: () => {}, putImageData: () => {},
    getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    measureText: (s: string) => ({ width: s.length * 8, actualBoundingBoxAscent: 10 }),
  } as any);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,fixture');
}

it.each([
  ['oversized QR', retail('R'.repeat(100)), 'R'.repeat(100)],
  ['oversized display text', retail('QA004', 'W'.repeat(80)), 'QA004'],
  ['missing code', retail(''), ''],
] as const)('rejects the whole mixed batch before iframe write for %s; next job and corrected retry print once', async (_, bad, code) => {
  canvasForLabels();
  const { dialogs } = mount(<React.StrictMode><Host /></React.StrictMode>);
  await change(() => set.setPrintItems([retail('QA001'), bad]));
  await change(() => set.setPrintItems(label('NEXT')));
  await wait(850);
  expect(printed).toEqual([]);
  expect(dialogs).toEqual([]);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('Δεν στάλθηκε καμία ετικέτα'), 'warning');
  if (code) expect(warn.mock.calls[0][0]).toContain(code);
  await wait(1500);
  await change(() => set.setPrintItems([{ ...retail('QA001'), quantity: 2 }, retail('QA004')]));
  await wait(1500);
  await focus();
  await wait(65_000);
  expect(dialogs).toEqual(['label NEXT', 'QA001 + QA001 + QA004']);
  expect(printed).toEqual(dialogs);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('does not open a dialog for a retail image lost during iframe load, nor replay it after timeout', async () => {
  canvasForLabels();
  const { dialogs } = mount(<Host />, { brokenImage: 'QA002' });
  await change(() => set.setPrintItems([retail('QA001'), retail('QA002')]));
  await wait(1400); // No handoff: the title must not be left waiting for a focus/timeout.
  expect(document.title).toBe('iliosDB');
  await change(() => set.setPrintItems(label('NEXT')));
  for (let i = 0; i < 4; i++) await wait(1000);
  await wait(65_000);
  expect(printed).toEqual(['QA001 + QA002', 'label NEXT']);
  expect(dialogs).toEqual(['label NEXT']);
  expect(warn).toHaveBeenCalledExactlyOnceWith(expect.stringContaining('QA002'), 'warning');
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

describe.each([{ manager: 'full app', legalOnly: false }, { manager: 'legal pages', legalOnly: true }])('legal documents from the $manager', ({ legalOnly }) => {
  const legal = (extra = {}) => ({ document: { id: 'LEGAL-01', stillPaginating: false, ...extra }, lines: [] });

  it('are measured off-screen, where the browser still lays them out', async () => {
    const { container } = render(<Host legalOnly={legalOnly} />);
    const sheet = container.querySelector<HTMLElement>('.print-view')!;
    expect(sheet.style.display).not.toBe('none');
    expect(sheet.style.visibility).toBe('hidden');
    expect(parseInt(sheet.style.left, 10)).toBeLessThan(-10_000);
  });

  it('print only after their pages are ready, and never half-paginated', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    mount(<Host legalOnly={legalOnly} />);
    await change(() => set.setLegalDocumentToPrint(legal({ stillPaginating: true })));
    await wait(3000);
    expect(printed).toEqual([]);
    await change(() => set.setLegalDocumentToPrint(legal()));
    await wait(1000);
    expect(printed).toEqual(['legal LEGAL-01']);

    await change(() => set.setLegalDocumentToPrint(legal({ id: 'LEGAL-02', stillPaginating: true })));
    await wait(10_000);
    expect(printed).toEqual(['legal LEGAL-01']);
    expect(state.legalDocumentToPrint).toBeNull();
  });

  it('fill A4 sheets without margins, while other documents keep the page margin', async () => {
    mount(<Host legalOnly={legalOnly} />);
    await change(() => set.setLegalDocumentToPrint(legal()));
    await wait(1000);
    expect(lastHtml).toMatch(/@page\s*\{\s*size: A4; margin: 0 !important;/);
    expect(lastHtml).not.toContain(PRINT_PRINTER_TOP_SAFE_INSET);
    await focus();
    await change(() => set.setProformaToPrint({ document: { id: 'PROFORMA-1' }, lines: [] }));
    await wait(1500);
    expect(printed.at(-1)).toBe('proforma PROFORMA-1');
    expect(lastHtml).toContain(PRINT_PRINTER_TOP_SAFE_INSET);
  });
});

it('ships the bank logo of the legal documents as a real WebP image', () => {
  const logo = readFileSync('public/nbg-logo-black.webp');
  expect([logo.subarray(0, 4), logo.subarray(8, 12)].map(String)).toEqual(['RIFF', 'WEBP']);
});

it('shows the same standard label as the actual browser handoff without starting a print from the preview', async () => {
  canvasForLabels();
  const settings = { ...INITIAL_SETTINGS, barcode_width_mm: 56, barcode_height_mm: 24 };
  const sku = 'RN150';
  const item = { product: { sku, prefix: 'RN', selling_price: 32 }, variant: { suffix: 'P', description: 'Πατίνα' },
    format: 'standard' as const, size: '53', showPrice: true, priceTier: 'wholesale' as const,
    codifiedPrice: true, labelOverrides: { displaySku: 'ΔΕΙΓΜΑ', price: '140309' }, quantity: 1 };
  const { dialogs } = mount(<><Host /><LabelPreview {...item as any} settings={settings} /></>);
  expect(document.querySelector('svg[data-label-preview=standard] image')).not.toBeNull();
  expect(document.querySelector('[data-browser-label-preview] .label-container')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Προεπισκόπηση μέσω browser' }));
  await change(() => {});
  const preview = document.querySelector<HTMLElement>('[data-browser-label-preview] .label-container')!;
  expect(preview.style.width).toBe('56mm');
  expect(preview.style.height).toBe('24mm');
  expect(preview.textContent).toContain('ΔΕΙΓΜΑ');
  expect(preview.textContent).toContain('140309');
  expect(preview.textContent).toContain('No53');
  const qr = preview.querySelector('img')?.src;
  expect(qr).toMatch(/^data:image\/svg\+xml/);
  expect(dialogs).toEqual([]);
  await change(() => set.setSettings(settings));
  await change(() => set.setPrintItems([item]));
  await wait(1500);
  expect(dialogs).toHaveLength(1);
  const handedOff = new DOMParser().parseFromString(lastHtml, 'text/html').querySelector('.label-container');
  expect(handedOff?.outerHTML).toBe(preview.outerHTML);
  fireEvent.click(screen.getByRole('button', { name: 'Προεπισκόπηση μέσω browser' }));
  expect(document.querySelector('[data-browser-label-preview] .label-container')).toBeNull();
  expect(dialogs).toHaveLength(1);
});
