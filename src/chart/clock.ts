/**
 * A sample-accurate beat clock.
 *
 * JavaScript timers are sloppy (they can fire tens of ms late), but the Web
 * Audio clock is exact. So we use the classic "lookahead" pattern: a timer
 * wakes up every 25 ms and schedules any beats that fall in the next 120 ms at
 * their *exact* audio time. Sounds land precisely; only the visual beat
 * indicator is subject to timer jitter, which the eye doesn't notice.
 */
import * as Tone from 'tone';

export type BeatCallback = (beatIndex: number, audioTime: number) => void;

const LOOKAHEAD = 0.12; // seconds
const INTERVAL = 25; // ms

export class BeatClock {
  private timer: ReturnType<typeof setInterval> | null = null;
  private nextIndex = 0;
  private nextTime = 0;
  private spb = 0.5; // seconds per beat

  constructor(private readonly onBeat: BeatCallback) {}

  get running(): boolean {
    return this.timer !== null;
  }

  /** Start at beat 0, a moment from now. */
  start(bpm: number): void {
    this.startAt(bpm, Tone.getContext().currentTime + 0.08, 0);
  }

  /**
   * Start with beat `index` landing exactly at audio time `time` — used to
   * lock onto a beat the player tapped in. `bpm` may be fractional.
   */
  startAt(bpm: number, time: number, index: number): void {
    this.stop();
    this.spb = 60 / bpm;
    this.nextIndex = index;
    this.nextTime = time;
    this.timer = setInterval(() => this.tick(), INTERVAL);
    this.tick();
  }

  /** Change tempo from the next beat on, without a hiccup. */
  setBpm(bpm: number): void {
    this.spb = 60 / bpm;
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * Where are we in beats (fractional) at a given audio time?
   * Measured from the last scheduled beat, so it's exact at constant tempo.
   */
  beatPositionAt(audioTime: number): number {
    const lastIndex = this.nextIndex - 1;
    const lastTime = this.nextTime - this.spb;
    return lastIndex + (audioTime - lastTime) / this.spb;
  }

  /** Audio time at which a given beat index starts (for already-anchored beats). */
  timeOfBeat(beatIndex: number): number {
    return this.nextTime + (beatIndex - this.nextIndex) * this.spb;
  }

  get secondsPerBeat(): number {
    return this.spb;
  }

  private tick(): void {
    const horizon = Tone.getContext().currentTime + LOOKAHEAD;
    while (this.running && this.nextTime < horizon) {
      const index = this.nextIndex;
      const time = this.nextTime;
      this.nextIndex += 1;
      this.nextTime += this.spb;
      this.onBeat(index, time); // may call stop()
    }
  }
}
