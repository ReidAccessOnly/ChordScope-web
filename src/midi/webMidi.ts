/**
 * Web MIDI plumbing: permission, device list, and wiring a device's messages
 * into a HeldNotes instance.
 *
 * How the browser side works:
 *
 *   navigator.requestMIDIAccess()          → asks permission (Chrome shows a prompt)
 *     └─ MIDIAccess
 *          ├─ .inputs   Map<id, MIDIInput>  — one entry per connected keyboard/port
 *          └─ .onstatechange                — fires when a device is plugged/unplugged
 *
 *   MIDIInput.onmidimessage = (e) => e.data  — a Uint8Array like [0x90, 60, 100]
 *
 * Web MIDI exists in Chrome, Edge and Opera (and other Chromium browsers).
 * Safari and Firefox don't ship it (Firefox has it behind an add-on flow that
 * isn't practical here), so we detect support up front and tell the user.
 * It also requires a secure context (https:// or http://localhost).
 */
import type { HeldNotes } from './heldNotes';
import { parseMidiMessage } from './messages';

export type MidiSupport = 'supported' | 'unsupported-browser' | 'insecure-context';

export function midiSupport(): MidiSupport {
  if (typeof window !== 'undefined' && !window.isSecureContext) return 'insecure-context';
  if (typeof navigator === 'undefined' || typeof navigator.requestMIDIAccess !== 'function') {
    return 'unsupported-browser';
  }
  return 'supported';
}

export interface MidiDevice {
  id: string;
  name: string;
}

/** Ask for MIDI access. Rejects if the user blocks the permission prompt. */
export function requestMidiAccess(): Promise<MIDIAccess> {
  // sysex: false — we only need notes and the pedal, and sysex triggers a
  // scarier permission prompt.
  return navigator.requestMIDIAccess({ sysex: false });
}

/** Connected input devices, in a stable order. */
export function listInputs(access: MIDIAccess): MidiDevice[] {
  const out: MidiDevice[] = [];
  access.inputs.forEach((input) => {
    if (input.state === 'connected') out.push({ id: input.id, name: input.name || 'MIDI keyboard' });
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Route MIDI from one device (or every device, with `deviceId = 'all'`) into
 * `held`. Returns a function that disconnects everything again.
 *
 * Devices plugged in later are picked up automatically when listening to
 * 'all'. When a device goes away, anything it was holding is released so no
 * note gets stuck on.
 */
export function connectMidi(
  access: MIDIAccess,
  deviceId: string | 'all',
  held: HeldNotes,
  onDevicesChanged: (devices: MidiDevice[]) => void,
  toTime?: (eventTimeMs: number) => number,
): () => void {
  const handleMessage = (e: MIDIMessageEvent) => {
    if (!e.data) return;
    const ev = parseMidiMessage(e.data);
    if (!ev) return;
    // Each MIDI message is stamped with when it arrived at the computer —
    // more precise than "whenever this handler got to run".
    const at = toTime && e.timeStamp ? toTime(e.timeStamp) : undefined;
    switch (ev.type) {
      case 'noteon':
        held.press(ev.note, 'midi', ev.velocity, at);
        break;
      case 'noteoff':
        held.release(ev.note, 'midi', at);
        break;
      case 'sustain':
        held.setSustain(ev.down, at);
        break;
    }
  };

  const attach = () => {
    access.inputs.forEach((input) => {
      const wanted = deviceId === 'all' || input.id === deviceId;
      input.onmidimessage = wanted ? handleMessage : null;
    });
  };

  access.onstatechange = (e) => {
    const port = (e as MIDIConnectionEvent).port;
    if (port?.type === 'input' && port.state === 'disconnected') {
      // We can't tell which notes came from which device, so let go of all
      // MIDI-held notes and lift the pedal. Better a dropped note than a stuck one.
      held.releaseAll('midi');
      held.setSustain(false);
    }
    attach();
    onDevicesChanged(listInputs(access));
  };

  attach();
  onDevicesChanged(listInputs(access));

  return () => {
    access.onstatechange = null;
    access.inputs.forEach((input) => {
      input.onmidimessage = null;
    });
    held.releaseAll('midi');
    held.setSustain(false);
  };
}
