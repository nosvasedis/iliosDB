import React from 'react';
import { AlertTriangle, ClipboardList, PackageSearch } from 'lucide-react';
import { formatNumber } from '../../utils/numberFormat';
import type { MissingCostRow } from '../../features/dashboard/dashboardCommandViewModels';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { Button, StatusPill } from '../ui/kit';
import { DashboardDialog, EmptyNote, Money } from './DashboardKit';

interface Props {
  rows: MissingCostRow[];
  periodLabel: string;
  onOpenRegistry: (sku: string) => void;
  onOpenOrders: () => void;
  onClose: () => void;
}

export default function MissingCostsModal({ rows, periodLabel, onOpenRegistry, onOpenOrders, onClose }: Props) {
  const totalRealized = rows.reduce((sum, row) => sum + row.realizedNet, 0);
  const totalBacklog = rows.reduce((sum, row) => sum + row.backlogNet, 0);

  return (
    <DashboardDialog
      title="Ελλιπή κόστη"
      subtitle={`${formatNumber(rows.length)} ${rows.length === 1 ? 'κωδικός' : 'κωδικοί'} · ${periodLabel} και ανοιχτές παραγγελίες`}
      icon={AlertTriangle}
      onClose={onClose}
    >
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        <div className="flex gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-relaxed text-amber-900">
          <AlertTriangle size={18} className="mt-0.5 shrink-0 text-amber-700" aria-hidden />
          <div>
            <p className="font-semibold">Γιατί εμφανίζεται;</p>
            <p className="mt-1">
              Αυτοί οι κωδικοί πουλήθηκαν (ή είναι σε ανοιχτές παραγγελίες) αλλά το κόστος τους δεν μπορεί να υπολογιστεί —
              συνήθως επειδή ο κωδικός δεν υπάρχει πλέον στο Μητρώο. Το κόστος τους μετράει ως 0 €, οπότε το μικτό κέρδος
              εμφανίζεται μεγαλύτερο από το πραγματικό. Δημιουργήστε ή επαναφέρετε τον κωδικό στο Μητρώο για να διορθωθεί.
              Οι ειδικές κατασκευές (SP) δεν εμφανίζονται εδώ: το κόστος τους εκτιμάται αυτόματα.
            </p>
          </div>
        </div>

        {rows.length > 0 ? (
          <dl className="mt-5 grid grid-cols-2 gap-6">
            <div>
              <dt className="text-xs text-slate-500">Έσοδα χωρίς κόστος</dt>
              <dd className="mt-0.5 text-xl font-semibold text-slate-900"><Money value={totalRealized} /></dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Σε ανοιχτές παραγγελίες</dt>
              <dd className="mt-0.5 text-xl font-semibold text-slate-900"><Money value={totalBacklog} /></dd>
            </div>
          </dl>
        ) : null}

        <div className="mt-5">
          {rows.length === 0 ? (
            <EmptyNote message="Όλες οι πωλήσεις έχουν υπολογισμένο κόστος." />
          ) : (
            rows.map((row) => (
              <article key={row.sku} className="border-t border-slate-200 py-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display font-mono text-lg font-bold text-slate-900">{row.sku}</h3>
                    <p className="mt-0.5 text-sm font-medium text-red-700">{row.reason}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" icon={ClipboardList} onClick={onOpenOrders}>Παραγγελίες</Button>
                    {!isSpecialCreationSku(row.sku) ? (
                      <Button size="sm" variant="primary" icon={PackageSearch} onClick={() => onOpenRegistry(row.sku)}>Άνοιγμα στο Μητρώο</Button>
                    ) : null}
                  </div>
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
                  {[
                    { label: 'Τεμ. πωλήθηκαν', value: formatNumber(row.realizedQuantity) },
                    { label: 'Έσοδα', value: <Money value={row.realizedNet} /> },
                    { label: 'Τεμ. σε εκκρεμότητα', value: formatNumber(row.backlogQuantity) },
                    { label: 'Αξία εκκρεμότητας', value: <Money value={row.backlogNet} /> },
                  ].map((cell) => (
                    <div key={cell.label}>
                      <dt className="text-xs text-slate-500">{cell.label}</dt>
                      <dd className="text-sm font-semibold tabular-nums text-slate-900">{cell.value}</dd>
                    </div>
                  ))}
                </dl>
                <ul className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                  {row.orders.slice(0, 8).map((order) => (
                    <li key={`${order.orderId}-${order.stage}`} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-slate-800">{order.customerName}</p>
                        <p className="font-mono text-xs text-slate-500">#{order.orderId.slice(-8)}</p>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <StatusPill tone={order.stage === 'realized' ? 'success' : 'info'}>
                          {order.stage === 'realized' ? 'Στάλθηκε' : 'Εκκρεμεί'}
                        </StatusPill>
                        <span className="w-16 text-right tabular-nums text-slate-600">{formatNumber(order.quantity)} τεμ.</span>
                        <Money value={order.net} className="w-24 text-right font-semibold text-slate-900" />
                      </div>
                    </li>
                  ))}
                  {row.orders.length > 8 ? (
                    <li className="py-2 text-xs text-slate-500">
                      +{formatNumber(row.orders.length - 8)} ακόμη παραγγελίες
                    </li>
                  ) : null}
                </ul>
              </article>
            ))
          )}
        </div>
      </div>
    </DashboardDialog>
  );
}
