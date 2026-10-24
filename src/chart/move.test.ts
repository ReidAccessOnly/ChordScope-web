import { describe, expect, it } from 'vitest';
import { type ChordSym, type Measure, measureOf, moveBars, playOrder, removeBars, repeatAt, setPasses, setRepeat } from './model';

const C = (degree: number): ChordSym => ({ degree, quality: 'major' });
/** Bars labelled by degree, e.g. bars(0, 5, 7) → 1 | 4 | 5 */
const bars = (...degrees: number[]): Measure[] => degrees.map((d) => measureOf(C(d)));
const degs = (chart: Measure[]) => chart.map((m) => m.slots[0].chord?.degree ?? '–').join(' ');

describe('moveBars', () => {
  it('moves a bar earlier', () => {
    expect(degs(moveBars(bars(0, 2, 4, 5), 3, 3, 1))).toBe('0 5 2 4');
  });

  it('moves a bar later', () => {
    expect(degs(moveBars(bars(0, 2, 4, 5), 0, 0, 3))).toBe('2 4 0 5');
  });

  it('moves a range to the end', () => {
    expect(degs(moveBars(bars(0, 2, 4, 5, 7), 1, 2, 5))).toBe('0 5 7 2 4');
  });

  it('does nothing when dropped onto itself', () => {
    const chart = bars(0, 2, 4);
    expect(moveBars(chart, 1, 1, 1)).toBe(chart);
    expect(moveBars(chart, 1, 1, 2)).toBe(chart);
  });

  it('keeps a hand-set repeat together when it is moved whole', () => {
    const chart = setRepeat(bars(9, 0, 5, 7), 1, 2, 3); // 6 ‖: 1 4 :‖×3 5
    const moved = moveBars(chart, 1, 2, 4); // move the repeat to the end
    expect(degs(moved)).toBe('9 7 0 5');
    expect(moved[2].repeat).toEqual({ length: 2, times: 3 });
    expect(playOrder(moved)).toEqual([0, 1, 2, 3, 2, 3, 2, 3]);
  });

  it('keeps the rest of a repeat when one bar is dragged out of it', () => {
    const chart = setRepeat(bars(0, 5, 7, 9), 0, 3, 2); // ‖: 1 4 5 :‖×2 6
    const moved = moveBars(chart, 2, 2, 4); // drag the 5 out to the end
    expect(degs(moved)).toBe('0 5 9 7');
    expect(moved[0].repeat).toEqual({ length: 2, times: 2 });
    expect(moved.filter((m) => m.repeat)).toHaveLength(1);
  });

  it('keeps a repeat whole when bars are reordered inside it', () => {
    const chart = setRepeat(bars(0, 5, 7), 0, 2, 3); // ‖: 1 4 :‖×3 5
    const moved = moveBars(chart, 1, 1, 0); // swap the two bars inside the repeat
    expect(degs(moved)).toBe('5 0 7');
    expect(moved[0].repeat).toEqual({ length: 2, times: 3 });
  });

  it('reordering bars inside a section never splits it', () => {
    const chart = bars(9, 0, 5);
    chart[1] = { ...chart[1], section: 'Outro' }; // 6 [Outro] 1 4
    // drag the 4 in front of the 1 — inside the Outro
    const moved = moveBars(chart, 2, 2, 1, 'next');
    expect(moved.map((m) => (m.section !== undefined ? `[${m.section}]` : '') + m.slots[0].chord!.degree).join(' ')).toBe('9 [Outro]5 0');
  });

  it('a bar dropped after the last bar of a section joins that section', () => {
    const chart = bars(0, 5, 7, 9);
    chart[2] = { ...chart[2], section: 'Chorus' }; // 1 4 [Chorus] 5 6
    const moved = moveBars(chart, 3, 3, 2, 'prev'); // the 6 → after the 4
    expect(moved.map((m) => (m.section !== undefined ? `[${m.section}]` : '') + m.slots[0].chord!.degree).join(' ')).toBe('0 5 9 [Chorus]7');
  });

  it('carries sections and recorded playing with the bar', () => {
    const chart = bars(0, 5, 7);
    chart[2] = { ...chart[2], section: 'Chorus', perf: [{ t: 0, note: 60, vel: 1, on: true }] };
    const moved = moveBars(chart, 2, 2, 0);
    expect(moved[0].section).toBe('Chorus');
    expect(moved[0].perf).toHaveLength(1);
  });
});

describe('removing bars', () => {
  const layout = (chart: Measure[]) =>
    chart.map((m) => (m.section !== undefined ? `[${m.section}]` : '') + (m.slots[0].chord?.degree ?? '–') + (m.repeat ? `(${m.repeat.length}x${m.repeat.times})` : '')).join(' ');

  it('removes a highlighted range', () => {
    expect(degs(removeBars(bars(0, 2, 4, 5, 7), [1, 2, 3]))).toBe('0 7');
  });

  it('keeps a section when its first bars are removed', () => {
    const chart = bars(0, 5, 7, 9);
    chart[1] = { ...chart[1], section: 'Chorus' }; // 1 [Chorus] 4 5 6
    expect(layout(removeBars(chart, [1, 2]))).toBe('0 [Chorus]9');
  });

  it('drops a section whose bars are all removed', () => {
    const chart = bars(0, 5, 7);
    chart[1] = { ...chart[1], section: 'Bridge' };
    chart[2] = { ...chart[2], section: 'Outro' };
    expect(layout(removeBars(chart, [1]))).toBe('0 [Outro]7');
  });

  it('keeps what is left of a hand-set repeat', () => {
    const chart = setRepeat(bars(0, 5, 7, 9), 0, 3, 2); // ‖: 1 4 5 :‖×2 6
    expect(layout(removeBars(chart, [1]))).toBe('0(2x2) 7 9');
  });

  it('removes a bar from every pass of a repeat you played', () => {
    const chart = bars(0, 5, 0, 5, 0, 5); // ‖: 1 4 :‖×3
    expect(degs(removeBars(chart, [1, 3, 5]))).toBe('0 0 0');
  });
});

describe('changing how many times a repeat plays', () => {
  const verse = () => [...bars(9), ...bars(0, 5, 0, 5, 0, 5), ...bars(7)]; // 6 ‖: 1 4 :‖×3 5

  it('finds the repeat from any of its bars', () => {
    const r = repeatAt(verse(), 4);
    expect(r).toMatchObject({ start: 1, length: 2, times: 3, manual: false });
  });

  it('removes passes you played when you choose fewer', () => {
    const chart = verse();
    const fewer = setPasses(chart, repeatAt(chart, 1)!, 2);
    expect(degs(fewer)).toBe('9 0 5 0 5 7');
  });

  it('adds copies of the last pass, playing and all, when you choose more', () => {
    const chart = verse();
    chart[6] = { ...chart[6], perf: [{ t: 0.5, note: 64, vel: 0.7, on: true }] }; // last pass, bar 2
    const more = setPasses(chart, repeatAt(chart, 1)!, 4);
    expect(degs(more)).toBe('9 0 5 0 5 0 5 0 5 7');
    expect(more[8].perf).toEqual(chart[6].perf);
    expect(new Set(more.map((m) => m.id)).size).toBe(more.length); // copies get their own ids
  });

  it('×1 leaves a single pass', () => {
    const chart = verse();
    expect(degs(setPasses(chart, repeatAt(chart, 1)!, 1))).toBe('9 0 5 7');
  });

  it('just changes the count of a hand-set repeat', () => {
    const chart = setRepeat(bars(0, 5, 7), 0, 2, 2);
    const changed = setPasses(chart, repeatAt(chart, 0)!, 4);
    expect(changed[0].repeat).toEqual({ length: 2, times: 4 });
    expect(changed).toHaveLength(3);
  });
});
