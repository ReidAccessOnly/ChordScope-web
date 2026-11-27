import { useMemo } from 'react';
import { Staff } from '../staff/Staff';
import { useApp, useMusicKey } from '../store';
import { analyzeChord } from '../theory/detect';
import { CircleOfFifths } from './CircleOfFifths';

/** The Play page: the circle of fifths, and (if you've turned it on) the notes on a staff. */
export function PlayView() {
  const showStaff = useApp((s) => s.showStaff);
  return (
    <section className={`play ${showStaff ? 'has-staff' : ''}`} aria-label="Play">
      <CircleOfFifths />
      {showStaff && <PlayStaff />}
    </section>
  );
}

/** The held notes on a grand staff, spelled like the chord name (D7 draws an F♯, not a G♭). */
function PlayStaff() {
  const key = useMusicKey();
  // Like the circle: what you're holding right now, nothing once you let go.
  const notes = useApp((s) => s.liveNotes);
  const analysis = useMemo(() => analyzeChord(notes, key), [notes, key]);
  return (
    <div className="play-staff">
      <span className="panel-label">Staff{analysis?.inversion ? ` · ${analysis.inversion}` : ''}</span>
      <Staff notes={notes} keyName={key} spellings={analysis?.spellings} />
    </div>
  );
}
