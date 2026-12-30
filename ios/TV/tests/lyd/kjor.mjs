// Sammenligner lydmotoren på Apple TV (Motor/Audio.mm) med Chrome.
//   node ios/TV/tests/lyd/kjor.mjs [del av navn]      nivå, spektrum og avvik for hver graf i grafer.js
//   node ios/TV/tests/lyd/kjor.mjs tid                 prosessorbruk uten JIT, som på Apple TV
//   node ios/TV/tests/lyd/kjor.mjs address|thread      minnefeil og kappløp mens spillet og lydtråden går samtidig
//   node ios/TV/tests/lyd/kjor.mjs minne [sekunder]    vokser minnet?
import { chromium } from '@playwright/test';
import { build } from 'esbuild';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';

const here = import.meta.dirname, tmp = process.env.LYD_TMP || `${tmpdir()}/monstertruck-lyd`, motor = process.env.LYD_MOTOR || `${here}/../../Motor/Audio.mm`;
const [what = '', secs] = process.argv.slice(2);
mkdirSync(tmp, { recursive: true });
await Promise.all(['tv', 'chrome'].map((f) => build({ entryPoints: [`${here}/${f}.js`], bundle: true, format: 'iife', outfile: `${tmp}/${f}.js`, logLevel: 'error' })));
const check = ['address', 'thread'].includes(what) ? [`-fsanitize=${what}`] : [], exe = `${tmp}/lyd-${check.length ? what : 'rask'}`;
execFileSync('xcrun', ['clang++', '-std=gnu++20', '-fobjc-arc', '-O2', '-g', ...check, '-I', `${here}/../../Motor`, `${here}/lyd.mm`, motor, '-o', exe, ...['Foundation', 'AVFAudio', 'Accelerate', 'JavaScriptCore', 'CoreGraphics'].flatMap((f) => ['-framework', f])], { stdio: 'inherit' });
const native = (...args) => execFileSync(exe, [`${tmp}/tv.js`, ...args], { env: { ...process.env, JSC_useJIT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] }).toString();

if (what === 'tid') for (const g of ['hele spillet', 'bare motorer', 'musikk by', 'musikk meny']) process.stdout.write(native('tid', g));
else if (check.length) process.stdout.write(native('traader', secs || '60', '4'));
else if (what === 'minne') process.stdout.write(native('traader', secs || '600', '15'));
else await compare();

async function compare() {
  const browser = await chromium.launch({ channel: 'chrome' }), rows = [];
  const open = async () => { const page = await browser.newPage(); page.on('console', (m) => m.type() === 'error' && console.log(m.text())); await page.addScriptTag({ path: `${tmp}/chrome.js` }); return page; };
  const names = (await (await open()).evaluate(() => window.names)).filter((x) => x.includes(what)), left = [...names.entries()].reverse(); // de lengste ligger sist
  await Promise.all(Array.from({ length: 6 }, async () => {
    const page = await open();
    for (let next; (next = left.shift());) {
      const [i, name] = next, file = `${tmp}/${name.replaceAll('/', '-')}`;
      const [raw] = await Promise.all([page.evaluate((x) => window.play(x), name), promisify(execFile)(exe, [`${tmp}/tv.js`, 'spill', name, `${file}.tv.f32`])]);
      writeFileSync(`${file}.chrome.f32`, Buffer.from(raw, 'base64'));
      const r = measure(floats(readFileSync(`${file}.chrome.f32`)), floats(readFileSync(`${file}.tv.f32`)));
      rows[i] = `${name.padEnd(36)} ${r.rms.toFixed(2).padStart(7)} dB ${r.peak.toFixed(2).padStart(6)} ${r.diff.toFixed(0).padStart(6)} dB ${String(r.lag).padStart(6)}       ${r.band.toFixed(2)} dB ved ${r.at} Hz`;
    }
  }));
  await browser.close();
  console.log(`${'graf'.padEnd(36)}  nivå (RMS)  topp    avvik   forskyvning  spektrum: største forskjell per oktavbånd\n${rows.join('\n')}`);
}

function floats(b) { return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }
// a: Chrome, b: TV-en. avvik: det som er igjen når den ene trekkes fra den andre, etter å ha funnet beste forskyvning i prøver.
function measure(a, b) {
  const n = a.length / 2, db = (x, y) => 10 * Math.log10((x + 1e-20) / (y + 1e-20));
  const power = (x) => x.reduce((s, v) => s + v * v, 0), pa = power(a), top = (x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const error = (lag, stride) => { let s = 0; for (const c of [0, n]) for (let i = 1500; i < n - 1500; i += stride) s += (a[c + i] - b[c + i + lag]) ** 2; return s; };
  let lag = 0, best = error(0, 1);
  if (db(best, pa) > -40) for (let l = -1400; l <= 1400; l++) { const e = error(l, 7) * 7; if (e < best * 0.8) { best = e; lag = l; } }
  const sa = spectrum(a, n), sb = spectrum(b, n), most = Math.max(...sa);
  let band = 0, at = 0;
  sa.forEach((v, i) => { if (v < most * 1e-5) return; const d = db(sb[i], v); if (Math.abs(d) > Math.abs(band)) { band = d; at = Math.round(31.25 * 2 ** i); } });
  return { rms: db(power(b), pa), peak: 2 * db(top(b), top(a)), diff: db(error(lag, 1), pa), lag, band, at };
}
// Effekten i oktavbåndene fra 31 Hz og opp.
function spectrum(x, n) {
  const F = 4096, out = new Array(10).fill(0), re = new Float64Array(F), im = new Float64Array(F);
  for (const c of [0, n]) for (let at = 0; at + F <= n; at += F) {
    for (let i = 0; i < F; i++) { re[i] = x[c + at + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / F)); im[i] = 0; }
    fft(re, im);
    for (let i = 1; i < F / 2; i++) { const k = Math.round(Math.log2((i * 48000) / F / 31.25)); if (k >= 0 && k < 10) out[k] += re[i] ** 2 + im[i] ** 2; }
  }
  return out;
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len *= 2) for (let k = 0; k < len / 2; k++) {
    const a = (-2 * Math.PI * k) / len, c = Math.cos(a), s = Math.sin(a);
    for (let i = k; i < n; i += len) { const j = i + len / 2, x = re[j] * c - im[j] * s, y = re[j] * s + im[j] * c; re[j] = re[i] - x; im[j] = im[i] - y; re[i] += x; im[i] += y; }
  }
}
