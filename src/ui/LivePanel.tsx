import { type CSSProperties, useMemo } from 'react';
import { Staff } from '../staff/Staff';
import { useApp, useMusicKey } from '../store';
import { analyzeChord } from '../theory/detect';
import { keyLabel, prettyAccidentals, spellPc } from '../theory/keys';
import { NashvilleNumber } from './NashvilleNumber';

/** Long chord names ("B♭m7♭5/F") get a smaller hero so they fit on one line. */
function heroSize(name: string): CSSProperties {
  const len = [...name].length;
  return { ['--hero-scale' as string]: len <= 3 ? 1 : len <= 5 ? 0.82 : len <= 7 ? 0.66 : 0.52 };
}

export function LivePanel({ midiReady }: { midiReady: boolean }) {
  const key = useMusicKey();
  const chordNotes = useApp((s) => s.chordNotes);
  const lastChordNotes = useApp((s) => s.lastChordNotes);
  const liveNotes = useApp((s) => s.liveNotes);

  // The number shows the settled chord. While a new chord is still forming
  // (the ~50 ms grouping window) or after you let go, it keeps showing the
  // last chord, dimmed — no flicker through partial chords.
  const handsOn = chordNotes.length > 0;
  const settled = handsOn ? chordNotes : lastChordNotes;
  const analysis = useMemo(() => analyzeChord(settled, key), [settled, key]);

  // The staff follows your hands instantly.
  const staffNotes = liveNotes.length ? liveNotes : lastChordNotes;
  const staffAnalysis = useMemo(
    () => (staffNotes === settled ? analysis : analyzeChord(staffNotes, key)),
    [staffNotes, settled, analysis, key],
  );

  const chips = staffAnalysis
    ? staffAnalysis.notes
    : [...new Set([...staffNotes].sort((a, b) => a - b).map((n) => n % 12))].map((pc) =>
        prettyAccidentals(spellPc(pc, key)),
      );

  const dim = !handsOn;
  const distinct = new Set(settled.map((n) => n % 12)).size;
  const hint = handsOn
    ? distinct >= 3
      ? 'Not a chord I can name'
      : 'Add another note or two'
    : midiReady
      ? 'Play a chord on your keyboard'
      : 'Play a chord on the keys below';

  return (
    <section className="live" aria-label="Now playing">
      <div className={`live-number ${dim ? 'is-dim' : ''}`} aria-live="polite">
        {analysis ? (
          <>
            {/* The chord name is the hero; its Nashville number sits under it. */}
            <div className="live-hero" style={heroSize(analysis.chordSymbol)}>
              {analysis.chordSymbol}
            </div>
            <NashvilleNumber symbol={analysis.nashville} className="nn-live" />
            <div className="live-function">
              {analysis.functionName ?? `Outside the key of ${keyLabel(key)}`}
              {dim && <span className="live-last"> · last played</span>}
            </div>
          </>
        ) : (
          <>
            <div className="live-hero is-placeholder" style={heroSize('C')} aria-hidden>
              {handsOn ? '?' : keyLabel(key)}
            </div>
            <div className="nn nn-live nn-placeholder" aria-hidden>
              <span className="nn-num">{handsOn ? '–' : '1'}</span>
            </div>
            <p className="live-hint">{hint}</p>
          </>
        )}
      </div>

      <div className="live-staff">
        <div className="live-staff-head">
          <span className="live-staff-title">Playing</span>
          {staffAnalysis?.inversion && <span className="live-meta">{staffAnalysis.inversion}</span>}
        </div>
        <Staff notes={staffNotes} keyName={key} spellings={staffAnalysis?.spellings} dim={!liveNotes.length} />
        <div className="chips" aria-label="Notes">
          {chips.length === 0 ? (
            <span className="chip chip-empty">No notes yet</span>
          ) : (
            chips.map((n, i) => (
              <span className="chip" key={`${n}${i}`}>
                {n}
                {staffAnalysis?.intervals[i] && <span className="chip-interval">{staffAnalysis.intervals[i]}</span>}
              </span>
            ))
          )}
        </div>
      </div>
    </section>
  );
}
