import Spinner from '../../ui/Spinner';
import React, { useState } from 'react';
import { AlertTriangle, ArrowRight, Building2, ChevronRight, FileCheck2, UserRound, type LucideIcon } from 'lucide-react';
import type { Customer, LegalDocument, Order, Supplier } from '../../../types';
import type { LegalLineSourceOption, LegalOrderPickerRow } from '../../../utils/legalOrderSources';
import { getLegalDocumentDisplayNumber } from '../../../utils/legalDocuments';
import { formatOrderId } from '../../../utils/orderUtils';
import { formatNumber } from '../../../utils/numberFormat';
import { SegmentedControl } from '../../ui/kit';
import OrderPicker from './OrderPicker';
import { CounterpartPicker, type CounterpartChoice } from './PickerModal';
import { InfoTip, Notice, SelectInput } from './ui';

export type CreationSourceChoice = 'order' | CounterpartChoice['kind'];

interface TypeItem<T extends string> { id: T; label: string; short: string; code: string; icon: LucideIcon; help: string }

interface Props<T extends string> {
  types: ReadonlyArray<TypeItem<T>>;
  type: T;
  onType: (type: T) => void;
  source: CreationSourceChoice;
  onSource: (source: CreationSourceChoice) => void;
  allowSupplier: boolean;

  orderRows: LegalOrderPickerRow[];
  documentsByOrder: Map<string, LegalDocument[]>;
  loadingOrders: boolean;
  order: Order | null;
  orderRow: LegalOrderPickerRow | null;
  /** ΑΦΜ από την καρτέλα του πελάτη της παραγγελίας. */
  orderVat?: string | null;
  onOrder: (orderId: string) => void;
  lineSources: LegalLineSourceOption[];
  lineSource: string;
  onLineSource: (value: string) => void;
  /** Δελτίο αποστολής: ταξιδεύει χωρίς αξίες. */
  withoutValue?: boolean;
  /** Ο συντελεστής με τον οποίο θα βγει το παραστατικό. */
  documentVatRate?: number;

  customers: Customer[];
  suppliers: Supplier[];
  counterpart: CounterpartChoice | null;
  counterpartLabel: { name: string; detail: string } | null;
  onCounterpart: (choice: CounterpartChoice | null) => void;

  statusLabel: Record<string, string>;
  environment: React.ReactNode;
  canStart: boolean;
  /** Το πάτημα έγινε και το παραστατικό ετοιμάζεται. */
  starting?: boolean;
  onStart: () => void;
  /** Κάτω από το χαρτί: πρόχειρα που περιμένουν. */
  drafts?: React.ReactNode;
}

const PREVIEW_LINES = 6;
const percent = (rate: number) => `${formatNumber(Math.round(rate * 1000) / 10)}%`;
const money = (value: number) => value.toLocaleString('el-GR', { style: 'currency', currency: 'EUR' });

/** Πρώτα το είδος, μετά η πηγή· δεξιά φαίνεται το χαρτί που θα βγει από αυτές τις επιλογές. */
export default function CreationSetup<T extends string>(props: Props<T>) {
  const { types, type, onType, source, onSource, allowSupplier, order, orderRow, lineSources, lineSource, counterpartLabel } = props;
  const [query, setQuery] = useState('');
  const selectedType = types.find((item) => item.id === type) || types[0];
  const picked = source === 'order' ? Boolean(order) : Boolean(counterpartLabel);
  const existing = order ? props.documentsByOrder.get(order.id) || [] : [];
  const selectedSource = lineSources.find((option) => option.value === lineSource);
  const orderVatRate = order?.vat_rate ?? 0.24;
  const vatDiffers = Boolean(order) && props.documentVatRate !== undefined && Math.abs(props.documentVatRate - orderVatRate) > 0.0001;
  const items = (order?.items || []).filter((item) => item.fulfillment_mode !== 'consignment');
  const groups = [
    { label: 'Παραγγελία', options: lineSources.filter((option) => option.group === 'base') },
    { label: 'Μερικές αποστολές', options: lineSources.filter((option) => option.group === 'shipment') },
  ].filter((group) => group.options.length > 0);

  return (
    <div className="space-y-5">
      <div role="group" aria-label="Είδος παραστατικού" className="ilios-no-scrollbar flex gap-2 max-md:-mx-4 max-md:overflow-x-auto max-md:px-4 md:grid md:grid-cols-3 xl:grid-cols-5">
        {types.map((item) => {
          const Icon = item.icon;
          const active = item.id === type;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={active}
              onClick={() => onType(item.id)}
              className={`flex shrink-0 items-center gap-2.5 rounded-2xl border px-3.5 py-2.5 text-left transition-colors max-md:min-h-11 md:min-h-16 md:gap-3 ${active ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white hover:border-slate-400'}`}
            >
              <Icon size={20} className={`shrink-0 ${active ? 'text-laurel-700' : 'text-slate-500'}`} aria-hidden />
              <span className="min-w-0">
                <span className={`block text-sm font-semibold leading-tight ${active ? '' : 'text-slate-900'}`}>{item.label}</span>
                <span className={`mt-0.5 hidden text-xs leading-tight md:block ${active ? 'text-laurel-700' : 'text-slate-500'}`}>{item.short}</span>
              </span>
            </button>
          );
        })}
      </div>
      <p className="-mt-3 text-sm text-slate-500 md:hidden">{selectedType.short}</p>

      <div className="grid gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_24rem] min-[1100px]:items-start 2xl:gap-8">
        <section aria-label="Από πού θα προέλθουν τα στοιχεία" className={`min-w-0 space-y-3 ${picked ? 'max-[1099px]:hidden' : ''}`}>
          <SegmentedControl<CreationSourceChoice>
            label="Από πού θα προέλθουν τα στοιχεία"
            value={source}
            onChange={(value) => { setQuery(''); onSource(value); }}
            options={[
              { value: 'order', label: 'Παραγγελία', icon: FileCheck2 },
              { value: 'customer', label: 'Πελάτης', icon: UserRound },
              ...(allowSupplier ? [{ value: 'supplier' as const, label: 'Συνεργάτης', icon: Building2 }] : []),
            ]}
          />
          {source === 'order' ? (
            <OrderPicker rows={props.orderRows} selectedId={order?.id || ''} loading={props.loadingOrders} documentsByOrder={props.documentsByOrder} query={query} onQuery={setQuery} onSelect={props.onOrder} />
          ) : (
            <CounterpartPicker key={source} kind={source} customers={props.customers} suppliers={props.suppliers} selected={props.counterpart} query={query} onQuery={setQuery} onSelect={props.onCounterpart} />
          )}
        </section>

        <aside className="min-w-0 space-y-4 min-[1100px]:sticky min-[1100px]:top-4">
          {/* Το χαρτί: δείχνει μόνο ό,τι είναι ήδη γνωστό, χωρίς ποσά που δεν έχουν υπολογιστεί. */}
          <section aria-label="Προεπισκόπηση" className="rounded-lg border border-slate-200 bg-white shadow-[0_1px_2px_rgb(0_0_0/0.05),0_12px_32px_-16px_rgb(0_0_0/0.22)]">
            <header className="flex items-start justify-between gap-3 px-6 pt-6">
              <div className="min-w-0">
                <h3 className="text-lg font-semibold leading-snug text-slate-900">{selectedType.label}</h3>
                <p className="mt-0.5 flex items-center gap-1 text-xs text-slate-500"><span className="font-mono">{selectedType.code}</span>{selectedType.help ? <InfoTip text={selectedType.help} /> : null}</p>
              </div>
              {props.environment}
            </header>

            <div className="mx-6 mt-5 border-t border-slate-200 pt-4">
              <p className="text-xs text-slate-500">Προς</p>
              {source === 'order' ? (
                order ? (
                  <>
                    <p className="mt-0.5 text-base font-semibold leading-snug text-slate-900">{order.customer_name || 'Χωρίς πελάτη'}</p>
                    <p className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                      {props.orderVat ? <span>ΑΦΜ {props.orderVat}</span> : <span className="font-semibold text-amber-800">Χωρίς ΑΦΜ στην καρτέλα</span>}
                      <span className="font-mono">#{formatOrderId(order.id)}</span>
                      <span>{new Date(order.created_at).toLocaleDateString('el-GR')}</span>
                    </p>
                  </>
                ) : <BlankLines hint="Διαλέξτε μια παραγγελία" />
              ) : counterpartLabel ? (
                <>
                  <p className="mt-0.5 text-base font-semibold leading-snug text-slate-900">{counterpartLabel.name}</p>
                  <p className="mt-0.5 text-xs text-slate-500">{counterpartLabel.detail}</p>
                </>
              ) : <BlankLines hint="Προαιρετικό τώρα· ορίζεται και μέσα στο παραστατικό" />}
            </div>

            <div className="mx-6 mt-4 border-t border-slate-200 py-4">
              {source === 'order' && order ? (
                <>
                  {lineSources.length > 1 && (
                    <div className="mb-3">
                      <SelectInput label="Ποια είδη θα συμπεριληφθούν;" value={lineSource} onChange={props.onLineSource} help="Ολόκληρη η παραγγελία, μόνο τα υπόλοιπα είδη ή μια συγκεκριμένη μερική αποστολή (ΔΑ).">
                        {groups.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.options.map((option) => <option key={option.value || 'full'} value={option.value}>{option.label}</option>)}
                          </optgroup>
                        ))}
                      </SelectInput>
                    </div>
                  )}
                  {lineSource ? (
                    <p className="text-sm text-slate-600">{selectedSource?.description || selectedSource?.label}</p>
                  ) : items.length > 0 ? (
                    <ul className="space-y-1.5 text-sm">
                      {items.slice(0, PREVIEW_LINES).map((item, index) => (
                        <li key={item.line_id || index} className="flex items-baseline justify-between gap-3">
                          <span className="min-w-0 truncate font-mono text-xs font-semibold text-slate-800">{item.sku}{item.variant_suffix}</span>
                          <span className="shrink-0 tabular-nums text-slate-600">{formatNumber(item.quantity)} × {money(item.price_at_order)}</span>
                        </li>
                      ))}
                      {items.length > PREVIEW_LINES && <li className="text-xs text-slate-500">και {formatNumber(items.length - PREVIEW_LINES)} ακόμη</li>}
                    </ul>
                  ) : <p className="text-sm text-slate-500">Τα είδη συμπληρώνονται από την παραγγελία.</p>}
                </>
              ) : source === 'order' ? <BlankLines rows={3} /> : <p className="text-sm text-slate-500">Οι γραμμές συμπληρώνονται στο επόμενο βήμα.</p>}
            </div>

            {source === 'order' && orderRow && selectedSource && !props.withoutValue && (
              <div className="mx-6 border-t border-slate-900 py-3.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-sm text-slate-600">Σύνολο με ΦΠΑ</span>
                  <span className="text-xl font-semibold tabular-nums text-slate-900">{money(selectedSource.total)}</span>
                </div>
                {vatDiffers ? (
                  <p className="mt-1.5 text-xs leading-relaxed text-amber-800">
                    Η παραγγελία έχει ΦΠΑ {percent(orderVatRate)}, η καρτέλα του πελάτη {percent(props.documentVatRate!)}. Το παραστατικό θα βγει με {percent(props.documentVatRate!)}.
                  </p>
                ) : !lineSource && Math.abs(selectedSource.total - orderRow.billableTotal) >= 0.005 && (
                  <p className="mt-1.5 text-xs leading-relaxed text-slate-500">
                    Στην παραγγελία {money(orderRow.billableTotal)}. Στο παραστατικό ο ΦΠΑ στρογγυλοποιείται ανά γραμμή.
                  </p>
                )}
              </div>
            )}

            {(orderRow?.hint || existing.length > 0) && source === 'order' && (
              <div className="space-y-2 px-4 pb-1">
                {orderRow?.hint && (
                  <div className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${orderRow.selectable ? 'bg-sky-50 text-sky-900' : 'bg-amber-50 text-amber-900'}`}>
                    {orderRow.hint}
                    {!orderRow.selectable && orderRow.redirectOrderId ? (
                      <button type="button" onClick={() => props.onOrder(orderRow.redirectOrderId!)} className="mt-2 flex min-h-8 items-center gap-1 rounded-lg border border-amber-300 bg-white px-2.5 font-semibold transition-colors hover:bg-amber-100">
                        Μετάβαση στη #{formatOrderId(orderRow.redirectOrderId)} <ChevronRight size={12} aria-hidden />
                      </button>
                    ) : null}
                  </div>
                )}
                {existing.length > 0 && (
                  <Notice tone="amber" icon={AlertTriangle} title="Η παραγγελία έχει ήδη παραστατικό">
                    {existing.map((document) => `${getLegalDocumentDisplayNumber(document)} (${props.statusLabel[document.status]})`).join(', ')}. Συνεχίστε μόνο για διαφορετικά είδη.
                  </Notice>
                )}
              </div>
            )}

            <footer className="space-y-2.5 p-4">
              <button
                type="button"
                onClick={props.onStart}
                disabled={!props.canStart || props.starting}
                aria-busy={props.starting || undefined}
                className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-laurel-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-laurel-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {props.loadingOrders || props.starting ? <Spinner size={16} /> : null} {props.starting ? 'Ετοιμάζεται…' : source === 'order' ? 'Σύνθεση' : 'Έναρξη καταχώρισης'} <ArrowRight size={16} aria-hidden />
              </button>
              {picked && (
                <button type="button" onClick={() => (source === 'order' ? props.onOrder('') : props.onCounterpart(null))} className="min-h-11 w-full rounded-xl text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 min-[1100px]:min-h-9">
                  {source === 'order' ? 'Άλλη παραγγελία' : 'Χωρίς αντισυμβαλλόμενο'}
                </button>
              )}
              <p className="text-center text-xs text-slate-500">Ανοίγει πρόχειρο. Τίποτα δεν εκδίδεται πριν από τον τελικό έλεγχο.</p>
            </footer>
          </section>
          {props.drafts}
        </aside>
      </div>
    </div>
  );
}

function BlankLines({ hint, rows = 1 }: { hint?: string; rows?: number }) {
  return (
    <div className="space-y-2.5 pt-1.5">
      {Array.from({ length: rows }, (_, index) => <span key={index} className="block h-2.5 rounded-full bg-slate-100" style={{ width: `${82 - index * 17}%` }} aria-hidden />)}
      {hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}
