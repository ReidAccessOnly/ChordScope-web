import { type DragEvent, type MouseEvent, useEffect, useRef, useState } from 'react';
import { useApp, useMusicKey } from '../store';
import { keyLabel } from '../theory/keys';
import { ChordName, NashvilleNumber } from '../ui/NashvilleNumber';
import {
  BARS_PER_LINE,
  type DisplayBar,
  type Measure,
  SECTION_PRESETS,
  chordLetters,
  chordSymbol,
  counterparts,
  displayBars,
  displayLines,
  duplicateSection,
  emptyMeasure,
  groupAs,
  insertMeasure,
  joinSlot,
  barsToRemove,
  moveBars,
  removeBars,
  repeatAt,
  repeatSpan,
  replaceMeasure,
  sectionAt,
  setPasses,
  setRepeat,
  setSection,
  setSlotChord,
  shownAs,
  slotSpan,
  splitSlot,
  timeSigLabel,
  ungroup,
} from './model';
import { ScoreView } from '../score/ScoreView';
import { seek, tapIn } from './transport';

export function ChartView() {
  const chart = useApp((s) => s.chart);
  const key = useMusicKey();
  const bpm = useApp((s) => s.bpm);
  const timeSig = useApp((s) => s.timeSig);
  const sel = useApp((s) => s.sel);
  const selEnd = useApp((s) => s.selEnd);
  const mode = useApp((s) => s.mode);
  const beat = useApp((s) => s.beat);
  const countIn = useApp((s) => s.countIn);
  const countInMode = useApp((s) => s.countInMode);
  const summarise = useApp((s) => s.summarise);
  const simileStyle = useApp((s) => s.simileStyle);
  const showPushes = useApp((s) => s.showPushes);
  const showBeatDots = useApp((s) => s.showBeatDots);
  const view = useApp((s) => s.chartView);
  const setSettings = useApp((s) => s.setSettings);
  const editChart = useApp((s) => s.editChart);
  const scroller = useRef<HTMLDivElement>(null);

  // ── Drag to reorder ──
  // What's being dragged: the selected range if you grab a bar inside it;
  // in the summarised view, a whole repeat you played (all its passes);
  // otherwise just that bar.
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);
  const [drop, setDrop] = useState<{ index: number; side: 'before' | 'after'; to: number; join: 'next' | 'prev' } | null>(null);
  const busy = mode === 'recording' || mode === 'count-in' || mode === 'playing';

  /** The bars that move / the drop unit, for bar `index`. */
  const unitOf = (index: number): [number, number] => {
    const r = selEnd === null ? null : [Math.min(sel.bar, selEnd), Math.max(sel.bar, selEnd)];
    if (r && index >= r[0] && index <= r[1]) return [r[0], r[1]];
    const rep = summarise ? repeatAt(chart, index, true) : null;
    if (rep && !rep.manual) return repeatSpan(rep);
    return [index, index];
  };
  const dragHandlers = (index: number) => ({
    draggable: !busy,
    onDragStart: (e: DragEvent) => {
      const [start, end] = unitOf(index);
      setDrag({ start, end });
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', `bars ${start + 1}-${end + 1}`);
    },
    onDragOver: (e: DragEvent) => {
      if (!drag) return;
      e.preventDefault();
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const side = e.clientX < rect.left + rect.width / 2 ? 'before' : 'after';
      // Drop around a repeat you played, not into the middle of it.
      const rep = summarise ? repeatAt(chart, index, true) : null;
      const [us, ue] = rep && !rep.manual ? repeatSpan(rep) : [index, index];
      const to = side === 'before' ? us : ue + 1;
      // Dropped in front of a bar → joins its section; after it → joins its section too.
      if (!drop || drop.index !== index || drop.side !== side) setDrop({ index, side, to, join: side === 'before' ? 'next' : 'prev' });
    },
    onDrop: (e: DragEvent) => {
      e.preventDefault();
      finishDrop();
    },
    onDragEnd: () => {
      setDrag(null);
      setDrop(null);
    },
  });
  const finishDrop = (to = drop?.to, join: 'next' | 'prev' = drop?.join ?? 'prev') => {
    if (drag && to !== undefined && (to < drag.start || to > drag.end + 1)) {
      const len = drag.end - drag.start + 1;
      const newStart = to > drag.end ? to - len : to;
      editChart((c) => moveBars(c, drag.start, drag.end, to, join), { bar: newStart, slot: 0 });
    }
    setDrag(null);
    setDrop(null);
  };

  // Keep the selected bar in view. Scroll the chart box itself —
  // scrollIntoView would also scroll the whole page.
  useEffect(() => {
    const box = scroller.current;
    const bar = box?.querySelector<HTMLElement>('.bar.is-selected');
    if (!box || !bar) return;
    const top = bar.offsetTop;
    const bottom = top + bar.offsetHeight;
    if (top < box.scrollTop) box.scrollTo({ top: Math.max(0, top - 28), behavior: 'smooth' });
    else if (bottom > box.scrollTop + box.clientHeight) box.scrollTo({ top: bottom - box.clientHeight + 6, behavior: 'smooth' });
  }, [sel.bar, chart.length]);

  const running = mode === 'playing' || mode === 'recording';
  const lines = displayLines(displayBars(chart, summarise, simileStyle === 'percent'));
  // Lines grouped into sections: a new group wherever a bar starts one.
  const groups: { name: string | undefined; start: number; lines: typeof lines }[] = [];
  lines.forEach((line) => {
    const s = line[0].measure.section;
    if (!groups.length || s !== undefined) groups.push({ name: s, start: line[0].index, lines: [line] });
    else groups[groups.length - 1].lines.push(line);
  });
  // In the summarised view, a bar in a later pass of a repeat is drawn as its first pass.
  const shown = sel.bar < chart.length ? shownAs(chart, sel.bar, summarise) : { index: sel.bar, pass: 1, times: 1 };
  const range = selEnd === null ? null : ([Math.min(sel.bar, selEnd), Math.max(sel.bar, selEnd)] as const);
  // The "+" cell at the end joins the last line, or starts a new one if it's full.
  const endOnOwnLine = lines.length === 0 || lines[lines.length - 1].length >= BARS_PER_LINE;

  return (
    <section className={`chart ${showPushes ? '' : 'hide-pushes'} ${showBeatDots ? '' : 'hide-beats'}`} aria-labelledby="chart-title">
      <div className="chart-head">
        <h2 id="chart-title" className="visually-hidden">
          {view === 'score' ? 'Piano score' : 'Chord chart'}
        </h2>
        <div className="view-tabs" role="tablist" aria-label="View">
          {(
            [
              ['chart', 'Chord chart'],
              ['score', 'Piano score'],
            ] as const
          ).map(([v, label]) => (
            <button
              key={v}
              type="button"
              role="tab"
              aria-selected={view === v}
              className={`view-tab ${view === v ? 'is-on' : ''}`}
              onClick={() => setSettings({ chartView: v })}
            >
              {label}
            </button>
          ))}
        </div>
        <span className="chart-meta">
          key of {keyLabel(key)} · {timeSigLabel(timeSig)} · <span className="quarter">♩</span>={bpm}
          {chart.length > 0 && ` · ${chart.length} ${chart.length === 1 ? 'bar' : 'bars'}`}
        </span>
      </div>

      <ChartToolbar />

      <div className="chart-body" ref={scroller}>
        {chart.length === 0 && mode !== 'recording' && mode !== 'count-in' && (
          <div className="chart-empty">
            <p className="chart-empty-title">Your chart starts here</p>
            <p className="chart-empty-body">
              Press <strong>Record</strong>: after a one-bar count-in, bars fill in as you play along with the click.
              Or hold a chord and press <strong>Capture</strong> to add it one bar at a time.
            </p>
          </div>
        )}

        {view === 'score' ? (
          chart.length > 0 && <ScoreView />
        ) : (
        <ol className="chart-lines" aria-label="Bars">
          {groups.map((g) => (
            <li key={chart[g.start]?.id ?? g.start} className={`section-group ${g.name ? 'is-named' : ''}`}>
              {g.name && (
                <SectionHeader
                  name={g.name}
                  start={g.start}
                  busy={busy}
                  onDragStart={(start, end) => setDrag({ start, end })}
                  onDragEnd={() => {
                    setDrag(null);
                    setDrop(null);
                  }}
                  dropProps={{
                    // Dropping on a section's header puts things before that section.
                    onDragOver: (e: DragEvent) => {
                      if (!drag) return;
                      e.preventDefault();
                      // …joining the section before it, not this one.
                      if (!drop || drop.index !== g.start || drop.side !== 'before') setDrop({ index: g.start, side: 'before', to: g.start, join: 'prev' });
                    },
                    onDrop: (e: DragEvent) => {
                      e.preventDefault();
                      finishDrop();
                    },
                  }}
                  dropSide={drop?.index === g.start && drop.side === 'before' ? 'before' : null}
                />
              )}
              <ol className="section-lines">
          {g.lines.map((line) => {
            const endHere = line === lines[lines.length - 1] && !endOnOwnLine;
            return (
              <li className="chart-line-wrap" key={line[0].measure.id}>
                <div className="chart-line">
                  {line.map((d) => {
                    const isShown = shown.index === d.index;
                    const inRange = !!range && d.index >= range[0] && d.index <= range[1];
                    return (
                      <Bar
                        key={d.measure.id}
                        d={d}
                        beats={timeSig.beats}
                        isFinal={d.index === chart.length - 1}
                        selectedSlot={isShown ? sel.slot : -1}
                        inRange={inRange}
                        activeBeat={isShown && running ? beat : -1}
                        recording={mode === 'recording' && isShown}
                        pass={isShown && shown.times > 1 && running ? shown.pass : 0}
                        dragging={!!drag && d.index >= drag.start && d.index <= drag.end}
                        dropSide={drop?.index === d.index ? drop.side : null}
                        drag={dragHandlers(d.index)}
                      />
                    );
                  })}
                  {endHere && <EndCell selected={sel.bar === chart.length} dragActive={!!drag} onDropEnd={() => finishDrop(chart.length)} />}
                  {Array.from({ length: BARS_PER_LINE - line.length - (endHere ? 1 : 0) }, (_, k) => (
                    <span className="bar bar-pad" key={`pad${k}`} aria-hidden />
                  ))}
                </div>
              </li>
            );
          })}
              </ol>
            </li>
          ))}
          {chart.length > 0 && endOnOwnLine && (
            <li className="chart-line-wrap">
              <div className="chart-line">
                <EndCell selected={sel.bar === chart.length} dragActive={!!drag} onDropEnd={() => finishDrop(chart.length)} />
                {Array.from({ length: BARS_PER_LINE - 1 }, (_, k) => (
                  <span className="bar bar-pad" key={`pad${k}`} aria-hidden />
                ))}
              </div>
            </li>
          )}
        </ol>
        )}

        {mode === 'count-in' && countIn > 0 && countInMode === 'click' && (
          <div className="countin" aria-live="assertive">
            <span key={countIn} className="countin-num">
              {countIn}
            </span>
          </div>
        )}
        {mode === 'count-in' && countIn > 0 && countInMode === 'tap' && (
          <button
            type="button"
            className="countin countin-tap"
            onPointerDown={(e) => {
              e.preventDefault();
              tapIn(e.timeStamp);
            }}
            aria-label={`Tap the beat, ${countIn} to go`}
          >
            <span className="countin-label">Tap along with the beat</span>
            <span key={countIn} className="countin-num">
              {countIn}
            </span>
            <span className="countin-hint">Start on beat 1 · press Space or tap here</span>
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * The header of a named section: its label (drag it to move the whole
 * section; click it to select all its bars), plus Duplicate and Ungroup.
 */
function SectionHeader({
  name,
  start,
  busy,
  onDragStart,
  onDragEnd,
  dropProps,
  dropSide,
}: {
  name: string;
  start: number;
  busy: boolean;
  onDragStart(start: number, end: number): void;
  onDragEnd(): void;
  dropProps: { onDragOver(e: DragEvent): void; onDrop(e: DragEvent): void };
  dropSide: 'before' | null;
}) {
  const chart = useApp((s) => s.chart);
  const editChart = useApp((s) => s.editChart);
  const selectRange = useApp((s) => s.selectRange);
  const { end } = sectionAt(chart, start);
  const count = end - start + 1;
  return (
    <div className={`section-head ${dropSide ? 'drop-before' : ''}`} onDragOver={dropProps.onDragOver} onDrop={dropProps.onDrop}>
      <button
        type="button"
        className="section-label"
        draggable={!busy}
        onDragStart={(e) => {
          onDragStart(start, end);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', name);
        }}
        onDragEnd={onDragEnd}
        onClick={() => {
          seek(start, 0);
          if (end > start) selectRange(end);
        }}
        title={`${name}: ${count} ${count === 1 ? 'bar' : 'bars'}. Click to select it, drag to move it.`}
      >
        <span className="section-grip" aria-hidden>
          ⋮⋮
        </span>
        {name}
      </button>
      <span className="section-actions">
        <button
          type="button"
          className="section-action"
          disabled={busy}
          onClick={() => editChart((c) => duplicateSection(c, start, end), { bar: end + 1, slot: 0 })}
          title={`Add a copy of this ${name} straight after it`}
        >
          Duplicate
        </button>
        <button
          type="button"
          className="section-action"
          disabled={busy}
          onClick={() => editChart((c) => ungroup(c, start))}
          title="Remove this group (the bars stay)"
        >
          Ungroup
        </button>
      </span>
    </div>
  );
}

/** The "+" cell after the last bar: select it to Capture or Record onto the end; click again to add an empty bar. */
function EndCell({ selected, dragActive, onDropEnd }: { selected: boolean; dragActive: boolean; onDropEnd(): void }) {
  const chartLength = useApp((s) => s.chart.length);
  const editChart = useApp((s) => s.editChart);
  const [over, setOver] = useState(false);
  return (
    <span
      className={`bar bar-end ${selected ? 'is-selected' : ''} ${dragActive && over ? 'is-drop-target' : ''}`}
      onDragOver={(e) => {
        if (!dragActive) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        onDropEnd();
      }}
    >
      <button
        type="button"
        className="bar-end-btn"
        onClick={() => {
          if (selected) editChart((c) => [...c, emptyMeasure()], { bar: chartLength + 1, slot: 0 });
          else seek(chartLength);
        }}
        aria-label={selected ? 'Add an empty bar' : 'Select the end of the chart'}
        title={selected ? 'Click again to add an empty bar' : 'Record or Capture here to add to the end'}
      >
        +
      </button>
    </span>
  );
}

interface BarProps {
  d: DisplayBar;
  beats: number;
  isFinal: boolean;
  selectedSlot: number;
  inRange: boolean;
  activeBeat: number;
  recording: boolean;
  /** While playing a repeat: which pass we're on (0 = don't show). */
  pass: number;
  /** Part of what's being dragged. */
  dragging: boolean;
  /** Show the drop line before/after this bar. */
  dropSide: 'before' | 'after' | null;
  drag: {
    draggable: boolean;
    onDragStart(e: DragEvent): void;
    onDragOver(e: DragEvent): void;
    onDrop(e: DragEvent): void;
    onDragEnd(): void;
  };
}

function Bar({ d, beats, isFinal, selectedSlot, inRange, activeBeat, recording, pass, dragging, dropSide, drag }: BarProps) {
  const selectRange = useApp((s) => s.selectRange);
  const chart = useApp((s) => s.chart);
  const summarise = useApp((s) => s.summarise);
  const chartShows = useApp((s) => s.chartShows);
  const key = useMusicKey();
  const { measure, index } = d;
  const split = measure.slots.length > 1;
  const onSlot = (e: MouseEvent, i: number) => {
    if (e.shiftKey) selectRange(index); // shift-click: select a range of bars
    else seek(index, i);
  };
  const cls = [
    'bar',
    selectedSlot >= 0 && 'is-selected',
    inRange && 'is-in-range',
    isFinal && 'is-final',
    recording && 'is-recording',
    d.repeatStart && 'is-rep-start',
    d.repeatTimes > 0 && 'is-rep-end',
    dragging && 'is-dragging',
    dropSide && `drop-${dropSide}`,
  ]
    .filter(Boolean)
    .join(' ');

  // Click ×N: select the whole repeat, so Repeat ×N can change it.
  const selectRepeat = () => {
    const rep = repeatAt(chart, index, summarise);
    if (!rep) return;
    const [s, e] = repeatSpan(rep);
    seek(s, 0);
    if (e > s) selectRange(e);
  };

  return (
    <span className={cls} {...drag}>
      {d.simile ? (
        // Same as the bar before: the repeat-bar sign.
        <span className="bar-slots">
          <button
            type="button"
            className={`slot slot-simile ${selectedSlot >= 0 ? 'is-selected' : ''}`}
            aria-current={selectedSlot >= 0 ? 'true' : undefined}
            aria-label={`Bar ${index + 1}: same as the bar before`}
            onClick={(e) => onSlot(e, 0)}
          >
            <span className="simile" aria-hidden>
              %
            </span>
          </button>
        </span>
      ) : (
        <span className={`bar-slots ${split ? 'is-split' : ''}`} style={{ gridTemplateColumns: `repeat(${beats}, minmax(0, 1fr))` }}>
          {measure.slots.map((slot, i) => {
            const [start, end] = slotSpan(measure, i, beats);
            const sym = slot.chord ? chordSymbol(slot.chord, key) : null;
            const name = slot.chord && chartShows !== 'numbers' ? chordLetters(slot.chord, key) : null;
            return (
              <button
                key={i}
                type="button"
                className={`slot ${i === selectedSlot ? 'is-selected' : ''} ${sym ? '' : 'is-empty'}`}
                style={{ gridColumn: `${start + 1} / ${end + 1}` }}
                aria-current={i === selectedSlot ? 'true' : undefined}
                aria-label={`Bar ${index + 1}${split ? `, beat ${start + 1}` : ''}: ${sym ? [name?.text, chartShows !== 'letters' && sym.text].filter(Boolean).join(', ') : 'empty'}`}
                onClick={(e) => onSlot(e, i)}
              >
                {sym ? (
                  <span className={`chord-face shows-${chartShows}`} aria-hidden>
                    {name && <ChordName name={name} push={slot.push} className="cn-chart" />}
                    {chartShows !== 'letters' && <NashvilleNumber symbol={sym} push={slot.push && !name} className="nn-chart" />}
                  </span>
                ) : (
                  <span className="slot-empty" aria-hidden />
                )}
              </button>
            );
          })}
        </span>
      )}
      <span className="beats" aria-hidden>
        {Array.from({ length: beats }, (_, b) => (
          <span
            key={b}
            className={`beat ${measure.slots.some((s) => s.beat === b && s.chord) ? 'is-change' : ''} ${activeBeat === b ? 'is-now' : ''}`}
          />
        ))}
      </span>
      {d.repeatTimes > 0 && (
        <button type="button" className="rep-times" onClick={selectRepeat} title="Select this repeat to change how many times it plays">
          ×{d.repeatTimes}
        </button>
      )}
      {pass > 0 && <span className="rep-pass">{pass}</span>}
    </span>
  );
}

/**
 * "Repeat × [4]": type how many times the selection plays (1 = no repeat).
 * Applied when you press Enter or leave the box; Esc puts the old number back.
 */
function RepeatInput({
  value,
  disabled,
  onRepeat,
  plural,
  onCommit,
}: {
  value: number;
  disabled: boolean;
  onRepeat: boolean;
  plural: boolean;
  onCommit(n: number): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const n = Math.round(Number(draft));
    if (Number.isFinite(n) && n >= 1) onCommit(Math.min(99, n));
    setDraft(null);
  };
  return (
    <label className={`tool tool-repeat ${disabled ? 'is-disabled' : ''}`} title="How many times the selected bars play (shift-click a bar to select several). 1 = no repeat.">
      <span>{onRepeat ? 'Repeat ×' : plural ? 'Repeat bars ×' : 'Repeat ×'}</span>
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={99}
        disabled={disabled}
        aria-label="Repeat the selected bars this many times"
        value={draft ?? String(value)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          // Enter just leaves the box; the blur applies it (once).
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </label>
  );
}

/** Editing tools for the selected bar / slot. Always shown, so the layout never jumps. */
function ChartToolbar() {
  const chart = useApp((s) => s.chart);
  const sel = useApp((s) => s.sel);
  const selEnd = useApp((s) => s.selEnd);
  const timeSig = useApp((s) => s.timeSig);
  const mode = useApp((s) => s.mode);
  const summarise = useApp((s) => s.summarise);
  const editChart = useApp((s) => s.editChart);
  const selectRange = useApp((s) => s.selectRange);
  const undo = useApp((s) => s.undo);
  const redo = useApp((s) => s.redo);
  const canUndo = useApp((s) => s.past.length > 0);
  const canRedo = useApp((s) => s.future.length > 0);
  const [customSection, setCustomSection] = useState<string | null>(null);

  const busy = mode === 'recording' || mode === 'count-in';
  const m = chart[sel.bar];
  const slot = m?.slots[sel.slot];
  const [start, end] = m ? slotSpan(m, sel.slot, timeSig.beats) : [0, 0];
  const onBar = !!m && !busy;
  const range = selEnd === null ? null : ([Math.min(sel.bar, selEnd), Math.max(sel.bar, selEnd)] as const);

  /** Apply a change to the selected bar — and, in the summarised view, to every pass of its repeat. */
  const editBar = (fn: (m: Measure) => Measure, nextSlot = sel.slot) => {
    const bars = counterparts(chart, sel.bar, summarise);
    editChart((c) => bars.reduce((acc, i) => replaceMeasure(acc, i, fn(acc[i])), c), { bar: sel.bar, slot: nextSlot });
  };

  const split = () => m && editBar((b) => splitSlot(b, sel.slot, timeSig.beats), sel.slot + 1);
  const join = () => m && editBar((b) => joinSlot(b, sel.slot), Math.max(0, sel.slot - 1));
  const clear = () => m && editBar((b) => setSlotChord(b, sel.slot, null));
  const addBar = () =>
    editChart((c) => insertMeasure(c, Math.min(sel.bar + 1, c.length)), { bar: Math.min(sel.bar + 1, chart.length), slot: 0 });
  const deleteBar = () => {
    if (!m) return;
    const doomed = barsToRemove(chart, sel.bar, range, summarise);
    editChart((c) => removeBars(c, doomed), { bar: Math.min(doomed[0], chart.length - doomed.length), slot: 0 });
  };
  // Group as…: a selected range becomes that group (ending where the range
  // ends); a single bar starts a group there. "No group" removes the one
  // starting at this bar.
  const section = (name: string | undefined) => {
    if (!m) return;
    if (name === undefined) editChart((c) => (c[sel.bar].section !== undefined ? ungroup(c, sel.bar) : c));
    else if (range) editChart((c) => groupAs(c, range[0], range[1], name), { bar: range[0], slot: 0 });
    else editChart((c) => setSection(c, sel.bar, name));
  };

  // Repeat ×N. If the selection is (in) a repeat — one you set, or one you
  // played — this changes how many times it plays. Otherwise it makes the
  // selected bar / range into a repeat.
  const rep = m ? repeatAt(chart, range ? range[0] : sel.bar, summarise) : null;
  const repSpan = rep ? repeatSpan(rep) : null;
  const onRepeat = !!rep && (!range || (range[0] >= repSpan![0] && range[1] <= repSpan![1]));
  const repStart = range ? range[0] : sel.bar;
  const repLength = range ? range[1] - range[0] + 1 : 1;
  const repeatValue = onRepeat ? String(rep!.times) : '1';
  const setTimes = (times: number) => {
    if (onRepeat) {
      editChart((c) => setPasses(c, rep!, times), { bar: rep!.start, slot: 0 });
      // Keep the (resized) repeat selected.
      const len = rep!.manual ? rep!.length : rep!.length * Math.max(1, times);
      if (len > 1) selectRange(rep!.start + len - 1);
    } else {
      editChart((c) => setRepeat(c, repStart, repLength, times), { bar: repStart, slot: 0 });
    }
  };

  // Move ◀ / ▶: the selected bar or range (or a repeat you played, whole)
  // one step, stepping over a whole repeat on the way.
  const unit: [number, number] = range
    ? [range[0], range[1]]
    : rep && !rep.manual && summarise
      ? repSpan!
      : [sel.bar, sel.bar];
  const moveRef = useRef<(dir: -1 | 1) => void>(() => {});
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
      e.preventDefault();
      moveRef.current(e.key === 'ArrowLeft' ? -1 : 1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  const move = (dir: -1 | 1) => {
    const [s, e] = unit;
    let to: number;
    if (dir < 0) {
      if (s === 0) return;
      const before = summarise ? repeatAt(chart, s - 1, true) : null;
      to = before && !before.manual ? before.start : s - 1;
    } else {
      if (e >= chart.length - 1) return;
      const after = summarise ? repeatAt(chart, e + 1, true) : null;
      to = (after && !after.manual ? repeatSpan(after)[1] : e + 1) + 1;
    }
    const len = e - s + 1;
    const newStart = to > e ? to - len : to;
    // Stepping over a bar takes on that bar's section.
    editChart((c) => moveBars(c, s, e, to, dir < 0 ? 'next' : 'prev'), { bar: newStart, slot: 0 });
    if (len > 1) selectRange(newStart + len - 1);
  };
  moveRef.current = (dir) => {
    if (onBar) move(dir);
  };

  const presets: readonly string[] = SECTION_PRESETS;
  const sectionValue = !range && m?.section ? (presets.includes(m.section) ? m.section : '__current') : '';

  return (
    <div className="chart-tools" role="toolbar" aria-label="Edit the selected bar">
      <span className="tools-where">
        {range ? (
          `Bars ${range[0] + 1}–${range[1] + 1}`
        ) : m ? (
          <>
            Bar {sel.bar + 1}
            {m.slots.length > 1 && (
              <span className="tools-beats"> · {end - start === 1 ? `beat ${start + 1}` : `beats ${start + 1}–${end}`}</span>
            )}
          </>
        ) : (
          'End of chart'
        )}
      </span>

      <span className="tools-group">
        <button type="button" className="tool" onClick={split} disabled={!onBar || !!range || end - start < 2} title="Split this space in half to fit another chord">
          Split
        </button>
        <button type="button" className="tool" onClick={join} disabled={!onBar || !!range || (m?.slots.length ?? 0) < 2} title="Merge this space back into its neighbour">
          Join
        </button>
        <button type="button" className="tool" onClick={clear} disabled={!onBar || !!range || !slot?.chord} title="Make this an empty space (Delete)">
          Clear
        </button>
      </span>

      <span className="tools-group">
        <button type="button" className="tool" onClick={addBar} disabled={busy} title="Insert an empty bar after this one">
          + Bar
        </button>
        <button
          type="button"
          className="tool"
          onClick={deleteBar}
          disabled={!onBar}
          title={range ? 'Remove the highlighted bars (Delete)' : 'Remove this bar (Delete on an empty space)'}
        >
          {range ? `Remove ${range[1] - range[0] + 1} bars` : 'Remove bar'}
        </button>
      </span>

      <span className="tools-group">
        <button type="button" className="tool" onClick={() => move(-1)} disabled={!onBar || unit[0] === 0} title="Move left (Alt+←) — or drag bars">
          ◀ Move
        </button>
        <button type="button" className="tool" onClick={() => move(1)} disabled={!onBar || unit[1] >= chart.length - 1} title="Move right (Alt+→) — or drag bars">
          Move ▶
        </button>
      </span>

      <span className="tools-group">
        <RepeatInput
          value={Number(repeatValue)}
          disabled={!onBar}
          onRepeat={onRepeat}
          plural={!!range}
          onCommit={(n) => {
            if (n !== Number(repeatValue)) setTimes(n);
          }}
        />
      </span>

      <span className="tools-group">
        {customSection !== null ? (
          <input
            className="tool-input"
            autoFocus
            value={customSection}
            placeholder="Section name"
            maxLength={24}
            onChange={(e) => setCustomSection(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                section(customSection || undefined);
                setCustomSection(null);
              }
              if (e.key === 'Escape') setCustomSection(null);
            }}
            onBlur={() => {
              if (customSection.trim()) section(customSection);
              setCustomSection(null);
            }}
          />
        ) : (
          <select
            className="tool tool-select"
            value={sectionValue}
            disabled={!onBar}
            aria-label="Group these bars as a section"
            onChange={(e) => {
              const v = e.target.value;
              if (v === '__custom') setCustomSection(m?.section ?? '');
              else if (v !== '__current') section(v || undefined);
            }}
          >
            <option value="">{range ? 'Group as…' : m?.section ? 'No group' : 'Group as…'}</option>
            {SECTION_PRESETS.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
            {sectionValue === '__current' && <option value="__current">{m?.section}</option>}
            <option value="__custom">Custom…</option>
          </select>
        )}
      </span>

      <span className="tools-group tools-history">
        <button type="button" className="tool" onClick={undo} disabled={!canUndo || busy} title="Undo (Ctrl+Z)">
          Undo
        </button>
        <button type="button" className="tool" onClick={redo} disabled={!canRedo || busy} title="Redo (Ctrl+Y)">
          Redo
        </button>
      </span>
    </div>
  );
}
