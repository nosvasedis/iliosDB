// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gender, PlatingType, ProductionType, type LegalDocument, type Product } from '../../types';
import type { LegalCatalogItem } from '../../features/inspection/types';
import { DEFAULT_LEGAL_SETTINGS, toAthensIsoDate } from '../../utils/legalDocuments';
import { sbzFixture } from './sbzFixture';

const mocks = vi.hoisted(() => ({
  loadLegalCatalog: vi.fn(), mutateAsync: vi.fn(), showToast: vi.fn(), confirm: vi.fn(),
  getDocumentLines: vi.fn(), legalDocuments: vi.fn(), legalSettings: vi.fn(), sbzStatus: vi.fn(), submitDocument: vi.fn(), saveSettings: vi.fn(), saveEnvironment: vi.fn(),
  profile: { id: 'owner', role: 'admin', full_name: 'Owner', is_approved: true },
  emptyQuery: { data: [], isLoading: false, isError: false, isPending: false, refetch: vi.fn() },
  pickerProps: vi.fn(),
}));
vi.mock('../../lib/supabase', () => ({ api: { getLegalDocumentLines: mocks.getDocumentLines }, supabase: {}, isLocalMode: false }));
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ profile: mocks.profile }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: mocks.showToast, confirm: mocks.confirm }) }));
vi.mock('../../features/inspection/repository', () => ({ loadLegalCatalog: mocks.loadLegalCatalog, loadInspectionSnapshot: vi.fn() }));
vi.mock('../../hooks/api/useOrders', () => ({
  useOrdersWithItems: () => mocks.emptyQuery, useCustomers: () => mocks.emptyQuery,
  useAllShipments: () => mocks.emptyQuery, useAllShipmentItems: () => mocks.emptyQuery,
}));
vi.mock('../../hooks/api/useSellers', () => ({ useSellers: () => mocks.emptyQuery }));
vi.mock('../../hooks/api/useSuppliers', () => ({ useSuppliers: () => mocks.emptyQuery }));
vi.mock('../../hooks/api/useLegalDocuments', async (importOriginal) => {
  const original = await importOriginal<Record<string, unknown>>();
  const result = { ...mocks.emptyQuery, mutateAsync: mocks.mutateAsync };
  return {
    ...Object.fromEntries(Object.keys(original).map((name) => [name, () => result])),
    useLegalDocuments: () => ({ ...mocks.emptyQuery, data: mocks.legalDocuments() }),
    useLegalSettings: () => ({ data: mocks.legalSettings() }),
    useSubmitLegalDocument: () => ({ ...mocks.emptyQuery, mutateAsync: mocks.submitDocument }),
    useSaveLegalSettings: () => ({ ...mocks.emptyQuery, mutateAsync: mocks.saveSettings }),
    useSaveLegalEnvironment: () => ({ ...mocks.emptyQuery, mutateAsync: mocks.saveEnvironment }),
    useAadeCredentialStatus: () => ({ data: undefined }),
  };
});
vi.mock('../../components/legal/SbzSettings', () => ({ default: () => null, useSbzStatus: () => ({ data: mocks.sbzStatus() }) }));
vi.mock('../../components/legal/SkuProductPicker', () => ({ default: (props: any) => { mocks.pickerProps(props); return <div data-testid="sku-picker" />; } }));
import LegalDocumentsPage from '../../components/LegalDocumentsPage';
import { legalCatalogProducts } from '../../features/inspection/catalog';

const item: LegalCatalogItem = {
  sku: 'RN001', prefix: 'RN', category: 'Δαχτυλίδι', description: 'Δαχτυλίδι δοκιμής', image_url: null,
  gender: Gender.Unisex, plating_type: PlatingType.None, production_type: ProductionType.InHouse,
  is_component: false, skip_casting: false, weight_g: 5, secondary_weight_g: null,
  active_price: 50, selling_price: 100, selling_price_manual_override: false,
  resolved_invoice_weight: { value: 9, source: 'automatic', missingItems: [] },
  variants: [{ suffix: 'H', description: 'Επιπλατινωμένο', active_price: 55, selling_price: 120, selling_price_manual_override: false }],
};
const catalog = (saved = false) => ({ version: 1, items: [item], fetchedAt: '2026-10-14T10:00:00Z', saved });
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function rejectedDelivery() {
  const { document, lines } = sbzFixture();
  const issueDate = toAthensIsoDate(new Date());
  const rejected: LegalDocument = {
    ...document, document_kind: 'delivery_note', aade_document_type: '9.3', status: 'failed', provider_state: 'rejected',
    last_error: 'Παλιά απόρριψη', issue_date: issueDate,
    delivery: { dispatch_date: issueDate, dispatch_time: '12:00', move_purpose: 1, dispatch_method: 'Ίδια μέσα',
      loading_address: document.issuer.address, delivery_address: document.counterpart.address, vehicle_number: 'ABC123' },
  };
  return { document, lines, rejected };
}

describe('legal document page catalog loading', () => {
  let client: QueryClient;
  let view: ReturnType<typeof render> | undefined;
  const page = (props: Partial<React.ComponentProps<typeof LegalDocumentsPage>> = {}) => (
    <QueryClientProvider client={client}><LegalDocumentsPage products={[]} onPrintLegalDocument={() => {}} {...props} /></QueryClientProvider>
  );
  const text = () => view!.container.textContent ?? '';
  const button = (label: string) => Array.from(view!.container.querySelectorAll('button')).find((node) =>
    (node.textContent ?? '').includes(label),
  )!;
  const click = (label: string) => settle(() => { fireEvent.click(button(label)); });
  async function settle(run: () => void | Promise<void>) {
    await act(async () => { await run(); await vi.advanceTimersByTimeAsync(5); });
  }
  async function mount(props: Parameters<typeof page>[0] = {}) {
    await settle(() => { view = render(page(props)); });
    // React 19 starts the catalog query in a later effect flush; let it settle.
    await settle(() => {});
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    mocks.loadLegalCatalog.mockReset();
    mocks.mutateAsync.mockRejectedValue(new Error('This render test must not issue or save a document'));
    mocks.confirm.mockReset();
    mocks.getDocumentLines.mockReset();
    mocks.legalDocuments.mockReset().mockReturnValue(mocks.emptyQuery.data);
    mocks.legalSettings.mockReset();
    mocks.sbzStatus.mockReset();
    mocks.submitDocument.mockReset();
    mocks.saveSettings.mockReset().mockResolvedValue(undefined);
    mocks.saveEnvironment.mockReset().mockResolvedValue(undefined);
    client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
    localStorage.clear();
    sessionStorage.clear();
  });
  afterEach(async () => {
    cleanup();
    view = undefined;
    client.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('opens at once and composes only with prices the server has confirmed', async () => {
    const response = deferred<ReturnType<typeof catalog>>();
    mocks.loadLegalCatalog.mockReturnValue(response.promise);
    // The price the app holds is old: it must never reach the document.
    await mount({ products: legalCatalogProducts([{ ...item, selling_price: 1 }]) });
    expect(text()).toContain('Δημιουργία βήμα προς βήμα');
    expect(text()).not.toContain('κατάλογο');
    await click('Πελάτης');
    await click('Έναρξη καταχώρισης');
    expect(button('Ετοιμάζεται').disabled).toBe(true);
    expect(view!.queryByTestId('sku-picker')).toBeNull();
    await settle(() => { response.resolve(catalog()); });
    expect(view!.queryByTestId('sku-picker')).not.toBeNull();
    expect(mocks.loadLegalCatalog).toHaveBeenCalledTimes(1);
    expect(mocks.pickerProps.mock.calls.at(-1)![0].products.find((product: Product) => product.sku === item.sku)).toMatchObject({
      selling_price: 100, resolved_invoice_weight: { value: 9 }, variants: [{ suffix: 'H', selling_price: 120 }],
    });
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('keeps an open draft on screen when a later refresh fails', async () => {
    mocks.loadLegalCatalog.mockResolvedValueOnce(catalog()).mockResolvedValue(catalog(true));
    await mount();
    await click('Πελάτης');
    await click('Έναρξη καταχώρισης');
    await settle(async () => { await client.invalidateQueries({ queryKey: ['legal_catalog'] }); });
    expect(mocks.loadLegalCatalog.mock.calls.length).toBeGreaterThan(1);
    expect(view!.queryByTestId('sku-picker')).not.toBeNull();
    expect(client.getQueryData<{ saved: boolean }>(['legal_catalog', 'owner'])?.saved).toBe(false);
  });

  it('shows field-level checks and keeps issuing locked until they pass', async () => {
    client.setQueryData(['legal_catalog', 'owner'], catalog());
    mocks.loadLegalCatalog.mockResolvedValue(catalog());
    await mount();
    await click('Πελάτης');
    await click('Έναρξη καταχώρισης');
    // Inline under the ΑΦΜ input, not only in the final list.
    const vatField = view!.container.querySelector('[data-legal-field="counterpart.vat_number"]');
    expect(vatField?.textContent).toContain('Ο πελάτης χρειάζεται έγκυρο ΑΦΜ');
    const issueButtons = Array.from(view!.container.querySelectorAll('button')).filter((node) => (node.textContent ?? '').includes('Έκδοση μέσω SBZ'));
    expect(issueButtons.length).toBeGreaterThan(0);
    expect(issueButtons.every((node) => (node as HTMLButtonElement).disabled)).toBe(true);
    expect(text()).toContain('Έλεγχος & έκδοση');
    // Goods invoices start as invoice + delivery note, courier first.
    await settle(() => { fireEvent.click(view!.getByRole('tab', { name: /Διακίνηση/ })); });
    expect(view!.getByRole('radio', { name: /Courier/ }).getAttribute('aria-checked')).toBe('true');
    expect(text()).toContain('Προσθήκη ACS');
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('renders immediately with a prefetched catalog', async () => {
    client.setQueryData(['legal_catalog', 'owner'], catalog());
    mocks.loadLegalCatalog.mockResolvedValue(catalog());
    await mount();
    expect(text()).toContain('Δημιουργία βήμα προς βήμα');
    expect(text()).not.toContain('Ανανέωση καταλόγου');
  });

  it('shows the accepted SBZ result as soon as a retry succeeds, with the old rejection still in the archive', async () => {
    const { document, lines, rejected } = rejectedDelivery();
    const response = deferred<LegalDocument>();
    mocks.loadLegalCatalog.mockResolvedValue(catalog());
    mocks.legalDocuments.mockReturnValue([rejected]);
    mocks.legalSettings.mockReturnValue({ ...DEFAULT_LEGAL_SETTINGS, issuer: document.issuer });
    mocks.getDocumentLines.mockResolvedValue(lines);
    mocks.sbzStatus.mockReturnValue({ dev: { ready: true } });
    mocks.confirm.mockResolvedValue(true);
    mocks.mutateAsync.mockResolvedValue(rejected);
    mocks.submitDocument.mockReturnValue(response.promise);

    await mount();
    await click(document.counterpart.name!);
    await click('Νέα αποστολή μέσω SBZ');
    // Final check dialog, shaped by the document type.
    expect(text()).toContain('Οριστική έκδοση');
    const issueButton = Array.from(view!.getByRole('dialog').querySelectorAll('button')).find((node) => /^Έκδοση/.test((node.textContent ?? '').trim()))!;
    await settle(() => { fireEvent.click(issueButton); });
    expect(text()).toContain('Αποστολή στον πάροχο');
    expect(text()).not.toContain('Παλιά απόρριψη');
    expect(mocks.submitDocument).toHaveBeenCalledTimes(1);

    await settle(() => response.resolve({
      ...rejected, status: 'issued', provider_state: 'accepted', last_error: null,
      aade_mark: '4000000000123', updated_at: '2026-11-19T09:00:00Z',
    }));

    expect(text()).toContain('Αποδεκτό από τη myDATA');
    expect(text()).toContain('4000000000123');
    expect(text()).not.toContain('Ο πάροχος δεν δέχθηκε το παραστατικό');
    expect(text()).not.toContain('Παλιά απόρριψη');
  });

  it('switches the issuing environment only after a confirmation, and saves it on its own', async () => {
    client.setQueryData(['legal_catalog', 'owner'], catalog());
    mocks.loadLegalCatalog.mockResolvedValue(catalog());
    mocks.legalSettings.mockReturnValue({ ...DEFAULT_LEGAL_SETTINGS, environment: 'dev' });
    await mount();
    await settle(() => { fireEvent.click(view!.getByRole('button', { name: 'Ρυθμίσεις' })); });
    const production = () => view!.getByRole('radio', { name: /Παραγωγή/ });

    mocks.confirm.mockResolvedValueOnce(false);
    await settle(() => { fireEvent.click(production()); });
    expect(mocks.confirm).toHaveBeenLastCalledWith(expect.objectContaining({ isDestructive: true }));
    expect(mocks.saveEnvironment).not.toHaveBeenCalled();

    mocks.confirm.mockResolvedValueOnce(true);
    await settle(() => { fireEvent.click(production()); });
    expect(mocks.saveEnvironment.mock.calls).toEqual([['prod']]);
    expect(mocks.saveSettings).not.toHaveBeenCalled();

    // The server still says «dev»: the general form must send that, not what the screen last chose.
    await click('Αποθήκευση ρυθμίσεων');
    expect(mocks.saveSettings).toHaveBeenCalledTimes(1);
    expect(mocks.saveSettings.mock.calls[0][0].environment).toBe('dev');
  });

  it('sends nothing to the provider while the connection of the chosen environment is not ready', async () => {
    const { document, lines, rejected } = rejectedDelivery();
    mocks.loadLegalCatalog.mockResolvedValue(catalog());
    mocks.legalDocuments.mockReturnValue([rejected]);
    mocks.legalSettings.mockReturnValue({ ...DEFAULT_LEGAL_SETTINGS, issuer: document.issuer, environment: 'dev' });
    mocks.getDocumentLines.mockResolvedValue(lines);
    mocks.sbzStatus.mockReturnValue({ dev: { ready: false }, prod: { ready: true } });
    mocks.confirm.mockResolvedValue(true);
    await mount();
    await click(document.counterpart.name!);
    await click('Νέα αποστολή μέσω SBZ');
    const dialog = view!.queryByRole('dialog');
    const issue = dialog && Array.from(dialog.querySelectorAll('button')).find((node) => /^Έκδοση/.test((node.textContent ?? '').trim()));
    if (issue) await settle(() => { fireEvent.click(issue); });
    expect(mocks.submitDocument).not.toHaveBeenCalled();
    expect(mocks.showToast).toHaveBeenCalledWith(expect.stringContaining('Η σύνδεση SBZ χρειάζεται ρύθμιση'), 'warning');
  });

  it('says so when the server fails, and one press tries again', async () => {
    const retry = deferred<ReturnType<typeof catalog>>();
    mocks.loadLegalCatalog.mockRejectedValueOnce(new Error('server unavailable')).mockReturnValue(retry.promise);
    await mount();
    expect(text()).toContain('δεν έδωσε τις τρέχουσες τιμές');
    expect(text()).toContain('Δημιουργία βήμα προς βήμα');
    await click('Νέα προσπάθεια');
    expect(text()).not.toContain('δεν έδωσε τις τρέχουσες τιμές');
    await settle(() => vi.advanceTimersByTimeAsync(8_000).then(() => undefined));
    expect(mocks.loadLegalCatalog).toHaveBeenCalledTimes(2);
    await settle(() => { retry.resolve(catalog()); });
    expect(text()).not.toContain('δεν έδωσε τις τρέχουσες τιμές');
  });

  it.each(['default', 'inspection'] as const)('never composes from a saved catalog and recovers by itself in %s mode', async (presentation) => {
    mocks.loadLegalCatalog.mockResolvedValueOnce(catalog(true)).mockResolvedValueOnce(catalog(true)).mockResolvedValue(catalog());
    await mount({ presentation, products: legalCatalogProducts([item]) });
    expect(text()).toContain('δεν έδωσε τις τρέχουσες τιμές');
    await click('Πελάτης');
    await click('Έναρξη καταχώρισης');
    expect(view!.queryByTestId('sku-picker')).toBeNull();
    expect(mocks.showToast).toHaveBeenCalledWith(expect.stringContaining('δεν απάντησε'), 'error');
    await settle(() => vi.advanceTimersByTimeAsync(8_000).then(() => undefined));
    expect(text()).not.toContain('δεν έδωσε τις τρέχουσες τιμές');
    await click('Έναρξη καταχώρισης');
    expect(view!.queryByTestId('sku-picker')).not.toBeNull();
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });

  it('does not compose offline and resumes when the connection returns', async () => {
    mocks.loadLegalCatalog.mockResolvedValueOnce(catalog(true)).mockResolvedValue(catalog());
    const online = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    await mount({ presentation: 'inspection' });
    await settle(() => { window.dispatchEvent(new Event('offline')); });
    expect(text()).toContain('Χωρίς σύνδεση');
    await click('Πελάτης');
    expect(button('Έναρξη καταχώρισης').disabled).toBe(true);
    await settle(() => vi.advanceTimersByTimeAsync(8_000).then(() => undefined));
    expect(mocks.loadLegalCatalog).toHaveBeenCalledTimes(1);

    await settle(() => {
      online.mockReturnValue(true);
      window.dispatchEvent(new Event('online'));
    });
    expect(text()).not.toContain('Χωρίς σύνδεση');
    expect(button('Έναρξη καταχώρισης').disabled).toBe(false);
    expect(mocks.loadLegalCatalog).toHaveBeenCalledTimes(2);
    expect(mocks.mutateAsync).not.toHaveBeenCalled();
  });
});
