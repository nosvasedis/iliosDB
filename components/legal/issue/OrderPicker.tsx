import { useMemo, useState } from 'react';
import { CalendarDays, Check, Search } from 'lucide-react';
import type { LegalDocument } from '../../../types';
import type { LegalOrderPickerRow } from '../../../utils/legalOrderSources';
import { formatOrderId } from '../../../utils/orderUtils';
import { getLegalDocumentDisplayNumber } from '../../../utils/legalDocuments';
import { formatCount, formatNumber } from '../../../utils/numberFormat';
import { SegmentedControl } from '../../ui/kit';
import { inputBaseClass } from './ui';

const VISIBLE_LIMIT = 40;

const money = (value: number) => value.toLocaleString('el-GR', { style: 'currency', currency: 'EUR' });
const normalize = (value: string) => value.toLocaleLowerCase('el-GR').normalize('NFD').replace(/[̀-ͯ]/g, '');

/**
 * Searchable order list for the creation step. Shows which orders already carry a fiscal
 * document so the same order is not invoiced twice by mistake.
 */
export default function OrderPicker({
  rows,
  selectedId,
  onSelect,
  documentsByOrder,
  loading,
  query,
  onQuery,
}: {
  rows: LegalOrderPickerRow[];
  selectedId: string;
  onSelect: (orderId: string) => void;
  /** Issued or in-flight documents per order id. */
  documentsByOrder: Map<string, LegalDocument[]>;
  loading: boolean;
  query: string;
  onQuery: (value: string) => void;
}) {
  const [scope, setScope] = useState<'open' | 'all'>('open');
  const [showTransferred, setShowTransferred] = useState(false);
  const needle = normalize(query.trim());
  const found = useMemo(() => rows
    .filter((row) => row.selectable || showTransferred || row.order.id === selectedId)
    .filter((row) => !needle || normalize([row.label, row.order.customer_name, formatOrderId(row.order.id), row.order.id].join(' ')).includes(needle))
    .sort((a, b) => String(b.order.created_at || '').localeCompare(String(a.order.created_at || ''))), [rows, needle, showTransferred, selectedId]);
  // Όσες δεν έχουν παραστατικό είναι η δουλειά που περιμένει· οι υπόλοιπες μένουν ένα πάτημα μακριά.
  const open = found.filter((row) => !documentsByOrder.has(row.order.id));
  const matches = scope === 'open' ? open : found;
  const transferredCount = rows.filter((row) => !row.selectable).length;
  const visible = matches.slice(0, VISIBLE_LIMIT);

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
      <div className="relative min-w-60 flex-1">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && visible[0]?.selectable) {
              event.preventDefault();
              onSelect(visible[0].order.id);
            }
          }}
          placeholder="Αναζήτηση πελάτη ή αριθμού παραγγελίας"
          aria-label="Αναζήτηση παραγγελίας"
          className={`${inputBaseClass} pl-9`}
        />
      </div>
        <SegmentedControl<'open' | 'all'>
          size="sm"
          label="Ποιες παραγγελίες"
          value={scope}
          onChange={setScope}
          options={[
            { value: 'open', label: 'Χωρίς παραστατικό', count: open.length },
            { value: 'all', label: 'Όλες', count: found.length },
          ]}
        />
      </div>
      <div role="listbox" aria-label="Παραγγελίες" className="max-h-[max(24rem,calc(100dvh-25rem))] overflow-y-auto rounded-2xl border border-slate-200 bg-white">
        {loading ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">Φόρτωση παραγγελιών…</div>
        ) : visible.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-slate-500">
            {rows.length === 0 ? 'Δεν υπάρχουν παραγγελίες χονδρικής.' : found.length > 0 ? (
              <>
                {needle ? 'Όσες ταιριάζουν έχουν ήδη παραστατικό.' : 'Όλες οι παραγγελίες έχουν παραστατικό.'}
                <button type="button" onClick={() => setScope('all')} className="mx-auto mt-2 block min-h-9 rounded-lg px-3 font-semibold text-slate-900 hover:bg-slate-100">Δείτε όλες ({formatNumber(found.length)})</button>
              </>
            ) : 'Καμία παραγγελία δεν ταιριάζει στην αναζήτηση.'}
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visible.map((row) => {
              const active = row.order.id === selectedId;
              const existing = documentsByOrder.get(row.order.id) || [];
              return (
                <li key={row.order.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => onSelect(row.order.id)}
                    className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${active ? 'bg-laurel-50' : row.selectable ? 'hover:bg-slate-50' : 'opacity-60 hover:bg-slate-50'}`}
                  >
                    <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full border ${active ? 'border-laurel-500 bg-laurel-500 text-white' : 'border-slate-300 bg-white'}`} aria-hidden>
                      {active ? <Check size={13} /> : null}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-900">{row.order.customer_name || 'Χωρίς πελάτη'}</span>
                      <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-700">#{formatOrderId(row.order.id)}</span>
                        {row.order.created_at ? <span className="inline-flex items-center gap-0.5"><CalendarDays size={11} /> {new Date(row.order.created_at).toLocaleDateString('el-GR')}</span> : null}
                        {!row.selectable ? <span className="font-semibold text-amber-700">Μεταφέρθηκε</span> : null}
                        {existing.length > 0 ? (
                          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 font-semibold text-amber-800" title={existing.map(getLegalDocumentDisplayNumber).join(', ')}>
                            Έχει {existing.length === 1 ? 'παραστατικό' : `${formatNumber(existing.length)} παραστατικά`}: {getLegalDocumentDisplayNumber(existing[0])}
                          </span>
                        ) : null}
                      </span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{money(row.billableTotal)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>
          {matches.length > VISIBLE_LIMIT
            ? `Εμφανίζονται ${formatNumber(VISIBLE_LIMIT)} από ${formatNumber(matches.length)}. Περιορίστε την αναζήτηση.`
            : `${formatCount(matches.length, 'παραγγελία', 'παραγγελίες')} · Enter επιλέγει την πρώτη`}
        </span>
        {transferredCount > 0 ? (
          <button type="button" onClick={() => setShowTransferred((value) => !value)} className="inline-flex min-h-11 items-center font-semibold text-slate-700 hover:text-slate-900 sm:min-h-0">
            {showTransferred ? 'Απόκρυψη μεταφερμένων' : `Εμφάνιση μεταφερμένων (${formatNumber(transferredCount)})`}
          </button>
        ) : null}
      </div>
    </div>
  );
}
