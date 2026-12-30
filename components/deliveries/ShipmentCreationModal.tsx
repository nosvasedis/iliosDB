import ProductPhoto from '../products/ProductPhoto';
import { skuTraitTest } from '../../utils/skuTraits';
import Spinner from '../ui/Spinner';
import { useRestartDraft } from '../../hooks/useRestartBlocker';
import OrderCustomerName from '../orders/OrderCustomerName';
import { formatNumber } from '../../utils/numberFormat';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Truck, Package, Minus, Plus, ImageIcon, CheckCircle2, AlertTriangle, Search } from 'lucide-react';
import { Order, ProductionBatch, Product, OrderShipmentItem } from '../../types';
import { getReadyToShipItems, computeShipmentValue } from '../../utils/shipmentUtils';
import { formatShipmentIssueLine, hasBlockingShipmentIssues, ShipmentSafetyIssue, validateShipmentRequest } from '../../utils/shipmentSafety';
import { getVariantComponents, formatCurrency } from '../../utils/pricingEngine';
import { formatOrderId } from '../../utils/orderUtils';
import { buildItemIdentityKey } from '../../utils/itemIdentity';
import { getProductOptionColorLabel } from '../../utils/xrOptions';
import { api } from '../../lib/supabase';
import SkuColorizedText from '../SkuColorizedText';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import EmptyState from '../ui/EmptyState';
import { Button, DIALOG, DialogFooter, DialogHeader, Field, IconButton, INPUT, OVERLAY, SearchField } from '../ui/kit';

export type ShipmentCreationVariant = 'partial' | 'full';
type SubmissionState = 'idle' | 'submitting' | 'success' | 'exiting';

interface Props {
  order: Order;
  batches: ProductionBatch[];
  products: Product[];
  deliveryPlanId?: string | null;
  userName: string;
  /** partial = user picks ready qty; full = entire remaining order is shipped and completed */
  variant?: ShipmentCreationVariant;
  onConfirm: (items: Array<{ sku: string; variant_suffix?: string | null; size_info?: string | null; cord_color?: OrderShipmentItem['cord_color']; enamel_color?: OrderShipmentItem['enamel_color']; quantity: number; price_at_order: number; line_id?: string | null }>, notes: string | null) => Promise<void>;
  onClose: () => void;
}

export default function ShipmentCreationModal({ order, batches, products, deliveryPlanId, userName, variant = 'partial', onConfirm, onClose }: Props) {
  const isFullOrderShipment = variant === 'full';
  const orderItems = useMemo(() => Array.isArray(order.items) ? order.items : [], [order.items]);
  const readyItems = useMemo(
    () => getReadyToShipItems(order.id, batches, orderItems),
    [order.id, batches, orderItems],
  );
  const getItemIdentityKey = (item: { sku: string; variant_suffix?: string | null; size_info?: string | null; cord_color?: string | null; enamel_color?: string | null; line_id?: string | null }) =>
    buildItemIdentityKey({
      sku: item.sku,
      variant_suffix: item.variant_suffix,
      size_info: item.size_info,
      cord_color: item.cord_color as OrderShipmentItem['cord_color'],
      enamel_color: item.enamel_color as OrderShipmentItem['enamel_color'],
      line_id: item.line_id || null
    });

  // Per-item shipping quantities (default: ship all ready)
  const [shipQtys, setShipQtys] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    for (const item of readyItems) {
      const key = getItemIdentityKey(item);
      initial[key] = item.quantity;
    }
    return initial;
  });
  const [notes, setNotes] = useState('');
  const [submissionState, setSubmissionState] = useState<SubmissionState>('idle');
  const [safetyIssues, setSafetyIssues] = useState<ShipmentSafetyIssue[]>([]);
  const [safetyError, setSafetyError] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  useRestartDraft('Αποστολή', { shipQtys, notes }, { busy: submissionState !== 'idle' });

  // Όσο καταχωρίζεται, το Escape δεν κλείνει ούτε το παράθυρο από κάτω.
  useEscapeToClose(() => { if (submissionState === 'idle') onClose(); });

  // Η προειδοποίηση είναι στην αρχή της λίστας: τη φέρνουμε στην οθόνη όταν εμφανιστεί.
  const alertRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (safetyError || safetyIssues.length > 0) alertRef.current?.scrollIntoView({ block: 'nearest' });
  }, [safetyError, safetyIssues]);

  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (submissionState === 'success') {
      const fadeTimer = window.setTimeout(() => setSubmissionState('exiting'), 1600);
      return () => window.clearTimeout(fadeTimer);
    }
    if (submissionState === 'exiting') {
      const closeTimer = window.setTimeout(() => onCloseRef.current(), 300);
      return () => window.clearTimeout(closeTimer);
    }
  }, [submissionState]);

  useEffect(() => {
    const timer = setTimeout(() => setSearchTerm(searchInput.trim().toLowerCase()), 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const filteredReadyItems = useMemo(() => {
    if (!searchTerm) return readyItems;
    return readyItems.filter(item => {
      const product = products.find(p => p.sku === item.sku);
      const hasTraits = skuTraitTest(searchTerm);
      if (hasTraits) return hasTraits({ sku: item.sku, suffix: item.variant_suffix, product });
      const { finish, stone } = getVariantComponents(item.variant_suffix ?? '', product?.gender, product);
      const haystack = [
        item.sku,
        item.variant_suffix,
        item.size_info,
        finish.name,
        finish.code,
        stone.name,
        stone.code,
        product?.category,
        item.cord_color ? getProductOptionColorLabel(item.cord_color as OrderShipmentItem['cord_color']) : null,
        item.enamel_color ? getProductOptionColorLabel(item.enamel_color as OrderShipmentItem['enamel_color']) : null,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(searchTerm);
    });
  }, [readyItems, searchTerm, products]);

  const totalReadyQty = useMemo(() => readyItems.reduce((acc, i) => acc + i.quantity, 0), [readyItems]);

  const displayReadyItems = useMemo(
    () => (isFullOrderShipment ? readyItems : filteredReadyItems),
    [isFullOrderShipment, readyItems, filteredReadyItems]
  );

  const adjustQty = (key: string, delta: number) => {
    setShipQtys(prev => {
      const item = readyItems.find(i => getItemIdentityKey(i) === key);
      if (!item) return prev;
      const newQty = Math.max(0, Math.min(item.quantity, (prev[key] || 0) + delta));
      return { ...prev, [key]: newQty };
    });
  };

  const shipAllVisible = () => {
    setShipQtys(prev => {
      const next = { ...prev };
      for (const item of filteredReadyItems) {
        const key = getItemIdentityKey(item);
        next[key] = item.quantity;
      }
      return next;
    });
  };

  const clearAllVisible = () => {
    setShipQtys(prev => {
      const next = { ...prev };
      for (const item of filteredReadyItems) {
        const key = getItemIdentityKey(item);
        next[key] = 0;
      }
      return next;
    });
  };

  // Find price_at_order for each item from the order
  const getPrice = (
    sku: string,
    variantSuffix?: string | null,
    sizeInfo?: string | null,
    cordColor?: OrderShipmentItem['cord_color'],
    enamelColor?: OrderShipmentItem['enamel_color'],
    lineId?: string | null
  ): number => {
    const targetKey = buildItemIdentityKey({
      sku,
      variant_suffix: variantSuffix,
      size_info: sizeInfo,
      cord_color: cordColor as OrderShipmentItem['cord_color'],
      enamel_color: enamelColor as OrderShipmentItem['enamel_color'],
      line_id: lineId || null
    });
    const match = orderItems.find(i => buildItemIdentityKey(i) === targetKey);
    if (match) return match.price_at_order;
    // Fallback: match without size
    const fallback = orderItems.find(i => i.sku === sku && (i.variant_suffix || null) === (variantSuffix || null));
    return fallback?.price_at_order || 0;
  };

  // Build shipment items for financial summary
  const shipmentItems: OrderShipmentItem[] = useMemo(() =>
    readyItems
      .map(item => {
        const key = getItemIdentityKey(item);
        const qty = isFullOrderShipment ? item.quantity : (shipQtys[key] || 0);
        if (qty <= 0) return null;
        return {
          id: '',
          shipment_id: '',
          sku: item.sku,
          variant_suffix: item.variant_suffix || null,
          size_info: item.size_info || null,
          cord_color: item.cord_color || null,
          enamel_color: item.enamel_color || null,
          quantity: qty,
          price_at_order: getPrice(item.sku, item.variant_suffix, item.size_info, item.cord_color as OrderShipmentItem['cord_color'], item.enamel_color as OrderShipmentItem['enamel_color'], item.line_id || null),
          line_id: item.line_id || null
        };
      })
      .filter(Boolean) as OrderShipmentItem[],
    [readyItems, shipQtys, orderItems, isFullOrderShipment]
  );

  const vatRate = order.vat_rate !== undefined ? order.vat_rate : 0.24;
  const discountPercent = order.discount_percent || 0;
  const financials = useMemo(() => computeShipmentValue(shipmentItems, vatRate, discountPercent), [shipmentItems, vatRate, discountPercent]);

  const totalShippingQty = shipmentItems.reduce((acc, i) => acc + i.quantity, 0);

  const handleConfirm = async () => {
    if (totalShippingQty === 0) return;
    setSubmissionState('submitting');
    setSafetyIssues([]);
    setSafetyError(null);
    try {
      const snapshot = await api.getShipmentsForOrder(order.id);
      const issues = validateShipmentRequest(order, snapshot.items, batches, shipmentItems);
      if (hasBlockingShipmentIssues(issues)) {
        setSafetyIssues(issues);
        setSubmissionState('idle');
        return;
      }
      await onConfirm(
        shipmentItems.map(i => ({ sku: i.sku, variant_suffix: i.variant_suffix, size_info: i.size_info, cord_color: i.cord_color, enamel_color: i.enamel_color, quantity: i.quantity, price_at_order: i.price_at_order, line_id: i.line_id || null })),
        notes.trim() || null
      );
      setSubmissionState('success');
    } catch (e: any) {
      setSafetyError(e?.message || 'Δεν μπορεί να γίνει αποστολή ακόμα. Ελέγξτε τα Έτοιμα και το ιστορικό αποστολών.');
      setSubmissionState('idle');
    }
  };

  if (submissionState !== 'idle') {
    const isComplete = submissionState === 'success' || submissionState === 'exiting';
    const isExiting = submissionState === 'exiting';

    return (
      <div
        className={`fixed inset-0 z-200 flex items-center justify-center p-4 transition-opacity duration-300 ${OVERLAY} ${isExiting ? 'opacity-0' : 'opacity-100'}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="shipment-progress-title"
        aria-live="polite"
      >
        <div className="w-full max-w-md rounded-3xl bg-white px-8 py-9 text-center shadow-2xl">
          <div className={`mx-auto mb-5 grid h-16 w-16 place-items-center rounded-full ${isComplete ? 'bg-emerald-50' : 'bg-slate-100'}`}>
            {isComplete
              ? <CheckCircle2 className="text-emerald-700" size={32} aria-hidden />
              : <Spinner className="text-slate-600" size={28} aria-hidden />}
          </div>
          <h3 id="shipment-progress-title" className="font-display text-xl font-bold text-slate-900">
            {isComplete
              ? isFullOrderShipment ? 'Η παραγγελία ολοκληρώθηκε' : 'Η αποστολή καταχωρίστηκε'
              : isFullOrderShipment ? 'Ολοκληρώνεται η παραγγελία…' : 'Καταχωρίζεται η αποστολή…'}
          </h3>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-slate-600">
            {isComplete
              ? isFullOrderShipment
                ? 'Η παραγγελία μεταφέρθηκε στις ολοκληρωμένες.'
                : 'Τα απεσταλμένα τεμάχια και το υπόλοιπο της παραγγελίας ενημερώθηκαν.'
              : 'Ενημερώνονται η αποστολή και τα στοιχεία της παραγγελίας.'}
          </p>
          <p className="mt-4 truncate text-sm text-slate-500">
            <span className="font-mono">{formatOrderId(order.id)}</span> · <OrderCustomerName order={order} />
          </p>
        </div>
      </div>
    );
  }

  const closeOnBackdrop = (event: React.MouseEvent) => { if (event.target === event.currentTarget) onClose(); };

  if (readyItems.length === 0) {
    return (
      <div className={`fixed inset-0 z-200 flex items-center justify-center p-4 ${OVERLAY}`} role="dialog" aria-modal="true" aria-label="Αποστολή" onMouseDown={closeOnBackdrop}>
        <div className={`${DIALOG} w-full max-w-md`}>
          <EmptyState
            variant="plain"
            icon={Package}
            title="Κανένα τεμάχιο έτοιμο"
            hint="Δεν υπάρχουν τεμάχια στο στάδιο «Έτοιμα» για αυτήν την παραγγελία."
            action={<Button onClick={onClose}>Κλείσιμο</Button>}
          />
        </div>
      </div>
    );
  }

  return (
    <div className={`fixed inset-0 z-200 flex items-end justify-center sm:items-center sm:p-4 ${OVERLAY}`} role="dialog" aria-modal="true" aria-labelledby="shipment-title" onMouseDown={closeOnBackdrop}>
      <div className={`${DIALOG} w-full max-w-3xl max-sm:rounded-b-none`}>
        <DialogHeader
          titleId="shipment-title"
          icon={Truck}
          title={isFullOrderShipment ? 'Αποστολή παραγγελίας' : 'Μερική αποστολή'}
          description={<><span className="font-mono">{formatOrderId(order.id)}</span> · <OrderCustomerName order={order} /></>}
          onClose={onClose}
        />

        {/* Τι θα συμβεί και, στη μερική, ποια τεμάχια φεύγουν */}
        <div className="shrink-0 space-y-2.5 border-b border-slate-200 px-5 py-3">
          {isFullOrderShipment ? (
            <p className="flex items-start gap-2 text-sm text-slate-700">
              <AlertTriangle size={16} className="mt-0.5 shrink-0 text-amber-600" aria-hidden />
              <span><strong className="font-semibold text-slate-900">Η παραγγελία θα ολοκληρωθεί μετά την επιβεβαίωση.</strong> Όλα τα τεμάχια είναι έτοιμα· ελέγξτε τις γραμμές και τις τιμές.</span>
            </p>
          ) : (
            <>
              <SearchField skuAware label="Αναζήτηση τεμαχίων" value={searchInput} onChange={setSearchInput} placeholder="Κωδικός, πέτρα, φινίρισμα, μέγεθος..." className="max-sm:h-11 max-sm:[&>input]:text-base" />
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm tabular-nums text-slate-500">
                  {searchTerm
                    ? `${formatNumber(filteredReadyItems.length)} από ${formatNumber(readyItems.length)} γραμμές`
                    : `${formatNumber(readyItems.length)} ${readyItems.length === 1 ? 'γραμμή' : 'γραμμές'} · ${formatNumber(totalReadyQty)} τεμ. έτοιμα`}
                </span>
                <div className="flex items-center gap-1.5">
                  <Button size="sm" className="max-sm:h-10" onClick={shipAllVisible}>Όλα</Button>
                  <Button size="sm" variant="quiet" className="max-sm:h-10" onClick={clearAllVisible}>Κανένα</Button>
                </div>
              </div>
            </>
          )}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3">
          {(safetyIssues.length > 0 || safetyError) && (
            <div ref={alertRef} role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
              <div className="flex items-center gap-2 font-semibold">
                <AlertTriangle size={16} aria-hidden />
                Δεν μπορεί να γίνει αποστολή ακόμα
              </div>
              <p className="mt-1">
                Η εφαρμογή βρήκε διαφορά ανάμεσα στο υπόλοιπο, στα ήδη απεσταλμένα και στις Έτοιμες παρτίδες. Δεν θα στείλει τίποτα μέχρι να διορθωθεί.
              </p>
              {safetyError && <p className="mt-2 whitespace-pre-wrap font-semibold">{safetyError}</p>}
              {safetyIssues.length > 0 && (
                <ul className="mt-3 divide-y divide-red-200 border-t border-red-200">
                  {safetyIssues.map((issue) => (
                    <li key={`${issue.key}-${issue.title}`} className="py-2">
                      <div className="font-semibold">{issue.title}</div>
                      <div className="tabular-nums">{formatShipmentIssueLine(issue)}</div>
                      <div>{issue.message}</div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {displayReadyItems.length === 0 ? (
            <EmptyState variant="plain" size="compact" icon={Search} title="Δεν βρέθηκαν τεμάχια" hint="Δοκιμάστε άλλον κωδικό, πέτρα ή φινίρισμα." />
          ) : (
            <ul className="divide-y divide-slate-200">
              {displayReadyItems.map(item => {
                const key = getItemIdentityKey(item);
                const qty = isFullOrderShipment ? item.quantity : (shipQtys[key] || 0);
                const product = products.find(p => p.sku === item.sku);
                const { finish, stone } = getVariantComponents(item.variant_suffix ?? '', product?.gender, product);
                const price = getPrice(item.sku, item.variant_suffix, item.size_info, item.cord_color as OrderShipmentItem['cord_color'], item.enamel_color as OrderShipmentItem['enamel_color'], item.line_id || null);
                const isSelected = qty > 0;
                const details = [
                  product?.category,
                  finish.name,
                  stone.name,
                  item.size_info ? `Μέγεθος ${item.size_info}` : null,
                  item.cord_color ? `Κορδόνι: ${getProductOptionColorLabel(item.cord_color as OrderShipmentItem['cord_color'])}` : null,
                  item.enamel_color ? `Σμάλτο: ${getProductOptionColorLabel(item.enamel_color as OrderShipmentItem['enamel_color'])}` : null,
                ].filter(Boolean).join(' · ');

                return (
                  <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
                    <div className={`flex min-w-0 flex-1 basis-64 items-center gap-3 transition-opacity ${isSelected ? '' : 'opacity-55'}`}>
                      <div className="grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-xl bg-slate-100">
                        {product?.image_url ? (
                          <ProductPhoto sku={item.sku} src={product.image_url} alt={item.sku} className="h-full w-full object-cover" />
                        ) : (
                          <ImageIcon size={20} className="text-slate-400" aria-hidden />
                        )}
                      </div>
                      <div className="min-w-0">
                        <SkuColorizedText
                          sku={item.sku}
                          suffix={item.variant_suffix ?? undefined}
                          gender={product?.gender}
                          className="text-sm font-semibold"
                        />
                        {details && <div className="text-xs text-slate-600">{details}</div>}
                        <div className="text-xs tabular-nums text-slate-500">
                          {formatCurrency(price)}/τεμ. · <span className="text-emerald-700">{formatNumber(item.quantity)} έτοιμα</span>
                        </div>
                      </div>
                    </div>

                    <div className="ml-auto flex items-center gap-3">
                      {isFullOrderShipment ? (
                        <span className="text-lg font-semibold tabular-nums text-slate-900">{formatNumber(qty)} <span className="text-sm font-normal text-slate-500">τεμ.</span></span>
                      ) : (
                        <div role="group" aria-label={`Ποσότητα ${item.sku}${item.variant_suffix || ''}`} className="flex items-center gap-1">
                          <IconButton icon={Minus} bordered label="Ένα λιγότερο" onClick={() => adjustQty(key, -1)} disabled={qty <= 0} className="max-sm:h-11 max-sm:w-11" />
                          <span aria-live="polite" className={`w-14 text-center text-lg font-semibold tabular-nums ${isSelected ? 'text-slate-900' : 'text-slate-400'}`}>
                            {formatNumber(qty)}<span className="text-xs font-normal text-slate-500">/{formatNumber(item.quantity)}</span>
                          </span>
                          <IconButton icon={Plus} bordered label="Ένα περισσότερο" onClick={() => adjustQty(key, 1)} disabled={qty >= item.quantity} className="max-sm:h-11 max-sm:w-11" />
                        </div>
                      )}
                      <span className={`w-24 text-right text-sm font-semibold tabular-nums ${isSelected ? 'text-slate-900' : 'text-slate-400'}`}>{formatCurrency(price * qty)}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="border-t border-slate-200 pb-2 pt-4">
            <Field label="Σημειώσεις αποστολής">
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Προαιρετικά"
                className={`${INPUT} resize-none max-sm:text-base`}
                rows={2}
              />
            </Field>
          </div>
        </div>

        <dl className="flex shrink-0 flex-wrap items-end justify-end gap-x-6 gap-y-2 border-t border-slate-200 px-5 py-3 text-right">
          <div className="mr-auto text-left">
            <dt className="text-xs text-slate-500">{isFullOrderShipment ? 'Φεύγουν όλα' : 'Φεύγουν'}</dt>
            <dd className="text-xl font-semibold tabular-nums text-slate-900" aria-live="polite">
              {formatNumber(totalShippingQty)}{!isFullOrderShipment && <span className="text-sm font-normal text-slate-500"> από {formatNumber(totalReadyQty)}</span>} <span className="text-sm font-normal text-slate-500">τεμ.</span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Υποσύνολο</dt>
            <dd className="text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(financials.subtotal)}</dd>
          </div>
          {discountPercent > 0 && (
            <div>
              <dt className="text-xs text-slate-500">Έκπτωση {formatNumber(discountPercent)}%</dt>
              <dd className="text-sm font-semibold tabular-nums text-red-700">-{formatCurrency(financials.discountAmount)}</dd>
            </div>
          )}
          {vatRate > 0 && (
            <div>
              <dt className="text-xs text-slate-500">ΦΠΑ {formatNumber(Math.round(vatRate * 100))}%</dt>
              <dd className="text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(financials.vatAmount)}</dd>
            </div>
          )}
          <div>
            <dt className="text-xs text-slate-500">{isFullOrderShipment ? 'Σύνολο παραγγελίας' : 'Σύνολο αποστολής'}</dt>
            <dd className="text-xl font-semibold tabular-nums text-slate-900">{formatCurrency(financials.grandTotal)}</dd>
          </div>
        </dl>

        <DialogFooter className="pb-[max(0.75rem,env(safe-area-inset-bottom))] max-sm:[&>button]:h-11 max-sm:[&>button]:flex-1">
          <Button onClick={onClose}>Ακύρωση</Button>
          <Button variant="primary" icon={isFullOrderShipment ? CheckCircle2 : Truck} onClick={handleConfirm} disabled={totalShippingQty === 0}>
            {isFullOrderShipment ? 'Αποστολή και ολοκλήρωση' : 'Επιβεβαίωση αποστολής'}
          </Button>
        </DialogFooter>
      </div>
    </div>
  );
}
