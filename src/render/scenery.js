// Omgivelsene rundt banen: bakkenett, vann og dekorasjon. Det som er biom-spesifikt (farger, himmel, trær, hus osv.)
// ligger i src/biomes/<navn>-visual.js og velges med terrainBiome(). Her er det generelle: bakkemeshen og vannflaten.
// Alt lages lokalt fra terrenget (som er seedet fra banen), så ingenting av dette sendes over nettet.
// Egen tilfeldighetsstrøm (ikke Math.random), så spillets tilfeldigheter ikke påvirkes av hva som tegnes.
import * as THREE from 'three';
import { posAt } from '../sim/track.js';
import { groundGrid, terrainLevels } from '../sim/terrain.js';
import { buildTunnels, floorLimit } from './tunnelmesh.js';
import {
  HORIZON, DETAIL_RANGE, mulberry, clamp01, tileNoise, dataTexture, canvasTex, mergeGeometries,
  instancedCells, softBlob, resetDetailCells, getDetailCells,
} from './scenery-util.js';

const INNER_FRAC = 0.74; // andel av rutene som brukes på den tette delen rundt banen
const CHUNKS = 6; // bakken deles i 6×6 biter, så det som er bak kameraet ikke tegnes

// Grå detaljtekstur (stein, gress og grus i ett): fargen kommer fra vertex-fargene.
function detailTexture(rand) {
  const S = 256;
  const n = tileNoise(S, rand);
  const fine = tileNoise(S, rand, [[64, 0.5], [128, 0.5]]);
  return dataTexture(S, (d) => {
    for (let i = 0; i < S * S; i++) {
      const v = 150 + (n[i] - 0.5) * 150 + (fine[i] - 0.5) * 70;
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = Math.max(0, Math.min(255, v));
      d[i * 4 + 3] = 255;
    }
  }, false); // lineære data: snittet (~0,59) kompenseres i shaderen
}

// Normalkart for småbølger på fjorden (sømløst).
function waterNormals(rand) {
  const S = 256;
  const h = tileNoise(S, rand, [[8, 0.5], [16, 0.3], [32, 0.2]]);
  return dataTexture(S, (d) => {
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = (h[y * S + ((x + 1) % S)] - h[y * S + ((x + S - 1) % S)]) * 6;
        const dy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * 6;
        const l = Math.hypot(dx, dy, 1);
        const k = (y * S + x) * 4;
        d[k] = (-dx / l * 0.5 + 0.5) * 255;
        d[k + 1] = (-dy / l * 0.5 + 0.5) * 255;
        d[k + 2] = (1 / l * 0.5 + 0.5) * 255;
        d[k + 3] = 255;
      }
    }
  }, false);
}

// Hvor langt (x, z) er utenfor asfaltkanten der veien går (veibredden varierer). Bare presis nær veien; ellers Infinity.
function roadEdge(track) {
  const { pts, count } = track;
  return (x, z, d) => {
    if (d > 32) return Infinity;
    let best = Infinity, at = 0;
    for (let i = 0; i < count; i += 4) { const e = (pts[i].x - x) ** 2 + (pts[i].z - z) ** 2; if (e < best) { best = e; at = i; } }
    return d - pts[at].hw;
  };
}

// Ligger (x, z) i en av snarveiene, eller tett inntil? Der skal det være fritt for trær og steiner.
const CLEAR = 3.5;
function inShortcut(track) {
  const lanes = track.shortcuts.map(({ s0, s1, lat0, lat1 }) => ({
    lat0: lat0 - CLEAR, lat1: lat1 + CLEAR, pts: Array.from({ length: Math.ceil((s1 - s0) / 4) + 1 }, (_, i) => posAt(track, s0 + i * 4)),
  }));
  return (x, z) => lanes.some(({ lat0, lat1, pts }) => pts.some((p) => {
    const dx = x - p.x, dz = z - p.z;
    const lat = -dx * Math.sin(p.theta) + dz * Math.cos(p.theta);
    return lat > lat0 && lat < lat1 && Math.abs(dx * Math.cos(p.theta) + dz * Math.sin(p.theta)) < CLEAR;
  }));
}

// Koordinater langs én akse: jevnt i midten, så stadig grovere ut mot horisonten.
function axisCoords(n, inner, outer) {
  const k = Math.min(1, (inner * (1 - INNER_FRAC)) / (INNER_FRAC * (outer - inner)));
  return Float32Array.from({ length: n + 1 }, (_, i) => {
    const u = (i / n) * 2 - 1, au = Math.abs(u);
    if (au <= INNER_FRAC) return (u / INNER_FRAC) * inner;
    const t = (au - INNER_FRAC) / (1 - INNER_FRAC);
    return Math.sign(u) * (inner + (outer - inner) * (t * k + t * t * (1 - k)));
  });
}

// Bakkens detaljmønster etter antall teksturoppslag: 7 = fra tre kanter i to størrelser pluss store flekker, 4 = den grove
// størrelsen bare ovenfra, 2 = begge bare ovenfra.
const GRAIN = {
  7: 'float near = TRI(0.08), wide = TRI(0.0173), big = texture2D(map, vWPos.xz * 0.0075 + 0.37).r;',
  4: 'float near = TRI(0.08), wide = texture2D(map, vWPos.xz * 0.0173).r, big = wide;',
  2: 'float near = texture2D(map, vWPos.xz * 0.08).r, wide = texture2D(map, vWPos.xz * 0.0173).r, big = wide;',
};

// Et grovere nett over de samme hjørnene, til biter som er langt unna: to og to ruter slås sammen, unntatt der keep(hjørne) gir true (ved
// veien ville bakken stukket opp gjennom asfalten, og mot horisonten er nettet grovt fra før). Mot kanten av biten og mot tette felt beholdes hjørnet midt på siden, så nettene møtes uten glipper.
function coarseIndex(w, hgt, keep) {
  const out = [], nx = w - 1, nz = hgt - 1;
  const full = (x, z) => { // er feltet som begynner i (x, z) tett? Utenfor biten regnes som tett.
    if (x < 0 || z < 0 || x + 2 > nx || z + 2 > nz) return true;
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) if (keep((z + j) * w + x + i)) return true;
    return false;
  };
  for (let z = 0; z < nz; z += 2) {
    for (let x = 0; x < nx; x += 2) {
      const a = z * w + x;
      if (full(x, z)) {
        for (let j = 0; j < 2 && z + j < nz; j++) for (let i = 0; i < 2 && x + i < nx; i++) { const p = a + j * w + i; out.push(p, p + w, p + 1, p + 1, p + w, p + w + 1); }
        continue;
      }
      const b = a + 2, c = a + 2 * w, d = c + 2, mid = a + w + 1;
      const left = full(x - 2, z), down = full(x, z + 2), right = full(x + 2, z), up = full(x, z - 2);
      if (!left && !down && !right && !up) { out.push(a, c, b, b, c, d); continue; }
      const ring = [a, left && a + w, c, down && c + 1, d, right && b + w, b, up && a + 1].filter((v) => v !== false);
      ring.forEach((v, k) => out.push(mid, v, ring[(k + 1) % ring.length]));
    }
  }
  return out;
}

// n: ruter per side i bakkenettet (tett nær banen, grovere ut mot horisonten).
function terrainMesh(track, cx, cz, inner, rand, visual, { terrainCells: n, groundTaps, terrainLod }) {
  const N1 = n + 1;
  const { water, base, top } = terrainLevels();
  const road = Math.max(base, top);
  const xs = axisCoords(n, inner, inner + HORIZON), zs = xs;
  const pos = new Float32Array(N1 * N1 * 3), col = new Float32Array(N1 * N1 * 3), uv = new Float32Array(N1 * N1 * 2);
  const { height, away } = groundGrid(Float64Array.from(xs, (x) => cx + x), Float64Array.from(zs, (z) => cz + z));
  const hs = new Float32Array(height);
  const edge = roadEdge(track), coarse = 440 / n, reach = 0.5 * coarse ** 3 + 3 + Math.max(...track.pts.map((p) => p.hw));
  for (let iz = 0, k = 0; iz <= n; iz++) {
    const z = cz + zs[iz], v = iz / n;
    for (let ix = 0; ix <= n; ix++, k++) {
      const x = cx + xs[ix], d = away[k];
      // Litt under veien, så asfalten aldri stikkes gjennom. Grovere nett (lave nivåer) må dukke dypere og lenger ut.
      const dip = d < reach ? 0.18 * coarse * (1 - clamp01((edge(x, z, d) - 0.5 * coarse ** 3) / 3)) : 0;
      pos[k * 3] = x; pos[k * 3 + 1] = d < 40 ? Math.min(height[k] - dip, floorLimit(track, x, z, 2 * inner / INNER_FRAC / n)) : height[k]; pos[k * 3 + 2] = z;
      uv[k * 2] = ix / n; uv[k * 2 + 1] = v;
    }
  }
  const tint = Array.from({ length: 4 }, () => ({ a: rand() * 6.3, b: rand() * 6.3 }));
  // Bølgene i fargene er produkter av noe som bare følger x og noe som bare følger z, så sinusene regnes én gang per rad og kolonne.
  const alongX = (f) => Float64Array.from({ length: N1 }, (_, i) => f(pos[i * 3])), alongZ = (f) => Float64Array.from({ length: N1 }, (_, i) => f(pos[i * N1 * 3 + 2]));
  const ax = alongX((x) => Math.sin(x * 0.013 + tint[0].a)), az = alongZ((z) => Math.cos(z * 0.011 + tint[0].b));
  const bx = alongX((x) => Math.sin(x * 0.05 + tint[1].a)), bz = alongZ((z) => Math.sin(z * 0.047));
  const px = alongX((x) => Math.sin(x * 0.021 + tint[2].a)), pz = alongZ((z) => Math.cos(z * 0.019 + tint[2].b));
  const at = { h: 0, rel: 0, grade: 0, cav: 0, wob: 0, patch: 0, road, water, x: 0, z: 0, tint }; // gjenbrukes for alle nodene
  for (let iz = 0, k = 0; iz <= n; iz++) {
    const up = iz ? N1 : 0, down = iz < n ? N1 : 0, sz = zs[Math.min(n, iz + 1)] - zs[Math.max(0, iz - 1)];
    at.z = pos[k * 3 + 2];
    for (let ix = 0; ix <= n; ix++, k++) {
      const h = hs[k], left = ix ? 1 : 0, right = ix < n ? 1 : 0;
      const l = hs[k - left], r = hs[k + right], u = hs[k - up], d = hs[k + down], sx = xs[ix + right] - xs[ix - left];
      // Hulninger blir mørkere (skygge i skar og raviner), rygger litt lysere.
      const cav = ((l + r + u + d) / 4 - h) / ((sx + sz) / 4);
      at.h = h; at.rel = h - road; at.cav = cav; at.x = pos[k * 3];
      at.grade = Math.hypot((r - l) / sx, (d - u) / sz);
      at.wob = ax[ix] * az[iz] * 9 + bx[ix] * bz[iz] * 3;
      at.patch = 0.5 + 0.5 * px[ix] * pz[iz];
      const c = visual.groundColor(at);
      const shade = Math.max(0.72, Math.min(1.15, 1 + cav * 0.9));
      col[k * 3] = c[0] * shade; col[k * 3 + 1] = c[1] * shade; col[k * 3 + 2] = c[2] * shade;
    }
  }
  const index = new Uint32Array(n * n * 6);
  let q = 0;
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const a = iz * N1 + ix, b = a + 1, c = a + N1, d = c + 1;
      index[q++] = a; index[q++] = c; index[q++] = b; index[q++] = b; index[q++] = c; index[q++] = d;
    }
  }
  // Normalene regnes på hele nettet (ingen sømmer), så deles det i biter som kan siles bort når de er utenfor synsfeltet.
  const full = new THREE.BufferGeometry();
  full.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  full.setIndex(new THREE.BufferAttribute(index, 1));
  full.computeVertexNormals();
  const nrm = full.attributes.normal.array;
  full.dispose();

  // Detaljteksturen legges på i verdenskoordinater fra tre kanter (triplanar), så stupene ikke blir utstrakte striper.
  const mat = new THREE.MeshStandardMaterial({ map: detailTexture(rand), roughness: 0.95, metalness: 0, vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvWNorm = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;\nvarying vec3 vWNorm;\n#define TRI(k) (texture2D(map, vWPos.zy * k).r * bw.x + texture2D(map, vWPos.xz * k).r * bw.y + texture2D(map, vWPos.xy * k).r * bw.z)')
      .replace('#include <map_fragment>', `
        vec3 bw = pow(abs(normalize(vWNorm)), vec3(4.0));
        bw /= bw.x + bw.y + bw.z;
        float far = smoothstep(90.0, 320.0, length(vViewPosition)); // langt unna: grovere mønster, så flisene ikke synes
        ${GRAIN[groundTaps]}
        float d1 = mix(near * 0.75 + wide * 0.25, wide, far);
        diffuseColor.rgb *= d1 * 1.7 * (0.8 + 0.35 * (big * 1.7 - 1.0));
      `);
  };
  const group = new THREE.Group();
  const parts = CHUNKS, per = n / parts, wide = (i) => Math.abs((i / n) * 2 - 1) > INNER_FRAC;
  for (let cz0 = 0; cz0 < parts; cz0++) {
    for (let cx0 = 0; cx0 < parts; cx0++) {
      const ix0 = Math.round(cx0 * per), ix1 = Math.round((cx0 + 1) * per);
      const iz0 = Math.round(cz0 * per), iz1 = Math.round((cz0 + 1) * per);
      const w = ix1 - ix0 + 1, hgt = iz1 - iz0 + 1;
      const P = new Float32Array(w * hgt * 3), C = new Float32Array(w * hgt * 3), Nm = new Float32Array(w * hgt * 3), U = new Float32Array(w * hgt * 2);
      for (let iz = iz0; iz <= iz1; iz++) {
        const src = iz * N1 + ix0, dst = (iz - iz0) * w;
        for (const [to, from, k] of [[P, pos, 3], [C, col, 3], [Nm, nrm, 3], [U, uv, 2]]) to.set(from.subarray(src * k, (src + w) * k), dst * k);
      }
      const dense = (w - 1) * (hgt - 1) * 6;
      const keep = (k) => { const ix = ix0 + (k % w), iz = iz0 + Math.floor(k / w); return wide(ix) || wide(iz) || away[iz * N1 + ix] < reach + 6; };
      const sparse = terrainLod < Infinity ? coarseIndex(w, hgt, keep) : [];
      const I = new Uint32Array(dense + sparse.length); // det grove nettet ligger etter det tette
      I.set(sparse, dense);
      let j = 0;
      for (let z = 0; z < hgt - 1; z++) {
        for (let x = 0; x < w - 1; x++) {
          const a = z * w + x, b = a + 1, c = a + w, d = c + 1;
          I[j++] = a; I[j++] = c; I[j++] = b; I[j++] = b; I[j++] = c; I[j++] = d;
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(P, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(Nm, 3));
      g.setAttribute('color', new THREE.BufferAttribute(C, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
      g.setIndex(new THREE.BufferAttribute(I, 1));
      g.computeBoundingSphere();
      g.setDrawRange(0, dense);
      const mesh = new THREE.Mesh(g, mat);
      mesh.userData = { dense, sparse: sparse.length };
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    }
  }
  // Fargen bakken ville hatt i (x, z), for åsene over tunnelene.
  const paint = (x, z, h, grade) => visual.groundColor({
    ...at, x, z, h, grade, rel: h - road, cav: 0,
    wob: Math.sin(x * 0.013 + tint[0].a) * Math.cos(z * 0.011 + tint[0].b) * 9 + Math.sin(x * 0.05 + tint[1].a) * Math.sin(z * 0.047) * 3,
    patch: 0.5 + 0.5 * Math.sin(x * 0.021 + tint[2].a) * Math.cos(z * 0.019 + tint[2].b),
  });
  return { group, mat, paint };
}

// Bygger alle omgivelsene med utseendet `visual` og miljøkartet `env` (vannet speiler det). Returnerer en gruppe som legges i
// scenen, en update(dt) for animasjon (vann og fosser), en view(kamera, rekkevidde) som siler bort det som er langt unna, og en
// coarsen(kameraer, avstand) som forenkler bakken langt unna.
// restart() begynner animasjonen på nytt, som i en nybygd verden.
export function buildScenery(track, visual, env, gfx) {
  const group = new THREE.Group();
  resetDetailCells(inShortcut(track), gfx);
  const levels = terrainLevels();
  const rand = mulberry((Math.floor(track.length * 7919) ^ Math.floor(track.pts[3].x * 1000)) >>> 0);
  const xs = track.pts.map((p) => p.x), zs = track.pts.map((p) => p.z);
  const bb = { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
  const inner = Math.max(bb.x1 - bb.x0, bb.z1 - bb.z0) / 2 + 380;

  const soil = terrainMesh(track, cx, cz, inner, rand, visual, gfx), ground = soil.group;
  group.add(ground, buildTunnels(track, soil));

  // Vannet (fjorden): blank flate som speiler himmelen, med småkrusninger som driver sakte. Biomer uten vann har water: null.
  let normals = null;
  if (visual.water && levels.hasWater) {
    const w = visual.water;
    normals = waterNormals(rand);
    const size = (inner + HORIZON) * 2.2;
    normals.repeat.set(size / 60, size / 60);
    const water = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshStandardMaterial({
      color: w.color, roughness: w.roughness, metalness: 0.05, envMap: env, envMapIntensity: w.envMapIntensity,
      normalMap: normals, normalScale: new THREE.Vector2(w.normalScale, w.normalScale),
    }));
    water.rotation.x = -Math.PI / 2;
    water.position.set(cx, levels.water, cz);
    water.receiveShadow = true;
    group.add(water);
  }

  // Biomets dekorasjon (trær, steiner, hus, skyer ...).
  const decor = visual.decorate({
    track, cx, cz, inner, rand, levels, group, HORIZON, gfx,
    instancedCells, mergeGeometries, canvasTex, softBlob,
  });

  let t = 0;
  const update = (dt) => {
    t += dt;
    normals?.offset.set(t * 0.004, t * 0.0025);
    decor?.update?.(dt, t);
  };
  const cells = getDetailCells();
  // Kalles før hver spillerskjerm tegnes: skjul ruter med trær og steiner som er langt unna dette kameraet.
  const view = (camPos, range = 1) => {
    for (const im of cells) {
      const sph = im.boundingSphere;
      im.visible = sph.center.distanceTo(camPos) - sph.radius < DETAIL_RANGE * range;
    }
  };
  // Én gang per bilde: biter av bakken som er lenger unna alle kameraene enn dist (m), tegnes med det grove nettet.
  const coarsen = (eyes, dist) => {
    if (gfx.terrainLod === Infinity) return;
    for (const { geometry: g, userData: { dense, sparse } } of ground.children) {
      const { center, radius } = g.boundingSphere, far = eyes.every((e) => center.distanceTo(e) - radius > dist);
      g.setDrawRange(far ? dense : 0, far ? sparse : dense);
    }
  };
  return { group, cells, update, view, coarsen, restart: () => { t = 0; } };
}
