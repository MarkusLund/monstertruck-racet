// Geometrien til truckene, bygget i kode: de fem bilene, hjul, hjuloppheng og lekeflyet. Figurene står i truckfigures.js,
// og bosstruckene i truckbosses.js, truckbosses-land.js og truckbosses-fjell.js.
// Alle delene av et karosseri slås sammen til én geometri med ett materiale: vertex-farge, «finish» per hjørne (ruhet, metall,
// glød) og et lakkbilde (truckpaint.js) i én tekstur.
// Lokale akser: +x fremover, +y opp, +z til høyre. Bakken er y = 0 og hjulene står i (±WHEEL_X, WHEEL_Y, ±WHEEL_Z).
import * as THREE from 'three';
import {
  Builder, WHEEL_R, LIVERY, rubber, tread, black, frame, steel, chrome, glass, seat, lamp, tail, amber, tinted, lerp, smooth, skin, section,
  shell, cabin, flares, undercarriage, lightBar, headlights, taillights, grille, mirrors,
} from './truckparts.js';
import { shark, longship, fireEngine, locomotive, dino } from './truckfigures.js';
import { trawler } from './truckbosses.js';
import { moose, crab, scorpion } from './truckbosses-land.js';
import { snowblower, mixer, dragon, ufo } from './truckbosses-fjell.js';

export { WHEEL_X, WHEEL_Y, WHEEL_Z } from './truckparts.js';
export { liveryTexture } from './truckpaint.js';

// ---------- De fem karosseriene ----------
const HOOD = (x, hi, lo, x0, x1) => lerp(hi, lo, (x - x0) / (x1 - x0));

function pickup(b, c) {
  // Panser og førerhus, så lasteplan med lavere gulv.
  shell(b, -0.98, 2.72, (x) => ({ t: HOOD(x, 3.08, 2.9, 0.7, 2.7), w: 1.42 - 0.1 * smooth(2.1, 2.75, x), wb: 1.36 - 0.1 * smooth(2.1, 2.75, x), wt: 1.3 - 0.12 * smooth(1.8, 2.75, x), c: x > 0.75 ? 0.07 : 0, r: 0.14 }));
  shell(b, -3.0, -0.98, () => ({ t: 2.78, w: 1.4, wb: 1.34, wt: 1.38, r: 0.05 }));
  b.box(1.9, 0.04, 2.4, [0x24262b, 0.85, 0.1], -2.0, 2.8, 0);
  for (const s of [1, -1]) b.bevel(2.06, 0.5, 0.17, LIVERY, -2.0, 2.94, s * 1.31, 0.05);
  b.box(0.05, 0.32, 2.4, [0x24262b, 0.85, 0.1], -1.05, 2.94, 0);
  b.bevel(0.16, 0.86, 2.72, LIVERY, -3.02, 2.78, 0, 0.05);
  cabin(b, { y: 3.04, xf: 0.92, xr: -0.92, w: 1.27 }, { y: 3.66, xf: 0.36, xr: -0.8, w: 1.1 }, { y: 3.84, xf: 0.14, xr: -0.68, w: 0.94, r: 0.16 });
  b.bevel(0.95, 0.12, 0.7, tinted(c.dark, 0.35, 0.3), 1.6, 3.12, 0, 0.05); // luftinntak
  grille(b, 2.78, 2.62, 0.34, 0.72);
  headlights(b, 2.75, 2.64, 1.0);
  taillights(b, -3.1, 2.88, 1.18);
  // Veltebur og lyskastere
  for (const s of [1, -1]) b.tube([[-1.12, 2.8, s * 1.1], [-1.16, 3.98, s * 0.98], [-2.8, 3.1, s * 1.1]], 0.075, chrome);
  b.tube([[-1.16, 3.98, 0.98], [-1.16, 3.98, -0.98]], 0.075, chrome);
  b.tube([[-2.02, 3.52, 1.05], [-2.02, 3.52, -1.05]], 0.065, chrome);
  b.tube([[-1.14, 3.1, 1.08], [-1.16, 3.92, -0.98]], 0.05, chrome);
  lightBar(b, -1.1, 4.02, 0.98);
  for (const s of [1, -1]) { // eksosrør som peker opp
    b.tube([[-1.32, 2.7, s * 1.02], [-1.36, 4.05, s * 0.86]], 0.1, chrome, 8);
    b.tube([[-1.36, 4.0, s * 0.86], [-1.56, 4.24, s * 0.86]], 0.11, chrome, 8);
  }
  b.cyl(0.42, 0.3, rubber, -2.35, 3.0, 0, 'y', 14).cyl(0.22, 0.32, steel, -2.35, 3.0, 0, 'y', 8); // reservehjul på planet
  mirrors(b, 0.62, 3.2, 1.22, black);
}

function suv(b, c) {
  shell(b, -2.92, 2.72, (x) => ({ t: HOOD(x, 3.08, 2.98, 0.9, 2.7), w: 1.42 - 0.08 * smooth(2.3, 2.75, x), wb: 1.36, wt: 1.32 - 0.06 * smooth(2, 2.75, x), c: x > 0.95 ? 0.05 : 0, r: 0.11 }));
  cabin(b, { y: 3.04, xf: 1.02, xr: -2.84, w: 1.29 }, { y: 3.72, xf: 0.56, xr: -2.64, w: 1.16 }, { y: 3.9, xf: 0.32, xr: -2.5, w: 1.02, r: 0.18 }, { pillars: [0.34, 0.66] });
  b.bevel(1.5, 0.1, 1.1, tinted(c.dark, 0.35, 0.3), 1.75, 3.08, 0, 0.04);
  grille(b, 2.78, 2.68, 0.42, 0.7, 7, [0x0c0d10, 0.5, 0.3]);
  for (const s of [1, -1]) { // runde lykter
    b.cyl(0.25, 0.14, chrome, 2.76, 2.7, s * 0.98, 'x', 14).cyl(0.2, 0.04, lamp, 2.85, 2.7, s * 0.98, 'x', 12);
    b.box(0.06, 0.08, 0.3, amber, 2.8, 2.38, s * 0.98);
  }
  taillights(b, -3.0, 2.74, 1.2, 0.18, 0.5);
  // Takgrind med bagasje, stige og reservehjul bak
  for (const s of [1, -1]) b.tube([[0.2, 3.95, s * 0.95], [0.1, 4.1, s * 0.98], [-2.35, 4.1, s * 0.98], [-2.45, 3.95, s * 0.95]], 0.05, black);
  for (const x of [-0.1, -0.85, -1.6, -2.3]) b.tube([[x, 4.08, 0.98], [x, 4.08, -0.98]], 0.04, black, 5);
  b.bevel(0.6, 0.2, 0.8, tinted(0x6b4a2a, 0.8, 0), -2.05, 4.2, 0.35, 0.05);
  b.bevel(0.5, 0.24, 0.4, tinted(0xc23a22, 0.5, 0.2), -2.05, 4.22, -0.5, 0.05);
  lightBar(b, 0.2, 4.06, 0.86);
  b.cyl(0.54, 0.34, rubber, -3.2, 3.2, -0.28, 'x', 18).cyl(0.31, 0.38, chrome, -3.2, 3.2, -0.28, 'x', 10).cyl(0.13, 0.42, tinted(c.accent), -3.2, 3.2, -0.28, 'x', 6);
  b.tube([[-3.05, 2.6, 0.82], [-2.78, 3.95, 0.78]], 0.035, black, 4).tube([[-3.05, 2.6, 0.52], [-2.78, 3.95, 0.52]], 0.035, black, 4);
  for (let k = 0; k < 5; k++) b.tube([[-3.0 + k * 0.05, 2.72 + k * 0.28, 0.82], [-3.0 + k * 0.05, 2.72 + k * 0.28, 0.52]], 0.028, black, 4);
  mirrors(b, 0.8, 3.22, 1.24, black);
}

function buggy(b, c) {
  // Lav nese, åpen førerplass med rørbur og synlig motor bak.
  shell(b, 0.62, 2.72, (x) => ({ t: HOOD(x, 3.1, 2.72, 0.7, 2.7), b: 1.95, w: 1.3 - 0.42 * smooth(1.4, 2.75, x), wb: 1.2 - 0.4 * smooth(1.4, 2.75, x), wt: 1.02 - 0.42 * smooth(0.9, 2.75, x), c: 0.08, r: 0.18 }));
  shell(b, -1.1, 0.62, () => ({ t: 2.62, b: 1.8, w: 1.34, wb: 1.26, wt: 1.2, r: 0.12 }));
  shell(b, -2.95, -1.1, (x) => ({ t: lerp(2.86, 2.76, (x + 2.95) / 1.8), b: 2.25, w: 1.3, wb: 1.24, wt: 1.2, r: 0.12 }));
  b.bevel(0.5, 0.36, 2.3, seat, 0.36, 2.78, 0, 0.06); // dashbord
  for (const s of [1, -1]) {
    b.bevel(0.62, 0.2, 0.62, seat, -0.35, 2.7, s * 0.46, 0.06);
    b.add(new THREE.BoxGeometry(0.18, 0.95, 0.62).rotateZ(0.2).translate(-0.72, 3.08, s * 0.46), seat);
  }
  // Føreren, med hjelm i spillerfargen
  b.bevel(0.42, 0.6, 0.5, tinted(0x2b2e36, 0.7, 0), -0.5, 3.02, -0.46, 0.1);
  b.add(new THREE.SphereGeometry(0.27, 12, 9).scale(1.05, 1.05, 1).translate(-0.44, 3.5, -0.46), tinted(c.accent, 0.2, 0.2));
  b.add(new THREE.BoxGeometry(0.12, 0.14, 0.4).translate(-0.24, 3.52, -0.46), glass);
  b.cyl(0.2, 0.05, black, 0.06, 3.06, -0.46, 'x', 10);
  // Buret
  const bar = tinted(c.dark, 0.35, 0.45);
  for (const s of [1, -1]) {
    b.tube([[1.05, 3.0, s * 1.08], [0.28, 3.86, s * 0.9], [-0.95, 3.96, s * 0.9], [-2.3, 3.3, s * 1.0], [-2.85, 2.7, s * 1.05]], 0.08, bar, 7);
    b.tube([[-0.95, 3.96, s * 0.9], [-1.05, 2.6, s * 1.16]], 0.08, bar, 7);
    b.tube([[-1.02, 2.95, s * 1.12], [0.55, 2.95, s * 1.18]], 0.06, bar);
    b.tube([[0.28, 3.86, s * 0.9], [0.45, 2.7, s * 1.2]], 0.05, bar);
  }
  for (const [x, y, z] of [[0.28, 3.86, 0.9], [-0.95, 3.96, 0.9], [-2.3, 3.3, 1.0]]) b.tube([[x, y, z], [x, y, -z]], 0.07, bar);
  b.tube([[-0.95, 3.96, 0.9], [-1.04, 2.7, -1.12]], 0.05, bar).tube([[-0.95, 3.96, -0.9], [-1.04, 2.7, 1.12]], 0.05, bar);
  b.bevel(1.1, 0.08, 1.62, LIVERY, -0.34, 4.0, 0, 0.03); // takplate med nummer
  // Motor
  b.bevel(1.0, 0.5, 0.7, steel, -1.85, 3.05, 0, 0.08);
  for (const s of [1, -1]) {
    b.add(new THREE.BoxGeometry(0.95, 0.24, 0.36).rotateX(s * 0.6).translate(-1.85, 3.3, s * 0.4), tinted(c.accent, 0.3, 0.6));
    for (let k = 0; k < 4; k++) b.tube([[-1.5 - k * 0.24, 3.18, s * 0.55], [-1.6 - k * 0.24, 3.0, s * 0.86], [-2.5, 2.98, s * 0.86]], 0.05, chrome, 5);
    b.tube([[-2.5, 2.98, s * 0.86], [-3.1, 3.3, s * 0.86]], 0.12, chrome, 8);
  }
  b.cyl(0.24, 0.26, chrome, -1.85, 3.56, 0, 'y', 12);
  taillights(b, -3.04, 2.56, 1.0, 0.36, 0.2);
  for (const s of [1, -1]) b.cyl(0.2, 0.14, black, 2.62, 2.92, s * 0.46, 'x', 10, 0.22).cyl(0.18, 0.03, lamp, 2.71, 2.92, s * 0.46, 'x', 10);
  lightBar(b, 0.34, 3.92, 0.76);
  // Trolltrekkene: manke på taket, spisse ører, nese og et glis med støttenner under lyktene
  const hair = tinted(c.accent, 0.8, 0, 0.1), tusk = tinted(0xf1e8cf, 0.4, 0.05), dark = tinted(c.dark, 0.4, 0.2);
  for (let k = 0; k < 11; k++) {
    const u = (k - 5) / 5, row = k % 2;
    b.add(new THREE.ConeGeometry(0.17, 0.72 - Math.abs(u) * 0.22, 5).translate(0, 0.3, 0).rotateX(u * 0.75).rotateZ(0.35 + row * 0.25).translate(-0.62 - row * 0.2, 3.98, u * 0.46), hair);
  }
  for (const s of [1, -1]) {
    b.add(new THREE.ConeGeometry(0.3, 0.95, 6).scale(1, 1, 0.35).rotateY(Math.PI / 2).rotateX(s * 1.25).translate(-0.15, 3.55, s * 1.28), tinted(c.body, 0.4, 0.2));
    b.add(new THREE.ConeGeometry(0.1, 0.5, 6).rotateZ(-0.35).rotateX(s * 0.15).translate(2.86, 2.62, s * 0.52), tusk);
    for (const z of [0.12, 0.32]) b.box(0.05, 0.12, 0.15, tusk, 2.82, 2.47, s * z);
  }
  b.bevel(0.1, 0.24, 1.24, [0x0c0d10, 0.7, 0], 2.78, 2.44, 0, 0.03);
  b.add(new THREE.SphereGeometry(0.25, 10, 8).scale(1.3, 1, 1).translate(2.84, 2.74, 0), dark);
}

function muscle(b, c) {
  shell(b, -3.0, 2.78, (x) => ({
    t: x > 0.3 ? HOOD(x, 3.02, 2.84, 0.4, 2.8) : lerp(3.0, 3.06, (x + 3) / 3), w: 1.46 - 0.1 * smooth(2.2, 2.8, x) - 0.06 * smooth(-2.4, -3, x),
    wb: 1.38 - 0.1 * smooth(2.2, 2.8, x), wt: 1.3 - 0.08 * smooth(2, 2.8, x), c: x > 0.3 ? 0.05 : 0.03, r: 0.16,
  }));
  // Lav kupé med lang, skrå bakrute
  cabin(b, { y: 2.99, xf: 0.62, xr: -2.3, w: 1.26 }, { y: 3.5, xf: -0.16, xr: -1.34, w: 1.05 }, { y: 3.64, xf: -0.36, xr: -1.2, w: 0.88, r: 0.18 }, { pillars: [0.52] });
  // Kompressor gjennom panseret
  b.bevel(0.72, 0.22, 0.6, chrome, 1.45, 3.12, 0, 0.05);
  b.cyl(0.13, 0.7, steel, 1.45, 3.32, 0.13, 'x', 8).cyl(0.13, 0.7, steel, 1.45, 3.32, -0.13, 'x', 8);
  b.bevel(0.62, 0.3, 0.5, chrome, 1.5, 3.55, 0, 0.08);
  b.box(0.03, 0.2, 0.4, [0x050506, 0.9, 0], 1.83, 3.57, 0);
  for (const s of [1, -1]) for (let k = 0; k < 4; k++) b.tube([[1.0 + k * 0.28, 2.95, s * 1.2], [0.94 + k * 0.28, 3.12, s * 1.38], [0.7 + k * 0.28, 3.2, s * 1.44]], 0.06, chrome, 5);
  grille(b, 2.85, 2.6, 0.3, 1.0, 3, [0x15161a, 0.4, 0.5]);
  headlights(b, 2.83, 2.61, 1.08, 0.24, 0.22);
  headlights(b, 2.84, 2.61, 0.76, 0.22, 0.2);
  // Gjennomgående baklys og vinge
  b.bevel(0.08, 0.3, 2.5, black, -3.08, 2.72, 0, 0.03);
  for (const s of [1, -1]) for (let k = 0; k < 3; k++) b.box(0.05, 0.2, 0.26, tail, -3.13, 2.72, s * (0.5 + k * 0.32));
  for (const s of [1, -1]) {
    b.add(new THREE.BoxGeometry(0.5, 0.62, 0.08).rotateZ(-0.25).translate(-2.72, 3.3, s * 0.95), black);
    b.bevel(0.72, 0.34, 0.07, tinted(c.dark, 0.35, 0.3), -2.86, 3.66, s * 1.42, 0.03);
  }
  b.add(skin([[-1.42, 0], [1.42, 0]].map(([z]) => [[-2.5, 3.6, z], [-2.78, 3.68, z], [-3.18, 3.76, z], [-3.18, 3.7, z], [-2.78, 3.58, z]].reverse())), LIVERY, 0.5);
  mirrors(b, 0.36, 3.12, 1.24, tinted(c.body, 0.3, 0.3));
}

// Høyttaler med ring, membran og støvhette. dir: retningen den peker langs aksen.
function speaker(b, x, y, z, r, dir, ring, axis = 'x') {
  const cone = (r0, r1, len, at, mat) => {
    const d = dir * at;
    b.cyl(dir > 0 ? r0 : r1, len, mat, axis === 'x' ? x + d : x, y, axis === 'z' ? z + d : z, axis, 16, dir > 0 ? r1 : r0);
  };
  cone(r, r, 0.1, 0.03, ring);
  cone(r * 0.84, r * 0.8, 0.04, 0.09, [0x101114, 0.7, 0.1]);
  cone(r * 0.66, r * 0.3, 0.06, 0.12, [0x3a3d45, 0.6, 0.1]);
  cone(r * 0.28, r * 0.16, 0.06, 0.17, chrome);
}

function van(b, c) {
  // Kort snute og høy kasse.
  shell(b, -2.95, 2.62, (x) => ({ t: HOOD(x, 3.08, 2.86, 1.5, 2.6), w: 1.44 - 0.1 * smooth(2, 2.65, x), wb: 1.38 - 0.06 * smooth(2, 2.65, x), wt: 1.38 - 0.14 * smooth(1.5, 2.65, x), c: x > 1.6 ? 0.05 : 0, r: 0.13 }));
  // Førerhuset har glass; kassa bak er lakkert.
  cabin(b, { y: 3.04, xf: 1.92, xr: 0.3, w: 1.34 }, { y: 3.82, xf: 1.22, xr: 0.3, w: 1.24 }, { y: 4.04, xf: 0.9, xr: 0.3, w: 1.06, r: 0.18 });
  const wall = (x, i) => ({ x, b: 2.95 + i, t: 4.08 - i, w: 1.36 - i, wb: 1.38 - i, wt: 1.24 - i, r: 0.2, c: 0.03 });
  b.add(skin([wall(-2.98, 0.08), wall(-2.9, 0), wall(0.34, 0), wall(0.42, 0.08)].map(section)), LIVERY, 0.62);
  // Partybuss: svære høyttalere i bakdørene og på sidene, og discokule på taket
  for (const s of [1, -1]) {
    speaker(b, -2.98, 3.56, s * 0.6, 0.46, -1, tinted(c.accent, 0.3, 0.3));
    b.box(0.05, 0.05, 0.24, chrome, -3.04, 3.05, s * 0.2);
    speaker(b, -2.2, 3.56, s * 1.33, 0.4, s, tinted(c.accent, 0.3, 0.3), 'z');
  }
  b.box(0.04, 2.0, 0.03, black, -3.03, 3.05, 0);
  taillights(b, -3.02, 2.7, 1.2, 0.2, 0.56);
  grille(b, 2.68, 2.66, 0.26, 0.66, 3);
  headlights(b, 2.66, 2.66, 0.98, 0.34, 0.28);
  b.bevel(0.12, 0.3, 0.7, chrome, 2.7, 2.36, 0, 0.04);
  // Takluke, lys og en rørformet takgrind
  b.bevel(0.7, 0.16, 0.8, tinted(c.dark, 0.4, 0.3), -1.75, 4.14, 0, 0.06);
  b.cyl(0.05, 0.2, black, -0.6, 4.14, 0, 'y', 6).add(new THREE.IcosahedronGeometry(0.28, 1).translate(-0.6, 4.36, 0), chrome);
  lightBar(b, 0.98, 4.08, 0.96, 5);
  for (const s of [1, -1]) b.tube([[0.1, 2.16, s * 1.42], [-0.1, 2.02, s * 1.52], [-0.1, 2.02, s * 1.52]], 0.05, chrome);
  mirrors(b, 1.5, 3.3, 1.32, black);
}

// Samme rekkefølge som TRUCKS. flare: skjermbredder over hjulene [materiale, halv bredde].
const BODIES = [
  { build: pickup, flare: 1.38 },
  { build: suv, flare: 1.38, mat: black },
  { build: buggy },
  { build: muscle, flare: 1.42 },
  { build: van, flare: 1.38 },
  { build: shark, bar: false },
  { build: longship },
  { build: fireEngine, flare: 1.4, mat: chrome },
  { build: locomotive, bar: false },
  { build: dino, bar: false },
  { build: trawler },
  { build: moose, bar: false },
  { build: crab, bar: false },
  { build: scorpion, bar: false },
  { build: snowblower, bar: false },
  { build: mixer },
  { build: dragon, bar: false },
  { build: ufo, bar: false },
];

export function bodyGeometry(model, colors) {
  const b = new Builder(), { build, flare, mat, bar } = BODIES[model];
  build(b, colors);
  if (flare) flares(b, mat ?? tinted(colors.dark, 0.4, 0.25), flare);
  undercarriage(b, colors, bar);
  return b.build();
}

// ---------- Hjul og hjuloppheng ----------
// Felgen til hver modell: eiker (antall, bredde, finish), ytterring og skål.
const wood = [0x8a5a2e, 0.7, 0], bone = [0xf1e8cf, 0.45, 0.05];
const RIMS = [
  () => ({ n: 6 }),
  () => ({ n: 8, spoke: steel }),
  (accent) => ({ n: 5, spoke: accent, ring: chrome }),
  () => ({ n: 5, dish: [0x1b1c20, 0.35, 0.7] }),
  (accent) => ({ n: 10, w: 0.08, spoke: accent, ring: chrome }),
  () => ({ n: 7, w: 0.13, spoke: bone, dish: [0x1b1c20, 0.35, 0.7] }),
  () => ({ n: 8, w: 0.14, spoke: wood, dish: [0x4a2f18, 0.8, 0] }),
  () => ({ n: 10, w: 0.12, ring: tinted(0xf4f5f7, 0.35, 0.2) }),
  (accent) => ({ n: 12, w: 0.07, spoke: accent, dish: [0x1b1c20, 0.35, 0.7] }),
  () => ({ n: 4, w: 0.24, spoke: bone, dish: [0x3a3128, 0.7, 0.1] }),
  () => ({ n: 8, w: 0.1, spoke: tinted(0xe0a83a, 0.25, 0.8), ring: tinted(0xf4f5f7, 0.35, 0.2), dish: [0x17324a, 0.5, 0.3] }), // ratt
  () => ({ n: 6, w: 0.2, spoke: wood, dish: [0x4a2f18, 0.8, 0] }), // Geviret
  () => ({ n: 5, w: 0.2, spoke: bone, dish: [0x1b1c20, 0.35, 0.7] }), // Klypa
  (accent) => ({ n: 9, w: 0.1, spoke: accent, dish: [0x1b1c20, 0.35, 0.7] }), // Brodden
  () => ({ n: 6, w: 0.11, spoke: tinted(0xf4f9ff, 0.4, 0.05), dish: [0x2b7fb8, 0.3, 0.3] }), // Fresen: iskrystall
  () => ({ n: 5, w: 0.24, spoke: tinted(0xff6a1a, 0.35, 0), ring: tinted(0xf4f5f7, 0.35, 0.2), dish: [0x1b1c20, 0.35, 0.7] }), // Trommelen: trafikkjegle
  () => ({ n: 7, w: 0.13, spoke: [0x1b1c20, 0.35, 0.7], dish: tinted(0xff4a0a, 0.5, 0, 0.8) }), // Ildtunga: glør
  () => ({ n: 9, w: 0.08, ring: tinted(0x12c8ec, 0.3, 0, 0.9), dish: [0x1b1c20, 0.35, 0.7] }), // Tallerkenen: neon
];

// Ett hjul med ytterside mot +z.
export function wheelGeometry(model, colors) {
  const b = new Builder();
  const lathe = (pts, seg) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).rotateX(Math.PI / 2);
  const low = (y) => y + 2; // hjulet tegnes rundt aksen; løftes under byggingen så skyggeleggingen under bilen ikke slår inn
  const add = (g, mat, crease) => b.add(g.translate(0, low(0), 0), mat, crease);
  add(lathe([[0.62, -0.4], [0.84, -0.5], [1.0, -0.5], [1.09, -0.38], [1.09, 0.38], [1.0, 0.5], [0.84, 0.5], [0.66, 0.43]], 20), rubber, 0.8);
  // Grove knaster i pilmønster, med skulderknaster som stikker ut på siden
  const N = 15;
  for (let k = 0; k < N; k++) for (const s of [1, -1]) {
    const lug = new THREE.BoxGeometry(0.22, 0.16, 0.56);
    const p = lug.attributes.position;
    for (let v = 0; v < p.count; v++) if (p.getY(v) > 0) { p.setX(v, p.getX(v) * 0.8); p.setZ(v, p.getZ(v) * 0.94); }
    lug.deleteAttribute('normal');
    lug.computeVertexNormals();
    lug.rotateY(s * 0.42).translate(0, WHEEL_R - 0.08, s * 0.27);
    lug.rotateZ(((k + (s > 0 ? 0.5 : 0)) / N) * Math.PI * 2);
    add(lug, tread, 0.3);
  }
  // Felg
  const { n, w = 0.17, spoke = chrome, ring = tinted(colors.accent, 0.3, 0.5), dish = spoke } = RIMS[model](tinted(colors.accent, 0.25, 0.6));
  add(lathe([[0.68, 0.38], [0.69, 0.49], [0.6, 0.5]], 20), ring, 0.5);
  add(lathe([[0.6, 0.5], [0.54, 0.16], [0.2, 0.12]], 20), dish, 0.5);
  add(lathe([[0.22, 0.1], [0.2, 0.4], [0.1, 0.46], [0, 0.46]], 10), spoke, 0.5);
  for (let k = 0; k < n; k++) {
    add(new THREE.BoxGeometry(w, 0.42, 0.1).rotateX(0.16).translate(0, 0.38, 0.24).rotateZ((k / n) * Math.PI * 2), spoke);
  }
  add(new THREE.CircleGeometry(0.64, 14).rotateY(Math.PI).translate(0, 0, -0.38), black);
  const g = b.build();
  g.translate(0, -low(0), 0);
  return g;
}

// Stiv bakaksel/foraksel langs z: aksehus, differensial, fagverk og navgir.
export function axleGeometry(colors) {
  const b = new Builder(), lift = 2;
  const accent = tinted(colors.accent, 0.4, 0.4);
  b.cyl(0.15, 2.1, frame, 0, lift, 0, 'z', 8);
  b.add(new THREE.SphereGeometry(0.4, 10, 7).scale(1, 1, 0.8).translate(0, lift, 0), steel);
  b.cyl(0.24, 0.12, chrome, -0.36, lift, 0, 'x', 10);
  b.tube([[0, lift + 0.12, 0.95], [0, lift + 0.42, 0.3], [0, lift + 0.42, -0.3], [0, lift + 0.12, -0.95]], 0.055, accent, 5);
  for (const s of [1, -1]) b.cyl(0.3, 0.2, frame, 0, lift, s * 1.02, 'z', 10);
  return b.build().translate(0, -lift, 0);
}

// Støtdemper med fjær, én meter lang langs +y (skaleres i lengden når den presses sammen).
export function shockGeometry(colors) {
  const b = new Builder(), prof = [];
  for (let k = 0; k <= 16; k++) prof.push(new THREE.Vector2(k % 2 ? 0.19 : 0.12, 0.2 + k * 0.042));
  b.cyl(0.1, 0.5, chrome, 0, 2.25, 0, 'y', 7).cyl(0.06, 0.6, steel, 0, 2.7, 0, 'y', 6);
  b.add(new THREE.LatheGeometry(prof, 8).translate(0, 2, 0), tinted(colors.accent, 0.35, 0.3), 0.3);
  return b.build().translate(0, -2, 0);
}

export function linkGeometry() {
  const b = new Builder();
  b.add(new THREE.CylinderGeometry(0.06, 0.06, 1, 6, 1, true).translate(0, 2.5, 0), steel);
  return b.build().translate(0, -2, 0);
}

// Lekefly i spillerfargen: kropp, vinger, hale og cockpit (propellen er en egen del siden den roterer).
export function planeGeometry(colors) {
  const b = new Builder(), lift = 3;
  const paint = tinted(colors.body, 0.28, 0.3), dark = tinted(colors.dark, 0.4, 0.3), accent = tinted(colors.accent, 0.35, 0.2);
  const s = (x, r, y = 0) => section({ x, b: lift + y - r, t: lift + y + r, w: r * 0.95, wb: r * 0.7, wt: r * 0.75, r: r * 0.35 });
  b.add(skin([s(-3.9, 0.22, 0.3), s(-3.2, 0.36, 0.22), s(-1.2, 0.8, 0.05), s(1.2, 0.98), s(2.9, 0.92), s(3.5, 0.8)]), paint, 0.7);
  b.cyl(0.82, 0.5, accent, 3.75, lift, 0, 'x', 16, 0.66).cyl(0.3, 0.5, chrome, 4.2, lift, 0, 'x', 10, 0.06);
  b.add(new THREE.SphereGeometry(0.66, 14, 9).scale(1.5, 0.95, 0.85).translate(0.5, lift + 0.82, 0), glass);
  const wing = (x, y, w, half, th) => skin([-half, -half * 0.86, half * 0.86, half].map((z, k) => {
    const e = k % 3 ? 1 : 0.55; // vingespissene smalner
    return [[x + w * 0.5 * e, y, z], [x + w * 0.2 * e, y + th, z], [x - w * 0.5 * e, y + th * 0.3, z], [x - w * 0.5 * e, y - th * 0.3, z], [x + w * 0.2 * e, y - th, z]].reverse();
  }));
  b.add(wing(0.6, lift + 0.1, 2.1, 6.2, 0.14), paint, 0.5).add(wing(-3.3, lift + 0.4, 1.2, 2.1, 0.08), dark, 0.5);
  for (const z of [4.6, -4.6]) b.box(1.9, 0.33, 0.5, accent, 0.62, lift + 0.1, z);
  b.add(skin([[-3.0, 0.4, 0.05], [-3.75, 1.75, 0.04]].map(([x, y, w]) => [[x + 0.3, lift + y, 0], [x - 0.3, lift + y, w], [x - 0.75, lift + y, 0], [x - 0.3, lift + y, -w]])), dark, 0.5);
  for (const z of [0.9, -0.9]) b.tube([[1.4, lift - 0.7, z * 0.6], [1.5, lift - 1.35, z]], 0.07, steel).cyl(0.38, 0.22, rubber, 1.5, lift - 1.4, z, 'z', 12);
  return b.build().translate(0, -lift, 0);
}

export function propGeometry(colors) {
  const b = new Builder();
  b.box(0.08, 0.32, 4.0, tinted(colors.dark, 0.4, 0.3), 0, 3, 0).box(0.08, 4.0, 0.32, tinted(colors.dark, 0.4, 0.3), 0, 3, 0);
  return b.build().translate(0, -3, 0);
}
