import Spinner from '../ui/Spinner';
import React, { useState } from 'react';
import { Building2, CheckCircle, ChevronRight, LockKeyhole, PencilLine, Plus, RotateCcw, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import type { Product, Warehouse } from '../../types';
import type { InventoryEvent, InventoryReconciliationIssue } from '../../features/inventory';
import {
  formatInventoryDateTime,
  formatInventoryInteger,
  formatInventoryQuantity,
  formatSizeLabel,
  getDefaultWarehouseCategory,
  getInventoryEventReversalState,
  getInventoryOperationLabel,
  getReconciliationIssueLabel,
  getWarehouseTypeLabel,
  inventoryRepository,
} from '../../features/inventory';
import { useInventoryEvents, useInventoryReconciliationIssues } from '../../hooks/api/useInventory';
import { warehouseKeys } from '../../hooks/api/useWarehouses';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { useUI } from '../UIProvider';
import EmptyState from '../ui/EmptyState';
import { Button, Field, IconButton, StatusPill } from '../ui/kit';
import InventoryMovementsPanel from './InventoryMovementsPanel';
import { InventorySheet, STOCK_INPUT as INPUT, StockChange } from './ui/StockControls';

export function MovementReversalDialog({
  event,
  events,
  onClose,
  onSaved,
}: {
  event: InventoryEvent;
  events: InventoryEvent[];
  onClose: () => void;
  onSaved: () => Promise<unknown>;
}) {
  const { showToast } = useUI();
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  useRestartDraft('Ακύρωση κίνησης', { reason }, { busy: saving });
  const reversalState = getInventoryEventReversalState(event, events, true);

  const submit = async () => {
    if (!reason.trim()) return;
    setSaving(true);
    try {
      await inventoryRepository.reverseMovementEvent({
        eventId: event.id,
        reason,
        idempotencyKey: `movement-reversal:${event.id}:${crypto.randomUUID()}`,
      });
      await onSaved();
      showToast('Η κίνηση ακυρώθηκε.', 'success');
      onClose();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η ακύρωση δεν ολοκληρώθηκε.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <InventorySheet
      title="Ακύρωση κίνησης"
      subtitle={<span className="font-mono font-semibold text-slate-700">{event.productSku}{event.variantSuffix} · {formatSizeLabel(event.sizeInfo)}</span>}
      onClose={onClose}
      busy={saving}
      width="max-w-md"
      zIndex="z-520"
      footer={(
        <>
          <Button onClick={onClose} disabled={saving}>Πίσω</Button>
          <Button variant="danger" onClick={submit} disabled={saving || !reason.trim()} className="max-sm:flex-1">
            {saving ? <Spinner size={16} /> : <RotateCcw size={16} aria-hidden="true" />} Ακύρωση κίνησης
          </Button>
        </>
      )}
    >
      <div className="space-y-3 text-sm">
        <div className="rounded-xl bg-slate-50 px-4 py-3">
          <p className="font-semibold tabular-nums text-slate-900">{getInventoryOperationLabel(event.operationType)} · {event.onHandDelta > 0 ? '+' : ''}{formatInventoryInteger(event.onHandDelta)}</p>
          <p className="mt-1 text-slate-600">{event.reason}</p>
          <p className="mt-1 text-xs text-slate-500">{formatInventoryDateTime(event.createdAt)}</p>
        </div>
        <p className="text-sm text-slate-500">{reversalState.explanation}</p>
        <input autoFocus value={reason} onChange={(changeEvent) => setReason(changeEvent.target.value)} maxLength={480} placeholder="Γιατί ακυρώνεται;" aria-label="Αιτία ακύρωσης" className={INPUT} />
      </div>
    </InventorySheet>
  );
}

export function InventoryHistoryDialog({
  productsBySku,
  placeNames,
  warehouses,
  isAdmin,
  onClose,
  onRefresh,
}: {
  productsBySku: ReadonlyMap<string, Product>;
  placeNames: ReadonlyMap<string, string>;
  warehouses: Warehouse[];
  isAdmin: boolean;
  onClose: () => void;
  onRefresh: () => Promise<unknown>;
}) {
  const [limit, setLimit] = useState(250);
  const [reversal, setReversal] = useState<InventoryEvent | null>(null);
  const eventsQuery = useInventoryEvents(true, limit, !isAdmin);
  const events = eventsQuery.data || [];
  return (
    <InventorySheet title="Ιστορικό κινήσεων" onClose={onClose} width="max-w-3xl">
      <InventoryMovementsPanel
        productsBySku={productsBySku}
        placeNames={placeNames}
        events={events}
        loading={eventsQuery.isLoading}
        fetching={eventsQuery.isFetching}
        limit={limit}
        warehouses={warehouses}
        isAdmin={isAdmin}
        onLoadMore={() => setLimit((current) => current + 250)}
        onReverse={setReversal}
      />
      {reversal && (
        <MovementReversalDialog
          event={reversal}
          events={events}
          onClose={() => setReversal(null)}
          onSaved={async () => { await onRefresh(); return eventsQuery.refetch(); }}
        />
      )}
    </InventorySheet>
  );
}

function ReconciliationIssueCard({ issue, warehouses, onResolved }: { issue: InventoryReconciliationIssue; warehouses: Warehouse[]; onResolved: () => Promise<unknown> }) {
  const { showToast } = useUI();
  const needsTarget = issue.issueType === 'negative_opening_balance' || issue.issueType === 'duplicate_location_rows';
  const needsWarehouse = issue.issueType === 'unknown_warehouse';
  const [target, setTarget] = useState(needsTarget ? String(Math.max(0, issue.actualQuantity || 0)) : '');
  const [targetWarehouseId, setTargetWarehouseId] = useState(warehouses.find((warehouse) => warehouse.type === 'Central')?.id || warehouses[0]?.id || '');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const resolve = async () => {
    if (!note.trim()) return;
    setSaving(true);
    try {
      await inventoryRepository.resolveReconciliationIssue({
        issueId: issue.id,
        resolutionNote: note.trim(),
        targetOnHand: needsTarget ? Number(target || 0) : null,
        targetWarehouseId: needsWarehouse ? targetWarehouseId : null,
      });
      await onResolved();
      showToast('Η εκκρεμότητα επιλύθηκε.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η επίλυση δεν ολοκληρώθηκε.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <article className="py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-900">{getReconciliationIssueLabel(issue.issueType)}</h3>
        <StatusPill tone={issue.severity === 'blocking' ? 'danger' : 'warning'}>{issue.severity === 'blocking' ? 'Μπλοκάρει κινήσεις' : 'Προειδοποίηση'}</StatusPill>
      </div>
      <p className="mt-1 font-mono text-sm font-medium text-slate-700">{issue.productSku || '—'}{issue.variantSuffix} · {formatSizeLabel(issue.sizeInfo)}</p>
      {(issue.expectedQuantity != null || issue.actualQuantity != null) && (
        <p className="mt-1 text-sm tabular-nums text-slate-500">Αναμενόμενο <strong className="font-semibold text-slate-900">{issue.expectedQuantity ?? '—'}</strong> · Καταγεγραμμένο <strong className="font-semibold text-slate-900">{issue.actualQuantity ?? '—'}</strong></p>
      )}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        {needsTarget && (
          <input aria-label="Σωστή ποσότητα" inputMode="numeric" value={target} onChange={(event) => setTarget(event.target.value.replace(/[^\d]/g, ''))} className={`${INPUT} sm:w-28`} />
        )}
        {needsWarehouse && (
          <select aria-label="Αποθήκη" value={targetWarehouseId} onChange={(event) => setTargetWarehouseId(event.target.value)} className={`${INPUT} sm:w-48`}>
            {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>
        )}
        <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} placeholder="Σημείωση επίλυσης" aria-label="Σημείωση επίλυσης" className={INPUT} />
        <Button variant="primary" onClick={resolve} disabled={saving || !note.trim()}>
          {saving ? <Spinner size={16} /> : 'Επίλυση'}
        </Button>
      </div>
      {needsTarget && target !== '' && issue.actualQuantity != null && Number(target) !== issue.actualQuantity && (
        <p className="mt-2 text-sm text-slate-600">Απόθεμα <StockChange before={issue.actualQuantity} after={Number(target)} className="ml-1" /></p>
      )}
    </article>
  );
}

export function ReconciliationDialog({ warehouses, onClose, onResolved }: { warehouses: Warehouse[]; onClose: () => void; onResolved: () => Promise<unknown> }) {
  const issuesQuery = useInventoryReconciliationIssues(true);
  const issues = issuesQuery.data || [];
  return (
    <InventorySheet title="Συμφωνία αποθέματος" subtitle="Εκκρεμότητες που χρειάζονται απόφαση διαχειριστή" onClose={onClose} width="max-w-3xl">
      {issuesQuery.isLoading ? (
        <div className="flex items-center justify-center gap-2 p-10 text-slate-500"><Spinner size={18} /> Φόρτωση…</div>
      ) : issues.length === 0 ? (
        <EmptyState icon={CheckCircle} title="Δεν υπάρχουν εκκρεμότητες." variant="plain" />
      ) : (
        <div className="divide-y divide-slate-200">
          {issues.map((issue) => <ReconciliationIssueCard key={issue.id} issue={issue} warehouses={warehouses} onResolved={onResolved} />)}
        </div>
      )}
    </InventorySheet>
  );
}

interface WarehouseFormState {
  id?: string;
  name: string;
  type: Warehouse['type'];
  category: string;
  address: string;
  isSystem: boolean;
}

const emptyWarehouseForm = (): WarehouseFormState => ({
  name: '', type: 'Showroom', category: getDefaultWarehouseCategory('Showroom'), address: '', isSystem: false,
});

const warehouseTypeOptions: Array<{ value: Warehouse['type']; label: string }> = [
  { value: 'Showroom', label: 'Δειγματολόγιο' },
  { value: 'Store', label: 'Αποθηκευτικός χώρος' },
  { value: 'Other', label: 'Λοιπή θέση αποθέματος' },
];

export function WarehousesDialog({
  warehouses,
  totals,
  protectedIds,
  isAdmin,
  onClose,
  onRefresh,
  onShowWarehouse,
}: {
  warehouses: Warehouse[];
  totals: Map<string, { onHand: number; reserved: number; skus: number }>;
  protectedIds: ReadonlySet<string>;
  isAdmin: boolean;
  onClose: () => void;
  onRefresh: () => Promise<unknown>;
  onShowWarehouse: (warehouseId: string) => void;
}) {
  const queryClient = useQueryClient();
  const { showToast, confirm } = useUI();
  const [form, setForm] = useState<WarehouseFormState | null>(null);
  const [saving, setSaving] = useState(false);
  useRestartDraft('Στοιχεία αποθήκης', form, { enabled: !!form, busy: saving });

  const save = async () => {
    if (!form || !form.name.trim() || !form.category.trim()) return;
    const normalized = form.name.trim().toLocaleLowerCase('el-GR');
    if (warehouses.some((warehouse) => warehouse.id !== form.id && warehouse.name.trim().toLocaleLowerCase('el-GR') === normalized)) {
      showToast('Υπάρχει ήδη αποθήκη με αυτό το όνομα.', 'error');
      return;
    }
    setSaving(true);
    try {
      await inventoryRepository.saveWarehouse({ id: form.id, name: form.name, type: form.type, category: form.category, address: form.address });
      await Promise.all([queryClient.invalidateQueries({ queryKey: warehouseKeys.all }), onRefresh()]);
      showToast(form.id ? 'Η αποθήκη ενημερώθηκε.' : 'Η αποθήκη δημιουργήθηκε.', 'success');
      setForm(null);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η αποθήκη δεν αποθηκεύτηκε.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const remove = async (warehouse: Warehouse) => {
    const stats = totals.get(warehouse.id);
    if (stats && (stats.onHand > 0 || stats.reserved > 0)) {
      showToast(`Η «${warehouse.name}» έχει ${formatInventoryQuantity(stats.onHand)}. Μεταφέρετε ή μηδενίστε το απόθεμα πρώτα.`, 'error');
      return;
    }
    const accepted = await confirm({ title: 'Διαγραφή αποθήκης', message: `Να διαγραφεί η «${warehouse.name}»;`, confirmText: 'Διαγραφή', isDestructive: true });
    if (!accepted) return;
    try {
      await inventoryRepository.deleteWarehouse(warehouse.id);
      await Promise.all([queryClient.invalidateQueries({ queryKey: warehouseKeys.all }), onRefresh()]);
      showToast('Η αποθήκη διαγράφηκε.', 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η αποθήκη δεν διαγράφηκε.', 'error');
    }
  };

  return (
    <InventorySheet
      title={form ? (form.id ? 'Επεξεργασία αποθήκης' : 'Νέα αποθήκη') : 'Αποθήκες'}
      onClose={onClose}
      busy={saving}
      width="max-w-3xl"
      footer={form ? (
        <>
          <Button onClick={() => setForm(null)} disabled={saving}>Πίσω</Button>
          <Button variant="primary" onClick={save} disabled={saving || !form.name.trim() || !form.category.trim()} className="max-sm:flex-1">
            {saving ? <Spinner size={16} /> : null} Αποθήκευση
          </Button>
        </>
      ) : isAdmin ? (
        <Button variant="primary" icon={Plus} onClick={() => setForm(emptyWarehouseForm())} className="max-sm:flex-1">Νέα αποθήκη</Button>
      ) : undefined}
    >
      {form ? (
        <div className="space-y-4">
          <Field label="Όνομα">
            <input autoFocus value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} maxLength={120} placeholder="π.χ. Δειγματολόγιο Μαρίας" className={INPUT} />
          </Field>
          <Field label="Κατηγορία / υπεύθυνος">
            <input value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })} maxLength={80} className={INPUT} />
          </Field>
          {!form.isSystem && (
            <Field label="Τύπος">
              <select
                value={form.type}
                onChange={(event) => {
                  const type = event.target.value as Warehouse['type'];
                  setForm({ ...form, type, category: form.category === getDefaultWarehouseCategory(form.type) ? getDefaultWarehouseCategory(type) : form.category });
                }}
                className={INPUT}
              >
                {warehouseTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </Field>
          )}
          <Field label="Τοποθεσία / σημείωση">
            <input value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} maxLength={250} className={INPUT} />
          </Field>
        </div>
      ) : (
        <ul className="divide-y divide-slate-100">
          {warehouses.map((warehouse) => {
            const stats = totals.get(warehouse.id);
            const locked = protectedIds.has(warehouse.id);
            return (
              <li key={warehouse.id} className="flex items-center gap-3 py-3">
                <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${warehouse.type === 'Central' ? 'bg-laurel-100 text-laurel-700' : 'bg-slate-100 text-slate-600'}`}>
                  {locked ? <LockKeyhole size={16} /> : <Building2 size={16} />}
                </span>
                <button type="button" onClick={() => onShowWarehouse(warehouse.id)} className="group min-w-0 flex-1 text-left">
                  <p className="flex items-center gap-1 text-sm font-semibold text-slate-900 group-hover:text-laurel-700"><span className="truncate">{warehouse.name}</span><ChevronRight size={14} className="shrink-0 text-slate-400" aria-hidden="true" /></p>
                  <p className="truncate text-xs text-slate-500">
                    {locked ? 'Ενημερώνεται μόνο από τις Παρακαταθήκες' : `${warehouse.category || getWarehouseTypeLabel(warehouse.type)}${warehouse.address ? ` · ${warehouse.address}` : ''}`}
                  </p>
                </button>
                <span className="shrink-0 text-right text-xs tabular-nums text-slate-500">
                  <strong className="block text-base font-semibold text-slate-900">{formatInventoryInteger(stats?.onHand || 0)}</strong>
                  {formatInventoryInteger(stats?.skus || 0)} κωδ.
                </span>
                {isAdmin && !locked && (
                  <span className="flex">
                    <IconButton
                      icon={PencilLine}
                      label={`Επεξεργασία ${warehouse.name}`}
                      onClick={() => setForm({ id: warehouse.id, name: warehouse.name, type: warehouse.type, category: warehouse.category || getDefaultWarehouseCategory(warehouse.type), address: warehouse.address || '', isSystem: Boolean(warehouse.is_system) })}
                    />
                    {!warehouse.is_system && (
                      <IconButton icon={Trash2} label={`Διαγραφή ${warehouse.name}`} danger onClick={() => remove(warehouse)} />
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </InventorySheet>
  );
}
