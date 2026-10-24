/**
 * The chart: an ordered list of bars. Each bar is split into one or more
 * *slots*; a slot starts on a beat and holds a chord, or nothing (an empty
 * space). A bar can also start a named section — Verse, Chorus, Bridge, A…
 *
 *   bar:   | 1 . . . |        one slot, whole bar
 *   bar:   | 4 . 5⁷ . |       split: slots on beats 0 and 2
 *   bar:   | – . . . |        one empty slot
 *
 * Chords are stored as (degree, quality) — "5, dom7" — not as letter names
 * or a pre-rendered "5⁷". That's the point of a number chart: the same data
 * reads correctly in any key, and changing the key never rewrites it.
 *
 * Everything that edits the chart is a pure function here, so it can be
 * tested and so the store can keep an undo history of plain snapshots.
 */
import { Chord, Interval } from '@tonaljs/tonal';
import { type ChordAnalysis, type LetterName, letterName } from '../theory/detect';
import { type KeyName, spellPc, tonicPc } from '../theory/keys';
import { type NashvilleSymbol, type Quality, nashvilleSymbol } from '../theory/nashville';

export interface ChordSym {
  /** Root's semitones above the tonic, 0–11. */
  degree: number;
  quality: Quality;
  /** Only for quality 'other': the raw suffix, e.g. "9". */
  otherSuffix?: string;
  /** Slash bass: the bass note's semitones above the tonic, when it isn't the root ("1/3"). */
  bass?: number;
  /**
   * The exact notes you held, so playback uses your voicing and inversion.
   * Stored as semitones from the tonic in the octave of middle C (in C:
   * E3 G3 C4 → −8 −5 0), so the chart still transposes when the key changes.
   */
  voicing?: number[];
}

export interface Slot {
  /** Beat within the bar where this slot starts (0-based). */
  beat: number;
  /** The chord, or null for an empty space. */
  chord: ChordSym | null;
  /** Played an eighth early (an anticipation). Written with a push mark: ^5. */
  push?: boolean;
}

/**
 * One note of the recorded performance: `t` is its time in beats from the
 * start of its bar (fractional — this is the exact timing, not the grid).
 */
export interface PerfEvent {
  t: number;
  note: number;
  /** 0–1. */
  vel: number;
  on: boolean;
  /**
   * With on=false: the key came up here but the sustain pedal kept it
   * ringing. The score ends the written note here; the sound goes on until
   * the plain note-off that follows (when the pedal lifts).
   */
  up?: true;
}

export interface Measure {
  id: string;
  /** Sorted by beat; the first always starts on beat 0. */
  slots: Slot[];
  /**
   * When set, a new section (group) starts at this bar, e.g. "Verse", and
   * runs until the next bar that has one. An empty string starts an
   * unnamed stretch — it ends the group before it without a label.
   */
  section?: string;
  /**
   * What you actually played in this bar, for playback. Bars made by
   * Capture or by hand have none, and play the chart's chords instead.
   */
  perf?: PerfEvent[];
  /**
   * The key's tonic (pitch class 0–11) when `perf` was recorded. Change the
   * key and the recording moves with it, like the chart's letters do.
   */
  perfTonic?: number;
  /**
   * A repeat you set by hand: this bar and the `length - 1` after it play
   * `times` times, and the chart shows them once, as ‖: … :‖ ×times.
   */
  repeat?: { length: number; times: number };
}

export interface TimeSig {
  /** Beats per bar (the top number). */
  beats: number;
  /** The note that gets the beat (the bottom number). */
  unit: 4 | 8;
}

export const TIME_SIGNATURES: readonly TimeSig[] = [
  { beats: 2, unit: 4 },
  { beats: 3, unit: 4 },
  { beats: 4, unit: 4 },
  { beats: 5, unit: 4 },
  { beats: 6, unit: 8 },
  { beats: 7, unit: 8 },
  { beats: 12, unit: 8 },
];
export const DEFAULT_TIME_SIG: TimeSig = { beats: 4, unit: 4 };
export const timeSigLabel = (t: TimeSig) => `${t.beats}/${t.unit}`;

export const SECTION_PRESETS = ['Intro', 'Verse', 'Pre-chorus', 'Chorus', 'Bridge', 'Solo', 'Outro', 'A', 'B', 'C'] as const;

export const BARS_PER_LINE = 4;

let idCounter = 0;
export function newMeasureId(): string {
  idCounter += 1;
  return `m${Date.now().toString(36)}${idCounter.toString(36)}`;
}

export function emptyMeasure(): Measure {
  return { id: newMeasureId(), slots: [{ beat: 0, chord: null }] };
}

export function measureOf(chord: ChordSym | null): Measure {
  return { id: newMeasureId(), slots: [{ beat: 0, chord }] };
}

/** The chart chord for a detection; pass the held notes + key to remember your voicing too. */
export function chordFromAnalysis(a: ChordAnalysis, notes?: readonly number[], key?: KeyName): ChordSym {
  const c: ChordSym = { degree: a.degree, quality: a.quality };
  if (a.quality === 'other') c.otherSuffix = a.otherSuffix;
  if (a.bassDegree !== null) c.bass = a.bassDegree;
  if (notes?.length && key !== undefined) {
    const ref = 60 + tonicPc(key);
    c.voicing = [...new Set(notes)].sort((x, y) => x - y).map((n) => n - ref);
  }
  return c;
}

/** The Nashville number for a chart chord, in `key` (default C major — numbering only depends on the scale). */
export function chordSymbol(c: ChordSym, key: KeyName = 'C'): NashvilleSymbol {
  return nashvilleSymbol(c.degree, c.quality, c.otherSuffix, c.bass, key);
}

/** The letter chord name for a chart chord in `key` ("G7/B"): re-spelled whenever the key changes. */
export function chordLetters(c: ChordSym, key: KeyName): LetterName {
  return letterName(c.degree, c.quality, c.otherSuffix, c.bass, key);
}

export function sameChord(a: ChordSym | null | undefined, b: ChordSym | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.degree === b.degree &&
    a.quality === b.quality &&
    (a.otherSuffix ?? '') === (b.otherSuffix ?? '') &&
    (a.bass ?? a.degree) === (b.bass ?? b.degree)
  );
}

export const isEmptyMeasure = (m: Measure) => m.slots.every((s) => s.chord === null);

/** [start, end) beats covered by slot i. */
export function slotSpan(m: Measure, i: number, beatsPerBar: number): [number, number] {
  return [m.slots[i].beat, m.slots[i + 1]?.beat ?? beatsPerBar];
}

// ── Editing (all return new objects; nothing is mutated) ─────────────────────

/**
 * Split slot i in half: the first half keeps its chord, the second half is a
 * new empty space to put another chord in. A slot one beat long can't split.
 */
export function splitSlot(m: Measure, i: number, beatsPerBar: number): Measure {
  const [start, end] = slotSpan(m, i, beatsPerBar);
  const len = end - start;
  if (len < 2) return m;
  const slots = [...m.slots];
  slots.splice(i + 1, 0, { beat: start + Math.ceil(len / 2), chord: null });
  return { ...m, slots };
}

/**
 * Remove slot i, giving its beats to its neighbour: the slot before it grows
 * to cover them (or, for the first slot, the next one moves back to beat 0).
 */
export function joinSlot(m: Measure, i: number): Measure {
  if (m.slots.length < 2) return m;
  const slots = [...m.slots];
  if (i === 0) {
    slots.splice(0, 1);
    slots[0] = { ...slots[0], beat: 0 };
  } else {
    slots.splice(i, 1);
  }
  return { ...m, slots };
}

/** Put a chord (or an empty space) in slot i. A hand-placed chord isn't a push. */
export function setSlotChord(m: Measure, i: number, chord: ChordSym | null): Measure {
  return { ...m, slots: m.slots.map((s, j) => (j === i ? { beat: s.beat, chord } : s)) };
}

export function setSection(chart: Measure[], index: number, section: string | undefined): Measure[] {
  return chart.map((m, i) => {
    if (i !== index) return m;
    const next = { ...m };
    if (section === undefined) delete next.section;
    else next.section = section.trim();
    return next;
  });
}

export function insertMeasure(chart: Measure[], index: number, m: Measure = emptyMeasure()): Measure[] {
  const next = [...chart];
  next.splice(index, 0, m);
  return next;
}

export function removeMeasure(chart: Measure[], index: number): Measure[] {
  return removeBars(chart, [index]);
}

/**
 * Remove any set of bars (a highlighted range, or every pass of a bar in a
 * repeat), keeping the rest of the chart in shape:
 *  - Sections: if a section's first bars go, its label moves to the first
 *    bar of it that's left — the rest of the Chorus is still the Chorus.
 *  - Hand-set repeats keep whichever of their bars are left.
 */
export function removeBars(chart: Measure[], indices: number[]): Measure[] {
  const gone = new Set(indices.filter((i) => i >= 0 && i < chart.length));
  if (gone.size === 0) return chart;

  // Which section each bar is in (id of the bar that starts it; null before the first).
  const names = new Map<string, string>();
  const keyOf = new Map<string, string | null>();
  let key: string | null = null;
  for (const m of chart) {
    if (m.section !== undefined) {
      key = m.id;
      names.set(m.id, m.section);
    }
    keyOf.set(m.id, key);
  }
  // Hand-set repeats, by the ids of their bars.
  const groups: { ids: string[]; times: number }[] = [];
  chart.forEach((m, i) => {
    if (m.repeat && m.repeat.times > 1) {
      const len = Math.max(1, Math.min(m.repeat.length, chart.length - i));
      groups.push({ ids: chart.slice(i, i + len).map((x) => x.id), times: m.repeat.times });
    }
  });

  const kept = chart.filter((_, i) => !gone.has(i));
  let next = kept.map((m, i) => {
    const { section: _s, repeat: _r, ...plain } = m;
    const k = keyOf.get(m.id)!;
    const prevKey = i > 0 ? keyOf.get(kept[i - 1].id)! : null;
    if (k === prevKey && i > 0) return plain;
    if (k === null) return i === 0 ? plain : { ...plain, section: '' };
    return { ...plain, section: names.get(k)! };
  });

  const pos = new Map(next.map((m, i) => [m.id, i]));
  for (const g of groups) {
    const idx = g.ids.filter((id) => pos.has(id)).map((id) => pos.get(id)!).sort((a, b) => a - b);
    if (idx.length && idx[idx.length - 1] - idx[0] + 1 === idx.length) {
      next = next.map((m, i) => (i === idx[0] ? { ...m, repeat: { length: idx.length, times: g.times } } : m));
    }
  }
  return next;
}

export function replaceMeasure(chart: Measure[], index: number, m: Measure): Measure[] {
  if (index >= chart.length) return [...chart, m];
  return chart.map((x, i) => (i === index ? m : x));
}

/** Fit every bar to a new time signature: slots past the new bar end are dropped. */
export function fitToTimeSig(chart: Measure[], beatsPerBar: number): Measure[] {
  return chart.map((m) => {
    if (m.slots.every((s) => s.beat < beatsPerBar)) return m;
    return { ...m, slots: m.slots.filter((s) => s.beat < beatsPerBar) };
  });
}

// ── Layout ───────────────────────────────────────────────────────────────────

export interface ChartLine {
  /** Index of the first bar on this line. */
  start: number;
  measures: Measure[];
  /** Section label shown above this line (when a section starts here). */
  section?: string;
}

/**
 * Break the chart into lines of four bars, like a handwritten number chart.
 * A new section always starts a new line.
 */
export function toLines(chart: Measure[], perLine = BARS_PER_LINE): ChartLine[] {
  const lines: ChartLine[] = [];
  chart.forEach((m, i) => {
    const current = lines[lines.length - 1];
    if (!current || current.measures.length >= perLine || m.section !== undefined) {
      lines.push({ start: i, measures: [m], section: m.section });
    } else {
      current.measures.push(m);
    }
  });
  return lines;
}

// ── Repeats ──────────────────────────────────────────────────────────────────
//
// Two kinds, drawn the same way (‖: … :‖ ×N) but meaning different things:
//
//  - MANUAL: you set "Repeat ×N" on some bars. They're in the chart once and
//    *play* N times — record the verse once, have it count four times.
//  - AUTOMATIC: you played the same bars over and over, so they're written
//    out N times. The chart just *shows* them once, to keep it readable.
//    Nothing is deleted: playback still plays every bar exactly as played.
//
// And a bar that's the same as the one before it is shown as % ("same again").

/** Do two bars read the same on a chart? (Chords, beats and pushes — not the performance.) */
export function sameBar(a: Measure, b: Measure): boolean {
  if (a.slots.length !== b.slots.length) return false;
  return a.slots.every((s, i) => {
    const t = b.slots[i];
    return s.beat === t.beat && !!s.push === !!t.push && sameChord(s.chord, t.chord);
  });
}

export type ChartBlock =
  | { kind: 'bars'; start: number; length: number }
  | { kind: 'repeat'; start: number; length: number; times: number; manual: boolean };

/** Longest phrase checked for automatic repeats. */
const MAX_PHRASE = 8;

/** A manual repeat's length, kept inside the chart. */
function manualLength(chart: Measure[], i: number): number {
  return Math.max(1, Math.min(chart[i].repeat?.length ?? 1, chart.length - i));
}

/**
 * How many times the `len`-bar phrase at `start` plays back-to-back (≥1).
 * Later passes may not start a section or hold a manual repeat — those
 * would be hidden by the summary.
 */
function passesOf(chart: Measure[], start: number, len: number): number {
  let times = 1;
  for (;;) {
    const at = start + times * len;
    if (at + len > chart.length) break;
    let same = true;
    for (let j = 0; j < len && same; j++) {
      const a = chart[start + j];
      const b = chart[at + j];
      same = sameBar(a, b) && b.section === undefined && !b.repeat;
    }
    if (!same) break;
    times++;
  }
  return times;
}

/**
 * Group the chart for display: manual repeats, automatic repeats (when
 * `summarise` is on) and plain runs of bars. Greedy, left to right; at each
 * bar it takes the phrase that covers the most bars (a shorter phrase wins
 * a tie). A phrase of identical bars isn't a repeat — those show as %.
 */
export function summarize(chart: Measure[], summarise = true): ChartBlock[] {
  const blocks: ChartBlock[] = [];
  let runStart = -1;
  const flush = (end: number) => {
    if (runStart >= 0) blocks.push({ kind: 'bars', start: runStart, length: end - runStart });
    runStart = -1;
  };

  let i = 0;
  while (i < chart.length) {
    if (chart[i].repeat && chart[i].repeat!.times > 1) {
      flush(i);
      const length = manualLength(chart, i);
      blocks.push({ kind: 'repeat', start: i, length, times: chart[i].repeat!.times, manual: true });
      i += length;
      continue;
    }
    if (summarise) {
      let best: { len: number; times: number } | null = null;
      for (let len = 2; len <= MAX_PHRASE && i + 2 * len <= chart.length; len++) {
        const phrase = chart.slice(i, i + len);
        if (phrase.every((m) => sameBar(m, phrase[0]))) continue; // that's %, not a phrase
        if (phrase.some((m, j) => m.repeat || (j > 0 && m.section !== undefined))) continue;
        const times = passesOf(chart, i, len);
        if (times >= 2 && (!best || len * times > best.len * best.times)) best = { len, times };
      }
      if (best) {
        flush(i);
        blocks.push({ kind: 'repeat', start: i, length: best.len, times: best.times, manual: false });
        i += best.len * best.times;
        continue;
      }
    }
    if (runStart < 0) runStart = i;
    i++;
  }
  flush(chart.length);
  return blocks;
}

/** One bar as drawn on the chart. */
export interface DisplayBar {
  /** Index into the chart (for a repeat: the first pass). */
  index: number;
  measure: Measure;
  /** Draw as % — the same as the bar before it. */
  simile: boolean;
  /** Opens a repeat: ‖: */
  repeatStart: boolean;
  /** Closes a repeat: :‖ ×repeatTimes (0 = not the end of a repeat). */
  repeatTimes: number;
}

/**
 * The bars to draw, in order, with repeat signs and % marks.
 * `simile` false writes a same-again bar out in full instead of %.
 */
export function displayBars(chart: Measure[], summarise = true, simile = true): DisplayBar[] {
  const out: DisplayBar[] = [];
  for (const b of summarize(chart, summarise)) {
    for (let j = 0; j < b.length; j++) {
      const index = b.start + j;
      const measure = chart[index];
      const prev = out[out.length - 1];
      out.push({
        index,
        measure,
        simile: simile && !!prev && measure.section === undefined && sameBar(prev.measure, measure) && !isEmptyMeasure(measure),
        repeatStart: b.kind === 'repeat' && j === 0,
        repeatTimes: b.kind === 'repeat' && j === b.length - 1 ? b.times : 0,
      });
    }
  }
  return out;
}

/**
 * The bars that are "the same bar" as `index` in the summarised view: every
 * pass of an automatic repeat, at the same position. Editing one edits them
 * all, so the repeat stays a repeat.
 */
export function counterparts(chart: Measure[], index: number, summarise = true): number[] {
  for (const b of summarize(chart, summarise)) {
    if (b.kind !== 'repeat' || b.manual) continue;
    const end = b.start + b.length * b.times;
    if (index < b.start || index >= end) continue;
    const offset = (index - b.start) % b.length;
    return Array.from({ length: b.times }, (_, p) => b.start + p * b.length + offset);
  }
  return [index];
}

/**
 * Which bars "Remove" takes out: the highlighted range; or the selected bar —
 * in every pass, if it's inside a repeat you played (summarised view).
 */
export function barsToRemove(chart: Measure[], bar: number, range: readonly [number, number] | null, summarise: boolean): number[] {
  if (range) return Array.from({ length: range[1] - range[0] + 1 }, (_, i) => range[0] + i);
  return counterparts(chart, bar, summarise);
}

/** Where bar `index` is drawn in the summarised view (the first pass of an automatic repeat), and which pass it's in. */
export function shownAs(chart: Measure[], index: number, summarise = true): { index: number; pass: number; times: number } {
  for (const b of summarize(chart, summarise)) {
    if (b.kind !== 'repeat' || b.manual) continue;
    const end = b.start + b.length * b.times;
    if (index < b.start || index >= end) continue;
    const offset = (index - b.start) % b.length;
    return { index: b.start + offset, pass: Math.floor((index - b.start) / b.length) + 1, times: b.times };
  }
  return { index, pass: 1, times: 1 };
}

/**
 * Set (times ≥ 2) or clear a manual repeat over bars start…start+length-1.
 * Any manual repeat overlapping that range is removed first — repeats don't nest.
 */
export function setRepeat(chart: Measure[], start: number, length: number, times: number): Measure[] {
  const end = start + length;
  const next = chart.map((m, i) => {
    if (!m.repeat) return m;
    const rEnd = i + m.repeat.length;
    if (i < end && rEnd > start) {
      const { repeat: _drop, ...rest } = m;
      return rest as Measure;
    }
    return m;
  });
  if (times < 2 || length < 1 || start >= next.length) return next;
  next[start] = { ...next[start], repeat: { length: Math.min(length, next.length - start), times } };
  return next;
}

/** The order bars play in: manual repeats played out, everything else once. */
export function playOrder(chart: Measure[]): number[] {
  const order: number[] = [];
  let i = 0;
  while (i < chart.length) {
    const r = chart[i].repeat;
    if (r && r.times > 1) {
      const length = manualLength(chart, i);
      for (let t = 0; t < r.times; t++) for (let j = 0; j < length; j++) order.push(i + j);
      i += length;
    } else {
      order.push(i++);
    }
  }
  return order;
}

/** The repeat (hand-set, or automatic in the summarised view) that bar `index` is part of, if any. */
export function repeatAt(
  chart: Measure[],
  index: number,
  summarise = true,
): Extract<ChartBlock, { kind: 'repeat' }> | null {
  for (const b of summarize(chart, summarise)) {
    if (b.kind !== 'repeat') continue;
    const end = b.start + b.length * (b.manual ? 1 : b.times);
    if (index >= b.start && index < end) return b;
  }
  return null;
}

/** The bars a repeat covers in the chart: [first, last] (every written-out pass, for an automatic one). */
export function repeatSpan(b: Extract<ChartBlock, { kind: 'repeat' }>): [number, number] {
  return [b.start, b.start + b.length * (b.manual ? 1 : b.times) - 1];
}

/**
 * Change how many times a repeat plays, without messing anything up.
 *
 *  - Hand-set repeat: just the count.
 *  - Repeat you played (written out N times): fewer passes removes the last
 *    ones; more passes adds copies of the last pass — its recorded
 *    performance included, so playback stays whole. ×1 leaves one pass.
 */
export function setPasses(chart: Measure[], b: Extract<ChartBlock, { kind: 'repeat' }>, times: number): Measure[] {
  if (b.manual) return setRepeat(chart, b.start, b.length, times);
  const t = Math.max(1, times);
  const end = b.start + b.length * b.times; // first bar after the repeat
  if (t < b.times) {
    const keepEnd = b.start + b.length * t;
    return [...chart.slice(0, keepEnd), ...chart.slice(end)];
  }
  if (t > b.times) {
    const lastPass = chart.slice(end - b.length, end);
    const copies: Measure[] = [];
    for (let p = b.times; p < t; p++) {
      for (const m of lastPass) {
        const { section: _s, repeat: _r, ...rest } = m;
        copies.push({ ...rest, id: newMeasureId() });
      }
    }
    return [...chart.slice(0, end), ...copies, ...chart.slice(end)];
  }
  return chart;
}

/**
 * Move bars `start…end` so they sit before what's now bar `to` (`to` =
 * chart.length puts them at the end). Dropping them onto themselves does
 * nothing.
 *
 * Sections behave like groups, not like labels stuck to a bar:
 *  - Moving whole sections takes them along, label and all.
 *  - Moving bars from inside a section drops them *into* the section where
 *    they land: `join: 'next'` joins the section of the bar they're dropped
 *    in front of, `'prev'` the section of the bar they're dropped after.
 *    Labels are then redrawn where the groups begin, so reordering bars
 *    inside a section never splits it.
 *
 * Hand-set repeats come along properly too: still all together (moved
 * whole, or reordered inside) → the whole repeat stays; bars dragged out →
 * the ones that stayed keep it.
 */
export function moveBars(chart: Measure[], start: number, end: number, to: number, join: 'next' | 'prev' = 'next'): Measure[] {
  if (start < 0 || end >= chart.length || start > end) return chart;
  if (to >= start && to <= end + 1) return chart;

  // Which section each bar belongs to: the id of the bar that starts it
  // (null for bars before the first section), and the sections' names.
  const names = new Map<string, string>();
  const keyOf = new Map<string, string | null>();
  let key: string | null = null;
  for (const m of chart) {
    if (m.section !== undefined) {
      key = m.id;
      names.set(m.id, m.section);
    }
    keyOf.set(m.id, key);
  }
  const wholeSections = chart[start].section !== undefined && (end + 1 === chart.length || chart[end + 1].section !== undefined);

  // Remember each hand-set repeat as the ids of its bars.
  const groups: { ids: string[]; times: number }[] = [];
  chart.forEach((m, i) => {
    if (m.repeat && m.repeat.times > 1) {
      const len = Math.max(1, Math.min(m.repeat.length, chart.length - i));
      groups.push({ ids: chart.slice(i, i + len).map((x) => x.id), times: m.repeat.times });
    }
  });

  const strip = (m: Measure): Measure => {
    if (!m.repeat) return m;
    const { repeat: _r, ...rest } = m;
    return rest;
  };
  const moving = chart.slice(start, end + 1).map(strip);
  const rest = [...chart.slice(0, start), ...chart.slice(end + 1)].map(strip);
  const at = to > end ? to - moving.length : to;

  // Bars moved out of a section take on the section they land in.
  if (!wholeSections) {
    const neighbour = join === 'next' ? (rest[at] ?? rest[at - 1]) : (rest[at - 1] ?? rest[at]);
    const dest = neighbour ? keyOf.get(neighbour.id)! : null;
    for (const m of moving) keyOf.set(m.id, dest);
  }
  let next = [...rest.slice(0, at), ...moving, ...rest.slice(at)];

  // Redraw the section labels where each group now begins.
  next = next.map((m, i) => {
    const k = keyOf.get(m.id)!;
    const prevKey = i > 0 ? keyOf.get(next[i - 1].id)! : null;
    const { section: _s, ...plain } = m;
    if (k === prevKey && i > 0) return plain;
    if (k === null) return i === 0 ? plain : { ...plain, section: '' };
    return { ...plain, section: names.get(k)! };
  });

  const movedIds = new Set(moving.map((m) => m.id));
  const pos = new Map(next.map((m, i) => [m.id, i]));
  const together = (ids: string[]) => {
    const idx = ids.map((id) => pos.get(id)!).sort((a, b) => a - b);
    return idx.length > 0 && idx[idx.length - 1] - idx[0] + 1 === idx.length ? idx : null;
  };
  for (const g of groups) {
    // Still all together (moved whole, untouched, or reordered inside)? Keep
    // the whole repeat. Some bars dragged out? Keep the ones that stayed.
    const idx = together(g.ids) ?? together(g.ids.filter((id) => !movedIds.has(id)));
    if (idx) next[idx[0]] = { ...next[idx[0]], repeat: { length: idx.length, times: g.times } };
  }
  return next;
}

// ── Sections as groups ───────────────────────────────────────────────────────

/** The section (group) that bar `index` is in: [first bar, last bar] and its name ('' if unnamed / none). */
export function sectionAt(chart: Measure[], index: number): { start: number; end: number; name: string } {
  let start = index;
  while (start > 0 && chart[start].section === undefined) start--;
  let end = index;
  while (end + 1 < chart.length && chart[end + 1].section === undefined) end++;
  return { start, end, name: chart[start]?.section ?? '' };
}

/**
 * Make bars start…end a group called `name`. The bar after the range gets
 * the name of the group it was in before (or an unnamed break), so the new
 * group ends where you meant it to rather than swallowing what follows.
 */
export function groupAs(chart: Measure[], start: number, end: number, name: string): Measure[] {
  const after = end + 1;
  const next = chart.map((m) => m);
  if (after < chart.length && chart[after].section === undefined) {
    next[after] = { ...chart[after], section: sectionAt(chart, after).name };
  }
  // Group markers inside the range are absorbed into the new group.
  for (let i = start + 1; i <= end; i++) {
    if (next[i].section !== undefined) {
      const { section: _s, ...rest } = next[i];
      next[i] = rest;
    }
  }
  next[start] = { ...next[start], section: name.trim() };
  return next;
}

/** Remove the group that starts at `start` (its bars join the group before). */
export function ungroup(chart: Measure[], start: number): Measure[] {
  return setSection(chart, start, undefined);
}

/**
 * Copy a whole section and put the copy straight after it ("Chorus again").
 * The copy keeps the name, the chords and the recorded playing.
 */
export function duplicateSection(chart: Measure[], start: number, end: number): Measure[] {
  const copy = chart.slice(start, end + 1).map((m, i) => {
    const c: Measure = { ...m, id: newMeasureId() };
    if (i === 0) c.section = chart[start].section ?? '';
    return c;
  });
  // Whatever followed the section still starts where it did.
  const next = [...chart.slice(0, end + 1), ...copy, ...chart.slice(end + 1)];
  const after = end + 1 + copy.length;
  if (after < next.length && next[after].section === undefined) {
    next[after] = { ...next[after], section: '' };
  }
  return next;
}

/** Lines of displayed bars: four to a line, and a new line at each section. */
export function displayLines(bars: DisplayBar[], perLine = BARS_PER_LINE): DisplayBar[][] {
  const lines: DisplayBar[][] = [];
  for (const b of bars) {
    const current = lines[lines.length - 1];
    if (!current || current.length >= perLine || b.measure.section !== undefined) lines.push([b]);
    else current.push(b);
  }
  return lines;
}

// ── Playback ─────────────────────────────────────────────────────────────────

/** tonal chord type for each quality, so playback can rebuild the chord. */
const QUALITY_TO_TONAL: Record<Exclude<Quality, 'other'>, string> = {
  major: 'major',
  minor: 'minor',
  dom7: 'dominant seventh',
  min7: 'minor seventh',
  maj7: 'major seventh',
  dim: 'diminished',
  dim7: 'diminished seventh',
  halfdim: 'half-diminished',
  aug: 'augmented',
  sus4: 'suspended fourth',
  sus2: 'suspended second',
  six: 'sixth',
  min6: 'minor sixth',
};

/**
 * A pleasant voicing for playing a chart chord back: the root low in the
 * left hand, the chord tones stacked close together around middle C.
 */
export function voiceChord(c: ChordSym, key: KeyName): number[] {
  // Your own voicing, if we have it (transposed to the current key).
  if (c.voicing?.length) return c.voicing.map((o) => 60 + tonicPc(key) + o);

  const rootPc = (tonicPc(key) + c.degree) % 12;
  const root = spellPc(rootPc, key, true);
  const chord =
    c.quality === 'other' ? Chord.get(root + (c.otherSuffix ?? '')) : Chord.getChord(QUALITY_TO_TONAL[c.quality], root);
  const semis = chord.intervals.map((i) => Interval.semitones(i) ?? 0);

  // Bass: the slash note if there is one, else the root, between E2 and D♯3.
  const bassPc = c.bass !== undefined ? (tonicPc(key) + c.bass) % 12 : rootPc;
  const bass = 40 + ((bassPc - 4 + 12) % 12);
  // Right hand: root between G3 and F♯4, tones stacked above it.
  const rhRoot = 55 + ((rootPc - 7 + 12) % 12);
  const upper = semis.map((s) => rhRoot + (s % 24));
  return [bass, ...new Set(upper)].sort((a, b) => a - b);
}

// ── Old saves ────────────────────────────────────────────────────────────────

/**
 * Charts saved before slots existed stored `chords: [{degree, quality, beat}]`.
 * Convert them so nobody loses work.
 */
export function migrateMeasure(raw: unknown): Measure {
  const m = raw as { id?: string; slots?: Slot[]; section?: string; chords?: (ChordSym & { beat: number })[] };
  if (Array.isArray(m.slots)) return m as Measure;
  const chords = m.chords ?? [];
  const slots: Slot[] = chords.length
    ? chords.map(({ beat, ...c }) => ({ beat, chord: c }))
    : [{ beat: 0, chord: null }];
  if (slots[0].beat !== 0) slots.unshift({ beat: 0, chord: null });
  return { id: m.id ?? newMeasureId(), slots, ...(m.section ? { section: m.section } : {}) };
}
