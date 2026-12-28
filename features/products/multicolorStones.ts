import { FINISH_CODES, requiresSettingStage } from '../../constants';
import { Gender, MaterialType, type Material, type Product, type RecipeItem } from '../../types';
import { getStoneFamily, materialAudience, normalizeStoneName } from '../resources/stoneFamilies';

/**
 * «Πολύχρωμο» (MUL) is one code for two different things: several Διπλέτες in different stones,
 * or several Ζιργκόν in different colours. The recipe tells which; the variant description keeps it,
 * so every screen that only knows the variant can still name it correctly.
 */
export const MULTICOLOR_CODE = 'MUL';
export type MulticolorKind = 'doublet' | 'zircon';

export const MULTICOLOR_NEUTRAL_NAME = 'Πολύχρωμες Πέτρες';
export const MULTICOLOR_NAMES: Record<MulticolorKind, string> = {
  doublet: 'Πολύχρωμες Διπλέτες',
  zircon: 'Πολύχρωμα Ζιργκόν',
};

export const isMulticolorSuffix = (suffix?: string | null): boolean => (suffix || '').toUpperCase().endsWith(MULTICOLOR_CODE);

export function multicolorKindFromText(text?: string | null): MulticolorKind | null {
  const plain = normalizeStoneName(text || '');
  if (plain.includes('διπλετ')) return 'doublet';
  if (plain.includes('ζιργκον')) return 'zircon';
  return null;
}

export const multicolorName = (kind: MulticolorKind | null | undefined): string => (kind ? MULTICOLOR_NAMES[kind] : MULTICOLOR_NEUTRAL_NAME);

export interface RecipeStoneProfile {
  /** Which multicolour kinds the chosen materials allow. Empty while no such stone has been added. */
  kinds: MulticolorKind[];
  /** Set only when every gendered stone of the recipe is for the same people. */
  audience: Gender.Men | Gender.Women | null;
}

type MaterialLookup = (id: string) => Pick<Material, 'type' | 'name' | 'stones_per_strand'> | undefined;

export function getRecipeStoneProfile(recipe: readonly RecipeItem[] | null | undefined, findMaterial: MaterialLookup): RecipeStoneProfile {
  const kinds = new Set<MulticolorKind>();
  const audiences = new Set<Gender.Men | Gender.Women>();
  (recipe || []).forEach((item) => {
    if (item.type !== 'raw') return;
    const material = findMaterial(item.id);
    if (!material || material.type !== MaterialType.Stone) return;
    const family = getStoneFamily(material);
    if (family === 'doublet' || family === 'zircon') kinds.add(family);
    const audience = materialAudience(material);
    if (audience) audiences.add(audience);
  });
  return { kinds: [...kinds], audience: audiences.size === 1 ? [...audiences][0] : null };
}

/** The kind the recipe settles by itself; null when it holds both or neither. */
export const settledMulticolorKind = (profile: Pick<RecipeStoneProfile, 'kinds'>): MulticolorKind | null =>
  (profile.kinds.length === 1 ? profile.kinds[0] : null);

/** Zircon codes that go through the setter. */
export const ZIRCON_CODES: readonly string[] = ['LE', 'PR', 'AK', 'MP', 'KO', 'MV', 'RZ', 'CI', MULTICOLOR_CODE];

/** Only a label the builder can actually write is positive evidence for skipping the setter.
 * Free text such as «όχι διπλέτες» must not make an otherwise unknown variant skip a stage. */
const doubletLabel = normalizeStoneName(MULTICOLOR_NAMES.doublet);
const finishLabels = new Set(Object.values(FINISH_CODES).map(normalizeStoneName));
const namesZircon = (plain: string) => plain.includes('ζιργκον') || plain.includes('zircon');
function isSavedDoubletLabel(plain: string): boolean {
  const parts = plain.split(/\s+-\s+/);
  if (parts.length > 2 || (parts.length === 2 && !finishLabels.has(parts[0]))) return false;
  return parts[parts.length - 1].replace(/\s*\([^()]*\)$/, '').trim() === doubletLabel;
}

export function stoneCodeNeedsSetting(
  code: string | null | undefined, recipe: readonly RecipeItem[] | null | undefined,
  findMaterial: MaterialLookup, description?: string,
): boolean {
  if (!code || !ZIRCON_CODES.includes(code)) return false;
  if (code !== MULTICOLOR_CODE) return true;
  const plain = normalizeStoneName(description || '');
  // Conflicting evidence fails towards setting, including an independently required zircon in the recipe.
  if (namesZircon(plain)) return true;
  let doubletMaterial = false;
  for (const item of recipe || []) {
    if (item.type !== 'raw') continue;
    const material = findMaterial(item.id);
    if (!material) return true; // An unresolved ingredient is not proof of a zircon-free recipe.
    if (material.type !== MaterialType.Stone) continue;
    // The resource family can be 'strand' for a named zircon sold by strand.
    if (namesZircon(normalizeStoneName(material.name))) return true;
    const family = getStoneFamily(material);
    if (family === 'zircon') return true;
    if (family === 'doublet') doubletMaterial = true;
  }
  return !(doubletMaterial || isSavedDoubletLabel(plain));
}

/** A sibling finish's description is not evidence about the ordered variant. */
export function variantStoneNeedsSetting(
  code: string | null | undefined, suffix: string, product: Pick<Product, 'sku' | 'variants' | 'recipe'> | null | undefined,
  findMaterial: MaterialLookup,
): boolean {
  if (code !== MULTICOLOR_CODE) return stoneCodeNeedsSetting(code, product?.recipe, findMaterial);
  if (product && requiresSettingStage(product.sku)) return true;
  const wanted = suffix.trim().toUpperCase();
  const variant = product?.variants?.find((row) => row.suffix.trim().toUpperCase() === wanted);
  return stoneCodeNeedsSetting(code, product?.recipe, findMaterial, variant?.description);
}

/** «Πολύχρωμες Διπλέτες (Κόπερ, Λάπις)». Zircon colours drop the repeated word. */
export function buildMulticolorLabel(kind: MulticolorKind | null, stoneNames: readonly string[] = []): string {
  const parts = stoneNames.map((name) => name.replace(/\s*Ζιργκόν$/i, '').trim()).filter(Boolean);
  return parts.length > 0 ? `${multicolorName(kind)} (${parts.join(', ')})` : multicolorName(kind);
}

/** Puts the specific name into an automatic description such as «Επίχρυσο - Πολύχρωμες Πέτρες». */
export const nameMulticolorInDescription = (description: string, label: string): string => description.replace(MULTICOLOR_NEUTRAL_NAME, label);

/** Corrects the wording after the materials changed kind. A description someone wrote freely is left alone. */
export function retargetMulticolorDescription(description: string, kind: MulticolorKind): string {
  const current = [MULTICOLOR_NEUTRAL_NAME, ...Object.values(MULTICOLOR_NAMES)].find((name) => name !== MULTICOLOR_NAMES[kind] && description.includes(name));
  if (!current) return description;
  const at = description.indexOf(current);
  const tail = description.slice(at + current.length).replace(/^\s*\([^)]*\)/, '');
  return `${description.slice(0, at)}${MULTICOLOR_NAMES[kind]}${tail}`;
}
