/**
 * Staff layout: held MIDI notes → where to draw noteheads, accidentals and
 * ledger lines, on a grand staff (treble + bass). Pure maths; Staff.tsx
 * turns it into SVG.
 *
 * Positions are in *staff steps*: 0 is the staff's bottom line, and every
 * step up is one letter name (a line or the space above it).
 *   Treble: bottom line E4 = 0, so middle C = −2 (one ledger line below).
 *   Bass:   bottom line G2 = 0, so middle C = 10 (one ledger line above).
 */
import { type KeyName, spellPc } from '../theory/keys';

const LETTER_INDEX: Record<string, number> = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5, B: 6 };
const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Staff steps of the five lines, bottom to top: E4 G4 B4 D5 F5. */
export const STAFF_LINE_STEPS = [0, 2, 4, 6, 8];

export interface PlacedNote {
  midi: number;
  /** Staff step after any ottava shift. */
  step: number;
  /** Shifted right of the chord column because it's a second above its neighbour. */
  offset: boolean;
  /** Accidental glyph to draw, or '' for a natural note. */
  accidental: string;
  /** Which accidental column (0 = closest to the notes), so stacked ones don't collide. */
  accidentalColumn: number;
  /** Spelled name, e.g. "F#4" — handy for aria labels. */
  name: string;
}

export interface StaffLayout {
  notes: PlacedNote[];
  /** Steps that need a ledger line (all even, outside 0–8). */
  ledgerSteps: number[];
  /** Octaves the whole chord was shifted for display: +1 = "8vb" (drawn an octave higher than it sounds). */
  ottava: number;
  minStep: number;
  maxStep: number;
}

/** "Eb" + midi 63 → { step, accidental } */
export function staffStep(midi: number, spelled: string): { step: number; accidental: string; octave: number } {
  const letter = spelled[0].toUpperCase();
  let alter = 0;
  for (const ch of spelled.slice(1)) alter += ch === '#' ? 1 : ch === 'b' ? -1 : 0;
  // The octave of the *letter*, which isn't always midi's octave: C♭4 sounds
  // as B3, B♯3 sounds as C4.
  const octave = Math.round((midi - LETTER_PC[letter] - alter) / 12) - 1;
  const step = (octave - 4) * 7 + LETTER_INDEX[letter] - 2;
  const accidental = alter === 1 ? '♯' : alter === -1 ? '♭' : alter === 2 ? '𝄪' : alter === -2 ? '𝄫' : '';
  return { step, accidental, octave };
}

export type Clef = 'treble' | 'bass';
/** Bass-clef steps are treble steps + 12 (G2 is twelve letter-steps below E4). */
const CLEF_OFFSET: Record<Clef, number> = { treble: 0, bass: 12 };

/**
 * Which staff each note goes on, the way a pianist would write it:
 *  - a chord within an octave that sits around or above middle C (lowest
 *    note G3 or higher) stays together on the treble staff;
 *  - one within an octave that sits low (top note E4 or lower) stays
 *    together on the bass staff;
 *  - anything wider — two hands — splits at middle C.
 */
export function splitHands(midiNotes: readonly number[]): { treble: number[]; bass: number[] } {
  const sorted = [...new Set(midiNotes)].sort((a, b) => a - b);
  if (sorted.length === 0) return { treble: [], bass: [] };
  const lo = sorted[0];
  const hi = sorted[sorted.length - 1];
  if (hi - lo <= 12 && lo >= 55) return { treble: sorted, bass: [] };
  if (hi - lo <= 12 && hi <= 64) return { treble: [], bass: sorted };
  return { treble: sorted.filter((n) => n >= 60), bass: sorted.filter((n) => n < 60) };
}

/** Comfortable range before we'd rather shift an octave: 3 ledger lines each side. */
const LOW_LIMIT = -6; // A3-ish
const HIGH_LIMIT = 14; // A5-ish above the top line

/**
 * Lay out a chord.
 *
 * @param midiNotes held notes
 * @param key       current key, for spelling notes the chord analysis didn't cover
 * @param spellings optional pc → name map from the chord analysis (so D7 shows F♯)
 */
export function layoutChord(
  midiNotes: readonly number[],
  key: KeyName,
  spellings: Record<number, string> = {},
  clef: Clef = 'treble',
): StaffLayout {
  const sorted = [...new Set(midiNotes)].sort((a, b) => a - b);
  const raw = sorted.map((midi) => {
    const pc = midi % 12;
    const spelled = spellings[pc] ?? spellPc(pc, key);
    const placed = staffStep(midi, spelled);
    return { midi, name: `${spelled}${placed.octave}`, ...placed, step: placed.step + CLEF_OFFSET[clef] };
  });
  if (raw.length === 0) return { notes: [], ledgerSteps: [], ottava: 0, minStep: 0, maxStep: 8 };

  // Ottava: if the chord sits far below (or above) the staff, draw it an
  // octave or two higher (lower) with an "8vb"/"15mb" mark — but only if the
  // whole chord then fits, so a wide two-hand voicing isn't misrepresented.
  let ottava = 0;
  const lo = raw[0].step;
  const hi = raw[raw.length - 1].step;
  for (const k of [1, 2]) {
    if (lo < LOW_LIMIT && lo + 7 * k >= LOW_LIMIT - 1 && hi + 7 * k <= HIGH_LIMIT) {
      ottava = k;
      break;
    }
    if (hi > HIGH_LIMIT && hi - 7 * k <= HIGH_LIMIT + 1 && lo - 7 * k >= LOW_LIMIT) {
      ottava = -k;
      break;
    }
  }

  const shifted = raw.map((n) => ({ ...n, step: n.step + 7 * ottava }));

  // Two notes on the same line or space (D and D♭): the plain one needs a
  // natural sign, or the reader would take it as flat too.
  shifted.forEach((n) => {
    if (!n.accidental && shifted.some((m) => m !== n && m.step === n.step && m.accidental)) n.accidental = '♮';
  });

  // Seconds (and those same-step pairs): two notes that close can't share a
  // column. Going upward, the upper note of each pair moves right (the
  // standard stem-up layout).
  const offsets: boolean[] = [];
  shifted.forEach((n, i) => {
    offsets[i] = i > 0 && n.step - shifted[i - 1].step <= 1 && !offsets[i - 1];
  });

  // Accidentals: place top-down, each in the first column (moving left) with
  // no other accidental within 5 steps — accidentals are tall glyphs.
  const columns: number[][] = [];
  const accColumn: number[] = new Array(shifted.length).fill(0);
  for (let i = shifted.length - 1; i >= 0; i--) {
    if (!shifted[i].accidental) continue;
    let col = 0;
    while (columns[col]?.some((s) => Math.abs(s - shifted[i].step) < 6)) col++;
    (columns[col] ??= []).push(shifted[i].step);
    accColumn[i] = col;
  }

  const notes: PlacedNote[] = shifted.map((n, i) => ({
    midi: n.midi,
    step: n.step,
    offset: offsets[i],
    accidental: n.accidental,
    accidentalColumn: accColumn[i],
    name: n.name,
  }));

  const minStep = Math.min(0, notes[0].step);
  const maxStep = Math.max(8, notes[notes.length - 1].step);
  const ledgerSteps: number[] = [];
  for (let s = -2; s >= minStep; s -= 2) ledgerSteps.push(s);
  for (let s = 10; s <= maxStep; s += 2) ledgerSteps.push(s);

  return { notes, ledgerSteps, ottava, minStep, maxStep };
}
