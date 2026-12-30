// Utseendet til vulkan: svart basalt, glødende lava i elver og sprekker, basaltsøyler, forkullede trær og vulkaner i horisonten.
// Samme form på default-eksporten som fjord-visual.js.
import * as THREE from 'three';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mix, clamp01, lerp, mergeGeometries, instancedCells, tileNoise, dataTexture, canvasTex } from '../scenery-util.js';
import { makeScatter, placer, paint, groundPatches, skyDome, drift, puffs } from './landscape-util.js';

// Bakkefarger (lineære RGB, ganges med den grå teksturen).
const C_BASALT = [0.019, 0.023, 0.033], C_ASH = [0.105, 0.115, 0.145], C_OLD = [0.039, 0.043, 0.056], C_RUST = [0.15, 0.05, 0.03];
const C_RIDGE = [0.022, 0.022, 0.03], C_SULPHUR = [0.3, 0.24, 0.07], C_HOT = [1.7, 0.36, 0.05];
const SUN = [-95, 74, 55]; // retningen mot sola
const FOG = 0x6b3033;

// Fargen (lineær RGB-array) til ett punkt i bakkenettet. ctx: se fjord-visual.js.
function groundColor({ h, rel, grade, cav, wob, patch, water, x, z, tint }) {
  let c = mix(C_BASALT, C_OLD, patch);
  const flow = Math.sin(x * 0.043 + Math.sin(z * 0.031 + tint[0].a) * 2.4) * Math.sin(z * 0.037 + Math.sin(x * 0.027 + tint[1].b) * 2.2);
  c = mix(c, C_ASH, clamp01(flow * 1.4 - 0.15) * clamp01(1.1 - grade) * 0.85);
  c = mix(c, C_RUST, clamp01((wob - 2) / 10) * 0.45 * clamp01(0.4 + grade));
  c = mix(c, C_SULPHUR, clamp01((flow * wob - 5.5) / 4) * 0.35);
  // Bratte sider og høye rygger er nesten svarte, med rustrøde lag.
  const layer = 0.5 + 0.5 * Math.sin(h * 0.55 + Math.sin(x * 0.012 + tint[2].a) * 2);
  c = mix(c, mix(C_RIDGE, C_RUST, layer ** 4 * 0.6), clamp01((grade - 0.5) / 0.5));
  c = mix(c, C_RIDGE, clamp01((rel - 30) / 40) * 0.6);
  c = c.map((v) => v * (1 + clamp01(-cav * 2) * 0.6)); // eggene fanger lyset
  // Kanten mot lavaen gløder.
  const heat = clamp01(1 - (h - water) / 3.6);
  return mix(c, C_HOT, heat ** 2.4);
}

// Lavaflaten: størknede flak som driver, med glødende sprekker mellom. Tegnes med to lag støy i verdenskoordinater.
function lavaSurface({ cx, cz, inner, rand, levels, group, HORIZON }) {
  const S = 256, a = tileNoise(S, rand, [[4, 0.4], [8, 0.3], [16, 0.2], [32, 0.1]]), b = tileNoise(S, rand, [[8, 0.45], [16, 0.3], [32, 0.25]]);
  const map = dataTexture(S, (d) => {
    for (let i = 0; i < S * S; i++) { d[i * 4] = a[i] * 255; d[i * 4 + 1] = b[i] * 255; d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; }
  }, false);
  const time = { value: 0 };
  const mat = new THREE.MeshBasicMaterial({ map });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.time = time;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLava;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLava = (modelMatrix * vec4(position, 1.0)).xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLava;\nuniform float time;')
      .replace('#include <map_fragment>', `
        float slow = texture2D(map, vLava * 0.0035 + time * vec2(0.0011, 0.0007)).r;
        vec2 bend = vec2(slow, texture2D(map, vLava * 0.0051 - time * 0.0008).g) * 0.35;
        float plates = texture2D(map, vLava * 0.014 + bend + time * vec2(0.0016, -0.0011)).g;
        float fine = texture2D(map, vLava * 0.05 + bend * 2.0).r;
        float vein = 1.0 - smoothstep(0.0, 0.055, abs(plates + (fine - 0.5) * 0.12 - 0.5));
        float hot = smoothstep(0.5, 0.66, slow + (fine - 0.5) * 0.25);
        float heat = clamp(vein * (0.65 + 0.35 * sin(time * 0.7 + slow * 40.0)) + hot * 0.85, 0.0, 1.0);
        vec3 crust = mix(vec3(0.05, 0.012, 0.01), vec3(0.3, 0.035, 0.012), fine);
        diffuseColor.rgb = mix(crust, vec3(1.9, 0.3, 0.025), smoothstep(0.05, 0.6, heat)) + vec3(1.3, 0.85, 0.16) * smoothstep(0.6, 1.0, heat);
      `);
  };
  const size = (inner + HORIZON) * 2.2;
  const lava = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), mat);
  lava.position.set(cx, levels.water, cz);
  group.add(lava);
  return time;
}

// Bånd langs en sti på en flate. path: [{ x, z, w }], y(x, z) = høyden, heat(t) = glød 0..1 langs stien. Lyst i midten, mørkt i kantene.
function ribbon(path, y, heat) {
  const pos = [], col = [], idx = [];
  path.forEach((p, i) => {
    const n = path[Math.min(path.length - 1, i + 1)], b = path[Math.max(0, i - 1)];
    const dx = n.x - b.x, dz = n.z - b.z, l = Math.hypot(dx, dz) || 1, k = heat(i / (path.length - 1));
    for (const side of [-1, -0.32, 0.32, 1]) {
      const vx = p.x - (dz / l) * p.w * side, vz = p.z + (dx / l) * p.w * side;
      pos.push(vx, y(vx, vz), vz);
      const c = Math.abs(side) < 0.5 ? mix([0.5, 0.05, 0.008], [1.7, 0.27, 0.02], k) : [0.3 * k, 0.022 * k, 0.006];
      col.push(...c);
    }
    if (i) for (let s = 0; s < 3; s++) { const q = (i - 1) * 4 + s; idx.push(q, q + 1, q + 4, q + 1, q + 5, q + 4); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

// Sprekker i bakken som gløder: takkete, forgrenede bånd på flate partier langs veien. Alt i én geometri.
function cracks({ track, levels, group, rand }, scatter) {
  const parts = [];
  const spots = scatter({ count: 210, tries: 7000, near: 0.88, minD: 5, maxD: 80, maxSlope: 0.45, gap: 14, edge: true });
  const lift = (x, z) => groundHeight(x, z) + 0.16;
  const grow = (x, z, a, steps, w, deep) => {
    const path = [];
    for (let i = 0; i <= steps; i++) {
      if (roadDistance(x, z) < track.wallLat - 2 || groundHeight(x, z) < levels.water + 0.5) break;
      path.push({ x, z, w: Math.max(0.06, w * Math.sin(Math.PI * (0.12 + 0.88 * (i / steps))) * (0.7 + rand() * 0.6)) });
      if (deep && i > 1 && rand() < 0.3) grow(x, z, a + (rand() < 0.5 ? -1 : 1) * (0.7 + rand() * 0.6), 4 + Math.floor(rand() * 4), w * 0.6, false);
      a += (rand() - 0.5) * 0.5;
      const kink = a + (i % 2 ? 0.55 : -0.55) * (0.5 + rand()), step = 1.2 + rand() * 1.6;
      x += Math.cos(kink) * step; z += Math.sin(kink) * step;
    }
    if (path.length > 2) parts.push(ribbon(path, lift, (t) => 0.5 + 0.5 * Math.sin(Math.PI * t)));
  };
  for (const s of spots) grow(s.x, s.z, s.rot, 12 + Math.floor(s.c * 12), 0.28 + s.c * 0.45, true);
  if (!parts.length) return;
  group.add(new THREE.Mesh(mergeGeometries(parts), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })));
}

// Grus av lys aske og svart slagg på veikanten, så bakken ikke er jevn der man kjører forbi (flatt, ikke noe å kollidere med).
function cinders({ rand, group }, scatter) {
  const map = canvasTex(256, (g, s) => {
    for (let i = 0; i < 260; i++) {
      const a = rand() * 6.3, r = Math.sqrt(rand()) * s * 0.46, v = rand() < 0.35 ? 40 + rand() * 30 : 130 + rand() * 125, w = 2.2 + rand() ** 2 * 8;
      g.save();
      g.translate(s / 2 + Math.cos(a) * r, s / 2 + Math.sin(a) * r);
      g.rotate(rand() * 6.3);
      g.fillStyle = `rgb(${v},${v * 0.97},${v})`;
      g.fillRect(-w / 2, -w / 3, w, w * 0.7);
      g.restore();
    }
  });
  const items = scatter({ count: 1100, near: 1, minD: 5, maxD: 34, maxSlope: 0.6, edge: true }).map((t) => ({ ...t, s: 4 + rand() * 5 }));
  groundPatches(items, map, (t, c) => c.setRGB(0.24 + t.c * 0.2, 0.225 + t.c * 0.18, 0.245 + t.c * 0.2), group);
}

// Basaltsøyler: bunter av sekskantede søyler i ulik høyde, i klynger langs veien og på ryggene.
function columns({ rand, group, track }, scatter) {
  const bundle = (n, tall) => {
    const parts = [], R = 1.05;
    for (let i = 0; i < n; i++) {
      // Sekskantmønster fra midten og utover, høyest i midten.
      const ring = i === 0 ? 0 : i < 7 ? 1 : 2, k = ring === 1 ? i - 1 : i - 7;
      const a = (k / (ring === 1 ? 6 : 12)) * Math.PI * 2 + (ring === 1 ? Math.PI / 6 : 0), r = ring === 0 ? 0 : ring === 1 ? R * 1.74 : R * 3.22;
      const h = tall * (1 - ring * 0.22) * (0.72 + rand() * 0.4);
      const side = new THREE.CylinderGeometry(R * 0.97, R, h + 1.5, 6, 1, true).translate(Math.cos(a) * r, h / 2 - 0.75, Math.sin(a) * r);
      const top = new THREE.CircleGeometry(R * 0.97, 6).rotateX(-Math.PI / 2).rotateY(Math.PI / 6).translate(Math.cos(a) * r, h, Math.sin(a) * r);
      const tone = 0.75 + rand() * 0.4;
      parts.push(paint(side, [tone, tone * 0.97, tone]), paint(top, [tone * 2.1, tone * 1.95, tone * 1.9]));
    }
    return mergeGeometries(parts);
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, flatShading: true });
  const place = placer();
  const tint = (t, c) => c.setRGB(0.085 + t.c * 0.035, 0.08 + t.c * 0.028, 0.09 + t.c * 0.03);
  const low = scatter({ count: 190, tries: 5000, near: 0.75, minD: 5, maxD: 70, maxSlope: 0.7, clear: 5, gap: 8 }).map((t) => ({ ...t, y: t.y - 0.4, s: 0.55 + rand() * 0.6, sy: 0.6 + rand() * 0.8 }));
  instancedCells(low, bundle(11, 5.5), mat, place, tint, group);
  const high = scatter({ count: 90, tries: 4000, near: 0.6, minD: 11, maxD: 110, maxSlope: 0.9, clear: 11, gap: 20 }).map((t) => ({
    ...t, y: t.y - 0.8, s: 0.9 + rand() * 0.7, sy: (0.8 + rand() * 0.7) * (t.d > track.wallLat + 30 ? 1.25 : 1),
  }));
  instancedCells(high, bundle(19, 13), mat, place, tint, group);
}

// Skarpe lavablokker, med de minste tett inntil veien (fartsfølelse).
function boulders({ rand, group, track }, scatter) {
  const geo = new THREE.IcosahedronGeometry(1, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.38 * Math.sin(x * 5.1 + y * 3.7 + z * 7.3);
    p.setXYZ(i, x * k, y * k * 1.15, z * k);
  }
  geo.computeVertexNormals();
  const items = scatter({ count: 900, near: 0.8, minD: 3.8, maxD: 75, maxSlope: 0.9 }).map((t) => ({
    ...t, s: (0.45 + rand() ** 3 * 3.4) * (t.d < track.wallLat + 16 ? 0.5 : 1), tx: rand() * 6, tz: rand() * 6,
  }));
  instancedCells(items, geo, new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true }), placer(),
    (t, c) => c.setRGB(0.075 + t.c * 0.06, 0.066 + t.c * 0.045, 0.07 + t.c * 0.045), group);
}

// Forkullede trær: svarte stammer med nakne, vridde greiner.
function deadTrees({ rand, group }, scatter) {
  const limb = (r0, r1, len, x, y, z, tilt, turn, tone) => paint(
    new THREE.CylinderGeometry(r1, r0, len, 5, 1, true).translate(0, len / 2, 0).rotateZ(tilt).rotateY(turn).translate(x, y, z), [tone, tone * 0.9, tone * 0.88]);
  const tree = () => {
    const parts = [limb(0.5, 0.3, 4.4, 0, -0.4, 0, 0.05, 0, 0.8), limb(0.3, 0.12, 4.2, -0.2, 3.8, 0, -0.14, 0, 1)];
    for (let i = 0; i < 7; i++) {
      const y = 2.6 + i * 0.75, a = i * 2.4 + rand(), len = 2.9 - i * 0.24 + rand() * 0.6, tilt = 0.75 + rand() * 0.35;
      parts.push(limb(0.15, 0.05, len, -0.1, y, 0, tilt, a, 1));
      const ex = -Math.sin(tilt) * len * 0.62 * Math.cos(a), ez = Math.sin(tilt) * len * 0.62 * Math.sin(a);
      parts.push(limb(0.07, 0.02, len * 0.55, ex - 0.1, y + Math.cos(tilt) * len * 0.62, ez, tilt - 0.75, a + 0.5, 1.1));
    }
    return mergeGeometries(parts);
  };
  const items = scatter({ count: 420, tries: 7000, near: 0.7, minD: 4, maxD: 80, maxSlope: 0.6, clear: 5, gap: 6 })
    .map((t) => ({ ...t, s: 0.75 + rand() * 0.75, tx: (rand() - 0.5) * 0.3, tz: (rand() - 0.5) * 0.3, v: rand() < 0.5 }));
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true, side: THREE.DoubleSide });
  for (const v of [true, false]) instancedCells(items.filter((t) => t.v === v), tree(), mat, placer(), (t, c) => c.setRGB(0.05 + t.c * 0.03, 0.043 + t.c * 0.025, 0.043 + t.c * 0.024), group);
}

// Vulkanene i horisonten: kjegler med krater, raviner og lavastrømmer. Fjellet er én geometri og gløden én. Returnerer kratrene.
function volcanoes({ cx, cz, inner, rand, levels, group }) {
  const rock = [], glow = [], craters = [];
  const turn = rand() * Math.PI * 2;
  // Den største ligger nærmest og har utbrudd; de andre fordeles rundt, så man ser minst én fra hele runden.
  const list = [[0, 780, 560, 1], [1.45, 1500, 470, 0.35], [2.6, 1050, 400, 0.8], [3.7, 1900, 640, 0.5], [4.9, 1150, 440, 0.65]];
  for (const [a0, away, H, power] of list) {
    const a = turn + a0 + (rand() - 0.5) * 0.35, R = H * (1.55 + rand() * 0.25), rc = H * 0.17;
    const x0 = cx + Math.cos(a) * (inner + away), z0 = cz + Math.sin(a) * (inner + away), y0 = levels.water - 12;
    const ph = Array.from({ length: 5 }, () => rand() * 6.3);
    const breach = a + Math.PI + (rand() - 0.5) * 0.7; // skaret i kraterkanten vender mot banen
    // Høyden i avstand r fra midten, i retning v.
    const height = (r, v) => {
      const gully = Math.sin(v * 9 + ph[0] + Math.sin(r * 0.012 + ph[1]) * 0.8) * 0.5 + Math.sin(v * 17 + ph[2]) * 0.3 + Math.sin(v * 31 + ph[3] + r * 0.01) * 0.2;
      const notch = Math.max(0, Math.cos(v - breach)) ** 24;
      const rim = H * (1 + 0.035 * Math.sin(v * 3 + ph[4]) + 0.03 * gully - 0.13 * notch);
      if (r < rc) return rim - H * 0.2 * (1 - (r / rc) ** 2) * (1 - 0.3 * notch);
      const t = clamp01((r - rc) / (R - rc));
      return rim * (1 - t) ** 1.75 + gully * H * 0.05 * Math.sin(Math.PI * Math.min(1, t * 1.15)) - 6 * t;
    };
    const SEG = 72, radii = [0, 0.5, 0.8, 0.94, 1, 1.1, 1.3, 1.6, 2, 2.5, 3.1, 3.8, 4.7, 5.8, 7.2, 9].map((k) => (k <= 1 ? k * rc : rc + ((k - 1) / 8) * (R - rc)));
    const pos = [], col = [], idx = [];
    radii.forEach((r, i) => {
      for (let s = 0; s <= SEG; s++) {
        const v = (s / SEG) * Math.PI * 2, y = height(r, v), t = r / R;
        pos.push(x0 + Math.cos(v) * r, y0 + y, z0 + Math.sin(v) * r);
        const inside = r < rc, streak = 0.5 + 0.5 * Math.sin(v * 23 + ph[2] + Math.sin(r * 0.02) * 1.5);
        let c = mix([0.026, 0.024, 0.032], [0.12, 0.04, 0.03], streak ** 2 * (1 - t));
        c = mix(c, [0.13, 0.12, 0.135], clamp01(1 - Math.abs(t - 0.2) * 7) * 0.5); // askebelte under toppen
        if (inside) c = mix([1.5, 0.28, 0.04], c, clamp01(r / rc) ** 2);
        col.push(...c);
        if (i && s < SEG) { const q = i * (SEG + 1) + s, o = q - SEG - 1; idx.push(o, o + 1, q, o + 1, q + 1, q); }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    rock.push(g);
    // Lavastrømmer ned fra skaret (og en og to til på de mest aktive).
    const surface = (x, z) => y0 + height(Math.hypot(x - x0, z - z0), Math.atan2(z - z0, x - x0)) + H * 0.012;
    const flows = power > 0.6 ? 4 : 2;
    for (let f = 0; f < flows; f++) {
      let v = breach + (f ? (f % 2 ? 1 : -1) * (0.25 + 0.3 * f * rand() + 0.1 * f) : 0);
      const reach = f ? 0.35 + rand() * 0.35 : 0.8, path = [];
      let bend = 0;
      for (let i = 0; i <= 34; i++) {
        const t = i / 34, r = rc * 0.95 + t * reach * (R - rc);
        bend = bend * 0.8 + (rand() - 0.5) * 0.03; v += bend;
        path.push({ x: x0 + Math.cos(v) * r, z: z0 + Math.sin(v) * r, w: H * (f ? 0.014 : 0.022) * (0.85 + rand() * 0.3) * (1 + t * 1.2) });
      }
      glow.push(ribbon(path, surface, (t) => power * (1 - t) ** 0.8 + 0.12));
    }
    craters.push({ x: x0, y: y0 + H * 0.9, z: z0, H, rc, power });
  }
  group.add(new THREE.Mesh(mergeGeometries(rock), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 })));
  group.add(new THREE.Mesh(mergeGeometries(glow), new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })));
  return craters;
}

// Røyksøyler og lavafontener fra kratrene, og damp fra små åpninger i bakken ved veien.
function smoke(ctx, craters, scatter) {
  const { rand } = ctx, list = [];
  for (const { x, y, z, H, rc, power } of craters) {
    list.push({ x, y: y + H * 0.05, z, size: [rc * 5, rc * 5], life: 9, color: [1.4, 0.24, 0.03], alpha: 0.4 + power * 0.35, glow: 1, still: true });
    if (power < 0.6) continue;
    const n = Math.round(38 * power);
    for (let i = 0; i < n; i++) {
      const hot = rand() < 0.25;
      list.push({ x: x + (rand() - 0.5) * rc, y, z: z + (rand() - 0.5) * rc, vel: [H * 0.011 * (0.7 + rand()), H * 0.028 * (0.8 + rand() * 0.4), H * 0.006 * (rand() - 0.3)],
        life: 46, size: [rc * 1.8, rc * (7 + rand() * 5)], color: hot ? [0.2, 0.05, 0.032] : [0.05, 0.036, 0.043], alpha: 1 });
    }
    for (let i = 0; i < 26 * power; i++) {
      const a = rand() * 6.3, out = H * 0.028 * rand(), up = H * (0.1 + rand() * 0.075);
      list.push({ x, y: y - rc * 0.2, z, vel: [Math.cos(a) * out, up, Math.sin(a) * out], grav: H * 0.034, life: 6 + rand() * 2, size: [rc * 0.46, rc * 0.16], color: [2, 0.42, 0.04], alpha: 1, glow: 1 });
    }
  }
  for (const v of scatter({ count: 14, near: 0.9, minD: 8, maxD: 50, maxSlope: 0.5, gap: 60 })) {
    for (let i = 0; i < 4; i++) list.push({ x: v.x, y: v.y, z: v.z, vel: [0.7, 2.2 + rand(), 0.3], life: 6, size: [1.6, 8], color: [0.34, 0.25, 0.24], alpha: 0.32 });
  }
  return puffs(ctx, list);
}

export default {
  sunDir: SUN,
  ownSky: true, // himmelkuppelen lages i decorate (skyDome); stoppene under brukes bare som reserve
  sky: [[0, '#2a1a26'], [0.45, '#6b2a2e'], [0.8, '#b5452c'], [1, '#e0702f']],
  env: { horizon: [0.62, 0.3, 0.2], zenith: [0.15, 0.14, 0.24], below: [0.26, 0.07, 0.03] },
  fog: { color: FOG, near: 180, far: 3900 }, // rødbrun askedis
  hemi: { sky: 0xb2b6da, ground: 0x74423a, intensity: 1.5 }, // lavaen lyser opp nedenfra
  sunColor: 0xffd0b0,
  sunIntensity: 3.3,
  sunGlow: 0xff8a4a,
  exposure: 1.15,
  road: { asphalt: 0x74767f, dust: 0x2a2527, dustAmount: 0.45, shoulder: 0x1c1b20, line: 0xfff0dc, curbA: 0xff4a1c, curbB: 0xf0e6dc },
  water: null, // lavaen er en egen, glødende flate (lavaSurface)
  groundColor,
  decorate(ctx) {
    const scatter = makeScatter(ctx);
    skyDome(ctx, SUN, (d, noise, out) => {
      const y = Math.max(0, d.y), flat = 1 / (y + 0.13);
      const cloud = noise(d.x * flat * 34 + 40, d.z * flat * 34), wisp = noise(d.z * flat * 90, d.x * flat * 70 + 90);
      const low = Math.exp(-y * 7), ember = Math.exp(-y * 3.2);
      // Glødende horisont, mørk lilla topp og tunge skyer som er opplyst nedenfra.
      const dense = clamp01((cloud * 0.75 + wisp * 0.25 - 0.43) * 5) * clamp01(y * 9), under = clamp01((cloud - 0.5) * 6);
      const sun = clamp01(d.sun) ** 10;
      const base = [lerp(0.16, 0.95, ember * 0.9) + sun * 0.3, lerp(0.075, 0.36, ember ** 1.3) + sun * 0.16, lerp(0.13, 0.17, ember) + sun * 0.06];
      const lit = [0.2 + 0.62 * ember * (1 - under), 0.075 + 0.17 * ember * (1 - under), 0.1 + 0.05 * ember];
      for (let k = 0; k < 3; k++) {
        const s = lerp(base[k], lit[k], dense * 0.85);
        out[k] = clamp01(lerp(s, [0.42, 0.188, 0.2][k], low ** 3)); // går over i dis helt nederst
      }
    });
    const lava = lavaSurface(ctx);
    const craters = volcanoes(ctx);
    cracks(ctx, scatter);
    cinders(ctx, scatter);
    columns(ctx, scatter);
    boulders(ctx, scatter);
    deadTrees(ctx, scatter);
    const plume = smoke(ctx, craters, scatter);
    const embers = drift(ctx, { count: 420, box: [80, 36, 80], vel: [1.6, 1.5, 0.8], sway: 1.6, size: 0.22, colors: [0xff7a1e, 0xffa63a, 0xff4a12] });
    return { update: (dt, t) => { lava.value = plume.value = embers.value = t; } };
  },
};
