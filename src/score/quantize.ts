/**
 * The piano score: what you played, written as notes and rests on a grand
 * staff — and the exact notes Play plays, so what you hear is what's written.
 *
 *   recorded performance (exact times)      chart chords (bars made by hand)
 *            │                                       │ voiced like playback
 *            ▼                                       ▼
 *   1. notes: pitch, velocity, start, end   (in 16ths from the top of the chart)
 *        - end = when the key came up, not when the pedal let go of it:
 *          sheet music writes the key, the pedal does the ringing
 *        - moved with the key if you've changed key since recording
 *   2. snap starts and ends to the grid (16th or 8th notes)
 *   3. each onset → a hand (treble or bass staff), the way the live staff does
 *   4. each hand → a line of chords and rests: a new chord wherever any note
 *      starts or stops; a note that carries on into the next chord is tied
 *   5. split at barlines and into note values you can write (♩ ♪ ♩. …), tied
 *
 * Playback events come from step 2's notes, so they match the page exactly.
 *
 * Units: everything here is in 16th notes ("steps" of a 16th) until the
 * playback events, which are in beats like the rest of the chart.
 */
import { type Measure, type PerfEvent, type TimeSig, slotSpan, voiceChord } from '../chart/model';
import { type KeyName, tonicPc } from '../theory/keys';
import { splitHands } from '../staff/layout';

/** The shortest note the score writes: 16 = 16th notes, 8 = 8th notes. */
export type ScoreGrid = 8 | 16;

export interface ScoreNote {
  midi: number;
  /** Tied into the same note in the next piece (maybe in the next bar). */
  tie: boolean;
}

/** One written chord or rest. */
export interface ScorePiece {
  /** 16ths from the start of the bar. */
  start: number;
  /** Length in 16ths — always a value you can write: 16 12 8 6 4 3 2 1 (dotted ones are 12 6 3). */
  dur: number;
  /** Empty = a rest. */
  notes: ScoreNote[];
  /** A rest that fills the whole bar (drawn as a whole-bar rest, whatever the time signature). */
  wholeBar?: boolean;
}

export interface ScoreBar {
  treble: ScorePiece[];
  bass: ScorePiece[];
  /** What Play plays for this bar: on the grid, times in beats from the bar's start. */
  events: PerfEvent[];
}

interface Note {
  midi: number;
  vel: number;
  /** In 16ths from the top of the chart. */
  start: number;
  /** Where the written note ends: when the key came up. */
  end: number;
  /** Where the sound ends: later than `end` if the pedal held it. */
  playEnd: number;
}

/** Note values in 16ths, longest first. 12, 6 and 3 are dotted. */
const VALUES = [16, 12, 8, 6, 4, 3, 2, 1] as const;
const DOTTED = new Set([12, 6, 3]);

/** 16ths in one beat: 4 in x/4; in x/8 an 8th (2), or a dotted quarter (6) in 6/8, 9/8, 12/8. */
export function beatLength(ts: TimeSig): { beat16: number; compound: boolean } {
  const compound = ts.unit === 8 && ts.beats % 3 === 0 && ts.beats >= 6;
  return { beat16: compound ? 6 : 16 / ts.unit, compound };
}

/** 16ths per chart beat (what `t` in the performance counts): 4 in x/4, 2 in x/8. */
const unit16 = (ts: TimeSig) => 16 / ts.unit;

/**
 * Split `start…end` (16ths, within one bar) into note values that read
 * well: whole beats start on a beat; shorter notes stay inside their beat,
 * on their own grid (an 8th on an 8th, a dotted 8th on the beat). A dotted
 * beat (♩. in 4/4) is fine from a beat. Returns [start, length] pairs.
 */
export function splitDurations(start: number, end: number, ts: TimeSig): [number, number][] {
  const { beat16, compound } = beatLength(ts);
  const fits = (s: number, d: number) => {
    if (d >= beat16) return s % beat16 === 0 && (d % beat16 === 0 || (!compound && d * 2 === beat16 * 3));
    const sameBeat = Math.floor(s / beat16) === Math.floor((s + d - 1) / beat16);
    const aligned = DOTTED.has(d) ? s % ((d / 3) * 4) === 0 : s % d === 0;
    return sameBeat && aligned;
  };
  const out: [number, number][] = [];
  let s = start;
  while (s < end) {
    const d = VALUES.find((v) => v <= end - s && fits(s, v)) ?? 1;
    out.push([s, d]);
    s += d;
  }
  return out;
}

/** The nearest way to move from the key a take was played in to `key`: −5…+6 semitones. */
export function transposition(perfTonic: number | undefined, key: KeyName): number {
  if (perfTonic === undefined) return 0;
  const d = (((tonicPc(key) - perfTonic) % 12) + 12) % 12;
  return d > 6 ? d - 12 : d;
}

/** Step 1: every note in the chart, in 16ths from the top (unsnapped). */
function collectNotes(chart: readonly Measure[], ts: TimeSig, key: KeyName): Note[] {
  const barLen = ts.beats * unit16(ts);
  const u = unit16(ts);
  const notes: Note[] = [];
  // Notes still sounding: midi → the note (and when its key came up, if the pedal held it).
  const open = new Map<number, Note & { keyUp: number | null }>();
  const close = (midi: number, at: number) => {
    const n = open.get(midi);
    if (!n) return;
    open.delete(midi);
    notes.push({ midi: n.midi, vel: n.vel, start: n.start, end: n.keyUp ?? at, playEnd: at });
  };
  const closeAll = (at: number) => [...open.keys()].forEach((m) => close(m, at));

  chart.forEach((bar, i) => {
    const top = i * barLen;
    if (bar.perf?.length) {
      const shift = transposition(bar.perfTonic, key);
      for (const e of bar.perf) {
        const at = top + e.t * u;
        const midi = e.note + shift;
        if (e.on) {
          close(midi, at); // struck again before it stopped: the old one ends here
          open.set(midi, { midi, vel: e.vel, start: at, end: at, playEnd: at, keyUp: null });
        } else if (e.up) {
          const n = open.get(midi);
          if (n) n.keyUp = at;
        } else close(midi, at);
      }
    } else {
      // A bar without a recording (Capture, or made by hand): its chart
      // chords, voiced the way playback voices them, held for their slot.
      closeAll(top);
      bar.slots.forEach((slot, si) => {
        if (!slot.chord) return;
        const [a, b] = slotSpan(bar, si, ts.beats);
        for (const midi of voiceChord(slot.chord, key)) {
          notes.push({ midi, vel: 0.7, start: top + a * u, end: top + b * u, playEnd: top + b * u });
        }
      });
    }
  });
  closeAll(chart.length * barLen);
  return notes;
}

/**
 * Step 2: snap to the grid; a note is at least one grid step long. The same
 * pitch never overlaps itself (on the page or in playback): an earlier one
 * stops where the next one starts.
 */
function snap(notes: Note[], grid: ScoreGrid, total: number): Note[] {
  const g = 16 / grid;
  const q = (x: number) => Math.round(x / g) * g;
  const snapped = notes
    .map((n) => {
      const start = Math.min(q(n.start), total - g);
      const end = Math.min(total, Math.max(q(n.end), start + g));
      return { ...n, start, end, playEnd: Math.min(total, Math.max(q(n.playEnd), end)) };
    })
    .sort((a, b) => a.start - b.start || a.midi - b.midi);
  const lastOf = new Map<number, Note>();
  const out: Note[] = [];
  for (const n of snapped) {
    const prev = lastOf.get(n.midi);
    if (prev && prev.playEnd > n.start) {
      prev.playEnd = n.start;
      prev.end = Math.min(prev.end, n.start);
      if (prev.end <= prev.start) out.splice(out.indexOf(prev), 1);
    }
    out.push(n);
    lastOf.set(n.midi, n);
  }
  return out;
}

/**
 * Steps 4–5 for one hand: chords and rests, bar by bar. `bounds` are every
 * start/end in this hand plus every barline, so each segment between two
 * of them sits inside one bar and has one fixed set of notes sounding.
 */
function writeHand(notes: Note[], ts: TimeSig, bars: number): ScorePiece[][] {
  const barLen = ts.beats * unit16(ts);
  const total = bars * barLen;
  const bounds = new Set<number>();
  for (let b = 0; b <= bars; b++) bounds.add(b * barLen);
  for (const n of notes) {
    bounds.add(n.start);
    bounds.add(n.end);
  }
  const edges = [...bounds].filter((x) => x >= 0 && x <= total).sort((a, b) => a - b);

  const out: ScorePiece[][] = Array.from({ length: bars }, () => []);
  for (let i = 0; i < edges.length - 1; i++) {
    const [a, b] = [edges[i], edges[i + 1]];
    const bar = Math.floor(a / barLen);
    const sounding = notes.filter((n) => n.start <= a && n.end >= b);
    const pieces = splitDurations(a - bar * barLen, b - bar * barLen, ts);
    pieces.forEach(([s, d], k) => {
      const last = k === pieces.length - 1;
      const written = sounding
        .map((n) => ({ midi: n.midi, tie: !last || n.end > b }))
        .sort((x, y) => x.midi - y.midi);
      // One note can't sound twice in a chord; keep a single copy.
      const uniq = written.filter((n, j) => j === 0 || n.midi !== written[j - 1].midi);
      out[bar].push({ start: s, dur: d, notes: uniq });
    });
  }
  // Rests next to each other (in the same bar) read better as one.
  return out.map((pieces) => {
    const merged: ScorePiece[] = [];
    let run: [number, number] | null = null;
    const flush = () => {
      if (!run) return;
      for (const [s, d] of splitDurations(run[0], run[1], ts)) merged.push({ start: s, dur: d, notes: [] });
      run = null;
    };
    for (const p of pieces) {
      if (p.notes.length) {
        flush();
        merged.push(p);
      } else if (run) run[1] = p.start + p.dur;
      else run = [p.start, p.start + p.dur];
    }
    flush();
    if (merged.length === 1 && !merged[0].notes.length) return [{ start: 0, dur: barLen, notes: [], wholeBar: true }];
    if (!merged.length) return [{ start: 0, dur: barLen, notes: [], wholeBar: true }];
    return merged;
  });
}

/** The whole score, one ScoreBar per chart bar (same order and count as the chart). */
export function buildScore(chart: readonly Measure[], ts: TimeSig, key: KeyName, grid: ScoreGrid = 16): ScoreBar[] {
  const u = unit16(ts);
  const barLen = ts.beats * u;
  const total = chart.length * barLen;
  if (!chart.length) return [];
  const notes = snap(collectNotes(chart, ts, key), grid, total);

  // Step 3: hands, decided per onset (every note starting together).
  const treble: Note[] = [];
  const bass: Note[] = [];
  const byStart = new Map<number, Note[]>();
  for (const n of notes) byStart.set(n.start, [...(byStart.get(n.start) ?? []), n]);
  for (const group of byStart.values()) {
    const { treble: t } = splitHands(group.map((n) => n.midi));
    const up = new Set(t);
    for (const n of group) (up.has(n.midi) ? treble : bass).push(n);
  }

  const tBars = writeHand(treble, ts, chart.length);
  const bBars = writeHand(bass, ts, chart.length);

  // Playback: each note on at its (snapped) start, off when its sound ends — in the
  // bar where that happens. An end exactly on the last barline stays in the
  // last bar (t = beats), so it still gets played.
  const events: PerfEvent[][] = Array.from({ length: chart.length }, () => []);
  const place = (at: number, e: Omit<PerfEvent, 't'>) => {
    const bar = Math.min(Math.floor(at / barLen), chart.length - 1);
    events[bar].push({ ...e, t: (at - bar * barLen) / u });
  };
  for (const n of notes) {
    place(n.start, { note: n.midi, vel: n.vel, on: true });
    place(n.playEnd, { note: n.midi, vel: 0, on: false });
  }
  // Within a moment, note-offs first, so a re-struck note isn't cut short.
  for (const ev of events) ev.sort((a, b) => a.t - b.t || Number(a.on) - Number(b.on));

  return chart.map((_, i) => ({ treble: tBars[i], bass: bBars[i], events: events[i] }));
}
