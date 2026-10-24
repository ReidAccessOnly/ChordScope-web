/**
 * Keys, pitch classes and note spelling.
 *
 * Vocabulary used throughout the theory module:
 *
 *  - MIDI note number: 0–127, middle C = 60. Every physical key has one.
 *  - Pitch class (pc): the note ignoring octave, as an integer 0–11
 *    (C=0, C♯/D♭=1, … B=11). `midi % 12` gives it.
 *  - Degree / interval: semitone distance of a pitch class above the key's
 *    tonic, again 0–11. In the key of G, the note D is degree 7 (a fifth up).
 *  - A key is a tonic plus a scale (C major, A minor, D Dorian…). Anywhere a
 *    key is expected you can also pass just a tonic name — "Eb" means E♭ major.
 *
 * Working in integers keeps the maths trivial; we only turn numbers into
 * letter names ("B♭", "F♯") at the very edge, when something is displayed.
 */
import { Scale } from '@tonaljs/tonal';
import { MAJOR_STEPS, SCALES, type ScaleId, isMinorish } from './scales';

/** Every tonic name the key picker can use. */
export const TONICS = ['C', 'C#', 'Db', 'D', 'D#', 'Eb', 'E', 'F', 'F#', 'Gb', 'G', 'G#', 'Ab', 'A', 'A#', 'Bb', 'B'] as const;
export type Tonic = (typeof TONICS)[number];

/** The 12 tonics as usually named for major-type keys… */
export const MAJOR_TONICS: readonly Tonic[] = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];
/** …and for minor-type keys (C♯ minor, not D♭ minor). */
export const MINOR_TONICS: readonly Tonic[] = ['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
/** Kept for older code/tests: the major tonics. */
export const KEYS = MAJOR_TONICS;

/**
 * How chords in minor keys and modes are numbered.
 *  - 'scale':    1–7 of the scale itself (A minor: Am F G = 1- 6 7). Default.
 *  - 'flats':    from the parallel major, with flats (1- ♭6 ♭7).
 *  - 'relative': from the relative major (A minor as C: 6- 4 5).
 * Major keys are the same under all three.
 */
export type NumberingStyle = 'scale' | 'flats' | 'relative';

export interface MusicKey {
  tonic: Tonic;
  scale: ScaleId;
  numbering?: NumberingStyle;
}

/** A key, or just a tonic name (= that major key). */
export type KeyName = Tonic | MusicKey;

export function toKey(key: KeyName): MusicKey {
  return typeof key === 'string' ? { tonic: key, scale: 'major' } : key;
}

/** The tonic list to offer for a scale, and the matching name for a pitch class. */
export function tonicsFor(scale: ScaleId): readonly Tonic[] {
  return isMinorish(scale) ? MINOR_TONICS : MAJOR_TONICS;
}
export function tonicNamed(pc: number, scale: ScaleId): Tonic {
  return tonicsFor(scale)[((pc % 12) + 12) % 12];
}

const SHARP_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLAT_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'];

/** Semitone offsets of the major scale: 1 2 3 4 5 6 7. */
export const MAJOR_SCALE_DEGREES = MAJOR_STEPS;

const LETTER_PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** Pitch class of a note name such as "Eb", "F#", "Cb", "B#", "Bbb". */
export function pcOf(name: string): number {
  const letter = name[0].toUpperCase();
  let pc = LETTER_PC[letter];
  for (const ch of name.slice(1)) {
    if (ch === '#' || ch === '♯') pc += 1;
    else if (ch === 'b' || ch === '♭') pc -= 1;
  }
  return ((pc % 12) + 12) % 12;
}

/** Pitch class of the key's tonic, e.g. "Eb" → 3. */
export function tonicPc(key: KeyName): number {
  return pcOf(toKey(key).tonic);
}

/** Semitones of `pc` above the tonic of `key`, 0–11. */
export function degreeOf(pc: number, key: KeyName): number {
  return (((pc - tonicPc(key)) % 12) + 12) % 12;
}

/** The seven semitone steps chords are numbered from, for this key's scale. */
export function parentSteps(key: KeyName): readonly number[] {
  return SCALES[toKey(key).scale].parent;
}

/** The notes of the key's scale as pitch classes (for highlighting). */
export function scalePcs(key: KeyName): number[] {
  const k = toKey(key);
  return SCALES[k.scale].notes.map((s) => (tonicPc(k) + s) % 12);
}

/** Is this degree (0–11) one of the seven notes the key's chords are numbered from? */
export function isDiatonic(degree: number, key: KeyName = 'C'): boolean {
  return parentSteps(key).includes(degree);
}

/**
 * Plain, practical spelling. Theory says the 4 of G♭ is C♭ and the minor
 * 3rd of A♭ is C♭ — but nobody reads music that way, so C♭ → B, F♭ → E,
 * E♯ → F, B♯ → C, and double sharps/flats become the plain note.
 */
export function simplifyName(name: string): string {
  const m = /^([A-G])([#b]*)$/.exec(name);
  if (!m) return name;
  const acc = m[2];
  const awkward = acc.length > 1 || name === 'Cb' || name === 'Fb' || name === 'E#' || name === 'B#';
  if (!awkward) return name;
  return (acc.includes('b') ? FLAT_NAMES : SHARP_NAMES)[pcOf(name)];
}

/** The key's seven parent-scale notes, spelled properly (each letter once) then simplified. */
function scaleNames(key: MusicKey): string[] {
  const notes = Scale.get(`${key.tonic} ${SCALES[key.scale].tonalParent}`).notes;
  return notes.map(simplifyName);
}

/** Does this key's signature use flats? (F major, C minor, D♭ Mixolydian… yes; G major, A minor… no.) */
export function isFlatKey(key: KeyName): boolean {
  const k = toKey(key);
  if (k.tonic.includes('b') || k.tonic === 'F') return true;
  if (k.tonic.includes('#')) return false;
  return Scale.get(`${k.tonic} ${SCALES[k.scale].tonalParent}`).notes.some((n) => n.includes('b'));
}

/**
 * Spell a pitch class as a note name in the context of a key.
 *
 *  - Notes of the key's scale use the key's own spelling (the 7 of D is
 *    "C#", the 3 of C minor is "Eb") — simplified, so never C♭ or E♯.
 *  - Chromatic (out-of-key) notes use flats in flat keys and sharps in
 *    sharp keys, unless told otherwise: chord roots named as ♭3, ♭7 use
 *    flats; ones named ♯6, ♯7 use sharps.
 */
export function spellPc(pc: number, key: KeyName, preferFlatsForChromatic = false, preferSharps = false): string {
  const k = toKey(key);
  const degree = degreeOf(pc, k);
  const idx = SCALES[k.scale].parent.indexOf(degree);
  if (idx >= 0) {
    const name = scaleNames(k)[idx];
    if (name) return name;
  }
  const useFlats = !preferSharps && (preferFlatsForChromatic || isFlatKey(k));
  return (useFlats ? FLAT_NAMES : SHARP_NAMES)[pc];
}

/**
 * Replace the ASCII accidentals right after the leading letter with real
 * glyphs for display: "Bb" → "B♭", "F#m7" → "F♯m7". Anything after the
 * accidentals (a chord suffix) is left alone, so "Cadd9" stays "Cadd9".
 */
export function prettyAccidentals(name: string): string {
  const m = /^([A-Ga-g])([#b]*)(.*)$/.exec(name);
  if (!m) return name;
  const acc = m[2].replace(/##/g, '𝄪').replace(/bb/g, '𝄫').replace(/#/g, '♯').replace(/b/g, '♭');
  return m[1].toUpperCase() + acc + m[3];
}

/** Human label: "Eb" → "E♭", A minor → "A minor", D Dorian → "D Dorian". */
export function keyLabel(key: KeyName): string {
  const k = toKey(key);
  const tonic = prettyAccidentals(k.tonic);
  if (k.scale === 'major') return tonic;
  const label = SCALES[k.scale].label;
  return `${tonic} ${k.scale.includes('minor') || k.scale === 'blues' ? label.toLowerCase() : label}`;
}
