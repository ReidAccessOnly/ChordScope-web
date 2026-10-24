/**
 * The audio engine: one shared instance for the whole app.
 *
 *   Sampler (Rhodes | Organ | Warm pad)
 *      └─► bus ─► Reverb ─► Compressor ─► +0.5 dB ─► Limiter ─► Soft clip ─► master volume ─► speakers
 *   Metronome click ──────────────────────────────────────┘ (dry, straight to the limiter)
 *
 * The reverb makes held chords bloom. The compressor evens out big chords vs
 * single notes, and the +0.5 dB after it makes up for that, so everything
 * sits loud. The limiter holds big chords under −3 dBFS; its attack (5 ms)
 * and release (200 ms) are slow on purpose — a faster limiter (Tone.Limiter
 * releases in 10 ms) rides the waveform itself and sounds crunchy. The soft clipper at the very
 * end is only an emergency backstop for the odd few-millisecond overshoot;
 * in normal playing it never engages.
 *
 * Browsers only let audio start after a user gesture (click / key press).
 * MIDI messages don't count, so the UI calls `unlock()` on the first click or
 * key press anywhere, and shows a hint until then.
 */
import * as Tone from 'tone';
import { INSTRUMENTS, type InstrumentId, Sampler } from './sampler';

export { INSTRUMENTS, type InstrumentId };

type Listener = () => void;

class AudioEngine {
  private samplers = new Map<InstrumentId, Sampler>();
  private loading = new Map<InstrumentId, Promise<Sampler>>();
  private current: InstrumentId = 'rhodes';
  private bus: Tone.Gain | null = null;
  private limiter: Tone.Compressor | null = null;
  private reverb: Tone.Reverb | null = null;
  private reverbWet = 0.26;
  private clickGain = 0.7;
  private clickSynth: Tone.Synth | null = null;
  private listeners = new Set<Listener>();
  private _loadingInstrument: InstrumentId | null = null;
  private _error: string | null = null;

  /** Has the browser let us start audio yet? */
  get unlocked(): boolean {
    return Tone.getContext().state === 'running';
  }

  /**
   * True from the first click/key press until the audio is actually running.
   * Starting takes a moment, and the key you pressed to start it is usually
   * also the first note — so notes in that window are held in `queued` and
   * played the instant the audio is running, instead of being lost. (Notes
   * scheduled on a still-suspended audio clock don't survive the resume.)
   * Before any click at all, notes are dropped: otherwise a MIDI keyboard
   * played on a silent page would bank up every note and blast them later.
   */
  private starting = false;
  private queued = new Map<number, { velocity: number; released: boolean }>();
  /** A note arrived (e.g. from a MIDI keyboard) while the browser still had sound blocked. */
  private _blockedNote = false;
  get blockedNote(): boolean {
    return this._blockedNote && !this.unlocked;
  }
  private get canPlay(): boolean {
    return this.unlocked || this.starting;
  }
  get loadingInstrument(): InstrumentId | null {
    return this._loadingInstrument;
  }
  get error(): string | null {
    return this._error;
  }
  get instrument(): InstrumentId {
    return this.current;
  }

  /** Subscribe to unlock/loading/error changes. Returns an unsubscribe function. */
  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private notify() {
    this.listeners.forEach((fn) => fn());
  }

  /** Call from a user gesture. Safe to call repeatedly. */
  async unlock(): Promise<void> {
    if (this.unlocked) return;
    this.starting = true;
    this.ensureGraph();
    try {
      await Tone.start();
    } finally {
      this.starting = false;
    }
    // Play whatever was pressed while the audio was starting.
    const now = Tone.now();
    this.queued.forEach(({ velocity, released }, midi) => {
      this.samplers.get(this.current)?.noteOn(midi, velocity, now);
      if (released) this.samplers.forEach((s) => s.noteOff(midi, now + 0.25));
    });
    this.queued.clear();
    this.ensureGraph();
    this.notify();
  }

  /** Build the master chain once. */
  private ensureGraph(): Tone.Gain {
    if (this.bus) return this.bus;
    const clipper = new Tone.WaveShaper(softClip, 4096).toDestination();
    clipper.oversample = '4x';
    const halve = new Tone.Gain(0.5).connect(clipper);
    // Attack 5 ms, not 1 ms: Chrome's compressor bends the waveform itself
    // when it clamps faster than one cycle of a low note, and a hard Rhodes
    // strike in the bass made that audible. The soft clipper covers the
    // brief overshoot a slower attack lets through.
    const limiter = new Tone.Compressor({ threshold: -3, ratio: 20, knee: 3, attack: 0.005, release: 0.2 }).connect(halve);
    this.limiter = limiter;
    const compressor = new Tone.Compressor({ threshold: -20, ratio: 2.5, knee: 10, attack: 0.01, release: 0.25 });
    const makeup = new Tone.Gain(Tone.dbToGain(0.5));
    const reverb = new Tone.Reverb({ decay: 2.6, preDelay: 0.02, wet: this.reverbWet });
    this.reverb = reverb;
    this.bus = new Tone.Gain(1);
    this.bus.chain(reverb, compressor, makeup, limiter);

    this.clickSynth = new Tone.Synth({
      oscillator: { type: 'triangle' },
      envelope: { attack: 0.001, decay: 0.045, sustain: 0, release: 0.02 },
      volume: -8,
    }).connect(limiter);
    return this.bus;
  }

  /** Switch instrument, loading its samples on first use. */
  async setInstrument(id: InstrumentId): Promise<void> {
    const previous = this.samplers.get(this.current);
    this.current = id;
    if (previous && previous.def.id !== id) previous.allNotesOff();
    try {
      await this.load(id);
    } catch {
      // error already recorded by load()
    }
  }

  /** Load (or return the cached) sampler for an instrument. */
  private load(id: InstrumentId): Promise<Sampler> {
    const ready = this.samplers.get(id);
    if (ready) return Promise.resolve(ready);
    const pending = this.loading.get(id);
    if (pending) return pending;

    const def = INSTRUMENTS.find((i) => i.id === id)!;
    const sampler = new Sampler(def);
    this._loadingInstrument = id;
    this._error = null;
    this.notify();

    const p = sampler
      .load(import.meta.env.BASE_URL)
      .then(() => {
        sampler.output.connect(this.ensureGraph());
        this.samplers.set(id, sampler);
        return sampler;
      })
      .catch((err) => {
        this._error = `Couldn't load the ${def.label} samples. Check that the app's files are all there (run \`npm run fetch-assets\`), then pick the sound again.`;
        throw err;
      })
      .finally(() => {
        this.loading.delete(id);
        if (this._loadingInstrument === id) this._loadingInstrument = null;
        this.notify();
      });
    this.loading.set(id, p);
    return p;
  }

  noteOn(midi: number, velocity = 0.8, time?: number): void {
    if (!this.canPlay) {
      // Browsers keep a page silent until you click or press a key on it —
      // and MIDI doesn't count. Tell the UI, so it can ask for that one click.
      if (!this._blockedNote) {
        this._blockedNote = true;
        this.notify();
      }
      return;
    }
    if (!this.unlocked) {
      this.queued.set(midi, { velocity, released: false }); // audio still starting
      return;
    }
    this.samplers.get(this.current)?.noteOn(midi, velocity, time);
  }

  noteOff(midi: number, time?: number): void {
    const q = this.queued.get(midi);
    if (q) q.released = true; // let go before the audio even started: still play it, briefly
    // Send to every loaded sampler: a note started on the Rhodes must still
    // stop if you switched to the organ while holding it.
    this.samplers.forEach((s) => s.noteOff(midi, time));
  }

  allNotesOff(): void {
    this.samplers.forEach((s) => s.allNotesOff());
  }

  /**
   * Master volume, 0–1, applied at the very end of the chain (after the
   * limiter). The slider is squared on the way to gain so it feels even:
   * halfway is about −12 dB rather than a barely-noticeable −6 dB.
   */
  setVolume(level: number): void {
    const dest = Tone.getDestination();
    const v = Math.min(1, Math.max(0, level));
    dest.mute = v === 0;
    if (v > 0) dest.volume.rampTo(Tone.gainToDb(v * v), 0.05);
  }

  /** The audio clock, in seconds. Every recorded time uses this clock. */
  now(): number {
    return Tone.getContext().currentTime;
  }

  /**
   * Convert an input event's timestamp (event.timeStamp / MIDIMessageEvent
   * .timeStamp — milliseconds on the performance.now() clock) to the audio
   * clock. Using the event's own time instead of "now" means a busy frame or
   * a slow re-render can't blur when you actually played the note.
   */
  timeFromEvent(eventTimeMs: number): number {
    const age = Math.max(0, performance.now() - eventTimeMs) / 1000;
    return Tone.getContext().currentTime - age;
  }

  /**
   * How long after we schedule a sound it actually comes out of the speakers,
   * in seconds: the browser's buffer plus the device (Bluetooth headphones
   * can add 150–250 ms). Used to line recorded chords up with what you heard.
   */
  get outputLatency(): number {
    const ctx = Tone.getContext().rawContext as AudioContext;
    return (ctx.baseLatency || 0) + (ctx.outputLatency || 0);
  }

  /** Reverb amount, 0 (dry) – 1 (all reverb). */
  setReverb(wet: number): void {
    this.reverbWet = Math.min(1, Math.max(0, wet));
    this.reverb?.wet.rampTo(this.reverbWet, 0.1);
  }

  /** Metronome click level, 0–1. */
  setClickLevel(level: number): void {
    this.clickGain = Math.min(1, Math.max(0, level));
  }

  /** How hard the limiter is working right now, in dB (0 = not at all). */
  get limiterReduction(): number {
    return this.limiter ? -this.limiter.reduction : 0;
  }

  /**
   * Metronome tick at an exact audio time. Level 2 = downbeat (highest),
   * 1 = a main pulse in compound time (6/8, 12/8), 0 = any other beat.
   */
  click(time: number, level: 0 | 1 | 2): void {
    if (!this.canPlay) return;
    this.ensureGraph();
    const [note, velocity] = level === 2 ? ['C6', 1] : level === 1 ? ['A5', 0.8] : ['G5', 0.6];
    if (this.clickGain <= 0) return;
    this.clickSynth?.triggerAttackRelease(note, 0.03, time, velocity * this.clickGain);
  }
}

export const audio = new AudioEngine();

/**
 * Soft-clip curve: a straight line (no effect at all) up to 90% of full
 * scale, then a smooth bend that approaches — but never passes — full scale.
 * A WaveShaper only reads inputs between −1 and 1, so the signal is halved
 * before it and this curve is written for double values: overs of up to
 * +6 dB get rounded off instead of hard-clipped.
 */
function softClip(halved: number): number {
  const x = halved * 2;
  const knee = 0.9;
  const a = Math.abs(x);
  return a <= knee ? x : Math.sign(x) * (knee + (1 - knee) * Math.tanh((a - knee) / (1 - knee)));
}
