import React, { useId, useMemo } from 'react';
import { Building2, Check, Search, UserRound } from 'lucide-react';
import type { Customer, Supplier } from '../../../types';
import { useEscapeToClose } from '../../../hooks/useEscapeToClose';
import { SupplierAvatar } from '../../suppliers/SupplierCard';
import { DIALOG, DialogFooter, DialogHeader, OVERLAY } from '../../ui/kit';
import { choiceClass, inputBaseClass } from './ui';

/** Centered dialog of the document screens. */
export function PickerModal({
  title,
  subtitle,
  onClose,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const titleId = useId();
  useEscapeToClose(onClose);
  return (
    <div className={`fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-6 ${OVERLAY}`} onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${DIALOG} w-full max-w-3xl max-sm:rounded-b-none`}>
        <DialogHeader titleId={titleId} title={title} description={subtitle} onClose={onClose} />
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
        {footer ? <DialogFooter>{footer}</DialogFooter> : null}
      </div>
    </div>
  );
}

const normalize = (value: string) => value.toLocaleLowerCase('el-GR').normalize('NFD').replace(/[̀-ͯ]/g, '');

export type CounterpartChoice = { kind: 'customer'; id: string } | { kind: 'supplier'; id: string };

/** Searchable list of customers or partners for a manual document. */
export function CounterpartPicker({
  kind,
  customers,
  suppliers,
  selected,
  onSelect,
  query,
  onQuery,
}: {
  kind: CounterpartChoice['kind'];
  customers: Customer[];
  suppliers: Supplier[];
  selected: CounterpartChoice | null;
  onSelect: (choice: CounterpartChoice) => void;
  query: string;
  onQuery: (value: string) => void;
}) {
  const needle = normalize(query.trim());
  const rows = useMemo(() => {
    const all = kind === 'customer'
      ? customers.map((customer) => ({ id: customer.id, name: customer.full_name, vat: customer.vat_number || '', detail: customer.address || '', code: customer.customer_code || '', logo: null as string | null }))
      : suppliers.filter((supplier) => supplier.is_active !== false).map((supplier) => ({ id: supplier.id, name: supplier.name, vat: supplier.vat_number || '', detail: supplier.address || '', code: '', logo: supplier.logo_url || null }));
    return all
      .filter((row) => !needle || normalize([row.name, row.vat, row.code, row.detail].join(' ')).includes(needle))
      .sort((a, b) => a.name.localeCompare(b.name, 'el'))
      .slice(0, 80);
  }, [kind, customers, suppliers, needle]);

  return (
    <div>
      <div className="relative mb-3">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && rows[0]) { event.preventDefault(); onSelect({ kind, id: rows[0].id }); } }}
          placeholder="Αναζήτηση επωνυμίας, ΑΦΜ ή κωδικού"
          aria-label="Αναζήτηση"
          className={`${inputBaseClass} pl-9`}
        />
      </div>
      {rows.length === 0 ? (
        <p className="py-8 text-center text-sm text-slate-500">Δεν βρέθηκαν αποτελέσματα.</p>
      ) : (
        <ul role="listbox" aria-label={kind === 'customer' ? 'Πελάτες' : 'Συνεργάτες'} className="grid max-h-[max(24rem,calc(100dvh-25rem))] gap-1.5 overflow-y-auto sm:grid-cols-2">
          {rows.map((row) => {
            const active = selected?.kind === kind && selected.id === row.id;
            return (
              <li key={row.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => onSelect({ kind, id: row.id })}
                  className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors ${choiceClass(active)}`}
                >
                  {kind === 'supplier'
                    ? <SupplierAvatar name={row.name} logoUrl={row.logo} size="sm" />
                    : <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500"><UserRound size={16} /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900">{row.name}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {[row.vat ? `ΑΦΜ ${row.vat}` : 'Χωρίς ΑΦΜ', row.code ? `κωδ. ${row.code}` : '', row.detail].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {active ? <Check size={16} className="shrink-0 text-laurel-600" /> : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {kind === 'supplier' ? (
        <p className="mt-3 flex items-center gap-1.5 text-xs text-slate-500"><Building2 size={12} /> Νέους συνεργάτες τους προσθέτετε στους «Προμηθευτές & Συνεργάτες».</p>
      ) : null}
    </div>
  );
}
