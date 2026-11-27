import { useEffect, useRef, useState } from 'react';
import { chordLetters, chordSymbol, displayBars, displayLines, slotSpan, timeSigLabel } from '../chart/model';
import type { ChartDoc } from './pdf';
import { useApp, useMusicKey } from '../store';
import { keyLabel } from '../theory/keys';
import { IconClose, IconDownload, IconDrive } from '../ui/icons';
import { ChordName, NashvilleNumber } from '../ui/NashvilleNumber';
import { DriveError, driveConfigured, preloadGoogle, uploadPdf } from './drive';

// jsPDF is big; load it only when someone actually exports.
const loadPdf = () => import('./pdf');

type Busy = null | 'pdf' | 'drive';

export function ExportModal() {
  const open = useApp((s) => s.exportOpen);
  const setOpen = useApp((s) => s.setExportOpen);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      void preloadGoogle().catch(() => {
        /* reported when the user actually tries Drive */
      });
    }
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="modal"
      aria-labelledby="export-title"
      onClose={() => setOpen(false)}
      onClick={(e) => {
        // Click on the backdrop closes.
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      {open && <ExportForm onClose={() => setOpen(false)} />}
    </dialog>
  );
}

function ExportForm({ onClose }: { onClose(): void }) {
  const key = useMusicKey();
  const bpm = useApp((s) => s.bpm);
  const timeSig = useApp((s) => s.timeSig);
  const summarise = useApp((s) => s.summarise);
  const simile = useApp((s) => s.simileStyle === 'percent');
  const showPushes = useApp((s) => s.showPushes);
  const showBeatDots = useApp((s) => s.showBeatDots);
  const chart = useApp((s) => s.chart);
  const title = useApp((s) => s.title);
  const arranger = useApp((s) => s.arranger);
  const useDriveFolder = useApp((s) => s.useDriveFolder);
  const chartShows = useApp((s) => s.chartShows);
  const scoreGrid = useApp((s) => s.scoreGrid);
  const parts = useApp((s) => s.exportParts);
  const setSettings = useApp((s) => s.setSettings);
  const setMeta = useApp((s) => s.setMeta);
  const toast = useApp((s) => s.toast);
  const [busy, setBusy] = useState<Busy>(null);
  const [error, setError] = useState<{ message: string; retry: () => void } | null>(null);

  const doc: ChartDoc = {
    title: title || 'Untitled',
    arranger,
    key,
    bpm,
    timeSig,
    chart,
    summarise,
    simile,
    showPushes,
    showBeatDots,
    chartShows,
    includeChart: parts.chart,
    includeScore: parts.score,
    scoreGrid,
  };
  const nothing = !parts.chart && !parts.score;

  const savePdf = async () => {
    setBusy('pdf');
    setError(null);
    try {
      const { buildChartPdf, pdfFileName } = await loadPdf();
      const pdf = await buildChartPdf(doc);
      pdf.save(pdfFileName(doc.title));
      toast({ kind: 'success', message: `Saved “${pdfFileName(doc.title)}” to your downloads.` });
    } catch {
      setError({
        message: "Couldn't build the PDF: part of the app didn't load. Check your connection, then try again.",
        retry: savePdf,
      });
    } finally {
      setBusy(null);
    }
  };

  const saveDrive = async () => {
    setBusy('drive');
    setError(null);
    try {
      const { buildChartPdf, pdfFileName } = await loadPdf();
      const pdf = await buildChartPdf(doc);
      const file = await uploadPdf(pdf.output('blob'), pdfFileName(doc.title), useDriveFolder);
      toast(
        {
          kind: 'success',
          message: `Saved “${file.name}” to Google Drive${useDriveFolder ? ' › ChordScope' : ''}.`,
          link: file.webViewLink ? { href: file.webViewLink, label: 'Open in Drive' } : undefined,
        },
        9000,
      );
      onClose();
    } catch (e) {
      const message = e instanceof DriveError ? e.message : 'Something went wrong saving to Drive.';
      setError({ message, retry: saveDrive });
    } finally {
      setBusy(null);
    }
  };

  return (
    <form
      className="modal-body"
      onSubmit={(e) => {
        e.preventDefault();
        void savePdf();
      }}
    >
      <header className="modal-head">
        <h2 id="export-title">Export</h2>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          <IconClose />
        </button>
      </header>

      <div className="modal-grid">
        <div className="modal-fields">
          <label className="text-field">
            <span>Song title</span>
            <input
              value={title}
              placeholder="Untitled"
              onChange={(e) => setMeta({ title: e.target.value })}
              autoFocus
              maxLength={120}
            />
          </label>
          <label className="text-field">
            <span>Arranger</span>
            <input
              value={arranger}
              placeholder="Your name"
              onChange={(e) => setMeta({ arranger: e.target.value })}
              maxLength={80}
            />
          </label>
          <div className="readonly-row">
            <div className="text-field is-readonly">
              <span>Key</span>
              <output>{keyLabel(key)}</output>
            </div>
            <div className="text-field is-readonly">
              <span>Tempo</span>
              <output>
                {timeSigLabel(timeSig)} · <span className="quarter">♩</span> = {bpm}
              </output>
            </div>
          </div>

          <fieldset className="export-parts">
            <legend>Include</legend>
            <label className="check">
              <input type="checkbox" checked={parts.chart} onChange={(e) => setSettings({ exportParts: { ...parts, chart: e.target.checked } })} />
              <span>Chord chart</span>
            </label>
            <label className="check">
              <input type="checkbox" checked={parts.score} onChange={(e) => setSettings({ exportParts: { ...parts, score: e.target.checked } })} />
              <span>Piano score</span>
            </label>
          </fieldset>
          <label className="text-field">
            <span>Chords show</span>
            <select value={chartShows} onChange={(e) => setSettings({ chartShows: e.target.value as typeof chartShows })}>
              <option value="both">Chords + Nashville numbers</option>
              <option value="letters">Chords only</option>
              <option value="numbers">Nashville numbers only</option>
            </select>
          </label>

          {driveConfigured && (
            <label className="check">
              <input type="checkbox" checked={useDriveFolder} onChange={(e) => setMeta({ useDriveFolder: e.target.checked })} />
              <span>Save to a “ChordScope” folder in Drive</span>
            </label>
          )}
        </div>

        <Preview doc={doc} />
      </div>

      {error && (
        <div className="modal-error" role="alert">
          <span>{error.message}</span>
          <button type="button" className="link-btn" onClick={error.retry}>
            Try again
          </button>
        </div>
      )}

      <footer className="modal-actions">
        <button
          type="button"
          className="btn"
          onClick={saveDrive}
          disabled={busy !== null || !driveConfigured || nothing}
          title={driveConfigured ? undefined : 'Set VITE_GOOGLE_CLIENT_ID to enable Google Drive (see README)'}
        >
          <IconDrive />
          <span>{busy === 'drive' ? 'Saving to Drive…' : 'Save to Google Drive'}</span>
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy !== null || nothing}>
          <IconDownload />
          <span>{busy === 'pdf' ? 'Building PDF…' : 'Save as PDF'}</span>
        </button>
      </footer>
      {!driveConfigured && <p className="modal-note">Google Drive saving is off: this copy has no Google client ID configured.</p>}
    </form>
  );
}

/** The printed page, in miniature. */
function Preview({ doc }: { doc: ChartDoc }) {
  const beats = doc.timeSig.beats;
  return (
    <div className="paper" aria-label="Preview of the printed page">
      <div className="paper-title">{doc.title}</div>
      {doc.arranger.trim() && <div className="paper-sub">arr. {doc.arranger}</div>}
      <div className="paper-sub">
        Key of {keyLabel(doc.key)} · {timeSigLabel(doc.timeSig)} · <span className="quarter">♩</span> = {doc.bpm}
      </div>
      <hr />
      {!doc.includeChart && doc.includeScore && <p className="paper-score-note">Piano score: every bar written out on a grand staff.</p>}
      {doc.includeChart && (
      <div className="paper-chart">
        {displayLines(displayBars(doc.chart, doc.summarise, doc.simile)).map((line) => (
          <div key={line[0].measure.id}>
            {line[0].measure.section && <div className="paper-section">{line[0].measure.section}</div>}
            <div className="paper-line">
              {line.map((db) => {
                const m = db.measure;
                const isFinal = db.index === doc.chart.length - 1;
                const split = !db.simile && m.slots.length > 1;
                const cls = ['paper-bar', isFinal && 'is-final', db.repeatStart && 'is-rep-start', db.repeatTimes > 0 && 'is-rep-end'].filter(Boolean).join(' ');
                return (
                  <span key={m.id} className={cls}>
                    {db.simile ? (
                      <span className="paper-simile">%</span>
                    ) : (
                      <span className={`paper-chords ${split ? 'is-split' : ''}`} style={{ gridTemplateColumns: `repeat(${beats}, minmax(0, 1fr))` }}>
                        {m.slots.map((slot, i) => {
                          const [start, end] = slotSpan(m, i, beats);
                          return (
                            <span key={i} style={{ gridColumn: `${start + 1} / ${end + 1}` }}>
                              {slot.chord && doc.chartShows !== 'numbers' && (
                                <ChordName name={chordLetters(slot.chord, doc.key)} push={doc.showPushes && slot.push} className="cn-paper" />
                              )}
                              {slot.chord && doc.chartShows !== 'letters' && (
                                <NashvilleNumber
                                  symbol={chordSymbol(slot.chord, doc.key)}
                                  push={doc.showPushes && slot.push && doc.chartShows === 'numbers'}
                                  className={doc.chartShows === 'both' ? 'nn-paper nn-paper-sub' : 'nn-paper'}
                                />
                              )}
                            </span>
                          );
                        })}
                      </span>
                    )}
                    {db.repeatTimes > 0 && <span className="paper-times">×{db.repeatTimes}</span>}
                  </span>
                );
              })}
              {Array.from({ length: 4 - line.length }, (_, k) => (
                <span key={`p${k}`} className="paper-bar is-pad" />
              ))}
            </div>
          </div>
        ))}
      </div>
      )}
      {doc.includeChart && doc.includeScore && <p className="paper-score-note">+ Piano score on the following pages</p>}
    </div>
  );
}
