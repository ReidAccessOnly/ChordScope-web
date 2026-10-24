// One-time asset fetch. Run with `npm run fetch-assets`.
//
// ChordScope makes no network calls at runtime (other than Google Drive, which
// the user opts into), so the instrument samples and the PDF fonts are
// downloaded once at setup time and served from /public like any other asset.
//
// Samples: General MIDI soundfonts rendered to MP3 by gleitz/midi-js-soundfonts
//   (MusyngKite set, CC BY-SA 3.0). We take every 3rd semitone (C, Eb, Gb, A)
//   and let Tone.Sampler repitch the notes in between.
// Fonts: static TTF instances of Space Grotesk / Hanken Grotesk / Noto Music (SIL OFL)
//   for embedding in jsPDF, which cannot use WOFF2 or variable fonts.
import { mkdir, writeFile, access } from 'node:fs/promises';
import { dirname } from 'node:path';

const SOUNDFONT = 'https://gleitz.github.io/midi-js-soundfonts/MusyngKite';
const INSTRUMENTS = {
  piano: 'acoustic_grand_piano',
  rhodes: 'electric_piano_1',
  dx: 'electric_piano_2',
  clav: 'clavinet',
  vibes: 'vibraphone',
  guitar: 'acoustic_guitar_nylon',
  organ: 'drawbar_organ',
  church: 'church_organ',
  pad: 'pad_2_warm',
  poly: 'pad_3_polysynth',
  strings: 'string_ensemble_1',
  choir: 'choir_aahs',
  brass: 'brass_section',
};
const NAMES = ['C', 'Eb', 'Gb', 'A'];
const OCTAVES = [1, 2, 3, 4, 5, 6, 7];

const FONTS = {
  'SpaceGrotesk-SemiBold.ttf':
    'https://fonts.gstatic.com/s/spacegrotesk/v22/V8mQoQDjQSkFtoMM3T6r8E7mF71Q-gOoraIAEj42Vksj.ttf',
  'SpaceGrotesk-Medium.ttf':
    'https://fonts.gstatic.com/s/spacegrotesk/v22/V8mQoQDjQSkFtoMM3T6r8E7mF71Q-gOoraIAEj7aUUsj.ttf',
  // For ♭ and ♩, which the text fonts don't have.
  'NotoMusic-Regular.ttf': 'https://fonts.gstatic.com/s/notomusic/v21/pe0rMIiSN5pO63htf1sxItc.ttf',
  'HankenGrotesk-Regular.ttf':
    'https://fonts.gstatic.com/s/hankengrotesk/v12/ieVq2YZDLWuGJpnzaiwFXS9tYvBRzyFLlZg_f_Ncs2Za4Q.ttf',
};

async function exists(p) {
  try { await access(p); return true; } catch { return false; }
}

async function download(url, dest) {
  if (await exists(dest)) return 'skip';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${url}`);
  await mkdir(dirname(dest), { recursive: true });
  await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  return 'ok';
}

const jobs = [];
for (const [id, gm] of Object.entries(INSTRUMENTS)) {
  for (const o of OCTAVES) {
    for (const n of NAMES) {
      jobs.push([`${SOUNDFONT}/${gm}-mp3/${n}${o}.mp3`, `public/samples/${id}/${n}${o}.mp3`]);
    }
  }
}
for (const [file, url] of Object.entries(FONTS)) {
  jobs.push([url, `public/fonts/${file}`]);
}

let done = 0;
await Promise.all(
  jobs.map(async ([url, dest]) => {
    const r = await download(url, dest);
    done++;
    if (r === 'ok') process.stdout.write(`\r${done}/${jobs.length} ${dest}          `);
  }),
);
console.log(`\nAssets ready (${jobs.length} files).`);
