// Utseendet til strand og palmer: tropisk kyst med gyllen sand, turkist hav, palmer, solsenger, strandhytter og seilbåter.
// Samme form på default-eksporten som fjord-visual.js.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../terrain.js';
import { HORIZON, mix, clamp01, mergeGeometries, canvasTex, instancedCells } from '../scenery-util.js';

// Bakkefarger (lineære RGB, ganges med den grå teksturen, så de er litt lysere enn de skal se ut).
const C_SAND = [0.78, 0.56, 0.26], C_SAND2 = [0.88, 0.68, 0.36], C_WET = [0.36, 0.25, 0.12];
const C_GRASS = [0.12, 0.34, 0.05], C_JUNGLE = [0.04, 0.2, 0.04], C_DRY = [0.3, 0.36, 0.09];
const C_ROCK = [0.34, 0.28, 0.2];
const C_BED_SHALLOW = [0.85, 0.7, 0.42], C_BED_DEEP = [0.05, 0.22, 0.26];

// Fargen til ett punkt i bakkenettet (se fjord-visual.js for ctx).
function groundColor({ h, grade, wob, patch, water, tint, x, z }) {
  const a = h - water; // høyde over havet
  if (a < 0) return mix(C_BED_SHALLOW, C_BED_DEEP, clamp01((-a - 0.4) / 8)); // lys sand under vann
  // Våt, mørk sand ved vannkanten, tørr gyllen sand lenger opp.
  let c = mix(C_SAND, C_SAND2, patch);
  c = mix(C_WET, c, clamp01(a / 0.9 + 0.1));
  // Gress og jungel innover (kanten bølger litt), tettere jo høyere og jo lenger fra stranda.
  const veg = clamp01((a - 3.2 - wob * 0.35) / 3.5);
  const jungle = clamp01((a - 8 + wob * 0.3) / 7);
  const grass = mix(mix(C_DRY, C_GRASS, patch), C_JUNGLE, jungle);
  // Sandstriper og tuer i vegetasjonen så det ikke blir flatt.
  const tuft = 0.5 + 0.5 * Math.sin(x * 0.09 + tint[2].a) * Math.sin(z * 0.083 + tint[3].b);
  c = mix(c, mix(grass, C_DRY, tuft * 0.3 * (1 - jungle)), veg);
  // Bare, solbrent fjell i bratte skråninger.
  return mix(c, C_ROCK, clamp01((grade - 0.55) / 0.5) * 0.8);
}

// Bygger et indeksert nett fra rutenett av punkter (rader x kolonner) med én vertexfarge.
function strip(rows, cols, point, color) {
  const pos = [], col = [], idx = [];
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      pos.push(...point(i / (rows - 1), j / (cols - 1)));
      col.push(...color(i / (rows - 1), j / (cols - 1)));
    }
  }
  for (let i = 0; i < rows - 1; i++) {
    for (let j = 0; j < cols - 1; j++) {
      const a = i * cols + j, b = a + 1, c = a + cols, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// Maler en geometri med én farge.
function paint(g, [r, gg, b]) {
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gg; c[i + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
}

// Gjør en geometri klar til sammenslåing: uindeksert og uten uv.
function flat(g) {
  const n = g.index ? g.toNonIndexed() : g;
  n.deleteAttribute('uv');
  return n;
}

// Én palme: bøyd, ringete stamme og 6–9 buede blad. Alle deler får vertexfarge, så hele palmen er én tegning.
function palmGeometry(rand, height, bend) {
  const rings = 15, sides = 6;
  const trunk = new THREE.BufferGeometry();
  const pos = [], col = [], idx = [];
  const centre = (t) => [bend * t * t, height * t];
  for (let i = 0; i < rings; i++) {
    const t = i / (rings - 1), [cx, cy] = centre(t);
    const bump = i % 2 ? 1.14 : 1; // ringene
    const r = (0.62 - 0.3 * t) * bump * (t < 0.12 ? 1.5 - 3.5 * t : 1); // litt bredere foten
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      pos.push(cx + Math.cos(a) * r, cy, Math.sin(a) * r);
      const s = i % 2 ? 0.85 : 1;
      col.push(0.32 * s, 0.2 * s, 0.1 * s);
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let k = 0; k < sides; k++) {
      const a = i * sides + k, b = i * sides + ((k + 1) % sides), c = a + sides, d = b + sides;
      idx.push(a, b, c, b, d, c);
    }
  }
  trunk.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  trunk.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  trunk.setIndex(idx);
  trunk.computeVertexNormals();

  const [tx, ty] = centre(1);
  const parts = [trunk];
  const n = 6 + Math.floor(rand() * 4);
  for (let f = 0; f < n; f++) {
    const len = 6.5 + rand() * 2.8, rise = 1.5 + rand() * 2.6, droop = 4.2 + rand() * 3.2, wid = 1.05 + rand() * 0.4;
    const shade = 0.8 + rand() * 0.4;
    const frond = strip(7, 5, (t, u) => {
      const w = Math.sin(Math.PI * Math.pow(t, 0.7)) * wid * (u - 0.5) * 2;
      return [len * t, rise * Math.sin(t * 2.2) - droop * t * t + Math.abs(w) * 0.35, w];
    }, (t) => [0.05 * shade + 0.04 * t, 0.3 * shade - 0.06 * t, 0.04 * shade]);
    frond.rotateY((f / n) * Math.PI * 2 + rand() * 0.5);
    frond.translate(tx, ty + 0.2, 0);
    parts.push(frond);
  }
  return mergeGeometries(parts);
}

// Palmer: tettest nær strandkanten og på knausene, glissent innover.
function palms(track, cx, cz, inner, rand, levels, out) {
  const W = levels.water;
  const variants = [palmGeometry(rand, 9, 3.5), palmGeometry(rand, 12.5, -5), palmGeometry(rand, 7, 2), palmGeometry(rand, 10.5, 6)];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
  const mask = Array.from({ length: 3 }, () => ({ fx: 0.004 + rand() * 0.008, fz: 0.004 + rand() * 0.008, p: rand() * 6.3 }));
  const items = [];
  for (let tries = 0; tries < 40000 && items.length < 1700; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.97, z = cz + (rand() * 2 - 1) * inner * 0.97;
    const d = roadDistance(x, z);
    if (d < track.wallLat + 4) continue;
    const h = groundHeight(x, z), a = h - W;
    if (a < 0.7) continue;
    let m = 0;
    for (const w of mask) m += Math.sin(x * w.fx + w.p) * Math.cos(z * w.fz - w.p);
    // Strandkanten (0,7–7 m over havet) er tettest, og de lave klippene/knausene får en klynge.
    const p = (a < 7 ? 1 : 0.12 + 0.88 * Math.exp(-(a - 7) / 9)) * (0.35 + 0.3 * m / 3 + 0.35) * (d > track.wallLat + 90 ? 0.6 : 1);
    if (rand() > p * 0.8) continue;
    const g = Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;
    if (g > 0.6) continue;
    items.push({ x, y: h - 0.4, z, v: Math.floor(rand() * variants.length), s: 0.7 + rand() * 0.7, rot: rand() * 6.3, tx: (rand() - 0.5) * 0.18, tz: (rand() - 0.5) * 0.18, c: rand() });
  }
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  variants.forEach((geo, k) => {
    instancedCells(items.filter((t) => t.v === k), geo, mat, (t, m4) => {
      e.set(t.tx, t.rot, t.tz, 'YXZ');
      q.setFromEuler(e);
      m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s, t.s * (0.85 + t.c * 0.3), t.s));
    }, (t, c) => c.setRGB(0.85 + t.c * 0.3, 0.9 + t.c * 0.2, 0.8 + t.c * 0.2), out);
  });
}

// Stein og blokker ved kysten.
function rocks(track, cx, cz, inner, rand, levels, out) {
  const W = levels.water;
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const items = [];
  for (let tries = 0; tries < 12000 && items.length < 260; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.95, z = cz + (rand() * 2 - 1) * inner * 0.95;
    const d = roadDistance(x, z), h = groundHeight(x, z);
    if (d < track.wallLat + 3 || h < W - 1.2 || h > W + 3.5) continue;
    items.push({ x, y: h, z, s: (0.6 + rand() ** 3 * 3) * (d < track.wallLat + 20 ? 0.6 : 1), r: [rand(), rand(), rand()], c: rand() });
  }
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(items, geo, mat, (t, m4) => {
    e.set(t.r[0] * 6, t.r[1] * 6, t.r[2] * 6);
    q.setFromEuler(e);
    m4.compose(v.set(t.x, t.y + t.s * 0.2, t.z), q, sc.set(t.s * (1 + t.r[0] * 0.6), t.s * (0.55 + t.r[1] * 0.4), t.s * (1 + t.r[2] * 0.5)));
  }, (t, c) => c.setRGB(0.3 + t.c * 0.12, 0.26 + t.c * 0.1, 0.2 + t.c * 0.08), out);
}

// Små steder med solsenger, parasoller og strandhytter på stranda ved veien.
function beachLife(track, cx, cz, inner, rand, levels, out) {
  const W = levels.water;
  const slope = (x, z) => Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;
  // Retningen mot nærmeste vann (for å vende hyttene og solsengene mot havet).
  const seaDir = (x, z) => {
    for (const r of [8, 16, 30, 55, 90]) {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        if (groundHeight(x + Math.cos(a) * r, z + Math.sin(a) * r) < W) return a;
      }
    }
    return null;
  };
  const centres = [];
  for (let tries = 0; tries < 9000 && centres.length < 14; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.9, z = cz + (rand() * 2 - 1) * inner * 0.9;
    const h = groundHeight(x, z);
    if (h < W + 0.9 || h > W + 3.2 || slope(x, z) > 0.12 || roadDistance(x, z) < track.wallLat + 8) continue;
    const dir = seaDir(x, z);
    if (dir === null || centres.some((c) => Math.hypot(c.x - x, c.z - z) < 110)) continue;
    centres.push({ x, z, dir });
  }
  const beds = [], umbrellas = [], huts = [];
  const free = (list, x, z, gap) => !list.some((o) => Math.hypot(o.x - x, o.z - z) < gap);
  for (const c of centres) {
    if (rand() < 0.4) {
      // Strandhytte (på pæler) med noen solsenger foran.
      const x = c.x - Math.cos(c.dir) * 12, z = c.z - Math.sin(c.dir) * 12, h = groundHeight(x, z);
      if (h > W + 0.8 && slope(x, z) < 0.25 && roadDistance(x, z) > track.wallLat + 6) huts.push({ x, z, y: h, rot: -c.dir + Math.PI / 2, s: 0.9 + rand() * 0.4, c: rand() });
    }
    const n = 3 + Math.floor(rand() * 5);
    for (let k = 0; k < n; k++) {
      const x = c.x + (rand() - 0.5) * 30, z = c.z + (rand() - 0.5) * 30, h = groundHeight(x, z);
      if (h < W + 0.7 || h > W + 3.6 || slope(x, z) > 0.2 || roadDistance(x, z) < track.wallLat + 5) continue;
      if (!free(beds, x, z, 4.5)) continue;
      beds.push({ x, z, y: h, rot: -c.dir + Math.PI / 2 + (rand() - 0.5) * 0.4, c: rand() });
      if (rand() < 0.65) umbrellas.push({ x: x + Math.cos(c.dir) * 0.2 - Math.sin(c.dir) * 2.2, z: z + Math.sin(c.dir) * 0.2 + Math.cos(c.dir) * 2.2, y: h, rot: rand() * 6.3, c: rand() });
    }
  }
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), sc = new THREE.Vector3(1, 1, 1);
  const rotY = (t, m4, s = 1, dy = 0) => {
    q.setFromAxisAngle(up, t.rot);
    m4.compose(v.set(t.x, t.y + dy, t.z), q, sc.set(s, s, s));
  };
  if (beds.length) {
    const board = new THREE.BoxGeometry(0.8, 0.12, 2).translate(0, 0.35, 0);
    const back = new THREE.BoxGeometry(0.8, 0.1, 0.9).rotateX(-0.9).translate(0, 0.65, -0.95);
    const legs = new THREE.BoxGeometry(0.7, 0.3, 1.8).translate(0, 0.15, 0);
    const geo = mergeGeometries([board, back, legs]);
    instancedCells(beds, geo, new THREE.MeshStandardMaterial({ roughness: 0.7 }), (t, m4) => rotY(t, m4, 1.25), (t, c) => {
      const pal = [[0.9, 0.9, 0.85], [0.1, 0.5, 0.65], [0.85, 0.25, 0.2], [0.95, 0.7, 0.15]][Math.floor(t.c * 4)];
      return c.setRGB(...pal);
    }, out);
  }
  if (umbrellas.length) {
    const pole = flat(paint(new THREE.CylinderGeometry(0.05, 0.05, 3, 5).translate(0, 1.5, 0), [0.9, 0.85, 0.7]));
    // Stripete kalott (annenhver kile hvit).
    const top = flat(new THREE.ConeGeometry(1.9, 0.7, 8, 1, true).translate(0, 3.1, 0));
    const colors = new Float32Array(top.attributes.position.count * 3);
    for (let i = 0; i < top.attributes.position.count; i++) colors.set(Math.floor(i / 3) % 2 ? [1, 0.18, 0.12] : [1, 1, 1], i * 3);
    top.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const geo = mergeGeometries([pole, top]);
    instancedCells(umbrellas, geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }),
      (t, m4) => { rotY(t, m4, 1.1); }, (t, c) => c.setRGB(1, 0.95 + t.c * 0.05, 0.9 + t.c * 0.1), out);
  }
  if (huts.length) {
    const deck = paint(new THREE.BoxGeometry(6, 0.3, 5).translate(0, 1.1, 0), [0.55, 0.38, 0.2]);
    const walls = paint(new THREE.BoxGeometry(5, 2.6, 4).translate(0, 2.5, 0), [0.9, 0.78, 0.55]);
    const roof = paint(new THREE.ConeGeometry(4.6, 2.2, 4, 1).rotateY(Math.PI / 4).scale(1.1, 1, 0.9).translate(0, 4.9, 0), [0.42, 0.26, 0.08]);
    const door = paint(new THREE.BoxGeometry(1.1, 1.8, 0.1).translate(0, 2.0, 2.02), [0.35, 0.2, 0.1]);
    const posts = [-2.6, 2.6].flatMap((px) => [-2.1, 2.1].map((pz) => paint(new THREE.CylinderGeometry(0.15, 0.15, 3, 5).translate(px, 0, pz), [0.3, 0.2, 0.1])));
    const geo = mergeGeometries([deck, walls, roof, door, ...posts].map(flat));
    instancedCells(huts, geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true }),
      (t, m4) => rotY(t, m4, t.s, 0.2), (t, c) => c.setRGB(0.9 + t.c * 0.1, 0.95, 1), out);
  }
}

// Bøyer, seilbåter og surfebrett i vannet.
function sea(track, cx, cz, inner, rand, levels, out) {
  const W = levels.water;
  const buoys = [], boats = [], boards = [];
  for (let tries = 0; tries < 9000 && (buoys.length < 40 || boats.length < 12); tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.95, z = cz + (rand() * 2 - 1) * inner * 0.95;
    const depth = W - groundHeight(x, z);
    if (depth < 0.8) continue;
    // Nær land (grunt vann): bøyer og surfebrett. Litt lenger ute: seilbåter.
    if (depth < 3.5 && buoys.length < 40 && rand() < 0.5) buoys.push({ x, z, c: rand() });
    else if (depth < 3.5 && boards.length < 24 && rand() < 0.3) boards.push({ x, z, rot: rand() * 6.3, c: rand() });
    else if (depth > 3 && depth < 40 && boats.length < 12 && rand() < 0.15) boats.push({ x, z, rot: rand() * 6.3, c: rand(), s: 0.9 + rand() * 0.6 });
  }
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  if (buoys.length) {
    const geo = new THREE.SphereGeometry(0.55, 8, 6).translate(0, 0.1, 0);
    instancedCells(buoys, geo, new THREE.MeshStandardMaterial({ roughness: 0.5 }),
      (t, m4) => m4.compose(v.set(t.x, W, t.z), q.identity(), sc),
      (t, c) => (t.c < 0.5 ? c.setRGB(0.9, 0.12, 0.08) : c.setRGB(0.95, 0.95, 0.9)), out, { shadow: false });
  }
  if (boards.length) {
    const geo = new THREE.BoxGeometry(0.6, 0.1, 2.4).translate(0, 0.05, 0);
    instancedCells(boards, geo, new THREE.MeshStandardMaterial({ roughness: 0.4 }),
      (t, m4) => { q.setFromAxisAngle(up, t.rot); m4.compose(v.set(t.x, W + 0.02, t.z), q, sc); },
      (t, c) => [c.setRGB(1, 0.8, 0.1), c.setRGB(0.1, 0.8, 0.9), c.setRGB(1, 0.3, 0.5)][Math.floor(t.c * 3)], out, { shadow: false });
  }
  if (boats.length) {
    const hull = paint(new THREE.BoxGeometry(7, 1.1, 2.4).translate(0, 0.2, 0), [1, 1, 1]);
    const mast = paint(new THREE.CylinderGeometry(0.08, 0.08, 9, 5).translate(0.5, 5, 0), [0.8, 0.8, 0.8]);
    const sail = new THREE.BufferGeometry();
    sail.setAttribute('position', new THREE.Float32BufferAttribute([0.4, 9, 0, 0.4, 1.5, 0, -3.2, 1.5, 0], 3));
    sail.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
    paint(sail, [1.6, 1.6, 1.55]);
    const geo = mergeGeometries([hull, mast, sail].map(flat));
    instancedCells(boats, geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, side: THREE.DoubleSide }),
      (t, m4) => { q.setFromAxisAngle(up, t.rot); m4.compose(v.set(t.x, W + 0.1, t.z), q, sc.set(t.s, t.s, t.s)); },
      (t, c) => (t.c < 0.3 ? c.setRGB(0.9, 0.35, 0.3) : t.c < 0.6 ? c.setRGB(0.6, 0.85, 1) : c.setRGB(1, 1, 1)), out);
  }
}

// Grunt vann: gjennomsiktig turkis hinne rett over havflaten med innfarging mot land og skum ved kanten.
// (Selve havet er ugjennomsiktig i scenery.js, så den lyse lagunefargen tegnes som et eget nett.)
function shallows(track, cx, cz, inner, levels, out) {
  const W = levels.water, n = 240, size = inner * 2, step = size / n, x0 = cx - inner, z0 = cz - inner;
  const depth = new Float32Array((n + 1) * (n + 1));
  for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) depth[j * (n + 1) + i] = W - groundHeight(x0 + i * step, z0 + j * step);
  const pos = [], col = [], idx = [];
  const used = new Map();
  const vert = (i, j) => {
    const key = j * (n + 1) + i;
    if (used.has(key)) return used.get(key);
    const d = depth[key];
    // Alfa: skum helt ved kanten, så lys turkis som tones ut mot dypet.
    const foam = clamp01(1 - Math.abs(d - 0.15) / 0.7);
    const lagoon = clamp01(1 - d / 4.5) * (d > 0 ? 1 : 0) * 0.75;
    const a = Math.max(lagoon, foam * 0.9);
    const r = 0.08 + 0.85 * foam, g = 0.8 + 0.2 * foam, b = 0.78 + 0.2 * foam;
    pos.push(x0 + i * step, W + 0.04, z0 + j * step);
    col.push(r, g, b, a);
    used.set(key, pos.length / 3 - 1);
    return pos.length / 3 - 1;
  };
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = j * (n + 1) + i;
      const ds = [depth[k], depth[k + 1], depth[k + n + 1], depth[k + n + 2]];
      if (!ds.some((d) => d > -0.3 && d < 7.5) || ds.every((d) => d < -0.3) || ds.every((d) => d > 7.5)) continue;
      const a = vert(i, j), b = vert(i + 1, j), c = vert(i, j + 1), d = vert(i + 1, j + 1);
      idx.push(a, c, b, b, c, d);
    }
  }
  if (!idx.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  out.add(mesh);
}

// Tette, hvite haugskyer med litt blågrå bunn.
function clouds(cx, cz, inner, rand, levels, out) {
  const tex = canvasTex(256, (g, s) => {
    for (let i = 0; i < 38; i++) {
      const x = s * (0.18 + rand() * 0.64), y = s * (0.42 + rand() * 0.2 - Math.abs(x / s - 0.5) * 0.25), r = s * (0.09 + rand() * 0.13);
      const grad = g.createRadialGradient(x, y, 0, x, y, r);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.7, 'rgba(255,255,255,.9)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
    }
    // Skygget bunn.
    g.globalCompositeOperation = 'source-atop';
    const sh = g.createLinearGradient(0, s * 0.35, 0, s * 0.72);
    sh.addColorStop(0, 'rgba(210,225,245,0)');
    sh.addColorStop(1, 'rgba(160,185,215,.65)');
    g.fillStyle = sh;
    g.fillRect(0, 0, s, s);
  });
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, opacity: 1 });
  for (let i = 0; i < 60; i++) {
    const a = rand() * Math.PI * 2, r = inner * 0.2 + rand() * (HORIZON * 0.85);
    const sp = new THREE.Sprite(mat);
    const w = 320 + rand() * 480;
    sp.scale.set(w, w * 0.5, 1);
    sp.position.set(cx + Math.cos(a) * r, levels.base + 260 + rand() * 260, cz + Math.sin(a) * r);
    out.add(sp);
  }
}

export default {
  sky: [[0, '#1763c9'], [0.4, '#3b92e6'], [0.75, '#8cc6f2'], [1, '#d6ecf5']],
  env: { horizon: [0.8, 0.92, 0.96], zenith: [0.1, 0.4, 0.9], below: [0.08, 0.3, 0.32] },
  fog: { color: 0xb9e0ea, near: 700, far: 5200 }, // lett varm dis
  hemi: { sky: 0xcfe8ff, ground: 0xd9bf8a, intensity: 1.25 },
  sunColor: 0xfff0d0,
  sunIntensity: 4,
  sunGlow: 0xffe9b8,
  exposure: 1.2,
  water: { color: 0x0c9cb4, roughness: 0.05, normalScale: 0.4, envMapIntensity: 0.9 },
  groundColor,
  decorate(ctx) {
    const { track, cx, cz, inner, rand, levels, group } = ctx;
    palms(track, cx, cz, inner, rand, levels, group);
    rocks(track, cx, cz, inner, rand, levels, group);
    beachLife(track, cx, cz, inner, rand, levels, group);
    sea(track, cx, cz, inner, rand, levels, group);
    shallows(track, cx, cz, inner, levels, group);
    clouds(cx, cz, inner, rand, levels, group);
  },
};
