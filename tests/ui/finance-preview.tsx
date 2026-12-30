// Synthetic browser fixture for Έσοδα & έξοδα: seeded queries, writes stay in memory, no live database calls.
// Open with ?mobile for the phone screen, ?empty for a first day without any records.
import React from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../../index.css';
import { OrderStatus, type Customer, type Order, type Supplier } from '../../types';
import FinancePage from '../../components/finance/FinancePage';
import MobileFinance from '../../components/finance/MobileFinance';
import { UIProvider } from '../../components/UIProvider';
import { financeKeys } from '../../features/finance/keys';
import { addDays, toIsoDate } from '../../features/finance/financeMath';
import { financeRepository } from '../../features/finance/repository';
import type { FinanceExpense, FinanceExpensePayment, FinanceReceipt, FinanceWorkspace } from '../../features/finance/types';
import { api } from '../../lib/supabase';

const query = new URLSearchParams(location.search);
const empty = query.has('empty');
const today = toIsoDate(new Date());
const ago = (days: number) => addDays(today, -days);

const customers = ['Κοσμήματα Αιγαίο', 'Ασημένια Στιγμή', 'Χρυσό Μίτο', 'Γαλάζια Πέτρα'].map((full_name, i) => ({ id: `c${i}`, full_name })) as Customer[];
const suppliers: Supplier[] = [
  { id: 'dei', name: 'Δοκιμή Ρεύμα', kind: 'utility' }, { id: 'stones', name: 'Πέτρες Δοκιμή', kind: 'supplier', payment_terms_days: 30, default_category_id: 'stones' },
  { id: 'setter', name: 'Καρφωτής Δοκιμή', kind: 'worker', default_category_id: 'work' }, { id: 'phone', name: 'Δοκιμή Τηλέφωνο', kind: 'utility' },
];
const orders = [
  ['ORD-101', 0, 1240, 95, OrderStatus.Delivered], ['ORD-114', 0, 620, 40, OrderStatus.Delivered], ['ORD-120', 1, 860.5, 35, OrderStatus.Delivered],
  ['ORD-133', 2, 2150, 12, OrderStatus.Delivered], ['ORD-140', 3, 430, 4, OrderStatus.Delivered], ['ORD-151', 1, 990, 2, OrderStatus.Pending],
].map(([id, c, total_price, days, status]) => ({ id, customer_id: `c${c}`, customer_name: customers[c as number].full_name, total_price, created_at: ago(days as number), status, items: [], vat_rate: 0 })) as unknown as Order[];
const category = (id: string, name: string, icon: string, color: string, parent_id: string | null = null, link_kind: string | null = null, position = 0) => ({ id, name, icon, color, parent_id, link_kind, nature: 'variable', position, is_archived: false });
const expense = (id: string, category_id: string, description: string, amount: number, days: number, over: Partial<FinanceExpense> = {}): FinanceExpense => ({
  id, category_id, description, expense_date: ago(days), due_date: ago(days), lines: [], amount_net: amount, vat_rate: 0, vat_amount: 0, amount_gross: amount, billing: 'T', paid_amount: 0, status: 'unpaid', source_kind: 'manual', ...over,
});
const paid = { paid_amount: 0, status: 'paid' } as const;
let db: FinanceWorkspace = {
  categories: [
    category('bills', 'Λογαριασμοί', 'zap', '#ca8a04'), category('power', 'Ρεύμα', 'zap', '#ca8a04', 'bills', 'utility'), category('phone', 'Τηλέφωνο', 'phone', '#0284c7', 'bills', 'utility'),
    category('mats', 'Υλικά', 'gem', '#7c3aed'), category('stones', 'Πέτρες', 'gem', '#7c3aed', 'mats', 'stones'), category('work', 'Εργασία συνεργατών', 'hammer', '#0f766e', null, 'worker'),
    category('rent', 'Ενοίκιο', 'home', '#b45309'), category('sellers', 'Προμήθειες πλασιέ', 'handshake', '#be185d', null, 'seller_commission'),
  ] as FinanceWorkspace['categories'],
  expenses: empty ? [] : [
    expense('e1', 'power', 'Λογαριασμός ρεύματος', 184.3, 8, { party_id: 'dei', due_date: ago(1) }),
    expense('e2', 'stones', 'Ζιργκόν 3mm', 640, 40, { party_id: 'stones', due_date: ago(10) }),
    expense('e3', 'stones', 'Αιματίτης σειρές', 210, 6, { party_id: 'stones', due_date: addDays(today, 24) }),
    expense('e4', 'work', 'Καρφώματα', 320, 5, { party_id: 'setter', billing: 'X', ...paid, paid_amount: 320 }),
    expense('e5', 'rent', 'Ενοίκιο εργαστηρίου', 700, 3, { ...paid, paid_amount: 700 }),
    expense('e6', 'rent', 'Επισκευή πόρτας', 85, 2, { billing: 'X', due_date: addDays(today, 3) }),
    expense('e7', 'phone', 'Κινητό', 32.9, 70, { party_id: 'phone', ...paid, paid_amount: 32.9 }), expense('e8', 'phone', 'Κινητό', 32.9, 35, { party_id: 'phone', ...paid, paid_amount: 32.9 }),
    expense('x1', 'phone', 'Κινητό', 33, 0, { party_id: 'phone', status: 'expected', source_kind: 'recurring', recurring_id: 'r1', source_id: `r1:${today}` }),
  ],
  expensePayments: empty ? [] : [['p1', 'e4', 'setter', 320, 4, 'X'], ['p2', 'e5', null, 700, 3, 'T'], ['p3', 'e7', 'phone', 32.9, 70, 'T'], ['p4', 'e8', 'phone', 32.9, 35, 'T']]
    .map(([id, expense_id, party_id, amount, days, billing]) => ({ id, expense_id, party_id, amount, billing, method: 'bank', paid_at: ago(days as number) })) as FinanceExpensePayment[],
  recurring: empty ? [] : [{ id: 'r1', category_id: 'phone', party_id: 'phone', description: 'Κινητό', estimated_amount: 33, billing: 'T', frequency: 'monthly', day_of_period: Number(today.slice(8)), next_due: today, is_active: true }],
  rateCards: [], statements: [], customerTerms: [{ customer_id: 'c2', default_mode: 'split', t_percent: 60 }], orderBilling: [],
  assignments: empty ? [] : [{ id: 'a1', batch_id: 'b1', stage: 'setting', party_id: 'setter', quantity: 12, sku: 'DA001', assigned_at: ago(6), statement_id: null }],
  receipts: empty ? [] : [['q1', 'c0', 'ORD-101', 400, 6], ['q2', 'c2', 'ORD-133', 900, 2], ['q3', 'c1', null, 300, 33]]
    .map(([id, customer_id, order_id, amount, days]) => ({ id, customer_id, order_id, amount, billing: 'T', method: 'cash', received_at: ago(days as number) })) as FinanceReceipt[],
};

const put = <T extends { id?: string }>(list: T[], row: any): { list: T[]; row: T } => {
  const id = row.id || crypto.randomUUID();
  const next = { ...list.find((item) => item.id === id), ...row, id } as T;
  return { list: [...list.filter((item) => item.id !== id), next], row: next };
};
/** The database does this with triggers. */
const settle = () => {
  db.expenses = db.expenses.map((row) => {
    if (row.status === 'expected') return row;
    const paid_amount = db.expensePayments.filter((payment) => payment.expense_id === row.id).reduce((sum, payment) => sum + payment.amount, 0);
    return { ...row, paid_amount, status: paid_amount >= row.amount_gross - 0.005 ? 'paid' : paid_amount > 0 ? 'partial' : 'unpaid' };
  });
};
const writes: Array<{ table: string; row: any }> = [];
(window as any).financeWrites = writes;
const saver = (table: keyof FinanceWorkspace) => async (row: any) => {
  const result = put(db[table] as any[], row);
  db = { ...db, [table]: result.list };
  writes.push({ table, row: result.row });
  settle();
  return result.row;
};
const batchSaver = (table: 'receipts' | 'expensePayments') => async (rows: Array<FinanceReceipt | FinanceExpensePayment>) => {
  const existing = new Set(db[table].map(row => row.id));
  for (const row of rows) {
    if (existing.has(row.id)) throw new Error('Η προηγούμενη καταχώριση υπάρχει ήδη.');
    existing.add(row.id);
  }
  db = { ...db, [table]: [...db[table], ...rows] };
  writes.push(...rows.map(row => ({ table, row })));
  settle();
};
const remover = (table: keyof FinanceWorkspace) => async (id: string) => { db = { ...db, [table]: (db[table] as any[]).filter((row) => row.id !== id) }; settle(); };
Object.assign(financeRepository, {
  getWorkspace: async () => ({ ...db }),
  saveCategory: saver('categories'), saveExpense: saver('expenses'), savePayment: saver('expensePayments'), saveRecurring: saver('recurring'), saveReceipt: saver('receipts'), saveRateCard: saver('rateCards'), saveStatement: saver('statements'),
  savePaymentBatch: batchSaver('expensePayments'), saveReceiptBatch: batchSaver('receipts'),
  deleteExpense: remover('expenses'), deletePayment: remover('expensePayments'), deleteReceipt: remover('receipts'), deleteRecurring: remover('recurring'),
  insertExpensesIgnoringDuplicates: async () => undefined,
  saveCustomerTerms: async (row: any) => { db = { ...db, customerTerms: [...db.customerTerms.filter((item) => item.customer_id !== row.customer_id), row] }; return row; },
  saveOrderBilling: async (row: any) => { db = { ...db, orderBilling: [...db.orderBilling.filter((item) => item.order_id !== row.order_id), row] }; writes.push({ table: 'orderBilling', row }); return row; },
});
api.saveSupplier = (async (supplier: any) => { suppliers.push({ ...supplier, id: supplier.id || crypto.randomUUID() }); return { error: null }; }) as typeof api.saveSupplier;
api.getSuppliers = (async () => [...suppliers]) as typeof api.getSuppliers;

settle();
const cache = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity, refetchOnMount: false, refetchOnWindowFocus: false } } });
for (const [key, value] of [[['orders'], empty ? [] : orders], [['orders', 'shipments'], []], [['orders', 'shipment-items'], []], [['materials'], []], [['settings'], {}], [['collections'], []], [['sellers'], []], [['legal_documents'], []], [['customers'], customers], [['suppliers'], suppliers], [['production', 'batches'], []], [['offers'], []]] as const) cache.setQueryData(key, value);
cache.setQueryData(financeKeys.workspace(), { ...db });
const originalFetch = window.fetch.bind(window);
window.fetch = (request, options) => {
  const url = new URL(typeof request === 'string' ? request : request instanceof URL ? request.href : request.url, location.href);
  if (url.origin !== location.origin) return Promise.reject(new Error('Remote calls disabled in synthetic fixture'));
  return originalFetch(request, options);
};

const settings = { silver_price_gram: 1, loss_percentage: 0, barcode_width_mm: 50, barcode_height_mm: 30, retail_barcode_width_mm: 72, retail_barcode_height_mm: 10, last_calc_silver_price: 1 };
const root = createRoot(document.getElementById('root')!);
root.render(
  <QueryClientProvider client={cache}><UIProvider>
    {query.has('mobile')
      ? <MobileFinance products={[]} settings={settings} onOpenAnalytics={() => {}} />
      : <main className="mx-auto max-w-7xl p-6"><FinancePage products={[]} settings={settings} onNavigate={() => {}} onPrintAnalytics={() => {}} /></main>}
  </UIProvider></QueryClientProvider>,
);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
