import Spinner from './ui/Spinner';
import { useRestartDraft } from '../hooks/useRestartBlocker';
import OrderCustomerName from './orders/OrderCustomerName';
import { formatCount, formatDecimal, formatNumber } from '../utils/numberFormat';
/**
 * TransferRemainingItemsModal.tsx
 *
 * A 5-step, safety-first wizard for transferring the remaining (unshipped) items
 * of a PartiallyDelivered order (Order A) to another order of the same client (Order B).
 *
 * Steps:
 *   1. Select Target Order — pick Order B from same customer's orders
 *   2. Review Plan — see items, batches, financial impact; blocks if any batch is non-Ready
 *   3. Double Confirmation — type "ΜΕΤΑΦΟΡΑ" to unlock; red irreversible warning
 *   4. Executing — live per-step progress
 *   5. Result — success / partial failure / rollback feedback
 *
 * Zero DB touches until Step 4.  All analysis is pure (buildTransferPlan).
 */

import React, { useState, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft,
  ArrowRightLeft,
  Circle,
  Printer,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  ChevronRight,
  ShieldAlert,
  Info,
  type LucideIcon,
} from 'lucide-react';
import { Order, ProductionStage } from '../types';
import { useOrdersWithItems, useOrderShipmentsForOrder } from '../hooks/api/useOrders';
import { useProductionBatches } from '../hooks/api/useProductionBatches';
import { useAuth } from './AuthContext';
import { buildTransferPlan, getCandidateTransferTargetOrders, TransferPlan } from '../features/orders/transferHelpers';
import { api } from '../lib/supabase';
import { orderKeys } from '../features/orders/keys';
import { productionKeys } from '../features/production/keys';
import { deliveryKeys } from '../features/deliveries/keys';
import { invalidateOrdersAndBatches } from '../lib/queryInvalidation';
import { formatCurrency } from '../utils/pricingEngine';
import SpecialCreationNote from './SpecialCreationNote';
import { formatOrderId } from '../utils/orderUtils';
import { formatShipmentIssueLine } from '../utils/shipmentSafety';
import { OrderStatusPill } from './orders/OrderStatusPill';
import { OrderWindow } from './orders/OrderWindow';
import { useUI } from './UIProvider';
import { useEscapeToClose } from '../hooks/useEscapeToClose';
import { Button, INPUT } from './ui/kit';

// ─── Types ────────────────────────────────────────────────────────────────────

interface Props {
  orderA: Order;
  onClose: () => void;
  /** Called with the updated Order B object so the caller can optionally trigger a print. */
  onSuccess: (updatedOrderB: Order) => void;
}

type Step = 'select' | 'review' | 'confirm' | 'executing' | 'result';

interface ExecutionStepState {
  label: string;
  status: 'pending' | 'running' | 'done' | 'error';
}

interface TransferResult {
  success: boolean;
  rolledBack: boolean;
  partialFailureStep?: 'close_order_a' | 'cancel_plans';
  error?: string;
}

// ─── Helper ───────────────────────────────────────────────────────────────────

function stageLabel(stage: ProductionStage): string {
  return stage;
}

const STEPS: ReadonlyArray<{ id: Step; label: string }> = [
  { id: 'select', label: 'Επιλογή' },
  { id: 'review', label: 'Ανασκόπηση' },
  { id: 'confirm', label: 'Επιβεβαίωση' },
  { id: 'executing', label: 'Εκτέλεση' },
  { id: 'result', label: 'Αποτέλεσμα' },
];

const NOTICE_TONE = {
  info: 'border-sky-200 bg-sky-50 text-sky-900',
  success: 'border-emerald-200 bg-emerald-50 text-emerald-900',
  warning: 'border-amber-300 bg-amber-50 text-amber-900',
  danger: 'border-red-300 bg-red-50 text-red-800',
} as const;

function Notice({ tone, icon: Icon, title, children }: { tone: keyof typeof NOTICE_TONE; icon: LucideIcon; title?: string; children?: React.ReactNode }) {
  return (
    <div role={tone === 'danger' || tone === 'warning' ? 'alert' : undefined} className={`flex gap-3 rounded-xl border px-4 py-3 text-sm ${NOTICE_TONE[tone]}`}>
      <Icon size={18} className="mt-0.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        {title && <div className="font-semibold">{title}</div>}
        {children && <div className={title ? 'mt-1' : ''}>{children}</div>}
      </div>
    </div>
  );
}

function StepIcon({ status, size }: { status: ExecutionStepState['status']; size: number }) {
  if (status === 'running') return <Spinner size={size} className="shrink-0 text-slate-700" aria-label="Σε εξέλιξη" />;
  if (status === 'done') return <CheckCircle2 size={size} className="shrink-0 text-emerald-600" aria-label="Ολοκληρώθηκε" />;
  if (status === 'error') return <XCircle size={size} className="shrink-0 text-red-600" aria-label="Απέτυχε" />;
  return <Circle size={size} className="shrink-0 text-slate-300" aria-label="Σε αναμονή" />;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function TransferRemainingItemsModal({ orderA, onClose, onSuccess }: Props) {
  const queryClient = useQueryClient();
  const { profile } = useAuth();
  const { confirm } = useUI();
  const userName = profile?.full_name ?? 'Χρήστης';

  // ── Data Hooks ────────────────────────────────────────────────────────────
  // staleTime: 0 ensures we always read fresh data for safety-critical operations.
  const { data: allOrders = [] } = useOrdersWithItems({ staleTime: 0, refetchOnMount: 'always' });
  const { data: batchesData } = useProductionBatches();
  const allBatches = batchesData ?? [];

  const shipmentsQuery = useOrderShipmentsForOrder(orderA.id);
  const snapshotA = shipmentsQuery.data ?? { shipments: [], items: [] };

  // ── Local State ───────────────────────────────────────────────────────────
  const [step, setStep] = useState<Step>('select');
  const [selectedOrderB, setSelectedOrderB] = useState<Order | null>(null);
  const [plan, setPlan] = useState<TransferPlan | null>(null);
  const [confirmText, setConfirmText] = useState('');
  const [executionSteps, setExecutionSteps] = useState<ExecutionStepState[]>([]);
  const [result, setResult] = useState<TransferResult | null>(null);
  const [updatedOrderB, setUpdatedOrderB] = useState<Order | null>(null);
    useRestartDraft('Μεταφορά υπολοίπων', { order: selectedOrderB?.id, confirmText }, { enabled: step !== 'result', busy: step === 'executing' });

  // Sits above the window's own Escape: nothing closes while the transfer runs, and typed text is never dropped silently.
  useEscapeToClose(async () => {
    if (step === 'executing') return;
    if (step === 'confirm' && confirmText.trim() && !(await confirm({
      title: 'Έξοδος από τη μεταφορά;',
      message: 'Η μεταφορά δεν έχει εκτελεστεί και η επιβεβαίωση που πληκτρολογήσατε θα χαθεί.',
      confirmText: 'Έξοδος',
      cancelText: 'Συνέχεια',
    }))) return;
    onClose();
  });

  const confirmInputRef = useRef<HTMLInputElement>(null);

  // ── Candidate orders ──────────────────────────────────────────────────────
  // Show orders for the same customer, excluding Order A itself and orders already fully closed.
  const candidateOrders = useMemo(() => {
    return getCandidateTransferTargetOrders(orderA, allOrders);
  }, [allOrders, orderA]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  function handleSelectOrder(orderB: Order) {
    setSelectedOrderB(orderB);
    const computed = buildTransferPlan(orderA, orderB, snapshotA, allBatches);
    setPlan(computed);
    setStep('review');
  }

  function handleBackToSelect() {
    setSelectedOrderB(null);
    setPlan(null);
    setStep('select');
  }

  function handleProceedToConfirm() {
    setConfirmText('');
    setStep('confirm');
    // Focus input after render
    setTimeout(() => confirmInputRef.current?.focus(), 50);
  }

  async function handleExecute() {
    if (!selectedOrderB || !plan) return;

    // Build execution steps display.
    const steps: ExecutionStepState[] = [
      { label: `Επανεκχώρηση ${formatNumber(plan.batchesToRepoint.length)} παρτίδων → Παρ. B`, status: 'pending' },
      { label: 'Ενημέρωση Παρ. B (προσθήκη τεμαχίων + σύνολο)', status: 'pending' },
      { label: 'Κλείσιμο Παρ. A (κατάσταση → Παραδόθηκε)', status: 'pending' },
      { label: 'Ακύρωση ενεργών πλάνων παράδοσης Παρ. A', status: 'pending' },
    ];
    setExecutionSteps(steps);
    setStep('executing');

    const updateStep = (index: number, status: ExecutionStepState['status']) => {
      setExecutionSteps((prev) =>
        prev.map((s, i) => (i === index ? { ...s, status } : s)),
      );
    };

    // Fetch active delivery plan IDs for Order A fresh, right before execution.
    let activeDeliveryPlanIds: string[] = [];
    try {
      const allPlans = await api.getOrderDeliveryPlans();
      activeDeliveryPlanIds = allPlans
        .filter((p) => p.order_id === orderA.id && p.plan_status === 'active')
        .map((p) => p.id);
    } catch {
      // Non-critical — worst case we just won't cancel plans, handled by partialFailureStep.
    }

    // Mark step 1 running (batch re-point happens inside the API call first).
    updateStep(0, 'running');

    const transferResult = await api.transferRemainingItemsToOrder({
      orderA,
      orderB: selectedOrderB,
      batchesToRepoint: plan.batchesToRepoint,
      newOrderBItems: plan.newOrderBItems,
      newOrderBTotal: plan.newOrderBTotal,
      recalculatedOrderATotal: plan.recalculatedOrderATotal,
      shippedOnlyOrderAItems: plan.shippedOnlyOrderAItems,
      activeDeliveryPlanIdsA: activeDeliveryPlanIds,
      userName,
    });

    // Update step indicators based on result.
    if (!transferResult.success) {
      // Full rollback — steps 1 and 2 failed.
      updateStep(0, 'error');
      updateStep(1, 'error');
    } else {
      updateStep(0, 'done');
      updateStep(1, 'done');

      if (transferResult.partialFailureStep === 'close_order_a') {
        updateStep(2, 'error');
        updateStep(3, 'error');
      } else {
        updateStep(2, 'done');
        if (transferResult.partialFailureStep === 'cancel_plans') {
          updateStep(3, 'error');
        } else {
          updateStep(3, 'done');
        }
      }

      // Invalidate React Query caches so all views refresh.
      await invalidateOrdersAndBatches(queryClient);
      queryClient.invalidateQueries({ queryKey: deliveryKeys.plans() });

      // Build updated Order B for the print callback.
      const freshOrders: Order[] = queryClient.getQueryData<Order[]>(orderKeys.all) ?? [];
      const freshOrderB = freshOrders.find((o) => o.id === selectedOrderB.id);
      setUpdatedOrderB(
        freshOrderB ?? { ...selectedOrderB, items: plan.newOrderBItems, total_price: plan.newOrderBTotal },
      );
    }

    setResult(transferResult);
    setStep('result');
  }

  // ── Render ────────────────────────────────────────────────────────────────

  const isLoading = !shipmentsQuery.data;
  const isConfirmValid = confirmText.trim() === 'ΜΕΤΑΦΟΡΑ';

  const stepIndex = STEPS.findIndex((entry) => entry.id === step);
  const isExecuting = step === 'executing';

  const footer = (
    <>
      {step === 'select' && <Button onClick={onClose}>Ακύρωση</Button>}

      {step === 'review' && (
        <>
          <Button icon={ArrowLeft} onClick={handleBackToSelect}>Πίσω</Button>
          <Button variant="primary" onClick={handleProceedToConfirm} disabled={!plan?.isValid || plan?.transferItems.length === 0}>Συνέχεια</Button>
        </>
      )}

      {step === 'confirm' && (
        <>
          <Button icon={ArrowLeft} onClick={() => setStep('review')}>Πίσω</Button>
          <Button variant="danger" onClick={handleExecute} disabled={!isConfirmValid}>Εκτέλεση μεταφοράς</Button>
        </>
      )}

      {isExecuting && (
        <div className="flex h-10 items-center gap-2 text-sm text-slate-600" role="status">
          <Spinner size={16} aria-hidden />
          Εκτέλεση…
        </div>
      )}

      {step === 'result' && (
        <>
          <Button onClick={onClose}>Κλείσιμο</Button>
          {result?.success && updatedOrderB && (
            <Button variant="primary" icon={Printer} onClick={() => onSuccess(updatedOrderB)}>Εκτύπωση Παρ. B</Button>
          )}
        </>
      )}
    </>
  );

  return (
    <OrderWindow
      title="Μεταφορά υπολοίπου σε άλλη παραγγελία"
      description={<>Παρ. A: <span className="font-mono">#{formatOrderId(orderA.id)}</span> · <OrderCustomerName order={orderA} /></>}
      icon={ArrowRightLeft}
      onClose={onClose}
      closeDisabled={isExecuting}
      layer="z-70"
      width="max-w-2xl"
      footer={footer}
      subheader={(
        <div className="shrink-0 border-b border-slate-100 px-5 py-3">
          <ol className="flex gap-1.5" aria-label="Βήματα μεταφοράς">
            {STEPS.map((entry, i) => {
              const isActive = i === stepIndex;
              const isDone = i < stepIndex;
              return (
                <li key={entry.id} aria-current={isActive ? 'step' : undefined} className="min-w-0 flex-1">
                  <span className={`block h-1 rounded-full ${isActive ? 'bg-laurel-600' : isDone ? 'bg-emerald-600' : 'bg-slate-200'}`} aria-hidden />
                  <span className={`mt-1.5 hidden truncate text-xs sm:block ${isActive ? 'font-semibold text-slate-900' : isDone ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {i + 1}. {entry.label}
                  </span>
                </li>
              );
            })}
          </ol>
          {/* Five Greek labels do not fit a phone: only the current one is written out. */}
          <p className="mt-1.5 text-xs font-semibold text-slate-900 sm:hidden">{stepIndex + 1}. {STEPS[stepIndex].label}</p>
        </div>
      )}
    >
          {/* STEP 1: SELECT TARGET ORDER */}
          {step === 'select' && (
            <div className="space-y-4">
              {isLoading && (
                <div className="flex items-center gap-2 text-slate-500 text-sm">
                  <Spinner size={16} /> Φόρτωση δεδομένων αποστολής…
                </div>
              )}

              <Notice tone="info" icon={Info}>
                  Επιλέξτε την παραγγελία στην οποία θα μεταφερθούν τα υπόλοιπα τεμάχια της Παρ. A.
                  Η Παρ. A θα κλείσει αυτόματα ως <strong>Παραδόθηκε</strong>.
              </Notice>

              {candidateOrders.length === 0 ? (
                <Notice tone="warning" icon={AlertTriangle}>
                    Δεν βρέθηκαν άλλες ενεργές παραγγελίες για τον πελάτη{' '}
                    <strong><OrderCustomerName order={orderA} /></strong>.
                </Notice>
              ) : (
                <section>
                  <h3 className="mb-2 text-xs font-semibold text-slate-600">Διαθέσιμες παραγγελίες ίδιου πελάτη</h3>
                  <div className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
                    {candidateOrders.map((o) => (
                      <button
                        type="button"
                        key={o.id}
                        onClick={() => handleSelectOrder(o)}
                        disabled={isLoading}
                        className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors enabled:hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block font-mono text-sm font-semibold text-slate-900">#{formatOrderId(o.id)}</span>
                          <span className="block text-xs tabular-nums text-slate-500">
                            {new Date(o.created_at).toLocaleDateString('el-GR')} · {formatCount((o.item_count ?? o.items.length), 'είδος', 'είδη')}
                          </span>
                        </span>
                        <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row-reverse sm:items-center sm:gap-4">
                          <span className="text-sm font-semibold tabular-nums text-slate-900 sm:min-w-24 sm:text-right">{formatCurrency(o.total_price)}</span>
                          <OrderStatusPill status={o.status} />
                        </span>
                        <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* STEP 2: REVIEW PLAN */}
          {step === 'review' && plan && selectedOrderB && (
            <div className="space-y-4">

              {/* BLOCK: non-Ready batches */}
              {plan.blockedBatches.length > 0 && (
                <Notice tone="danger" icon={XCircle} title="Η μεταφορά δεν μπορεί να εκτελεστεί">
                  <p>
                    Οι παρακάτω παρτίδες ΔΕΝ είναι ακόμα σε στάδιο <strong>Έτοιμα</strong> (Ready).
                    Ολοκληρώστε την παραγωγή τους πρώτα.
                  </p>
                  <ul className="mt-2 divide-y divide-red-200 border-t border-red-200">
                    {plan.blockedBatches.map((b) => (
                      <li key={b.batchId} className="flex flex-wrap items-center gap-x-3 py-2 font-mono text-xs">
                        <span className="font-semibold">{b.sku}</span>
                        {b.variant_suffix && <span>{b.variant_suffix}</span>}
                        {b.size_info && <span>{b.size_info}</span>}
                        <span className="ml-auto">{formatNumber(b.quantity)} τεμ. · {stageLabel(b.current_stage)}</span>
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}

              {plan.quantityIssues.length > 0 && (
                <Notice tone="danger" icon={XCircle} title="Η μεταφορά μπλοκαρίστηκε για ασφάλεια">
                  <p>
                    Το υπόλοιπο της Παρ. A πρέπει να ταιριάζει ακριβώς με τις παρτίδες στο στάδιο <strong>Έτοιμα</strong>.
                    Αλλιώς μπορεί να μεταφερθεί λάθος ποσότητα.
                  </p>
                  <ul className="mt-2 divide-y divide-red-200 border-t border-red-200">
                    {plan.quantityIssues.map((issue) => (
                      <li key={`${issue.key}-${issue.title}`} className="py-2 text-xs">
                        <div className="font-semibold">{issue.title}</div>
                        <div className="mt-0.5 font-mono">{formatShipmentIssueLine(issue)}</div>
                        <div className="mt-1">{issue.message}</div>
                      </li>
                    ))}
                  </ul>
                </Notice>
              )}

              {plan.isValid && plan.transferItems.length === 0 && (
                <Notice tone="warning" icon={AlertTriangle}>Δεν βρέθηκαν υπόλοιπα τεμάχια για μεταφορά στην Παρ. A.</Notice>
              )}

              {/* VAT / discount mismatch warnings */}
              {plan.vatMismatch && (
                <Notice tone="warning" icon={AlertTriangle}>
                    <strong>Διαφορετικός ΦΠΑ:</strong> Παρ. A {formatDecimal(((orderA.vat_rate ?? 0.24) * 100), 0)}% ·
                    Παρ. B {formatDecimal(((selectedOrderB.vat_rate ?? 0.24) * 100), 0)}%.
                    Τα μεταφερόμενα τεμάχια θα υπολογιστούν με τον ΦΠΑ της <strong>Παρ. B</strong>.
                </Notice>
              )}
              {plan.discountMismatch && (
                <Notice tone="warning" icon={AlertTriangle}>
                    <strong>Διαφορετική έκπτωση:</strong> Παρ. A {formatNumber((orderA.discount_percent ?? 0))}% ·
                    Παρ. B {formatNumber((selectedOrderB.discount_percent ?? 0))}%.
                    Τα μεταφερόμενα τεμάχια θα υπολογιστούν με την έκπτωση της <strong>Παρ. B</strong>.
                </Notice>
              )}

              {/* Items being transferred */}
              {plan.transferItems.length > 0 && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold text-slate-600">
                    Τεμάχια που μεταφέρονται ({formatNumber(plan.transferItems.reduce((s, i) => s + i.quantity, 0))} τεμ.)
                  </h3>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {plan.transferItems.map((item, idx) => (
                      <div key={idx} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <div className="font-mono text-slate-600 wrap-anywhere">
                            <span className="font-semibold text-slate-900">{item.sku}</span>
                            {item.variant_suffix && <span className="ml-1">{item.variant_suffix}</span>}
                          </div>
                          {(item.size_info || item.cord_color || item.enamel_color) && (
                            <div className="text-xs text-slate-500">
                              {[item.size_info, item.cord_color && `κορδ.: ${item.cord_color}`, item.enamel_color && `σμάλτ.: ${item.enamel_color}`].filter(Boolean).join(' · ')}
                            </div>
                          )}
                          <SpecialCreationNote sku={item.sku} note={item.notes} compact className="mt-1" />
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="font-semibold text-slate-900">{formatNumber(item.quantity)} τεμ.</div>
                          <div className="text-xs text-slate-500">{formatCurrency(item.price_at_order)} / τεμ.</div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <p className="mt-1.5 text-xs text-slate-500">
                    {formatNumber(plan.batchesToRepoint.length)} παρτίδες παραγωγής θα επανεκχωρηθούν στην Παρ. B.
                  </p>
                </section>
              )}

              {/* Financial impact */}
              {plan.transferItems.length > 0 && (
                <section>
                  <h3 className="mb-2 text-xs font-semibold text-slate-600">Σύνολα μετά τη μεταφορά</h3>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 text-sm">
                    <div className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900">Παρ. A (κλείνει)</div>
                        <div className="text-xs text-slate-500">Μόνο αποστολές · Κατάσταση: Παραδόθηκε</div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-xs text-slate-500 line-through">{formatCurrency(orderA.total_price)}</div>
                        <div className="text-base font-semibold text-red-700">{formatCurrency(plan.recalculatedOrderATotal)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900">Παρ. B (λαμβάνει)</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">#{formatOrderId(selectedOrderB.id)}</span> · +{formatCount(plan.transferItems.length, 'είδος', 'είδη')}
                        </div>
                      </div>
                      <div className="shrink-0 text-right tabular-nums">
                        <div className="text-xs text-slate-500 line-through">{formatCurrency(selectedOrderB.total_price)}</div>
                        <div className="text-base font-semibold text-emerald-700">{formatCurrency(plan.newOrderBTotal)}</div>
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* STEP 3: DOUBLE CONFIRMATION */}
          {step === 'confirm' && plan && selectedOrderB && (
            <div className="space-y-5">
              <div role="alert" className="space-y-3 rounded-xl border-2 border-red-300 bg-red-50 p-5">
                <div className="flex items-center gap-2 text-lg font-bold text-red-700">
                  <ShieldAlert size={22} aria-hidden />
                  Αμετάκλητη ενέργεια
                </div>
                <ul className="list-outside list-disc space-y-1.5 pl-5 text-sm text-red-800">
                  <li>
                    <strong>{formatNumber(plan.batchesToRepoint.length)} παρτίδες παραγωγής</strong> θα επανεκχωρηθούν
                    από Παρ. A στην Παρ. B.
                  </li>
                  <li>
                    <strong>{formatNumber(plan.transferItems.reduce((s, i) => s + i.quantity, 0))} τεμάχια</strong> θα
                    προστεθούν στην Παρ. B ({formatOrderId(selectedOrderB.id)}).
                  </li>
                  <li>
                    Η Παρ. A ({formatOrderId(orderA.id)}) θα κλείσει ως{' '}
                    <strong>Παραδόθηκε</strong> με αναπροσαρμοσμένο σύνολο{' '}
                    <strong>{formatCurrency(plan.recalculatedOrderATotal)}</strong>.
                  </li>
                  <li>
                    Τα ενεργά πλάνα παράδοσης της Παρ. A θα ακυρωθούν.
                  </li>
                  <li className="font-bold">Η ενέργεια αυτή δεν αναιρείται αυτόματα.</li>
                </ul>
              </div>

              <div>
                <label htmlFor="transfer-confirm" className="mb-2 block text-sm font-semibold text-slate-700">
                  Για επιβεβαίωση, πληκτρολογήστε{' '}
                  <code className="bg-slate-100 px-2 py-0.5 rounded-sm font-mono text-red-700">ΜΕΤΑΦΟΡΑ</code>
                  :
                </label>
                <input
                  ref={confirmInputRef}
                  id="transfer-confirm"
                  autoComplete="off"
                  aria-invalid={confirmText.length > 0 && !isConfirmValid}
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="ΜΕΤΑΦΟΡΑ"
                  className={`h-12 font-mono text-lg! ${INPUT}`}
                />
                {confirmText.length > 0 && !isConfirmValid && (
                  <p className="mt-1 text-xs font-medium text-red-700">
                    Πληκτρολογήστε ακριβώς: ΜΕΤΑΦΟΡΑ (με ελληνικά κεφαλαία)
                  </p>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: EXECUTING */}
          {step === 'executing' && (
            <div>
              <p className="mb-3 text-sm font-medium text-slate-700">Η μεταφορά εκτελείται…</p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                {executionSteps.map((s, i) => (
                  <li key={i} className="flex items-center gap-3 px-4 py-3">
                    <StepIcon status={s.status} size={20} />
                    <span className={`text-sm ${s.status === 'error' ? 'font-medium text-red-700' : s.status === 'pending' ? 'text-slate-500' : 'font-medium text-slate-900'}`}>{s.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* STEP 5: RESULT */}
          {step === 'result' && result && (
            <div className="space-y-4">
              {result.success && !result.partialFailureStep && (
                <Notice tone="success" icon={CheckCircle2} title="Η μεταφορά ολοκληρώθηκε επιτυχώς">
                  <ul className="list-outside list-disc space-y-1 pl-5">
                    <li>
                      {formatNumber(plan!.batchesToRepoint.length)} παρτίδες επανεκχωρήθηκαν στην Παρ. B.
                    </li>
                    <li>
                      {formatNumber(plan!.transferItems.reduce((s, i) => s + i.quantity, 0))} τεμάχια προστέθηκαν
                      στην Παρ. B ({formatOrderId(selectedOrderB!.id)}).
                    </li>
                    <li>Παρ. A κλείστηκε ως Παραδόθηκε.</li>
                    <li>Τα ενεργά πλάνα παράδοσης της Παρ. A ακυρώθηκαν.</li>
                  </ul>
                </Notice>
              )}

              {result.success && result.partialFailureStep === 'close_order_a' && (
                <Notice tone="warning" icon={AlertTriangle} title="Μεταφορά επιτυχής — Απαιτείται χειροκίνητη ενέργεια">
                  <p>
                    Τα τεμάχια και οι παρτίδες μεταφέρθηκαν στην Παρ. B, αλλά{' '}
                    <strong>η Παρ. A δεν κλείστηκε αυτόματα</strong> λόγω σφάλματος.
                    Ενημερώστε χειροκίνητα την κατάσταση της Παρ. A σε "Παραδόθηκε".
                  </p>
                </Notice>
              )}

              {result.success && result.partialFailureStep === 'cancel_plans' && (
                <Notice tone="warning" icon={AlertTriangle} title="Μεταφορά επιτυχής — Πλάνα δεν ακυρώθηκαν">
                  <p>
                    Η μεταφορά ολοκληρώθηκε, αλλά ορισμένα πλάνα παράδοσης της Παρ. A δεν
                    ακυρώθηκαν αυτόματα. Ακυρώστε τα χειροκίνητα από το tab Παραδόσεις.
                  </p>
                </Notice>
              )}

              {!result.success && result.rolledBack && (
                <Notice tone="danger" icon={XCircle} title="Η μεταφορά απέτυχε — Δεν έγιναν αλλαγές">
                  <p>
                    Οι αλλαγές αναιρέθηκαν πλήρως. Δεδομένα αμετάβλητα.
                  </p>
                  {result.error && (
                    <p className="mt-2 border-t border-red-200 pt-2 font-mono text-xs wrap-anywhere">
                      {result.error}
                    </p>
                  )}
                </Notice>
              )}

              {!result.success && !result.rolledBack && (
                <Notice tone="danger" icon={XCircle} title="Η μεταφορά απέτυχε και η αναίρεση δεν ολοκληρώθηκε">
                  <p>
                    Ορισμένες παρτίδες ίσως βρίσκονται ακόμη στην Παρ. B. Ελέγξτε τις παρτίδες και των δύο
                    παραγγελιών στην Παραγωγή πριν δοκιμάσετε ξανά.
                  </p>
                  {result.error && (
                    <p className="mt-2 border-t border-red-200 pt-2 font-mono text-xs wrap-anywhere">
                      {result.error}
                    </p>
                  )}
                </Notice>
              )}

              {/* Execution step summary */}
              {executionSteps.length > 0 && (
                <div className="space-y-1.5">
                  {executionSteps.map((s, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <StepIcon status={s.status} size={14} />
                      <span className={s.status === 'done' ? 'text-slate-600' : s.status === 'error' ? 'font-medium text-red-700' : 'text-slate-500'}>
                        {s.label}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
    </OrderWindow>
  );
}
