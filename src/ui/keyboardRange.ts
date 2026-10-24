/**
 * Which part of the piano the on-screen keyboard shows.
 *
 * It starts at C3–C5. Play anything outside that and it grows straight away —
 * in whole octaves, so a note just past the edge doesn't produce an odd
 * half-octave keyboard — and the keys narrow to fit. It never shrinks on its
 * own (that would make it jump about while you play); the "Reset keyboard"
 * button takes it back to C3–C5.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export interface KeyRange {
  low: number;
  high: number;
}

export const DEFAULT_RANGE: KeyRange = { low: 48, high: 72 }; // C3–C5
/** An 88-key piano: A0 to C8. */
export const PIANO_RANGE: KeyRange = { low: 21, high: 108 };

const floorToC = (n: number) => n - (n % 12);
const ceilToC = (n: number) => (n % 12 === 0 ? n : n + (12 - (n % 12)));

/** The smallest range (in whole octaves) that contains `current` and every note. */
export function expandRange(current: KeyRange, notes: readonly number[]): KeyRange {
  if (notes.length === 0) return current;
  const lo = Math.min(...notes);
  const hi = Math.max(...notes);
  return {
    low: Math.max(PIANO_RANGE.low, Math.min(current.low, floorToC(lo))),
    high: Math.min(PIANO_RANGE.high, Math.max(current.high, ceilToC(hi))),
  };
}

export const sameRange = (a: KeyRange, b: KeyRange) => a.low === b.low && a.high === b.high;

export function useKeyboardRange(sounding: readonly number[]) {
  const [range, setRange] = useState<KeyRange>(DEFAULT_RANGE);
  const soundingRef = useRef(sounding);
  soundingRef.current = sounding;

  // Grow to fit whatever is sounding. Never shrink here.
  useEffect(() => {
    setRange((r) => {
      const next = expandRange(r, sounding);
      return sameRange(next, r) ? r : next;
    });
  }, [sounding]);

  /** Back to C3–C5 (still wide enough for anything held right now). */
  const reset = useCallback(() => {
    setRange((r) => {
      const next = expandRange(DEFAULT_RANGE, soundingRef.current);
      return sameRange(next, r) ? r : next;
    });
  }, []);

  return { range, reset };
}
