// Åpner spillet slik det er i appen, i Chrome med ekte skjermkort, og styrer tiden bilde for bilde.
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { mockApp } from '../../tests/app-helpers.js';

export const MAPPE = dirname(fileURLToPath(import.meta.url));
const ROT = resolve(MAPPE, '../..');
const PORT = Number(process.env.PORT || 5571);
export const ADRESSE = `http://localhost:${PORT}`;

// Skjermene bildene lages for: iPhone med Dynamic Island, stor skjerm (6,9 tommer), og iPad 13 tommer. Begge liggende.
export const ENHETER = {
  iphone: { navn: 'iPhone 6,9″', w: 956, h: 440, dpr: 3, px: [2868, 1320], safe: { l: 0, r: 0, b: 12 }, device: { model: 'iPhone17,2', phone: true } },
  ipad: { navn: 'iPad 13″', w: 1376, h: 1032, dpr: 2, px: [2752, 2064], safe: { l: 0, r: 0, b: 14 }, device: { model: 'iPad16,5', phone: false } },
};

const svarer = () => fetch(ADRESSE).then((r) => r.ok, () => false);

export async function startServer() {
  if (await svarer()) throw new Error(`Port ${PORT} er i bruk. Velg en annen: PORT=5572 node ios/appstore/lag.mjs`);
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(PORT), '--strictPort', '--host', 'localhost'], { cwd: ROT, stdio: 'ignore', env: { ...process.env, NO_HMR: '1', TEST_CACHE: String(PORT) } });
  for (let i = 0; i < 100 && !(await svarer()); i++) await new Promise((r) => setTimeout(r, 200));
  return () => { vite.kill(); };
}

export const startChrome = () => chromium.launch({ channel: 'chrome', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--force-color-profile=srgb', '--hide-scrollbars'] });

// Kjører i siden før spillet: samme tilfeldige tall hver gang, grafikken på høyeste nivå, og spill-løkka står stille til vi ber om et bilde.
function forbered({ frø, device, profil }) {
  let a = frø;
  Math.random = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  window.__device = device;
  if (profil) localStorage.setItem('monstertruck.kampanje.v1', JSON.stringify(profil)); else localStorage.clear();
  const raf = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (fn) => (fn.name === 'frame' ? 0 : raf(fn));
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, o) { return get.call(this, type, type.startsWith('webgl') ? { ...o, preserveDrawingBuffer: true } : o); };
}

// Åpner spillet i appvisning. query: ekstra i adressen. profil: lagret kampanje. topp: plassen (px) tittelen trenger øverst, og HUD-en legger seg under den.
export async function åpne(context, enhet, { query = '', frø = 7, profil = null, topp = 0, skarp = 1, vindu = null, navn = null } = {}) {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error('Feil i siden:', e.message));
  await page.setViewportSize(vindu ?? { width: enhet.w, height: enhet.h });
  await mockApp(page, { device: navn });
  await page.addInitScript(forbered, { frø, device: { family: 10, memory: 8, thermal: 'nominal', maxFps: 120, ...enhet.device }, profil });
  await page.goto(`${ADRESSE}/?manual=1&app&${query}`);
  if (query.includes('role=pad')) { await page.locator('#pad').waitFor(); return page; }
  await page.waitForFunction(() => !!window.__game);
  await page.addStyleTag({ content: `body.app { --st: ${topp}px !important; --sb: ${enhet.safe.b}px !important; } #appbar, #toast { display: none !important; }` });
  await page.evaluate((skarp) => {
    const r = window.__game.renderer;
    Object.assign(r.gfx, { maxDpr: 9, maxMp: 999 });
    r.quality = skarp; // over 1: tegnes større enn skjermen og skaleres ned, så kantene blir jevne
    r.applySize();
  }, skarp);
  return page;
}

// Alle hjelperne siden trenger for å kjøre: window.__film.
export async function filmverktøy(page) {
  await page.evaluate(async () => {
    const [{ createAI }, looks] = await Promise.all([import('/src/sim/ai.js'), import('/src/sim/looks.js')]);
    const g = window.__game, DT = 1 / 60;
    const f = window.__film = {
      step: 0, drivers: {}, override: {},
      // Sjåføren til plassene som ellers styres med fingrene: spillets egen datasjåfør.
      driver(k, slot, level = 2, style = null) { f.drivers[k] = { slot, ai: createAI(g.game.seed, slot, level, style) }; },
      input(k) {
        const d = f.drivers[k];
        const x = d ? d.ai.input(g.game, d.slot) : { throttle: 0, steer: 0, brake: 0, jump: false };
        return { ...x, ...f.override[k] };
      },
      sim(n) { for (let i = 0; i < n; i++) { f.hook?.(f.step); g.simulate(DT); f.step++; } },
      film(n) { for (let i = 0; i < n; i++) { f.hook?.(f.step); g.advance(DT); f.step++; } },
      // Setter en truck på banen i fart. s: meter fra streken, lat: sideveis, fart: m/s.
      sett(i, { s, lat = 0, lap = 1, fart = 38, ...felt }) {
        g.teleport(i, s, lat, lap);
        const t = g.game.trucks[i];
        t.vx = Math.cos(t.theta) * fart; t.vz = Math.sin(t.theta) * fart;
        t.lapsDone = lap;
        Object.assign(t, felt);
      },
      // Meldingene i HUD-en er animasjoner i sanntid. De settes til der de står stille og er lette å lese.
      still(show = true) {
        for (const a of document.getAnimations()) {
          const d = a.effect.getComputedTiming().duration;
          if (a.effect.target?.closest('.pop, .banner')) { a.pause(); a.currentTime = show && a.effect.target.closest('.pop') ? 500 : d; } else { try { a.finish(); } catch { a.pause(); } }
        }
      },
    };
    g.input.player = (k) => f.input(k);
    // Kameraet er spillets eget til f.kamera er satt. Da følger det truck nr. i på samme måte, men nærmere og litt fra siden.
    // rundt: vinkel fra rett bak (radianer), avstand og høyde i meter, mot: det det ser på (meter foran, til høyre og over bakken).
    const { fx, chase } = g.renderer, apply = fx.applyCamera.bind(fx);
    fx.applyCamera = (cam, i, time) => {
      apply(cam, i, time);
      const k = f.kamera, t = g.game.trucks[k?.truck ?? i];
      if (!k || (k.bare !== undefined && k.bare !== i)) return;
      const { rundt = 0, avstand = 11, høyde = 4, mot = [6, 0, 2], fov = 58, rull = 0, y: følg = 0.6 } = k;
      const a = (k.kurs ?? chase[k.truck ?? i].angle) + rundt, base = t.floor + (t.y - t.floor) * følg;
      const x = t.x - Math.cos(a) * avstand, z = t.z - Math.sin(a) * avstand;
      cam.position.set(x, base + høyde, z);
      const fram = a - rundt * 0.6, [m, s, o] = mot;
      cam.lookAt(t.x + Math.cos(fram) * m - Math.sin(fram) * s, base + o, t.z + Math.sin(fram) * m + Math.cos(fram) * s);
      cam.rotateZ(rull);
      cam.fov = fov;
      cam.updateMatrixWorld();
    };
  });
}

export const rydd = () => rmSync(resolve(ROT, `node_modules/.vite-test/${PORT}`), { recursive: true, force: true });
