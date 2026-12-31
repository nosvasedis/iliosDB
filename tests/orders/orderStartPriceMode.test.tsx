// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderStatus, type Order, type Product } from '../../types';
import { useOrderState } from '../../hooks/useOrderState';
import MobileOrderBuilder from '../../components/mobile/MobileOrderBuilder';

const auth = vi.hoisted(() => ({ id: 'u1' }));
const orders = vi.hoisted(() => ({ saveOrder: vi.fn(), updateOrder: vi.fn() }));
vi.mock('../../features/orders', () => ({ ordersRepository: orders }));
const ui = vi.hoisted(() => ({ showToast: vi.fn(), confirm: vi.fn() }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ui }));
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ user: { id: auth.id }, profile: { id: auth.id, role: 'seller' } }) }));
vi.mock('../../hooks/api/useCollections', () => ({ useCollections: () => ({ data: [] }) }));
vi.mock('../../hooks/api/useOrders', () => ({ useCustomers: () => ({ data: [] }) }));
vi.mock('../../hooks/useLiveActivity', () => ({ dispatchLiveActivity: vi.fn() }));
vi.mock('../../lib/queryInvalidation', () => ({ invalidateAndRefetchAfterOrderMutation: vi.fn() }));
vi.mock('../../components/inventory/InventoryAvailabilityNote', () => ({ default: () => null }));
vi.mock('../../components/customers/OrderTerritoryAlert', () => ({ default: () => null }));

const products = ['BDA001', 'ΒΔΑ001'].map(sku => ({
    sku, prefix: sku.slice(0, 2), category: 'Γενικό', variants: [], selling_price: 10,
    collections: [], image_url: null, is_component: false,
} as Product));
const order: Order = {
    id: 'test-order', customer_name: 'Test', status: OrderStatus.Pending,
    created_at: '2026-10-22T00:00:00Z', vat_rate: 0.24, total_price: 12.4,
    items: [{ sku: 'BDA001', quantity: 1, price_at_order: 10, size_info: '52', line_id: 'line-1' }],
};
const mount = (children: React.ReactNode) => {
    render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>);
};
type Mode = 'wholesale' | 'retail';
const item = (mode: Mode) => ({ sku: 'BDA001', quantity: 1, price_at_order: mode === 'retail' ? 30 : 10, price_mode: mode, size_info: '52', line_id: 'line-1' });
const priceSwitch = () => screen.getByRole('switch') as HTMLInputElement;

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); auth.id = 'u1'; vi.clearAllMocks(); });
afterEach(cleanup);

describe('prices a new order starts with', () => {
    let builder: ReturnType<typeof useOrderState>;
    const desktop = (startPriceMode?: Mode, initialOrder: Order | null = null) => {
        function Harness() {
            builder = useOrderState({ initialOrder, products, customers: [], onBack: vi.fn(), startPriceMode });
            return null;
        }
        mount(<Harness />);
    };
    const mobile = (startPriceMode?: Mode, initialOrder: Order | null = null) =>
        mount(<MobileOrderBuilder onBack={vi.fn()} initialOrder={initialOrder} products={products} startPriceMode={startPriceMode} />);

    it('charges retail from the first line, and wholesale when nothing is asked for', () => {
        desktop('retail');
        act(() => builder.actions.handleScanInOrder('BDA001'));
        expect(builder.state.selectedItems[0]).toMatchObject({ price_at_order: 30, price_mode: 'retail' });
        cleanup();
        localStorage.clear();
        desktop();
        act(() => builder.actions.handleScanInOrder('BDA001'));
        expect(builder.state.selectedItems[0]).toMatchObject({ price_at_order: 10, price_mode: 'wholesale' });
        cleanup();
        mobile();
        expect(priceSwitch().checked).toBe(false);
    });

    it('never touches the prices of an order that exists', () => {
        for (const own of ['wholesale', 'retail'] as const) {
            const other = own === 'retail' ? 'wholesale' : 'retail';
            const saved = { ...order, items: [item(own)] } as Order;
            desktop(other, saved);
            expect(builder.state.priceMode).toBe(own);
            expect(builder.state.selectedItems[0].price_at_order).toBe(own === 'retail' ? 30 : 10);
            cleanup();
            mobile(other, saved);
            expect(priceSwitch().checked).toBe(own === 'retail');
            cleanup();
        }
    });

    it('keeps the prices of a desktop draft with items, but an empty draft follows the start', () => {
        const draft = (selectedItems: unknown[]) => localStorage.setItem('ilios_desktop_draft_order', JSON.stringify({ customerName: 'Α', selectedItems, priceMode: 'wholesale', timestamp: Date.now() }));
        draft([item('wholesale')]);
        desktop('retail');
        expect(builder.state.priceMode).toBe('wholesale');
        cleanup();
        draft([]);
        desktop('retail');
        expect(builder.state.customerName).toBe('Α');
        expect(builder.state.priceMode).toBe('retail');
    });

    describe('mobile draft', () => {
        const LEGACY_KEY = 'seller_order_draft';
        const KEY = LEGACY_KEY + ':u1';
        const store = (items: unknown[]) => sessionStorage.setItem(LEGACY_KEY, JSON.stringify({ customerName: 'Πελάτης Α', items, priceMode: 'wholesale' }));
        const answer = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
        const customer = () => Array.from(document.body.querySelectorAll('input')).some(input => input.value === 'Πελάτης Α') || document.body.textContent!.includes('Πελάτης Α');

        it('comes back with its customer, items and prices, and an empty one follows the start', async () => {
            for (const items of [[item('wholesale')], []]) {
                sessionStorage.clear();
                store(items);
                mobile('retail');
                await answer('Ναι');
                expect(customer()).toBe(true);
                expect(document.body.textContent!.includes('BDA001')).toBe(items.length > 0);
                expect(priceSwitch().checked).toBe(items.length === 0);
                expect(screen.queryByRole('button', { name: 'Ναι' })).toBeNull();
                expect(JSON.parse(sessionStorage.getItem(KEY)!)).toMatchObject({ customerName: 'Πελάτης Α', priceMode: items.length ? 'wholesale' : 'retail' });
                cleanup();
            }
        });

        it('stays until it is answered, even when the screen closes, and goes with «Όχι»', async () => {
            store([item('wholesale')]);
            mobile();
            await answer('Αποχώρηση από την παραγγελία');
            cleanup();
            mobile();
            await answer('Όχι');
            expect(sessionStorage.getItem(KEY)).toBeNull();
            expect(screen.queryByRole('button', { name: 'Ναι' })).toBeNull();
        });

        const nameField = () => screen.getByPlaceholderText('Όνομα πελάτη...') as HTMLInputElement;
        const startB = () => fireEvent.change(nameField(), { target: { value: 'Β καινούργια' } });
        const reopen = () => { cleanup(); mobile(); };

        it('preserves pending A and active B after unmount; cancel, then reject A keeps B', async () => {
            store([item('wholesale')]);
            mobile('retail');
            startB();
            fireEvent.change(screen.getByPlaceholderText('Τηλέφωνο επικοινωνίας'), { target: { value: '2100000000' } });
            expect(sessionStorage.getItem(LEGACY_KEY)).not.toBeNull();
            reopen();
            expect(nameField().value).toBe('Β καινούργια');
            expect((screen.getByPlaceholderText('Τηλέφωνο επικοινωνίας') as HTMLInputElement).value).toBe('2100000000');
            expect(priceSwitch().checked).toBe(true);
            ui.confirm.mockResolvedValueOnce(null);
            await answer('Ναι');
            expect(nameField().value).toBe('Β καινούργια');
            reopen();
            await answer('Όχι');
            expect(nameField().value).toBe('Β καινούργια');
            expect(screen.queryByRole('button', { name: 'Ναι' })).toBeNull();
            expect(JSON.parse(sessionStorage.getItem(KEY)!)).toMatchObject({ customerName: 'Β καινούργια', priceMode: 'retail' });
            reopen();
            await answer('Ναι');
            expect(nameField().value).toBe('Β καινούργια');
        });

        it('only replaces B with A after confirmation following a remount', async () => {
            store([item('wholesale')]); mobile('retail'); startB(); reopen();
            ui.confirm.mockResolvedValueOnce(true);
            await answer('Ναι');
            expect(ui.confirm).toHaveBeenCalledOnce();
            expect(customer()).toBe(true);
            expect(priceSwitch().checked).toBe(false);
            expect(JSON.parse(sessionStorage.getItem(KEY)!)).toMatchObject({ items: [item('wholesale')] });
            expect(JSON.parse(sessionStorage.getItem(KEY)!)).not.toHaveProperty('working');
        });

        it.each([false, true])('leaving B (save: %s) keeps A pending', async (save) => {
            store([item('wholesale')]); mobile('retail'); startB();
            const code = screen.getByPlaceholderText(/Κωδικός ή πλήρης/);
            fireEvent.focus(code);
            fireEvent.change(screen.getByPlaceholderText('Κωδικός'), { target: { value: 'BDA001' } });
            await answer('Προσθήκη BDA001');
            reopen();
            ui.confirm.mockResolvedValueOnce(save);
            if (save) orders.saveOrder.mockResolvedValueOnce(undefined);
            await answer('Αποχώρηση από την παραγγελία');
            if (save) expect(orders.saveOrder).toHaveBeenCalledWith(expect.objectContaining({ customer_name: 'Β καινούργια', items: [expect.objectContaining({ price_at_order: 30 })] }));
            else expect(orders.saveOrder).not.toHaveBeenCalled();
            reopen();
            expect(nameField().value).toBe('');
            await answer('Ναι');
            expect(customer()).toBe(true);
            expect(JSON.parse(sessionStorage.getItem(KEY)!)).toMatchObject({ items: [item('wholesale')] });
        });

        it('editing or discarding an existing order never deletes A or B', async () => {
            store([item('wholesale')]); mobile(); startB();
            const before = sessionStorage.getItem(KEY);
            for (const save of [false, true]) {
                cleanup(); mobile(undefined, order);
                ui.confirm.mockResolvedValueOnce(save);
                await answer('Αποχώρηση από την παραγγελία');
                expect(sessionStorage.getItem(KEY)).toBe(before);
            }
            expect(orders.updateOrder).toHaveBeenCalledOnce();
        });

        it('does not expose or overwrite either snapshot when a different person uses the tab', async () => {
            sessionStorage.setItem(KEY, JSON.stringify({ customerName: 'Πελάτης Α', items: [item('wholesale')] })); mobile(); startB();
            const before = sessionStorage.getItem(KEY);
            auth.id = 'u2'; reopen();
            expect(nameField().value).toBe('');
            expect(screen.queryByRole('button', { name: 'Ναι' })).toBeNull();
            fireEvent.change(nameField(), { target: { value: 'U2' } });
            expect(sessionStorage.getItem(KEY)).toBe(before);
            auth.id = 'u1'; reopen();
            expect(nameField().value).toBe('Β καινούργια');
            ui.confirm.mockResolvedValueOnce(true);
            await answer('Ναι');
            expect(customer()).toBe(true);
        });

        it('does not claim the unowned legacy draft on mount, login switch or failed migration', async () => {
            store([item('wholesale')]);
            const old = sessionStorage.getItem(LEGACY_KEY);
            mobile(); startB();
            expect(sessionStorage.getItem(LEGACY_KEY)).toBe(old);
            auth.id = 'u2'; reopen();
            expect(nameField().value).toBe('');
            expect(sessionStorage.getItem(LEGACY_KEY)).toBe(old);
            expect(sessionStorage.getItem(LEGACY_KEY + ':u2')).toBeNull();
            auth.id = 'u1'; reopen();
            expect(nameField().value).toBe('Β καινούργια');
            const prior = sessionStorage.getItem(KEY);
            const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
            try {
                ui.confirm.mockResolvedValueOnce(true);
                await answer('Ναι');
                expect(customer()).toBe(true);
                expect(sessionStorage.getItem(LEGACY_KEY)).toBe(old);
                expect(sessionStorage.getItem(KEY)).toBe(prior);
            } finally { fail.mockRestore(); }
            reopen();
            expect(nameField().value).toBe('Β καινούργια');
            ui.confirm.mockResolvedValueOnce(true);
            await answer('Ναι');
            expect(customer()).toBe(true);
            expect(sessionStorage.getItem(LEGACY_KEY)).toBeNull();
        });

        it('asks before it replaces an order that has begun', async () => {
            store([item('wholesale')]);
            mobile();
            const input = Array.from(document.body.querySelectorAll('input')).find(i => /πελάτη/i.test(i.placeholder))!;
            fireEvent.change(input, { target: { value: 'Άλλος' } });
            ui.confirm.mockResolvedValueOnce(false);
            await answer('Ναι');
            expect(customer()).toBe(false);
            ui.confirm.mockResolvedValueOnce(true);
            await answer('Ναι');
            expect(customer()).toBe(true);
            expect(ui.confirm).toHaveBeenCalledTimes(2);
        });
    });
});
