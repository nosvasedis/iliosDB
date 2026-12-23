import React from 'react';
import { ArrowRightLeft, ClipboardCheck, PackageCheck, Wallet } from 'lucide-react';
import type { ConsignmentBundle, ConsignmentNextAction } from '../../features/consignments';
import { calendarDaysUntil, describeDaysUntil } from '../../features/records';
import { StatusPill } from '../ui/kit';
import type { ConsignmentController } from './useConsignmentController';

export const CONSIGNMENT_ACTION_META: Record<Exclude<ConsignmentNextAction, null>, { label: string; icon: React.ReactNode }> = {
  handoff: { label: 'Παράδοση στον πελάτη', icon: <PackageCheck size={15} /> },
  settle: { label: 'Απολογισμός', icon: <ClipboardCheck size={15} /> },
  collect: { label: 'Είσπραξη', icon: <Wallet size={15} /> },
  'route-return': { label: 'Τακτοποίηση επιστροφής', icon: <ArrowRightLeft size={15} /> },
};

export const unpaidSales = (bundle: ConsignmentBundle) => bundle.settlements.filter((item) => item.status !== 'reversed' && item.status !== 'paid');

/** Εκτελεί την κύρια ενέργεια ενός δελτίου. */
export function runConsignmentAction(ctl: ConsignmentController, bundle: ConsignmentBundle, action: ConsignmentNextAction): void {
  if (action === 'handoff') void ctl.handoffConsignment(bundle.entry);
  if (action === 'settle') ctl.setOperation({ kind: 'settle', entry: bundle.entry });
  if (action === 'route-return') {
    const item = bundle.returns.find((candidate) => candidate.status === 'inspection');
    if (item) ctl.setOperation({ kind: 'route-return', item });
  }
  if (action === 'collect') {
    const [settlement] = unpaidSales(bundle);
    if (settlement) ctl.setOperation({ kind: 'payment', settlement });
  }
}

/** Πότε πρέπει να μιλήσουμε ξανά με τον πελάτη. */
export function ReviewDate({ date, overdue, dueSoon }: { date: string | null | undefined; overdue: boolean; dueSoon: boolean }) {
  if (!date) return null;
  const text = describeDaysUntil(calendarDaysUntil(date));
  if (!overdue && !dueSoon) return <span className="text-xs text-slate-500">επανέλεγχος {text}</span>;
  return <StatusPill tone={overdue ? 'danger' : 'warning'}>Επανέλεγχος {text}</StatusPill>;
}
