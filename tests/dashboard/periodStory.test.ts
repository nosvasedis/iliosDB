import { describe, expect, it } from 'vitest';
import { comparisonSentence, periodInSentence, splitHundred } from '../../features/dashboard/periodStory';

describe('periodStory', () => {
  it('always shares out a full hundred, in whole euros', () => {
    const parts = [
      { id: 'left', label: 'Μας μένουν', value: 1 },
      { id: 'silver', label: 'Ασήμι', value: 1 },
      { id: 'labor', label: 'Εργατικά', value: 1 },
    ];
    const rows = splitHundred(parts, 3);
    expect(rows.map((row) => row.euros)).toEqual([34, 33, 33]);
    expect(rows.reduce((sum, row) => sum + row.euros, 0)).toBe(100);
  });

  it('has nothing to share without sales', () => {
    expect(splitHundred([{ id: 'left', label: 'Μας μένουν', value: 5 }], 0)).toEqual([]);
  });

  it('says how the period compares, and stays silent when there is nothing to compare', () => {
    expect(comparisonSentence(12.4, 'από πέρσι τέτοια εποχή')).toBe('Είμαστε 12% πάνω από πέρσι τέτοια εποχή.');
    expect(comparisonSentence(-8, 'από πέρσι τέτοια εποχή')).toBe('Είμαστε 8% κάτω από πέρσι τέτοια εποχή.');
    expect(comparisonSentence(null, 'από πέρσι τέτοια εποχή')).toBeNull();
    expect(comparisonSentence(5, undefined)).toBeNull();
  });

  it('reads naturally inside a sentence', () => {
    expect(periodInSentence('current_year')).toBe('φέτος');
  });
});
