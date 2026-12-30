import ProductPhoto from '../../products/ProductPhoto';
import React, { useId, useMemo, useState } from 'react';
import { ArrowRight, Image as ImageIcon, Minus, Plus, ScanBarcode } from 'lucide-react';
import type { Product } from '../../../types';
import {
  NO_SIZE_LABEL,
  formatInventoryInteger,
  isValidInventorySizeInfo,
  normalizeInventorySizeInfo,
  parseStockEntryInput,
  type ParsedStockEntry,
} from '../../../features/inventory';
import { searchSkuProductOptions } from '../../../utils/skuProductPicker';
import { useEscapeToClose } from '../../../hooks/useEscapeToClose';
import SkuColorizedText from '../../SkuColorizedText';
import { DialogFooter, DialogHeader, IconButton, OVERLAY } from '../../ui/kit';

/** Kit input that keeps 16px text on phones, so iOS does not zoom into the field. */
export const STOCK_INPUT =
  'w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-base text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 hover:border-slate-300 focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 disabled:bg-slate-50 disabled:text-slate-500 sm:py-2 sm:text-sm';

/** Bottom sheet on phones, centered dialog on desktop. */
export function InventorySheet({
  title,
  subtitle,
  onClose,
  busy = false,
  width = 'max-w-xl',
  footer,
  children,
  zIndex = 'z-500',
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  busy?: boolean;
  width?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
  zIndex?: string;
}) {
  const labelId = useId();
  useEscapeToClose(onClose, busy);
  return (
    <div
      className={`fixed inset-0 ${zIndex} flex items-end justify-center ${OVERLAY} sm:items-center sm:p-4`}
      role="presentation"
      onMouseDown={() => { if (!busy) onClose(); }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        className={`flex max-h-[92dvh] w-full ${width} flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl animate-in fade-in slide-in-from-bottom-8 duration-200 sm:rounded-3xl`}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <DialogHeader title={title} description={subtitle} titleId={labelId} onClose={onClose} closeDisabled={busy} />
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <DialogFooter className="max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">{footer}</DialogFooter>}
      </section>
    </div>
  );
}

/** What a stock change does to one balance: «3 → 5». The new quantity is the one that reads first. */
export function StockChange({ before, after, className = '' }: { before: number; after: number; className?: string }) {
  const tone = after > before ? 'text-emerald-700' : after < before ? 'text-red-700' : 'text-slate-900';
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums ${className}`}>
      <span className="text-slate-500">{formatInventoryInteger(before)}</span>
      <ArrowRight size={13} className="shrink-0 text-slate-400" aria-label="γίνεται" />
      <strong className={`font-semibold ${tone}`}>{formatInventoryInteger(after)}</strong>
    </span>
  );
}

export function ProductThumb({ product, size = 'md' }: { product?: Product | null; size?: 'sm' | 'md' }) {
  const dimensions = size === 'md' ? 'h-12 w-12' : 'h-9 w-9';
  return (
    <span className={`flex ${dimensions} shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white`}>
      {product?.image_url
        ? <ProductPhoto sku={product.sku} label={product.category} src={product.image_url} alt="" loading="lazy" className="h-full w-full object-cover" />
        : <ImageIcon size={16} className="text-slate-300" aria-hidden="true" />}
    </span>
  );
}

export function SkuLabel({ product, sku, variantSuffix, className = '' }: { product?: Product | null; sku: string; variantSuffix: string; className?: string }) {
  return (
    <SkuColorizedText
      sku={sku}
      suffix={variantSuffix}
      gender={product?.gender}
      className={className}
      masterClassName="text-slate-900"
    />
  );
}

/**
 * Size picker. «Χωρίς μέγεθος» is always the first chip, so a size is never
 * required. Optional counts show the current quantity per size.
 */
export function SizeChips({
  options,
  value,
  onChange,
  counts,
  allowCustom = true,
  disabled = false,
}: {
  options: string[];
  value: string;
  onChange: (size: string) => void;
  counts?: Record<string, number>;
  allowCustom?: boolean;
  disabled?: boolean;
}) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customText, setCustomText] = useState('');
  const all = useMemo(() => (options.includes(value) ? options : [...options, value]), [options, value]);
  const commitCustom = () => {
    const normalized = normalizeInventorySizeInfo(customText);
    if (!normalized || !isValidInventorySizeInfo(normalized)) return;
    onChange(normalized);
    setCustomText('');
    setCustomOpen(false);
  };
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Μέγεθος">
      {all.map((size) => {
        const active = size === value;
        const count = counts?.[size];
        return (
          <button
            key={size || '__none'}
            type="button"
            role="radio"
            aria-checked={active}
            disabled={disabled}
            onClick={() => onChange(size)}
            className={`min-h-10 rounded-lg border px-3 text-sm font-semibold tabular-nums transition-colors disabled:opacity-50 sm:min-h-8 sm:px-2.5 sm:text-xs ${active
              ? 'border-laurel-300 bg-laurel-100 text-laurel-800'
              : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50'}`}
          >
            {size || NO_SIZE_LABEL}
            {count ? <span className={`ml-1.5 font-medium tabular-nums ${active ? 'text-laurel-700' : 'text-slate-500'}`}>{count}</span> : null}
          </button>
        );
      })}
      {allowCustom && !disabled && (customOpen ? (
        <span className="inline-flex items-center gap-1">
          <input
            autoFocus
            value={customText}
            onChange={(event) => setCustomText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); commitCustom(); }
              if (event.key === 'Escape') { event.stopPropagation(); setCustomOpen(false); }
            }}
            onBlur={commitCustom}
            maxLength={40}
            placeholder="π.χ. 18cm"
            aria-label="Άλλο μέγεθος"
            className="h-10 w-28 rounded-lg border border-slate-300 px-2 text-base font-semibold outline-hidden focus:border-laurel-500 focus:ring-3 focus:ring-laurel-500/15 sm:h-8 sm:w-24 sm:text-xs"
          />
        </span>
      ) : (
        <button type="button" onClick={() => setCustomOpen(true)} className="min-h-10 rounded-lg border border-dashed border-slate-300 px-3 text-sm font-semibold text-slate-500 transition-colors hover:border-slate-400 hover:text-slate-900 sm:min-h-8 sm:px-2.5 sm:text-xs">
          + άλλο
        </button>
      ))}
    </div>
  );
}

export function QtyStepper({
  value,
  onChange,
  min = 0,
  max,
  disabled = false,
  label = 'Ποσότητα',
  size = 'md',
}: {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  disabled?: boolean;
  label?: string;
  size?: 'sm' | 'md';
}) {
  const clamp = (next: number) => Math.max(min, max === undefined ? next : Math.min(max, next));
  const button = size === 'md' ? 'h-11 w-11 sm:h-9 sm:w-9' : 'h-10 w-10 sm:h-8 sm:w-8';
  return (
    <div className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 bg-white transition-colors focus-within:border-laurel-500 focus-within:ring-3 focus-within:ring-laurel-500/15">
      <button type="button" aria-label="Μείωση" disabled={disabled || value <= min} onClick={() => onChange(clamp(value - 1))} className={`${button} flex items-center justify-center rounded-l-xl text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30`}>
        <Minus size={15} />
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label={label}
        disabled={disabled}
        value={String(value)}
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => {
          const digits = event.target.value.replace(/[^\d]/g, '');
          onChange(clamp(digits ? Number(digits) : 0));
        }}
        className="w-12 self-stretch border-x border-slate-200 bg-transparent text-center text-base font-semibold tabular-nums text-slate-900 outline-hidden disabled:bg-slate-50 sm:text-sm"
      />
      <button type="button" aria-label="Αύξηση" disabled={disabled || (max !== undefined && value >= max)} onClick={() => onChange(clamp(value + 1))} className={`${button} flex items-center justify-center rounded-r-xl text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-30`}>
        <Plus size={15} />
      </button>
    </div>
  );
}

const PARSE_ERRORS: Record<string, string> = {
  'not-found': 'Δεν βρέθηκε αυτός ο κωδικός.',
  'needs-variant': 'Συμπληρώστε και την παραλλαγή (π.χ. P, X, D).',
  'bad-quantity': 'Η ποσότητα πρέπει να είναι θετικός ακέραιος.',
};

/**
 * One input for SKU, optional size and optional quantity:
 * `RN001P`, `RN001P 62`, `RN001P-62 x3`, `BR020P 2`. Suggestions appear as you type.
 */
export function SkuQuickInput({
  products,
  onResolve,
  onScan,
  autoFocus = false,
  placeholder = 'SKU [μέγεθος] [ποσότητα] — π.χ. RN001P 62 x2',
}: {
  products: Product[];
  onResolve: (entry: ParsedStockEntry) => void;
  onScan?: () => void;
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const firstToken = text.trim().split(/\s+/)[0] || '';
  const suggestions = useMemo(
    () => (firstToken.length >= 2 && !/\s/.test(text.trim())
      ? searchSkuProductOptions(products, firstToken, 8).filter((option) => option.product)
      : []),
    [firstToken, products, text],
  );

  const submit = () => {
    const result = parseStockEntryInput(text, products);
    if ('entry' in result) {
      onResolve(result.entry);
      setText('');
      setError('');
      setOpen(false);
      return;
    }
    if (result.reason !== 'empty') setError(PARSE_ERRORS[result.reason]);
  };

  return (
    <div className="relative">
      <div className="flex gap-2">
        <input
          autoFocus={autoFocus}
          value={text}
          onChange={(event) => { setText(event.target.value); setError(''); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') { event.preventDefault(); submit(); }
          }}
          placeholder={placeholder}
          aria-label="Κωδικός προϊόντος"
          autoComplete="off"
          spellCheck={false}
          className={`h-11 min-w-0 flex-1 rounded-xl border bg-white px-3 font-mono text-base font-semibold uppercase text-slate-900 outline-hidden transition-colors placeholder:font-sans placeholder:font-normal placeholder:normal-case placeholder:text-slate-400 focus:ring-3 sm:text-sm ${error ? 'border-red-300 focus:border-red-600 focus:ring-red-600/15' : 'border-slate-200 hover:border-slate-300 focus:border-laurel-500 focus:ring-laurel-500/15'}`}
        />
        {onScan && (
          <IconButton icon={ScanBarcode} label="Σάρωση" onClick={onScan} size="lg" bordered />
        )}
      </div>
      {error && <p className="mt-1 text-xs font-medium text-red-700" role="alert">{error}</p>}
      {open && suggestions.length > 0 && (
        <ul className="absolute left-0 right-0 top-full z-20 mt-1 max-h-72 overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-xl" role="listbox">
          {suggestions.map((option) => (
            <li key={option.key}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  onResolve({ product: option.product!, variantSuffix: option.variant_suffix || '', sizeInfo: '', quantity: null });
                  setText('');
                  setOpen(false);
                }}
                className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-slate-50"
              >
                <ProductThumb product={option.product} size="sm" />
                <span className="min-w-0 flex-1">
                  <SkuLabel product={option.product} sku={option.sku} variantSuffix={option.variant_suffix || ''} className="text-sm" />
                  {option.hint && <span className="block truncate text-xs text-slate-500">{option.hint}</span>}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
