import { useRestartDraft } from '../../hooks/useRestartBlocker';
import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Copy,
  Loader2,
  Plus,
  Users,
  Warehouse,
  X,
} from 'lucide-react';
import type { Product } from '../../types';
import CustomerSearchSelect, { type CustomerSearchOption } from './CustomerSearchSelect';
import { getCatalogSelectionPricing } from '../../utils/skuProductPicker';
import {
  formatGreekMoney,
  formatGreekNumber,
  mergePieceIntoRows,
  type CustomerServiceStats,
  type PickedPiece,
} from '../../features/customerService';
import {
  CONSIGNMENT_BULK_DRAFT_STORAGE_KEY,
  clusterDraftRowsByCustomer,
  createEmptyConsignmentDraftRow,
  groupConsignmentDraftRows,
  parseConsignmentDraft,
  plusDaysIsoDate,
  serializeConsignmentDraft,
  validateConsignmentDraftRows,
  type ConsignmentDraftRow,
} from '../../features/customerService/bulkConsignmentDraft';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import ViewportPortal from './ViewportPortal';
import { useConsignmentDrawPlans } from './consignments/ConsignmentLineExtras';
import ConsignmentPieceList from './consignments/ConsignmentPieceList';
import { piecePricing, useFlash, useWarehouseStock } from './consignments/useConsignmentDraftPieces';
import PieceSearchInput from './shared/PieceSearchInput';
import { ACTION_PRIMARY, ACTION_QUIET, Field, ROW_BUTTON, SERVICE_INPUT } from './shared/serviceUi';

type WarehouseOption = { id: string; name: string };

interface Props {
  customers: CustomerSearchOption[];
  products: Product[];
  orders: any[];
  existingOrderLineIds: Set<string | null>;
  warehouses: WarehouseOption[];
  defaultSellerId?: string;
  canSeeCost: boolean;
  stats?: Map<string, CustomerServiceStats>;
  onClose: () => void;
  onSubmit: (groups: ReturnType<typeof groupConsignmentDraftRows>) => Promise<void>;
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
  stats,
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
    useRestartDraft('Μαζική παρακαταθήκη', { reviewDate, warehouseId, sharedNotes, rows });

  const [flashId, flash] = useFlash();
  const stock = useWarehouseStock(warehouseId || defaultWarehouseId);

  useEscapeToClose(onClose, saving);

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
    await onSubmit(groupConsignmentDraftRows(rows, defaultSellerId || null));
    window.localStorage.removeItem(CONSIGNMENT_BULK_DRAFT_STORAGE_KEY);
  };

  return (
    <ViewportPortal>
    <div className="fixed inset-0 z-190 flex flex-col bg-slate-50 print:hidden" role="dialog" aria-modal="true" aria-label="Μαζική Δημιουργία Παρακαταθηκών">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 py-3.5 shadow-xs sm:px-6">
        <div className="mx-auto flex max-w-[1500px] flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] text-white">
              <Users size={19} />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-black tracking-tight text-[#060b00]">Μαζική Δημιουργία Παρακαταθηκών</h2>
              <p className="text-xs text-slate-500">
                Ένα πρόχειρο ανά συνεδρία. Η αποθήκευση γίνεται ατομικά για όλους τους πελάτες ή για κανέναν.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ACTION_QUIET} onClick={onClose} disabled={saving}>Ακύρωση</button>
            <button type="button" className={ACTION_PRIMARY} disabled={saving} onClick={submit}>
              {saving ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
              Δημιουργία όλων
            </button>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto grid max-w-[1500px] gap-5 p-4 sm:p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4">
            {clusters.map((cluster, clusterIndex) => <ClusterPlans key={cluster.blockId} rows={cluster.rows} warehouseId={warehouseId}>{(plans) => {
              const filled = cluster.rows.filter((row) => row.sku);
              const pieces = filled.reduce((sum, row) => sum + (Number(row.quantity) || 0), 0);
              const value = filled.reduce((sum, row) => sum + (Number(row.quantity) || 0) * (Number(row.unitPrice) || 0), 0);
              return (
                <section aria-label={`Πελάτης ${clusterIndex + 1}`} className="space-y-3 rounded-3xl border border-slate-200/70 bg-white p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-black text-slate-900">
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-[11px] text-white">{clusterIndex + 1}</span>
                      Πελάτης
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-600">{formatGreekNumber(pieces)} τεμ.</span>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-indigo-700">{formatGreekMoney(value)}</span>
                      <button type="button" className={ROW_BUTTON} onClick={() => duplicateCluster(cluster.rows)} aria-label="Αντιγραφή πελάτη" title="Ίδια τεμάχια και για άλλον πελάτη"><Copy size={13} /> Αντιγραφή</button>
                      <button type="button" className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-600" onClick={() => removeCluster(cluster.rows)} aria-label="Αφαίρεση πελάτη"><X size={15} /></button>
                    </div>
                  </div>
                  <CustomerSearchSelect
                    customers={customers}
                    value={cluster.customerId}
                    stats={stats}
                    focus="consignments"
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

            <button type="button" className="flex w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 py-4 text-sm font-black text-slate-500 transition hover:border-slate-400 hover:bg-white hover:text-slate-800" onClick={addClientBlock}>
              <Plus size={16} /> Προσθήκη πελάτη
            </button>
          </div>

          <aside className="space-y-4 lg:sticky lg:top-0 lg:self-start">
            <div className="rounded-2xl bg-linear-to-br from-[#1c2812] via-[#0b1204] to-[#060b00] p-4 text-white">
              <div className="text-[10px] font-black uppercase tracking-widest text-white/50">Σύνοψη συνεδρίας</div>
              <div className="mt-1 text-3xl font-black tabular-nums">{formatGreekMoney(totals.value)}</div>
              <div className="mt-0.5 text-xs font-bold text-white/60">{formatGreekNumber(totals.clients)} πελάτες · {formatGreekNumber(totals.pieces)} τεμ.</div>
              {canSeeCost && (
                <dl className="mt-3 grid grid-cols-2 gap-2 border-t border-white/10 pt-3 text-xs">
                  <div><dt className="text-white/50">Έκθεση κόστους</dt><dd className="font-black tabular-nums">{formatGreekMoney(totals.cost)}</dd></div>
                  <div><dt className="text-white/50">Περιθώριο</dt><dd className="font-black tabular-nums text-emerald-300">{formatGreekMoney(totals.value - totals.cost)}</dd></div>
                </dl>
              )}
            </div>
            {submitAttempted && issues.length > 0 && (
              <div role="alert" className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                <div className="mb-2 flex items-center gap-2 font-black"><AlertTriangle size={16} /> Έλεγχος πριν την αποθήκευση</div>
                <ul className="list-disc space-y-1 pl-5 text-xs font-bold">
                  {issues.map((issue) => <li key={issue}>{issue}</li>)}
                </ul>
              </div>
            )}
            <div className="space-y-3 rounded-2xl border border-slate-200/70 bg-white p-4">
              <div className="text-[11px] font-black uppercase tracking-widest text-slate-400">Κοινές προεπιλογές</div>
              <Field label="Αποθήκη προέλευσης">
                <div className="relative">
                  <Warehouse size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <select className={`${SERVICE_INPUT} pl-9`} value={warehouseId} onChange={(event) => setWarehouseId(event.target.value)}>
                    {warehouses.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                  </select>
                </div>
              </Field>
              <Field label="Επανέλεγχος (30 ημέρες)">
                <input type="date" className={SERVICE_INPUT} value={reviewDate} onChange={(event) => setReviewDate(event.target.value)} />
              </Field>
              <Field label="Κοινή σημείωση">
                <input className={SERVICE_INPUT} value={sharedNotes} onChange={(event) => setSharedNotes(event.target.value)} placeholder="Προαιρετική, για όλες τις νέες γραμμές" />
              </Field>
              <button type="button" className={`${ROW_BUTTON} w-full justify-center`} onClick={applyDefaultsToAll}>Εφαρμογή σε όλες τις γραμμές</button>
            </div>
            <p className="px-1 text-[11px] leading-relaxed text-slate-500">
              Το τοπικό πρόχειρο διατηρείται μέχρι επιτυχή αποθήκευση. Η κίνηση απαιτεί σύνδεση και ολοκληρώνεται για όλους τους πελάτες μαζί.
            </p>
          </aside>
        </div>
      </div>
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
