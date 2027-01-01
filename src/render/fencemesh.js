// Tegning av veiutstyret: autovern og skigard der fences.js har satt opp gjerder, og kantstolper langs hele veien.
import * as THREE from 'three';
import { WALL_MARGIN, SPACING, inTunnel } from '../sim/track.js';
import { groundHeight, roadHeight, roadY, FUNNEL } from '../sim/terrain.js';
import { FENCE_BAND, GUARDRAIL, SKIGARD } from '../sim/fences.js';
import { DIRT } from '../sim/surfaces.js';
import { mergeGeometries } from './scenery-util.js';

const LAT = (p) => p.hw + WALL_MARGIN + FENCE_BAND / 2; // gjerdet står midt i kollisjonsbåndet (følger veibredden)
const BEAM = [[0.8, 0], [0.71, 0.08], [0.63, 0], [0.55, 0.08], [0.46, 0]]; // W-profilen på autovernet: [høyde, utbuling mot veien]
const END = 3; // autovernet bøyes ned i bakken over så mange punkter i hver ende
const RAIL_TILT = 0.68; // skigardsstengene ligger skrått (radianer fra bakken)
const POST_EVERY = 12; // kantstolper hvert 12. banepunkt (24 m)
const DECK_COLS = 12, DECK_DROP = 0.16; // brodekket: delinger på tvers, og hvor langt under veiens høyde overflaten ligger

export function buildFences(track) {
  const group = new THREE.Group();
  const { pts, count } = track;
  const runs = track.fences?.runs ?? [];
  const at = (i, side, lat) => {
    const p = pts[(i + count) % count], sg = side ? 1 : -1;
    if (typeof lat === 'function') lat = lat(p);
    const x = p.x + p.nx * sg * lat, z = p.z + p.nz * sg * lat;
    return { p, sg, x, z, y: groundHeight(x, z) };
  };
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
  const up = new THREE.Vector3(0, 1, 0), dir = new THREE.Vector3(), col = new THREE.Color();
  const yaw = (p) => q.setFromAxisAngle(up, -Math.atan2(p.tz, p.tx));

  // Autovern: ett bånd med W-profil per strekk, nedbøyd i endene, på galvaniserte stolper hver 4. meter.
  const beamPos = [], beamIdx = [], posts = [];
  for (const run of runs.filter((r) => r.kind === GUARDRAIL)) {
    const first = beamPos.length / 3;
    for (let k = 0; k < run.len; k++) {
      const e = Math.min(k, run.len - 1 - k);
      const sink = e < END ? ((END - e) / END) * 0.8 : 0;
      const { p, sg, x, z, y } = at(run.i0 + k, run.side, LAT);
      for (const [h, bulge] of BEAM) beamPos.push(x - p.nx * sg * bulge, y + h - sink, z - p.nz * sg * bulge);
      if (k % 2 === 0 && sink < 0.3) posts.push({ x: x + p.nx * sg * 0.12, y, z: z + p.nz * sg * 0.12, p });
    }
    const R = BEAM.length;
    for (let k = 0; k < run.len - 1; k++) {
      for (let r = 0; r < R - 1; r++) {
        const a = first + k * R + r, b = a + R;
        beamIdx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  if (beamIdx.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(beamPos, 3));
    g.setIndex(beamIdx);
    g.computeVertexNormals();
    const beam = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xd3d9dd, metalness: 0.35, roughness: 0.42, side: THREE.DoubleSide }));
    beam.castShadow = true;
    beam.receiveShadow = true;
    group.add(beam);
    const postGeo = new THREE.BoxGeometry(0.1, 0.9, 0.16);
    postGeo.translate(0, 0.45, 0);
    const im = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ color: 0xa3abb0, metalness: 0.3, roughness: 0.55 }), posts.length);
    posts.forEach((o, i) => im.setMatrixAt(i, m4.compose(v.set(o.x, o.y, o.z), yaw(o.p), sc.set(1, 1, 1))));
    im.computeBoundingSphere();
    group.add(im);
  }

  // Skigard: par av staur hver 2. meter med skrå, gråværede stenger imellom.
  const stakes = [], rails = [];
  for (const run of runs.filter((r) => r.kind === SKIGARD)) {
    for (let k = 0; k < run.len; k++) {
      const o = at(run.i0 + k, run.side, LAT);
      for (const d of [-0.11, 0.11]) stakes.push({ x: o.x + o.p.nx * d, y: o.y, z: o.z + o.p.nz * d, p: o.p, k: k + d });
      if (k < run.len - 1) for (const f of [0, 0.34, 0.67]) rails.push({ ...o, f, k });
    }
  }
  if (stakes.length) {
    const wood = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95 });
    const stakeGeo = new THREE.BoxGeometry(0.09, 1.5, 0.09);
    stakeGeo.translate(0, 0.62, 0);
    const si = new THREE.InstancedMesh(stakeGeo, wood, stakes.length);
    stakes.forEach((o, i) => {
      si.setMatrixAt(i, m4.compose(v.set(o.x, o.y, o.z), yaw(o.p), sc.set(1, 0.9 + Math.abs(Math.sin(o.k * 12.9)) * 0.2, 1)));
      si.setColorAt(i, col.setRGB(0.36, 0.32, 0.27).multiplyScalar(0.85 + Math.abs(Math.sin(o.k * 7.3)) * 0.3));
    });
    si.computeBoundingSphere();
    group.add(si);
    const railGeo = new THREE.BoxGeometry(0.1, 2.6, 0.1);
    const ri = new THREE.InstancedMesh(railGeo, wood, rails.length);
    rails.forEach((o, i) => {
      dir.set(o.p.tx * Math.cos(RAIL_TILT), Math.sin(RAIL_TILT), o.p.tz * Math.cos(RAIL_TILT));
      q.setFromUnitVectors(up, dir);
      const s = 0.4 + o.f * 2; // stengene ligger i lag langs strekket
      ri.setMatrixAt(i, m4.compose(v.set(o.x + o.p.tx * s, o.y + 0.62, o.z + o.p.tz * s), q, sc.set(1, 1, 1)));
      ri.setColorAt(i, col.setRGB(0.47, 0.43, 0.37).multiplyScalar(0.8 + Math.abs(Math.sin((o.k + o.f) * 5.1)) * 0.35));
    });
    ri.computeBoundingSphere();
    ri.castShadow = true;
    group.add(ri);
  }

  // Kantstolper: hvite stolper med svart topp og refleks mot veien, på begge sider av hele veien.
  const paint = (g, hex) => {
    const c = new THREE.Color(hex), n = g.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(a, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    return g;
  };
  const body = paint(new THREE.BoxGeometry(0.13, 0.78, 0.13).translate(0, 0.39, 0), 0xf2f2ee);
  const top = paint(new THREE.BoxGeometry(0.135, 0.26, 0.135).translate(0, 0.91, 0), 0x16161a);
  const refl = paint(new THREE.BoxGeometry(0.07, 0.11, 0.02).translate(0, 0.92, 0.075), 0xffd23a);
  const postGeo = mergeGeometries([body, top, refl]);
  const spots = [];
  for (let i = 6; i < count - 6; i += POST_EVERY) {
    if (pts[i].deck > 0.3 || inTunnel(track, pts[i].s, FUNNEL)) continue; // der står det rekkverk eller murer
    for (const side of [0, 1]) {
      const lat = (side ? 1 : -1) * (pts[i].hw + 2.2);
      const cut = (track.surfaces ?? []).some((f) => f.kind === DIRT && pts[i].s > f.s0 - 3 && pts[i].s < f.s1 + 3 && lat > f.lat0 - 1 && lat < f.lat1 + 1);
      if (!cut) spots.push({ ...at(i, side, Math.abs(lat)), side }); // ikke midt i en jordvei
    }
  }
  const ki = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }), spots.length);
  spots.forEach((o, i) => {
    // Refleksen (lokal +z) skal peke inn mot veien.
    q.setFromAxisAngle(up, Math.atan2(-o.p.nx * o.sg, -o.p.nz * o.sg));
    ki.setMatrixAt(i, m4.compose(v.set(o.x, o.y, o.z), q, sc.set(1, 1, 1)));
  });
  ki.computeBoundingSphere();
  group.add(ki);
  group.add(buildBridge(track));
  return group;
}

// Et lukket tverrsnitt (liste av p => [sideforskyvning, høyde over dekket]) dratt langs banepunktene i0..i1.
// Tverrsnittet går med klokka sett i kjøreretningen (opp på venstre side, mot høyre på toppen), så flatene vender utover.
function sweep(track, i0, i1, loop) {
  const { pts, count } = track;
  const R = loop.length, pos = [], index = [];
  for (let i = i0; i <= i1; i++) {
    const p = pts[i % count];
    for (const f of loop) {
      const [lat, h] = f(p);
      const x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      pos.push(x, roadY(track, p.s, x, z) + h, z);
    }
  }
  for (let k = 0; k < i1 - i0; k++) {
    for (let r = 0; r < R; r++) {
      const a = k * R + r, b = k * R + ((r + 1) % R);
      index.push(a, b, a + R, b, b + R, a + R);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

// Broene: brodekke (betongbjelke under veien), rekkverk på begge sider og pilarer ned i dalen. Veien som går under, er helt åpen.
function buildBridge(track) {
  const group = new THREE.Group();
  const concrete = new THREE.MeshStandardMaterial({ color: 0xaeaba2, roughness: 0.85, metalness: 0, flatShading: true });
  const parts = [], steel = [], spots = [];
  for (const bridge of track.bridges) addBridge(track, bridge, parts, steel, spots);
  if (!parts.length) return group;
  const body = new THREE.Mesh(mergeGeometries(parts), concrete);
  body.name = 'bro';
  const rail = new THREE.Mesh(mergeGeometries(steel), new THREE.MeshStandardMaterial({ color: 0xc9ced3, metalness: 0.7, roughness: 0.35 }));
  for (const m of [body, rail]) { m.castShadow = m.receiveShadow = true; group.add(m); }
  if (!spots.length) return group;
  const geo = new THREE.BoxGeometry(1.6, 1, 1.6);
  geo.translate(0, 0.5, 0);
  const im = new THREE.InstancedMesh(geo, concrete, spots.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v = new THREE.Vector3(), sc = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  spots.forEach((o, k) => im.setMatrixAt(k, m4.compose(v.set(o.x, o.y - 0.6, o.z), q.setFromAxisAngle(up, -Math.atan2(o.p.tz, o.p.tx)), sc.set(1, o.h + 0.6, 1))));
  im.castShadow = true;
  im.computeBoundingSphere();
  group.add(im);
  return group;
}

const RAIL_W = 1.5, DECK_T = 1.1; // dekket stikker RAIL_W utenfor asfalten og er DECK_T tykt
function addBridge(track, bridge, parts, steel, spots) {
  const { pts, count } = track;
  let a = Math.ceil(bridge.s0 / SPACING), b = Math.floor(bridge.s1 / SPACING);
  while (a < b && pts[a % count].deck < 0.15) a++;
  while (b > a && pts[b % count].deck < 0.15) b--;
  // Dekket deles like fint på tvers som asfalten og ligger godt under den hele veien.
  const across = Array.from({ length: DECK_COLS + 1 }, (_, k) => (k / DECK_COLS) * 2 - 1);
  parts.push(sweep(track, a, b, [
    ...across.map((u) => (p) => [u * (p.hw + RAIL_W), -DECK_DROP]),
    ...across.map((u) => (p) => [-u * (p.hw + RAIL_W), -DECK_T]),
  ]));
  // Rekkverk av betong med skrå fot, og et stålrør på toppen.
  const pipe = Array.from({ length: 6 }, (_, k) => [1.36 - Math.cos((k / 6) * Math.PI * 2) * 0.07, 1.25 + Math.sin((k / 6) * Math.PI * 2) * 0.07]);
  for (const sd of [-1, 1]) {
    const wall = [[1, -0.2], [1.02, 0.2], [1.14, 0.45], [1.2, 0.95], [RAIL_W, 0.95], [RAIL_W + 0.04, -DECK_T]].map(([e, h]) => (p) => [sd * (p.hw + e), h]);
    parts.push(sweep(track, a, b, sd > 0 ? wall : wall.reverse()));
    const loop = pipe.map(([e, h]) => (p) => [sd * (p.hw + e), h]);
    steel.push(sweep(track, a, b, sd > 0 ? loop : loop.reverse()));
    for (let i = a; i <= b; i += 2) {
      const p = pts[i % count], lat = sd * (p.hw + 1.36), x = p.x + p.nx * lat, z = p.z + p.nz * lat;
      steel.push(new THREE.BoxGeometry(0.08, 0.35, 0.08).deleteAttribute('uv').translate(x, roadY(track, p.s, x, z) + 1.08, z));
    }
  }
  // Et par pilarer hver 20. meter med en bjelke mellom, men aldri i veien under.
  const mid = Math.round((a + b) / 2), low = bridge.under < 0 ? [] : Array.from({ length: 81 }, (_, k) => pts[(bridge.under - 40 + k + count) % count]);
  for (let i = mid - 10 * Math.floor((mid - a) / 10) - (bridge.under < 0 ? 5 : 0); i <= b; i += 10) {
    if (i < a || pts[i % count].deck < 2.2) continue;
    const p = pts[i % count], deck = roadHeight(p.s) - DECK_T;
    const feet = [-1, 1].map((sd) => { const lat = sd * (p.hw - 1.6), x = p.x + p.nx * lat, z = p.z + p.nz * lat; return { p, x, z, y: groundHeight(x, z) }; });
    if (feet.some((f) => low.some((q) => (q.x - f.x) ** 2 + (q.z - f.z) ** 2 < (q.hw + 4.5) ** 2))) continue;
    for (const f of feet) spots.push({ ...f, h: deck - f.y + 0.1 });
    parts.push(new THREE.BoxGeometry(1.8, 0.9, p.hw * 2 + 0.6).deleteAttribute('uv').rotateY(-Math.atan2(p.tz, p.tx)).translate(p.x, deck - 0.35, p.z));
  }
}
