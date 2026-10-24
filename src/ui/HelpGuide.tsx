import { type ReactNode, useEffect, useRef } from 'react';
import { useApp } from '../store';
import { IconClose } from './icons';

/**
 * The guide behind the ? button: each part of the screen with a picture and
 * a few lines. Pictures live in /public/help and are regenerated from the
 * real app by `npm run help-shots`.
 */
export function HelpGuide() {
  const open = useApp((s) => s.panel === 'help');
  const setPanel = useApp((s) => s.setPanel);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="modal help"
      aria-labelledby="help-title"
      onClose={() => setPanel(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) setPanel(null);
      }}
    >
      {open && (
        <div className="modal-body">
          <header className="modal-head">
            <h2 id="help-title">How ChordScope works</h2>
            <button type="button" className="icon-btn" onClick={() => setPanel(null)} aria-label="Close">
              <IconClose />
            </button>
          </header>

          <nav className="help-toc" aria-label="Sections">
            {SECTIONS.map((s) => (
              <a key={s.id} href={`#help-${s.id}`}>
                {s.title}
              </a>
            ))}
          </nav>

          {SECTIONS.map((s) => (
            <section key={s.id} id={`help-${s.id}`} className="help-section">
              <h3>{s.title}</h3>
              <img src={`${import.meta.env.BASE_URL}help/${s.id}.png`} alt={s.alt} loading="lazy" />
              <div className="help-text">{s.body}</div>
            </section>
          ))}

          <section className="help-section">
            <h3>Keyboard shortcuts</h3>
            <dl className="help-keys">
              <dt>
                <kbd>A</kbd>–<kbd>;</kbd>
              </dt>
              <dd>Play notes (the row A W S E D F T G Y H U J K O L P ; is a piano). Z / X change octave.</dd>
              <dt>
                <kbd>Space</kbd>
              </dt>
              <dd>Play / stop the chart (tap the beat during a tap-along count-in)</dd>
              <dt>
                <kbd>R</kbd>
              </dt>
              <dd>Record / stop</dd>
              <dt>
                <kbd>C</kbd>
              </dt>
              <dd>Capture the chord you're holding</dd>
              <dt>
                <kbd>←</kbd> <kbd>→</kbd>
              </dt>
              <dd>Move the selection · with Alt: move the selected bars</dd>
              <dt>
                <kbd>Delete</kbd>
              </dt>
              <dd>Clear the selected chord · remove highlighted bars</dd>
              <dt>
                <kbd>Ctrl</kbd>+<kbd>Z</kbd> / <kbd>Y</kbd>
              </dt>
              <dd>Undo / redo</dd>
              <dt>
                <kbd>Esc</kbd>
              </dt>
              <dd>Let go of on-screen keys</dd>
            </dl>
          </section>
        </div>
      )}
    </dialog>
  );
}

interface Section {
  id: string;
  title: string;
  alt: string;
  body: ReactNode;
}

const SECTIONS: Section[] = [
  {
    id: 'top',
    title: 'The top bar',
    alt: 'The top bar: key, tempo, time signature, sound, volume and MIDI',
    body: (
      <p>
        <strong>Key</strong> is a key note plus a scale: major, minor (natural, harmonic, melodic), the modes, pentatonic or
        blues. It decides every Nashville number, and its notes are marked on the keyboard. <strong>Tempo</strong>: type it,
        nudge it with − / +, or tap{' '}
        <strong>Tap</strong> four times in time. <strong>Time</strong> sets the time signature. <strong>Sound</strong> picks the
        instrument, the slider is the volume, and <strong>Connect MIDI</strong> links your keyboard. The <strong>?</strong> opens this
        guide; the cog opens <strong>Settings</strong>.
      </p>
    ),
  },
  {
    id: 'live',
    title: 'What you’re playing',
    alt: 'The chord display: chord name, Nashville number, function, grand staff and notes',
    body: (
      <p>
        The big name is the chord you're holding; under it, its <strong>Nashville number</strong> in the key (slash chords show the bass,
        e.g. 1/3), and its job in the key (Tonic, Dominant…). The staff shows the notes, left hand on the bass clef, right hand on the treble,
        and the chips list each note with its interval from the root.
      </p>
    ),
  },
  {
    id: 'record',
    title: 'Recording',
    alt: 'The transport: Record, count-in, Capture, Play and Click',
    body: (
      <>
        <p>
          <strong>Record</strong> counts you in, then writes bars as you play in time. The menu beside it chooses the count-in:{' '}
          <em>click</em> (one bar of clicks), <em>tap along</em> (tap one bar with a song, and ChordScope locks onto its beat) or{' '}
          <em>straight in</em>. Recording starts at the selected bar; select the <strong>+</strong> at the end to add on.
        </p>
        <p>
          <strong>Capture</strong> adds the chord you're holding, one at a time. <strong>Play</strong> plays it back from the piano score
          (or as the chart's chords: see Settings). <strong>Click</strong> turns the metronome on and off.
        </p>
      </>
    ),
  },
  {
    id: 'chart',
    title: 'The chart',
    alt: 'A chart with sections, a repeat, a push and a split bar',
    body: (
      <>
        <p>
          Each box is a bar, with the <strong>chord</strong> (C, Am, G/B) and its <strong>Nashville number</strong> under it. Change
          the key and the chords change with it; the numbers stay the same (Settings → Chart chooses chords, numbers or both).
        </p>
        <p>
          <strong>‖: … :‖ ×4</strong> means those bars repeat, <strong>%</strong> means “same as the last bar”,{' '}
          <strong>^5</strong> is a push (played on the “and” before the beat), and an underlined bar has two chords.
        </p>
        <p>
          Click a bar to select it; <strong>shift-click</strong> to select several. The toolbar then lets you <strong>Split</strong> a bar
          for a second chord, <strong>Clear</strong>, add or <strong>Remove</strong> bars, <strong>Move</strong> them, set{' '}
          <strong>Repeat ×N</strong>, or <strong>Group as</strong> Verse / Chorus. You can also <strong>drag</strong> bars and sections,
          and click a repeat's <strong>×N</strong> to change it.
        </p>
      </>
    ),
  },
  {
    id: 'score',
    title: 'The piano score',
    alt: 'The piano score: a grand staff with chord names above it',
    body: (
      <>
        <p>
          <strong>Piano score</strong> (the tab above the chart) writes out what you recorded as notes on a grand staff: left hand below,
          right hand above, rounded to 16th notes (or 8ths: Settings → Playback). <strong>Play</strong> plays this score, so what you
          hear is what's written. Bars you made with Capture or by hand are written from their chord.
        </p>
        <p>
          With the sustain pedal down, notes are written as long as you held the key; playback still lets them ring. Pick the key{' '}
          <em>before</em> you record: changing it afterwards moves the whole song (score and playback included) to the new key.
        </p>
      </>
    ),
  },
  {
    id: 'keyboard',
    title: 'The keyboard',
    alt: 'The on-screen piano keyboard',
    body: (
      <p>
        Click keys to build a chord (click again to let go), or play with your computer keyboard. It lights up whatever you play, grows to show
        high or low notes, and <strong>Reset keyboard</strong> brings it back to two octaves.
      </p>
    ),
  },
];
