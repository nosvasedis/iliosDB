import { formatNumber } from '../../utils/numberFormat';
import React, { useMemo } from 'react';
import { ChevronDown } from 'lucide-react';
import { Order, OrderStatus, ProductionBatch, ProductionStage } from '../../types';
import {
  buildInProductionCollapsedProgressSegments,
  buildOrderPipelineProductionStageSegments,
  buildOrderProductionStageSegments,
  buildPartialDeliveryProgressSegments,
  orderStatusShowsProductionProgress,
  orderUsesPartialDeliveryProgress,
} from '../../utils/orderReadiness';
import { getProductionStageLabel } from '../../utils/productionStages';
import {
  ORDER_PRODUCTION_STAGE_BAR_CLASSNAMES,
  POLISHING_PENDING_PRODUCTION_STAGE_STYLES,
  UNBATCHED_PRODUCTION_STAGE_STYLES,
} from './orderProductionBarStyles';

type Props = {
  order: Order;
  batches: ProductionBatch[] | undefined | null;
  ready: boolean;
  /** `mobile` drops the button that opens the stage breakdown. */
  density?: 'desktop' | 'mobile';
  /** Real shipped quantity from DB; used to correctly show unbatched stripe on PartiallyDelivered orders */
  shippedQty?: number;
  /** Replaces the percentage computed from the segments (the list's own readiness figure). */
  percent?: number;
  /** The parent owns the open state and renders `OrderStageBreakdown` where it has room. */
  expanded?: boolean;
  onToggleExpanded?: () => void;
};

type DesktopExpandedBreakdown =
  | { mode: 'inProduction'; stageBreakdown: NonNullable<ReturnType<typeof buildOrderProductionStageSegments>> }
  | { mode: 'partialPipeline'; pipeline: NonNullable<ReturnType<typeof buildOrderPipelineProductionStageSegments>> };

function getStageSegmentBarClass(segment: { kind: 'stage' | 'unbatched'; stage?: ProductionStage; pendingDispatch?: boolean }) {
  if (segment.kind === 'stage' && segment.stage === ProductionStage.Polishing && segment.pendingDispatch === true) {
    return POLISHING_PENDING_PRODUCTION_STAGE_STYLES.bar;
  }
  if (segment.kind === 'stage' && segment.stage !== undefined) {
    return ORDER_PRODUCTION_STAGE_BAR_CLASSNAMES[segment.stage];
  }
  return UNBATCHED_PRODUCTION_STAGE_STYLES.bar;
}

function getStageSegmentLabel(stage: ProductionStage, pendingDispatch?: boolean): string {
  if (stage === ProductionStage.Polishing) {
    return pendingDispatch ? 'Τεχν. • Αναμονή' : 'Τεχν. • Στον Τεχν.';
  }
  return getProductionStageLabel(stage);
}

function getStagePillClass(segment: { kind: 'stage' | 'unbatched'; stage?: ProductionStage; pendingDispatch?: boolean }): string {
  if (segment.kind === 'unbatched') {
    return `${UNBATCHED_PRODUCTION_STAGE_STYLES.bg} ${UNBATCHED_PRODUCTION_STAGE_STYLES.text} ${UNBATCHED_PRODUCTION_STAGE_STYLES.border}`;
  }
  if (segment.stage === ProductionStage.Polishing && segment.pendingDispatch === true) {
    return `${POLISHING_PENDING_PRODUCTION_STAGE_STYLES.bg} ${POLISHING_PENDING_PRODUCTION_STAGE_STYLES.text} ${POLISHING_PENDING_PRODUCTION_STAGE_STYLES.border}`;
  }
  switch (segment.stage) {
    case ProductionStage.AwaitingDelivery:
      return 'bg-indigo-50 text-indigo-700 border-indigo-200';
    case ProductionStage.Waxing:
      return 'bg-slate-100 text-slate-700 border-slate-200';
    case ProductionStage.Casting:
      return 'bg-orange-50 text-orange-700 border-orange-200';
    case ProductionStage.Setting:
      return 'bg-purple-50 text-purple-700 border-purple-200';
    case ProductionStage.Polishing:
      return 'bg-blue-50 text-blue-700 border-blue-200';
    case ProductionStage.Assembly:
      return 'bg-pink-50 text-pink-700 border-pink-200';
    case ProductionStage.Labeling:
      return 'bg-yellow-50 text-yellow-700 border-yellow-200';
    case ProductionStage.Ready:
      return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    default:
      return 'bg-slate-50 text-slate-700 border-slate-200';
  }
}

function getSegmentPillName(
  segment: { kind: 'stage' | 'unbatched'; stage?: ProductionStage; pendingDispatch?: boolean },
  unbatchedPillLabel: string
): string {
  if (segment.kind === 'stage' && segment.stage !== undefined) {
    return getStageSegmentLabel(segment.stage, segment.pendingDispatch);
  }
  return unbatchedPillLabel;
}

function useDesktopExpandedBreakdown(
  order: Order,
  batches: ProductionBatch[] | undefined | null,
  density: 'desktop' | 'mobile',
  shippedQty?: number,
): DesktopExpandedBreakdown | null {
  return useMemo(() => {
    if (density !== 'desktop') return null;
    if (orderUsesPartialDeliveryProgress(order, shippedQty)) {
      const pipeline = buildOrderPipelineProductionStageSegments(order.id, batches);
      if (!pipeline?.segments.length) return null;
      return { mode: 'partialPipeline', pipeline };
    }
    if (order.status === OrderStatus.InProduction || order.status === OrderStatus.Pending) {
      const stageBreakdown = buildOrderProductionStageSegments(order, batches);
      if (!stageBreakdown?.segments.length) return null;
      return { mode: 'inProduction', stageBreakdown };
    }
    return null;
  }, [density, order, batches, shippedQty]);
}

interface StageStripProps {
  segments: Array<{
    kind: 'stage' | 'unbatched';
    stage?: ProductionStage;
    pendingDispatch?: boolean;
    quantity: number;
    pct: number;
  }>;
  unbatchedPillLabel: string;
  unbatchedSegmentTitle: string;
}

function StageStripWithPolishingSplit(props: StageStripProps) {
  const { segments, unbatchedPillLabel, unbatchedSegmentTitle } = props;
  const polishingPendingSegment = segments.find(
    (segment) => segment.kind === 'stage' && segment.stage === ProductionStage.Polishing && segment.pendingDispatch === true
  );
  const polishingDispatchedSegment = segments.find(
    (segment) => segment.kind === 'stage' && segment.stage === ProductionStage.Polishing && segment.pendingDispatch === false
  );
  const hasJoinedPolishingPill = !!polishingPendingSegment && !!polishingDispatchedSegment;
  const polishingPendingQty = polishingPendingSegment?.quantity ?? 0;
  const polishingDispatchedQty = polishingDispatchedSegment?.quantity ?? 0;
  const polishingPillOrder = segments.findIndex(
    (segment) => segment.kind === 'stage' && segment.stage === ProductionStage.Polishing
  );
  return (
    <>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-slate-100">
        {segments.map((segment, index) => {
          const isUnbatched = segment.kind === 'unbatched';
          const label = segment.kind === 'stage' && segment.stage !== undefined
            ? `${getStageSegmentLabel(segment.stage, segment.pendingDispatch)}: ${formatNumber(segment.quantity)} τεμ.`
            : unbatchedSegmentTitle;
          return (
            <div
              key={`${segment.kind}-${segment.kind === 'stage' ? segment.stage : 'unassigned'}-${segment.kind === 'stage' ? segment.pendingDispatch : ''}-${index}`}
              className={`${getStageSegmentBarClass(segment)} min-w-px border-r border-white last:border-r-0 transition-[width] duration-300`}
              style={{
                width: `${segment.pct}%`,
                ...(isUnbatched ? UNBATCHED_PRODUCTION_STAGE_STYLES.barStyle : undefined),
              }}
              title={label}
            />
          );
        })}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {hasJoinedPolishingPill && (
          <span
            className="inline-flex max-w-full overflow-hidden rounded-md border border-slate-200 bg-white"
            style={{ order: polishingPillOrder }}
            title={`Τεχνίτης • Αναμονή: ${formatNumber(polishingPendingQty)} τεμ. · Τεχνίτης • Στον Τεχνίτη: ${formatNumber(polishingDispatchedQty)} τεμ.`}
          >
            <span className="inline-flex min-w-0 items-center gap-1 border-r border-teal-100 bg-teal-50 px-2 py-0.5 text-xs font-medium text-teal-700">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />
              <span className="shrink-0 font-semibold tabular-nums">{formatNumber(polishingPendingQty)}</span>
              <span className="min-w-0 truncate">Αναμονή</span>
            </span>
            <span className="inline-flex min-w-0 items-center gap-1 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700">
              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
              <span className="shrink-0 font-semibold tabular-nums">{formatNumber(polishingDispatchedQty)}</span>
              <span className="min-w-0 truncate">Στον Τεχν.</span>
            </span>
          </span>
        )}
        {segments.filter((segment) => !(hasJoinedPolishingPill && segment.kind === 'stage' && segment.stage === ProductionStage.Polishing)).map((segment, index) => (
          <span
            key={`pill-${segment.kind}-${segment.kind === 'stage' ? segment.stage : 'unbatched'}-${segment.kind === 'stage' ? segment.pendingDispatch : ''}-${index}`}
            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium ${getStagePillClass(segment)}`}
            style={{ order: index }}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${getStageSegmentBarClass(segment)}`}
              style={segment.kind === 'unbatched' ? UNBATCHED_PRODUCTION_STAGE_STYLES.barStyle : undefined}
            />
            <span className="shrink-0 font-semibold tabular-nums">{formatNumber(segment.quantity)}</span>
            <span className="min-w-0 truncate">{getSegmentPillName(segment, unbatchedPillLabel)}</span>
          </span>
        ))}
      </div>
    </>
  );
}

type CollapsedSegment = { qty: number; pct: number; className: string; label: string; style?: React.CSSProperties };

/** Only shipped and ready pieces are progress. Everything else leaves the neutral track bare, so 0% looks empty. */
function trackSegmentClass(segment: CollapsedSegment): { className: string; style?: React.CSSProperties } {
  if (segment.className.includes('amber') || segment.className.includes('slate-300')) return { className: 'bg-transparent' };
  return { className: segment.className, style: segment.style };
}

function useCollapsedProgress(order: Order, batches: ProductionBatch[] | undefined | null, shippedQty?: number) {
  const partial = orderUsesPartialDeliveryProgress(order, shippedQty)
    ? buildPartialDeliveryProgressSegments(order, batches, shippedQty)
    : null;
  const inProd =
    !partial && (order.status === OrderStatus.InProduction || order.status === OrderStatus.Pending)
      ? buildInProductionCollapsedProgressSegments(order, batches)
      : null;
  return { partial, inProd };
}

/**
 * Παραγγελίες list: progress next to status.
 * Σε Παραγωγή / Μερική Παράδοση: συμπαγής μπάρα. Σε desktop το βέλος ανοίγει την ανάλυση (`OrderStageBreakdown`).
 */
export function OrderListProgressBar({ order, batches, ready, density = 'desktop', shippedQty, percent, expanded = false, onToggleExpanded }: Props) {
  const { partial, inProd } = useCollapsedProgress(order, batches, shippedQty);
  if (!orderStatusShowsProductionProgress(order.status) || ready) return null;

  const progress = partial && partial.segments.length > 0
    ? {
        segments: partial.segments,
        percent: partial.overallCompletePercent,
        title: `${partial.summaryTitle} · Σύνολο παραγγελίας: ${formatNumber(partial.itemsTotal)} τεμ. · Ποσοστό ολοκλήρωσης: ${formatNumber(partial.overallCompletePercent)}% (παραδοθέντα + έτοιμα) · Σκούρο γκρι: παραδόθηκαν, πράσινο: έτοιμα προς αποστολή, ανοιχτό γκρι: σε παραγωγή ή χωρίς ενεργή παραγωγή`,
      }
    : inProd && inProd.segments.length > 0
      ? {
          segments: inProd.segments,
          percent: inProd.readyPercentVsOrder,
          title: `${inProd.summaryTitle} · Σύνολο παραγγελίας: ${formatNumber(inProd.itemsTotal)} τεμ. · Έτοιμα: ${formatNumber(inProd.readyPercentVsOrder)}% όλης της παραγγελίας · Πράσινο: έτοιμα, ανοιχτό γκρι: σε παραγωγή ή εκτός παρτίδας`,
        }
      : null;
  if (!progress) return null;

  const shownPercent = percent ?? progress.percent;
  const mobile = density === 'mobile';

  return (
    <div className="flex w-full min-w-0 max-w-full items-center gap-2" title={progress.title}>
      <div
        role="progressbar"
        aria-label="Πρόοδος παραγγελίας"
        aria-valuenow={Math.round(shownPercent)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="flex h-1.5 min-w-14 flex-1 overflow-hidden rounded-full bg-slate-200"
      >
        {progress.segments.map((segment, idx) => {
          const look = trackSegmentClass(segment);
          return (
            <div
              key={idx}
              className={`${look.className} min-w-px shrink-0 transition-[width] duration-300`}
              style={{ width: `${segment.pct}%`, ...look.style }}
              title={segment.label}
            />
          );
        })}
      </div>
      <span className={`shrink-0 text-right font-medium tabular-nums text-slate-600 ${mobile ? 'min-w-8 text-[11px]' : 'min-w-9 text-xs'}`}>
        {formatNumber(shownPercent)}%
      </span>
      {!mobile && onToggleExpanded ? (
        <button
          type="button"
          className="-mx-1 grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-400 transition-colors hover:bg-slate-200/60 hover:text-slate-900"
          aria-expanded={expanded}
          aria-label={expanded ? 'Σύμπτυξη ανάλυσης σταδίων' : 'Ανάπτυξη ανάλυσης σταδίων'}
          title={expanded ? 'Σύμπτυξη ανάλυσης σταδίων παραγωγής' : 'Ανάπτυξη ανάλυσης σταδίων παραγωγής'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleExpanded();
          }}
        >
          <ChevronDown size={15} className={`transition-transform ${expanded ? 'rotate-180' : ''}`} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}

const LEGEND_DOT = 'h-2 w-2 shrink-0 rounded-full';

function LegendItem({ dot, label, qty }: { dot: string; label: string; qty: number }) {
  if (qty <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-600">
      <span className={`${LEGEND_DOT} ${dot}`} aria-hidden />
      {label} <span className="font-semibold tabular-nums text-slate-900">{formatNumber(qty)}</span>
    </span>
  );
}

/** Where the pieces of an order are, stage by stage. Opens under the row of the orders list. */
export function OrderStageBreakdown({ order, batches, shippedQty }: Pick<Props, 'order' | 'batches' | 'shippedQty'>) {
  const breakdown = useDesktopExpandedBreakdown(order, batches, 'desktop', shippedQty);
  const { partial, inProd } = useCollapsedProgress(order, batches, shippedQty);

  if (partial) {
    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span className="text-xs font-semibold text-slate-900">Μερική παράδοση</span>
          <LegendItem dot="bg-slate-600" label="Παραδόθηκαν" qty={partial.shippedQty} />
          <LegendItem dot="bg-emerald-500" label="Έτοιμα" qty={partial.readyQty} />
          <LegendItem dot="bg-amber-300" label="Σε παραγωγή" qty={partial.wipQty} />
          <LegendItem dot="bg-slate-300" label="Χωρίς ενεργή παραγωγή" qty={partial.remainderQty} />
        </div>
        {breakdown?.mode === 'partialPipeline' ? (
          <div>
            <StageStripWithPolishingSplit
              segments={breakdown.pipeline.segments}
              unbatchedPillLabel="Λοιπά"
              unbatchedSegmentTitle="Λοιπά"
            />
            <p className="mt-2 text-xs text-slate-500">
              Η μπάρα ανά στάδιο αφορά μόνο τα <span className="font-semibold text-slate-700">{formatNumber(partial.batchTotal)}</span> τεμ. που
              βρίσκονται ακόμη σε παρτίδες παραγωγής.
            </p>
          </div>
        ) : (
          <p className="text-xs text-slate-500">
            Δεν υπάρχουν ενεργές παρτίδες για ανάλυση σταδίου: όλα τα υπόλοιπα τεμάχια έχουν ήδη φύγει από την παραγωγή.
          </p>
        )}
      </div>
    );
  }

  if (!inProd || breakdown?.mode !== 'inProduction') return null;
  const { stageBreakdown } = breakdown;
  return (
    <div>
      <div className="mb-2 text-xs font-semibold text-slate-900">Ανάλυση ανά στάδιο</div>
      <StageStripWithPolishingSplit
        segments={stageBreakdown.segments}
        unbatchedPillLabel="Χωρίς παρτίδα"
        unbatchedSegmentTitle={`Δεν έχουν μπει ακόμη σε παρτίδα παραγωγής: ${formatNumber(stageBreakdown.segments.find((s) => s.kind === 'unbatched')?.quantity ?? 0)} τεμ.`}
      />
      {stageBreakdown.assignedQty < stageBreakdown.totalQty && (
        <p className="mt-2 text-xs text-slate-500">
          Το γκρι τμήμα είναι ποσότητα που δεν έχει ακόμη μπει σε παρτίδα παραγωγής.
        </p>
      )}
    </div>
  );
}
