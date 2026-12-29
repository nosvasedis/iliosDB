import { describe, expect, it } from 'vitest';
import { buildBatchLabelOverrideKey } from '../../features/printing/batchLabelOverrides';

describe('batch label override keys', () => {
  it('separates sizes and repeated lines of the same code', () => {
    expect(buildBatchLabelOverrideKey({ sku: 'DM100X', size: '52', occurrence: 0 })).toBe('DM100X|52|0');
    expect(buildBatchLabelOverrideKey({ sku: 'DM100X', size: '54', occurrence: 0 })).toBe('DM100X|54|0');
    expect(buildBatchLabelOverrideKey({ sku: 'DM100X', size: '52', occurrence: 1 })).toBe('DM100X|52|1');
  });

  it('normalizes a missing size', () => {
    expect(buildBatchLabelOverrideKey({ sku: 'da050xkr', occurrence: 0 })).toBe('DA050XKR||0');
  });
});
