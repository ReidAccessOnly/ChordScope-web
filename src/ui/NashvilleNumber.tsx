import type { LetterName } from '../theory/detect';
import type { NashvilleSymbol } from '../theory/nashville';

const SUFFIX_WORDS: Record<string, string> = {
  '-': 'minor',
  '△': 'major',
  '°': 'diminished',
  ø: 'half-diminished',
  '+': 'augmented',
  sus: 'sus',
  sus2: 'sus 2',
};

/** How a screen reader should say "♭7-⁷/5": "flat 7 minor 7 over 5". */
export function spokenNashville(s: NashvilleSymbol): string {
  return [
    s.accidental === '♭' ? 'flat' : s.accidental === '♯' ? 'sharp' : '',
    s.numeral,
    SUFFIX_WORDS[s.main] ?? s.main,
    s.sup,
    s.bass ? `over ${s.bass.accidental === '♭' ? 'flat ' : s.bass.accidental === '♯' ? 'sharp ' : ''}${s.bass.numeral}` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** A Nashville number typeset with a real superscript; `push` adds the anticipation mark (^). */
export function NashvilleNumber({ symbol, className = '', push = false }: { symbol: NashvilleSymbol; className?: string; push?: boolean }) {
  return (
    <span className={`nn ${className}`} role="img" aria-label={`${push ? 'push ' : ''}${spokenNashville(symbol)}`}>
      {push && <span className="nn-push">^</span>}
      {symbol.accidental && <span className="nn-acc">{symbol.accidental}</span>}
      <span className="nn-num">{symbol.numeral}</span>
      {symbol.main && <span className={`nn-main ${/^[a-z]/.test(symbol.main) ? 'is-word' : ''}`}>{symbol.main}</span>}
      {symbol.sup && <sup className="nn-sup">{symbol.sup}</sup>}
      {symbol.bass && (
        <span className="nn-slash">
          /
          <span className="nn-bass">
            {symbol.bass.accidental && <span className="nn-acc">{symbol.bass.accidental}</span>}
            {symbol.bass.numeral}
          </span>
        </span>
      )}
    </span>
  );
}

/** A letter chord name ("B♭m7/D"): root, a smaller quality suffix, and the slash bass. */
export function ChordName({ name, className = '', push = false }: { name: LetterName; className?: string; push?: boolean }) {
  return (
    <span className={`cn ${className}`} role="img" aria-label={`${push ? 'push ' : ''}${name.text}`}>
      {push && <span className="nn-push">^</span>}
      <span className="cn-root">{name.root}</span>
      {name.suffix && <span className="cn-suffix">{name.suffix}</span>}
      {name.bass && <span className="cn-bass">/{name.bass}</span>}
    </span>
  );
}
