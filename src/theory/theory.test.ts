import { describe, expect, it } from 'vitest';
import { analyzeChord } from './detect';
import { degreeOf, prettyAccidentals, spellPc, type KeyName } from './keys';
import { degreeToNumeral, functionName, nashvilleSymbol } from './nashville';

// Helpers: build MIDI chords from note names so the tests read like music.
const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
/** "Eb4" → 63 */
function midi(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name)!;
  const acc = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return 12 * (Number(m[3]) + 1) + PC[m[1]] + acc;
}
const chord = (...names: string[]) => names.map(midi);
const num = (notes: number[], key: KeyName) => analyzeChord(notes, key)?.number;

describe('degree → Nashville numeral', () => {
  it('maps the major scale to 1–7', () => {
    expect([0, 2, 4, 5, 7, 9, 11].map((d) => degreeToNumeral(d).numeral)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
  });
  it('maps chromatic degrees to flats', () => {
    expect([1, 3, 6, 8, 10].map((d) => nashvilleSymbol(d, 'major').text)).toEqual(['♭2', '♭3', '♭5', '♭6', '♭7']);
  });
  it('names diatonic functions only', () => {
    expect(functionName(7)).toBe('Dominant');
    expect(functionName(11)).toBe('Leading tone');
    expect(functionName(10)).toBeNull();
  });
  it('rejects out-of-range degrees', () => {
    expect(() => degreeToNumeral(12)).toThrow(RangeError);
  });
});

describe('quality suffixes', () => {
  it.each([
    ['major', '5'],
    ['dom7', '5⁷'],
    ['minor', '5-'],
    ['min7', '5-⁷'],
    ['maj7', '5△⁷'],
    ['dim', '5°'],
    ['halfdim', '5ø'],
    ['aug', '5+'],
    ['sus4', '5sus'],
    ['six', '5⁶'],
    ['min6', '5-⁶'],
  ] as const)('%s → %s', (quality, text) => {
    expect(nashvilleSymbol(7, quality).text).toBe(text);
  });
});

describe('spelling', () => {
  it('uses the key spelling for diatonic notes — but never C♭, F♭, E♯ or B♯', () => {
    expect(spellPc(11, 'Gb')).toBe('B'); // the 4 of G♭ is written B, not C♭
    expect(spellPc(6, 'D')).toBe('F#');
    expect(spellPc(10, 'F')).toBe('Bb');
  });
  it('uses flats for chromatic roots even in sharp keys', () => {
    expect(spellPc(3, 'C', true)).toBe('Eb');
    expect(spellPc(10, 'G', true)).toBe('Bb');
  });
  it('pretty-prints accidentals without touching suffixes', () => {
    expect(prettyAccidentals('Bbm7')).toBe('B♭m7');
    expect(prettyAccidentals('F#')).toBe('F♯');
    expect(prettyAccidentals('Cadd9')).toBe('Cadd9');
  });
  it('measures degrees from the tonic', () => {
    expect(degreeOf(2, 'G')).toBe(7); // D is the 5 of G
  });
});

describe('I–IV–V in several keys', () => {
  it('C: C F G → 1 4 5', () => {
    expect(num(chord('C4', 'E4', 'G4'), 'C')).toBe('1');
    expect(num(chord('F4', 'A4', 'C5'), 'C')).toBe('4');
    expect(num(chord('G4', 'B4', 'D5'), 'C')).toBe('5');
  });
  it('G: G C D → 1 4 5', () => {
    expect(num(chord('G3', 'B3', 'D4'), 'G')).toBe('1');
    expect(num(chord('C4', 'E4', 'G4'), 'G')).toBe('4');
    expect(num(chord('D4', 'F#4', 'A4'), 'G')).toBe('5');
  });
  it('E♭: E♭ A♭ B♭ → 1 4 5', () => {
    expect(num(chord('Eb4', 'G4', 'Bb4'), 'Eb')).toBe('1');
    expect(num(chord('Ab3', 'C4', 'Eb4'), 'Eb')).toBe('4');
    expect(num(chord('Bb3', 'D4', 'F4'), 'Eb')).toBe('5');
  });
  it('the same shape is a different number in a different key', () => {
    const g = chord('G3', 'B3', 'D4');
    expect(num(g, 'C')).toBe('5');
    expect(num(g, 'D')).toBe('4');
    expect(num(g, 'G')).toBe('1');
  });
});

describe('ii–V–I', () => {
  it('in C: Dm7 G7 Cmaj7 → 2-⁷ 5⁷ 1△⁷', () => {
    const dm7 = analyzeChord(chord('D4', 'F4', 'A4', 'C5'), 'C')!;
    const g7 = analyzeChord(chord('G3', 'B3', 'D4', 'F4'), 'C')!;
    const cmaj7 = analyzeChord(chord('C4', 'E4', 'G4', 'B4'), 'C')!;
    expect([dm7.number, g7.number, cmaj7.number]).toEqual(['2-⁷', '5⁷', '1△⁷']);
    expect([dm7.chordSymbol, g7.chordSymbol, cmaj7.chordSymbol]).toEqual(['Dm7', 'G7', 'Cmaj7']);
    expect([dm7.functionName, g7.functionName, cmaj7.functionName]).toEqual(['Supertonic', 'Dominant', 'Tonic']);
  });
  it('in B♭: Cm7 F7 B♭maj7', () => {
    expect(num(chord('C4', 'Eb4', 'G4', 'Bb4'), 'Bb')).toBe('2-⁷');
    expect(num(chord('F3', 'A3', 'C4', 'Eb4'), 'Bb')).toBe('5⁷');
    expect(analyzeChord(chord('Bb3', 'D4', 'F4', 'A4'), 'Bb')?.chordSymbol).toBe('B♭maj7');
  });
  it('recognises a dominant with the fifth left out (C-E-B♭ → C7)', () => {
    expect(analyzeChord(chord('C4', 'E4', 'Bb4'), 'F')?.number).toBe('5⁷');
  });
});

describe('minor chords', () => {
  it('vi, ii and iii in C', () => {
    expect(num(chord('A3', 'C4', 'E4'), 'C')).toBe('6-');
    expect(num(chord('D4', 'F4', 'A4'), 'C')).toBe('2-');
    expect(num(chord('E4', 'G4', 'B4'), 'C')).toBe('3-');
  });
  it('minor 7 on the 6', () => {
    expect(num(chord('A3', 'C4', 'E4', 'G4'), 'C')).toBe('6-⁷');
  });
  it('spells minor chords in flat keys', () => {
    expect(analyzeChord(chord('G3', 'Bb3', 'D4'), 'F')?.chordSymbol).toBe('Gm');
  });
});

describe('chromatic roots', () => {
  it('♭7 in C is B♭ major', () => {
    const a = analyzeChord(chord('Bb3', 'D4', 'F4'), 'C')!;
    expect(a.number).toBe('♭7');
    expect(a.chordSymbol).toBe('B♭');
    expect(a.functionName).toBeNull();
  });
  it('♭3 in G is B♭, spelled with a flat', () => {
    expect(analyzeChord(chord('Bb3', 'D4', 'F4'), 'G')?.number).toBe('♭3');
  });
  it('a dominant on a flat degree: B♭7 in C → ♭7⁷', () => {
    expect(num(chord('Bb3', 'D4', 'F4', 'Ab4'), 'C')).toBe('♭7⁷');
  });
  it('♭6 in E (C major)', () => {
    expect(analyzeChord(chord('C4', 'E4', 'G4'), 'E')?.number).toBe('♭6');
  });
  it('spells a secondary dominant with a sharp: D7 in C has F♯', () => {
    const a = analyzeChord(chord('D4', 'F#4', 'A4', 'C5'), 'C')!;
    expect(a.number).toBe('2⁷');
    expect(a.notes).toEqual(['D', 'F♯', 'A', 'C']);
  });
});

describe('inversions', () => {
  it('writes inversions as Nashville slash chords', () => {
    expect(num(chord('C4', 'E4', 'G4'), 'C')).toBe('1');
    expect(num(chord('E3', 'G3', 'C4'), 'C')).toBe('1/3');
    expect(num(chord('G3', 'C4', 'E4'), 'C')).toBe('1/5');
    expect(num(chord('B2', 'D3', 'G3'), 'C')).toBe('5/7');
  });
  it('keeps the root number the same in every inversion', () => {
    expect(analyzeChord(chord('E3', 'G3', 'C4'), 'C')?.nashville.numeral).toBe('1');
    expect(analyzeChord(chord('G3', 'C4', 'E4'), 'C')?.nashville.numeral).toBe('1');
  });
  it('uses a flat for a chromatic bass note', () => {
    expect(num(chord('Bb2', 'C3', 'E3', 'G3'), 'C')).toBe('1⁷/♭7');
  });
  it('reports the inversion and slash bass', () => {
    const first = analyzeChord(chord('E3', 'G3', 'C4'), 'C')!;
    expect(first.inversion).toBe('1st inversion');
    expect(first.chordSymbol).toBe('C/E');
    expect(analyzeChord(chord('G3', 'C4', 'E4'), 'C')?.inversion).toBe('2nd inversion');
  });
  it('a dominant 7th in 3rd inversion is still 5⁷', () => {
    const a = analyzeChord(chord('F3', 'G3', 'B3', 'D4'), 'C')!;
    expect(a.number).toBe('5⁷/4');
    expect(a.nashville.numeral).toBe('5');
    expect(a.inversion).toBe('3rd inversion');
    expect(a.chordSymbol).toBe('G7/F');
  });
  it('lists intervals above the root, low to high', () => {
    expect(analyzeChord(chord('E3', 'G3', 'C4'), 'C')?.intervals).toEqual(['3', '5', 'R']);
    expect(analyzeChord(chord('G3', 'B3', 'D4', 'F4'), 'C')?.intervals).toEqual(['R', '3', '5', '♭7']);
  });
});

describe('names players write', () => {
  it('keeps every note of a minor-major seventh', () => {
    const a = analyzeChord(chord('C4', 'Eb4', 'B4'), 'C')!;
    expect(a.chordSymbol).toBe('Cm(maj7)'); // was cut to "Cm"
    expect(a.nashville.main).toBe('-');
    expect(analyzeChord(chord('A3', 'C4', 'Ab4'), 'C')).not.toMatchObject({ chordSymbol: 'Am/C' });
  });
  it('writes unusual suffixes readably', () => {
    expect(analyzeChord(chord('C4', 'E4', 'Gb4'), 'C')?.chordSymbol).toBe('C(♭5)');
    expect(analyzeChord(chord('C4', 'E4', 'G4', 'D5'), 'C')?.chordSymbol).toBe('Cadd9');
    expect(analyzeChord(chord('C4', 'E4', 'G4', 'Bb4', 'Db5'), 'C')?.chordSymbol).toBe('C7♭9');
  });
  it('names everyday colour chords the usual way, inversions included', () => {
    expect(analyzeChord(chord('E3', 'G4', 'C5', 'D5'), 'C')?.chordSymbol).toBe('Cadd9/E'); // not "Em7♯5"
    expect(analyzeChord(chord('G2', 'F4', 'B4', 'E5'), 'C')?.chordSymbol).toBe('G13'); // not "G7add6"
    expect(analyzeChord(chord('C3', 'G3', 'D4', 'E4', 'A4'), 'C')?.chordSymbol).toBe('C6/9');
    expect(analyzeChord(chord('A3', 'C4', 'C#4', 'E4'), 'C')).toBeNull(); // not "D♭m♭6M7/A"
  });
});

describe('ambiguous note sets', () => {
  it('C-E-G-A is C6 over C, Am7 over A', () => {
    expect(analyzeChord(chord('C4', 'E4', 'G4', 'A4'), 'C')?.chordSymbol).toBe('C6');
    expect(analyzeChord(chord('A3', 'C4', 'E4', 'G4'), 'C')?.chordSymbol).toBe('Am7');
  });
  it('prefers a diatonic root for symmetric chords: B°⁷ in C', () => {
    expect(num(chord('B3', 'D4', 'F4', 'Ab4'), 'C')).toBe('7°⁷');
  });
  it('reads half-diminished and augmented', () => {
    expect(num(chord('B3', 'D4', 'F4', 'A4'), 'C')).toBe('7ø');
    expect(num(chord('G3', 'B3', 'D#4'), 'C')).toBe('5+');
  });
  it('reads sus chords by the bass', () => {
    expect(num(chord('G3', 'C4', 'D4'), 'C')).toBe('5sus');
    expect(num(chord('C4', 'D4', 'G4'), 'C')).toBe('1sus2');
  });
  it('does not pick an exotic reading when a plain one exists', () => {
    expect(num(chord('Eb4', 'G4', 'Bb4'), 'C')).toBe('♭3');
  });
});

describe('no chord', () => {
  it('returns null for nothing or a single note', () => {
    expect(analyzeChord([], 'C')).toBeNull();
    expect(analyzeChord([60], 'C')).toBeNull();
    expect(analyzeChord([60, 72], 'C')).toBeNull(); // octave = one pitch class
  });
  it('leaves two notes as an interval, except a power chord', () => {
    expect(analyzeChord(chord('C4', 'E4'), 'C')).toBeNull();
    expect(analyzeChord(chord('C4', 'F4'), 'C')).toBeNull(); // not "F5/C"
    expect(analyzeChord(chord('C4', 'G4'), 'C')?.chordSymbol).toBe('C5');
  });
  it("doesn't invent a chord over a bass note that isn't in it", () => {
    expect(analyzeChord(chord('C4', 'Db4', 'E4'), 'C')).toBeNull(); // not "D♭m/C"
    expect(analyzeChord(chord('C4', 'D4', 'Ab4'), 'C')).toBeNull(); // not "A♭M♭5/C"
    // …but a whole chord on top of a bass still reads as a slash chord.
    expect(analyzeChord(chord('C3', 'D4', 'F#4', 'A4'), 'C')?.chordSymbol).toMatch(/^D7?\/C$/);
  });
  it('ignores doubled notes', () => {
    expect(num(chord('C3', 'C4', 'E4', 'G4', 'C5'), 'C')).toBe('1');
  });
});
