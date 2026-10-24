/**
 * Grand staff SVG (treble + bass, joined by a brace). Geometry comes from
 * layout.ts; this file only draws.
 */
import { useMemo } from 'react';
import type { KeyName } from '../theory/keys';
import { BRACE, F_CLEF, G_CLEF, GLYPH_SPACE } from './glyphs';
import { type Clef, STAFF_LINE_STEPS, type StaffLayout, layoutChord, splitHands } from './layout';

const STEP = 5; // px per staff step (half a line gap)
const WIDTH = 240;
const LEFT = 18; // where the staff lines start (room for the brace)
const NOTE_X = 156;
const HEAD_RX = 6.4;
const HEAD_RY = 4.5;
const SECOND_SHIFT = 12.4; // notehead width, for seconds
const ACC_GAP = 11; // between accidental columns
/** Font units → px: one staff space (250 units) = two steps. */
const GLYPH_SCALE = (2 * STEP) / GLYPH_SPACE;

// The frame: room for 3 ledger lines above the treble staff, the gap
// between staves (middle C lives there), and 3 below the bass staff.
const TREBLE_TOP_STEP = 14;
const TREBLE_Y0 = (TREBLE_TOP_STEP + 1) * STEP; // y of treble step 0 (its bottom line)
const BASS_Y0 = TREBLE_Y0 + 18 * STEP; // bass step 0: its top line sits 10 steps (5 spaces) below the treble staff
const HEIGHT = BASS_Y0 + 7 * STEP;

interface Props {
  notes: readonly number[];
  keyName: KeyName;
  spellings?: Record<number, string>;
  /** Draw noteheads faded (the "last played" state). */
  dim?: boolean;
}

export function Staff({ notes, keyName, spellings, dim = false }: Props) {
  const { treble, bass } = useMemo(() => {
    const hands = splitHands(notes);
    return {
      treble: layoutChord(hands.treble, keyName, spellings, 'treble'),
      bass: layoutChord(hands.bass, keyName, spellings, 'bass'),
    };
  }, [notes, keyName, spellings]);

  const all = [...bass.notes, ...treble.notes];
  const label = all.length === 0 ? 'Empty grand staff' : `Grand staff showing ${all.map((n) => n.name.replace('#', ' sharp ').replace('b', ' flat ')).join(', ')}`;
  const topY = TREBLE_Y0 - 8 * STEP;
  const bottomY = BASS_Y0;

  return (
    <svg className={`staff ${dim ? 'staff-dim' : ''}`} viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label={label}>
      {/* Brace and the system line joining the two staves */}
      <path
        className="staff-brace"
        d={BRACE}
        transform={`translate(2 ${bottomY}) scale(${GLYPH_SCALE * 0.9} ${-(bottomY - topY) / 1000})`}
      />
      <line className="staff-line" x1={LEFT} x2={LEFT} y1={topY} y2={bottomY} />

      <Stave y0={TREBLE_Y0} clef="treble" layout={treble} />
      <Stave y0={BASS_Y0} clef="bass" layout={bass} />

      {all.length === 0 && (
        <text className="staff-empty" x={NOTE_X - 20} y={(TREBLE_Y0 + BASS_Y0) / 2 - 4 * STEP} textAnchor="middle" dominantBaseline="central">
          play a chord
        </text>
      )}
    </svg>
  );
}

function Stave({ y0, clef, layout }: { y0: number; clef: Clef; layout: StaffLayout }) {
  const y = (step: number) => y0 - step * STEP;
  const anyOffset = layout.notes.some((n) => n.offset);
  const ottavaText =
    layout.ottava === 0 ? '' : Math.abs(layout.ottava) === 1 ? (layout.ottava > 0 ? '8vb' : '8va') : layout.ottava > 0 ? '15mb' : '15ma';

  return (
    <g>
      {STAFF_LINE_STEPS.map((s) => (
        <line key={s} className="staff-line" x1={LEFT} x2={WIDTH - 6} y1={y(s)} y2={y(s)} />
      ))}
      {/* Clef outline: font units, y up, baseline on the bottom staff line. */}
      <path
        className="staff-clef"
        d={clef === 'treble' ? G_CLEF : F_CLEF}
        transform={`translate(${LEFT + 3} ${y(0)}) scale(${GLYPH_SCALE} ${-GLYPH_SCALE})`}
      />

      {layout.ledgerSteps.map((s) => (
        <line
          key={`l${s}`}
          className="staff-ledger"
          x1={NOTE_X - HEAD_RX - 5}
          x2={NOTE_X + HEAD_RX + 5 + (anyOffset ? SECOND_SHIFT : 0)}
          y1={y(s)}
          y2={y(s)}
        />
      ))}

      {layout.notes.map((n) => {
        const cx = NOTE_X + (n.offset ? SECOND_SHIFT : 0);
        return (
          <g key={n.midi} className="staff-note">
            {n.accidental && (
              <text
                className="staff-acc"
                x={NOTE_X - HEAD_RX - 7 - n.accidentalColumn * ACC_GAP}
                y={y(n.step)}
                textAnchor="middle"
                dominantBaseline="central"
              >
                {n.accidental}
              </text>
            )}
            <ellipse className="staff-head" cx={cx} cy={y(n.step)} rx={HEAD_RX} ry={HEAD_RY} transform={`rotate(-20 ${cx} ${y(n.step)})`} />
          </g>
        );
      })}

      {ottavaText && (
        <text
          className="staff-ottava"
          x={NOTE_X + HEAD_RX + (anyOffset ? SECOND_SHIFT : 0) + 8}
          y={layout.ottava > 0 ? y(layout.notes[0].step) + 4 : y(layout.notes[layout.notes.length - 1].step) - 2}
        >
          {ottavaText}
        </text>
      )}
    </g>
  );
}
