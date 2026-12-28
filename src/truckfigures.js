// Figurene blant truckene: hai, vikingskip, brannbil, damplok og dinosaur. Samme akser og mål som bilene i truckgeo.js.
// Spillerfargen er hovedlakken; hvitt, bein, tre og krom hører til figuren. Høye deler er smale, så de ikke sperrer utsikten bakfra.
import * as THREE from 'three';
import {
  LIVERY, black, steel, chrome, glass, lamp, tinted, lerp, smooth, skin, section, sweep, plate, bottomAt,
  shell, cabin, headlights, taillights, grille, mirrors,
} from './truckparts.js';

const white = tinted(0xf6f4ec, 0.35, 0.05), bone = tinted(0xf1e8cf, 0.4, 0.05), wood = tinted(0x8a5a2e, 0.7, 0), darkWood = tinted(0x553519, 0.8, 0);
const brass = tinted(0xe0a83a, 0.2, 0.9), pupil = tinted(0x08080a, 0.12, 0.3), blue = tinted(0x1f6dff, 0.2, 0.1, 1.7), gum = tinted(0x7a1420, 0.6, 0);
const paint = (c) => tinted(c.body, 0.26, 0.3), shade = (c) => tinted(c.dark, 0.32, 0.3);

// Verdien i x langs en liste med støttepunkter [[x, verdi], …] (stigende x), mykt mellom dem.
const along = (pts) => (x) => {
  let k = 1;
  while (k < pts.length - 1 && x > pts[k][0]) k++;
  const [a, va] = pts[k - 1], [b, vb] = pts[k];
  return va + (vb - va) * smooth(a, b, x) * 0.5 + (vb - va) * 0.5 * Math.max(0, Math.min(1, (x - a) / (b - a)));
};

// Kjegle fra a til b (tenner, pigger, horn).
const spike = (b, from, to, r, mat, seg = 5) => {
  const v = new THREE.Vector3(...to).sub(new THREE.Vector3(...from)), len = v.length();
  const g = new THREE.ConeGeometry(r, len, seg).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()));
  b.add(g.translate(...from), mat);
};
const ball = (b, r, mat, x, y, z, sx = 1, sy = 1, sz = 1, seg = 12) => b.add(new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)).scale(sx, sy, sz).translate(x, y, z), mat);

// Navneskilt bak med baklys på hver side (figurene har ingen flat bakende til navnet).
function namePlate(b, y, half = 0.8, h = 0.42) {
  b.bevel(0.1, h + 0.1, half * 2 + 0.1, black, -2.98, y, 0, 0.03).bevel(0.06, h, half * 2, LIVERY, -3.03, y, 0, 0.015);
  taillights(b, -3.0, y, half + 0.2, 0.2, h - 0.06);
}

export function shark(b, c) {
  const top = along([[-3, 2.98], [-2.2, 3.12], [-0.8, 3.5], [0.6, 3.68], [1.8, 3.5], [2.7, 3.22], [3.35, 2.95]]);
  const half = along([[-3, 0.26], [-2.2, 0.62], [-0.8, 1.2], [0.6, 1.42], [1.8, 1.3], [2.7, 0.98], [3.35, 0.42]]);
  const belly = along([[-3, 2.62], [-2, 2.3], [-0.6, 1.8], [1.6, 1.8], [2.3, 2.62], [3.35, 2.72]]);
  shell(b, -2.95, 3.32, (x) => { const w = half(x), t = top(x); return { t: t - 0.12, b: belly(x), w, wb: w * 0.99, wt: w * 0.72, r: 0.12 + 0.12 * Math.min(1, w), c: 0.16 }; });
  // Gapet: mørk munnhule, underkjeve og to rader med tenner
  const jaw = (x, z, y0, y1, grow = 0) => ({ x, b: y0, t: y1, w: z + grow, wb: z * 0.8, wt: z + grow, r: 0.05 });
  b.add(skin([jaw(1.95, 0.9, 1.95, 2.7), jaw(2.5, 0.86, 2.02, 2.7), jaw(2.98, 0.5, 2.1, 2.74)].map(section)), gum, 0.6);
  b.add(skin([jaw(1.9, 0.98, 1.68, 1.98), jaw(2.55, 0.96, 1.72, 2.04), jaw(2.98, 0.72, 1.82, 2.1), jaw(3.16, 0.36, 1.9, 2.12)].map(section)), white, 0.7);
  const bite = (n, rx, rz, x0, y, tip, r) => {
    for (let i = 0; i < n; i++) {
      const a = lerp(-1.45, 1.45, i / (n - 1)), x = x0 + Math.cos(a) * rx, z = Math.sin(a) * rz;
      spike(b, [x, y, z], [x + 0.05, y + tip * (i % 2 ? 0.82 : 1), z * 0.97], r, white, 4);
    }
  };
  bite(13, 1.0, 0.9, 2.2, 2.74, -0.36, 0.1);
  bite(12, 0.9, 0.84, 2.18, 2.04, 0.3, 0.09);
  // Øyne med sint bryn, og nesebor
  for (const s of [1, -1]) {
    ball(b, 0.24, white, 2.22, 3.16, s * 0.84, 1.1, 1, 0.8);
    ball(b, 0.14, pupil, 2.36, 3.15, s * 0.96, 0.9, 1.15, 0.6, 9);
    b.add(new THREE.BoxGeometry(0.72, 0.16, 0.36).rotateZ(-0.36).rotateY(s * 0.4).translate(2.26, 3.3, s * 0.72), shade(c));
    b.box(0.12, 0.05, 0.08, pupil, 3.18, 2.98, s * 0.36);
  }
  // Finnene: ryggfinne, halefinne og brystfinner
  b.add(plate((p) => { p.moveTo(0.35, 3.45); p.quadraticCurveTo(-0.35, 4.35, -1.15, 4.62); p.quadraticCurveTo(-0.95, 3.95, -1.2, 3.3); p.lineTo(0.35, 3.3); }, 0.1), paint(c), 0.5);
  b.add(plate((p) => {
    p.moveTo(-2.35, 3.05); p.quadraticCurveTo(-2.75, 3.75, -3.35, 4.6); p.quadraticCurveTo(-3.18, 3.55, -2.98, 3.0);
    p.lineTo(-3.2, 2.74); p.lineTo(-2.35, 2.74);
  }, 0.1), paint(c), 0.5);
  for (const s of [1, -1]) {
    for (const [fin, mat] of [
      [[[1.05, 3.02, 1.1], [0.05, 3.0, 1.72], [-0.66, 2.96, 1.72], [-0.3, 3.0, 1.1]], paint(c)],
      [[[0.05, 3.0, 1.72], [-0.4, 2.98, 1.97], [-0.8, 2.94, 1.97], [-0.66, 2.96, 1.72]], white],
      [[[-1.55, 3.0, 0.7], [-2.05, 2.96, 1.3], [-2.4, 2.94, 1.3], [-2.2, 2.98, 0.5]], paint(c)],
    ]) {
      const ring = (dy) => fin.map(([x, y, z]) => [x, y + dy, s * z]);
      b.add(skin(s > 0 ? [ring(-0.06), ring(0.06)] : [ring(0.06), ring(-0.06)]), mat, 0.5);
    }
  }
  // Cockpit, speilblank som et haiøye
  ball(b, 0.8, glass, 0.62, 3.56, 0, 1.15, 0.6, 0.82, 16);
  b.tube([[1.5, 3.62, 0], [0.62, 4.06, 0], [-0.26, 3.62, 0]], 0.05, shade(c));
  b.bevel(0.5, 0.24, 1.3, black, -2.6, 2.42, 0, 0.04);
  namePlate(b, 2.42, 0.72, 0.4);
}

function shield(b, x, y, z, s, one, two, turn) {
  for (let k = 0; k < 4; k++) {
    b.add(new THREE.CylinderGeometry(0.34, 0.36, 0.07, 3, 1, false, (k * Math.PI) / 2, Math.PI / 2).rotateX(s * Math.PI / 2).rotateY(turn).translate(x, y, z), k % 2 ? one : two);
  }
  b.add(new THREE.TorusGeometry(0.35, 0.04, 3, 12).rotateY(turn).translate(x, y, z + s * 0.02), steel);
  ball(b, 0.12, chrome, x, y, z + s * 0.05, 1, 1, 0.8, 6);
}

export function longship(b, c) {
  const rail = along([[-3, 3.42], [-1.8, 3.12], [0, 3.0], [1.8, 3.14], [3, 3.5]]);
  const half = along([[-3, 0.2], [-2.3, 0.86], [-1.1, 1.36], [0, 1.46], [1.1, 1.38], [2.3, 0.9], [3, 0.2]]);
  const keel = along([[-3, 2.72], [-2.3, 2.1], [0, 1.8], [2.3, 2.1], [3, 2.72]]);
  shell(b, -2.92, 2.92, (x) => { const w = half(x); return { t: rail(x) - 0.2, b: keel(x), w: w * 0.96, wb: w * 0.8, wt: w, r: Math.min(0.08, w * 0.3) }; });
  // Skansekledning over dekk, ripe i tre og dekksplanker
  const xs = Array.from({ length: 11 }, (_, i) => -2.94 + i * 0.588);
  for (const s of [1, -1]) {
    const rings = xs.map((x) => { const w = half(x), t = rail(x); return [[x, t - 0.24, s * (w - 0.08)], [x, t - 0.24, s * w], [x, t, s * (w + 0.03)], [x, t, s * (w - 0.06)]]; });
    b.add(skin(s > 0 ? rings : rings.map((r) => r.reverse())), LIVERY, 0.6);
    b.tube(xs.map((x) => [x, rail(x) + 0.02, s * half(x)]), 0.06, wood, 5);
    b.tube(xs.slice(1, -1).map((x) => [x, Math.max(rail(x) - 0.34, bottomAt(x) + 0.05), s * (half(x) * 0.985 + 0.02)]), 0.035, wood, 4);
    // Skjold langs ripa
    [-1.72, -0.86, 0, 0.86, 1.72].forEach((x, i) => shield(b, x, rail(x) + 0.06, s * (half(x) + 0.12), s, i % 2 ? white : tinted(c.accent, 0.4, 0.1), i % 2 ? shade(c) : black, s * (half(x + 0.2) - half(x - 0.2)) * -2.2));
  }
  b.add(skin([[-2.5, 0.6], [-1.1, 1.2], [1.1, 1.2], [2.5, 0.6]].map(([x, w]) => [[x, rail(x) - 0.24, w], [x, rail(x) - 0.13, w], [x, rail(x) - 0.13, -w], [x, rail(x) - 0.24, -w]])), wood, 0.3);
  // Stavnen: hals med pigger og dragehode
  const body = paint(c), gold = tinted(c.accent, 0.3, 0.4);
  b.add(sweep([[2.55, 2.95, 0.3, 0.24], [2.95, 3.3, 0.27, 0.2], [3.08, 3.7, 0.22, 0.18], [2.98, 4.02, 0.2, 0.18], [2.92, 4.2, 0.22, 0.2]]), body, 0.7);
  b.add(sweep([[2.72, 4.3, 0.2, 0.22], [2.98, 4.36, 0.25, 0.25], [3.24, 4.32, 0.17, 0.19], [3.5, 4.24, 0.11, 0.13]]), body, 0.7);
  b.add(sweep([[2.95, 4.1, 0.1, 0.17], [3.22, 4.03, 0.08, 0.14], [3.42, 3.98, 0.05, 0.09]]), shade(c), 0.7);
  for (const s of [1, -1]) {
    ball(b, 0.09, lamp, 3.1, 4.44, s * 0.18, 1, 1, 0.7, 8);
    ball(b, 0.045, pupil, 3.16, 4.45, s * 0.23, 1, 1.4, 0.6, 6);
    spike(b, [2.8, 4.45, s * 0.14], [2.42, 4.68, s * 0.24], 0.075, gold);
    for (const x of [3.28, 3.38, 3.47]) spike(b, [x, 4.2, s * 0.09], [x, 4.06, s * 0.08], 0.03, white, 4);
  }
  for (const [x, y, dx, dy] of [[2.72, 3.5, -0.24, 0.16], [2.85, 3.8, -0.27, 0.1], [2.76, 4.1, -0.27, 0.1]]) spike(b, [x + 0.05, y, 0], [x + dx, y + dy, 0], 0.09, gold);
  // Akterstavnen ender i en krøll
  b.add(sweep([[-2.55, 2.95, 0.28, 0.22], [-2.98, 3.3, 0.24, 0.18], [-3.2, 3.72, 0.19, 0.16], [-3.2, 4.12, 0.16, 0.14], [-3.0, 4.38, 0.14, 0.13], [-2.74, 4.36, 0.12, 0.12], [-2.62, 4.16, 0.1, 0.11], [-2.74, 4.0, 0.09, 0.1], [-2.88, 4.08, 0.06, 0.08]]), body, 0.8);
  // Mast og seil: lavt nok til at man ser over det bakfra
  b.cyl(0.075, 1.75, wood, 0.42, 3.72, 0, 'y', 8);
  b.cyl(0.055, 2.6, wood, 0.48, 4.36, 0, 'z', 6);
  ball(b, 0.11, gold, 0.42, 4.62, 0, 1, 1, 1, 8);
  const sail = (z, k) => { const v = k / 4, u = z / 1.22, puff = 0.3 * Math.sin(Math.PI * (0.12 + v * 0.8)) * (1 - 0.35 * u * u); return [0.5 + puff, 4.34 - v * 1.0, z * (1 - 0.06 * Math.sin(Math.PI * v))]; };
  const grid = (dx) => Array.from({ length: 6 }, (_, k) => Array.from({ length: 9 }, (_, i) => { const p = sail(-1.22 + i * 0.305, k * 0.8); return [p[0] + dx, p[1], p[2]]; }));
  for (const [dx, front] of [[0.015, true], [-0.015, false]]) {
    const v = grid(dx), pos = [];
    for (let k = 0; k < 5; k++) for (let i = 0; i < 8; i++) {
      const p = v[k][i], q = v[k][i + 1], s = v[k + 1][i + 1], t = v[k + 1][i];
      pos.push(...p, ...(front ? s : q), ...(front ? q : s), ...p, ...(front ? t : s), ...(front ? s : t));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.add(g, LIVERY, 1);
  }
  for (const s of [1, -1]) b.tube([[0.5, 3.36, s * 1.18], [-0.6, 3.0, s * 1.36]], 0.02, bone, 4).tube([[0.46, 4.34, s * 1.2], [-1.5, 3.1, s * 1.2]], 0.02, bone, 4);
  // Rorgjengeren: hornhjelm og skjegg
  b.bevel(0.44, 0.6, 0.6, tinted(0x4a3a2c, 0.9, 0), -1.55, 3.26, 0, 0.1);
  ball(b, 0.24, tinted(0xe9b48a, 0.7, 0), -1.5, 3.68, 0, 1, 1, 1, 10);
  spike(b, [-1.36, 3.68, 0], [-1.26, 3.24, 0], 0.2, tinted(0xc9622a, 0.9, 0), 7);
  b.add(new THREE.SphereGeometry(0.27, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(-1.52, 3.72, 0), steel);
  b.cyl(0.28, 0.06, brass, -1.52, 3.73, 0, 'y', 12);
  for (const s of [1, -1]) {
    b.add(new THREE.ConeGeometry(0.075, 0.3, 6).rotateX(s * 1.1).translate(-1.52, 3.86, s * 0.36), bone);
    spike(b, [-1.52, 3.9, s * 0.46], [-1.5, 4.16, s * 0.54], 0.06, bone, 6);
    b.tube([[-1.5, 3.42, s * 0.3], [-1.15, 3.26, s * 0.28]], 0.08, tinted(0x4a3a2c, 0.9, 0), 5);
  }
  b.tube([[-1.15, 3.28, 0.3], [-1.15, 3.28, -0.3]], 0.05, darkWood, 5);
  headlights(b, 2.72, 2.3, 0.6, 0.3, 0.24);
  namePlate(b, 2.42, 0.72, 0.4);
}

export function fireEngine(b, c) {
  // Flatt førerhus helt foran, skap med sjalusier bak.
  shell(b, -2.95, 2.72, (x) => ({ t: 3.08, w: 1.44 - 0.05 * smooth(2.3, 2.75, x), wb: 1.4, wt: 1.4 - 0.05 * smooth(2.3, 2.75, x), r: 0.07 }));
  cabin(b, { y: 3.05, xf: 2.72, xr: 0.86, w: 1.38, r: 0.12 }, { y: 3.74, xf: 2.52, xr: 0.86, w: 1.31, r: 0.12 }, { y: 3.92, xf: 2.36, xr: 0.92, w: 1.2, r: 0.14 }, { pillars: [0.5] });
  const wall = (x, i) => ({ x, b: 3.0, t: 3.78 - i, w: 1.42 - i, wb: 1.42 - i, wt: 1.4 - i, r: 0.06 });
  b.add(skin([wall(-2.95, 0.05), wall(-2.9, 0), wall(0.66, 0), wall(0.72, 0.05)].map(section)), LIVERY, 0.62);
  for (const s of [1, -1]) {
    for (const [x, w] of [[-2.2, 1.12], [-0.98, 1.12], [0.16, 0.92]]) {
      b.bevel(w + 0.08, 0.56, 0.06, chrome, x, 3.42, s * 1.42, 0.02);
      for (let k = 0; k < 6; k++) b.add(new THREE.BoxGeometry(w - 0.04, 0.085, 0.03).rotateX(s * -0.25).translate(x, 3.21 + k * 0.085, s * 1.455), steel);
      b.box(0.2, 0.035, 0.05, black, x, 3.19, s * 1.48);
    }
    b.tube([[-2.8, 3.84, s * 1.28], [0.6, 3.84, s * 1.28]], 0.045, chrome, 5);
    // Slangekveil på sida mellom hjulene
    b.cyl(0.24, 0.12, tinted(c.accent, 0.5, 0.1), 0, 2.28, s * 1.42, 'z', 14).cyl(0.1, 0.16, black, 0, 2.28, s * 1.42, 'z', 8);
  }
  // Stigen: dreiekrans bak og to grove stigeledd skrått fram over taket
  const at = (t, z, lift = 0) => [lerp(-2.7, 3.3, t), lerp(3.96, 4.36, t) + lift, z];
  b.cyl(0.5, 0.2, black, -1.9, 3.86, 0, 'y', 16).bevel(0.7, 0.2, 1.1, tinted(c.accent, 0.4, 0.3), -1.95, 3.95, 0, 0.05);
  for (const [z, from, to, lift] of [[0.5, 0, 0.72, 0.06], [0.36, 0.3, 1, 0.16]]) {
    const mid = at((from + to) / 2, 0, lift), len = 6.01 * (to - from);
    for (const s of [1, -1]) b.box(len, 0.17, 0.08, white, mid[0], mid[1], s * z, 0.067);
    for (let k = 0; k <= 8; k++) b.tube([at(lerp(from + 0.02, to - 0.02, k / 8), z, lift), at(lerp(from + 0.02, to - 0.02, k / 8), -z, lift)], 0.045, white, 5);
  }
  // Blålys på taket og i fronten
  for (const s of [1, -1]) {
    b.bevel(0.42, 0.08, 0.62, black, 1.9, 3.98, s * 0.86, 0.02).bevel(0.34, 0.2, 0.54, blue, 1.9, 4.11, s * 0.86, 0.06);
    b.box(0.05, 0.1, 0.26, blue, 2.82, 2.98, s * 0.42);
    b.cyl(0.12, 0.2, blue, -2.72, 3.9, s * 1.12, 'y', 10);
    b.cyl(0.1, 0.05, tinted(0xff8a12, 0.35, 0, 0.8), 2.82, 2.44, s * 1.08, 'x', 10);
  }
  headlights(b, 2.8, 2.7, 1.04, 0.4, 0.22);
  grille(b, 2.79, 2.66, 0.36, 0.66, 5);
  b.bevel(0.34, 0.3, 2.5, white, 2.86, 2.2, 0, 0.05);
  b.cyl(0.1, 0.5, chrome, 3.05, 2.36, 0.5, 'y', 8).cyl(0.13, 0.3, chrome, 3.05, 2.36, -0.5, 'x', 10); // klokke og uttak
  // Bakenden: sjalusi, slangeuttak og lys
  taillights(b, -3.0, 2.72, 1.2, 0.22, 0.5);
  b.bevel(0.06, 0.6, 1.5, chrome, -2.98, 3.4, 0, 0.02);
  for (let k = 0; k < 6; k++) b.add(new THREE.BoxGeometry(0.03, 0.085, 1.42).rotateZ(0.25).translate(-3.02, 3.16 + k * 0.095, 0), steel);
  for (const s of [1, -1]) b.tube([[-3.04, 2.3, s * 0.95], [-3.08, 3.7, s * 0.95]], 0.035, chrome, 5);
  mirrors(b, 2.55, 3.5, 1.36, black);
}

export function locomotive(b, c) {
  const accent = tinted(c.accent, 0.35, 0.3);
  shell(b, -2.95, 2.5, () => ({ t: 2.84, w: 1.4, wb: 1.36, wt: 1.4, r: 0.05 }));
  // Løpebrett med lys kant
  b.bevel(5.6, 0.09, 3.0, black, -0.2, 2.87, 0, 0.03);
  for (const s of [1, -1]) b.box(5.6, 0.06, 0.05, accent, -0.2, 2.87, s * 1.52);
  // Kjelen med messingbånd og svart røykkammer foran
  const Y = 3.12, R = 0.84;
  const boiler = Array.from({ length: 2 }, (_, i) => Array.from({ length: 20 }, (_, k) => { const a = (k / 20) * Math.PI * 2; return [i ? 2.1 : -1.0, Y - Math.cos(a) * R, Math.sin(a) * R]; }));
  b.add(skin(boiler), LIVERY, 0.6);
  for (const x of [-0.62, 0.3, 1.22, 2.1]) b.cyl(R + 0.035, 0.1, brass, x, Y, 0, 'x', 20);
  b.cyl(R + 0.01, 0.66, black, 2.46, Y, 0, 'x', 20).cyl(R - 0.06, 0.08, steel, 2.82, Y, 0, 'x', 20).cyl(R - 0.2, 0.08, black, 2.86, Y, 0, 'x', 18, R - 0.3);
  b.cyl(0.13, 0.1, brass, 2.93, Y, 0, 'x', 10);
  for (const a of [0.5, 2.6, 4.7]) b.tube([[2.95, Y, 0], [2.95, Y + Math.sin(a) * 0.36, Math.cos(a) * 0.36]], 0.035, chrome, 5);
  // Skorstein med krage, damphus, sandkasse og fløyte
  const turn = (pts, x, mat, seg = 16) => b.add(new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg).translate(x, 0, 0), mat, 0.6);
  turn([[0.3, 3.78], [0.24, 4.02], [0.24, 4.2], [0.46, 4.52], [0.46, 4.6], [0.3, 4.74], [0.24, 4.74], [0.2, 4.5]], 2.36, black);
  b.cyl(0.475, 0.07, brass, 2.36, 4.55, 0, 'y', 16);
  turn([[0.4, 3.82], [0.32, 3.95], [0.32, 4.12], [0.24, 4.28], [0.1, 4.36], [0, 4.37]], 1.0, brass);
  turn([[0.34, 3.84], [0.28, 3.94], [0.28, 4.04], [0.18, 4.16], [0, 4.2]], 0.1, paint(c));
  b.cyl(0.05, 0.36, brass, -0.62, 4.1, 0.22, 'y', 8).cyl(0.08, 0.14, brass, -0.62, 4.28, 0.22, 'y', 8);
  // Frontlykt og rekkverk
  b.cyl(0.27, 0.3, brass, 2.74, 4.06, 0, 'x', 14).cyl(0.22, 0.04, lamp, 2.91, 4.06, 0, 'x', 14);
  for (const s of [1, -1]) {
    b.tube([[-0.9, 3.5, s * 0.9], [2.6, 3.5, s * 0.9]], 0.035, brass, 5);
    b.cyl(0.17, 0.16, brass, 2.66, 3.0, s * 1.2, 'x', 12).cyl(0.14, 0.03, lamp, 2.75, 3.0, s * 1.2, 'x', 12);
    // Sylinder og drivstag på understellet mellom hjulene
    b.cyl(0.2, 0.62, steel, 0, 2.2, s * 1.45, 'x', 12).cyl(0.22, 0.08, brass, 0.3, 2.2, s * 1.45, 'x', 12).cyl(0.22, 0.08, brass, -0.3, 2.2, s * 1.45, 'x', 12);
  }
  // Førerhuset med buet tak
  const hut = (x, i) => ({ x, b: 2.88, t: 3.98 - i, w: 1.34 - i, wb: 1.34 - i, wt: 1.34 - i, r: 0.03 });
  b.add(skin([hut(-2.2, 0), hut(-0.94, 0)].map(section)), LIVERY, 0.62);
  const roof = (x) => [...Array.from({ length: 9 }, (_, k) => { const z = lerp(1.52, -1.52, k / 8); return [x, 4.32 - 0.36 * (z / 1.52) ** 2, z]; }), ...Array.from({ length: 5 }, (_, k) => { const z = lerp(-1.5, 1.5, k / 4); return [x, 4.24 - 0.36 * (z / 1.52) ** 2, z]; })];
  b.add(skin([roof(-2.5), roof(-0.72)]), LIVERY, 0.6);
  for (const s of [1, -1]) {
    b.bevel(0.76, 0.56, 0.05, brass, -1.57, 3.58, s * 1.34, 0.02).bevel(0.66, 0.46, 0.08, glass, -1.57, 3.58, s * 1.34, 0.02);
    b.bevel(0.05, 0.44, 0.34, glass, -0.92, 3.68, s * 1.06, 0.02);
    b.bevel(0.06, 0.52, 0.72, brass, -2.2, 3.62, s * 0.6, 0.02).bevel(0.09, 0.42, 0.62, glass, -2.2, 3.62, s * 0.6, 0.02);
  }
  // Kullkassa bakerst
  b.bevel(0.1, 0.5, 2.6, LIVERY, -2.96, 3.02, 0, 0.03);
  for (const s of [1, -1]) b.bevel(0.78, 0.42, 0.1, LIVERY, -2.58, 3.06, s * 1.27, 0.03);
  for (let k = 0; k < 14; k++) {
    const r = 0.2 + 0.07 * ((k * 5) % 4) / 3;
    b.add(new THREE.DodecahedronGeometry(r).rotateY(k * 1.7).rotateX(k).translate(-2.42 - (k % 3) * 0.17, 3.14 + 0.1 * ((k * 3) % 4) / 2, -1.02 + (k * 2.04) / 13), tinted(k % 3 ? 0x141518 : 0x26282d, 0.45, 0.2));
  }
  taillights(b, -3.0, 2.4, 1.12, 0.2, 0.3);
  // Kuplog
  for (let k = -5; k <= 5; k++) b.tube([[3.3 - Math.abs(k) * 0.14, 1.42, k * 0.2], [2.72, 2.42, k * 0.13]], 0.05, accent, 5);
  b.tube([[2.6, 1.42, 1.02], [3.34, 1.42, 0], [2.6, 1.42, -1.02]], 0.07, accent, 6);
  b.bevel(0.3, 0.3, 2.3, shade(c), 2.66, 2.56, 0, 0.05);
}

export function dino(b, c) {
  const accent = tinted(c.accent, 0.4, 0.15);
  // Kroppen: rund rygg som går over i halen
  const top = along([[-2.75, 3.0], [-1.8, 3.34], [-0.4, 3.5], [0.8, 3.4], [1.7, 3.2]]);
  const half = along([[-2.75, 0.66], [-1.8, 1.22], [-0.4, 1.42], [0.8, 1.36], [1.7, 1.1]]);
  shell(b, -2.72, 1.75, (x) => { const w = half(x); return { t: top(x) - 0.1, w, wb: w * 0.99, wt: w * 0.76, b: lerp(2.4, 1.8, (x + 2.75) / 0.8), r: 0.22, c: 0.12 }; });
  b.add(sweep([[-2.45, 2.82, 0.36, 0.6], [-2.8, 2.92, 0.28, 0.4], [-3.08, 3.14, 0.21, 0.28], [-3.22, 3.46, 0.15, 0.19], [-3.2, 3.8, 0.09, 0.11], [-3.06, 4.06, 0.03, 0.03]], 10), paint(c), 0.9);
  // Hodet: nebb, kjeve og kinn
  const head = (x, y0, y1, w, r = 0.16) => ({ x, b: y0, t: y1, w, wb: w * 0.8, wt: w * 0.66, r, c: 0.06 });
  b.add(skin([head(1.5, 2.4, 3.2, 0.95), head(2.1, 2.36, 3.24, 0.92), head(2.6, 2.36, 3.06, 0.7), head(3.0, 2.36, 2.88, 0.46, 0.12)].map(section)), LIVERY, 0.8);
  b.add(sweep([[2.92, 2.62, 0.27, 0.4], [3.16, 2.58, 0.24, 0.3], [3.36, 2.44, 0.14, 0.16], [3.42, 2.24, 0.03, 0.04]], 10), bone, 0.8);
  b.add(skin([head(1.6, 2.0, 2.3, 0.78, 0.08), head(2.5, 2.0, 2.28, 0.6, 0.08), head(3.1, 2.1, 2.28, 0.28, 0.05)].map(section)), shade(c), 0.7);
  b.bevel(1.2, 0.14, 1.0, gum, 2.3, 2.34, 0, 0.03);
  for (const s of [1, -1]) {
    ball(b, 0.17, tinted(0xfff3c4, 0.25, 0, 0.25), 2.3, 3.02, s * 0.66, 1.1, 1, 0.8);
    ball(b, 0.1, pupil, 2.42, 3.02, s * 0.75, 0.8, 1.2, 0.6, 9);
    b.add(new THREE.BoxGeometry(0.5, 0.11, 0.28).rotateZ(-0.35).rotateY(s * 0.25).translate(2.3, 3.19, s * 0.62), shade(c));
    ball(b, 0.06, pupil, 3.06, 2.8, s * 0.3, 1, 1, 0.6, 6);
    // Pannehornene
    b.add(sweep([[2.1, 3.12, 0.2, 0.2, s * 0.46], [2.36, 3.46, 0.17, 0.17, s * 0.52], [2.74, 3.76, 0.12, 0.12, s * 0.58], [3.14, 3.94, 0.07, 0.07, s * 0.62], [3.46, 4.0, 0.012, 0.012, s * 0.64]]), bone, 0.9);
  }
  b.add(sweep([[2.76, 2.92, 0.16, 0.14], [2.94, 3.16, 0.11, 0.1], [3.12, 3.42, 0.015, 0.015]]), bone, 0.9); // nesehornet
  // Nakkekragen: vifte som heller bakover, med beinpigger langs kanten
  const N = 12, fan = (k, r, dx) => { const a = lerp(-0.28, Math.PI + 0.28, k / N), y = Math.sin(a) * 1.2 * r; return [1.62 - y * 0.55 + dx - 0.1 * r, 2.98 + y, Math.cos(a) * 1.62 * r]; };
  const layer = (r, dx) => Array.from({ length: N + 1 }, (_, k) => fan(k, r, dx));
  b.add(skin([layer(0.3, 0.12), layer(0.7, 0.2), layer(0.93, 0.12), layer(1, 0), layer(0.93, -0.12), layer(0.3, -0.12)].map((r) => r.reverse())), LIVERY, 0.7);
  for (let k = 0; k <= N; k++) spike(b, fan(k, 0.95, 0), fan(k, 1.17, 0), 0.13, bone, 5);
  // Vinduer i ryggen, og pigger bakover mot halen
  cabin(b, { y: 3.3, xf: 0.5, xr: -1.75, w: 1.02, r: 0.2 }, { y: 3.72, xf: 0.3, xr: -1.5, w: 0.86, r: 0.2 }, { y: 3.88, xf: 0.1, xr: -1.35, w: 0.66, r: 0.2 }, { pillars: [0.33, 0.66] });
  for (const [x, y, h] of [[-0.1, 3.84, 0.3], [-0.55, 3.86, 0.36], [-1.0, 3.86, 0.36], [-1.5, 3.72, 0.34], [-1.95, 3.24, 0.36], [-2.35, 3.1, 0.32], [-2.72, 3.12, 0.26]]) {
    b.add(new THREE.ConeGeometry(0.24, h + 0.1, 4).scale(1, 1, 0.45).rotateZ(0.35).translate(x, y + h / 2, 0), accent);
  }
  b.bevel(0.5, 0.24, 1.3, black, -2.6, 2.42, 0, 0.04);
  namePlate(b, 2.42, 0.72, 0.4);
}
