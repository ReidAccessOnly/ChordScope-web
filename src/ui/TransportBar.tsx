import { useEffect, useState } from 'react';
import { capture, play, setMetronome, startRecording, stop } from '../chart/transport';
import { useApp } from '../store';
import { IconCapture, IconClear, IconDownload, IconMetronome, IconPlay, IconRecord, IconStop } from './icons';

export function TransportBar() {
  const mode = useApp((s) => s.mode);
  const chartLength = useApp((s) => s.chart.length);
  const sel = useApp((s) => s.sel);
  const countIn = useApp((s) => s.countIn);
  const metronome = useApp((s) => s.metronome);
  const countInMode = useApp((s) => s.countInMode);
  const setCountInMode = useApp((s) => s.setCountInMode);
  const clearChart = useApp((s) => s.clearChart);
  const setExportOpen = useApp((s) => s.setExportOpen);
  const toast = useApp((s) => s.toast);
  const onChart = useApp((s) => s.page === 'chart');
  const [confirmClear, setConfirmClear] = useState(false);
  const [flash, setFlash] = useState(false);

  useEffect(() => {
    if (!confirmClear) return;
    const t = setTimeout(() => setConfirmClear(false), 4000);
    return () => clearTimeout(t);
  }, [confirmClear]);

  const recording = mode === 'count-in' || mode === 'recording';
  const playing = mode === 'playing';
  const atEnd = sel.bar >= chartLength;

  const onCapture = () => {
    if (capture()) {
      setFlash(true);
      setTimeout(() => setFlash(false), 260);
    } else {
      toast({ kind: 'info', message: 'Hold a chord first (three notes or more), then press Capture.' });
    }
  };

  const status = (() => {
    switch (mode) {
      case 'count-in':
        if (countInMode === 'tap') return countIn > 0 ? `Tap the beat: ${countIn} to go (Space)` : 'Get ready…';
        return `Count-in… ${countIn}`;
      case 'recording':
        return `Recording bar ${sel.bar + 1}`;
      case 'playing':
        return `Playing bar ${sel.bar + 1} of ${chartLength}`;
      case 'metronome':
        return 'Click running';
      default:
        return atEnd ? 'Record or Capture adds to the end' : `Record or Capture starts at bar ${sel.bar + 1}`;
    }
  })();

  return (
    <div className="transport">
      <div className="transport-group">
        <button
          type="button"
          className={`btn key-btn key-red btn-rec ${recording ? 'is-active' : ''}`}
          onClick={(e) => {
            // Don't leave the button focused: Space would press it again
            // (stopping the take) instead of tapping in or playing.
            e.currentTarget.blur();
            if (recording) stop();
            else startRecording();
          }}
          disabled={playing}
          aria-pressed={recording}
          title="Record in time: a one-bar count-in, then bars fill in as you play (R)"
        >
          {recording ? <IconStop /> : <IconRecord className="rec-dot" />}
          <span>{recording ? 'Stop' : 'Record'}</span>
        </button>

        <select
          className="select select-compact"
          value={countInMode}
          disabled={recording}
          onChange={(e) => setCountInMode(e.target.value as typeof countInMode)}
          aria-label="How recording starts"
          title="Click: a one-bar count-in. Tap along: tap one bar with the song you're playing to, and recording locks onto its beat. Straight in: recording starts the moment you press Record."
        >
          <option value="click">Count-in: click</option>
          <option value="tap">Count-in: tap along</option>
          <option value="none">Straight in</option>
        </select>

        <button
          type="button"
          className={`btn key-btn key-cream ${flash ? 'is-flash' : ''}`}
          onClick={onCapture}
          disabled={recording}
          title="Write the chord you're holding into the selected spot (C)"
        >
          <IconCapture />
          <span>Capture</span>
        </button>

        <button
          type="button"
          className={`btn key-btn key-orange ${playing ? 'is-active' : ''}`}
          onClick={(e) => {
            e.currentTarget.blur();
            if (playing) stop();
            else play();
          }}
          disabled={chartLength === 0 || recording}
          title="Play the chart from the selected bar (Space)"
        >
          {playing ? <IconStop /> : <IconPlay />}
          <span>{playing ? 'Stop' : 'Play'}</span>
        </button>

        <button
          type="button"
          className={`btn key-btn key-yellow ${metronome ? 'is-on' : ''}`}
          aria-pressed={metronome}
          onClick={() => setMetronome(!metronome)}
          title={metronome ? 'Click is on for playback and recording' : 'Click is off (the count-in always clicks)'}
        >
          <IconMetronome />
          <span>Click</span>
          <span className="key-led" aria-hidden />
        </button>
      </div>

      <p className="transport-status" role="status" aria-live="polite">
        {mode === 'recording' && <span className="rec-live" aria-hidden />}
        {status}
      </p>

      {onChart && (
        <div className="transport-group">
          {confirmClear ? (
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => {
                if (playing) stop();
                clearChart();
                setConfirmClear(false);
              }}
              autoFocus
            >
              <IconClear />
              <span>
                Clear {chartLength} {chartLength === 1 ? 'bar' : 'bars'}?
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-quiet"
              onClick={() => setConfirmClear(true)}
              disabled={chartLength === 0 || recording}
            >
              <IconClear />
              <span>Clear</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setExportOpen(true)}
            disabled={chartLength === 0 || recording}
          >
            <IconDownload />
            <span>Export PDF</span>
          </button>
        </div>
      )}
    </div>
  );
}
