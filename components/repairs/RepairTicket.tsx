import React from 'react';
import { Phone, RotateCcw, Wrench } from 'lucide-react';
import type { RepairItem } from '../../types';
import { repairOutstanding } from '../../features/repairs';
import { formatGreekMoney, formatGreekNumber } from '../../features/records';
import PieceThumb from '../records/PieceThumb';
import { ROW_BUTTON } from '../records/recordUi';
import { SkuCode, customerCaption } from '../records/visuals';
import { StatusPill } from '../ui/kit';
import { REPAIR_ACTION_META, REPAIR_LATE_DAYS, REPAIR_WARNING_DAYS, repairActionFor, repairDays, runRepairAction } from './repairActions';
import type { RepairController } from './useRepairController';

/** Το καρτελάκι που συνοδεύει το κόσμημα στον πάγκο: αριστερά το απόκομμα με τον αριθμό και τις ημέρες, δεξιά η δουλειά. */
export default function RepairTicket({ ctl, item, onOpen, onRework }: { ctl: RepairController; item: RepairItem; onOpen: () => void; onRework: (item: RepairItem) => void }) {
  const action = repairActionFor(ctl, item);
  const meta = action && REPAIR_ACTION_META[action].onTicket ? REPAIR_ACTION_META[action] : null;
  const product = item.product_sku ? ctl.productBySku.get(item.product_sku) : undefined;
  // Ο πλασιέ βλέπει το ποσό μόνο μέσα στην επισκευή.
  const outstanding = ctl.isSeller ? 0 : repairOutstanding(ctl.chargeByRepairId.get(item.id));
  const name = ctl.customerName(item.customer_id);
  const { phone } = customerCaption(ctl.customerById.get(item.customer_id));
  const days = repairDays(item);
  const age = days > REPAIR_LATE_DAYS ? 'text-red-700' : days > REPAIR_WARNING_DAYS ? 'text-amber-700' : 'text-slate-900';

  return (
    <article
      role="button"
      tabIndex={0}
      aria-label={`${name} · ${item.code}`}
      onClick={onOpen}
      onKeyDown={(event) => { if (event.key === 'Enter' && event.target === event.currentTarget) onOpen(); }}
      className="relative flex cursor-pointer rounded-2xl border border-slate-200 bg-white outline-hidden transition-colors hover:border-slate-400 focus-visible:border-laurel-500 focus-visible:ring-3 focus-visible:ring-laurel-500/20"
    >
      <div className="relative flex w-20 shrink-0 flex-col items-center justify-center gap-0.5 border-r border-dashed border-slate-300 px-1 py-4 text-center sm:w-24">
        {/* Οι δύο εγκοπές του αποκόμματος. */}
        <span className="absolute -right-2 -top-px h-2 w-4 rounded-b-full border border-t-0 border-slate-200 bg-slate-50" aria-hidden />
        <span className="absolute -bottom-px -right-2 h-2 w-4 rounded-t-full border border-b-0 border-slate-200 bg-slate-50" aria-hidden />
        <span className={`text-3xl font-semibold leading-none tabular-nums ${age}`}>{formatGreekNumber(days)}</span>
        <span className="text-xs text-slate-500">{days === 1 ? 'ημέρα' : 'ημέρες'}</span>
        <span className="mt-2 break-all font-mono text-[11px] leading-tight text-slate-600">{item.code}</span>
      </div>

      <div className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          {item.product_sku
            ? <PieceThumb size="xl" product={product} sku={`${item.product_sku}${item.variant_suffix || ''}`} />
            : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-500"><Wrench size={24} aria-hidden /></span>}
          <div className="min-w-0 flex-1">
            <p className="line-clamp-2 text-base font-semibold leading-snug text-slate-900">{item.description}</p>
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm text-slate-600">
              <span className="min-w-0 truncate">{name}</span>
              {phone && <a href={`tel:${phone.replace(/[^+\d]/g, '')}`} onClick={(event) => event.stopPropagation()} className="inline-flex items-center gap-1 tabular-nums underline-offset-2 hover:underline"><Phone size={12} aria-hidden />{phone}</a>}
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-2 empty:hidden">
              {item.product_sku && <SkuCode size="sm" sku={item.product_sku} suffix={item.variant_suffix} gender={product?.gender} />}
              {item.current_cycle_number > 1 && <StatusPill tone="warning">{formatGreekNumber(item.current_cycle_number)}ος κύκλος</StatusPill>}
              {outstanding > 0 && <span className="text-xs font-semibold tabular-nums text-red-700">να πληρώσει {formatGreekMoney(outstanding)}</span>}
            </div>
          </div>
        </div>
        {meta && action && (
          <div className="flex shrink-0 gap-1.5 sm:flex-col">
            <button type="button" disabled={ctl.movingRepairId === item.id} onClick={(event) => { event.stopPropagation(); runRepairAction(ctl, item, action, onRework); }} className={`${ROW_BUTTON} max-sm:flex-1`}>{meta.icon} {meta.label}</button>
            {action === 'quality' && (
              <button type="button" onClick={(event) => { event.stopPropagation(); ctl.setOperation({ kind: 'quality', item, passed: false }); }} className={`${ROW_BUTTON} max-sm:flex-1`}><RotateCcw size={14} /> Θέλει ξανά δουλειά</button>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
