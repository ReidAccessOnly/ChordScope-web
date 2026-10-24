import { describe, expect, it } from 'vitest';
import {
  type ChordSym,
  type Measure,
  counterparts,
  displayBars,
  measureOf,
  playOrder,
  setRepeat,
  shownAs,
  summarize,
} from './model';

const I: ChordSym = { degree: 0, quality: 'major' };
const IV: ChordSym = { degree: 5, quality: 'major' };
const V: ChordSym = { degree: 7, quality: 'major' };
const VI: ChordSym = { degree: 9, quality: 'minor' };
const bars = (...chords: ChordSym[]): Measure[] => chords.map((c) => measureOf(c));
/** Render the display compactly: ‖: 1 4 5 1 :‖×4, % for same-again. */
const show = (chart: Measure[], summarise = true) =>
  displayBars(chart, summarise)
    .map((b) => `${b.repeatStart ? '‖:' : ''}${b.simile ? '%' : b.measure.slots[0].chord?.degree ?? '–'}${b.repeatTimes ? `:‖×${b.repeatTimes}` : ''}`)
    .join(' ');

describe('automatic repeats (display only)', () => {
  it('shows a phrase played four times once, with ×4', () => {
    const chart = bars(I, IV, V, I, I, IV, V, I, I, IV, V, I, I, IV, V, I);
    expect(show(chart)).toBe('‖:0 5 7 0:‖×4');
  });

  it('leaves the bars themselves alone — all 16 are still there to play', () => {
    const chart = bars(I, IV, V, I, I, IV, V, I);
    expect(summarize(chart)).toEqual([{ kind: 'repeat', start: 0, length: 4, times: 2, manual: false }]);
    expect(chart).toHaveLength(8);
  });

  it('shows the same bar again as %', () => {
    expect(show(bars(I, I, I, IV))).toBe('0 % % 5');
  });

  it('writes everything out when summarising is off', () => {
    expect(show(bars(I, IV, I, IV), false)).toBe('0 5 0 5');
  });

  it('finds a repeat after an intro, and stops at a variation', () => {
    const chart = bars(VI, I, IV, I, IV, I, V);
    expect(show(chart)).toBe('9 ‖:0 5:‖×2 0 7');
  });

  it('prefers the phrase that covers the most bars', () => {
    // 1 4 1 4 1 4 5 5 → the 2-bar phrase ×3 (6 bars), then 5 %
    expect(show(bars(I, IV, I, IV, I, IV, V, V))).toBe('‖:0 5:‖×3 7 %');
  });

  it('does not hide a section that starts a later pass', () => {
    const chart = bars(I, IV, I, IV);
    chart[2] = { ...chart[2], section: 'Chorus' };
    expect(show(chart)).toBe('0 5 0 5');
  });

  it('maps a bar in a later pass back to the one drawn', () => {
    const chart = bars(I, IV, V, I, I, IV, V, I);
    expect(shownAs(chart, 6)).toEqual({ index: 2, pass: 2, times: 2 });
    expect(counterparts(chart, 1)).toEqual([1, 5]);
  });
});

describe('manual repeats', () => {
  it('plays the bars N times and shows them once', () => {
    const chart = setRepeat(bars(I, IV, V, I, VI), 0, 4, 3);
    expect(show(chart)).toBe('‖:0 5 7 0:‖×3 9');
    expect(playOrder(chart)).toEqual([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3, 4]);
  });

  it('can repeat a single bar', () => {
    const chart = setRepeat(bars(I, IV), 1, 1, 4);
    expect(show(chart)).toBe('0 ‖:5:‖×4');
    expect(playOrder(chart)).toEqual([0, 1, 1, 1, 1]);
  });

  it('replaces an overlapping repeat instead of nesting', () => {
    let chart = setRepeat(bars(I, IV, V, I), 0, 2, 2);
    chart = setRepeat(chart, 1, 3, 2);
    expect(chart[0].repeat).toBeUndefined();
    expect(chart[1].repeat).toEqual({ length: 3, times: 2 });
  });

  it('is removed by setting ×1', () => {
    const chart = setRepeat(setRepeat(bars(I, IV), 0, 2, 4), 0, 2, 1);
    expect(chart.every((m) => !m.repeat)).toBe(true);
    expect(playOrder(chart)).toEqual([0, 1]);
  });

  it('stays inside the chart if bars after it are removed', () => {
    const chart = setRepeat(bars(I, IV, V), 1, 2, 2).slice(0, 2);
    expect(playOrder(chart)).toEqual([0, 1, 1]);
  });
});
