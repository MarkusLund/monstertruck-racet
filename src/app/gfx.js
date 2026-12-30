// Grafikknivået for enheten, ut fra det Swift legger i window.__device:
// { model, family, memory, thermal, lowPower, maxFps, phone }. Alt kan mangle. Verdiene er startverdier fra
// docs/ios/rammeverk-og-ytelse.md del 6 og er ikke målt på en enhet. Feltene forklares i render/render.js.
const CHOICE = 'monstertruck.gfx'; // spillerens valg: auto (standard) | batteri | pent

const APP = { preserve: false, shadowDrop: false, shadowsFirst: true, menuFps: 30, raceFps: 0, raceFpsMany: 0 };
const HIGH = {
  ...APP, maxDpr: 2, maxMp: 3, minStep: 0.62, antialias: true, shadowFew: 2048, shadowMany: 1024, halfFew: 58, halfMany: 48,
  range: 1, rangeMany: 0.72, decor: 1, decorShadow: true, terrainCells: 440, groundTaps: 7, anisotropy: 8,
  cloudLight: true, particles: 1400, pointShare: 0.7,
};
const LEVELS = [
  { ...HIGH, level: 'lav', maxDpr: 1.5, maxMp: 1, antialias: false, shadowFew: 1024, shadowMany: 0, halfFew: 40,
    range: 0.5, rangeMany: 0.35, decor: 0.5, decorShadow: false, terrainCells: 300, groundTaps: 2, anisotropy: 2,
    cloudLight: false, particles: 500, pointShare: 0.35, raceFpsMany: 30 },
  { ...HIGH, level: 'middels', maxMp: 1.6, shadowFew: 1024, shadowMany: 512, halfFew: 48, halfMany: 36,
    range: 0.7, rangeMany: 0.5, decor: 0.75, terrainCells: 360, groundTaps: 4, anisotropy: 4, particles: 900, pointShare: 0.5 },
  { ...HIGH, level: 'hoy' },
  { ...HIGH, level: 'ultra', maxDpr: 2.5, maxMp: 5, minStep: 0.74, range: 1.2, rangeMany: 0.9, pointShare: 0.9 },
];
// Det varmen tar ned (resten kan ikke byttes midt i et løp).
const WARM = ['maxDpr', 'maxMp', 'particles', 'pointShare', 'range', 'rangeMany', 'raceFpsMany'];

// Enheter brikkefamilien alene plasserer feil: M1 og M2 er høy, A18 Pro, M3 og M4 er ultra.
const HIGH_MODELS = /^iPad(13,([4-9]|1[01]|1[67])|14,([3-689]|1[01]))$/;
const ULTRA_MODELS = /^(iPhone17,[12]|iPad15,[3-6]|iPad16,[3-6])$/;

const heat = ({ thermal }) => Math.max(0, ['nominal', 'fair', 'serious', 'critical'].indexOf(thermal));

// family: Apples GPU-familie (5 = A12). Uten noe å gå etter velges middels.
function baseLevel({ model = '', family }) {
  if (HIGH_MODELS.test(model)) return 2;
  if (ULTRA_MODELS.test(model)) return 3;
  if (!family) return 1;
  if (family <= 6) return 0;
  if (family <= 8) return 1;
  return family === 9 ? 2 : 3;
}

export function gfxFor(device = {}, choice = globalThis.localStorage?.getItem(CHOICE)) {
  const base = baseLevel(device);
  const at = choice === 'batteri' ? 0 : choice === 'pent' ? Math.min(3, base + 1) : base;
  const gfx = { ...LEVELS[at] };
  if (at === 3 && !device.phone) gfx.maxDpr = 2; // iPad har nok piksler fra før
  if (heat(device) >= 2) for (const k of WARM) gfx[k] = LEVELS[Math.max(0, at - 1)][k];
  if (heat(device) === 3 || device.lowPower || choice === 'batteri') gfx.raceFps = gfx.raceFpsMany = 30;
  return gfx;
}

// Swift melder endringer i varme og strømsparing som `device`. Ned med en gang, opp igjen først etter et minutt.
export function watchGfx(app, apply, device = {}) {
  let now = device, timer;
  app.on('device', (next) => {
    clearTimeout(timer);
    const before = now;
    now = { ...now, ...next };
    if (heat(now) >= heat(before)) { apply(gfxFor(now)); return; }
    apply(gfxFor({ ...now, thermal: before.thermal }));
    const cooled = now;
    now = { ...now, thermal: before.thermal };
    timer = setTimeout(() => { now = cooled; apply(gfxFor(now)); }, 60000);
  });
}
