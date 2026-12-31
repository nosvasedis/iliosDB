// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConsignmentsPage from '../../components/consignments/ConsignmentsPage';
import QuickConsignmentForm from '../../components/consignments/QuickConsignmentForm';
import type { ConsignmentController } from '../../components/consignments/useConsignmentController';
import { summarizeConsignment } from '../../features/consignments';

const mocks = vi.hoisted(() => ({ controller: null as any }));

vi.mock('../../components/consignments/useConsignmentController', () => ({ useConsignmentController: () => mocks.controller }));
vi.mock('../../hooks/api/useInventory', () => ({ useInventoryAvailability: () => ({ data: [] }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../features/consignments/repository', () => ({ consignmentRepository: {} }));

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

const asController = () => mocks.controller as ConsignmentController;
const type = (element: Element, value: string) => fireEvent.change(element, { target: { value } });
const enter = (element: Element) => fireEvent.keyDown(element, { key: 'Enter' });

beforeEach(() => { window.localStorage.clear(); mocks.controller = controller(); });
afterEach(cleanup);

const width = (desktop: boolean) => { window.matchMedia = ((media: string) => ({ matches: desktop, media, addEventListener() {}, removeEventListener() {} })) as any; };

describe('οθόνη Παρακαταθηκών', () => {
  it('δείχνει δίπλα στη λίστα τον λογαριασμό του πελάτη και καταχωρίζει πώληση', () => {
    width(true);
    render(<ConsignmentsPage />);
    const note = screen.getByRole('region', { name: 'Δελτίο ΠΑΡ-000001' });
    fireEvent.click(within(note).getByRole('button', { name: /Πώληση/ }));
    expect(mocks.controller.setOperation).toHaveBeenCalledWith({ kind: 'sale', line });
    fireEvent.click(within(note).getByRole('button', { name: /Απολογισμός/ }));
    expect(mocks.controller.setOperation).toHaveBeenCalledWith({ kind: 'settle', entry });
  });

  it('στο κινητό ο λογαριασμός ανοίγει μόνο όταν διαλέξετε πελάτη', () => {
    width(false);
    render(<ConsignmentsPage />);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Χρυσοχοείο Παπαδόπουλου' }));
    expect(within(screen.getByRole('dialog')).getByRole('region', { name: 'Δελτίο ΠΑΡ-000001' })).toBeTruthy();
  });

  it('βρίσκει πελάτη με λατινικά ή κωδικό, και το λέει όταν δεν βρίσκει', () => {
    width(true);
    render(<ConsignmentsPage />);
    const search = screen.getByRole('textbox', { name: 'Αναζήτηση' });
    for (const found of ['papado', 'da100x', 'ΠΑΡ-000001']) {
      type(search, found);
      expect(screen.getByRole('button', { name: 'Χρυσοχοείο Παπαδόπουλου' })).toBeTruthy();
    }
    type(search, 'ζζζ');
    expect(screen.getByText('Δεν βρέθηκε πελάτης')).toBeTruthy();
  });

  it('δείχνει ποιος κρατά κάθε κομμάτι και οδηγεί στον λογαριασμό του', () => {
    width(true);
    render(<ConsignmentsPage />);
    fireEvent.click(screen.getByRole('button', { name: /Κομμάτια έξω/ }));
    expect(screen.queryByRole('region', { name: 'Δελτίο ΠΑΡ-000001' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Χρυσοχοείο Παπαδόπουλου.*2 τεμ/ }));
    expect(screen.getByRole('region', { name: 'Δελτίο ΠΑΡ-000001' })).toBeTruthy();
  });

  it('στον πλασιέ δεν φαίνεται κανένα ποσό μέχρι να ανοίξει τον πελάτη, ούτε σε μεγάλη οθόνη', () => {
    width(true);
    mocks.controller = controller({ isSeller: true, isAdmin: false, canSeeCost: false });
    render(<ConsignmentsPage />);
    expect(document.body.textContent).not.toContain('€');
    fireEvent.click(screen.getByRole('button', { name: /Κομμάτια έξω/ }));
    expect(document.body.textContent).not.toContain('€');
    fireEvent.click(screen.getByRole('button', { name: /Χρυσοχοείο Παπαδόπουλου.*2 τεμ/ }));
    expect(screen.getByRole('region', { name: 'Δελτίο ΠΑΡ-000001' }).textContent).toContain('€');
  });
});

describe('νέα Παρακαταθήκη', () => {
  it('διαλέγει πελάτη, σαρώνει δύο φορές τον ίδιο κωδικό και δημιουργεί', async () => {
    const onClose = vi.fn();
    render(<QuickConsignmentForm ctl={asController()} onClose={onClose} />);

    const customer = screen.getByRole('combobox', { name: 'Πελάτης' });
    fireEvent.focus(customer);
    type(customer, 'ιωαν');
    enter(customer);
    expect(screen.getByText('Κόσμημα Ιωάννου')).toBeTruthy();

    const code = screen.getByRole('combobox', { name: 'Κωδικός προϊόντος' });
    type(code, 'da100x 52');
    enter(code);
    type(code, 'DA100X 52 x2');
    enter(code);

    const row = screen.getByRole('listitem', { name: 'Τεμάχιο DA100X' });
    expect((within(row).getByLabelText('Ποσότητα') as HTMLInputElement).value).toBe('3');
    expect((within(row).getByLabelText('Τιμή ανά τεμάχιο') as HTMLInputElement).value).toBe('25');
    type(within(row).getByLabelText('Τιμή ανά τεμάχιο'), '22,5');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Δημιουργία & παράδοση/ })); });
    const [groups, handoffNow] = mocks.controller.createConsignments.mock.calls[0];
    expect(handoffNow).toBe(true);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ customer_id: 'c2', source_warehouse_id: 'w1' });
    expect(groups[0].lines).toEqual([expect.objectContaining({ product_sku: 'DA100', variant_suffix: 'X', size_info: '52', quantity: 3, locked_unit_price: 22.5 })]);
    expect(onClose).toHaveBeenCalled();
  });

  it('ζητά παραλλαγή όταν γραφτεί μόνο το μητρώο και δέχεται την επιλογή με τα βελάκια', () => {
    render(<QuickConsignmentForm ctl={asController()} presetCustomerId="c1" onClose={vi.fn()} />);
    const code = screen.getByRole('combobox', { name: 'Κωδικός προϊόντος' });
    fireEvent.focus(code);
    type(code, 'DA100');
    enter(code);
    expect(screen.getByRole('alert').textContent).toContain('DA100');
    expect(screen.queryByRole('listitem', { name: /Τεμάχιο/ })).toBeNull();

    fireEvent.keyDown(code, { key: 'ArrowDown' });
    fireEvent.keyDown(code, { key: 'ArrowDown' });
    enter(code);
    expect(screen.getByRole('listitem', { name: 'Τεμάχιο DA100X' })).toBeTruthy();
    // Ο πελάτης κρατά ήδη αυτόν τον κωδικό.
    expect(screen.getByText('ο πελάτης έχει ήδη 2 τεμ.')).toBeTruthy();
  });

  it('άγνωστος κωδικός με Enter δεν προσθέτει «παρόμοιο» προϊόν, ενώ ο μισός συμπληρώνεται', () => {
    render(<QuickConsignmentForm ctl={asController()} presetCustomerId="c1" onClose={vi.fn()} />);
    const code = screen.getByRole('combobox', { name: 'Κωδικός προϊόντος' });
    fireEvent.focus(code);
    // Ο κατάλογος προτείνει το MN200 λόγω των ψηφίων, αλλά δεν είναι αυτό που σαρώθηκε.
    type(code, 'ZZ200');
    enter(code);
    expect(screen.queryByRole('listitem', { name: /Τεμάχιο/ })).toBeNull();
    expect(screen.getByRole('alert').textContent).toContain('Δεν βρέθηκε');

    type(code, 'MN2');
    enter(code);
    expect(screen.getByRole('listitem', { name: 'Τεμάχιο MN200' })).toBeTruthy();
  });

  it('η «Αλλαγή» πελάτη ανοίγει αμέσως τη λίστα', () => {
    render(<QuickConsignmentForm ctl={asController()} presetCustomerId="c1" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Αλλαγή$/ }));
    fireEvent.click(screen.getByRole('option', { name: /Ιωάννου/ }));
    expect(screen.getByText('Κόσμημα Ιωάννου')).toBeTruthy();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('το Escape στην αναζήτηση κλείνει τις προτάσεις, όχι το παράθυρο', () => {
    const onClose = vi.fn();
    render(<QuickConsignmentForm ctl={asController()} presetCustomerId="c1" onClose={onClose} />);
    const code = screen.getByRole('combobox', { name: 'Κωδικός προϊόντος' });
    fireEvent.focus(code);
    type(code, 'MN2');
    expect(screen.getByRole('listbox')).toBeTruthy();
    fireEvent.keyDown(code, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });
});
