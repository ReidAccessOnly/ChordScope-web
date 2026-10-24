/**
 * HeldNotes — the capture loop's state machine.
 *
 * Every way of playing a note (a MIDI keyboard, clicking the on-screen keys,
 * the computer keyboard) funnels into one HeldNotes instance. It answers three
 * different questions, on three different clocks:
 *
 *   1. "Which notes should be *sounding*?"   → onSound(note, on, velocity)
 *      Immediately, on every key. Latency here is audible, so no waiting.
 *
 *   2. "Which keys are *lit*?"               → onHeldChange(sounding, chordNotes)
 *      Also immediate — the on-screen keyboard and staff follow your hands.
 *
 *   3. "What *chord* is being played?"        → onChord(chordNotes)
 *      Deliberately a little late. See "grouping" below.
 *
 * ── Grouping (the ~50 ms window) ─────────────────────────────────────────────
 *
 * Nobody presses three keys at exactly the same instant; a "simultaneous"
 * chord arrives as note-ons spread over 10–40 ms. If we ran detection on every
 * note-on, playing C-E-G would flash "C", then "C-E" (no chord), then "C" — or
 * worse, a wrong chord from a partial set. So the first note-on opens a short
 * window; every note-on inside it joins the same chord; when the window closes
 * we report the whole set once. The window is *not* restarted by later notes,
 * so a slow roll can't delay the answer indefinitely.
 *
 * ── Releasing ────────────────────────────────────────────────────────────────
 *
 * Lifting your hand is also staggered. If *every* key is up we report an empty
 * chord at once (the UI then shows the chord as "last played"). If only some
 * keys went up — you dropped a note on purpose — we wait a little longer
 * (`releaseSettleMs`) and re-report what's left.
 *
 * ── Sustain pedal (CC64) ─────────────────────────────────────────────────────
 *
 * While the pedal is down, releasing a key doesn't stop its note: it moves from
 * `pressed` to `sustained` and keeps sounding until the pedal comes up — just
 * like a piano.
 *
 * The subtle part is chord detection. Pianists change chords *under* the pedal
 * all the time: hold the pedal, play C major, lift your hand, play F major.
 * All six notes are still sounding, but you meant "F", not "C-E-F-G-A-C".
 * The rule: a note-on that arrives while no keys are physically pressed starts
 * a *new gesture*, and any notes that were only sounding because of the pedal
 * become "stale" — they keep ringing (onSound isn't touched) but are left out
 * of the chord. Notes sustained *within* the current gesture (you played the
 * bass note, pedalled, then moved your hand up for the rest) still count.
 *
 * ── Timing ───────────────────────────────────────────────────────────────────
 *
 * Every input can carry `at`: the moment it actually happened (for MIDI, the
 * message's own timestamp, converted to the audio clock). The callbacks pass
 * those times on, and a chord is stamped with the time of its *first* key —
 * not the moment the grouping window closed. That's what lets a recording
 * put each note exactly where you played it.
 */

/** Where a note came from. The same key can be held by more than one source. */
export type NoteSource = 'midi' | 'screen' | 'qwerty' | 'playback';

export interface HeldNotesCallbacks {
  /**
   * A note should start (on=true) or stop (on=false) sounding, at time `at`.
   * `source` is who started/ended it ('playback' = the recorded performance).
   */
  onSound?(note: number, on: boolean, velocity: number, at: number, source: NoteSource): void;
  /**
   * A key came up while the sustain pedal keeps it sounding (onSound's
   * note-off comes later, with the pedal). The score uses this: sheet music
   * writes how long you *held the key*, and leaves the ringing to the pedal.
   */
  onKeyUp?(note: number, at: number, source: NoteSource): void;
  /** Immediate visual state: everything sounding, and the subset that forms the chord. */
  onHeldChange?(sounding: number[], chordNotes: number[]): void;
  /** Settled chord notes (grouped / debounced), stamped with when the change began. Empty = hands off. */
  onChord?(chordNotes: number[], at: number): void;
}

export interface HeldNotesOptions {
  /** How long after the first note-on we wait for the rest of the chord. */
  groupWindowMs?: number;
  /** How long after a partial release we re-detect. */
  releaseSettleMs?: number;
  /** The current time, in the same units as the `at` arguments (default: seconds since page load). */
  now?: () => number;
  /** Injectable timers, so tests can drive time by hand. */
  timers?: {
    set(fn: () => void, ms: number): unknown;
    clear(handle: unknown): void;
  };
}

const defaultTimers = {
  set: (fn: () => void, ms: number) => setTimeout(fn, ms),
  clear: (h: unknown) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class HeldNotes {
  /** Keys physically down right now, and which sources are holding each one. */
  private pressed = new Map<number, Set<NoteSource>>();
  /** Keys released while the pedal was down: still sounding. */
  private sustained = new Set<number>();
  /** Sustained notes left over from a previous gesture: sounding, but not part of the chord. */
  private stale = new Set<number>();
  private pedalDown = false;

  /** The pending "report the chord" timer, if any. */
  private timer: unknown = null;
  /** Is the pending timer a grouping window (which shouldn't be extended)? */
  private grouping = false;
  /** When the change the pending timer will report began (first key of the chord, or the release). */
  private changeAt = 0;
  /** Which source last pressed/released, for onSound when the pedal lets go. */
  private lastSource: NoteSource = 'midi';

  private readonly groupWindowMs: number;
  private readonly releaseSettleMs: number;
  private readonly timers: NonNullable<HeldNotesOptions['timers']>;
  private readonly now: () => number;

  constructor(
    private callbacks: HeldNotesCallbacks = {},
    options: HeldNotesOptions = {},
  ) {
    this.groupWindowMs = options.groupWindowMs ?? 50;
    this.releaseSettleMs = options.releaseSettleMs ?? 150;
    this.timers = options.timers ?? defaultTimers;
    this.now = options.now ?? (() => performance.now() / 1000);
  }

  setCallbacks(callbacks: HeldNotesCallbacks): void {
    this.callbacks = callbacks;
  }

  // ── Queries ────────────────────────────────────────────────────────────────

  /** Every note currently making sound (pressed or pedal-sustained). */
  sounding(): number[] {
    return sortedUnion(this.pressed.keys(), this.sustained);
  }

  /** The notes that make up the current chord (sounding minus stale). */
  chordNotes(): number[] {
    return this.sounding().filter((n) => !this.stale.has(n));
  }

  isPressedBy(note: number, source: NoteSource): boolean {
    return this.pressed.get(note)?.has(source) ?? false;
  }

  // ── Input ──────────────────────────────────────────────────────────────────

  /** A key went down (at time `at`, default now). */
  press(note: number, source: NoteSource, velocity = 0.8, at = this.now()): void {
    this.lastSource = source;
    const wasSounding = this.isSounding(note);
    const newGesture = this.pressed.size === 0;

    // New gesture: whatever the pedal is still holding from before becomes
    // background — it rings on, but isn't part of the chord you're playing now.
    if (newGesture) {
      for (const n of this.sustained) this.stale.add(n);
    }

    const holders = this.pressed.get(note) ?? new Set<NoteSource>();
    holders.add(source);
    this.pressed.set(note, holders);
    // Re-striking a sustained note makes it "live" again.
    this.sustained.delete(note);
    this.stale.delete(note);

    // Retrigger the sound even if it was already ringing via the pedal — that's
    // what a piano does. Only skip if another *source* is already holding it.
    if (!wasSounding || holders.size === 1) this.callbacks.onSound?.(note, true, velocity, at, source);

    this.emitHeld();
    this.openGroupWindow(at);
  }

  /** A key came up (at time `at`, default now). */
  release(note: number, source: NoteSource, at = this.now()): void {
    const holders = this.pressed.get(note);
    if (!holders?.delete(source)) return; // wasn't held by this source
    if (holders.size > 0) return; // another source still holds it

    this.pressed.delete(note);
    if (this.pedalDown) {
      // Pedal holds it: keep sounding, and the chord hasn't changed either.
      this.sustained.add(note);
      this.callbacks.onKeyUp?.(note, at, source);
      this.emitHeld();
      return;
    }
    this.callbacks.onSound?.(note, false, 0, at, source);
    this.emitHeld();
    this.afterRelease(at);
  }

  /** The sustain pedal moved (at time `at`, default now). */
  setSustain(down: boolean, at = this.now()): void {
    if (down === this.pedalDown) return;
    this.pedalDown = down;
    if (down) return;

    // Pedal up: everything that was only ringing because of the pedal stops.
    for (const n of this.sustained) this.callbacks.onSound?.(n, false, 0, at, this.lastSource);
    this.sustained.clear();
    this.stale.clear();
    this.emitHeld();
    this.afterRelease(at);
  }

  /** Let go of everything one source is holding (device unplugged, latch cleared). */
  releaseAll(source: NoteSource): void {
    for (const [note, holders] of [...this.pressed]) {
      if (holders.has(source)) this.release(note, source);
    }
  }

  /** Silence and forget everything (panic button / unmount). */
  reset(): void {
    this.cancelTimer();
    const at = this.now();
    for (const n of this.sounding()) this.callbacks.onSound?.(n, false, 0, at, this.lastSource);
    this.pressed.clear();
    this.sustained.clear();
    this.stale.clear();
    this.pedalDown = false;
    this.emitHeld();
    this.callbacks.onChord?.([], at);
  }

  // ── Internals ──────────────────────────────────────────────────────────────

  private isSounding(note: number): boolean {
    return this.pressed.has(note) || this.sustained.has(note);
  }

  private emitHeld(): void {
    this.callbacks.onHeldChange?.(this.sounding(), this.chordNotes());
  }

  /** Start the grouping window, unless one is already open. The chord is stamped with its first key's time. */
  private openGroupWindow(at: number): void {
    if (this.timer !== null && this.grouping) return; // join the open window
    this.cancelTimer();
    this.grouping = true;
    this.changeAt = at;
    this.timer = this.timers.set(() => this.flush(), this.groupWindowMs);
  }

  private afterRelease(at: number): void {
    if (this.grouping && this.timer !== null) return; // a chord is still forming; its flush will see this
    if (this.chordNotes().length === 0) {
      // Hands off (and pedal up): say so right away.
      this.cancelTimer();
      this.callbacks.onChord?.([], at);
      return;
    }
    // Partial release: re-detect once the hand has settled.
    this.cancelTimer();
    this.grouping = false;
    this.changeAt = at;
    this.timer = this.timers.set(() => this.flush(), this.releaseSettleMs);
  }

  private flush(): void {
    this.timer = null;
    this.grouping = false;
    this.callbacks.onChord?.(this.chordNotes(), this.changeAt);
  }

  private cancelTimer(): void {
    if (this.timer !== null) this.timers.clear(this.timer);
    this.timer = null;
    this.grouping = false;
  }
}

function sortedUnion(a: Iterable<number>, b: Iterable<number>): number[] {
  return [...new Set([...a, ...b])].sort((x, y) => x - y);
}
