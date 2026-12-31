import { describe, expect, it } from 'vitest';
import { getMovementProgressPercent } from '../../components/production/movementFeedback';

describe('movement feedback', () => {

  it('keeps bulk movement progress bounded and count-based', () => {
    expect(getMovementProgressPercent(0, 10)).toBe(0);
    expect(getMovementProgressPercent(2, 10)).toBe(20);
    expect(getMovementProgressPercent(12, 10)).toBe(100);
  });
});
