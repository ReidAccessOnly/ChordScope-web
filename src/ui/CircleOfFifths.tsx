import { useMemo } from 'react';
import { useApp, useMusicKey } from '../store';
import { type ChordAnalysis, analyzeChord } from '../theory/detect';
import { type KeyName, degreeOf, prettyAccidentals, scalePcs, spellPc, tonicPc } from '../theory/keys';
import { degreeToNumeral } from '../theory/nashville';
import { NashvilleNumber } from './NashvilleNumber';

/**
 * The circle of fifths, as a picture of what you're playing.
 *
 *  - The twelve notes go round in fifths (C at the top, G, D, A… clockwise),
 *    so the notes of a key sit side by side: the shaded band is your key,
 *    with each of its notes' Nashville numbers outside the ring.
 *  - The notes you hold light up, and a line joins each pair, labelled with
 *    the interval between them (counted up from the lower note you played).
 *    Shapes repeat: every major triad is the same triangle, wherever it is.
 *  - In the middle: the chord (or the single note) and its number.
 */

/** Circle position (0 = top) → pitch class: C G D A E B F♯ C♯ G♯ D♯ A♯ F. */
export const FIFTHS = [0, 7, 2, 9, 4, 11, 6, 1, 8, 3, 10, 5] as const;
const INTERVALS = ['', 'm2', 'M2', 'm3', 'M3', 'P4', 'TT', 'P5', 'm6', 'M6', 'm7', 'M7'];
const INTERVAL_NAMES = [
  'Unison',
  'Minor 2nd',
  'Major 2nd',
  'Minor 3rd',
  'Major 3rd',
  'Perfect 4th',
  'Tritone',
  'Perfect 5th',
  'Minor 6th',
  'Major 6th',
  'Minor 7th',
  'Major 7th',
];

const C = 200; // centre of the 400 × 400 drawing
const R = 146; // radius of the ring the notes sit on
const DOT = 19;
const at = (i: number, r = R) => {
  const a = ((i * 30 - 90) * Math.PI) / 180;
  return [C + r * Math.cos(a), C + r * Math.sin(a)] as const;
};

interface Line {
  from: number; // circle positions
  to: number;
  interval: number; // semitones, 1–11
}

/**
 * The lines to draw for the notes held (low → high). Up to four different
 * notes: every pair. More than that would be a web of lines, so then only
 * neighbours in the voicing are joined.
 */
export function circleLines(notes: readonly number[]): Line[] {
  const sorted = [...new Set(notes)].sort((a, b) => a - b);
  // One entry per pitch class, at its lowest octave.
  const voiced: number[] = [];
  for (const n of sorted) if (!voiced.some((v) => v % 12 === n % 12)) voiced.push(n);
  const pairs: [number, number][] = [];
  if (voiced.length <= 4) {
    for (let i = 0; i < voiced.length; i++) for (let j = i + 1; j < voiced.length; j++) pairs.push([voiced[i], voiced[j]]);
  } else {
    for (let i = 1; i < voiced.length; i++) pairs.push([voiced[i - 1], voiced[i]]);
  }
  return pairs.map(([lo, hi]) => ({
    from: FIFTHS.indexOf((lo % 12) as (typeof FIFTHS)[number]),
    to: FIFTHS.indexOf((hi % 12) as (typeof FIFTHS)[number]),
    interval: (hi - lo) % 12,
  }));
}

/**
 * Where to put each line's interval label: on its own line, clear of the
 * chord name in the middle, the note dots, and the labels already placed.
 * Each tries a few spots along its line (middle first). A label with no
 * room anywhere on its line is left off (null) rather than put somewhere
 * confusing; the line itself still shows.
 */
export function placeLabels(lines: readonly Line[]): ([number, number] | null)[] {
  const dots = FIFTHS.map((_, i) => at(i));
  const placed: [number, number][] = [];
  const free = (x: number, y: number) =>
    Math.hypot(x - C, y - C) >= 64 && // the chord name
    dots.every(([dx, dy]) => Math.hypot(dx - x, dy - y) > DOT + 14) &&
    placed.every(([px, py]) => Math.abs(px - x) > 30 || Math.abs(py - y) > 19);
  return lines.map((l) => {
    const [x1, y1] = at(l.from);
    const [x2, y2] = at(l.to);
    for (const t of [0.5, 0.4, 0.6, 0.3, 0.7]) {
      const spot: [number, number] = [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];
      if (free(...spot)) {
        placed.push(spot);
        return spot;
      }
    }
    return null;
  });
}

export function CircleOfFifths() {
  const key = useMusicKey();
  const liveNotes = useApp((s) => s.liveNotes);
  const chordNotes = useApp((s) => s.chordNotes);

  // Everything follows your hands: dots and lines light the moment a key
  // goes down and clear the moment you let go (the pedal counts as holding).
  const handsOn = liveNotes.length > 0;
  // The name in the middle waits for the chord to land (the ~50 ms it
  // takes to put a chord down), so it doesn't flicker through partial
  // chords, and goes as soon as your hands come off.
  const settled = handsOn ? chordNotes : NONE;
  const analysis = useMemo(() => analyzeChord(settled, key), [settled, key]);

  const scale = useMemo(() => new Set(scalePcs(key)), [key]);
  const tonic = tonicPc(key);
  const lit = new Set(liveNotes.map((n) => n % 12));
  const lines = useMemo(() => circleLines(liveNotes), [liveNotes]);
  const labels = useMemo(() => (lines.length <= 6 ? placeLabels(lines) : []), [lines]);

  return (
    <figure className="circle" aria-label="Circle of fifths">
      <svg viewBox="0 0 400 400" className="circle-svg" aria-hidden>
        {/* The key: its notes' stretch of the ring. */}
        {FIFTHS.map((pc, i) => (scale.has(pc) ? <path key={`band${pc}`} className="circle-band" d={arc(i)} /> : null))}
        <circle className="circle-ring" cx={C} cy={C} r={R} />

        {/* What you're playing: a line between each pair of notes. */}
        <g className="circle-lines">
          {lines.map((l, i) => {
            const [x1, y1] = at(l.from);
            const [x2, y2] = at(l.to);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>
        {labels.length > 0 && (
          <g className="circle-intervals">
            {lines.map((l, i) => {
              const spot = labels[i];
              if (!spot) return null;
              const [x, y] = spot;
              const text = INTERVALS[l.interval];
              const w = text.length * 7.5 + 10;
              return (
                <g key={i}>
                  <rect x={x - w / 2} y={y - 9} width={w} height={18} rx={2} />
                  <text x={x} y={y + 4.5}>
                    {text}
                  </text>
                </g>
              );
            })}
          </g>
        )}

        {/* The twelve notes; the key note gets a ring; numbers outside for the key's notes. */}
        {FIFTHS.map((pc, i) => {
          const [x, y] = at(i);
          const on = lit.has(pc);
          const inKey = scale.has(pc);
          const [nx, ny] = at(i, R + 34);
          const num = inKey ? degreeToNumeral(degreeOf(pc, key), key) : null;
          return (
            <g key={pc} className={`circle-note ${on ? 'is-on' : ''} ${inKey ? 'in-key' : ''}`}>
              {pc === tonic && <circle className="circle-tonic" cx={x} cy={y} r={DOT + 5} />}
              <circle className="circle-dot" cx={x} cy={y} r={DOT} />
              <text className="circle-name" x={x} y={y + 5}>
                {prettyAccidentals(spellPc(pc, key))}
              </text>
              {num && (
                <text className="circle-num" x={nx} y={ny + 4}>
                  {num.accidental}
                  {num.numeral}
                </text>
              )}
            </g>
          );
        })}
      </svg>

      <figcaption className="circle-centre" aria-live="polite">
        <Centre analysis={analysis} notes={settled} keyName={key} />
      </figcaption>

      {/* For screen readers: the intervals as words. */}
      {lines.length > 0 && (
        <p className="visually-hidden">
          Intervals:{' '}
          {lines
            .map(
              (l) =>
                `${prettyAccidentals(spellPc(FIFTHS[l.from], key))} to ${prettyAccidentals(spellPc(FIFTHS[l.to], key))}, ${INTERVAL_NAMES[l.interval]}`,
            )
            .join('; ')}
        </p>
      )}
    </figure>
  );
}

/** An arc of the ring around circle position `i` (one note's share of the band). */
function arc(i: number): string {
  const [x1, y1] = at(i - 0.5);
  const [x2, y2] = at(i + 0.5);
  return `M ${x1} ${y1} A ${R} ${R} 0 0 1 ${x2} ${y2}`;
}

const NONE: number[] = [];

function Centre({
  analysis,
  notes,
  keyName,
}: {
  analysis: ChordAnalysis | null;
  notes: readonly number[];
  keyName: KeyName;
}) {
  const sorted = [...new Set(notes)].sort((a, b) => a - b);
  const pcs = [...new Set(sorted.map((n) => n % 12))];
  const name = (pc: number) => prettyAccidentals(spellPc(pc, keyName));

  if (analysis) {
    const len = [...analysis.chordSymbol].length;
    return (
      <>
        <span className={`centre-name ${len > 6 ? 'is-long' : len > 4 ? 'is-mid' : ''}`}>{analysis.chordSymbol}</span>
        <NashvilleNumber symbol={analysis.nashville} className="nn-centre" />
        <span className="centre-notes">{analysis.notes.join(' ')}</span>
      </>
    );
  }
  if (pcs.length === 1) {
    // One note: its name and its number in the key.
    const num = degreeToNumeral(degreeOf(pcs[0], keyName), keyName);
    return (
      <>
        <span className="centre-name">{prettyAccidentals(spellPc(pcs[0], keyName))}</span>
        <span className="nn nn-centre">
          {num.accidental && <span className="nn-acc">{num.accidental}</span>}
          <span className="nn-num">{num.numeral}</span>
        </span>
        <span className="centre-notes">One note</span>
      </>
    );
  }
  if (pcs.length === 2) {
    // Two notes aren't a chord: name the interval, counted up from the lower one.
    const lo = sorted[0];
    const hi = sorted.find((n) => n % 12 !== lo % 12)!;
    const iv = (hi - lo) % 12;
    return (
      <>
        <span className="centre-name">{INTERVALS[iv]}</span>
        <span className="centre-sub">{INTERVAL_NAMES[iv]}</span>
        <span className="centre-notes">
          {name(lo % 12)} {name(hi % 12)}
        </span>
      </>
    );
  }
  if (pcs.length > 2) {
    // Notes that don't make a chord we'd name: just the notes.
    return (
      <>
        <span className="centre-name is-long">?</span>
        <span className="centre-notes">{pcs.map(name).join(' ')}</span>
      </>
    );
  }
  // Nothing held: a quiet dash.
  return (
    <span className="centre-idle" aria-label="Nothing playing">
      –
    </span>
  );
}
