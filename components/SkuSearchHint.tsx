import React from 'react';
import { Gem } from 'lucide-react';
import { parseSkuTraits, skuTraitAlternatives } from '../utils/skuTraits';

/** What a code search asks for in short; the box takes a code, a finish and a stone alike. */
export const SKU_SEARCH_EXAMPLE = 'Κωδικός, φινίρισμα ή πέτρα, π.χ. XLR';

/** Under a search field: what X, XLR or LR was read as, and what else the same letters can mean. Nothing for plain codes. */
export default function SkuSearchHint({ query, onChange, className = '' }: { query: string; onChange?: (query: string) => void; className?: string }) {
  const traits = parseSkuTraits(query);
  const others = onChange ? skuTraitAlternatives(query) : [];
  if (!traits && others.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-600 ${className}`}>
      {traits ? (
        <span role="status" className="inline-flex min-h-6 items-center gap-1.5 rounded-md bg-laurel-100 px-2 font-semibold text-laurel-800">
          <Gem size={13} className="shrink-0" aria-hidden />
          {traits.label}
        </span>
      ) : null}
      {others.length > 0 ? (
        <span className="inline-flex flex-wrap items-center gap-x-2">
          {traits ? 'Ή μήπως' : 'Μήπως ψάχνετε την πέτρα'}
          {others.map((other) => (
            <button key={other.query} type="button" onClick={() => onChange?.(other.query)} className="min-h-6 font-semibold text-laurel-700 underline underline-offset-2 hover:text-laurel-900 max-sm:min-h-11">
              {other.label};
            </button>
          ))}
        </span>
      ) : null}
    </div>
  );
}
