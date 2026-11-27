/**
 * The Nashville Number System, as pure functions.
 *
 * A Nashville chart names chords by their position in the key rather than by
 * letter: in C, G7 is "5⁷"; in D the same shape on A is also "5⁷". That's why
 * charts written this way transpose for free — only the key changes.
 *
 * A Nashville symbol has three parts:
 *
 *     ♭  7  -⁷
 *     │  │  └─ quality suffix (minor, 7th, dim…), sevenths superscripted
 *     │  └──── scale-degree numeral 1–7
 *     └─────── accidental, only for chromatic (out-of-key) roots
 *
 * This file only knows about *degrees* (semitones above the tonic) and
 * *qualities*. Turning held notes into a root + quality is detect.ts's job.
 *
 * Minor keys and modes number along their own scale by default: in A minor,
 * Am F G is 1- 6 7 (F is the 6th note of A minor). Other conventions are a
 * setting — see NumberingStyle in keys.ts.
 */
import { type KeyName, MAJOR_SCALE_DEGREES, toKey } from './keys';
import { SCALES } from './scales';

/**
 * Chord qualities ChordScope knows how to write in Nashville shorthand.
 * `other` is the escape hatch for anything exotic tonal detects (9ths,
 * add9, 7sus4…): we still show it, using tonal's own suffix.
 */
export type Quality =
  | 'major'
  | 'minor'
  | 'dom7'
  | 'min7'
  | 'maj7'
  | 'dim'
  | 'dim7'
  | 'halfdim'
  | 'aug'
  | 'sus4'
  | 'sus2'
  | 'six'
  | 'min6'
  | 'other';

/**
 * Semitones above the tonic → Nashville numeral, for a key.
 *
 * In a major key:
 *   0→1  2→2  4→3  5→4  7→5  9→6  11→7          (the scale)
 *   1→♭2 3→♭3 6→♭5 8→♭6 10→♭7                   (chromatic roots, flats)
 *
 * In other scales the numbers follow that scale's own notes (NumberingStyle
 * 'scale'), so the 6th note of A minor (F, 8 semitones up) is plain "6".
 * A chromatic note is written ♯ of the degree below it when it's the
 * *major-scale* version of that degree (C♯ in A minor → ♯3, G♯ → ♯7, the
 * leading tone), and ♭ of the degree above it otherwise (B♭ in A minor → ♭2).
 */
function numeralFor(degree: number, key: KeyName): { accidental: '' | '♭' | '♯'; numeral: string } {
  const k = toKey(key);
  const def = SCALES[k.scale];
  const style = k.numbering ?? 'scale';
  const steps: readonly number[] = style === 'scale' ? def.parent : MAJOR_SCALE_DEGREES;
  const offset = style === 'relative' ? def.relMajor : 0;
  const d = (((degree - offset) % 12) + 12) % 12;

  const at = steps.indexOf(d);
  if (at >= 0) return { accidental: '', numeral: String(at + 1) };
  const below = steps.indexOf((d + 11) % 12);
  const above = steps.indexOf((d + 1) % 12);
  if (below >= 0 && (MAJOR_SCALE_DEGREES as readonly number[]).includes(d)) return { accidental: '♯', numeral: String(below + 1) };
  if (above >= 0) return { accidental: '♭', numeral: String(above + 1) };
  return { accidental: '♯', numeral: String(below + 1) };
}

const FUNCTION_NAMES = ['Tonic', 'Supertonic', 'Mediant', 'Subdominant', 'Dominant', 'Submediant'];

/**
 * How each quality is written after the numeral. `main` sits on the baseline
 * next to the number; `sup` is raised (the "7" in 5⁷ or 6-⁷).
 *
 *   major → 5        dom7 → 5⁷       minor → 6-      min7 → 6-⁷
 *   maj7  → 4△⁷      dim  → 7°       halfdim → 7ø    aug  → 5+
 *   sus4  → 5sus     sus2 → 5sus2    six → 1⁶        min6 → 2-⁶
 *
 * (The spec folds sus2 into "sus"; we keep "sus2" distinct because "sus" on
 * its own conventionally means sus4, and a reader can't hear the difference
 * on paper otherwise.)
 */
/** tonal suffixes that read badly as they are → how a player writes them. */
const SUFFIX_NAMES: Readonly<Record<string, string>> = {
  'm/ma7': 'm(maj7)',
  mMaj7: 'm(maj7)',
  Madd9: 'add9',
  madd9: 'm(add9)',
  Mb5: '(♭5)',
  'M#5': '+',
  'M7b5': 'maj7♯11',
  '7add6': '13',
  '6add9': '6/9',
  '69': '6/9',
  m69: 'm6/9',
  alt7: '7♭9',
  'M7#5': 'maj7♯5',
  'M#5add9': '+(add9)',
};

/** 'other' chords with a proper Nashville spelling (main symbol + superscript). */
const NASHVILLE_OTHER: Readonly<Record<string, { main: string; sup: string }>> = {
  'm/ma7': { main: '-', sup: '(△7)' },
  mMaj7: { main: '-', sup: '(△7)' },
  'M#5': { main: '+', sup: '' },
  Madd9: { main: '', sup: 'add9' },
};

/**
 * A raw tonal suffix as a player would write it: "Madd9" → "add9",
 * "7b9" → "7♭9", "9no5" → "9" (a missing fifth isn't worth printing),
 * "m/ma7" → "m(maj7)".
 */
export function prettySuffix(raw: string): string {
  if (raw in SUFFIX_NAMES) return SUFFIX_NAMES[raw];
  return raw
    .replace(/no5$/, '')
    .replace(/^M(?=add)/, '')
    .replace(/^M(?=\d)/, 'maj')
    .replace(/b(?=\d)/g, '♭')
    .replace(/#(?=\d)/g, '♯');
}

const QUALITY_SUFFIX: Readonly<Record<Exclude<Quality, 'other'>, { main: string; sup: string }>> = {
  major: { main: '', sup: '' },
  minor: { main: '-', sup: '' },
  dom7: { main: '', sup: '7' },
  min7: { main: '-', sup: '7' },
  maj7: { main: '△', sup: '7' },
  dim: { main: '°', sup: '' },
  dim7: { main: '°', sup: '7' },
  halfdim: { main: 'ø', sup: '' },
  aug: { main: '+', sup: '' },
  sus4: { main: 'sus', sup: '' },
  sus2: { main: 'sus2', sup: '' },
  six: { main: '', sup: '6' },
  min6: { main: '-', sup: '6' },
};

/** A Nashville symbol broken into parts so the UI/PDF can typeset it. */
export interface NashvilleSymbol {
  accidental: '' | '♭' | '♯';
  numeral: string;
  /** Baseline suffix, e.g. "-" or "△" or "sus". */
  main: string;
  /** Superscript suffix, e.g. "7". */
  sup: string;
  /** Slash bass for inversions and pedal tones: 1/3 → { accidental: '', numeral: '3' }. */
  bass?: { accidental: '' | '♭' | '♯'; numeral: string };
  /** The whole thing as one plain string with a Unicode superscript, e.g. "♭7⁷" or "1/3". */
  text: string;
}

const SUPERSCRIPT_DIGITS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '#': '♯', b: '♭', '+': '⁺', '-': '⁻',
};

/** Turn "7" into "⁷", "b9" into "♭⁹". Letters without a superscript form are kept. */
export function toSuperscript(s: string): string {
  return [...s].map((c) => SUPERSCRIPT_DIGITS[c] ?? c).join('');
}

/** Semitones (0–11) → numeral parts, in `key` (default C major). Throws on out-of-range input. */
export function degreeToNumeral(degree: number, key: KeyName = 'C'): { accidental: '' | '♭' | '♯'; numeral: string } {
  if (!Number.isInteger(degree) || degree < 0 || degree > 11) throw new RangeError(`degree must be 0–11, got ${degree}`);
  return numeralFor(degree, key);
}

/**
 * "Dominant", "Tonic"… for roots in the key's scale; null for chromatic
 * ones. The 7th is the "Leading tone" a semitone below the tonic, else the
 * "Subtonic" (the ♭7 of minor keys and most modes).
 */
export function functionName(degree: number, key: KeyName = 'C'): string | null {
  const steps = SCALES[toKey(key).scale].parent;
  const i = steps.indexOf(degree);
  if (i < 0) return null;
  if (i === 6) return degree === 11 ? 'Leading tone' : 'Subtonic';
  return FUNCTION_NAMES[i];
}

/**
 * Build the full Nashville symbol for a chord.
 *
 * Slash chords are written the Nashville way, with the *bass note's* number
 * after the slash: in C, C/E is "1/3", G/B is "5/7", F/G is "4/5", and C
 * over B♭ is "1/♭7".
 *
 * @param degree   root's semitones above the tonic, 0–11
 * @param quality  chord quality
 * @param otherSuffix  for quality 'other' only: the raw suffix to show (e.g. "9", "add9")
 * @param bassDegree   bass note's semitones above the tonic, when it isn't the root
 */
export function nashvilleSymbol(
  degree: number,
  quality: Quality,
  otherSuffix = '',
  bassDegree?: number | null,
  key: KeyName = 'C',
): NashvilleSymbol {
  const { accidental, numeral } = degreeToNumeral(degree, key);
  const { main, sup } =
    quality === 'other' ? (NASHVILLE_OTHER[otherSuffix] ?? { main: '', sup: prettySuffix(otherSuffix) }) : QUALITY_SUFFIX[quality];
  const bass = bassDegree != null && bassDegree !== degree ? degreeToNumeral(bassDegree, key) : undefined;
  return {
    accidental,
    numeral,
    main,
    sup,
    ...(bass ? { bass } : {}),
    text: `${accidental}${numeral}${main}${toSuperscript(sup)}${bass ? `/${bass.accidental}${bass.numeral}` : ''}`,
  };
}
