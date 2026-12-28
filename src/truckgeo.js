// Geometri og lakk til truckene, bygget i kode. Alle delene av en truck slås sammen til én geometri med ett materiale:
// vertex-farge, «finish» per hjørne (ruhet, metall, glød) og et lakkbilde (flammer, striper, startnummer) i én tekstur.
// Lokale akser: +x fremover, +y opp, +z til høyre. Bakken er y = 0 og hjulene står i (±WHEEL_X, WHEEL_Y, ±WHEEL_Z).
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

export const WHEEL_X = 1.55, WHEEL_Y = 1.18, WHEEL_Z = 1.62;
const WHEEL_R = 1.2;

// Finish: [farge, ruhet, metall, glød]. Negativ glød = baklys (ganges med bremselys-uniformen).
const rubber = [0x1c1c20, 0.92, 0], tread = [0x2a2a2f, 0.88, 0], black = [0x1a1b1f, 0.6, 0.2], frame = [0x33363d, 0.45, 0.6];
const steel = [0x9aa0aa, 0.35, 0.85], chrome = [0xe9edf4, 0.12, 1], glass = [0x0d1722, 0.06, 0.55], seat = [0x24262c, 0.8, 0];
const lamp = [0xfff1c4, 0.3, 0, 1.6], tail = [0xff1c16, 0.3, 0, -1], amber = [0xff8a12, 0.35, 0, 0.8];
const LIVERY = [0xffffff, 0.26, 0.3]; // selve fargen kommer fra lakkbildet
const tinted = (hex, rough = 0.4, metal = 0.35, glow = 0) => [hex, rough, metal, glow];

// ---------- Lakkbildet ----------
const ATLAS = 1024, PX = 100; // piksler, og piksler per meter
const X0 = 3.2, YT = 4.4, ZW = 1.8;
const REGION = { right: [0, 0, 640, 280], left: [0, 280, 640, 280], top: [0, 560, 640, 360], rear: [648, 0, 360, 280], front: [648, 280, 360, 280] };
const WHITE_UV = [0.95, 0.05];

function liveryUv(face, x, y, z) {
  const [ox, oy] = REGION[face];
  let px, py = (YT - y) * PX;
  if (face === 'right') px = (x + X0) * PX;
  else if (face === 'left') px = (X0 - x) * PX;
  else if (face === 'top') { px = (x + X0) * PX; py = (z + ZW) * PX; } else if (face === 'rear') px = (z + ZW) * PX;
  else px = (ZW - z) * PX;
  return [(ox + px) / ATLAS, 1 - (oy + py) / ATLAS];
}

// Samler deler til én geometri.
class Builder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.fin = []; }

  // crease: vinkel (radianer) der kanter blir skarpe; 0 beholder geometriens egne normaler.
  add(geo, mat, crease = 0) {
    const g = crease ? toCreasedNormals(geo, crease) : geo.index ? geo.toNonIndexed() : geo;
    const p = g.attributes.position, n = g.attributes.normal, c = new THREE.Color(mat[0]);
    const painted = mat === LIVERY;
    for (let i = 0; i < p.count; i += 3) {
      const ax = p.getX(i), ay = p.getY(i), az = p.getZ(i);
      const ux = p.getX(i + 1) - ax, uy = p.getY(i + 1) - ay, uz = p.getZ(i + 1) - az;
      const vx = p.getX(i + 2) - ax, vy = p.getY(i + 2) - ay, vz = p.getZ(i + 2) - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, len = Math.hypot(nx, ny, nz);
      if (len < 1e-7) continue;
      const face = Math.abs(nx) / len > 0.72 ? (nx > 0 ? 'front' : 'rear') : ny / len > 0.55 ? 'top' : nz > 0 ? 'right' : 'left';
      const under = ny / len < -0.5 ? 0.35 : 1; // undersider ligger i skygge
      for (let k = i; k < i + 3; k++) {
        const y = p.getY(k), shade = under * (0.62 + 0.38 * Math.min(1, Math.max(0, (y - 1.2) / 1.3)));
        this.pos.push(p.getX(k), y, p.getZ(k));
        this.nor.push(n.getX(k), n.getY(k), n.getZ(k));
        this.col.push(c.r * shade, c.g * shade, c.b * shade);
        this.uv.push(...(painted ? liveryUv(face, p.getX(k), y, p.getZ(k)) : WHITE_UV));
        this.fin.push(mat[1], mat[2], mat[3] ?? 0);
      }
    }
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

  build() {
    const g = new THREE.BufferGeometry();
    for (const [name, arr, n] of [['position', this.pos, 3], ['normal', this.nor, 3], ['uv', this.uv, 2], ['color', this.col, 3], ['fin', this.fin, 3]]) {
      g.setAttribute(name, new THREE.Float32BufferAttribute(arr, n));
    }
    return mergeVertices(g, 1e-4);
  }
}

function rod(a, b, r0, r1, seg, extra = 0) {
  const va = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(va), len = dir.length();
  const g = new THREE.CylinderGeometry(r1, r0, len + extra, seg, 1, extra === 0);
  g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return g.translate(va.x, va.y, va.z);
}

// Hud mellom like lange ringer av punkter, med lokk i begge ender.
function skin(rings, caps = [true, true]) {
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

// Tverrsnitt på tvers av trucken i x: b = bunn, t = topp, w = halv bredde på midten, wb/wt = nede/oppe, r = avrunding, c = krumning på toppen.
function section({ x, b, t, w, wb = w, wt = w, r = 0.12, c = 0 }) {
  const m = b + (t - b) * 0.55;
  const half = [[wb - r, b], [wb, b + r], [w, m], [wt, t - r], [wt - r * 0.29, t - r * 0.29], [wt - r, t], [wt * 0.5, t + c * 0.75]];
  return [[x, b, 0], ...half.map(([z, y]) => [x, y, z]), [x, t + c, 0], ...half.reverse().map(([z, y]) => [x, y, -z])];
}

// Vannrett snitt i høyde y (kupé): xf/xr = for- og bakkant, w = halv bredde, r = hjørneavrunding, bow = bue på frontruta.
function plan({ y, xf, xr, w, wf = w, r = 0.14, bow = 0.06 }) {
  const half = [[xf, wf - r * 1.4], [xf - r * 0.29, wf - r * 0.29], [xf - r * 1.4, wf], [xr + r, w], [xr + r * 0.29, w - r * 0.29], [xr, w - r]];
  return [[xf + bow, y, 0], ...half.map(([x, z]) => [x, y, z]), [xr - bow * 0.5, y, 0], ...half.reverse().map(([x, z]) => [x, y, -z])];
}

const lerp = (a, b, t) => a + (b - a) * Math.max(0, Math.min(1, t));
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const ARCH_R = 1.52, SILL = 1.86; // hjulbuens radius og terskelhøyden
function bottomAt(x) {
  const dx = Math.min(Math.abs(x - WHEEL_X), Math.abs(x + WHEEL_X));
  return dx < ARCH_R ? Math.max(SILL, WHEEL_Y + Math.sqrt(ARCH_R * ARCH_R - dx * dx)) : SILL;
}

// Karosseriskall fra x0 til x1 der bunnen følger hjulbuene. top(x) gir { t, w, ... } til section().
function shell(b, x0, x1, top, mat = LIVERY) {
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
function cabin(b, belt, top, roof, { pillars = [], mat = LIVERY } = {}) {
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
function flares(b, mat, w = 1.4) {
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

// Ramme, støtfangere, demperfester og eksos: likt for alle.
function undercarriage(b, c) {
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
  b.tube([[2.55, 1.72, 1.15], [2.86, 1.8, 0.95], [2.86, 1.8, -0.95], [2.55, 1.72, -1.15]], 0.1, chrome, 8);
  b.tube([[2.86, 1.8, 0.5], [2.92, 2.35, 0.42], [2.92, 2.35, -0.42], [2.86, 1.8, -0.5]], 0.07, chrome);
  b.add(new THREE.BoxGeometry(0.06, 0.55, 1.2).rotateZ(-0.7).translate(2.66, 1.52, 0), steel);
  // Bakre støtfanger med slepekrok
  b.tube([[-2.6, 1.75, 1.1], [-3.02, 1.8, 0.95], [-3.02, 1.8, -0.95], [-2.6, 1.75, -1.1]], 0.1, chrome, 8);
  b.box(0.3, 0.12, 0.16, tinted(0xf2b21a, 0.4, 0.3), -3.12, 1.68, 0);
  for (const z of [0.68, -0.68]) {
    b.tube([[-1.9, 1.72, z * 0.6], [-2.6, 1.98, z], [-3.2, 1.98, z]], 0.12, chrome, 8);
    b.cyl(0.095, 0.02, [0x050506, 1, 0], -3.29, 1.98, z, 'x', 8);
  }
}

function lightBar(b, x, y, half, n = 4) {
  b.tube([[x, y, half], [x, y, -half]], 0.06, black);
  for (let i = 0; i < n; i++) {
    const z = -half + 0.16 + ((2 * half - 0.32) * i) / (n - 1);
    b.cyl(0.15, 0.16, black, x, y + 0.17, z, 'x', 8, 0.17);
    b.cyl(0.14, 0.03, lamp, x + 0.09, y + 0.17, z, 'x', 8);
  }
}

function headlights(b, x, y, z, w = 0.42, h = 0.24) {
  for (const s of [1, -1]) {
    b.bevel(0.12, h + 0.1, w + 0.1, chrome, x, y, s * z, 0.04);
    b.box(0.05, h, w, lamp, x + 0.06, y, s * z);
  }
}

function taillights(b, x, y, z, w = 0.2, h = 0.42) {
  for (const s of [1, -1]) {
    b.bevel(0.1, h + 0.08, w + 0.08, black, x, y, s * z, 0.03);
    b.box(0.05, h, w, tail, x - 0.05, y, s * z);
  }
}

function grille(b, x, y, h, half, bars = 4, mat = chrome) {
  b.box(0.05, h, half * 2, [0x08090b, 0.7, 0.1], x, y, 0);
  for (let i = 0; i < bars; i++) b.box(0.07, 0.05, half * 2, mat, x + 0.02, y - h / 2 + (h * (i + 0.5)) / bars, 0);
}

function mirrors(b, x, y, z, mat) {
  for (const s of [1, -1]) {
    b.tube([[x, y - 0.12, s * z], [x, y, s * (z + 0.22)]], 0.03, black, 4);
    b.bevel(0.12, 0.2, 0.26, mat, x, y + 0.05, s * (z + 0.3), 0.04);
  }
}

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
  b.cyl(0.54, 0.34, rubber, -3.2, 3.04, -0.28, 'x', 18).cyl(0.31, 0.38, chrome, -3.2, 3.04, -0.28, 'x', 10).cyl(0.13, 0.42, tinted(c.accent), -3.2, 3.04, -0.28, 'x', 6);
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
  b.tube([[-2.8, 2.8, 1.12], [-3.0, 4.9, 1.16]], 0.02, black, 4); // vimpel
  b.add(new THREE.BoxGeometry(0.62, 0.34, 0.03).rotateZ(-0.12).translate(-3.3, 4.72, 1.16), tinted(c.accent, 0.6, 0, 0.15));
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

function van(b, c) {
  // Kort snute og høy kasse.
  shell(b, -2.95, 2.62, (x) => ({ t: HOOD(x, 3.08, 2.86, 1.5, 2.6), w: 1.44 - 0.1 * smooth(2, 2.65, x), wb: 1.38 - 0.06 * smooth(2, 2.65, x), wt: 1.38 - 0.14 * smooth(1.5, 2.65, x), c: x > 1.6 ? 0.05 : 0, r: 0.13 }));
  // Førerhuset har glass; kassa bak er lakkert.
  cabin(b, { y: 3.04, xf: 1.92, xr: 0.3, w: 1.34 }, { y: 3.82, xf: 1.22, xr: 0.3, w: 1.24 }, { y: 4.04, xf: 0.9, xr: 0.3, w: 1.06, r: 0.18 });
  const wall = (x, i) => ({ x, b: 2.95 + i, t: 4.08 - i, w: 1.36 - i, wb: 1.38 - i, wt: 1.24 - i, r: 0.2, c: 0.03 });
  b.add(skin([wall(-2.98, 0.08), wall(-2.9, 0), wall(0.34, 0), wall(0.42, 0.08)].map(section)), LIVERY, 0.62);
  // Bakdører med ruter, og koøyne på sidene
  for (const s of [1, -1]) {
    b.bevel(0.06, 0.5, 0.92, glass, -3.0, 3.52, s * 0.56, 0.02);
    b.box(0.05, 0.05, 0.24, chrome, -3.04, 3.05, s * 0.2);
    b.cyl(0.34, 0.06, chrome, -1.75, 3.55, s * 1.36, 'z', 16).cyl(0.27, 0.09, glass, -1.75, 3.55, s * 1.36, 'z', 14);
  }
  b.box(0.04, 2.0, 0.03, black, -3.03, 3.05, 0);
  taillights(b, -3.02, 2.7, 1.2, 0.2, 0.56);
  grille(b, 2.68, 2.66, 0.26, 0.66, 3);
  headlights(b, 2.66, 2.66, 0.98, 0.34, 0.28);
  b.bevel(0.12, 0.3, 0.7, chrome, 2.7, 2.36, 0, 0.04);
  // Takluke, lys og en rørformet takgrind
  b.bevel(0.7, 0.16, 0.8, tinted(c.dark, 0.4, 0.3), -1.75, 4.14, 0, 0.06);
  b.cyl(0.24, 0.12, chrome, -2.5, 4.14, 0.55, 'y', 12);
  lightBar(b, 0.98, 4.08, 0.96, 5);
  for (const s of [1, -1]) b.tube([[0.1, 2.16, s * 1.42], [-0.1, 2.02, s * 1.52], [-0.1, 2.02, s * 1.52]], 0.05, chrome);
  mirrors(b, 1.5, 3.3, 1.32, black);
}

const STYLES = [pickup, suv, buggy, muscle, van];

export function bodyGeometry(i, colors) {
  const b = new Builder();
  STYLES[i](b, colors);
  if (i !== 2) flares(b, i === 1 ? black : tinted(colors.dark, 0.4, 0.25), i === 3 ? 1.42 : 1.38);
  undercarriage(b, colors);
  return b.build();
}

// ---------- Hjul og hjuloppheng ----------
// Ett hjul med ytterside mot +z. Felgene varierer med spilleren.
export function wheelGeometry(i, colors) {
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
  const rim = i === 1 ? steel : i === 2 || i === 4 ? tinted(colors.accent, 0.25, 0.6) : chrome;
  add(lathe([[0.68, 0.38], [0.69, 0.49], [0.6, 0.5]], 20), i === 2 || i === 4 ? chrome : tinted(colors.accent, 0.3, 0.5), 0.5);
  add(lathe([[0.6, 0.5], [0.54, 0.16], [0.2, 0.12]], 20), i === 3 ? [0x1b1c20, 0.35, 0.7] : rim, 0.5);
  add(lathe([[0.22, 0.1], [0.2, 0.4], [0.1, 0.46], [0, 0.46]], 10), rim, 0.5);
  const spokes = [6, 8, 5, 5, 10][i];
  for (let k = 0; k < spokes; k++) {
    const sp = new THREE.BoxGeometry(i === 4 ? 0.08 : 0.17, 0.42, 0.1).rotateX(0.16).translate(0, 0.38, 0.24);
    add(sp.rotateZ((k / spokes) * Math.PI * 2), i === 3 ? chrome : rim);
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

// ---------- Lakk ----------
const hex = (n) => '#' + n.toString(16).padStart(6, '0');
const TRUCK_NAMES = ['GLØD', 'STORM', 'TROLL', 'TORDEN', 'RABALDER'];

// Flammer fra høyre mot venstre: tunger som slikker bakover fra x = x1, i lag fra ytterst til innerst.
function flames(g, x1, y0, y1, len, colors) {
  colors.forEach((color, layer) => {
    const k = 1 - layer * 0.26, n = 4, h = (y1 - y0) / n, mid = (y0 + y1) / 2;
    const Y = (y) => mid + (y - mid) * (1 - layer * 0.1);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x1, Y(y0));
    for (let i = 0; i < n; i++) {
      const top = y0 + i * h, tip = x1 - len * k * [0.72, 1, 0.84, 0.6][i], ty = top + h * 0.35, valley = x1 - len * k * 0.3;
      g.bezierCurveTo(x1 - len * k * 0.35, Y(top - h * 0.1), tip + len * k * 0.25, Y(top + h * 0.75), tip, Y(ty));
      g.bezierCurveTo(tip + len * k * 0.3, Y(ty + h * 0.62), valley - len * k * 0.12, Y(top + h * 0.5), valley, Y(top + h));
    }
    g.lineTo(x1, Y(y1));
    g.fill();
  });
}

function bolt(g, x, y, s, color) {
  g.fillStyle = color;
  g.beginPath();
  for (const [px, py] of [[0, -1], [-0.55, 0.12], [-0.08, 0.12], [-0.35, 1], [0.55, -0.22], [0.1, -0.22], [0.42, -1]]) g.lineTo(x + px * s, y + py * s);
  g.fill();
}

function text(g, str, x, y, px, fill, { rot = 0, stroke = '#111', width = 0.16, max } = {}) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.font = `italic 900 ${px}px system-ui, "Arial Black", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = px * width;
  g.strokeStyle = stroke;
  g.fillStyle = fill;
  if (width) g.strokeText(str, 0, 0, max);
  g.fillText(str, 0, 0, max);
  g.restore();
}

function roundel(g, n, x, y, r, c, rot = 0) {
  g.fillStyle = '#111';
  g.beginPath(); g.arc(x, y, r * 1.08, 0, 7); g.fill();
  g.fillStyle = '#fbfbf6';
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  text(g, String(n), x - (rot ? 0 : r * 0.05), y, r * 1.55, hex(c.body), { rot, width: 0.1 });
}

// Mønsteret per spiller. side: 640×280 sett fra høyre side (snuten til høyre), top: 640×360 med snuten til høyre.
// number/roof: startnummer på siden og taket (x, y, radius), name: navnet bak (y, størrelse, største bredde).
const PAINT = [
  {
    side(g) { flames(g, 640, 118, 232, 430, ['#ff8a12', '#ffc21a', '#fff0a0']); },
    top(g) { flames(g, 640, 40, 180, 330, ['#ff8a12', '#ffc21a', '#fff0a0']); g.save(); g.translate(0, 360); g.scale(1, -1); flames(g, 640, 40, 180, 330, ['#ff8a12', '#ffc21a', '#fff0a0']); g.restore(); },
    number: [320, 176, 37], roof: [292, 180, 40], name: [155, 50, 190],
  },
  {
    side(g) {
      g.fillStyle = '#f5f8ff'; g.fillRect(0, 196, 640, 16);
      g.fillStyle = '#0f2f66'; g.fillRect(0, 214, 640, 40);
      for (const [x, s] of [[470, 42], [560, 32], [110, 36]]) bolt(g, x, 172, s, '#ffe23a');
    },
    top(g) { g.fillStyle = '#f5f8ff'; g.fillRect(0, 118, 640, 40); g.fillRect(0, 202, 640, 40); },
    number: [320, 176, 37], roof: [255, 180, 46], name: [214, 36, 200],
  },
  {
    side(g) {
      g.fillStyle = '#101a10';
      for (let i = 0; i < 9; i++) { // klør
        const x = 40 + i * 70;
        g.beginPath(); g.moveTo(x, 110); g.quadraticCurveTo(x + 34, 190, x - 14, 270); g.quadraticCurveTo(x + 6, 190, x - 16, 110); g.fill();
      }
      g.fillStyle = '#d8ff3a'; g.fillRect(0, 238, 640, 9);
    },
    top(g) {
      g.fillStyle = '#101a10';
      for (let i = 0; i < 10; i++) { const x = 30 + i * 66; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + 50, 180, x, 360); g.quadraticCurveTo(x + 14, 180, x - 26, 0); g.fill(); }
    },
    number: [320, 200, 24], roof: [286, 180, 50], name: [184, 36, 120],
  },
  {
    side(g) {
      g.fillStyle = '#17171b';
      g.beginPath(); g.moveTo(0, 158); g.lineTo(640, 178); g.lineTo(640, 200); g.lineTo(0, 200); g.fill();
      for (let i = 0; i < 40; i++) for (let k = 0; k < 2; k++) if ((i + k) % 2) g.fillRect(i * 16, 214 + k * 14, 16, 14);
    },
    top(g) { g.fillStyle = '#17171b'; g.fillRect(0, 112, 640, 50); g.fillRect(0, 198, 640, 50); g.fillRect(0, 100, 640, 5); g.fillRect(0, 255, 640, 5); },
    number: [320, 182, 35], roof: [236, 180, 44], name: [207, 34, 190],
  },
  {
    side(g) {
      [['#2be0e8', 0], ['#ff5fc4', 20], ['#ffe23a', 40]].forEach(([c, d]) => {
        g.strokeStyle = c; g.lineWidth = 15;
        g.beginPath(); g.moveTo(-10, 84 + d); g.bezierCurveTo(230, 90 + d, 260, 210 + d * 0.8, 650, 184 + d * 0.8); g.stroke();
      });
    },
    top(g) {
      [['#2be0e8', 40], ['#ff5fc4', 62], ['#ffe23a', 84]].forEach(([c, d]) => { g.fillStyle = c; g.fillRect(0, d, 640, 14); g.fillRect(0, 346 - d, 640, 14); });
    },
    number: [262, 86, 38], roof: [270, 180, 56], name: [160, 44, 190],
  },
];

export function liveryTexture(i, c) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const g = canvas.getContext('2d');
  g.fillStyle = hex(c.body);
  g.fillRect(0, 0, ATLAS, ATLAS);
  g.fillStyle = '#fff';
  g.fillRect(900, 900, 124, 124); // hvit flekk for alle deler uten lakk
  const p = PAINT[i];
  const view = (name, draw) => {
    const [x, y, w, h] = REGION[name];
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.translate(x, y);
    draw(w, h);
    g.restore();
  };
  // Mørkere nederst: støv og skygge langs terskelen.
  const grime = (w) => {
    const grad = g.createLinearGradient(0, 170, 0, 260);
    grad.addColorStop(0, 'rgba(40,25,15,0)'); grad.addColorStop(1, 'rgba(40,25,15,.4)');
    g.fillStyle = grad; g.fillRect(0, 170, w, 110);
  };
  // Dør- og panelskjøter
  const seams = () => {
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 2.5;
    for (const x of [235, 395]) { g.beginPath(); g.moveTo(x, 135); g.lineTo(x, 270); g.stroke(); }
  };
  view('right', (w) => { p.side(g); seams(); grime(w); roundel(g, i + 1, p.number[0], p.number[1], p.number[2], c); });
  view('left', (w) => {
    g.save(); g.translate(w, 0); g.scale(-1, 1); p.side(g); seams(); grime(w); g.restore();
    roundel(g, i + 1, w - p.number[0], p.number[1], p.number[2], c);
  });
  view('top', () => {
    p.top(g);
    // Sett bakfra er fremover opp, så tallet dreies en kvart omgang.
    roundel(g, i + 1, p.roof[0], p.roof[1], p.roof[2], c, Math.PI / 2);
  });
  view('rear', (w) => {
    const [y, size, max] = p.name;
    g.fillStyle = hex(c.dark); g.fillRect(0, y - size * 0.72, w, size * 1.44);
    text(g, TRUCK_NAMES[i], w / 2, y, size, '#fff', { max });
  });
  view('front', (w) => { if (i === 0) { g.fillStyle = '#ff8a12'; g.fillRect(0, 0, w, 280); } });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
