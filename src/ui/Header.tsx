import { useEffect, useRef, useState } from 'react';
import { INSTRUMENTS, type InstrumentId } from '../audio/sampler';
import type { useMidi } from '../midi/useMidi';
import { TIME_SIGNATURES, timeSigLabel } from '../chart/model';
import { MAX_BPM, MIN_BPM, clampBpm, useApp } from '../store';
import { type Tonic, prettyAccidentals, tonicsFor } from '../theory/keys';
import { SCALE_LIST, type ScaleId } from '../theory/scales';
import { IconHelp, IconMidi, IconSettings, IconVolume } from './icons';
import { MIN_TAPS, RESET_MS, addTap, tempoFromTaps } from './tapTempo';

interface Props {
  midi: ReturnType<typeof useMidi>;
  loadingInstrument: InstrumentId | null;
  onInstrument(id: InstrumentId): void;
}

export function Header({ midi, loadingInstrument, onInstrument }: Props) {
  const key = useApp((s) => s.key);
  const setKey = useApp((s) => s.setKey);
  const scale = useApp((s) => s.scale);
  const setScale = useApp((s) => s.setScale);
  const instrument = useApp((s) => s.instrument);
  const recording = useApp((s) => s.mode === 'recording' || s.mode === 'count-in');
  const setPanel = useApp((s) => s.setPanel);
  const page = useApp((s) => s.page);
  const setSettings = useApp((s) => s.setSettings);

  return (
    <header className="header">
      <div className="header-top">
        <div className="brand">
          <span className="brand-name">ChordScope</span>
          <span className="brand-model">CS-1</span>
        </div>
        <div className="page-tabs" role="tablist" aria-label="Page">
          {(
            [
              ['play', 'Play'],
              ['chart', 'Chart'],
            ] as const
          ).map(([p, label]) => (
            <button
              key={p}
              type="button"
              role="tab"
              aria-selected={page === p}
              className={`page-tab ${page === p ? 'is-on' : ''}`}
              onClick={() => setSettings({ page: p })}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="header-spacer" />
        <MidiStatusControl midi={midi} />
        <span className="header-icons">
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label="Guide"
            title="How ChordScope works"
            onClick={() => setPanel('help')}
          >
            <IconHelp />
          </button>
          <button
            type="button"
            className="icon-btn icon-btn-sm"
            aria-label="Settings"
            title="Settings"
            onClick={() => setPanel('settings')}
          >
            <IconSettings />
          </button>
        </span>
      </div>

      <div className="header-controls">
        <div className="field key-field" role="group" aria-labelledby="key-label">
          <span className="field-label" id="key-label">
            Key
          </span>
          <span className="field-row">
            <select
              className="select select-tonic"
              aria-label="Key note"
              value={key}
              onChange={(e) => setKey(e.target.value as Tonic)}
            >
              {tonicsFor(scale).map((k) => (
                <option key={k} value={k}>
                  {prettyAccidentals(k)}
                </option>
              ))}
            </select>
            <select className="select" aria-label="Scale" value={scale} onChange={(e) => setScale(e.target.value as ScaleId)}>
              {[...new Set(SCALE_LIST.map((s) => s.group))].map((group) => (
                <optgroup key={group} label={group}>
                  {SCALE_LIST.filter((s) => s.group === group).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </span>
        </div>

        <Tempo locked={recording} />

        <TimeSignature locked={recording} />

        <label className="field">
          <span className="field-label">Sound</span>
          <select
            className="select"
            value={instrument}
            onChange={(e) => onInstrument(e.target.value as InstrumentId)}
            aria-busy={loadingInstrument !== null}
          >
            {[...new Set(INSTRUMENTS.map((i) => i.group))].map((group) => (
              <optgroup key={group} label={group}>
                {INSTRUMENTS.filter((i) => i.group === group).map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.label}
                    {loadingInstrument === i.id ? ' (loading…)' : ''}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <Volume />
      </div>
    </header>
  );
}

function Tempo({ locked }: { locked: boolean }) {
  const bpm = useApp((s) => s.bpm);
  const setBpm = useApp((s) => s.setBpm);
  const [draft, setDraft] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const [tapCount, setTapCount] = useState(0);
  const [tapped, setTapped] = useState(false);
  const resetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tap tempo (see tapTempo.ts): nothing changes until four taps; after that
  // every tap refines it, so keep tapping for a closer match.
  // `at` is the event's own timestamp, so a busy page can't delay the tap.
  const tap = (at: number) => {
    taps.current = addTap(taps.current, at);
    const tempo = tempoFromTaps(taps.current);
    if (tempo !== null) setBpm(tempo);
    setTapCount(taps.current.length);
    setTapped(true);
    setTimeout(() => setTapped(false), 110);
    if (resetTimer.current) clearTimeout(resetTimer.current);
    resetTimer.current = setTimeout(() => setTapCount(0), RESET_MS);
  };
  useEffect(() => () => {
    if (resetTimer.current) clearTimeout(resetTimer.current);
  }, []);

  const commit = () => {
    if (draft !== null) {
      const n = Number(draft);
      if (Number.isFinite(n) && draft.trim() !== '') setBpm(n);
      setDraft(null);
    }
  };

  return (
    <div className="field" role="group" aria-labelledby="tempo-label">
      <span className="field-label" id="tempo-label">
        Tempo
      </span>
      <div className={`tempo ${locked ? 'is-locked' : ''}`} title={locked ? 'Tempo is locked while recording' : undefined}>
        <button
          type="button"
          className="tempo-step"
          aria-label="Slower"
          disabled={locked || bpm <= MIN_BPM}
          onClick={() => setBpm(bpm - 1)}
        >
          −
        </button>
        <input
          className="tempo-input"
          type="number"
          inputMode="numeric"
          min={MIN_BPM}
          max={MAX_BPM}
          aria-label="Beats per minute"
          disabled={locked}
          value={draft ?? String(bpm)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              setDraft(null);
              setBpm(clampBpm(bpm + (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : 1)));
            }
          }}
        />
        <button
          type="button"
          className="tempo-step"
          aria-label="Faster"
          disabled={locked || bpm >= MAX_BPM}
          onClick={() => setBpm(bpm + 1)}
        >
          +
        </button>
        <button
          type="button"
          className={`tap ${tapped ? 'is-tapped' : ''}`}
          disabled={locked}
          // Time the tap on the *press*, not the release (click), so how long
          // you hold the button doesn't wobble the reading.
          onPointerDown={(e) => {
            if (e.button === 0) tap(e.timeStamp);
          }}
          onKeyDown={(e) => {
            if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
              e.preventDefault();
              tap(e.timeStamp);
            }
          }}
          aria-label={
            tapCount > 0 && tapCount < MIN_TAPS
              ? `Tap tempo, ${MIN_TAPS - tapCount} more`
              : tapCount >= MIN_TAPS
                ? `Tap tempo, ${tapCount} taps so far`
                : 'Tap tempo'
          }
          title="Tap along with the beat. It sets the tempo after 4 taps and gets more exact the longer you keep going (16+ taps is best)."
        >
          {tapCount > 0 && tapCount < MIN_TAPS ? `${tapCount}/${MIN_TAPS}` : tapCount >= MIN_TAPS ? `Tap ${tapCount}` : 'Tap'}
        </button>
      </div>
    </div>
  );
}

function TimeSignature({ locked }: { locked: boolean }) {
  const timeSig = useApp((s) => s.timeSig);
  const setTimeSig = useApp((s) => s.setTimeSig);
  return (
    <label className="field">
      <span className="field-label">Time</span>
      <select
        className="select"
        value={timeSigLabel(timeSig)}
        disabled={locked}
        onChange={(e) => setTimeSig(TIME_SIGNATURES.find((t) => timeSigLabel(t) === e.target.value)!)}
      >
        {TIME_SIGNATURES.map((t) => (
          <option key={timeSigLabel(t)} value={timeSigLabel(t)}>
            {timeSigLabel(t)}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Master volume: a slider plus a speaker button that mutes / unmutes. */
function Volume() {
  const volume = useApp((s) => s.volume);
  const setVolume = useApp((s) => s.setVolume);
  const beforeMute = useRef(0.8);
  const level = volume === 0 ? 0 : volume < 0.5 ? 1 : 2;

  return (
    <div className="field volume" role="group" aria-labelledby="volume-label">
      <span className="field-label" id="volume-label">
        Volume
      </span>
      <span className="field-row">
        <button
          type="button"
          className="volume-btn"
          aria-label={volume === 0 ? 'Unmute' : 'Mute'}
          onClick={() => {
            if (volume > 0) {
              beforeMute.current = volume;
              setVolume(0);
            } else {
              setVolume(beforeMute.current || 0.8);
            }
          }}
        >
          <IconVolume level={level} />
        </button>
        <input
          className="volume-slider"
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(volume * 100)}
          onChange={(e) => setVolume(Number(e.target.value) / 100)}
          aria-label="Volume"
          aria-valuetext={`${Math.round(volume * 100)}%`}
          style={{ ['--fill' as string]: `${volume * 100}%` }}
        />
      </span>
    </div>
  );
}

function MidiStatusControl({ midi }: { midi: ReturnType<typeof useMidi> }) {
  const { status, devices, deviceId, setDeviceId, connect, support } = midi;

  if (status === 'unsupported') {
    return (
      <div
        className="midi-chip is-off"
        title={support === 'insecure-context' ? 'Web MIDI needs https:// or localhost' : undefined}
      >
        <IconMidi />
        <span>No MIDI in this browser</span>
      </div>
    );
  }

  if (status === 'idle' || status === 'requesting' || status === 'denied') {
    return (
      <button type="button" className="midi-chip is-action" onClick={connect} disabled={status === 'requesting'}>
        <IconMidi />
        <span>
          {status === 'requesting'
            ? 'Waiting for permission…'
            : status === 'denied'
              ? 'MIDI blocked — try again'
              : 'Connect MIDI'}
        </span>
      </button>
    );
  }

  if (devices.length === 0) {
    return (
      <div className="midi-chip is-waiting" role="status">
        <IconMidi />
        <span>Plug in a keyboard</span>
      </div>
    );
  }

  if (devices.length === 1) {
    return (
      <div className="midi-chip is-on" role="status">
        <span className="midi-dot" aria-hidden />
        <span className="midi-name">{devices[0].name}</span>
      </div>
    );
  }

  return (
    <label className="midi-chip is-on is-select">
      <span className="midi-dot" aria-hidden />
      <span className="visually-hidden">MIDI input</span>
      <select value={deviceId} onChange={(e) => setDeviceId(e.target.value)}>
        <option value="all">All inputs ({devices.length})</option>
        {devices.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </select>
    </label>
  );
}
