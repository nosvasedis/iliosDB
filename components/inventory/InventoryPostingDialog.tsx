import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import { formatNumber } from '../../utils/numberFormat';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Plus,
  ScanBarcode,
  Trash2,
} from 'lucide-react';
import type { Product, Warehouse } from '../../types';
import type {
  InventoryAvailability,
  InventoryPostingLine,
  InventoryPostingMode,
  InventoryPostingResult,
} from '../../features/inventory';
import {
  buildInventoryPostingLines,
  formatInventoryInteger,
  formatInventoryQuantity,
  inventoryRepository,
  isValidInventorySizeInfo,
  normalizeInventorySizeInfo,
} from '../../features/inventory';
import { getSizingInfo } from '../../utils/sizing';
import {
  searchSkuProductOptions,
  type SkuPickerOption,
} from '../../utils/skuProductPicker';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import { useUI } from '../UIProvider';
import SkuColorizedText from '../SkuColorizedText';
import { Button, DialogFooter, DialogHeader, IconButton, INPUT, OVERLAY, StatusPill, TABLE_HEAD } from '../ui/kit';
import { ProductThumb, STOCK_INPUT, StockChange } from './ui/StockControls';

interface InventoryPostingDialogProps {
  products: Product[];
  warehouses: Warehouse[];
  availability: InventoryAvailability[];
  profileId?: string;
  initialSelection?: SkuPickerOption | null;
  onRequestScan: () => void;
  onPosted?: (result: InventoryPostingResult) => Promise<void> | void;
  countSession?: {
    reason: string;
    onCollect: (lines: InventoryPostingLine[]) => Promise<void> | void;
  };
  onPrepareNext: () => void;
  onClose: () => void;
}

function warehouseStorageKey(profileId?: string): string {
  return `ilios:inventory:last-warehouse:${profileId || 'anonymous'}`;
}

function getPreferredWarehouseId(warehouses: Warehouse[], profileId?: string): string {
  let saved: string | null = null;
  try {
    saved = typeof window !== 'undefined'
      ? window.localStorage.getItem(warehouseStorageKey(profileId))
      : null;
  } catch {
    saved = null;
  }
  if (saved && warehouses.some((warehouse) => warehouse.id === saved)) return saved;
  return warehouses.find((warehouse) => warehouse.type === 'Central')?.id || warehouses[0]?.id || '';
}

function quantityInputKey(warehouseId: string, sizeInfo: string): string {
  return `${warehouseId}::${normalizeInventorySizeInfo(sizeInfo)}`;
}

function ProductSelectionCard({ option }: { option: SkuPickerOption }) {
  return (
    <div className="flex items-center gap-3">
      <ProductThumb product={option.product} />
      <span className="min-w-0 flex-1">
        <SkuColorizedText
          sku={option.sku}
          suffix={option.variant_suffix || ''}
          gender={option.product?.gender}
          className="text-lg"
          masterClassName="text-slate-900"
        />
        <span className="block truncate text-sm text-slate-500">
          {option.hint || option.product?.category || 'Χωρίς περιγραφή παραλλαγής'}
        </span>
      </span>
    </div>
  );
}

export default function InventoryPostingDialog({
  products,
  warehouses,
  availability,
  profileId,
  initialSelection,
  onRequestScan,
  onPosted,
  countSession,
  onPrepareNext,
  onClose,
}: InventoryPostingDialogProps) {
  const { showToast } = useUI();
  const [mode, setMode] = useState<InventoryPostingMode>('count');
  const [selection, setSelection] = useState<SkuPickerOption | null>(initialSelection || null);
  const [skuQuery, setSkuQuery] = useState(initialSelection?.displaySku || '');
  const [pickerOpen, setPickerOpen] = useState(!initialSelection);
  const [warehouseIds, setWarehouseIds] = useState<string[]>(() => {
    const preferred = getPreferredWarehouseId(warehouses, profileId);
    return preferred ? [preferred] : [];
  });
  const [values, setValues] = useState<Record<string, string>>({});
  const [customSizes, setCustomSizes] = useState<string[]>([]);
  const [customSize, setCustomSize] = useState('');
  const [reason, setReason] = useState(countSession?.reason || '');
  const [saving, setSaving] = useState(false);
    useRestartDraft('Καταχώρηση αποθέματος', { mode, selection: selection?.displaySku, warehouseIds, values, customSizes, customSize, reason }, { busy: saving });

  const pickerInputRef = useRef<HTMLInputElement>(null);
  useEscapeToClose(onClose, saving);

  useEffect(() => {
    if (!initialSelection) return;
    setSelection(initialSelection);
    setSkuQuery(initialSelection.displaySku);
    setPickerOpen(false);
    setValues({});
    setCustomSizes([]);
  }, [initialSelection]);

  useEffect(() => {
    if (!countSession) return;
    setMode('count');
    setReason(countSession.reason);
  }, [countSession]);

  useEffect(() => {
    if (warehouseIds.length > 0 || warehouses.length === 0) return;
    const preferred = getPreferredWarehouseId(warehouses, profileId);
    if (preferred) setWarehouseIds([preferred]);
  }, [profileId, warehouseIds.length, warehouses]);

  const pickerOptions = useMemo(
    () => skuQuery.trim() ? searchSkuProductOptions(products, skuQuery, 12) : [],
    [products, skuQuery],
  );
  const selectedProduct = selection?.product;
  const sizing = selectedProduct ? getSizingInfo(selectedProduct) : null;
  // Existing balances must always be visible: an exact count that omits an
  // existing size/location (e.g. a legacy or special size) is rejected by the
  // server, and silently leaving it would keep phantom stock available.
  const existingSizes = useMemo(() => {
    if (!selection) return [] as string[];
    const variantSuffix = selection.variant_suffix || '';
    return Array.from(new Set(
      availability
        .filter((row) => (
          row.productSku === selection.sku
          && row.variantSuffix === variantSuffix
          && (row.onHand !== 0 || row.reserved !== 0)
        ))
        .map((row) => normalizeInventorySizeInfo(row.sizeInfo)),
    ));
  }, [availability, selection]);
  const sizeOptions = useMemo(() => {
    // Size is always optional: «Χωρίς μέγεθος» comes first even for sized products.
    const base = sizing ? ['', ...sizing.sizes.map(normalizeInventorySizeInfo)] : [''];
    const ordered = [...base];
    [...existingSizes, ...customSizes].forEach((size) => {
      if (!ordered.includes(size)) ordered.push(size);
    });
    return ordered;
  }, [customSizes, existingSizes, sizing]);

  const currentFor = (warehouseId: string, sizeInfo: string) => availability.find((row) => (
    row.productSku === selection?.sku
    && row.variantSuffix === (selection?.variant_suffix || '')
    && row.sizeInfo === normalizeInventorySizeInfo(sizeInfo)
    && row.warehouseId === warehouseId
  ));

  const draftLines = useMemo(() => {
    if (!selection) return [];
    return warehouseIds.flatMap((warehouseId) => sizeOptions.map((sizeInfo) => ({
      productSku: selection.sku,
      variantSuffix: selection.variant_suffix || '',
      sizeInfo,
      warehouseId,
      quantity: values[quantityInputKey(warehouseId, sizeInfo)] ?? '',
    })));
  }, [selection, sizeOptions, values, warehouseIds]);

  const preview = useMemo<{ lines: InventoryPostingLine[]; error: string | null }>(() => {
    try {
      return { lines: buildInventoryPostingLines(draftLines, mode), error: null };
    } catch (error) {
      return { lines: [], error: error instanceof Error ? error.message : 'Οι ποσότητες δεν είναι έγκυρες.' };
    }
  }, [draftLines, mode]);

  const selectOption = (option: SkuPickerOption) => {
    setSelection(option);
    setSkuQuery(option.displaySku);
    setPickerOpen(false);
    setValues({});
    setCustomSizes([]);
  };

  const addWarehouse = () => {
    const next = warehouses.find((warehouse) => !warehouseIds.includes(warehouse.id));
    if (!next) {
      showToast('Έχουν ήδη επιλεγεί όλες οι διαθέσιμες αποθήκες.', 'info');
      return;
    }
    setWarehouseIds((current) => [...current, next.id]);
  };

  const changeWarehouse = (index: number, warehouseId: string) => {
    if (warehouseIds.some((current, currentIndex) => current === warehouseId && currentIndex !== index)) {
      showToast('Η ίδια αποθήκη δεν μπορεί να προστεθεί δύο φορές στην ίδια καταχώριση.', 'warning');
      return;
    }
    setWarehouseIds((current) => current.map((item, currentIndex) => currentIndex === index ? warehouseId : item));
  };

  const addCustomSize = () => {
    const normalized = normalizeInventorySizeInfo(customSize);
    if (!normalized || !isValidInventorySizeInfo(normalized)) {
      showToast('Καταχωρίστε έγκυρο ειδικό μέγεθος έως 40 χαρακτήρες.', 'error');
      return;
    }
    if (sizeOptions.includes(normalized)) {
      showToast(`Το μέγεθος ${normalized} υπάρχει ήδη στον πίνακα.`, 'warning');
      return;
    }
    setCustomSizes((current) => [...current, normalized]);
    setCustomSize('');
  };

  const rememberWarehouse = (warehouseId: string | undefined) => {
    if (!warehouseId || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(warehouseStorageKey(profileId), warehouseId);
    } catch {
      // Preference only; posting already succeeded.
    }
  };

  const submit = async (continueWithNext: boolean) => {
    if (!selection) {
      showToast('Επιλέξτε συγκεκριμένο SKU και παραλλαγή πριν από την καταχώριση.', 'error');
      pickerInputRef.current?.focus();
      return;
    }
    const postingReason = countSession?.reason.trim() || reason.trim();
    if (!postingReason) {
      showToast('Η αιτιολογία είναι υποχρεωτική για την πλήρη ιχνηλασιμότητα.', 'error');
      return;
    }
    if (preview.error || preview.lines.length === 0) {
      showToast(preview.error || 'Καταχωρίστε τουλάχιστον μία ποσότητα.', 'error');
      return;
    }

    if (countSession) {
      const missing = warehouseIds.flatMap((warehouseId) => existingSizes
        .filter((sizeInfo) => {
          const current = currentFor(warehouseId, sizeInfo);
          return current && (current.onHand !== 0 || current.reserved !== 0)
            && String(values[quantityInputKey(warehouseId, sizeInfo)] ?? '').trim() === '';
        })
        .map((sizeInfo) => sizeInfo || 'χωρίς μέγεθος'));
      if (missing.length > 0) {
        showToast(
          `Η απογραφή πρέπει να καλύπτει κάθε υφιστάμενο υπόλοιπο. Συμπληρώστε τη μετρημένη ποσότητα ή ρητά 0 για: ${missing.join(', ')}. Δεν πραγματοποιήθηκε καμία μεταβολή.`,
          'error',
        );
        return;
      }
    }

    setSaving(true);
    let mutationCommitted = false;
    try {
      if (countSession) {
        await countSession.onCollect(preview.lines);
        showToast(
          `${formatInventoryInteger(preview.lines.length)} ${preview.lines.length === 1 ? 'γραμμή προστέθηκε' : 'γραμμές προστέθηκαν'} στη Συνεδρία Απογραφής. Δεν έχει μεταβληθεί ακόμη το απόθεμα.`,
          'success',
        );
        rememberWarehouse(warehouseIds[0]);
        if (continueWithNext) {
          setSelection(null);
          setSkuQuery('');
          setValues({});
          setCustomSizes([]);
          setPickerOpen(true);
          onPrepareNext();
          window.setTimeout(() => pickerInputRef.current?.focus(), 0);
        } else {
          onClose();
        }
        return;
      }

      const result = await inventoryRepository.postInventoryEntries({
        mode,
        lines: preview.lines,
        reason: postingReason,
        idempotencyKey: `inventory-posting:${crypto.randomUUID()}`,
      });
      mutationCommitted = true;
      await onPosted?.(result);
      const allLinesConfirmed = preview.lines.every((line) => {
        const confirmed = result.balances.find((row) => (
          row.productSku === line.productSku
          && row.variantSuffix === line.variantSuffix
          && row.sizeInfo === normalizeInventorySizeInfo(line.sizeInfo)
          && row.warehouseId === line.warehouseId
        ));
        return Boolean(confirmed) && (
          mode !== 'count' || confirmed?.onHand === line.quantity
        );
      });
      if (!allLinesConfirmed) {
        throw new Error('Η καταχώριση ολοκληρώθηκε στη βάση, αλλά δεν επιστράφηκαν όλα τα επιβεβαιωμένα υπόλοιπα. Μην επαναλάβετε την καταχώριση. Πατήστε «Ανανέωση» για να εμφανιστούν οι ποσότητες.');
      }
      const zeroMessage = result.countedZeroCount > 0
        ? ` Περιλαμβάνονται ${formatInventoryInteger(result.countedZeroCount)} ρητές μηδενικές μετρήσεις.`
        : '';
      showToast(
        `Η καταχώριση ολοκληρώθηκε για ${formatInventoryInteger(result.postedCount)} ${result.postedCount === 1 ? 'γραμμή' : 'γραμμές'} αποθέματος.${zeroMessage}`,
        'success',
      );
      rememberWarehouse(warehouseIds[0]);
      if (continueWithNext) {
        setSelection(null);
        setSkuQuery('');
        setValues({});
        setCustomSizes([]);
        setPickerOpen(true);
        onPrepareNext();
        window.setTimeout(() => pickerInputRef.current?.focus(), 0);
      } else {
        onClose();
      }
    } catch (error) {
      showToast(
        mutationCommitted
          ? 'Η καταχώριση ολοκληρώθηκε στη βάση, αλλά η ανανεωμένη ποσότητα δεν επιβεβαιώθηκε στην οθόνη. Το απόθεμα ενδέχεται να έχει μεταβληθεί· πατήστε «Ανανέωση» πριν επαναλάβετε την καταχώριση.'
          : error instanceof Error
          ? error.message
          : 'Η καταχώριση αποθέματος δεν ολοκληρώθηκε. Δεν πραγματοποιήθηκε καμία μεταβολή.',
        'error',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`fixed inset-0 z-500 flex items-end ${OVERLAY} sm:items-center sm:justify-center sm:p-4`} role="presentation" onMouseDown={() => { if (!saving) onClose(); }}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="inventory-posting-title"
        className="flex max-h-[96dvh] w-full max-w-4xl flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in fade-in slide-in-from-bottom-8 duration-200 sm:max-h-[calc(100dvh-2rem)] sm:rounded-3xl"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <DialogHeader
          titleId="inventory-posting-title"
          title={countSession ? 'Καταμέτρηση στη Συνεδρία Απογραφής' : 'Καταχώριση Αποθέματος'}
          description={countSession
            ? 'Καταχωρίστε τα μετρημένα μεγέθη. Οι γραμμές αποθηκεύονται στη συνεδρία και αποστέλλονται αργότερα σε ελεγχόμενες παρτίδες.'
            : 'Απευθείας απογραφή ή προσθήκη σε μία ή περισσότερες αποθήκες, χωρίς υποχρεωτική ενδιάμεση Κεντρική Αποθήκη.'}
          onClose={onClose}
          closeDisabled={saving}
        />

        <div className="flex-1 space-y-6 overflow-y-auto p-4 sm:p-5">
          <section aria-labelledby="posting-product-title">
            <div className="mb-2 flex items-center justify-between gap-3">
              <h3 id="posting-product-title" className="text-sm font-semibold text-slate-900">1. SKU και παραλλαγή</h3>
              <Button size="sm" icon={ScanBarcode} onClick={onRequestScan} aria-label="Σάρωση SKU για καταχώριση αποθέματος" className="max-sm:h-11">Σάρωση</Button>
            </div>
            <div className="relative">
              <label className="block">
                <span className="sr-only">Επιλογή SKU ή παραλλαγής για καταχώριση</span>
                <input
                  ref={pickerInputRef}
                  value={skuQuery}
                  onChange={(event) => {
                    setSkuQuery(event.target.value);
                    setSelection(null);
                    setPickerOpen(true);
                  }}
                  onFocus={() => setPickerOpen(true)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape') setPickerOpen(false);
                    if (event.key === 'Enter' && pickerOptions[0]) {
                      event.preventDefault();
                      selectOption(pickerOptions[0]);
                    }
                  }}
                  role="combobox"
                  aria-expanded={pickerOpen}
                  aria-controls="inventory-posting-picker-results"
                  aria-autocomplete="list"
                  placeholder="Αναζήτηση SKU ή παραλλαγής…"
                  className={`${STOCK_INPUT} font-semibold`}
                  autoComplete="off"
                  spellCheck={false}
                />
              </label>
              {pickerOpen && skuQuery.trim() && !selection && (
                <div id="inventory-posting-picker-results" role="listbox" className="absolute left-0 right-0 top-[calc(100%+0.4rem)] z-30 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
                  {pickerOptions.length > 0 ? pickerOptions.map((option) => (
                    <button
                      key={option.key}
                      type="button"
                      role="option"
                      aria-selected="false"
                      onClick={() => selectOption(option)}
                      className="flex w-full items-center gap-3 border-b border-slate-100 p-3 text-left transition-colors last:border-b-0 hover:bg-slate-50"
                    >
                      <SkuColorizedText sku={option.sku} suffix={option.variant_suffix || ''} gender={option.product?.gender} className="text-sm" masterClassName="text-slate-900" />
                      <span className="min-w-0 truncate text-xs text-slate-500">{option.hint || option.product?.category}</span>
                    </button>
                  )) : (
                    <p className="p-4 text-center text-sm text-slate-500">Δεν βρέθηκε καταχωρισμένο SKU ή παραλλαγή.</p>
                  )}
                </div>
              )}
            </div>
            {selection && <div className="mt-3"><ProductSelectionCard option={selection} /></div>}
            {!selection && skuQuery.trim() && (
              <p className="mt-2 text-sm font-medium text-amber-700">Επιλέξτε συγκεκριμένο αποτέλεσμα. Κύριο SKU με παραλλαγές δεν καταχωρίζεται χωρίς ακριβή παραλλαγή.</p>
            )}
          </section>

          <section aria-labelledby="posting-mode-title">
            <h3 id="posting-mode-title" className="text-sm font-semibold text-slate-900">2. Τρόπος καταχώρισης</h3>
            <div className={`mt-2 grid gap-2 ${countSession ? '' : 'md:grid-cols-2'}`}>
              <button
                type="button"
                onClick={() => setMode('count')}
                aria-pressed={mode === 'count'}
                className={`rounded-xl border px-4 py-3 text-left transition-colors ${mode === 'count' ? 'border-laurel-500 bg-laurel-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
              >
                <strong className="block text-sm font-semibold text-slate-900">Απογραφή — Ορισμός ακριβούς Φυσικού Αποθέματος</strong>
                <span className="mt-1 block text-xs leading-5 text-slate-600">Η τιμή αντικαθιστά το τρέχον υπόλοιπο. Κενό σημαίνει «δεν καταμετρήθηκε», ενώ ρητό 0 σημαίνει «καταμετρήθηκε μηδενικό».</span>
              </button>
              {!countSession && (
                <button
                  type="button"
                  onClick={() => setMode('increase')}
                  aria-pressed={mode === 'increase'}
                  className={`rounded-xl border px-4 py-3 text-left transition-colors ${mode === 'increase' ? 'border-laurel-500 bg-laurel-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}
                >
                  <strong className="block text-sm font-semibold text-slate-900">Προσθήκη Ποσότητας</strong>
                  <span className="mt-1 block text-xs leading-5 text-slate-600">Η ποσότητα προστίθεται στο υπάρχον Φυσικό Απόθεμα και πρέπει να είναι μεγαλύτερη από μηδέν.</span>
                </button>
              )}
            </div>
          </section>

          <section aria-labelledby="posting-warehouses-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 id="posting-warehouses-title" className="text-sm font-semibold text-slate-900">3. Αποθήκες και ποσότητες</h3>
                <p className="mt-0.5 text-sm text-slate-500">Μπορείτε να καταχωρίσετε απευθείας στο Δειγματολόγιο ή σε οποιαδήποτε άλλη αποθήκη.</p>
              </div>
              {warehouses.length > 1 && (
                <Button size="sm" icon={Plus} onClick={addWarehouse} disabled={warehouseIds.length >= warehouses.length} className="max-sm:h-11">Προσθήκη δεύτερης αποθήκης</Button>
              )}
            </div>

            <div className="mt-3 space-y-4">
              {warehouseIds.map((warehouseId, warehouseIndex) => (
                <article key={`${warehouseId}-${warehouseIndex}`} className="overflow-hidden rounded-xl border border-slate-200">
                  <div className="flex flex-wrap items-center gap-3 border-b border-slate-200 bg-slate-50 p-3">
                    <label className="min-w-60 flex-1 text-xs font-semibold text-slate-600">
                      Αποθήκη {formatNumber(warehouseIndex + 1)}
                      <select
                        value={warehouseId}
                        onChange={(event) => changeWarehouse(warehouseIndex, event.target.value)}
                        className={`mt-1.5 ${STOCK_INPUT} font-semibold`}
                        aria-label={`Επιλογή αποθήκης ${formatNumber(warehouseIndex + 1)}`}
                      >
                        {warehouses.map((warehouse) => (
                          <option key={warehouse.id} value={warehouse.id} disabled={warehouseIds.includes(warehouse.id) && warehouse.id !== warehouseId}>
                            {warehouse.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    {warehouseIds.length > 1 && (
                      <IconButton
                        icon={Trash2}
                        danger
                        onClick={() => setWarehouseIds((current) => current.filter((_, index) => index !== warehouseIndex))}
                        label={`Αφαίρεση αποθήκης ${formatNumber(warehouseIndex + 1)}`}
                      />
                    )}
                  </div>
                  {selection ? (
                    <div className="overflow-x-auto">
                      <table className="min-w-full text-sm">
                        <thead className={TABLE_HEAD}>
                          <tr>
                            <th className="px-3 py-2 font-semibold sm:px-4">{sizing ? 'Μέγεθος' : 'Ταυτότητα είδους'}</th>
                            <th className="px-3 py-2 text-right font-semibold sm:px-4">Τρέχον Φυσικό</th>
                            <th className="px-3 py-2 text-right font-semibold sm:px-4">Δεσμευμένο</th>
                            <th className="px-3 py-2 text-right font-semibold sm:px-4">{mode === 'count' ? 'Μετρημένο Φυσικό' : 'Ποσότητα Προσθήκης'}</th>
                            <th className="hidden px-4 py-2 text-right font-semibold sm:table-cell">Μεταβολή</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {sizeOptions.map((sizeInfo) => {
                            const current = currentFor(warehouseId, sizeInfo);
                            const inputKey = quantityInputKey(warehouseId, sizeInfo);
                            return (
                              <tr key={sizeInfo || 'without-size'}>
                                <td className="px-3 py-2 font-medium text-slate-900 sm:px-4">
                                  {sizeInfo || 'Χωρίς διάκριση μεγέθους'}
                                  {customSizes.includes(sizeInfo) && <StatusPill className="ml-2">Ειδικό μέγεθος</StatusPill>}
                                  {!customSizes.includes(sizeInfo) && existingSizes.includes(sizeInfo) && sizing && !sizing.sizes.map(normalizeInventorySizeInfo).includes(sizeInfo) && (
                                    <StatusPill tone="warning" className="ml-2">Υφιστάμενο υπόλοιπο</StatusPill>
                                  )}
                                </td>
                                <td className={`px-3 py-2 text-right tabular-nums sm:px-4 ${current?.onHand ? 'font-medium text-slate-900' : 'text-slate-400'}`}>{formatInventoryInteger(current?.onHand || 0)}</td>
                                <td className={`px-3 py-2 text-right tabular-nums sm:px-4 ${current?.reserved ? 'font-medium text-slate-900' : 'text-slate-400'}`}>{formatInventoryInteger(current?.reserved || 0)}</td>
                                <td className="px-3 py-2 sm:px-4">
                                  <input
                                    type="number"
                                    min={mode === 'count' ? 0 : 1}
                                    step={1}
                                    inputMode="numeric"
                                    value={values[inputKey] ?? ''}
                                    onChange={(event) => setValues((currentValues) => ({ ...currentValues, [inputKey]: event.target.value }))}
                                    placeholder="Κενό"
                                    aria-label={`${mode === 'count' ? 'Μετρημένο φυσικό απόθεμα' : 'Ποσότητα προσθήκης'} για ${sizeInfo ? `μέγεθος ${sizeInfo}` : 'είδος χωρίς μέγεθος'} στην ${warehouses.find((warehouse) => warehouse.id === warehouseId)?.name || 'επιλεγμένη αποθήκη'}`}
                                    className="ml-auto block h-11 w-20 rounded-lg border border-slate-200 bg-white px-3 text-right text-base font-semibold tabular-nums text-slate-900 outline-hidden transition-colors placeholder:font-normal placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:h-9 sm:w-28 sm:text-sm"
                                  />
                                </td>
                                <td className="hidden px-4 py-2 text-right sm:table-cell">
                                  {(() => {
                                    const line = preview.lines.find((candidate) => (
                                      candidate.warehouseId === warehouseId
                                      && normalizeInventorySizeInfo(candidate.sizeInfo) === normalizeInventorySizeInfo(sizeInfo)
                                    ));
                                    if (!line) return <span className="text-slate-300" aria-hidden="true">–</span>;
                                    const before = current?.onHand || 0;
                                    return <StockChange before={before} after={mode === 'count' ? line.quantity : before + line.quantity} />;
                                  })()}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <p className="p-5 text-center text-sm text-slate-500">Επιλέξτε πρώτα συγκεκριμένο SKU και παραλλαγή.</p>
                  )}
                </article>
              ))}
            </div>

            {selection && sizing && (
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
                <label className="min-w-0 flex-1 text-xs font-semibold text-slate-600">
                  Άλλο μέγεθος
                  <input
                    value={customSize}
                    onChange={(event) => setCustomSize(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        addCustomSize();
                      }
                    }}
                    placeholder="π.χ. 19,5cm ή ειδική τιμή"
                    className={`mt-1.5 ${STOCK_INPUT}`}
                  />
                </label>
                <Button icon={Plus} onClick={addCustomSize}>Προσθήκη ειδικού μεγέθους</Button>
              </div>
            )}
          </section>

          <section className="grid gap-5 border-t border-slate-200 pt-5 md:grid-cols-2" aria-labelledby="posting-review-title">
            {countSession ? (
              <div>
                <p className="text-sm font-semibold text-slate-900">4. Αιτιολογία συνεδρίας</p>
                <p className="mt-1 text-sm leading-6 text-slate-600">{countSession.reason}</p>
              </div>
            ) : (
              <label className="text-sm font-semibold text-slate-900">
                4. Αιτιολογία
                <textarea
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  maxLength={500}
                  rows={4}
                  placeholder={mode === 'count' ? 'π.χ. Αρχική φυσική απογραφή 23/07/2026' : 'π.χ. Παραλαβή εκτός εντολής προμηθευτή'}
                  className={`mt-2 resize-none font-normal ${INPUT}`}
                />
              </label>
            )}
            <div className="rounded-xl bg-slate-50 p-4">
              <h3 id="posting-review-title" className="text-sm font-semibold text-slate-900">
                Σύνοψη πριν από την υποβολή
              </h3>
              {preview.lines.length > 0 ? (
                <div className="mt-2 divide-y divide-slate-200">
                  {preview.lines.map((line) => {
                    const current = currentFor(line.warehouseId, line.sizeInfo);
                    const before = current?.onHand || 0;
                    const delta = mode === 'count' ? line.quantity - before : line.quantity;
                    return (
                      <div key={`${line.warehouseId}-${line.sizeInfo}`} className="flex items-start justify-between gap-3 py-2 text-sm">
                        <span className="min-w-0 text-slate-600">
                          <span className="font-medium text-slate-900">{warehouses.find((warehouse) => warehouse.id === line.warehouseId)?.name}</span>
                          <span className="block text-xs">{selection?.displaySku}{line.sizeInfo ? ` · ${line.sizeInfo}` : ''}</span>
                        </span>
                        <span className="shrink-0 text-right">
                          <StockChange before={before} after={before + delta} className="text-base" />
                          <span className="block text-xs tabular-nums text-slate-500">{delta > 0 ? '+' : ''}{formatInventoryQuantity(delta)}</span>
                        </span>
                      </div>
                    );
                  })}
                  <p className="pt-2 text-sm font-medium text-slate-700">
                    {formatInventoryInteger(preview.lines.length)} {preview.lines.length === 1 ? 'γραμμή' : 'γραμμές'} {countSession ? 'θα προστεθούν στη συνεδρία.' : 'θα καταχωριστούν σε μία ατομική συναλλαγή.'}
                  </p>
                </div>
              ) : (
                <p className="mt-1 text-sm text-slate-500">
                  {selection ? preview.error : 'Επιλέξτε SKU και συμπληρώστε τουλάχιστον μία ποσότητα.'}
                </p>
              )}
            </div>
          </section>

          <div className="flex items-start gap-2 text-sm text-slate-600">
            <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden="true" />
            <p>
              {countSession
                ? 'Η προσθήκη στη συνεδρία δεν αλλάζει ακόμη το απόθεμα. Η μεταβολή γίνεται μόνο όταν αποσταλεί επιτυχώς η αντίστοιχη ατομική παρτίδα.'
                : 'Όλες οι επιλεγμένες αποθήκες και τα μεγέθη καταχωρίζονται μαζί. Αν αποτύχει μία γραμμή, δεν μεταβάλλεται καμία ποσότητα.'}
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button onClick={onClose} disabled={saving}>Ακύρωση</Button>
          <Button
            onClick={() => submit(true)}
            disabled={saving || !selection || preview.lines.length === 0 || !(countSession?.reason.trim() || reason.trim())}
            className="max-sm:flex-1"
          >
            {saving ? <Spinner size={16} /> : <ChevronRight size={16} aria-hidden="true" />}
            {countSession ? 'Προσθήκη & επόμενο SKU' : 'Καταχώριση & επόμενο SKU'}
          </Button>
          <Button
            variant="primary"
            onClick={() => submit(false)}
            disabled={saving || !selection || preview.lines.length === 0 || !(countSession?.reason.trim() || reason.trim())}
            className="max-sm:w-full"
          >
            {saving ? <Spinner size={16} /> : <ClipboardList size={16} aria-hidden="true" />}
            {countSession ? 'Προσθήκη στη Συνεδρία' : 'Καταχώριση'}
          </Button>
        </DialogFooter>
      </section>
    </div>
  );
}
