// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import TransferRemainingItemsModal from '../../components/TransferRemainingItemsModal';

const mocks = vi.hoisted(() => ({ confirm: vi.fn(), transfer: vi.fn(), orderB: { id: 'ORD-B', customer_id: 'c1', customer_name: 'Άλφα', status: 'Pending', created_at: '2026-12-01', items: [], total_price: 0 } }));
vi.mock('../../lib/supabase', () => ({ api: { getOrderDeliveryPlans: async () => [], transferRemainingItemsToOrder: mocks.transfer }, RETAIL_CUSTOMER_ID: 'r', INTERNAL_CUSTOMER_ID: 'i' }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: mocks.confirm }) }));
vi.mock('../../components/AuthContext', () => ({ useAuth: () => ({ profile: null }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({}) }));
vi.mock('../../hooks/api/useOrders', () => ({ useOrdersWithItems: () => ({ data: [mocks.orderB] }), useOrderShipmentsForOrder: () => ({ data: { shipments: [], items: [] } }) }));
vi.mock('../../hooks/api/useProductionBatches', () => ({ useProductionBatches: () => ({ data: [] }) }));
vi.mock('../../lib/queryInvalidation', () => ({ invalidateOrdersAndBatches: vi.fn() }));
vi.mock('../../features/orders/transferHelpers', () => ({
  getCandidateTransferTargetOrders: () => [mocks.orderB],
  buildTransferPlan: () => ({ isValid: true, transferItems: [{ sku: 'A', quantity: 1, price_at_order: 1 }], batchesToRepoint: [], blockedBatches: [], quantityIssues: [], vatMismatch: false, discountMismatch: false, shippedOnlyOrderAItems: [], newOrderBItems: [], newOrderBTotal: 1, recalculatedOrderATotal: 1 }),
}));
afterEach(cleanup);

const escape = () => act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });

it('Escape asks before dropping the typed confirmation and does nothing while the transfer runs', async () => {
  const onClose = vi.fn();
  render(<TransferRemainingItemsModal orderA={{ ...mocks.orderB, id: 'ORD-A' } as any} onClose={onClose} onSuccess={vi.fn()} />);
  await escape();
  expect(onClose).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getAllByRole('button').find(button => /B/.test(button.textContent ?? ''))!);
  fireEvent.click(screen.getByRole('button', { name: 'Συνέχεια' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ΜΕΤΑΦΟΡΑ' } });
  mocks.confirm.mockResolvedValue(false);
  await escape();
  expect(mocks.confirm).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);

  mocks.transfer.mockReturnValue(new Promise(() => {}));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Εκτέλεση μεταφοράς' })); });
  await escape();
  expect(mocks.confirm).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it('says when a failed transfer could not be undone instead of claiming nothing changed', async () => {
  mocks.transfer.mockReset().mockResolvedValue({ success: false, rolledBack: false, error: 'x' });
  render(<TransferRemainingItemsModal orderA={{ ...mocks.orderB, id: 'ORD-A' } as any} onClose={vi.fn()} onSuccess={vi.fn()} />);
  fireEvent.click(screen.getAllByRole('button').find(button => /B/.test(button.textContent ?? ''))!);
  fireEvent.click(screen.getByRole('button', { name: 'Συνέχεια' }));
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'ΜΕΤΑΦΟΡΑ' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Εκτέλεση μεταφοράς' })); });
  expect(await screen.findByText(/η αναίρεση δεν ολοκληρώθηκε/)).toBeTruthy();
  expect(screen.queryByText(/Δεν έγιναν αλλαγές/)).toBeNull();
});
