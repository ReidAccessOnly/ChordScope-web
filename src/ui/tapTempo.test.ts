import { describe, expect, it } from 'vitest';
import { MAX_TAPS, RESET_MS, addTap, tempoFromTaps } from './tapTempo';

/** Tap at the given gaps (ms), starting at t=1000. */
function tapAt(gaps: number[]): number[] {
  let taps: number[] = [];
  let t = 1000;
  taps = addTap(taps, t);
  for (const g of gaps) taps = addTap(taps, (t += g));
  return taps;
}

describe('tap tempo', () => {
  it('waits for four taps before giving a tempo', () => {
    expect(tempoFromTaps(tapAt([500]))).toBeNull();
    expect(tempoFromTaps(tapAt([500, 500]))).toBeNull();
    expect(tempoFromTaps(tapAt([500, 500, 500]))).toBe(120);
  });

  it('averages out ordinary human wobble', () => {
    expect(tempoFromTaps(tapAt([652, 648, 660, 645, 655]))).toBe(92);
  });

  it('ignores one badly-timed tap', () => {
    // steady 100 BPM (600 ms) with one late tap (800 ms)
    expect(tempoFromTaps(tapAt([600, 600, 800, 600, 600]))).toBe(100);
  });

  it('starts again after a pause', () => {
    const taps = addTap(tapAt([500, 500, 500]), 1000 + 1500 + RESET_MS + 1);
    expect(taps).toHaveLength(1);
    expect(tempoFromTaps(taps)).toBeNull();
  });

  it('gets closer the longer you tap', () => {
    // 97 BPM (618.56 ms) with ±25 ms of human wobble on every tap
    const period = 60000 / 97;
    const wobble = [18, -22, 5, 25, -9, -25, 12, 0, -17, 21, -4, 9, -20, 15, -12, 24, -6, 3, -24, 10];
    let taps: number[] = [];
    for (let i = 0; i < 30; i++) taps = addTap(taps, 1000 + i * period + wobble[i % wobble.length]);
    expect(tempoFromTaps(taps)).toBe(97);
  });

  it('counts a missed tap as two beats', () => {
    expect(tempoFromTaps(tapAt([500, 500, 1000, 500, 500]))).toBe(120);
  });

  it('follows a new tempo if you keep tapping', () => {
    const taps = tapAt([500, 500, 500, ...Array(MAX_TAPS).fill(750)]);
    expect(tempoFromTaps(taps)).toBe(80);
    // …and switches after just a few taps at the new speed
    expect(tempoFromTaps(tapAt([...Array(12).fill(500), 750, 750, 750]))).toBe(80);
  });
});
