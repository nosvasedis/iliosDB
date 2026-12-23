// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import CustomerConsignmentForm from '../../components/consignments/CustomerConsignmentForm';
import CustomerRepairForm from '../../components/repairs/CustomerRepairForm';

const mocks = vi.hoisted(() => ({ controller: null as any, confirm: vi.fn() }));
vi.mock('../../components/consignments/useConsignmentController', () => ({ useConsignmentController: () => mocks.controller }));
vi.mock('../../components/repairs/useRepairController', () => ({ useRepairController: () => mocks.controller }));
vi.mock('../../hooks/api/useInventory', () => ({ useInventoryAvailability: () => ({ data: [] }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: mocks.confirm }) }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.controller = {
    customers: [{ id: 'c1', full_name: 'Κόσμημα Ιωάννου' }], products: [], orders: [], sourceWarehouses: [{ id: 'w1', name: 'Κεντρική' }],
    customerNotes: new Map(), consignmentBundles: [], existingOrderLineIds: new Set(), consignmentSaleOptions: [], canSeeCost: true,
    productBySku: new Map(), createRepairIntake: vi.fn(), createConsignments: vi.fn(),
  };
});
afterEach(cleanup);

const escape = () => act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
const addPiece = () => {
  const code = screen.getAllByRole('combobox').at(-1)!;
  fireEvent.change(code, { target: { value: 'ZZ999' } });
  fireEvent.keyDown(code, { key: 'Enter' });
};

it.each([['consignment', CustomerConsignmentForm], ['repair', CustomerRepairForm]] as const)('%s: Escape closes an untouched form, but asks before dropping input', async (_kind, Form) => {
  const onClose = vi.fn();
  render(<Form customerId="c1" onClose={onClose} />);
  await escape();
  expect(mocks.confirm).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalledTimes(1);

  addPiece();
  mocks.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await escape();
  expect(mocks.confirm).toHaveBeenCalledTimes(1);
  expect(onClose).toHaveBeenCalledTimes(1);
  await escape();
  expect(onClose).toHaveBeenCalledTimes(2);
});

it('does not close while saving, and closes without a question once saved', async () => {
  const onClose = vi.fn();
  let finish!: (ok: boolean) => void;
  mocks.controller.createRepairIntake.mockReturnValue(new Promise<boolean>((resolve) => { finish = resolve; }));
  render(<CustomerRepairForm customerId="c1" onClose={onClose} />);
  addPiece();
  fireEvent.click(screen.getByRole('button', { name: 'Κόλληση' }));
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Παραλαβή$/ })); });
  await escape();
  expect(onClose).not.toHaveBeenCalled();
  await act(async () => { finish(true); });
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(mocks.confirm).not.toHaveBeenCalled();
});
