import { beforeEach, describe, expect, it } from 'vitest';
import { HeldNotes } from './heldNotes';
import { parseMidiMessage } from './messages';

/** A hand-cranked clock: timers only fire when the test calls advance(). */
function fakeTimers() {
  let now = 0;
  let nextId = 1;
  const pending = new Map<number, { at: number; fn: () => void }>();
  return {
    timers: {
      set(fn: () => void, ms: number) {
        const id = nextId++;
        pending.set(id, { at: now + ms, fn });
        return id;
      },
      clear(id: unknown) {
        pending.delete(id as number);
      },
    },
    advance(ms: number) {
      now += ms;
      for (const [id, t] of [...pending].sort((a, b) => a[1].at - b[1].at)) {
        if (t.at <= now) {
          pending.delete(id);
          t.fn();
        }
      }
    },
  };
}

describe('parseMidiMessage', () => {
  it('reads note-on on any channel', () => {
    expect(parseMidiMessage([0x90, 60, 127])).toEqual({ type: 'noteon', note: 60, velocity: 1 });
    expect(parseMidiMessage([0x9f, 64, 100])).toMatchObject({ type: 'noteon', note: 64 });
  });
  it('treats note-on with velocity 0 as note-off', () => {
    expect(parseMidiMessage([0x90, 60, 0])).toEqual({ type: 'noteoff', note: 60 });
  });
  it('reads note-off', () => {
    expect(parseMidiMessage([0x83, 60, 40])).toEqual({ type: 'noteoff', note: 60 });
  });
  it('reads the sustain pedal (CC64)', () => {
    expect(parseMidiMessage([0xb0, 64, 127])).toEqual({ type: 'sustain', down: true });
    expect(parseMidiMessage([0xb0, 64, 0])).toEqual({ type: 'sustain', down: false });
  });
  it('ignores other messages', () => {
    expect(parseMidiMessage([0xb0, 1, 64])).toBeNull(); // mod wheel
    expect(parseMidiMessage([0xe0, 0, 64])).toBeNull(); // pitch bend
    expect(parseMidiMessage([0xf8])).toBeNull(); // clock
  });
});

describe('HeldNotes', () => {
  let clock: ReturnType<typeof fakeTimers>;
  let chords: number[][];
  let sound: string[];
  let held: HeldNotes;

  beforeEach(() => {
    clock = fakeTimers();
    chords = [];
    sound = [];
    held = new HeldNotes(
      {
        onChord: (n) => chords.push(n),
        onSound: (n, on) => sound.push(`${on ? '+' : '-'}${n}`),
      },
      { timers: clock.timers, groupWindowMs: 50, releaseSettleMs: 150 },
    );
  });

  it('groups near-simultaneous note-ons into one chord', () => {
    held.press(60, 'midi');
    clock.advance(10);
    held.press(64, 'midi');
    clock.advance(15);
    held.press(67, 'midi');
    expect(chords).toEqual([]); // still inside the window
    clock.advance(30);
    expect(chords).toEqual([[60, 64, 67]]);
  });

  it('stamps a chord with the time of its first key, not when detection finished', () => {
    const times: number[] = [];
    const h = new HeldNotes({ onChord: (_n, at) => times.push(at) }, { timers: clock.timers });
    h.press(60, 'midi', 0.8, 10.0);
    clock.advance(20);
    h.press(64, 'midi', 0.8, 10.02);
    h.press(67, 'midi', 0.8, 10.03);
    clock.advance(40);
    expect(times).toEqual([10.0]);
  });

  it('passes each sound event its own time and source', () => {
    const events: string[] = [];
    const h = new HeldNotes({ onSound: (n, on, _v, at, src) => events.push(`${on ? '+' : '-'}${n}@${at}:${src}`) }, { timers: clock.timers });
    h.setSustain(true, 1);
    h.press(60, 'midi', 0.8, 2);
    h.release(60, 'midi', 3); // pedal holds it
    h.setSustain(false, 4); // …until here
    expect(events).toEqual(['+60@2:midi', '-60@4:midi']);
  });

  it('sounds notes immediately, without waiting for the window', () => {
    held.press(60, 'midi');
    expect(sound).toEqual(['+60']);
  });

  it('does not let a slow roll extend the window forever', () => {
    held.press(60, 'midi');
    clock.advance(40);
    held.press(64, 'midi');
    clock.advance(10);
    expect(chords).toEqual([[60, 64]]);
    held.press(67, 'midi');
    clock.advance(50);
    expect(chords).toEqual([[60, 64], [60, 64, 67]]);
  });

  it('reports hands-off immediately when everything is released', () => {
    held.press(60, 'midi');
    held.press(64, 'midi');
    clock.advance(50);
    held.release(60, 'midi');
    held.release(64, 'midi');
    expect(chords.at(-1)).toEqual([]);
    expect(sound).toEqual(['+60', '+64', '-60', '-64']);
  });

  it('re-detects after a partial release has settled', () => {
    held.press(60, 'midi');
    held.press(64, 'midi');
    held.press(67, 'midi');
    clock.advance(50);
    held.release(67, 'midi');
    clock.advance(100);
    expect(chords).toHaveLength(1);
    clock.advance(50);
    expect(chords.at(-1)).toEqual([60, 64]);
  });

  describe('sustain pedal', () => {
    it('keeps released notes sounding until the pedal comes up', () => {
      held.setSustain(true);
      held.press(60, 'midi');
      held.release(60, 'midi');
      expect(sound).toEqual(['+60']);
      expect(held.sounding()).toEqual([60]);
      held.setSustain(false);
      expect(sound).toEqual(['+60', '-60']);
      expect(held.sounding()).toEqual([]);
    });

    it('keeps the chord while the pedal holds it', () => {
      held.setSustain(true);
      [60, 64, 67].forEach((n) => held.press(n, 'midi'));
      clock.advance(50);
      [60, 64, 67].forEach((n) => held.release(n, 'midi'));
      clock.advance(500);
      expect(chords).toEqual([[60, 64, 67]]); // no "hands off" while pedalled
    });

    it('a new chord under the pedal replaces the old one for detection', () => {
      held.setSustain(true);
      [60, 64, 67].forEach((n) => held.press(n, 'midi')); // C
      clock.advance(50);
      [60, 64, 67].forEach((n) => held.release(n, 'midi'));
      [65, 69, 72].forEach((n) => held.press(n, 'midi')); // F
      clock.advance(50);
      expect(chords.at(-1)).toEqual([65, 69, 72]);
      // …but the old notes are still ringing.
      expect(held.sounding()).toEqual([60, 64, 65, 67, 69, 72]);
    });

    it('notes sustained within the same gesture still count', () => {
      held.setSustain(true);
      held.press(48, 'midi'); // bass C
      held.press(55, 'midi');
      held.release(48, 'midi'); // move the hand, pedal holds the bass
      held.press(64, 'midi'); // 55 still down, so this is the same gesture
      clock.advance(50);
      expect(chords.at(-1)).toEqual([48, 55, 64]);
    });
  });

  it('tracks sources independently', () => {
    held.press(60, 'midi');
    held.press(60, 'screen');
    held.release(60, 'midi');
    expect(held.sounding()).toEqual([60]);
    held.release(60, 'screen');
    expect(held.sounding()).toEqual([]);
    expect(sound).toEqual(['+60', '-60']);
  });

  it('releaseAll lets go of one source only', () => {
    held.press(60, 'screen');
    held.press(64, 'screen');
    held.press(67, 'midi');
    held.releaseAll('screen');
    expect(held.sounding()).toEqual([67]);
  });
});
