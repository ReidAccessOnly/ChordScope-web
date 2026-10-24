/**
 * Tap tempo that settles instead of jumping around, and gets *more* accurate
 * the longer you tap.
 *
 *  - Nothing changes until you've tapped MIN_TAPS times (three gaps), so the
 *    first, usually hesitant, gap can't set a silly tempo on its own.
 *  - The beat length is total time ÷ total beats over every steady gap, not
 *    an average of a few gaps: each tap's wobble (±20 ms is normal) is then
 *    spread over the whole run, so 30 taps land within a fraction of a BPM
 *    where 4 taps can be 2–3 BPM out, enough to drift a beat behind a song.
 *  - Gaps are measured against the median gap: one that's about two beats
 *    long counts as two (a missed tap), and one that's neither (a rushed or
 *    late tap) is left out.
 *  - Up to MAX_TAPS taps count. If your last few taps agree with each other
 *    but not with the ones before, the tempo has changed: the old taps go.
 *  - A pause of RESET_MS starts a fresh count.
 */

export const MIN_TAPS = 4;
export const MAX_TAPS = 32;
export const RESET_MS = 2000;
/** How far (in beats) a gap may be from a whole number of beats and still count. */
const SLACK = 0.2;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};

const gapsOf = (taps: readonly number[]) => taps.slice(1).map((t, i) => t - taps[i]);

/** Add a tap (a timestamp in ms) to the running list. */
export function addTap(taps: readonly number[], now: number): number[] {
  const last = taps[taps.length - 1];
  if (last === undefined || now - last > RESET_MS) return [now];
  let next = [...taps, now].slice(-MAX_TAPS);

  // A new tempo? The last three gaps agree with each other but are all off
  // from the older taps → keep just the new ones.
  const gaps = gapsOf(next);
  if (gaps.length >= 6) {
    const recent = gaps.slice(-3);
    const r = median(recent);
    const older = median(gaps.slice(0, -3));
    const agree = recent.every((g) => Math.abs(g - r) <= r * SLACK);
    const off = recent.every((g) => Math.abs(g - older) > older * SLACK);
    if (agree && off) next = next.slice(-4);
  }
  return next;
}

/** The tempo the taps describe, rounded to a whole BPM, or null if there aren't enough yet. */
export function tempoFromTaps(taps: readonly number[]): number | null {
  if (taps.length < MIN_TAPS) return null;
  const gaps = gapsOf(taps);
  const m = median(gaps);
  let time = 0;
  let beats = 0;
  for (const g of gaps) {
    const b = Math.round(g / m);
    if (b >= 1 && b <= 2 && Math.abs(g / m - b) <= SLACK) {
      time += g;
      beats += b;
    }
  }
  return beats ? Math.round((60000 * beats) / time) : null;
}
