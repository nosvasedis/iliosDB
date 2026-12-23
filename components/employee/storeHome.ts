import type { ProductionBatch, Product, RepairItem } from '../../types';
import { ProductionStage } from '../../types';
import type { ConsignmentAccount } from '../../features/consignments';
import { repairColumn } from '../../features/repairs';
import type { EmployeePage } from '../../surfaces/pageIds';
import type { Tone } from '../ui/kit';
import { formatNumber } from '../../utils/numberFormat';
import { formatCurrency } from '../../utils/pricingEngine';
import { findProducts, newestProducts, type ProductMatch } from '../../features/catalog/codeLookup';
import { STORE_RETAIL_MULTIPLIER, type StoreCatalogIndex } from './storeCatalog';

export interface StoreTask {
    id: string;
    page: EmployeePage;
    tone: Tone;
    title: string;
    detail: string;
}

interface StoreTaskSource {
    accounts: readonly ConsignmentAccount[];
    repairs: readonly RepairItem[];
    batches: readonly ProductionBatch[];
    customerName: (id: string) => string;
}

const one = (count: number, singular: string, plural: string) => `${formatNumber(count)} ${count === 1 ? singular : plural}`;

/** «Α, Β και 3 ακόμη» */
function nameList(ids: readonly string[], customerName: (id: string) => string): string {
    const unique = [...new Set(ids)];
    const shown = unique.slice(0, 2).map(customerName).join(', ');
    const rest = unique.length - 2;
    return rest > 0 ? `${shown} και ${formatNumber(rest)} ακόμη` : shown;
}

/** Batches the store moves itself: pieces without an order, before they are ready. */
const STORE_STAGES: ReadonlySet<ProductionStage> = new Set([ProductionStage.Polishing, ProductionStage.Assembly, ProductionStage.Labeling]);

/** What waits for the store today, most pressing first. */
export function buildStoreTasks({ accounts, repairs, batches, customerName }: StoreTaskSource): StoreTask[] {
    const tasks: StoreTask[] = [];
    const add = (task: StoreTask, when: boolean) => { if (when) tasks.push(task); };

    const open = repairs.filter((item) => !item.is_archived);
    const ready = open.filter((item) => repairColumn(item) === 'ready');
    const quality = open.filter((item) => repairColumn(item) === 'quality');
    const overdue = accounts.filter((account) => account.overdue);
    const soon = accounts.filter((account) => account.dueSoon && !account.overdue);
    const returned = accounts.filter((account) => account.returnsToCheck > 0);
    const handoff = accounts.filter((account) => account.waitingHandoff > 0);
    const owing = accounts.filter((account) => account.due > 0);
    const moving = batches.filter((batch) => !batch.order_id && STORE_STAGES.has(batch.current_stage));

    const names = (list: readonly ConsignmentAccount[]) => nameList(list.map((account) => account.customerId), customerName);
    const sum = (list: readonly ConsignmentAccount[], pick: (account: ConsignmentAccount) => number) => list.reduce((total, account) => total + pick(account), 0);

    add({ id: 'repairs-ready', page: 'repairs', tone: 'success', title: one(ready.length, 'επισκευή έτοιμη για παράδοση', 'επισκευές έτοιμες για παράδοση'), detail: nameList(ready.map((item) => item.customer_id), customerName) }, ready.length > 0);
    add({ id: 'review-overdue', page: 'consignments', tone: 'danger', title: one(overdue.length, 'πελάτης με περασμένο επανέλεγχο', 'πελάτες με περασμένο επανέλεγχο'), detail: names(overdue) }, overdue.length > 0);
    add({ id: 'returns', page: 'consignments', tone: 'info', title: one(sum(returned, (a) => a.returnsToCheck), 'επιστροφή για έλεγχο', 'επιστροφές για έλεγχο'), detail: names(returned) }, returned.length > 0);
    add({ id: 'repairs-quality', page: 'repairs', tone: 'warning', title: one(quality.length, 'επισκευή για έλεγχο', 'επισκευές για έλεγχο'), detail: nameList(quality.map((item) => item.customer_id), customerName) }, quality.length > 0);
    add({ id: 'handoff', page: 'consignments', tone: 'warning', title: one(sum(handoff, (a) => a.waitingHandoff), 'παρακαταθήκη για παράδοση', 'παρακαταθήκες για παράδοση'), detail: names(handoff) }, handoff.length > 0);
    add({ id: 'review-soon', page: 'consignments', tone: 'warning', title: one(soon.length, 'πελάτης για επανέλεγχο αυτή την εβδομάδα', 'πελάτες για επανέλεγχο αυτή την εβδομάδα'), detail: names(soon) }, soon.length > 0);
    add({ id: 'due', page: 'consignments', tone: 'warning', title: `${formatCurrency(sum(owing, (a) => a.due))} ανείσπρακτα από παρακαταθήκες`, detail: names(owing) }, owing.length > 0);
    add({ id: 'production', page: 'production', tone: 'info', title: `${one(moving.reduce((total, batch) => total + batch.quantity, 0), 'τεμάχιο', 'τεμάχια')} στη ροή παραγωγής`, detail: 'Παραλαβή, συναρμολόγηση ή συσκευασία' }, moving.length > 0);
    return tasks;
}

export type StoreMatch = ProductMatch<Product>;

/** Price and stock from what is typed at the counter; limits like «έως 50» mean retail prices. */
export const findStoreMatches = (index: StoreCatalogIndex, query: string, limit = 8) =>
    findProducts(index.entries.map((entry) => entry.product), query, { priceMultiplier: STORE_RETAIL_MULTIPLIER, limit });

export const newestStoreProducts = (index: StoreCatalogIndex, limit = 6): StoreMatch[] =>
    newestProducts(index.entries.map((entry) => entry.product), limit);
