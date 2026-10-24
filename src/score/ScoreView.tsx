import { type MouseEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { chordLetters, chordSymbol, displayBars, displayLines } from '../chart/model';
import { seek } from '../chart/transport';
import { useApp, useMusicKey } from '../store';
import { ChordName, NashvilleNumber } from '../ui/NashvilleNumber';
import { buildScore } from './quantize';
import { type DrawnSystem, type ScoreLabel, type TieCarry, type VexFlow, drawSystem, loadVexflow } from './render';

/**
 * The piano score: the same song as the chord chart, written out as notes
 * on a grand staff (see quantize.ts for how playing becomes notation).
 * Read-only — you edit on the chart — but click a bar to select it (and
 * shift-click for a range), just like the chart.
 */
export function ScoreView() {
  const chart = useApp((s) => s.chart);
  const timeSig = useApp((s) => s.timeSig);
  const summarise = useApp((s) => s.summarise);
  const grid = useApp((s) => s.scoreGrid);
  const key = useMusicKey();
  const host = useRef<HTMLDivElement>(null);
  const [VF, setVF] = useState<VexFlow | null>(null);
  const [failed, setFailed] = useState(false);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    let live = true;
    loadVexflow()
      .then((m) => live && setVF(m))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, []);

  // Draw at the width we have; redraw when it changes (not on every pixel).
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const measure = () => setWidth((w) => {
      const next = Math.floor(el.clientWidth);
      return Math.abs(next - w) > 8 ? next : w;
    });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const score = useMemo(() => buildScore(chart, timeSig, key, grid), [chart, timeSig, key, grid]);
  // The score is literal: same-again bars are written out, not %.
  const lines = useMemo(() => displayLines(displayBars(chart, summarise, false)), [chart, summarise]);

  const systems = useMemo(() => {
    if (!VF || width < 200) return [];
    let carry: TieCarry | null = null;
    return lines.map((line, i) => {
      const { system, tieOut } = drawSystem(VF, line, score, { width, key, timeSig, showTime: i === 0 }, carry);
      carry = tieOut;
      return { system, section: line[0].measure.section };
    });
  }, [VF, width, lines, score, key, timeSig]);

  return (
    <div className="score" ref={host}>
      {failed && <p className="score-note">The score couldn't load. Check your connection and switch views to try again.</p>}
      {!failed && !systems.length && <p className="score-note">Writing the score…</p>}
      {systems.map(({ system, section }, i) => (
        <div key={i} className="score-line">
          {section && <div className="score-section">{section}</div>}
          <System system={system} />
        </div>
      ))}
    </div>
  );
}

function System({ system }: { system: DrawnSystem }) {
  const svgHost = useRef<HTMLDivElement>(null);
  const sel = useApp((s) => s.sel);
  const selEnd = useApp((s) => s.selEnd);
  const selectRange = useApp((s) => s.selectRange);
  const range = selEnd === null ? null : ([Math.min(sel.bar, selEnd), Math.max(sel.bar, selEnd)] as const);

  useLayoutEffect(() => {
    svgHost.current?.replaceChildren(system.svg);
  }, [system.svg]);

  const onBar = (e: MouseEvent, index: number) => {
    if (e.shiftKey) selectRange(index);
    else seek(index, 0);
  };

  return (
    <div className="score-system" style={{ height: system.height }}>
      <div ref={svgHost} className="score-svg" aria-hidden />
      {system.labels.map((l, i) => (
        <Label key={i} label={l} />
      ))}
      {system.bars.map((b) => {
        const on = sel.bar === b.index || (!!range && b.index >= range[0] && b.index <= range[1]);
        return (
          <button
            key={b.index}
            type="button"
            className={`score-bar ${on ? 'is-selected' : ''}`}
            style={{ left: b.x, width: b.w }}
            aria-label={`Bar ${b.index + 1}`}
            aria-current={sel.bar === b.index ? 'true' : undefined}
            onClick={(e) => onBar(e, b.index)}
          />
        );
      })}
    </div>
  );
}

function Label({ label }: { label: ScoreLabel }) {
  const key = useMusicKey();
  const shows = useApp((s) => s.chartShows);
  const style = { left: label.x, top: label.y };
  if (label.kind === 'repeat') {
    return (
      <span className="score-label score-repeat" style={style}>
        {label.text}
      </span>
    );
  }
  if (!label.chord) return null;
  const name = shows !== 'numbers' ? chordLetters(label.chord, key) : null;
  return (
    <span className="score-label score-chord" style={style}>
      {name && <ChordName name={name} push={label.push} className="cn-score" />}
      {shows !== 'letters' && <NashvilleNumber symbol={chordSymbol(label.chord, key)} push={label.push && !name} className="nn-score" />}
    </span>
  );
}
