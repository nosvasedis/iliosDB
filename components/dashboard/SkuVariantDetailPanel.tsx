import { formatCount, formatDecimal, formatNumber } from '../../utils/numberFormat';
import React, { useState } from 'react';
import { AlertTriangle, BarChart3, Gift, Wand2 } from 'lucide-react';
import { isSpecialCreationSku } from '../../utils/specialCreationSku';
import { Gender } from '../../types';
import { formatCurrency } from '../../utils/pricingEngine';
import { getSkuFinishTextColor, getSkuStoneTextColor } from '../../utils/skuColoring';
import { getVariantComponents, type VariantDescriptionSource } from '../../utils/pricingEngine';
import SkuColorizedText from '../SkuColorizedText';
import EmptyState from '../ui/EmptyState';
import { Button, PageTabs, ProgressBar, StatusPill } from '../ui/kit';
import SpecialCreationNote from '../SpecialCreationNote';
import {
  type SkuTraitBreakdownRow,
  type SkuVariantDetail,
  formatMonthLabel,
} from '../../features/dashboard/skuVariantAnalytics';

type DetailTab = 'summary' | 'customers' | 'lines' | 'backlog';

interface Props {
  detail: SkuVariantDetail | null;
  gender?: Gender;
  /** Its variants say which multicolour stones a MUL code stands for. */
  product?: VariantDescriptionSource;
  onSelectVariant?: (variantSuffix: string, itemNote?: string | null) => void;
  /** Narrows a finish/stone search by one more word, e.g. «Λαμπραδορίτης». */
  onRefine?: (word: string) => void;
  canRefine?: { finish: boolean; stone: boolean };
}

/** «Όλα τα επίχρυσα» can be thousands of lines. */
const LINES_SHOWN = 100;

const COST_PARTS = [
  { key: 'silver', label: 'Ασήμι', bar: 'bg-slate-500' },
  { key: 'labor', label: 'Εργασία', bar: 'bg-gold-500' },
  { key: 'materials', label: 'Υλικά', bar: 'bg-emerald-600' },
] as const;

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <h3 className="mb-2 text-sm font-semibold text-slate-900">{children}</h3>;
}

function Kpi({ label, value, tone }: { label: string; value: string; tone?: 'positive' | 'negative' }) {
  return (
    <div className="min-w-0">
      <p className="truncate text-xs text-slate-500">{label}</p>
      <p
        className={`mt-0.5 truncate text-base font-semibold tabular-nums ${
          tone === 'negative' ? 'text-red-700' : tone === 'positive' ? 'text-emerald-700' : 'text-slate-900'
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function TimelineBars({ timeline }: { timeline: SkuVariantDetail['timeline'] }) {
  if (timeline.length === 0) return null;
  const maxQty = Math.max(...timeline.map((p) => p.quantity), 1);

  return (
    <div>
      <SectionLabel>Πωλήσεις ανά μήνα</SectionLabel>
      <div className="flex h-28 items-end gap-1.5 border-b border-slate-200">
        {timeline.map((point) => (
          <div key={point.monthKey} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${formatMonthLabel(point.monthKey)}: ${formatNumber(point.quantity)} τεμ.`}>
            <span className="text-[11px] font-semibold tabular-nums text-slate-700">{formatNumber(point.quantity)}</span>
            <div
              className="w-full max-w-8 rounded-t-xs bg-slate-700"
              style={{ height: `${Math.max(4, (point.quantity / maxQty) * 72)}px` }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5" aria-hidden>
        {timeline.map((point) => (
          <span key={point.monthKey} className="min-w-0 flex-1 truncate text-center text-[11px] text-slate-500">{formatMonthLabel(point.monthKey)}</span>
        ))}
      </div>
    </div>
  );
}

function TraitBreakdown({ title, rows, total, onPick }: { title: string; rows: SkuTraitBreakdownRow[]; total: number; onPick?: (label: string) => void }) {
  const [showAll, setShowAll] = useState(false);
  if (rows.length < 2) return null;
  return (
    <div>
      <SectionLabel>{title}</SectionLabel>
      <div className="divide-y divide-slate-100 border-y border-slate-100">
        {(showAll ? rows : rows.slice(0, 8)).map((row) => {
          const share = total > 0 ? (row.quantity / total) * 100 : 0;
          const content = (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-slate-900">{row.label}</span>
                <span className="mt-1 flex items-center gap-2">
                  <ProgressBar tone="neutral" value={share} label="Μερίδιο τεμαχίων" className="flex-1" />
                  <span className="w-12 shrink-0 text-right text-xs tabular-nums text-slate-500">{formatDecimal(share, 1)}%</span>
                </span>
              </span>
              <span className="w-28 shrink-0 text-right">
                <span className="block text-sm font-semibold tabular-nums text-slate-900">{formatNumber(row.quantity)} τεμ.</span>
                <span className="block text-xs tabular-nums text-slate-500">{formatCurrency(row.revenue)}</span>
              </span>
            </>
          );
          return onPick
            ? <button key={row.key} type="button" onClick={() => onPick(row.label)} title={`Μόνο: ${row.label}`} className="flex w-full items-center gap-3 px-1 py-2.5 text-left transition-colors hover:bg-slate-50">{content}</button>
            : <div key={row.key} className="flex items-center gap-3 px-1 py-2.5">{content}</div>;
        })}
      </div>
      {rows.length > 8 && !showAll ? <button type="button" onClick={() => setShowAll(true)} className="mt-1 min-h-11 text-sm font-semibold text-laurel-700 hover:text-laurel-900">Δείτε και τα {formatNumber(rows.length)}</button> : null}
    </div>
  );
}

export default function SkuVariantDetailPanel({ detail, gender, product, onSelectVariant, onRefine, canRefine }: Props) {
  const [tab, setTab] = useState<DetailTab>('summary');
  const [lineLimit, setLineLimit] = useState(LINES_SHOWN);

  if (!detail) {
    return (
      <EmptyState
        variant="plain"
        icon={BarChart3}
        title="Επιλέξτε κωδικό από την κατάταξη"
        hint="ή αναζητήστε κωδικό για ανάλυση πωλήσεων, πελατών και αποστολών της περιόδου."
        className="h-full"
      />
    );
  }

  const suffix = detail.variantSuffix;
  const { finish, stone } = getVariantComponents(suffix, gender, product);
  const finishColor = getSkuFinishTextColor(finish.code);
  const stoneColor = getSkuStoneTextColor(stone.code);
  const { summary } = detail;
  const costTotal = summary.costBreakdown.silver + summary.costBreakdown.labor + summary.costBreakdown.materials;
  const isSpecial = isSpecialCreationSku(detail.sku);

  const tabs: { id: DetailTab; label: string; count?: number }[] = [
    { id: 'summary', label: 'Σύνοψη' },
    { id: 'customers', label: 'Πελάτες', count: detail.customers.length },
    { id: 'lines', label: 'Πωλήσεις', count: detail.lines.length },
    ...(detail.backlog.quantity > 0 ? [{ id: 'backlog' as const, label: 'Εκκρεμεί', count: detail.backlog.quantity }] : []),
  ];
  const activeTab = tabs.some((t) => t.id === tab) ? tab : 'summary';

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-5 pt-4">
        <div className="flex flex-wrap items-center gap-2">
          {detail.group ? (
            <>
              <h3 className="text-lg font-semibold text-slate-900 sm:text-xl">{detail.group.label}</h3>
              <StatusPill tone="info">{formatCount(detail.group.codeCount, 'παραλλαγή', 'παραλλαγές')}</StatusPill>
            </>
          ) : <SkuColorizedText sku={detail.sku} suffix={detail.variantSuffix} gender={gender} className="text-lg sm:text-xl" />}
          {detail.isMasterAggregate && (
            <StatusPill tone="info">Όλες οι παραλλαγές</StatusPill>
          )}
        </div>
        <SpecialCreationNote sku={detail.sku} note={detail.itemNote} className="mt-2" />

        {!detail.isMasterAggregate && !detail.group && (
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs font-semibold">
            <span className="rounded-md bg-slate-100 px-2 py-1">
              <span className={finishColor}>{finish.name || 'Λουστρέ'}</span>
            </span>
            {stone.code && (
              <span className="rounded-md bg-slate-100 px-2 py-1">
                <span className={stoneColor}>{stone.name}</span>
              </span>
            )}
          </div>
        )}

        <PageTabs<DetailTab>
          className="-mx-5 mt-3 px-5"
          label="Ενότητες ανάλυσης"
          value={activeTab}
          onChange={setTab}
          options={tabs.map((t) => ({ value: t.id, label: t.label, count: t.count || undefined }))}
        />
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
        {activeTab === 'summary' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
              <Kpi label="Τεμάχια" value={formatNumber(summary.quantity)} />
              <Kpi label="Έσοδα" value={formatCurrency(summary.revenue)} />
              <Kpi label="Κέρδος" value={formatCurrency(summary.profit)} tone={summary.profit < 0 ? 'negative' : 'positive'} />
              <Kpi label="Μένουν στα 100 €" value={summary.revenue > 0 ? `${formatDecimal(summary.margin, 0)} €` : '—'} />
              <Kpi label="Πελάτες" value={formatNumber(summary.customerCount)} />
              <Kpi label="Παραγγελίες" value={formatNumber(summary.orderCount)} />
              <Kpi label="Αποστολές" value={formatNumber(summary.shipmentCount)} />
              <Kpi label="Ασήμι" value={`${formatDecimal(summary.silverWeightGrams, 1)} g`} />
            </div>

            {isSpecial && (
              <div className="flex items-start gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-700">
                <Wand2 size={14} className="mt-0.5 shrink-0 text-slate-500" aria-hidden />
                Ειδική κατασκευή: τα έσοδα είναι πραγματικά, το κόστος και το κέρδος είναι εκτίμηση με το μέσο ποσοστό κόστους του καταλόγου.
              </div>
            )}

            {(summary.priceOverrideCount > 0 || summary.giftQuantity > 0 || summary.profit < 0) && (
              <div className="space-y-2">
                {summary.priceOverrideCount > 0 && (
                  <div className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-900">
                    <AlertTriangle size={14} className="shrink-0 text-amber-700" aria-hidden />
                    {formatNumber(summary.priceOverrideCount)} γραμμ{summary.priceOverrideCount === 1 ? 'ή' : 'ές'} με χειροκίνητη τιμή
                  </div>
                )}
                {summary.giftQuantity > 0 && (
                  <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700">
                    <Gift size={14} className="shrink-0 text-slate-500" aria-hidden />
                    {formatNumber(summary.giftQuantity)} τεμάχια δώρο (0 € έσοδα, το κόστος παραγωγής μετράει)
                  </div>
                )}
                {summary.profit < 0 && (
                  <div className="rounded-xl bg-red-50 px-3 py-2.5 text-xs leading-relaxed text-red-800">
                    <p className="font-semibold">Γιατί αρνητικό κέρδος;</p>
                    <p className="mt-0.5">
                      {summary.giftQuantity > 0 && <span>{formatNumber(summary.giftQuantity)} τεμ. δώρο — το κόστος μετράει ως ζημία. </span>}
                      {summary.belowCostQuantity > 0 && <span>{formatNumber(summary.belowCostQuantity)} τεμ. πουλήθηκαν κάτω από το εκτιμώμενο κόστος. </span>}
                      {summary.giftQuantity === 0 && summary.belowCostQuantity === 0 && <span>Το συνολικό κόστος παραγωγής υπερβαίνει τα έσοδα.</span>}
                    </p>
                  </div>
                )}
              </div>
            )}

            <div>
              <SectionLabel>Κατανομή κόστους · {formatCurrency(costTotal)}</SectionLabel>
              <div className="flex h-2 gap-px overflow-hidden rounded-full bg-slate-100">
                {costTotal > 0 && COST_PARTS.map((part) => (
                  <div key={part.key} className={part.bar} style={{ width: `${(summary.costBreakdown[part.key] / costTotal) * 100}%` }} />
                ))}
              </div>
              <div className="mt-3 grid grid-cols-3 gap-4">
                {COST_PARTS.map((part) => (
                  <div key={part.key} className="min-w-0">
                    <p className="flex items-center gap-1.5 text-xs text-slate-500">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${part.bar}`} />
                      {part.label}
                    </p>
                    <p className="truncate text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(summary.costBreakdown[part.key])}</p>
                  </div>
                ))}
              </div>
            </div>

            <TimelineBars timeline={detail.timeline} />

            {detail.group && (
              <>
                <TraitBreakdown title="Ανά φινίρισμα" rows={detail.group.finishes} total={summary.quantity} onPick={canRefine?.finish ? onRefine : undefined} />
                <TraitBreakdown title="Ανά πέτρα" rows={detail.group.stones} total={summary.quantity} onPick={canRefine?.stone ? onRefine : undefined} />
                <TraitBreakdown title="Ανά είδος" rows={detail.group.categories} total={summary.quantity} />
              </>
            )}

            {detail.variantBreakdown && detail.variantBreakdown.length > 0 && (
              <div>
                <SectionLabel>Ανά παραλλαγή</SectionLabel>
                <div className="divide-y divide-slate-100 border-y border-slate-100">
                  {detail.variantBreakdown.map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      onClick={() => onSelectVariant?.(row.variantSuffix, row.itemNote)}
                      className="flex w-full items-center justify-between gap-3 px-1 py-2.5 text-left transition-colors hover:bg-slate-50"
                    >
                      <div className="min-w-0">
                        <SkuColorizedText sku={detail.sku} suffix={row.variantSuffix} gender={gender} className="text-sm" />
                        <SpecialCreationNote sku={detail.sku} note={row.itemNote} compact className="mt-1" />
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(row.quantity)} τεμ.</p>
                        <p className="text-xs text-slate-500">{formatCurrency(row.revenue)}</p>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {detail.sellers.length > 0 && (
              <div>
                <SectionLabel>Πλασιέδες</SectionLabel>
                <div className="divide-y divide-slate-100 border-y border-slate-100">
                  {detail.sellers.map((seller) => (
                    <div key={seller.id} className="flex items-center justify-between gap-3 px-1 py-2.5">
                      <span className="truncate text-sm font-medium text-slate-800">{seller.name}</span>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(seller.quantity)} τεμ.</p>
                        <p className="text-xs text-slate-500">{formatCurrency(seller.revenue)}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'customers' && (
          detail.customers.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500">Δεν βρέθηκαν πελάτες.</p>
          ) : (
            <div className="divide-y divide-slate-100 border-y border-slate-100">
              {detail.customers.map((customer, index) => (
                <div key={customer.id} className="flex items-center gap-3 px-1 py-2.5">
                  <span className="w-5 shrink-0 text-right text-xs tabular-nums text-slate-500">{formatNumber(index + 1)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-slate-900">{customer.name}</p>
                    <div className="mt-1 flex items-center gap-2">
                      <ProgressBar tone="neutral" value={customer.quantityShare} label="Μερίδιο τεμαχίων" className="flex-1" />
                      <span className="shrink-0 text-xs tabular-nums text-slate-500">
                        {formatDecimal(customer.quantityShare, 1)}% · {formatNumber(customer.orderCount)} παραγγ.
                      </span>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(customer.quantity)} τεμ.</p>
                    <p className="text-xs text-slate-500">{formatCurrency(customer.revenue)}</p>
                    <p className={`text-xs font-medium tabular-nums ${customer.profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                      {formatCurrency(customer.profit)}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {activeTab === 'lines' && (
          <>
            <p className="mb-3 text-xs text-slate-500">Κάθε γραμμή είναι μία αποστολή ή πώληση{detail.group ? '' : ' αυτού του κωδικού'}.</p>
            {detail.lines.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">Δεν βρέθηκαν γραμμές πώλησης.</p>
            ) : (
              <div className="divide-y divide-slate-100 border-y border-slate-100">
                {detail.lines.slice(0, lineLimit).map((line, index) => {
                  const dateStr = new Date(line.date).toLocaleDateString('el-GR', { day: 'numeric', month: 'short', year: 'numeric' });
                  const isGift = line.net <= 0.001;
                  return (
                    <div
                      key={`${line.orderId}-${line.shipmentId ?? 'legacy'}-${line.lineId ?? 'noline'}-${line.date}-${index}`}
                      className="px-1 py-3"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {detail.group && <SkuColorizedText sku={line.sku} suffix={line.variantSuffix || ''} gender={line.gender} className="text-sm" />}
                          <p className="truncate text-sm font-medium text-slate-900">{line.customerName}</p>
                          <SpecialCreationNote sku={line.sku} note={line.itemNote} compact className="mt-1" />
                          <p className="mt-0.5 text-xs text-slate-500">
                            {dateStr} · <span className="font-mono">#{line.orderId.slice(-8)}</span>
                            {line.shipmentNumber != null ? ` · Αποστολή ${formatNumber(line.shipmentNumber)}` : ''}
                            {line.sellerName ? ` · ${line.sellerName}` : ''}
                          </p>
                        </div>
                        <div className="shrink-0 text-right">
                          <p className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(line.quantity)} × {formatCurrency(line.unitPrice)}</p>
                          <p className="text-xs text-slate-500">{formatCurrency(line.net)}</p>
                          <p className={`text-xs font-medium tabular-nums ${line.profit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>{formatCurrency(line.profit)}</p>
                        </div>
                      </div>
                      {(line.priceOverride || line.costWarning || isGift || line.costSource === 'special_estimate') && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {line.costSource === 'special_estimate' && <StatusPill tone="neutral">Εκτιμώμενο κόστος</StatusPill>}
                          {isGift && <StatusPill tone="neutral">Δώρο (0 €)</StatusPill>}
                          {line.priceOverride && <StatusPill tone="warning">Χειροκίνητη τιμή</StatusPill>}
                          {line.costWarning && <StatusPill tone="danger">{line.costWarning}</StatusPill>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
            {detail.lines.length > lineLimit && (
              <Button className="mt-3" onClick={() => setLineLimit((limit) => limit + LINES_SHOWN)}>Δείτε περισσότερες ({formatNumber(detail.lines.length - lineLimit)} ακόμη)</Button>
            )}
          </>
        )}

        {activeTab === 'backlog' && (
          <div className="space-y-3">
            <div>
              <p className="text-xs text-slate-500">Εκκρεμεί αποστολή</p>
              <p className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">
                {formatNumber(detail.backlog.quantity)} τεμ. · {formatCurrency(detail.backlog.net)}
              </p>
            </div>
            <div className="divide-y divide-slate-100 border-y border-slate-100">
              {detail.backlog.lines.map((line, index) => (
                <div key={`backlog-${line.orderId}-${index}`} className="flex items-start justify-between gap-3 px-1 py-2.5">
                  <div className="min-w-0">
                    {detail.group && <SkuColorizedText sku={line.sku} suffix={line.variantSuffix || ''} gender={line.gender} className="text-sm" />}
                    <p className="truncate text-sm font-medium text-slate-900">{line.customerName}</p>
                    <SpecialCreationNote sku={line.sku} note={line.itemNote} compact className="mt-1" />
                    <p className="mt-0.5 font-mono text-xs text-slate-500">#{line.orderId.slice(-8)}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold tabular-nums text-slate-900">{formatNumber(line.quantity)} τεμ.</p>
                    <p className="text-xs text-slate-500">{formatCurrency(line.net)}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
