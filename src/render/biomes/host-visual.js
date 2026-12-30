// Utseendet til høstskog: bjørk, osp og lønn i gult, oransje og rødt mellom mørk gran, i lavt og gyllent kveldslys.
// Røde låver, høyballer, steingjerder, tjern, tåkedrag og løv som faller. Samme form på default-eksporten som fjord-visual.js.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, lerp, mergeGeometries, instancedCells, canvasTex } from '../scenery-util.js';
import { makeScatter, placer, paint, slopeAt, groundPatches, skyDome, drift, puffs } from './landscape-util.js';
import { meadow } from '../../sim/biomes/host.js';

// Bakkefarger (lineære RGB, ganges med den grå teksturen).
const C_MOSS = [0.09, 0.125, 0.03], C_LITTER = [0.36, 0.16, 0.035], C_HEATH = [0.27, 0.085, 0.04], C_GRASS = [0.17, 0.225, 0.045];
const C_STUBBLE = [0.62, 0.43, 0.13], C_ROCK = [0.2, 0.2, 0.235], C_BLUE = [0.1, 0.12, 0.23], C_SHORE = [0.17, 0.13, 0.07], C_BED = [0.05, 0.045, 0.03], C_SNOW = [0.85, 0.82, 0.86];
const SUN = [-95, 58, 55]; // retningen mot den lave kveldssola
// Løvfargene: bjørk (gul), osp (oransje) og lønn (rød), og grana (mørk grønn).
const LEAVES = { birch: [[0.86, 0.5, 0.04], [0.74, 0.55, 0.07], [0.95, 0.4, 0.03]], aspen: [[0.95, 0.27, 0.02], [0.9, 0.36, 0.025]], maple: [[0.68, 0.055, 0.02], [0.85, 0.13, 0.02], [0.5, 0.03, 0.025]] };
const C_CANOPY = [0.2, 0.13, 0.03]; // snittfargen på skogen helt i det fjerne
const FAR_TREES = [[0.035, 0.07, 0.03], [0.04, 0.085, 0.035], [0.5, 0.26, 0.03], [0.5, 0.15, 0.02], [0.045, 0.08, 0.03], [0.32, 0.07, 0.02]];

// Tilfeldig tall 0..1 fra en posisjon (samme hver gang).
const hash = (x, z) => { const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453; return s - Math.floor(s); };

// Fargen (lineær RGB-array) til ett punkt i bakkenettet. ctx: se fjord-visual.js.
function groundColor({ h, rel, grade, wob, patch, water, x, z }) {
  const field = meadow(x, z), away = roadDistance(x, z);
  // Skogbunn: mose, løv og rød lyng i flekker.
  const leaf = Math.sin(x * 0.09 + Math.sin(z * 0.06) * 2) * Math.cos(z * 0.083 + Math.sin(x * 0.05) * 2);
  let c = mix(C_MOSS, C_GRASS, patch * 0.8);
  c = mix(c, C_LITTER, clamp01(0.3 + leaf * 0.8) * 0.7);
  c = mix(c, C_HEATH, clamp01((wob - 1) / 9) * 0.55);
  // Jorder: gyllen stubb i striper etter treskeren.
  c = mix(c, mix(C_STUBBLE, C_GRASS, clamp01(0.5 + 1.2 * Math.sin((x * 0.8 + z * 0.6) * 0.35)) * 0.45), field);
  // Langt unna er det skog overalt (trærne selv tegnes bare nær banen): spraglete tretopper.
  const canopy = clamp01((away - 150) / 60) * (1 - field) * clamp01((125 - rel) / 45);
  if (canopy > 0) {
    const k = hash(Math.round(x), Math.round(z)), stand = Math.sin(x * 0.0047 + 1.7) * Math.cos(z * 0.0058 - 0.6);
    const pick = FAR_TREES[Math.floor(clamp01(k * 0.7 + 0.3 * (0.5 + stand * 0.5)) * 5.99)];
    c = mix(c, mix(pick, C_CANOPY, away > 900 ? 0.8 : 0), canopy * 0.92);
  }
  c = mix(c, C_ROCK, clamp01((grade - 0.8) / 0.35));
  const rock = mix(C_ROCK, C_BLUE, away > 900 ? 1 : 0);
  c = mix(c, rock, clamp01((rel - 95 + wob * 2) / 45) * 0.9);
  c = mix(c, C_SNOW, clamp01((rel - 150 + wob * 2) / 35) * clamp01((1.5 - grade) / 0.5));
  c = mix(c, C_SHORE, clamp01(1 - (h - water) / 2));
  return h < water ? mix(C_SHORE, C_BED, clamp01((water - h) / 3)) : c;
}

// Løvverk som grå tekstur (fargen kommer fra treet): lyse blader over mørke hull.
function foliageTexture(rand) {
  const t = canvasTex(128, (g, s) => {
    g.fillStyle = '#d6d0c4';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 2200; i++) {
      const v = rand();
      g.fillStyle = v < 0.4 ? `rgba(90,50,40,${0.12 + rand() * 0.2})` : `rgba(255,252,235,${0.25 + rand() * 0.4})`;
      g.beginPath();
      g.ellipse(rand() * s, rand() * s, 1.4 + rand() * 1.6, 0.9 + rand() * 0.8, rand() * 3, 0, 7);
      g.fill();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Tremateriale: instansfargen gjelder bare løvet (attributtet leaf = 1), så stammen beholder sin egen farge.
function treeMaterial(map) {
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.9, flatShading: true });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float leaf;')
      .replace('#include <color_vertex>', '#include <color_vertex>\n#ifdef USE_INSTANCING_COLOR\nvColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, leaf);\n#endif');
  };
  return mat;
}

const withLeaf = (geo, v) => {
  geo.setAttribute('leaf', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(v), 1));
  return geo;
};

// Løvkrone av ujevne klumper: lys på toppen, mørk under. blobs: [x, y, z, radius, høyde/bredde, detalj].
function crown(blobs, rand) {
  const lo = Math.min(...blobs.map((b) => b[1] - b[3] * b[4])), hi = Math.max(...blobs.map((b) => b[1] + b[3] * b[4]));
  return blobs.map(([x, y, z, r, tall, detail]) => {
    const g = new THREE.IcosahedronGeometry(1, detail).rotateY(rand() * 6).rotateX(rand() * 6), a = rand() * 6;
    const p = g.attributes.position, c = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const px = p.getX(k), py = p.getY(k), pz = p.getZ(k), n = r * (1 + 0.2 * Math.sin(px * 4.3 + a) * Math.sin(py * 5.1 + pz * 3.9 + a));
      // Smalere mot toppen.
      const top = 1 - 0.28 * clamp01(py);
      p.setXYZ(k, x + px * n * top, y + py * n * tall, z + pz * n * top);
      const v = 0.5 + 0.8 * clamp01((p.getY(k) - lo) / (hi - lo));
      c[k * 3] = v; c[k * 3 + 1] = v * (0.86 + 0.14 * v); c[k * 3 + 2] = v * 0.9;
    }
    g.computeVertexNormals();
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return withLeaf(g, 1);
  });
}

// Skogen: tett langs veien (men aldri så den skjuler svingene), i holt med hver sin farge innover.
function forest({ rand, group, track, levels }, scatter) {
  const trunk = (r0, r1, h, col) => withLeaf(paint(new THREE.CylinderGeometry(r1, r0, h, 5, 1, true).translate(0, h / 2 - 0.4, 0), col), 0);
  const cone = (r, h, y, shade) => withLeaf(paint(new THREE.ConeGeometry(r, h, 7, 1, true).translate(0, y, 0), [shade, shade, shade]), 1);
  const spruce = mergeGeometries([cone(3.1, 4.6, 2.8, 0.7), cone(2.45, 4.1, 5.9, 0.85), cone(1.7, 3.7, 8.3, 1), cone(0.95, 3, 10.5, 1.2), trunk(0.5, 0.4, 2.2, [0.1, 0.06, 0.04])]);
  const slim = mergeGeometries([...crown([[0, 7.4, 0, 2.15, 1.85, 1], [1.2, 5.6, 0.7, 1.35, 1, 0], [-1.3, 6.3, -0.5, 1.3, 1.1, 0], [0.3, 8.6, -1.1, 1.1, 1.1, 0]], rand), trunk(0.34, 0.2, 7.5, [0.8, 0.76, 0.68])]);
  const round = mergeGeometries([...crown([[0, 6.6, 0, 3.1, 0.95, 1], [2.3, 5.6, 0.9, 1.9, 0.85, 0], [-2.2, 5.9, -0.8, 2, 0.85, 0], [0.4, 8.7, -0.6, 1.9, 0.8, 0], [0.4, 5.4, -2.3, 1.7, 0.85, 0]], rand), trunk(0.5, 0.34, 5, [0.17, 0.12, 0.09])]);
  // Enklere trær innover i skogen (utenfor skyggekartet).
  const farSpruce = mergeGeometries([cone(2.9, 6.4, 3.6, 0.75), cone(1.8, 6, 8.4, 1.05)]);
  const farLeafy = mergeGeometries([...crown([[0, 6.8, 0, 2.7, 1.3, 0], [1.4, 5.4, 0.8, 1.7, 0.9, 0]], rand), withLeaf(paint(new THREE.CylinderGeometry(0.25, 0.35, 5, 3, 1, true).translate(0, 2.2, 0), [0.6, 0.55, 0.48]), 0)]);
  const road = Math.max(levels.base, levels.top);
  const stands = (x, z) => 0.5 + 0.5 * Math.sin(x * 0.017 + 2 * Math.sin(z * 0.009)) * Math.cos(z * 0.015 - 1.5 * Math.sin(x * 0.011));
  const keep = (x, z, h) => h < road + 85 && meadow(x, z) < 0.25 + rand() * 0.15;
  const trees = [
    ...scatter({ count: 1500, tries: 14000, near: 1, minD: 4, maxD: 48, maxSlope: 0.9, clear: 5.5, gap: 4.6, keep }),
    ...scatter({ count: 2300, tries: 16000, near: 0, minD: 40, maxSlope: 0.95, gap: 5.5, keep }),
  ].map((t) => {
    const k = stands(t.x, t.z) * 0.8 + rand() * 0.3;
    const kind = k < 0.34 || rand() < 0.2 ? 'spruce' : k < 0.72 ? 'birch' : k < 0.85 ? 'aspen' : 'maple';
    return { ...t, kind, y: t.y - 0.3, s: (kind === 'spruce' ? 0.8 : 0.85) + rand() * 0.6, sy: 0.9 + rand() * 0.3, tx: (rand() - 0.5) * 0.1, tz: (rand() - 0.5) * 0.1 };
  });
  const mat = treeMaterial(foliageTexture(rand));
  const tint = (t, c) => {
    if (t.kind === 'spruce') return c.setRGB(0.045 + t.c * 0.045, 0.115 + t.c * 0.07, 0.05 + t.c * 0.02);
    const [r, g, b] = LEAVES[t.kind][Math.floor(t.c * 0.999 * LEAVES[t.kind].length)], v = 0.85 + ((t.c * 7.3) % 1) * 0.35;
    return c.setRGB(r * v, g * v, b * v);
  };
  const put = (geo, test, opts) => instancedCells(trees.filter(test), geo, mat, placer(), tint, group, opts);
  const close = (t) => t.d < track.wallLat + 24;
  put(spruce, (t) => close(t) && t.kind === 'spruce');
  put(slim, (t) => close(t) && (t.kind === 'birch' || t.kind === 'aspen'));
  put(round, (t) => close(t) && t.kind === 'maple');
  put(farSpruce, (t) => !close(t) && t.kind === 'spruce', { shadow: false });
  put(farLeafy, (t) => !close(t) && t.kind !== 'spruce', { shadow: false });
  // Løvtepper under løvtrærne nær veien, og på gresskanten (flate, så de er ikke i veien for noen).
  const litter = canvasTex(256, (g, s) => {
    for (let i = 0; i < 230; i++) {
      const a = rand() * 6.3, r = Math.sqrt(rand()) * s * 0.44, v = 170 + rand() * 85;
      g.save();
      g.translate(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
      g.rotate(rand() * 6.3);
      g.fillStyle = `rgb(${v},${v * (0.8 + rand() * 0.2)},${v * 0.8})`;
      g.beginPath();
      g.ellipse(0, 0, 3.6 + rand() * 3, 2 + rand() * 1.6, 0, 0, 7);
      g.fill();
      g.restore();
    }
  });
  const beds = [
    ...trees.filter((t) => t.kind !== 'spruce' && t.d < track.wallLat + 35).map((t) => ({ ...t, y: t.y + 0.3, s: 7 + t.c * 4 })),
    ...scatter({ count: 480, near: 1, minD: 5.6, maxD: 16, maxSlope: 0.5, edge: true }).map((t) => ({ ...t, kind: t.c < 0.6 ? 'birch' : t.c < 0.85 ? 'aspen' : 'maple', s: 4 + rand() * 3.5 })),
  ];
  groundPatches(beds, litter, (t, c) => tint(t, c).multiplyScalar(0.9), group);
}

// Lave busker (blåbærlyng i rødt og oransje), tørt gress og mosegrodde steiner tett ved veien.
function undergrowth({ rand, group, track }, scatter) {
  // Busk og gresstuster i samme geometri (én tegning per rute). Instansfargen gjelder bare busken; gresset er alltid strågult.
  const straw = [[1.2, 0.5, 0.1, 1.5], [1.5, 0.9, -0.35, 1.2], [0.9, 1, 0.4, 1.25], [-1.4, -0.3, -0.15, 1.5], [-1.6, 0.2, 0.3, 1.1]]
    .map(([x, z, lean, h]) => withLeaf(paint(new THREE.ConeGeometry(0.15, h, 3, 1, true).translate(0, h / 2, 0).rotateZ(lean).translate(x, 0, z), [0.62, 0.44, 0.14]), 0));
  const bush = (r, blobs) => blobs.map(([x, y, z, k]) => withLeaf(paint(new THREE.IcosahedronGeometry(r * k, 0).scale(1, 0.75, 1).translate(x, y, z), [1, 1, 1]), 1));
  const plain = new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true });
  instancedCells(scatter({ count: 1250, near: 0.92, minD: 3.8, maxD: 42, maxSlope: 0.8 }).map((t) => ({ ...t, y: t.y - 0.12, s: 0.6 + rand() ** 2 * 1.1 })),
    mergeGeometries([...bush(1, [[0, 0.4, 0, 1], [-0.9, 0.3, -0.6, 0.75]]), ...straw]), treeMaterial(null), placer(),
    (t, c) => (meadow(t.x, t.z) > 0.5 || t.c > 0.8 ? c.setRGB(0.2 + t.c * 0.1, 0.22, 0.05) : t.c < 0.5 ? c.setRGB(0.42 + t.c * 0.3, 0.07 + t.c * 0.08, 0.03) : c.setRGB(0.6, 0.3, 0.05)), group, { shadow: false });
  const rocks = scatter({ count: 420, near: 0.75, minD: 3.8, maxD: 60, maxSlope: 0.8 }).map((t) => ({ ...t, s: (0.5 + rand() ** 3 * 2.8) * (t.d < track.wallLat + 16 ? 0.6 : 1), sy: 0.7, tx: rand() * 0.6, tz: rand() * 0.6 }));
  instancedCells(rocks, new THREE.IcosahedronGeometry(1, 0), plain, placer(), (t, c) => (t.c < 0.4 ? c.setRGB(0.15, 0.17, 0.06) : c.setRGB(0.24 + t.c * 0.08, 0.22 + t.c * 0.07, 0.2 + t.c * 0.06)), group, { shadow: false });
}

// Steingjerder: følger veien i strekk, og er lave nok til å se over.
function stoneWalls({ rand, group, track }, scatter) {
  const stones = [];
  for (let i = 0; i < 9; i++) {
    const w = 0.55 + rand() * 0.4, top = i > 4;
    stones.push(new THREE.IcosahedronGeometry(w, 0).scale(1.15, 0.72, 0.9).rotateY(rand() * 6).translate(((i % 5) - (top ? 1.5 : 2)) * 0.95, top ? 1.05 : 0.35, (rand() - 0.5) * 0.35));
  }
  const parts = [];
  for (const s of scatter({ count: 16, tries: 400, near: 1, minD: 4, maxD: 9, maxSlope: 0.4, gap: 60 })) {
    // Punktet på veien nærmest starten; gjerdet følger samme sideforskyvning framover.
    let i0 = 0, best = Infinity;
    track.pts.forEach((p, i) => { const e = (p.x - s.x) ** 2 + (p.z - s.z) ** 2; if (e < best) { best = e; i0 = i; } });
    const p0 = track.pts[i0], lat = (s.x - p0.x) * p0.nx + (s.z - p0.z) * p0.nz, n = 12 + Math.floor(rand() * 22);
    let prev = null;
    for (let k = 0; k < n; k++) {
      const p = track.pts[(i0 + k * 2) % track.count], x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      if (roadDistance(x, z) < track.wallLat + 3.5 || slopeAt(x, z) > 0.55 || (prev && Math.hypot(x - prev.x, z - prev.z) < 1.5)) { prev = { x, z }; continue; }
      const len = prev ? Math.hypot(x - prev.x, z - prev.z) : 4;
      parts.push({ x, y: groundHeight(x, z) - 0.1, z, rot: Math.atan2(-p.tz, p.tx) + (rand() < 0.5 ? Math.PI : 0), s: 1, sx: Math.min(1.5, len / 4.4), c: rand() });
      prev = { x, z };
    }
  }
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(parts, mergeGeometries(stones), new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true }), (t, m4) => {
    // Følger helningen langs gjerdet, så det ikke blir trapp i bakkene.
    const dx = Math.cos(t.rot) * 2, dz = -Math.sin(t.rot) * 2;
    e.set(0, t.rot, Math.atan2(groundHeight(t.x + dx, t.z + dz) - groundHeight(t.x - dx, t.z - dz), 4), 'YXZ');
    m4.compose(v.set(t.x, t.y, t.z), q.setFromEuler(e), sc.set(t.sx * 1.05, 1.05, 1.05));
  }, (t, c) => c.setRGB(0.25 + t.c * 0.08, 0.235 + t.c * 0.07, 0.215 + t.c * 0.06), group);
}

// Saltak på langs av x: bredde (z), lengde (x), høyde på mønet, og takutstikk. Uten endevegg (den kommer fra gable).
function roof(len, wid, y, rise, col) {
  const over = 0.7, w = wid / 2 + over, slope = Math.hypot(w, rise * (w / (wid / 2))), a = Math.atan2(rise, wid / 2);
  return [-1, 1].map((sd) => paint(new THREE.BoxGeometry(len + 2 * over, 0.3, slope).translate(0, 0, (sd * slope) / 2).rotateX(sd * a).translate(0, y + rise + 0.12, 0), col));
}

function gable(len, wid, y, rise, col) {
  const s = new THREE.Shape();
  s.moveTo(-wid / 2, 0); s.lineTo(wid / 2, 0); s.lineTo(0, rise); s.closePath();
  return paint(new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: false }).translate(0, y, -len / 2).rotateY(Math.PI / 2), col);
}

// Gårder på jordene: rød låve med hvite lister og låvebru, hvitt våningshus og stabbur. Vinduene lyser i kveldinga.
function farms({ rand, group, track }, scatter) {
  const RED = [0.4, 0.035, 0.022], WHITE = [0.85, 0.82, 0.74], DARK = [0.055, 0.05, 0.055], WARM = [3, 1.5, 0.45], WOOD = [0.2, 0.1, 0.05];
  const box = (w, h, d, x, y, z, col) => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), col);
  const barn = [
    box(17, 8, 10, 0, 2.2, 0, RED), gable(17, 10, 6.2, 4.6, RED), ...roof(17, 10, 6.2, 4.6, DARK), box(17.3, 1.6, 10.3, 0, -0.9, 0, [0.27, 0.25, 0.23]),
    // Hvite hjørner, porter med kryss og et lite tårn på mønet.
    ...[-1, 1].flatMap((x) => [-1, 1].map((z) => box(0.35, 6.2, 0.35, x * 8.5, 3.1, z * 5, WHITE))),
    ...[-1, 1].flatMap((sd) => [box(4.6, 4.6, 0.16, 0, 2.5, sd * 5.03, WHITE), box(4, 4, 0.2, 0, 2.4, sd * 5.06, [0.3, 0.03, 0.02]),
      box(0.3, 5.4, 0.24, 0, 0, 0, WHITE).rotateZ(0.78).translate(0, 2.4, sd * 5.08), box(0.3, 5.4, 0.24, 0, 0, 0, WHITE).rotateZ(-0.78).translate(0, 2.4, sd * 5.08),
      ...[-6.2, 6.2].map((x) => box(1.3, 1.3, 0.2, x, 3.6, sd * 5.04, WHITE)), ...[-6.2, 6.2].map((x) => box(0.95, 0.95, 0.24, x, 3.6, sd * 5.06, WARM))]),
    box(2, 1.8, 2, 0, 11.4, 0, WHITE), paint(new THREE.ConeGeometry(1.9, 1.7, 4, 1, true).rotateY(Math.PI / 4).translate(0, 13.1, 0), DARK),
    box(10, 0.5, 4, 0, 0, 0, WOOD).rotateZ(-0.27).translate(13, 1.5, 0), box(0.2, 3.8, 3.6, 8.55, 4.6, 0, WHITE),
  ];
  const house = [
    box(9.5, 7.4, 6.6, 0, 2.1, 0, WHITE), gable(9.5, 6.6, 5.8, 3, WHITE), ...roof(9.5, 6.6, 5.8, 3, [0.12, 0.05, 0.035]), box(9.7, 1.2, 6.8, 0, -1, 0, [0.27, 0.25, 0.23]),
    ...[-1, 1].flatMap((sd) => [-3.2, 0, 3.2].flatMap((x) => [1.6, 4.3].map((y) => (x === 0 && y < 2 ? box(1.2, 2.3, 0.16, 0, 1.2, sd * 3.33, [0.05, 0.16, 0.12]) : box(1, 1.3, 0.16, x, y, sd * 3.33, WARM))))),
    box(0.9, 2.4, 0.9, 1.8, 8.9, 0, [0.3, 0.1, 0.06]),
  ];
  const store = [box(3.6, 0.8, 3.6, 0, 0.2, 0, [0.27, 0.25, 0.23]), box(3.8, 2.6, 3.8, 0, 2, 0, WOOD), box(5, 2.4, 5, 0, 4.4, 0, [0.26, 0.13, 0.06]), gable(5, 5, 5.6, 2.3, [0.26, 0.13, 0.06]), ...roof(5, 5, 5.6, 2.3, [0.09, 0.12, 0.03])];
  // Stavkirke: tjærebrun, med bratte tak i flere høyder, takrytter og dragehoder på mønene.
  const TAR = [0.13, 0.062, 0.03], SHINGLE = [0.075, 0.045, 0.03];
  const church = [
    box(15, 1, 11, 0, 0, 0, [0.27, 0.25, 0.23]), box(14, 3.2, 10, 0, 2, 0, TAR), ...roof(14, 10, 3.4, 2.6, SHINGLE).map((g) => g.scale(1, 1, 1.02)),
    box(10.5, 6.5, 5.6, 0, 6, 0, TAR), gable(10.5, 5.6, 9.2, 5, TAR), ...roof(10.5, 5.6, 9.2, 5, SHINGLE),
    box(5, 4, 4, 7.6, 3, 0, TAR), gable(5, 4, 5, 3.4, TAR).translate(7.6, 0, 0), ...roof(5, 4, 5, 3.4, SHINGLE).map((g) => g.translate(7.6, 0, 0)),
    box(2.6, 4.2, 2.6, 0, 15.6, 0, TAR), paint(new THREE.ConeGeometry(2.5, 6.4, 4, 1, true).rotateY(Math.PI / 4).translate(0, 20.8, 0), SHINGLE), box(0.18, 2.2, 0.18, 0, 24.8, 0, WARM), box(0.18, 0.18, 1.1, 0, 25.1, 0, WARM),
    ...[-6.2, 6.2].map((x) => box(0.35, 2.4, 0.5, 0, 0, 0, TAR).rotateZ(x > 0 ? -0.6 : 0.6).translate(x, 15, 0)),
    ...[-1, 1].flatMap((sd) => [-3.4, 0, 3.4].map((x) => box(0.8, 1.6, 0.14, x, 7.8, sd * 2.84, WARM))), box(0.16, 2.6, 1.8, 10.15, 2, 0, [0.4, 0.2, 0.08]),
  ];
  const flat = (list) => { for (const g of list) g.deleteAttribute('uv'); return mergeGeometries(list); };
  const geos = [barn, house, store, church].map(flat);
  const items = [[], [], [], []], bales = [];
  const spots = [
    ...scatter({ count: 7, tries: 3000, near: 1, minD: 15, maxD: 45, maxSlope: 0.24, clear: 17, gap: 170, keep: (x, z) => meadow(x, z) > 0.4 }),
    ...scatter({ count: 6, tries: 3000, near: 0, minD: 22, maxSlope: 0.24, clear: 17, gap: 170, keep: (x, z, h, d) => meadow(x, z) > 0.5 && d < 190 }),
  ];
  // Kirken står fritt på den gården som ligger høyest nær veien.
  const chapel = spots.length > 2 ? spots.slice(0, 7).reduce((a, b) => (b.y > a.y ? b : a)) : null;
  const free = (x, z, gap) => roadDistance(x, z) > track.wallLat + gap && slopeAt(x, z) < 0.35;
  for (const s of spots) {
    if (s === chapel) { items[3].push({ ...s, s: 1.15 }); continue; }
    const yard = Math.floor(rand() * 4) * (Math.PI / 2) + rand() * 0.4;
    items[0].push({ ...s, rot: yard, s: 1.05 });
    for (const [k, dx, dz, r] of [[1, -20, 11, 0.4], [2, -9, 19, 1.2]]) {
      const x = s.x + Math.cos(yard) * dx + Math.sin(yard) * dz, z = s.z - Math.sin(yard) * dx + Math.cos(yard) * dz;
      if (free(x, z, 9)) items[k].push({ x, y: groundHeight(x, z), z, rot: yard + r, s: 1.05, c: rand() });
    }
  }
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true });
  geos.forEach((g, k) => { if (items[k].length) instancedCells(items[k], g, mat, placer(), null, group); });
  // Rundballer på jordene: hvit plast (traktoregg) eller bart høy, i løse rekker.
  for (const s of scatter({ count: 60, tries: 6000, near: 0.8, minD: 4, maxD: 80, maxSlope: 0.22, gap: 26, keep: (x, z) => meadow(x, z) > 0.55 })) {
    const white = s.c < 0.45, n = 2 + Math.floor(rand() * 4), a = Math.round(s.rot) * 0.8;
    for (let i = 0; i < n; i++) {
      const x = s.x + Math.cos(a) * i * 5.4 + (rand() - 0.5) * 1.4, z = s.z - Math.sin(a) * i * 5.4 + (rand() - 0.5) * 1.4;
      if (free(x, z, 3.5) && spots.every((f) => Math.hypot(f.x - x, f.z - z) > 28)) bales.push({ x, y: groundHeight(x, z), z, rot: a + (rand() - 0.5) * 0.7, s: 1.15 + rand() * 0.2, c: white ? 1 : rand() * 0.9 });
    }
  }
  const bale = mergeGeometries([
    paint(new THREE.CylinderGeometry(1.35, 1.35, 2.3, 14, 1, true).rotateX(Math.PI / 2).translate(0, 1.25, 0), [1, 1, 1]),
    ...[-1, 1].map((sd) => paint(new THREE.CircleGeometry(1.35, 14).rotateY(sd < 0 ? Math.PI : 0).translate(0, 1.25, sd * 1.15), [0.82, 0.78, 0.7])),
    ...[-1, 1].map((sd) => paint(new THREE.CircleGeometry(0.75, 10).rotateY(sd < 0 ? Math.PI : 0).translate(0, 1.25, sd * 1.17), [0.62, 0.58, 0.5])),
  ]);
  instancedCells(bales, bale, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }), placer(), (t, c) => (t.c === 1 ? c.setRGB(0.86, 0.87, 0.86) : c.setRGB(0.72 + t.c * 0.1, 0.48 + t.c * 0.08, 0.15)), group);
  return spots.filter((s) => s !== chapel);
}

// Tåkedrag: lave, brede dotter i søkkene, over tjernene og på jordene, og peisrøyk fra gårdene.
function mist(ctx, farmSpots) {
  const { rand, track, cx, cz, inner, levels } = ctx, list = [];
  const low = levels.water;
  for (let k = 0; k < 6000 && list.length < 170; k++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.95, z = cz + (rand() * 2 - 1) * inner * 0.95, d = roadDistance(x, z);
    if (d < track.wallLat + 22) continue;
    const h = groundHeight(x, z), hollow = (groundHeight(x + 45, z) + groundHeight(x - 45, z) + groundHeight(x, z + 45) + groundHeight(x, z - 45)) / 4 - h;
    if (h > low + 1 && hollow < 1.6 && !(meadow(x, z) > 0.8 && rand() < 0.12)) continue;
    const w = 34 + rand() * 46;
    list.push({ x, y: Math.max(h, low) + 2.6, z, vel: [7, 0.4, 3], life: 60, size: [13 + rand() * 9, 13 + rand() * 9], wide: w / 13, color: [1.15, 0.88, 0.68], alpha: 0.6 + rand() * 0.3, still: true });
  }
  for (const f of farmSpots) for (let i = 0; i < 7; i++) list.push({ x: f.x, y: f.y + 13, z: f.z, vel: [1.1, 2.1, 0.5], life: 14, size: [1.2, 9], color: [0.7, 0.56, 0.48], alpha: 0.34 });
  return puffs(ctx, list);
}

export default {
  ownSky: true, // himmelkuppelen lages i decorate (skyDome); stoppene under brukes bare som reserve
  sunDir: SUN,
  sky: [[0, '#5b7fae'], [0.4, '#a9adb4'], [0.75, '#efc48e'], [1, '#ffd193']],
  env: { horizon: [0.95, 0.68, 0.42], zenith: [0.36, 0.48, 0.66], below: [0.2, 0.13, 0.06] },
  fog: { color: 0xe3b98c, near: 130, far: 3300 }, // gyllen dis mellom åsene
  hemi: { sky: 0xffe0bd, ground: 0x70502a, intensity: 1.15 },
  sunColor: 0xffbf73,
  sunIntensity: 4.4,
  sunGlow: 0xffd08a,
  exposure: 1.1,
  road: { dust: 0x8a5a24, dustAmount: 0.35, shoulder: 0x5c4a22, wet: 0.12 },
  water: { color: 0x15181a, roughness: 0.06, normalScale: 0.1, envMapIntensity: 0.38 }, // blanke, mørke tjern
  groundColor,
  decorate(ctx) {
    const scatter = makeScatter(ctx);
    skyDome(ctx, SUN, (d, noise, out) => {
      const y = Math.max(0, d.y), flat = 1 / (y + 0.16);
      const cloud = noise(d.x * flat * 26, d.z * flat * 26 + 60) * 0.7 + noise(d.z * flat * 70 + 20, d.x * flat * 95) * 0.3;
      const glow = Math.exp(-y * 4.2), sun = clamp01(d.sun);
      // Blå topp, gyllen horisont (varmest mot sola) og lette kveldsskyer med ferskenfarget underside.
      const warm = clamp01(0.35 + 0.65 * (0.5 + 0.5 * d.sun)) * glow;
      const sky = [lerp(0.24, 1, glow), lerp(0.45, 0.8, glow), lerp(0.74, 0.55, glow)];
      const c = clamp01((cloud - 0.52) * 6) * clamp01(y * 7) * 0.8, lit = 0.35 + 0.65 * sun;
      const puff = [1, lerp(0.72, 0.9, lit), lerp(0.58, 0.72, lit)], haze = Math.exp(-y * 16);
      for (let k = 0; k < 3; k++) {
        let v = lerp(sky[k], [1, 0.74, 0.42][k], warm * 0.55) + sun ** 24 * [0.3, 0.24, 0.12][k];
        v = lerp(v, puff[k], c);
        out[k] = clamp01(lerp(v, [0.89, 0.725, 0.549][k], haze));
      }
    });
    forest(ctx, scatter);
    undergrowth(ctx, scatter);
    stoneWalls(ctx, scatter);
    const fog = mist(ctx, farms(ctx, scatter));
    const leaves = drift(ctx, { count: 260, box: [70, 30, 70], vel: [1.8, -1.3, 0.9], sway: 1.8, size: 0.5, colors: [0xf2b21c, 0xe8851a, 0xd2451a, 0xf6cf4a], flutter: true });
    return { update: (dt, t) => { fog.value = leaves.value = t; } };
  },
};
