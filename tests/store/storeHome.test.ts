import { describe, expect, it } from 'vitest';
import { buildStoreTasks, findStoreMatches, newestStoreProducts } from '../../components/employee/storeHome';
import { getStoreCatalogIndex } from '../../components/employee/storeCatalog';
import { buildConsignmentAccounts, bundleConsignments } from '../../features/consignments';
import { Gender, PlatingType, ProductionStage } from '../../types';

const product = (sku: string, extra: Record<string, unknown> = {}) => ({
    sku, category: 'Βραχιόλι', gender: Gender.Men, plating_type: PlatingType.None, recipe: [], selling_price: 10, available_qty: 0, variants: [], ...extra,
}) as any;

const catalogue = [
    product('XBR020', { created_at: '2026-01-01', image_url: 'x.webp' }),
    product('BR020', { created_at: '2026-03-01', image_url: 'b.webp', variants: [
        { suffix: 'PCO', selling_price: 30, available_qty: 2 },
        { suffix: 'PMAX', selling_price: 20, available_qty: 1 },
    ] }),
    product('BR0201', { created_at: '2026-04-01' }),
];

describe('store counter lookup', () => {
    const index = getStoreCatalogIndex(catalogue, []);

    it('puts the exact code first and sums the stock of its variants', () => {
        const { matches, total } = findStoreMatches(index, 'br020', 3);
        expect(total).toBe(3);
        expect(matches.map((m) => m.product.sku)).toEqual(['BR020', 'BR0201', 'XBR020']);
        expect(matches[0]).toMatchObject({ variant: null, stock: 3, price: 20, from: true });
    });

    it('answers with the one variant the code names', () => {
        const { matches } = findStoreMatches(index, 'BR020PCO', 3);
        expect(matches).toHaveLength(1);
        expect(matches[0]).toMatchObject({ stock: 2, price: 30, from: false });
        expect(matches[0].variant?.suffix).toBe('PCO');
    });

    it('keeps the product when several codes fit, and finds nothing for an empty query', () => {
        const two = getStoreCatalogIndex([...catalogue, product('ZBR020P')], []);
        expect(findStoreMatches(two, 'BR020P', 3).matches[0]).toMatchObject({ variant: null, stock: 3 });
        expect(findStoreMatches(index, '  ', 3)).toEqual({ matches: [], total: 0 });
    });

    it('lists every variant with its own price when one code is left', () => {
        const { matches } = findStoreMatches(index, 'BR020P', 3);
        expect(matches.map((m) => [m.variant?.suffix, m.price, m.stock])).toEqual([['PMAX', 20, 1], ['PCO', 30, 2]]);
    });

    it('shows the newest codes that have a photograph', () => {
        expect(newestStoreProducts(index).map((m) => m.product.sku)).toEqual(['BR020', 'XBR020']);
    });
});

describe('store tasks', () => {
    const customerName = (id: string) => ({ a: 'Άννα', b: 'Βασίλης', c: 'Γιώργος' })[id] || id;
    const consignment = (id: string, customer: string, due: string) => ({ id, customer_id: customer, status: 'active', review_due_at: due, created_at: '2026-01-01' });
    const line = (id: string, parent: string) => ({ id, consignment_id: parent, product_sku: 'BR020', quantity: 2, pending_quantity: 2, sold_quantity: 0, returned_quantity: 0, unit_price: 10 });
    const accounts = buildConsignmentAccounts(bundleConsignments({
        consignments: [consignment('1', 'a', '2026-02-01'), consignment('2', 'b', '2026-02-01'), consignment('3', 'c', '2026-02-01')],
        consignmentLines: [line('l1', '1'), line('l2', '2'), line('l3', '3')],
        consignmentSettlements: [], consignmentReturns: [{ id: 'r', consignment_line_id: 'l1', status: 'inspection' }],
    } as any, new Date('2026-03-01T10:00:00')));

    it('names who waits and leaves out what the store does not handle', () => {
        const tasks = buildStoreTasks({
            accounts, customerName,
            repairs: [
                { status: 'ready_for_return', customer_id: 'a' }, { status: 'ready_for_return', customer_id: 'b', is_archived: true }, { status: 'delivered', customer_id: 'c' },
            ] as any,
            batches: [
                { current_stage: ProductionStage.Labeling, quantity: 4 }, { current_stage: ProductionStage.Labeling, quantity: 9, order_id: 'o' }, { current_stage: ProductionStage.Ready, quantity: 7 },
            ] as any,
        });
        expect(tasks.map((t) => t.id)).toEqual(['repairs-ready', 'review-overdue', 'returns', 'production']);
        expect(tasks[0]).toMatchObject({ title: '1 επισκευή έτοιμη για παράδοση', detail: 'Άννα' });
        expect(tasks[1].title).toBe('3 πελάτες με περασμένο επανέλεγχο');
        expect(tasks[1].detail).toMatch(/ και 1 ακόμη$/);
        expect(tasks[3].title).toBe('4 τεμάχια στη ροή παραγωγής');
    });

    it('is empty when nothing waits', () => {
        expect(buildStoreTasks({ accounts: [], repairs: [], batches: [], customerName })).toEqual([]);
    });
});
