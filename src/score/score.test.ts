import { describe, expect, it } from 'vitest';
import type { Measure, PerfEvent, TimeSig } from '../chart/model';
import { buildScore, splitDurations, transposition } from './quantize';

const FOUR: TimeSig = { beats: 4, unit: 4 };
const SIX8: TimeSig = { beats: 6, unit: 8 };

/** Notes as [midi, on-beat, off-beat] → performance events. */
function perf(notes: [number, number, number][]): PerfEvent[] {
  const ev: PerfEvent[] = [];
  for (const [note, on, off] of notes) {
    ev.push({ t: on, note, vel: 0.8, on: true });
    if (off !== null) ev.push({ t: off, note, vel: 0, on: false });
  }
  return ev.sort((a, b) => a.t - b.t);
}
const bar = (p: PerfEvent[], extra: Partial<Measure> = {}): Measure => ({ id: 'x', slots: [{ beat: 0, chord: null }], perf: p, ...extra });
/** A hand's bar as "start:dur:notes(tie ~)" strings, for readable expectations. */
const show = (pieces: { start: number; dur: number; notes: { midi: number; tie: boolean }[] }[]) =>
  pieces.map((p) => `${p.start}:${p.dur}:${p.notes.map((n) => `${n.midi}${n.tie ? '~' : ''}`).join(',') || 'r'}`);

describe('splitDurations', () => {
  it('writes whole beats from a beat, and ♩. on a beat', () => {
    expect(splitDurations(0, 16, FOUR)).toEqual([[0, 16]]);
    expect(splitDurations(4, 16, FOUR)).toEqual([[4, 12]]);
    expect(splitDurations(0, 6, FOUR)).toEqual([[0, 6]]);
  });
  it('keeps short notes inside their beat', () => {
    expect(splitDurations(2, 8, FOUR)).toEqual([
      [2, 2],
      [4, 4],
    ]); // off-beat 8th, then a quarter
    expect(splitDurations(1, 4, FOUR)).toEqual([
      [1, 1],
      [2, 2],
    ]);
    expect(splitDurations(6, 10, FOUR)).toEqual([
      [6, 2],
      [8, 2],
    ]);
  });
  it('groups 6/8 in dotted quarters', () => {
    expect(splitDurations(0, 12, SIX8)).toEqual([[0, 12]]);
    expect(splitDurations(0, 8, SIX8)).toEqual([
      [0, 6],
      [6, 2],
    ]);
  });
});

describe('transposition', () => {
  it('moves by the nearest way', () => {
    expect(transposition(0, 'D')).toBe(2);
    expect(transposition(0, 'A')).toBe(-3);
    expect(transposition(undefined, 'A')).toBe(0);
  });
});

describe('buildScore', () => {
  it('writes two chords a little off the grid as two clean half notes, hands split', () => {
    const p = perf([
      [48, 0.02, 1.97],
      [60, 0, 1.98],
      [64, 0.03, 1.97],
      [67, 0.01, 1.99],
      [43, 2.04, 3.98],
      [59, 2.05, 3.97],
      [62, 1.98, 3.99],
      [67, 2.01, 3.98],
    ]);
    const [b] = buildScore([bar(p)], FOUR, 'C');
    expect(show(b.treble)).toEqual(['0:8:60,64,67', '8:8:62,67']);
    expect(show(b.bass)).toEqual(['0:8:48', '8:8:43,59']); // B3 is below middle C
    // Playback is on the grid too.
    expect(b.events.filter((e) => e.on).map((e) => e.t)).toEqual([0, 0, 0, 0, 2, 2, 2, 2]);
    expect(b.events.filter((e) => !e.on).every((e) => e.t === 2 || e.t === 4)).toBe(true);
  });

  it('ties a note held over the barline', () => {
    const [b1, b2] = buildScore([bar(perf([[72, 3, null as unknown as number]])), bar([{ t: 2, note: 72, vel: 0, on: false }])], FOUR, 'C');
    expect(show(b1.treble)).toEqual(['0:12:r', '12:4:72~']);
    expect(show(b2.treble)).toEqual(['0:8:72', '8:8:r']);
  });

  it('writes a note held by the pedal as long as the key was down, but lets it ring in playback', () => {
    const p: PerfEvent[] = [
      { t: 0, note: 72, vel: 0.8, on: true },
      { t: 1, note: 72, vel: 0, on: false, up: true },
      { t: 3.95, note: 72, vel: 0, on: false },
    ];
    const [b] = buildScore([bar(p)], FOUR, 'C');
    expect(show(b.treble)).toEqual(['0:4:72', '4:12:r']);
    expect(b.events.find((e) => !e.on)?.t).toBe(4);
  });

  it('ties a held note under a moving line in the same hand', () => {
    // C5 held for the bar while E5, D5 move above it.
    const p = perf([
      [72, 0, 4],
      [76, 0, 2],
      [74, 2, 4],
    ]);
    const [b] = buildScore([bar(p)], FOUR, 'C');
    expect(show(b.treble)).toEqual(['0:8:72~,76', '8:8:72,74']);
  });

  it('writes a bar made by hand from its chart chord', () => {
    const m: Measure = { id: 'h', slots: [{ beat: 0, chord: { degree: 0, quality: 'major' } }] };
    const [b] = buildScore([m], FOUR, 'C');
    expect(b.treble.length + b.bass.length).toBeGreaterThan(0);
    expect(b.treble.every((p) => p.dur === 16) || b.bass.every((p) => p.dur === 16)).toBe(true);
    expect(b.events.filter((e) => e.on).length).toBeGreaterThanOrEqual(3);
  });

  it('writes an empty bar as a whole-bar rest', () => {
    const [b] = buildScore([bar([])], { beats: 3, unit: 4 }, 'C');
    expect(b.treble).toEqual([{ start: 0, dur: 12, notes: [], wholeBar: true }]);
  });

  it('moves a recording with the key', () => {
    const [b] = buildScore([bar(perf([[60, 0, 4]]), { perfTonic: 0 })], FOUR, 'D');
    expect(b.treble[0].notes[0].midi).toBe(62);
    expect(b.events[0].note).toBe(62);
  });

  it('snaps to 8ths when asked', () => {
    const [b] = buildScore([bar(perf([[72, 0.25, 1]]))], FOUR, 'C', 8);
    expect(show(b.treble)).toEqual(['0:2:r', '2:2:72', '4:12:r']);
  });
});
