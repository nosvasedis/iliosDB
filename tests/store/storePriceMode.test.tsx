// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EmployeeApp from '../../components/employee/EmployeeApp';
import { UIProvider } from '../../components/UIProvider';
import { Gender, PlatingType, ProductionType } from '../../types';

const products = [
    { sku: 'DA100', category: 'Δαχτυλίδι', gender: Gender.Women, image_url: 'https://x/a.jpg', plating_type: PlatingType.None, production_type: ProductionType.InHouse, created_at: '2026-01-01', selling_price: 21, stock_qty: 1, available_qty: 1, collections: [1], variants: [], recipe: [] },
];
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ user: { id: 'e1' }, profile: { id: 'e1', full_name: 'Άννα', role: 'employee' }, signOut: vi.fn() }) }));
vi.mock('../../hooks/api/useProducts', () => ({ useProducts: () => ({ data: products, isLoading: false }) }));
vi.mock('../../hooks/api/useMaterials', () => ({ useMaterials: () => ({ data: [] }) }));
vi.mock('../../hooks/api/useCollections', () => ({ useCollections: () => ({ data: [{ id: 1, name: 'Αιγαίο' }], isLoading: false }) }));
vi.mock('../../hooks/api/useOrders', () => ({ useCustomers: () => ({ data: [] }) }));
vi.mock('../../hooks/api/useConsignments', () => ({ useConsignmentData: () => ({ data: undefined }) }));
vi.mock('../../hooks/api/useRepairs', () => ({ useRepairData: () => ({ data: undefined }) }));
vi.mock('../../hooks/api/useProductionBatches', () => ({ useProductionBatches: () => ({ data: [] }) }));

const connectivity = { isOnline: true, isSyncing: false, pendingCount: 0, triggerSync: () => undefined };
const print = vi.fn();
const open = () => render(<QueryClientProvider client={new QueryClient()}><UIProvider><EmployeeApp connectivity={connectivity} setPrintItems={print} /></UIProvider></QueryClientProvider>);
const choose = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const text = () => document.body.textContent!.replace(/\u00a0/g, ' ');
const search = (value: string) => fireEvent.change(screen.getByPlaceholderText('Κωδικός για τιμή και απόθεμα…'), { target: { value } });

beforeEach(() => {
    window.matchMedia = ((media: string) => ({ matches: false, media, addEventListener() {}, removeEventListener() {} })) as any;
    globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as any;
    localStorage.clear();
    sessionStorage.clear();
});
afterEach(cleanup);

describe('τιμές στη λειτουργία καταστήματος', () => {
    it('ρωτά σε κάθε άνοιγμα πριν φανεί τιμή, χωρίς να μιλά για παραγγελίες', () => {
        const first = open();
        expect(screen.getByRole('heading', { name: 'Ποιες τιμές να φαίνονται;' })).toBeTruthy();
        expect(text()).not.toContain('€');
        expect(text()).not.toContain('παραγγελίες');
        choose(/^Τιμές λιανικής/);
        expect(text()).toContain('63,00 €');
        first.unmount();
        open();
        choose(/^Τιμές χονδρικής/);
        expect(text()).toContain('21,00 €');
        expect(text()).not.toContain('63,00 €');
    });

    it('αλλάζει από την Αρχική με επιβεβαίωση, και ακολουθούν αναζήτηση και προϊόν', async () => {
        open();
        choose(/^Τιμές λιανικής/);
        search('έως 30');
        expect(text()).not.toContain('DA100');
        search('');
        const toggle = screen.getByTitle('Αλλαγή σε τιμές χονδρικής');
        fireEvent.click(toggle);
        await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Ακύρωση' })); });
        expect(text()).toContain('63,00 €');
        fireEvent.click(toggle);
        expect(screen.getByRole('alertdialog').textContent).not.toContain('παραγγελίες');
        await act(async () => { fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Τιμές χονδρικής' })); });
        await waitFor(() => expect(text()).toContain('21,00 €'));
        search('έως 30');
        await waitFor(() => expect(text()).toContain('DA100'));
        search('');
        fireEvent.click(within(await screen.findByRole('region', { name: 'Νέα στον κατάλογο' })).getAllByRole('button')[0]);
        const product = screen.getByRole('dialog', { name: 'DA100' });
        expect(product.textContent).toContain('Χονδρική');
        expect(product.textContent).toContain('21,00');
        // The labels stay a choice of their own.
        fireEvent.click(within(product).getAllByRole('button', { name: 'Ετικέτα λιανικής' })[0]);
        expect(print).toHaveBeenCalledWith([expect.objectContaining({ format: 'retail' })]);
    });

    it('ο κατάλογος και οι συλλογές γράφουν ποιες τιμές δείχνουν', async () => {
        open();
        choose(/^Τιμές χονδρικής/);
        for (const page of ['registry', 'collections']) {
            fireEvent.click(screen.getAllByRole('button', { name: page === 'registry' ? /^Προϊόντα|^Κατάλογος|^Τιμές$/ : /^Συλλογές$/ })[0]);
            await waitFor(() => expect(text()).toContain('τιμές χονδρικής'));
            expect(text()).not.toContain('τιμές λιανικής');
        }
    });
});
