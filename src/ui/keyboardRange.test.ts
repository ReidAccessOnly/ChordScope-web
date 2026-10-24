import { describe, expect, it } from 'vitest';
import { DEFAULT_RANGE, expandRange } from './keyboardRange';

describe('expandRange', () => {
  it('keeps the default when everything fits', () => {
    expect(expandRange(DEFAULT_RANGE, [60, 64, 67])).toEqual(DEFAULT_RANGE);
  });
  it('grows upward to the next C', () => {
    expect(expandRange(DEFAULT_RANGE, [74])).toEqual({ low: 48, high: 84 }); // D5 → up to C6
  });
  it('grows downward to the C below', () => {
    expect(expandRange(DEFAULT_RANGE, [40])).toEqual({ low: 36, high: 72 }); // E2 → from C2
  });
  it('covers a wide two-hand spread both ways', () => {
    expect(expandRange(DEFAULT_RANGE, [31, 88])).toEqual({ low: 24, high: 96 });
  });
  it('never shrinks on its own', () => {
    expect(expandRange({ low: 36, high: 84 }, [60])).toEqual({ low: 36, high: 84 });
  });
  it('stops at the ends of an 88-key piano', () => {
    expect(expandRange(DEFAULT_RANGE, [21, 108])).toEqual({ low: 21, high: 108 });
  });
});
