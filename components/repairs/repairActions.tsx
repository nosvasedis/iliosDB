import React from 'react';
import { Check, CheckCircle2, Factory, PackageCheck, PlayCircle, RotateCcw } from 'lucide-react';
import type { RepairItem } from '../../types';
import { isRepairClosed, nextRepairAction, type RepairNextAction } from '../../features/repairs';
import { daysSince, formatGreekNumber } from '../../features/records';
import { StatusPill } from '../ui/kit';
import type { RepairController } from './useRepairController';

export const REPAIR_ACTION_META: Record<Exclude<RepairNextAction, null>, { label: string; icon: React.ReactNode; staffOnly?: boolean; onTicket: boolean }> = {
  'send-to-production': { label: 'Στείλε στην Παραγωγή', icon: <Factory size={15} />, staffOnly: true, onTicket: true },
  // Τα στάδια αλλάζουν από τη ράγα Παραγωγής· το κουμπί αυτό είναι συντόμευση μόνο μέσα στο πάνελ.
  'open-production': { label: 'Ολοκληρώθηκε η Παραγωγή', icon: <CheckCircle2 size={15} />, staffOnly: true, onTicket: false },
  quality: { label: 'Εγκρίνεται', icon: <Check size={15} />, staffOnly: true, onTicket: true },
  deliver: { label: 'Παράδοση στον πελάτη', icon: <PackageCheck size={15} />, onTicket: true },
  resume: { label: 'Συνέχεια εργασίας', icon: <PlayCircle size={15} />, staffOnly: true, onTicket: true },
  rework: { label: 'Νέα επανεπισκευή', icon: <RotateCcw size={15} />, onTicket: false },
};

export function runRepairAction(ctl: RepairController, item: RepairItem, action: RepairNextAction, onRework: (item: RepairItem) => void) {
  switch (action) {
    case 'send-to-production': void ctl.returnRepairToProduction(item); break;
    case 'open-production': void ctl.completeRepairReady(item); break;
    case 'quality': ctl.setOperation({ kind: 'quality', item, passed: true }); break;
    case 'deliver': ctl.setOperation({ kind: 'deliver', item }); break;
    case 'resume': ctl.toggleRepairHold(item); break;
    case 'rework': onRework(item); break;
    default: break;
  }
}

export function repairActionFor(ctl: RepairController, item: RepairItem): RepairNextAction {
  const batch = ctl.liveRepairBatch(item);
  const action = nextRepairAction(item, !!batch, !!batch?.on_hold);
  if (!action || (REPAIR_ACTION_META[action].staffOnly && ctl.isSeller)) return null;
  return action;
}

/** Μετά από τόσες ημέρες η αναμονή του πελάτη επισημαίνεται. */
export const REPAIR_WARNING_DAYS = 7;
export const REPAIR_LATE_DAYS = 14;

export const repairDays = (item: RepairItem): number => daysSince(item.received_at || item.created_at);

export function RepairAge({ item }: { item: RepairItem }) {
  const days = repairDays(item);
  const text = days === 0 ? 'σήμερα' : `${formatGreekNumber(days)} ${days === 1 ? 'ημέρα' : 'ημέρες'}`;
  if (isRepairClosed(item) || days <= REPAIR_WARNING_DAYS) return <span className="shrink-0 text-xs tabular-nums text-slate-500" title="Από την παραλαβή">{text}</span>;
  return <span className="inline-flex shrink-0" title="Από την παραλαβή"><StatusPill tone={days > REPAIR_LATE_DAYS ? 'danger' : 'warning'}>{text}</StatusPill></span>;
}
