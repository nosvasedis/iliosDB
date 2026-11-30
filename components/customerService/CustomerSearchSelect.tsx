import { INTERNAL_CUSTOMER_ID } from '../../utils/retailConstants';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ArrowRightLeft, Check, CornerDownLeft, MapPin, Phone, Search, UserRound } from 'lucide-react';
import {
  buildCustomerIndex,
  searchCustomers,
  type CustomerSearchSource,
  type CustomerServiceStats,
} from '../../features/customerService';
import { CustomerAvatar } from '../customers/customerUi';
import AnchoredPopover, { useScrollIntoView } from './shared/AnchoredPopover';
import { CustomerStatChips, Highlight, customerCaption } from './shared/visuals';

export type CustomerSearchOption = CustomerSearchSource;

const RECENT_KEY = 'ilios.service.recentCustomers';
const RECENT_LIMIT = 5;

function readRecent(): string[] {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function rememberRecent(id: string): void {
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify([id, ...readRecent().filter((entry) => entry !== id)].slice(0, RECENT_LIMIT)));
  } catch {
    // Η λίστα προσφάτων είναι μόνο διευκόλυνση.
  }
}

interface Props {
  customers: CustomerSearchOption[];
  value: string;
  onChange: (customerId: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Εκκρεμότητες ανά πελάτη, για να φαίνονται δίπλα στο όνομα. */
  stats?: Map<string, CustomerServiceStats>;
  focus?: 'consignments' | 'repairs' | 'both';
  autoFocus?: boolean;
  /** Μετά από επιλογή του χρήστη, π.χ. για να πάει η εστίαση στο επόμενο πεδίο. */
  onPicked?: (customerId: string) => void;
}

interface ResultSection {
  title: string | null;
  customers: CustomerSearchOption[];
}

export default function CustomerSearchSelect({
  customers,
  value,
  onChange,
  disabled = false,
  placeholder = 'Όνομα, τηλέφωνο, ΑΦΜ ή περιοχή…',
  stats,
  focus = 'both',
  autoFocus = false,
  onPicked,
}: Props) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const selected = customers.find((customer) => customer.id === value);
  const selectable = useMemo(() => customers.filter((customer) => customer.id !== INTERNAL_CUSTOMER_ID), [customers]);
  const index = useMemo(() => buildCustomerIndex(selectable), [selectable]);

  const sections = useMemo<ResultSection[]>(() => {
    if (!open) return [];
    const weight = (customer: CustomerSearchOption) => {
      const entry = stats?.get(customer.id);
      return entry ? 5 + entry.openConsignments + entry.openRepairs : 0;
    };
    if (query.trim()) return [{ title: null, customers: searchCustomers(index, query, 12, weight) }];
    const recentIds = readRecent();
    const recent = recentIds.map((id) => selectable.find((customer) => customer.id === id)).filter(Boolean) as CustomerSearchOption[];
    const rest = selectable.filter((customer) => !recentIds.includes(customer.id));
    const busy = rest.filter((customer) => weight(customer) > 5).sort((a, b) => weight(b) - weight(a)).slice(0, 6);
    const others = rest.filter((customer) => !busy.includes(customer)).slice(0, Math.max(0, 12 - recent.length - busy.length));
    return [
      { title: 'Πρόσφατοι', customers: recent },
      { title: 'Με ανοιχτές εργασίες', customers: busy },
      { title: 'Πελατολόγιο', customers: others },
    ].filter((section) => section.customers.length > 0);
  }, [index, open, query, selectable, stats]);

  const flat = useMemo(() => sections.flatMap((section) => section.customers), [sections]);
  useEffect(() => { setActive(0); }, [query, open]);
  useScrollIntoView(popoverRef, active, open);

  // Το πεδίο εμφανίζεται μόλις ζητηθεί «Αλλαγή»· τότε παίρνει και την εστίαση.
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const choose = (customer: CustomerSearchOption) => {
    rememberRecent(customer.id);
    onChange(customer.id);
    setQuery('');
    setOpen(false);
    setEditing(false);
    onPicked?.(customer.id);
  };

  const close = () => {
    setOpen(false);
    setEditing(false);
    setQuery('');
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) { setOpen(true); return; }
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => (flat.length === 0 ? 0 : (current + step + flat.length) % flat.length));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (open && flat[active]) choose(flat[active]);
      return;
    }
    if (event.key === 'Escape' && (open || editing)) {
      // Κλείνει μόνο τη λίστα, όχι ολόκληρο το παράθυρο.
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  if (selected && !editing) {
    const caption = customerCaption(selected);
    return (
      <div className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
        <CustomerAvatar name={selected.full_name} seed={selected.id} size={46} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-black text-slate-900">{selected.full_name}</div>
          {(caption.town || caption.phone) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 text-[11px] font-medium text-slate-500">
              {caption.town && <span className="inline-flex items-center gap-1"><MapPin size={11} className="text-slate-400" />{caption.town}</span>}
              {caption.phone && <span className="inline-flex items-center gap-1 tabular-nums"><Phone size={11} className="text-slate-400" />{caption.phone}</span>}
            </div>
          )}
          <div className="mt-1 empty:hidden"><CustomerStatChips stats={stats?.get(selected.id)} focus={focus} /></div>
        </div>
        {!disabled && (
          <button type="button" onClick={() => { setEditing(true); setOpen(true); }} className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50">
            <ArrowRightLeft size={13} /> Αλλαγή
          </button>
        )}
      </div>
    );
  }

  let position = -1;
  return (
    <div ref={anchorRef} className="relative">
      <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        value={query}
        disabled={disabled}
        autoFocus={autoFocus}
        autoComplete="off"
        spellCheck={false}
        role="combobox"
        aria-label="Πελάτης"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        onChange={(event) => { setQuery(event.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        className="w-full rounded-2xl border border-slate-200 bg-white py-3 pl-10 pr-3 text-sm font-bold text-slate-900 outline-hidden transition placeholder:font-medium placeholder:text-slate-400 focus:border-slate-900 focus:ring-4 focus:ring-slate-900/5 disabled:bg-slate-50 disabled:text-slate-500"
      />
      <AnchoredPopover anchorRef={anchorRef} popoverRef={popoverRef} id={listId} open={open && !disabled}>
        {flat.length === 0 ? (
          <div className="flex items-center gap-2 px-3 py-4 text-xs font-medium text-slate-500">
            <UserRound size={16} className="text-slate-300" /> Δεν βρέθηκε πελάτης.
          </div>
        ) : sections.map((section) => (
          <div key={section.title || 'results'}>
            {section.title && <div className="px-2.5 pb-1 pt-2 text-[10px] font-black uppercase tracking-widest text-slate-400">{section.title}</div>}
            {section.customers.map((customer) => {
              position += 1;
              const own = position;
              const highlighted = own === active;
              const caption = customerCaption(customer);
              return (
                <button
                  key={customer.id}
                  type="button"
                  role="option"
                  data-index={own}
                  aria-selected={highlighted}
                  onMouseEnter={() => setActive(own)}
                  onClick={() => choose(customer)}
                  className={`flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition ${highlighted ? 'bg-slate-100' : 'hover:bg-slate-50'}`}
                >
                  <CustomerAvatar name={customer.full_name} seed={customer.id} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900"><Highlight text={customer.full_name} query={query} /></span>
                    {(caption.town || caption.phone || customer.vat_number) && (
                      <span className="block truncate text-[11px] text-slate-500">
                        {[caption.town, caption.phone, customer.vat_number ? `ΑΦΜ ${customer.vat_number}` : ''].filter(Boolean).map((part, partIndex) => (
                          <React.Fragment key={part}>{partIndex > 0 && ' · '}<Highlight text={part} query={query} /></React.Fragment>
                        ))}
                      </span>
                    )}
                    <span className="mt-0.5 block empty:hidden"><CustomerStatChips stats={stats?.get(customer.id)} focus={focus} /></span>
                  </span>
                  {customer.id === value ? <Check size={16} className="shrink-0 text-emerald-600" /> : highlighted ? <CornerDownLeft size={14} className="shrink-0 text-slate-400" /> : null}
                </button>
              );
            })}
          </div>
        ))}
      </AnchoredPopover>
    </div>
  );
}
