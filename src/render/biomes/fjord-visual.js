// Utseendet til fjord/fjell: farger, himmel, tåke, lys, bakkefarger og dekorasjon (skog, steiner, hus og fosser).
// Dette er malen for de andre biomene (orken-visual.js osv.): samme form på default-eksporten.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, mergeGeometries, canvasTex, softBlob, instancedCells } from '../scenery-util.js';

// Bakkefarger (lineære RGB, ganges med den grå teksturen).
const C_GRASS = [0.075, 0.2, 0.04], C_LUSH = [0.05, 0.16, 0.03], C_MEADOW = [0.2, 0.25, 0.07], C_HEATH = [0.17, 0.14, 0.07];
const C_ROCK = [0.24, 0.235, 0.23], C_ROCK2 = [0.3, 0.27, 0.23], C_CLIFF = [0.15, 0.15, 0.16];
const C_SNOW = [0.86, 0.9, 0.98], C_SHORE = [0.27, 0.25, 0.2], C_SEABED = [0.12, 0.16, 0.12];

// Fargen (lineær RGB-array) til ett punkt i bakkenettet. ctx: h (høyde), rel (høyde over veinivå), grade (helning),
// cav (hulning: positiv i skar), wob/patch (rolig variasjon), road (veinivå), water (vannflate, -Infinity uten vann),
// x, z og tint (fire {a, b}-par fra scenery sin rand).
function groundColor({ h, rel, grade, cav, wob, patch, road, water, x, tint }) {
  let c = mix(mix(C_LUSH, C_GRASS, patch), C_MEADOW, clamp01((rel + 10 + wob) / 45));
  c = mix(c, C_HEATH, clamp01((rel - 32 + wob) / 26) * 0.7);
  // Stein: over tregrensen og i alle bratte skråninger, med striper (lagdelt fjell).
  const strata = 0.82 + 0.18 * Math.sin(h * 0.42 + Math.sin(x * 0.008 + tint[3].a) * 4);
  const rock = mix(C_ROCK, C_ROCK2, patch).map((v) => v * strata);
  c = mix(c, rock, Math.max(clamp01((rel - 48 - wob) / 25), clamp01((grade - 0.85) / 0.4)));
  c = mix(c, C_CLIFF, clamp01((grade - 1.4) / 0.8) * 0.8);
  // Snø på flatere partier høyt oppe; går lenger ned i skyggefulle hulninger.
  const snowLine = road + 85 + wob * 1.5 - cav * 40;
  c = mix(c, C_SNOW, clamp01((h - snowLine) / 12) * clamp01((1.5 - grade) / 0.6));
  c = mix(c, C_SHORE, clamp01(1 - (h - water) / 2.5) * clamp01((1.2 - grade) / 0.6));
  if (h < water) c = mix(C_SHORE, C_SEABED, clamp01((water - h) / 6));
  return c;
}

// Granskog og bjørk i liene. Trær nær veien kaster skygge; de langt unna gjør det ikke (sparer tegning av skyggekartet).
function forest(track, cx, cz, inner, rand, levels, out) {
  const road = Math.max(levels.base, levels.top);
  const tierCones = [[3.2, 4.2, 2.6], [2.5, 3.6, 4.6], [1.7, 3.2, 6.5], [0.9, 2.4, 8.2]].map(([r, h, y]) => {
    const c = new THREE.ConeGeometry(r, h, 7);
    c.translate(0, y, 0);
    return c;
  });
  const trunkGeo = new THREE.CylinderGeometry(0.35, 0.55, 3, 6);
  trunkGeo.translate(0, 1.5, 0);
  // Stamme og bar i én geometri (én tegning per rute): stammen får mørk vertex-farge.
  const paint = (g, r, gg, b) => {
    const c = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gg; c[i + 2] = b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    return g;
  };
  const spruceGeo = mergeGeometries([...tierCones.map((c) => paint(c, 1, 1, 1)), paint(trunkGeo, 1.6, 0.7, 0.55)]);
  const birchCrown = new THREE.IcosahedronGeometry(2.6, 1);
  birchCrown.scale(1, 1.35, 1);
  birchCrown.translate(0, 6.2, 0);
  const birchTrunk = new THREE.CylinderGeometry(0.22, 0.32, 5.2, 6);
  birchTrunk.translate(0, 2.6, 0);
  const needles = canvasTex(128, (g, s) => {
    g.fillStyle = '#d8e8d0';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = rand() < 0.55 ? 'rgba(20,40,20,.35)' : 'rgba(255,255,255,.3)';
      g.fillRect(rand() * s, rand() * s, 2, 4 + rand() * 4);
    }
  });
  needles.wrapS = needles.wrapT = THREE.RepeatWrapping;

  const trees = [];
  const mask = Array.from({ length: 3 }, () => ({ fx: 0.004 + rand() * 0.01, fz: 0.004 + rand() * 0.01, p: rand() * 6.3 }));
  const span = inner * 0.95;
  for (let tries = 0; tries < 26000 && trees.length < 3200; tries++) {
    const x = cx + (rand() * 2 - 1) * span, z = cz + (rand() * 2 - 1) * span;
    const d = roadDistance(x, z);
    if (d < track.wallLat + 5) continue;
    // Skogholt: tett noen steder, glissent andre.
    let m = 0;
    for (const w of mask) m += Math.sin(x * w.fx + w.p) * Math.cos(z * w.fz - w.p);
    if (m / 3 + 0.4 < rand() * 0.9) continue;
    const h = groundHeight(x, z);
    if (h < levels.water + 1.2 || h > road + 48 + (rand() - 0.5) * 16) continue;
    const g = Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4;
    if (g > 1.05) continue;
    const t = { x, y: h - 0.4, z, s: 0.75 + rand() * 0.8, rot: rand() * 6.3, birch: h < road + 6 && rand() < 0.22, shade: rand() };
    trees.push(t);
  }
  const spruceMat = new THREE.MeshStandardMaterial({ map: needles, roughness: 0.9, vertexColors: true });
  const birchBark = new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.8 });
  const birchLeaf = new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true });
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const place = (t, m4) => {
    q.setFromAxisAngle(up, t.rot);
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s, t.s * (0.9 + t.shade * 0.3), t.s));
  };
  const spruce = trees.filter((t) => !t.birch), birch = trees.filter((t) => t.birch);
  instancedCells(spruce, spruceGeo, spruceMat, place, (t, c) => c.setRGB(0.07 + t.shade * 0.05, 0.2 + t.shade * 0.1, 0.09 + t.shade * 0.04), out);
  instancedCells(birch, birchCrown, birchLeaf, place, (t, c) => c.setRGB(0.25 + t.shade * 0.25, 0.45 + t.shade * 0.15, 0.08), out);
  instancedCells(birch, birchTrunk, birchBark, place, null, out);
}

// Steinblokker og ur i gresset langs veien.
function rocks(track, cx, cz, inner, rand, levels, out) {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true });
  const items = [];
  for (let tries = 0; tries < 8000 && items.length < 420; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.9, z = cz + (rand() * 2 - 1) * inner * 0.9;
    const d = roadDistance(x, z);
    if (d < track.wallLat + 2.5 || (d > track.wallLat + 70 && rand() < 0.8)) continue;
    const h = groundHeight(x, z);
    if (h < levels.water - 0.5) continue;
    if (Math.hypot(groundHeight(x + 2, z) - groundHeight(x - 2, z), groundHeight(x, z + 2) - groundHeight(x, z - 2)) / 4 > 0.7) continue;
    items.push({ x, y: h, z, s: (0.5 + rand() ** 3 * 3.5) * (d < track.wallLat + 18 ? 0.45 : 1), r: [rand(), rand(), rand()], c: rand() });
  }
  const e = new THREE.Euler(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(items, geo, mat, (t, m4) => {
    e.set(t.r[0] * 6, t.r[1] * 6, t.r[2] * 6);
    q.setFromEuler(e);
    m4.compose(v.set(t.x, t.y + t.s * 0.25, t.z), q, sc.set(t.s * (1 + t.r[0] * 0.6), t.s * (0.6 + t.r[1] * 0.5), t.s * (1 + t.r[2] * 0.5)));
  }, (t, c) => c.setRGB(0.17 + t.c * 0.1, 0.165 + t.c * 0.09, 0.16 + t.c * 0.08), out);
}

// Små grender med røde, hvite og okergule trehus (noen med torvtak) nede ved fjorden, og en og annen båt.
function villages(track, cx, cz, inner, rand, levels, out) {
  const W = levels.water;
  const slope = (x, z) => Math.hypot(groundHeight(x + 3, z) - groundHeight(x - 3, z), groundHeight(x, z + 3) - groundHeight(x, z - 3)) / 6;
  const shoreDir = (x, z) => {
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      for (const r of [14, 26, 40]) if (groundHeight(x + Math.cos(a) * r, z + Math.sin(a) * r) < W) return a;
    }
    return null;
  };
  const houses = [], boats = [];
  const centers = [];
  for (let tries = 0; tries < 6000 && centers.length < 9; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.9, z = cz + (rand() * 2 - 1) * inner * 0.9;
    const h = groundHeight(x, z);
    if (h < W + 1.5 || h > W + 9 || slope(x, z) > 0.3 || roadDistance(x, z) < track.wallLat + 10) continue;
    const dir = shoreDir(x, z);
    if (dir === null || centers.some((c) => Math.hypot(c.x - x, c.z - z) < 160)) continue;
    centers.push({ x, z, dir });
  }
  for (const c of centers) {
    const want = 3 + Math.floor(rand() * 5);
    for (let tries = 0; tries < 60 && want > 0; tries++) {
      const x = c.x + (rand() - 0.5) * 70, z = c.z + (rand() - 0.5) * 70;
      const h = groundHeight(x, z);
      if (h < W + 1.2 || slope(x, z) > 0.38 || roadDistance(x, z) < track.wallLat + 6) continue;
      if (houses.some((o) => Math.hypot(o.x - x, o.z - z) < 11)) continue;
      const dir = shoreDir(x, z) ?? c.dir;
      const kind = rand();
      houses.push({ x, z, y: h, rot: -dir + (rand() - 0.5) * 0.3, s: 0.8 + rand() * 0.5,
        wall: kind < 0.62 ? [0.42, 0.04, 0.03] : kind < 0.85 ? [0.85, 0.85, 0.82] : [0.75, 0.48, 0.12], turf: rand() < 0.35 });
      if (houses.filter((o) => Math.hypot(o.x - c.x, o.z - c.z) < 80).length >= want) break;
    }
    // Båter like utenfor land.
    for (let b = 0; b < 1 + Math.floor(rand() * 3); b++) {
      const a = c.dir + (rand() - 0.5) * 0.8, r = 40 + rand() * 50;
      const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
      if (groundHeight(x, z) < W - 1.5) boats.push({ x, z, rot: rand() * 6.3, red: rand() < 0.4 });
    }
  }
  if (houses.length) {
    const wallGeo = new THREE.BoxGeometry(8, 7, 5.4);
    wallGeo.translate(0, 1.5, 0); // går 2 m ned i bakken, så husene står støtt i skråninger
    const tri = new THREE.Shape();
    tri.moveTo(-3.3, 0); tri.lineTo(3.3, 0); tri.lineTo(0, 2.6); tri.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(tri, { depth: 8.8, bevelEnabled: false });
    roofGeo.translate(0, 5, -4.4);
    roofGeo.rotateY(Math.PI / 2);
    const windows = canvasTex(128, (g, s) => {
      g.fillStyle = '#ffffff';
      g.fillRect(0, 0, s, s);
      g.fillStyle = '#20262c';
      for (const x of [0.15, 0.62]) g.fillRect(s * x, s * 0.5, s * 0.22, s * 0.2);
      g.fillStyle = '#5a3a26';
      g.fillRect(s * 0.42, s * 0.62, s * 0.14, s * 0.38);
    });
    const walls = new THREE.InstancedMesh(wallGeo, new THREE.MeshStandardMaterial({ map: windows, roughness: 0.8 }), houses.length);
    const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), houses.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    houses.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      m4.compose(new THREE.Vector3(h.x, h.y - 0.2, h.z), q, new THREE.Vector3(h.s, h.s, h.s));
      walls.setMatrixAt(i, m4);
      roofs.setMatrixAt(i, m4);
      walls.setColorAt(i, col.setRGB(...h.wall));
      roofs.setColorAt(i, h.turf ? col.setRGB(0.12, 0.22, 0.05) : col.setRGB(0.06, 0.06, 0.07));
    });
    for (const m of [walls, roofs]) { m.castShadow = true; m.receiveShadow = true; out.add(m); }
  }
  if (boats.length) {
    const hull = new THREE.BoxGeometry(6, 1.2, 2.2);
    hull.translate(0, 0.3, 0);
    const cabin = new THREE.BoxGeometry(1.8, 1.2, 1.6);
    cabin.translate(-0.6, 1.4, 0);
    const geo = mergeGeometries([hull, cabin]);
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ roughness: 0.6 }), boats.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    boats.forEach((b, i) => {
      q.setFromAxisAngle(up, b.rot);
      m4.compose(new THREE.Vector3(b.x, W, b.z), q, new THREE.Vector3(1, 1, 1));
      im.setMatrixAt(i, m4);
      im.setColorAt(i, b.red ? col.setRGB(0.5, 0.06, 0.04) : col.setRGB(0.9, 0.9, 0.88));
    });
    out.add(im);
  }
}

// Fossefall: følger bratteste vei ned fra en fjellhylle og ned i fjorden.
function waterfalls(track, cx, cz, inner, rand, levels) {
  const W = levels.water, road = Math.max(levels.base, levels.top);
  const streaks = canvasTex(128, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      const x = rand() * s, w = 2 + rand() * 6;
      const grad = g.createLinearGradient(0, 0, 0, s);
      const a = 0.35 + rand() * 0.5;
      grad.addColorStop(0, `rgba(255,255,255,${a})`);
      grad.addColorStop(0.5, `rgba(220,235,245,${a * 0.5})`);
      grad.addColorStop(1, `rgba(255,255,255,${a})`);
      g.fillStyle = grad;
      g.fillRect(x, 0, w, s);
    }
  });
  streaks.wrapS = streaks.wrapT = THREE.RepeatWrapping;
  const mat = new THREE.MeshBasicMaterial({ map: streaks, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, color: 0xf4fbff }); // ellers tegner three.js begge sidene hver for seg
  const group = new THREE.Group();
  let found = 0;
  for (let tries = 0; tries < 900 && found < 6; tries++) {
    let x = cx + (rand() * 2 - 1) * inner * 0.85, z = cz + (rand() * 2 - 1) * inner * 0.85;
    const h0 = groundHeight(x, z);
    if (h0 < road + 35) continue;
    const path = [[x, z]];
    let ok = false;
    for (let step = 0; step < 70; step++) {
      const gx = groundHeight(x + 1.5, z) - groundHeight(x - 1.5, z), gz = groundHeight(x, z + 1.5) - groundHeight(x, z - 1.5);
      const l = Math.hypot(gx, gz);
      if (l < 1e-3) break;
      x -= (gx / l) * 3; z -= (gz / l) * 3;
      if (roadDistance(x, z) < track.wallLat + 6) break;
      path.push([x, z]);
      if (groundHeight(x, z) < W) { ok = true; break; }
    }
    if (!ok || h0 - W < 45 || path.length > 60) continue;
    const pos = [], uv = [], index = [];
    let len = 0;
    path.forEach(([px, pz], i) => {
      const [nx, nz] = path[Math.min(path.length - 1, i + 1)], [bx, bz] = path[Math.max(0, i - 1)];
      const dx = nx - bx, dz = nz - bz, l = Math.hypot(dx, dz) || 1;
      const w = 1.3 + (i / path.length) * 1.8; // smal øverst, bredere der den treffer fjorden
      if (i) len += Math.hypot(px - path[i - 1][0], pz - path[i - 1][1], groundHeight(px, pz) - groundHeight(...path[i - 1]));
      for (const side of [-1, 1]) {
        const vx = px + (-dz / l) * w * side, vz = pz + (dx / l) * w * side;
        pos.push(vx, groundHeight(vx, vz) + 0.6, vz);
        uv.push(side < 0 ? 0 : 1, len / 14);
      }
      if (i) { const a = (i - 1) * 2; index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    group.add(new THREE.Mesh(g, mat));
    // Sprut nederst.
    const [ex, ez] = path[path.length - 1];
    const mist = new THREE.Sprite(new THREE.SpriteMaterial({ map: softBlob(), color: 0xffffff, transparent: true, opacity: 0.55, depthWrite: false }));
    mist.position.set(ex, W + 3, ez);
    mist.scale.set(16, 10, 1);
    group.add(mist);
    found++;
  }
  return { group, texture: streaks };
}

export default {
  // Himmelen (sky.js): gradientstopp fra senit (0) til horisont (1).
  sky: [[0, '#2b6cc4'], [0.45, '#6fa9e0'], [0.8, '#b3d3ec'], [1, '#d4e4ee']],
  // Miljøkartet som lyser opp og speiles i alt (vann, lakk, mynter): [r, g, b] (0..1) ved horisonten, i zenit og under horisonten.
  env: { horizon: [0.78, 0.86, 0.92], zenith: [0.18, 0.42, 0.78], below: [0.16, 0.24, 0.26] },
  fog: { color: 0xbcd2e2, near: 420, far: 4300 }, // dis gjør fjellene i horisonten blålige
  hemi: { sky: 0xc4dcf5, ground: 0x3b4a2c, intensity: 1.05 },
  sunColor: 0xffeccc,
  sunIntensity: 3.4,
  sunGlow: 0xfff1cf, // fargen på solskiva og glorien rundt den
  // Valgfritt: sunDir: [x, y, z] mot sola (utelatt = SUN_DIR), sunDisc: 0..1 hvor tydelig sola er, stars: 0..1, ownSky: true = biomet tegner himmelen selv,
  // road: { asphalt, dust, dustAmount, shoulder, line, curbA, curbB, wet, glow, surfaces } (se roadLook i roadmesh.js).
  exposure: 1.05,
  water: { color: 0x0a3446, roughness: 0.1, normalScale: 0.2, envMapIntensity: 0.65 }, // null = ingen vann
  clouds: { cover: 0.42, color: 0xffffff, shade: 0x93a9c2, scale: 1 },
  groundColor,
  // Andre stemninger (velges av banefrøet, se biome-visuals.js): bare feltene som avviker fra det over.
  moods: [
    { // Sen kveld: lav, gyllen sol innover fjorden.
      sky: [[0, '#33558f'], [0.4, '#7f8cba'], [0.66, '#d8a596'], [0.86, '#f6bf85'], [1, '#ffd79c']],
      env: { horizon: [1.0, 0.68, 0.44], zenith: [0.24, 0.34, 0.6], below: [0.2, 0.17, 0.14] },
      fog: { color: 0xd8a27c, near: 380, far: 4000 },
      hemi: { sky: 0xc6bfe4, ground: 0x6a583c, intensity: 1.6 },
      sunColor: 0xffa85c, sunIntensity: 4.2, sunGlow: 0xffc478, sunDir: [-95, 34, 40], exposure: 1.1,
      water: { color: 0x15303e, roughness: 0.09, normalScale: 0.22, envMapIntensity: 0.9 },
      clouds: { cover: 0.5, color: 0xffd9b0, shade: 0x8a6f86, scale: 0.8 },
    },
    { // Overskyet etter regn: mykt lys, våt asfalt og lavt skydekke.
      sky: [[0, '#8095a8'], [0.5, '#a6b7c4'], [1, '#d3dce1']],
      env: { horizon: [0.78, 0.83, 0.87], zenith: [0.5, 0.57, 0.65], below: [0.18, 0.22, 0.2] },
      fog: { color: 0xbccad3, near: 220, far: 3000 },
      hemi: { sky: 0xd6e2ec, ground: 0x4c5842, intensity: 1.75 },
      sunColor: 0xfff4e2, sunIntensity: 1.7, sunGlow: 0xf4f1e6, sunDisc: 0.25, exposure: 1.12,
      water: { color: 0x16323c, roughness: 0.16, normalScale: 0.3, envMapIntensity: 0.7 },
      clouds: { cover: 0.86, color: 0xf1f4f6, shade: 0x8797a5, scale: 0.75, speed: 1.6 },
      road: { wet: 0.7, dustAmount: 0.15 },
    },
  ],
  // Legger trær, steiner, hus, fosser osv. i ctx.group. Kan returnere { update(dt) } for animasjon.
  // ctx: track, cx, cz, inner (halv bredde på det tette området), rand (seedet), levels (terrainLevels()), group,
  // og hjelpefunksjonene fra scenery-util.js (instancedCells, mergeGeometries, canvasTex, softBlob, HORIZON).
  decorate(ctx) {
    const { track, cx, cz, inner, rand, levels, group } = ctx;
    forest(track, cx, cz, inner, rand, levels, group);
    rocks(track, cx, cz, inner, rand, levels, group);
    villages(track, cx, cz, inner, rand, levels, group);
    const falls = waterfalls(track, cx, cz, inner, rand, levels);
    group.add(falls.group);
    return { update: (dt, t) => { falls.texture.offset.y = -t * 0.9; } }; // vannet renner nedover
  },
};
