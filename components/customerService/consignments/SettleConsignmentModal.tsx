import { useRestartDraft } from '../../../hooks/useRestartBlocker';
import React, { useMemo, useState } from 'react';
import { Banknote, ClipboardCheck, Loader2, RotateCcw, Undo2 } from 'lucide-react';
import type { Consignment } from '../../../types';
import { buildSettlementSteps, consignmentSaleTotal, consignmentUnitPrice, formatGreekMoney, formatGreekNumber } from '../../../features/customerService';
import { QtyStepper } from '../../inventory/ui/StockControls';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import type { ServiceController } from '../useServiceController';
import { ACTION_PRIMARY, ACTION_QUIET, GHOST_BUTTON, ROW_BUTTON, SERVICE_INPUT, ServiceModal } from '../shared/serviceUi';
import { SkuCode, VariantTags } from '../shared/visuals';

export default function SettleConsignmentModal({ ctl, entry }: { ctl: ServiceController; entry: Consignment }) {
  const bundle = ctl.consignmentBundles.find((candidate) => candidate.entry.id === entry.id);
  const lines = useMemo(() => (bundle?.lines || []).filter((line) => line.pending_quantity > 0), [bundle?.lines]);
  const [counts, setCounts] = useState<Record<string, { sold: number; returned: number }>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
    useRestartDraft('Κλείσιμο παρακαταθήκης', { counts, note }, { busy });

  const close = () => ctl.setOperation(null);

  const get = (lineId: string) => counts[lineId] || { sold: 0, returned: 0 };
  const set = (lineId: string, patch: Partial<{ sold: number; returned: number }>) =>
    setCounts((current) => ({ ...current, [lineId]: { ...(current[lineId] || { sold: 0, returned: 0 }), ...patch } }));
  const fillAll = (field: 'sold' | 'returned') =>
    setCounts(Object.fromEntries(lines.map((line) => [line.id, field === 'sold' ? { sold: line.pending_quantity, returned: 0 } : { sold: 0, returned: line.pending_quantity }])));

  const { steps, issues } = useMemo(() => buildSettlementSteps(lines.map((line) => ({
    lineId: line.id,
    pending: line.pending_quantity,
    sold: get(line.id).sold,
    returned: get(line.id).returned,
    unitPrice: Number(line.locked_unit_price),
  }))), [counts, lines]); // eslint-disable-line react-hooks/exhaustive-deps

  const soldValue = lines.reduce((sum, line) => sum + consignmentSaleTotal(line, get(line.id).sold, bundle?.settlements), 0);
  const soldPieces = lines.reduce((sum, line) => sum + get(line.id).sold, 0);
  const returnedPieces = lines.reduce((sum, line) => sum + get(line.id).returned, 0);
  const remaining = lines.reduce((sum, line) => sum + line.pending_quantity, 0) - soldPieces - returnedPieces;

  const submit = async () => {
    setBusy(true);
    try { await ctl.runSettlementSteps(steps, note.trim()); } finally { setBusy(false); }
  };

  const totals = [
    { key: 'sold', label: 'Πουλήθηκαν', value: formatGreekNumber(soldPieces), caption: formatGreekMoney(soldValue), tone: 'bg-emerald-50 text-emerald-800' },
    { key: 'returned', label: 'Επιστρέφονται', value: formatGreekNumber(returnedPieces), caption: 'πάνε για έλεγχο', tone: 'bg-rose-50 text-rose-800' },
    { key: 'remaining', label: 'Μένουν', value: formatGreekNumber(Math.max(0, remaining)), caption: 'στον πελάτη', tone: 'bg-indigo-50 text-indigo-800' },
  ];

  return (
    <ServiceModal
      title={`Απολογισμός ${entry.code}`}
      subtitle={`${ctl.customerName(entry.customer_id)} · τι πούλησε και τι επιστρέφει ο πελάτης`}
      icon={<ClipboardCheck size={19} />}
      onClose={close}
      busy={busy}
      size="lg"
      footer={(
        <>
          <div className="mr-auto text-xs font-bold text-slate-400">
            {steps.length === 0 ? 'Συμπληρώστε πωλήσεις ή επιστροφές.' : issues[0] || `${formatGreekNumber(steps.length)} ${steps.length === 1 ? 'κίνηση' : 'κινήσεις'}`}
          </div>
          <button type="button" className={ACTION_QUIET} onClick={close} disabled={busy}>Άκυρο</button>
          <button type="button" className={ACTION_PRIMARY} disabled={busy || steps.length === 0 || issues.length > 0} onClick={submit}>
            {busy && <Loader2 size={15} className="animate-spin" />} Καταχώριση{soldValue > 0 ? ` · ${formatGreekMoney(soldValue)}` : ''}
          </button>
        </>
      )}
    >
      {lines.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Δεν υπάρχουν τεμάχια στον πελάτη.</p>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2" aria-live="polite">
            {totals.map((total) => (
              <div key={total.key} className={`rounded-2xl px-3 py-2.5 ${total.tone}`}>
                <div className="text-[11px] font-bold opacity-70">{total.label}</div>
                <div className="text-2xl font-black leading-tight tabular-nums">{total.value}</div>
                <div className="truncate text-[11px] font-bold opacity-80">{total.caption}</div>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={ROW_BUTTON} onClick={() => fillAll('sold')}><Banknote size={13} className="text-emerald-600" /> Πουλήθηκαν όλα</button>
            <button type="button" className={ROW_BUTTON} onClick={() => fillAll('returned')}><Undo2 size={13} className="text-rose-500" /> Επιστρέφονται όλα</button>
            <button type="button" className={GHOST_BUTTON} onClick={() => setCounts({})}><RotateCcw size={13} /> Μηδενισμός</button>
          </div>
          <ul className="space-y-2">
            {lines.map((line) => {
              const value = get(line.id);
              const over = value.sold + value.returned > line.pending_quantity;
              const product = ctl.productBySku.get(line.product_sku);
              const touched = value.sold + value.returned > 0;
              return (
                <li key={line.id} className={`flex flex-wrap items-center gap-3 rounded-2xl border p-3 transition ${over ? 'border-rose-300 bg-rose-50' : touched ? 'border-slate-300 bg-white' : 'border-slate-200/70 bg-white'}`}>
                  <ConsignmentSkuThumb size="lg" product={product} sku={line.product_sku} quantity={line.pending_quantity} />
                  <div className="min-w-[160px] flex-1">
                    <SkuCode sku={line.product_sku} suffix={line.variant_suffix} gender={product?.gender} />
                    <div className="mt-0.5"><VariantTags suffix={line.variant_suffix} gender={product?.gender} size={line.size_info} /></div>
                    <div className="mt-0.5 text-[11px] text-slate-500">{formatGreekNumber(line.pending_quantity)} στον πελάτη · {formatGreekMoney(consignmentUnitPrice(line))}/τεμ.{line.offer_line_total != null ? ' (προσφορά)' : ''}</div>
                  </div>
                  <div className="flex gap-3">
                    <div>
                      <span className="mb-1 block text-[10px] font-black text-emerald-700">Πουλήθηκαν</span>
                      <QtyStepper size="sm" label={`Πουλήθηκαν ${line.product_sku}`} value={value.sold} max={line.pending_quantity - value.returned} onChange={(sold) => set(line.id, { sold })} />
                    </div>
                    <div>
                      <span className="mb-1 block text-[10px] font-black text-rose-600">Επιστρέφονται</span>
                      <QtyStepper size="sm" label={`Επιστρέφονται ${line.product_sku}`} value={value.returned} max={line.pending_quantity - value.sold} onChange={(returned) => set(line.id, { returned })} />
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
          <input className={SERVICE_INPUT} value={note} onChange={(event) => setNote(event.target.value)} aria-label="Σημείωση για τις επιστροφές" placeholder="Σημείωση για τις επιστροφές (προαιρετικά)" />
          <p className="text-[11px] text-slate-400">Οι πωλήσεις δημιουργούν οφειλή στη συμφωνημένη τιμή. Για διαφορετική τιμή χρησιμοποιήστε «Πώληση» στη γραμμή.</p>
        </div>
      )}
    </ServiceModal>
  );
}
