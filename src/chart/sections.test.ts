import { describe, expect, it } from 'vitest';
import { type Measure, displayBars, duplicateSection, groupAs, measureOf, moveBars, sectionAt, ungroup } from './model';

const bars = (...degrees: number[]): Measure[] => degrees.map((d) => measureOf({ degree: d, quality: 'major' }));
const layout = (chart: Measure[]) =>
  chart.map((m) => (m.section !== undefined ? `[${m.section}] ` : '') + m.slots[0].chord!.degree).join(' ');

describe('sections as groups', () => {
  it('groups a range and ends the group where the range ends', () => {
    const chart = groupAs(bars(0, 5, 7, 0, 9, 5), 1, 3, 'Chorus');
    expect(layout(chart)).toBe('0 [Chorus] 5 7 0 [] 9 5');
    expect(sectionAt(chart, 2)).toEqual({ start: 1, end: 3, name: 'Chorus' });
    expect(sectionAt(chart, 4)).toEqual({ start: 4, end: 5, name: '' });
  });

  it('hands the bars after a group back to the section they were in', () => {
    let chart = groupAs(bars(0, 5, 7, 0, 9), 0, 4, 'Verse');
    chart = groupAs(chart, 1, 2, 'Pre-chorus');
    expect(layout(chart)).toBe('[Verse] 0 [Pre-chorus] 5 7 [Verse] 0 9');
  });

  it('absorbs group markers inside the range', () => {
    let chart = groupAs(bars(0, 5, 7, 0), 1, 1, 'A');
    chart = groupAs(chart, 0, 3, 'Verse');
    expect(layout(chart)).toBe('[Verse] 0 5 7 0');
  });

  it('duplicates a section right after itself', () => {
    const chart = groupAs(bars(9, 0, 5, 7), 1, 2, 'Chorus'); // 6 [Chorus] 1 4 [] 5
    const dup = duplicateSection(chart, 1, 2);
    expect(layout(dup)).toBe('9 [Chorus] 0 5 [Chorus] 0 5 [] 7');
    expect(new Set(dup.map((m) => m.id)).size).toBe(dup.length);
  });

  it('ungroups', () => {
    const chart = groupAs(bars(0, 5, 7), 1, 1, 'Bridge');
    expect(layout(ungroup(chart, 1))).toBe('0 5 [] 7');
  });

  it('moves a whole section by dragging its bars', () => {
    const chart = groupAs(groupAs(bars(0, 5, 7, 9), 0, 1, 'Verse'), 2, 3, 'Chorus');
    const moved = moveBars(chart, 2, 3, 0); // chorus first
    expect(layout(moved)).toBe('[Chorus] 7 9 [Verse] 0 5');
  });

  it('starts a new line at an unnamed break, without a label', () => {
    const chart = groupAs(bars(0, 5, 7), 0, 0, 'Intro');
    const shown = displayBars(chart, true);
    expect(shown[1].measure.section).toBe('');
  });
});
