// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { WeightInput } from '../../components/NewProduct/wizardUi';
import { getMoldSuggestions } from '../../features/products/newProductHelpers';
import { findSimilarProducts, getUsualFinishes, getUsualMaterials, suggestNextSkus } from '../../features/products/wizardSuggestions';
import { Gender, type Product, type RecipeItem } from '../../types';

afterEach(cleanup);
const product = (sku: string, extra: Partial<Product> = {}): Product => ({ sku, category: 'Σταυρός', gender: Gender.Women, recipe: [], variants: [], is_component: false, ...extra } as Product);
const raw = (id: string, quantity: number): RecipeItem => ({ type: 'raw', id, quantity });

describe('suggestNextSkus', () => {
  const series = (from: number, count: number) => Array.from({ length: count }, (_, i) => product(`ST${String(from + i).padStart(3, '0')}`));
  it('continues the numbering in use and ignores stray long numbers', () => {
    expect(suggestNextSkus('st', [...series(1, 20), product('ST021S'), product('ST9863'), product('STX500')])).toEqual(['ST022']);
  });
  it('offers both numberings when a prefix has two', () => {
    expect(suggestNextSkus('ST', [...series(1, 6), ...series(9860, 8)])).toEqual(['ST9868', 'ST007']);
  });
  it('says nothing once a number is typed or for an unknown series', () => {
    expect(suggestNextSkus('ST0', series(1, 6))).toEqual([]);
    expect(suggestNextSkus('ZZ', series(1, 6))).toEqual([]);
  });
});

describe('suggestions from similar pieces', () => {
  const similar = [
    product('ST1', { recipe: [raw('a', 2), raw('b', 1)], variants: [{ suffix: 'X' }, { suffix: 'PLA' }] as any }),
    product('ST2', { recipe: [raw('a', 2)], variants: [{ suffix: 'XLA' }] as any }),
    product('ST3', { recipe: [raw('a', 5), raw('b', 1)], variants: [{ suffix: 'XCO' }] as any }),
  ];
  it('offers materials used at least twice, with their usual quantity, and drops those already added', () => {
    expect(getUsualMaterials(similar, []).map(({ item }) => item)).toEqual([raw('a', 2), raw('b', 1)]);
    expect(getUsualMaterials(similar, [raw('a', 1)]).map(({ item }) => item)).toEqual([raw('b', 1)]);
  });
  it('offers the finishes most of them come in', () => expect(getUsualFinishes(similar)).toEqual(['X']));
  it('prefers the same gender when there are enough pieces', () => {
    const men = product('ST4', { gender: Gender.Men });
    expect(findSimilarProducts([...similar, men], 'Σταυρός', Gender.Women)).toHaveLength(3);
    expect(findSimilarProducts([...similar, men], 'Σταυρός', Gender.Men)).toHaveLength(4);
    expect(findSimilarProducts(similar, '', Gender.Women)).toEqual([]);
  });
});

it('suggests the mould described with the code of the piece', () => {
  const molds = [{ code: 'L001', description: 'RN001' }, { code: 'L002', description: 'RN0012' }] as any;
  expect(getMoldSuggestions(molds, [], 'RN001', '').suggestedMolds.map((m) => m.code)).toEqual(['L001']);
});

it('takes a weight with a comma or a dot, one key at a time', () => {
  const Harness = () => { const [value, setValue] = useState(0); return <><WeightInput id="w" ariaLabel="Βάρος" value={value} onChange={setValue} /><output>{value}</output></>; };
  render(<Harness />);
  const input = screen.getByLabelText('Βάρος') as HTMLInputElement;
  expect(input.value).toBe('');
  for (const text of ['0', '0,', '0,0', '0,05']) { fireEvent.change(input, { target: { value: text } }); expect(input.value).toBe(text); }
  expect(screen.getByRole('status').textContent).toBe('0.05');
  fireEvent.change(input, { target: { value: '0,05x' } });
  expect(input.value).toBe('0,05');
});
