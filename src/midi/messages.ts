/**
 * Decoding raw MIDI bytes.
 *
 * A MIDI keyboard talks in tiny messages of 1–3 bytes. The first byte is the
 * *status* byte: its top 4 bits say what kind of message it is, its bottom 4
 * bits say which of the 16 channels it's on. The following *data* bytes are
 * always 0–127.
 *
 *   status   data1         data2           meaning
 *   0x9n     note 0–127    velocity 1–127  note on  (key pressed)
 *   0x9n     note          0               note off (yes, really — "running
 *                                          status" keyboards send note-on
 *                                          with velocity 0 instead of 0x8n)
 *   0x8n     note          release vel.    note off (key released)
 *   0xBn     controller    value           control change; controller 64 is
 *                                          the sustain pedal (value ≥ 64 = down)
 *
 * We ignore channels (any channel counts) and every other message type
 * (pitch bend, aftertouch, clock, sysex…) — ChordScope only cares which keys
 * are down and whether the pedal is held.
 */

export type MidiEvent =
  | { type: 'noteon'; note: number; velocity: number }
  | { type: 'noteoff'; note: number }
  | { type: 'sustain'; down: boolean };

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;
const CC_SUSTAIN = 64;

/**
 * Turn one Web MIDI message into a ChordScope event, or null if it's
 * something we don't care about.
 */
export function parseMidiMessage(data: ArrayLike<number>): MidiEvent | null {
  if (data.length < 3) return null; // every message we handle has 3 bytes
  const kind = data[0] & 0xf0; // strip the channel
  const d1 = data[1];
  const d2 = data[2];

  switch (kind) {
    case NOTE_ON:
      // velocity 0 means "note off" by convention
      return d2 === 0 ? { type: 'noteoff', note: d1 } : { type: 'noteon', note: d1, velocity: d2 / 127 };
    case NOTE_OFF:
      return { type: 'noteoff', note: d1 };
    case CONTROL_CHANGE:
      // Half-pedalling sends values in between; treat the upper half as "down".
      return d1 === CC_SUSTAIN ? { type: 'sustain', down: d2 >= 64 } : null;
    default:
      return null;
  }
}
