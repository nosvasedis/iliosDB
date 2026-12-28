import { ArrowDownRight, ArrowUpRight, ChevronDown, RefreshCw } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useSilverMarket } from '../../hooks/api/useSilverMarket';
import type { SilverRange } from '../../lib/silverMarketContract';
import { formatDecimal } from '../../utils/numberFormat';
import SilverHistoryChart, { formatMarketTime } from './SilverHistoryChart';

const RANGES: Array<{ value: SilverRange; label: string; compact: string }> = [
  { value: '24h', label: '24 ώρες', compact: '24 ώρες' },
  { value: '7d', label: '7 ημέρες', compact: '7 ημ.' },
  { value: '30d', label: '30 ημέρες', compact: '30 ημ.' },
  { value: '90d', label: '90 ημέρες', compact: '90 ημ.' },
  { value: '6m', label: '6 μήνες', compact: '6 μήνες' },
  { value: '1y', label: '1 έτος', compact: '1 έτος' },
];
const INTERVAL_LABEL = { '15m': 'Ανά 15 λεπτά', '1h': 'Ανά ώρα', '4h': 'Ανά 4 ώρες', '1d': 'Ημερήσια' };
const QUOTE_MAX_AGE_MS = 5 * 60_000;

const priceText = (value: number) => `${formatDecimal(value, 3)} €/g`;
const signed = (value: number, precision: number) => {
  const rounded = Number(value.toFixed(precision));
  return `${rounded > 0 ? '+' : ''}${formatDecimal(rounded, precision)}`;
};

function Price({ value }: { value?: number }) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return <p className="text-2xl font-semibold leading-tight text-slate-400">—</p>;
  }
  return (
    <div className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums text-slate-900">
      <span className="text-2xl font-semibold leading-tight tracking-tight">{formatDecimal(value, 3)}</span>
      <span className="text-xs font-medium text-slate-500">€/g</span>
    </div>
  );
}

export default function SilverMarketPanel({ savedPrice, controls }: { savedPrice?: number; controls?: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  const [range, setRange] = useState<SilverRange>('7d');
  const [expiredQuote, setExpiredQuote] = useState<string>();
  const titleId = useId();
  const historyId = useId();
  const fromSettings = controls != null;
  const full = expanded || fromSettings;
  const { quote, history, online, canRefresh } = useSilverMarket(full ? range : '7d');
  const quotedAt = quote.data?.quotedAt;

  useEffect(() => {
    if (!quotedAt) return;
    const wait = Date.parse(quotedAt) + QUOTE_MAX_AGE_MS - Date.now();
    if (wait <= 0) return;
    const timeout = window.setTimeout(() => setExpiredQuote(quotedAt), wait);
    return () => window.clearTimeout(timeout);
  }, [quotedAt]);

  const quoteStale = quote.data && (quote.data.stale || !online || quote.isError
    || expiredQuote === quotedAt || Date.now() - Date.parse(quote.data.quotedAt) >= QUOTE_MAX_AGE_MS);
  const historyStale = history.data && (history.data.stale || !online || history.isError);
  const marketPrice = quote.data?.priceEurPerGram;
  const difference = marketPrice !== undefined && savedPrice !== undefined && savedPrice > 0 && Number.isFinite(savedPrice)
    ? marketPrice - savedPrice : undefined;
  const movementIcon = difference > 0 ? <ArrowUpRight size={16} /> : difference < 0 ? <ArrowDownRight size={16} /> : null;
  const series = history.data;
  const points = series?.points ?? [];
  const visibleHistory = points.length > 1;
  const first = points[0];
  const last = points[points.length - 1];
  const refreshing = quote.isFetching || history.isFetching;

  const cell = 'min-w-0 px-4 py-3 sm:px-5';

  return (
    <section aria-labelledby={titleId} className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <header className="flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2 sm:px-5">
        <h2 id={titleId} className="font-display text-lg font-bold text-slate-900">Η τιμή του ασημιού</h2>
        <button
          type="button" disabled={!canRefresh || refreshing}
          onClick={() => { void quote.refetch(); void history.refetch(); }}
          className="-mr-2 inline-flex min-h-10 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-60"
        >
          <RefreshCw size={14} className={refreshing ? 'motion-safe:animate-spin' : undefined} aria-hidden="true" />
          Νέα τιμή
        </button>
      </header>

      {/* One line to read: what the programme uses, what the market says, how far apart they are. */}
      <div className={`grid min-w-0 grid-cols-2 divide-x divide-slate-100 ${full ? 'md:grid-cols-3' : 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)_minmax(0,1.2fr)]'}`}>
        <div className={cell}>
          <p className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span className="h-0 w-3.5 shrink-0 border-t-2 border-dashed border-gold-500" aria-hidden="true" />Εμείς υπολογίζουμε με
          </p>
          <Price value={savedPrice} />
          <p className="mt-0.5 text-xs text-slate-500">με αυτήν βγαίνουν τα κόστη</p>
        </div>
        <div className={cell}>
          <p className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span className="h-0.5 w-3.5 shrink-0 bg-laurel-600" aria-hidden="true" />Στην αγορά τώρα
          </p>
          <Price value={marketPrice} />
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            {quote.data ? (
              <>
                {quoteStale && <span className="font-semibold text-amber-800" role="status">Τελευταία διαθέσιμη</span>}
                <time dateTime={quotedAt} title="Ώρα Ελλάδας">{formatMarketTime(quotedAt)}</time>
                <a href="https://gold-api.com/assets/silver" target="_blank" rel="noreferrer" title="XAG spot" className="underline underline-offset-2 hover:text-slate-900">Gold API</a>
              </>
            ) : (
              <span role="status">{quote.isLoading ? 'Φόρτωση τιμής…' : online ? 'Η τιμή αγοράς δεν είναι διαθέσιμη' : 'Εκτός σύνδεσης'}</span>
            )}
          </div>
        </div>
        <div className={`col-span-2 border-t border-slate-100 ${cell} ${full ? 'md:col-span-1 md:border-t-0' : 'lg:col-span-1 lg:border-t-0'}`}>
          <p className="text-xs font-medium text-slate-600">Η αγορά είναι</p>
          {difference !== undefined ? (
            <>
              <p className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums text-slate-900">
                <span className="self-center" aria-hidden="true">{movementIcon}</span>
                <span className="text-2xl font-semibold leading-tight tracking-tight">{Math.abs(difference / savedPrice) < 0.0005 ? 'ίδια' : `${formatDecimal(Math.abs(difference / savedPrice) * 100, 1)}% ${difference < 0 ? 'πιο κάτω' : 'πιο πάνω'}`}</span>
              </p>
              <p className="mt-0.5 text-xs tabular-nums text-slate-500">{signed(difference, 3)} €/g</p>
            </>
          ) : <p className="text-2xl font-semibold leading-tight text-slate-400">—</p>}
        </div>

        {!full && (
          <div className={`col-span-2 border-t border-slate-100 lg:col-span-1 lg:border-t-0 ${cell}`}>
            <p className="text-xs font-medium text-slate-600">Οι τελευταίες 7 μέρες</p>
            {visibleHistory ? <SilverHistoryChart series={series} compact /> : (
              <p className="flex h-14 items-center text-xs text-slate-500">
                {history.isLoading ? 'Φόρτωση ιστορικού…' : 'Δεν υπάρχουν διαθέσιμα σημεία για προεπισκόπηση'}
              </p>
            )}
            {visibleHistory && historyStale && <p className="text-xs font-semibold text-amber-800">Τελευταίο διαθέσιμο ιστορικό</p>}
          </div>
        )}
      </div>

      <div id={historyId} hidden={!full} className={`border-t border-slate-100 ${controls ? 'md:grid md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:divide-x md:divide-slate-100' : ''}`}>
        {controls && <div className="min-w-0 border-b border-slate-100 p-4 sm:p-5 md:border-b-0">{controls}</div>}
        {full && (
          <div className="min-w-0 p-4 sm:p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Ιστορικό αγοράς <span className="font-normal text-slate-500">· €/g</span></h3>
              <div role="group" aria-label="Περίοδος ιστορικού" className="inline-grid max-w-full grid-cols-3 gap-0.5 rounded-xl bg-slate-200/60 p-1 min-[430px]:grid-cols-6">
                {RANGES.map((option) => (
                  <button
                    key={option.value} type="button" aria-label={option.label} aria-pressed={range === option.value} onClick={() => setRange(option.value)}
                    className={`min-h-9 whitespace-nowrap rounded-lg px-2.5 text-xs font-semibold transition-colors md:min-h-7 ${range === option.value ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-500 hover:text-slate-900'}`}
                  >{option.compact}</button>
                ))}
              </div>
            </div>

            {historyStale && last && (
              <p className="mb-2 text-xs font-semibold text-amber-800" role="status">Τελευταίο διαθέσιμο σημείο · {formatMarketTime(last.quotedAt, series.interval === '1d')}</p>
            )}
            {visibleHistory ? (
              <>
                <SilverHistoryChart series={series} compact={false} programmePrice={savedPrice} />
                <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1.5 text-xs">
                  <div className="flex items-baseline gap-2"><dt className="text-slate-500">Μεταβολή</dt><dd className="font-semibold tabular-nums text-slate-900">{signed((last.priceEurPerGram / first.priceEurPerGram - 1) * 100, 1)}%</dd></div>
                  <div className="flex items-baseline gap-2"><dt className="text-slate-500">Χαμηλό</dt><dd className="font-semibold tabular-nums text-slate-900">{priceText(Math.min(...points.map((point) => point.priceEurPerGram)))}</dd></div>
                  <div className="flex items-baseline gap-2"><dt className="text-slate-500">Υψηλό</dt><dd className="font-semibold tabular-nums text-slate-900">{priceText(Math.max(...points.map((point) => point.priceEurPerGram)))}</dd></div>
                </dl>
              </>
            ) : (
              <div role="status" className="grid min-h-40 place-content-center rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600">
                {history.isLoading ? 'Φόρτωση ιστορικού…' : first ? (
                  <><span>Ένα διαθέσιμο σημείο στην περίοδο</span><span className="mt-1 font-semibold text-slate-800">{formatMarketTime(first.quotedAt, series.interval === '1d')} · {priceText(first.priceEurPerGram)}</span></>
                ) : history.isError || !series ? 'Το ιστορικό δεν είναι διαθέσιμο' : 'Δεν υπάρχουν καταγραφές για αυτή την περίοδο'}
              </div>
            )}
          </div>
        )}
      </div>

      <footer className="flex min-h-10 flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-100 px-4 py-1.5 sm:px-5">
        {(visibleHistory || full) ? (
          <p className="flex flex-wrap gap-x-1.5 py-1 text-[11px] text-slate-500">
            {series && <span>{INTERVAL_LABEL[series.interval]} ·</span>}
            <a href="https://standardbullion.com/market-data" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-900">Data by Standard Bullion</a>
            <span>· Ενδεικτική μετατροπή με ημερήσια ισοτιμία ΕΚΤ</span>
          </p>
        ) : <span />}
        {!fromSettings && (
          <button
            type="button" aria-expanded={expanded} aria-controls={historyId} onClick={() => setExpanded(!expanded)}
            className="-mr-2 ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
          >
            {expanded ? 'Κλείσιμο γραφήματος' : 'Δείτε το γράφημα'}
            <ChevronDown size={15} className={expanded ? 'rotate-180' : undefined} aria-hidden="true" />
          </button>
        )}
      </footer>
    </section>
  );
}
