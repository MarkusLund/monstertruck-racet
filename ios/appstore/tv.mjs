// Lager bildene til Apple TV i App Store: starter TV-appen i simulatoren, stiller opp motivene (tv-film.js) og setter på titlene.
//   node ios/appstore/tv.mjs --app=<MonstertruckTV.app, bygget i Debug for simulatoren> --sim=<id til en startet Apple TV i 1080p>
//   … --bare=boss,kart     bare noen av bildene
//   … --plakat             bare plakatene, fra de rå bildene i raa/
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSync } from 'esbuild';
import { lagretKampanje } from './kampanje.mjs';
import { MOTIVER, rundt, skjerm } from './motiver.mjs';
import { kontaktark, lesPng, plakat } from './plakat.mjs';
import { MAPPE, startChrome } from './spill.mjs';

const valg = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v = true] = a.replace(/^--/, '').split('='); return [k, v]; }));
const APP = 'no.haavelund.monstertruck', TV = { navn: 'Apple TV', px: [1920, 1080] };
const løp = (x) => ({ boter: 4, spillere: 1, kjør: 40, ...x });
const hel = { b: 77, x: 10.7, y: 11.4 }; // bildet i en ramme under tittelen, så HUD-en ikke dekkes

// Motivene er de samme som i motiver.mjs, i 16:9.
const SCENER = {
  krasje: løp({ seed: 31, s: 812, steg: 46, ved: { 36: 'g.game.hitByRocket(T[2])' }, trucks: [{ s: 0, lat: 0, turbo: 2 }, { s: 3, lat: 6 }, { s: 20, lat: -8, turbo: 1 }, { s: 26, lat: 7 }, { s: 32, lat: -3 }], kamera: { rundt: 0.75, avstand: 13, høyde: 1.8, mot: [5, -1, 4.6] } }),
  'delt-skjerm': løp({ seed: 10, boter: 0, spillere: 4, kontrollere: 4, s: 178, steg: 44, ved: { 34: 'g.game.hitByRocket(T[3])' }, trucks: [{ s: 0, lat: -1 }, { s: 6, lat: 4 }, { s: 11, lat: -5, turbo: 0.6 }, { s: 20, lat: 1 }] }),
  boss: løp({ kampanje: { til: 'vulkan' }, taster: ['Enter', 'Enter', 'Enter'], s: 1278, steg: 60, trucks: [{ s: -4, lat: -3.5, turbo: 2 }, { s: 4, lat: 3.5, turbo: 3 }], kamera: { truck: 1, rundt: -1, avstand: 14, høyde: 2, mot: [-3, -1, 3.6] } }),
  mobil: løp({ seed: 58, boter: 2, spillere: 2, kontrollere: 2, kjør: 43, s: 578, steg: 44, ved: { 34: 'g.game.hitByRocket(T[3])' }, trucks: [{ s: 0, lat: -1 }, { s: 6, lat: 4 }, { s: 11, lat: -5, turbo: 0.6 }, { s: 20, lat: 1 }] }),
  kart: { kampanje: { til: 'vulkan', poeng: 1250 }, taster: [] },
  garasje: { kampanje: { til: 'mane', poeng: 1250, look: { truck: 'glefs' } }, taster: ['ArrowUp', 'ArrowRight', 'ArrowRight', 'Enter', 'ArrowUp', 'ArrowLeft', 'ArrowLeft', 'ArrowLeft', 'Enter', 'ArrowDown', 'ArrowUp'] },
  'null-reklame': løp({ seed: 14, s: 770, steg: 62, trucks: [{ s: 0, lat: 0, turbo: 1 }, { s: 11, lat: 5, turbo: 2 }, { s: 16, lat: -6 }, { s: -8, lat: 7 }, { s: 22, lat: -1 }], kamera: { rundt: -0.85, avstand: 14, høyde: 2, mot: [-1, -1, 4] } }),
  mane: løp({ seed: 109, s: 1174, steg: 90, ved: { 86: 'sett(2, { s: 1130, lat: 4 })' }, trucks: [{ s: 0, lat: -5, turbo: 1.5 }, { s: 11, lat: 1 }, { s: 12, lat: -10 }, { s: -14, lat: 3 }, { s: 32, lat: -3 }], kamera: { rundt: -0.85, avstand: 13, høyde: 1.6, mot: [1, 0, 4] } }),
};
// Lappen skal ikke dekke kartet nede til venstre eller plasseringen oppe.
const LAPP = { boss: 21, 'delt-skjerm': 27, mobil: 20, 'null-reklame': 21 };
const rå = (navn) => resolve(MAPPE, 'raa', `${navn.startsWith('mobil-') ? 'iphone' : 'tv'}-${navn}.png`);
const navn = Object.keys(SCENER).filter((n) => !valg.bare || valg.bare.split(',').includes(n));
const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { stdio: ['ignore', 'pipe', 'ignore'] });

// Starter appen med koden og venter til den melder at motivet står.
function spill(scene) {
  const { code } = buildSync({ entryPoints: [resolve(MAPPE, 'tv-film.js')], bundle: true, format: 'iife', minify: true, write: false, define: { SCENE: JSON.stringify(scene) } }).outputFiles.map((f) => ({ code: f.text }))[0];
  return new Promise((ok, feil) => {
    const p = spawn('xcrun', ['simctl', 'launch', '--console-pty', '--terminate-running-process', valg.sim, APP, '-side', '?manual=1', '-js', code]);
    let ut = '';
    const slutt = setTimeout(() => { p.kill(); feil(new Error(`Motivet kom ikke:\n${ut.slice(-1500)}`)); }, 60000);
    const les = (d) => { ut += d; if (ut.includes('MOTIV KLART')) { clearTimeout(slutt); ok(() => p.kill()); } else if (/SPILL feil.*\n/.test(ut)) { clearTimeout(slutt); p.kill(); feil(new Error(ut.slice(-800))); } };
    p.stdout.on('data', les);
    p.stderr.on('data', les);
  });
}

mkdirSync(resolve(MAPPE, 'raa'), { recursive: true });
mkdirSync(resolve(MAPPE, 'tv'), { recursive: true });
if (!valg.plakat) {
  simctl('install', valg.sim, resolve(valg.app));
  for (const n of navn) {
    const { kampanje, ...scene } = SCENER[n];
    if (kampanje) (await spill({ lagre: lagretKampanje(kampanje) }))();
    const ferdig = await spill({ ...scene, kampanje: !!kampanje });
    simctl('io', valg.sim, 'screenshot', rå(n));
    ferdig();
    console.log('rått bilde', n);
  }
}
const chrome = await startChrome(), alle = [];
for (const [i, n] of Object.keys(SCENER).entries()) {
  const { ipad, iphone, ta, bygg, ...m } = MOTIVER.find((x) => x.navn === n), fil = resolve(MAPPE, 'tv', `${String(i + 1).padStart(2, '0')}-${n}.png`);
  alle.push({ ...m, nr: i + 1, fil });
  if (!navn.includes(n)) continue;
  const mobil = (nr, form) => skjerm(`data:image/png;base64,${execFileSync('base64', ['-i', rå(`mobil-${nr}`)], { maxBuffer: 1e8 }).toString().trim()}`, form, [844, 390]);
  await plakat(chrome, TV, {
    ...m, ...(LAPP[n] && { tv: { form: { lapp: `left: calc(1 * var(--u)); top: calc(${LAPP[n]} * var(--u))` } } }),
    bygg: ({ img }) => rundt(skjerm(img(n), hel, TV.px) + (n === 'mobil' ? mobil(1, { b: 27, x: 1.5, y: 36, v: -12 }) + mobil(2, { b: 27, x: 69.5, y: 37, v: 10 }) : '')),
  }, 'tv', rå, fil);
  const p = lesPng(fil);
  console.log(p.w === TV.px[0] && p.h === TV.px[1] && !p.alfa ? 'ok  ' : 'FEIL', fil);
}
await kontaktark(chrome, TV, alle.filter((m) => existsSync(m.fil)), resolve(MAPPE, 'kontaktark-tv.png'));
await chrome.close();
