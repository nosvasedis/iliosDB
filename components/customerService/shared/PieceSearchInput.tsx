import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { CornerDownLeft, PackageCheck, PenLine, ScanBarcode, X } from 'lucide-react';
import type { Product } from '../../../types';
import {
  describeVariant,
  formatGreekMoney,
  formatGreekNumber,
  pieceFromOption,
  resolvePieceText,
  splitPieceQuery,
  stockKey,
  suggestPieces,
  type PickedPiece,
} from '../../../features/customerService';
import {
  allowsBareMasterSkuResolution,
  getBareMasterSkuResolutionError,
  type SkuCatalogScope,
  type SkuPickerOption,
} from '../../../utils/skuProductPicker';
import ConsignmentSkuThumb from '../ConsignmentSkuThumb';
import AnchoredPopover, { useScrollIntoView } from './AnchoredPopover';
import { SkuCode, VariantTags } from './visuals';

interface Props {
  products: Product[];
  onPick: (piece: PickedPiece) => void;
  scope?: SkuCatalogScope;
  /** Δέχεται και κωδικό εκτός καταλόγου (π.χ. προϊόν άλλου κατασκευαστή). */
  allowFreeText?: boolean;
  autoFocus?: boolean;
  placeholder?: string;
  /** Ελεύθερο απόθεμα ανά `sku|παραλλαγή`. */
  stock?: Map<string, number>;
  /** Δείχνει τιμή πώλησης στις προτάσεις. */
  showPrice?: boolean;
  /** Σύντομη οδηγία κάτω από το πεδίο. */
  hint?: React.ReactNode;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}

const ERRORS = {
  'not-found': 'Δεν βρέθηκε αυτός ο κωδικός στον κατάλογο.',
  'needs-variant': 'Διαλέξτε και παραλλαγή (μέταλλο / πέτρα).',
  'bad-quantity': 'Η ποσότητα πρέπει να είναι θετικός ακέραιος.',
} as const;

/**
 * Ένα πεδίο για κωδικό, μέγεθος και ποσότητα («DA100X 52 x3») ή σάρωση.
 * Οι προτάσεις δείχνουν φωτογραφία, χρωματισμένο κωδικό, μέταλλο/πέτρα,
 * τιμή και απόθεμα. Μετά την προσθήκη καθαρίζει, έτοιμο για το επόμενο.
 */
export default function PieceSearchInput({
  products,
  onPick,
  scope = 'products',
  allowFreeText = false,
  autoFocus = false,
  placeholder = 'Κωδικός ή σάρωση — π.χ. DA100X 52 x2',
  stock,
  showPrice = true,
  hint,
  inputRef: externalRef,
}: Props) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [navigated, setNavigated] = useState(false);
  const [error, setError] = useState('');
  const ownRef = useRef<HTMLInputElement>(null);
  const inputRef = externalRef || ownRef;
  const anchorRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const query = useMemo(() => splitPieceQuery(text), [text]);
  const groups = useMemo(() => suggestPieces(products, query.term, scope), [products, query.term, scope]);
  const options = useMemo(() => groups.flatMap((group) => group.options), [groups]);
  const visible = open && query.term.length >= 2;
  useScrollIntoView(popoverRef, active, visible);

  useEffect(() => { setActive(0); setNavigated(false); }, [query.term]);

  const finish = (piece: PickedPiece) => {
    onPick(piece);
    setText('');
    setError('');
    setOpen(false);
  };

  const pickOption = (option: SkuPickerOption) => {
    finish(pieceFromOption(option, query));
    inputRef.current?.focus();
  };

  // Εκτός καταλόγου κρατιέται ακριβώς ό,τι γράφτηκε, χωρίς να μαντεύεται μέγεθος.
  const typed = text.trim().toUpperCase();
  const freeText = (): boolean => {
    if (!allowFreeText || !typed) return false;
    finish({ sku: typed, variantSuffix: '', sizeInfo: '', quantity: null, product: null });
    return true;
  };

  /**
   * Μπορεί μια πρόταση να μπει χωρίς ρητή επιλογή; Μόνο αν συνεχίζει ό,τι
   * γράφτηκε (ή ήταν αναζήτηση με λέξεις). Έτσι ένας άγνωστος κωδικός από
   * σάρωση δεν προσθέτει ποτέ σιωπηλά ένα «παρόμοιο» προϊόν.
   */
  const isSafeGuess = (option: SkuPickerOption) => navigated
    || option.displaySku.toUpperCase().startsWith(query.term)
    || (!allowFreeText && !/\d/.test(query.term));

  const submit = () => {
    if (!query.term) return;
    const highlighted = visible ? options[active] : undefined;
    // Τα βελάκια δηλώνουν ρητή επιλογή· αλλιώς υπερισχύει ό,τι γράφτηκε.
    if (navigated && highlighted) { pickOption(highlighted); return; }
    const resolution = resolvePieceText(text, products, scope);
    if (resolution.piece) { finish(resolution.piece); return; }
    if (resolution.reason === 'needs-variant') {
      const bare = products.find((product) => product.sku.toUpperCase() === query.term && !allowsBareMasterSkuResolution(product));
      setError(bare ? getBareMasterSkuResolutionError(bare) : ERRORS['needs-variant']);
      setOpen(true);
      return;
    }
    if (resolution.reason === 'bad-quantity') { setError(ERRORS['bad-quantity']); return; }
    if (highlighted && isSafeGuess(highlighted)) { pickOption(highlighted); return; }
    if (freeText()) return;
    setError(ERRORS['not-found']);
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      setOpen(true);
      if (options.length === 0) return;
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // Το πρώτο «κάτω» επιβεβαιώνει την πρώτη πρόταση, χωρίς να την προσπερνά.
      if (!navigated && step === 1) setNavigated(true);
      else { setNavigated(true); setActive((current) => (current + step + options.length) % options.length); }
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      submit();
      return;
    }
    if (event.key === 'Tab' && !event.shiftKey && visible && options[active] && isSafeGuess(options[active])) {
      event.preventDefault();
      pickOption(options[active]);
      return;
    }
    if (event.key === 'Escape' && (visible || text)) {
      event.preventDefault();
      event.stopPropagation();
      if (visible) setOpen(false);
      else { setText(''); setError(''); }
    }
  };

  // Τι ακριβώς θα προστεθεί από την τρέχουσα πρόταση (μέγεθος / ποσότητα).
  const preview = options[active] ? pieceFromOption(options[active], query) : null;

  let position = -1;
  return (
    <div>
      <div ref={anchorRef} className="relative">
        <ScanBarcode size={18} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          ref={inputRef}
          value={text}
          autoFocus={autoFocus}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-label="Κωδικός προϊόντος"
          aria-expanded={visible}
          aria-controls={visible ? listId : undefined}
          aria-invalid={error ? true : undefined}
          placeholder={placeholder}
          onChange={(event) => { setText(event.target.value); setError(''); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={handleKeyDown}
          className={`w-full rounded-2xl border-2 bg-white py-3 pl-11 pr-10 font-mono text-base font-black uppercase tracking-wide text-slate-900 outline-hidden transition placeholder:font-sans placeholder:text-sm placeholder:font-medium placeholder:normal-case placeholder:tracking-normal placeholder:text-slate-400 focus:ring-4 ${error ? 'border-rose-300 focus:border-rose-400 focus:ring-rose-500/10' : 'border-slate-200 focus:border-slate-900 focus:ring-slate-900/5'}`}
        />
        {text && (
          <button type="button" tabIndex={-1} aria-label="Καθαρισμός κωδικού" onMouseDown={(event) => event.preventDefault()} onClick={() => { setText(''); setError(''); inputRef.current?.focus(); }} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700">
            <X size={15} />
          </button>
        )}
      </div>
      {error
        ? <p role="alert" className="mt-1.5 px-1 text-xs font-bold text-rose-600">{error}</p>
        : hint ? <div className="mt-1.5 px-1 text-[11px] text-slate-400">{hint}</div> : null}

      <AnchoredPopover anchorRef={anchorRef} popoverRef={popoverRef} id={listId} open={visible} minWidth={440} maxHeight={440}>
        {preview && (preview.sizeInfo || preview.quantity) ? (
          <div className="mb-1 flex items-center gap-2 rounded-xl bg-slate-50 px-3 py-1.5 text-[11px] font-bold text-slate-500">
            Θα προστεθεί με
            {preview.sizeInfo && <span className="rounded-md bg-slate-900 px-1.5 py-px text-white">Μέγ. {preview.sizeInfo}</span>}
            {preview.quantity ? <span className="rounded-md bg-slate-900 px-1.5 py-px text-white">×{preview.quantity}</span> : null}
          </div>
        ) : null}
        {groups.length === 0 ? (
          <div className="px-3 py-4 text-xs font-medium text-slate-500">
            {allowFreeText ? 'Εκτός καταλόγου. Πατήστε Enter για να κρατηθεί ο κωδικός όπως τον γράψατε.' : 'Δεν βρέθηκε κωδικός. Συνεχίστε την πληκτρολόγηση ή σαρώστε.'}
          </div>
        ) : groups.map((group) => {
          const several = group.options.length > 1;
          return (
            <div key={group.sku} className="border-b border-slate-100 py-1 last:border-0">
              {several && (
                <div className="flex items-center gap-3 px-2 pb-1 pt-1.5">
                  <ConsignmentSkuThumb product={group.product} sku={group.sku} size="sm" />
                  <div className="min-w-0">
                    <div className="font-mono text-sm font-black text-slate-900">{group.sku}</div>
                    <div className="truncate text-[11px] text-slate-500">{group.product?.description || group.product?.category || ''}</div>
                  </div>
                </div>
              )}
              <div className={several ? 'grid grid-cols-1 gap-0.5 pl-3 sm:grid-cols-2' : ''}>
                {group.options.map((option) => {
                  position += 1;
                  const own = position;
                  const highlighted = own === active;
                  const available = stock?.get(stockKey(option.sku, option.variant_suffix));
                  const gender = option.product?.gender;
                  return (
                    <button
                      key={option.key}
                      type="button"
                      role="option"
                      data-index={own}
                      aria-selected={highlighted}
                      aria-label={`${option.displaySku} ${describeVariant(option.variant_suffix, gender).label}`}
                      onMouseEnter={() => setActive(own)}
                      onClick={() => pickOption(option)}
                      className={`flex w-full items-center gap-3 rounded-xl px-2 py-1.5 text-left transition ${highlighted ? 'bg-slate-100 ring-1 ring-slate-300' : 'hover:bg-slate-50'}`}
                    >
                      {!several && <ConsignmentSkuThumb product={option.product} sku={option.sku} size="md" />}
                      <span className="min-w-0 flex-1">
                        <span className="block"><SkuCode sku={option.sku} suffix={option.variant_suffix} gender={gender} /></span>
                        <span className="mt-0.5 block"><VariantTags suffix={option.variant_suffix} gender={gender} /></span>
                        {!several && option.product?.category && <span className="block truncate text-[11px] text-slate-500">{option.product.description || option.product.category}</span>}
                      </span>
                      <span className="shrink-0 text-right">
                        {showPrice && option.price ? <span className="block text-xs font-black tabular-nums text-slate-800">{formatGreekMoney(option.price)}</span> : null}
                        {available ? <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700"><PackageCheck size={11} />{formatGreekNumber(available)} διαθ.</span> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
        {allowFreeText && groups.length > 0 && query.term && (
          <button type="button" onClick={() => freeText()} className="mt-1 flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold text-slate-500 hover:bg-slate-50">
            <PenLine size={13} /> Κράτησε «{typed}» όπως γράφτηκε
          </button>
        )}
        {options.length > 0 && (
          <div className="mt-1 flex items-center gap-1.5 border-t border-slate-100 px-2.5 pt-1.5 text-[10px] font-bold text-slate-400">
            <CornerDownLeft size={11} /> Enter προσθήκη · ↑↓ άλλη πρόταση · Esc κλείσιμο
          </div>
        )}
      </AnchoredPopover>
    </div>
  );
}
