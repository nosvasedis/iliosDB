import { describe, expect, it } from 'vitest';
import { Gender } from '../../types';
import { matchesSkuTraits, matchingTraitSuffixes, parseSkuTraits, productTraitTest, skuTraitAlternatives, skuTraitTest } from '../../utils/skuTraits';

const women = (sku: string, ...suffixes: string[]) => ({ sku, gender: Gender.Women, category: 'Δαχτυλίδι', plating_type: 'None', variants: suffixes.map((suffix) => ({ suffix, description: '' })) });
const men = (sku: string, ...suffixes: string[]) => ({ ...women(sku, ...suffixes), gender: Gender.Men });
const da = women('DA001', 'X', 'XLR', 'DLR', 'PLR', 'LR', 'XCO', 'XPCO', 'PCO', 'P');
const found = (query: string, product = da) => { const traits = parseSkuTraits(query); return traits && matchingTraitSuffixes(traits, product); };

describe('skuTraits', () => {
  it('reads a finish, a stone, or both', () => {
    expect(found('X')).toEqual(['X', 'XLR', 'XCO', 'XPCO']);
    expect(found('xlr')).toEqual(['XLR']);
    expect(found('DLR')).toEqual(['DLR']);
    expect(found('LR')).toEqual(['XLR', 'DLR', 'PLR', 'LR']);
    expect(parseSkuTraits('XLR')?.label).toBe('Επίχρυσο · Λαμπραδορίτης');
  });

  it('reads the same in separate words, in Greek, and with the keyboard on Greek', () => {
    for (const query of ['X LR', 'LR X', 'επίχρυσα με λαμπραδορίτη', 'Επίχρυσο Λαμπραδορίτης', 'ΧΛΡ', 'χλρ']) expect(found(query), query).toEqual(['XLR']);
    expect(found('σκέτο LR')).toEqual(found('LR'));
    expect(found('Χ')).toEqual(found('X'));
    expect(found('Ρ')).toEqual(['PLR', 'PCO', 'P']);
    expect(found('λουστρέ')).toEqual(['LR']);
    expect(found('επίχρυσο χωρίς πέτρα')).toEqual(['X']);
  });

  it('takes either finish or either stone when two are given', () => {
    expect(found('X D LR')).toEqual(['XLR', 'DLR']);
    expect(found('X LR CO')).toEqual(['XLR', 'XCO']);
  });

  it('keeps inside a family, a code or a category', () => {
    for (const query of ['DA XLR', 'DAXLR', 'DA001 XLR', '001 XLR', 'δαχτυλίδια XLR']) expect(found(query), query).toEqual(['XLR']);
    expect(found('SK XLR')).toEqual([]);
    expect(found('σκουλαρίκια XLR')).toEqual([]);
  });

  it('leaves codes, families and free text to the ordinary search', () => {
    for (const query of ['', 'DA', 'DA001', 'DA001X', 'XR', 'XR2020P', 'PN', 'DM', 'RZ', 'STX', 'ST', 'ΔΑ', 'δαχτυλίδι', 'Μαρία', 'ΒΔΑ', '045', 'S', 'K']) expect(parseSkuTraits(query), query).toBeNull();
  });

  it('answers while the stone is still being typed', () => {
    expect(found('XL')).toEqual(['XLR']);
    expect(found('XPC')).toEqual(['XPCO']);
  });

  it('reads PCO as copper on patina and offers the green copper', () => {
    expect(found('PCO')).toEqual(['PCO']);
    expect(skuTraitAlternatives('PCO')).toEqual([{ label: 'Πράσινο Κόπερ', query: 'Πράσινο Κόπερ' }]);
    expect(found('Πράσινο Κόπερ')).toEqual(['XPCO']);
    expect(found('κόπερ')).toEqual(['XCO', 'PCO']);
    expect(skuTraitAlternatives('RZ')).toEqual([{ label: 'Ροζ Ζιργκόν', query: 'Ροζ Ζιργκόν' }]);
    expect(skuTraitAlternatives('XLR')).toEqual([]);
    expect(skuTraitAlternatives('LE').map((item) => item.label)).toEqual(['Λευκά Ζιργκόν', 'Χαολίτης']);
  });

  it('finds a stone by name whatever its code is for men and women', () => {
    expect(found('PAX', men('RN1', 'PAX', 'XAX'))).toEqual(['PAX']);
    expect(found('PAX', women('DA2', 'PPAX', 'XPAX'))).toEqual(['PPAX']);
    expect(found('πράσινος αχάτης', men('RN1', 'PAX', 'XAX'))).toEqual(['PAX', 'XAX']);
    expect(found('ζιργκόν', women('DA2', 'XLE', 'XKO', 'XLR', 'XMUL'))).toEqual(['XLE', 'XKO']);
  });

  it('uses the plating of a product without variants', () => {
    const plain = { ...women('ST1'), plating_type: 'Gold-Plated' };
    expect(productTraitTest('X')!(plain)).toBe(true);
    expect(productTraitTest('P')!(plain)).toBe(false);
  });

  it('works on lines whose product is unknown', () => {
    expect(skuTraitTest('XLR')!({ sku: 'OLD1', suffix: 'XLR' })).toBe(true);
    expect(skuTraitTest('XLR')!({ sku: 'OLD1', suffix: 'XLA' })).toBe(false);
  });

  it('reads back every name it suggests, for each stone code', () => {
    for (const code of ['CO', 'COMG', 'MG', 'LE', 'AZM', 'SB', 'TPR', 'KAX', 'QN', 'BSU', 'SD', 'XAL', 'FI']) {
      for (const name of parseSkuTraits(code)!.stones) expect([...parseSkuTraits(name)!.stones], name).toEqual([name]);
    }
  });

  it('finds a stone whose code belongs to the other gender', () => {
    const query = parseSkuTraits('XKR')!;
    expect(query.label).toBe('Επίχρυσο · Κορνεόλη');
    for (const gender of [Gender.Women, Gender.Men, Gender.Unisex]) expect(matchesSkuTraits(query, { sku: 'DA001', suffix: 'XKR', gender })).toBe(true);
  });
});
