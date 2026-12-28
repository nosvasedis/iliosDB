import Spinner from '../ui/Spinner';
import { useRestartBlocker } from '../../hooks/useRestartBlocker';
import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  Factory,
  FilePlus2,
  ImagePlus,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Trash2,
  Undo2,
  Wrench,
  XCircle,
} from 'lucide-react';
import type { RepairAttachment, RepairItem } from '../../types';
import { REPAIR_ATTACHMENT_TYPE_LABELS, REPAIR_CHARGE_TYPE_LABELS, REPAIR_COST_TYPE_LABELS, REPAIR_EVENT_LABELS, REPAIR_ORIGIN_LABELS, REPAIR_QUALITY_STATUS_LABELS, REPAIR_STATUS_LABELS, isRepairClosed, repairColumn, repairOutstanding, repairStepIndex, type RepairNextAction } from '../../features/repairs';
import { formatGreekDateOnly, formatGreekDateTime, formatGreekMoney, formatGreekNumber } from '../../features/records';
import { repairRepository } from '../../features/repairs';
import { formatOrderId } from '../../utils/orderUtils';
import { StageFlowRail } from '../production/StageFlowRail';
import { StatusPill } from '../ui/kit';
import PieceThumb from '../records/PieceThumb';
import RepairQrButton from './RepairQrButton';
import RepairStageBadge from './RepairStageBadge';
import CustomerHeaderLine from '../records/CustomerHeaderLine';
import type { RepairController } from './useRepairController';
import {
  ACTION_PRIMARY,
  ACTION_QUIET,
  ActionMenu,
  ChoicePills,
  DrawerSection,
  GHOST_BUTTON,
  ROW_BUTTON,
  RecordDrawer,
  TimelineList,
} from '../records/recordUi';
import { SkuCode, VariantTags } from '../records/visuals';
import RepairStepper from './RepairStepper';
import { REPAIR_ACTION_META, RepairAge, repairActionFor, runRepairAction } from './repairActions';

type AttachmentType = 'intake' | 'quality' | 'other';
const HISTORY_PREVIEW = 6;

/** Τι πρέπει να γίνει τώρα, με απλά λόγια. */
const NEXT_STEP_HINTS: Record<Exclude<RepairNextAction, null>, string> = {
  'send-to-production': 'Στείλτε το τεμάχιο στην Παραγωγή για να ξεκινήσει η εργασία.',
  'open-production': 'Δουλεύεται στο εργαστήριο. Αλλάξτε στάδιο από τη ράγα Παραγωγής.',
  quality: 'Ελέγξτε το τεμάχιο: εγκρίνετέ το ή στείλτε το πίσω στην Παραγωγή.',
  deliver: 'Είναι έτοιμο. Ενημερώστε τον πελάτη και καταχωρίστε την παράδοση.',
  resume: 'Η εργασία είναι σε αναμονή μέχρι να τη συνεχίσετε.',
  rework: 'Παραδόθηκε. Αν επέστρεψε, ανοίξτε νέα επανεπισκευή.',
};

function PhotoThumb({ attachment }: { attachment: RepairAttachment }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    repairRepository.getAttachmentSignedUrl(attachment.storage_path)
      .then((signed) => { if (active) setUrl(signed); })
      .catch(() => { if (active) setUrl(null); });
    return () => { active = false; };
  }, [attachment.storage_path]);
  return (
    <a href={url || undefined} target="_blank" rel="noreferrer" title={REPAIR_ATTACHMENT_TYPE_LABELS[attachment.attachment_type]} className="relative block h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-slate-100 transition-opacity hover:opacity-90">
      {url
        ? <img src={url} alt={attachment.file_name} className="h-full w-full object-cover" />
        : <span className="flex h-full w-full items-center justify-center"><Spinner size={16} className="text-slate-300" /></span>}
      <span className="absolute inset-x-0 bottom-0 bg-slate-900/70 py-0.5 text-center text-[11px] font-semibold text-white">{REPAIR_ATTACHMENT_TYPE_LABELS[attachment.attachment_type]}</span>
    </a>
  );
}

function InfoRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-2 text-sm">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 text-right font-medium text-slate-900">{children}</dd>
    </div>
  );
}

export default function RepairSheet({ ctl, item, onClose, onRework }: { ctl: RepairController; item: RepairItem; onClose: () => void; onRework: (item: RepairItem) => void }) {
  const batch = ctl.liveRepairBatch(item);
  const product = item.product_sku ? ctl.productBySku.get(item.product_sku) : undefined;
  const charge = ctl.chargeByRepairId.get(item.id);
  const outstanding = repairOutstanding(charge);
  const closed = isRepairClosed(item);
  const archived = item.is_archived === true;
  const held = !!batch?.on_hold || item.status === 'on_hold';
  const staff = !ctl.isSeller;
  const action = repairActionFor(ctl, item);
  const meta = action ? REPAIR_ACTION_META[action] : null;
  const busy = ctl.movingRepairId === item.id;
  const column = repairColumn(item, !!batch, !!batch?.on_hold);
  const [photoType, setPhotoType] = useState<AttachmentType>(item.status === 'quality_check' ? 'quality' : item.status === 'received' ? 'intake' : 'other');
  const [uploading, setUploading] = useState(false);
  const [showAllHistory, setShowAllHistory] = useState(false);
  useRestartBlocker({ label: 'Φωτογραφία επισκευής', busy: uploading });

  const fileRef = useRef<HTMLInputElement>(null);

  const cycles = (ctl.data?.repairCycles || []).filter((cycle) => cycle.repair_item_id === item.id).sort((a, b) => a.cycle_number - b.cycle_number);
  const costs = (ctl.data?.repairCostLines || []).filter((line) => line.repair_item_id === item.id);
  const internalCost = costs.reduce((sum, line) => sum + Number(line.quantity || 0) * Number(line.unit_cost || 0), 0);
  const attachments = (ctl.data?.repairAttachments || []).filter((attachment) => attachment.repair_item_id === item.id);
  const events = (ctl.data?.repairEvents || []).filter((event) => event.repair_item_id === item.id).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const previous = item.previous_repair_item_id ? (ctl.data?.repairItems || []).find((candidate) => candidate.id === item.previous_repair_item_id) : undefined;
  const sellerName = item.seller_id ? ctl.sellerById.get(item.seller_id)?.full_name : undefined;
  const canSendToProduction = staff && !batch && ['received', 'on_hold', 'in_production'].includes(item.status) && !archived && !closed;
  const received = item.received_at || item.created_at;
  const name = ctl.customerName(item.customer_id);

  const upload = async (file: File) => {
    setUploading(true);
    try { await ctl.uploadRepairPhoto(item, file, photoType); } finally { setUploading(false); }
  };

  // Υποσέλιδο: ένα κύριο κουμπί· στον έλεγχο, δίπλα του το «Ξανά στην Παραγωγή».
  // Η «Ολοκλήρωση Παραγωγής» είναι συντόμευση, γι' αυτό εμφανίζεται ως ήσυχο κουμπί.
  const footer = meta && action ? (
    <>
      <button type="button" disabled={busy} className={action === 'open-production' || action === 'rework' ? ACTION_QUIET : ACTION_PRIMARY} onClick={() => runRepairAction(ctl, item, action, onRework)}>
        {meta.icon} {meta.label}
      </button>
      {action === 'quality' && (
        <button type="button" className={ACTION_QUIET} onClick={() => ctl.setOperation({ kind: 'quality', item, passed: false })}>
          <RotateCcw size={15} /> Ξανά στην Παραγωγή
        </button>
      )}
    </>
  ) : undefined;

  return (
    <RecordDrawer
      leading={item.product_sku
        ? <PieceThumb size="xl" product={product} sku={`${item.product_sku}${item.variant_suffix || ''}`} />
        : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-2xl bg-slate-100 text-slate-500"><Wrench size={26} aria-hidden /></span>}
      eyebrow={(
        <>
          <span className="font-mono font-semibold">{item.code}</span>
          <RepairStageBadge item={item} batch={batch} />
          {item.current_cycle_number > 1 && <StatusPill tone="warning">{formatGreekNumber(item.current_cycle_number)}ος κύκλος</StatusPill>}
          {archived && <StatusPill>Αρχείο</StatusPill>}
        </>
      )}
      title={item.description}
      subtitle={<><span className="font-semibold text-slate-800">{name}</span><CustomerHeaderLine customer={ctl.customerById.get(item.customer_id)} extra={[sellerName ? `πωλητής ${sellerName}` : null]} /></>}
      headerActions={(
        <>
          <RepairQrButton variant="icon" code={item.code} customerName={name} />
          <ActionMenu actions={[
            { key: 'hold', label: held ? 'Συνέχεια εργασίας' : 'Σε αναμονή', icon: held ? <PlayCircle size={14} /> : <PauseCircle size={14} />, onSelect: () => ctl.toggleRepairHold(item), hidden: !staff || closed || archived || (!batch && item.status !== 'on_hold') || action === 'resume' },
            { key: 'remove', label: 'Αφαίρεση από Παραγωγή', icon: <Undo2 size={14} />, onSelect: () => void ctl.removeRepairFromProduction(item), hidden: !staff || closed || !batch || archived },
            { key: 'irreparable', label: 'Μη επισκευάσιμο', icon: <XCircle size={14} />, onSelect: () => ctl.setOperation({ kind: 'exception', item, status: 'irreparable' }), hidden: !staff || closed },
            { key: 'archive', label: archived ? 'Ανάκτηση από αρχείο' : 'Αρχειοθέτηση', icon: archived ? <ArchiveRestore size={14} /> : <Archive size={14} />, onSelect: () => void ctl.archiveRepair(item), hidden: !staff },
            { key: 'cancel', label: 'Ακύρωση επισκευής', icon: <XCircle size={14} />, danger: true, onSelect: () => ctl.setOperation({ kind: 'exception', item, status: 'cancelled' }), hidden: !staff || closed },
            { key: 'delete', label: 'Διαγραφή', icon: <Trash2 size={14} />, danger: true, onSelect: async () => { if (await ctl.deleteRepair(item)) onClose(); }, hidden: !staff },
          ]} />
        </>
      )}
      onClose={onClose}
      footer={footer}
    >
      <div>
        <RepairStepper
          size="lg"
          current={repairStepIndex(column, item.status, !!batch)}
          held={column === 'on_hold'}
          stopped={item.status === 'irreparable' || item.status === 'cancelled' ? REPAIR_STATUS_LABELS[item.status] : undefined}
        />
        <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="min-w-[14rem] flex-1 text-sm text-slate-800">{action ? NEXT_STEP_HINTS[action] : REPAIR_STATUS_LABELS[item.status]}</p>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            Παραλαβή {formatGreekDateOnly(received)}
            {!closed && <RepairAge item={item} />}
          </div>
        </div>
      </div>

      <DrawerSection title="Το κόσμημα">
        <dl className="-my-2 divide-y divide-slate-100">
          {item.product_sku && <InfoRow label="Κωδικός"><span className="inline-flex flex-wrap items-center justify-end gap-2"><SkuCode sku={item.product_sku} suffix={item.variant_suffix} gender={product?.gender} /><VariantTags suffix={item.variant_suffix} gender={product?.gender} product={product} /></span></InfoRow>}
          <InfoRow label="Προέλευση">{REPAIR_ORIGIN_LABELS[item.origin_type]}</InfoRow>
          {item.source_order_id && <InfoRow label="Παραγγελία">#{formatOrderId(item.source_order_id)}</InfoRow>}
          {item.size_info && <InfoRow label="Μέγεθος">{item.size_info}</InfoRow>}
          {item.intake_condition && <InfoRow label="Κατάσταση παραλαβής">{item.intake_condition}</InfoRow>}
          {item.accessories && <InfoRow label="Μαζί με">{item.accessories}</InfoRow>}
          {previous && <InfoRow label="Συνέχεια της">{previous.code}</InfoRow>}
        </dl>
      </DrawerSection>

      {staff && (batch || canSendToProduction) && (
        <DrawerSection title="Παραγωγή">
          {batch && (
            <StageFlowRail batch={batch} disabled={busy || held || archived || closed} onMove={(stage, options) => void ctl.moveRepairToStage(item, stage, options)} />
          )}
          {held && <p className="mt-2 text-sm font-medium text-amber-800">Σε αναμονή. Συνεχίζει με «Συνέχεια εργασίας».</p>}
          {canSendToProduction && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm text-slate-500">Δεν βρίσκεται στην Παραγωγή.</p>
              <button type="button" className={ROW_BUTTON} onClick={() => void ctl.returnRepairToProduction(item)}><Factory size={13} /> Στείλε στην Παραγωγή</button>
            </div>
          )}
        </DrawerSection>
      )}

      <DrawerSection
        title="Χρέωση πελάτη"
        action={staff && !closed ? <button type="button" className={GHOST_BUTTON} onClick={() => ctl.setOperation({ kind: 'charge', item })}>{charge ? 'Αλλαγή' : 'Ορισμός'}</button> : undefined}
      >
        {charge ? (
          <>
            {charge.charge_type === 'chargeable' ? (
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className={`text-2xl font-semibold tabular-nums ${outstanding > 0 ? 'text-red-700' : 'text-emerald-700'}`}>{outstanding > 0 ? formatGreekMoney(outstanding) : 'Εξοφλήθηκε'}</div>
                  <div className="text-xs text-slate-500">{outstanding > 0 ? 'υπόλοιπο' : REPAIR_CHARGE_TYPE_LABELS[charge.charge_type]}</div>
                </div>
                <div className="text-right text-sm text-slate-500">
                  <div>Ποσό <strong className="tabular-nums text-slate-800">{formatGreekMoney(Number(charge.amount))}</strong></div>
                  <div>Πληρώθηκαν <strong className="tabular-nums text-slate-800">{formatGreekMoney(Number(charge.paid_amount))}</strong></div>
                </div>
              </div>
            ) : (
              <p className="text-sm font-semibold text-slate-700">{REPAIR_CHARGE_TYPE_LABELS[charge.charge_type]}</p>
            )}
            {charge.notes && <p className="mt-2 text-xs text-slate-500">{charge.notes}</p>}
          </>
        ) : (
          <p className="text-sm text-slate-500">Δεν έχει οριστεί χρέωση.</p>
        )}
        {charge?.charge_type === 'chargeable' && Number(charge.amount) > 0 && (
          <div className="mt-2 flex justify-end">
            {charge.legal_document_id
              ? <span className="text-xs text-slate-500">Έχει εκδοθεί παραστατικό</span>
              : <button type="button" className={GHOST_BUTTON} onClick={() => void ctl.createRepairLegalDraft(item)}><FilePlus2 size={13} /> Πρόχειρο παραστατικό</button>}
          </div>
        )}
      </DrawerSection>

      <DrawerSection title={`Φωτογραφίες${attachments.length ? ` · ${formatGreekNumber(attachments.length)}` : ''}`}>
        <div className="flex flex-wrap gap-2">
          {attachments.map((attachment) => <PhotoThumb key={attachment.id} attachment={attachment} />)}
          <button type="button" disabled={uploading} onClick={() => fileRef.current?.click()} className="flex h-24 w-24 shrink-0 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-slate-300 text-slate-500 transition-colors hover:border-slate-500 hover:text-slate-700 disabled:opacity-50">
            {uploading ? <Spinner size={18} /> : <ImagePlus size={18} />}
            <span className="text-xs font-semibold">Προσθήκη</span>
          </button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void upload(file); event.currentTarget.value = ''; }} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Νέες φωτογραφίες ως</span>
          <ChoicePills<AttachmentType> size="sm" value={photoType} onChange={setPhotoType} options={(Object.entries(REPAIR_ATTACHMENT_TYPE_LABELS) as Array<[AttachmentType, string]>).map(([value, label]) => ({ value, label }))} />
        </div>
      </DrawerSection>

      {ctl.canSeeCost && (
        <DrawerSection title={`Εσωτερικό κόστος · ${formatGreekMoney(internalCost)}`} action={!closed ? <button type="button" className={GHOST_BUTTON} onClick={() => ctl.setOperation({ kind: 'cost', item })}>Προσθήκη</button> : undefined}>
          {costs.length === 0 ? <p className="text-sm text-slate-500">Δεν έχει καταγραφεί κόστος.</p> : (
            <ul className="divide-y divide-slate-100">
              {costs.map((line) => (
                <li key={line.id} className="flex justify-between gap-4 py-2 text-sm">
                  <span className="min-w-0 text-slate-600"><span className="text-slate-500">{REPAIR_COST_TYPE_LABELS[line.cost_type]}</span> · {line.description}{Number(line.quantity) > 1 ? ` ×${formatGreekNumber(Number(line.quantity))}` : ''}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-slate-800">{formatGreekMoney(Number(line.quantity) * Number(line.unit_cost))}</span>
                </li>
              ))}
            </ul>
          )}
        </DrawerSection>
      )}

      {cycles.length > 1 && (
        <DrawerSection title="Κύκλοι επισκευής">
          <ul className="divide-y divide-slate-100">
            {cycles.map((cycle) => (
              <li key={cycle.id} className="py-2 text-sm">
                <div className="flex justify-between gap-4">
                  <span className="font-semibold text-slate-700">{formatGreekNumber(cycle.cycle_number)}ος κύκλος</span>
                  <span className="text-slate-500">{REPAIR_QUALITY_STATUS_LABELS[cycle.quality_status]} · {formatGreekDateOnly(cycle.started_at)}</span>
                </div>
                {cycle.quality_notes && <div className="mt-0.5 text-slate-500">{cycle.quality_notes}</div>}
              </li>
            ))}
          </ul>
        </DrawerSection>
      )}

      <DrawerSection
        title="Ιστορικό"
        action={events.length > HISTORY_PREVIEW ? <button type="button" className={GHOST_BUTTON} onClick={() => setShowAllHistory((value) => !value)}>{showAllHistory ? 'Λιγότερα' : `Όλα (${events.length})`}</button> : undefined}
      >
        <TimelineList events={(showAllHistory ? events : events.slice(0, HISTORY_PREVIEW)).map((event) => ({
          id: event.id,
          label: REPAIR_EVENT_LABELS[event.event_type] || 'Κίνηση',
          note: event.event_type === 'status_changed' && typeof event.payload?.status === 'string' ? REPAIR_STATUS_LABELS[event.payload.status as keyof typeof REPAIR_STATUS_LABELS] : null,
          at: formatGreekDateTime(event.created_at),
        }))} />
      </DrawerSection>
    </RecordDrawer>
  );
}
