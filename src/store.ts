/**
 * App state. Settings and the chart persist to localStorage (so a refresh
 * never loses work); everything to do with what's under your hands right now
 * is runtime-only.
 */
import { useMemo } from 'react';
import { create } from 'zustand';
import { createJSONStorage, persist, type StateStorage } from 'zustand/middleware';
import type { InstrumentId } from './audio/sampler';
import type { ScoreGrid } from './score/quantize';
import { DEFAULT_TIME_SIG, type Measure, type TimeSig, fitToTimeSig, migrateMeasure } from './chart/model';
import { type MusicKey, type NumberingStyle, type Tonic, pcOf, tonicNamed } from './theory/keys';
import type { ScaleId } from './theory/scales';

export type TransportMode = 'idle' | 'metronome' | 'playing' | 'count-in' | 'recording';
/**
 * How Record starts: a one-bar click count-in, tapping along with the music,
 * or straight in (recording starts on beat 1 the moment you press Record).
 */
export type CountInMode = 'click' | 'tap' | 'none';
/** What Play plays: the piano score (what you recorded, as written), or the chart's chords. */
export type PlaybackSource = 'score' | 'chart';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  message: string;
  link?: { href: string; label: string };
  action?: { label: string; run: () => void };
}

/**
 * What's selected in the chart: a bar and a slot within it. `bar` may equal
 * chart.length, meaning "the end" — capturing or recording there appends.
 */
export interface Selection {
  bar: number;
  slot: number;
}

/** What chart chords show: letters ("G7/B") with numbers under them, numbers only, or letters only. */
export type ChartShows = 'both' | 'numbers' | 'letters';

interface PersistedState {
  /** The key's tonic ("A"); the scale is separate. */
  key: Tonic;
  scale: ScaleId;
  /** How minor keys and modes are numbered (see NumberingStyle). */
  numbering: NumberingStyle;
  /** Mark the scale's notes on the keyboard. */
  showScale: boolean;
  bpm: number;
  timeSig: TimeSig;
  /** Master volume, 0–1. */
  volume: number;
  instrument: InstrumentId;
  metronome: boolean;
  countInMode: CountInMode;
  playbackSource: PlaybackSource;
  /** Show repeated bars as ‖: … :‖ ×N (display only). */
  summarise: boolean;
  /** How a bar that's the same as the one before is shown: % or the number again. */
  simileStyle: 'percent' | 'number';
  /** Show push marks (^) on the chart. */
  showPushes: boolean;
  /** Show the beat dots under each bar. */
  showBeatDots: boolean;
  /** What each chart chord shows: its letter name, its Nashville number, or both (letters on top). */
  chartShows: ChartShows;
  /** Which view of the song is showing: the chord chart or the piano score. */
  chartView: 'chart' | 'score';
  /** Which page is showing: the player (circle of fifths) or the chart. */
  page: 'play' | 'chart';
  /** Show the notes on a grand staff beside the circle. */
  showStaff: boolean;
  /** The shortest note the piano score writes (and plays): 16th or 8th notes. */
  scoreGrid: ScoreGrid;
  /** What goes in the PDF: the chord chart, the piano score, or both. */
  exportParts: { chart: boolean; score: boolean };
  /** Reverb amount, 0–1. */
  reverb: number;
  /** Metronome click level, 0–1. */
  clickLevel: number;
  /**
   * Shift recorded notes by this many ms: negative = earlier (use it if
   * recordings land after the beat), positive = later.
   */
  timingOffsetMs: number;
  /** The first-run welcome card has been dismissed. */
  welcomeSeen: boolean;
  /** Let go of computer-keyboard notes when the window loses focus. */
  releaseOnBlur: boolean;
  chart: Measure[];
  title: string;
  arranger: string;
  useDriveFolder: boolean;
}

interface RuntimeState {
  /** Every note sounding right now (lights the keyboard). */
  sounding: number[];
  /** Notes forming the current chord, updated instantly (drives the staff). */
  liveNotes: number[];
  /** Notes forming the current chord, settled/grouped (drives detection). Empty = hands off. */
  chordNotes: number[];
  /** The last non-empty chord, kept on screen after you let go. */
  lastChordNotes: number[];
  sel: Selection;
  /** The other end of a shift-click range selection (a bar index), or null. */
  selEnd: number | null;
  mode: TransportMode;
  /** Beat within the bar while the clock runs, else -1. */
  beat: number;
  /** Count-in beats remaining during a record count-in. */
  countIn: number;
  /** Undo / redo stacks of whole-chart snapshots. */
  past: Measure[][];
  future: Measure[][];
  toasts: Toast[];
  exportOpen: boolean;
  /** Which full-screen panel is open. */
  panel: 'settings' | 'help' | null;
}

interface Actions {
  setKey(key: Tonic): void;
  /** Change the scale, keeping the tonic (respelled for the scale: D♭ → C♯ for minor). */
  setScale(scale: ScaleId): void;
  setBpm(bpm: number): void;
  setTimeSig(t: TimeSig): void;
  setInstrument(id: InstrumentId): void;
  setVolume(volume: number): void;
  setMetronome(on: boolean): void;
  setCountInMode(mode: CountInMode): void;
  setPlaybackSource(source: PlaybackSource): void;
  setSummarise(on: boolean): void;
  setSettings(
    patch: Partial<
      Pick<
        PersistedState,
        'simileStyle' | 'showPushes' | 'showBeatDots' | 'chartShows' | 'chartView' | 'page' | 'showStaff' | 'scoreGrid' | 'exportParts' | 'reverb' | 'clickLevel' | 'timingOffsetMs' | 'welcomeSeen' | 'numbering' | 'showScale'
      >
    >,
  ): void;
  /** Extend the selection to a range of bars (shift-click). */
  selectRange(endBar: number): void;
  setReleaseOnBlur(on: boolean): void;
  setHeld(sounding: number[], liveNotes: number[]): void;
  setChord(chordNotes: number[]): void;
  select(bar: number, slot?: number): void;
  /** Change the chart as one undoable step. */
  editChart(fn: (chart: Measure[]) => Measure[], sel?: Selection): void;
  /** Save an undo point now (live recording, which then edits silently). */
  checkpoint(): void;
  /** Change the chart without an undo step (after checkpoint()). */
  setChartSilently(chart: Measure[]): void;
  undo(): void;
  redo(): void;
  clearChart(): void;
  setMode(mode: TransportMode): void;
  setBeat(beat: number, countIn?: number): void;
  setMeta(meta: Partial<Pick<PersistedState, 'title' | 'arranger' | 'useDriveFolder'>>): void;
  setExportOpen(open: boolean): void;
  setPanel(panel: 'settings' | 'help' | null): void;
  toast(t: Omit<Toast, 'id'>, ms?: number): void;
  dismissToast(id: number): void;
}

export type AppState = PersistedState & RuntimeState & Actions;

export const MIN_BPM = 30;
export const MAX_BPM = 300;
export const clampBpm = (bpm: number) => Math.round(Math.min(MAX_BPM, Math.max(MIN_BPM, bpm)));
const HISTORY_LIMIT = 100;

/** localStorage that never throws (private windows, blocked storage, quotas). */
const safeStorage: StateStorage = {
  getItem(name) {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name, value) {
    try {
      localStorage.setItem(name, value);
    } catch {
      /* storage unavailable — keep working in memory */
    }
  },
  removeItem(name) {
    try {
      localStorage.removeItem(name);
    } catch {
      /* ignore */
    }
  },
};

/** Keep a selection pointing at something that exists. */
function clampSel(sel: Selection, chart: Measure[]): Selection {
  const bar = Math.max(0, Math.min(sel.bar, chart.length));
  const slots = chart[bar]?.slots.length ?? 1;
  return { bar, slot: Math.max(0, Math.min(sel.slot, slots - 1)) };
}

let toastId = 0;

export const useApp = create<AppState>()(
  persist(
    (set, get) => ({
      key: 'C',
      scale: 'major',
      numbering: 'scale',
      showScale: true,
      bpm: 92,
      timeSig: DEFAULT_TIME_SIG,
      volume: 1,
      instrument: 'rhodes',
      metronome: false,
      countInMode: 'click',
      playbackSource: 'score',
      summarise: true,
      simileStyle: 'percent',
      showPushes: true,
      showBeatDots: true,
      chartShows: 'both',
      chartView: 'chart',
      page: 'play',
      showStaff: false,
      scoreGrid: 16,
      exportParts: { chart: true, score: true },
      reverb: 0.26,
      clickLevel: 0.7,
      timingOffsetMs: 0,
      welcomeSeen: false,
      releaseOnBlur: false,
      chart: [],
      title: '',
      arranger: '',
      useDriveFolder: true,

      sounding: [],
      liveNotes: [],
      chordNotes: [],
      lastChordNotes: [],
      sel: { bar: 0, slot: 0 },
      selEnd: null,
      mode: 'idle',
      beat: -1,
      countIn: 0,
      past: [],
      future: [],
      toasts: [],
      exportOpen: false,
      panel: null,

      setKey: (key) => set({ key }),
      setScale: (scale) => set((s) => ({ scale, key: tonicNamed(pcOf(s.key), scale) })),
      setBpm: (bpm) => set({ bpm: clampBpm(bpm) }),
      setTimeSig: (timeSig) => {
        const fitted = fitToTimeSig(get().chart, timeSig.beats);
        if (fitted.some((m, i) => m !== get().chart[i])) get().editChart(() => fitted);
        set({ timeSig });
      },
      setInstrument: (instrument) => set({ instrument }),
      setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),
      setMetronome: (metronome) => set({ metronome }),
      setReleaseOnBlur: (releaseOnBlur) => set({ releaseOnBlur }),
      setCountInMode: (countInMode) => set({ countInMode }),
      setPlaybackSource: (playbackSource) => set({ playbackSource }),
      setSummarise: (summarise) => set({ summarise }),
      setSettings: (patch) => set(patch),
      selectRange: (endBar) =>
        set((s) => {
          const end = Math.max(0, Math.min(endBar, s.chart.length - 1));
          return { selEnd: end === s.sel.bar ? null : end };
        }),
      setHeld: (sounding, liveNotes) => set({ sounding, liveNotes }),
      setChord: (chordNotes) =>
        set(chordNotes.length ? { chordNotes, lastChordNotes: chordNotes } : { chordNotes }),

      select: (bar, slot = 0) => set((s) => ({ sel: clampSel({ bar, slot }, s.chart), selEnd: null })),

      editChart: (fn, sel) =>
        set((s) => {
          const chart = fn(s.chart);
          if (chart === s.chart) return {};
          return {
            chart,
            past: [...s.past, s.chart].slice(-HISTORY_LIMIT),
            future: [],
            sel: clampSel(sel ?? s.sel, chart),
            // A new selection replaces any range; bars may have moved under the old one.
            selEnd: sel || s.selEnd === null || s.selEnd >= chart.length ? null : s.selEnd,
          };
        }),
      checkpoint: () => set((s) => ({ past: [...s.past, s.chart].slice(-HISTORY_LIMIT), future: [] })),
      setChartSilently: (chart) => set((s) => ({ chart, sel: clampSel(s.sel, chart) })),
      undo: () =>
        set((s) => {
          const prev = s.past[s.past.length - 1];
          if (!prev) return {};
          return { chart: prev, past: s.past.slice(0, -1), future: [s.chart, ...s.future], sel: clampSel(s.sel, prev), selEnd: null };
        }),
      redo: () =>
        set((s) => {
          const next = s.future[0];
          if (!next) return {};
          return { chart: next, past: [...s.past, s.chart], future: s.future.slice(1), sel: clampSel(s.sel, next), selEnd: null };
        }),
      clearChart: () => get().editChart(() => [], { bar: 0, slot: 0 }),

      setMode: (mode) => set({ mode }),
      setBeat: (beat, countIn = 0) => set({ beat, countIn }),
      setMeta: (meta) => set(meta),
      setExportOpen: (exportOpen) => set({ exportOpen }),
      setPanel: (panel) => set({ panel }),
      toast: (t, ms = 5000) => {
        const id = ++toastId;
        set((s) => ({ toasts: [...s.toasts, { ...t, id }] }));
        if (ms > 0) setTimeout(() => get().dismissToast(id), ms);
      },
      dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
    }),
    {
      name: 'chordscope:v1',
      // v2: volume back to full once (older saves kept a low default).
      // v3: bars hold slots + sections; time signature added.
      // v4: Play plays the piano score ('performance' → 'score').
      version: 4,
      migrate: (persisted, version) => {
        const s = { ...((persisted ?? {}) as Record<string, unknown>) };
        if (version < 2) s.volume = 1;
        if (version < 3) {
          s.chart = Array.isArray(s.chart) ? s.chart.map(migrateMeasure) : [];
          s.timeSig = DEFAULT_TIME_SIG;
          delete s.recordMode;
        }
        if (version < 4 && s.playbackSource === 'performance') s.playbackSource = 'score';
        return s as unknown as PersistedState;
      },
      storage: createJSONStorage(() => safeStorage),
      partialize: (s): PersistedState => ({
        key: s.key,
        scale: s.scale,
        numbering: s.numbering,
        showScale: s.showScale,
        bpm: s.bpm,
        timeSig: s.timeSig,
        volume: s.volume,
        instrument: s.instrument,
        metronome: s.metronome,
        releaseOnBlur: s.releaseOnBlur,
        countInMode: s.countInMode,
        playbackSource: s.playbackSource,
        summarise: s.summarise,
        simileStyle: s.simileStyle,
        showPushes: s.showPushes,
        showBeatDots: s.showBeatDots,
        chartShows: s.chartShows,
        chartView: s.chartView,
        page: s.page,
        showStaff: s.showStaff,
        scoreGrid: s.scoreGrid,
        exportParts: s.exportParts,
        reverb: s.reverb,
        clickLevel: s.clickLevel,
        timingOffsetMs: s.timingOffsetMs,
        welcomeSeen: s.welcomeSeen,
        chart: s.chart,
        title: s.title,
        arranger: s.arranger,
        useDriveFolder: s.useDriveFolder,
      }),
    },
  ),
);

/** The full key — tonic, scale and numbering style — from store state. */
export function musicKey(s: Pick<AppState, 'key' | 'scale' | 'numbering'>): MusicKey {
  return { tonic: s.key, scale: s.scale, numbering: s.numbering };
}

/** The current key as one stable object (changes only when the key does). */
export function useMusicKey(): MusicKey {
  const tonic = useApp((s) => s.key);
  const scale = useApp((s) => s.scale);
  const numbering = useApp((s) => s.numbering);
  return useMemo(() => ({ tonic, scale, numbering }), [tonic, scale, numbering]);
}
