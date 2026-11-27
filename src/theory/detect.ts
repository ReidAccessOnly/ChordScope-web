/**
 * Chord detection: held MIDI notes + key → one best chord, in Nashville terms.
 *
 * The pipeline, end to end:
 *
 *   held MIDI notes  [52, 55, 60]            (E3, G3, C4 — a C chord in 1st inversion)
 *        │  1. reduce to pitch classes, remember the lowest (bass) note
 *        ▼
 *   pitch classes    {4, 7, 0}, bass = 4
 *        │  2. name them in the key, bass first  → ["E", "G", "C"]
 *        ▼
 *   tonal Chord.detect  → ["Em#5", "CM/E"]
 *        │     tonal tries every note as a possible root and returns every
 *        │     chord that fits. The same notes are often several chords at
 *        │     once (C-E-G-A is both C6 and Am7), so…
 *        │  3. …we rank the candidates ourselves (see `rankCandidates`)
 *        ▼
 *   best: root C, quality major, bass E
 *        │  4. root's distance above the tonic → Nashville number, and the
 *        │     bass note's distance → the number after the slash (nashville.ts)
 *        ▼
 *   { number: "1/3", chordSymbol: "C/E", functionName: "Tonic", inversion: "1st inversion", … }
 *
 * Everything here is a pure function of (notes, key): no state, no timing.
 * The "when do we detect" question (debouncing a rolled chord, the sustain
 * pedal) lives in midi/heldNotes.ts.
 */
import { Chord } from '@tonaljs/tonal';
import { type KeyName, degreeOf, isDiatonic, pcOf, prettyAccidentals, simplifyName, spellPc, tonicPc } from './keys';
import { type NashvilleSymbol, type Quality, degreeToNumeral, functionName, nashvilleSymbol, prettySuffix } from './nashville';

export interface ChordAnalysis {
  /** Nashville number as plain text, e.g. "5⁷", "6-", "♭7". */
  number: string;
  /** The same number in parts, for typesetting with a real superscript. */
  nashville: NashvilleSymbol;
  quality: Quality;
  /** Raw suffix for quality 'other' (e.g. "9", "add9"); empty otherwise. */
  otherSuffix: string;
  /** Root's semitones above the tonic, 0–11. */
  degree: number;
  /** Bass note's semitones above the tonic when it isn't the root (a slash chord), else null. */
  bassDegree: number | null;
  /** Root note name for display, e.g. "B♭". */
  root: string;
  /** Letter chord name, with slash bass for inversions: "G7", "C/E", "B♭m7". */
  chordSymbol: string;
  /** "Dominant" etc. when the root is in the key; null for chromatic roots. */
  functionName: string | null;
  /** Held notes, low → high, one per pitch class, spelled for display: ["E", "G", "C"]. */
  notes: string[];
  /** Bass note name for display. */
  bass: string;
  /** "Root position", "1st inversion"… (null if the bass isn't a chord tone). */
  inversion: string | null;
  /** Held chord tones as intervals above the root, low → high: ["3", "5", "R"]. */
  intervals: string[];
  /**
   * ASCII spelling for every held pitch class, e.g. {4: "E", 7: "G", 0: "C"}.
   * The staff renderer uses this so the noteheads agree with the chord name
   * (D7 draws an F♯, not a G♭).
   */
  spellings: Record<number, string>;
}

/** Tonal's chord type names → our qualities. Anything missing becomes 'other'. */
const TONAL_TYPE_TO_QUALITY: Readonly<Record<string, Quality>> = {
  major: 'major',
  minor: 'minor',
  'dominant seventh': 'dom7',
  'minor seventh': 'min7',
  'major seventh': 'maj7',
  diminished: 'dim',
  'diminished seventh': 'dim7',
  'half-diminished': 'halfdim',
  augmented: 'aug',
  'suspended fourth': 'sus4',
  'suspended second': 'sus2',
  sixth: 'six',
  'minor sixth': 'min6',
};

/** Suffixes for the letter chord name (the "m7" in "Am7"). */
const LETTER_SUFFIX: Readonly<Record<Exclude<Quality, 'other'>, string>> = {
  major: '',
  minor: 'm',
  dom7: '7',
  min7: 'm7',
  maj7: 'maj7',
  dim: 'dim',
  dim7: 'dim7',
  halfdim: 'm7♭5',
  aug: 'aug',
  sus4: 'sus4',
  sus2: 'sus2',
  six: '6',
  min6: 'm6',
};

/**
 * "Simplicity" tiers used to break ties between interpretations. Lower wins.
 * Triads are the plainest reading, then the common sevenths, then colour
 * chords, then anything exotic.
 */
const QUALITY_TIER: Readonly<Record<Quality, number>> = {
  major: 0,
  minor: 0,
  dom7: 1,
  min7: 1,
  maj7: 1,
  dim: 2,
  aug: 2,
  sus4: 2,
  sus2: 2,
  six: 2,
  min6: 2,
  halfdim: 2,
  dim7: 2,
  other: 3,
};

/**
 * Chords outside our named qualities that players still use every day
 * (tonal's raw suffixes). They rank with the plain chords' colour tier and
 * may be inverted (Cadd9/E); anything else that's "other" is exotic: it
 * only wins when nothing plainer fits, and only in root position.
 */
const COMMON_OTHER: ReadonlySet<string> = new Set([
  '5', 'Madd9', 'add9', 'madd9', 'm/ma7', 'mMaj7', '9', '9no5', 'm9', 'maj9', 'M9', '6add9', '69', 'm69',
  '11', 'm11', '13', 'm13', 'maj13', '7add6', '7sus4', '9sus4', '7b9', '7#9', '7#11', '7b13', '7#5', '7b5',
  'alt7', 'M7b5', 'M7#11', 'maj7#11', '7no5',
]);
const isExotic = (c: { quality: Quality; otherSuffix: string }) => c.quality === 'other' && !COMMON_OTHER.has(c.otherSuffix);

/** One interpretation of the held notes, before ranking. */
interface Candidate {
  rootPc: number;
  quality: Quality;
  /** tonal's chord type name, used later to spell the chord tones. */
  tonalType: string;
  otherSuffix: string;
  /** Position in tonal's own result list — the final tie-breaker. */
  tonalIndex: number;
}

/**
 * Turn tonal's symbols ("Am7/C", "CM", "C7no5") into structured candidates.
 * A "/C" at the end is just the bass, which we already know, so it's
 * dropped. Careful: tonal writes the minor-major seventh as "Cm/ma7", where
 * the slash is part of the name, so only a slash followed by a note *at
 * the end* counts as a bass.
 *
 * Candidates that read oddly are dropped here (see `sensible`), so a plainer
 * reading, or none, wins instead.
 */
function parseCandidates(symbols: string[], pcs: readonly number[], bassPc: number): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  symbols.forEach((symbol, tonalIndex) => {
    const m = /^([A-G][#b]*)(.*?)(?:\/([A-G][#b]*))?$/.exec(symbol);
    if (!m) return;
    const [, rootName, suffix] = m;
    const chordPart = rootName + suffix;
    const chord = Chord.get(chordPart);
    const tonalType = chord.type;
    const quality = TONAL_TYPE_TO_QUALITY[tonalType] ?? 'other';
    const rootPc = pcOf(rootName);
    if (!sensible(quality, quality === 'other' ? suffix : '', rootPc, chord.notes.map(pcOf), pcs, bassPc)) return;
    const id = `${rootPc}:${quality}:${quality === 'other' ? prettySuffix(suffix) : ''}`;
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ rootPc, quality, tonalType, otherSuffix: quality === 'other' ? suffix : '', tonalIndex });
  });
  return out;
}

/**
 * Would a player actually call these notes this? tonal will find *a* name
 * for almost anything; these rules throw out the far-fetched ones.
 *
 *  - A bass note that isn't in the chord ("D♭m/C" for C-D♭-E) only makes
 *    sense with a real chord on top of it: at least three of the chord's
 *    notes above the bass (D/C over C-D-F♯-A is fine).
 *  - An exotic chord type (not one of `COMMON_OTHER`, like "m♭6M7") has to
 *    be in root position: "D♭m♭6M7/A" for A-C-C♯-E is a stretch nobody
 *    would write. Common colour chords may be inverted (Cadd9/E), given at
 *    least four notes.
 */
function sensible(
  quality: Quality,
  otherSuffix: string,
  rootPc: number,
  tones: readonly number[],
  pcs: readonly number[],
  bassPc: number,
): boolean {
  if (!tones.includes(bassPc)) {
    const onTop = pcs.filter((pc) => pc !== bassPc && tones.includes(pc)).length;
    if (onTop < 3) return false;
  }
  if (quality === 'other' && rootPc !== bassPc) {
    // Inverted colour chords need enough notes to be heard as one: three
    // notes are never "D♭m(maj7)/C" (C-D♭-E). Exotic ones stay upright.
    if (isExotic({ quality, otherSuffix }) || pcs.length <= 3) return false;
  }
  return true;
}

/**
 * Pick the most musically likely reading. Candidates are sorted by, in order:
 *
 *  1. Not exotic. A tier-3 "other" chord only wins if nothing plainer fits.
 *     (Otherwise E♭-G-B♭ in C could come out as "Gm♯5" just because G is
 *     in the key.)
 *  2. Root is diatonic to the key — the spec's main rule. In C, B-D-F-A♭ is
 *     read as B°⁷ (B is the 7) rather than A♭°⁷.
 *  3. A score of quality tier + a penalty of 1.5 when the root isn't the bass
 *     note. The penalty makes the bass a strong hint without overruling
 *     everything: C-E-G-A over a C bass is C6 (2 + 0) rather than Am7
 *     (1 + 1.5); the same notes over an A bass are Am7 (1 + 0) rather than
 *     C6 (2 + 1.5). But a plain inverted triad, E-G-C, stays a C chord
 *     (0 + 1.5) instead of the exotic Em♯5 (3 + 0).
 *  4. tonal's own order.
 */
function rankCandidates(candidates: Candidate[], key: KeyName, bassPc: number): Candidate[] {
  const sortKey = (c: Candidate) => [
    isExotic(c) ? 1 : 0,
    isDiatonic(degreeOf(c.rootPc, key), key) ? 0 : 1,
    (c.quality === 'other' && !isExotic(c) ? 2 : QUALITY_TIER[c.quality]) + (c.rootPc === bassPc ? 0 : 1.5),
    c.tonalIndex,
  ];
  return [...candidates].sort((a, b) => {
    const ka = sortKey(a);
    const kb = sortKey(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
}

const INVERSION_NAMES = ['Root position', '1st inversion', '2nd inversion', '3rd inversion'];

/** Our qualities → a tonal chord type name (to spell the chord's tones). */
const QUALITY_TO_TONAL = Object.fromEntries(Object.entries(TONAL_TYPE_TO_QUALITY).map(([t, q]) => [q, t])) as Readonly<
  Record<Exclude<Quality, 'other'>, string>
>;

/** A chord's letter name in parts: "B♭" + "m7" + "/D". */
export interface LetterName {
  /** Root for display: "B♭". */
  root: string;
  /** Quality suffix: "m7", "" for a major triad. */
  suffix: string;
  /** Bass after the slash for display ("D"), or null in root position. */
  bass: string | null;
  /** The whole thing: "B♭m7/D". */
  text: string;
  /** ASCII root spelling ("Bb"), and the chord's tones spelled from it (tonal's). */
  rootAscii: string;
  tones: string[];
  /** ASCII bass spelling, or null in root position. */
  bassAscii: string | null;
}

/**
 * The letter name of a chord given in key terms (its root's and bass's
 * semitones above the tonic). Used for held chords *and* chart chords, so
 * they're always spelled alike, and a chart re-spells itself when the key
 * changes.
 *
 * Spelling: an in-key root takes the key's spelling; a chromatic root
 * follows its Nashville number (a ♭3 chord in C is E♭, never D♯; a ♯7 in A
 * minor is G♯). The bass is spelled as a chord tone when it is one (D7/F♯,
 * not D7/G♭), otherwise the same way as a root.
 */
export function letterName(
  degree: number,
  quality: Quality,
  otherSuffix: string | undefined,
  bassDegree: number | null | undefined,
  key: KeyName,
  tonalType?: string,
): LetterName {
  const spell = (d: number) => {
    const acc = degreeToNumeral(d, key).accidental;
    return spellPc((tonicPc(key) + d) % 12, key, acc !== '♯', acc === '♯');
  };
  const rootAscii = spell(degree);
  const chord =
    quality === 'other'
      ? Chord.get(rootAscii + (otherSuffix ?? ''))
      : Chord.getChord(tonalType ?? QUALITY_TO_TONAL[quality], rootAscii);
  const tones = chord.notes.map(simplifyName);
  const suffix = quality === 'other' ? prettySuffix(otherSuffix ?? '') : LETTER_SUFFIX[quality];
  let bassAscii: string | null = null;
  if (bassDegree != null && bassDegree !== degree) {
    const bassPc = (tonicPc(key) + bassDegree) % 12;
    bassAscii = tones.find((t) => pcOf(t) === bassPc) ?? spell(bassDegree);
  }
  const root = prettyAccidentals(rootAscii);
  const bass = bassAscii && prettyAccidentals(bassAscii);
  return { root, suffix, bass, text: `${root}${suffix}${bass ? `/${bass}` : ''}`, rootAscii, tones, bassAscii };
}

/**
 * tonal interval ("3M", "7m", "5d") → a player-friendly label ("3", "♭7", "♭5").
 * The root itself is "R".
 */
function intervalLabel(tonalInterval: string): string {
  const m = /^(\d+)([PMmdA])$/.exec(tonalInterval);
  if (!m) return tonalInterval;
  const [, num, q] = m;
  if (num === '1') return 'R';
  if (q === 'm') return `♭${num}`;
  if (q === 'd') return num === '7' ? '𝄫7' : `♭${num}`;
  if (q === 'A') return `♯${num}`;
  return num;
}

/**
 * Analyse the held notes in a key. Returns null when there's nothing to name
 * (fewer than two distinct notes, or a cluster tonal can't read as a chord).
 *
 * @param midiNotes currently held MIDI note numbers, any order, duplicates ok
 */
export function analyzeChord(midiNotes: readonly number[], key: KeyName): ChordAnalysis | null {
  // 1. Pitch classes, lowest note first. The lowest *sounding* note is the
  //    bass — that's what decides inversions, regardless of which pitch class
  //    it is.
  const sorted = [...new Set(midiNotes)].sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  const bassPc = sorted[0] % 12;
  const pcsLowToHigh: number[] = [];
  for (const n of sorted) if (!pcsLowToHigh.includes(n % 12)) pcsLowToHigh.push(n % 12);
  if (pcsLowToHigh.length < 2) return null;
  // Two notes are an interval, not a chord, with one exception players do
  // name: a fifth with the root at the bottom is a power chord (C5).
  if (pcsLowToHigh.length === 2 && (pcsLowToHigh[1] - pcsLowToHigh[0] + 12) % 12 !== 7) return null;

  // 2. Name them for tonal. tonal treats the first note as the bass, so the
  //    order matters: it's how "CM/E" comes back for a first inversion.
  const names = pcsLowToHigh.map((pc) => spellPc(pc, key));

  // 3. Detect and rank. `assumePerfectFifth` lets tonal recognise a 7th chord
  //    with the fifth left out (C-E-B♭ → C7), which pianists do all the time.
  const candidates = parseCandidates(Chord.detect(names, { assumePerfectFifth: true }), pcsLowToHigh, bassPc);
  if (candidates.length === 0) return null;
  const best = rankCandidates(candidates, key, bassPc)[0];

  // 4. Nashville number from the root's distance above the tonic — plus the
  //    bass note's number after a slash for inversions ("1/3").
  const degree = degreeOf(best.rootPc, key);
  const bassDegree = bassPc === best.rootPc ? null : degreeOf(bassPc, key);
  const nashville = nashvilleSymbol(degree, best.quality, best.otherSuffix, bassDegree, key);

  // 5. The letter name (see `letterName`: root spelled by the key and its
  //    number, the chord's tones spelled from the root — tonal knows
  //    D7 = D F♯ A C).
  const name = letterName(degree, best.quality, best.otherSuffix, bassDegree, key, best.tonalType);
  const chord =
    best.quality === 'other' ? Chord.get(name.rootAscii + best.otherSuffix) : Chord.getChord(best.tonalType, name.rootAscii);

  // Use the chord-tone spellings for the held notes — simplified, so A♭
  // minor reads A♭ B E♭, not A♭ C♭ E♭. Anything that isn't a chord tone
  // falls back to the key spelling (the bass to its slash spelling).
  const spellings: Record<number, string> = {};
  const chordToneIndex: Record<number, number> = {};
  chord.notes.forEach((n, i) => {
    const pc = pcOf(n);
    chordToneIndex[pc] = i;
    spellings[pc] = simplifyName(n);
  });
  if (name.bassAscii) spellings[bassPc] ??= name.bassAscii;
  for (const pc of pcsLowToHigh) spellings[pc] ??= spellPc(pc, key);
  const bassName = prettyAccidentals(spellings[bassPc]);

  const bassIdx = chordToneIndex[bassPc];
  const intervals = pcsLowToHigh
    .filter((pc) => chordToneIndex[pc] !== undefined && chord.intervals[chordToneIndex[pc]])
    .map((pc) => intervalLabel(chord.intervals[chordToneIndex[pc]]));

  return {
    number: nashville.text,
    nashville,
    quality: best.quality,
    otherSuffix: best.otherSuffix,
    degree,
    bassDegree,
    root: name.root,
    chordSymbol: name.text,
    functionName: functionName(degree, key),
    notes: pcsLowToHigh.map((pc) => prettyAccidentals(spellings[pc])),
    bass: bassName,
    inversion: bassIdx === undefined ? null : (INVERSION_NAMES[bassIdx] ?? null),
    intervals,
    spellings,
  };
}
