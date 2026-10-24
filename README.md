# ChordScope

Play a MIDI keyboard and see every chord, by name and as a **Nashville number** (slash chords included, e.g. `1/3`), in the key you've chosen. ChordScope draws the held notes on a grand staff and plays them through thirteen sampled instruments: piano, Rhodes, organs, strings, choir and more. One recording gives you two things to read: a **chord chart** (chords with their Nashville numbers, re-spelled whenever you change key) and a **piano score** (everything you played, written out on a grand staff). Export either or both as a PDF, to your computer or to Google Drive.

Everything runs in the browser. Nothing you play leaves your device; the only network calls are to Google, and only if you choose **Save to Google Drive**.

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # theory, MIDI, staff and chart tests (Vitest)
npm run build      # type-check + production build into dist/
```

The instrument samples and PDF fonts are already in `public/`. If they ever go missing, `npm run fetch-assets` downloads them again. It's a one-time setup step; the app itself never fetches them from the internet.

## Browser support

| | MIDI keyboard | Everything else |
|---|---|---|
| Chrome, Edge, Opera (desktop, Android) | ✅ | ✅ |
| Safari, Firefox | ❌ No Web MIDI | ✅ Use the on-screen keys or your computer keyboard |

Web MIDI also needs a secure page: `https://` or `http://localhost`. The app detects both cases and explains what's missing.

The first time you click **Connect MIDI**, Chrome asks for permission. After that ChordScope reconnects on its own.

**Why the first click matters:** every browser keeps a page silent until you click or press a key on it, and notes from a MIDI keyboard don't count. New users get a welcome card whose button is that click. After that, if you play MIDI before clicking, a big *Click anywhere to turn on sound* prompt appears, and one click fixes it. Notes you click or type while the sound is starting are queued and played, not lost.

## Playing without a MIDI keyboard

- **Click or tap** the on-screen keys to latch notes on and build a chord. Click again to let go; **Esc** releases them all.
- **Computer keyboard:** `A W S E D F T G Y H U J K O L P ;` is a piano row starting at C3. `Z` and `X` shift it down or up an octave.
- **Shortcuts:** `R` records/stops, `C` captures, `Space` plays or stops, `←`/`→` move through the chart, `Delete` clears the selected space (press again to remove an empty bar), `Ctrl+Z`/`Ctrl+Y` undo and redo.
- **Clicking away from the window** (to a DAW, say) keeps notes you're holding on the computer keyboard sounding. Turn on *Stop notes when I click away* in **Settings → Keyboard** if you'd rather they stop. Either way, a key that gets stuck is released by pressing it again or pressing `Esc`.
- **The on-screen keyboard grows to fit.** It starts at C3–C5. Play outside that, on any input, and it widens in whole octaves so every note you play is shown. It never shrinks by itself; press **Reset keyboard** to return to C3–C5.

## Keys and scales

- **Key = a key note + a scale:** Major; Minor, Harmonic minor, Melodic minor; Dorian, Phrygian, Lydian, Mixolydian, Locrian; Major/Minor pentatonic and Blues. Minor-type keys use the usual names (C♯ minor, not D♭ minor).
- **Numbers follow the scale.** In A minor, Am – F – G reads **1- 6 7**, E major is **5**, and the raised leading tone is **♯7**. Settings → *Numbers in minor keys and modes* switches to **1- ♭6 ♭7** (from the parallel major) or **6- 4 5** (from the relative major). Pentatonic and blues keys number from their parent major/minor scale.
- **The scale's notes are marked on the keyboard** (a dot, with a ring on the key note). Turn it off in Settings.
- **Practical spelling.** Notes are named the way players read them: B, never C♭; E, never F♭; F, never E♯; C, never B♯; no double sharps or flats. So A♭ minor reads A♭ B E♭.

## Settings, help and the staff

- **Settings** (the cog, top left). **Chart:** summarise repeats, `%` or the number again for same-again bars, push marks, beat dots. **Playback:** hear *my playing* or *chart chords*. **Sound:** reverb and click volume. **Keyboard:** stop notes when you click away. **Recording:** a timing adjustment if takes land consistently early or late.
- **The ? button** opens a guide with a screenshot and a short explanation of each part of the screen, plus the keyboard shortcuts. A 10-second welcome card appears once for new users (Settings → *Show the welcome card again*). The guide's pictures are real screenshots: run `npm run dev`, then `npm run help-shots` to regenerate them after UI changes (uses your installed Chrome or Edge).
- **Grand staff.** Notes are shown on treble + bass, split the way a pianist writes them: a one-hand chord stays on one staff, and a two-hand voicing splits at middle C. Very high or low chords get 8va/8vb.

## Tempo and volume

- **Tap tempo:** tap **Tap** at least four times in time; the button counts `2/4`, `3/4` until then. The tempo comes from the median gap between taps, so one stray tap doesn't throw it off. Pause for two seconds to start a new count.
- **Volume:** the slider in the header sets the master volume, and the speaker icon mutes and unmutes. Both are saved with your settings.

## Recording: the chord chart and the piano score

A take records every note you play, with its exact timing, velocity and pedalling (using each MIDI message's own timestamp), and when each key came up. From that, ChordScope writes two views, switched with the **Chord chart | Piano score** tabs:

- **The piano score:** your notes on a grand staff, rounded to 16th notes (or 8ths: Settings → Playback). Each onset goes to the left or right hand the way the live staff splits them. A note held while others move is tied. Under the sustain pedal, a note is written as long as its key was down, and the pedal does the ringing. **Play** plays this score, so what you hear is what's written. Your exact playing is kept underneath, so switching between 16ths and 8ths rewrites the score without re-recording. Bars made with Capture or by hand are written (and played) from their chord. To hear every bar as plain chart chords instead, set Settings → Playback → **When you press Play, hear: Chart chords**.
- **The chord chart:** each chord as letters (C, Am7, G/B) with its Nashville number under it; Settings → Chart chooses chords, numbers or both. The chart stores numbers, so changing the key re-spells the letters, and the score and playback move to the new key too. Pick the key before you record: changing it afterwards transposes the song rather than re-numbering it. The chart shows just which chord is in each bar, on which beat. Rhythm doesn't clutter it. Stabs and re-strikes of the same chord don't add anything, and a chord that only passes by for a moment is left off. The one rhythm mark is the Nashville **push** (`^4`): a chord played clearly on the "and" before a beat is written on that beat with a caret. A chord that's merely a little early or late is written on the beat, with no mark.

## Repeats: record less, read less

- **Summarised automatically (display only; switch it off in Settings).** When a phrase of 2–8 bars comes round again and again, the chart and PDF show it once as `‖: 1 | 4 | 5 | 1 :‖ ×4`. A bar the same as the one before shows as `%`. Nothing is deleted: Play still plays every bar exactly as you played it. Untick **Summarise repeats** to see everything written out. In the summarised view, editing a bar inside a repeat changes every pass of it, so it stays a repeat (one Undo reverts all of them).
- **Set by hand, to record less.** Click a bar, shift-click another to select a range, then choose **Repeat ×N**. Those bars really do play N times, so you can record the verse once and have it count four times. Choose **Repeat bar…** to remove it.

## Arranging: drag, groups and repeat counts

- **Drag bars** to reorder them; a brass line shows where they'll land. Grab a bar inside a shift-selected range to move the whole range. In the summarised view, grabbing a repeat you played moves all its passes together. No mouse? Use **◀ Move / Move ▶** in the toolbar, or `Alt+←` / `Alt+→`.
- **Sections are groups.** Each named section (Verse, Chorus, Bridge…) is drawn as its own box. Select a range and pick **Group as…** to make it a section that ends where the range ends. Drag a section's label to move the whole section; click the label to select all its bars. **Duplicate** adds a copy straight after (for "Chorus again"), and **Ungroup** removes the group but keeps the bars. A bar you drag into another section joins it, so reordering never splits a section.
- **Remove several bars at once:** highlight them (click, then shift-click) and press **Remove N bars** or `Delete`. A section that loses its first bars keeps its label on what's left of it, and a hand-set repeat keeps its remaining bars. In the summarised view, removing a bar of a repeat you played removes it from every pass.
- **Change how many times a repeat plays.** Click its **×N** (or any bar in it) and choose a new count from the Repeat menu. For a repeat you set by hand, only the count changes. For one you *played*, fewer passes removes the last ones; more passes adds copies of the last pass, recorded playing included, so playback stays whole. One Undo reverts either.

## Recording and editing the chart

Set the **Time** signature (2/4, 3/4, 4/4, 5/4, 6/8, 7/8 or 12/8) and the tempo, then:

- **Record** plays a one-bar count-in (4-3-2-1 in 4/4), shown large over the chart, then records in time with the click. Bars fill in as they go by, whether or not you play. A chord still held across a barline carries into the next bar, a bar where you play nothing is left as an empty space, and a chord played slightly early lands on the beat. Recording starts at the **selected bar** and overwrites from there; select the **+** cell at the end to add on instead. Press **Stop** (or `R`) to finish; one **Undo** takes back the whole take.
- **Playing along with a song?** Set **Count-in: tap along** next to Record. Press Record, then tap the song's beat for one bar (Space, or click the chart), starting on beat 1. ChordScope takes the tempo *and* the position of the beat from your taps, and recording starts on the song's next downbeat, in step with the music. (In 6/8 and 12/8, tap the dotted-quarter pulse.)
- **Latency is handled for you.** Speakers, and especially Bluetooth headphones, play sound a little late. Recorded chords are shifted back by your audio device's reported latency so they land on the beat you played them on.
- **Straight in** (the third count-in option) skips the count-in: recording starts on beat 1 the moment you press Record.
- **Capture** writes the chord you're holding (or just played) into the selected spot and moves on to the next one: the old "press a chord, add a bar" workflow.
- **Editing** works on the selected bar, using the toolbar above the chart:
  - **Split** halves the selected space so another chord fits (split again for single beats); **Join** merges it back.
  - **Clear** turns a chord into an empty space.
  - **+ Bar** inserts an empty bar; **Remove bar** deletes one.
  - **Section** marks where Intro, Verse, Chorus, Bridge, A, B or a custom name starts. Each section begins on a new line, in the app and in the PDF.
- Split bars are underlined, as in a hand-written Nashville chart.

The chart and your settings are saved in `localStorage`, so a page refresh never loses work.

## Google Drive setup (optional)

Without a client ID, **Save to Google Drive** is disabled with a note; everything else works.

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project (or pick one) and **enable the Google Drive API**.
2. Under **APIs & Services → OAuth consent screen**, configure the app and add the scope `https://www.googleapis.com/auth/drive.file`. While the app is in *Testing*, add your Google account as a test user.
3. Under **Credentials → Create credentials → OAuth client ID**, choose **Web application** and add your origins to **Authorized JavaScript origins**, e.g. `http://localhost:5173` and your production URL. No redirect URI is needed.
4. Copy `.env.example` to `.env.local` and set:

   ```
   VITE_GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
   ```

5. Restart `npm run dev`.

How it works: the Google Identity Services *token model* opens a popup and hands an access token straight to the page. There's no backend and no client secret. The only scope requested is `drive.file`, which lets ChordScope see files **it created** and nothing else in your Drive. The token is kept in memory only. By default, PDFs go into a `ChordScope` folder that the app creates on first use; untick the box in the export dialog to save to My Drive instead.

## How the code is laid out

```
src/
  midi/      Web MIDI + the capture loop            ← heavily commented
    messages.ts     raw MIDI bytes → note on/off/sustain
    heldNotes.ts    held-note state machine: 50 ms chord grouping, sustain pedal,
                    multiple input sources
    webMidi.ts      permission, device list, hot-plug
    useMidi.ts      React hook around the above
  theory/    chord detection → Nashville numbers     ← heavily commented, pure
    keys.ts         keys, pitch classes, spelling (flats for flat keys, etc.)
    nashville.ts    degree → number, quality → suffix, function names
    detect.ts       tonal Chord.detect + candidate ranking → ChordAnalysis
  staff/     grand staff: layout maths (pure), clef outlines, SVG renderer
  chart/     bars/slots/sections model + editing (pure), live-recording logic,
             beat clock, transport, chart view
  audio/     looping multisampler + master FX (reverb → compressor → limiter)
  score/     piano score: quantiser (pure, tested) and VexFlow renderer
  export/    PDF (jsPDF): chord chart + score pages; Google Drive upload; export dialog
  ui/        header, live panel, keyboard, transport bar, settings, welcome card, guide, toasts
  pipeline.ts  wires every input into one HeldNotes instance and fans out
               to audio, the UI and the live recorder
  store.ts     Zustand store (settings and chart persisted)
```

If you're here to learn the two novel parts, start with [`src/midi/heldNotes.ts`](src/midi/heldNotes.ts) and then [`src/theory/detect.ts`](src/theory/detect.ts). Each opens with a walkthrough of the whole flow, and the tests next to them (`midi.test.ts`, `theory.test.ts`) read like worked examples.

### A few decisions worth knowing

- **Choosing between readings.** C-E-G-A is both C6 and Am7. `detect.ts` ranks tonal's candidates: plain qualities before exotic ones, then roots in the key, then a score of *simplicity + a penalty when the root isn't in the bass*. That's why C-E-G-A over C reads as C6 and over A reads as Am7, while an inverted triad still reads as its root chord.
- **Chords under the sustain pedal.** When you lift your hand and play a new chord with the pedal down, the old notes keep ringing but drop out of detection. You meant "F", not "C-E-F-G-A-C".
- **Charts store degrees, not letters.** A bar is `{ degree: 7, quality: 'dom7' }`, so changing the key never rewrites the chart; the letters are worked out for whatever key you're in (`letterName` in `detect.ts`, shared with the live display so the two always agree). A recording remembers the key it was played in (`perfTonic`), so the score and playback move with the key too.
- **Score, not raw playback.** `score/quantize.ts` snaps your playing to the grid, splits it into hands, and cuts it into note values you can read (whole beats on beats, short notes inside their beat, ties across beats and barlines). Play schedules those same notes, so the page and the sound can't disagree. VexFlow draws the staves as SVG, and is loaded only when you open the score or export it.
- **sus2 is written `sus2`.** Plain `sus` means sus4 by convention; merging the two would lose information on paper.
- **Samples loop.** The source samples are about 3 s long. Sustaining sounds (organs, pads, strings, choir, brass) loop a steady middle section, with a crossfade baked in when the samples load, so held chords never cut out.
- **Loud but clean.** The samples are recorded very quietly, so each instrument is normalised when it loads and trimmed so all thirteen sit at a similar level. Percussive sounds are kept a little lower so their attack doesn't hit the limiter, which is what made the Rhodes sound crunchy. The limiter's attack and release are deliberately slow, and a soft clipper at the end means nothing can go past full scale.

## Credits and licences

- Instrument samples: [gleitz/midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts), MusyngKite General MIDI set, CC BY-SA 3.0.
- Fonts: Space Grotesk, Hanken Grotesk and Noto Music, SIL Open Font License, via Fontsource / Google Fonts (self-hosted). The clef and brace outlines on the staff come from Noto Music.
- Chord detection: [tonal](https://github.com/tonaljs/tonal). Audio: [Tone.js](https://tonejs.github.io/). PDF: [jsPDF](https://github.com/parallax/jsPDF). Score engraving: [VexFlow](https://www.vexflow.com/) (MIT) with the Bravura font (SIL OFL).
