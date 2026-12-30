import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, EyeOff, Radar, ShieldCheck } from 'lucide-react';
import {
  customerName,
  findAllOverlaps,
  formatDistance,
  formatRadius,
  ignoreCollectionKey,
  ignoreSkuKey,
  RADIUS_OPTIONS,
  SEVERITY_META,
  WINDOW_OPTIONS,
  type AssortmentIndex,
  type OverlapSeverity,
} from '../../features/customers/customerAssortment';
import { placeKey } from '../../features/customers/customerLocation';
import { formatCount, formatNumber } from '../../utils/numberFormat';
import SkuColorizedText from '../SkuColorizedText';
import { useEscapeToClose } from '../../hooks/useEscapeToClose';
import EmptyState from '../ui/EmptyState';
import { Button, DialogFooter, DialogHeader, DRAWER, FilterChip, OVERLAY, SearchField } from '../ui/kit';
import { ProductThumb, SeverityPill, TOOL_SELECT } from './customerUi';
import { useTerritoryPrefs } from './useCustomerTerritory';

interface Props {
  index: AssortmentIndex;
  onClose: () => void;
  onOpenCustomer: (customerId: string) => void;
  /** Narrow the directory to these customers. */
  onFilterCustomers?: (ids: string[]) => void;
  /** A customer card is open above the panel: let it handle Esc. */
  paused?: boolean;
}

const SEVERITIES: OverlapSeverity[] = ['critical', 'high', 'medium'];
const PAGE = 60;
/** Small «ignore this in the checks» button next to a shared code or collection. */
const MUTE = 'grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-900';

/** Every pair of nearby customers whose assortments overlap — the «be alerted» view. */
export default function CustomerOverlapsPanel({ index, onClose, onOpenCustomer, onFilterCustomers, paused }: Props) {
  const prefs = useTerritoryPrefs();
  const [severity, setSeverity] = useState<OverlapSeverity | null>(null);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(PAGE);

  useEscapeToClose(onClose, paused);

  const overlaps = useMemo(
    () => findAllOverlaps(index, { radiusKm: prefs.radiusKm, window: prefs.window, ignored: prefs.ignoredSet }),
    [index, prefs.radiusKm, prefs.window, prefs.ignoredSet],
  );
  const counts = useMemo(() => {
    const c: Record<OverlapSeverity, number> = { critical: 0, high: 0, medium: 0 };
    overlaps.forEach(o => { c[o.severity] += 1; });
    return c;
  }, [overlaps]);

  const visible = useMemo(() => {
    const q = placeKey(query);
    return overlaps.filter(o => (!severity || o.severity === severity)
      && (!q || placeKey(`${customerName(index, o.aId)} ${customerName(index, o.bId)} ${o.town ?? ''} ${o.sharedSkus.map(s => s.sku).join(' ')} ${o.sharedCollections.map(c => c.name).join(' ')}`).includes(q)));
  }, [overlaps, severity, query, index]);

  const involvedIds = useMemo(() => [...new Set(visible.flatMap(o => [o.aId, o.bId]))], [visible]);

  return (
    <div className={`fixed inset-0 z-90 flex justify-end ${OVERLAY}`} onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <aside className={`${DRAWER} w-full max-w-[760px]`} role="dialog" aria-modal="true" aria-labelledby="overlaps-title">
        <DialogHeader
          titleId="overlaps-title"
          icon={Radar}
          title="Επικαλύψεις περιοχής"
          description={`Γειτονικοί πελάτες (σε ${formatRadius(prefs.radiusKm)}) που έχουν πάρει τους ίδιους κωδικούς ή συλλογές — ${WINDOW_OPTIONS.find(o => o.id === prefs.window)?.label.toLowerCase()}.`}
          onClose={onClose}
        />
        <div className="shrink-0 space-y-3 border-b border-slate-200 px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <SearchField className="min-w-52 flex-1" label="Αναζήτηση επικαλύψεων" value={query} onChange={next => { setQuery(next); setLimit(PAGE); }} placeholder="Πελάτης, πόλη, κωδικός, συλλογή…" />
            <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
              Ακτίνα
              <select value={prefs.radiusKm} onChange={e => prefs.setRadius(Number(e.target.value))} className={TOOL_SELECT}>
                {RADIUS_OPTIONS.map(r => <option key={r} value={r}>{formatRadius(r)}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-slate-500">
              Περίοδος
              <select value={prefs.window} onChange={e => prefs.setWindow(e.target.value as typeof prefs.window)} className={TOOL_SELECT}>
                {WINDOW_OPTIONS.map(o => <option key={o.id} value={o.id}>{o.short}</option>)}
              </select>
            </label>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <FilterChip active={!severity} onClick={() => setSeverity(null)} count={overlaps.length}>Όλες</FilterChip>
            {SEVERITIES.map(s => (
              <span key={s} title={SEVERITY_META[s].hint}>
                <FilterChip active={severity === s} dot={SEVERITY_META[s].dot} count={counts[s]} onClick={() => { setSeverity(severity === s ? null : s); setLimit(PAGE); }}>{SEVERITY_META[s].label}</FilterChip>
              </span>
            ))}
            {prefs.ignored.length > 0 && (
              <Button size="sm" variant="quiet" className="ml-auto" onClick={prefs.clearIgnored}>{formatNumber(prefs.ignored.length)} αγνοημένα · επαναφορά</Button>
            )}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto custom-scrollbar">
          {visible.length === 0 ? (
            <EmptyState variant="plain" icon={Radar} title="Καμία επικάλυψη" hint="Δοκιμάστε μεγαλύτερη ακτίνα ή περίοδο. Πελάτες χωρίς διεύθυνση/ΤΚ δεν μπορούν να συγκριθούν." />
          ) : visible.slice(0, limit).map(o => {
            const aName = customerName(index, o.aId);
            const bName = customerName(index, o.bId);
            return (
              <article key={o.id} className="border-b border-slate-200 px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
                    <button type="button" onClick={() => onOpenCustomer(o.aId)} className="max-w-full truncate font-semibold text-slate-900 underline-offset-2 hover:underline">{aName}</button>
                    <ArrowLeftRight size={14} className="shrink-0 text-slate-400" aria-hidden />
                    <button type="button" onClick={() => onOpenCustomer(o.bId)} className="max-w-full truncate font-semibold text-slate-900 underline-offset-2 hover:underline">{bName}</button>
                  </div>
                  <SeverityPill severity={o.severity} />
                </div>
                <p className="mt-1 text-xs text-slate-500">
                  {formatDistance(o.distanceKm)}{o.town ? ` · ${o.town}` : ''}
                  {(o.aPlace !== 'Φορολογική έδρα' || o.bPlace !== 'Φορολογική έδρα') && ` · ${o.aPlace} ↔ ${o.bPlace}`}
                </p>
                {o.breaches.map((b, i) => (
                  <div key={i} className="mt-2 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-900">
                    <ShieldCheck size={14} className="mt-0.5 shrink-0" />
                    <span><b className="font-semibold">{customerName(index, b.holderId)}</b> έχει αποκλειστικότητα ({b.scope}) — {customerName(index, b.otherId)} πήρε <span className="font-mono font-semibold">{b.skus.slice(0, 6).join(', ')}{b.skus.length > 6 ? ` +${b.skus.length - 6}` : ''}</span></span>
                  </div>
                ))}
                {o.sharedSkus.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {o.sharedSkus.slice(0, 8).map(s => (
                      <span key={s.sku} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 py-1 pl-1 pr-0.5" title={`${s.description ?? ''} · ${aName}: ${s.aQty} τεμ. · ${bName}: ${s.bQty} τεμ.`}>
                        <ProductThumb sku={s.sku} src={s.image} size={24} />
                        <SkuColorizedText sku={s.sku} className="text-xs font-semibold" />
                        <span className="text-xs tabular-nums text-slate-500">{s.aQty}/{s.bQty}</span>
                        <button type="button" onClick={() => prefs.toggleIgnored(ignoreSkuKey(s.sku))} className={MUTE} title="Αγνόηση κωδικού στους ελέγχους" aria-label={`Αγνόηση κωδικού ${s.sku} στους ελέγχους`}><EyeOff size={13} /></button>
                      </span>
                    ))}
                    {o.sharedSkus.length > 8 && <span className="text-xs text-slate-500">+{formatCount(o.sharedSkus.length - 8, 'κωδικός', 'κωδικοί')}</span>}
                  </div>
                )}
                {o.sharedCollections.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <span className="text-xs text-slate-500">Συλλογές:</span>
                    {o.sharedCollections.slice(0, 8).map(c => (
                      <span key={c.id} className="inline-flex items-center gap-0.5 rounded-lg bg-slate-100 py-0.5 pl-2 pr-0.5 text-xs font-medium text-slate-700">
                        {c.name}
                        <button type="button" onClick={() => prefs.toggleIgnored(ignoreCollectionKey(c.id))} className={MUTE} title="Αγνόηση συλλογής στους ελέγχους" aria-label={`Αγνόηση συλλογής ${c.name} στους ελέγχους`}><EyeOff size={13} /></button>
                      </span>
                    ))}
                  </div>
                )}
              </article>
            );
          })}
          {visible.length > limit && (
            <div className="p-4"><Button className="w-full" onClick={() => setLimit(l => l + PAGE)}>Περισσότερες ({formatNumber(visible.length - limit)})</Button></div>
          )}
        </div>

        {onFilterCustomers && involvedIds.length > 0 && (
          <DialogFooter>
            <Button variant="primary" onClick={() => { onFilterCustomers(involvedIds); onClose(); }}>
              Εμφάνιση των {formatNumber(involvedIds.length)} πελατών στη λίστα / στον χάρτη
            </Button>
          </DialogFooter>
        )}
      </aside>
    </div>
  );
}
