// Tunnelene slik de ser ut: innsiden med lamper, portaler med vingemurer i hver ende, og åsen over (i sim/terrain.js går veien i en åpen
// skjæring, og taket finnes bare her). Alt står stille. Lyset inne er bakt inn i fargene, for sola når ikke inn og lampene er bare tegnet.
import * as THREE from 'three';
import { SPACING, posAt, halfWidthAt, smoothstep as smooth } from '../sim/track.js';
import { closest, groundHeight, roadHeight, terrainBiome, tunnelRoof, TUNNEL_ROOF, TUNNEL_WALL, TUNNEL_SIDE, FUNNEL } from '../sim/terrain.js';
import { fenceLat, TUNNEL } from '../sim/fences.js';
import { mulberry } from './scenery-util.js';

const SPRING = 4.2; // veggen er loddrett så høyt opp, og over det er det en bue
const ARCH = 14; // delinger i buen
const LAMP_EVERY = 14, LAMP_ANGLE = 0.85; // avstand mellom lampene, og hvor i buen de henger (radianer fra veggen)
const WING_OUT = 2.1; // vingemuren står så langt utenfor der trucken stoppes
const LID_OVER = 5; // åsen over tunnelen går så langt inn over bakken på sidene

// rock: farge på innsiden, rough: hvor ujevn den er (meter), face og trim: portalen og steinene rundt åpningen (neon: de lyser), lamp: lyset.
const LOOKS = {
  fjord: { rock: [0.3, 0.31, 0.33], rough: 0.5, face: [0.34, 0.34, 0.34], trim: [0.5, 0.49, 0.46], lamp: [1, 0.72, 0.38] },
  orken: { rock: [0.5, 0.27, 0.15], rough: 0.55, face: [0.56, 0.33, 0.19], trim: [0.72, 0.5, 0.31], lamp: [1, 0.68, 0.34] },
  sno: { rock: [0.3, 0.37, 0.45], rough: 0.45, face: [0.36, 0.38, 0.42], trim: [0.62, 0.66, 0.72], lamp: [1, 0.78, 0.5] },
  strand: { rock: [0.55, 0.52, 0.45], rough: 0, face: [0.72, 0.66, 0.54], trim: [0.14, 0.45, 0.5], lamp: [1, 0.86, 0.6] },
  vulkan: { rock: [0.16, 0.12, 0.12], rough: 0.6, face: [0.15, 0.12, 0.12], trim: [0.3, 0.2, 0.17], lamp: [1, 0.42, 0.16] },
  host: { rock: [0.33, 0.29, 0.25], rough: 0.5, face: [0.38, 0.31, 0.26], trim: [0.55, 0.45, 0.35], lamp: [1, 0.7, 0.36] },
  mane: { rock: [0.3, 0.31, 0.34], rough: 0.4, face: [0.42, 0.44, 0.48], trim: [0.72, 0.74, 0.78], lamp: [0.55, 0.8, 1] },
  by: { rock: [0.2, 0.21, 0.26], rough: 0, face: [0.16, 0.17, 0.22], trim: [0.12, 0.7, 0.85], lamp: [0.55, 0.75, 1], neon: true },
};

// Hvor høyt taket er over veien, lat meter fra midten der veien er 2 · hw bred.
export const archHeight = (lat, hw) => SPRING + Math.sqrt(Math.max(0, 1 - (lat / (hw + TUNNEL_WALL)) ** 2)) * (TUNNEL_ROOF - SPRING);

const lampsOf = ({ s0, s1 }) => { const n = Math.max(2, Math.round((s1 - s0) / LAMP_EVERY)); return Array.from({ length: n }, (_, k) => s0 + ((k + 0.5) * (s1 - s0)) / n); };
const day = (t, s) => Math.exp(-Math.max(0, Math.min(s - t.s0, t.s1 - s)) / 8); // dagslyset som slipper inn i hver ende

// Lyset på veien ved s: { dark, warm } = hvor mye av det vanlige lyset som er borte, og hvor mye lampene gir (0 og 0 utenfor tunnelene).
export function tunnelLight(track, s) {
  const t = track.tunnels.find((o) => s > o.s0 - 6 && s < o.s1 + 6);
  if (!t) return { dark: 0, warm: 0 };
  let warm = 0;
  for (const l of lampsOf(t)) warm += Math.exp(-(((s - l) / 4.5) ** 2));
  const inside = smooth(-6, 4, Math.min(s - t.s0, t.s1 - s));
  return { dark: inside * (1 - 0.55 * day(t, s)), warm: inside * warm };
}

// Samler trekanter med farge i hvert hjørne.
class Shape {
  constructor() { this.pos = []; this.col = []; }
  quad(a, b, c, d, rgb) { for (const p of [a, b, c, c, b, d]) { this.pos.push(...p); this.col.push(...rgb); } } // a-b nede, c-d oppe, sett forfra
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}
const times = (rgb, k) => rgb.map((v) => v * k);

// Punktene rundt åpningen fra venstre fot over buen til høyre fot: [lat, høyde, vinkel].
function profile(hw) {
  const half = hw + TUNNEL_WALL, out = [[-half, -0.5, 0], [-half, SPRING * 0.5, 0]];
  for (let k = 0; k <= ARCH; k++) { const a = (k / ARCH) * Math.PI; out.push([-Math.cos(a) * half, SPRING + Math.sin(a) * (TUNNEL_ROOF - SPRING), a]); }
  return [...out, [half, SPRING * 0.5, Math.PI], [half, -0.5, Math.PI]];
}

function lining(track, t, look, rand, out) {
  const rows = Math.round((t.s1 - t.s0) / SPACING), lamps = lampsOf(t);
  const at = Array.from({ length: rows + 1 }, (_, i) => {
    const s = t.s0 + ((t.s1 - t.s0) * i) / rows, p = posAt(track, s, 0), nx = -Math.sin(p.theta), nz = Math.cos(p.theta), y = roadHeight(s);
    const list = profile(halfWidthAt(track, s)).map(([lat, h, a]) => {
      const r = i % rows ? look.rough * rand() : 0, l = lat - Math.cos(a) * r, up = h + Math.sin(a) * r; // bare utover, så det aldri stikker inn i åpningen
      return [p.x + nx * l, y + up, p.z + nz * l];
    });
    return { s, list, lamp: [-1, 1].map((sd) => { const q = lampSpot(track, s, sd); return [q.x, q.y, q.z]; }) };
  });
  for (let i = 0; i < rows; i++) {
    const a = at[i], b = at[i + 1], s = (a.s + b.s) / 2;
    const near = lamps.filter((l) => Math.abs(l - s) < LAMP_EVERY * 1.5);
    for (let k = 0; k < a.list.length - 1; k++) {
      const m = [0, 1, 2].map((c) => (a.list[k][c] + b.list[k + 1][c]) / 2);
      let lit = 0;
      for (const l of near) for (const q of a.lamp) lit += 1 / (1 + ((m[0] - q[0]) ** 2 + (m[1] - q[1]) ** 2 + (m[2] - q[2]) ** 2 + (l - s) ** 2) / 4);
      const grain = (look.rough ? 0.8 + rand() * 0.4 : 0.95 + rand() * 0.1) * (look.rough || i % 4 ? 1 : 0.72); // betongen er støpt i felt
      const c = look.rock.map((v, n) => v * grain * (0.13 + 0.7 * day(t, s) + lit * 1.15 * look.lamp[n]));
      out.quad(a.list[k], b.list[k], a.list[k + 1], b.list[k + 1], c);
    }
  }
  for (const l of lamps) for (const sd of [-1, 1]) {
    const a = lampSpot(track, l - 0.9, sd), b = lampSpot(track, l + 0.9, sd), c = times(look.lamp, 2.6);
    const e = (q, d, h) => [q.x + q.nx * d, q.y + h, q.z + q.nz * d]; // en flat armatur, litt på skrå inn mot veien
    out.quad(e(a, -sd * 0.3, 0.1), e(b, -sd * 0.3, 0.1), e(a, sd * 0.1, -0.28), e(b, sd * 0.1, -0.28), c);
    out.quad(e(b, -sd * 0.3, 0.1), e(a, -sd * 0.3, 0.1), e(b, sd * 0.1, -0.28), e(a, sd * 0.1, -0.28), c);
  }
}

function lampSpot(track, s, sd) {
  const p = posAt(track, s, 0), nx = -Math.sin(p.theta), nz = Math.cos(p.theta), half = halfWidthAt(track, s) + TUNNEL_WALL;
  const lat = sd * (Math.cos(LAMP_ANGLE) * half - 0.35);
  return { x: p.x + nx * lat, y: roadHeight(s) + SPRING + Math.sin(LAMP_ANGLE) * (TUNNEL_ROOF - SPRING) - 0.35, z: p.z + nz * lat, nx, nz };
}

// Portalen i enden ved s: en mur med åpning, en krans av stein rundt den, og vingemurer langs skjæringen. way: retningen ut av tunnelen (-1 eller 1).
function portal(track, s, way, look, rand, out, bright) {
  const hw = halfWidthAt(track, s), c = posAt(track, s, 0), road = roadHeight(s), fx = Math.cos(c.theta) * way, fz = Math.sin(c.theta) * way, nx = -Math.sin(c.theta), nz = Math.cos(c.theta);
  const roof = tunnelRoof(...[c.x - fx * 0.5, c.z - fz * 0.5]), top = (roof > -Infinity ? roof - road : 12) + 1.9, wide = hw + TUNNEL_SIDE + 0.6;
  const P = (lat, y, d) => [c.x + nx * lat + fx * d, road + y, c.z + nz * lat + fz * d];
  const Q = (a, b, cc, d, rgb) => (way < 0 ? out.quad(a, b, cc, d, rgb) : out.quad(b, a, d, cc, rgb)); // sett utenfra peker lat motsatt vei i den andre enden
  const ring = profile(hw), D = 0.6, R = 1.15, TD = 1.05; // muren og kransen stikker så langt ut, og kransen er R bred
  const over = ring.map(([lat, y, a]) => [lat - Math.cos(a) * R, y + Math.sin(a) * R]);
  for (let k = 0; k < ring.length - 1; k++) {
    const [l0, y0] = ring[k], [l1, y1] = ring[k + 1], [m0, z0] = over[k], [m1, z1] = over[k + 1];
    const stone = times(look.trim, (k % 2 ? 0.82 : 1) * (0.94 + rand() * 0.12));
    const q = [P(m0, z0, TD), P(l0, y0, TD), P(m1, z1, TD), P(l1, y1, TD)]; // kransen
    if (look.neon) bright.quad(...(way < 0 ? q : [q[1], q[0], q[3], q[2]]), times(look.trim, 0.9)); else Q(...q, stone);
    Q(P(l0, y0, TD), P(l0, y0, -0.5), P(l1, y1, TD), P(l1, y1, -0.5), times(stone, 0.7)); // innsiden av åpningen
    Q(P(m0, z0, D), P(m0, z0, TD), P(m1, z1, D), P(m1, z1, TD), times(stone, 0.9)); // ytterkanten av kransen
  }
  // Selve muren i skift, litt ulike i fargen: fra kransen og ut til sidene, og opp til toppen.
  const half = hw + TUNNEL_WALL + R, apex = TUNNEL_ROOF + R, n0 = Math.round(apex / 1.25), n1 = Math.max(1, Math.round((top - apex) / 1.25)), edge = (y) => (y <= SPRING ? half : half * Math.sqrt(Math.max(0, 1 - ((y - SPRING) / (TUNNEL_ROOF + R - SPRING)) ** 2)));
  const level = (r) => (r <= n0 ? -0.8 + ((apex + 0.8) * r) / n0 : apex + ((top - apex) * (r - n0)) / n1); // et skift begynner akkurat der kransen er høyest
  for (let r = 0; r < n0 + n1; r++) {
    const y0 = level(r), y1 = level(r + 1);
    for (const sd of [-1, 1]) {
      const a0 = edge(y0), a1 = edge(y1), n = Math.ceil((wide - a0) / 2.6), shift = r % 2 ? 0.5 : 0;
      for (let k = 0; k <= n; k++) {
        const at = (v) => Math.max(0, Math.min(1, (v - shift) / (n - shift))), u = (v, a) => sd * (a + (wide - a) * at(v)), shade = times(look.face, 0.8 + rand() * 0.4);
        if (at(k) === at(k + 1)) continue;
        const p = [P(u(k, a0), y0, D), P(u(k + 1, a0), y0, D), P(u(k, a1), y1, D), P(u(k + 1, a1), y1, D)];
        if (sd > 0) Q(...p, shade); else Q(p[1], p[0], p[3], p[2], shade);
      }
    }
  }
  const cap = (y, d, h, w) => { // gesimsen på toppen
    Q(P(-w, y, d), P(w, y, d), P(-w, y + h, d), P(w, y + h, d), look.trim);
    Q(P(-w, y + h, d), P(w, y + h, d), P(-w, y + h, -0.9), P(w, y + h, -0.9), times(look.trim, 1.08));
    Q(P(w, y + h, -0.9), P(-w, y + h, -0.9), P(w, y - 2.4, -0.9), P(-w, y - 2.4, -0.9), times(look.face, 0.8));
    for (const sd of [-1, 1]) { const q = [P(sd * w, y - 3, d), P(sd * w, y - 3, -0.9), P(sd * w, y + h, d), P(sd * w, y + h, -0.9)]; if (sd > 0) Q(...q, look.trim); else Q(q[1], q[0], q[3], q[2], look.trim); }
  };
  cap(top - 0.1, D + 0.35, 0.7, wide + 0.3);
  // Vingemurene følger linja der trucken stoppes, og blir lavere utover.
  for (const sd of [-1, 1]) {
    let last = null;
    for (let o = 0; o <= FUNNEL; o += SPACING * 1.5) {
      const i = Math.round((s + way * o) / SPACING), p = track.pts[(i + track.count) % track.count], lat = sd * (fenceLat(track, (i + track.count) % track.count, TUNNEL) + WING_OUT), w = sd * 0.8;
      const y = roadHeight(p.s), h = 1.1 + 4.6 * (1 - smooth(0, FUNNEL, o)), at = (l, yy) => [p.x + p.nx * l, yy, p.z + p.nz * l];
      const foot = Math.min(y, groundHeight(...[p.x + p.nx * lat, p.z + p.nz * lat])) - 0.8;
      const now = [at(lat, foot), at(lat, y + h), at(lat + w, y + h), at(lat + w, foot)];
      if (o === 0) for (const q of now) { q[0] += fx * 0.4; q[2] += fz * 0.4; }
      const shade = times(look.face, 0.9 + rand() * 0.25), flip = sd * way > 0;
      const face = (a, b, cc, d, rgb) => (flip ? out.quad(a, b, cc, d, rgb) : out.quad(b, a, d, cc, rgb));
      if (last) {
        face(last[0], now[0], last[1], now[1], shade);
        face(last[1], now[1], last[2], now[2], times(look.trim, 0.95));
        face(last[2], now[2], last[3], now[3], shade);
      }
      last = now;
      if (o + SPACING * 1.5 > FUNNEL) face(now[0], now[3], now[1], now[2], shade);
    }
  }
}

// Bakken inne i tunnelene tegnes ikke høyere enn dette (Infinity utenfor). Den er skjult bak veggene, men et grovt nett (ruter på cell meter)
// ville stukket inn gjennom dem fra skjæringen.
export function floorLimit(track, x, z, cell) {
  for (const t of track.tunnels) {
    const p = track.pts[closest(track.pts, Math.ceil(t.s0 / SPACING), Math.floor(t.s1 / SPACING), x, z)], d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < (p.hw + TUNNEL_WALL + 1.5 * cell) ** 2 && p.s > t.s0 + 2 && p.s < t.s1 - 2) return roadHeight(p.s) - 1;
  }
  return Infinity;
}

// Åsen over tunnelen, med samme materiale og farger som bakken: et nett på tvers av veien som dukker ned i bakken på begge sider.
function lid(track, t, { mat, paint }) {
  const rows = Math.round((t.s1 - t.s0) / 3), pos = [], col = [], index = [], cols = 18;
  for (let i = 0; i <= rows; i++) {
    const s = t.s0 + ((t.s1 - t.s0) * i) / rows, inner = halfWidthAt(track, s) + TUNNEL_SIDE;
    const c = posAt(track, s, 0), roof = tunnelRoof(c.x + Math.cos(c.theta) * (i ? (i === rows ? -0.1 : 0) : 0.1), c.z + Math.sin(c.theta) * (i ? (i === rows ? -0.1 : 0) : 0.1));
    const crown = 1.6 * smooth(0, 14, Math.min(s - t.s0, t.s1 - s));
    for (let k = 0; k <= cols; k++) {
      const u = (k / cols) * 2 - 1, lat = u * (inner + LID_OVER), p = posAt(track, s, lat), g = groundHeight(p.x, p.z), over = Math.abs(lat) - inner;
      let y = over < 0 ? Math.max(g, roof + crown * (1 - (lat / inner) ** 2) + 0.25 * Math.sin(lat * 0.9 + s * 0.31)) + 0.12 : g + 0.12;
      if (k === 0 || k === cols) y = g - 1.2;
      pos.push(p.x, y, p.z);
    }
  }
  const w = cols + 1;
  for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) { const a = i * w + k, b = a + w; index.push(a, a + 1, b, b, a + 1, b + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let k = 0; k < n.count; k++) { const ny = Math.max(0.3, n.getY(k)); col.push(...paint(pos[k * 3], pos[k * 3 + 2], pos[k * 3 + 1], Math.sqrt(1 - Math.min(1, ny * ny)) / ny)); }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const m = new THREE.Mesh(g, mat);
  m.receiveShadow = true;
  m.name = 'tunnelås';
  return m;
}

// ground: { mat, paint } = materialet til bakken, og fargen den har i (x, z) i høyden h med stigningen grade.
export function buildTunnels(track, ground) {
  const group = new THREE.Group(), look = LOOKS[terrainBiome()] ?? LOOKS.fjord;
  track.tunnels.forEach((t, n) => {
    const rand = mulberry(91 + n * 17 + Math.round(t.s0)), inside = new Shape(), walls = new Shape();
    lining(track, t, look, rand, inside);
    portal(track, t.s0, -1, look, rand, walls, inside);
    portal(track, t.s1, 1, look, rand, walls, inside);
    const tube = new THREE.Mesh(inside.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true }));
    tube.castShadow = true;
    tube.name = 'tunnel';
    const ends = new THREE.Mesh(walls.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }));
    ends.castShadow = ends.receiveShadow = true;
    ends.name = 'portal';
    group.add(tube, ends, lid(track, t, ground));
  });
  return group;
}
