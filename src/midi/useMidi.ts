/**
 * React hook around webMidi.ts: owns the MIDIAccess object and the chosen
 * device, and exposes a small status the header can show.
 *
 * Permission flow: we don't pop the browser's MIDI permission prompt the
 * moment the page loads. If permission was already granted on a previous
 * visit we connect silently; otherwise we wait for the user to click
 * "Connect MIDI".
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { HeldNotes } from './heldNotes';
import { type MidiDevice, connectMidi, midiSupport, requestMidiAccess } from './webMidi';

export type MidiStatus = 'unsupported' | 'idle' | 'requesting' | 'ready' | 'denied';

const DEVICE_KEY = 'chordscope:midi-device';

function loadDevicePref(): string {
  try {
    return localStorage.getItem(DEVICE_KEY) ?? 'all';
  } catch {
    return 'all';
  }
}

export function useMidi(held: HeldNotes, toTime?: (eventTimeMs: number) => number) {
  const support = midiSupport();
  const [status, setStatus] = useState<MidiStatus>(support === 'supported' ? 'idle' : 'unsupported');
  const [devices, setDevices] = useState<MidiDevice[]>([]);
  const [deviceId, setDeviceIdState] = useState<string>(loadDevicePref);
  const [access, setAccess] = useState<MIDIAccess | null>(null);
  const requested = useRef(false);

  const connect = useCallback(async () => {
    if (support !== 'supported' || requested.current) return;
    requested.current = true;
    setStatus('requesting');
    try {
      setAccess(await requestMidiAccess());
      setStatus('ready');
    } catch {
      requested.current = false;
      setStatus('denied');
    }
  }, [support]);

  // Reconnect silently if the user already said yes on an earlier visit.
  useEffect(() => {
    if (support !== 'supported' || !navigator.permissions) return;
    navigator.permissions
      .query({ name: 'midi' as PermissionName })
      .then((p) => {
        if (p.state === 'granted') void connect();
      })
      .catch(() => {
        /* Permissions API doesn't know "midi" here — wait for a click. */
      });
  }, [support, connect]);

  // Route the chosen device into the pipeline; re-route when it changes.
  useEffect(() => {
    if (!access) return;
    return connectMidi(access, deviceId, held, setDevices, toTime);
  }, [access, deviceId, held, toTime]);

  const setDeviceId = useCallback((id: string) => {
    setDeviceIdState(id);
    try {
      localStorage.setItem(DEVICE_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  // A remembered device that's no longer plugged in: fall back to "all".
  const effectiveDevice = deviceId === 'all' || devices.some((d) => d.id === deviceId) ? deviceId : 'all';
  useEffect(() => {
    if (access && devices.length > 0 && effectiveDevice !== deviceId) setDeviceIdState('all');
  }, [access, devices, effectiveDevice, deviceId]);

  return { support, status, devices, deviceId: effectiveDevice, setDeviceId, connect };
}
