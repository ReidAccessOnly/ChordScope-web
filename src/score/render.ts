/**
 * Drawing the score with VexFlow: one grand-staff system (a line of up to
 * four bars) at a time, as an SVG.
 *
 * VexFlow's music glyphs are SVG paths, so the SVG stands on its own (the
 * PDF rasterises it). Words — chord names, section names, "×4" — are NOT
 * drawn here: they come back as labels with positions, and the page / PDF
 * sets them in their own fonts.
 *
 * VexFlow is big, so it's loaded on demand (`loadVexflow`) in its own chunk.
 */
import type { ChordSym, DisplayBar, TimeSig } from '../chart/model';
import { BARS_PER_LINE } from '../chart/model';
import { type KeyName, isFlatKey, spellPc, tonicPc, toKey } from '../theory/keys';
import { SCALES } from '../theory/scales';
import { staffStep } from '../staff/layout';
import type { ScoreBar, ScorePiece } from './quantize';

export type VexFlow = typeof import('vexflow/bravura');
export const loadVexflow = (): Promise<VexFlow> => import('vexflow/bravura');

type StaveNote = InstanceType<VexFlow['StaveNote']>;

/** A word to set on top of a system. x/y in the system's SVG pixels (y = the text baseline). */
export interface ScoreLabel {
  kind: 'chord' | 'section' | 'repeat';
  x: number;
  y: number;
  chord?: ChordSym;
  push?: boolean;
  text?: string;
}

export interface DrawnSystem {
  svg: SVGSVGElement;
  width: number;
  height: number;
  labels: ScoreLabel[];
  /** Where each bar sits, for clicking and highlighting. */
  bars: { index: number; x: number; w: number }[];
}

/** Ties still open at the end of a system: which notes, and the chart bar they continue into. */
export interface TieCarry {
  nextIndex: number;
  treble: { note: StaveNote; piece: ScorePiece } | null;
  bass: { note: StaveNote; piece: ScorePiece } | null;
}

const DOTTED = new Set([12, 6, 3]);
const DURATION: Record<number, string> = { 16: 'w', 12: 'h', 8: 'h', 6: 'q', 4: 'q', 3: '8', 2: '8', 1: '16' };

/** Room above the treble staff for chord names. */
const TOP = 46;
/** From the treble staff's y to the bass staff's y. */
const STAFF_GAP = 96;
export const SYSTEM_HEIGHT = TOP + STAFF_GAP + 100;
/** Left/right margin: the brace sits left of the staves. */
const SIDE = 24;

/** The key signature VexFlow should draw: the relative major's (modes use their parent scale's). */
export function keySignature(key: KeyName): string {
  const k = toKey(key);
  const pc = (tonicPc(k) + SCALES[k.scale].relMajor) % 12;
  const names = ['C', 'Db', 'D', 'Eb', 'E', 'F', isFlatKey(k) ? 'Gb' : 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];
  return names[pc];
}

/** midi → VexFlow key "eb/4", spelled in the key. */
function vfKey(midi: number, key: KeyName): string {
  const name = spellPc(midi % 12, key);
  const { octave } = staffStep(midi, name);
  return `${name[0].toLowerCase()}${name.slice(1)}/${octave}`;
}

function makeNote(VF: VexFlow, p: ScorePiece, clef: 'treble' | 'bass', key: KeyName): StaveNote {
  const rest = p.notes.length === 0;
  if (rest && p.wholeBar) {
    return new VF.StaveNote({ keys: [clef === 'treble' ? 'b/4' : 'd/3'], duration: 'wr', clef, align_center: true });
  }
  const dotted = DOTTED.has(p.dur);
  const duration = `${DURATION[p.dur]}${dotted ? 'd' : ''}${rest ? 'r' : ''}`;
  const keys = rest ? [clef === 'treble' ? 'b/4' : 'd/3'] : p.notes.map((n) => vfKey(n.midi, key));
  const note = new VF.StaveNote({ keys, duration, clef, auto_stem: true });
  if (dotted) VF.Dot.buildAndAttach([note], { all: true });
  return note;
}

/** Tie the notes of `a` that carry on into `b` (same pitch). Either end may be null: a tie over a line break. */
function drawTies(
  VF: VexFlow,
  ctx: ReturnType<InstanceType<VexFlow['Renderer']>['getContext']>,
  a: { note: StaveNote | null; piece: ScorePiece },
  b: { note: StaveNote | null; piece: ScorePiece },
) {
  const first: number[] = [];
  const last: number[] = [];
  a.piece.notes.forEach((n, i) => {
    if (!n.tie) return;
    const j = b.piece.notes.findIndex((m) => m.midi === n.midi);
    if (j >= 0) {
      first.push(i);
      last.push(j);
    }
  });
  if (!first.length) return;
  new VF.StaveTie({ first_note: a.note, last_note: b.note, first_indices: first, last_indices: last }).setContext(ctx).draw();
}

/**
 * Draw one system: `bars` (up to four displayed bars) of the score.
 * `tieIn` carries ties from the end of the system before.
 */
export function drawSystem(
  VF: VexFlow,
  bars: readonly DisplayBar[],
  score: readonly ScoreBar[],
  opts: { width: number; key: KeyName; timeSig: TimeSig; showTime: boolean },
  tieIn: TieCarry | null,
): { system: DrawnSystem; tieOut: TieCarry | null } {
  const { width, key, timeSig } = opts;
  const host = document.createElement('div');
  const renderer = new VF.Renderer(host, VF.Renderer.Backends.SVG);
  renderer.resize(width, SYSTEM_HEIGHT);
  const ctx = renderer.getContext();
  const sig = keySignature(key);
  const labels: ScoreLabel[] = [];
  const placed: DrawnSystem['bars'] = [];

  // The first bar carries the clefs, key (and maybe time) signature: find
  // out how wide they are, then share the rest of the line equally, sized
  // for a full line, so bars are the same width on every line.
  const probe = new VF.Stave(0, 0, 200).addClef('treble').addKeySignature(sig);
  if (opts.showTime) probe.addTimeSignature(`${timeSig.beats}/${timeSig.unit}`);
  probe.format();
  const lead = probe.getNoteStartX() - probe.getX();
  const plain = new VF.Stave(0, 0, 200);
  plain.format();
  const plainLead = plain.getNoteStartX() - plain.getX();
  const barW = (width - 2 * SIDE - (lead - plainLead)) / BARS_PER_LINE;

  let x = SIDE;
  let prev: { index: number; t: { note: StaveNote; piece: ScorePiece } | null; b: { note: StaveNote; piece: ScorePiece } | null } | null = null;
  const u16 = 16 / timeSig.unit;
  const barLen = timeSig.beats * u16;

  for (const [k, d] of bars.entries()) {
    const w = k === 0 ? barW + (lead - plainLead) : barW;
    const t = new VF.Stave(x, TOP, w);
    const b = new VF.Stave(x, TOP + STAFF_GAP, w);
    if (k === 0) {
      t.addClef('treble').addKeySignature(sig);
      b.addClef('bass').addKeySignature(sig);
      if (opts.showTime) {
        t.addTimeSignature(`${timeSig.beats}/${timeSig.unit}`);
        b.addTimeSignature(`${timeSig.beats}/${timeSig.unit}`);
      }
    }
    if (d.repeatStart) {
      t.setBegBarType(VF.Barline.type.REPEAT_BEGIN);
      b.setBegBarType(VF.Barline.type.REPEAT_BEGIN);
    }
    if (d.repeatTimes) {
      t.setEndBarType(VF.Barline.type.REPEAT_END);
      b.setEndBarType(VF.Barline.type.REPEAT_END);
    }
    t.setContext(ctx).draw();
    b.setContext(ctx).draw();
    if (k === 0) {
      new VF.StaveConnector(t, b).setType(VF.StaveConnector.type.BRACE).setContext(ctx).draw();
      new VF.StaveConnector(t, b).setType(VF.StaveConnector.type.SINGLE_LEFT).setContext(ctx).draw();
    }
    new VF.StaveConnector(t, b)
      .setType(d.repeatTimes ? VF.StaveConnector.type.BOLD_DOUBLE_RIGHT : VF.StaveConnector.type.SINGLE_RIGHT)
      .setContext(ctx)
      .draw();

    const bar = score[d.index];
    const tNotes = bar.treble.map((p) => makeNote(VF, p, 'treble', key));
    const bNotes = bar.bass.map((p) => makeNote(VF, p, 'bass', key));
    const voice = (notes: StaveNote[]) =>
      new VF.Voice({ num_beats: timeSig.beats, beat_value: timeSig.unit }).setMode(VF.Voice.Mode.SOFT).addTickables(notes);
    const tv = voice(tNotes);
    const bv = voice(bNotes);
    VF.Accidental.applyAccidentals([tv], sig);
    VF.Accidental.applyAccidentals([bv], sig);
    const groups = VF.Beam.getDefaultBeamGroups(`${timeSig.beats}/${timeSig.unit}`);
    const beams = [
      ...VF.Beam.generateBeams(tNotes.filter((_, i) => !bar.treble[i].wholeBar), { groups }),
      ...VF.Beam.generateBeams(bNotes.filter((_, i) => !bar.bass[i].wholeBar), { groups }),
    ];
    const start = Math.max(t.getNoteStartX(), b.getNoteStartX());
    t.setNoteStartX(start);
    b.setNoteStartX(start);
    new VF.Formatter().joinVoices([tv]).joinVoices([bv]).format([tv, bv], t.getNoteEndX() - start - 12);
    tv.draw(ctx, t);
    bv.draw(ctx, b);
    beams.forEach((beam) => beam.setContext(ctx).draw());

    // Ties inside the bar, and from the bar before (if it's the one before in the chart).
    const tieRun = (pieces: ScorePiece[], notes: StaveNote[], from: { note: StaveNote; piece: ScorePiece } | null | undefined) => {
      if (from && pieces.length) drawTies(VF, ctx, from, { note: notes[0], piece: pieces[0] });
      for (let i = 1; i < pieces.length; i++) drawTies(VF, ctx, { note: notes[i - 1], piece: pieces[i - 1] }, { note: notes[i], piece: pieces[i] });
    };
    const follows = prev?.index === d.index - 1;
    const carried = k === 0 && tieIn?.nextIndex === d.index ? tieIn : null;
    tieRun(bar.treble, tNotes, follows ? prev?.t : carried?.treble);
    tieRun(bar.bass, bNotes, follows ? prev?.b : carried?.bass);
    // A tie coming over the line break starts from the left edge.
    if (carried) {
      if (carried.treble && bar.treble.length) drawTies(VF, ctx, { note: null, piece: carried.treble.piece }, { note: tNotes[0], piece: bar.treble[0] });
      if (carried.bass && bar.bass.length) drawTies(VF, ctx, { note: null, piece: carried.bass.piece }, { note: bNotes[0], piece: bar.bass[0] });
    }

    // Chord names above the treble staff, over the note they start on.
    const noteX = (at16: number) => {
      const hit =
        bar.treble.findIndex((p) => p.start === at16 && p.notes.length) >= 0
          ? tNotes[bar.treble.findIndex((p) => p.start === at16 && p.notes.length)]
          : bar.bass.findIndex((p) => p.start === at16 && p.notes.length) >= 0
            ? bNotes[bar.bass.findIndex((p) => p.start === at16 && p.notes.length)]
            : null;
      if (hit) return hit.getAbsoluteX();
      return start + (at16 / barLen) * (t.getNoteEndX() - start - 12);
    };
    for (const slot of d.measure.slots) {
      if (!slot.chord) continue;
      labels.push({ kind: 'chord', x: noteX(slot.beat * u16), y: TOP + 6, chord: slot.chord, push: slot.push });
    }
    if (d.repeatTimes) labels.push({ kind: 'repeat', x: x + w, y: TOP + 6, text: `×${d.repeatTimes}` });

    placed.push({ index: d.index, x, w });
    const lastT = bar.treble.length ? { note: tNotes[tNotes.length - 1], piece: bar.treble[bar.treble.length - 1] } : null;
    const lastB = bar.bass.length ? { note: bNotes[bNotes.length - 1], piece: bar.bass[bar.bass.length - 1] } : null;
    prev = { index: d.index, t: lastT, b: lastB };
    x += w;
  }

  // Ties left hanging at the end of the line: draw their first half here,
  // and hand them to the next system.
  let tieOut: TieCarry | null = null;
  if (prev) {
    const p = prev;
    const hanging = (h: { note: StaveNote; piece: ScorePiece } | null) => (h && h.piece.notes.some((n) => n.tie) ? h : null);
    const t = hanging(p.t);
    const b = hanging(p.b);
    for (const h of [t, b]) if (h) drawTies(VF, ctx, h, { note: null, piece: { ...h.piece, notes: h.piece.notes.map((n) => ({ ...n, tie: false })) } });
    if (t || b) tieOut = { nextIndex: p.index + 1, treble: t, bass: b };
  }

  const svg = host.querySelector('svg') as SVGSVGElement;
  return { system: { svg, width, height: SYSTEM_HEIGHT, labels, bars: placed }, tieOut };
}
