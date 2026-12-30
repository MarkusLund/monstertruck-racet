// Bosstruckene fra Vinterfjellet, Byen, Vulkanen og Månen: snøfreser, betongbil, drage og UFO. Samme akser, mål og regler som i
// truckbosses.js: spillerfargen er hovedlakken, og høye deler er smale, så de ikke sperrer utsikten bakfra.
import * as THREE from 'three';
import {
  LIVERY, WHEEL_X, WHEEL_Y, black, steel, chrome, glass, lamp, tinted, lerp, smooth, skin, section, plate, along, spike, ball,
  shell, cabin, flares, lightBar, headlights, taillights, namePlate, grille, mirrors,
} from './truckparts.js';

const white = tinted(0xf6f4ec, 0.35, 0.05), bone = tinted(0xf1e8cf, 0.4, 0.05), pupil = tinted(0x08080a, 0.12, 0.3), brass = tinted(0xe0a83a, 0.2, 0.9);
const orange = tinted(0xff6a1a, 0.35, 0), red = tinted(0xe5281e, 0.45, 0), dark = [0x0c0d10, 0.8, 0], snow = tinted(0xf4f9ff, 0.85, 0, 0.12);
const beacon = tinted(0xff7a08, 0.3, 0, 0.8);
const Z = new THREE.Vector3(0, 0, 1);

// Flate mellom lukkede ringer av punkter, med jevne normaler over det hele og materiale per rute: pick(rad, kolonne).
// To like ringer etter hverandre gir en skarp kant.
function surface(b, rows, pick) {
  const n = rows[0].length, nor = rows.map((r) => r.map(() => new THREE.Vector3())), parts = new Map();
  const e = new THREE.Vector3(), f = new THREE.Vector3(), quads = [];
  for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    for (const tri of [[[i, j], [i + 1, j], [i + 1, k]], [[i, j], [i + 1, k], [i, k]]]) {
      const [p, q, r] = tri.map(([a, c]) => rows[a][c]);
      e.subVectors(q, p).cross(f.subVectors(r, p));
      for (const [a, c] of tri) nor[a][c].add(e);
      quads.push([pick(i, j), tri]);
    }
  }
  for (const [mat, tri] of quads) {
    if (!parts.has(mat)) parts.set(mat, [[], []]);
    const [pos, out] = parts.get(mat);
    for (const [a, c] of tri) { pos.push(...rows[a][c].toArray()); out.push(...e.copy(nor[a][c]).normalize().toArray()); }
  }
  for (const [mat, [pos, out]] of parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(out, 3));
    b.add(g, mat);
  }
}

// Ring rundt p på tvers av retningen t. Vinkel 0 er ned når t peker framover, og fram når t peker opp.
function ring(p, t, r, rz, n, turn = 0, ref = Z) {
  const side = ref.clone().addScaledVector(t, -ref.dot(t)).normalize(), up = side.clone().cross(t);
  return Array.from({ length: n }, (_, k) => { const a = (k / n) * Math.PI * 2 + turn; return p.clone().addScaledVector(up, -Math.cos(a) * r).addScaledVector(side, Math.sin(a) * rz); });
}

// Myk slange gjennom punktene [x, y, z, radius, radius på tvers] med runde ender (halser, haler, tuter).
function hose(b, nodes, pick, { n = 10, steps = nodes.length * 2, ref = Z } = {}) {
  const line = new THREE.CatmullRomCurve3(nodes.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const size = new THREE.CatmullRomCurve3(nodes.map(([, , , r, rz = r], i) => new THREE.Vector3(r, rz, i)));
  const rows = Array.from({ length: steps + 1 }, (_, i) => { const u = i / steps, { x, y } = size.getPoint(u); return ring(line.getPoint(u), line.getTangent(u), x, y, n, 0, ref); });
  const end = (r) => { const c = r.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(n); return r.map(() => c); };
  surface(b, [end(rows[0]), ...rows, end(rows[steps])], typeof pick === 'function' ? (i, k) => pick((i - 0.5) / steps, k) : () => pick);
}

// Dobbeltsidig flate fra et rutenett av punkter (vingehinner, snekker).
function sheet(b, grid, mat) {
  for (const flip of [false, true]) {
    const pos = [];
    for (let i = 0; i + 1 < grid.length; i++) for (let k = 0; k + 1 < grid[i].length; k++) {
      const p = grid[i][k], q = grid[i + 1][k], r = grid[i + 1][k + 1], s = grid[i][k + 1];
      for (const v of flip ? [p, r, q, p, s, r] : [p, q, r, p, r, s]) pos.push(...v);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    b.add(g, mat, 1);
  }
}

// Skråstilte felter i to farger på en smal planke på tvers av trucken (sperrebukk, støtfanger).
function hazard(b, x, y, half, h, one, two, n = 8) {
  const w = (half * 2) / n;
  b.box(0.08, h + 0.08, half * 2 + 0.08, black, x, y, 0);
  for (let k = 0; k < n; k++) {
    const z = -half + k * w, lean = k === n - 1 ? 0 : w * 0.5, back = k ? w * 0.5 : 0;
    b.add(plate((p) => { p.moveTo(-z, -h / 2); p.lineTo(-z - w, -h / 2); p.lineTo(-z - w - lean, h / 2); p.lineTo(-z - back, h / 2); }, 0.02, 0.005, 1).rotateY(Math.PI / 2).translate(x + 0.05, y, 0), k % 2 ? one : two);
  }
}

// ---------- Fresen ----------
// En snømann som er med på plattforma bak og ser på den som kjører etter
function snowman(b, x, y, z, c) {
  const cap = tinted(c.accent, 0.7, 0), coal = tinted(0x15161a, 0.7, 0), twig = tinted(0x5a3a20, 0.9, 0);
  ball(b, 0.43, snow, x, y + 0.36, z, 1, 0.95, 1, 10);
  ball(b, 0.31, snow, x, y + 0.94, z, 1, 1, 1, 10);
  b.add(new THREE.TorusGeometry(0.25, 0.085, 6, 12).rotateX(Math.PI / 2).translate(x, y + 0.72, z), cap).box(0.09, 0.36, 0.17, cap, x - 0.34, y + 0.52, z + 0.16, -0.25);
  spike(b, [x - 0.27, y + 0.93, z], [x - 0.66, y + 0.88, z], 0.075, orange, 7);
  for (const s of [1, -1]) {
    ball(b, 0.05, coal, x - 0.26, y + 1.04, z + s * 0.12, 1, 1, 1, 6);
    b.tube([[x, y + 0.5, z + s * 0.36], [x - 0.14, y + 0.72, z + s * 0.68], [x - 0.2, y + 0.94, z + s * 0.76]], 0.03, twig, 4).tube([[x - 0.14, y + 0.72, z + s * 0.68], [x - 0.24, y + 0.76, z + s * 0.84]], 0.022, twig, 4);
  }
  for (const [dy, dz] of [[0.83, -0.13], [0.8, 0], [0.83, 0.13]]) ball(b, 0.028, coal, x - 0.29, y + dy, z + dz, 1, 1, 1, 5);
  for (const dy of [0.5, 0.3]) ball(b, 0.045, coal, x - 0.42, y + dy, z, 1, 1, 1, 5);
  // Topplue med dusk
  b.add(new THREE.SphereGeometry(0.325, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + 1.02, z), cap);
  b.cyl(0.335, 0.11, white, x, y + 1.04, z, 'y', 12);
  ball(b, 0.11, white, x, y + 1.38, z, 1, 1, 1, 7);
}

// Snøfreser: åpent fresehus med snekker foran, tut som kaster snøen til siden, og førerhus med lysbro.
export function snowblower(b, c) {
  const accent = tinted(c.accent, 0.3, 0.25), shade = tinted(c.dark, 0.35, 0.3), ice = tinted(0xc4ecff, 0.08, 0.1, 0.2);
  shell(b, -2.95, 2.3, (x) => ({ t: 2.98, w: 1.44 - 0.12 * smooth(1.7, 2.3, x), wb: 1.38 - 0.1 * smooth(1.7, 2.3, x), wt: 1.4 - 0.12 * smooth(1.7, 2.3, x), r: 0.07 }));
  flares(b, shade, 1.4);
  // Motorhuset med rister, luke og eksosrør
  const wall = (x, i) => ({ x, b: 2.94, t: 3.5 - i, w: 1.16 - i, wb: 1.18 - i, wt: 1.1 - i, r: 0.1, c: 0.05 });
  b.add(skin([wall(-1.92, 0.07), wall(-1.85, 0), wall(0.2, 0)].map(section)), LIVERY, 0.62);
  for (const s of [1, -1]) {
    b.box(1.24, 0.38, 0.04, dark, -1.12, 3.2, s * 1.15);
    for (let k = 0; k < 4; k++) b.add(new THREE.BoxGeometry(1.24, 0.06, 0.05).rotateX(s * 0.5).translate(-1.12, 3.07 + k * 0.09, s * 1.17), steel);
    b.cyl(0.1, 0.86, chrome, -0.08, 3.68, s * 0.94, 'y', 10).cyl(0.13, 0.36, steel, -0.08, 3.56, s * 0.94, 'y', 10).cyl(0.075, 0.02, dark, -0.08, 4.12, s * 0.94, 'y', 6);
  }
  // Førerhuset høyt og smalt, med lysbro foran og varsellys bak
  cabin(b, { y: 2.96, xf: 1.82, xr: 0.16, w: 1.2, r: 0.12 }, { y: 3.6, xf: 1.62, xr: 0.2, w: 1.1, r: 0.12 }, { y: 3.74, xf: 1.52, xr: 0.26, w: 1.02, r: 0.14 }, { pillars: [0.55] });
  b.bevel(0.34, 0.07, 2.2, LIVERY, 1.72, 3.7, 0, 0.02);
  lightBar(b, 1.36, 3.77, 1.04, 5);
  for (const s of [1, -1]) {
    b.cyl(0.13, 0.07, black, 0.42, 3.77, s * 0.78, 'y', 10).cyl(0.115, 0.2, beacon, 0.42, 3.9, s * 0.78, 'y', 10, 0.09);
    b.bevel(0.1, 0.17, 0.32, black, 0.3, 3.82, s * 0.34, 0.02).box(0.03, 0.11, 0.25, lamp, 0.24, 3.82, s * 0.34);
  }
  for (let k = 0; k < 8; k++) spike(b, [1.86, 3.68, -0.98 + k * 0.28], [1.86, 3.68 - 0.14 - 0.1 * ((k * 5) % 3), -0.98 + k * 0.28], 0.05, ice, 4);
  mirrors(b, 1.6, 3.28, 1.12, shade);
  // Fresehuset: kroket skjold som er åpent foran, med to snekker som drar snøen inn mot midten
  const HX = 3.12, HY = 1.98, HALF = 1.86;
  const back = Array.from({ length: 9 }, (_, k) => { const a = lerp(1.25, 4.45, k / 8); return [Math.cos(a), Math.sin(a)]; });
  for (const [r, mat] of [[0.72, shade], [0.66, dark]]) sheet(b, back.map(([u, v]) => [[HX + u * r * 0.55 + 0.05, HY + v * r, -HALF], [HX + u * r * 0.55 + 0.05, HY + v * r, HALF]]), mat);
  for (const s of [1, -1]) {
    b.add(plate((p) => {
      p.moveTo(HX + 0.4, HY - 0.72); p.lineTo(HX - 0.12, HY - 0.74); p.quadraticCurveTo(HX - 0.42, HY - 0.5, HX - 0.4, HY);
      p.quadraticCurveTo(HX - 0.4, HY + 0.7, HX + 0.1, HY + 0.76); p.lineTo(HX + 0.38, HY + 0.7); p.lineTo(HX + 0.3, HY + 0.1);
    }, 0.09, 0.02, 4).translate(0, 0, s * (HALF + 0.03)), LIVERY, 0.4);
    b.bevel(0.72, 0.12, 0.16, steel, HX + 0.04, HY - 0.72, s * (HALF + 0.03), 0.03);
    // Snekka
    const turns = 2.1, n = 24;
    sheet(b, Array.from({ length: n + 1 }, (_, k) => {
      const a = (k / n) * turns * Math.PI * 2 * s, z = s * lerp(HALF - 0.06, 0.3, k / n);
      return [0.1, 0.52].map((r) => [HX - 0.02 + Math.cos(a) * r * 0.75, HY - 0.02 + Math.sin(a) * r, z]);
    }), accent);
    // Brøytestikker, så hun ser hvor bred hun er
    b.tube([[HX - 0.1, HY + 0.6, s * (HALF + 0.03)], [HX - 0.24, 3.96, s * (HALF + 0.06)]], 0.045, orange, 6);
    b.tube([[HX - 0.19, 3.5, s * (HALF + 0.05)], [HX - 0.21, 3.7, s * (HALF + 0.055)]], 0.053, white, 6);
  }
  b.cyl(0.11, HALF * 2, chrome, HX - 0.02, HY - 0.02, 0, 'z', 10);
  for (let k = 0; k < 4; k++) b.add(new THREE.BoxGeometry(0.06, 0.42, 0.5).translate(0, 0.25, 0).rotateZ((k * Math.PI) / 2 + 0.4).translate(HX - 0.02, HY - 0.02, 0), chrome);
  b.bevel(0.1, 0.12, HALF * 2, steel, HX + 0.38, HY - 0.72, 0, 0.03).bevel(0.12, 0.12, HALF * 2 + 0.1, accent, HX + 0.34, HY + 0.73, 0, 0.03);
  for (const s of [1, -1]) b.tube([[2.2, 2.5, s * 0.7], [2.86, 2.3, s * 0.8]], 0.1, steel, 6);
  b.bevel(0.7, 0.5, 1.0, black, 2.5, 2.24, 0, 0.05);
  // Snø i huset og oppå det
  for (const [x, y, z, r, w] of [[3.24, 1.42, -1.3, 0.24, 1.9], [3.26, 1.4, -0.4, 0.22, 1.8], [3.24, 1.42, 0.5, 0.25, 1.9], [3.26, 1.4, 1.35, 0.22, 1.7], [3.02, 2.76, -1.25, 0.17, 2.6], [3.0, 2.76, 1.1, 0.19, 2.8]]) ball(b, r, snow, x, y, z, 1.1, 0.75, w, 7);
  // Tuta: opp fra midten og over mot høyre, med snøen som spruter ut
  const X = new THREE.Vector3(-1, 0, 0);
  hose(b, [[2.86, 2.6, 0, 0.4], [2.86, 3.0, 0, 0.29], [2.84, 3.42, 0, 0.23], [2.84, 3.84, 0.04, 0.22], [2.86, 4.18, 0.26, 0.23], [2.9, 4.26, 0.64, 0.26]], (u) => (u > 0.97 ? snow : u > 0.88 ? accent : u < 0.17 ? shade : LIVERY), { n: 10, steps: 12, ref: X });
  for (const y of [3.1, 3.6]) b.cyl(0.29 - (y - 3.1) * 0.05, 0.08, chrome, 2.85, y, 0, 'y', 12);
  for (const [z, y, r] of [[0.8, 4.25, 0.21], [1.02, 4.29, 0.18], [1.24, 4.2, 0.16], [1.14, 4.08, 0.13], [1.46, 4.06, 0.13], [1.4, 4.26, 0.08], [1.63, 3.86, 0.09]]) ball(b, r, snow, 2.92, y, z, 1, 1, 1, 7);
  // Plattforma bak med rekkverk, snømann, navn og lys
  for (const s of [1, -1]) {
    b.tube([[-1.95, 3.42, s * 1.3], [-2.92, 3.42, s * 1.3], [-2.92, 2.98, s * 1.3]], 0.04, accent, 5).tube([[-2.92, 3.42, s * 1.3], [-2.92, 3.42, s * 0.86], [-2.92, 2.98, s * 0.86]], 0.04, accent, 5);
    ball(b, 0.2, snow, -2.6, 2.98, s * 0.98, 1.5, 0.5, 1.3, 8);
  }
  snowman(b, -2.42, 2.96, 0, c);
  taillights(b, -3.02, 2.62, 1.16, 0.26, 0.4);
}

// ---------- Trommelen ----------
function cone(b, x, y, z, h = 0.62) {
  b.bevel(h * 0.62, 0.06, h * 0.62, orange, x, y + 0.03, z, 0.015);
  const r = (u) => lerp(h * 0.24, h * 0.06, u);
  [orange, white, orange, white, orange].forEach((mat, k) => b.cyl(r(k / 5), h / 5, mat, x, y + 0.06 + (h * (k + 0.5)) / 5, z, 'y', 9, r((k + 1) / 5)));
}

// Skiltet for veiarbeid, sett bakfra
function roadSign(b, x, y, z) {
  const tri = (r) => (p) => { for (let k = 0; k < 3; k++) { const a = Math.PI / 2 + (k * Math.PI * 2) / 3; p[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } };
  const put = (g, dx, mat) => b.add(g.rotateY(-Math.PI / 2).translate(x - dx, y, z), mat, 0.4);
  put(plate(tri(0.46), 0.05, 0.03, 1), 0, red);
  put(plate(tri(0.31), 0.02, 0.01, 1), 0.05, tinted(0xffd21a, 0.4, 0, 0.15));
  b.tube([[x, y - 0.2, z], [x, y - 0.75, z]], 0.035, steel, 5);
  const at = (u, v) => [x - 0.09, y + v, z + u];
  ball(b, 0.045, pupil, ...at(0.02, 0.12), 0.5, 1, 1, 6);
  b.tube([at(0.03, 0.06), at(0.06, -0.05), at(0.11, -0.13)], 0.025, pupil, 4).tube([at(0.06, -0.05), at(0.02, -0.13)], 0.025, pupil, 4).tube([at(0.09, 0.05), at(-0.1, -0.1)], 0.016, pupil, 4);
  ball(b, 0.06, pupil, ...at(-0.13, -0.12), 0.4, 0.8, 1, 6);
}

// Betongbil: flatt førerhus, skråstilt tønne med spiralstriper, og renne bak som drypper av fersk betong.
export function mixer(b, c) {
  const accent = tinted(c.accent, 0.35, 0.2), shade = tinted(c.dark, 0.35, 0.3), wet = tinted(0x9c9a94, 0.45, 0.05);
  // Førerhuset helt foran
  shell(b, 0.62, 2.72, (x) => ({ t: 3.02, w: 1.45 - 0.05 * smooth(2.3, 2.75, x), wb: 1.4, wt: 1.41 - 0.05 * smooth(2.3, 2.75, x), r: 0.07 }));
  cabin(b, { y: 2.99, xf: 2.72, xr: 1.1, w: 1.38, r: 0.12 }, { y: 3.66, xf: 2.5, xr: 1.1, w: 1.29, r: 0.12 }, { y: 3.84, xf: 2.34, xr: 1.16, w: 1.18, r: 0.14 });
  b.bevel(0.3, 0.07, 2.4, shade, 2.62, 3.74, 0, 0.02);
  grille(b, 2.8, 2.72, 0.3, 0.62, 4);
  headlights(b, 2.79, 2.7, 1.02, 0.4, 0.26);
  hazard(b, 3.0, 2.3, 1.2, 0.34, white, red);
  mirrors(b, 2.5, 3.42, 1.32, black);
  for (const s of [1, -1]) {
    b.cyl(0.15, 0.07, black, 1.95, 3.88, s * 0.86, 'y', 10).cyl(0.135, 0.22, beacon, 1.95, 4.01, s * 0.86, 'y', 10, 0.1);
    b.cyl(0.09, 1.5, chrome, 0.86, 3.6, s * 1.24, 'y', 10).cyl(0.07, 0.02, dark, 0.86, 4.36, s * 1.24, 'y', 8);
  }
  b.cyl(0.05, 0.5, brass, 1.7, 3.93, 0.55, 'x', 8, 0.09);
  // Ramma, sidekasser med navnet og kraftige skjermer over bakhjulene
  b.bevel(3.6, 0.3, 1.5, shade, -1.2, 2.5, 0, 0.05);
  for (const s of [1, -1]) {
    b.bevel(1.7, 0.72, 0.5, LIVERY, -0.02, 2.36, s * 1.2, 0.05).bevel(1.74, 0.07, 0.54, chrome, -0.02, 2.75, s * 1.2, 0.02);
    const arc = Array.from({ length: 11 }, (_, k) => { const a = lerp(0.85, Math.PI - 0.2, k / 10), at = (r, z) => [-WHEEL_X + Math.cos(a) * r, WHEEL_Y + Math.sin(a) * r, s * z]; const q = [at(1.46, 1.02), at(1.46, 1.9), at(1.52, 1.95), at(1.6, 1.88), at(1.6, 1.02)]; return s > 0 ? q : q.reverse(); });
    b.add(skin(arc), LIVERY, 0.6);
    b.box(0.05, 0.62, 0.78, black, -3.06, 1.3, s * 1.5).box(0.02, 0.16, 0.78, white, -3.09, 1.12, s * 1.5);
  }
  // Tønna: rutenettet er vridd rundt aksen, så stripene blir rene spiraler
  const A = new THREE.Vector3(-2.86, 3.86, 0), B = new THREE.Vector3(0.86, 3.02, 0), axis = B.clone().sub(A).normalize(), L = A.distanceTo(B), N = 24;
  const at = (s) => A.clone().addScaledVector(axis, s);
  const radius = along([[0, 0.5], [0.5, 0.58], [1.95, 0.99], [2.5, 1.01], [3.1, 0.9], [L, 0.42]]);
  const S = [...Array.from({ length: 19 }, (_, i) => (i / 18) * (L - 0.1)), L];
  const lip = ring(A, axis, 0.42, 0.42, N), stripe = (k) => { const q = k % 8; return q < 5 ? LIVERY : q === 6 ? accent : white; };
  surface(b, [lip.map((v) => v.clone().addScaledVector(axis, 0.3)), lip, lip, ring(A, axis, 0.5, 0.5, N), ...S.map((s) => ring(at(s), axis, radius(s), radius(s), N, s * -1.5)), ring(B, axis, 0.05, 0.05, N, L * -1.5)], (i, k) => (i < 3 ? dark : i > S.length + 2 ? steel : i < 5 ? white : stripe(k)));
  const hoop = (s, r, w, mat) => surface(b, [[-w, r - 0.05], [-w, r], [-w, r], [w, r], [w, r], [w, r - 0.05]].map(([d, q]) => ring(at(s + d), axis, q, q, N)), () => mat);
  hoop(0.02, 0.56, 0.05, chrome);
  hoop(0.98, radius(0.98) + 0.05, 0.07, steel);
  ball(b, 0.42, wet, ...at(0.22).toArray(), 0.5, 1, 1, 10);
  // Bukken tønna hviler på, og drevet foran
  for (const s of [1, -1]) {
    b.tube([[-2.5, 2.6, s * 0.92], [-2.02, 3.3, s * 0.76]], 0.1, shade, 6).tube([[-1.5, 2.6, s * 0.92], [-2.02, 3.3, s * 0.76]], 0.1, shade, 6);
    b.cyl(0.17, 0.2, steel, -1.92, 3.22, s * 0.58, 'x', 10);
    b.tube([[-2.72, 2.6, s * 0.84], [-2.86, 4.2, s * 0.62]], 0.07, shade, 6);
  }
  b.bevel(0.5, 0.7, 0.8, shade, 0.86, 2.94, 0, 0.06);
  // Påfyllingstrakta over åpningen
  const funnel = (y, x, r) => Array.from({ length: 12 }, (_, k) => { const a = (k / 12) * Math.PI * 2; return new THREE.Vector3(-2.98 + x + Math.cos(a) * r, y, Math.sin(a) * -r * 1.25); });
  surface(b, [funnel(4.02, 0.06, 0.24), funnel(4.44, 0, 0.42), funnel(4.44, 0, 0.42), funnel(4.44, 0, 0.36), funnel(4.44, 0, 0.36), funnel(4.12, 0.06, 0.16)].map((r) => r.reverse()), (i) => (i < 3 ? accent : dark));
  // Renna: halvrør ned og bakover, med betong som siger utfor kanten
  const slide = (u, r) => Array.from({ length: 7 }, (_, k) => { const a = lerp(-1.65, 1.65, k / 6); return [lerp(-2.8, -3.28, u) + Math.cos(a) * -0.2 * r, lerp(3.55, 3.36, u) - Math.cos(a) * r, Math.sin(a) * r * 1.15]; });
  sheet(b, [0, 0.35, 0.7, 1].map((u) => slide(u, lerp(0.42, 0.32, u))), accent);
  for (const u of [0.35, 0.98]) b.tube(slide(u, lerp(0.44, 0.34, u)), 0.035, chrome, 5);
  hose(b, [[-2.86, 3.4, 0, 0.12, 0.3], [-3.15, 3.27, 0, 0.12, 0.28], [-3.4, 3.2, 0, 0.12, 0.25], [-3.5, 3.08, 0.02, 0.1, 0.17], [-3.5, 2.94, 0.03, 0.08, 0.1]], wet, { n: 9 });
  // Veiarbeidet hun alltid har på gang: skilt og kjegler
  roadSign(b, -2.86, 3.66, -1.38);
  cone(b, -1.5, 2.77, 1.5, 0.8);
  cone(b, -2.2, 2.62, 1.5, 0.6);
  cone(b, -1.6, 2.77, -1.5, 0.6);
  namePlate(b, 2.42, 0.8, 0.42);
}

// ---------- Ildtunga ----------
// Drage: vinger som står opp og ut som en V, langt hode på buet hals med ild i gapet, og hale med spyd.
export function dragon(b, c) {
  const accent = tinted(c.accent, 0.45, 0.05), web = tinted(c.accent, 0.6, 0, 0.12), shade = tinted(c.dark, 0.35, 0.25), gum = tinted(0x7a1420, 0.6, 0);
  const flame = tinted(0xff5a10, 0.5, 0, 1.3), hot = tinted(0xffd23a, 0.5, 0, 1.5), belly = tinted(0xf6e3b4, 0.5, 0);
  // Kroppen
  const top = along([[-2.75, 2.98], [-1.8, 3.2], [-0.4, 3.32], [0.9, 3.36], [1.8, 3.24], [2.5, 2.8]]);
  const half = along([[-2.75, 0.7], [-1.8, 1.2], [-0.4, 1.36], [0.9, 1.4], [1.8, 1.14], [2.5, 0.66]]);
  shell(b, -2.72, 2.45, (x) => { const w = half(x); return { t: top(x) - 0.1, w, wb: w * 0.97, wt: w * 0.72, b: x < -1.9 ? lerp(2.72, 1.8, (x + 2.75) / 0.8) : lerp(1.8, 2.1, (x - 1.8) / 0.6), r: 0.2, c: 0.12 }; });
  flares(b, shade, 1.32);
  // Lår og klør som klamrer seg til skjermene
  for (const s of [1, -1]) for (const [x, y, r] of [[-1.3, 2.92, 0.56], [1.3, 2.94, 0.46]]) {
    ball(b, r, LIVERY, x - 0.1, y, s * 1.14, 1.25, 0.95, 0.75, 9);
    hose(b, [[x - 0.1, y + 0.06, s * 1.4, 0.3], [x + 0.3, y - 0.06, s * 1.46, 0.25, 0.28], [x + 0.72, y - 0.2, s * 1.46, 0.17, 0.32]], LIVERY, { n: 8, steps: 4 });
    for (const d of [-0.2, 0, 0.2]) spike(b, [x + 0.76, y - 0.2, s * 1.46 + d], [x + 1.1, y - 0.46, s * 1.46 + d * 1.2], 0.09, bone, 6);
  }
  // Halsen med lyse bukplater, og hodet
  const plates = (n, count) => (u, k) => (k < 2 || k > n - 3 ? (Math.floor(u * count) % 2 ? belly : bone) : LIVERY);
  hose(b, [[1.0, 2.9, 0, 0.6, 0.9], [1.6, 3.06, 0, 0.58, 0.7], [1.96, 3.42, 0, 0.42, 0.5], [2.02, 3.82, 0, 0.36, 0.42], [2.24, 4.1, 0, 0.32, 0.4]], plates(12, 10), { n: 12, steps: 14 });
  hose(b, [[1.92, 4.08, 0, 0.26, 0.3], [2.2, 4.16, 0, 0.35, 0.46], [2.56, 4.14, 0, 0.32, 0.42], [2.92, 4.06, 0, 0.21, 0.3], [3.24, 4.06, 0, 0.19, 0.28], [3.42, 4.02, 0, 0.12, 0.2]], LIVERY, { n: 12, steps: 14 });
  hose(b, [[2.1, 3.86, 0, 0.18, 0.34], [2.5, 3.66, 0, 0.13, 0.33], [2.9, 3.48, 0, 0.11, 0.26], [3.18, 3.42, 0, 0.09, 0.19]], (u, k) => (k < 3 || k > 7 ? belly : k > 3 && k < 7 ? gum : LIVERY), { n: 10, steps: 8 });
  b.bevel(0.7, 0.1, 0.5, gum, 2.62, 3.86, 0, 0.03);
  for (const s of [1, -1]) {
    // Øyne, bryn, nesebor, horn og ørefinner
    ball(b, 0.18, tinted(0xffc81a, 0.2, 0, 0.7), 2.47, 4.29, s * 0.31, 1.1, 1, 0.8, 9);
    ball(b, 0.08, pupil, 2.59, 4.3, s * 0.4, 0.55, 1.35, 0.7, 6);
    b.add(new THREE.BoxGeometry(0.5, 0.1, 0.24).rotateZ(-0.42).rotateY(s * 0.3).translate(2.48, 4.48, s * 0.28), shade);
    ball(b, 0.09, LIVERY, 3.26, 4.2, s * 0.15, 1.3, 0.8, 1, 6);
    ball(b, 0.045, pupil, 3.35, 4.22, s * 0.17, 1, 0.8, 1, 5);
    hose(b, [[2.16, 4.4, s * 0.24, 0.13], [1.86, 4.6, s * 0.36, 0.1], [1.5, 4.68, s * 0.48, 0.065], [1.22, 4.82, s * 0.54, 0.01]], bone, { n: 7, steps: 6 });
    sheet(b, [[[2.2, 4.3, s * 0.42], [2.0, 4.0, s * 0.42]], [[1.9, 4.42, s * 0.72], [1.82, 4.1, s * 0.7]], [[1.66, 4.44, s * 0.92], [1.72, 4.16, s * 0.84]]], web);
    for (const [x, z, h] of [[3.32, 0.15, 0.2], [3.12, 0.24, 0.15], [2.94, 0.26, 0.2], [2.76, 0.32, 0.14]]) spike(b, [x, 3.95 - (3.4 - x) * 0.04, s * z], [x + 0.02, 3.95 - h, s * z * 0.96], 0.05, white, 4);
    for (const [x, z] of [[3.14, 0.13], [2.94, 0.21], [2.72, 0.26]]) spike(b, [x, 3.52 + (3.14 - x) * 0.42, s * z], [x, 3.69 + (3.14 - x) * 0.4, s * z], 0.045, white, 4);
    // Eksosrøret går langs halsen og inn i gapet
    b.tube([[1.0, 3.14, s * 0.92], [1.62, 3.3, s * 0.66], [1.96, 3.66, s * 0.48], [2.3, 3.8, s * 0.38]], 0.07, chrome, 6);
  }
  // Ilden: kløyvd tunge ut av gapet
  b.cyl(0.13, 0.26, chrome, 2.72, 3.75, 0, 'x', 10, 0.17);
  hose(b, [[2.8, 3.75, 0, 0.12, 0.15], [3.05, 3.73, 0, 0.12, 0.17], [3.26, 3.7, 0, 0.09, 0.14]], flame, { n: 8, steps: 5 });
  for (const s of [1, -1]) spike(b, [3.18, 3.7, s * 0.07], [3.56, 3.76, s * 0.2], 0.085, flame, 6);
  hose(b, [[2.84, 3.79, 0, 0.08, 0.09], [3.1, 3.8, 0, 0.07, 0.1], [3.36, 3.78, 0, 0.01, 0.02]], hot, { n: 6, steps: 4 });
  // Halen svinger opp til høyre og ender i et spyd
  hose(b, [[-3.14, 4.1, 0.6, 0.07, 0.07], [-3.2, 3.86, 0.56, 0.1, 0.11], [-3.2, 3.46, 0.42, 0.15, 0.17], [-3.04, 3.12, 0.22, 0.22, 0.26], [-2.72, 2.9, 0.06, 0.32, 0.42], [-2.3, 2.78, 0, 0.42, 0.66]], plates(10, 11), { n: 10, steps: 14 });
  b.add(plate((p) => { p.moveTo(0, 0.6); p.quadraticCurveTo(0.12, 0.26, 0.38, -0.06); p.quadraticCurveTo(0.16, 0, 0, -0.1); p.quadraticCurveTo(-0.16, 0, -0.38, -0.06); p.quadraticCurveTo(-0.12, 0.26, 0, 0.6); }, 0.08, 0.03, 4).rotateY(-Math.PI / 2).rotateX(0.2).translate(-3.13, 4.12, 0.6), accent, 0.5);
  // Vingene: arm opp til håndleddet, fire fingre bakover og hinner med buet bakkant mellom dem
  for (const s of [1, -1]) {
    const P = (x, y, z) => new THREE.Vector3(x, y, s * z);
    const root = P(0.62, 3.3, 0.86), elbow = P(0.12, 3.76, 1.24), wrist = P(0.66, 4.25, 1.52), rear = P(-1.7, 3.16, 0.92);
    const tips = [P(-1.3, 4.4, 1.93), P(-2.15, 4.0, 1.95), P(-2.22, 3.54, 1.78), rear];
    const span = (o, p, q, dip) => {
      const nrm = p.clone().sub(o).cross(q.clone().sub(o)).normalize();
      sheet(b, Array.from({ length: 5 }, (_, k) => {
        const v = k / 4, bow = Math.sin(Math.PI * v);
        return Array.from({ length: 4 }, (_, i) => { const u = (i / 3) * (1 - dip * bow); return o.clone().addScaledVector(p.clone().sub(o), u * (1 - v)).addScaledVector(q.clone().sub(o), u * v).addScaledVector(nrm, 0.1 * bow * u).toArray(); });
      }), web);
    };
    span(wrist, tips[0], tips[1], 0.2);
    span(wrist, tips[1], tips[2], 0.2);
    span(elbow, tips[2], rear, 0.24);
    sheet(b, [[wrist.toArray(), elbow.toArray()], [tips[2].toArray(), tips[2].toArray()]], web);
    sheet(b, [[elbow.toArray(), root.toArray()], [rear.toArray(), rear.toArray()]], web);
    const bones = (pts) => hose(b, pts.map(([v, r]) => [...v.toArray(), r]), LIVERY, { n: 7, steps: 4, ref: new THREE.Vector3(0.3, 0.2, 1).normalize() });
    bones([[root, 0.2], [root.clone().lerp(elbow, 0.5), 0.17], [elbow, 0.12]]);
    bones([[elbow, 0.12], [elbow.clone().lerp(wrist, 0.5), 0.12], [wrist, 0.09]]);
    for (const tip of tips.slice(0, 3)) b.tube([wrist.toArray(), wrist.clone().lerp(tip, 0.5).toArray()], 0.05, shade, 5).tube([wrist.clone().lerp(tip, 0.5).toArray(), tip.toArray()], 0.034, shade, 5);
    spike(b, wrist.toArray(), [1.02, 4.44, s * 1.53], 0.09, bone, 6);
  }
  // Cockpiten på ryggen, og pigger fra nakken til halen
  ball(b, 0.8, glass, 0.1, 3.36, 0, 1.2, 0.6, 0.8, 14);
  b.tube([[1.0, 3.42, 0], [0.7, 3.74, 0], [0.1, 3.86, 0], [-0.5, 3.74, 0], [-0.86, 3.4, 0]], 0.06, shade, 6);
  for (const [x, y, h, lean] of [[2.0, 4.42, 0.24, 0.9], [1.72, 4.14, 0.3, 1.1], [1.64, 3.78, 0.32, 1.1], [1.42, 3.46, 0.34, 0.8], [0.5, 3.8, 0.28, 0.4], [0.05, 3.86, 0.3, 0.4], [-0.42, 3.76, 0.32, 0.4], [-1.0, 3.32, 0.42, 0.4], [-1.45, 3.26, 0.42, 0.4], [-1.9, 3.16, 0.38, 0.4], [-2.32, 3.08, 0.32, 0.4]]) {
    b.add(new THREE.ConeGeometry(0.2, h + 0.12, 4).scale(1.1, 1, 0.4).translate(0, h / 2, 0).rotateZ(lean).translate(x, y, 0), accent);
  }
  // Lys buk ned mellom forhjulene
  const chest = (x, y0, y1, w) => section({ x, b: y0, t: y1, w, wb: w * 0.7, wt: w, r: 0.12 });
  b.add(skin([chest(1.5, 1.86, 2.8, 0.76), chest(2.3, 1.94, 2.78, 0.74), chest(2.3, 1.98, 2.72, 0.7), chest(2.6, 2.06, 2.7, 0.62), chest(2.72, 2.18, 2.6, 0.5)]), belly, 0.4);
  headlights(b, 2.62, 2.46, 0.72, 0.28, 0.22);
  b.bevel(0.5, 0.24, 1.3, black, -2.6, 2.42, 0, 0.04);
  namePlate(b, 2.42, 0.78, 0.42);
}

// ---------- Tallerkenen ----------
const MINT = tinted(0x6fe04a, 0.45, 0), PINK = tinted(0xff7ad0, 0.45, 0), suit = tinted(0xdfe6ee, 0.3, 0.5);

// UFO på hjul: speilblank tallerken med lyskjede, romvesener under kuppelen og to rakettmotorer bak.
export function ufo(b, c) {
  const accent = tinted(c.accent, 0.3, 0.3), shade = tinted(c.dark, 0.3, 0.4), neon = tinted(0x12c8ec, 0.3, 0, 0.9);
  const bulbs = [tinted(0xffc414, 0.3, 0, 0.8), tinted(0xff2fa8, 0.3, 0, 0.8), neon];
  // Skiva er avlang, så den dekker alle fire hjulene. u: radius fra midten (1 = kanten)
  const N = 40, LX = 3.36, LZ = 1.94, round = (v) => Math.sign(v) * Math.abs(v) ** 0.9;
  const at = (a, u, y, ux = u) => new THREE.Vector3(round(Math.cos(a)) * LX * ux, y, round(Math.sin(a)) * LZ * u);
  const hoop = (u, y, ux) => Array.from({ length: N }, (_, k) => at((k / N) * Math.PI * 2, u, y, ux));
  const prof = [[0.34, 1.9, shade, 0.56], [0.48, 2.12, shade, 0.7], [0.58, 2.42, neon, 0.77], [0.61, 2.48, steel, 0.79], [0.94, 2.76, chrome], [0.99, 2.82, chrome], [0.99, 2.82, neon], [1, 2.92, neon], [1, 2.92, chrome], [0.94, 3.02, chrome], [0.94, 3.02, LIVERY], [0.8, 3.18, LIVERY], [0.62, 3.36, LIVERY], [0.45, 3.51, brass], [0.42, 3.6, brass], [0.42, 3.6, dark], [0.36, 3.6, dark], [0, 3.6]];
  surface(b, prof.map(([u, y, , ux]) => hoop(u, y, ux)), (i) => prof[i][2]);
  // Lyskjede rundt kanten og blanke ribber innover mot kuppelen
  for (let k = 0; k < 24; k++) { const p = at(((k + 0.5) / 24) * Math.PI * 2, 0.885, 3.1); ball(b, 0.1, bulbs[k % 3], p.x, p.y, p.z, 1, 0.9, 1, 7); }
  for (let k = 0; k < 8; k++) { const a = ((k + 0.5) / 8) * Math.PI * 2; b.tube([[0.8, 3.19], [0.62, 3.37], [0.46, 3.51]].map(([u, y]) => at(a, u, y).toArray()), 0.04, chrome, 5); }
  // Kuppelen: bare buer og gjenskinn, så man ser romvesenene inni og veien bakenfor
  const RX = 1.32, RZ = 0.8, RY = 1.04, Y0 = 3.6;
  const dome = (a, e) => [Math.cos(a) * Math.cos(e) * RX, Y0 + Math.sin(e) * RY, Math.sin(a) * Math.cos(e) * RZ];
  for (const a of [0.5, Math.PI / 2, Math.PI - 0.5]) b.tube(Array.from({ length: 11 }, (_, k) => dome(a, (k / 10) * Math.PI)), 0.032, chrome, 4);
  for (const [a0, a1, e0, e1] of [[0.45, 1.2, 0.74, 0.92], [3.6, 4.35, 0.74, 0.92]]) {
    // Måneformede: smale i endene
    sheet(b, Array.from({ length: 8 }, (_, k) => [0, 1].map((q) => dome(lerp(a0, a1, k / 7), e0 + (e1 - e0) * q * Math.sin(Math.PI * (0.06 + 0.88 * (k / 7)))))), tinted(0xffffff, 0.2, 0, 0.6));
  }
  b.cyl(0.13, 0.1, brass, 0, Y0 + RY + 0.02, 0, 'y', 10);
  ball(b, 0.09, bulbs[1], 0, Y0 + RY + 0.12, 0, 1, 1, 1, 8);
  // Kapteinen ved rattet
  const [x, y] = [0.4, Y0];
  b.cyl(0.2, 0.42, suit, x, y + 0.18, 0, 'y', 10, 0.13);
  ball(b, 0.34, MINT, x, y + 0.58, 0, 0.95, 0.88, 1.15, 14);
  ball(b, 0.2, MINT, x + 0.08, y + 0.4, 0, 1, 0.8, 1.05, 9);
  for (const s of [1, -1]) {
    b.add(new THREE.SphereGeometry(0.15, 10, 8).scale(0.6, 1.25, 0.9).rotateX(s * 0.45).rotateY(s * -0.5).translate(x + 0.26, y + 0.58, s * 0.17), pupil);
    ball(b, 0.035, white, x + 0.36, y + 0.67, s * 0.16, 1, 1, 1, 5);
    b.tube([[x - 0.02, y + 0.84, s * 0.12], [x - 0.06, y + 0.96, s * 0.24]], 0.02, MINT, 4);
    ball(b, 0.055, bulbs[0], x - 0.06, y + 0.98, s * 0.25, 1, 1, 1, 6);
    b.tube([[x, y + 0.3, s * 0.16], [x + 0.26, y + 0.2, s * 0.24], [x + 0.46, y + 0.26, s * 0.14]], 0.045, suit, 5);
  }
  b.add(new THREE.TorusGeometry(0.17, 0.03, 4, 12).rotateY(Math.PI / 2).rotateZ(0.5).translate(x + 0.48, y + 0.26, 0), accent);
  // Det lille enøyde vesenet i baksetet ser på den som kjører etter, og vinker
  const v = -0.56;
  ball(b, 0.27, PINK, v, y + 0.25, 0, 1, 1.15, 1.05, 12);
  ball(b, 0.15, white, v - 0.19, y + 0.36, 0, 0.7, 1, 1, 10);
  ball(b, 0.08, pupil, v - 0.28, y + 0.37, 0, 0.6, 1, 1, 8);
  b.add(new THREE.TorusGeometry(0.1, 0.018, 4, 8, Math.PI).rotateZ(Math.PI).rotateY(Math.PI / 2).translate(v - 0.265, y + 0.19, 0), pupil);
  for (const s of [1, -1]) spike(b, [v, y + 0.48, s * 0.12], [v + 0.02, y + 0.68, s * 0.2], 0.06, PINK, 6);
  b.tube([[v - 0.04, y + 0.24, 0.24], [v - 0.12, y + 0.4, 0.4], [v - 0.12, y + 0.58, 0.42]], 0.045, PINK, 5).tube([[v - 0.04, y + 0.2, -0.24], [v - 0.16, y + 0.06, -0.34]], 0.045, PINK, 5);
  ball(b, 0.075, PINK, v - 0.12, y + 0.62, 0.42, 1, 1, 1, 7);
  // Rakettmotorer og finner bak
  for (const s of [1, -1]) {
    hose(b, [[-1.5, 3.2, s * 1.12, 0.1], [-1.8, 3.26, s * 1.12, 0.25], [-2.3, 3.28, s * 1.12, 0.3], [-2.86, 3.26, s * 1.12, 0.25]].reverse(), LIVERY, { n: 12, steps: 9 });
    b.cyl(0.3, 0.16, chrome, -2.92, 3.26, s * 1.12, 'x', 14, 0.25).cyl(0.23, 0.04, neon, -3.0, 3.26, s * 1.12, 'x', 12).cyl(0.11, 0.05, white, -3.02, 3.26, s * 1.12, 'x', 10);
    b.add(plate((p) => { p.moveTo(-1.75, 3.45); p.quadraticCurveTo(-2.3, 3.9, -3.05, 4.5); p.quadraticCurveTo(-2.98, 3.9, -2.78, 3.42); }, 0.06, 0.03, 5).translate(0, 0, s * 1.12), LIVERY, 0.5);
    ball(b, 0.09, bulbs[1], -3.05, 4.5, s * 1.12, 1, 1, 1, 8);
    // Frontlykter under kanten
    b.cyl(0.3, 0.2, chrome, 2.7, 2.5, s * 0.62, 'x', 14, 0.32).cyl(0.25, 0.04, lamp, 2.82, 2.5, s * 0.62, 'x', 14);
  }
  b.tube(Array.from({ length: 7 }, (_, k) => { const a = lerp(-0.9, 0.9, k / 6); return [2.68 - 0.12 * Math.abs(a), 2.5 - Math.cos(a) * 0.38, Math.sin(a) * 0.5]; }), 0.05, neon, 6); // smilet mellom lyktene
  b.bevel(0.5, 0.3, 1.9, black, -2.7, 2.42, 0, 0.04);
  namePlate(b, 2.44, 0.95, 0.46);
}
