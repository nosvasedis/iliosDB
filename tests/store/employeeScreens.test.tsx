// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProductionStage } from '../../types';

const mocks = vi.hoisted(() => ({
    updateCustomer: vi.fn(), updateBatchStage: vi.fn(), completeRepairProduction: vi.fn(), toast: vi.fn(), batches: [] as any[],
}));
const customer = { id: 'c1', full_name: 'Άννα Δοκιμή', phone: '6900000000 / 2100000000', mobile_phone: '6900000000', landline_phone: '2100000000', phone_unclassified: '' };

vi.mock('../../lib/supabase', () => ({ api: { updateBatchStage: mocks.updateBatchStage }, supabase: {}, SYSTEM_IDS: {} }));
vi.mock('../../features/orders', () => ({ ordersRepository: { updateCustomer: mocks.updateCustomer } }));
vi.mock('../../features/production', () => ({ productionKeys: { batches: () => ['b'] }, productionRepository: { getProductionBatches: async () => mocks.batches } }));
vi.mock('../../features/repairs', () => ({
    isRepairClosed: () => false, isRepairProductionBatch: (b: any) => b.workflow_kind === 'repair',
    repairRepository: { completeRepairProduction: mocks.completeRepairProduction },
}));
vi.mock('../../lib/queryInvalidation', () => ({ invalidateOrdersAndBatches: vi.fn(), invalidateRepairs: vi.fn() }));
vi.mock('../../hooks/api/useOrders', () => ({ useCustomers: () => ({ data: [customer] }) }));
vi.mock('../../hooks/api/useSuppliers', () => ({ useSuppliers: () => ({ data: [] }) }));
vi.mock('../../hooks/api/useConsignments', () => ({ useConsignmentData: () => ({ data: undefined }) }));
vi.mock('../../hooks/api/useRepairs', () => ({ useRepairData: () => ({ data: undefined }) }));
vi.mock('../../hooks/useRestartBlocker', () => ({ useRestartDraft: () => ({ dirty: false }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: mocks.toast, confirm: async () => true }) }));
vi.mock('../../components/shell/viewport', () => ({ useViewport: () => ({ isDesktop: true, hasRail: true }) }));
vi.mock('../../components/shell/useIncrementalList', () => ({ useIncrementalList: (list: unknown[]) => ({ visible: list, hasMore: false, sentinelRef: { current: null } }) }));

import EmployeeCustomers from '../../components/employee/EmployeeCustomers';
import EmployeeProduction from '../../components/employee/EmployeeProduction';

const show = (node: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{node}</QueryClientProvider>);

beforeEach(() => { vi.clearAllMocks(); mocks.batches = []; });
afterEach(cleanup);

describe('store contacts', () => {
    it('opens the contact first, and an edited mobile replaces the old number everywhere', async () => {
        show(<EmployeeCustomers onNavigate={() => {}} />);
        fireEvent.click(screen.getByRole('button', { name: /Άννα Δοκιμή/ }));
        expect(screen.queryByLabelText('Κινητό')).toBeNull();
        expect(screen.getByRole('link', { name: '2100000000' }).getAttribute('href')).toBe('tel:2100000000');

        fireEvent.click(screen.getByRole('button', { name: 'Επεξεργασία στοιχείων' }));
        fireEvent.change(screen.getByLabelText('Κινητό'), { target: { value: '6911111111' } });
        fireEvent.click(screen.getByRole('button', { name: 'Αποθήκευση' }));
        await waitFor(() => expect(mocks.updateCustomer).toHaveBeenCalledWith('c1', expect.objectContaining({
            mobile_phone: '6911111111', landline_phone: '2100000000', phone: '6911111111 / 2100000000',
        })));
    });
});

describe('store production', () => {
    const batch = { id: 'b1', sku: 'BR020', variant_suffix: '', quantity: 1, current_stage: ProductionStage.Labeling, updated_at: '2026-01-01' };

    it('closes the production of a repair through the repair itself', async () => {
        mocks.batches = [{ ...batch, workflow_kind: 'repair', repair_item_id: 'r1' }];
        show(<EmployeeProduction />);
        fireEvent.click(await screen.findByRole('button', { name: 'Στον έλεγχο επισκευής' }));
        await waitFor(() => expect(mocks.completeRepairProduction).toHaveBeenCalledWith('r1'));
        expect(mocks.updateBatchStage).not.toHaveBeenCalled();
    });

    it('moves any other piece to ready, and says so once when nothing is there', async () => {
        mocks.batches = [batch];
        show(<EmployeeProduction />);
        fireEvent.click(await screen.findByRole('button', { name: 'Έτοιμο για παράδοση' }));
        await waitFor(() => expect(mocks.updateBatchStage).toHaveBeenCalledWith('b1', ProductionStage.Ready));
        cleanup();
        mocks.batches = [];
        show(<EmployeeProduction />);
        expect(await screen.findByText('Τίποτα στη ροή αυτή τη στιγμή')).toBeTruthy();
    });
});
