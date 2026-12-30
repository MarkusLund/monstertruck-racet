// Utseendet til snø: kald, disig vinter med snødekte graner, bare steiner, frosne innsjøer, hytter, snømenn, isspir og fallende snø.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, mergeGeometries, canvasTex, softBlob, instancedCells } from '../scenery-util.js';

// Bakkefarger (lineære RGB, ganges med den grå teksturen). Snøen er blålig i skygge og nesten hvit i sol.
const C_SNOW = [0.86, 0.9, 0.98], C_SHADE = [0.46, 0.57, 0.8], C_DEEP = [0.3, 0.38, 0.58];
const C_ROCK = [0.17, 0.17, 0.19], C_DARK = [0.07, 0.07, 0.085], C_ICE = [0.38, 0.55, 0.62];
// Retningen mot sola i planet (se SUN_DIR i scenery-util.js: x -95, z 55).
const SX = -0.865, SZ = 0.501;

// Fargen til ett punkt i bakkenettet (ctx: se fjord-visual.js).
function groundColor({ h, grade, cav, wob, patch, water, x, z }) {
  // Hillshade: terrenget som stiger mot sola ligger i skygge (blålig), det som heller mot sola er lyst.
  const lit = (groundHeight(x + SX * 5, z + SZ * 5) - h) / 5; // positiv = oppoverbakke mot sola
  let c = mix(C_SNOW, C_SHADE, clamp01(0.25 + lit * 0.9 + (1 - patch) * 0.12 - wob * 0.01));
  c = mix(c, C_DEEP, clamp01(cav * 1.8 + (grade - 0.7) * 0.4));
  // Snødrev: striper av litt mørkere snø.
  const drift = 0.5 + 0.5 * Math.sin(x * 0.045 + Math.sin(z * 0.03) * 3 + wob * 0.3);
  c = c.map((v) => v * (0.93 + 0.07 * drift));
  // Bart fjell og mørk grunn der det er for bratt til at snøen ligger.
  const rock = clamp01((grade - 0.95) / 0.5);
  c = mix(c, mix(C_ROCK, C_DARK, clamp01((grade - 1.4) / 0.6)), rock * (0.55 + 0.45 * patch));
  if (h < water + 0.6) c = mix(c, C_ICE, clamp01(1 - (h - water) / 1.2) * 0.8);
  if (h < water) c = C_ICE;
  return c;
}

const paint = (g, r, gg, b) => {
  const c = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < c.length; i += 3) { c[i] = r; c[i + 1] = gg; c[i + 2] = b; }
  g.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return g;
};
const flatGround = (x, z, d = 2) => Math.hypot(groundHeight(x + d, z) - groundHeight(x - d, z), groundHeight(x, z + d) - groundHeight(x, z - d)) / (2 * d);

// Mørke graner med snø på grenene: en grønn kjegle per etasje med en hvit kjegle over, så bare kanten av grenene skimtes.
function forest(track, cx, cz, inner, rand, levels, out) {
  const road = Math.max(levels.base, levels.top);
  const tiers = [[3.2, 4.2, 2.6], [2.5, 3.6, 4.6], [1.7, 3.2, 6.5], [0.9, 2.4, 8.2]];
  const parts = [];
  for (const [r, h, y] of tiers) {
    const green = new THREE.ConeGeometry(r, h, 7);
    green.translate(0, y, 0);
    parts.push(paint(green, 0.7, 1.0, 0.8));
    const snow = new THREE.ConeGeometry(r * 0.9, h * 0.78, 7);
    snow.translate(0, y + h * 0.16, 0);
    parts.push(paint(snow, 1.0, 1.0, 1.0));
  }
  const trunk = new THREE.CylinderGeometry(0.35, 0.55, 3, 6);
  trunk.translate(0, 1.5, 0);
  parts.push(paint(trunk, 0.7, 0.45, 0.35));
  const geo = mergeGeometries(parts);

  const trees = [];
  const mask = Array.from({ length: 3 }, () => ({ fx: 0.004 + rand() * 0.01, fz: 0.004 + rand() * 0.01, p: rand() * 6.3 }));
  const span = inner * 0.95;
  for (let tries = 0; tries < 24000 && trees.length < 2600; tries++) {
    const x = cx + (rand() * 2 - 1) * span, z = cz + (rand() * 2 - 1) * span;
    if (roadDistance(x, z) < track.wallLat + 5) continue;
    let m = 0;
    for (const w of mask) m += Math.sin(x * w.fx + w.p) * Math.cos(z * w.fz - w.p);
    if (m / 3 + 0.35 < rand() * 0.9) continue;
    const h = groundHeight(x, z);
    if (h < levels.water + 1.5 || h > road + 42 + (rand() - 0.5) * 14) continue;
    if (flatGround(x, z) > 0.95) continue;
    trees.push({ x, y: h - 0.4, z, s: 0.7 + rand() * 0.85, rot: rand() * 6.3, shade: rand() });
  }
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true, flatShading: true });
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(trees, geo, mat, (t, m4) => {
    q.setFromAxisAngle(up, t.rot);
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s, t.s * (0.9 + t.shade * 0.35), t.s));
  }, (t, c) => c.setRGB(0.1 + t.shade * 0.07, 0.17 + t.shade * 0.1, 0.13 + t.shade * 0.06), out);
}

// Bare steiner med snø på toppen (hvitt der flaten peker opp).
function rocks(track, cx, cz, inner, rand, levels, out) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const n = geo.attributes.normal, col = new Float32Array(n.count * 3);
  for (let i = 0; i < n.count; i++) {
    const snow = clamp01((n.getY(i) - 0.3) / 0.25);
    col[i * 3] = 0.2 + snow * 0.75; col[i * 3 + 1] = 0.2 + snow * 0.75; col[i * 3 + 2] = 0.23 + snow * 0.75;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, flatShading: true, vertexColors: true });
  const items = [];
  for (let tries = 0; tries < 8000 && items.length < 300; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.9, z = cz + (rand() * 2 - 1) * inner * 0.9;
    const d = roadDistance(x, z);
    if (d < track.wallLat + 2.5 || (d > track.wallLat + 70 && rand() < 0.8)) continue;
    const h = groundHeight(x, z);
    if (h < levels.water - 0.5 || flatGround(x, z) > 0.75) continue;
    items.push({ x, y: h, z, s: (0.6 + rand() ** 3 * 3.5) * (d < track.wallLat + 18 ? 0.5 : 1), r: rand() * 6.3, a: rand(), b: rand(), c: rand() });
  }
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(items, geo, mat, (t, m4) => {
    q.setFromAxisAngle(up, t.r);
    m4.compose(v.set(t.x, t.y + t.s * 0.2, t.z), q, sc.set(t.s * (1 + t.a * 0.6), t.s * (0.6 + t.b * 0.5), t.s * (1 + t.c * 0.5)));
  }, (t, c) => c.setRGB(0.85 + t.c * 0.15, 0.85 + t.c * 0.15, 0.9 + t.c * 0.1), out);
}

// Isspir: små klynger av blekblå kjegler ved innsjøer og på steinete partier.
function iceSpires(track, cx, cz, inner, rand, levels, out) {
  const parts = [];
  for (const [dx, dz, r, h, tx, tz] of [[0, 0, 0.9, 7, 0.06, 0], [1.1, 0.5, 0.6, 4.5, 0.3, -0.25], [-0.9, 0.8, 0.5, 3.4, -0.3, 0.2], [0.3, -1.2, 0.45, 2.6, 0.1, 0.4]]) {
    const g = new THREE.ConeGeometry(r, h, 5);
    g.translate(0, h / 2 - 0.3, 0);
    g.rotateZ(tz); g.rotateX(tx);
    g.translate(dx, 0, dz);
    parts.push(g);
  }
  const geo = mergeGeometries(parts);
  const mat = new THREE.MeshStandardMaterial({ color: 0xbfe4f2, roughness: 0.12, metalness: 0.1, flatShading: true, emissive: 0x2a5a78, emissiveIntensity: 0.5 });
  const items = [];
  for (let tries = 0; tries < 9000 && items.length < 70; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.9, z = cz + (rand() * 2 - 1) * inner * 0.9;
    const d = roadDistance(x, z);
    if (d < track.wallLat + 6 || d > track.wallLat + 160) continue;
    const h = groundHeight(x, z);
    if (levels.hasWater && h < levels.water - 0.3) continue;
    const nearLake = levels.hasWater && h < levels.water + 4;
    if (!nearLake && rand() < 0.75) continue;
    items.push({ x, y: h, z, s: 0.7 + rand() * 1.4, r: rand() * 6.3 });
  }
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  instancedCells(items, geo, mat, (t, m4) => {
    q.setFromAxisAngle(up, t.r);
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(t.s, t.s, t.s));
  }, null, out, { shadow: false });
}

// Hytter med snø på taket, lys i vinduene og røyk fra pipa, i små grupper på flate partier. Pluss noen få snømenn.
function cabins(track, cx, cz, inner, rand, levels, out) {
  const W = levels.water;
  const houses = [];
  const centers = [];
  for (let tries = 0; tries < 6000 && centers.length < 5; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.9, z = cz + (rand() * 2 - 1) * inner * 0.9;
    const h = groundHeight(x, z);
    if (h < W + 2 || flatGround(x, z, 3) > 0.25 || roadDistance(x, z) < track.wallLat + 12) continue;
    if (centers.some((c) => Math.hypot(c.x - x, c.z - z) < 220)) continue;
    centers.push({ x, z });
  }
  for (const c of centers) {
    const want = 2 + Math.floor(rand() * 3);
    let placed = 0;
    for (let tries = 0; tries < 60 && placed < want; tries++) {
      const x = c.x + (rand() - 0.5) * 60, z = c.z + (rand() - 0.5) * 60;
      const h = groundHeight(x, z);
      if (h < W + 1.5 || flatGround(x, z, 3) > 0.3 || roadDistance(x, z) < track.wallLat + 8) continue;
      if (houses.some((o) => Math.hypot(o.x - x, o.z - z) < 14)) continue;
      const kind = rand();
      houses.push({ x, z, y: h, rot: rand() * 6.3, s: 0.8 + rand() * 0.4,
        wall: kind < 0.6 ? [0.32, 0.1, 0.06] : kind < 0.85 ? [0.3, 0.18, 0.09] : [0.55, 0.14, 0.1] });
      placed++;
    }
  }
  if (houses.length) {
    const wallGeo = new THREE.BoxGeometry(8, 7, 5.4);
    wallGeo.translate(0, 1.5, 0);
    const tri = new THREE.Shape();
    tri.moveTo(-3.3, 0); tri.lineTo(3.3, 0); tri.lineTo(0, 2.6); tri.closePath();
    const roofGeo = new THREE.ExtrudeGeometry(tri, { depth: 8.8, bevelEnabled: false });
    roofGeo.translate(0, 5, -4.4);
    roofGeo.rotateY(Math.PI / 2);
    // Snølag på taket: samme form, litt større og løftet.
    const snowTri = new THREE.Shape();
    snowTri.moveTo(-3.6, -0.15); snowTri.lineTo(3.6, -0.15); snowTri.lineTo(0, 2.85); snowTri.closePath();
    const snowGeo = new THREE.ExtrudeGeometry(snowTri, { depth: 9.4, bevelEnabled: false });
    snowGeo.translate(0, 5.18, -4.7);
    snowGeo.rotateY(Math.PI / 2);
    const chimney = new THREE.BoxGeometry(0.9, 2.2, 0.9);
    chimney.translate(1.6, 7.6, 0.9);
    const window = (lit) => canvasTex(128, (g, s) => {
      g.fillStyle = lit ? '#000000' : '#ffffff';
      g.fillRect(0, 0, s, s);
      g.fillStyle = lit ? '#ffc060' : '#20262c';
      for (const x of [0.15, 0.62]) g.fillRect(s * x, s * 0.5, s * 0.22, s * 0.2);
      g.fillStyle = lit ? '#000000' : '#3a2616';
      g.fillRect(s * 0.42, s * 0.62, s * 0.14, s * 0.38);
    });
    const walls = new THREE.InstancedMesh(wallGeo, new THREE.MeshStandardMaterial({
      map: window(false), emissiveMap: window(true), emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.85,
    }), houses.length);
    const roofs = new THREE.InstancedMesh(roofGeo, new THREE.MeshStandardMaterial({ color: 0x2a211d, roughness: 0.9, flatShading: true }), houses.length);
    const snows = new THREE.InstancedMesh(snowGeo, new THREE.MeshStandardMaterial({ color: 0xf2f6ff, roughness: 1 }), houses.length);
    const chimneys = new THREE.InstancedMesh(chimney, new THREE.MeshStandardMaterial({ color: 0x3a3430, roughness: 0.9 }), houses.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    const smokeMat = new THREE.SpriteMaterial({ map: softBlob(), color: 0xc4ccd6, transparent: true, opacity: 0.45, depthWrite: false });
    houses.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      m4.compose(new THREE.Vector3(h.x, h.y - 0.2, h.z), q, new THREE.Vector3(h.s, h.s, h.s));
      walls.setMatrixAt(i, m4); roofs.setMatrixAt(i, m4); snows.setMatrixAt(i, m4); chimneys.setMatrixAt(i, m4);
      walls.setColorAt(i, col.setRGB(...h.wall));
      // Røyk: noen myke blobber som driver oppover og sidelengs fra pipa.
      const p = new THREE.Vector3(1.6, 8.6, 0.9).multiplyScalar(h.s).applyQuaternion(q).add(new THREE.Vector3(h.x, h.y, h.z));
      for (let k = 0; k < 4; k++) {
        const sp = new THREE.Sprite(smokeMat);
        const sz = (2.5 + k * 1.8) * h.s;
        sp.scale.set(sz, sz, 1);
        sp.position.set(p.x + k * 1.6, p.y + k * 3.2 * h.s, p.z + k * 0.8);
        out.add(sp);
      }
    });
    for (const m of [walls, roofs, snows, chimneys]) { m.castShadow = true; m.receiveShadow = true; out.add(m); }
  }

  // Snømenn nær veien.
  const men = [];
  for (let tries = 0; tries < 4000 && men.length < 7; tries++) {
    const x = cx + (rand() * 2 - 1) * inner * 0.8, z = cz + (rand() * 2 - 1) * inner * 0.8;
    const d = roadDistance(x, z);
    if (d < track.wallLat + 7 || d > track.wallLat + 24 || flatGround(x, z, 3) > 0.25) continue;
    const h = groundHeight(x, z);
    if (h < W + 1.5 || men.some((o) => Math.hypot(o.x - x, o.z - z) < 90)) continue;
    men.push({ x, y: h, z, rot: rand() * 6.3 });
  }
  if (men.length) {
    const ball = (r, y) => { const g = new THREE.SphereGeometry(r, 10, 8); g.translate(0, y, 0); return paint(g, 1, 1, 1); };
    const nose = new THREE.ConeGeometry(0.12, 0.8, 5);
    nose.rotateZ(-Math.PI / 2);
    nose.translate(0.75, 3.1, 0);
    const hat = new THREE.CylinderGeometry(0.45, 0.45, 0.7, 8);
    hat.translate(0, 3.95, 0);
    const geo = mergeGeometries([ball(1.1, 1.0), ball(0.8, 2.4), ball(0.55, 3.35), paint(nose, 1.0, 0.35, 0.05), paint(hat, 0.08, 0.08, 0.1)]);
    const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
    instancedCells(men, geo, new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true }), (t, m4) => {
      q.setFromAxisAngle(up, t.rot);
      m4.compose(v.set(t.x, t.y - 0.3, t.z), q, new THREE.Vector3(1, 1, 1));
    }, null, out);
  }
}

// Fallende snø: en fast boks av punkter som vrapper rundt kameraet i vertex-shaderen (cameraPosition), så den følger hver spillerskjerm uten kamerakrok.
const SNOW_BOX = [90, 50, 90];
function snowfall(rand, out) {
  const N = 6500;
  const seed = new Float32Array(N * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = rand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(N * 3), 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { time: { value: 0 }, box: { value: new THREE.Vector3(...SNOW_BOX) }, tex: { value: softBlob() } },
    vertexShader: `
      uniform float time; uniform vec3 box;
      attribute vec4 seed; varying float vA;
      void main() {
        vec3 p = seed.xyz * box;
        p.y -= time * (2.2 + seed.w * 2.4);
        p.x += time * 1.6 + sin(time * 0.7 + seed.w * 40.0) * 1.4;
        p.z += cos(time * 0.55 + seed.x * 40.0) * 1.2;
        vec3 w = mod(p - cameraPosition + box * 0.5, box) - box * 0.5;
        vec4 mv = viewMatrix * vec4(cameraPosition + w, 1.0);
        vA = (1.0 - smoothstep(0.55, 1.0, length(w / (box * 0.5)))) * (0.55 + 0.45 * seed.w);
        gl_PointSize = clamp((0.12 + seed.w * 0.1) * 900.0 / max(-mv.z, 0.1), 1.5, 14.0);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform sampler2D tex; varying float vA;
      void main() { gl_FragColor = vec4(1.0, 1.0, 1.0, texture2D(tex, gl_PointCoord).a * vA); }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  out.add(pts);
  return mat;
}

export default {
  // Himmelen (sky.js): lav kontrast, gråblå mot nesten hvit horisont.
  sky: [[0, '#6f869e'], [0.45, '#9db0c4'], [0.8, '#cbd7e3'], [1, '#e4eaf0']],
  env: { horizon: [0.8, 0.85, 0.9], zenith: [0.32, 0.43, 0.58], below: [0.45, 0.53, 0.58] },
  fog: { color: 0xd5dee8, near: 240, far: 3000 }, // tettere dis: fjellene blir bleke og blålige
  hemi: { sky: 0xc4d6ee, ground: 0xa6b4c8, intensity: 1.25 }, // snøen kaster lys opp igjen
  sunColor: 0xffe6d0, // lav, kald sol
  sunIntensity: 2.3,
  sunGlow: 0xfff0e0,
  exposure: 0.92,
  water: { color: 0x84b2ba, roughness: 0.4, normalScale: 0.04, envMapIntensity: 0.3 }, // frosne innsjøer: matt is
  clouds: { cover: 0.72, color: 0xf2f5f8, shade: 0x9fb0c2, scale: 0.7, opacity: 0.85 },
  road: { asphalt: 0x6d7580, dust: 0xe9eff8, dustAmount: 0.8, shoulder: 0xdfe7f2 },
  groundColor,
  moods: [
    { // Klar, kald formiddag: knallblå himmel og glitrende snø.
      sky: [[0, '#1d58ad'], [0.42, '#5a97d6'], [0.78, '#b4d4ee'], [1, '#e6f0f7']],
      env: { horizon: [0.82, 0.9, 0.97], zenith: [0.14, 0.36, 0.72], below: [0.5, 0.58, 0.68] },
      fog: { color: 0xcfe0ee, near: 420, far: 4200 },
      hemi: { sky: 0xb4d0f6, ground: 0xb4c2d8, intensity: 1.05 },
      sunColor: 0xfff0d6, sunIntensity: 3.1, sunGlow: 0xfff6de, sunDir: [-95, 62, 55], exposure: 0.9,
      clouds: { cover: 0.3, color: 0xffffff, shade: 0xa9c0da, scale: 0.9, opacity: 0.9 },
    },
    { // Blåtimen: rosa rand i horisonten, blå snø og de første stjernene.
      sky: [[0, '#1c2f66'], [0.4, '#4a5f9e'], [0.7, '#a58fbd'], [0.88, '#eba9a6'], [1, '#ffc9a2']],
      env: { horizon: [0.86, 0.62, 0.66], zenith: [0.17, 0.26, 0.56], below: [0.32, 0.36, 0.54] },
      fog: { color: 0xb39ab8, near: 260, far: 3400 },
      hemi: { sky: 0xa6b6ea, ground: 0x8f98bf, intensity: 1.35 },
      sunColor: 0xffb894, sunIntensity: 2.7, sunGlow: 0xffc4a0, sunDir: [-95, 26, 55], exposure: 1.02,
      clouds: { cover: 0.42, color: 0xffc9bc, shade: 0x6d6a9c, scale: 0.6, opacity: 0.85 },
      stars: 0.5,
    },
  ],
  decorate(ctx) {
    const { track, cx, cz, inner, rand, levels, group } = ctx;
    forest(track, cx, cz, inner, rand, levels, group);
    rocks(track, cx, cz, inner, rand, levels, group);
    iceSpires(track, cx, cz, inner, rand, levels, group);
    cabins(track, cx, cz, inner, rand, levels, group);
    const snow = snowfall(rand, group);
    return { update: (dt, t) => { snow.uniforms.time.value = t; } };
  },
};
