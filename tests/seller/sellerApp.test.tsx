// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SellerApp from '../../components/seller/SellerApp';
import { UIProvider } from '../../components/UIProvider';
import { Gender, OrderStatus, ProductionType } from '../../types';

const data = vi.hoisted(() => ({ catalog: null as any, orders: [] as any[], customers: [] as any[] }));

vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ user: { id: 's1', email: 's@x.gr' }, profile: { id: 's1', full_name: 'Άννα', role: 'seller' }, signOut: vi.fn() }) }));
vi.mock('../../features/sellerCatalog/useSellerCatalog', () => ({ useSellerCatalog: () => ({ snapshot: data.catalog }) }));
vi.mock('../../hooks/api/useOrders', () => ({
  useOrdersList: () => ({ data: data.orders }), useOrders: () => ({ data: data.orders }), useCustomers: () => ({ data: data.customers }),
  useOrderDetail: () => ({ data: { items: [] } }),
}));

vi.mock('../../hooks/api/useCollections', () => ({ useCollections: () => ({ data: [] }) }));
vi.mock('../../features/products', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../features/products')>();
  return { ...actual, productsRepository: { ...actual.productsRepository, getProducts: async () => data.catalog.products } };
});
vi.mock('../../components/customers/OrderTerritoryAlert', () => ({ default: () => null }));

const connectivity = { isOnline: true, isSyncing: false, pendingCount: 0, triggerSync: () => undefined };
const open = () => render(<QueryClientProvider client={new QueryClient()}><UIProvider><SellerApp connectivity={connectivity} /></UIProvider></QueryClientProvider>);
const choose = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const text = () => document.body.textContent!.replace(/\u00a0/g, ' ');

beforeEach(() => {
  window.matchMedia = ((media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} })) as any;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as any;
  localStorage.clear();
  sessionStorage.clear();
  data.catalog = {
    products: [{ sku: 'DA100', category: 'Δαχτυλίδι', gender: Gender.Women, image_url: 'https://x/a.jpg', production_type: ProductionType.InHouse, created_at: '2026-01-01', selling_price: 21, stock_qty: 1, available_qty: 1, collections: [], variants: [] }],
    collections: [],
  };
  data.customers = [{ id: 'c1', full_name: 'Ανοιχτός Πελάτης', phone: '' }, { id: 'c2', full_name: 'Ήσυχος Πελάτης', phone: '' }];
  const order = (id: string, customer: any, created_at: string, status: OrderStatus) => ({ id, customer_id: customer.id, customer_name: customer.full_name, seller_id: 's1', created_at, status, total_price: 1240, vat_rate: 0.24, items: [], item_count: 2 });
  data.orders = [order('order-one', data.customers[0], new Date().toISOString(), OrderStatus.Ready), order('order-two', data.customers[1], '2020-01-01T10:00:00Z', OrderStatus.Delivered)];
});
afterEach(cleanup);

describe('εφαρμογή πλασιέ', () => {
  it('ρωτά ποιες τιμές να δείξει πριν φανεί οτιδήποτε, και ξαναρωτά σε κάθε άνοιγμα', () => {
    const first = open();
    expect(screen.getByRole('heading', { name: 'Ποιες τιμές να φαίνονται;' })).toBeTruthy();
    expect(text()).not.toContain('€');
    choose(/^Τιμές λιανικής/);
    expect(text()).toContain('63,00 €');
    expect(text()).not.toContain('21,00 €');
    first.unmount();
    open();
    expect(screen.getByRole('heading', { name: 'Ποιες τιμές να φαίνονται;' })).toBeTruthy();
  });

  it('αλλάζει τιμές από την Αρχική μόνο μετά από επιβεβαίωση, και το προϊόν τις ακολουθεί', async () => {
    open();
    choose(/^Τιμές χονδρικής/);
    expect(text()).toContain('21,00 €');
    const toggle = () => screen.getByTitle(/^Αλλαγή σε/);
    fireEvent.click(toggle());
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Ακύρωση' })); });
    expect(text()).toContain('21,00 €');
    fireEvent.click(toggle());
    await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Τιμές λιανικής' })); });
    await waitFor(() => expect(text()).toContain('63,00 €'));
    expect(text()).not.toContain('21,00 €');
    fireEvent.click(within(screen.getByRole('region', { name: 'Νέα στον κατάλογο' })).getAllByRole('button')[0]);
    const product = screen.getByRole('dialog', { name: 'DA100' }).textContent!;
    expect(product).toContain('Λιανική');
    expect(product).toContain('63,00');
  });

  it.each([['κινητό', false], ['desktop', true]])('η νέα παραγγελία ξεκινά με τις τιμές που βλέπει ο πλασιές (%s)', async (_name, desktop) => {
    window.matchMedia = ((media: string) => ({ matches: desktop, media, addEventListener() {}, removeEventListener() {} })) as any;
    for (const [choice, retail] of [[/^Τιμές λιανικής/, true], [/^Τιμές χονδρικής/, false]] as const) {
      const app = open();
      choose(choice);
      fireEvent.click(screen.getAllByRole('button', { name: /^Νέα( παραγγελία)?$/ })[0]);
      const toggle = await screen.findByRole('switch', {}, { timeout: 15000 }) as HTMLInputElement;
      expect(toggle.checked).toBe(retail);
      app.unmount();
    }
  }, 40000);

  it('δεν δείχνει ποσά δίπλα σε πελάτες στην Αρχική και στις παραγγελίες· μόνο μέσα στην παραγγελία', () => {
    data.catalog = { products: [], collections: [] };
    open();
    choose(/^Τιμές χονδρικής/);
    expect(text()).toContain('Ανοιχτός Πελάτης');
    expect(text()).toContain('Ήσυχος Πελάτης');
    expect(text()).not.toContain('€');
    fireEvent.click(screen.getByRole('button', { name: 'Παραγγελίες' }));
    expect(screen.getByRole('heading', { name: 'Οι παραγγελίες μου' })).toBeTruthy();
    expect(text()).toContain('1 παραγγελία');
    expect(text()).not.toContain('€');
    fireEvent.click(screen.getByRole('button', { name: /Ανοιχτός Πελάτης/ }));
    expect(screen.getByRole('dialog').textContent).toContain('1.000,00');
  });
});
