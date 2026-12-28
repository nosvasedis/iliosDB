import React from 'react';
import type { Customer, Product } from '../../types';
import { describeVariant, highlightSegments, type CustomerNote, type CustomerSearchSource } from '../../features/records';
import { customerPhones } from '../../features/customers/customerPhones';
import { resolveCustomerLocation } from '../../features/customers/customerLocation';
import { locationText } from '../customers/customerUi';
import { getSkuFinishBadgeSurface, getSkuFinishTextColor, getSkuStoneTextColor } from '../../utils/skuColoring';
import SkuColorizedText from '../SkuColorizedText';

/** Κείμενο με επισημασμένα τα γράμματα που ταιριάζουν στην αναζήτηση. */
export function Highlight({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightSegments(text, query).map((segment, index) => (segment.hit
        ? <mark key={index} className="rounded-sm bg-gold-200/70 text-inherit">{segment.text}</mark>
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

const CHIP_TONE = {
  external: 'bg-violet-50 text-violet-700',
  danger: 'bg-red-50 text-red-700',
  info: 'bg-sky-50 text-sky-800',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-800',
} as const;

/** Τι εκκρεμεί με αυτόν τον πελάτη, με μια ματιά. */
export function CustomerNoteChips({ note }: { note?: CustomerNote }) {
  if (!note || note.chips.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {note.chips.map((chip) => <span key={chip.text} className={`inline-flex items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-medium ${CHIP_TONE[chip.tone]}`}>{chip.text}</span>)}
    </span>
  );
}

// ──────────────────────────────────────────────
//  Κωδικοί
// ──────────────────────────────────────────────

/** Μέταλλο και πέτρα του κωδικού, γραμμένα ολογράφως. */
export function VariantTags({ suffix, gender, size, product }: { suffix?: string | null; gender?: Product['gender']; size?: string | null; product?: Product | null }) {
  const variant = describeVariant(suffix, gender, product);
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {(suffix || variant.stoneName) && variant.finishName && (
        <span className={`rounded-md border px-1.5 py-px text-[11px] font-semibold ${getSkuFinishBadgeSurface(variant.finishCode)} ${variant.finishCode ? getSkuFinishTextColor(variant.finishCode) : 'text-slate-500'}`}>{variant.finishName}</span>
      )}
      {variant.stoneName && (
        <span className={`rounded-md border border-slate-200 bg-white px-1.5 py-px text-[11px] font-semibold ${getSkuStoneTextColor(variant.stoneCode)}`}>{variant.stoneName}</span>
      )}
      {size ? <span className="rounded-md bg-slate-900 px-1.5 py-px text-[11px] font-semibold text-white">Μέγ. {size}</span> : null}
    </span>
  );
}

const CODE_SIZES = { sm: 'text-xs', md: 'text-sm', lg: 'text-base' } as const;

/** Ο χρωματισμένος κωδικός, όπως στο μητρώο. */
export function SkuCode({ sku, suffix, gender, size = 'md' }: { sku: string; suffix?: string | null; gender?: Product['gender']; size?: keyof typeof CODE_SIZES }) {
  return <SkuColorizedText sku={sku} suffix={suffix || ''} gender={gender} mono className={`whitespace-nowrap ${CODE_SIZES[size]}`} />;
}
