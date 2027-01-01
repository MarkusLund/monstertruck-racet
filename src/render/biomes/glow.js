// Felles byggeklosser for biomene med svart himmel og lysende detaljer (månen og neonbyen): malte geometrideler med egen glød,
// additive glorier samlet i én tegning, himmelkuppel, stjerner, lysbånd langs veien og valg av plasser som ikke skjuler veien.
import * as THREE from 'three';
import { inTunnel } from '../../sim/track.js';
import { groundHeight, roadDistance } from '../../sim/terrain.js';
import { mergeGeometries, clamp01 } from '../scenery-util.js';

// ---- Geometrideler med farge og glød ----

// Gjør en geometri klar til sammenslåing: uindeksert, uten uv, med vertexfarge og glød (0 = vanlig flate, over 0 = lyser selv).
export function part(g, [r, gg, b], glow = 0) {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.deleteAttribute('uv');
  const count = n.attributes.position.count;
  const col = new Float32Array(count * 3);
  for (let i = 0; i < col.length; i += 3) { col[i] = r; col[i + 1] = gg; col[i + 2] = b; }
  n.setAttribute('color', new THREE.BufferAttribute(col, 3));
  n.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(glow), 1));
  return n;
}

export const box = (w, h, d, x, y, z, rgb, glow) => part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), rgb, glow);
export const cyl = (rTop, rBottom, h, x, y, z, rgb, glow, seg = 10) => part(new THREE.CylinderGeometry(rTop, rBottom, h, seg).translate(x, y, z), rgb, glow);
export const ball = (r, x, y, z, rgb, glow, seg = 12) => part(new THREE.SphereGeometry(r, seg, Math.max(4, seg >> 1)).translate(x, y, z), rgb, glow);

// Stang mellom to punkter.
export function rod(a, b, r, rgb, glow, seg = 5) {
  const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from);
  const len = dir.length();
  const g = new THREE.CylinderGeometry(r, r, len, seg, 1, true).translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize()));
  return part(g.translate(...a), rgb, glow);
}

export const assemble = (parts) => {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
};

// Materialet til geometri fra part(): delene med glød lyser i sin egen farge, så hele objektet er én tegning.
export function glowMaterial(params) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, ...params });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float glow;\nvarying float vGlow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlow = glow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += diffuseColor.rgb * vGlow;');
  };
  return mat;
}

// Plassering for instancedCells: posisjon, dreining rundt y og skala (t.s, eventuelt t.sx/sy/sz).
export function placer() {
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
  return (t, m4) => {
    const s = t.s ?? 1;
    q.setFromAxisAngle(up, t.rot);
    m4.compose(v.set(t.x, t.y, t.z), q, sc.set(s * (t.sx ?? 1), s * (t.sy ?? 1), s * (t.sz ?? 1)));
  };
}

// ---- Glorier ----

// Additive glorier som alltid vender mot kameraet: list = [{ x, y, z, size, sizeY?, rgb, blink? }]. Alt i én tegning.
// blink er vinkelfarten på blinkingen (0 = jevnt lys). Returnerer meshen; kall mesh.userData.tick(t) for blinkingen.
export function halos(list, range = 1500) {
  const n = list.length;
  const pos = new Float32Array(n * 12), corner = new Float32Array(n * 8), size = new Float32Array(n * 8);
  const col = new Float32Array(n * 12), blink = new Float32Array(n * 4), index = new Uint32Array(n * 6);
  list.forEach((h, i) => {
    for (let k = 0; k < 4; k++) {
      pos.set([h.x, h.y, h.z], (i * 4 + k) * 3);
      col.set(h.rgb, (i * 4 + k) * 3);
      corner.set([k & 1 ? 1 : -1, k & 2 ? 1 : -1], (i * 4 + k) * 2);
      size.set([h.size, h.sizeY ?? h.size], (i * 4 + k) * 2);
      blink[i * 4 + k] = h.blink ?? 0;
    }
    index.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  g.setAttribute('size', new THREE.BufferAttribute(size, 2));
  g.setAttribute('blink', new THREE.BufferAttribute(blink, 1));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  const time = { value: 0 };
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    uniforms: { time, range: { value: range } },
    vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `attribute vec2 corner, size; attribute float blink; uniform float time, range; varying vec2 vUv; varying vec3 vCol;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        float dist = -mv.z;
        float pulse = blink > 0.0 ? smoothstep(0.2, 0.9, sin(time * blink + position.x)) : 1.0;
        vCol = color * pulse * (1.0 - smoothstep(range * 0.5, range, dist));
        vUv = corner;
        mv.xy += corner * size;
        mv.z += min(size.x * 0.4, dist * 0.15);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `varying vec2 vUv; varying vec3 vCol;
      void main() {
        float a = max(0.0, 1.0 - length(vUv));
        gl_FragColor = vec4(vCol * (a * a * 0.75 + pow(a, 8.0)), 1.0);
      }`,
  }));
  mesh.frustumCulled = false; // gloriene ligger rundt hele banen
  mesh.renderOrder = 2;
  mesh.userData.tick = (t) => { time.value = t; };
  return mesh;
}

// ---- Himmelen ----

const SKY_RADIUS = 7600;

// Himmelkuppel med fast plass i verden (render.js sin bakgrunn følger skjermen). Teksturen er panorama: u rundt, v fra bunn til topp.
export function skyDome(cx, y, cz, texture) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 40, 24),
    new THREE.MeshBasicMaterial({ map: texture, side: THREE.BackSide, fog: false, depthWrite: false, toneMapped: false }));
  mesh.position.set(cx, y, cz);
  mesh.renderOrder = 1; // etter alt ugjennomsiktig, så bare synlige piksler fylles
  return mesh;
}

// Panoramatekstur til kuppelen: color(retning, ut) skriver sRGB 0–255 i ut. Litt støy hindrer striper i de mørke overgangene.
export function skyPanorama(w, h, rand, color) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const img = g.createImageData(w, h), d = img.data;
  const out = [0, 0, 0], dir = { x: 0, y: 0, z: 0 };
  for (let py = 0; py < h; py++) {
    const el = (0.5 - (py + 0.5) / h) * Math.PI, ce = Math.cos(el);
    dir.y = Math.sin(el);
    for (let px = 0; px < w; px++) {
      const a = ((px + 0.5) / w) * Math.PI * 2; // samme retning som SphereGeometry sine uv-er
      dir.x = -Math.cos(a) * ce; dir.z = Math.sin(a) * ce;
      color(dir, out);
      const k = (py * w + px) * 4, dither = rand() - 0.5;
      d[k] = out[0] + dither; d[k + 1] = out[1] + dither; d[k + 2] = out[2] + dither; d[k + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Stjerner som skarpe punkter (fast størrelse i piksler). minY: laveste høyde over horisonten (sinus).
export function stars(cx, y, cz, rand, count, size, minY, bright) {
  const pos = new Float32Array(count * 3), col = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = rand() * Math.PI * 2, sy = minY + (1 - minY) * rand(), r = Math.sqrt(1 - sy * sy) * SKY_RADIUS * 0.97;
    pos.set([Math.cos(a) * r, sy * SKY_RADIUS * 0.97, Math.sin(a) * r], i * 3);
    const v = bright * (0.25 + 0.75 * rand() ** 2), warm = rand();
    col.set(warm < 0.25 ? [v, v * 0.82, v * 0.62] : warm < 0.6 ? [v * 0.75, v * 0.87, v] : [v, v, v], i * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const p = new THREE.Points(g, new THREE.PointsMaterial({
    size, sizeAttenuation: false, vertexColors: true, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending,
  }));
  p.position.set(cx, y, cz);
  return p;
}

// ---- Langs veien ----

// Bånd på begge sider av veien, fra lat0 til lat1 (tall eller funksjon av banepunktet), delt på tvers i steg. color(i, side, f)
// gir lineær RGB (f = 0..1 fra lat0 til lat1). Biter som ville havnet nær en annen del av banen utelates.
export function roadRibbon(track, lat0, lat1, lift, steps, color) {
  const pos = [], col = [], index = [];
  const { pts, count } = track;
  const at = (v, p) => (typeof v === 'function' ? v(p) : v);
  for (const side of [-1, 1]) {
    let prev = -1;
    for (let i = 0; i <= count; i++) {
      const p = pts[i % count];
      const a = at(lat0, p), b = at(lat1, p);
      const ex = p.x + p.nx * side * b, ez = p.z + p.nz * side * b;
      const deck = p.deck > 0.05 || inTunnel(track, p.s, 26) || track.zones.some((z) => p.s > z.s0 && p.s < z.s1); // ikke på broer, under dem eller i tunneler
      if (deck || roadDistance(ex, ez) < b - 2) { prev = -1; continue; }
      const base = pos.length / 3;
      for (let k = 0; k <= steps; k++) {
        const f = k / steps, lat = a + (b - a) * f;
        const x = p.x + p.nx * side * lat, z = p.z + p.nz * side * lat;
        pos.push(x, groundHeight(x, z) + lift, z);
        col.push(...color(i % count, side, f));
      }
      if (prev >= 0) {
        for (let k = 0; k < steps; k++) {
          const q = prev + k, r = base + k;
          index.push(q, r, q + 1, q + 1, r, r + 1);
        }
      }
      prev = base;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(index);
  return g;
}

// Punkter langs begge sider av veien med fast avstand: [{ x, y, z, i, side, rot }] (i = banepunkt). rot dreier lokal +x mot veien.
export function alongRoad(track, step, lat, offset = 0) {
  const out = [];
  const every = Math.max(1, Math.round(step / 2)), start = Math.round(offset / 2);
  for (let i = start; i < track.count; i += every) {
    const p = track.pts[i];
    if (p.deck > 0.05 || inTunnel(track, p.s, 26)) continue;
    for (const side of [-1, 1]) {
      const l = Math.max(p.hw - track.halfWidth + lat, track.wallLat + 2.6); // følger veibredden
      const x = p.x + p.nx * side * l, z = p.z + p.nz * side * l;
      if (roadDistance(x, z) < track.wallLat + 2.4) continue;
      out.push({ x, y: groundHeight(x, z), z, i, side, rot: Math.atan2(p.nz * side, -p.nx * side) });
    }
  }
  return out;
}

// Siktlinjene en sjåfør trenger: korder fra hvert banepunkt til punktene 30–100 m lenger fram.
// Returnerer blocks(x, z, r): om noe høyt med radius r i (x, z) ville skjult veien (typisk på innsiden av en sving).
export function sightLines(track) {
  const { pts, count } = track;
  const lines = [];
  for (let i = 0; i < count; i += 4) {
    for (const o of [15, 32, 50]) { const a = pts[i], b = pts[(i + o) % count]; lines.push([a.x, a.z, b.x - a.x, b.z - a.z]); }
  }
  return (x, z, r) => lines.some(([ax, az, dx, dz]) => {
    const px = x - ax, pz = z - az;
    const t = clamp01((px * dx + pz * dz) / (dx * dx + dz * dz));
    return (px - dx * t) ** 2 + (pz - dz * t) ** 2 < (r + 12) ** 2;
  });
}

// Finner plasser til store motiver: flate nok, ikke i siktlinjen, og mest mulig rett foran bilen (synlig fra mange banepunkter).
// want = [{ r, minD, maxD }] i prioritert rekkefølge. Gir [{ x, y, z, face }] eller null; face = retningen (rot) mot nærmeste vei.
export function prominentSites({ track, cx, cz, inner, rand }, blocks, want, { spacing = 70, maxRise = 7, ok = () => true } = {}) {
  const { pts, count } = track;
  const cand = [];
  const step = 13, reach = Math.min(inner, inner - 380 + 170);
  for (let x = cx - reach; x < cx + reach; x += step) {
    for (let z = cz - reach; z < cz + reach; z += step) {
      const d = roadDistance(x, z);
      if (d < track.wallLat + 8 || !ok(x, z)) continue;
      let seen = 0;
      for (let i = 0; i < count; i += 4) {
        const p = pts[i], dx = x - p.x, dz = z - p.z, l2 = dx * dx + dz * dz;
        if (l2 < 2500 || l2 > 62500) continue;
        const c = (dx * p.tx + dz * p.tz) / Math.sqrt(l2);
        if (c > 0.94) seen += c > 0.985 ? 1.6 : 1;
      }
      cand.push({ x, z, d, score: seen * (0.85 + 0.3 * rand()) });
    }
  }
  cand.sort((a, b) => b.score - a.score);
  const taken = [];
  return want.map(({ r, minD, maxD }) => {
    const c = cand.find((o) => {
      if (o.d < track.wallLat + 3 + r || o.d < minD || o.d > maxD) return false;
      if (taken.some((t) => Math.hypot(t.x - o.x, t.z - o.z) < spacing + r) || blocks(o.x, o.z, r)) return false;
      let lo = Infinity, hi = -Infinity;
      for (let k = 0; k < 8; k++) {
        const h = groundHeight(o.x + Math.cos(k * 0.785) * r, o.z + Math.sin(k * 0.785) * r);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
      o.y = (lo * 2 + hi) / 3;
      return hi - lo < maxRise;
    });
    if (!c) return null;
    taken.push(c);
    let near = pts[0], best = Infinity;
    for (const p of pts) { const e = (p.x - c.x) ** 2 + (p.z - c.z) ** 2; if (e < best) { best = e; near = p; } }
    return { x: c.x, y: c.y, z: c.z, r, face: Math.atan2(-(near.z - c.z), near.x - c.x) };
  });
}
