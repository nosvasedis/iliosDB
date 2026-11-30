// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ConsignmentsPage from '../../components/customerService/consignments/ConsignmentsPage';
import QuickConsignmentForm from '../../components/customerService/consignments/QuickConsignmentForm';
import RepairsPage from '../../components/customerService/repairs/RepairsPage';
import QuickRepairForm from '../../components/customerService/repairs/QuickRepairForm';
import type { ServiceController } from '../../components/customerService/useServiceController';
import { buildCustomerServiceStats, summarizeConsignment } from '../../features/customerService';

const mocks = vi.hoisted(() => ({ controller: null as any }));

vi.mock('../../components/customerService/useServiceController', () => ({ useServiceController: () => mocks.controller }));
vi.mock('../../hooks/api/useInventory', () => ({ useInventoryAvailability: () => ({ data: [] }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ({ showToast: vi.fn(), confirm: vi.fn() }) }));
vi.mock('../../features/customerService/repository', () => ({ customerServiceRepository: { getAttachmentSignedUrl: vi.fn() } }));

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
    customerStats: buildCustomerServiceStats([{ customerId: 'c1', status: 'active', summary: bundle.summary }], []),
    consignmentBundles: [bundle], existingOrderLineIds: new Set(), consignmentSaleOptions: [], chargeByRepairId: new Map(),
    liveRepairBatch: () => undefined, movingRepairId: null, operation: null, setOperation: vi.fn(),
    createConsignments: vi.fn(async () => true), createRepairIntake: vi.fn(async () => true),
    handoffConsignment: vi.fn(), checkConsignmentInventory: vi.fn(),
    actions: { createBulkConsignments: {}, updatePendingConsignment: {} },
    ...overrides,
  };
}

const asController = () => mocks.controller as ServiceController;
const type = (element: Element, value: string) => fireEvent.change(element, { target: { value } });
const enter = (element: Element) => fireEvent.keyDown(element, { key: 'Enter' });

beforeEach(() => { window.localStorage.clear(); mocks.controller = controller(); });
afterEach(cleanup);

describe('οθόνη Παρακαταθηκών', () => {
  it('φιλτράρει από την αναζήτηση διαλέγοντας πελάτη ή κωδικό, και ανοίγει τις λεπτομέρειες', () => {
    render(<ConsignmentsPage />);
    expect(screen.getByRole('button', { name: /Χρυσοχοείο Παπαδόπουλου · ΠΑΡ-000001/ })).toBeTruthy();

    const search = screen.getByRole('combobox', { name: 'Αναζήτηση' });
    fireEvent.focus(search);
    type(search, 'papado');
    enter(search);
    expect(screen.getByRole('button', { name: 'Αφαίρεση φίλτρου πελάτη' })).toBeTruthy();

    type(search, 'da100');
    fireEvent.click(screen.getByRole('option', { name: /DA100X/ }));
    expect(screen.getByRole('button', { name: 'Αφαίρεση φίλτρου κωδικού' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Χρυσοχοείο Παπαδόπουλου · ΠΑΡ-000001/ }));
    const drawer = screen.getByRole('dialog');
    fireEvent.click(within(drawer).getByRole('button', { name: /Πώληση/ }));
    expect(mocks.controller.setOperation).toHaveBeenCalledWith({ kind: 'sale', line });
  });

  it('δείχνει πού αλλού υπάρχουν αποτελέσματα όταν το στάδιο είναι άδειο', () => {
    render(<ConsignmentsPage />);
    fireEvent.click(screen.getByRole('button', { name: /Ολοκληρωμένες/ }));
    fireEvent.click(screen.getByRole('button', { name: /Εμφάνιση «Εκκρεμείς»/ }));
    expect(screen.getByRole('button', { name: /ΠΑΡ-000001/ })).toBeTruthy();
  });

  it('αλλάζει προβολές χωρίς σφάλματα', () => {
    render(<ConsignmentsPage />);
    for (const name of ['Πίνακας', 'Ανά πελάτη', 'Κινήσεις', 'Κάρτες']) {
      fireEvent.click(screen.getByRole('button', { name }));
      expect(screen.getByRole('button', { name }).getAttribute('aria-pressed')).toBe('true');
    }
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

describe('οθόνη Επισκευών', () => {
  it('δείχνει την επισκευή, αλλάζει προβολές και ανοίγει την παράδοση', () => {
    render(<RepairsPage />);
    const card = screen.getByRole('button', { name: /Κόσμημα Ιωάννου · ΕΠ-000001/ });
    fireEvent.click(within(card).getByRole('button', { name: /Παράδοση στον πελάτη/ }));
    expect(mocks.controller.setOperation).toHaveBeenCalledWith({ kind: 'deliver', item: repair });
    for (const name of ['Κάρτες', 'Ανά πελάτη', 'Ιστορικό', 'Κινήσεις', 'Πίνακας']) {
      fireEvent.click(screen.getByRole('button', { name }));
    }
    fireEvent.click(screen.getByRole('button', { name: /Κόσμημα Ιωάννου · ΕΠ-000001/ }));
    expect(screen.getByRole('dialog').textContent).toContain('Σπασμένο κούμπωμα');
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
