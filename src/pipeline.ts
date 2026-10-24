/**
 * The note pipeline: one HeldNotes instance that every input feeds, fanned
 * out to the places that care.
 *
 *   MIDI keyboard ─┐
 *   screen keys   ─┤
 *   computer keys ─┼─► HeldNotes ─┬─ onSound ──────► audio engine + performance recorder
 *   playback      ─┘              ├─ onHeldChange ─► store (keyboard lights, staff)
 *                                 └─ onChord ──────► store (detection) + chart recorder
 *
 * Every event carries `at`, the audio-clock time it really happened, so a
 * recording can put it exactly where you played it.
 */
import { audio } from './audio/engine';
import { attachHeld, chordSettled, keyUpHeard, soundHeard } from './chart/transport';
import { HeldNotes } from './midi/heldNotes';
import { useApp } from './store';

export const held = new HeldNotes(
  {
    onSound(note, on, velocity, at, source) {
      // Recorded playback is already scheduled sample-accurately by the
      // transport; it only comes through here to light the keys.
      if (source !== 'playback') {
        if (on) audio.noteOn(note, velocity);
        else audio.noteOff(note);
      }
      soundHeard(note, on, velocity, at, source);
    },
    onKeyUp(note, at, source) {
      keyUpHeard(note, at, source);
    },
    onHeldChange(sounding, chordNotes) {
      useApp.getState().setHeld(sounding, chordNotes);
    },
    onChord(chordNotes, at) {
      useApp.getState().setChord(chordNotes);
      chordSettled(chordNotes, at);
    },
  },
  { now: () => audio.now() },
);

attachHeld(held);

/** An input event's timestamp (ms, performance clock) → audio-clock seconds. */
export const eventTime = (eventTimeMs: number) => audio.timeFromEvent(eventTimeMs);
