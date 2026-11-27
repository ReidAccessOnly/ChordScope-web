import { type ReactNode, useEffect, useRef } from 'react';
import { useApp } from '../store';
import { IconClose } from './icons';

/** One place for every preference, grouped by what it affects. */
export function SettingsDialog() {
  const open = useApp((s) => s.panel === 'settings');
  const setPanel = useApp((s) => s.setPanel);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="modal modal-narrow"
      aria-labelledby="settings-title"
      onClose={() => setPanel(null)}
      onClick={(e) => {
        if (e.target === e.currentTarget) setPanel(null);
      }}
    >
      {open && <SettingsBody onClose={() => setPanel(null)} />}
    </dialog>
  );
}

function SettingsBody({ onClose }: { onClose(): void }) {
  const s = useApp();
  const set = s.setSettings;

  return (
    <div className="modal-body settings">
      <header className="modal-head">
        <h2 id="settings-title">Settings</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <IconClose />
        </button>
      </header>

      <Group title="Key &amp; numbers">
        <Row
          label="Numbers in minor keys and modes"
          hint="How a song in A minor going Am – F – G is numbered. Major keys are the same either way."
        >
          <Segmented
            value={s.numbering}
            onChange={(v) => set({ numbering: v })}
            options={[
              ['scale', '1- 6 7'],
              ['flats', '1- ♭6 ♭7'],
              ['relative', '6- 4 5'],
            ]}
          />
        </Row>
        <Toggle
          label="Show the scale on the keyboard"
          hint="Mark the notes of the chosen key's scale on the on-screen keys; the key note gets a ring."
          checked={s.showScale}
          onChange={(v) => set({ showScale: v })}
        />
        <Toggle
          label="Show the staff on the Play page"
          hint="The notes you hold on a grand staff, next to the circle."
          checked={s.showStaff}
          onChange={(v) => set({ showStaff: v })}
        />
      </Group>

      <Group title="Chart">
        <Row label="Chords on the chart" hint="Letter names change with the key; Nashville numbers stay the same in every key.">
          <Segmented
            value={s.chartShows}
            onChange={(v) => set({ chartShows: v })}
            options={[
              ['both', 'Chords + numbers'],
              ['numbers', 'Numbers'],
              ['letters', 'Chords'],
            ]}
          />
        </Row>
        <Toggle
          label="Summarise repeats"
          hint="Show bars you played over and over once, as ‖: … :‖ ×4. Nothing is deleted; Play still plays every bar."
          checked={s.summarise}
          onChange={s.setSummarise}
        />
        <Row label="A bar the same as the one before" hint="Standard chart shorthand is %; or write the number out again.">
          <Segmented
            value={s.simileStyle}
            onChange={(v) => set({ simileStyle: v })}
            options={[
              ['percent', 'Show %'],
              ['number', 'Number again'],
            ]}
          />
        </Row>
        <Toggle
          label="Push marks (^)"
          hint="Mark chords played on the “and” before a beat, e.g. ^4."
          checked={s.showPushes}
          onChange={(v) => set({ showPushes: v })}
        />
        <Toggle label="Beat dots" hint="The small dots under each bar." checked={s.showBeatDots} onChange={(v) => set({ showBeatDots: v })} />
      </Group>

      <Group title="Playback">
        <Row label="When you press Play, hear" hint="Bars you made with Capture or by hand always play the chart's chords.">
          <Segmented
            value={s.playbackSource}
            onChange={s.setPlaybackSource}
            options={[
              ['score', 'The score'],
              ['chart', 'Chart chords'],
            ]}
          />
        </Row>
        <Row
          label="Shortest note in the score"
          hint="Your playing is written (and played back) on this grid. 8ths reads simpler; 16ths keeps quicker rhythms. You can switch any time: nothing is lost."
        >
          <Segmented
            value={String(s.scoreGrid)}
            onChange={(v) => set({ scoreGrid: Number(v) as 8 | 16 })}
            options={[
              ['16', '16th notes'],
              ['8', '8th notes'],
            ]}
          />
        </Row>
      </Group>

      <Group title="Sound">
        <Slider label="Reverb" value={s.reverb} onChange={(v) => set({ reverb: v })} format={(v) => `${Math.round(v * 100)}%`} />
        <Slider label="Click volume" value={s.clickLevel} onChange={(v) => set({ clickLevel: v })} format={(v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`)} />
      </Group>

      <Group title="Keyboard">
        <Toggle
          label="Stop notes when I click away"
          hint="Clicking into another window lets go of notes held on the computer keyboard. Off: they keep sounding (press the key again or Esc to stop one)."
          checked={s.releaseOnBlur}
          onChange={s.setReleaseOnBlur}
        />
      </Group>

      <Group title="Recording">
        <Slider
          label="Timing adjustment"
          hint="If recorded chords keep landing after the beat, move this towards Earlier (and vice versa)."
          value={s.timingOffsetMs}
          min={-150}
          max={150}
          step={5}
          onChange={(v) => set({ timingOffsetMs: v })}
          format={(v) => (v === 0 ? '0 ms' : v < 0 ? `${-v} ms earlier` : `${v} ms later`)}
          ends={['Earlier', 'Later']}
        />
      </Group>

      <Group title="Help">
        <div className="settings-actions">
          <button type="button" className="btn btn-quiet" onClick={() => s.setPanel('help')}>
            Open the guide
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            onClick={() => {
              set({ welcomeSeen: false });
              onClose();
            }}
          >
            Show the welcome card again
          </button>
        </div>
      </Group>
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="settings-group">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div className="settings-text">
        <span className="settings-label">{label}</span>
        {hint && <span className="settings-hint">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }: { label: string; hint?: string; checked: boolean; onChange(v: boolean): void }) {
  return (
    <label className="settings-row settings-toggle">
      <span className="settings-text">
        <span className="settings-label">{label}</span>
        {hint && <span className="settings-hint">{hint}</span>}
      </span>
      <input type="checkbox" role="switch" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function Segmented<T extends string>({ value, onChange, options }: { value: T; onChange(v: T): void; options: [T, string][] }) {
  return (
    <div className="segmented" role="radiogroup">
      {options.map(([v, label]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} className={value === v ? 'is-on' : ''} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  );
}

function Slider({
  label,
  hint,
  value,
  onChange,
  format,
  min = 0,
  max = 1,
  step = 0.01,
  ends,
}: {
  label: string;
  hint?: string;
  value: number;
  onChange(v: number): void;
  format(v: number): string;
  min?: number;
  max?: number;
  step?: number;
  ends?: [string, string];
}) {
  const fill = ((value - min) / (max - min)) * 100;
  return (
    <div className="settings-row settings-slider">
      <div className="settings-text">
        <span className="settings-label">
          {label} <span className="settings-value">{format(value)}</span>
        </span>
        {hint && <span className="settings-hint">{hint}</span>}
      </div>
      <div className="settings-range">
        {ends && <span className="settings-end">{ends[0]}</span>}
        <input
          className="volume-slider"
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          aria-label={label}
          style={{ ['--fill' as string]: `${fill}%` }}
          onChange={(e) => onChange(Number(e.target.value))}
        />
        {ends && <span className="settings-end">{ends[1]}</span>}
      </div>
    </div>
  );
}
