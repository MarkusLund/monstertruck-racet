// Sammenligner lerretet på Apple TV (Motor/Canvas.mm og src/tv/browser.js) med Chrome, med minnesjekk på.
//   node ios/TV/tests/lerret/kjor.mjs [del av navn]    avvik per lerret, størst først. Bildene (Chrome, TV, forskjell) legges i mappa som skrives ut
//   node ios/TV/tests/lerret/kjor.mjs minne            vokser minnet når lerreter blir til søppel?
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { execFile } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { promisify } from 'node:util';
import { crc32, deflateSync } from 'node:zlib';

const here = import.meta.dirname, tmp = process.env.LERRET_TMP || `${tmpdir()}/monstertruck-lerret`, what = process.argv[2] ?? '';
mkdirSync(`${tmp}/tv`, { recursive: true });
const run = promisify(execFile), sdk = (await run('xcrun', ['--sdk', 'macosx', '--show-sdk-path'])).stdout.trim(), exe = `${tmp}/lerret`, big = { maxBuffer: 1e8 };
const clang = (...args) => run('xcrun', ['clang++', '-target', 'arm64-apple-ios18.0-macabi', '-isysroot', sdk, '-iframework', `${sdk}/System/iOSSupport/System/Library/Frameworks`, '-fsanitize=address,undefined', ...args]);
await Promise.all([
  ...['tv', 'tegninger'].map((f) => build({ entryPoints: [`${here}/${f}.js`], bundle: true, format: 'iife', outfile: `${tmp}/${f}.js`, logLevel: 'error' })),
  ...[`${here}/lerret.mm`, process.env.LERRET_MOTOR || `${here}/../../Motor/Canvas.mm`].map((f, i) => clang('-std=gnu++20', '-fobjc-arc', '-O1', '-g', '-fno-sanitize-recover=undefined', '-I', `${here}/../../Motor`, '-c', f, '-o', `${tmp}/${i}.o`)),
]);
await clang(`${tmp}/0.o`, `${tmp}/1.o`, '-o', exe, ...['Foundation', 'UIKit', 'CoreText', 'CoreGraphics', 'JavaScriptCore'].flatMap((f) => ['-framework', f]));
if (what === 'minne') { console.log((await run(exe, [`${tmp}/tv.js`, what])).stderr); process.exit(); }

// Gruppene går side om side. Hver kjøres i samme rekkefølge begge steder, for noen teksturer lages bare første gang de trengs.
const browser = await chromium.launch({ channel: 'chrome' }), rows = [];
await Promise.all(['^(regler|truck|kasse|lakk)', '^bane [78] ', '^bane (9|10) ', '^bane 1[12] ', '^bane 1[34] '].map(async (group) => {
  const match = `(?=${group})(?=.*${what})`, page = await browser.newPage(), native = run(exe, [`${tmp}/tv.js`, `${tmp}/tv`, match], big);
  page.on('console', (m) => m.type() === 'error' && console.log(m.text()));
  await page.addScriptTag({ path: `${tmp}/tegninger.js` });
  const made = [];
  for (const name of await page.evaluate((m) => window.names.filter((n) => new RegExp(m).test(n)), match)) made.push(...await page.evaluate(async (n) => Promise.all(window.play(n).map(async ({ name, w, h, data }) => {
    const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(new Blob([data])); });
    return { name, w, h, data: url.slice(url.indexOf(',') + 1) };
  })), name));
  process.stderr.write((await native).stderr);
  for (const { name, w, h, data } of made) rows.push(compare(name, w, h, Buffer.from(data, 'base64'), readFileSync(`${tmp}/tv/${name}`)));
}));
await browser.close();
rows.sort((a, b) => b.mean - a.mean);
console.log(`${'lerret'.padEnd(34)} snitt  piksler over 32\n${rows.map((r) => `${r.name.padEnd(34)} ${r.mean.toFixed(2).padStart(5)}  ${r.far.toFixed(2).padStart(6)} %`).join('\n')}\nBildene ligger i ${tmp}`);

// Med alfa ganget inn: fargen i en gjennomsiktig piksel betyr ingenting. snitt: av 255.
function compare(name, w, h, a, b) {
  if (a.length !== b.length) throw new Error(`${name}: ${a.length} mot ${b.length} byte`);
  let sum = 0, far = 0;
  const sheet = Buffer.alloc(w * 3 * h * 4, 255);
  for (let i = 0; i < w * h; i++) {
    let most = Math.abs(a[i * 4 + 3] - b[i * 4 + 3]);
    for (let k = 0; k < 3; k++) most = Math.max(most, Math.abs(a[i * 4 + k] * a[i * 4 + 3] - b[i * 4 + k] * b[i * 4 + 3]) / 255);
    sum += most;
    far += most > 32;
    const x = i % w, row = (i - x) * 3;
    a.copy(sheet, (row + x) * 4, i * 4, i * 4 + 4); b.copy(sheet, (row + w + x) * 4, i * 4, i * 4 + 4);
    sheet.fill(255 - Math.min(255, most * 4), (row + w * 2 + x) * 4, (row + w * 2 + x) * 4 + 3);
  }
  writeFileSync(`${tmp}/${name}.png`, png(w * 3, h, sheet));
  return { name, mean: sum / (w * h), far: (100 * far) / (w * h) };
}
function png(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h), head = Buffer.alloc(13);
  for (let y = 0; y < h; y++) rgba.copy(raw, (w * 4 + 1) * y + 1, w * 4 * y, w * 4 * (y + 1));
  head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 6], 8);
  const part = (type, data) => { const b = Buffer.concat([Buffer.alloc(4), Buffer.from(type), data, Buffer.alloc(4)]); b.writeUInt32BE(data.length, 0); b.writeUInt32BE(crc32(b.subarray(4, -4)), b.length - 4); return b; };
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw, { level: 1 })), part('IEND', Buffer.alloc(0))]);
}
