import CustomerPhoneDisplay from './CustomerPhoneDisplay';
import React from 'react';
import { ChevronRight, Globe2, Mail, MapPinned, Store, Warehouse } from 'lucide-react';
import { INTERNAL_CUSTOMER_ID } from '../../utils/retailConstants';
import { formatDaysAgo, isDomesticCountry, type CustomerDirectoryEntry } from '../../features/customers/customerLocation';
import { formatCount, formatCurrency } from '../../utils/numberFormat';
import { IconButton } from '../ui/kit';
import { ActivityBadge, CustomerAvatar, RegionPill } from './customerUi';
import { SocialIconRow } from './customerProfileUi';

interface CustomerCardProps {
  entry: CustomerDirectoryEntry;
  onOpen: () => void;
  onShowOnMap?: () => void;
  /** Extra chips (purchase-filter match, territory overlap). */
  insight?: React.ReactNode;
}

const YEAR_HINT = 'Χωρίς ΦΠΑ, από 1 Ιανουαρίου έως σήμερα';

export default function CustomerCard({ entry, onOpen, onShowOnMap, insight }: CustomerCardProps) {
  const { customer, location } = entry;
  const shopCount = entry.places.filter(p => p.kind === 'branch').length;
  const lastOrderTitle = entry.lastOrderAt
    ? `${new Date(entry.lastOrderAt).toLocaleDateString('el-GR')} · ${formatCount(entry.orderCount, 'παραγγελία', 'παραγγελίες')} συνολικά`
    : undefined;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onOpen(); } }}
      className="flex h-full cursor-pointer flex-col rounded-2xl border border-slate-200 bg-white p-3.5 outline-hidden transition-colors hover:border-slate-400 focus-visible:border-laurel-500 focus-visible:ring-3 focus-visible:ring-laurel-500/20"
    >
      <div className="flex items-start gap-3">
        <CustomerAvatar name={customer.full_name} seed={customer.id} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 text-sm font-semibold leading-snug text-slate-900" title={customer.full_name}>
              {customer.full_name}
            </h3>
            {customer.customer_code && <span className="shrink-0 font-mono text-xs leading-snug text-slate-400">#{customer.customer_code}</span>}
          </div>
          {customer.profession ? (
            <p className="mt-0.5 truncate text-xs text-slate-500" title={customer.profession}>{customer.profession}</p>
          ) : customer.vat_number ? (
            <p className="mt-0.5 text-xs text-slate-500">ΑΦΜ <span className="font-mono">{customer.vat_number}</span></p>
          ) : null}
        </div>
      </div>

      <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <ActivityBadge activity={entry.activity} tier={entry.tier} />
        <RegionPill location={location} />
        {shopCount > 1 && (
          <span className="inline-flex items-center gap-1 text-xs text-slate-500" title={entry.places.map(p => p.label).join(' · ')}>
            <Store size={12} className="shrink-0 text-slate-400" /> {shopCount} καταστήματα
          </span>
        )}
        {!isDomesticCountry(entry.fiscalLocation.countryCode) && (
          <span className="inline-flex items-center gap-1 text-xs text-slate-500">
            <Globe2 size={12} className="shrink-0 text-slate-400" /> Εξωτερικό
          </span>
        )}
        {insight}
      </div>

      <div className="mt-auto pt-3">
        {/* Someone who never ordered has no sales to show: the state above already says it. */}
        {entry.orderCount > 0 && <dl className="flex items-end justify-between gap-3">
          <div className="min-w-0" title={YEAR_HINT}>
            <dt className="text-xs text-slate-500">Τζίρος φέτος</dt>
            <dd className={`mt-0.5 truncate text-base font-semibold tabular-nums ${entry.yearRevenue ? 'text-slate-900' : 'text-slate-400'}`}>{formatCurrency(entry.yearRevenue)}</dd>
          </div>
          <div className="shrink-0 text-right" title={lastOrderTitle}>
            <dt className="text-xs text-slate-500">Τελευταία παραγγελία</dt>
            <dd className="mt-0.5 text-sm font-medium text-slate-700">{formatDaysAgo(entry.daysSinceLastOrder)}</dd>
          </div>
        </dl>}

        <div className="-mb-1.5 -mr-1.5 mt-2.5 flex min-h-10 items-center gap-0.5 border-t border-slate-100 pt-1.5">
          <CustomerPhoneDisplay customer={customer} compact />
          <span className="flex-1" />
          <SocialIconRow customer={customer} max={3} quiet />
          {customer.email && (
            <a
              href={`mailto:${customer.email}`}
              onClick={e => e.stopPropagation()}
              aria-label={`Email: ${customer.email}`}
              title={customer.email}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              <Mail size={16} />
            </a>
          )}
          {onShowOnMap && (
            <IconButton
              icon={MapPinned}
              size="sm"
              label={location.coords ? 'Στον χάρτη' : 'Χωρίς τοποθεσία'}
              disabled={!entry.places.some(p => p.location.coords)}
              onClick={e => { e.stopPropagation(); onShowOnMap(); }}
            />
          )}
        </div>
      </div>
    </div>
  );
}

/** Λιανική / Εσωτερική παραγγελία: one line each, on the page background, so they never read as customers. */
export function SystemCustomerCard({ entry, onOpen }: { entry: CustomerDirectoryEntry; onOpen: () => void }) {
  const internal = entry.customer.id === INTERNAL_CUSTOMER_ID;
  const Icon = internal ? Warehouse : Store;
  return (
    <button
      type="button"
      onClick={onOpen}
      title={internal
        ? 'Παραγγελίες για δικό μας απόθεμα. Δεν μετράνε σε πωλήσεις, στατιστικά, προμήθειες ή χάρτη.'
        : 'Συλλογικός πελάτης για πωλήσεις λιανικής. Δεν εμφανίζεται στον χάρτη.'}
      className="flex w-full min-w-0 items-center gap-3 rounded-2xl border border-slate-200 bg-slate-100 px-4 py-2.5 text-left transition-colors hover:border-slate-400"
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-700 text-white"><Icon size={17} aria-hidden /></span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-slate-900">{entry.customer.full_name}</span>
          <span className="shrink-0 text-xs text-slate-500">Σύστημα</span>
        </span>
        <span className="mt-0.5 block truncate text-xs text-slate-500">
          {formatCount(entry.orderCount, 'παραγγελία', 'παραγγελίες')}{entry.daysSinceLastOrder === null ? '' : ` · τελευταία ${formatDaysAgo(entry.daysSinceLastOrder).toLocaleLowerCase('el-GR')}`}
        </span>
      </span>
      <span className="shrink-0 text-right" title={internal ? 'Ενδεικτική αξία καταλόγου, όχι πωλήσεις' : YEAR_HINT}>
        <span className="block text-xs text-slate-500">{internal ? 'Αξία φέτος' : 'Τζίρος φέτος'}</span>
        <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(entry.yearRevenue)}</span>
      </span>
      <ChevronRight size={16} className="shrink-0 text-slate-400" aria-hidden />
    </button>
  );
}
