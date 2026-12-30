import { describe, expect, it } from 'vitest';
import { focusQuery, matchCatalogVariant, parseCatalogQuery } from '../../features/catalog/catalogSearch';
import { findProducts } from '../../features/catalog/codeLookup';
import { Gender } from '../../types';

const ring = {
  sku: 'BDA014', category: 'Δαχτυλίδι', gender: Gender.Women, selling_price: 20,
  variants: [
    { suffix: 'P', selling_price: 20, available_qty: 0 },
    { suffix: 'X', selling_price: 30, available_qty: 2 },
    { suffix: 'XAK', selling_price: 45, available_qty: 0 },
  ],
};
const find = (text: string, multiplier = 1) => matchCatalogVariant(ring, parseCatalogQuery(text), multiplier);

describe('catalogue search', () => {
  it('reads a code in Greek or Latin letters, whole or in part', () => {
    expect(find('bda014')).toBe(0);
    expect(find('ΒΔΑ014')).toBe(0);
    expect(find('BDA014XAK')).toBe(2);
    expect(find('BDA015')).toBe(-1);
  });

  it('understands kind, metal and stone in any order, form and spelling', () => {
    expect(find('δαχτυλίδια επίχρυσα')).toBe(1);
    expect(find('επίχρυσο δακτυλίδι')).toBe(1);
    expect(find('επίχρυσο με πέτρα')).toBe(2);
    expect(find('χωρίς πέτρες')).toBe(0);
    expect(find('βραχιόλι')).toBe(-1);
  });

  it('reads the letters of a finish and a stone, in either keyboard', () => {
    expect(find('X')).toBe(1);
    expect(find('XAK')).toBe(2);
    expect(find('ΧΑΚ')).toBe(2);
    expect(find('δαχτυλίδι XAK έως 50')).toBe(2);
    expect(find('PAK')).toBe(-1);
    expect(find('XLR')).toBe(-1);
  });

  it('reads price limits in the prices the screen shows', () => {
    expect(find('έως 25')).toBe(0);
    expect(find('κάτω από 15')).toBe(-1);
    expect(find('από 25 έως 40')).toBe(1);
    expect(find('40-50 €')).toBe(2);
    expect(find('έως 25', 3)).toBe(-1);
    expect(find('έως 60', 3)).toBe(0);
  });

  it('answers on the home page only for the variants that were asked for', () => {
    const other = { ...ring, sku: 'BDA020' };
    const [first] = findProducts([ring, other], 'επίχρυσο δαχτυλίδι').matches;
    expect(first).toMatchObject({ variant: null, variantIndex: 1, price: 30, from: true, stock: 2 });
  });

  it('chooses the variant that is in stock or of the filtered metal', () => {
    expect(find('διαθέσιμα')).toBe(1);
    expect(matchCatalogVariant(ring, focusQuery('', { inStock: true }))).toBe(1);
    expect(matchCatalogVariant(ring, focusQuery('', { finish: 'X' }))).toBe(1);
    expect(focusQuery('')).toBeNull();
  });
});
