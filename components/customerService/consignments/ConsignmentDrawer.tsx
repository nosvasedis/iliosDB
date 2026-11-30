import React, { useState } from 'react';
import { Banknote, ClipboardCheck, FilePlus2, Pencil, RotateCcw, StickyNote, Tag, Trash2, Undo2, X } from 'lucide-react';
import {
  CONSIGNMENT_EVENT_LABELS,
  CONSIGNMENT_RETURN_STATUS_LABELS,
  CONSIGNMENT_STATUS_LABELS,
  SETTLEMENT_STATUS_LABELS,
  calendarDaysUntil,
  canEditPendingConsignment,
  consignmentProgress,
  consignmentUnitPrice,
  describeDaysUntil,
  formatGreekDateOnly,
  formatGreekDateTime,
  formatGreekMoney,
  formatGreekNumber,
  nextConsignmentAction,
} from '../../../features/customerService';
import type { ConsignmentSettlement } from '../../../types';
import { CustomerAvatar } from '../../customers/customerUi';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import CustomerHeaderLine from '../shared/CustomerHeaderLine';
import type { ConsignmentBundle, ServiceController } from '../useServiceController';
import {
  ACTION_PRIMARY,
  ACTION_QUIET,
  ActionMenu,
  DrawerSection,
  GHOST_BUTTON,
  ROW_BUTTON,
  ServiceDrawer,
  StatusPill,
  SummaryGrid,
  TimelineList,
  type PillTone,
} from '../shared/serviceUi';
import { ConsignmentProgressBar, SkuCode, VariantTags } from '../shared/visuals';
import { CONSIGNMENT_ACTION_META, ReviewChip, runConsignmentAction } from './ConsignmentCard';

const STATUS_TONE: Record<string, PillTone> = {
  draft: 'slate', pending_handoff: 'violet', active: 'indigo', partially_settled: 'blue', completed: 'emerald', cancelled: 'slate',
};
const SETTLEMENT_TONE: Record<ConsignmentSettlement['status'], PillTone> = { due: 'rose', partial: 'amber', paid: 'emerald', reversed: 'slate' };
const HISTORY_PREVIEW = 6;

export default function ConsignmentDrawer({ ctl, bundle, onClose, onEdit }: { ctl: ServiceController; bundle: ConsignmentBundle; onClose: () => void; onEdit: () => void }) {
  const { entry, lines, settlements, returns, summary } = bundle;
  const [showAllHistory, setShowAllHistory] = useState(false);
  const action = nextConsignmentAction(entry, summary);
  const meta = action ? CONSIGNMENT_ACTION_META[action] : null;
  const isOpen = ['active', 'partially_settled'].includes(entry.status);
  const handedOff = Boolean(entry.handed_off_at);
  const canEdit = canEditPendingConsignment(entry.status, entry.handed_off_at);
  const canOffer = !['cancelled', 'completed'].includes(entry.status);
  const lineById = new Map(lines.map((line) => [line.id, line]));
  const liveSettlements = settlements.filter((item) => item.status !== 'reversed').sort((a, b) => b.sold_at.localeCompare(a.sold_at));
  const paid = liveSettlements.reduce((sum, item) => sum + Number(item.paid_amount || 0), 0);
  const inspection = returns.filter((item) => item.status === 'inspection');
  const resolvedReturns = returns.filter((item) => item.status !== 'inspection' && item.status !== 'reversed');
  const events = (ctl.data?.consignmentEvents || [])
    .filter((event) => event.consignment_id === entry.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const sellerName = entry.seller_id ? ctl.sellerById.get(entry.seller_id)?.full_name : undefined;
  const name = ctl.customerName(entry.customer_id);
  const lineLabel = (lineId: string) => {
    const line = lineById.get(lineId);
    return line ? `${line.product_sku}${line.variant_suffix || ''}` : '—';
  };
  const offerBase = lines.reduce((sum, line) => sum + Number(line.offer_quantity ?? line.quantity) * Number(line.locked_unit_price), 0);

  const footer = meta && action ? (
    <>
      <button type="button" className={ACTION_PRIMARY} onClick={() => runConsignmentAction(ctl, bundle, action)}>
        {meta.icon} {meta.label}
      </button>
      {canEdit && <button type="button" className={ACTION_QUIET} onClick={onEdit}><Pencil size={15} /> Επεξεργασία</button>}
      {isOpen && summary.pending > 0 && action !== 'settle' && (
        <button type="button" className={ACTION_QUIET} onClick={() => ctl.setOperation({ kind: 'settle', entry })}><ClipboardCheck size={15} /> Απολογισμός</button>
      )}
    </>
  ) : undefined;

  return (
    <ServiceDrawer
      leading={<CustomerAvatar name={name} seed={entry.customer_id} size={48} />}
      eyebrow={(
        <>
          <span className="font-mono font-bold">{entry.code}</span>
          <StatusPill tone={STATUS_TONE[entry.status]}>{CONSIGNMENT_STATUS_LABELS[entry.status]}</StatusPill>
          {summary.overdue && <StatusPill tone="rose">Εκπρόθεσμη</StatusPill>}
        </>
      )}
      title={name}
      subtitle={<CustomerHeaderLine customer={ctl.customerById.get(entry.customer_id)} extra={[sellerName ? `πωλητής ${sellerName}` : null]} />}
      headerActions={(
        <ActionMenu actions={[
          { key: 'edit', label: 'Επεξεργασία', icon: <Pencil size={14} />, onSelect: onEdit, hidden: !canEdit },
          { key: 'offer', label: 'Συνολική προσφορά / ειδική τιμή', icon: <Tag size={14} />, onSelect: () => ctl.setOperation({ kind: 'offer', entry }), hidden: !canOffer },
          { key: 'cancel', label: 'Ακύρωση Παρακαταθήκης', icon: <X size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'cancel-consignment', entry }), hidden: !(ctl.isAdmin && entry.status === 'pending_handoff') },
          { key: 'delete', label: 'Διαγραφή Παρακαταθήκης', icon: <Trash2 size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'delete-consignment', entry }), hidden: !ctl.isAdmin },
        ]} />
      )}
      onClose={onClose}
      footer={footer}
    >
      <div className="rounded-2xl border border-slate-200/70 bg-white p-4">
        <ConsignmentProgressBar size="lg" progress={consignmentProgress(lines)} handedOff={handedOff} />
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-slate-100 pt-3 text-xs text-slate-500">
          <span>{handedOff ? `Παραδόθηκε ${formatGreekDateOnly(entry.handed_off_at)}` : 'Δεν έχει παραδοθεί ακόμη'}</span>
          {isOpen && <span>Επανέλεγχος <strong className="text-slate-700">{formatGreekDateOnly(entry.review_due_at)}</strong> ({describeDaysUntil(calendarDaysUntil(entry.review_due_at))})</span>}
          <ReviewChip bundle={bundle} />
        </div>
      </div>

      <SummaryGrid items={[
        { label: handedOff ? 'Αξία στον πελάτη' : 'Αξία', value: formatGreekMoney(summary.value) },
        { label: 'Οφειλή', value: formatGreekMoney(summary.due), tone: summary.due > 0 ? 'alert' as const : 'muted' as const },
        { label: 'Εισπράχθηκαν', value: formatGreekMoney(paid), tone: paid > 0 ? 'default' as const : 'muted' as const },
        ...(ctl.canSeeCost ? [{ label: 'Κόστος στον πελάτη', value: formatGreekMoney(summary.cost), tone: 'muted' as const }] : []),
      ]} />

      {entry.offer_total != null && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
          <div className="min-w-0">
            <div>Συνολική προσφορά: <strong>{formatGreekMoney(Number(entry.offer_total))}</strong><span className="ml-2 text-xs text-indigo-500 line-through">{formatGreekMoney(offerBase)}</span></div>
            {entry.offer_reason && <div className="mt-0.5 text-xs text-indigo-700">{entry.offer_reason}</div>}
          </div>
          {canOffer && <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'offer', entry })}><Tag size={13} /> Αλλαγή</button>}
        </div>
      )}
      {entry.notes && <p className="flex items-start gap-2 rounded-2xl bg-amber-50 px-4 py-2.5 text-xs text-amber-900"><StickyNote size={14} className="mt-px shrink-0 text-amber-500" /><span className="whitespace-pre-line">{entry.notes}</span></p>}

      <DrawerSection
        title={`Τεμάχια · ${formatGreekNumber(lines.length)}`}
        action={entry.offer_total == null && canOffer ? <button type="button" className={GHOST_BUTTON} onClick={() => ctl.setOperation({ kind: 'offer', entry })}><Tag size={13} /> Ορισμός προσφοράς</button> : undefined}
      >
        <ul className="-my-1 divide-y divide-slate-100">
          {lines.map((line) => {
            const product = ctl.productBySku.get(line.product_sku);
            const allReturned = line.pending_quantity === 0 && line.returned_quantity > 0;
            const actionable = isOpen && line.pending_quantity > 0;
            const canPrice = isOpen && ctl.isAdmin && entry.offer_total == null;
            return (
              <li key={line.id} className="flex items-start gap-3 py-3">
                <ConsignmentSkuThumb size="lg" product={product} sku={line.product_sku} quantity={handedOff ? line.pending_quantity : line.quantity} returnedQuantity={line.returned_quantity} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className={allReturned ? 'opacity-50' : ''}><SkuCode size="lg" sku={line.product_sku} suffix={line.variant_suffix} gender={product?.gender} /></div>
                      <div className="mt-0.5"><VariantTags suffix={line.variant_suffix} gender={product?.gender} size={line.size_info} /></div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-black tabular-nums text-slate-900">{formatGreekMoney(consignmentUnitPrice(line))}</div>
                      <div className="text-[10px] font-bold text-slate-400">ανά τεμ.{line.offer_line_total != null ? ' (προσφορά)' : ''}</div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                      <span className={`rounded-md px-1.5 py-0.5 ${line.pending_quantity > 0 ? (handedOff ? 'bg-indigo-50 text-indigo-700' : 'bg-violet-50 text-violet-700') : 'bg-slate-100 text-slate-400'}`}>{formatGreekNumber(handedOff ? line.pending_quantity : line.quantity)} {handedOff ? 'στον πελάτη' : 'προς παράδοση'}</span>
                      {line.sold_quantity > 0 && <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-emerald-700">{formatGreekNumber(line.sold_quantity)} πουλήθηκαν</span>}
                      {line.returned_quantity > 0 && <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-rose-800">{allReturned ? 'Επιστράφηκε' : 'Μερική επιστροφή'} · {formatGreekNumber(line.returned_quantity)} τεμ.</span>}
                      {line.offer_line_total != null && <span className="text-slate-400">σύνολο {formatGreekMoney(Number(line.offer_line_total))}</span>}
                    </div>
                    {(actionable || canPrice) && (
                      <div className="flex items-center gap-1">
                        {actionable && (
                          <>
                            <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'sale', line })}><Banknote size={13} className="text-emerald-600" /> Πώληση</button>
                            <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'return', line })}><Undo2 size={13} className="text-rose-500" /> Επιστροφή</button>
                          </>
                        )}
                        <ActionMenu label={`Ενέργειες για ${line.product_sku}`} actions={[
                          { key: 'price', label: 'Αλλαγή τιμής', icon: <Tag size={14} />, onSelect: () => ctl.setOperation({ kind: 'price', line }), hidden: !canPrice },
                        ]} />
                      </div>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </DrawerSection>

      {inspection.length > 0 && (
        <DrawerSection title="Επιστροφές που περιμένουν έλεγχο">
          <ul className="-my-1 divide-y divide-slate-100">
            {inspection.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-800">{formatGreekNumber(item.quantity)} × {lineLabel(item.consignment_line_id)}</div>
                  <div className="text-[11px] text-slate-500">Παραλήφθηκε {formatGreekDateOnly(item.received_at)}</div>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'route-return', item })}>Τακτοποίηση</button>
                  {ctl.isAdmin && <ActionMenu actions={[{ key: 'reverse', label: 'Αντιστροφή επιστροφής', icon: <RotateCcw size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'reverse-return', item }) }]} />}
                </div>
              </li>
            ))}
          </ul>
        </DrawerSection>
      )}

      {liveSettlements.length > 0 && (
        <DrawerSection title="Πωλήσεις & εισπράξεις">
          <ul className="-my-1 divide-y divide-slate-100">
            {liveSettlements.map((settlement) => {
              const outstanding = Number(settlement.total_amount) - Number(settlement.paid_amount);
              const canReverse = ctl.isAdmin && Number(settlement.paid_amount) === 0 && !settlement.legal_document_id;
              return (
                <li key={settlement.id} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3">
                    <div className="min-w-0 truncate text-sm font-bold text-slate-800">{formatGreekNumber(settlement.quantity)} × {lineLabel(settlement.consignment_line_id)}</div>
                    <div className="shrink-0 text-sm font-black tabular-nums text-slate-900">{formatGreekMoney(Number(settlement.total_amount))}</div>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
                      <StatusPill tone={SETTLEMENT_TONE[settlement.status]}>{SETTLEMENT_STATUS_LABELS[settlement.status]}</StatusPill>
                      <span>{formatGreekDateOnly(settlement.sold_at)}</span>
                      {settlement.status === 'partial' && <span>υπόλοιπο {formatGreekMoney(outstanding)}</span>}
                      {settlement.legal_document_id && <span>με παραστατικό</span>}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      {settlement.status !== 'paid' && <button type="button" className={ROW_BUTTON} onClick={() => ctl.setOperation({ kind: 'payment', settlement })}>Είσπραξη</button>}
                      <ActionMenu actions={[
                        { key: 'legal', label: 'Πρόχειρο παραστατικό', icon: <FilePlus2 size={14} />, onSelect: () => void ctl.createConsignmentLegalDraft(settlement.id), hidden: !!settlement.legal_document_id },
                        { key: 'reverse', label: 'Αντιστροφή πώλησης', icon: <RotateCcw size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'reverse-sale', settlement }), hidden: !canReverse },
                      ]} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </DrawerSection>
      )}

      {resolvedReturns.length > 0 && (
        <DrawerSection title="Επιστροφές που τακτοποιήθηκαν">
          <ul className="space-y-1.5 text-xs text-slate-600">
            {resolvedReturns.map((item) => (
              <li key={item.id} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">{formatGreekNumber(item.quantity)} × {lineLabel(item.consignment_line_id)} · {CONSIGNMENT_RETURN_STATUS_LABELS[item.status]}</span>
                <span className="shrink-0 text-slate-400">{formatGreekDateOnly(item.resolved_at || item.received_at)}</span>
              </li>
            ))}
          </ul>
        </DrawerSection>
      )}

      <DrawerSection
        title="Ιστορικό"
        tone="muted"
        action={events.length > HISTORY_PREVIEW ? <button type="button" className={GHOST_BUTTON} onClick={() => setShowAllHistory((value) => !value)}>{showAllHistory ? 'Λιγότερα' : `Όλα (${events.length})`}</button> : undefined}
      >
        <TimelineList events={(showAllHistory ? events : events.slice(0, HISTORY_PREVIEW)).map((event) => ({
          id: event.id,
          label: CONSIGNMENT_EVENT_LABELS[event.event_type] || 'Κίνηση',
          at: formatGreekDateTime(event.created_at),
        }))} />
      </DrawerSection>
    </ServiceDrawer>
  );
}
