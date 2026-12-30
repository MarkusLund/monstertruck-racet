// Utseendet til ørken: varm sand med lagdelt rød/oker klippe, kaktuser, tørre busker, steiner, døde trær og høye tynne skyer.
// Samme form på default-eksporten som fjord-visual.js.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, mergeGeometries, instancedCells } from '../scenery-util.js';

// Bakkefarger (lineære RGB, ganges med den grå teksturen).
const C_SAND = [0.62, 0.36, 0.15], C_SAND2 = [0.7, 0.44, 0.19], C_DUNE = [0.78, 0.5, 0.22], C_PACKED = [0.5, 0.28, 0.12];
const C_RED = [0.36, 0.1, 0.045], C_OCHRE = [0.5, 0.22, 0.06], C_ORANGE = [0.55, 0.26, 0.07], C_CREAM = [0.62, 0.42, 0.22];
const C_SCRUB = [0.3, 0.25, 0.09];

const slopeAt = (x, z) => Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;

// Fargen (lineær RGB-array) til ett punkt i bakkenettet. ctx: se fjord-visual.js.
function groundColor({ h, rel, grade, cav, wob, patch, x, z, tint }) {
  // Sand med store, rolige flekker (lysere dynekam, mørkere kompakt sand i søkk).
  let c = mix(C_SAND, C_SAND2, patch);
  c = mix(c, C_DUNE, clamp01(0.5 + wob / 14) * 0.55);
  c = mix(c, C_PACKED, clamp01(cav * 4) * 0.7);
  // Vindriller: fine striper tvers over vindretningen, svakest i bratte partier.
  const ripple = Math.sin((x * 0.9 + z * 0.35) * 1.1 + Math.sin(x * 0.06 + tint[0].a) * 3 + Math.sin(z * 0.11 + tint[1].b) * 2);
  const rip = 1 + 0.07 * ripple * (1 - clamp01(grade / 0.5));
  // Lagdelt klippe: striper i høyden (rød, oker, oransje, krem) som vrir seg litt i sideretning.
  const band = h * 0.34 + Math.sin(x * 0.007 + tint[2].a) * 1.6 + Math.sin(z * 0.009 + tint[3].b) * 1.3;
  const bi = (Math.floor(band) % 4 + 4) % 4;
  const layer = [C_RED, C_ORANGE, C_OCHRE, C_CREAM][bi];
  const layer2 = mix(layer, [C_ORANGE, C_RED, C_CREAM, C_OCHRE][bi], 0.35 + 0.3 * Math.sin(band * 6.3));
  const rock = clamp01((grade - 0.32) / 0.35);
  c = mix(c, layer2, rock);
  // Mesa-topper (flate partier høyt oppe): lysere sandstein.
  c = mix(c, C_CREAM, clamp01((rel - 40) / 25) * clamp01((0.35 - grade) / 0.25) * 0.5);
  // Spredte tørre flekker (gress/tuer) på flat sand.
  c = mix(c, C_SCRUB, clamp01(Math.sin(x * 0.031 + tint[1].a) * Math.sin(z * 0.027 + tint[0].b) * 1.6 - 0.6) * (1 - rock) * 0.5);
  return c.map((v) => v * rip);
}

const paint = (g, r, gg, b) => {
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gg; c[i + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};

// Felles plassering: posisjon, drei rundt y og skaler.
const placer = () => {
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  return (t, m4) => {
    q.setFromAxisAngle(up, t.rot);
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s * (t.sx ?? 1), t.s * (t.sy ?? 1), t.s * (t.sx ?? 1)));
  };
};

// Trekker tilfeldige punkter på flat nok grunn utenfor veien. mask gir klynger (0..1).
function scatter({ track, cx, cz, inner, rand }, count, tries, { minD = 4, maxSlope = 0.35, maxD = Infinity, keep = () => 1 }) {
  const items = [];
  const mask = Array.from({ length: 3 }, () => ({ fx: 0.003 + rand() * 0.009, fz: 0.003 + rand() * 0.009, p: rand() * 6.3 }));
  for (let i = 0; i < tries && items.length < count; i++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.95, z = cz + (rand() * 2 - 1) * inner * 0.95;
    const d = roadDistance(x, z);
    if (d < track.wallLat + minD || d > maxD) continue;
    let m = 0;
    for (const w of mask) m += Math.sin(x * w.fx + w.p) * Math.cos(z * w.fz - w.p);
    if (m / 3 + 0.45 < rand() * 0.9) continue;
    if (slopeAt(x, z) > maxSlope) continue;
    const h = groundHeight(x, z);
    if (rand() > keep(h, d)) continue;
    items.push({ x, y: h, z, rot: rand() * 6.3, shade: rand(), d });
  }
  return items;
}

// Saguaro-lignende kaktus: stamme med avrundet topp og 0–2 armer (vannrett stykke og så opp).
function cactusGeo() {
  const parts = [];
  const green = [0.12, 0.3, 0.1];
  const cyl = (rt, rb, h, x, y, z, rz = 0) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, 8);
    if (rz) g.rotateZ(rz);
    g.translate(x, y, z);
    return paint(g, ...green);
  };
  const ball = (r, x, y, z) => {
    const g = new THREE.SphereGeometry(r, 8, 6);
    g.translate(x, y, z);
    return paint(g, ...green);
  };
  parts.push(cyl(0.55, 0.62, 7, 0, 3.5, 0), ball(0.55, 0, 7, 0));
  // Venstre arm
  parts.push(cyl(0.34, 0.34, 1.7, -1.35, 3.1, 0, Math.PI / 2), ball(0.34, -2.2, 3.1, 0), cyl(0.34, 0.36, 2.9, -2.2, 4.55, 0), ball(0.34, -2.2, 6, 0));
  // Høyre arm, høyere og kortere
  parts.push(cyl(0.3, 0.3, 1.4, 1.2, 4.4, 0, Math.PI / 2), ball(0.3, 1.9, 4.4, 0), cyl(0.3, 0.32, 2.1, 1.9, 5.45, 0), ball(0.3, 1.9, 6.5, 0));
  return mergeGeometries(parts);
}

function cacti(ctx, out) {
  const { rand } = ctx;
  const items = scatter(ctx, 650, 22000, { minD: 5, maxSlope: 0.3, keep: (h, d) => (d < 90 ? 0.55 : 0.9) })
    .map((t) => ({ ...t, y: t.y - 0.3, s: 0.85 + rand() * 0.9, sx: 0.85 + rand() * 0.3, sy: 0.9 + rand() * 0.25 }));
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.85, vertexColors: true });
  instancedCells(items, cactusGeo(), mat, placer(), (t, c) => c.setRGB(0.8 + t.shade * 0.4, 0.9 + t.shade * 0.25, 0.7 + t.shade * 0.4), out);
}

// Tørre busker (mørke, lave kuler), sandtufter og tumbleweed (lyse nøster).
function scrub(ctx, out) {
  const { rand } = ctx;
  const bushGeo = mergeGeometries([[0, 0, 0, 1], [0.7, 0.1, 0.4, 0.7], [-0.6, 0.05, -0.5, 0.65]].map(([x, y, z, r]) => {
    const g = new THREE.IcosahedronGeometry(r, 1);
    g.scale(1, 0.62, 1);
    g.translate(x, 0.45 + y, z);
    return g;
  }));
  const bushes = scatter(ctx, 1500, 26000, { minD: 3, maxSlope: 0.45 }).map((t) => ({ ...t, y: t.y - 0.1, s: 0.6 + rand() ** 2 * 1.3 }));
  const bushMat = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
  instancedCells(bushes, bushGeo, bushMat, placer(), (t, c) => c.setRGB(0.22 + t.shade * 0.14, 0.2 + t.shade * 0.1, 0.07 + t.shade * 0.04), out, { shadow: false });

  // Sandtufter: små kjegler med gress som peker opp.
  const tuftGeo = mergeGeometries([[0, 0, 0, 0.5, 1.5], [0.25, 0.1, 0.1, 0.35, 1.1], [-0.2, 0.2, -0.1, 0.4, 1.2], [0.05, -0.2, 0.25, 0.3, 0.9]].map(([x, z, r, w, h]) => {
    const g = new THREE.ConeGeometry(w * 0.5, h, 5);
    g.rotateZ(r * 0.6);
    g.translate(x, h / 2, z);
    return g;
  }));
  const tufts = scatter(ctx, 1100, 24000, { minD: 2.5, maxSlope: 0.4, maxD: 140 }).map((t) => ({ ...t, y: t.y - 0.05, s: 0.45 + rand() * 0.6 }));
  instancedCells(tufts, tuftGeo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), placer(),
    (t, c) => c.setRGB(0.38 + t.shade * 0.16, 0.34 + t.shade * 0.12, 0.12 + t.shade * 0.05), out, { shadow: false });

  // Tumbleweed: lyse, uregelmessige nøster som ligger løst.
  const weedGeo = new THREE.IcosahedronGeometry(0.9, 1);
  const pos = weedGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const k = 0.78 + 0.35 * Math.sin(i * 12.9898) ** 2;
    pos.setXYZ(i, pos.getX(i) * k, pos.getY(i) * k, pos.getZ(i) * k);
  }
  weedGeo.computeVertexNormals();
  const weeds = scatter(ctx, 140, 12000, { minD: 4, maxSlope: 0.3 }).map((t) => ({ ...t, y: t.y + 0.5, s: 0.7 + rand() * 0.7 }));
  instancedCells(weeds, weedGeo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), placer(),
    (t, c) => c.setRGB(0.55 + t.shade * 0.15, 0.4 + t.shade * 0.12, 0.2), out, { shadow: false });
}

// Røde og okerfargede steinblokker, noen stablet i små ur.
function rocks(ctx, out) {
  const { rand, track } = ctx;
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const items = scatter(ctx, 520, 14000, { minD: 2.5, maxSlope: 0.7 }).map((t) => ({
    ...t, s: (0.5 + rand() ** 3 * 4) * (t.d < track.wallLat + 18 ? 0.45 : 1), r: [rand(), rand(), rand()],
  }));
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(items, geo, mat, (t, m4) => {
    e.set(t.r[0] * 6, t.r[1] * 6, t.r[2] * 6);
    q.setFromEuler(e);
    m4.compose(v.set(t.x, t.y + t.s * 0.25, t.z), q, sc.set(t.s * (1 + t.r[0] * 0.6), t.s * (0.6 + t.r[1] * 0.5), t.s * (1 + t.r[2] * 0.5)));
  }, (t, c) => c.setRGB(0.36 + t.shade * 0.16, 0.14 + t.shade * 0.1, 0.07 + t.shade * 0.04), out);
}

// Døde, bleke trær: knotete stamme med noen få grener.
function deadTrees(ctx, out) {
  const { rand } = ctx;
  const bark = [0.5, 0.42, 0.33];
  const limb = (rt, rb, h, x, y, rz) => {
    const g = new THREE.CylinderGeometry(rt, rb, h, 5);
    g.translate(0, h / 2, 0);
    g.rotateZ(rz);
    g.translate(x, y, 0);
    return paint(g, ...bark);
  };
  const geo = mergeGeometries([limb(0.22, 0.42, 5.2, 0, 0, 0.06), limb(0.1, 0.18, 2.6, 0.1, 3.1, -0.9), limb(0.08, 0.14, 2.2, 0, 4.4, 0.8), limb(0.06, 0.1, 1.5, 0.2, 2.2, 1.0)]);
  const items = scatter(ctx, 110, 20000, { minD: 8, maxSlope: 0.3 }).map((t) => ({ ...t, y: t.y - 0.3, s: 0.8 + rand() * 0.7 }));
  instancedCells(items, geo, new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, vertexColors: true }), placer(), null, out);
}

export default {
  // Dusere, lysere varm himmel: blekblå øverst, sandfarget mot horisonten.
  sky: [[0, '#5b92cc'], [0.4, '#a2c1d8'], [0.72, '#ecdcb6'], [1, '#f1d9a8']],
  env: { horizon: [0.95, 0.8, 0.58], zenith: [0.32, 0.5, 0.78], below: [0.45, 0.28, 0.14] },
  fog: { color: 0xe2c597, near: 350, far: 3600 }, // sandfarget dis
  hemi: { sky: 0xffe6bd, ground: 0x9a5a28, intensity: 1.2 },
  sunColor: 0xffd49a,
  sunIntensity: 4.2,
  sunGlow: 0xffe2a8,
  exposure: 1.15,
  water: null,
  clouds: { cover: 0.24, color: 0xfff6e6, shade: 0xd9bd98, scale: 0.6, opacity: 0.75 },
  road: { asphalt: 0x6c6560, dust: 0xd9a566, dustAmount: 0.75, shoulder: 0xb67d42 },
  groundColor,
  moods: [
    { // Solnedgang: rødglødende klipper og lange skygger.
      sky: [[0, '#3b3f78'], [0.36, '#8a5c8e'], [0.62, '#e2775c'], [0.84, '#ffa95a'], [1, '#ffd07a']],
      env: { horizon: [1.0, 0.58, 0.3], zenith: [0.3, 0.26, 0.5], below: [0.4, 0.2, 0.1] },
      fog: { color: 0xdc8f5c, near: 320, far: 3600 },
      hemi: { sky: 0xe2b0b8, ground: 0x8a4526, intensity: 1.15 },
      sunColor: 0xff9650, sunIntensity: 4.8, sunGlow: 0xffb35c, sunDir: [-95, 30, 30], exposure: 1.12,
      clouds: { cover: 0.42, color: 0xffb98a, shade: 0x8c4f6e, scale: 0.6, opacity: 0.9 },
    },
    { // Dyp blå middag: klar luft, høy sol og drivende haugskyer.
      sky: [[0, '#1f62b8'], [0.45, '#5a9ad6'], [0.8, '#b9d4e2'], [1, '#e8dcc0']],
      env: { horizon: [0.92, 0.86, 0.7], zenith: [0.16, 0.4, 0.78], below: [0.45, 0.28, 0.14] },
      fog: { color: 0xd9ccb0, near: 520, far: 4600 },
      hemi: { sky: 0xdbe6f2, ground: 0x9a5a28, intensity: 1.15 },
      sunColor: 0xffe6c4, sunIntensity: 4.3, sunGlow: 0xfff0cc, sunDir: [-60, 105, 45], exposure: 1.08,
      clouds: { cover: 0.4, color: 0xffffff, shade: 0xa9b4c4, scale: 1.1 },
    },
  ],
  decorate(ctx) {
    const { group } = ctx;
    cacti(ctx, group);
    scrub(ctx, group);
    rocks(ctx, group);
    deadTrees(ctx, group);
  },
};
