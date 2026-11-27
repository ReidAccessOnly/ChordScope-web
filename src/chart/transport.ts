/**
 * Transport: the metronome, chart playback and live recording, all driven by
 * one BeatClock. The store's `mode` mirrors this for the UI.
 *
 *   idle ──Click on──► metronome (free-running click)
 *   any  ──Play──────► playing   (from the selected bar; chords sound)
 *   any  ──Record────► count-in (one bar: 4 3 2 1) ─► recording ─Stop─► idle
 *            or ───────► tap-in (tap one bar along with the music) ─► recording
 *            or ───────► recording straight away (no count-in)
 *
 * Playing along with a song: the click count-in starts whenever you press
 * Record, so it's almost never on the song's beat. "Tap along" fixes that —
 * you tap the song's beat for one bar, and we take both the tempo *and* the
 * position of the beat from your taps, starting the take on the song's next
 * downbeat.
 *
 * Latency: speakers (and especially Bluetooth headphones) play sound a little
 * after we schedule it. You play in time with what you *hear*, so every
 * recorded chord is moved back by the audio device's latency before it's
 * placed on the grid, and a tapped-in grid is shifted so the click lands on
 * the beat you tapped.
 *
 * A take records two things (see liveRecorder.ts): your PERFORMANCE — every
 * note at its exact time — and a readable CHART written from it. Play plays
 * the performance back exactly (bars without one play the chart's chords);
 * "Hear: chart chords" plays the chart instead.
 *
 * Recording starts at the selected bar and writes bars *as they go by*,
 * whether or not you play in them — an unplayed bar is an empty space. It
 * overwrites what's there and appends past the end; one Undo takes the whole
 * take back.
 *
 * The Click toggle means "click during playback and recording". Switching it
 * on while idle also starts a free-running practice click.
 */
import * as Tone from 'tone';
import { audio } from '../audio/engine';
import type { HeldNotes, NoteSource } from '../midi/heldNotes';
import { musicKey, useApp } from '../store';
import { analyzeChord } from '../theory/detect';
import { tonicPc } from '../theory/keys';
import { type ScoreBar, type ScoreGrid, buildScore } from '../score/quantize';
import { BeatClock } from './clock';
import { LiveRecorder } from './liveRecorder';
import {
  type Measure,
  type TimeSig,
  chordFromAnalysis,
  counterparts,
  playOrder,
  isEmptyMeasure,
  measureOf,
  newMeasureId,
  removeMeasure,
  replaceMeasure,
  setSlotChord,
  voiceChord,
} from './model';

type Session = 'idle' | 'metronome' | 'play' | 'tapin' | 'record';

let session: Session = 'idle';
/** The pipeline's HeldNotes, so playback can light the keys (set by pipeline.ts). */
let held: HeldNotes | null = null;
export function attachHeld(h: HeldNotes): void {
  held = h;
}
const clock = new BeatClock(onBeat);

// Playback state. Bars play in `order` (manual repeats played out); `pos`
// is where we are in it.
let order: number[] = [];
let pos = -1;
let currentBar = -1;
let pendingJump: number | null = null;
let sounding: number[] = [];
/** Notes of the recorded performance that playback currently has sounding. */
const perfSounding = new Set<number>();

// Recording state
let recorder: LiveRecorder | null = null;
let recStartBar = 0;
let recOriginalLength = 0;
let recBeatsPerBar = 4;
/** The key's tonic (pitch class) the take is played in. */
let recTonic = 0;
/** Bars of the take written so far (0-based within the take). */
let recBarsWritten = 0;
/** Tap-in: the audio times of the taps so far. */
let taps: number[] = [];
/**
 * How far to move your notes back to line them up with the grid: the audio
 * device's latency (you play to what you hear, which comes out that late).
 * Straight-in takes start from your own button press, so there's no delay
 * between you and the grid to undo.
 */
let recCompensation = 0;

const store = () => useApp.getState();

/** Run a UI update when the audio actually reaches `time`. */
function atTime(time: number, fn: () => void): void {
  const ms = Math.max(0, (time - Tone.getContext().currentTime) * 1000);
  setTimeout(fn, ms);
}

/**
 * How strong a click is: 2 on the downbeat, 1 on the main pulses of
 * compound meters (every three eighths in 6/8, 12/8), else 0.
 */
function clickLevel(beatInBar: number): 0 | 1 | 2 {
  if (beatInBar === 0) return 2;
  const { beats, unit } = store().timeSig;
  if (unit === 8 && beats % 3 === 0 && beatInBar % 3 === 0) return 1;
  return 0;
}

function onBeat(index: number, time: number): void {
  const s = store();
  const bpb = session === 'record' ? recBeatsPerBar : s.timeSig.beats;
  const beatInBar = index % bpb;

  if (session === 'metronome') {
    audio.click(time, clickLevel(beatInBar));
    atTime(time, () => store().setBeat(beatInBar));
    return;
  }

  if (session === 'play') {
    if (beatInBar === 0) {
      if (pendingJump !== null) {
        // Jumping to another bar: let go of notes from where we were.
        const target = order.indexOf(pendingJump);
        if (target >= 0 && target !== pos + 1) releasePlayback(time);
        pos = target >= 0 ? target : pos + 1;
      } else {
        pos += 1;
        // A manual repeat jumping back to its start: notes held across that
        // jump belong to the bar we skipped, so let them go.
        if (pos > 0 && pos < order.length && order[pos] !== order[pos - 1] + 1) releasePlayback(time);
      }
      pendingJump = null;
      currentBar = pos < order.length ? order[pos] : s.chart.length;
      if (currentBar >= s.chart.length) {
        releasePlayback(time);
        clock.stop();
        atTime(time, () => finish());
        return;
      }
    }
    if (s.metronome) audio.click(time, clickLevel(beatInBar));
    const bar = s.chart[currentBar];
    // A recorded bar plays its score: your notes, on the score's grid.
    const playPerf = s.playbackSource === 'score' && !!bar?.perf?.length;
    if (playPerf) {
      if (beatInBar === 0) releaseChartChord(time);
      schedulePerf(scoreFor(s)[currentBar].events, beatInBar, bpb, time);
    }
    const slotIndex = bar ? bar.slots.findIndex((sl) => sl.beat === beatInBar) : -1;
    if (slotIndex >= 0) {
      if (!playPerf) {
        // No recorded performance here: play the chart's chord (an empty slot is silence).
        const slot = bar.slots[slotIndex];
        releasePlayback(time);
        if (slot.chord) {
          sounding = voiceChord(slot.chord, musicKey(s));
          sounding.forEach((n) => audio.noteOn(n, 0.7, time));
        }
      }
      const b = currentBar;
      atTime(time, () => store().select(b, slotIndex));
    }
    atTime(time, () => store().setBeat(beatInBar));
    return;
  }

  if (session === 'record') {
    if (index < bpb) {
      // Count-in: one bar, always clicked, counting down to "one".
      audio.click(time, clickLevel(index));
      const remaining = bpb - index;
      atTime(time, () => store().setBeat(beatInBar, remaining));
      return;
    }
    const recBeat = index - bpb;
    if (s.metronome) audio.click(time, clickLevel(beatInBar));
    atTime(time, () => {
      if (session !== 'record') return;
      if (recBeat === 0) store().setMode('recording');
      store().setBeat(beatInBar);
      // A new bar begins: finish the one before it and open this one.
      if (beatInBar === 0) writeTakeBars(recBeat / bpb);
    });
  }
}

/** Write bars of the take up to `upTo` into the chart (the last one may be partial). */
function writeTakeBars(upTo: number): void {
  if (!recorder) return;
  let chart = store().chart;
  for (let b = Math.max(0, recBarsWritten - 1); b <= upTo; b++) {
    const index = recStartBar + b;
    const existing: Measure | undefined = chart[index];
    const slots = recorder.slotsForBar(b);
    const perf = recorder.perfForBar(b);
    // The key it was played in, so the score and playback can follow a key change.
    const perfTonic = recTonic;
    // Overwriting keeps the bar's section marker.
    const m: Measure = existing ? { ...existing, slots, perf, perfTonic } : { id: newMeasureId(), slots, perf, perfTonic };
    chart = replaceMeasure(chart, index, m);
  }
  recBarsWritten = Math.max(recBarsWritten, upTo + 1);
  store().setChartSilently(chart);
  store().select(recStartBar + upTo, 0);
}

/** The piano score of the chart as it is now (rebuilt only when the chart, key, time or grid change). */
let scoreCache: { chart: Measure[]; key: string; grid: ScoreGrid; ts: TimeSig; bars: ScoreBar[] } | null = null;
function scoreFor(s: ReturnType<typeof store>): ScoreBar[] {
  const key = musicKey(s);
  const keyId = JSON.stringify(key);
  const c = scoreCache;
  if (c && c.chart === s.chart && c.key === keyId && c.grid === s.scoreGrid && c.ts === s.timeSig) return c.bars;
  const bars = buildScore(s.chart, s.timeSig, key, s.scoreGrid);
  scoreCache = { chart: s.chart, key: keyId, grid: s.scoreGrid, ts: s.timeSig, bars };
  return bars;
}

/**
 * Schedule the recorded notes that fall in beat `beat` of a bar, each at its
 * exact time: sound through the audio engine (sample-accurate), keys and
 * chord display through HeldNotes as 'playback' when the sound is heard.
 */
function schedulePerf(perf: Measure['perf'] & object, beat: number, bpb: number, beatTime: number): void {
  const spb = clock.secondsPerBeat;
  const last = beat === bpb - 1;
  for (const e of perf) {
    if (e.t < beat || (e.t >= beat + 1 && !last)) continue;
    const at = beatTime + (e.t - beat) * spb;
    if (e.on) {
      audio.noteOn(e.note, e.vel, at);
      perfSounding.add(e.note);
      atTime(at, () => held?.press(e.note, 'playback', e.vel));
    } else {
      audio.noteOff(e.note, at);
      perfSounding.delete(e.note);
      atTime(at, () => held?.release(e.note, 'playback'));
    }
  }
}

function releaseChartChord(time?: number): void {
  sounding.forEach((n) => audio.noteOff(n, time));
  sounding = [];
}

/** Silence everything playback started — chart chords and recorded notes. */
function releasePlayback(time?: number): void {
  releaseChartChord(time);
  perfSounding.forEach((n) => audio.noteOff(n, time));
  perfSounding.clear();
  held?.releaseAll('playback');
}

/** Back to rest. */
function finish(): void {
  session = 'idle';
  recorder = null;
  store().setBeat(-1);
  store().setMode('idle');
}

// ── Public API ───────────────────────────────────────────────────────────────

export function startMetronome(): void {
  session = 'metronome';
  clock.start(store().bpm);
  store().setMode('metronome');
}

/** The click toggle. When idle it also starts/stops a free-running click. */
export function setMetronome(on: boolean): void {
  store().setMetronome(on);
  if (on && session === 'idle') startMetronome();
  if (!on && session === 'metronome') stop();
}

export function play(): void {
  const s = store();
  if (s.chart.length === 0) return;
  stopQuietly();
  session = 'play';
  order = playOrder(s.chart);
  pos = -1;
  currentBar = -1;
  pendingJump = s.sel.bar >= s.chart.length ? 0 : s.sel.bar;
  clock.start(s.bpm);
  s.setMode('playing');
}

/** Click on a bar: select it (during playback, jump there at the next barline). */
export function seek(bar: number, slot = 0): void {
  store().select(bar, slot);
  if (session === 'play') pendingJump = bar;
}

/**
 * In compound time (6/8, 12/8) you tap the dotted-quarter pulse, not every
 * eighth: 2 taps a bar in 6/8, 4 in 12/8. Otherwise one tap per beat.
 */
function beatsPerPulse(): number {
  const { beats, unit } = store().timeSig;
  return unit === 8 && beats % 3 === 0 ? 3 : 1;
}

export function startRecording(): void {
  const s = store();
  stopQuietly();
  // The take is written into the chart, so show it.
  if (s.page !== 'chart') s.setSettings({ page: 'chart' });
  recBeatsPerBar = s.timeSig.beats;
  recorder = new LiveRecorder(recBeatsPerBar);
  recStartBar = Math.min(s.sel.bar, s.chart.length);
  recTonic = tonicPc(musicKey(s));
  recOriginalLength = s.chart.length;
  recBarsWritten = 0;
  // The device's latency (not for straight-in; see above), and your own
  // timing shift from Settings (negative = move notes earlier).
  recCompensation = (s.countInMode === 'none' ? 0 : audio.outputLatency) - s.timingOffsetMs / 1000;
  s.checkpoint(); // the whole take is one undo step
  // Already holding a chord when you hit Record? It counts from the downbeat.
  const a = analyzeChord(s.chordNotes, musicKey(s));
  if (a) recorder.chordChanged(-1, chordFromAnalysis(a, s.chordNotes, musicKey(s)));
  s.setMode('count-in');
  if (s.countInMode === 'tap') {
    session = 'tapin';
    taps = [];
    s.setBeat(-1, recBeatsPerBar / beatsPerPulse()); // taps still needed
    return;
  }
  session = 'record';
  if (s.countInMode === 'none') {
    // Straight in: the press of Record *is* beat 1 of the first bar.
    // (Starting the clock at index recBeatsPerBar skips the count-in bar.)
    s.setMode('recording');
    clock.startAt(s.bpm, Tone.getContext().currentTime + 0.02, recBeatsPerBar);
    return;
  }
  clock.start(s.bpm);
}

/** Is Record waiting for the player to tap in? */
export const isTappingIn = () => session === 'tapin';

/**
 * One tap of the tap-in. `eventTimeMs` is the input event's timestamp
 * (performance.now() clock), so a slow frame doesn't smear the timing.
 */
export function tapIn(eventTimeMs = performance.now()): void {
  if (session !== 'tapin') return;
  const ctx = Tone.getContext();
  const t = ctx.currentTime - Math.max(0, performance.now() - eventTimeMs) / 1000;
  // A long pause means you're starting over.
  if (taps.length && t - taps[taps.length - 1] > 2.5) taps = [];
  taps.push(t);
  audio.click(ctx.currentTime, taps.length === 1 ? 2 : 0);

  const needed = recBeatsPerBar / beatsPerPulse();
  if (taps.length < needed) {
    store().setBeat(-1, needed - taps.length);
    return;
  }

  // Pulse length: the average gap, ignoring any gap 25% off the median.
  const gaps = taps.slice(1).map((x, i) => x - taps[i]);
  const median = [...gaps].sort((a, b) => a - b)[gaps.length >> 1];
  const steady = gaps.filter((g) => Math.abs(g - median) <= median * 0.25);
  const pulse = steady.reduce((a, b) => a + b, 0) / steady.length;
  const bpm = (60 / pulse) * beatsPerPulse();
  if (!Number.isFinite(bpm) || bpm < 30 || bpm > 300) {
    taps = [];
    store().setBeat(-1, needed);
    store().toast({ kind: 'info', message: 'Those taps were uneven. Tap the beat again, steadily, for one bar.' });
    return;
  }

  // The song's next downbeat comes one pulse after your last tap. Schedule it
  // early by the output latency so the click is *heard* on that beat.
  const downbeat = taps[taps.length - 1] + pulse - audio.outputLatency;
  store().setBpm(bpm);
  store().setBeat(-1, 0);
  session = 'record';
  // Start at index recBeatsPerBar: the tapped bar *was* the count-in.
  clock.startAt(bpm, Math.max(downbeat, ctx.currentTime + 0.01), recBeatsPerBar);
}

export function stop(): void {
  if ((session === 'record' || session === 'tapin') && recorder) finishRecording();
  stopQuietly();
  finish();
}

function finishRecording(): void {
  if (!recorder) return;
  const recBeat =
    session === 'tapin' ? -1 : clock.beatPositionAt(Tone.getContext().currentTime - recCompensation) - recBeatsPerBar;
  if (recBeat >= 0) recorder.finish(recBeat); // notes still held end where you stopped
  if (recBeat < 0 || recBarsWritten === 0) {
    // Stopped during the count-in: nothing was recorded.
    store().undo();
    return;
  }
  // The bar we're in — or the last one the clock already opened, if the
  // latency-adjusted position lands just before its barline.
  const bar = Math.max(Math.floor(recBeat / recBeatsPerBar), recBarsWritten - 1);
  writeTakeBars(bar);
  // Drop the bar in progress if it was a brand-new, empty bar you didn't play in.
  const lastIndex = recStartBar + bar;
  let chart = store().chart;
  if (lastIndex >= recOriginalLength && !recorder.hasChordsIn(bar) && chart[lastIndex] && isEmptyMeasure(chart[lastIndex])) {
    chart = removeMeasure(chart, lastIndex);
    store().setChartSilently(chart);
  }
  const lastWritten = Math.min(lastIndex, chart.length - 1);
  store().select(lastWritten + 1, 0);
  const first = recStartBar + 1;
  const last = lastWritten + 1;
  if (last < first) {
    store().undo();
    return;
  }
  store().toast({
    kind: 'success',
    message: first === last ? `Recorded bar ${first}.` : `Recorded bars ${first}–${last}.`,
    action: { label: 'Undo', run: () => store().undo() },
  });
}

function stopQuietly(): void {
  clock.stop();
  releasePlayback();
  session = 'idle';
}

/**
 * Capture: write the chord you're holding (or just played) into the selected
 * slot, then move on to the next slot / bar. At the end of the chart it
 * appends a new bar.
 */
export function capture(): boolean {
  const s = store();
  const notes = s.chordNotes.length ? s.chordNotes : s.lastChordNotes;
  const a = analyzeChord(notes, musicKey(s));
  if (!a) return false;
  const chord = chordFromAnalysis(a, notes, musicKey(s)); // remembers your voicing
  const { bar, slot } = s.sel;
  if (bar >= s.chart.length) {
    s.editChart((chart) => [...chart, measureOf(chord)], { bar: s.chart.length + 1, slot: 0 });
    return true;
  }
  const m = s.chart[bar];
  const next = slot + 1 < m.slots.length ? { bar, slot: slot + 1 } : { bar: bar + 1, slot: 0 };
  // In the summarised view, a bar inside a repeat stands for every pass of it.
  const bars = counterparts(s.chart, bar, s.summarise);
  s.editChart(
    (chart) => bars.reduce((c, i) => replaceMeasure(c, i, setSlotChord(c[i], slot, chord)), chart),
    next,
  );
  return true;
}

/** Where on the take's grid (beats from the first downbeat) something played at audio time `at` belongs. */
function takePosition(at: number): number {
  return clock.beatPositionAt(at - recCompensation) - recBeatsPerBar;
}

/**
 * Called by the note pipeline for every note that starts/stops sounding, with
 * the time it really happened. While recording, this is the performance.
 */
export function soundHeard(note: number, on: boolean, velocity: number, at: number, source: NoteSource): void {
  if (session !== 'record' || !recorder || source === 'playback') return;
  recorder.soundEvent(takePosition(at), note, velocity, on);
}

/** A key came up while the pedal holds its sound: the score writes the note as ending here. */
export function keyUpHeard(note: number, at: number, source: NoteSource): void {
  if (session !== 'record' || !recorder || source === 'playback') return;
  recorder.keyUp(takePosition(at), note);
}

/**
 * Called by the note pipeline whenever the settled chord changes (empty =
 * hands off). `at` is when the change began — the chord's first key — not
 * when detection finished.
 */
export function chordSettled(notes: number[], at: number): void {
  if (session !== 'record' || !recorder) return;
  const s = store();
  const a = notes.length ? analyzeChord(notes, musicKey(s)) : null;
  if (notes.length && !a) return; // not a chord yet: ignore
  const beat = takePosition(at);
  recorder.chordChanged(beat, a ? chordFromAnalysis(a, notes, musicKey(s)) : null);
  // Show the change straight away in the bar being recorded.
  if (beat >= 0 && recBarsWritten > 0) {
    writeTakeBars(Math.max(recBarsWritten - 1, Math.floor(Math.round(beat) / recBeatsPerBar)));
  }
}

// Follow tempo changes live.
useApp.subscribe((s, prev) => {
  if (s.bpm !== prev.bpm) clock.setBpm(s.bpm);
});
