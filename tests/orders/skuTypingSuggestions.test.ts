import { describe, expect, it } from 'vitest';
import type { Product } from '../../types';
import { buildSkuTyping } from '../../features/orders/skuTypingSuggestions';

const product = (sku: string, suffixes: string[] = [], extra: Partial<Product> = {}) => ({
  sku, prefix: sku.slice(0, 2), category: 'Μενταγιόν', gender: 'Women', is_component: false,
  variants: suffixes.map((suffix) => ({ suffix, description: '' })), ...extra,
}) as unknown as Product;

const products = [
  product('SK010', ['P', 'X']), product('SK005', ['', 'PAK', 'P', 'XLR']), product('SK006', ['X']), product('SK100'),
  product('RN001', ['P'], { category: 'Δαχτυλίδι', gender: 'Men' } as Partial<Product>), product('SK007', [], { is_component: true }),
];
const codes = (input: string) => buildSkuTyping(input, products).rows.map((row) => `${row.product.sku}${row.variant?.suffix ?? ''}${row.choices ? `(${row.choices})` : ''}`);
const enter = (input: string) => { const row = buildSkuTyping(input, products).enter; return row && `${row.product.sku}${row.variant?.suffix ?? ''}`; };

describe('buildSkuTyping', () => {
  it('lists products in natural order, with components left out and the only variant filled in', () => {
    expect(codes('SK0')).toEqual(['SK005(4)', 'SK006X', 'SK010(2)']);
    expect(codes('S')).toEqual([]);
    expect(enter('SK0')).toBeNull();
  });

  it('opens a product into its variants and narrows them letter by letter', () => {
    expect(codes('SK005')).toEqual(['SK005', 'SK005P', 'SK005PAK', 'SK005XLR']);
    expect(codes('SK005P')).toEqual(['SK005P', 'SK005PAK']);
    expect(codes('SK005PA')).toEqual(['SK005PAK']);
    expect([enter('SK005'), enter('SK005P'), enter('SK005PA')]).toEqual(['SK005', 'SK005P', 'SK005PAK']);
  });

  it('shows the variants of a main code that needs a choice, and lets Enter open the product', () => {
    expect(codes('SK010')).toEqual(['SK010P', 'SK010X']);
    expect(buildSkuTyping('SK010', products).enter).toMatchObject({ choices: 2, exact: true });
  });

  it('offers the sizes that still fit, and keeps the piece while the size is typed', () => {
    expect(buildSkuTyping('RN001P', products).sizes).toHaveLength(13);
    for (const input of ['RN001P-', 'RN001P-6', 'RN001P-62', 'RN001P62']) expect(codes(input)).toEqual(['RN001P']);
    expect(buildSkuTyping('RN001P-6', products).sizes[0]).toBe('60');
    expect(buildSkuTyping('RN001P-62', products)).toMatchObject({ size: '62', sizes: [], code: 'RN001P' });
    expect(buildSkuTyping('RN001P-99', products)).toMatchObject({ size: undefined, sizeToken: '99', sizes: [] });
  });

  it('understands a keyboard left on Greek, finishes and stones', () => {
    expect(codes('ΣΚ005')).toEqual(codes('SK005'));
    expect(codes('XLR')).toEqual(['SK005XLR']);
    expect(codes('ZZ999')).toEqual([]);
  });
});
