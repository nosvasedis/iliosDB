import React from 'react';
import { useAuth } from '../AuthContext';
import { useFinanceWorkspace } from '../../hooks/api/useFinance';
import { normalizeSplit } from '../../features/finance/financeMath';
import type { FinanceBillingMode } from '../../features/finance/types';
import { SegmentedControl } from '../ui/kit';
import { BILLING_TONE } from './financeUi';

type Split = { mode: FinanceBillingMode; tPercent: number };

/** Admin-only Χ/Τ selector in the order builder; defaults to the order's saved terms, then the customer's. */
export default function OrderBillingPicker({ orderId, customerId, value, onChange }: {
  orderId?: string;
  customerId?: string | null;
  value: Split | null;
  onChange: (split: Split) => void;
}) {
  const { profile } = useAuth();
  const isAdmin = profile?.role === 'admin';
  const workspace = useFinanceWorkspace(isAdmin).data;
  if (!isAdmin || !workspace) return null;

  const saved = orderId ? workspace.orderBilling.find((row) => row.order_id === orderId) : undefined;
  const terms = customerId ? workspace.customerTerms.find((row) => row.customer_id === customerId) : undefined;
  const effective = value || (saved ? normalizeSplit(saved.mode, saved.t_percent) : normalizeSplit(terms?.default_mode, terms?.t_percent));
  const source = value ? 'αυτή η παραγγελία' : saved ? 'αποθηκευμένο' : terms ? 'από τον πελάτη' : 'προεπιλογή';

  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-600">Χ/Τ</span>
        <span className="text-xs text-slate-500">{source}</span>
      </div>
      <SegmentedControl<FinanceBillingMode>
        label="Κατανομή Χ/Τ"
        className="w-full [&>button]:flex-1"
        value={effective.mode}
        options={[{ value: 'T', label: 'Τ' }, { value: 'split', label: 'Μικτό' }, { value: 'X', label: 'Χ' }]}
        onChange={(mode) => onChange({ mode, tPercent: mode === 'T' ? 100 : mode === 'X' ? 0 : (effective.mode === 'split' ? effective.tPercent : 50) })}
      />
      {effective.mode === 'split' && (
        <div className="mt-2 flex items-center gap-2">
          <span className={`w-12 text-right text-xs font-semibold tabular-nums ${BILLING_TONE.T.text}`}>Τ {effective.tPercent}%</span>
          <input type="range" min={0} max={100} step={5} value={effective.tPercent} onChange={(event) => onChange({ mode: 'split', tPercent: Number(event.target.value) })} aria-label="Ποσοστό Τ" className="min-w-0 flex-1 accent-ink" />
          <span className={`w-12 text-xs font-semibold tabular-nums ${BILLING_TONE.X.text}`}>Χ {100 - effective.tPercent}%</span>
        </div>
      )}
    </div>
  );
}
