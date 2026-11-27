import { useEffect, useRef } from 'react';
import { audio } from '../audio/engine';
import { useApp } from '../store';

/**
 * The first-run welcome card: a ten-second read, shown once. Its button is
 * also the click the browser needs before it allows sound, so a new user
 * never meets a silent app.
 */
export function Welcome() {
  const seen = useApp((s) => s.welcomeSeen);
  const setSettings = useApp((s) => s.setSettings);
  const setPanel = useApp((s) => s.setPanel);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!seen && !d.open) d.showModal();
    if (seen && d.open) d.close();
  }, [seen]);

  const done = (thenGuide = false) => {
    void audio.unlock();
    setSettings({ welcomeSeen: true });
    if (thenGuide) setPanel('help');
  };

  return (
    <dialog ref={dialog} className="modal modal-narrow welcome" aria-labelledby="welcome-title" onClose={() => done()}>
      {!seen && (
        <div className="modal-body">
          <h2 id="welcome-title" className="welcome-title">
            Welcome to ChordScope
          </h2>
          <p className="welcome-lede">Play chords, see them as Nashville numbers, and turn what you play into a chart.</p>
          <ol className="welcome-steps">
            <li>
              <strong>Set the key</strong> (and tempo) at the top.
            </li>
            <li>
              <strong>Play</strong> on a MIDI keyboard (Connect MIDI), the keys on screen, or your computer keyboard (A S D F…).
            </li>
            <li>
              <strong>Record</strong> in time with the click, or hold a chord and press <strong>Capture</strong>. The chart writes itself.
            </li>
            <li>
              <strong>Tidy it up</strong> (drag bars, group Verse / Chorus, set repeats), then <strong>Export PDF</strong>.
            </li>
          </ol>
          <div className="welcome-actions">
            <button type="button" className="btn btn-quiet" onClick={() => done(true)}>
              Show me around
            </button>
            <button type="button" className="btn btn-primary" onClick={() => done()} autoFocus>
              Start playing
            </button>
          </div>
          <p className="welcome-note">The ? at the top opens the guide any time.</p>
        </div>
      )}
    </dialog>
  );
}
