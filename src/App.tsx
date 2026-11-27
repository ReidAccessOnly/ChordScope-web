import { useEffect, useState, useSyncExternalStore } from 'react';
import { audio } from './audio/engine';
import type { InstrumentId } from './audio/sampler';
import { ChartView } from './chart/ChartView';
import { barsToRemove, joinSlot, removeBars, replaceMeasure, setSlotChord } from './chart/model';
import { capture, isTappingIn, play, seek, startRecording, stop, tapIn } from './chart/transport';
import { ExportModal } from './export/ExportModal';
import { HelpGuide } from './ui/HelpGuide';
import { SettingsDialog } from './ui/SettingsDialog';
import { Welcome } from './ui/Welcome';
import { useMidi } from './midi/useMidi';
import { eventTime, held } from './pipeline';
import { useApp } from './store';
import { Header } from './ui/Header';
import { Keyboard } from './ui/Keyboard';
import { PlayView } from './ui/PlayView';
import { Toasts } from './ui/Toasts';
import { TransportBar } from './ui/TransportBar';

function useAudioState() {
  return useSyncExternalStore(
    (fn) => audio.subscribe(fn),
    () => `${audio.unlocked}|${audio.loadingInstrument ?? ''}|${audio.error ?? ''}|${audio.blockedNote}`,
  );
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.isContentEditable);
}

export function App() {
  const midi = useMidi(held, eventTime);
  const instrument = useApp((s) => s.instrument);
  const setInstrument = useApp((s) => s.setInstrument);
  const toast = useApp((s) => s.toast);
  const audioState = useAudioState();
  const [bannerDismissed, setBannerDismissed] = useState(false);

  // Load the saved instrument's samples straight away (decoding doesn't
  // need the audio unlocked, only playback does).
  useEffect(() => {
    void audio.setInstrument(instrument);
  }, []);

  // Sound settings follow the store (and the saved values on load).
  useEffect(() => {
    const s0 = useApp.getState();
    audio.setVolume(s0.volume);
    audio.setReverb(s0.reverb);
    audio.setClickLevel(s0.clickLevel);
    return useApp.subscribe((s, prev) => {
      if (s.volume !== prev.volume) audio.setVolume(s.volume);
      if (s.reverb !== prev.reverb) audio.setReverb(s.reverb);
      if (s.clickLevel !== prev.clickLevel) audio.setClickLevel(s.clickLevel);
    });
  }, []);

  // After choosing from any dropdown, hand the keyboard back to the app.
  // Otherwise the focused dropdown swallows the computer-keyboard piano
  // (and letters like A jump it to "A") and Space re-opens it.
  useEffect(() => {
    const onChange = (e: Event) => {
      if (e.target instanceof HTMLSelectElement) e.target.blur();
    };
    document.addEventListener('change', onChange);
    return () => document.removeEventListener('change', onChange);
  }, []);

  // Browsers keep audio off until the first click or key press.
  useEffect(() => {
    const unlock = () => void audio.unlock();
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', unlock, { capture: true });
      window.removeEventListener('keydown', unlock, { capture: true });
    };
  }, []);

  // Surface sample-loading errors.
  useEffect(
    () =>
      audio.subscribe(() => {
        if (audio.error) toast({ kind: 'error', message: audio.error }, 0);
      }),
    [toast],
  );

  useEffect(() => {
    if (midi.status === 'denied') {
      toast(
        {
          kind: 'error',
          message:
            'MIDI access was blocked. Allow it from the icon at the left of the address bar, then press Connect MIDI again.',
        },
        10000,
      );
    }
  }, [midi.status, toast]);

  // Shortcuts. The letters A–; are the piano, so commands use others:
  //   Space play/stop · R record/stop · C capture · ←/→ move the selection
  //   Delete clear the selected space (or remove an empty bar) · Ctrl+Z / Ctrl+Y undo / redo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || isTyping(e.target)) return;
      const s = useApp.getState();
      if (s.exportOpen || s.panel) return;
      const busy = s.mode === 'recording' || s.mode === 'count-in';

      if (e.ctrlKey || e.metaKey) {
        const k = e.key.toLowerCase();
        if (busy) return;
        if (k === 'z' && !e.shiftKey) s.undo();
        else if (k === 'y' || (k === 'z' && e.shiftKey)) s.redo();
        else return;
        e.preventDefault();
        return;
      }

      // Tap-in: Space taps the beat (Stop / R still cancel).
      if (e.code === 'Space' && isTappingIn()) {
        e.preventDefault();
        tapIn(e.timeStamp);
        return;
      }
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        if (s.mode === 'playing' || busy) stop();
        else if (s.chart.length) play();
      } else if (e.code === 'KeyR') {
        if (busy) stop();
        else if (s.mode !== 'playing') startRecording();
      } else if (e.code === 'KeyC' && !busy) {
        if (!capture()) s.toast({ kind: 'info', message: 'Hold a chord first (three notes or more), then press Capture.' });
      } else if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !busy && !(e.target instanceof HTMLSelectElement)) {
        e.preventDefault();
        const { bar, slot } = s.sel;
        const slots = s.chart[bar]?.slots.length ?? 1;
        if (e.code === 'ArrowRight') {
          if (slot + 1 < slots) seek(bar, slot + 1);
          else if (bar < s.chart.length) seek(bar + 1, 0);
        } else if (slot > 0) seek(bar, slot - 1);
        else if (bar > 0) seek(bar - 1, (s.chart[bar - 1]?.slots.length ?? 1) - 1);
      } else if ((e.code === 'Delete' || e.code === 'Backspace') && !busy) {
        const m = s.chart[s.sel.bar];
        if (!m) return;
        e.preventDefault();
        // Highlighted bars: remove them all.
        if (s.selEnd !== null) {
          const range = [Math.min(s.sel.bar, s.selEnd), Math.max(s.sel.bar, s.selEnd)] as const;
          const doomed = barsToRemove(s.chart, s.sel.bar, range, s.summarise);
          s.editChart((c) => removeBars(c, doomed), { bar: Math.min(range[0], s.chart.length - doomed.length), slot: 0 });
          return;
        }
        const slot = m.slots[s.sel.slot];
        if (slot.chord) s.editChart((c) => replaceMeasure(c, s.sel.bar, setSlotChord(m, s.sel.slot, null)));
        else if (m.slots.length > 1) s.editChart((c) => replaceMeasure(c, s.sel.bar, joinSlot(m, s.sel.slot)));
        else {
          const doomed = barsToRemove(s.chart, s.sel.bar, null, s.summarise);
          s.editChart((c) => removeBars(c, doomed));
        }
      }
    };
    // Buttons act on Space when it's *released*; while tapping in, swallow
    // that so a focused button can't be pressed by a tap.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && isTappingIn()) e.preventDefault();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('keyup', onKeyUp, { capture: true });
    return () => {
      window.removeEventListener('keydown', onKey, { capture: true });
      window.removeEventListener('keyup', onKeyUp, { capture: true });
    };
  }, []);

  const onInstrument = (id: InstrumentId) => {
    setInstrument(id);
    void audio.setInstrument(id);
  };

  const welcomeSeen = useApp((s) => s.welcomeSeen);
  const page = useApp((s) => s.page);
  const showSoundBanner = !audio.unlocked && !bannerDismissed && welcomeSeen;

  return (
    <div className="app">
      <Header midi={midi} loadingInstrument={audio.loadingInstrument} onInstrument={onInstrument} />

      {midi.support === 'unsupported-browser' && (
        <div className="notice" role="note">
          <strong>This browser can’t hear MIDI keyboards.</strong> Web MIDI works in Chrome, Edge and Opera, not in
          Safari or Firefox. Everything else works here: play with the on-screen keys or your computer keyboard.
        </div>
      )}
      {midi.support === 'insecure-context' && (
        <div className="notice" role="note">
          <strong>MIDI needs a secure page.</strong> Open ChordScope over https:// (or on localhost) to use a MIDI
          keyboard.
        </div>
      )}
      {audio.blockedNote && (
        // Played the keyboard before clicking the page: the browser is still
        // blocking sound. One click anywhere (the capture listener above)
        // starts it; this goes away as soon as it does.
        <div className="sound-gate" role="alertdialog" aria-live="assertive" aria-label="Sound is off" data-state={audioState}>
          <div className="sound-gate-card">
            <div className="sound-gate-icon" aria-hidden>
              ♪
            </div>
            <p className="sound-gate-title">Click anywhere to turn on sound</p>
            <p className="sound-gate-body">
              Browsers keep a page silent until you click it once — your keyboard is connected, it just can't be heard yet.
            </p>
          </div>
        </div>
      )}
      {showSoundBanner && !audio.blockedNote && (
        <button type="button" className="notice notice-action" onClick={() => setBannerDismissed(true)}>
          <strong>Click anywhere to turn on sound.</strong> Browsers keep audio off until you interact with the page.
        </button>
      )}

      <main className={`main page-${page}`}>
        {page === 'play' ? <PlayView /> : <ChartView />}
        <Keyboard />
        <TransportBar />
      </main>

      <ExportModal />
      <SettingsDialog />
      <HelpGuide />
      <Welcome />
      <Toasts />
    </div>
  );
}
