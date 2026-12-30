import ProductPhoto from '../products/ProductPhoto';
import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, ImageIcon } from 'lucide-react';
import { Product } from '../../types';
import SkuColorizedText from '../SkuColorizedText';
import SystemItemThumbnail from './SystemItemThumbnail';
import {
  allowsBareMasterSkuResolution,
  formatSkuDisplayValue,
  getBareMasterSkuResolutionError,
  getSkuCatalogProducts,
  getSkuAutocompleteValue,
  isSkuProductSelectionInCatalog,
  resolveTypedSkuColorParts,
  resolveTypedSkuSelection,
  searchSkuProductOptions,
  selectionFromOption,
  SKU_PICKER_DROPDOWN_Z_INDEX,
  SkuCatalogScope,
  SkuProductSelection,
} from '../../utils/skuProductPicker';
import { findProductByScannedCode, formatCurrency } from '../../utils/pricingEngine';
import { useUI } from '../UIProvider';
import { getLegalDocumentItemKind, isLegalReservedItemCode, LEGAL_DOCUMENT_ITEM_KINDS, type LegalDocumentItemKind } from '../../utils/legalItemCodes';

export type { SkuProductSelection } from '../../utils/skuProductPicker';
export { searchSkuProductOptions } from '../../utils/skuProductPicker';

interface SkuProductPickerProps {
  sku: string;
  itemCode?: string | null;
  variantSuffix?: string | null;
  products: Product[];
  onSelect: (selection: SkuProductSelection) => void;
  /** Called only after Enter successfully commits a valid SKU selection. */
  onEnterCommit?: () => void;
  /** Focus this picker's input after it is mounted as the next rapid-entry row. */
  autoFocus?: boolean;
  /** Keeps the parent rapid-entry cursor aligned when the user focuses a row manually. */
  onInputFocus?: () => void;
  className?: string;
  inputClassName?: string;
  placeholder?: string;
  /** Inline thumbnail + single-row layout for dense tables */
  compact?: boolean;
  /** Choose finished products, components, or both without duplicating picker behaviour. */
  scope?: SkuCatalogScope;
  /** Reject free text that is not backed by a product in the loaded catalog. */
  catalogOnly?: boolean;
  /** Only Παραστατικά may enable the virtual service/shipping groups. */
  legalDocument?: boolean;
}

export default function SkuProductPicker({
  sku,
  itemCode,
  variantSuffix = null,
  products,
  onSelect,
  onEnterCommit,
  autoFocus = false,
  onInputFocus,
  className = '',
  inputClassName = '',
  placeholder = 'Πληκτρολογήστε SKU...',
  compact = false,
  scope = 'products',
  catalogOnly = false,
  legalDocument = false,
}: SkuProductPickerProps) {
  const { showToast } = useUI();
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const ignoreBlurUntilRef = useRef(0);
  const displayValue = formatSkuDisplayValue(sku, variantSuffix);
  const [inputValue, setInputValue] = useState(displayValue);
  const [open, setOpen] = useState(false);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const [dropdownStyle, setDropdownStyle] = useState<React.CSSProperties>({});
  const [legalKind, setLegalKind] = useState<LegalDocumentItemKind | 'all'>('all');

  useEffect(() => {
    setInputValue(displayValue);
  }, [displayValue]);

  useEffect(() => {
    if (!autoFocus) return undefined;
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [autoFocus]);

  const options = useMemo(
    () => searchSkuProductOptions(legalDocument && legalKind !== 'all' ? products.filter(product => getLegalDocumentItemKind(product.sku) === legalKind) : products, inputValue, 16, { scope }),
    [inputValue, products, scope, legalDocument, legalKind],
  );

  const liveColorParts = useMemo(
    () => resolveTypedSkuColorParts(inputValue, products, { scope }),
    [inputValue, products, scope],
  );

  const resolvedPreview = useMemo(
    () => resolveTypedSkuSelection(displayValue, products, { scope }),
    [displayValue, products, scope],
  );

  const previewProduct = useMemo(() => {
    if (liveColorParts.product) return liveColorParts.product;
    if (!resolvedPreview?.sku) return null;
    return products.find((product) => product.sku === resolvedPreview.sku) || null;
  }, [liveColorParts.product, products, resolvedPreview]);

  useEffect(() => {
    if (!open) return;
    setHighlightIndex((current) => Math.min(current, Math.max(options.length - 1, 0)));
  }, [open, options.length]);

  const updateDropdownPosition = () => {
    const input = inputRef.current;
    if (!input) return;
    const rect = input.getBoundingClientRect();
    setDropdownStyle({
      position: 'fixed',
      top: rect.bottom + 4,
      left: rect.left,
      width: Math.max(rect.width, 380),
      zIndex: SKU_PICKER_DROPDOWN_Z_INDEX,
    });
  };

  useEffect(() => {
    if (!open) return undefined;
    updateDropdownPosition();
    const handleReposition = () => updateDropdownPosition();
    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
    };
  }, [open, inputValue]);

  useEffect(() => {
    if (!open) return undefined;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (dropdownRef.current?.contains(target)) return;
      setOpen(false);
      setInputValue(displayValue);
    };
    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [displayValue, open]);

  const rejectInvalidMaster = (term: string): boolean => {
    const normalized = term.trim().toUpperCase();
    if (!normalized) return false;
    const catalogProducts = getSkuCatalogProducts(products, { scope });
    const bareMaster = catalogProducts.find((product) => product.sku.toUpperCase() === normalized);
    if (bareMaster && !allowsBareMasterSkuResolution(bareMaster)) {
      showToast(getBareMasterSkuResolutionError(bareMaster), 'warning');
      setInputValue(displayValue);
      setOpen(true);
      return true;
    }
    return false;
  };

  const commitSelection = (selection: SkuProductSelection, advanceAfterCommit = false) => {
    if (catalogOnly && !isSkuProductSelectionInCatalog(products, selection, { scope })) {
      showToast('Επιλέξτε έγκυρο SKU από τον κατάλογο.', 'warning');
      setInputValue(displayValue);
      setOpen(true);
      return;
    }
    ignoreBlurUntilRef.current = Date.now() + 250;
    setInputValue(selection.displaySku);
    onSelect(selection);
    if (advanceAfterCommit) onEnterCommit?.();
    setOpen(false);
  };

  const handleAutocomplete = () => {
    const completion = getSkuAutocompleteValue(inputValue, options, products, { scope });
    if (!completion) return false;
    const term = inputValue.trim().toUpperCase();
    if (completion.toUpperCase() === term) {
      const resolved = resolveTypedSkuSelection(completion, products, { scope });
      if (resolved) commitSelection(resolved);
      return true;
    }
    setInputValue(completion);
    setOpen(true);
    return true;
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlightIndex((current) => Math.min(current + 1, Math.max(options.length - 1, 0)));
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      setHighlightIndex((current) => Math.max(current - 1, 0));
      return;
    }
    if (event.key === 'ArrowRight') {
      if (open && inputValue.trim()) {
        event.preventDefault();
        handleAutocomplete();
      }
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey) {
      if (rejectInvalidMaster(inputValue)) {
        event.preventDefault();
        return;
      }
      if (open && options.length > 0) {
        event.preventDefault();
        commitSelection(selectionFromOption(options[highlightIndex] || options[0]));
      }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (rejectInvalidMaster(inputValue)) return;
      if (open && options.length > 0) {
        commitSelection(selectionFromOption(options[highlightIndex] || options[0]), true);
        return;
      }
      const resolved = resolveTypedSkuSelection(inputValue, products, { scope });
      if (resolved) {
        commitSelection(resolved, true);
      } else if (catalogOnly && inputValue.trim()) {
        showToast(`Ο κωδικός ${inputValue.trim().toUpperCase()} δεν υπάρχει στον κατάλογο.`, 'warning');
        setOpen(true);
      }
      return;
    }
    if (event.key === 'Escape') {
      if (open) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        setInputValue(displayValue);
      }
      return;
    }
  };

  const handleBlur = () => {
    window.setTimeout(() => {
      if (Date.now() < ignoreBlurUntilRef.current) return;
      if (!containerRef.current?.contains(document.activeElement)) {
        const term = inputValue.trim().toUpperCase();
        if (!term) {
          setInputValue(displayValue);
          setOpen(false);
          return;
        }
        if (rejectInvalidMaster(term)) return;
        const scopedProducts = getSkuCatalogProducts(products, { scope });
        const resolved = resolveTypedSkuSelection(term, products, { scope });
        if (resolved && (findProductByScannedCode(term, scopedProducts) || term !== displayValue.toUpperCase())) {
          commitSelection(resolved);
          return;
        }
        setOpen(false);
        setInputValue(displayValue);
      }
    }, 120);
  };

  const dropdown = open ? (
    <div
      ref={dropdownRef}
      id={listboxId}
      role="listbox"
      style={dropdownStyle}
      className="max-h-80 overflow-y-auto max-w-[calc(100vw-1rem)] rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg"
    >
      {legalDocument && <div className="mb-1 flex flex-wrap gap-1 border-b border-slate-100 p-1" role="group" aria-label="Είδος γραμμής παραστατικού">
        {[{ id: 'all' as const, label: 'Όλα' }, ...LEGAL_DOCUMENT_ITEM_KINDS].map(kind => <button key={kind.id} type="button" aria-pressed={legalKind === kind.id} onMouseDown={event => event.preventDefault()} onClick={() => { setLegalKind(kind.id); setHighlightIndex(0); }} className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${legalKind === kind.id ? 'border-laurel-300 bg-laurel-100 text-laurel-800' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'}`}>{kind.label}</button>)}
      </div>}
      {inputValue.trim() ? (
        <div className="mb-1 flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
          <span className="text-[11px] text-slate-500">Πληκτρολόγηση</span>
          <SkuColorizedText
            sku={liveColorParts.master || inputValue.trim().toUpperCase()}
            suffix={liveColorParts.suffix}
            gender={liveColorParts.gender}
            mono
            className="text-xs font-semibold"
          />
        </div>
      ) : null}
      {options.length === 0 ? (
        <div className="px-3 py-3 text-sm text-slate-500">
          Δεν βρέθηκε SKU. Συνεχίστε την πληκτρολόγηση ή σκανάρετε barcode.
        </div>
      ) : options.map((option, index) => (
        <button
          key={option.key}
          type="button"
          role="option"
          aria-selected={index === highlightIndex}
          onMouseEnter={() => setHighlightIndex(index)}
          onMouseDown={(event) => {
            event.preventDefault();
            commitSelection(selectionFromOption(option));
          }}
          onContextMenu={(event) => {
            event.preventDefault();
            commitSelection(selectionFromOption(option));
          }}
          className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition-colors ${
            index === highlightIndex ? 'bg-laurel-50 text-slate-900' : 'text-slate-800 hover:bg-slate-50'
          }`}
          title="Κλικ, Enter ή δεξί κλικ για συμπλήρωση γραμμής"
        >
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
            <SystemItemThumbnail code={option.sku}>
              {option.product?.image_url ? (
                <ProductPhoto sku={option.product.sku} tabIndex={-1} src={option.product.image_url} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full w-full items-center justify-center text-slate-300">
                  <ImageIcon size={14} />
                </div>
              )}
            </SystemItemThumbnail>
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-xs font-semibold leading-tight">
              <SkuColorizedText
                sku={option.sku}
                suffix={option.variant_suffix || undefined}
                gender={option.product?.gender}
                mono
              />
            </div>
            {option.hint ? <div className="truncate text-xs text-slate-500">{option.hint}</div> : null}
            {legalDocument && getLegalDocumentItemKind(option.sku) !== 'goods' && <span className="mt-1 inline-flex rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-700">{LEGAL_DOCUMENT_ITEM_KINDS.find(kind => kind.id === getLegalDocumentItemKind(option.sku))?.label}</span>}
          </div>
          {typeof option.price === 'number' && option.price > 0 ? (
            <div className="shrink-0 text-xs font-semibold tabular-nums text-slate-900">{formatCurrency(option.price)}</div>
          ) : null}
          <div className="shrink-0 text-slate-400">
            <CornerDownLeft size={14} />
          </div>
        </button>
      ))}
      <div className="border-t border-slate-100 px-2.5 py-1.5 text-[11px] text-slate-500">
        ↑↓ επιλογή · → ή Tab αυτοσυμπλήρωση · Enter επιβεβαίωση · δεξί κλικ γέμισμα
      </div>
    </div>
  ) : null;

  const showLiveOverlay = inputValue.trim().length > 0;
  const thumbnailCode = isLegalReservedItemCode(inputValue)
    ? inputValue
    : inputValue === displayValue ? itemCode : undefined;
  const inlineThumb = compact ? (
    <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
      <SystemItemThumbnail code={thumbnailCode}>
        {previewProduct?.image_url ? (
          <ProductPhoto sku={previewProduct.sku} src={previewProduct.image_url} alt="" className="h-full w-full object-cover" />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-slate-300">
            <ImageIcon size={12} />
          </div>
        )}
      </SystemItemThumbnail>
    </div>
  ) : null;

  return (
    <div ref={containerRef} className={`${compact ? 'flex min-w-0 items-center gap-1.5' : 'relative min-w-40'} ${className}`}>
      {inlineThumb}
      <div className={`relative min-w-0 ${compact ? 'flex-1' : 'w-full'}`}>
        {showLiveOverlay ? (
          <div className="pointer-events-none absolute inset-y-0 left-2 right-2 z-20 flex items-center overflow-hidden" aria-hidden>
            <SkuColorizedText
              sku={liveColorParts.master || inputValue.trim().toUpperCase()}
              suffix={liveColorParts.suffix}
              gender={liveColorParts.gender || previewProduct?.gender}
              mono
              className="text-base font-semibold sm:text-xs"
            />
          </div>
        ) : null}
        <input
          ref={inputRef}
          value={inputValue}
          onChange={(event) => {
            setInputValue(event.target.value.toUpperCase());
            setOpen(true);
            setHighlightIndex(0);
          }}
          onFocus={() => {
            onInputFocus?.();
            setOpen(true);
            updateDropdownPosition();
          }}
          onBlur={handleBlur}
          onKeyDown={handleKeyDown}
          onContextMenu={(event) => {
            if (!open || options.length === 0) return;
            event.preventDefault();
            commitSelection(selectionFromOption(options[highlightIndex] || options[0]));
          }}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-autocomplete="list"
          aria-expanded={open}
          aria-controls={open ? listboxId : undefined}
          className={`relative z-10 w-full rounded-lg border border-slate-200 bg-white px-2 py-1 font-mono text-base font-semibold uppercase tracking-wide outline-hidden transition-colors hover:border-slate-300 focus:border-laurel-500 focus:ring-2 focus:ring-laurel-500/20 sm:text-xs ${
            showLiveOverlay ? 'text-transparent caret-slate-800' : 'text-slate-900'
          } ${inputClassName}`}
        />
      </div>
      {typeof document !== 'undefined' && dropdown ? createPortal(dropdown, document.body) : null}
    </div>
  );
}
