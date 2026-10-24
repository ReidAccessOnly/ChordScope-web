import { describe, expect, it } from 'vitest';
import { analyzeChord } from '../theory/detect';
import { layoutChord, splitHands, staffStep } from './layout';

describe('staffStep', () => {
  it('puts E4 on the bottom line and F5 on the top', () => {
    expect(staffStep(64, 'E').step).toBe(0);
    expect(staffStep(77, 'F').step).toBe(8);
  });
  it('puts middle C one ledger line below', () => {
    expect(staffStep(60, 'C').step).toBe(-2);
  });
  it('places accidentals by letter, not by pitch', () => {
    expect(staffStep(66, 'F#')).toMatchObject({ step: 1, accidental: '♯' });
    expect(staffStep(66, 'Gb')).toMatchObject({ step: 2, accidental: '♭' });
  });
  it('handles C♭ and B♯ crossing the octave', () => {
    expect(staffStep(59, 'Cb')).toMatchObject({ step: -2, octave: 4 }); // written C♭4, sounds B3
    expect(staffStep(60, 'B#')).toMatchObject({ step: -3, octave: 3 }); // written B♯3, sounds C4
  });
});

describe('grand staff', () => {
  it('keeps a chord around middle C together on the treble staff', () => {
    expect(splitHands([60, 64, 67])).toEqual({ treble: [60, 64, 67], bass: [] });
    expect(splitHands([55, 59, 62])).toEqual({ treble: [55, 59, 62], bass: [] }); // G3 B3 D4
  });
  it('keeps a low chord together on the bass staff', () => {
    expect(splitHands([52, 55, 60])).toEqual({ treble: [], bass: [52, 55, 60] }); // E3 G3 C4
    expect(splitHands([36, 40, 43])).toEqual({ treble: [], bass: [36, 40, 43] });
  });
  it('splits a two-hand voicing at middle C', () => {
    expect(splitHands([36, 43, 64, 67, 72])).toEqual({ treble: [64, 67, 72], bass: [36, 43] });
  });
  it('places notes on the bass staff: G2 on the bottom line, middle C one ledger above', () => {
    const l = layoutChord([43, 60], 'C', {}, 'bass');
    expect(l.notes.map((n) => n.step)).toEqual([0, 10]);
    expect(l.ledgerSteps).toEqual([10]);
  });
});

describe('layoutChord', () => {
  it('adds a ledger line for middle C', () => {
    const l = layoutChord([60, 64, 67], 'C');
    expect(l.ledgerSteps).toEqual([-2]);
    expect(l.notes.map((n) => n.step)).toEqual([-2, 0, 2]);
  });
  it('adds ledger lines above the staff', () => {
    expect(layoutChord([81, 84], 'C').ledgerSteps).toEqual([10, 12]); // A5, C6
  });
  it('offsets the upper note of a second', () => {
    const l = layoutChord([60, 62, 67], 'C'); // C D G
    expect(l.notes.map((n) => n.offset)).toEqual([false, true, false]);
  });
  it('separates two notes on the same step and marks the natural', () => {
    const l = layoutChord([61, 62], 'Eb'); // D♭4 and D4
    expect(l.notes.map((n) => n.step)).toEqual([-1, -1]);
    expect(l.notes.map((n) => n.offset)).toEqual([false, true]);
    expect(l.notes.map((n) => n.accidental)).toEqual(['♭', '♮']);
  });
  it('spells from the chord analysis when given (D7 → F♯)', () => {
    const notes = [62, 66, 69, 72];
    const a = analyzeChord(notes, 'C')!;
    const l = layoutChord(notes, 'C', a.spellings);
    expect(l.notes.map((n) => n.name)).toEqual(['D4', 'F#4', 'A4', 'C5']);
    expect(l.notes[1].accidental).toBe('♯');
  });
  it('uses flats in flat keys', () => {
    expect(layoutChord([70], 'F').notes[0]).toMatchObject({ accidental: '♭', name: 'Bb4' });
  });
  it('staggers accidentals that would collide', () => {
    const l = layoutChord([61, 63, 66], 'Db'); // D♭ E♭ G♭ — all flats, close together
    const cols = l.notes.map((n) => n.accidentalColumn);
    expect(new Set(cols).size).toBeGreaterThan(1);
  });
  it('shifts a low chord up an octave instead of piling up ledger lines', () => {
    const l = layoutChord([36, 40, 43], 'C'); // C2 E2 G2
    expect(l.ottava).toBeGreaterThan(0);
    expect(l.notes[0].step).toBeGreaterThanOrEqual(-7);
  });
  it('does not shift a wide two-hand voicing', () => {
    const l = layoutChord([36, 64, 67, 72], 'C');
    expect(l.ottava).toBe(0);
  });
});
