/**
 * Scales and modes the key picker offers, and how each one numbers chords.
 *
 * Every scale is described in semitones above its tonic. Two lists matter:
 *
 *  - `notes`: the notes of the scale itself — used to highlight the keyboard.
 *  - `parent`: the SEVEN-note scale chords are numbered from. For a
 *    7-note scale that's itself. The pentatonic and blues scales have 5–6
 *    notes, which doesn't give a sensible 1–7, so they number from their
 *    parent (major pentatonic → major; minor pentatonic / blues → minor).
 *
 * `relMajor` is how far above the tonic the relative major is (A minor → C
 * is +3), for players who number minor songs from the relative major.
 */

export type ScaleId =
  | 'major'
  | 'minor'
  | 'harmonic-minor'
  | 'melodic-minor'
  | 'dorian'
  | 'phrygian'
  | 'lydian'
  | 'mixolydian'
  | 'locrian'
  | 'major-pentatonic'
  | 'minor-pentatonic'
  | 'blues';

export interface ScaleDef {
  id: ScaleId;
  label: string;
  group: 'Major & minor' | 'Modes' | 'Pentatonic & blues';
  notes: readonly number[];
  parent: readonly number[];
  /** tonal's name for the parent scale, used to spell its notes. */
  tonalParent: string;
  relMajor: number;
}

export const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11] as const;
const MINOR = [0, 2, 3, 5, 7, 8, 10] as const;

export const SCALES: Record<ScaleId, ScaleDef> = {
  major: { id: 'major', label: 'Major', group: 'Major & minor', notes: MAJOR_STEPS, parent: MAJOR_STEPS, tonalParent: 'major', relMajor: 0 },
  minor: { id: 'minor', label: 'Minor', group: 'Major & minor', notes: MINOR, parent: MINOR, tonalParent: 'minor', relMajor: 3 },
  'harmonic-minor': {
    id: 'harmonic-minor',
    label: 'Harmonic minor',
    group: 'Major & minor',
    notes: [0, 2, 3, 5, 7, 8, 11],
    parent: [0, 2, 3, 5, 7, 8, 11],
    tonalParent: 'harmonic minor',
    relMajor: 3,
  },
  'melodic-minor': {
    id: 'melodic-minor',
    label: 'Melodic minor',
    group: 'Major & minor',
    notes: [0, 2, 3, 5, 7, 9, 11],
    parent: [0, 2, 3, 5, 7, 9, 11],
    tonalParent: 'melodic minor',
    relMajor: 3,
  },
  dorian: { id: 'dorian', label: 'Dorian', group: 'Modes', notes: [0, 2, 3, 5, 7, 9, 10], parent: [0, 2, 3, 5, 7, 9, 10], tonalParent: 'dorian', relMajor: 10 },
  phrygian: { id: 'phrygian', label: 'Phrygian', group: 'Modes', notes: [0, 1, 3, 5, 7, 8, 10], parent: [0, 1, 3, 5, 7, 8, 10], tonalParent: 'phrygian', relMajor: 8 },
  lydian: { id: 'lydian', label: 'Lydian', group: 'Modes', notes: [0, 2, 4, 6, 7, 9, 11], parent: [0, 2, 4, 6, 7, 9, 11], tonalParent: 'lydian', relMajor: 7 },
  mixolydian: {
    id: 'mixolydian',
    label: 'Mixolydian',
    group: 'Modes',
    notes: [0, 2, 4, 5, 7, 9, 10],
    parent: [0, 2, 4, 5, 7, 9, 10],
    tonalParent: 'mixolydian',
    relMajor: 5,
  },
  locrian: { id: 'locrian', label: 'Locrian', group: 'Modes', notes: [0, 1, 3, 5, 6, 8, 10], parent: [0, 1, 3, 5, 6, 8, 10], tonalParent: 'locrian', relMajor: 1 },
  'major-pentatonic': {
    id: 'major-pentatonic',
    label: 'Major pentatonic',
    group: 'Pentatonic & blues',
    notes: [0, 2, 4, 7, 9],
    parent: MAJOR_STEPS,
    tonalParent: 'major',
    relMajor: 0,
  },
  'minor-pentatonic': {
    id: 'minor-pentatonic',
    label: 'Minor pentatonic',
    group: 'Pentatonic & blues',
    notes: [0, 3, 5, 7, 10],
    parent: MINOR,
    tonalParent: 'minor',
    relMajor: 3,
  },
  blues: { id: 'blues', label: 'Blues', group: 'Pentatonic & blues', notes: [0, 3, 5, 6, 7, 10], parent: MINOR, tonalParent: 'minor', relMajor: 3 },
};

export const SCALE_LIST: readonly ScaleDef[] = Object.values(SCALES);

/** Does this scale feel minor (a minor 3rd above the tonic)? Decides tonic spellings like C♯ vs D♭. */
export const isMinorish = (id: ScaleId) => SCALES[id].parent.includes(3) && !SCALES[id].parent.includes(4);
