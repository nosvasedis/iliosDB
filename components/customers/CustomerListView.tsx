import CustomerPhoneDisplay from './CustomerPhoneDisplay';
import React from 'react';
import { ArrowDown, ArrowUp, MapPinned } from 'lucide-react';
import {
  formatDaysAgo,
  type CustomerDirectoryEntry,
  type CustomerSortKey,
  type SortDirection,
} from '../../features/customers/customerLocation';
import { formatCurrency } from '../../utils/numberFormat';
import { IconButton, TABLE_HEAD, TABLE_NUMBER, TABLE_ROW } from '../ui/kit';
import { ActivityBadge, CustomerAvatar, RegionPill } from './customerUi';

interface Props {
  entries: CustomerDirectoryEntry[];
  sortKey: CustomerSortKey;
  sortDir: SortDirection;
  onSort: (key: CustomerSortKey) => void;
  onOpen: (entry: CustomerDirectoryEntry) => void;
  onShowOnMap: (entry: CustomerDirectoryEntry) => void;
  /** Extra chips under the name (purchase-filter match, territory overlap). */
  renderInsight?: (entry: CustomerDirectoryEntry) => React.ReactNode;
}

function SortHeader({ label, k, sortKey, sortDir, onSort, align = 'left', className = '' }: {
  label: string; k: CustomerSortKey; sortKey: CustomerSortKey; sortDir: SortDirection;
  onSort: (key: CustomerSortKey) => void; align?: 'left' | 'right'; className?: string;
}) {
  const active = sortKey === k;
  return (
    <th scope="col" aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined} className={`px-3 py-1 ${align === 'right' ? 'text-right' : 'text-left'} ${className}`}>
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`inline-flex h-8 items-center gap-1 whitespace-nowrap font-semibold transition-colors ${active ? 'text-slate-900' : 'text-slate-500 hover:text-slate-900'}`}
      >
        {label}
        {active && (sortDir === 'asc' ? <ArrowUp size={13} className="text-laurel-600" /> : <ArrowDown size={13} className="text-laurel-600" />)}
      </button>
    </th>
  );
}

// Columns follow the width of the table itself: the docked regions panel can narrow it.
export default function CustomerListView({ entries, sortKey, sortDir, onSort, onOpen, onShowOnMap, renderInsight }: Props) {
  const headerProps = { sortKey, sortDir, onSort };
  return (
    <div className="@container">
      <div className="overflow-clip rounded-2xl border border-slate-200 bg-white">
        <table className="w-full table-fixed text-sm">
          <thead className={`sticky top-0 z-10 ${TABLE_HEAD}`}>
            <tr>
              <SortHeader label="Πελάτης" k="name" className="pl-4" {...headerProps} />
              <th scope="col" className="hidden w-40 px-3 py-1 @5xl:table-cell">Κατάσταση</th>
              <SortHeader label="Περιοχή" k="region" className="hidden w-40 @4xl:table-cell" {...headerProps} />
              <th scope="col" className="hidden w-28 px-3 py-1 @6xl:table-cell">Τηλέφωνο</th>
              <SortHeader label="Παραγγ." k="orders" align="right" className="hidden w-24 @xl:table-cell" {...headerProps} />
              <SortHeader label="Τζίρος φέτος" k="revenue" align="right" className="w-32" {...headerProps} />
              <SortHeader label="Τελευταία" k="recent" align="right" className="hidden w-32 @2xl:table-cell" {...headerProps} />
              <th scope="col" className="w-12 px-2 py-1"><span className="sr-only">Χάρτης</span></th>
            </tr>
          </thead>
          <tbody>
            {entries.map(entry => {
              const { customer, location } = entry;
              return (
                <tr key={customer.id} onClick={() => onOpen(entry)} className={`cursor-pointer ${TABLE_ROW}`}>
                  <td className="py-2 pl-4 pr-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <CustomerAvatar name={customer.full_name} seed={customer.id} size={34} />
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={e => { e.stopPropagation(); onOpen(entry); }}
                          title={customer.full_name}
                          className="block max-w-full truncate text-left font-semibold text-slate-900"
                        >
                          {customer.full_name}
                        </button>
                        <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          {customer.customer_code && <span className="font-mono text-slate-400">#{customer.customer_code}</span>}
                          <span className="@5xl:hidden"><ActivityBadge activity={entry.activity} tier={entry.tier} /></span>
                          {renderInsight?.(entry)}
                          <RegionPill location={location} className="@4xl:hidden" />
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className="hidden px-3 py-2 @5xl:table-cell"><ActivityBadge activity={entry.activity} tier={entry.tier} /></td>
                  <td className="hidden px-3 py-2 @4xl:table-cell"><RegionPill location={location} /></td>
                  <td className="hidden px-3 py-2 @6xl:table-cell"><CustomerPhoneDisplay customer={customer} compact /></td>
                  <td className={`hidden px-3 py-2 @xl:table-cell ${TABLE_NUMBER} ${entry.orderCount ? 'text-slate-700' : 'text-slate-400'}`}>{entry.orderCount || '—'}</td>
                  <td className={`px-3 py-2 font-semibold ${TABLE_NUMBER} ${entry.yearRevenue ? 'text-slate-900' : 'text-slate-400'}`} title="Χωρίς ΦΠΑ, από 1 Ιανουαρίου έως σήμερα">{entry.yearRevenue ? formatCurrency(entry.yearRevenue) : '—'}</td>
                  <td className="hidden whitespace-nowrap px-3 py-2 text-right text-slate-600 @2xl:table-cell" title={entry.lastOrderAt ? new Date(entry.lastOrderAt).toLocaleDateString('el-GR') : undefined}>
                    {formatDaysAgo(entry.daysSinceLastOrder)}
                  </td>
                  <td className="px-2 py-2 text-right">
                    <IconButton
                      icon={MapPinned}
                      size="sm"
                      label={location.coords ? 'Στον χάρτη' : 'Χωρίς τοποθεσία'}
                      disabled={!entry.places.some(p => p.location.coords)}
                      onClick={e => { e.stopPropagation(); onShowOnMap(entry); }}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
