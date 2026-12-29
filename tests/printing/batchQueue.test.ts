import { describe, expect, it } from 'vitest';
import {
  addToBatchQueue, batchCode, batchItemCode, buildBatchCodeIndex, getBatchFinishGroups, parseBatchQueue, resolveBatchCode,
  resolveBatchEntry, serializeBatchQueue,
} from '../../features/printing/batchQueue';
import { Gender, type Product } from '../../types';

const product = (sku: string, suffixes: string[], gender = Gender.Women, descriptions: Record<string, string> = {}) => ({
  sku, prefix: sku.slice(0, 2), category: 'Δαχτυλίδι', gender,
  variants: suffixes.map(suffix => ({ suffix, description: descriptions[suffix] || '', stock_qty: 0 })),
}) as unknown as Product;

// Shapes taken from the real catalogue.
const catalogue = [
  product('RN036', ['PAX', 'PFI', 'PKR', 'PLA'], Gender.Men),
  product('DA755', ['D']),
  product('DA755S', ['DAK', 'DKO', 'DLE']),
  product('BR001', ['P', 'X']),
  product('BR001MS', ['PAK', 'XAK']),
  product('BR001S', ['PAK', 'XAK']),
  product('DA152', ['D']),
  product('DA152S', ['D']),
  product('DA1019', ['HAK', 'PAK', 'PKO', 'XAK']),
  product('ST9810', ['', 'H', 'P', 'X']),
  product('RN196', [' ', 'X'], Gender.Men),
  product('DA011', ['DAI', 'DCO', 'PCO'], Gender.Women, { PCO: 'Πατίνα - Κόπερ' }),
  product('PN001', []),
];
const index = buildBatchCodeIndex(catalogue);
const codes = (code: string, exact = false) => resolveBatchCode(code, index, exact).map(batchCode);

describe('batch codes', () => {
  it('a finish letter brings every variant of that finish', () => {
    expect(codes('RN036P')).toEqual(['RN036PAX', 'RN036PFI', 'RN036PKR', 'RN036PLA']);
    expect(codes('DA1019P')).toEqual(['DA1019PAK', 'DA1019PKO']);
    expect(codes('DA1019X')).toEqual(['DA1019XAK']);
    expect(codes('DA011P')).toEqual(['DA011PCO']);
  });

  it('includes stone editions saved under their own SKU, and only those', () => {
    expect(codes('DA755D')).toEqual(['DA755D', 'DA755SDAK', 'DA755SDKO', 'DA755SDLE']);
    expect(codes('BR001X')).toEqual(['BR001X', 'BR001SXAK', 'BR001MSXAK']);
    expect(codes('DA152D')).toEqual(['DA152D']);
  });

  it('never invents a finish the product does not have', () => {
    expect(codes('RN036X')).toEqual([]);
    expect(codes('DA755X')).toEqual([]);
  });

  it('keeps complete codes, base variants and plain products as they are', () => {
    expect(codes('RN036PKR')).toEqual(['RN036PKR']);
    expect(codes('ST9810')).toEqual(['ST9810']);
    expect(codes('RN196')).toEqual(['RN196']);
    expect(codes('PN001')).toEqual(['PN001']);
    expect(codes('RN036')).toHaveLength(4);
    expect(codes('DA755D', true)).toEqual(['DA755D']);
  });

  it('applies a size and rejects an impossible one', () => {
    expect(resolveBatchEntry('rn036p-62', index)[0]).toMatchObject({ size: '62', matches: { length: 4 } });
    expect(resolveBatchEntry('RN036P-99', index)[0].matches).toEqual([]);
  });

  it('groups the whole design by finish', () => {
    expect(getBatchFinishGroups(catalogue[3], index).map(group => [group.finish, group.matches.length])).toEqual([['P', 3], ['X', 3]]);
  });
});

describe('batch queue text', () => {
  const written = (text: string) => serializeBatchQueue(parseBatchQueue(text, index));

  it('every variant reads back as exactly itself', () => {
    const items = catalogue.flatMap(owner => (owner.variants || []).map(variant => ({ product: owner, variant, quantity: 3 })));
    const lines = parseBatchQueue(serializeBatchQueue(items), index);
    expect(lines.map(line => line.kind === 'item' && line.variant)).toEqual(items.map(item => item.variant));
  });

  it('keeps sizes, quantities and unknown lines', () => {
    expect(written('RN036PKR 62 2\nNOPE 4\nRN036PLA-99 1\nDA755D')).toBe('RN036PKR-62 2\nNOPE 4\nRN036PLA-99 1\nDA755D 1');
  });

  it('adds next to the same product and raises the quantity of a code already there', () => {
    const queue = parseBatchQueue('RN036PKR 1\nDA755D 1', index);
    const added = [...resolveBatchCode('RN036PKR', index), ...resolveBatchCode('RN036PLA', index), ...resolveBatchCode('PN001', index)]
      .map(match => ({ ...match, quantity: 2 }));
    expect(serializeBatchQueue(addToBatchQueue(queue, added))).toBe('RN036PKR 3\nRN036PLA 2\nDA755D 1\nPN001 2');
    expect(addToBatchQueue(queue, added, true).map(line => 'product' in line && batchItemCode(line))[0]).toBe('PN001');
  });

  it('gives repeated lines separate keys', () => {
    expect(parseBatchQueue('DA755D 1\nDA755D 1', index).map(line => line.key)).toEqual(['DA755D||0', 'DA755D||1']);
  });
});
