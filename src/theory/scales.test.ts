import { describe, expect, it } from 'vitest';
import { analyzeChord } from './detect';
import { type MusicKey, keyLabel, scalePcs, simplifyName, spellPc, tonicNamed } from './keys';

const PC: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const midi = (name: string) => {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name)!;
  return 12 * (Number(m[3]) + 1) + PC[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
};
const chord = (...names: string[]) => names.map(midi);
const num = (notes: number[], key: MusicKey) => analyzeChord(notes, key)?.number;

const Am: MusicKey = { tonic: 'A', scale: 'minor' };
const Am_ = (numbering: MusicKey['numbering']): MusicKey => ({ ...Am, numbering });

describe('minor keys', () => {
  it('number along the minor scale: Am F G Am → 1- 6 7 1-', () => {
    expect(num(chord('A3', 'C4', 'E4'), Am)).toBe('1-');
    expect(num(chord('F3', 'A3', 'C4'), Am)).toBe('6');
    expect(num(chord('G3', 'B3', 'D4'), Am)).toBe('7');
    expect(num(chord('D4', 'F4', 'A4'), Am)).toBe('4-');
    expect(num(chord('C4', 'E4', 'G4'), Am)).toBe('3');
  });
  it('a major V (E) is 5, and the raised leading tone is ♯7', () => {
    expect(num(chord('E3', 'G#3', 'B3'), Am)).toBe('5');
    expect(num(chord('G#3', 'B3', 'D4'), Am)).toBe('♯7°');
    expect(analyzeChord(chord('G#3', 'B3', 'D4'), Am)?.chordSymbol).toBe('G♯dim');
  });
  it('can number with flats from the parallel major instead', () => {
    expect(num(chord('F3', 'A3', 'C4'), Am_('flats'))).toBe('♭6');
    expect(num(chord('G3', 'B3', 'D4'), Am_('flats'))).toBe('♭7');
  });
  it('can number from the relative major instead', () => {
    expect(num(chord('A3', 'C4', 'E4'), Am_('relative'))).toBe('6-');
    expect(num(chord('F3', 'A3', 'C4'), Am_('relative'))).toBe('4');
    expect(num(chord('G3', 'B3', 'D4'), Am_('relative'))).toBe('5');
  });
  it('names functions in minor, with the ♭7 as the subtonic', () => {
    expect(analyzeChord(chord('A3', 'C4', 'E4'), Am)?.functionName).toBe('Tonic');
    expect(analyzeChord(chord('G3', 'B3', 'D4'), Am)?.functionName).toBe('Subtonic');
  });
  it('spells C minor with flats', () => {
    const Cm: MusicKey = { tonic: 'C', scale: 'minor' };
    expect(analyzeChord(chord('Ab3', 'C4', 'Eb4'), Cm)?.chordSymbol).toBe('A♭');
    expect(num(chord('Ab3', 'C4', 'Eb4'), Cm)).toBe('6');
  });
  it('uses C♯ minor, not D♭ minor', () => {
    expect(tonicNamed(1, 'minor')).toBe('C#');
    expect(tonicNamed(1, 'major')).toBe('Db');
  });
});

describe('modes', () => {
  it('D Dorian: Dm G → 1- 4', () => {
    const k: MusicKey = { tonic: 'D', scale: 'dorian' };
    expect(num(chord('D4', 'F4', 'A4'), k)).toBe('1-');
    expect(num(chord('G3', 'B3', 'D4'), k)).toBe('4');
  });
  it('G Mixolydian: F is 7 (the scale\u2019s own 7th), or ♭7 with flats', () => {
    const k: MusicKey = { tonic: 'G', scale: 'mixolydian' };
    expect(num(chord('F3', 'A3', 'C4'), k)).toBe('7');
    expect(num(chord('F3', 'A3', 'C4'), { ...k, numbering: 'flats' })).toBe('♭7');
  });
  it('labels keys', () => {
    expect(keyLabel(Am)).toBe('A minor');
    expect(keyLabel({ tonic: 'D', scale: 'dorian' })).toBe('D Dorian');
    expect(keyLabel('Eb')).toBe('E♭');
  });
});

describe('pentatonic and blues', () => {
  it('highlight their own notes, number from their parent scale', () => {
    expect(scalePcs({ tonic: 'A', scale: 'minor-pentatonic' })).toEqual([9, 0, 2, 4, 7]);
    expect(scalePcs({ tonic: 'A', scale: 'blues' })).toContain(3); // the blue note E♭
    expect(num(chord('F3', 'A3', 'C4'), { tonic: 'A', scale: 'blues' })).toBe('6');
  });
});

describe('practical spelling', () => {
  it('never writes C♭, F♭, E♯, B♯ or double accidentals', () => {
    expect(simplifyName('Cb')).toBe('B');
    expect(simplifyName('Fb')).toBe('E');
    expect(simplifyName('E#')).toBe('F');
    expect(simplifyName('B#')).toBe('C');
    expect(simplifyName('Bbb')).toBe('A');
    expect(simplifyName('F##')).toBe('G');
    expect(simplifyName('Eb')).toBe('Eb');
  });
  it('A♭ minor reads A♭ B E♭, not A♭ C♭ E♭', () => {
    const a = analyzeChord(chord('Ab3', 'B3', 'Eb4'), 'Eb')!;
    expect(a.chordSymbol).toBe('A♭m');
    expect(a.notes).toEqual(['A♭', 'B', 'E♭']);
  });
  it('the 4 of G♭ is B', () => {
    expect(spellPc(11, 'Gb')).toBe('B');
  });
});
