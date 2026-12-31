import type { RepairCharge, RepairItem } from '../../types';
import { formatGreekMoney, formatGreekNumber, type CustomerNote, type CustomerNotes } from '../records';
import { isRepairClosed, repairOutstanding } from './board';

type NoteItem = Pick<RepairItem, 'id' | 'customer_id' | 'status' | 'is_archived'>;

export function buildRepairNotes(items: NoteItem[], charges: Map<string, RepairCharge>, { showDue = true } = {}): CustomerNotes {
  const totals = new Map<string, { open: number; ready: number; due: number }>();
  for (const item of items) {
    if (item.is_archived) continue;
    const total = totals.get(item.customer_id) || { open: 0, ready: 0, due: 0 };
    total.due += repairOutstanding(charges.get(item.id));
    if (!isRepairClosed(item)) total.open += 1;
    if (item.status === 'ready_for_return') total.ready += 1;
    totals.set(item.customer_id, total);
  }
  return new Map([...totals].map(([customerId, { open, ready, due }]) => {
    const chips: CustomerNote['chips'] = [];
    if (open > 0) chips.push({ tone: 'info', text: `${formatGreekNumber(open)} ${open === 1 ? 'ανοιχτή επισκευή' : 'ανοιχτές επισκευές'}` });
    if (ready > 0) chips.push({ tone: 'success', text: `${formatGreekNumber(ready)} προς παράδοση` });
    if (showDue && due > 0) chips.push({ tone: 'warning', text: `οφείλει ${formatGreekMoney(due)}` });
    return [customerId, { weight: open, chips }];
  }));
}
