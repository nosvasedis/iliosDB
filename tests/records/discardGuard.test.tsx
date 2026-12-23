// @vitest-environment jsdom
import React from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BulkConsignmentWorkbench from '../../components/consignments/BulkConsignmentWorkbench';
import ConsignmentEditModal from '../../components/consignments/ConsignmentEditModal';
import ConsignmentOperations from '../../components/consignments/ConsignmentOperations';
import RepairOperations from '../../components/repairs/RepairOperations';
import QuickConsignmentForm from '../../components/consignments/QuickConsignmentForm';
import QuickRepairForm from '../../components/repairs/QuickRepairForm';
import { CONSIGNMENT_BULK_DRAFT_STORAGE_KEY } from '../../features/consignments';

const ui = vi.hoisted(() => ({ confirm: vi.fn(), showToast: vi.fn() }));
vi.mock('../../hooks/api/useInventory', () => ({ useInventoryAvailability: () => ({ data: [] }) }));
vi.mock('../../components/UIProvider', () => ({ useUI: () => ui }));

const customers = [{ id: 'c1', full_name: 'Κόσμημα Ιωάννου' }];
const products = [{ sku: 'MN200', prefix: 'MN', category: 'Μενταγιόν', gender: 'Women', selling_price: 40, variants: [] }] as any[];
const warehouses = [{ id: 'w1', name: 'Κεντρική' }];
const controller = (overrides = {}) => ({
  customers, products, orders: [], sourceWarehouses: warehouses, customerNotes: new Map(), customerById: new Map(), customerName: () => 'Κόσμημα Ιωάννου', setOperation: vi.fn(), warehouses, consignmentBundles: [],
  existingOrderLineIds: new Set(), consignmentSaleOptions: [], canSeeCost: true, productBySku: new Map(products.map((product) => [product.sku, product])),
  createRepairIntake: vi.fn(async () => true), createConsignments: vi.fn(async () => true), ...overrides,
}) as any;

beforeEach(() => { ui.confirm.mockReset(); window.localStorage.clear(); });
afterEach(cleanup);

const escape = () => act(async () => { fireEvent.keyDown(document, { key: 'Escape' }); });
const press = (name: string | RegExp) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
const clickOutside = () => act(async () => { fireEvent.mouseDown(screen.getByRole('dialog')); });
const addPiece = () => {
  const code = screen.getByRole('combobox', { name: 'Κωδικός προϊόντος' });
  fireEvent.change(code, { target: { value: 'MN200' } });
  fireEvent.keyDown(code, { key: 'Enter' });
};

describe.each([
  ['consignment', QuickConsignmentForm, /Δημιουργία & παράδοση/, 'createConsignments'],
  ['repair', QuickRepairForm, /^Παραλαβή$/, 'createRepairIntake'],
] as const)('new %s form', (kind, Form, submitName, save) => {
  const fill = () => { if (kind === 'repair') fireEvent.click(screen.getByRole('button', { name: 'Κόλληση' })); else addPiece(); };

  it('closes at once while nothing is entered', async () => {
    const onClose = vi.fn();
    render(<Form ctl={controller()} presetCustomerId="c1" onClose={onClose} />);
    await escape();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ui.confirm).not.toHaveBeenCalled();
  });

  it.each([
    ['Escape', escape],
    ['X', () => press('Κλείσιμο')],
    ['cancel', () => press('Άκυρο')],
    ['a click outside', clickOutside],
  ])('asks once before %s drops the input', async (_route, close) => {
    const onClose = vi.fn();
    render(<Form ctl={controller()} presetCustomerId="c1" onClose={onClose} />);
    fill();
    ui.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await close();
    expect(ui.confirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
    await close();
    expect(ui.confirm).toHaveBeenCalledTimes(2);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('ignores closing while saving and closes without a question after success', async () => {
    let finish!: (ok: boolean) => void;
    const onClose = vi.fn();
    render(<Form ctl={controller({ [save]: vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve; })) })} presetCustomerId="c1" onClose={onClose} />);
    fill();
    await press(submitName);
    await escape();
    await clickOutside();
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => { finish(true); });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ui.confirm).not.toHaveBeenCalled();
  });
});

it('asks before switching a filled consignment to bulk creation', async () => {
  const onOpenBulk = vi.fn();
  render(<QuickConsignmentForm ctl={controller()} presetCustomerId="c1" onClose={vi.fn()} onOpenBulk={onOpenBulk} />);
  addPiece();
  ui.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  await press(/Μαζική δημιουργία/);
  expect(onOpenBulk).not.toHaveBeenCalled();
  await press(/Μαζική δημιουργία/);
  expect(onOpenBulk).toHaveBeenCalledTimes(1);
});

it('asks before dropping changes to a pending consignment', async () => {
  const onClose = vi.fn();
  render(<ConsignmentEditModal
    entry={{ id: 'p1', code: 'ΠΑΡ-1', customer_id: 'c1', source_warehouse_id: 'w1', review_due_at: '2026-12-30', notes: '' } as any}
    lines={[]} customers={customers} products={products} warehouses={warehouses} canSeeCost saving={false} onClose={onClose} onSubmit={vi.fn()}
  />);
  fireEvent.change(screen.getByLabelText('Σημείωση'), { target: { value: 'νέα σημείωση' } });
  ui.confirm.mockResolvedValueOnce(false);
  await escape();
  expect(ui.confirm).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

describe('windows that record a movement', () => {
  const line = { id: 'l1', product_sku: 'MN200', variant_suffix: '', size_info: '', quantity: 2, pending_quantity: 2, sold_quantity: 0, returned_quantity: 0, locked_unit_price: 40 } as any;
  const entry = { id: 'p1', code: 'ΠΑΡ-1', customer_id: 'c1', status: 'active' } as any;
  const bundle = { entry, lines: [line], settlements: [], returns: [], summary: { pending: 2, due: 0, openReturns: 0 } };
  const repair = { id: 'r1', code: 'ΕΠ-1', customer_id: 'c1', status: 'quality_check' } as any;

  it.each([
    ['sale', ConsignmentOperations, { kind: 'sale', line }, () => fireEvent.click(screen.getByRole('button', { name: 'Αύξηση' }))],
    ['payment', ConsignmentOperations, { kind: 'payment', settlement: { id: 's1', total_amount: 40, paid_amount: 0 } }, () => fireEvent.click(screen.getByRole('radio', { name: 'Κάρτα' }))],
    ['settlement', ConsignmentOperations, { kind: 'settle', entry }, () => fireEvent.click(screen.getByRole('button', { name: /Πουλήθηκαν όλα/ }))],
    ['offer', ConsignmentOperations, { kind: 'offer', entry }, () => fireEvent.change(screen.getByLabelText('Αιτιολογία προσφοράς'), { target: { value: 'συμφωνία' } })],
    ['deletion', ConsignmentOperations, { kind: 'delete-consignment', entry }, () => fireEvent.change(screen.getByLabelText('Αιτιολογία διαγραφής'), { target: { value: 'λάθος' } })],
    ['repair charge', RepairOperations, { kind: 'charge', item: repair }, () => fireEvent.click(screen.getByRole('radio', { name: 'Δωρεάν / εγγύηση' }))],
    ['repair rework', RepairOperations, { kind: 'quality', item: repair, passed: false }, () => fireEvent.change(screen.getByRole('textbox'), { target: { value: 'γδάρσιμο' } })],
  ] as const)('%s: asks before dropping what was entered', async (_name, Dialog: any, operation, fill) => {
    const ctl = controller({ operation, consignmentBundles: [bundle], chargeByRepairId: new Map(), data: { consignmentSettlements: [] } });
    render(<Dialog ctl={ctl} />);
    fill();
    ui.confirm.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    await escape();
    expect(ui.confirm).toHaveBeenCalledTimes(1);
    expect(ctl.setOperation).not.toHaveBeenCalled();
    await escape();
    expect(ctl.setOperation).toHaveBeenCalledWith(null);
  });
});

describe('bulk creation', () => {
  const renderBulk = (props = {}) => {
    const onClose = vi.fn();
    const view = render(<BulkConsignmentWorkbench customers={customers} products={products} orders={NO_ORDERS} existingOrderLineIds={NO_LINES} warehouses={warehouses} canSeeCost onClose={onClose} onSubmit={vi.fn(async () => true)} saving={false} {...props} />);
    return { onClose, view };
  };
  const NO_ORDERS: any[] = [];
  const NO_LINES = new Set<string | null>();

  it('keeps the pieces in the local draft, so closing needs no question', async () => {
    const { onClose, view } = renderBulk();
    addPiece();
    await escape();
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(ui.confirm).not.toHaveBeenCalled();
    view.unmount();
    renderBulk();
    expect(within(screen.getByRole('dialog')).getByRole('listitem', { name: 'Τεμάχιο MN200' })).toBeTruthy();
  });

  it('asks when shared defaults were changed but not applied', async () => {
    const { onClose } = renderBulk();
    fireEvent.change(screen.getByLabelText('Κοινή σημείωση'), { target: { value: 'έκθεση' } });
    ui.confirm.mockResolvedValueOnce(false);
    await escape();
    expect(ui.confirm).toHaveBeenCalledTimes(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('does not ask when changed defaults already reached a later customer', async () => {
    const { onClose } = renderBulk();
    addPiece();
    fireEvent.change(screen.getByLabelText('Κοινή σημείωση'), { target: { value: 'έκθεση' } });
    fireEvent.change(document.querySelector('input[type="date"]')!, { target: { value: '2027-03-01' } });
    await press(/Προσθήκη πελάτη|Νέος πελάτης|Επόμενος πελάτης/);
    await escape();
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each([[false, true], [true, false]])('when saving returns %s the local draft remains: %s', async (saved, remains) => {
    window.localStorage.setItem(CONSIGNMENT_BULK_DRAFT_STORAGE_KEY, 'x');
    const onSubmit = vi.fn(async () => saved);
    renderBulk({ onSubmit });
    addPiece();
    const customer = screen.getByRole('combobox', { name: 'Πελάτης' });
    fireEvent.focus(customer);
    fireEvent.change(customer, { target: { value: 'Ιωάννου' } });
    fireEvent.keyDown(customer, { key: 'Enter' });
    await press('Δημιουργία όλων');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(CONSIGNMENT_BULK_DRAFT_STORAGE_KEY) !== null).toBe(remains);
  });
});
