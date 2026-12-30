// Bosstruckene fra Høstskogen, Stranda og Ørkenen: elg, krabbe og skorpion. Samme regler som i truckbosses.js: spillerfargen er
// hovedlakken, og alt som er høyt (gevir, klør, hale), er smalt eller ligger på kant sett fra spillkameraet.
import * as THREE from 'three';
import {
  LIVERY, black, steel, chrome, glass, lamp, tinted, lerp, skin, section, sweep, plate,
  along, spike, ball, rod, shell, cabin, headlights, namePlate,
} from './truckparts.js';

const white = tinted(0xf6f4ec, 0.35, 0.05), bone = tinted(0xf1e8cf, 0.4, 0.05), pupil = tinted(0x08080a, 0.12, 0.3), gum = tinted(0x6b1420, 0.6, 0);
const red = tinted(0xe5281e, 0.45, 0), yellow = tinted(0xffc928, 0.4, 0), leaf = tinted(0x3fa535, 0.7, 0), bark = tinted(0x5b3b22, 0.9, 0), wood = tinted(0xe2b679, 0.75, 0), ring = tinted(0xb98448, 0.8, 0);
const paint = (c) => tinted(c.body, 0.26, 0.3), shade = (c) => tinted(c.dark, 0.32, 0.3);
const vec = (p) => new THREE.Vector3(...p);

// Øye som ser framover og litt ut til siden (yaw), med øyelokk over bakre og øvre del. droop: hvor langt lokket henger ned foran.
function eye(b, x, y, z, r, yaw, lid, droop, iris = white) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  ball(b, r, iris, x, y, z, 1, 1, 1, 12);
  ball(b, r * 0.62, pupil, x + cy * r * 0.5, y, z + sy * r * 0.5, 1, 1.12, 1, 9);
  ball(b, r * 0.17, white, x + cy * r * 1.02, y + r * 0.3, z + sy * r * 1.02 + r * 0.16, 1, 1, 1, 5);
  b.add(new THREE.SphereGeometry(r * 1.14, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).rotateZ(droop).rotateY(-yaw).translate(x, y, z), lid);
}

// Setter en form tegnet i xy-planet på plass: y langs length, x så langt som mulig langs across.
function stand(at, length, across) {
  const y = vec(length).normalize(), x = vec(across);
  x.addScaledVector(y, -x.dot(y)).normalize();
  return new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(...at);
}

// ---------- Geviret ----------
// Skuffeformet gevir. Skuffene heller framover, så de ligger på kant sett bakfra og vender flaten mot den som møter elgen.
// Gir punktet midt på skuffa.
function antler(b, s) {
  const mat = tinted(0xc98f4e, 0.55, 0.05), tip = tinted(0xfff0d0, 0.4, 0.05), face = new THREE.Vector3(Math.cos(0.42), -Math.sin(0.42), 0);
  // Midtlinja ut fra pannen: x, y, z, halv bredde og halv tykkelse
  const line = [[1.76, 3.78, 0.22, 0.15, 0.15], [1.72, 3.93, 0.56, 0.13, 0.13], [1.66, 3.99, 0.86, 0.22, 0.11], [1.56, 4.06, 1.1, 0.54, 0.08], [1.46, 4.18, 1.36, 0.74, 0.07], [1.38, 4.34, 1.55, 0.68, 0.055], [1.34, 4.44, 1.63, 0.46, 0.03]];
  const rows = line.map(([x, y, z, half, th], i) => {
    const p = line[Math.max(0, i - 1)], q = line[Math.min(line.length - 1, i + 1)], dir = new THREE.Vector3(q[0] - p[0], q[1] - p[1], (q[2] - p[2]) * s).normalize();
    const chord = face.clone().addScaledVector(dir, -face.dot(dir)).normalize(), up = chord.clone().cross(dir);
    return { at: (e, h = 0) => new THREE.Vector3(x, y, z * s).addScaledVector(chord, e * half).addScaledVector(up, h * th), up };
  });
  b.add(skin(rows.map(({ at }) => Array.from({ length: 10 }, (_, k) => { const a = (k / 10) * Math.PI * 2; return at(Math.sin(a), -Math.cos(a)).toArray(); }))), mat, 0.9);
  // Takkene: ring, plass på kanten (-1 bak, 1 foran), og hvor spissen peker [x, y, z]
  for (const [i, e, x, y, z] of [[1, 0.6, 0.46, 0.24, 0.1], [3, 0.9, 0.56, 0.2, 0.06], [4, 0.95, 0.5, 0.36, 0.14], [5, 0.92, 0.3, 0.42, 0.2], [6, 0.7, 0.12, 0.4, 0.22], [6, 0, -0.04, 0.36, 0.22], [6, -0.7, -0.22, 0.32, 0.2], [5, -0.94, -0.42, 0.3, 0.16], [4, -0.94, -0.42, 0.16, 0.06]]) {
    const from = rows[i].at(e * 0.86), mid = from.clone().add(new THREE.Vector3(x * 0.62, y * 0.42, z * 0.62 * s)), to = from.clone().add(new THREE.Vector3(x, y, z * s));
    b.add(rod(from.toArray(), mid.toArray(), 0.095, 0.075, 6, 0.03), mat);
    spike(b, mid.toArray(), to.toArray(), 0.078, tip, 6);
  }
  return rows[4].at(-0.1, -1).toArray();
}

// Tømmerstokk langs x eller z, med årringer i endene.
function log(b, x, y, z, r, len, axis) {
  b.cyl(r, len, bark, x, y, z, axis, 11);
  for (const s of [1, -1]) for (const [k, size, mat] of [[1, 0.84, wood], [2, 0.46, ring], [3, 0.24, wood]]) {
    const g = new THREE.CircleGeometry(r * size, 11).rotateY(axis === 'x' ? (s * Math.PI) / 2 : s > 0 ? 0 : Math.PI), d = s * (len / 2 + k * 0.008);
    b.add(axis === 'x' ? g.translate(x + d, y, z) : g.translate(x, y, z + d), mat);
  }
}

// Elg med gevir, våt mule og en bjørkekvist i munnen. Fuglen har bygget reir i geviret, og veden ligger på ryggen.
export function moose(b, c) {
  const soft = tinted(0xe2bd92, 0.65, 0), mane = tinted(c.dark, 0.85, 0.05);
  const top = along([[-2.85, 3.06], [-2.0, 3.24], [-0.6, 3.34], [0.5, 3.6], [1.1, 3.62], [1.7, 3.4]]);
  const half = along([[-2.85, 0.98], [-2.2, 1.26], [-0.6, 1.4], [0.7, 1.4], [1.7, 0.96]]);
  shell(b, -2.82, 1.78, (x) => { const w = half(x); return { t: top(x) - 0.1, w, wb: w * 0.97, wt: w * 0.74, b: lerp(2.2, 1.8, (x + 2.8) / 0.6), r: 0.22, c: 0.12 }; });
  // Hodet: lang snute med hengende overleppe
  const head = (x, y0, y1, w) => ({ x, b: y0, t: y1, w, wb: w * 0.8, wt: w * 0.68, r: Math.min(0.2, w * 0.32), c: 0.07 });
  const mouth = (x, y0, y1, w) => ({ x, b: y0, t: y1, w, wb: w * 0.96, wt: w * 0.76, r: w * 0.36, c: 0.07 });
  b.add(skin([head(1.2, 2.5, 3.66, 0.86), head(1.58, 2.66, 3.9, 0.64), head(1.94, 2.74, 3.9, 0.56), head(2.3, 2.7, 3.7, 0.45), head(2.72, 2.6, 3.42, 0.38)].map(section)), LIVERY, 0.9);
  b.add(skin([mouth(2.6, 2.6, 3.47, 0.38), mouth(2.84, 2.44, 3.38, 0.43), mouth(3.08, 2.24, 3.3, 0.51), mouth(3.3, 2.12, 3.18, 0.55), mouth(3.48, 2.12, 3.04, 0.52), mouth(3.59, 2.2, 2.9, 0.43), mouth(3.64, 2.34, 2.74, 0.26)].map(section)), soft, 0.9);
  b.add(skin([head(2.0, 2.5, 2.86, 0.42), head(2.7, 2.28, 2.66, 0.36), head(3.3, 2.0, 2.3, 0.36), head(3.44, 2.06, 2.24, 0.26)].map(section)), shade(c), 0.9); // underkjeven
  b.add(sweep([[2.86, 2.36, 0.2, 0.15], [2.88, 2.1, 0.19, 0.15], [2.94, 1.82, 0.13, 0.12], [3.0, 1.56, 0.02, 0.02]], 7), mane, 0.9); // skjegget under haka
  for (const s of [1, -1]) {
    ball(b, 0.13, pupil, 3.49, 2.82, s * 0.33, 0.9, 1.25, 0.75, 8);
    b.tube([[3.61, 2.4, 0], [3.58, 2.38, s * 0.32], [3.46, 2.36, s * 0.51], [3.28, 2.4, s * 0.55], [3.06, 2.54, s * 0.52]], 0.028, gum, 4); // munnen
    eye(b, 2.16, 3.56, s * 0.43, 0.2, s * 0.55, paint(c), 0.3);
    // Ørene står rett ut under geviret
    b.add(sweep([[0, 0, 0.1, 0.09], [0, 0.26, 0.21, 0.1], [0, 0.54, 0.17, 0.07], [0, 0.86, 0.01, 0.01]], 7).applyMatrix4(stand([1.5, 3.62, s * 0.46], [-0.3, -0.04, s], [0.5, 1, 0])), paint(c), 0.9);
    b.add(sweep([[0, 0.1, 0.03, 0.03], [0, 0.3, 0.13, 0.04], [0, 0.5, 0.1, 0.03], [0, 0.72, 0.01, 0.01]], 6).applyMatrix4(stand([1.58, 3.64, s * 0.46], [-0.3, -0.04, s], [0.5, 1, 0])), soft, 0.9);
  }
  // Bjørkekvist i munnviken
  b.tube([[3.2, 2.36, 0.4], [3.24, 2.42, 0.86], [3.24, 2.54, 1.2]], 0.026, white, 4);
  for (const [x, y, z, dx, dy, dz] of [[3.12, 2.4, 0.66, 0.2, 0.18, 0.06], [3.16, 2.41, 0.76, -0.2, 0.1, 0.12], [3.21, 2.46, 0.98, 0.18, 0.2, 0.1], [3.22, 2.5, 1.08, -0.18, 0.06, 0.16], [3.24, 2.54, 1.18, 0.05, 0.16, 0.24]]) {
    const L = Math.hypot(dx, dy, dz);
    b.add(new THREE.SphereGeometry(0.5, 6, 4).scale(0.62, 1, 0.16).translate(0, 0.5, 0).scale(L, L, L).applyMatrix4(stand([x, y, z], [dx, dy, dz], [0.4, 1, -0.6])), leaf);
  }
  // Manke over nakken og manken
  for (let k = 0; k < 7; k++) {
    const x = 1.5 - k * 0.2;
    b.add(new THREE.ConeGeometry(0.19, 0.5, 5).scale(1, 1, 0.8).rotateZ(0.85).translate(x - 0.06, (k < 2 ? 3.84 - k * 0.06 : top(x)) + 0.14, (k % 2 ? 0.09 : -0.09)), mane);
  }
  // Geviret, med reir og fugl på høyre side og en lykt som henger på venstre
  const nest = antler(b, 1);
  antler(b, -1);
  const [nx, ny, nz] = nest;
  b.add(new THREE.TorusGeometry(0.17, 0.075, 5, 10).rotateX(Math.PI / 2).translate(nx, ny + 0.05, nz - 0.08), bark);
  ball(b, 0.14, tinted(0x6a6f78, 0.8, 0), nx - 0.02, ny + 0.16, nz - 0.08, 1.2, 0.95, 0.95, 8);
  ball(b, 0.115, tinted(0xff5a2a, 0.7, 0), nx + 0.07, ny + 0.15, nz - 0.08, 1, 0.95, 0.95, 7);
  ball(b, 0.1, tinted(0x2b2f38, 0.7, 0), nx + 0.09, ny + 0.29, nz - 0.08, 1, 1, 1, 8);
  spike(b, [nx + 0.17, ny + 0.29, nz - 0.08], [nx + 0.29, ny + 0.27, nz - 0.08], 0.035, yellow, 5);
  // Vinduer over ryggen
  cabin(b, { y: 3.2, xf: 0.34, xr: -1.78, w: 1.08, r: 0.2 }, { y: 3.74, xf: 0.12, xr: -1.6, w: 0.92, r: 0.2 }, { y: 3.9, xf: -0.06, xr: -1.46, w: 0.74, r: 0.2 }, { pillars: [0.36, 0.68] });
  // Vedstabelen
  for (const [z, y] of [[-0.54, 3.36], [-0.18, 3.38], [0.18, 3.38], [0.54, 3.36], [-0.36, 3.67], [0, 3.68], [0.36, 3.67]]) log(b, -2.34 + (Math.round(z * 50) % 3) * 0.02, y, z, 0.175, 0.86, 'x');
  for (const s of [1, -1]) b.tube([[-2.34, 3.1, s * 0.86], [-2.34, 3.5, s * 0.78], [-2.34, 3.9, s * 0.38], [-2.34, 3.9, 0]], 0.035, red, 4);
  // Fareskiltet for elg på baken
  const sign = (r) => (p) => { for (let k = 0; k < 3; k++) { const a = Math.PI / 2 + (k * Math.PI * 2) / 3; p[k ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } };
  const back = (g, x, y) => g.rotateY(-Math.PI / 2).translate(x, y, 0);
  b.add(back(plate(sign(0.42), 0.05, 0.04, 1), -2.98, 3.0), red, 0.5).add(back(plate(sign(0.29), 0.02, 0.01, 1), -3.05, 3.0), white, 0.5);
  b.add(back(plate((p) => {
    p.moveTo(-0.13, -0.09); p.lineTo(-0.12, 0.05); p.lineTo(0.02, 0.08); p.lineTo(0.04, 0.13); p.lineTo(0.0, 0.2); p.lineTo(0.06, 0.15); p.lineTo(0.12, 0.2); p.lineTo(0.09, 0.12);
    p.lineTo(0.15, 0.06); p.lineTo(0.07, 0.03); p.lineTo(0.05, -0.09); p.lineTo(0.02, -0.09); p.lineTo(0.0, -0.01); p.lineTo(-0.08, -0.01); p.lineTo(-0.1, -0.09);
  }, 0.02, 0.004, 1), -3.07, 2.97), pupil, 0.5);
  b.bevel(0.5, 0.24, 1.3, black, -2.6, 2.42, 0, 0.04);
  namePlate(b, 2.42, 0.72, 0.4);
  // Støtfangeren er en tømmerstokk med lykter på
  log(b, 2.52, 1.84, 0, 0.23, 2.5, 'z');
  for (const s of [1, -1]) {
    b.tube([[2.4, 1.6, s * 0.5], [2.78, 1.84, s * 0.5], [2.4, 2.08, s * 0.5]], 0.05, steel, 5);
    b.cyl(0.24, 0.2, chrome, 2.6, 2.27, s * 0.94, 'x', 14, 0.27).cyl(0.22, 0.04, lamp, 2.71, 2.27, s * 0.94, 'x', 12);
  }
}

// ---------- Klypa ----------
// Klo med to fingre og tenner, tegnet stående i xy-planet (åpningen opp) og satt på plass med stand().
function claw(b, m, size, mat, tip, { palm, fingers, teeth }) {
  const put = (g) => g.scale(size, size, size).applyMatrix4(m);
  b.add(put(sweep(palm, 10)), mat, 0.9);
  for (const f of fingers) {
    b.add(put(sweep(f.slice(0, -1), 7)), mat, 0.9);
    b.add(put(sweep(f.slice(-2), 7)), tip, 0.9);
  }
  for (const [x, y, dx, dy] of teeth) b.add(put(rod([x, y, 0], [x + dx, y + dy, 0], 0.065, 0.004, 5)), white);
}
const CRAB_CLAW = {
  palm: [[0, -0.06, 0.13, 0.13], [0.0, 0.08, 0.34, 0.27], [-0.02, 0.34, 0.52, 0.4], [0, 0.6, 0.52, 0.38], [0.02, 0.78, 0.34, 0.28]],
  fingers: [
    [[-0.2, 0.56, 0.3, 0.3], [-0.46, 0.92, 0.3, 0.27], [-0.5, 1.24, 0.24, 0.22], [-0.34, 1.52, 0.15, 0.15], [-0.04, 1.74, 0.012, 0.012]],
    [[0.24, 0.58, 0.25, 0.27], [0.5, 0.88, 0.23, 0.22], [0.56, 1.16, 0.18, 0.18], [0.44, 1.42, 0.12, 0.12], [0.16, 1.62, 0.012, 0.012]],
  ],
  teeth: [[-0.24, 0.98, 0.17, 0.05], [-0.3, 1.2, 0.18, 0.02], [0.34, 0.98, -0.16, 0.05], [0.42, 1.18, -0.16, 0.02]],
};

// Bein i tre ledd fra kroppen, over kneet og ned.
function leg(b, pts, r, mat, tip) {
  const [p, q, k, end] = pts;
  b.add(rod(p, q, r, r * 1.05, 7, 0.05), mat);
  ball(b, r * 1.12, mat, ...q, 1, 1, 1, 7);
  b.add(rod(q, k, r, r * 0.7, 7, 0.04), mat);
  spike(b, k, end, r * 0.72, tip, 6);
}

function starfish(b, m, r, mat) {
  b.add(plate((p) => { for (let k = 0; k < 10; k++) { const a = (k * Math.PI) / 5, q = k % 2 ? r * 0.45 : r; p[k ? 'lineTo' : 'moveTo'](Math.sin(a) * q, Math.cos(a) * q); } }, 0.05, 0.04, 1).applyMatrix4(m), mat, 0.5);
}

// Krabbe med bredt skall, øyne på stilk og to store klør. Med på turen: badeball, bøtte og spade.
export function crab(b, c) {
  const accent = tinted(c.accent, 0.4, 0.15);
  // Understellet er lakkert lyst (truckpaint.js), og ansiktet står foran det
  shell(b, -2.72, 2.2, (x) => ({ t: 2.9, w: lerp(1.36, 1.16, (x - 1.2) / 1), wb: 1.26, r: 0.16 }));
  const face = (x, w, y0, i = 0) => ({ x, b: y0 + i, t: 2.92 - i, w: w - i, wb: w * 0.86 - i, r: 0.14 });
  b.add(skin([face(1.7, 1.02, 1.98), face(2.22, 1.0, 2.0), face(2.4, 0.94, 2.06), face(2.48, 0.94, 2.06, 0.08)].map(section)), tinted(0xffe9cf, 0.5, 0), 0.7);
  // Skallet: bred kuppel med skarp kant
  const N = 14, wide = along([[-2.95, 0.5], [-2.7, 0.98], [-2.2, 1.38], [-1.2, 1.7], [0.4, 1.86], [1.4, 1.76], [2.1, 1.44], [2.5, 1.02], [2.7, 0.56]]);
  const high = along([[-2.95, 0.02], [-2.75, 0.2], [-2.0, 0.56], [-0.8, 0.8], [0.5, 0.84], [1.6, 0.66], [2.4, 0.3], [2.7, 0.02]]);
  const dome = (x) => {
    const w = wide(x), h = high(x);
    return [[x, 2.8, 0], [x, 2.84, w * 0.94], ...Array.from({ length: N + 1 }, (_, k) => { const z = Math.cos((k / N) * Math.PI) * w; return [x, 2.96 + h * (1 - (z / w) ** 2) ** 0.62, z]; }), [x, 2.84, -w * 0.94]];
  };
  b.add(skin([-2.95, -2.8, -2.5, -2.1, -1.6, -1.0, -0.4, 0.3, 0.9, 1.4, 1.8, 2.15, 2.45, 2.62, 2.7].map(dome)), LIVERY, 0.75);
  // Takker langs forkanten
  for (const s of [1, -1]) for (const [x, r] of [[2.44, 0.12], [2.14, 0.15], [1.8, 0.16], [1.4, 0.17], [0.96, 0.17]]) {
    const z = wide(x), out = Math.max(0, wide(x - 0.2) - wide(x + 0.2)) * 1.4;
    spike(b, [x - 0.04, 2.93, s * (z - 0.1)], [x + 0.1 + out * 0.5, 2.98, s * Math.min(1.94, z + 0.26 - out * 0.1)], r, bone, 5);
  }
  // Cockpit av glass midt på skallet
  ball(b, 0.86, glass, 0.62, 3.66, 0, 1.08, 0.62, 0.94, 16);
  b.tube([[1.53, 3.74, 0], [1.2, 4.08, 0], [0.62, 4.2, 0], [0.04, 4.08, 0], [-0.28, 3.74, 0]], 0.05, shade(c));
  // Øyne på stilk, og en blomst til pynt
  for (const s of [1, -1]) {
    b.tube([[2.06, 3.2, s * 0.4], [2.2, 3.62, s * 0.45], [2.28, 4.04, s * 0.47]], 0.095, paint(c), 8);
    eye(b, 2.32, 4.25, s * 0.48, 0.3, s * 0.2, paint(c), 0.62);
  }
  for (let k = 0; k < 5; k++) { const a = (k * Math.PI * 2) / 5; ball(b, 0.13, tinted(0xff62b0, 0.6, 0), 2.36, 3.7 + Math.cos(a) * 0.15, 0.48 + Math.sin(a) * 0.15, 0.5, 1, 1, 6); }
  ball(b, 0.085, yellow, 2.43, 3.7, 0.48, 0.8, 1, 1, 6);
  // Munnen: bredt glis med to tenner
  const front = (g, x, y) => g.rotateY(Math.PI / 2).translate(x, y, 0);
  b.add(front(plate((p) => { p.moveTo(-0.66, 0.16); p.quadraticCurveTo(0, 0.02, 0.66, 0.16); p.quadraticCurveTo(0.46, -0.34, 0, -0.36); p.quadraticCurveTo(-0.46, -0.34, -0.66, 0.16); }, 0.04, 0.02, 7), 2.48, 2.56), gum, 0.5);
  for (const s of [1, -1]) b.box(0.07, 0.15, 0.17, white, 2.51, 2.57, s * 0.13);
  b.add(front(plate((p) => { p.moveTo(-0.3, -0.24); p.quadraticCurveTo(0, -0.12, 0.3, -0.24); p.quadraticCurveTo(0, -0.38, -0.3, -0.24); }, 0.03, 0.01, 6), 2.52, 2.56), tinted(0xff6f7d, 0.5, 0), 0.5);
  headlights(b, 2.42, 2.1, 0.68, 0.36, 0.18);
  for (const s of [1, -1]) {
    // Armene og klørne. Den høyre er størst.
    const size = s > 0 ? 0.92 : 0.78, wrist = [2.68, 2.78, s * 1.38];
    const elbow = [2.3, 2.6, s * 1.64];
    b.add(rod([1.7, 2.66, s * 1.0], elbow, 0.2, 0.22, 8, 0.05), paint(c));
    ball(b, 0.26, paint(c), ...elbow, 1, 1, 1, 9);
    b.add(rod(elbow, wrist, 0.2, 0.16, 8, 0.05), paint(c));
    claw(b, stand(wrist, [0.2, 1, s * 0.02], [0.5, 0, -s]), size, paint(c), bone, CRAB_CLAW);
    // Beina
    leg(b, [[0.5, 2.78, s * 1.3], [0.62, 3.0, s * 1.8], [0.2, 2.3, s * 1.84], [0.16, 1.72, s * 1.7]], 0.12, paint(c), bone);
    leg(b, [[-0.5, 2.78, s * 1.3], [-0.62, 3.0, s * 1.8], [-0.2, 2.3, s * 1.84], [-0.16, 1.72, s * 1.7]], 0.12, paint(c), bone);
    leg(b, [[-2.2, 2.8, s * 1.0], [-2.7, 2.98, s * 1.56], [-3.02, 2.4, s * 1.66], [-3.06, 1.86, s * 1.5]], 0.12, paint(c), bone);
  }
  // Sjøstjerner på skallet
  starfish(b, stand([-0.35, 3.5, 1.22], [-0.3, 0.7, -0.6], [1, 0.1, 0]), 0.32, tinted(0xff8a2a, 0.7, 0));
  starfish(b, stand([-0.75, 3.52, -1.2], [0.5, 0.6, 0.6], [1, -0.2, -0.3]), 0.24, tinted(0xff7ab8, 0.7, 0));
  // Badeballen, og bøtta med spade
  const R = 0.46, bx = -1.86, by = 3.78, bz = 0.66;
  for (let k = 0; k < 6; k++) b.add(new THREE.SphereGeometry(R, 3, 8, (k * Math.PI) / 3, Math.PI / 3).rotateX(0.5).rotateZ(-0.4).translate(bx, by, bz), [red, white, yellow, white, tinted(0x2a8fe0, 0.4, 0), white][k]);
  b.add(new THREE.CylinderGeometry(0.33, 0.24, 0.5, 12).translate(-1.86, 3.6, -0.66), accent).cyl(0.29, 0.03, tinted(0xe8c47a, 0.95, 0), -1.86, 3.86, -0.66, 'y', 12);
  b.add(new THREE.TorusGeometry(0.31, 0.025, 4, 10, Math.PI).rotateX(-0.9).translate(-1.86, 3.84, -0.66), white);
  b.tube([[-1.84, 3.8, -0.6], [-1.98, 4.3, -0.46]], 0.035, red, 5).tube([[-1.98, 4.3, -0.6], [-1.98, 4.3, -0.32]], 0.04, red, 5);
  b.bevel(0.5, 0.24, 1.3, black, -2.6, 2.42, 0, 0.04);
  namePlate(b, 2.42, 0.72, 0.4);
}

// ---------- Brodden ----------
const SCORPION_CLAW = {
  palm: [[0, -0.06, 0.11, 0.11], [0.0, 0.14, 0.26, 0.22], [0, 0.42, 0.33, 0.27], [0.02, 0.7, 0.22, 0.19]],
  fingers: [
    [[-0.1, 0.58, 0.17, 0.17], [-0.24, 0.92, 0.13, 0.13], [-0.25, 1.24, 0.1, 0.1], [-0.08, 1.56, 0.01, 0.01]],
    [[0.14, 0.58, 0.14, 0.15], [0.3, 0.88, 0.11, 0.11], [0.31, 1.16, 0.085, 0.085], [0.12, 1.46, 0.01, 0.01]],
  ],
  teeth: [[-0.14, 0.94, 0.13, 0.02], [-0.16, 1.14, 0.12, 0], [0.2, 0.94, -0.12, 0.02]],
};

// Liten kaktus i potte
function cactus(b, x, y, z, s) {
  const green = tinted(0x2f9e4f, 0.7, 0);
  b.add(new THREE.CylinderGeometry(0.2, 0.15, 0.26, 10).translate(x, y + 0.13, z), tinted(0xc8643a, 0.8, 0)).cyl(0.23, 0.07, tinted(0xc8643a, 0.8, 0), x, y + 0.27, z, 'y', 10);
  b.add(sweep([[x, y + 0.26, 0.13, 0.13, z], [x, y + 0.5, 0.15, 0.15, z], [x, y + 0.78, 0.13, 0.13, z], [x, y + 0.9, 0.05, 0.05, z]], 8), green, 0.5);
  b.tube([[x, y + 0.5, z], [x, y + 0.52, z + s * 0.25], [x, y + 0.72, z + s * 0.26]], 0.065, green, 6);
  ball(b, 0.085, tinted(0xff4fa8, 0.6, 0), x, y + 0.93, z, 1, 0.8, 1, 6);
}

// Skorpion med leddet panser, to klør og halen buet fram over taket. Brodden lyser.
export function scorpion(b, c) {
  const poison = tinted(0x7dff1a, 0.15, 0, 0.45);
  shell(b, -2.75, 1.9, (x) => ({ t: 2.86, w: lerp(1.36, 1.1, (x - 1.1) / 0.8), wb: 1.28, r: 0.12 }));
  // Panseret: ledd som ligger utenpå hverandre bakover
  const arch = (x, w, y) => [[x, 2.7, 0], [x, 2.72, w], ...Array.from({ length: 9 }, (_, k) => { const a = (k / 8) * Math.PI; return [x, 2.84 + (y - 2.84) * Math.sin(a) ** 0.7, Math.cos(a) * w]; }), [x, 2.72, -w]];
  const rings = [], width = along([[-2.85, 0.84], [-1.8, 1.36], [0.4, 1.5], [1.3, 1.36], [2.3, 0.9]]), ridge = along([[-2.85, 3.14], [-1.8, 3.34], [0.2, 3.42], [1.3, 3.34], [2.3, 3.06]]);
  const joints = [2.3, 1.62, 0.6, -0.1, -0.76, -1.4, -2.02, -2.8];
  for (let k = joints.length - 1; k > 0; k--) rings.push(arch(joints[k], width(joints[k]) + 0.05, ridge(joints[k]) + 0.07), arch(joints[k - 1] - 0.03, width(joints[k - 1]) - 0.05, ridge(joints[k - 1]) - 0.03));
  b.add(skin(rings), LIVERY, 0.45);
  // Hodet med sinte øyne, bryn og kjever
  const head = (x, y0, y1, w, r = 0.14) => ({ x, b: y0, t: y1, w, wb: w * 0.86, wt: w * 0.76, r, c: 0.06 });
  b.add(skin([head(1.7, 2.1, 3.2, 1.0), head(2.3, 2.12, 3.14, 0.92), head(2.62, 2.2, 2.96, 0.76), head(2.72, 2.3, 2.8, 0.62)].map(section)), LIVERY, 0.8);
  for (const s of [1, -1]) {
    eye(b, 2.46, 3.12, s * 0.42, 0.27, s * 0.3, shade(c), 0.42, tinted(0xffe37a, 0.25, 0, 0.3));
    b.add(new THREE.BoxGeometry(0.38, 0.12, 0.48).rotateX(-s * 0.4).rotateY(-s * 0.3).translate(2.54, 3.36, s * 0.44), shade(c));
    for (const [x, z, r] of [[2.3, 0.86, 0.09], [2.12, 0.94, 0.075]]) ball(b, r, tinted(0xffe37a, 0.25, 0, 0.3), x, 2.98, s * z, 1, 1, 0.7, 6);
    // Kjevene med hoggtenner
    b.add(sweep([[2.6, 2.44, 0.2, 0.2, s * 0.26], [2.84, 2.4, 0.19, 0.19, s * 0.25], [3.02, 2.28, 0.12, 0.12, s * 0.21]], 8), shade(c), 0.9);
    spike(b, [3.0, 2.3, s * 0.2], [3.12, 1.98, s * 0.12], 0.1, bone, 6);
  }
  headlights(b, 2.68, 2.36, 0.66, 0.26, 0.2);
  // Vinduer
  cabin(b, { y: 3.26, xf: 1.26, xr: -0.72, w: 1.06, r: 0.2 }, { y: 3.66, xf: 1.0, xr: -0.56, w: 0.9, r: 0.2 }, { y: 3.8, xf: 0.8, xr: -0.44, w: 0.72, r: 0.2 }, { pillars: [0.5] });
  for (const s of [1, -1]) {
    // Klørne: slanke og løftet framover
    const wrist = [2.62, 2.78, s * 1.52];
    b.add(rod([1.8, 2.56, s * 0.94], [2.2, 2.66, s * 1.7], 0.15, 0.17, 8, 0.05), LIVERY);
    ball(b, 0.2, LIVERY, 2.2, 2.66, s * 1.7, 1, 1, 1, 8);
    b.add(rod([2.2, 2.66, s * 1.7], wrist, 0.17, 0.12, 8, 0.05), LIVERY);
    claw(b, stand(wrist, [0.24, 1, 0], [0.3, 0, -s]), 1.0, LIVERY, black, SCORPION_CLAW);
    // Fire bein på hver side: to over hjulene og to ned mellom dem
    for (const [x, kx, ex] of [[0.95, 1.5, 0.42], [0.35, 0.44, 0.12], [-0.35, -0.44, -0.12], [-0.95, -1.5, -0.42]]) {
      leg(b, [[x, 2.82, s * 1.2], [kx, Math.abs(kx) > 1 ? 3.16 : 3.02, s * 1.76], [ex, 2.36, s * 1.82], [ex * 0.8, 1.8, s * 1.7]], 0.1, paint(c), black);
    }
  }
  // Halen: leddene blir mindre mot giftblæra
  const curve = new THREE.CatmullRomCurve3([[-2.45, 3.0], [-3.0, 3.4], [-3.06, 3.94], [-2.66, 4.4], [-1.96, 4.54], [-1.3, 4.44]].map(([x, y]) => new THREE.Vector3(x, y, 0))), T = 7;
  for (let k = 0; k < T; k++) {
    const p = curve.getPoint((k + 0.5) / T), t = curve.getTangent((k + 0.5) / T), r = lerp(0.36, 0.2, k / (T - 1)), turn = Math.atan2(t.y, t.x);
    const seg = sweep([[-0.3, 0, r * 0.62], [-0.2, 0, r * 0.9], [0.1, 0, r], [0.24, 0, r * 0.86], [0.3, 0, r * 0.6]], 9);
    b.add(seg.rotateZ(turn).translate(p.x, p.y, 0), paint(c), 0.6);
    if (k > 1) for (const s of [1, -1]) spike(b, [p.x - t.y * r * 0.8 + t.x * 0.1, p.y + t.x * r * 0.8 + t.y * 0.1, s * r * 0.4], [p.x - t.y * r * 1.4 + t.x * 0.2, p.y + t.x * r * 1.4 + t.y * 0.2, s * r * 0.5], 0.06, bone, 4);
  }
  ball(b, 0.3, poison, -0.92, 4.34, 0, 1.25, 1, 1, 12);
  b.add(sweep([[-0.7, 4.3, 0.2, 0.2], [-0.38, 4.22, 0.12, 0.12], [-0.16, 4.0, 0.06, 0.06], [-0.12, 3.86, 0.008, 0.008]], 8), black, 0.9);
  for (const s of [1, -1]) cactus(b, -2.1, 3.24, s * 0.72, s);
  b.bevel(0.5, 0.24, 1.3, black, -2.6, 2.42, 0, 0.04);
  namePlate(b, 2.42, 0.72, 0.4);
}
