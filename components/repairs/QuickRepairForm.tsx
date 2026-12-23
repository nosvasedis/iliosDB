import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import React, { useMemo, useState } from 'react';
import { Award, Check, ChevronDown, Factory, HandCoins, Link2, Plus, ReceiptText, History, Trash2, Wrench } from 'lucide-react';
import type { RepairItem, RepairOriginType } from '../../types';
import CustomerSearchSelect from '../records/CustomerSearchSelect';
import PieceThumb from '../records/PieceThumb';
import { SizeChips } from '../inventory/ui/StockControls';
import { stockSizeOptions } from '../../features/inventory';
import { formatOrderId } from '../../utils/orderUtils';
import { buildPurchaseChips, createEmptyRepairDraftRow, draftRowFromPreviousRepair, hasQuickFault, toRepairIntakeInput, toggleQuickFault, validateRepairDraftRows, type PurchaseChip, type RepairDraftRow } from '../../features/repairs';
import { formatGreekDateOnly, formatGreekNumber, type PickedPiece } from '../../features/records';
import type { RepairController } from './useRepairController';
import PieceCard from '../records/PieceCard';
import PieceSearchInput from '../records/PieceSearchInput';
import { useDiscardGuard } from '../records/useDiscardGuard';
import { ACTION_PRIMARY, ACTION_QUIET, ChoiceCards, Field, FormStep, ROW_BUTTON, RECORD_INPUT, RecordModal } from '../records/recordUi';
import { SkuCode } from '../records/visuals';

const QUICK_FAULTS = ['Κόλληση', 'Κούμπωμα', 'Αλλαγή μεγέθους', 'Γυάλισμα', 'Πέτρα', 'Επιμετάλλωση', 'Αλυσίδα'];

const ORIGIN_OPTIONS: Array<{ value: RepairOriginType; label: string; hint: string; icon: React.ReactNode }> = [
  { value: 'legacy_own', label: 'Δικό μας (παλιό)', hint: 'Χωρίς καταγεγραμμένη πώληση', icon: <Award size={15} /> },
  { value: 'recorded_sale', label: 'Αγορά από εμάς', hint: 'Από παραγγελία ή Παρακαταθήκη', icon: <ReceiptText size={15} /> },
  { value: 'third_party', label: 'Άλλου κατασκευαστή', hint: 'Δεν είναι δικό μας προϊόν', icon: <HandCoins size={15} /> },
];

const UNLINKED = { orderId: '', orderLineId: '', sourceConsignmentSettlementId: '' } as const;

function newRow(): RepairDraftRow {
  return createEmptyRepairDraftRow({ originType: 'legacy_own' });
}

interface Props {
  ctl: RepairController;
  presetCustomerId?: string;
  /** Κλειδώνει τον πελάτη (π.χ. όταν ανοίγει από την καρτέλα πελάτη). */
  lockCustomer?: boolean;
  previousRepairItem?: RepairItem | null;
  onClose: () => void;
}

export default function QuickRepairForm({ ctl, presetCustomerId, lockCustomer = false, previousRepairItem, onClose }: Props) {
  const [customerId, setCustomerId] = useState(previousRepairItem?.customer_id || presetCustomerId || '');
  const [rows, setRows] = useState<RepairDraftRow[]>(() => [previousRepairItem ? draftRowFromPreviousRepair(previousRepairItem) : newRow()]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const draft = useRestartDraft('Παραλαβή επισκευής', { customerId, rows, notes }, { busy: saving });
  const leave = useDiscardGuard({ dirty: draft.dirty, busy: saving });
  const requestClose = () => void leave(onClose);

  const isRework = Boolean(previousRepairItem);

  const catalogSkus = useMemo(() => new Set(ctl.products.map((product) => product.sku)), [ctl.products]);
  const chips = useMemo(() => buildPurchaseChips(customerId, ctl.orders, ctl.consignmentSaleOptions, 24), [ctl.consignmentSaleOptions, ctl.orders, customerId]);
  const customerOrders = useMemo(() => ctl.orders.filter((order: any) => order.customer_id === customerId), [ctl.orders, customerId]);
  const issues = useMemo(() => validateRepairDraftRows(customerId, rows, catalogSkus), [catalogSkus, customerId, rows]);

  const update = (id: string, patch: Partial<RepairDraftRow>) => setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));

  const changeCustomer = (next: string) => {
    if (next !== customerId) {
      // Οι συνδέσεις με αγορές ανήκουν στον προηγούμενο πελάτη.
      setRows((current) => current.map((row) => (row.orderId || row.sourceConsignmentSettlementId
        ? { ...row, ...UNLINKED, originType: 'legacy_own', sku: '', variantSuffix: '', sizeInfo: '' }
        : row)));
    }
    setCustomerId(next);
  };

  const applyChip = (id: string, chip: PurchaseChip) => update(id, {
    originType: 'recorded_sale',
    sku: chip.sku,
    variantSuffix: chip.variantSuffix,
    sizeInfo: chip.sizeInfo,
    orderId: chip.orderId || '',
    orderLineId: chip.orderLineId || '',
    sourceConsignmentSettlementId: chip.settlementId || '',
  });

  const pickPiece = (row: RepairDraftRow, piece: PickedPiece) => update(row.id, {
    sku: piece.sku,
    variantSuffix: piece.variantSuffix,
    sizeInfo: piece.sizeInfo || row.sizeInfo,
  });

  const submit = async () => {
    if (issues.length > 0 || saving) return;
    setSaving(true);
    try {
      const ok = await ctl.createRepairIntake(toRepairIntakeInput(customerId, rows, { sellerId: ctl.defaultSellerId || null, notes: notes || null }));
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const chipSource = (chip: PurchaseChip) => (chip.source === 'consignment' ? 'Παρακαταθήκη' : chip.orderId ? `#${formatOrderId(chip.orderId)}` : '');

  return (
    <RecordModal
      title={isRework ? `Επανεπισκευή μετά από ${previousRepairItem?.code}` : 'Παραλαβή επισκευής'}
      subtitle={isRework ? 'Νέο δελτίο συνδεδεμένο με την προηγούμενη επισκευή.' : 'Κάθε τεμάχιο παίρνει δικό του κωδικό και μπαίνει αυτόματα στην Παραγωγή.'}
      icon={<Wrench size={19} />}
      onClose={requestClose}
      busy={saving}
      size="lg"
      footer={(
        <>
          <div className="mr-auto min-w-0 text-xs">
            {issues.length > 0
              ? <span className="font-semibold text-slate-500">{issues[0]}</span>
              : <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700"><Factory size={13} className="text-sky-600" />{formatGreekNumber(rows.length)} {rows.length === 1 ? 'τεμάχιο θα μπει' : 'τεμάχια θα μπουν'} στην Παραγωγή</span>}
          </div>
          <button type="button" className={ACTION_QUIET} onClick={requestClose} disabled={saving}>Άκυρο</button>
          <button type="button" className={ACTION_PRIMARY} onClick={submit} disabled={saving || issues.length > 0}>
            {saving ? <Spinner size={15} /> : <Wrench size={15} />} Παραλαβή
          </button>
        </>
      )}
    >
      <div className="space-y-6">
        <FormStep step={1} title="Πελάτης" done={Boolean(customerId)}>
          <CustomerSearchSelect
            customers={ctl.customers}
            value={customerId}
            onChange={changeCustomer}
            disabled={isRework || lockCustomer}
            notes={ctl.customerNotes}
            autoFocus={!isRework && !presetCustomerId}
          />
        </FormStep>

        <FormStep step={2} title={rows.length > 1 ? 'Τεμάχια και εργασίες' : 'Τεμάχιο και εργασία'} done={issues.length === 0}>
          <div className="space-y-4">
            {rows.map((row, index) => {
              const open = expanded[row.id] ?? false;
              // Με παραγγελία αλλά χωρίς γραμμή, ο χρήστης διαλέγει ακόμη προϊόν.
              const linked = row.originType === 'recorded_sale'
                && Boolean((row.orderId && (row.orderLineId || isRework)) || row.sourceConsignmentSettlementId);
              const selectedOrder = customerOrders.find((order: any) => order.id === row.orderId);
              const product = row.sku ? ctl.productBySku.get(row.sku) : undefined;
              const usedElsewhere = new Set(rows.filter((other) => other.id !== row.id).map((other) => other.orderLineId || other.sourceConsignmentSettlementId).filter(Boolean));
              const offered = chips.filter((chip) => !usedElsewhere.has(chip.orderLineId || chip.settlementId || ''));
              // Ο κωδικός που γράφτηκε υπάρχει στις αγορές του: προτείνεται η σύνδεση.
              const match = !linked && row.sku ? offered.find((chip) => chip.sku === row.sku && chip.variantSuffix === row.variantSuffix) : undefined;
              return (
                <section key={row.id} aria-label={`Τεμάχιο ${index + 1}`} className={`space-y-4 ${index > 0 ? 'border-t border-slate-200 pt-5' : ''}`}>
                  {rows.length > 1 && (
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-semibold text-slate-800">Τεμάχιο {index + 1}</h4>
                      <button type="button" className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 sm:h-9 sm:w-9" onClick={() => setRows((current) => current.filter((item) => item.id !== row.id))} aria-label="Αφαίρεση τεμαχίου"><Trash2 size={15} /></button>
                    </div>
                  )}

                  {!isRework && !linked && offered.length > 0 && (
                    <div>
                      <div className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-600"><History size={14} className="text-slate-500" /> Έχει αγοράσει από εμάς — πατήστε το αν είναι κάποιο από αυτά</div>
                      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                        {offered.map((chip) => {
                          const chipProduct = ctl.productBySku.get(chip.sku);
                          return (
                            <button key={chip.key} type="button" onClick={() => applyChip(row.id, chip)} className="flex w-28 shrink-0 flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 transition-colors hover:border-slate-400">
                              <PieceThumb size="xl" product={chipProduct} sku={`${chip.sku}${chip.variantSuffix}`} />
                              <SkuCode size="sm" sku={chip.sku} suffix={chip.variantSuffix} gender={chipProduct?.gender} />
                              <span className="w-full truncate text-center text-[11px] text-slate-500">{chipSource(chip)}</span>
                              {chip.date && <span className="text-[11px] text-slate-500">{formatGreekDateOnly(chip.date)}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {linked ? (
                    <PieceCard
                      product={product}
                      sku={row.sku || '—'}
                      variantSuffix={row.variantSuffix}
                      sizeInfo={row.sizeInfo}
                      detail={<span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><Link2 size={11} />{row.orderId ? `Από παραγγελία #${formatOrderId(row.orderId)}` : 'Από πώληση Παρακαταθήκης'}</span>}
                      onChange={isRework ? undefined : () => update(row.id, { originType: 'legacy_own', ...UNLINKED, sku: '', variantSuffix: '', sizeInfo: '' })}
                    />
                  ) : (
                    <div className="space-y-3">
                      <ChoiceCards<RepairOriginType> label="Προέλευση" value={row.originType} onChange={(originType) => update(row.id, { originType, ...UNLINKED })} options={ctl.isStore ? ORIGIN_OPTIONS.filter((option) => option.value !== 'recorded_sale') : ORIGIN_OPTIONS} />
                      {!ctl.isStore && row.originType === 'recorded_sale' && (
                        <div className="grid gap-2 sm:grid-cols-2">
                          <select className={RECORD_INPUT} value={row.orderId} onChange={(event) => update(row.id, { orderId: event.target.value, orderLineId: '' })} aria-label="Παραγγελία">
                            <option value="">{customerId ? (customerOrders.length ? 'Επιλέξτε παραγγελία…' : 'Ο πελάτης δεν έχει παραγγελίες') : 'Επιλέξτε πρώτα πελάτη'}</option>
                            {customerOrders.map((order: any) => <option key={order.id} value={order.id}>#{formatOrderId(order.id)} · {formatGreekDateOnly(order.created_at)}</option>)}
                          </select>
                          {selectedOrder && (
                            <select className={RECORD_INPUT} value={row.orderLineId} aria-label="Γραμμή παραγγελίας" onChange={(event) => {
                              const line = selectedOrder.items?.find((entry: any) => entry.line_id === event.target.value);
                              update(row.id, { orderLineId: event.target.value, sku: line?.sku || row.sku, variantSuffix: line?.variant_suffix || '', sizeInfo: line?.size_info || '' });
                            }}>
                              <option value="">Ποιο προϊόν;</option>
                              {selectedOrder.items?.map((line: any) => <option key={line.line_id} value={line.line_id}>{line.sku}{line.variant_suffix || ''}</option>)}
                            </select>
                          )}
                        </div>
                      )}
                      {row.originType !== 'recorded_sale' && (row.sku ? (
                        <PieceCard product={product} sku={row.sku} variantSuffix={row.variantSuffix} sizeInfo={row.sizeInfo} onChange={() => update(row.id, { sku: '', variantSuffix: '', sizeInfo: '' })} />
                      ) : (
                        <PieceSearchInput
                          products={ctl.products}
                          allowFreeText
                          showPrice={false}
                          onPick={(piece) => pickPiece(row, piece)}
                          placeholder={row.originType === 'third_party' ? 'Κωδικός (προαιρετικά)' : 'Κωδικός αν τον γνωρίζετε (προαιρετικά)'}
                        />
                      ))}
                      {match && (
                        <button type="button" className={`${ROW_BUTTON} border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100`} onClick={() => applyChip(row.id, match)}>
                          <Link2 size={13} /> Το έχει αγοράσει ({chipSource(match)}) — σύνδεση
                        </button>
                      )}
                    </div>
                  )}

                  <div>
                    <label htmlFor={`fault-${row.id}`} className="mb-1.5 block text-xs font-semibold text-slate-600">Τι χρειάζεται; *</label>
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {QUICK_FAULTS.map((fault) => {
                        const selected = hasQuickFault(row.description, fault);
                        return (
                          <button key={fault} type="button" aria-pressed={selected} onClick={() => update(row.id, { description: toggleQuickFault(row.description, fault) })} className={`inline-flex items-center gap-1 min-h-10 rounded-full border px-3 text-xs font-semibold transition-colors sm:min-h-8 ${selected ? 'border-laurel-500 bg-laurel-50 text-slate-900' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'}`}>
                            {selected ? <Check size={12} /> : <Plus size={12} />} {fault}
                          </button>
                        );
                      })}
                    </div>
                    <textarea id={`fault-${row.id}`} className={`${RECORD_INPUT} min-h-[72px]`} value={row.description} onChange={(event) => update(row.id, { description: event.target.value })} placeholder="π.χ. σπασμένο κούμπωμα, χαλαρή πέτρα…" />
                  </div>

                  <div>
                    <button type="button" aria-expanded={open} className="inline-flex min-h-10 items-center gap-1 text-xs font-semibold text-slate-600 transition-colors hover:text-slate-900 sm:min-h-8" onClick={() => setExpanded((current) => ({ ...current, [row.id]: !open }))}>
                      <ChevronDown size={14} className={`transition-transform ${open ? 'rotate-180' : ''}`} /> Κατάσταση, παρελκόμενα, μέγεθος
                      {!open && (row.intakeCondition || row.accessories || row.sizeInfo) && <span className="ml-1 h-1.5 w-1.5 rounded-full bg-laurel-500" />}
                    </button>
                    {open && (
                      <div className="mt-2.5 space-y-3">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <Field label="Κατάσταση παραλαβής"><input className={RECORD_INPUT} value={row.intakeCondition} onChange={(event) => update(row.id, { intakeCondition: event.target.value })} placeholder="π.χ. γρατζουνιές" /></Field>
                          <Field label="Παρελκόμενα"><input className={RECORD_INPUT} value={row.accessories} onChange={(event) => update(row.id, { accessories: event.target.value })} placeholder="π.χ. κουτί, πιστοποιητικό" /></Field>
                        </div>
                        <div>
                          <span className="mb-1.5 block text-xs font-semibold text-slate-600">Μέγεθος</span>
                          <SizeChips options={stockSizeOptions(product)} value={row.sizeInfo} onChange={(sizeInfo) => update(row.id, { sizeInfo })} />
                        </div>
                      </div>
                    )}
                  </div>
                </section>
              );
            })}

            {!isRework && (
              <>
                <button type="button" className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 py-3 text-sm font-semibold text-slate-600 transition-colors hover:border-slate-400 hover:text-slate-800" onClick={() => setRows((current) => [...current, newRow()])}><Plus size={14} /> Κι άλλο τεμάχιο από τον ίδιο πελάτη</button>
                <input className={RECORD_INPUT} value={notes} onChange={(event) => setNotes(event.target.value)} aria-label="Κοινή σημείωση" placeholder="Κοινή σημείωση για την παραλαβή (προαιρετικά)" />
              </>
            )}
          </div>
        </FormStep>
      </div>
    </RecordModal>
  );
}
