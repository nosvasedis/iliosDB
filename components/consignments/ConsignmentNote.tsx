import React, { useState } from 'react';
import { Banknote, ClipboardCheck, FilePlus2, History, Pencil, RotateCcw, StickyNote, Tag, Trash2, Undo2, X } from 'lucide-react';
import type { ConsignmentLine, ConsignmentSettlement } from '../../types';
import {
  CONSIGNMENT_EVENT_LABELS,
  CONSIGNMENT_RETURN_STATUS_LABELS,
  CONSIGNMENT_STATUS_LABELS,
  SETTLEMENT_STATUS_LABELS,
  canEditPendingConsignment,
  consignmentProgress,
  consignmentUnitPrice,
  eventsOf,
  isAtCustomer,
  nextConsignmentAction,
  type ConsignmentBundle,
} from '../../features/consignments';
import { formatGreekDateOnly, formatGreekDateTime, formatGreekMoney, formatGreekNumber } from '../../features/records';
import PieceThumb from '../records/PieceThumb';
import { ACTION_PRIMARY, ACTION_QUIET, ActionMenu, GHOST_BUTTON, ROW_BUTTON, TimelineList } from '../records/recordUi';
import { SkuCode, VariantTags } from '../records/visuals';
import { StatusPill, type Tone } from '../ui/kit';
import ConsignmentProgressBar from './ConsignmentProgressBar';
import { CONSIGNMENT_ACTION_META, ReviewDate, runConsignmentAction, unpaidSales } from './consignmentActions';
import type { ConsignmentController } from './useConsignmentController';

const SETTLEMENT_TONE: Record<ConsignmentSettlement['status'], Tone> = { due: 'danger', partial: 'warning', paid: 'success', reversed: 'neutral' };

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-t border-slate-100 px-4 py-4 sm:px-5">
      <h4 className="mb-1 text-xs font-semibold text-slate-500">{title}</h4>
      {children}
    </div>
  );
}

function Piece({ ctl, bundle, line }: { ctl: ConsignmentController; bundle: ConsignmentBundle; line: ConsignmentLine }) {
  const { entry } = bundle;
  const product = ctl.productBySku.get(line.product_sku);
  const handedOff = Boolean(entry.handed_off_at);
  const held = handedOff ? line.pending_quantity : line.quantity;
  const actionable = isAtCustomer(bundle) && line.pending_quantity > 0;
  const canPrice = isAtCustomer(bundle) && ctl.isAdmin && entry.offer_total == null;
  const gone = handedOff && line.pending_quantity === 0;
  return (
    <li className="flex gap-3 py-3 sm:gap-4">
      <PieceThumb size="xl" product={product} sku={line.product_sku} quantity={held} returnedQuantity={line.returned_quantity} />
      <div className={`flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4 ${gone ? 'opacity-60' : ''}`}>
        <div className="min-w-0 flex-1">
          <SkuCode size="lg" sku={line.product_sku} suffix={line.variant_suffix} gender={product?.gender} />
          <div className="mt-0.5"><VariantTags suffix={line.variant_suffix} gender={product?.gender} product={product} size={line.size_info} /></div>
          <div className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
            <span className="tabular-nums">{formatGreekMoney(consignmentUnitPrice(line))} το τεμ.{line.offer_line_total != null ? ' (προσφορά)' : ''}</span>
            {line.sold_quantity > 0 && <span className="font-medium text-emerald-700">{formatGreekNumber(line.sold_quantity)} πουλήθηκαν</span>}
            {line.returned_quantity > 0 && <span className="font-medium text-slate-700">{formatGreekNumber(line.returned_quantity)} επιστράφηκαν</span>}
          </div>
        </div>
        {(actionable || canPrice) && (
          <div className="flex items-center gap-1">
            {actionable && (
              <>
                <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'sale', line })}><Banknote size={14} /> Πώληση</button>
                <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'return', line })}><Undo2 size={14} /> Επιστροφή</button>
              </>
            )}
            <ActionMenu label={`Ενέργειες για ${line.product_sku}`} actions={[
              { key: 'price', label: 'Αλλαγή τιμής', icon: <Tag size={14} />, onSelect: () => ctl.setOperation({ kind: 'price', line }), hidden: !canPrice },
            ]} />
          </div>
        )}
      </div>
    </li>
  );
}

/** Ένα δελτίο παρακαταθήκης μέσα στον λογαριασμό του πελάτη: τι έφυγε, τι πουλήθηκε, τι γύρισε. */
export default function ConsignmentNote({ ctl, bundle, onEdit }: { ctl: ConsignmentController; bundle: ConsignmentBundle; onEdit: () => void }) {
  const { entry, lines, settlements, returns, summary } = bundle;
  const [showHistory, setShowHistory] = useState(false);
  const action = nextConsignmentAction(entry, summary);
  // Με πολλές ανεξόφλητες πωλήσεις, η είσπραξη γίνεται στη γραμμή της καθεμιάς.
  const meta = action && !(action === 'collect' && unpaidSales(bundle).length > 1) ? CONSIGNMENT_ACTION_META[action] : null;
  const atCustomer = isAtCustomer(bundle);
  const canEdit = canEditPendingConsignment(entry.status, entry.handed_off_at);
  const canOffer = !['cancelled', 'completed'].includes(entry.status);
  const live = settlements.filter((item) => item.status !== 'reversed').sort((a, b) => b.sold_at.localeCompare(a.sold_at));
  const inspection = returns.filter((item) => item.status === 'inspection');
  const settledReturns = returns.filter((item) => item.status !== 'inspection' && item.status !== 'reversed');
  const events = eventsOf(ctl.data?.consignmentEvents, entry.id);
  const seller = entry.seller_id ? ctl.sellerById.get(entry.seller_id)?.full_name : undefined;
  const lineLabel = (lineId: string) => {
    const line = lines.find((candidate) => candidate.id === lineId);
    return line ? `${line.product_sku}${line.variant_suffix || ''}` : '—';
  };
  const offerBase = lines.reduce((sum, line) => sum + Number(line.offer_quantity ?? line.quantity) * Number(line.locked_unit_price), 0);

  return (
    <section aria-label={`Δελτίο ${entry.code}`} className="rounded-2xl border border-slate-200 bg-white">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-4 sm:px-5">
        <div className="min-w-0 flex-1 basis-56">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-mono text-sm font-semibold text-slate-900">{entry.code}</h3>
            {!atCustomer && <StatusPill tone={entry.status === 'completed' ? 'success' : 'neutral'}>{CONSIGNMENT_STATUS_LABELS[entry.status]}</StatusPill>}
            {atCustomer && summary.pending > 0 && <ReviewDate date={entry.review_due_at} overdue={summary.overdue} dueSoon={summary.dueSoon} />}
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {entry.handed_off_at ? `Παραδόθηκε ${formatGreekDateOnly(entry.handed_off_at)}` : `Δημιουργήθηκε ${formatGreekDateOnly(entry.created_at)}, δεν έχει παραδοθεί`}
            {seller ? ` · ${seller}` : ''}
          </p>
        </div>
        <div className="text-right">
          <div className="text-lg font-semibold leading-tight tabular-nums text-slate-900">{formatGreekMoney(summary.value)}</div>
          <div className="text-xs text-slate-500">{entry.handed_off_at ? 'στον πελάτη' : 'προς παράδοση'}</div>
        </div>
        <div className="flex items-center gap-1 max-sm:w-full">
          {meta && action && (
            <button type="button" className={`${action === 'settle' ? ACTION_QUIET : ACTION_PRIMARY} max-sm:flex-1`} onClick={() => runConsignmentAction(ctl, bundle, action)}>{meta.icon} {meta.label}</button>
          )}
          <ActionMenu label={`Ενέργειες για ${entry.code}`} actions={[
            { key: 'settle', label: 'Απολογισμός', icon: <ClipboardCheck size={14} />, onSelect: () => ctl.setOperation({ kind: 'settle', entry }), hidden: action === 'settle' || !atCustomer || summary.pending <= 0 },
            { key: 'edit', label: 'Επεξεργασία', icon: <Pencil size={14} />, onSelect: onEdit, hidden: !canEdit },
            { key: 'offer', label: entry.offer_total == null ? 'Συνολική προσφορά / ειδική τιμή' : 'Αλλαγή προσφοράς', icon: <Tag size={14} />, onSelect: () => ctl.setOperation({ kind: 'offer', entry }), hidden: !canOffer },
            { key: 'history', label: showHistory ? 'Απόκρυψη ιστορικού' : 'Ιστορικό', icon: <History size={14} />, onSelect: () => setShowHistory((value) => !value) },
            { key: 'cancel', label: 'Ακύρωση Παρακαταθήκης', icon: <X size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'cancel-consignment', entry }), hidden: !(ctl.isAdmin && entry.status === 'pending_handoff') },
            { key: 'delete', label: 'Διαγραφή Παρακαταθήκης', icon: <Trash2 size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'delete-consignment', entry }), hidden: !ctl.isAdmin },
          ]} />
        </div>
      </header>

      {(entry.offer_total != null || entry.notes) && (
        <div className="space-y-1.5 px-4 pb-4 text-sm text-slate-700 sm:px-5">
          {entry.offer_total != null && (
            <p className="flex flex-wrap items-baseline gap-x-2"><Tag size={14} className="self-center text-laurel-600" aria-hidden />
              Συνολική προσφορά <strong className="font-semibold tabular-nums text-slate-900">{formatGreekMoney(Number(entry.offer_total))}</strong>
              <span className="text-xs tabular-nums text-slate-500 line-through">{formatGreekMoney(offerBase)}</span>
              {entry.offer_reason && <span className="text-xs text-slate-500">{entry.offer_reason}</span>}
            </p>
          )}
          {entry.notes && <p className="flex items-start gap-2"><StickyNote size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden /><span className="whitespace-pre-line">{entry.notes}</span></p>}
        </div>
      )}

      <div className="border-t border-slate-100 px-4 sm:px-5">
        {(summary.pending > 0 && lines.some((line) => line.sold_quantity > 0 || line.returned_quantity > 0)) && (
          <div className="pt-4"><ConsignmentProgressBar progress={consignmentProgress(lines)} handedOff={Boolean(entry.handed_off_at)} /></div>
        )}
        <ul className="divide-y divide-slate-100">{lines.map((line) => <Piece key={line.id} ctl={ctl} bundle={bundle} line={line} />)}</ul>
      </div>

      {inspection.length > 0 && (
        <Block title="Γύρισαν και περιμένουν έλεγχο">
          <ul className="divide-y divide-slate-100">
            {inspection.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 text-sm text-slate-900"><strong className="font-semibold">{formatGreekNumber(item.quantity)} × {lineLabel(item.consignment_line_id)}</strong> <span className="text-xs text-slate-500">{formatGreekDateOnly(item.received_at)}</span></span>
                <span className="flex shrink-0 items-center gap-1">
                  <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'route-return', item })}>Τακτοποίηση</button>
                  {ctl.isAdmin && <ActionMenu actions={[{ key: 'reverse', label: 'Αντιστροφή επιστροφής', icon: <RotateCcw size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'reverse-return', item }) }]} />}
                </span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {live.length > 0 && (
        <Block title="Πωλήσεις και εισπράξεις">
          <ul className="divide-y divide-slate-100">
            {live.map((settlement) => {
              const outstanding = Number(settlement.total_amount) - Number(settlement.paid_amount);
              return (
                <li key={settlement.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2 text-sm">
                  <span className="w-20 shrink-0 text-xs tabular-nums text-slate-500">{formatGreekDateOnly(settlement.sold_at)}</span>
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{formatGreekNumber(settlement.quantity)} × {lineLabel(settlement.consignment_line_id)}</span>
                  <span className="font-semibold tabular-nums text-slate-900">{formatGreekMoney(Number(settlement.total_amount))}</span>
                  <StatusPill tone={SETTLEMENT_TONE[settlement.status]}>{settlement.status === 'partial' ? `Υπόλοιπο ${formatGreekMoney(outstanding)}` : SETTLEMENT_STATUS_LABELS[settlement.status]}</StatusPill>
                  <span className="flex items-center gap-1">
                    {settlement.status !== 'paid' && <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'payment', settlement })}>Είσπραξη</button>}
                    <ActionMenu label={`Ενέργειες πώλησης ${lineLabel(settlement.consignment_line_id)}`} actions={[
                      { key: 'legal', label: 'Πρόχειρο παραστατικό', icon: <FilePlus2 size={14} />, onSelect: () => void ctl.createConsignmentLegalDraft(settlement.id), hidden: !!settlement.legal_document_id },
                      { key: 'reverse', label: 'Αντιστροφή πώλησης', icon: <RotateCcw size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'reverse-sale', settlement }), hidden: !(ctl.isAdmin && Number(settlement.paid_amount) === 0 && !settlement.legal_document_id) },
                    ]} />
                  </span>
                </li>
              );
            })}
          </ul>
        </Block>
      )}

      {settledReturns.length > 0 && (
        <Block title="Επιστροφές που τακτοποιήθηκαν">
          <ul className="space-y-1 pt-1 text-sm text-slate-700">
            {settledReturns.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{formatGreekNumber(item.quantity)} × {lineLabel(item.consignment_line_id)} · {CONSIGNMENT_RETURN_STATUS_LABELS[item.status]}</span>
                <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatGreekDateOnly(item.resolved_at || item.received_at)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}

      {showHistory && (
        <Block title="Ιστορικό">
          <div className="pt-2"><TimelineList events={events.map((event) => ({ id: event.id, label: CONSIGNMENT_EVENT_LABELS[event.event_type] || 'Κίνηση', at: formatGreekDateTime(event.created_at) }))} /></div>
          <button type="button" className={`${GHOST_BUTTON} -ml-2 mt-2`} onClick={() => setShowHistory(false)}>Απόκρυψη</button>
        </Block>
      )}
    </section>
  );
}
