// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrderStatus, type Order, type Product } from '../../types';
import { useOrderState } from '../../hooks/useOrderState';
import MobileOrderBuilder from '../../components/mobile/MobileOrderBuilder';

vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ user: { id: 'u1' }, profile: { id: 'u1', role: 'seller' } }) }));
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

beforeEach(() => { sessionStorage.clear(); localStorage.clear(); });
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

    it('does the same with a mobile draft', () => {
        const restore = (items: unknown[]) => {
            mobile('retail');
            sessionStorage.setItem('seller_order_draft', JSON.stringify({ customerName: 'Α', items, priceMode: 'wholesale' }));
            fireEvent.click(screen.getByRole('button', { name: 'Ναι' }));
        };
        for (const items of [[item('wholesale')], []]) {
            sessionStorage.setItem('seller_order_draft', JSON.stringify({ customerName: 'Α', items, priceMode: 'wholesale' }));
            restore(items);
            expect(priceSwitch().checked).toBe(items.length === 0);
            cleanup();
        }
    });
});
