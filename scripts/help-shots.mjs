// Regenerate the pictures in the ? guide from the real app:
//   npm run dev            (in one terminal)
//   npm run help-shots     (in another)
// Uses your installed Chrome/Edge (set CHROME_PATH if it isn't found).
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const URL = process.argv[2] ?? 'http://localhost:5173/';
const candidates = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));
if (!executablePath) throw new Error('No Chrome/Edge found — set CHROME_PATH.');

// A small demo song: Intro, Verse (played ×2), Chorus with a push and a split bar.
const C = (degree, quality = 'major', bass) => ({ degree, quality, ...(bass !== undefined ? { bass } : {}) });
let n = 0;
const bar = (slots, extra = {}) => ({ id: 'h' + n++, slots, ...extra });
const one = (chord, extra) => bar([{ beat: 0, chord }], extra);
// The verse is "recorded": left hand holds the root, right hand plays ♩. ♪ 𝅗𝅥.
const riff = (root, triad) => {
  const ev = [];
  const hit = (notes, on, off) => notes.forEach((note) => ev.push({ t: on, note, vel: 0.8, on: true }, { t: off, note, vel: 0, on: false }));
  hit([root], 0, 3.95);
  hit(triad, 0, 1.45);
  hit(triad, 1.5, 1.95);
  hit(triad, 2, 3.95);
  return { perf: ev.sort((a, b) => a.t - b.t || a.on - b.on), perfTonic: 0 };
};
const verse = (first) => [
  one(C(0), { ...(first ? { section: 'Verse' } : {}), ...riff(48, [64, 67, 72]) }),
  one(C(9, 'minor'), riff(45, [64, 69, 72])),
  one(C(5), riff(41, [65, 69, 72])),
  one(C(7, 'dom7'), riff(43, [65, 71, 74])),
];
const chart = [
  one(C(5, 'maj7'), { section: 'Intro' }),
  ...verse(true),
  ...verse(false),
  one(C(5), { section: 'Chorus' }),
  one(C(5)),
  bar([{ beat: 0, chord: C(0, 'major', 4) }, { beat: 2, chord: C(7) }]),
  bar([{ beat: 0, chord: C(7), push: true }]),
];
const state = {
  key: 'C', bpm: 96, timeSig: { beats: 4, unit: 4 }, volume: 1, instrument: 'rhodes', metronome: true,
  countInMode: 'click', playbackSource: 'score', summarise: true, simileStyle: 'percent', showPushes: true, chartShows: 'both', chartView: 'chart',
  showBeatDots: true, reverb: 0.26, clickLevel: 0.7, timingOffsetMs: 0, welcomeSeen: true, releaseOnBlur: false,
  chart, title: 'Sunday Morning', arranger: '', useDriveFolder: true,
};

const browser = await chromium.launch({ executablePath });
const page = await browser.newPage({ viewport: { width: 1180, height: 1400 }, deviceScaleFactor: 1.5 });
await page.goto(URL, { waitUntil: 'networkidle' });
await page.evaluate((s) => localStorage.setItem('chordscope:v1', JSON.stringify({ state: s, version: 4 })), state);
await page.reload({ waitUntil: 'networkidle' });
await page.mouse.click(2, 2);
// Hold C/E on the computer keyboard (E3 G3 C4 → "C/E", 1/3) so the display and keys light up.
for (const k of ['d', 'g', 'k']) await page.keyboard.down(k);
await page.waitForTimeout(400);
// Select the chorus's split bar so the chart shows a selection.
await page.locator('.section-group', { hasText: 'Chorus' }).locator('.slot').nth(2).click();
await page.waitForTimeout(200);

const shots = [
  ['top', '.header'],
  ['live', '.live'],
  ['record', '.transport'],
  ['chart', '.chart'],
  ['keyboard', '.keyboard-wrap'],
];
await page.evaluate(() => { const b = document.querySelector('.chart-body'); if (b) b.style.height = 'auto'; });
for (const [name, sel] of shots) {
  await page.locator(sel).first().screenshot({ path: `public/help/${name}.png` });
  console.log('saved public/help/' + name + '.png');
}
// The piano score view of the same song.
await page.getByRole('tab', { name: 'Piano score' }).click();
await page.locator('.score-system').first().waitFor();
await page.waitForTimeout(300);
await page.locator('.chart').first().screenshot({ path: 'public/help/score.png' });
console.log('saved public/help/score.png');
await page.getByRole('tab', { name: 'Chord chart' }).click();
for (const k of ['d', 'g', 'k']) await page.keyboard.up(k);
await browser.close();
