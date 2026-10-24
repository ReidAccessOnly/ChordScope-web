/**
 * A small multisampler built on Tone.js buffer sources.
 *
 * Why not Tone.Sampler? Our samples are ~3 s long. That's plenty for a
 * decaying Rhodes, but an organ or a pad chord held for a bar at slow tempo
 * would simply stop. Tone.Sampler can't loop, so this sampler:
 *
 *  - picks the nearest recorded note and repitches it (playbackRate),
 *  - for sustaining instruments, loops a steady middle section of the sample,
 *    with a crossfade *baked into the buffer* at load time so the loop point
 *    is seamless (no click) using the browser's native looping,
 *  - applies a per-instrument attack/release so note-offs are smooth.
 */
import * as Tone from 'tone';

export type InstrumentId =
  | 'piano'
  | 'rhodes'
  | 'dx'
  | 'clav'
  | 'vibes'
  | 'guitar'
  | 'organ'
  | 'church'
  | 'pad'
  | 'poly'
  | 'strings'
  | 'choir'
  | 'brass';

export interface InstrumentDef {
  id: InstrumentId;
  label: string;
  /** Heading in the Sound picker. */
  group: 'Keys' | 'Organs' | 'Pads & ensembles' | 'Guitar';
  /** Fade-in on note start, seconds. */
  attack: number;
  /** Fade-out after note-off, seconds. */
  release: number;
  /**
   * Level of a single note, as the peak of the instrument's loudest sample
   * after normalising (see `load`). Tuned by meter so a triad on each
   * instrument averages about −11 dBFS at full velocity, with big chords
   * held back by the limiter rather than clipping. Percussive sounds (piano,
   * Rhodes, clav…) sit lower: their attack peaks are much higher than their
   * average and would otherwise be squashed by the limiter.
   */
  gainDb: number;
  /**
   * Loop region (seconds) + crossfade length, for sustaining instruments.
   * Chosen from each sample's loudness over time: after the attack/swell,
   * inside the steady part.
   */
  loop?: { start: number; end: number; crossfade: number };
}

const KEYS = 'Keys' as const;
const ORGANS = 'Organs' as const;
const PADS = 'Pads & ensembles' as const;

export const INSTRUMENTS: readonly InstrumentDef[] = [
  { id: 'piano', label: 'Grand piano', group: KEYS, attack: 0.002, release: 0.4, gainDb: -5 },
  { id: 'rhodes', label: 'Rhodes', group: KEYS, attack: 0.002, release: 0.5, gainDb: -10 },
  { id: 'dx', label: 'Electric piano 2', group: KEYS, attack: 0.002, release: 0.5, gainDb: -7 },
  { id: 'clav', label: 'Clav', group: KEYS, attack: 0.002, release: 0.15, gainDb: -7 },
  { id: 'vibes', label: 'Vibes', group: KEYS, attack: 0.002, release: 1.2, gainDb: -5 },
  { id: 'organ', label: 'Organ', group: ORGANS, attack: 0.012, release: 0.12, gainDb: -3, loop: { start: 0.4, end: 2.4, crossfade: 0.3 } },
  { id: 'church', label: 'Church organ', group: ORGANS, attack: 0.03, release: 0.5, gainDb: -3, loop: { start: 0.6, end: 2.6, crossfade: 0.4 } },
  { id: 'pad', label: 'Warm pad', group: PADS, attack: 0.18, release: 1.6, gainDb: -4, loop: { start: 1.0, end: 2.8, crossfade: 0.5 } },
  { id: 'poly', label: 'Poly synth', group: PADS, attack: 0.05, release: 0.8, gainDb: -7.5, loop: { start: 0.8, end: 2.8, crossfade: 0.5 } },
  { id: 'strings', label: 'Strings', group: PADS, attack: 0.12, release: 0.6, gainDb: -4, loop: { start: 1.2, end: 2.8, crossfade: 0.5 } },
  { id: 'choir', label: 'Choir', group: PADS, attack: 0.15, release: 0.7, gainDb: -2, loop: { start: 0.8, end: 2.8, crossfade: 0.5 } },
  { id: 'brass', label: 'Brass', group: PADS, attack: 0.03, release: 0.25, gainDb: -3, loop: { start: 0.6, end: 2.6, crossfade: 0.3 } },
  { id: 'guitar', label: 'Nylon guitar', group: 'Guitar', attack: 0.002, release: 0.6, gainDb: -6 },
];

/** Recorded notes: C, E♭, G♭, A in octaves 1–7 (see scripts/fetch-assets.mjs). */
const SAMPLE_NAMES = ['C', 'Eb', 'Gb', 'A'];
const SAMPLE_PCS = [0, 3, 6, 9];
const SAMPLE_OCTAVES = [1, 2, 3, 4, 5, 6, 7];

interface Sample {
  midi: number;
  buffer: Tone.ToneAudioBuffer;
}

interface Voice {
  source: Tone.ToneBufferSource;
  gain: Tone.Gain;
}

const MAX_VOICES = 64;

export class Sampler {
  readonly output: Tone.Gain;
  private samples: Sample[] = [];
  private voices = new Map<number, Voice[]>();
  private voiceOrder: Voice[] = [];

  constructor(readonly def: InstrumentDef) {
    this.output = new Tone.Gain(0);
  }

  /** Fetch + decode every sample. Resolves when the instrument can play. */
  async load(baseUrl: string): Promise<void> {
    const jobs: Promise<Sample>[] = [];
    for (const octave of SAMPLE_OCTAVES) {
      SAMPLE_NAMES.forEach((name, i) => {
        const midi = 12 * (octave + 1) + SAMPLE_PCS[i];
        const url = `${baseUrl}samples/${this.def.id}/${name}${octave}.mp3`;
        jobs.push(
          Tone.ToneAudioBuffer.fromUrl(url).then((buffer) => {
            prepareBuffer(buffer.get()!, this.def);
            return { midi, buffer };
          }),
        );
      });
    }
    const loaded = (await Promise.all(jobs)).sort((a, b) => a.midi - b.midi);
    const peakOf = (buffer: Tone.ToneAudioBuffer) => {
      const audio = buffer.get()!;
      let p = 0;
      for (let ch = 0; ch < audio.numberOfChannels; ch++) {
        for (const x of audio.getChannelData(ch)) p = Math.max(p, Math.abs(x));
      }
      return p;
    };
    const peaks = loaded.map((s) => peakOf(s.buffer));
    // A few source files are silent (the Rhodes A7, for one). Drop them so
    // those notes borrow the nearest real sample instead of playing nothing.
    this.samples = loaded.filter((_, i) => peaks[i] > 1e-4);

    // The source samples are recorded very quietly (peaks around −22 dBFS).
    // Normalise the whole instrument by its loudest sample — one gain for
    // every note, so the natural balance between low and high notes stays —
    // then apply the instrument's level.
    const peak = Math.max(0, ...peaks);
    this.output.gain.value = (peak > 0 ? 1 / peak : 1) * Tone.dbToGain(this.def.gainDb);
  }

  get loaded(): boolean {
    return this.samples.length > 0;
  }

  noteOn(midi: number, velocity = 0.8, time: number = Tone.now()): void {
    if (!this.loaded) return;
    // Re-striking a note that's still ringing: let the old one go quickly.
    this.stopVoices(midi, time, 0.04);

    const sample = this.nearestSample(midi);
    const { def } = this;
    const source = new Tone.ToneBufferSource({
      url: sample.buffer,
      playbackRate: Math.pow(2, (midi - sample.midi) / 12),
      fadeIn: def.attack,
      fadeOut: def.release,
      curve: 'exponential',
      loop: Boolean(def.loop),
      loopStart: def.loop?.start ?? 0,
      loopEnd: def.loop?.end ?? 0,
    });
    // Velocity → loudness. Soft notes are quieter but never vanish.
    const gain = new Tone.Gain(0.3 + 0.7 * velocity);
    source.chain(gain, this.output);
    const voice = { source, gain };
    source.onended = () => this.disposeVoice(midi, voice);
    source.start(time);

    const list = this.voices.get(midi) ?? [];
    list.push(voice);
    this.voices.set(midi, list);
    this.voiceOrder.push(voice);
    if (this.voiceOrder.length > MAX_VOICES) {
      const oldest = this.voiceOrder.shift()!;
      oldest.source.fadeOut = 0.03;
      oldest.source.stop(time);
    }
  }

  noteOff(midi: number, time: number = Tone.now()): void {
    this.stopVoices(midi, time);
  }

  allNotesOff(): void {
    for (const midi of [...this.voices.keys()]) this.stopVoices(midi, Tone.now(), 0.05);
  }

  dispose(): void {
    this.allNotesOff();
    this.output.dispose();
  }

  private stopVoices(midi: number, time: number, fade?: number): void {
    const list = this.voices.get(midi);
    if (!list) return;
    for (const v of list) {
      if (fade !== undefined) v.source.fadeOut = fade;
      v.source.stop(time);
    }
    this.voices.delete(midi);
  }

  private disposeVoice(midi: number, voice: Voice): void {
    const list = this.voices.get(midi);
    if (list) {
      const i = list.indexOf(voice);
      if (i >= 0) list.splice(i, 1);
      if (list.length === 0) this.voices.delete(midi);
    }
    const j = this.voiceOrder.indexOf(voice);
    if (j >= 0) this.voiceOrder.splice(j, 1);
    // Defer so Tone finishes its own onended bookkeeping first.
    setTimeout(() => {
      voice.source.dispose();
      voice.gain.dispose();
    }, 0);
  }

  /** Closest recorded note; on a tie, the lower one (pitching up sounds better). */
  private nearestSample(midi: number): Sample {
    let best = this.samples[0];
    for (const s of this.samples) {
      if (Math.abs(s.midi - midi) < Math.abs(best.midi - midi)) best = s;
    }
    return best;
  }
}

/**
 * Edit a decoded buffer in place so it plays well:
 *
 *  - Looping instruments: blend the last `crossfade` seconds before loopEnd
 *    towards the audio just before loopStart (equal-power curve). When the
 *    playhead jumps from loopEnd back to loopStart, the waveform on both
 *    sides of the jump is then the same — a seamless loop.
 *  - Everything: a short fade at the very end, so a note that plays out to
 *    the end of its sample doesn't click off.
 */
function prepareBuffer(buffer: AudioBuffer, def: InstrumentDef): void {
  const sr = buffer.sampleRate;
  for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
    const data = buffer.getChannelData(ch);

    if (def.loop) {
      const start = Math.floor(def.loop.start * sr);
      const end = Math.min(Math.floor(def.loop.end * sr), data.length);
      const xf = Math.min(Math.floor(def.loop.crossfade * sr), start, end - start);
      for (let i = 0; i < xf; i++) {
        const t = i / xf;
        const a = end - xf + i; // tail of the loop, fading out
        const b = start - xf + i; // audio leading into loopStart, fading in
        data[a] = data[a] * Math.cos((t * Math.PI) / 2) + data[b] * Math.sin((t * Math.PI) / 2);
      }
    }

    const tail = Math.min(Math.floor(0.08 * sr), data.length);
    for (let i = 0; i < tail; i++) data[data.length - 1 - i] *= i / tail;
  }
}
