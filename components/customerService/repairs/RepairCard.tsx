import React from 'react';
import { Check, CheckCircle2, ChevronRight, Clock3, Factory, PackageCheck, PlayCircle, RotateCcw, Wrench } from 'lucide-react';
import type { RepairItem } from '../../../types';
import {
  REPAIR_STATUS_LABELS,
  daysSince,
  formatGreekMoney,
  formatGreekNumber,
  isRepairClosed,
  nextRepairAction,
  repairColumn,
  repairOutstanding,
  repairStepIndex,
  type RepairNextAction,
} from '../../../features/customerService';
import { CustomerAvatar } from '../../customers/customerUi';
import RepairStageBadge from '../RepairStageBadge';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import { RepairStepper, SkuCode } from '../shared/visuals';
import type { ServiceController } from '../useServiceController';

export const REPAIR_ACTION_META: Record<Exclude<RepairNextAction, null>, { label: string; icon: React.ReactNode; tone: string; staffOnly?: boolean; onCard: boolean }> = {
  'send-to-production': { label: 'Στείλε στην Παραγωγή', icon: <Factory size={15} />, tone: 'bg-sky-50 text-sky-800 hover:bg-sky-100', staffOnly: true, onCard: true },
  // Τα στάδια αλλάζουν από τη ράγα Παραγωγής· το κουμπί αυτό είναι συντόμευση μόνο μέσα στο πάνελ.
  'open-production': { label: 'Ολοκληρώθηκε η Παραγωγή', icon: <CheckCircle2 size={15} />, tone: 'bg-slate-100 text-slate-700 hover:bg-slate-200', staffOnly: true, onCard: false },
  quality: { label: 'Εγκρίνεται', icon: <Check size={15} />, tone: 'bg-amber-100 text-amber-900 hover:bg-amber-200', staffOnly: true, onCard: true },
  deliver: { label: 'Παράδοση στον πελάτη', icon: <PackageCheck size={15} />, tone: 'bg-emerald-600 text-white hover:bg-emerald-700', onCard: true },
  resume: { label: 'Συνέχεια εργασίας', icon: <PlayCircle size={15} />, tone: 'bg-slate-100 text-slate-700 hover:bg-slate-200', staffOnly: true, onCard: true },
  rework: { label: 'Νέα επανεπισκευή', icon: <RotateCcw size={15} />, tone: 'bg-slate-100 text-slate-700 hover:bg-slate-200', onCard: false },
};

export function runRepairAction(ctl: ServiceController, item: RepairItem, action: RepairNextAction, onRework: (item: RepairItem) => void) {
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

export function repairActionFor(ctl: ServiceController, item: RepairItem): RepairNextAction {
  const batch = ctl.liveRepairBatch(item);
  const action = nextRepairAction(item, !!batch, !!batch?.on_hold);
  if (!action) return null;
  if (REPAIR_ACTION_META[action].staffOnly && ctl.isSeller) return null;
  return action;
}

/** Μετά από τόσες ημέρες η αναμονή του πελάτη επισημαίνεται. */
export const REPAIR_WARNING_DAYS = 7;
export const REPAIR_LATE_DAYS = 14;

/** Πόσο περιμένει ο πελάτης, με χρώμα που δυναμώνει όσο περνά ο καιρός. */
export function RepairAge({ item }: { item: RepairItem }) {
  const days = daysSince(item.received_at || item.created_at);
  const closed = isRepairClosed(item);
  const tone = closed ? 'bg-slate-100 text-slate-500' : days > REPAIR_LATE_DAYS ? 'bg-rose-100 text-rose-800' : days > REPAIR_WARNING_DAYS ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600';
  return (
    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${tone}`} title="Από την παραλαβή">
      <Clock3 size={10} />
      {days === 0 ? 'σήμερα' : `${formatGreekNumber(days)} ${days === 1 ? 'ημέρα' : 'ημέρες'}`}
    </span>
  );
}

export default function RepairCard({ ctl, item, onOpen, onRework, showSteps = true }: {
  ctl: ServiceController;
  item: RepairItem;
  onOpen: () => void;
  onRework: (item: RepairItem) => void;
  /** Στον πίνακα το στάδιο φαίνεται ήδη από τη στήλη. */
  showSteps?: boolean;
}) {
  const batch = ctl.liveRepairBatch(item);
  const action = repairActionFor(ctl, item);
  const meta = action && REPAIR_ACTION_META[action].onCard ? REPAIR_ACTION_META[action] : null;
  const product = item.product_sku ? ctl.productBySku.get(item.product_sku) : undefined;
  const outstanding = repairOutstanding(ctl.chargeByRepairId.get(item.id));
  const busy = ctl.movingRepairId === item.id;
  const name = ctl.customerName(item.customer_id);
  const column = repairColumn(item, !!batch, !!batch?.on_hold);
  const closed = isRepairClosed(item);
  const held = column === 'on_hold';
  const late = !closed && daysSince(item.received_at || item.created_at) > REPAIR_LATE_DAYS;

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${name} · ${item.code}`}
      onClick={onOpen}
      onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onOpen(); }}
      className={`group flex min-w-0 cursor-pointer flex-col rounded-2xl border bg-white p-3.5 shadow-xs outline-hidden transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-slate-900/30 ${showSteps ? 'h-full' : ''} ${late ? 'border-rose-200' : 'border-slate-200/80 hover:border-slate-300'}`}
    >
      <div className="flex items-center gap-2.5">
        <CustomerAvatar name={name} seed={item.customer_id} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black text-slate-900" title={name}>{name}</div>
          <div className="font-mono text-[11px] font-bold text-slate-400">{item.code}</div>
        </div>
        <RepairAge item={item} />
      </div>

      <div className="mt-3 flex items-start gap-3">
        {item.product_sku
          ? <ConsignmentSkuThumb size="lg" product={product} sku={`${item.product_sku}${item.variant_suffix || ''}`} />
          : <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-400"><Wrench size={22} /></div>}
        <div className="min-w-0 flex-1">
          {item.product_sku
            ? <div className="truncate"><SkuCode sku={item.product_sku} suffix={item.variant_suffix} gender={product?.gender} /></div>
            : <div className="text-xs font-bold text-slate-400">Χωρίς κωδικό</div>}
          <p className="mt-1 line-clamp-3 text-[13px] leading-snug text-slate-700">{item.description}</p>
        </div>
      </div>

      <div className="mt-auto pt-3">
        {showSteps && (
          <div className="mb-2 border-t border-slate-100 pt-2.5">
            <RepairStepper
              current={repairStepIndex(column, item.status, !!batch)}
              held={held}
              stopped={item.status === 'irreparable' || item.status === 'cancelled' ? REPAIR_STATUS_LABELS[item.status] : undefined}
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-1.5 empty:hidden">
          {batch && <RepairStageBadge item={item} batch={batch} />}
          {item.current_cycle_number > 1 && <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">{formatGreekNumber(item.current_cycle_number)}ος κύκλος</span>}
          {outstanding > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200">χρωστά {formatGreekMoney(outstanding)}</span>}
        </div>

        {meta && action && (
          <div className="mt-3 flex gap-1.5">
            <button type="button" disabled={busy} onClick={(event) => { event.stopPropagation(); runRepairAction(ctl, item, action, onRework); }} className={`flex h-10 flex-1 items-center justify-between gap-2 rounded-xl px-3 text-xs font-black transition disabled:opacity-50 ${meta.tone}`}>
              <span className="flex items-center gap-2">{meta.icon} {meta.label}</span>
              <ChevronRight size={15} className="opacity-50 transition group-hover:translate-x-0.5" />
            </button>
            {action === 'quality' && (
              <button type="button" title="Δεν πέρασε τον έλεγχο — ξανά στην Παραγωγή" aria-label="Δεν πέρασε τον έλεγχο — ξανά στην Παραγωγή" onClick={(event) => { event.stopPropagation(); ctl.setOperation({ kind: 'quality', item, passed: false }); }} className="flex h-10 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-black text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700">
                <RotateCcw size={14} /> Ξανά
              </button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
