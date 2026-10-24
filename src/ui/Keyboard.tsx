import { useEffect, useRef } from 'react';
import { eventTime, held } from '../pipeline';
import { useApp, useMusicKey } from '../store';
import { prettyAccidentals, scalePcs, spellPc, tonicPc } from '../theory/keys';
import { DEFAULT_RANGE, sameRange, useKeyboardRange } from './keyboardRange';

const BLACK_PCS = new Set([1, 3, 6, 8, 10]);
/** Black key width, as a fraction of a white key. */
const BLACK_WIDTH = 0.6;
/**
 * Black keys sit on the crack between two white keys, nudged the way a real
 * piano's are (C♯ leans left, D♯ right, and so on). In white-key widths.
 */
const BLACK_NUDGE: Record<number, number> = { 1: -0.08, 3: 0.08, 6: -0.1, 8: 0, 10: 0.1 };

/**
 * Computer keyboard → semitones above the base C (the usual DAW layout):
 *   W E   T Y U   O P
 *  A S D F G H J K L ;
 */
const QWERTY: Record<string, number> = {
  KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9,
  KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14, KeyP: 15, Semicolon: 16,
};

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
}

export function Keyboard() {
  const sounding = useApp((s) => s.sounding);
  const key = useMusicKey();
  const showScale = useApp((s) => s.showScale);
  // The chosen scale's notes, marked on the keys (a setting).
  const inScale = new Set(showScale ? scalePcs(key) : []);
  const tonic = showScale ? tonicPc(key) : -1;
  const scaleCls = (n: number) => (inScale.has(n % 12) ? ` in-scale${n % 12 === tonic ? ' is-tonic' : ''}` : '');
  const exportOpen = useApp((s) => s.exportOpen || s.panel !== null);
  const scroller = useRef<HTMLDivElement>(null);
  const base = useRef(DEFAULT_RANGE.low); // QWERTY 'A' = C3; Z / X shift octaves
  const { range, reset: resetRange } = useKeyboardRange(sounding);
  const { low, high } = range;
  const expanded = !sameRange(range, DEFAULT_RANGE);

  // Computer keyboard input: real press/hold/release, like a MIDI keyboard.
  useEffect(() => {
    const down = new Map<string, number>();
    const onDown = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || isTyping(e.target) || exportOpen) return;
      if (e.code === 'KeyZ' || e.code === 'KeyX') {
        base.current = Math.max(24, Math.min(84, base.current + (e.code === 'KeyZ' ? -12 : 12)));
        return;
      }
      if (e.code === 'Escape') {
        held.releaseAll('screen');
        releaseQwerty();
        return;
      }
      const semis = QWERTY[e.code];
      if (semis === undefined) return;
      if (down.has(e.code)) {
        // Still marked as held — its key-up happened while another window had
        // focus. Treat this press as letting go, so it can't stay stuck.
        const stuck = down.get(e.code)!;
        down.delete(e.code);
        held.release(stuck, 'qwerty', eventTime(e.timeStamp));
        return;
      }
      const note = base.current + semis;
      down.set(e.code, note);
      held.press(note, 'qwerty', 0.75, eventTime(e.timeStamp));
    };
    const onUp = (e: KeyboardEvent) => {
      const note = down.get(e.code);
      if (note === undefined) return;
      down.delete(e.code);
      held.release(note, 'qwerty', eventTime(e.timeStamp));
    };
    const releaseQwerty = () => {
      down.forEach((note) => held.release(note, 'qwerty'));
      down.clear();
    };
    // Clicking into another window: by default notes keep sounding (the key-up
    // then goes to the other window, so a note can stay held — press that key
    // again, or Esc, to let go). The option lets go of everything instead.
    const onBlur = () => {
      if (useApp.getState().releaseOnBlur) releaseQwerty();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      releaseQwerty();
    };
  }, [exportOpen]);

  // On narrow screens the keyboard scrolls: start centred, and when the range
  // changes, bring what you're playing into view.
  useEffect(() => {
    const el = scroller.current;
    if (!el || el.scrollWidth <= el.clientWidth) return;
    const lit = el.querySelectorAll<HTMLElement>('.key.is-lit');
    if (lit.length) {
      const first = lit[0].offsetLeft;
      const last = lit[lit.length - 1].offsetLeft + lit[lit.length - 1].offsetWidth;
      el.scrollLeft = (first + last) / 2 - el.clientWidth / 2;
    } else {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    }
  }, [low, high]);

  const lit = new Set(sounding);

  const whites: number[] = [];
  const blacks: number[] = [];
  for (let n = low; n <= high; n++) (BLACK_PCS.has(n % 12) ? blacks : whites).push(n);
  const whiteIndex = (n: number) => whites.filter((w) => w < n).length;
  // Wide ranges get narrower keys; small screens scroll rather than go tiny.
  const minKeyPx = whites.length > 22 ? 12 : 24;

  // Clicking/tapping a key latches it (so a mouse can build a chord one key
  // at a time); clicking again lets go.
  const toggle = (note: number, eventTimeMs: number) => {
    const at = eventTime(eventTimeMs);
    if (held.isPressedBy(note, 'screen')) held.release(note, 'screen', at);
    else held.press(note, 'screen', 0.75, at);
  };

  const label = (n: number) => `${prettyAccidentals(spellPc(n % 12, key))}${Math.floor(n / 12) - 1}`;

  return (
    <section className="keyboard-wrap" aria-label="Keyboard">
      <div className="keyboard-scroll" ref={scroller}>
        <div
          className={`keyboard ${whites.length > 22 ? 'is-dense' : ''}`}
          key={`${low}-${high}`}
          style={{ ['--whites' as string]: whites.length, ['--key-min' as string]: `${minKeyPx}px` }}
        >
          <div className="felt" aria-hidden />
          {whites.map((n) => (
            <button
              key={n}
              type="button"
              tabIndex={-1}
              className={`key key-white ${lit.has(n) ? 'is-lit' : ''} ${held.isPressedBy(n, 'screen') ? 'is-latched' : ''}${scaleCls(n)}`}
              aria-label={label(n)}
              aria-pressed={lit.has(n)}
              onPointerDown={(e) => {
                e.preventDefault();
                toggle(n, e.timeStamp);
              }}
            >
              {n % 12 === tonic && n % 12 !== 0 && <span className="key-tonic">{prettyAccidentals(spellPc(n % 12, key))}</span>}
              {n % 12 === 0 && <span className="key-c">C{Math.floor(n / 12) - 1}</span>}
            </button>
          ))}
          {blacks.map((n) => {
            // whiteIndex(n) = the number of white keys to its left = the crack it sits on.
            const left = (whiteIndex(n) - BLACK_WIDTH / 2 + BLACK_NUDGE[n % 12]) / whites.length;
            return (
              <button
                key={n}
                type="button"
                tabIndex={-1}
                className={`key key-black ${lit.has(n) ? 'is-lit' : ''} ${held.isPressedBy(n, 'screen') ? 'is-latched' : ''}${scaleCls(n)}`}
                style={{ left: `${left * 100}%` }}
                aria-label={label(n)}
                aria-pressed={lit.has(n)}
                onPointerDown={(e) => {
                  e.preventDefault();
                  toggle(n, e.timeStamp);
                }}
              >
                {n % 12 === tonic && <span className="key-tonic">{prettyAccidentals(spellPc(n % 12, key))}</span>}
              </button>
            );
          })}
        </div>
      </div>
      <div className="keyboard-foot">
        <span className="kb-range" aria-live="polite">
          {expanded && (
            <>
              <span>
                Showing {label(low)} to {label(high)}
              </span>
              <button type="button" className="kb-reset" onClick={resetRange}>
                Reset keyboard
              </button>
            </>
          )}
        </span>
        <span className="kb-hint kb-hint-fine">
          Click keys to build a chord · <kbd>Esc</kbd> lets go · or play with <kbd>A</kbd>–<kbd>;</kbd>, <kbd>Z</kbd>/<kbd>X</kbd> for octaves
        </span>
        <span className="kb-hint kb-hint-touch">Tap keys to build a chord, tap again to let go</span>

      </div>
    </section>
  );
}
