import { skuTraitTest } from '../../utils/skuTraits';
import { customerPhones } from '../../features/customers/customerPhones';
import { formatNumber } from '../../utils/numberFormat';
import React, { useMemo, useState } from 'react';
import { Mail, Pencil, Phone, Search, ShoppingBag, Star } from 'lucide-react';
import { Customer, Order, OrderStatus } from '../../types';
import { CustomerCategorySummary, RegionPill } from '../customers/customerUi';
import { composeBranchAddress, customerBranches, formatDaysAgo, isDomesticCountry, normalizeCountry, resolveBranchLocation, summarizeCustomerOrders } from '../../features/customers/customerLocation';
import { countryDisplayName } from '../../features/customers/greekRegions';
import { formatCurrency } from '../../utils/pricingEngine';
import { getSpecialCreationDisplayNote } from '../../utils/specialCreationSku';
import { getOrderStatusClasses, getOrderStatusLabel } from '../../features/orders/statusPresentation';
import CustomerAssortmentPanel from '../customers/CustomerAssortmentPanel';
import { INTERNAL_CUSTOMER_ID, isSystemCustomerId } from '../../utils/retailConstants';
import { CustomerProfileSummary, CustomerSocialsPane } from '../customers/customerProfileUi';
import EmptyState from '../ui/EmptyState';
import { IconButton, MetricStrip, PageTabs, SearchField, type Choice } from '../ui/kit';
import MobileSheet from './MobileSheet';

type DetailTab = 'overview' | 'assortment' | 'orders';

interface Props {
  customer: Customer;
  orders: Order[];
  onClose: () => void;
  onEdit: () => void;
}

const TABS: Array<Choice<DetailTab>> = [
  { value: 'overview', label: 'Επισκόπηση' },
  { value: 'assortment', label: 'Γκάμα & Περιοχή' },
  { value: 'orders', label: 'Παραγγελίες' },
];

const telHref = (number: string) => `tel:${number.replace(/\([^)]*\)/g, '').replace(/[^+\d]/g, '')}`;

const ACTION_LINK = 'flex h-11 min-w-0 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 transition-colors active:bg-slate-100';

function InfoRow({ label, children, mono = false }: { label: string; children?: React.ReactNode; mono?: boolean }) {
  return (
    <div className="py-2">
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className={`wrap-break-word text-sm font-medium ${children ? 'text-slate-900' : 'text-slate-400'} ${mono ? 'font-mono' : ''}`}>{children || '—'}</dd>
    </div>
  );
}

/** A number, or several separated by « / », each one tap away from a call. */
function PhoneLinks({ value }: { value: string }) {
  return (
    <span className="flex flex-wrap gap-x-4">
      {value.split(' / ').map(number => (
        <a key={number} href={telHref(number)} className="inline-flex min-h-11 items-center tabular-nums underline decoration-slate-300 underline-offset-4">{number}</a>
      ))}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-t border-slate-200 pt-5">
      <h3 className="mb-1 text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}

const normalize = (value: string) => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

export default function MobileCustomerDetails({ customer, orders, onClose, onEdit }: Props) {
  const isSystemAccount = isSystemCustomerId(customer.id);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [orderQuery, setOrderQuery] = useState('');
  const summary = useMemo(() => summarizeCustomerOrders(orders.filter(order => order.customer_id === customer.id)), [orders, customer.id]);
  const customerOrders = useMemo(() => orders
    .filter(order => order.status !== OrderStatus.Cancelled && (order.customer_id === customer.id || order.customer_name === customer.full_name))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()), [customer, orders]);
  const filteredOrders = useMemo(() => {
    const query = normalize(orderQuery.trim());
    if (!query) return customerOrders;
    const hasTraits = skuTraitTest(orderQuery);
    if (hasTraits) return customerOrders.filter(order => order.items.some(item => hasTraits({ sku: item.sku, suffix: item.variant_suffix, product: item.product_details })));
    return customerOrders.filter(order => normalize([
      order.id,
      new Date(order.created_at).toLocaleDateString('el-GR'),
      ...order.items.flatMap(item => [item.sku, item.variant_suffix || '', item.product_details?.category || '', item.notes || '']),
    ].join(' ')).includes(query));
  }, [customerOrders, orderQuery]);
  const totalNet = customerOrders.reduce((sum, order) => sum + order.total_price / (1 + (order.vat_rate ?? 0.24)), 0);
  const latestOrder = customerOrders[0];
  const branches = customerBranches(customer);
  const phones = customerPhones(customer);
  const isDomestic = isDomesticCountry(customer.country);
  const callNumber = (phones.mobile_phone || phones.landline_phone || phones.phone_unclassified || '').split(' / ')[0];
  const daysSinceLast = latestOrder ? Math.max(0, Math.floor((Date.now() - new Date(latestOrder.created_at).getTime()) / 86_400_000)) : null;

  return (
    <MobileSheet
      tall
      title={customer.full_name}
      description={customer.customer_code ? <span className="font-mono text-xs">Κωδικός {customer.customer_code}</span> : undefined}
      actions={isSystemAccount ? undefined : <IconButton icon={Pencil} size="lg" label="Επεξεργασία πελάτη" onClick={onEdit} />}
      onClose={onClose}
      bodyClassName="p-4"
      toolbar={(
        <PageTabs<DetailTab>
          label="Καρτέλα πελάτη"
          className="shrink-0 px-4 [&>button]:h-12"
          value={tab}
          onChange={setTab}
          options={TABS.map(option => (option.value === 'orders' ? { ...option, count: customerOrders.length } : option))}
        />
      )}
    >
      {tab === 'overview' && (
        <div className="space-y-5">
          {(callNumber || customer.email) && (
            <div className="flex gap-2">
              {callNumber && <a href={telHref(callNumber)} className={ACTION_LINK}><Phone size={17} aria-hidden /> Κλήση</a>}
              {customer.email && <a href={`mailto:${customer.email}`} className={ACTION_LINK}><Mail size={17} aria-hidden /> Email</a>}
            </div>
          )}
          {customer.id === INTERNAL_CUSTOMER_ID && (
            <p className="text-sm leading-relaxed text-slate-600">
              <b className="font-semibold text-slate-900">Εσωτερικές παραγγελίες.</b> Για δικό μας απόθεμα· δεν μετράνε σε πωλήσεις, στατιστικά, προμήθειες, χάρτη ή παραστατικά.
            </p>
          )}
          <MetricStrip label="Σύνοψη πελάτη" items={[
            { id: 'net', label: 'Καθαρή αξία', value: formatCurrency(totalNet) },
            { id: 'orders', label: 'Παραγγελίες', value: formatNumber(customerOrders.length) },
            { id: 'average', label: 'Μέση αξία', value: formatCurrency(customerOrders.length ? totalNet / customerOrders.length : 0) },
            { id: 'last', label: 'Τελευταία', value: latestOrder ? new Date(latestOrder.created_at).toLocaleDateString('el-GR') : '—', hint: latestOrder ? formatDaysAgo(daysSinceLast) : undefined },
          ]} />
          <CustomerCategorySummary summary={summary} plain />
          {customer.notes && (
            <Section title="Σημειώσεις">
              <p className="mt-1 whitespace-pre-wrap wrap-break-word text-sm leading-relaxed text-slate-800">{customer.notes}</p>
            </Section>
          )}
          <Section title="Στοιχεία επικοινωνίας και τιμολόγησης">
            <dl className="divide-y divide-slate-100">
              <InfoRow label="Κινητό">{phones.mobile_phone && <PhoneLinks value={phones.mobile_phone} />}</InfoRow>
              <InfoRow label="Σταθερό">{phones.landline_phone && <PhoneLinks value={phones.landline_phone} />}</InfoRow>
              {phones.phone_unclassified && <InfoRow label="Τηλέφωνο προς έλεγχο"><PhoneLinks value={phones.phone_unclassified} /></InfoRow>}
              <InfoRow label="Email">{customer.email}</InfoRow>
              <InfoRow label={isDomestic ? 'Φορολογική έδρα' : `Φορολογική έδρα · ${countryDisplayName(normalizeCountry(customer.country))}`}>{customer.address}</InfoRow>
              <InfoRow label={isDomestic ? 'ΑΦΜ' : 'VAT / Tax ID'} mono>{customer.vat_number}</InfoRow>
              <InfoRow label="Επάγγελμα">{customer.profession}</InfoRow>
              <InfoRow label="ΔΟΥ">{customer.tax_office}</InfoRow>
            </dl>
          </Section>
          {branches.length > 0 && (
            <Section title={`Καταστήματα (${branches.length})`}>
              <ul className="divide-y divide-slate-100">
                {branches.map(branch => (
                  <li key={branch.id} className="flex items-center gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-slate-900">
                        {branch.label}
                        {branch.is_primary && <span className="inline-flex items-center gap-1 text-xs font-medium text-laurel-700"><Star size={12} className="fill-laurel-500 text-laurel-500" aria-hidden /> Κύριο</span>}
                      </p>
                      {composeBranchAddress(branch) && <p className="text-sm text-slate-700">{composeBranchAddress(branch)}</p>}
                      <RegionPill location={resolveBranchLocation(customer, branch)} />
                      {branch.phone && <p className="text-xs tabular-nums text-slate-600">{branch.phone}</p>}
                    </div>
                    {branch.phone && (
                      <a href={`tel:${branch.phone}`} aria-label={`Κλήση: ${branch.label}`} className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-slate-600 active:bg-slate-100"><Phone size={18} aria-hidden /></a>
                    )}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <CustomerProfileSummary customer={customer} />
          {!isSystemAccount && <CustomerSocialsPane customer={customer} onEdit={onEdit} />}
        </div>
      )}

      {tab === 'assortment' && <CustomerAssortmentPanel customer={customer} compact onOpenOrders={query => { setOrderQuery(query || ''); setTab('orders'); }} />}

      {tab === 'orders' && (
        <div className="-mt-4">
          <div className="sticky top-0 z-10 -mx-4 border-b border-slate-200 bg-white px-4 pb-2 pt-4">
            <SearchField skuAware size="lg" label="Αναζήτηση παραγγελίας" placeholder="Κωδικός, ημερομηνία, SKU…" value={orderQuery} onChange={setOrderQuery} />
            {orderQuery.trim() && <p className="mt-2 text-xs tabular-nums text-slate-500" role="status">{formatNumber(filteredOrders.length)} από {formatNumber(customerOrders.length)} παραγγελίες</p>}
          </div>
          {filteredOrders.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {filteredOrders.map(order => (
                <li key={order.id} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="break-all font-mono text-sm font-semibold text-slate-900">{order.id}</p>
                      <p className="mt-0.5 text-xs tabular-nums text-slate-500">{new Date(order.created_at).toLocaleDateString('el-GR')} · {formatNumber(order.items.reduce((sum, item) => sum + item.quantity, 0))} τεμ.</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className="text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(order.total_price / (1 + (order.vat_rate ?? 0.24)))}</span>
                      <span className={`inline-flex h-6 items-center whitespace-nowrap rounded-md border px-2 text-xs font-semibold ${getOrderStatusClasses(order.status)}`}>{getOrderStatusLabel(order.status)}</span>
                    </div>
                  </div>
                  <p className="mt-1.5 wrap-break-word font-mono text-xs leading-relaxed text-slate-600">
                    {order.items.slice(0, 4).map(item => {
                      const spNote = getSpecialCreationDisplayNote(item.sku, item.notes);
                      return `${item.sku}${spNote ? ` — ${spNote}` : ''}`;
                    }).join(' · ')}
                    {order.items.length > 4 && ` +${formatNumber(order.items.length - 4)}`}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState variant="plain" icon={customerOrders.length ? Search : ShoppingBag} title={customerOrders.length ? 'Δεν βρέθηκαν παραγγελίες.' : 'Δεν υπάρχουν παραγγελίες ακόμα.'} />
          )}
        </div>
      )}
    </MobileSheet>
  );
}
