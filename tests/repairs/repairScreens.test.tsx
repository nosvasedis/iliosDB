// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import RepairsPage from '../../components/repairs/RepairsPage';
import QuickRepairForm from '../../components/repairs/QuickRepairForm';
import type { RepairController } from '../../components/repairs/useRepairController';
import { summarizeConsignment } from '../../features/consignments';

const mocks = vi.hoisted(() => ({ controller: null as any }));

vi.mock('../../components/repairs/useRepairController', () => ({ useRepairController: () => mocks.controller }));
vi.mock('../../hooks/api/useInventory', () => ({ useInventoryAvailability: () => ({ data: [] }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../features/repairs/repository', () => ({ repairRepository: { getAttachmentSignedUrl: vi.fn() } }));

const customers = [
  { id: 'c1', full_name: 'Χρυσοχοείο Παπαδόπουλου', mobile_phone: '6941234567' },
  { id: 'c2', full_name: 'Κόσμημα Ιωάννου' },
];
const products = [
  { sku: 'DA100', prefix: 'DA', category: 'Δαχτυλίδι', gender: 'Women', selling_price: 10, variants: [{ suffix: 'P', selling_price: 20 }, { suffix: 'X', selling_price: 25 }] },
  { sku: 'MN200', prefix: 'MN', category: 'Μενταγιόν', gender: 'Women', selling_price: 40, variants: [] },
];
const entry = {
  id: 'p1', code: 'ΠΑΡ-000001', customer_id: 'c1', status: 'active', source_warehouse_id: 'w1',
  review_due_at: '2020-01-01', handed_off_at: '2019-12-01', created_at: '2019-12-01T10:00:00Z', updated_at: '2019-12-01T10:00:00Z',
};
const line = {
  id: 'l1', consignment_id: 'p1', product_sku: 'DA100', variant_suffix: 'X', size_info: '', quantity: 3,
  sold_quantity: 1, returned_quantity: 0, pending_quantity: 2, locked_unit_cost: 5, locked_unit_price: 25,
};
const repair = {
  id: 'r1', code: 'ΕΠ-000001', customer_id: 'c2', product_sku: 'MN200', variant_suffix: '', size_info: '', description: 'Σπασμένο κούμπωμα',
  origin_type: 'legacy_own', status: 'ready_for_return', current_cycle_number: 1, created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-02T10:00:00Z',
};

function controller(overrides: Record<string, unknown> = {}) {
  const bundle = { entry, lines: [line], settlements: [], returns: [], summary: summarizeConsignment(entry as any, [line] as any, [], []) };
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));
  return {
    data: { repairItems: [repair], repairEvents: [], consignmentEvents: [], consignmentSettlements: [], repairCycles: [], repairCostLines: [], repairAttachments: [] },
    isLoading: false, error: null, isSeller: false, isAdmin: true, canSeeCost: true, defaultSellerId: undefined,
    customers, products, orders: [], warehouses: [{ id: 'w1', name: 'Κεντρική' }], sourceWarehouses: [{ id: 'w1', name: 'Κεντρική' }],
    customerById, sellerById: new Map(), productBySku: new Map(products.map((product) => [product.sku, product])),
    customerName: (id: string) => customerById.get(id)?.full_name || 'Άγνωστος πελάτης',
    customerNotes: new Map(),
    consignmentBundles: [bundle], existingOrderLineIds: new Set(), consignmentSaleOptions: [], chargeByRepairId: new Map(),
    liveRepairBatch: () => undefined, movingRepairId: null, operation: null, setOperation: vi.fn(),
    createConsignments: vi.fn(async () => true), createRepairIntake: vi.fn(async () => true),
    handoffConsignment: vi.fn(), checkConsignmentInventory: vi.fn(),
    actions: { createBulkConsignments: {}, updatePendingConsignment: {} },
    ...overrides,
  };
}

const asController = () => mocks.controller as RepairController;
const type = (element: Element, value: string) => fireEvent.change(element, { target: { value } });
const enter = (element: Element) => fireEvent.keyDown(element, { key: 'Enter' });

beforeEach(() => { window.localStorage.clear(); mocks.controller = controller(); });
afterEach(cleanup);

describe('οθόνη Επισκευών', () => {
  it('δείχνει στον πάγκο τι περιμένει ενέργεια και ανοίγει την παράδοση και το δελτίο', () => {
    render(<RepairsPage />);
    const ticket = within(screen.getByRole('region', { name: 'Έτοιμες για παράδοση' })).getByRole('button', { name: /Κόσμημα Ιωάννου · ΕΠ-000001/ });
    fireEvent.click(within(ticket).getByRole('button', { name: /Παράδοση στον πελάτη/ }));
    expect(mocks.controller.setOperation).toHaveBeenCalledWith({ kind: 'deliver', item: repair });
    fireEvent.click(ticket);
    expect(screen.getByRole('dialog').textContent).toContain('Σπασμένο κούμπωμα');
  });

  it('δείχνει στον πλασιέ τι οφείλεται μόνο μέσα στην επισκευή', () => {
    const chargeByRepairId = new Map([['r1', { repair_item_id: 'r1', charge_type: 'chargeable', amount: 30, paid_amount: 0 }]]);
    mocks.controller = controller({ chargeByRepairId });
    const { unmount } = render(<RepairsPage />);
    expect(document.body.textContent).toContain('να πληρώσει');
    unmount();
    mocks.controller = controller({ chargeByRepairId, isSeller: true, isAdmin: false, canSeeCost: false });
    render(<RepairsPage />);
    expect(document.body.textContent).not.toContain('€');
    fireEvent.click(screen.getByRole('button', { name: /Κόσμημα Ιωάννου · ΕΠ-000001/ }));
    expect(screen.getByRole('dialog').textContent).toContain('30,00');
  });

  it('η διαδρομή δείχνει μόνο το βήμα που διαλέξατε, και ξαναπατώντας όλα', () => {
    render(<RepairsPage />);
    fireEvent.click(screen.getByRole('button', { name: 'Έλεγχος: 0' }));
    expect(screen.queryByRole('button', { name: /ΕΠ-000001/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Έλεγχος: 0' }));
    expect(screen.getByRole('button', { name: /Κόσμημα Ιωάννου · ΕΠ-000001/ })).toBeTruthy();
  });

  it('με άδειο πάγκο δείχνει τις τελευταίες που έκλεισαν', () => {
    mocks.controller = controller({ data: { ...mocks.controller.data, repairItems: [{ ...repair, status: 'delivered', delivered_at: '2026-11-05T10:00:00Z' }] } });
    render(<RepairsPage />);
    expect(screen.getByText('Ο πάγκος είναι άδειος')).toBeTruthy();
    expect(within(screen.getByRole('region', { name: 'Τελευταίες' })).getByRole('button', { name: /ΕΠ-000001/ })).toBeTruthy();
  });
});

describe('παραλαβή επισκευής', () => {
  it('καταχωρίζει κωδικό εκτός καταλόγου με συχνή εργασία', async () => {
    render(<QuickRepairForm ctl={asController()} presetCustomerId="c2" onClose={vi.fn()} />);
    const code = screen.getByRole('combobox', { name: 'Κωδικός προϊόντος' });
    type(code, 'ZZ999');
    enter(code);
    expect(screen.getByText('Εκτός καταλόγου')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Κόλληση' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Παραλαβή$/ })); });
    expect(mocks.controller.createRepairIntake).toHaveBeenCalledWith(expect.objectContaining({
      customerId: 'c2',
      items: [expect.objectContaining({ product_sku: 'ZZ999', description: 'Κόλληση', origin_type: 'legacy_own' })],
    }));
  });

  it('συνδέει με ένα πάτημα κάτι που ο πελάτης έχει αγοράσει', async () => {
    mocks.controller = controller({ orders: [{ id: 'ORD-1', customer_id: 'c2', created_at: '2026-10-01', items: [{ sku: 'MN200', variant_suffix: '', size_info: '', line_id: 'ol1' }] }] });
    render(<QuickRepairForm ctl={asController()} presetCustomerId="c2" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /MN200/ }));
    expect(screen.getByText(/Από παραγγελία #1/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Γυάλισμα' }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /^Παραλαβή$/ })); });
    expect(mocks.controller.createRepairIntake.mock.calls[0][0].items[0]).toMatchObject({ origin_type: 'recorded_sale', source_order_id: 'ORD-1', source_order_line_id: 'ol1', product_sku: 'MN200' });
  });
});
