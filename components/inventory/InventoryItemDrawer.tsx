import ProductPhoto from '../products/ProductPhoto';
import Spinner from '../ui/Spinner';
import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, ArrowRight, Check, ExternalLink, Image as ImageIcon, PackagePlus } from 'lucide-react';
import type { Product, Warehouse } from '../../types';
import type { InventoryAvailability, InventoryEvent } from '../../features/inventory';
import {
  formatInventoryInteger,
  formatSizeLabel,
  inventoryRepository,
} from '../../features/inventory';
import { useInventoryItemEvents } from '../../hooks/api/useInventory';
import { useUI } from '../UIProvider';
import { variantLabel } from '../catalog/VariantDot';
import { Button, IconButton } from '../ui/kit';
import { ItemMovements } from './MovementStories';
import { MovementReversalDialog } from './InventoryAdminDialogs';
import { InventorySheet, QtyStepper, SkuLabel, StockChange } from './ui/StockControls';

interface BucketRowProps {
  row: InventoryAvailability;
  destinations: Warehouse[];
  /** Pieces of the same size already in another warehouse, to preview a transfer. */
  onHandAt: (warehouseId: string) => number;
  isAdmin: boolean;
  canOperate: boolean;
  onChanged: () => Promise<unknown>;
}

/** One warehouse × size balance with inline correction and transfer. */
function BucketRow({ row, destinations, onHandAt, isAdmin, canOperate, onChanged }: BucketRowProps) {
  const { showToast } = useUI();
  const [target, setTarget] = useState(row.onHand);
  const [transferOpen, setTransferOpen] = useState(false);
  const [transferQty, setTransferQty] = useState(Math.min(1, row.available));
  const [destinationId, setDestinationId] = useState(destinations[0]?.id || '');
  const [saving, setSaving] = useState(false);
  const changed = target !== row.onHand;
  const destinationName = destinations.find((warehouse) => warehouse.id === destinationId)?.name;

  const saveCount = async () => {
    if (target < row.reserved) {
      showToast(`Δεν γίνεται κάτω από τα δεσμευμένα (${row.reserved}).`, 'error');
      return;
    }
    setSaving(true);
    try {
      await inventoryRepository.postInventoryEntries({
        mode: 'count',
        reason: 'Γρήγορη διόρθωση',
        lines: [{ productSku: row.productSku, variantSuffix: row.variantSuffix, sizeInfo: row.sizeInfo, warehouseId: row.warehouseId, quantity: target }],
      });
      await onChanged();
      showToast(`${row.warehouseName}: ${row.onHand} → ${target}`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η διόρθωση δεν ολοκληρώθηκε.', 'error');
      setTarget(row.onHand);
    } finally {
      setSaving(false);
    }
  };

  const transfer = async () => {
    if (!destinationId || transferQty <= 0) return;
    setSaving(true);
    try {
      await inventoryRepository.transferStock({
        productSku: row.productSku,
        variantSuffix: row.variantSuffix,
        sizeInfo: row.sizeInfo,
        sourceWarehouseId: row.warehouseId,
        destinationWarehouseId: destinationId,
        quantity: transferQty,
        reason: 'Μεταφορά μεταξύ αποθηκών',
      });
      await onChanged();
      setTransferOpen(false);
      showToast(`Μεταφέρθηκαν ${transferQty} τεμ.`, 'success');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Η μεταφορά δεν ολοκληρώθηκε.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className="py-2.5">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-slate-900">{formatSizeLabel(row.sizeInfo)}</span>
          <span className="block text-xs tabular-nums text-slate-500">
            {row.reserved > 0 && <>δεσμευμένα {formatInventoryInteger(row.reserved)} · </>}
            διαθέσιμα <strong className="font-semibold text-slate-800">{formatInventoryInteger(row.available)}</strong>
          </span>
        </span>
        {canOperate && destinations.length > 0 && row.available > 0 && !changed && (
          <IconButton icon={ArrowLeftRight} label="Μεταφορά σε άλλη αποθήκη" active={transferOpen} aria-expanded={transferOpen} size="sm" onClick={() => setTransferOpen((open) => !open)} className="max-sm:h-11 max-sm:w-11" />
        )}
        {isAdmin ? (
          <QtyStepper value={target} onChange={setTarget} min={row.reserved} size="sm" disabled={saving} label={`Απόθεμα ${formatSizeLabel(row.sizeInfo)}`} />
        ) : (
          <span className="w-12 text-right text-base font-semibold tabular-nums text-slate-900">{formatInventoryInteger(row.onHand)}</span>
        )}
      </div>
      {changed && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-slate-50 px-3 py-2">
          <span className="min-w-0 flex-1 text-sm text-slate-700">
            {row.warehouseName} <StockChange before={row.onHand} after={target} className="ml-1 text-base" />
          </span>
          <Button variant="quiet" size="sm" onClick={() => setTarget(row.onHand)} disabled={saving} className="max-sm:h-11">Αναίρεση</Button>
          <Button variant="primary" size="sm" onClick={saveCount} disabled={saving} className="max-sm:h-11">
            {saving ? <Spinner size={14} /> : <Check size={14} aria-hidden="true" />} Αποθήκευση
          </Button>
        </div>
      )}
      {transferOpen && (
        <div className="mt-2 space-y-2 rounded-xl bg-slate-50 px-3 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <QtyStepper value={transferQty} onChange={setTransferQty} min={1} max={row.available} size="sm" label="Ποσότητα μεταφοράς" />
            <span className="text-sm text-slate-500">προς</span>
            <select value={destinationId} onChange={(event) => setDestinationId(event.target.value)} aria-label="Αποθήκη προορισμού" className="h-11 min-w-40 flex-1 rounded-lg border border-slate-200 bg-white px-2 text-base font-medium text-slate-900 outline-hidden focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:h-9 sm:text-sm">
              {destinations.map((warehouse) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <dl className="min-w-0 text-sm text-slate-700">
              <div className="flex flex-wrap items-center gap-x-2"><dt>{row.warehouseName}</dt><dd><StockChange before={row.onHand} after={row.onHand - transferQty} /></dd></div>
              {destinationName && <div className="flex flex-wrap items-center gap-x-2"><dt>{destinationName}</dt><dd><StockChange before={onHandAt(destinationId)} after={onHandAt(destinationId) + transferQty} /></dd></div>}
            </dl>
            <Button variant="primary" size="sm" onClick={transfer} disabled={saving} className="ml-auto max-sm:h-11">
              {saving ? <Spinner size={14} /> : null} Μεταφορά
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

export interface InventoryItemDrawerProps {
  product?: Product;
  productSku: string;
  variantSuffix: string;
  rows: InventoryAvailability[];
  manualWarehouses: Warehouse[];
  consignmentWarehouseId: string;
  isAdmin: boolean;
  canOperate: boolean;
  onAddStock: (warehouseId?: string) => void;
  onOpenConsignments?: () => void;
  onProductSelect?: (product: Product) => void;
  onChanged: () => Promise<unknown>;
  onClose: () => void;
}

export default function InventoryItemDrawer({
  product,
  productSku,
  variantSuffix,
  rows,
  manualWarehouses,
  consignmentWarehouseId,
  isAdmin,
  canOperate,
  onAddStock,
  onOpenConsignments,
  onProductSelect,
  onChanged,
  onClose,
}: InventoryItemDrawerProps) {
  const [reversal, setReversal] = useState<InventoryEvent | null>(null);
  const eventsQuery = useInventoryItemEvents(productSku, variantSuffix, true, 15, !isAdmin);
  const events = eventsQuery.data || [];
  const warehouseNames = useMemo(() => new Map([
    ...manualWarehouses.map((warehouse) => [warehouse.id, warehouse.name] as const),
    ...rows.map((row) => [row.warehouseId, row.warehouseName] as const),
    [consignmentWarehouseId, 'Σε πελάτες'] as const,
  ]), [consignmentWarehouseId, manualWarehouses, rows]);

  const atCustomers = rows
    .filter((row) => row.warehouseId === consignmentWarehouseId)
    .reduce((sum, row) => sum + row.onHand, 0);
  const manualRows = rows.filter((row) => row.warehouseId !== consignmentWarehouseId);
  const byWarehouse = useMemo(() => {
    const groups = new Map<string, InventoryAvailability[]>();
    manualRows
      .filter((row) => row.onHand !== 0 || row.reserved !== 0)
      .forEach((row) => groups.set(row.warehouseId, [...(groups.get(row.warehouseId) || []), row]));
    groups.forEach((list) => list.sort((left, right) => (left.sizeInfo === '' ? -1 : right.sizeInfo === '' ? 1 : left.sizeInfo.localeCompare(right.sizeInfo, 'el-GR', { numeric: true }))));
    return groups;
  }, [manualRows]);
  const demand = rows.reduce((sum, row) => sum + row.outstandingDemand, 0);
  const onHand = manualRows.reduce((sum, row) => sum + row.onHand, 0);
  const available = manualRows.reduce((sum, row) => sum + row.available, 0);
  const reserved = manualRows.reduce((sum, row) => sum + row.reserved, 0);

  return (
    <InventorySheet
      title={<SkuLabel product={product} sku={productSku} variantSuffix={variantSuffix} className="font-sans text-lg" />}
      subtitle={product ? [product.category, variantLabel(variantSuffix, product.gender, product)].filter(Boolean).join(' · ') : undefined}
      onClose={onClose}
      width="max-w-xl"
      footer={(isAdmin || (product && onProductSelect)) && (
        <>
          {product && onProductSelect && (
            <Button icon={ExternalLink} onClick={() => onProductSelect(product)}>Καρτέλα</Button>
          )}
          {isAdmin && (
            <Button variant="primary" icon={PackagePlus} onClick={() => onAddStock()} className="max-sm:flex-1">Καταχώριση</Button>
          )}
        </>
      )}
    >
      <div className="space-y-5">
        {/* The question this window answers: is there one, and how many. */}
        <div className="flex items-stretch gap-4">
          <span className="grid h-32 w-32 shrink-0 place-items-center overflow-hidden rounded-2xl bg-slate-100 sm:h-36 sm:w-36">
            {product?.image_url ? <ProductPhoto sku={product.sku} src={product.image_url} alt="" className="h-full w-full object-cover" /> : <ImageIcon size={28} className="text-slate-300" aria-hidden="true" />}
          </span>
          <div className="flex min-w-0 flex-1 flex-col justify-center">
            <p className="flex items-baseline gap-2">
              <strong className={`text-4xl font-semibold leading-none tabular-nums ${available > 0 ? 'text-slate-900' : available < 0 ? 'text-red-700' : 'text-slate-400'}`}>{formatInventoryInteger(available)}</strong>
              <span className="text-sm text-slate-600">{available === 1 ? 'διαθέσιμο' : 'διαθέσιμα'}</span>
            </p>
            <ul className="mt-2.5 space-y-1 text-sm">
              {reserved > 0 && <li className="text-amber-800">{formatInventoryInteger(reserved)} {reserved === 1 ? 'δεσμευμένο' : 'δεσμευμένα'}, {formatInventoryInteger(onHand)} συνολικά στην αποθήκη</li>}
              {demand > 0 && <li className="text-sky-700">{formatInventoryInteger(demand)} σε ανοιχτές παραγγελίες</li>}
              {atCustomers > 0 && (
                <li className="text-violet-700">
                  {onOpenConsignments
                    ? <button type="button" onClick={onOpenConsignments} className="inline-flex min-h-11 items-center gap-1 font-medium underline-offset-2 hover:underline sm:min-h-0">{formatInventoryInteger(atCustomers)} σε πελάτες <ArrowRight size={14} aria-hidden="true" /></button>
                    : <>{formatInventoryInteger(atCustomers)} σε πελάτες</>}
                </li>
              )}
            </ul>
          </div>
        </div>

        {byWarehouse.size === 0 ? (
          <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-slate-600">Δεν υπάρχει τεμάχιο σε καμία αποθήκη.</p>
        ) : (
          Array.from(byWarehouse.entries()).map(([warehouseId, list]) => (
            <section key={warehouseId}>
              <div className="flex items-baseline justify-between gap-3 border-b border-slate-200 pb-1.5">
                <h3 className="text-sm font-semibold text-slate-900">{warehouseNames.get(warehouseId)}</h3>
                <span className="text-sm font-semibold tabular-nums text-slate-900">{formatInventoryInteger(list.reduce((sum, row) => sum + row.onHand, 0))}</span>
              </div>
              <ul className="divide-y divide-slate-100">
                {list.map((row) => (
                  <BucketRow
                    key={`${row.warehouseId}:${row.sizeInfo}:${row.onHand}`}
                    row={row}
                    destinations={manualWarehouses.filter((warehouse) => warehouse.id !== row.warehouseId)}
                    onHandAt={(destination) => manualRows
                      .filter((candidate) => candidate.warehouseId === destination && candidate.sizeInfo === row.sizeInfo)
                      .reduce((sum, candidate) => sum + candidate.onHand, 0)}
                    isAdmin={isAdmin}
                    canOperate={canOperate}
                    onChanged={onChanged}
                  />
                ))}
              </ul>
            </section>
          ))
        )}

        <section>
          <h3 className="border-b border-slate-200 pb-1.5 text-sm font-semibold text-slate-900">Τελευταίες κινήσεις</h3>
          {eventsQuery.isLoading ? (
            <p className="flex items-center gap-2 py-3 text-sm text-slate-500"><Spinner size={14} /> Φόρτωση…</p>
          ) : events.length === 0 ? (
            <p className="py-3 text-sm text-slate-500">Καμία κίνηση ακόμη.</p>
          ) : (
            <div className="pt-3"><ItemMovements events={events} names={warehouseNames} isAdmin={isAdmin} onReverse={setReversal} /></div>
          )}
        </section>
      </div>
      {reversal && (
        <MovementReversalDialog
          event={reversal}
          events={events}
          onClose={() => setReversal(null)}
          onSaved={async () => { await onChanged(); return eventsQuery.refetch(); }}
        />
      )}
    </InventorySheet>
  );
}
