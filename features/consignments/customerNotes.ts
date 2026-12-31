import { formatGreekMoney, formatGreekNumber, type CustomerNote, type CustomerNotes } from '../records';
import { buildConsignmentAccounts, type ConsignmentBundle } from './accounts';

export function buildConsignmentNotes(bundles: ConsignmentBundle[], { showDue = true } = {}): CustomerNotes {
  return new Map(buildConsignmentAccounts(bundles).map((account) => {
    const chips: CustomerNote['chips'] = [];
    if (account.pieces > 0) chips.push({ tone: 'external', text: `${formatGreekNumber(account.pieces)} τεμ. σε παρακαταθήκη` });
    if (account.overdue) chips.push({ tone: 'danger', text: 'εκπρόθεσμος επανέλεγχος' });
    if (showDue && account.due > 0) chips.push({ tone: 'warning', text: `οφείλει ${formatGreekMoney(account.due)}` });
    return [account.customerId, { weight: account.open.length, chips }];
  }));
}
