import { describe, expect, it } from 'vitest';
import { LiveRecorder } from './liveRecorder';
import {
  type ChordSym,
  type Measure,
  fitToTimeSig,
  joinSlot,
  measureOf,
  migrateMeasure,
  setSection,
  setSlotChord,
  splitSlot,
  toLines,
  voiceChord,
} from './model';

const I: ChordSym = { degree: 0, quality: 'major' };
const IV: ChordSym = { degree: 5, quality: 'major' };
const V7: ChordSym = { degree: 7, quality: 'dom7' };
const show = (slots: { beat: number; chord: ChordSym | null }[]) =>
  slots.map((s) => `${s.chord ? s.chord.degree + s.chord.quality : '–'}@${s.beat}`);

describe('LiveRecorder', () => {
  it('writes an empty bar when nothing is played', () => {
    const r = new LiveRecorder(4);
    expect(show(r.slotsForBar(0))).toEqual(['–@0']);
  });

  it('carries a chord that is still held into the next bar', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    expect(show(r.slotsForBar(0))).toEqual(['0major@0']);
    expect(show(r.slotsForBar(1))).toEqual(['0major@0']);
  });

  it('leaves the next bar empty after you let go', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(2.4, null); // let go on beat 3
    expect(show(r.slotsForBar(0))).toEqual(['0major@0']);
    expect(show(r.slotsForBar(1))).toEqual(['–@0']);
  });

  it('splits a bar when the chord changes mid-bar', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(2.2, IV);
    expect(show(r.slotsForBar(0))).toEqual(['0major@0', '5major@2']);
    expect(show(r.slotsForBar(1))).toEqual(['5major@0']);
  });

  it('starts with a space when the first chord comes mid-bar', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(2, IV);
    expect(show(r.slotsForBar(0))).toEqual(['–@0', '5major@2']);
  });

  it('rounds an anticipated chord onto the next downbeat', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(3.7, V7);
    expect(show(r.slotsForBar(0))).toEqual(['0major@0']);
    expect(show(r.slotsForBar(1))).toEqual(['7dom7@0']);
  });

  it('a quick lift before re-striking on the downbeat still gives a full bar', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(3.8, null); // lift, rounds to beat 4
    r.chordChanged(4.05, IV); // play on the downbeat
    expect(show(r.slotsForBar(1))).toEqual(['5major@0']);
  });

  it('treats chords played during the count-in as the first downbeat', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(-0.3, IV);
    expect(show(r.slotsForBar(0))).toEqual(['5major@0']);
  });

  it('writes a chord on the "and" of 4 as a push on the next downbeat', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(3.5, IV);
    expect(show(r.slotsForBar(0))).toEqual(['0major@0']);
    const bar2 = r.slotsForBar(1);
    expect(show(bar2)).toEqual(['5major@0']);
    expect(bar2[0].push).toBe(true);
  });

  it('writes a mid-bar anticipation as a push on the next beat', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(1.45, IV); // the "and" of 2
    const bar = r.slotsForBar(0);
    expect(show(bar)).toEqual(['0major@0', '5major@2']);
    expect(bar[1].push).toBe(true);
  });

  it('treats slightly early or late chords as on the beat, not pushes', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0.12, I); // a bit late
    r.chordChanged(3.78, IV); // a bit early
    expect(r.slotsForBar(0).every((s) => !s.push)).toBe(true);
    expect(r.slotsForBar(1)[0].push).toBeUndefined();
  });

  it('leaves passing chords off the chart', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(1.9, V7); // only lasts a moment…
    r.chordChanged(2.05, IV); // …before the real change
    expect(show(r.slotsForBar(0))).toEqual(['0major@0', '5major@2']);
  });

  it('keeps a short stab that you let go of', () => {
    const r = new LiveRecorder(4);
    r.chordChanged(0, I);
    r.chordChanged(2, IV);
    r.chordChanged(2.2, null);
    expect(show(r.slotsForBar(0))).toEqual(['0major@0', '5major@2']);
  });

  it('records the performance per bar, with exact timing', () => {
    const r = new LiveRecorder(4);
    r.soundEvent(0.02, 60, 0.8, true);
    r.soundEvent(1.47, 60, 0, false);
    r.soundEvent(3.9, 64, 0.6, true); // held across the barline
    r.soundEvent(4.6, 64, 0, false);
    expect(r.perfForBar(0)).toEqual([
      { t: 0.02, note: 60, vel: 0.8, on: true },
      { t: 1.47, note: 60, vel: 0, on: false },
      { t: 3.9, note: 64, vel: 0.6, on: true },
    ]);
    expect(r.perfForBar(1)).toEqual([{ t: 0.6, note: 64, vel: 0, on: false }]);
  });

  it('ends notes still held when the take stops', () => {
    const r = new LiveRecorder(4);
    r.soundEvent(0, 60, 0.8, true);
    r.finish(2.5);
    expect(r.perfForBar(0).at(-1)).toEqual({ t: 2.5, note: 60, vel: 0, on: false });
  });

  it('ignores a note-off whose note-on came before the take', () => {
    const r = new LiveRecorder(4);
    r.soundEvent(0.5, 60, 0, false);
    expect(r.perfForBar(0)).toEqual([]);
  });

  it('follows the time signature', () => {
    const r = new LiveRecorder(3);
    r.chordChanged(0, I);
    r.chordChanged(3, IV); // downbeat of bar 2 in 3/4
    expect(show(r.slotsForBar(0))).toEqual(['0major@0']);
    expect(show(r.slotsForBar(1))).toEqual(['5major@0']);
  });
});

describe('editing bars', () => {
  const bar = measureOf(I);

  it('splits a bar in half, leaving a space for a new chord', () => {
    const m = splitSlot(bar, 0, 4);
    expect(show(m.slots)).toEqual(['0major@0', '–@2']);
    expect(show(setSlotChord(m, 1, V7).slots)).toEqual(['0major@0', '7dom7@2']);
  });

  it('splits a half again into beats', () => {
    const m = splitSlot(splitSlot(bar, 0, 4), 0, 4);
    expect(m.slots.map((s) => s.beat)).toEqual([0, 1, 2]);
  });

  it('splits odd bars sensibly (3/4 → 2 + 1)', () => {
    expect(splitSlot(bar, 0, 3).slots.map((s) => s.beat)).toEqual([0, 2]);
  });

  it('cannot split a one-beat slot', () => {
    const m = splitSlot(splitSlot(bar, 0, 2), 0, 2);
    expect(m.slots.map((s) => s.beat)).toEqual([0, 1]);
  });

  it('joins a slot back into its neighbour', () => {
    const m = setSlotChord(splitSlot(bar, 0, 4), 1, V7);
    expect(show(joinSlot(m, 1).slots)).toEqual(['0major@0']);
    expect(show(joinSlot(m, 0).slots)).toEqual(['7dom7@0']);
  });

  it('sets and clears a section', () => {
    const chart = [measureOf(I), measureOf(IV)];
    const withVerse = setSection(chart, 1, 'Verse');
    expect(withVerse[1].section).toBe('Verse');
    expect(setSection(withVerse, 1, undefined)[1].section).toBeUndefined();
  });

  it('drops slots that no longer fit a shorter time signature', () => {
    const m: Measure = { id: 'x', slots: [{ beat: 0, chord: I }, { beat: 3, chord: V7 }] };
    expect(fitToTimeSig([m], 3)[0].slots.map((s) => s.beat)).toEqual([0]);
  });
});

describe('toLines', () => {
  it('wraps every four bars and starts a new line at each section', () => {
    const chart = [measureOf(I), measureOf(I), measureOf(I), measureOf(I), measureOf(I), measureOf(I)];
    chart[2] = { ...chart[2], section: 'Chorus' };
    const lines = toLines(chart);
    expect(lines.map((l) => [l.start, l.measures.length, l.section])).toEqual([
      [0, 2, undefined],
      [2, 4, 'Chorus'],
    ]);
  });
});

describe('migrateMeasure', () => {
  it('converts old one-chord-per-entry bars', () => {
    const old = { id: 'a', chords: [{ degree: 7, quality: 'dom7', beat: 0 }, { degree: 0, quality: 'major', beat: 2 }] };
    expect(show(migrateMeasure(old).slots)).toEqual(['7dom7@0', '0major@2']);
  });
});

describe('voiceChord', () => {
  it('plays back the exact voicing you captured, inversion and all', () => {
    const cOverE: ChordSym = { degree: 0, quality: 'major', bass: 4, voicing: [-8, -5, 0] }; // E3 G3 C4 in C
    expect(voiceChord(cOverE, 'C')).toEqual([52, 55, 60]);
  });
  it('transposes a captured voicing with the key', () => {
    const v: ChordSym = { degree: 0, quality: 'major', voicing: [-8, -5, 0] };
    expect(voiceChord(v, 'D')).toEqual([54, 57, 62]); // F♯3 A3 D4
  });
  it('voices a 5⁷ in C as G bass + G B D F', () => {
    expect(voiceChord(V7, 'C')).toEqual([43, 55, 59, 62, 65]);
  });
  it('transposes with the key', () => {
    const inD = voiceChord(I, 'D');
    expect(inD[0] % 12).toBe(2);
    expect(inD.slice(1).map((n) => n % 12)).toEqual([2, 6, 9]);
  });
});
