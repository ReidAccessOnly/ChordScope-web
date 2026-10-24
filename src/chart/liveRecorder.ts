/**
 * Live recording: turning a performance in time into two things.
 *
 *  1. The PERFORMANCE — every note you played, with its exact timing,
 *     velocity and length (sustain pedal already applied). This is what Play
 *     plays back, so it sounds exactly like you.
 *
 *  2. The CHART — a clean, readable Nashville chart written from it: which
 *     chord is in each bar, on which beat. Rhythm deliberately does NOT
 *     clutter the chart; it lives in the performance.
 *
 * Writing the chart from the chord changes:
 *
 *   beats:   0   1   2   3 | 4   5   6   7 | 8 …
 *   played:  C       F     |    (holding)  |↑G on the "and" of 3½ → push
 *   chart:   [1 . 4 .]     | [4 . . .]     | [^5 . . .]
 *
 *  - Changes snap to the nearest beat. One that lands clearly on an off-beat
 *    (an "and") is an anticipation: it's written on the next beat with a
 *    push mark (^), the Nashville way. The classic one — the "and" of 4 —
 *    shows as a pushed chord at the start of the next bar.
 *  - A chord that only lasts a moment before the next chord (a passing
 *    voicing, a rolled or half-changed shape) is left off the chart.
 *  - Still holding a chord as a bar starts? The bar starts with it.
 *  - Nothing held and nothing played: the bar is an empty space.
 *
 * Pure bookkeeping; the clock that feeds it lives in transport.ts. All
 * positions are in beats since the first downbeat (negative = count-in).
 */
import { type ChordSym, type PerfEvent, type Slot, sameChord } from './model';

interface ChordEvent {
  pos: number;
  /** The new chord, or null when you let go. */
  chord: ChordSym | null;
}

interface SoundEvent {
  pos: number;
  note: number;
  vel: number;
  on: boolean;
  /** Key up under the pedal (see PerfEvent.up). */
  up?: true;
}

/** A chord that lasts less than this (in beats) before the next chord isn't written. */
const MIN_CHORD_BEATS = 0.5;
/**
 * A change counts as on the "and" (a push) when it's more than this fraction
 * of a beat away from both neighbouring beats: 0.3 → the middle 40%.
 */
const PUSH_FROM = 0.3;
/** Sounds more than this far into the count-in are noodling, not part of the take. */
const EARLIEST = -0.5;

export class LiveRecorder {
  private chords: ChordEvent[] = [];
  private sounds: SoundEvent[] = [];
  private open = new Map<number, number>(); // note → velocity, for notes still sounding

  constructor(private readonly beatsPerBar: number) {}

  /** The detected chord changed (null: hands off) at beat position `pos`. */
  chordChanged(pos: number, chord: ChordSym | null): void {
    this.chords.push({ pos, chord });
  }

  /** A note started or stopped sounding at beat position `pos`. */
  soundEvent(pos: number, note: number, vel: number, on: boolean): void {
    if (pos < EARLIEST) return;
    if (on) this.open.set(note, vel);
    else if (!this.open.delete(note)) return; // its note-on was before the take
    this.sounds.push({ pos: Math.max(0, pos), note, vel, on });
  }

  /** A key came up at `pos` while the pedal keeps it ringing. */
  keyUp(pos: number, note: number): void {
    if (!this.open.has(note)) return;
    this.sounds.push({ pos: Math.max(0, pos), note, vel: 0, on: false, up: true });
  }

  /** End the take at `pos`: anything still sounding stops there. */
  finish(pos: number): void {
    for (const note of this.open.keys()) this.sounds.push({ pos: Math.max(0, pos), note, vel: 0, on: false });
    this.open.clear();
  }

  /** The performance for bar `bar`, with times as beats within the bar. */
  perfForBar(bar: number): PerfEvent[] {
    const start = bar * this.beatsPerBar;
    const end = start + this.beatsPerBar;
    return this.sounds
      .filter((e) => e.pos >= start && e.pos < end)
      .map((e) => ({ t: round3(e.pos - start), note: e.note, vel: round3(e.vel), on: e.on, ...(e.up ? { up: true as const } : {}) }));
  }

  /**
   * The chord changes, cleaned up for the chart: passing chords dropped,
   * each snapped to a beat, with `push` marking an anticipation.
   */
  private changes(): { beat: number; chord: ChordSym | null; push: boolean }[] {
    // Drop chords that only last a moment before the *next chord* (a stab
    // followed by letting go is still a real chord).
    const kept = this.chords.filter((e, i) => {
      if (!e.chord) return true;
      const next = this.chords[i + 1];
      return !next || !next.chord || next.pos - e.pos >= MIN_CHORD_BEATS;
    });
    return kept.map((e) => {
      // Clearly on the "and" (the middle of the gap between beats) → a push
      // onto the next beat. Anything nearer a beat is just that beat: a
      // chord a little early or late is sloppy timing, not a push, and
      // marking it would clutter the chart.
      const pos = Math.max(0, e.pos);
      const frac = pos - Math.floor(pos);
      const offBeat = frac > PUSH_FROM && frac < 1 - PUSH_FROM;
      const beat = offBeat ? Math.floor(pos) + 1 : Math.round(pos);
      return { beat, chord: e.chord, push: offBeat && e.chord !== null };
    });
  }

  /** The slots for bar `bar` (0-based) — complete, or so far if it's still being played. */
  slotsForBar(bar: number): Slot[] {
    const start = bar * this.beatsPerBar;
    const end = start + this.beatsPerBar;
    const changes = this.changes();

    // What was sounding as the bar began: the last change before it.
    let carry: ChordSym | null = null;
    for (const e of changes) if (e.beat < start) carry = e.chord;

    const out: Slot[] = [{ beat: 0, chord: carry }];
    let downbeatPlayed = false;
    for (const e of changes) {
      if (e.beat < start || e.beat >= end) continue;
      const b = e.beat - start;
      const last = out[out.length - 1];
      if (e.chord === null) {
        // Letting go right on the downbeat (before playing anything in this
        // bar) means the bar doesn't carry the old chord. Otherwise ignore.
        if (b === 0 && !downbeatPlayed) out[0] = { beat: 0, chord: null };
        continue;
      }
      if (b === 0) downbeatPlayed = true;
      const slot: Slot = e.push ? { beat: b, chord: e.chord, push: true } : { beat: b, chord: e.chord };
      if (last.beat === b) {
        // Two changes landed on the same beat: the later one wins.
        out[out.length - 1] = slot;
      } else if (!sameChord(last.chord, e.chord)) {
        out.push(slot);
      }
    }
    // A replacement can leave two identical neighbours; merge them.
    return out.filter((s, i) => i === 0 || !sameChord(s.chord, out[i - 1].chord));
  }

  /** Was a chord or a note played during bar `bar`? (Just letting go doesn't count.) */
  hasChordsIn(bar: number): boolean {
    const start = bar * this.beatsPerBar;
    const end = start + this.beatsPerBar;
    return (
      this.changes().some((e) => e.chord && e.beat >= start && e.beat < end) ||
      this.sounds.some((e) => e.on && e.pos >= start && e.pos < end)
    );
  }
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
