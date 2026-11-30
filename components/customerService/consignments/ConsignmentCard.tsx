import React from 'react';
import { AlarmClock, ArrowRightLeft, CalendarClock, ChevronRight, ClipboardCheck, PackageCheck, Tag, Wallet } from 'lucide-react';
import {
  CONSIGNMENT_STATUS_LABELS,
  calendarDaysUntil,
  consignmentProgress,
  describeDaysUntil,
  formatGreekDateOnly,
  formatGreekMoney,
  formatGreekNumber,
  nextConsignmentAction,
  type ConsignmentNextAction,
} from '../../../features/customerService';
import { CustomerAvatar } from '../../customers/customerUi';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import { StatusPill } from '../shared/serviceUi';
import { ConsignmentProgressBar, SkuCode, customerCaption } from '../shared/visuals';
import type { ConsignmentBundle, ServiceController } from '../useServiceController';

export const CONSIGNMENT_ACTION_META: Record<Exclude<ConsignmentNextAction, null>, { label: string; icon: React.ReactNode; tone: string }> = {
  handoff: { label: 'Παράδοση στον πελάτη', icon: <PackageCheck size={15} />, tone: 'bg-violet-50 text-violet-800 hover:bg-violet-100' },
  settle: { label: 'Απολογισμός', icon: <ClipboardCheck size={15} />, tone: 'bg-indigo-50 text-indigo-800 hover:bg-indigo-100' },
  collect: { label: 'Είσπραξη', icon: <Wallet size={15} />, tone: 'bg-amber-50 text-amber-900 hover:bg-amber-100' },
  'route-return': { label: 'Τακτοποίηση επιστροφής', icon: <ArrowRightLeft size={15} />, tone: 'bg-rose-50 text-rose-800 hover:bg-rose-100' },
};

/** Εκτελεί την κύρια ενέργεια μιας Παρακαταθήκης. Επιστρέφει false όταν χρειάζεται το πάνελ λεπτομερειών. */
export function runConsignmentAction(ctl: ServiceController, bundle: ConsignmentBundle, action: ConsignmentNextAction): boolean {
  if (action === 'handoff') { void ctl.handoffConsignment(bundle.entry); return true; }
  if (action === 'settle') { ctl.setOperation({ kind: 'settle', entry: bundle.entry }); return true; }
  if (action === 'route-return') {
    const pending = bundle.returns.find((item) => item.status === 'inspection');
    if (pending) { ctl.setOperation({ kind: 'route-return', item: pending }); return true; }
  }
  if (action === 'collect') {
    const open = bundle.settlements.filter((item) => item.status !== 'reversed' && item.status !== 'paid');
    if (open.length === 1) { ctl.setOperation({ kind: 'payment', settlement: open[0] }); return true; }
  }
  return false;
}

/** «Επανέλεγχος σε 5 ημέρες», με κόκκινο όταν έχει περάσει. */
export function ReviewChip({ bundle }: { bundle: ConsignmentBundle }) {
  const { entry, summary } = bundle;
  if (!['active', 'partially_settled'].includes(entry.status) || summary.pending <= 0) return null;
  const days = calendarDaysUntil(entry.review_due_at);
  const tone = summary.overdue ? 'bg-rose-100 text-rose-800' : summary.dueSoon ? 'bg-amber-100 text-amber-900' : 'bg-slate-100 text-slate-600';
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${tone}`} title={`Επανέλεγχος ${formatGreekDateOnly(entry.review_due_at)}`}>
      {summary.overdue ? <AlarmClock size={11} /> : <CalendarClock size={11} />}
      {summary.overdue ? 'Εκπρόθεσμη ·' : 'Επανέλεγχος'} {describeDaysUntil(days)}
    </span>
  );
}

export default function ConsignmentCard({ ctl, bundle, onOpen, compact = false }: {
  ctl: ServiceController;
  bundle: ConsignmentBundle;
  onOpen: () => void;
  /** Στις στενές στήλες του πίνακα χωράνε λιγότερες και μικρότερες φωτογραφίες. */
  compact?: boolean;
}) {
  const { entry, lines, summary } = bundle;
  const action = nextConsignmentAction(entry, summary);
  const meta = action ? CONSIGNMENT_ACTION_META[action] : null;
  const handedOff = !(entry.status === 'pending_handoff' || entry.status === 'draft');
  const progress = consignmentProgress(lines);
  const customer = ctl.customerById.get(entry.customer_id);
  const name = ctl.customerName(entry.customer_id);
  const town = customerCaption(customer).town;
  const slots = compact ? 3 : 4;
  const shown = lines.slice(0, lines.length > slots ? slots - 1 : slots);
  const thumbSize = compact ? 'md' : 'lg';
  const single = lines.length === 1 ? lines[0] : null;

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${name} · ${entry.code}`}
      onClick={onOpen}
      onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onOpen(); }}
      className={`group flex min-w-0 cursor-pointer flex-col rounded-2xl border bg-white p-3.5 shadow-xs outline-hidden transition hover:-translate-y-0.5 hover:shadow-lg focus-visible:ring-2 focus-visible:ring-slate-900/30 ${compact ? '' : 'h-full'} ${summary.overdue ? 'border-rose-200' : 'border-slate-200/80 hover:border-slate-300'}`}
    >
      <div className="flex items-center gap-2.5">
        <CustomerAvatar name={name} seed={entry.customer_id} size={40} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-black text-slate-900" title={name}>{name}</div>
          <div className="truncate text-[11px] text-slate-400"><span className="font-mono font-bold">{entry.code}</span>{town ? ` · ${town}` : ''}</div>
        </div>
        {(entry.status === 'completed' || entry.status === 'cancelled') && (
          <StatusPill tone={entry.status === 'completed' ? 'emerald' : 'slate'}>{CONSIGNMENT_STATUS_LABELS[entry.status]}</StatusPill>
        )}
      </div>

      <div className={`mt-3 flex min-w-0 items-center gap-2 overflow-hidden ${compact ? 'min-h-12' : 'min-h-16'}`}>
        {shown.map((line) => <ConsignmentSkuThumb key={line.id} size={thumbSize} product={ctl.productBySku.get(line.product_sku)} sku={`${line.product_sku}${line.variant_suffix || ''}`} quantity={handedOff ? line.pending_quantity : line.quantity} returnedQuantity={line.returned_quantity} />)}
        {lines.length > shown.length && <div className={`flex shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-black text-slate-400 ${compact ? 'h-12 w-12' : 'h-16 w-16'}`}>+{formatGreekNumber(lines.length - shown.length)}</div>}
        {single && (
          <div className="min-w-0">
            <SkuCode sku={single.product_sku} suffix={single.variant_suffix} gender={ctl.productBySku.get(single.product_sku)?.gender} />
            <div className="truncate text-[11px] text-slate-400">{ctl.productBySku.get(single.product_sku)?.category}</div>
          </div>
        )}
      </div>
      {!single && (
        <div className="mt-1.5 flex min-w-0 gap-x-2 overflow-hidden">
          {lines.slice(0, 3).map((line) => <SkuCode key={line.id} size="sm" sku={line.product_sku} suffix={line.variant_suffix} gender={ctl.productBySku.get(line.product_sku)?.gender} />)}
          {lines.length > 3 && <span className="text-xs font-bold text-slate-400">…</span>}
        </div>
      )}

      <div className="mt-3"><ConsignmentProgressBar progress={progress} handedOff={handedOff} /></div>

      <div className="mt-auto pt-3">
        <div className="flex items-end justify-between gap-2 border-t border-slate-100 pt-2.5">
          <div className="min-w-0">
            {summary.pending > 0 ? (
              <>
                <div className="text-lg font-black leading-tight tabular-nums text-slate-900">{formatGreekMoney(summary.value)}</div>
                <div className="text-[10px] font-bold text-slate-400">{handedOff ? 'αξία στον πελάτη' : 'αξία προς παράδοση'}</div>
              </>
            ) : <div className="text-xs font-bold text-slate-400">Κανένα τεμάχιο στον πελάτη</div>}
          </div>
          {summary.due > 0 && (
            <div className="shrink-0 text-right">
              <div className="text-lg font-black leading-tight tabular-nums text-rose-600">{formatGreekMoney(summary.due)}</div>
              <div className="text-[10px] font-bold text-rose-400">οφείλει</div>
            </div>
          )}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5 empty:hidden">
          <ReviewChip bundle={bundle} />
          {entry.offer_total != null && <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700"><Tag size={11} /> Προσφορά {formatGreekMoney(Number(entry.offer_total))}</span>}
        </div>

        {meta && action && (
          <button
            type="button"
            onClick={(event) => { event.stopPropagation(); if (!runConsignmentAction(ctl, bundle, action)) onOpen(); }}
            className={`mt-3 flex h-10 w-full items-center justify-between gap-2 rounded-xl px-3 text-xs font-black transition ${meta.tone}`}
          >
            <span className="flex items-center gap-2">{meta.icon} {meta.label}</span>
            <ChevronRight size={15} className="opacity-50 transition group-hover:translate-x-0.5" />
          </button>
        )}
      </div>
    </article>
  );
}
