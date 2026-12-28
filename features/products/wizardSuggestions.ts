import type { Gender, Product, RecipeItem } from '../../types';
import { getVariantComponents } from '../../utils/pricingEngine';

/** Everything here is a suggestion drawn from the pieces already in the registry. Nothing is applied by itself. */

/**
 * The next free codes once only the letters are typed: ST → ST090, ST9868. A prefix can carry two numberings
 * side by side, so each one really in use gets its own suggestion; a few odd long numbers do not make one.
 */
export function suggestNextSkus(typed: string, products: readonly Product[], limit = 2): string[] {
  const prefix = typed.trim().toUpperCase();
  if (!/^\p{L}{2,4}$/u.test(prefix)) return [];
  const byLength = new Map<number, Set<number>>();
  let total = 0;
  products.forEach((product) => {
    const sku = product.sku.toUpperCase();
    const digits = sku.startsWith(prefix) ? sku.slice(prefix.length).match(/^\d+/)?.[0] : undefined;
    if (!digits) return;
    total += 1;
    byLength.set(digits.length, (byLength.get(digits.length) || new Set<number>()).add(Number(digits)));
  });
  return [...byLength]
    .filter(([, numbers]) => numbers.size >= Math.max(total * 0.15, 2))
    .sort((a, b) => b[1].size - a[1].size)
    .slice(0, limit)
    .map(([length, numbers]) => `${prefix}${String(Math.max(...numbers) + 1).padStart(length, '0')}`)
    // Past 999 the next number falls into the longer numbering and may be taken.
    .filter((code) => !products.some((product) => product.sku.toUpperCase().startsWith(code)));
}

/** Pieces of the same category, for the same gender when there are enough of them. */
export function findSimilarProducts(products: readonly Product[], category: string, gender: Gender | ''): Product[] {
  const wanted = category.trim().toLocaleLowerCase('el');
  if (!wanted) return [];
  const sameCategory = products.filter((product) => !product.is_component && (product.category || '').trim().toLocaleLowerCase('el') === wanted);
  const sameGender = gender ? sameCategory.filter((product) => product.gender === gender) : [];
  return sameGender.length >= 3 ? sameGender : sameCategory;
}

const itemKey = (item: RecipeItem) => (item.type === 'raw' ? `raw:${item.id}` : `component:${item.sku}`);

const mostCommon = (values: number[]): number => {
  const counts = new Map<number, number>();
  values.forEach((value) => counts.set(value, (counts.get(value) || 0) + 1));
  return [...counts].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
};

/** Materials used by at least two similar pieces, most used first, with their usual quantity. */
export function getUsualMaterials(similar: readonly Product[], recipe: readonly RecipeItem[], limit = 6): { item: RecipeItem; uses: number }[] {
  const inRecipe = new Set(recipe.map(itemKey));
  const found = new Map<string, { item: RecipeItem; quantities: number[] }>();
  similar.forEach((product) => (product.recipe || []).forEach((item) => {
    const key = itemKey(item);
    if (inRecipe.has(key) || !(item.quantity > 0)) return;
    const entry = found.get(key) || { item, quantities: [] };
    entry.quantities.push(item.quantity);
    found.set(key, entry);
  }));
  return [...found.values()]
    .filter((entry) => entry.quantities.length >= 2)
    .sort((a, b) => b.quantities.length - a.quantities.length)
    .slice(0, limit)
    .map(({ item, quantities }) => ({ item: { ...item, quantity: mostCommon(quantities) }, uses: quantities.length }));
}

/** Finishes that at least half of the similar pieces come in. */
export function getUsualFinishes(similar: readonly Product[]): string[] {
  const withVariants = similar.filter((product) => (product.variants || []).length > 0);
  if (withVariants.length < 3) return [];
  const counts = new Map<string, number>();
  withVariants.forEach((product) => {
    new Set(product.variants!.map((variant) => getVariantComponents(variant.suffix, product.gender).finish.code))
      .forEach((code) => counts.set(code, (counts.get(code) || 0) + 1));
  });
  return ['', 'P', 'D', 'X', 'H'].filter((code) => (counts.get(code) || 0) >= withVariants.length / 2);
}

/** The categories most used for a gender, for one-tap choice. */
export function getUsualCategories(products: readonly Product[], gender: Gender | '', limit = 6): string[] {
  const counts = new Map<string, number>();
  products.forEach((product) => {
    if (product.is_component || !product.category || (gender && product.gender !== gender)) return;
    counts.set(product.category, (counts.get(product.category) || 0) + 1);
  });
  return [...counts].sort((a, b) => b[1] - a[1]).slice(0, limit).map(([category]) => category);
}
