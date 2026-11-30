import React from 'react';
import { Check, PauseCircle } from 'lucide-react';
import type { Customer, Product } from '../../../types';
import {
  REPAIR_STEPS,
  describeVariant,
  formatGreekMoney,
  formatGreekNumber,
  highlightSegments,
  type ConsignmentProgress,
  type CustomerSearchSource,
  type CustomerServiceStats,
} from '../../../features/customerService';
import { customerPhones } from '../../../features/customers/customerPhones';
import { resolveCustomerLocation } from '../../../features/customers/customerLocation';
import { locationText } from '../../customers/customerUi';
import { getSkuFinishBadgeSurface, getSkuFinishTextColor, getSkuStoneTextColor } from '../../../utils/skuColoring';
import SkuColorizedText from '../../SkuColorizedText';

/** Κείμενο με επισημασμένα τα γράμματα που ταιριάζουν στην αναζήτηση. */
export function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightSegments(text, query).map((segment, index) => (segment.hit
        ? <mark key={index} className="rounded-sm bg-amber-200/70 text-inherit">{segment.text}</mark>
        : <React.Fragment key={index}>{segment.text}</React.Fragment>))}
    </>
  );
}

// ──────────────────────────────────────────────
//  Πελάτης
// ──────────────────────────────────────────────

/** «Θεσσαλονίκη · 69…» — ό,τι ξεχωρίζει δύο πελάτες με παρόμοιο όνομα. */
export function customerCaption(customer: CustomerSearchSource | Customer | undefined | null): { town: string; phone: string } {
  if (!customer) return { town: '', phone: '' };
  const source = customer as Customer;
  const town = source.address ? locationText(resolveCustomerLocation(source)) || '' : '';
  const phones = customerPhones(source);
  const phone = (phones.mobile_phone || phones.landline_phone || phones.phone_unclassified || '').split(' / ')[0] || '';
  return { town, phone };
}

const STAT_CHIP = 'inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[10px] font-bold ring-1';

/** Τι εκκρεμεί με αυτόν τον πελάτη, με μια ματιά. */
export function CustomerStatChips({ stats, focus = 'both' }: { stats?: CustomerServiceStats; focus?: 'consignments' | 'repairs' | 'both' }) {
  if (!stats) return null;
  const consignments = focus !== 'repairs';
  const repairs = focus !== 'consignments';
  const due = (consignments ? stats.consignmentDue : 0) + (repairs ? stats.repairDue : 0);
  const chips: React.ReactNode[] = [];
  if (consignments && stats.piecesOut > 0) chips.push(<span key="pieces" className={`${STAT_CHIP} bg-indigo-50 text-indigo-700 ring-indigo-100`}>{formatGreekNumber(stats.piecesOut)} τεμ. σε παρακαταθήκη</span>);
  if (consignments && stats.overdue > 0) chips.push(<span key="overdue" className={`${STAT_CHIP} bg-rose-50 text-rose-700 ring-rose-100`}>εκπρόθεσμος επανέλεγχος</span>);
  if (repairs && stats.openRepairs > 0) chips.push(<span key="repairs" className={`${STAT_CHIP} bg-sky-50 text-sky-800 ring-sky-100`}>{formatGreekNumber(stats.openRepairs)} {stats.openRepairs === 1 ? 'ανοιχτή επισκευή' : 'ανοιχτές επισκευές'}</span>);
  if (repairs && stats.readyRepairs > 0) chips.push(<span key="ready" className={`${STAT_CHIP} bg-emerald-50 text-emerald-700 ring-emerald-100`}>{formatGreekNumber(stats.readyRepairs)} προς παράδοση</span>);
  if (due > 0) chips.push(<span key="due" className={`${STAT_CHIP} bg-amber-50 text-amber-800 ring-amber-200`}>οφείλει {formatGreekMoney(due)}</span>);
  if (chips.length === 0) return null;
  return <span className="flex flex-wrap gap-1">{chips}</span>;
}

// ──────────────────────────────────────────────
//  Κωδικοί
// ──────────────────────────────────────────────

/** Μέταλλο και πέτρα του κωδικού, γραμμένα ολογράφως. */
export function VariantTags({ suffix, gender, size }: { suffix?: string | null; gender?: Product['gender']; size?: string | null }) {
  const variant = describeVariant(suffix, gender);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {(suffix || variant.stoneName) && variant.finishName && (
        <span className={`rounded-md border px-1.5 py-px text-[10px] font-bold ${getSkuFinishBadgeSurface(variant.finishCode)} ${variant.finishCode ? getSkuFinishTextColor(variant.finishCode) : 'text-slate-500'}`}>{variant.finishName}</span>
      )}
      {variant.stoneName && (
        <span className={`rounded-md border border-slate-200 bg-white px-1.5 py-px text-[10px] font-bold ${getSkuStoneTextColor(variant.stoneCode)}`}>{variant.stoneName}</span>
      )}
      {size ? <span className="rounded-md bg-slate-900 px-1.5 py-px text-[10px] font-bold text-white">Μέγ. {size}</span> : null}
    </span>
  );
}

const CODE_SIZES = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' } as const;

/** Ο χρωματισμένος κωδικός, όπως στο μητρώο. */
export function SkuCode({ sku, suffix, gender, size = 'md' }: { sku: string; suffix?: string | null; gender?: Product['gender']; size?: keyof typeof CODE_SIZES }) {
  return <SkuColorizedText sku={sku} suffix={suffix || ''} gender={gender} mono className={`whitespace-nowrap ${CODE_SIZES[size]}`} />;
}

// ──────────────────────────────────────────────
//  Πρόοδος
// ──────────────────────────────────────────────

/** Πόσα πουλήθηκαν, πόσα γύρισαν και πόσα είναι ακόμη στον πελάτη. */
export function ConsignmentProgressBar({ progress, handedOff, size = 'sm' }: { progress: ConsignmentProgress; handedOff: boolean; size?: 'sm' | 'lg' }) {
  const total = Math.max(1, progress.total);
  const segments = handedOff
    ? [
      { key: 'sold', label: 'πουλήθηκαν', value: progress.sold, bar: 'bg-emerald-500', dot: 'bg-emerald-500' },
      { key: 'returned', label: 'επιστράφηκαν', value: progress.returned, bar: 'bg-rose-300', dot: 'bg-rose-300' },
      { key: 'pending', label: 'στον πελάτη', value: progress.pending, bar: 'bg-indigo-500', dot: 'bg-indigo-500' },
    ]
    : [{ key: 'waiting', label: 'προς παράδοση', value: progress.total, bar: 'bg-violet-200', dot: 'bg-violet-300' }];
  return (
    <div>
      <div className={`flex w-full gap-0.5 overflow-hidden rounded-full bg-slate-100 ${size === 'lg' ? 'h-3' : 'h-1.5'}`} role="img" aria-label={segments.map((segment) => `${segment.value} ${segment.label}`).join(', ')}>
        {segments.filter((segment) => segment.value > 0).map((segment) => (
          <span key={segment.key} className={`h-full ${segment.bar}`} style={{ width: `${(segment.value / total) * 100}%` }} />
        ))}
      </div>
      <div className={`mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 ${size === 'lg' ? 'text-xs' : 'text-[11px]'} text-slate-500`}>
        {segments.filter((segment) => segment.value > 0).map((segment) => (
          <span key={segment.key} className="inline-flex items-center gap-1">
            <span className={`h-1.5 w-1.5 rounded-full ${segment.dot}`} />
            <strong className="font-black tabular-nums text-slate-700">{formatGreekNumber(segment.value)}</strong> {segment.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/** Η διαδρομή της επισκευής: πού βρίσκεται και τι μένει. */
export function RepairStepper({ current, held = false, stopped, size = 'sm' }: { current: number; held?: boolean; stopped?: string; size?: 'sm' | 'lg' }) {
  if (stopped) {
    return <div className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-center text-[11px] font-bold text-slate-500">{stopped}</div>;
  }
  const done = current >= REPAIR_STEPS.length - 1;
  if (size === 'sm') {
    return (
      <div role="img" aria-label={`Στάδιο: ${REPAIR_STEPS[current]?.label}${held ? ' (σε αναμονή)' : ''}`}>
        <div className="flex gap-1">
          {REPAIR_STEPS.map((step, index) => (
            <span key={step.key} className={`h-1.5 flex-1 rounded-full ${index < current || done ? 'bg-emerald-500' : index === current ? (held ? 'bg-amber-400' : 'bg-sky-500') : 'bg-slate-100'}`} />
          ))}
        </div>
        <div className="mt-1 flex items-center justify-between text-[11px]">
          <span className={`inline-flex items-center gap-1 font-bold ${held ? 'text-amber-700' : done ? 'text-emerald-700' : 'text-sky-700'}`}>
            {held && <PauseCircle size={11} />}
            {held ? `Σε αναμονή · ${REPAIR_STEPS[current]?.label}` : REPAIR_STEPS[current]?.label}
          </span>
          <span className="tabular-nums text-slate-400">{current + 1}/{REPAIR_STEPS.length}</span>
        </div>
      </div>
    );
  }
  return (
    <ol className="flex items-start" aria-label="Πορεία επισκευής">
      {REPAIR_STEPS.map((step, index) => {
        const completed = index < current || done;
        const active = !completed && index === current;
        return (
          <li key={step.key} className="relative flex min-w-0 flex-1 flex-col items-center gap-1.5" aria-current={active ? 'step' : undefined}>
            {index > 0 && <span className={`absolute right-1/2 top-3.5 h-0.5 w-full -translate-y-1/2 ${index <= current ? 'bg-emerald-500' : 'bg-slate-200'}`} />}
            <span className={`relative z-10 flex h-7 w-7 items-center justify-center rounded-full text-[11px] font-black ring-4 ring-white ${completed ? 'bg-emerald-500 text-white' : active ? (held ? 'bg-amber-400 text-white' : 'bg-sky-600 text-white') : 'bg-slate-100 text-slate-400'}`}>
              {completed ? <Check size={14} strokeWidth={3} /> : active && held ? <PauseCircle size={14} /> : index + 1}
            </span>
            <span className={`max-w-full truncate text-[10px] font-bold ${active ? 'text-slate-900' : 'text-slate-400'}`}>{step.label}</span>
          </li>
        );
      })}
    </ol>
  );
}
