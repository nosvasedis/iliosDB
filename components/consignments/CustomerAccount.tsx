import React, { useState } from 'react';
import { ChevronDown, Plus } from 'lucide-react';
import type { ConsignmentAccount } from '../../features/consignments';
import { formatGreekDateOnly, formatGreekMoney, formatGreekNumber } from '../../features/records';
import CustomerHeaderLine from '../records/CustomerHeaderLine';
import { ACTION_QUIET } from '../records/recordUi';
import ConsignmentNote from './ConsignmentNote';
import type { ConsignmentController } from './useConsignmentController';

function Figure({ label, value, caption, tone = 'text-slate-900' }: { label: string; value: string; caption?: string; tone?: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`mt-0.5 text-xl font-semibold leading-tight tabular-nums ${tone}`}>{value}</dd>
      {caption && <dd className="mt-0.5 text-xs text-slate-500">{caption}</dd>}
    </div>
  );
}

/** Όλη η συνεργασία παρακαταθήκης με έναν πελάτη: τι κρατά, τι οφείλει, και τα δελτία του. */
export default function CustomerAccount({ ctl, account, onNew, onEdit, showName = true }: {
  ctl: ConsignmentController;
  account: ConsignmentAccount;
  onNew: () => void;
  onEdit: (consignmentId: string) => void;
  showName?: boolean;
}) {
  const [showClosed, setShowClosed] = useState(account.open.length === 0);
  const customer = ctl.customerById.get(account.customerId);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {showName && <h2 className="font-display text-xl font-bold leading-snug text-slate-900">{ctl.customerName(account.customerId)}</h2>}
          <div className="text-sm text-slate-500"><CustomerHeaderLine customer={customer} /></div>
        </div>
        <button type="button" className={`${ACTION_QUIET} max-sm:w-full`} onClick={onNew}><Plus size={15} /> Νέο δελτίο</button>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 border-y border-slate-200 py-4 sm:grid-cols-[repeat(auto-fit,minmax(8rem,1fr))]">
        <Figure label="Κρατά" value={formatGreekMoney(account.value)} caption={`${formatGreekNumber(account.pieces)} τεμ.`} tone={account.pieces > 0 ? undefined : 'text-slate-400'} />
        <Figure label="Οφείλει" value={formatGreekMoney(account.due)} caption={account.due > 0 ? 'από πωλήσεις' : 'καμία οφειλή'} tone={account.due > 0 ? 'text-red-700' : 'text-slate-400'} />
        <Figure label="Έχει πληρώσει" value={formatGreekMoney(account.paid)} tone={account.paid > 0 ? undefined : 'text-slate-400'} />
        {ctl.canSeeCost && <Figure label="Κόστος όσων κρατά" value={formatGreekMoney(account.cost)} tone="text-slate-600" />}
        {account.nextReview && <Figure label="Επόμενος επανέλεγχος" value={formatGreekDateOnly(account.nextReview)} tone={account.overdue ? 'text-red-700' : undefined} caption={account.overdue ? 'έχει περάσει' : undefined} />}
      </dl>

      {account.open.map((bundle) => <ConsignmentNote key={bundle.entry.id} ctl={ctl} bundle={bundle} onEdit={() => onEdit(bundle.entry.id)} />)}

      {account.closed.length > 0 && (
        <div>
          <button type="button" aria-expanded={showClosed} onClick={() => setShowClosed((value) => !value)} className="flex min-h-11 w-full items-center gap-2 text-sm font-semibold text-slate-600 transition-colors hover:text-slate-900">
            <ChevronDown size={16} className={`transition-transform ${showClosed ? 'rotate-180' : ''}`} aria-hidden /> Κλεισμένα δελτία <span className="font-medium tabular-nums text-slate-500">{formatGreekNumber(account.closed.length)}</span>
          </button>
          {showClosed && <div className="mt-2 space-y-4">{account.closed.map((bundle) => <ConsignmentNote key={bundle.entry.id} ctl={ctl} bundle={bundle} onEdit={() => onEdit(bundle.entry.id)} />)}</div>}
        </div>
      )}
    </div>
  );
}
