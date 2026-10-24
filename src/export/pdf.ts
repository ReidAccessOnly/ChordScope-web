/**
 * PDF generation with jsPDF: a clean, hand-laid-out chord chart, then
 * (optionally) the piano score.
 *
 *   Title                                   (Space Grotesk, large)
 *   arr. Name
 *   Key of E♭ · ♩ = 92
 *   ───────────────────────────────────────
 *   Verse
 *   | E♭   | Cm   | A♭   | B♭7/D |       letters (in the key you're in)…
 *   | 1    | 6-   | 4    | 5⁷/7  |       …and Nashville numbers under them
 *
 *   Piano score                            (a new page)
 *   the grand staff, drawn by VexFlow (score/render.ts) and placed as an
 *   image; chord names, sections and ×N set here in the PDF's own fonts.
 *
 * jsPDF only knows the fonts we embed, and the text fonts don't contain ♭, ♩
 * or △. So ♭/♩ are set in Noto Music, and △ is drawn as a little triangle.
 */
import { jsPDF } from 'jspdf';
import {
  type ChordSym,
  type Measure,
  type TimeSig,
  chordLetters,
  chordSymbol,
  displayBars,
  displayLines,
  slotSpan,
  timeSigLabel,
} from '../chart/model';
import { type ScoreGrid, buildScore } from '../score/quantize';
import { SYSTEM_HEIGHT, type TieCarry, drawSystem, loadVexflow } from '../score/render';
import type { ChartShows } from '../store';
import { type KeyName, keyLabel } from '../theory/keys';

export interface ChartDoc {
  title: string;
  arranger: string;
  key: KeyName;
  bpm: number;
  timeSig: TimeSig;
  chart: Measure[];
  /** Show repeats as ‖: … :‖ ×N (as in the app). */
  summarise: boolean;
  /** Same-again bars as % (else written out). */
  simile: boolean;
  showPushes: boolean;
  showBeatDots: boolean;
  /** Letters, numbers, or both on each chord. */
  chartShows: ChartShows;
  /** Which parts to print. */
  includeChart: boolean;
  includeScore: boolean;
  scoreGrid: ScoreGrid;
}

const FONTS = [
  { file: 'SpaceGrotesk-SemiBold.ttf', name: 'SpaceGrotesk', style: 'bold' },
  { file: 'SpaceGrotesk-Medium.ttf', name: 'SpaceGrotesk', style: 'normal' },
  { file: 'HankenGrotesk-Regular.ttf', name: 'Hanken', style: 'normal' },
  { file: 'NotoMusic-Regular.ttf', name: 'NotoMusic', style: 'normal' },
] as const;

const INK: [number, number, number] = [35, 28, 41];
const MUTED: [number, number, number] = [120, 108, 128];
const RULE: [number, number, number] = [205, 196, 210];
const BRASS: [number, number, number] = [201, 138, 62];

let fontCache: Promise<{ file: string; b64: string }[]> | null = null;

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(bin);
}

function loadFonts() {
  fontCache ??= Promise.all(
    FONTS.map(async (f) => {
      const res = await fetch(`${import.meta.env.BASE_URL}fonts/${f.file}`);
      if (!res.ok) throw new Error(`Missing font ${f.file}`);
      return { file: f.file, b64: toBase64(await res.arrayBuffer()) };
    }),
  ).catch((e) => {
    fontCache = null;
    throw e;
  });
  return fontCache;
}

/** Characters the text fonts lack, set in Noto Music instead. */
const MUSIC_CHARS = /[♭♯♩]/;

/**
 * Draw a string, switching to Noto Music for ♭ ♯ ♩. Returns the width drawn.
 * Pass draw=false to only measure.
 */
function richText(doc: jsPDF, text: string, x: number, y: number, font: [string, string], size: number, draw = true): number {
  let cx = x;
  const runs = text.split(/([♭♯♩])/).filter(Boolean);
  for (const run of runs) {
    const music = MUSIC_CHARS.test(run);
    doc.setFont(music ? 'NotoMusic' : font[0], music ? 'normal' : font[1]);
    // Noto Music draws its glyphs small next to text; scale them up.
    doc.setFontSize(music ? size * (run.includes('♩') ? 1.35 : 1.3) : size);
    if (draw) doc.text(run, cx, y);
    cx += doc.getTextWidth(run);
  }
  return cx - x;
}

/** Typeset one Nashville symbol at (x, baseline). Returns its width. */
function drawNumber(doc: jsPDF, chord: ChordSym, key: KeyName, x: number, y: number, size: number, push = false, draw = true): number {
  const s = chordSymbol(chord, key);
  let cx = x;
  // Push (anticipation): a small caret before the number.
  if (push) cx += richText(doc, '^', cx, y - size * 0.18, ['SpaceGrotesk', 'bold'], size * 0.75, draw) + 1;
  if (s.accidental) cx += richText(doc, s.accidental, cx, y - size * 0.04, ['SpaceGrotesk', 'bold'], size, draw) + 0.5;
  cx += richText(doc, s.numeral, cx, y, ['SpaceGrotesk', 'bold'], size, draw);

  if (s.main === '△') {
    // A small outlined triangle, sitting like the glyph would.
    const h = size * 0.42;
    const w = h * 1.1;
    if (draw) {
      doc.setLineWidth(size * 0.05);
      doc.setDrawColor(...INK);
      doc.triangle(cx + 1.5, y, cx + 1.5 + w, y, cx + 1.5 + w / 2, y - h, 'S');
    }
    cx += w + 2.5;
  } else if (s.main) {
    cx += richText(doc, s.main, cx, y, ['SpaceGrotesk', 'bold'], size * (s.main.startsWith('sus') ? 0.62 : 1), draw);
  }

  if (s.sup) cx += richText(doc, s.sup, cx + 0.5, y - size * 0.38, ['SpaceGrotesk', 'bold'], size * 0.56, draw) + 0.5;

  // Slash bass: "1/3", the bass number a little smaller.
  if (s.bass) {
    cx += richText(doc, '/', cx + 0.5, y, ['SpaceGrotesk', 'normal'], size * 0.8, draw) + 0.5;
    if (s.bass.accidental) cx += richText(doc, s.bass.accidental, cx, y - size * 0.03, ['SpaceGrotesk', 'bold'], size * 0.75, draw) + 0.3;
    cx += richText(doc, s.bass.numeral, cx, y, ['SpaceGrotesk', 'bold'], size * 0.75, draw);
  }
  return cx - x;
}

/** Typeset a letter chord name ("B♭m7/D") at (x, baseline). Returns its width. */
function drawLetters(doc: jsPDF, chord: ChordSym, key: KeyName, x: number, y: number, size: number, push = false, draw = true): number {
  const n = chordLetters(chord, key);
  let cx = x;
  if (push) cx += richText(doc, '^', cx, y - size * 0.18, ['SpaceGrotesk', 'bold'], size * 0.75, draw) + 1;
  cx += richText(doc, n.root, cx, y, ['SpaceGrotesk', 'bold'], size, draw);
  if (n.suffix) cx += richText(doc, n.suffix, cx + 0.4, y, ['SpaceGrotesk', 'normal'], size * 0.62, draw) + 0.4;
  if (n.bass) {
    if (draw) doc.setTextColor(...MUTED);
    cx += richText(doc, `/${n.bass}`, cx + 0.5, y, ['SpaceGrotesk', 'normal'], size * 0.72, draw) + 0.5;
    if (draw) doc.setTextColor(...INK);
  }
  return cx - x;
}

/**
 * A chord as the settings say: letters, the number, or letters with the
 * number under them (smaller, muted). `y` is the first line's baseline.
 */
function drawChord(doc: jsPDF, chord: ChordSym, key: KeyName, shows: ChartShows, x: number, y: number, size: number, push = false) {
  if (shows === 'numbers') return drawNumber(doc, chord, key, x, y, size, push);
  drawLetters(doc, chord, key, x, y, size, push);
  if (shows === 'both') {
    doc.setTextColor(...MUTED);
    doc.setDrawColor(...MUTED);
    drawNumber(doc, chord, key, x, y + size * 0.72, size * 0.55);
    doc.setTextColor(...INK);
    doc.setDrawColor(...INK);
  }
}

/** An SVG → a PNG data URL, `scale`× its size (for crisp print). */
async function rasterise(svg: SVGSVGElement, width: number, height: number, scale = 3): Promise<string> {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Section name in a brass outline, its box's bottom-left at (x, y). */
function drawSection(doc: jsPDF, name: string, x: number, y: number) {
  doc.setFont('SpaceGrotesk', 'bold');
  doc.setFontSize(11);
  const w = doc.getTextWidth(name) + 14;
  doc.setDrawColor(...BRASS);
  doc.setLineWidth(1);
  doc.roundedRect(x, y - 17, w, 17, 3, 3, 'S');
  doc.setTextColor(...BRASS);
  doc.text(name, x + 7, y - 5);
  doc.setTextColor(...INK);
}

export async function buildChartPdf(d: ChartDoc): Promise<jsPDF> {
  const fonts = await loadFonts();
  const doc = new jsPDF({ unit: 'pt', format: 'letter' });
  for (const f of fonts) {
    const def = FONTS.find((x) => x.file === f.file)!;
    doc.addFileToVFS(f.file, f.b64);
    doc.addFont(f.file, def.name, def.style);
  }
  doc.setProperties({ title: d.title || 'Untitled', creator: 'ChordScope', author: d.arranger || undefined });

  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();
  const M = 56; // margins
  let y = M + 30;

  // ── Header (on the first page, and again where the score starts) ──────────
  const header = (part: string) => {
  doc.setTextColor(...INK);
  doc.setFont('SpaceGrotesk', 'bold');
  doc.setFontSize(30);
  const titleLines: string[] = doc.splitTextToSize(d.title.trim() || 'Untitled', W - 2 * M);
  doc.text(titleLines, M, y);
  y += (titleLines.length - 1) * 34 + 22;

  if (d.arranger.trim()) {
    doc.setTextColor(...MUTED);
    richText(doc, `arr. ${d.arranger.trim()}`, M, y, ['Hanken', 'normal'], 12);
    y += 18;
  }
  doc.setTextColor(...MUTED);
  richText(doc, `Key of ${keyLabel(d.key)}  ·  ${timeSigLabel(d.timeSig)}  ·  ♩ = ${d.bpm}`, M, y, ['Hanken', 'normal'], 12);
  if (part) {
    doc.setTextColor(...BRASS);
    const w = richText(doc, part, 0, 0, ['SpaceGrotesk', 'bold'], 12, false);
    richText(doc, part, W - M - w, y, ['SpaceGrotesk', 'bold'], 12);
  }
  y += 16;

  doc.setDrawColor(...RULE);
  doc.setLineWidth(0.8);
  doc.line(M, y, W - M, y);
  y += 30;
  };
  const both = d.includeChart && d.includeScore;

  if (d.includeChart) {
  header(both ? 'Chord chart' : '');

  // ── Chart ─────────────────────────────────────────────────────────────────
  const left = M;
  const barW = (W - M - left) / 4;
  const lineH = d.chartShows === 'both' ? 78 : 64;
  const sectionH = 24;
  const numSize = d.chartShows === 'numbers' ? 24 : 22;
  const beats = d.timeSig.beats;

  for (const line of displayLines(displayBars(d.chart, d.summarise, d.simile))) {
    const lineSection = line[0].measure.section;
    if (y + lineH + (lineSection ? sectionH : 0) > H - M) {
      doc.addPage();
      y = M + 20;
    }

    if (lineSection) {
      // Section name in a brass outline, above its first line.
      doc.setFont('SpaceGrotesk', 'bold');
      doc.setFontSize(11);
      const w = doc.getTextWidth(lineSection) + 14;
      doc.setDrawColor(...BRASS);
      doc.setLineWidth(1);
      doc.roundedRect(left, y - 30, w, 17, 3, 3, 'S');
      doc.setTextColor(...BRASS);
      doc.text(lineSection, left + 7, y - 18);
      y += sectionH - 6;
    }

    const top = y - numSize * 0.95;
    const bottom = y + (d.chartShows === 'both' ? 34 : 22);
    doc.setDrawColor(...INK);
    doc.setTextColor(...INK);

    line.forEach((db, j) => {
      const m = db.measure;
      const bx = left + j * barW;
      const isFinal = db.index === d.chart.length - 1;
      const dotY = (top + bottom) / 2;

      // Opening barline — or, starting a repeat, a thick line and two dots (‖:).
      doc.setLineWidth(0.9);
      doc.line(bx, top, bx, bottom);
      if (db.repeatStart) {
        doc.setLineWidth(3);
        doc.line(bx + 1.5, top, bx + 1.5, bottom);
        doc.setFillColor(...INK);
        doc.circle(bx + 7, dotY - 5, 1.6, 'F');
        doc.circle(bx + 7, dotY + 5, 1.6, 'F');
      }
      const inset = db.repeatStart ? 10 : 0;

      if (db.simile) {
        // Same as the bar before: %
        doc.setTextColor(...MUTED);
        richText(doc, '%', bx + 12 + inset, y, ['SpaceGrotesk', 'normal'], numSize, true);
        doc.setTextColor(...INK);
      }
      const split = !db.simile && m.slots.length > 1;
      if (!db.simile) m.slots.forEach((slot, i) => {
        if (!slot.chord) return; // an empty space stays empty
        const [start] = slotSpan(m, i, beats);
        const cx = bx + 10 + inset + (start / beats) * (barW - 16 - inset);
        drawChord(doc, slot.chord, d.key, d.chartShows, cx, y, split ? numSize * 0.78 : numSize, d.showPushes && slot.push);
      });
      if (split) {
        // Nashville convention: underline a split bar.
        doc.setLineWidth(0.8);
        const uy = y + (d.chartShows === 'both' ? 18 : 6);
        doc.line(bx + 9, uy, bx + barW - 9, uy);
      }

      // Beat dots.
      for (let b = 0; b < (d.showBeatDots ? beats : 0); b++) {
        const on = m.slots.some((sl) => sl.beat === b && sl.chord);
        doc.setFillColor(...(on ? BRASS : RULE));
        doc.circle(bx + 12 + b * ((barW - 24) / Math.max(1, beats - 1)), y + (d.chartShows === 'both' ? 27 : 15), on ? 1.7 : 1.3, 'F');
      }

      // Closing barline: :‖ ×N ending a repeat, a double (thin + thick)
      // after the very last bar, else a plain line at the end of the line.
      const ex = bx + barW;
      if (db.repeatTimes > 0) {
        doc.setFillColor(...INK);
        doc.circle(ex - 7, dotY - 5, 1.6, 'F');
        doc.circle(ex - 7, dotY + 5, 1.6, 'F');
        doc.setLineWidth(0.9);
        doc.line(ex - 3.5, top, ex - 3.5, bottom);
        doc.setLineWidth(3);
        doc.line(ex - 0.5, top, ex - 0.5, bottom);
        doc.setTextColor(...BRASS);
        richText(doc, `×${db.repeatTimes}`, ex - 26, top - 3, ['SpaceGrotesk', 'bold'], 11, true);
        doc.setTextColor(...INK);
      } else if (isFinal) {
        doc.setLineWidth(0.9);
        doc.line(ex - 5, top, ex - 5, bottom);
        doc.setLineWidth(3);
        doc.line(ex - 1.5, top, ex - 1.5, bottom);
      } else if (j === line.length - 1) {
        doc.setLineWidth(0.9);
        doc.line(ex, top, ex, bottom);
      }
    });
    y += lineH;
  }
  }

  // ── Piano score ───────────────────────────────────────────────────────────
  if (d.includeScore && d.chart.length) {
    if (d.includeChart) {
      doc.addPage();
      y = M + 30;
    }
    header(both ? 'Piano score' : '');
    y -= 14;
    const VF = await loadVexflow();
    const score = buildScore(d.chart, d.timeSig, d.key, d.scoreGrid);
    const px = 1000; // draw at this many pixels wide…
    const k = (W - 2 * M) / px; // …then scale to the page
    const sysH = SYSTEM_HEIGHT * k;
    let carry: TieCarry | null = null;
    const lines = displayLines(displayBars(d.chart, d.summarise, false));
    for (const [i, line] of lines.entries()) {
      const section = line[0].measure.section;
      if (y + sysH + (section ? 20 : 0) > H - M) {
        doc.addPage();
        y = M;
      }
      const { system, tieOut } = drawSystem(VF, line, score, { width: px, key: d.key, timeSig: d.timeSig, showTime: i === 0 }, carry);
      carry = tieOut;
      if (section) {
        drawSection(doc, section, M, y + 20);
        y += 14;
      }
      const png = await rasterise(system.svg, px, SYSTEM_HEIGHT);
      doc.addImage(png, 'PNG', M, y, W - 2 * M, sysH, undefined, 'FAST');
      // Words on top, in the PDF's fonts.
      const lift = d.chartShows === 'both' ? 9 : 0; // room for the number line
      for (const l of system.labels) {
        const lx = M + l.x * k;
        const ly = y + l.y * k - lift;
        doc.setTextColor(...INK);
        doc.setDrawColor(...INK);
        if (l.kind === 'repeat' && l.text) {
          const w = richText(doc, l.text, 0, 0, ['SpaceGrotesk', 'bold'], 10, false);
          richText(doc, l.text, lx - w - 2, ly, ['SpaceGrotesk', 'bold'], 10);
        } else if (l.chord) {
          drawChord(doc, l.chord, d.key, d.chartShows, lx, ly, 11.5, d.showPushes && l.push);
        }
      }
      y += sysH;
    }
  }

  // ── Footer ────────────────────────────────────────────────────────────────
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setTextColor(...MUTED);
    doc.setFont('Hanken', 'normal');
    doc.setFontSize(8.5);
    doc.text('Made with ChordScope', M, H - 30);
    if (pages > 1) doc.text(`${p} / ${pages}`, W - M, H - 30, { align: 'right' });
  }
  return doc;
}

/** A safe file name from the song title. */
export function pdfFileName(title: string): string {
  const base = title.trim().replace(/[\\/:*?"<>|]+/g, '').replace(/\s+/g, ' ').slice(0, 80) || 'Untitled';
  return `${base}.pdf`;
}
