import type { Product } from '../types';

export function wholesaleLock(product: Product, suffix: string | null) {
  if (product.wholesale_locked) return 'sku';
  if (suffix !== null && product.wholesale_locked_suffixes?.includes(suffix)) return 'variant';
  return null;
}

// Do not replay old lock state when editing unrelated product fields.
export function changedWholesaleLocks(original: Product, edited: Product) {
  const valid = new Set(edited.variants?.map(v => v.suffix));
  const suffixes = (edited.wholesale_locked_suffixes ?? []).filter(s => valid.has(s));
  return {
    ...(!!original.wholesale_locked !== !!edited.wholesale_locked && { wholesale_locked: !!edited.wholesale_locked }),
    ...(JSON.stringify(original.wholesale_locked_suffixes ?? []) !== JSON.stringify(suffixes) &&
      { wholesale_locked_suffixes: suffixes }),
  };
}
