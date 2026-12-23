import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Plus,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import type { Product } from '../../types';
import CustomerSearchSelect, { type CustomerSearchOption } from '../records/CustomerSearchSelect';
import { getCatalogSelectionPricing } from '../../utils/skuProductPicker';
import { formatGreekMoney, formatGreekNumber, type CustomerNotes, type PickedPiece } from '../../features/records';
import { mergePieceIntoRows } from '../../features/consignments';
import { CONSIGNMENT_BULK_DRAFT_STORAGE_KEY, clusterDraftRowsByCustomer, createEmptyConsignmentDraftRow, groupConsignmentDraftRows, parseConsignmentDraft, plusDaysIsoDate, serializeConsignmentDraft, validateConsignmentDraftRows, type ConsignmentDraftRow } from '../../features/consignments';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import ViewportPortal from '../records/ViewportPortal';
import { useConsignmentDrawPlans } from './ConsignmentLineExtras';
import ConsignmentPieceList from './ConsignmentPieceList';
import { piecePricing, useFlash } from './useConsignmentDraftPieces';
import { useWarehouseStock } from '../records/useWarehouseStock';
import PieceSearchInput from '../records/PieceSearchInput';
import { useDiscardGuard } from '../records/useDiscardGuard';
import { DialogFooter, DialogHeader } from '../ui/kit';
import { ACTION_PRIMARY, ACTION_QUIET, DraftSummary, Field, ROW_BUTTON, RECORD_INPUT } from '../records/recordUi';

type WarehouseOption = { id: string; name: string };

interface Props {
  customers: CustomerSearchOption[];
  products: Product[];
  orders: any[];
  existingOrderLineIds: Set<string | null>;
  warehouses: WarehouseOption[];
  defaultSellerId?: string;
  canSeeCost: boolean;
  notes?: CustomerNotes;
  onClose: () => void;
  /** `true` μόνο όταν αποθηκεύτηκαν όλα· αλλιώς το τοπικό πρόχειρο μένει. */
  onSubmit: (groups: ReturnType<typeof groupConsignmentDraftRows>) => Promise<boolean>;
  saving: boolean;
}

export default function BulkConsignmentWorkbench({
  customers,
  products,
  orders,
  existingOrderLineIds,
  warehouses,
  defaultSellerId,
  canSeeCost,
  notes: customerNotes,
  onClose,
  onSubmit,
  saving,
}: Props) {
  const defaultWarehouseId = warehouses[0]?.id || '';
  const [reviewDate, setReviewDate] = useState(plusDaysIsoDate(30));
  const [warehouseId, setWarehouseId] = useState(defaultWarehouseId);
  const productsBySku = useMemo(() => new Map(products.map((product) => [product.sku, product])), [products]);
  const [sharedNotes, setSharedNotes] = useState('');
  const [rows, setRows] = useState<ConsignmentDraftRow[]>(() => [
    createEmptyConsignmentDraftRow({ warehouseId: defaultWarehouseId, reviewDate: plusDaysIsoDate(30) }),
  ]);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  useRestartDraft('Μαζική παρακαταθήκη', { reviewDate, warehouseId, sharedNotes, rows }, { busy: saving });
  // Οι γραμμές μένουν στο τοπικό πρόχειρο. Χάνονται μόνο κοινές προεπιλογές που δεν έχουν περάσει σε γραμμή.
  const defaultsNotApplied = (sharedNotes.trim() !== '' && !rows.some((row) => row.notes === sharedNotes))
    || !rows.some((row) => (row.warehouseId || defaultWarehouseId) === warehouseId)
    || !rows.some((row) => row.reviewDate === reviewDate);
  const leave = useDiscardGuard({ dirty: defaultsNotApplied, busy: saving, message: 'Οι κοινές προεπιλογές που αλλάξατε δεν έχουν εφαρμοστεί στις γραμμές και θα χαθούν. Οι πελάτες και τα τεμάχια μένουν στο πρόχειρο.' });
  const requestClose = () => void leave(onClose);

  const [flashId, flash] = useFlash();
  const stock = useWarehouseStock(warehouseId || defaultWarehouseId);

  // Όσο αποθηκεύει, το Escape δεν κλείνει ούτε αυτό ούτε το παράθυρο από κάτω.
  useEscapeToClose(requestClose);

  useEffect(() => {
    const restored = parseConsignmentDraft(window.localStorage.getItem(CONSIGNMENT_BULK_DRAFT_STORAGE_KEY));
    if (restored && restored.some((row) => row.sku || row.customerId)) {
      setRows(restored);
      setWarehouseId(restored[0]?.warehouseId || defaultWarehouseId);
      setReviewDate(restored[0]?.reviewDate || plusDaysIsoDate(30));
    }
  }, [defaultWarehouseId]);

  useEffect(() => {
    const tagged = orders.flatMap((order) => {
      const customerId = order.customer_id || '';
      return (order.items || [])
        .filter((item: any) => item.fulfillment_mode === 'consignment' && !existingOrderLineIds.has(item.line_id || null))
        .map((item: any) => {
          const pricing = getCatalogSelectionPricing(products, {
            sku: item.sku,
            variant_suffix: item.variant_suffix || null,
          });
          return { order, item, customerId, pricing };
        });
    });
    if (tagged.length > 0) {
      const blockByCustomer = new Map<string, string>();
      const nextRows: ConsignmentDraftRow[] = tagged.map(({ order, item, customerId, pricing }) => {
        let blockId = blockByCustomer.get(customerId);
        if (!blockId) {
          blockId = crypto.randomUUID();
          blockByCustomer.set(customerId, blockId);
        }
        return {
          ...createEmptyConsignmentDraftRow({
            blockId,
            customerId,
            warehouseId: warehouseId || defaultWarehouseId,
            reviewDate,
          }),
          sku: item.sku,
          variantSuffix: item.variant_suffix || '',
          sizeInfo: item.size_info || '',
          quantity: item.quantity,
          unitCost: pricing.unitCost,
          unitPrice: Number(item.price_at_order ?? pricing.unitPrice),
          sourceOrderId: order.id,
          orderLineId: item.line_id || '',
        };
      });
      setRows((current) => (current.length === 1 && !current[0].customerId && !current[0].sku ? nextRows : current));
    }
  }, [orders, products, existingOrderLineIds, warehouseId, defaultWarehouseId, reviewDate]);

  useEffect(() => {
    window.localStorage.setItem(CONSIGNMENT_BULK_DRAFT_STORAGE_KEY, serializeConsignmentDraft(rows));
  }, [rows]);

  const catalogSkus = useMemo(() => new Set(products.map((product) => product.sku)), [products]);
  const issues = useMemo(() => validateConsignmentDraftRows(rows, catalogSkus), [rows, catalogSkus]);
  const clusters = useMemo(() => clusterDraftRowsByCustomer(rows), [rows]);
  const totals = useMemo(() => ({
    pieces: rows.reduce((sum, row) => sum + (row.sku ? Number(row.quantity) || 0 : 0), 0),
    value: rows.reduce((sum, row) => sum + (row.sku ? (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0) : 0), 0),
    cost: rows.reduce((sum, row) => sum + (row.sku ? (Number(row.quantity) || 0) * (Number(row.unitCost) || 0) : 0), 0),
    clients: new Set(rows.map((row) => row.customerId).filter(Boolean)).size,
  }), [rows]);

  const updateRow = (id: string, patch: Partial<ConsignmentDraftRow>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)));
  };

  const addPiece = (cluster: { blockId: string; customerId: string; rows: ConsignmentDraftRow[] }, piece: PickedPiece) => {
    const result = mergePieceIntoRows(
      cluster.rows,
      piece,
      () => createEmptyConsignmentDraftRow({ blockId: cluster.blockId, customerId: cluster.customerId, warehouseId, reviewDate, notes: sharedNotes }),
      piecePricing(products, piece),
    );
    const byId = new Map(result.rows.map((row) => [row.id, row]));
    setRows((current) => {
      const known = new Set(current.map((row) => row.id));
      return [...current.map((row) => byId.get(row.id) || row), ...result.rows.filter((row) => !known.has(row.id))];
    });
    flash(result.rowId);
  };

  const replacePiece = (id: string, piece: PickedPiece) => {
    updateRow(id, { ...piecePricing(products, piece), sku: piece.sku, variantSuffix: piece.variantSuffix, sizeInfo: piece.sizeInfo, orderLineId: '', sourceOrderId: '' });
    flash(id);
  };

  /** Ο πελάτης μένει στη λίστα ακόμη κι αν σβηστεί το τελευταίο του τεμάχιο. */
  const removeRow = (cluster: { blockId: string; customerId: string; rows: ConsignmentDraftRow[] }, id: string) => {
    setRows((current) => {
      if (cluster.rows.length > 1) return current.filter((row) => row.id !== id);
      const placeholder = createEmptyConsignmentDraftRow({ blockId: cluster.blockId, customerId: cluster.customerId, warehouseId, reviewDate, notes: sharedNotes });
      return current.map((row) => (row.id === id ? placeholder : row));
    });
  };

  const applyDefaultsToAll = () => {
    setRows((current) => current.map((row) => ({
      ...row,
      warehouseId: warehouseId || row.warehouseId,
      reviewDate,
      notes: sharedNotes || row.notes,
    })));
  };

  const addClientBlock = () => {
    setRows((current) => [
      ...current,
      createEmptyConsignmentDraftRow({ warehouseId, reviewDate, notes: sharedNotes }),
    ]);
  };

  const duplicateCluster = (clusterRows: ConsignmentDraftRow[]) => {
    const blockId = crypto.randomUUID();
    setRows((current) => [
      ...current,
      ...clusterRows.map((row) => ({
        ...row,
        id: crypto.randomUUID(),
        blockId,
        orderLineId: '',
        sourceOrderId: '',
      })),
    ]);
  };

  const removeCluster = (clusterRows: ConsignmentDraftRow[]) => {
    const ids = new Set(clusterRows.map((row) => row.id));
    setRows((current) => {
      const next = current.filter((row) => !ids.has(row.id));
      return next.length > 0 ? next : [createEmptyConsignmentDraftRow({ warehouseId, reviewDate })];
    });
  };

  const submit = async () => {
    setSubmitAttempted(true);
    if (issues.length > 0) return;
    const saved = await onSubmit(groupConsignmentDraftRows(rows, defaultSellerId || null));
    if (saved) window.localStorage.removeItem(CONSIGNMENT_BULK_DRAFT_STORAGE_KEY);
  };

  return (
    <ViewportPortal>
    <div className="fixed inset-0 z-190 flex flex-col bg-white print:hidden" role="dialog" aria-modal="true" aria-label="Μαζική Δημιουργία Παρακαταθηκών">
      <DialogHeader
        icon={Users}
        title="Μαζική δημιουργία Παρακαταθηκών"
        description="Αποθηκεύονται μαζί για όλους τους πελάτες ή για κανέναν."
        onClose={requestClose}
        closeDisabled={saving}
      />

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-[1400px] gap-6 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-8">
          <div className="min-w-0 space-y-6">
            {clusters.map((cluster, clusterIndex) => <ClusterPlans key={cluster.blockId} rows={cluster.rows} warehouseId={warehouseId}>{(plans) => {
              const filled = cluster.rows.filter((row) => row.sku);
              const pieces = filled.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
              const value = filled.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0), 0);
              return (
                <section aria-label={`Πελάτης ${clusterIndex + 1}`} className={`space-y-3 ${clusterIndex > 0 ? 'border-t border-slate-200 pt-6' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-200 text-xs tabular-nums text-slate-700">{clusterIndex + 1}</span>
                      Πελάτης
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="mr-1 tabular-nums text-slate-500">{formatGreekNumber(pieces)} τεμ. · <strong className="font-semibold text-slate-900">{formatGreekMoney(value)}</strong></span>
                      <button type="button" className={ROW_BUTTON} onClick={() => duplicateCluster(cluster.rows)} aria-label="Αντιγραφή πελάτη" title="Ίδια τεμάχια και για άλλον πελάτη"><Copy size={13} /> Αντιγραφή</button>
                      <button type="button" className="grid h-10 w-10 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-red-50 hover:text-red-700 sm:h-9 sm:w-9" onClick={() => removeCluster(cluster.rows)} aria-label="Αφαίρεση πελάτη"><X size={15} /></button>
                    </div>
                  </div>
                  <CustomerSearchSelect
                    customers={customers}
                    value={cluster.customerId}
                    notes={customerNotes}
                    onChange={(customerId) => {
                      const ids = new Set(cluster.rows.map((row) => row.id));
                      setRows((current) => current.map((row) => ids.has(row.id) ? { ...row, customerId } : row));
                    }}
                  />
                  <PieceSearchInput products={products} stock={stock} onPick={(piece) => addPiece(cluster, piece)} />
                  <ConsignmentPieceList
                    rows={cluster.rows}
                    products={products}
                    productsBySku={productsBySku}
                    plans={plans}
                    stock={stock}
                    showCost={canSeeCost}
                    highlightId={flashId}
                    onChange={updateRow}
                    onReplace={replacePiece}
                    onRemove={(id) => removeRow(cluster, id)}
                  />
                </section>
              );
            }}</ClusterPlans>)}

            <button type="button" className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 py-4 text-sm font-semibold text-slate-600 transition-colors hover:border-slate-400 hover:bg-slate-50 hover:text-slate-800" onClick={addClientBlock}>
              <Plus size={16} /> Προσθήκη πελάτη
            </button>
          </div>

          <aside className="space-y-5 border-t border-slate-200 pt-6 lg:sticky lg:top-6 lg:self-start lg:border-l lg:border-t-0 lg:pl-8 lg:pt-0">
            <DraftSummary
              title="Σύνοψη συνεδρίας"
              value={formatGreekMoney(totals.value)}
              caption={`${formatGreekNumber(totals.clients)} πελάτες · ${formatGreekNumber(totals.pieces)} τεμ.`}
              costLabel="Έκθεση κόστους"
              cost={canSeeCost ? formatGreekMoney(totals.cost) : undefined}
              margin={formatGreekMoney(totals.value - totals.cost)}
            />
            {submitAttempted && issues.length > 0 && (
              <div role="alert" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
                <div className="mb-2 flex items-center gap-2 font-semibold"><AlertTriangle size={16} /> Έλεγχος πριν την αποθήκευση</div>
                <ul className="list-disc space-y-1 pl-5 text-sm">
                  {issues.map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              </div>
            )}
            <div className="space-y-3 border-t border-slate-200 pt-5">
              <h3 className="text-sm font-semibold text-slate-900">Κοινές προεπιλογές</h3>
              <Field label="Αποθήκη προέλευσης">
                <div className="relative">
                  <Warehouse size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                  <select className={`${RECORD_INPUT} pl-9`} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                    {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                  </select>
                </div>
              </Field>
              <Field label="Επανέλεγχος (30 ημέρες)">
                <input type="date" className={RECORD_INPUT} value={reviewDate} onChange={(event) => setReviewDate(event.target.value)} />
              </Field>
              <Field label="Κοινή σημείωση">
                <input className={RECORD_INPUT} value={sharedNotes} onChange={(event) => setSharedNotes(event.target.value)} placeholder="Προαιρετική, για όλες τις νέες γραμμές" />
              </Field>
              <button type="button" className={`${ROW_BUTTON} w-full justify-center`} onClick={applyDefaultsToAll}>Εφαρμογή σε όλες τις γραμμές</button>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">
              Το πρόχειρο κρατιέται σε αυτή τη συσκευή μέχρι να αποθηκευτεί. Χρειάζεται σύνδεση.
            </p>
          </aside>
        </div>
      </div>

      <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <span className="mr-auto text-sm tabular-nums text-slate-600">{formatGreekNumber(totals.pieces)} τεμ. · <strong className="font-semibold text-slate-900">{formatGreekMoney(totals.value)}</strong></span>
        <button type="button" className={ACTION_QUIET} onClick={requestClose} disabled={saving}>Ακύρωση</button>
        <button type="button" className={ACTION_PRIMARY} disabled={saving} onClick={submit}>
          {saving ? <Spinner size={16} /> : <Plus size={16} />}
          Δημιουργία όλων
        </button>
      </DialogFooter>
    </div>
    </ViewportPortal>
  );
}

/** Per-customer stock preview; a component so the hook runs once per cluster. */
function ClusterPlans({
  rows,
  warehouseId,
  children,
}: {
  rows: ConsignmentDraftRow[];
  warehouseId: string;
  children: (plans: ReturnType<typeof useConsignmentDrawPlans>) => React.ReactNode;
}) {
  const lines = useMemo(() => rows.map((row) => ({ sku: row.sku, variantSuffix: row.variantSuffix, sizeInfo: row.sizeInfo, quantity: Number(row.quantity) || 0 })), [rows]);
  const plans = useConsignmentDrawPlans(lines, rows[0]?.warehouseId || warehouseId);
  return <>{children(plans)}</>;
}
