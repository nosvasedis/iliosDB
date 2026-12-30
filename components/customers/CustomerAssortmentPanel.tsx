import { skuTraitTest } from '../../utils/skuTraits';
import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Ban,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  Gem,
  Lightbulb,
  MapPinned,
  Package,
  Radar,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { Customer } from '../../types';
import {
  customerName,
  findNeighbors,
  formatDistance,
  formatRadius,
  getCustomerAssortment,
  getCustomerSuggestions,
  ignoreCollectionKey,
  ignoreSkuKey,
  isTerritoryCustomer,
  overlapsForCustomer,
  RADIUS_OPTIONS,
  WINDOW_OPTIONS,
  type AssortmentWindow,
  type ExclusivityBreach,
  type MixRow,
  type SkuRow,
  type TerritoryOverlap,
  type TerritoryStatus,
} from '../../features/customers/customerAssortment';
import { isExclusivityActive, readCustomerProfile } from '../../features/customers/customerProfile';
import { formatCount, formatCurrency, formatNumber } from '../../utils/numberFormat';
import { useUI } from '../UIProvider';
import SkuColorizedText from '../SkuColorizedText';
import { useAssortmentIndex, useTerritoryPrefs } from './useCustomerTerritory';
import EmptyState from '../ui/EmptyState';
import { Button, IconButton, MetricStrip, ProgressBar, SearchField, SegmentedControl, StatusPill, type Tone } from '../ui/kit';
import { ProductThumb, SeverityPill, TOOL_SELECT } from './customerUi';

type Section = 'range' | 'territory' | 'ideas';

interface Props {
  customer: Customer;
  /** Opens another customer's card (neighbour). */
  onOpenCustomer?: (customerId: string) => void;
  /** Jumps to the orders tab, filtered. */
  onOpenOrders?: (query: string) => void;
  compact?: boolean;
  initialSection?: Section;
}

type NamedOverlap = Omit<TerritoryOverlap, 'breaches'> & {
  bName: string;
  breaches: Array<ExclusivityBreach & { holderName: string; otherName: string }>;
};

const card = 'rounded-2xl border border-slate-200 bg-white';
const heading = 'text-sm font-semibold text-slate-900';
const IDEA_GRID = 'mt-2 grid gap-x-6 @2xl:grid-cols-2';
const IDEA_ROW = 'flex min-w-0 items-start gap-3 border-b border-slate-100 py-2.5';
const mute = 'grid h-7 w-7 shrink-0 place-items-center rounded-lg text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-900';

const formatDate = (t: number | null | undefined) => (t && Number.isFinite(t) ? new Date(t).toLocaleDateString('el-GR') : '—');

/** Share of the pieces per kind or collection; a row also filters the codes below. */
function MixBars({ rows, active, onSelect }: { rows: MixRow[]; active?: string | null; onSelect?: (key: string | null) => void }) {
  const max = rows[0]?.qty || 1;
  return (
    <div className="-mx-2">
      {rows.map(row => {
        const on = active === row.key;
        return (
          <button key={row.key} type="button" disabled={!onSelect} aria-pressed={on} onClick={() => onSelect?.(on ? null : row.key)}
            className={`block w-full rounded-lg px-2 py-2 text-left transition-colors ${on ? 'bg-laurel-50' : onSelect ? 'hover:bg-slate-100' : ''}`}>
            <span className="flex items-baseline justify-between gap-3">
              <span className={`truncate text-sm text-slate-900 ${on ? 'font-semibold' : 'font-medium'}`} title={row.label}>{row.label}</span>
              <span className="shrink-0 text-xs tabular-nums text-slate-500">
                {formatNumber(row.qty)} τεμ. · {formatNumber(row.skuCount)} κωδ. · {Math.round(row.share)}%
              </span>
            </span>
            <ProgressBar className="mt-1.5" value={Math.max(3, (row.qty / max) * 100)} label={row.label} tone={on ? 'brand' : 'neutral'} />
          </button>
        );
      })}
    </div>
  );
}

const STATUS_META: Record<TerritoryStatus, { label: string; icon: typeof CheckCircle2; tone: Tone }> = {
  free: { label: 'Ελεύθερο στην περιοχή', icon: CheckCircle2, tone: 'success' },
  nearby: { label: 'Υπάρχει σε γείτονα', icon: AlertTriangle, tone: 'warning' },
  blocked: { label: 'Αποκλειστικότητα γείτονα', icon: Ban, tone: 'danger' },
};

function StatusBadge({ status, names }: { status: TerritoryStatus; names: string[] }) {
  const meta = STATUS_META[status];
  return (
    <span className="flex max-w-full" title={names.join(', ')}>
      <StatusPill tone={meta.tone} icon={meta.icon} className="min-w-0 shrink!">
        <span className="truncate">{status === 'free' ? meta.label : `${meta.label}: ${names.slice(0, 2).join(', ')}${names.length > 2 ? ` +${names.length - 2}` : ''}`}</span>
      </StatusPill>
    </span>
  );
}

// ---------------------------------------------------------------------------

function OverlapRow({ overlap, onOpenCustomer, onMute, ignored, defaultOpen }: {
  overlap: NamedOverlap;
  onOpenCustomer?: (id: string) => void;
  onMute: (key: string) => void;
  ignored: ReadonlySet<string>;
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const name = overlap.bName;
  return (
    <article className="border-b border-slate-200 last:border-b-0">
      <button type="button" aria-expanded={open} onClick={() => setOpen(o => !o)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50">
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="max-w-full truncate text-sm font-semibold text-slate-900">{name}</span>
            <SeverityPill severity={overlap.severity} />
          </span>
          <span className="mt-1 flex flex-wrap gap-x-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1"><MapPinned size={12} aria-hidden /> {formatDistance(overlap.distanceKm)}{overlap.town ? ` · ${overlap.town}` : ''}</span>
            {overlap.sharedSkus.length > 0 && <span>{formatNumber(overlap.sharedSkus.length)} κοινοί κωδικοί</span>}
            {overlap.sharedCollections.length > 0 && <span>{formatNumber(overlap.sharedCollections.length)} κοινές συλλογές</span>}
          </span>
        </span>
        <ChevronDown size={16} className={`shrink-0 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden />
      </button>
      {open && (
        <div className="space-y-4 px-4 pb-4 pt-1">
          {overlap.breaches.map((b, i) => (
            <div key={i} className="rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-900">
              <div className="flex items-center gap-1.5 text-sm font-semibold"><ShieldCheck size={15} className="shrink-0" /> Αποκλειστικότητα: {b.holderName} · {b.scope}</div>
              <div className="mt-0.5">{b.otherName} πήρε: <span className="font-mono font-semibold">{b.skus.join(', ')}</span></div>
            </div>
          ))}
          {overlap.sharedSkus.length > 0 && (
            <div>
              <h4 className="text-xs font-semibold text-slate-600">Κοινοί κωδικοί <span className="font-normal text-slate-500">· τεμάχια εμείς / {name}</span></h4>
              <div className="mt-1 grid gap-x-6 sm:grid-cols-2">
                {overlap.sharedSkus.map(s => (
                  <div key={s.sku} className="flex items-center gap-2.5 border-b border-slate-100 py-1.5">
                    <ProductThumb sku={s.sku} src={s.image} size={32} />
                    <div className="min-w-0 flex-1">
                      <SkuColorizedText sku={s.sku} className="text-xs font-semibold" />
                      <div className="truncate text-xs text-slate-500">{s.description || '—'}</div>
                    </div>
                    <div className="shrink-0 text-right text-xs tabular-nums text-slate-700">
                      {formatNumber(s.aQty)} / {formatNumber(s.bQty)}
                      <div className="text-slate-500">{formatDate(Math.max(s.aLast, s.bLast))}</div>
                    </div>
                    <button type="button" onClick={() => onMute(ignoreSkuKey(s.sku))} title="Αγνόηση κωδικού στους ελέγχους (π.χ. βασικό είδος)" aria-label={`Αγνόηση κωδικού ${s.sku} στους ελέγχους`} className={mute}>
                      {ignored.has(ignoreSkuKey(s.sku)) ? <Eye size={14} /> : <EyeOff size={14} />}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
          {overlap.sharedCollections.length > 0 && (
            <div>
              <h4 className="mb-1.5 text-xs font-semibold text-slate-600">Κοινές συλλογές <span className="font-normal text-slate-500">· τεμάχια εμείς / {name}</span></h4>
              <div className="flex flex-wrap gap-1.5">
                {overlap.sharedCollections.map(c => (
                  <span key={c.id} className="inline-flex items-center gap-1 rounded-lg bg-slate-100 py-0.5 pl-2.5 pr-0.5 text-xs font-medium text-slate-800">
                    {c.name} <span className="tabular-nums text-slate-500">{formatNumber(c.aQty)}/{formatNumber(c.bQty)}</span>
                    <button type="button" onClick={() => onMute(ignoreCollectionKey(c.id))} title="Αγνόηση συλλογής στους ελέγχους" aria-label={`Αγνόηση συλλογής ${c.name} στους ελέγχους`} className={mute}><EyeOff size={14} /></button>
                  </span>
                ))}
              </div>
            </div>
          )}
          {onOpenCustomer && (
            <Button size="sm" className="max-w-full" onClick={() => onOpenCustomer(overlap.bId)}>
              <span className="truncate">Καρτέλα {name}</span> <ArrowRight size={14} aria-hidden />
            </Button>
          )}
        </div>
      )}
    </article>
  );
}

// ---------------------------------------------------------------------------

export default function CustomerAssortmentPanel({ customer, onOpenCustomer, onOpenOrders, compact = false, initialSection = 'range' }: Props) {
  const { showToast } = useUI();
  const index = useAssortmentIndex();
  const prefs = useTerritoryPrefs();
  const [section, setSection] = useState<Section>(initialSection);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<string | null>(null);
  const [collectionFilter, setCollectionFilter] = useState<string | null>(null);
  const [sort, setSort] = useState<'qty' | 'net' | 'last' | 'orders'>('qty');
  const [showAll, setShowAll] = useState(false);
  const [onlySafe, setOnlySafe] = useState(false);
  const territory = isTerritoryCustomer(customer.id);
  const period: AssortmentWindow = prefs.window;
  const radiusKm = prefs.radiusKm;
  const overlapOptions = useMemo(() => ({ radiusKm, window: period, ignored: prefs.ignoredSet }), [radiusKm, period, prefs.ignoredSet]);

  const view = useMemo(() => (index ? getCustomerAssortment(index, customer.id, period) : null), [index, customer.id, period]);
  const neighbors = useMemo(() => (index && territory ? findNeighbors(index, customer.id, radiusKm) : []), [index, territory, customer.id, radiusKm]);
  const overlaps = useMemo<NamedOverlap[]>(() => {
    if (!index || !territory) return [];
    return overlapsForCustomer(index, customer.id, overlapOptions).map(o => ({
      ...o,
      bName: customerName(index, o.bId),
      breaches: o.breaches.map(b => ({ ...b, holderName: customerName(index, b.holderId), otherName: customerName(index, b.otherId) })),
    }));
  }, [index, territory, customer.id, overlapOptions]);
  const suggestions = useMemo(() => (index && section === 'ideas' ? getCustomerSuggestions(index, customer.id, { ...overlapOptions, limit: 24 }) : null), [index, section, customer.id, overlapOptions]);

  // SKU → neighbours carrying it (for the range table).
  const nearbyBySku = useMemo(() => {
    const map = new Map<string, string[]>();
    overlaps.forEach(o => o.sharedSkus.forEach(s => map.set(s.sku, [...(map.get(s.sku) ?? []), o.bName])));
    return map;
  }, [overlaps]);

  const skuRows = useMemo(() => {
    if (!view) return [];
    const q = query.trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const hasTraits = skuTraitTest(query);
    const rows = view.skus.filter(row => (!kindFilter || row.kindId === kindFilter)
      && (!collectionFilter || row.collectionNames.includes(collectionFilter))
      && (hasTraits ? row.variants.some(({ suffix }) => hasTraits({ sku: row.sku, suffix, product: index?.products.get(row.sku)?.product })) : !q || `${row.sku} ${row.description ?? ''} ${row.collectionNames.join(' ')}`.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').includes(q)));
    const key = (r: SkuRow) => (sort === 'qty' ? r.qty : sort === 'net' ? r.net : sort === 'last' ? r.last : r.orders);
    return [...rows].sort((a, b) => key(b) - key(a) || b.qty - a.qty);
  }, [index, view, query, kindFilter, collectionFilter, sort]);

  const profile = useMemo(() => readCustomerProfile(customer), [customer]);
  const exclusivity = isExclusivityActive(profile.exclusivity) ? profile.exclusivity : null;

  if (!index || !view) {
    return (
      <div className="space-y-3">
        <div className="h-20 animate-pulse rounded-2xl bg-slate-200/60" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-200/60" />
      </div>
    );
  }

  const critical = overlaps.filter(o => o.severity === 'critical').length;
  const sections: Array<{ id: Section; label: string; icon: typeof Gem; count?: number; countClass?: string }> = [
    { id: 'range', label: 'Γκάμα', icon: Gem, count: view.totals.skuCount },
    ...(territory ? [{
      id: 'territory' as const, label: 'Περιοχή', icon: Radar, count: overlaps.length, countClass: critical ? 'text-red-700' : 'text-amber-700',
    }] : []),
    { id: 'ideas', label: 'Προτάσεις', icon: Lightbulb },
  ];

  const copySkus = async (skus: string[]) => {
    try {
      await navigator.clipboard.writeText(skus.join('\n'));
      showToast(`Αντιγράφηκαν ${skus.length} κωδικοί`, 'success');
    } catch {
      showToast('Δεν ήταν δυνατή η αντιγραφή', 'error');
    }
  };

  const visibleSkus = showAll ? skuRows : skuRows.slice(0, compact ? 20 : 40);
  const otherNeighbors = neighbors.filter(n => !overlaps.some(o => o.bId === n.customerId));

  return (
    <div className="@container space-y-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-xl bg-slate-200/60 p-1" role="tablist" aria-label="Ενότητες">
          {sections.map(({ id, label, icon: Icon, count, countClass }) => {
            const active = section === id;
            return (
              <button key={id} type="button" role="tab" aria-selected={active} onClick={() => setSection(id)}
                className={`flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 text-sm font-semibold transition-colors ${compact ? 'h-9' : 'h-8'} ${active ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}>
                <Icon size={15} className="max-[400px]:hidden" aria-hidden /> {label}
                {count ? <span className={`text-xs tabular-nums ${countClass ?? 'text-slate-500'}`}>{formatNumber(count)}</span> : null}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {territory && section !== 'range' && (
            <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
              Ακτίνα
              <select value={radiusKm} onChange={e => prefs.setRadius(Number(e.target.value))} className={TOOL_SELECT}>
                {RADIUS_OPTIONS.map(r => <option key={r} value={r}>{formatRadius(r)}</option>)}
              </select>
            </label>
          )}
          <SegmentedControl label="Περίοδος" size={compact ? 'md' : 'sm'} value={period} onChange={prefs.setWindow} options={WINDOW_OPTIONS.map(o => ({ value: o.id, label: o.short }))} />
        </div>
      </div>

      {/* ---------------- Range ---------------- */}
      {section === 'range' && (
        !view.hasHistory ? (
          <EmptyState icon={Package} title="Δεν υπάρχουν ακόμα αγορές" hint="Η γκάμα του πελάτη θα εμφανιστεί μόλις καταχωρηθεί η πρώτη παραγγελία." />
        ) : view.totals.qty === 0 ? (
          <EmptyState icon={Package} title="Καμία αγορά σε αυτή την περίοδο" hint="Επιλέξτε μεγαλύτερη περίοδο για να δείτε το ιστορικό." />
        ) : (
          <div className="space-y-4">
            <MetricStrip label="Σύνοψη αγορών" items={[
              { id: 'skus', label: 'Κωδικοί', value: formatNumber(view.totals.skuCount), hint: view.totals.newSkuCount ? `${formatNumber(view.totals.newSkuCount)} νέοι στην περίοδο` : 'καμία νέα προσθήκη' },
              { id: 'collections', label: 'Συλλογές', value: formatNumber(view.totals.collectionCount), hint: `${formatCount(view.totals.kindCount, 'είδος', 'είδη')} κοσμημάτων` },
              { id: 'qty', label: 'Τεμάχια', value: formatNumber(view.totals.qty), hint: formatCount(view.totals.orders, 'παραγγελία', 'παραγγελίες') },
              { id: 'net', label: 'Αξία προϊόντων', value: formatCurrency(view.totals.net), hint: 'χωρίς ΦΠΑ, μετά την έκπτωση' },
            ]} />

            <div className={`${card} grid ${compact ? 'divide-y divide-slate-200' : 'divide-y divide-slate-200 @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-y-0'}`}>
              <section className="min-w-0 p-4">
                <h3 className={`${heading} mb-1`}>Είδη κοσμημάτων</h3>
                <MixBars rows={view.kinds} active={kindFilter} onSelect={key => { setKindFilter(key); setShowAll(false); }} />
              </section>
              <section className="min-w-0 p-4">
                <h3 className={`${heading} mb-1`}>Συλλογές</h3>
                {view.collections.length ? (
                  <div className="-mx-2 max-h-[280px] overflow-y-auto px-2 custom-scrollbar">
                    <MixBars rows={view.collections} active={collectionFilter ? view.collections.find(c => c.label === collectionFilter)?.key : null}
                      onSelect={key => { setCollectionFilter(key ? view.collections.find(c => c.key === key)?.label ?? null : null); setShowAll(false); }} />
                  </div>
                ) : <p className="py-6 text-center text-sm text-slate-500">Οι κωδικοί του δεν ανήκουν σε συλλογή.</p>}
              </section>
            </div>

            <section className={`${card} overflow-hidden`}>
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
                <h3 className={heading}>Κωδικοί</h3>
                {(kindFilter || collectionFilter) && (
                  <button type="button" onClick={() => { setKindFilter(null); setCollectionFilter(null); }} aria-label="Αφαίρεση φίλτρου είδους και συλλογής" className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-laurel-600 px-3 text-xs font-medium text-white transition-colors hover:bg-laurel-700">
                    {[kindFilter && view.kinds.find(k => k.key === kindFilter)?.label, collectionFilter].filter(Boolean).join(' · ')} <X size={13} aria-hidden />
                  </button>
                )}
                <div className="ml-auto flex min-w-0 flex-1 basis-72 items-center justify-end gap-2">
                  <SearchField skuAware className="min-w-0 max-w-72 flex-1" label="Αναζήτηση κωδικού" value={query} onChange={setQuery} placeholder="Κωδικός, περιγραφή…" />
                  <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} className={TOOL_SELECT} aria-label="Ταξινόμηση">
                    <option value="qty">Τεμάχια</option>
                    <option value="net">Αξία</option>
                    <option value="orders">Παραγγελίες</option>
                    <option value="last">Πιο πρόσφατα</option>
                  </select>
                </div>
              </div>
              {skuRows.length === 0 ? (
                <p className="py-10 text-center text-sm text-slate-500">Κανένας κωδικός δεν ταιριάζει.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {visibleSkus.map(row => {
                    const nearby = nearbyBySku.get(row.sku);
                    return (
                      <div key={row.sku} className="flex items-center gap-3 px-4 py-2 transition-colors hover:bg-slate-50">
                        <ProductThumb sku={row.sku} src={row.image} size={compact ? 36 : 40} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <SkuColorizedText sku={row.sku} className="text-sm font-semibold" />
                            {row.isNew && <StatusPill tone="info" className="h-5! px-1.5!">Νέο</StatusPill>}
                            {!row.known && !row.special && <StatusPill className="h-5! px-1.5!">Εκτός καταλόγου</StatusPill>}
                            {nearby && (
                              <span title={`Το έχουν και: ${nearby.join(', ')}`}>
                                <StatusPill tone="warning" icon={AlertTriangle} className="h-5! px-1.5!">{nearby.length} γείτον{nearby.length === 1 ? 'ας' : 'ες'}</StatusPill>
                              </span>
                            )}
                          </div>
                          <div className="truncate text-xs text-slate-500">
                            {[row.description, row.kindLabel, row.collectionNames.join(', ')].filter(Boolean).join(' · ')}
                          </div>
                          {!compact && row.variants.length > 1 && (
                            <div className="mt-0.5 flex flex-wrap gap-x-2.5 font-mono text-xs text-slate-500">
                              {row.variants.slice(0, 6).map(v => <span key={v.suffix || '_'}>{v.suffix || 'βάση'} ×{formatNumber(v.qty)}</span>)}
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-sm font-semibold text-slate-900">{formatNumber(row.qty)} <span className="text-xs font-normal text-slate-500">τεμ.</span></div>
                          <div className="text-xs text-slate-500">{formatNumber(row.orders)} παρ. · {formatDate(row.last)}</div>
                        </div>
                        {onOpenOrders && (
                          <IconButton icon={ArrowRight} size="sm" label="Παραγγελίες με αυτόν τον κωδικό" className="max-sm:hidden" onClick={() => onOpenOrders(row.sku)} />
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {skuRows.length > visibleSkus.length && (
                <div className="border-t border-slate-100 p-2">
                  <Button variant="quiet" className="w-full" onClick={() => setShowAll(true)}>Εμφάνιση όλων ({formatNumber(skuRows.length)})</Button>
                </div>
              )}
            </section>
          </div>
        )
      )}

      {/* ---------------- Territory ---------------- */}
      {section === 'territory' && territory && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1 basis-72 text-sm leading-relaxed text-slate-700">
              <b className="font-semibold text-slate-900">{formatCount(neighbors.length, 'πελάτης', 'πελάτες')}</b> σε ακτίνα {formatRadius(radiusKm)} από τα καταστήματα του {customer.full_name}
              {overlaps.length ? <> — <b className="font-semibold text-slate-900">{formatNumber(overlaps.length)}</b> με επικάλυψη γκάμας στην περίοδο.</> : '.'}
              <span className="block text-xs text-slate-500">Ίδια πόλη/ΤΚ μετράει ως γειτονιά όταν δεν υπάρχει ακριβής θέση. Για ακρίβεια, τοποθετήστε τα καταστήματα στον χάρτη.</span>
            </div>
            {prefs.ignored.length > 0 && (
              <Button size="sm" onClick={prefs.clearIgnored} title="Επαναφορά κωδικών/συλλογών που έχουν αγνοηθεί">
                {formatNumber(prefs.ignored.length)} αγνοημένα · επαναφορά
              </Button>
            )}
          </div>

          {exclusivity && (
            <div className="flex items-start gap-2.5 rounded-xl border border-laurel-300 bg-laurel-50 px-4 py-3 text-sm text-slate-800">
              <ShieldCheck size={17} className="mt-0.5 shrink-0 text-laurel-600" />
              <span>Ο πελάτης έχει <b className="font-semibold">αποκλειστικότητα σε ακτίνα {formatRadius(exclusivity.radius_km)}</b>. Παραβιάσεις από γειτονικά καταστήματα εμφανίζονται πρώτες με κόκκινο.</span>
            </div>
          )}

          {!index.places.get(customer.id)?.length ? (
            <EmptyState icon={MapPinned} title="Χωρίς τοποθεσία" hint="Συμπληρώστε διεύθυνση με ΤΚ και πόλη (ή καταστήματα) για να εντοπιστούν οι γειτονικοί πελάτες." />
          ) : overlaps.length === 0 ? (
            <EmptyState icon={CheckCircle2} title="Καμία επικάλυψη στην περιοχή" hint={neighbors.length ? 'Οι γειτονικοί πελάτες δεν έχουν πάρει ίδιους κωδικούς ή συλλογές στην περίοδο.' : 'Δεν υπάρχουν άλλοι πελάτες σε αυτή την ακτίνα.'} />
          ) : (
            <div className={`${card} overflow-hidden`}>
              {overlaps.map((o, i) => <OverlapRow key={o.id} overlap={o} onOpenCustomer={onOpenCustomer} onMute={prefs.toggleIgnored} ignored={prefs.ignoredSet} defaultOpen={i === 0} />)}
            </div>
          )}

          {otherNeighbors.length > 0 && (
            <section>
              <h3 className={`${heading} mb-2`}>Γειτονικοί πελάτες χωρίς επικάλυψη</h3>
              <div className="flex flex-wrap gap-1.5">
                {otherNeighbors.map(n => (
                  <button key={n.customerId} type="button" disabled={!onOpenCustomer} onClick={() => onOpenCustomer?.(n.customerId)}
                    className="inline-flex min-h-8 max-w-full items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 text-xs font-medium text-slate-800 transition-colors enabled:hover:border-slate-400">
                    <span className="truncate">{customerName(index, n.customerId)}</span> <span className="shrink-0 tabular-nums text-slate-500">{formatDistance(n.distanceKm)}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* ---------------- Ideas ---------------- */}
      {section === 'ideas' && suggestions && (
        <div className={`${card} divide-y divide-slate-200`}>
          {suggestions.reorders.length > 0 && (
            <section className="p-4">
              <h3 className={heading}>Ώρα για επαναπαραγγελία</h3>
              <p className="text-xs text-slate-500">Κωδικοί που ο πελάτης παίρνει τακτικά και έχουν ξεπεράσει τον συνήθη κύκλο τους.</p>
              <div className={IDEA_GRID}>
                {suggestions.reorders.map(r => (
                  <div key={r.sku} className={IDEA_ROW}>
                    <ProductThumb sku={r.sku} src={r.image} size={40} />
                    <div className="min-w-0 flex-1">
                      <SkuColorizedText sku={r.sku} className="text-sm font-semibold" />
                      <div className="text-xs leading-snug text-slate-500">{formatCount(r.orders, 'παραγγελία', 'παραγγελίες')} · κάθε ~{formatNumber(r.cadenceDays)} ημ. · τελευταία πριν {formatNumber(r.daysSince)} ημ.</div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {territory && suggestions.collections.length > 0 && (
            <section className="p-4">
              <h3 className={heading}>Συλλογές που δεν έχει ακόμα</h3>
              <p className="text-xs text-slate-500">Δημοφιλείς σε άλλους πελάτες ({WINDOW_OPTIONS.find(o => o.id === period)?.short.toLowerCase()}), με έλεγχο για γειτονικά καταστήματα σε {formatRadius(radiusKm)}.</p>
              <div className={IDEA_GRID}>
                {suggestions.collections.slice(0, 10).map(c => (
                  <div key={c.id} className="min-w-0 border-b border-slate-100 py-2.5">
                    <div className="mb-1 flex items-baseline justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">{c.name}</span>
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatCount(c.peerCount, 'πελάτης', 'πελάτες')} · {formatNumber(c.peerQty)} τεμ.</span>
                    </div>
                    <StatusBadge status={c.status} names={c.status === 'blocked' ? c.blockedBy : c.nearbyNames} />
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-64">
                <h3 className={heading}>Κωδικοί που πουλάνε σε άλλους</h3>
                <p className="text-xs text-slate-500">
                  {suggestions.focusKinds.length ? `Στα είδη που ήδη δουλεύει (${suggestions.focusKinds.join(', ')}). ` : ''}
                  Πρώτα όσα είναι ελεύθερα στην περιοχή του.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                {territory && (
                  <label className="flex min-h-8 cursor-pointer items-center gap-2 text-sm text-slate-700">
                    <input type="checkbox" className="h-4 w-4 accent-ink" checked={onlySafe} onChange={e => setOnlySafe(e.target.checked)} /> Μόνο ελεύθερα
                  </label>
                )}
                {suggestions.skus.some(s => s.status === 'free') && (
                  <Button size="sm" icon={Copy} onClick={() => copySkus(suggestions.skus.filter(s => s.status === 'free').map(s => s.sku))}>Αντιγραφή ελεύθερων</Button>
                )}
              </div>
            </div>
            {suggestions.skus.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">Δεν υπάρχουν προτάσεις για αυτή την περίοδο.</p>
            ) : (
              <div className={IDEA_GRID}>
                {suggestions.skus.filter(s => !onlySafe || s.status === 'free').map(s => (
                  <div key={s.sku} className={IDEA_ROW}>
                    <ProductThumb sku={s.sku} src={s.image} size={40} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <SkuColorizedText sku={s.sku} className="text-sm font-semibold" />
                        <span className="shrink-0 text-xs tabular-nums text-slate-500">{formatNumber(s.peerCount)} πελ. · {formatNumber(s.peerQty)} τεμ.</span>
                      </div>
                      <div className="truncate text-xs text-slate-500">{[s.description, s.collectionNames.join(', ')].filter(Boolean).join(' · ')}</div>
                      {territory && <div className="mt-1"><StatusBadge status={s.status} names={s.status === 'blocked' ? s.blockedBy : s.nearbyNames} /></div>}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
