// Byggeklossene til truckene: finish, plass i lakkbildet, Builder (samler alt til én geometri) og delene som går igjen
// (skall, kupé, skjermer, understell, lykter). Karosseriene står i truckgeo.js, truckfigures.js og truckbosses.js.
import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { kernels } from '../sim/kernels.js';

export const WHEEL_X = 1.55, WHEEL_Y = 1.18, WHEEL_Z = 1.62;
export const WHEEL_R = 1.2;

// Finish: [farge, ruhet, metall, glød]. Negativ glød = baklys (ganges med bremselys-uniformen).
export const rubber = [0x1c1c20, 0.92, 0], tread = [0x2a2a2f, 0.88, 0], black = [0x1a1b1f, 0.6, 0.2], frame = [0x33363d, 0.45, 0.6];
export const steel = [0x9aa0aa, 0.35, 0.85], chrome = [0xe9edf4, 0.12, 1], glass = [0x0d1722, 0.06, 0.55], seat = [0x24262c, 0.8, 0];
export const lamp = [0xfff1c4, 0.3, 0, 1.6], tail = [0xff1c16, 0.3, 0, -1], amber = [0xff8a12, 0.35, 0, 0.8];
export const LIVERY = [0xffffff, 0.26, 0.3]; // selve fargen kommer fra lakkbildet
export const tinted = (hex, rough = 0.4, metal = 0.35, glow = 0) => [hex, rough, metal, glow];

// ---------- Lakkbildet ----------
export const ATLAS = 1024, PX = 100; // piksler, og piksler per meter
const X0 = 3.2, YT = 4.4, ZW = 1.8;
export const REGION = { right: [0, 0, 640, 280], left: [0, 280, 640, 280], top: [0, 560, 640, 360], rear: [648, 0, 360, 280], front: [648, 280, 360, 280] };
const WHITE_UV = [0.95, 0.05];

function liveryUv(face, x, y, z) {
  const [ox, oy] = REGION[face];
  let px, py = (YT - y) * PX;
  if (face === 'right') px = (x + X0) * PX;
  else if (face === 'left') px = (X0 - x) * PX;
  else if (face === 'top') { px = (x + X0) * PX; py = (z + ZW) * PX; } else if (face === 'rear') px = (z + ZW) * PX;
  else px = (ZW - z) * PX;
  // Snuter, finner og master som stikker utenfor flaten, tar fargen fra kanten i stedet for fra naboflaten.
  px = Math.max(2, Math.min(REGION[face][2] - 2, px));
  py = Math.max(2, Math.min(REGION[face][3] - 2, py));
  return [(ox + px) / ATLAS, 1 - (oy + py) / ATLAS];
}

// Samler deler til én geometri. Alt om et hjørne ligger etter hverandre i v: posisjon, normal, uv, farge og finish.
const LAYOUT = [['position', 0, 3], ['normal', 3, 3], ['uv', 6, 2], ['color', 8, 3], ['fin', 11, 3]], WIDTH = 14;
export class Builder {
  constructor() { this.v = new Float64Array(WIDTH * 4096); this.count = 0; }

  // crease: vinkel (radianer) der kanter blir skarpe; 0 beholder geometriens egne normaler.
  add(geo, mat, crease = 0) {
    const g = crease ? toCreasedNormals(geo, crease) : geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position.array, n = g.attributes.normal.array, c = new THREE.Color(mat[0]);
    const painted = mat === LIVERY, [, rough, metal, glow = 0] = mat, [u0, v0] = WHITE_UV;
    const need = this.count * WIDTH + (p.length / 3) * WIDTH;
    if (need > this.v.length) { const old = this.v; this.v = new Float64Array(need * 2); this.v.set(old); }
    const { v } = this;
    let o = this.count * WIDTH;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i], ay = p[i + 1], az = p[i + 2];
      const ux = p[i + 3] - ax, uy = p[i + 4] - ay, uz = p[i + 5] - az;
      const vx = p[i + 6] - ax, vy = p[i + 7] - ay, vz = p[i + 8] - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
      if (len < 1e-7) continue;
      const face = Math.abs(nx) / len > 0.72 ? (nx > 0 ? 'front' : 'rear') : ny / len > 0.55 ? 'top' : nz > 0 ? 'right' : 'left';
      const under = ny / len < -0.5 ? 0.35 : 1; // undersider ligger i skygge
      for (let k = i; k < i + 9; k += 3) {
        const y = p[k + 1], shade = under * (0.62 + 0.38 * Math.min(1, Math.max(0, (y - 1.2) / 1.3)));
        v[o] = p[k]; v[o + 1] = y; v[o + 2] = p[k + 2];
        v[o + 3] = n[k]; v[o + 4] = n[k + 1]; v[o + 5] = n[k + 2];
        if (painted) [v[o + 6], v[o + 7]] = liveryUv(face, p[k], y, p[k + 2]); else { v[o + 6] = u0; v[o + 7] = v0; }
        v[o + 8] = c.r * shade; v[o + 9] = c.g * shade; v[o + 10] = c.b * shade;
        v[o + 11] = rough; v[o + 12] = metal; v[o + 13] = glow;
        o += WIDTH;
      }
    }
    this.count = o / WIDTH;
    return this;
  }

  box(w, h, d, mat, x, y, z, rz = 0) {
    return this.add(new THREE.BoxGeometry(w, h, d).rotateZ(rz).translate(x, y, z), mat);
  }

  // Avfaset kasse (kantene fanger lyset).
  bevel(w, h, d, mat, x, y, z, r = 0.05) {
    const s = (px, b) => ({ x: px, b: -h / 2 + b, t: h / 2 - b, w: d / 2 - b, r: r * 1.2 });
    return this.add(skin([s(-w / 2, r), s(-w / 2 + r, 0), s(w / 2 - r, 0), s(w / 2, r)].map(section)).translate(x, y, z), mat, 0.6);
  }

  // Rør gjennom punktene.
  tube(pts, r, mat, seg = 6) {
    for (let i = 0; i + 1 < pts.length; i++) this.add(rod(pts[i], pts[i + 1], r, r, seg, r * 0.6), mat);
    return this;
  }

  cyl(r, len, mat, x, y, z, axis = 'z', seg = 12, r2 = r) {
    const g = new THREE.CylinderGeometry(r2, r, len, seg);
    if (axis === 'z') g.rotateX(Math.PI / 2);
    if (axis === 'x') g.rotateZ(-Math.PI / 2);
    return this.add(g.translate(x, y, z), mat);
  }

  // Slår sammen like hjørner. Egen variant av mergeVertices (som er treg): trucker bygges mens menyen er åpen.
  build() {
    const { v, count } = this, index = new Uint32Array(count), first = new Uint32Array(count);
    const found = (kernels.weld ?? weld)(v, count, index, first);
    const g = new THREE.BufferGeometry();
    for (const [name, at, n] of LAYOUT) {
      const out = new Float32Array(found * n);
      for (let j = 0, o = 0; j < found; j++) for (let k = 0, i = first[j] * WIDTH + at; k < n; k++) out[o++] = v[i + k];
      g.setAttribute(name, new THREE.BufferAttribute(out, n));
    }
    return g.setIndex(new THREE.BufferAttribute(found < 65536 ? new Uint16Array(index) : index, 1));
  }
}

// Gir hvert hjørne nummeret til det første som er likt (index), og hvor det første av hver sort står (first). Gir antallet.
function weld(v, count, index, first) {
  const size = 2 ** Math.ceil(Math.log2(count * 2 + 1)), table = new Int32Array(size).fill(-1), keys = new Int32Array(count * WIDTH);
  let found = 0;
  for (let i = 0; i < count; i++) {
    let h = 17;
    const b = i * WIDTH;
    for (let k = b; k < b + WIDTH; k++) { const q = Math.round(v[k] * 1e4); keys[k] = q; h = Math.imul(h ^ q, 0x01000193) ^ (h >>> 13); }
    let slot = (h ^ (h >>> 15)) & (size - 1);
    for (; table[slot] >= 0; slot = (slot + 1) & (size - 1)) {
      const a = first[table[slot]] * WIDTH;
      let k = 0;
      while (k < WIDTH && keys[a + k] === keys[b + k]) k++;
      if (k === WIDTH) break;
    }
    if (table[slot] < 0) { table[slot] = found; first[found++] = i; }
    index[i] = table[slot];
  }
  return found;
}

export function rod(a, b, r0, r1, seg, extra = 0) {
  const va = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(va), len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len + extra, seg, 1, extra === 0);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return g.translate(va.x, va.y, va.z);
}

// Hud mellom like lange ringer av punkter, med lokk i begge ender.
export function skin(rings, caps = [true, true]) {
  const pos = [];
  for (let i = 0; i + 1 < rings.length; i++) {
    const p = rings[i], q = rings[i + 1], n = p.length;
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      pos.push(...p[j], ...q[j], ...q[k], ...p[j], ...q[k], ...p[k]);
    }
  }
  const cap = (r, flip) => {
    const c = r.reduce((a, p) => [a[0] + p[0] / r.length, a[1] + p[1] / r.length, a[2] + p[2] / r.length], [0, 0, 0]);
    for (let j = 0; j < r.length; j++) {
      const a = r[j], b = r[(j + 1) % r.length];
      if (flip) pos.push(...c, ...b, ...a); else pos.push(...c, ...a, ...b);
    }
  };
  if (caps[0]) cap(rings[0], false);
  if (caps[1]) cap(rings[rings.length - 1], true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

// Rør med varierende tykkelse langs en kurve i xy-planet (halser, horn, haler). pts: [x, y, radius i planet, radius i z, z].
export function sweep(pts, n = 8) {
  return skin(pts.map(([x, y, r, rz = r, z = 0], i) => {
    const p = pts[Math.max(0, i - 1)], q = pts[Math.min(pts.length - 1, i + 1)], len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const nx = -(q[1] - p[1]) / len, ny = (q[0] - p[0]) / len;
    return Array.from({ length: n }, (_, k) => {
      const a = (k / n) * Math.PI * 2, u = -Math.cos(a) * r;
      return [x + nx * u, y + ny * u, z + Math.sin(a) * rz];
    });
  }));
}

// Flat plate med avfasede kanter i xy-planet (finner, dekor). draw tegner omrisset på en THREE.Shape.
export function plate(draw, th, edge = 0.05, seg = 6) {
  const shape = new THREE.Shape();
  draw(shape);
  return new THREE.ExtrudeGeometry(shape, { depth: th, bevelThickness: edge, bevelSize: edge, bevelSegments: 1, curveSegments: seg }).translate(0, 0, -th / 2);
}

// Tverrsnitt på tvers av trucken i x: b = bunn, t = topp, w = halv bredde på midten, wb/wt = nede/oppe, r = avrunding, c = krumning på toppen.
export function section({ x, b, t, w, wb = w, wt = w, r = 0.12, c = 0 }) {
  const m = b + (t - b) * 0.55;
  const half = [[wb - r, b], [wb, b + r], [w, m], [wt, t - r], [wt - r * 0.29, t - r * 0.29], [wt - r, t], [wt * 0.5, t + c * 0.75]];
  return [[x, b, 0], ...half.map(([z, y]) => [x, y, z]), [x, t + c, 0], ...half.reverse().map(([z, y]) => [x, y, -z])];
}

// Vannrett snitt i høyde y (kupé): xf/xr = for- og bakkant, w = halv bredde, r = hjørneavrunding, bow = bue på frontruta.
export function plan({ y, xf, xr, w, wf = w, r = 0.14, bow = 0.06 }) {
  const half = [[xf, wf - r * 1.4], [xf - r * 0.29, wf - r * 0.29], [xf - r * 1.4, wf], [xr + r, w], [xr + r * 0.29, w - r * 0.29], [xr, w - r]];
  return [[xf + bow, y, 0], ...half.map(([x, z]) => [x, y, z]), [xr - bow * 0.5, y, 0], ...half.reverse().map(([x, z]) => [x, y, -z])];
}

export const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
export const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// Verdien i x langs en liste med støttepunkter [[x, verdi], …] (stigende x), mykt mellom dem.
export const along = (pts) => (x) => {
  let k = 1;
  while (k < pts.length - 1 && x > pts[k][0]) k++;
  const [a, va] = pts[k - 1], [b, vb] = pts[k];
  return va + (vb - va) * smooth(a, b, x) * 0.5 + (vb - va) * 0.5 * Math.max(0, Math.min(1, (x - a) / (b - a)));
};

// Kjegle fra a til b (tenner, pigger, horn).
export const spike = (b, from, to, r, mat, seg = 5) => {
  const v = new THREE.Vector3(...to).sub(new THREE.Vector3(...from)), len = v.length();
  const g = new THREE.ConeGeometry(r, len, seg).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize()));
  b.add(g.translate(...from), mat);
};
export const ball = (b, r, mat, x, y, z, sx = 1, sy = 1, sz = 1, seg = 12) => b.add(new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7)).scale(sx, sy, sz).translate(x, y, z), mat);

const ARCH_R = 1.52, SILL = 1.86; // hjulbuens radius og terskelhøyden
export function bottomAt(x) {
  const dx = Math.min(Math.abs(x - WHEEL_X), Math.abs(x + WHEEL_X));
  return dx < ARCH_R ? Math.max(SILL, WHEEL_Y + Math.sqrt(ARCH_R * ARCH_R - dx * dx)) : SILL;
}

// Karosseriskall fra x0 til x1 der bunnen følger hjulbuene. top(x) gir { t, w, ... } til section().
export function shell(b, x0, x1, top, mat = LIVERY) {
  const xs = new Set([x0, x1]);
  for (const c of [WHEEL_X, -WHEEL_X]) for (let a = 26; a <= 154; a += 16) xs.add(c + Math.cos((a * Math.PI) / 180) * ARCH_R);
  for (let x = Math.ceil(x0 * 2) / 2; x < x1; x += 0.5) xs.add(x);
  const list = [...xs].filter((x) => x >= x0 && x <= x1).sort((p, q) => p - q).filter((x, i, l) => !i || x - l[i - 1] > 0.02);
  const s = list.map((x) => { const q = top(x); return { ...q, x, b: Math.max(bottomAt(x), q.b ?? 0) }; });
  const e = 0.07, inset = (q, x) => ({ ...q, x, b: q.b + e, t: q.t - e, w: q.w - e, wb: (q.wb ?? q.w) - e, wt: (q.wt ?? q.w) - e });
  s.unshift(inset(s[0], x0 - e));
  s.push(inset(s[s.length - 1], x1 + e));
  b.add(skin(s.map(section)), mat, 0.62);
}

// Kupé: mørkt glass rundt hele, tak over og stolper i lakken. rows = [belte, glassets topp, tak].
export function cabin(b, belt, top, roof, { pillars = [], mat = LIVERY } = {}) {
  b.add(skin([plan(belt), plan(top)], [false, false]), glass, 0.5);
  const lip = { ...top, y: top.y - 0.03, xf: top.xf + 0.05, xr: top.xr - 0.05, w: top.w + 0.05, wf: (top.wf ?? top.w) + 0.05 };
  b.add(skin([plan(lip), plan({ ...lip, y: top.y + 0.06 }), plan(roof)], [true, true]), mat, 0.55);
  const at = (f, side, wide = 0.012) => { // f: 0 = foran, 1 = bak
    const p = (q) => { const wf = q.wf ?? q.w; return [lerp(q.xf - 0.07, q.xr + 0.07, f), q.y, side * (lerp(wf, q.w, f) + wide - (f === 0 || f === 1 ? 0.06 : 0))]; };
    return [p(belt), p(top)];
  };
  for (const side of [1, -1]) {
    for (const f of [0, 1, ...pillars]) {
      const [p, q] = at(f, side);
      b.add(rod(p, q, 0.085, 0.075, 5), mat);
    }
  }
}

// Skjermbredder over hjulbuene.
export function flares(b, mat, w = 1.4) {
  const R = [ARCH_R - 0.03, ARCH_R + 0.1], n = 9;
  for (const cx of [WHEEL_X, -WHEEL_X]) for (const side of [1, -1]) {
    const rings = [], from = cx > 0 ? 40 : 30, to = cx > 0 ? 150 : 142;
    for (let i = 0; i <= n; i++) {
      const a = ((from + ((to - from) * i) / n) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      const pt = (r, z) => [cx + c * r, WHEEL_Y + s * r, side * z];
      const out = 0.05 + 0.2 * Math.sin((Math.PI * (i + 0.35)) / (n + 0.7)) ** 0.6; // smalner inn i karosseriet i endene
      const ring = [pt(R[0], w - 0.12), pt(R[0], w + out), pt(R[0] + 0.05, w + out + 0.03), pt(R[1], w + out - 0.05), pt(R[1] + 0.04, w - 0.12)];
      rings.push(side > 0 ? ring : ring.reverse());
    }
    b.add(skin(rings), mat, 0.6);
  }
}

// Ramme, støtfangere, demperfester og eksos: likt for alle, men figurer med gap eller plog har ikke bøyle foran.
export function undercarriage(b, c, bar = true) {
  const accent = tinted(c.accent, 0.4, 0.4);
  for (const z of [0.52, -0.52]) {
    b.box(5.1, 0.2, 0.15, frame, -0.1, 1.66, z);
    for (const x of [WHEEL_X, -WHEEL_X]) b.tube([[x - 0.32, 1.7, z], [x - 0.12, 2.42, z * 1.2], [x + 0.2, 1.7, z]], 0.06, accent);
  }
  for (const x of [-2.55, -0.7, 0.7, 2.35]) b.box(0.16, 0.16, 1.1, frame, x, 1.66, 0);
  b.box(4.9, 0.8, 0.8, [0x0b0c0e, 0.9, 0], -0.15, 2.2, 0); // mørk kjerne, så man ikke ser tvers gjennom hjulbuene
  b.bevel(1.3, 0.5, 0.75, black, 0.2, 1.6, 0); // girkasse
  b.bevel(0.7, 0.36, 0.95, frame, -0.9, 1.58, 0); // tank
  // Frontbøyle og skliplate
  if (bar) b.tube([[2.55, 1.72, 1.15], [2.86, 1.8, 0.95], [2.86, 1.8, -0.95], [2.55, 1.72, -1.15]], 0.1, chrome, 8);
  if (bar) b.tube([[2.86, 1.8, 0.5], [2.92, 2.35, 0.42], [2.92, 2.35, -0.42], [2.86, 1.8, -0.5]], 0.07, chrome);
  b.add(new THREE.BoxGeometry(0.06, 0.55, 1.2).rotateZ(-0.7).translate(2.66, 1.52, 0), steel);
  // Bakre støtfanger med slepekrok
  b.tube([[-2.6, 1.75, 1.1], [-3.02, 1.8, 0.95], [-3.02, 1.8, -0.95], [-2.6, 1.75, -1.1]], 0.1, chrome, 8);
  b.box(0.3, 0.12, 0.16, tinted(0xf2b21a, 0.4, 0.3), -3.12, 1.68, 0);
  for (const z of [0.68, -0.68]) {
    b.tube([[-1.9, 1.72, z * 0.6], [-2.6, 1.98, z], [-3.2, 1.98, z]], 0.12, chrome, 8);
    b.cyl(0.095, 0.02, [0x050506, 1, 0], -3.29, 1.98, z, 'x', 8);
  }
}

export function lightBar(b, x, y, half, n = 4) {
  b.tube([[x, y, half], [x, y, -half]], 0.06, black);
  for (let i = 0; i < n; i++) {
    const z = -half + 0.16 + ((2 * half - 0.32) * i) / (n - 1);
    b.cyl(0.15, 0.16, black, x, y + 0.17, z, 'x', 8, 0.17);
    b.cyl(0.14, 0.03, lamp, x + 0.09, y + 0.17, z, 'x', 8);
  }
}

export function headlights(b, x, y, z, w = 0.42, h = 0.24) {
  for (const s of [1, -1]) {
    b.bevel(0.12, h + 0.1, w + 0.1, chrome, x, y, s * z, 0.04);
    b.box(0.05, h, w, lamp, x + 0.06, y, s * z);
  }
}

export function taillights(b, x, y, z, w = 0.2, h = 0.42) {
  for (const s of [1, -1]) {
    b.bevel(0.1, h + 0.08, w + 0.08, black, x, y, s * z, 0.03);
    b.box(0.05, h, w, tail, x - 0.05, y, s * z);
  }
}

// Navneskilt bak med baklys på hver side (figurene har ingen flat bakende til navnet).
export function namePlate(b, y, half = 0.8, h = 0.42) {
  b.bevel(0.1, h + 0.1, half * 2 + 0.1, black, -2.98, y, 0, 0.03).bevel(0.06, h, half * 2, LIVERY, -3.03, y, 0, 0.015);
  taillights(b, -3.0, y, half + 0.2, 0.2, h - 0.06);
}

export function grille(b, x, y, h, half, bars = 4, mat = chrome) {
  b.box(0.05, h, half * 2, [0x08090b, 0.7, 0.1], x, y, 0);
  for (let i = 0; i < bars; i++) b.box(0.07, 0.05, half * 2, mat, x + 0.02, y - h / 2 + (h * (i + 0.5)) / bars, 0);
}

export function mirrors(b, x, y, z, mat) {
  for (const s of [1, -1]) {
    b.tube([[x, y - 0.12, s * z], [x, y, s * (z + 0.22)]], 0.03, black, 4);
    b.bevel(0.12, 0.2, 0.26, mat, x, y + 0.05, s * (z + 0.3), 0.04);
  }
}
