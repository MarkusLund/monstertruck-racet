// Landskap: fjell og fjorder. Alt er deterministisk (seedet med bane-seed) så verten og klientene får identisk terreng.
// Veien følger en egen høydeprofil langs banen (lange stigninger og utforkjøringer, flat ved start/mål).
// Utenfor barrierene går terrenget bratt over i et fjellfelt: høye tinder på den ene siden, stup ned mot fjorden på den andre.
import { SPACING, RAMP_LEN, WALL_LAT, STYLES, alongFrom, smoothstep as smooth } from './track.js';
import { BIOMES, biomeForSeed } from './biomes.js';
import { trackName } from './tracknames.js';
import { kernels } from './kernels.js';
import fjord from './biomes/fjord.js';
import orken from './biomes/orken.js';
import sno from './biomes/sno.js';
import strand from './biomes/strand.js';
import vulkan from './biomes/vulkan.js';
import host from './biomes/host.js';
import mane from './biomes/mane.js';
import by from './biomes/by.js';

const BIOME_TERRAIN = { fjord, orken, sno, strand, vulkan, host, mane, by };

const CELL = 3; // oppløsning på høyderutenettet rundt banen
const MARGIN = 150; // hvor langt utenfor banen rutenettet går (her slipper fjellene fri)
const ROAD_BUMPS = 0.22; // hvor mye av de små kulene som slår inn på selve veien
const GRADIENT_EPS = 1.5;
const FLAT_START = 10, FLAT_FADE = 16; // flat sone rundt start/mål og ramper (meter fra midtlinjen/rampen)
const CLIFF_IN = WALL_LAT + 1.5, CLIFF_OUT = WALL_LAT + 30; // der veien slutter og fjellet tar over
const STEEPEST = 0.34; // bratteste veibakke når bakketopper legges oppå stigningen
// Bratteste veibakke i lave landskap er en andel av det banekarakteren ber om (en strand skal ikke ha fjelloverganger).
const CALM = { strand: 0.6, by: 0.55 };
const BANK_FROM = 1 / 160, BANK_FULL = 1 / 45; // doseringen starter ved denne krumningen og er full ved denne (rad per meter)
const CUT_REACH = 34; // så langt fra midten av en snarvei terrenget rettes av for den (meter)
const BANK_FADE = 14; // doseringen dør ut over så mange meter utenfor asfalten


function mulberry(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Små kuler på og ved veien: [bølgelengde, amplitude].
const BUMPS = [[230, 4.2], [130, 3.2], [80, 2.4], [48, 1.4], [30, 0.9]];
// Fjellfeltets form (PEAKS, MOUNTAIN_AMP, UP_SLOPE, DOWN_SLOPE, CRAG, vannstand og shape-kroken) kommer fra biomet i src/biomes/<navn>.js.

// Terrenget som er i bruk. Hvert spill (Game.terrain) har sitt eget og setter det aktivt med useTerrain før det regner: i Cloudflare-
// workeren deler flere rom denne modulen.
let active = null; // { track, seed, biome, params, bumps, peaks, noise, grid, profile, bank, base, water, top, cx, cz, reach, mem }

// Gradientstøy (Perlin) med egen seed: gir naturlige rygger, skar og daler i fjellene.
function makeNoise(r) {
  const perm = Array.from({ length: 256 }, (_, i) => i);
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [perm[i], perm[j]] = [perm[j], perm[i]];
  }
  const p = new Uint8Array(512);
  for (let i = 0; i < 512; i++) p[i] = perm[i & 255];
  const gx = new Float32Array(256), gz = new Float32Array(256);
  for (let i = 0; i < 256; i++) { const a = r() * Math.PI * 2; gx[i] = Math.cos(a); gz[i] = Math.sin(a); }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const noise = (x, z) => {
    const xi = Math.floor(x), zi = Math.floor(z);
    const xf = x - xi, zf = z - zi;
    const X = xi & 255, Z = zi & 255;
    const a = p[X + p[Z]], b = p[X + 1 + p[Z]], c = p[X + p[Z + 1]], d = p[X + 1 + p[Z + 1]];
    const u = fade(xf), v = fade(zf);
    const n00 = gx[a] * xf + gz[a] * zf, n10 = gx[b] * (xf - 1) + gz[b] * zf;
    const n01 = gx[c] * xf + gz[c] * (zf - 1), n11 = gx[d] * (xf - 1) + gz[d] * (zf - 1);
    const top = n00 + (n10 - n00) * u, bot = n01 + (n11 - n01) * u;
    return (top + (bot - top) * v) * 1.4; // omtrent -1..1
  };
  // Summert støy over flere oktaver (-1..1).
  const fbm = (x, z, oct) => {
    let h = 0, amp = 0.5, norm = 0;
    for (let o = 0; o < oct; o++) { h += noise(x, z) * amp; norm += amp; x = x * 2.03 + 17.1; z = z * 2.03 - 9.7; amp *= 0.5; }
    return h / norm;
  };
  // Ryggestøy (0..1): skarpe egger og fjelltopper, glattere i dalene.
  const ridged = (x, z, oct) => {
    let h = 0, amp = 0.5, norm = 0, weight = 1;
    for (let o = 0; o < oct; o++) {
      let n = 1 - Math.abs(noise(x, z));
      n *= n;
      n *= weight;
      weight = Math.min(1, n * 1.6);
      h += n * amp; norm += amp;
      x = x * 2.1 + 5.3; z = z * 2.1 + 11.9; amp *= 0.52;
    }
    return h / norm;
  };
  return { noise, fbm, ridged, tables: [p, gx, gz] };
}

const waves = (r, list, scale = 1) => list.map(([len, amp]) => {
  const dir = r() * Math.PI * 2;
  const k = (Math.PI * 2) / len;
  return { kx: Math.cos(dir) * k, kz: Math.sin(dir) * k, phase: r() * Math.PI * 2, amp: amp * scale };
});

const sumWaves = (ws, x, z) => {
  let h = 0;
  for (const w of ws) h += w.amp * Math.sin(w.kx * x + w.kz * z + w.phase);
  return h;
};

// Setter et terreng fra setTerrain aktivt igjen.
export function useTerrain(terrain) { active = terrain; }

// Bygger terrenget for en bane, setter det aktivt og returnerer det. Kalles når en ny bane lages (verten og klientene med samme seed
// gir samme terreng).
export function setTerrain(track, seed) {
  if (active && active.track === track && active.seed === seed) return active;
  const biome = biomeForSeed(seed), params = BIOME_TERRAIN[biome];
  const r = mulberry((seed ^ 0x9e3779b9) >>> 0);
  const bumps = waves(r, BUMPS, params.bumpScale ?? 1);
  const peaks = waves(r, params.peaks);
  const profile = roadProfile(track, r, STYLES[track.style].grade * (CALM[biome] ?? 1));
  let base = 0;
  for (const h of profile) base += h;
  base /= profile.length;
  const xs = track.pts.map((p) => p.x), zs = track.pts.map((p) => p.z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const reach = Math.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 120;
  const noise = makeNoise(mulberry((seed ^ 0x51ed27f3) >>> 0)); // egen strøm, så veiprofilen ikke endres
  active = { track, seed, biome, params, bumps, peaks, noise, profile, bank: roadBank(track), base, cx, cz, reach, mem: {} };
  active.grid = buildGrid(active);
  let lo = Infinity;
  profile.forEach((h, i) => { lo = Math.min(lo, h - Math.abs(active.bank[i]) * (track.pts[i].hw + 2)); }); // den lave kanten i doserte svinger teller med
  active.water = params.waterBelow ? params.waterBelow(lo, base, track, active.mem) : -Infinity; // vannflaten relativt til veien (fjorden ligger godt under det laveste punktet); -Infinity = ingen vann
  active.top = Math.max(...profile);
  if (kernels.terrain) fillGrid(active);
  track.name = trackName(seed, biome, track.style);
  return active;
}

// Høyden til veien langs banen: noen få lange bølger per runde, skalert så den bratteste bakken blir grade, pluss bakketoppene
// og bølgefeltene i track.relief.
function roadProfile(track, r, grade) {
  const { count, length } = track;
  const harm = [[1, 1], [2, 0.75], [3, 0.35], [4, 0.15]].map(([k, a]) => ({ k, a: a * (0.6 + r() * 0.8), ph: r() * Math.PI * 2 }));
  const raw = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = (i * SPACING) / length;
    for (const h of harm) raw[i] += h.a * Math.sin(Math.PI * 2 * h.k * u + h.ph);
  }
  // Kryssing (bro over undergang): begge veiene ligger på samme nivå ved kryssingen, så bakken under broen er entydig.
  if (track.bridge) {
    const { index: a, under: b } = track.bridge;
    const v = (raw[a] + raw[b]) / 2;
    for (const c of [a, b]) {
      for (let i = 0; i < count; i++) {
        const d = Math.min(Math.abs(i - c), count - Math.abs(i - c)) * SPACING;
        const w = 1 - smooth(45, 120, d);
        raw[i] = raw[i] + (v - raw[i]) * w;
      }
    }
  }
  // Flat oppstilling: rundt start/mål holdes veien på samme høyde som startstreken.
  for (let i = 0; i < count; i++) {
    const d = Math.min(i, count - i) * SPACING;
    raw[i] = raw[0] + (raw[i] - raw[0]) * smooth(30, 110, d);
  }
  let steep = 1e-6;
  for (let i = 0; i < count; i++) steep = Math.max(steep, Math.abs(raw[(i + 1) % count] - raw[i]) / SPACING);
  const k = grade / steep;
  const profile = Float32Array.from(raw, (h) => (h - raw[0]) * k);
  for (const { s, half, h } of track.relief) {
    // Der bakken alt er bratt, blir kulen lavere, så summen aldri blir brattere enn STEEPEST.
    let g = 0;
    for (let i = Math.ceil((s - half) / SPACING); i * SPACING < s + half; i++) g = Math.max(g, Math.abs(raw[i + 1] - raw[i]) * k / SPACING);
    const top = Math.max(1, Math.min(h, ((STEEPEST - g) * 2 * half) / Math.PI));
    for (let i = Math.ceil((s - half) / SPACING); i * SPACING < s + half; i++) profile[i] += (top / 2) * (1 + Math.cos((Math.PI * (i * SPACING - s)) / half));
  }
  return profile;
}

// Dosering: sidehelningen (høyde per meter mot høyre, altså negativ i høyresvinger) i hvert banepunkt. Glattet langs banen, og
// null ved start/mål, bro, undergang og ramper. Svak i snarveiene, der innsiden må være jevn å kjøre på.
function roadBank(track) {
  const { count, k } = track;
  const max = STYLES[track.style].bank;
  const R = 9; // glatting: ±18 m, to ganger
  const bank = new Float64Array(count);
  for (let i = 0; i < count; i++) {
    let sum = 0, w = 0;
    for (let o = -2 * R; o <= 2 * R; o++) { const v = 2 * R + 1 - Math.abs(o); sum += k[(i + o + count) % count] * v; w += v; }
    const c = sum / w, s = i * SPACING;
    let b = -Math.sign(c) * max * smooth(BANK_FROM, BANK_FULL, Math.abs(c)) * smooth(110, 170, Math.min(i, count - i) * SPACING);
    const near = (z) => Math.max(0, z.s0 - s, s - z.s1);
    for (const z of track.zones) b *= smooth(2, 50, near(z));
    for (const j of track.jumps) b *= smooth(4, 34, near(j));
    for (const c of track.shortcuts) b *= 0.45 + 0.55 * smooth(0, 40, near(c));
    bank[i] = b;
  }
  return bank;
}

// Rutenettet rundt banen: for hver node avstand til midtlinjen (dist), veihøyden med dosering (road), hvor mye fjellet (cliff) og
// småkulene (factor) slår inn, og avstanden dekorasjonen skal holde til vei og snarveier (clear). Terrenghøyden (h) fylles inn
// første gang noen spør etter den.
function buildGrid({ track, profile, bank }) {
  const { pts, count } = track;
  const xs = pts.map((p) => p.x), zs = pts.map((p) => p.z);
  const x0 = Math.min(...xs) - MARGIN, z0 = Math.min(...zs) - MARGIN;
  const nx = Math.ceil((Math.max(...xs) + MARGIN - x0) / CELL) + 1;
  const nz = Math.ceil((Math.max(...zs) + MARGIN - z0) / CELL) + 1;
  const size = nx * nz;
  const dist = new Float32Array(size), road = new Float32Array(size), cliff = new Float32Array(size), clear = new Float32Array(size), factor = new Float32Array(size);
  const grid = { x0, z0, nx, nz, factor, dist, road, cliff, clear, h: new Float32Array(size).fill(NaN) };
  const flatAt = flatPoints(track), cutAt = track.shortcuts.flatMap(shortcutPoints(track));
  if (kernels.grid) {
    const xz = (list) => Float64Array.from(list.flatMap((p) => [p.x, p.z]));
    kernels.grid(Float64Array.from(pts.flatMap((p) => [p.x, p.z, p.nx, p.nz, p.tx, p.tz, p.hw])), profile, bank, xz(flatAt), xz(cutAt), Float64Array.of(x0, z0, nx, nz), CLIFF_IN, dist, road, cliff, clear, factor);
    return grid;
  }
  const near = nearestPoints(pts, x0, z0, nx, nz);
  const flat = splat(flatAt, FLAT_START + FLAT_FADE, x0, z0, nx, nz);
  const cut = splat(cutAt, CUT_REACH, x0, z0, nx, nz);
  const loose = new Int32Array(size);
  let n = 0;
  for (let iz = 0, k = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++, k++) {
      const x = x0 + ix * CELL, z = z0 + iz * CELL;
      const i = near[k], p = pts[i];
      const d = Math.sqrt((p.x - x) ** 2 + (p.z - z) ** 2);
      const side = (x - p.x) * p.nx + (z - p.z) * p.nz < 0 ? -1 : 1;
      const f = i + (d < 60 ? alongFrom(pts, i, x, z) / SPACING : 0) + count, j = Math.floor(f), u = f - j;
      const i0 = j % count, i1 = i0 + 1 === count ? 0 : i0 + 1;
      // Doseringen følger veiflaten ut til like utenfor kanten, og jevnes så ut mot terrenget.
      const edge = p.hw + 2;
      const tilt = side * Math.min(d, edge) * (1 - smooth(edge, edge + BANK_FADE, d));
      dist[k] = d;
      road[k] = profile[i0] * (1 - u) + profile[i1] * u + (bank[i0] * (1 - u) + bank[i1] * u) * tilt;
      if (d > p.hw + 7 && d < 100 && ix && iz && ix < nx - 1 && iz < nz - 1) loose[n++] = k;
      const c = cut[k]; // avstand til midten av nærmeste snarvei
      cliff[k] = smooth(CLIFF_IN, CLIFF_OUT, d) * smooth(12, 32, c);
      clear[k] = c < CUT_REACH ? Math.min(d, c + 11 + 80 * smooth(16, CUT_REACH, c)) : d; // snarveien regnes som vei, men bare i nærheten av den
      factor[k] = (ROAD_BUMPS + (1 - ROAD_BUMPS) * smooth(12, 45, d) * smooth(10, 32, c)) * smooth(FLAT_START, FLAT_START + FLAT_FADE, flat[k]);
    }
  }
  // Midt mellom to deler av banen hopper veihøyden fra den ene til den andre. Jevn ut alt utenfor veikantene, så det blir en skråning.
  for (let pass = 0; pass < 8; pass++) {
    for (let q = 0; q < n; q++) {
      const k = pass % 2 ? loose[n - 1 - q] : loose[q];
      road[k] += ((road[k - 1] + road[k + 1] + road[k - nx] + road[k + nx]) / 4 - road[k]) * 1.5;
    }
  }
  return grid;
}

// Punkter der veien skal være uten småkuler: det brede startområdet, kryssingen og rampene.
function flatPoints(track) {
  const { pts, count } = track;
  const out = [];
  const add = (i) => out.push(pts[(i + count) % count]);
  for (let o = -30; o <= 20; o += 3) add(o);
  if (track.bridge) for (const c of [track.bridge.index, track.bridge.under]) for (let o = -30; o <= 30; o += 3) add(c + o);
  for (const j of track.jumps) for (let s = j.s0 - 4; s <= j.s1 + RAMP_LEN * 0.4; s += SPACING) add(Math.round(s / SPACING));
  return out;
}

// Punkter langs midten av en snarvei.
const shortcutPoints = (track) => (c) => {
  const out = [], lat = (c.lat0 + c.lat1) / 2;
  for (let i = Math.ceil(c.s0 / SPACING); i * SPACING <= c.s1; i++) {
    const p = track.pts[i];
    out.push({ x: p.x + p.nx * lat, z: p.z + p.nz * lat });
  }
  return out;
};

// Avstanden fra hver node til nærmeste av punktene, men aldri mer enn reach (så bare nodene rundt punktene trenger å regnes ut).
function splat(points, reach, x0, z0, nx, nz) {
  const out = new Float32Array(nx * nz).fill(reach * reach);
  const r = Math.ceil(reach / CELL);
  for (const p of points) {
    const cx = Math.round((p.x - x0) / CELL), cz = Math.round((p.z - z0) / CELL);
    for (let iz = Math.max(0, cz - r); iz <= Math.min(nz - 1, cz + r); iz++) {
      for (let ix = Math.max(0, cx - r); ix <= Math.min(nx - 1, cx + r); ix++) {
        const d = (x0 + ix * CELL - p.x) ** 2 + (z0 + iz * CELL - p.z) ** 2;
        if (d < out[ix + iz * nx]) out[ix + iz * nx] = d;
      }
    }
  }
  for (let k = 0; k < out.length; k++) out[k] = Math.sqrt(out[k]);
  return out;
}

// Nærmeste banepunkt for hver node. Regnes først ut i et grovere nett (hver COARSE-te node), der svaret spres utover fra veien i to
// sveip. Så arver hver node svaret fra det grove nettet og finjusterer det ved å gå langs banen så lenge det blir nærmere.
const COARSE = 3;
function nearestPoints(pts, x0, z0, nx, nz) {
  const count = pts.length;
  const px = Float64Array.from(pts, (p) => p.x), pz = Float64Array.from(pts, (p) => p.z);
  const cell = CELL * COARSE, mx = Math.ceil(nx / COARSE) + 1, mz = Math.ceil(nz / COARSE) + 1;
  const near = new Int32Array(mx * mz).fill(-1);
  const d2 = (i, x, z) => (px[i] - x) * (px[i] - x) + (pz[i] - z) * (pz[i] - z);
  // Går langs banen fra punkt i til det ikke lenger blir nærmere (x, z).
  const walk = (i, x, z) => {
    let d = d2(i, x, z), best = i;
    for (;;) { const j = best + 1 === count ? 0 : best + 1, e = d2(j, x, z); if (e >= d) break; best = j; d = e; }
    if (best !== i) return best;
    for (;;) { const j = best === 0 ? count - 1 : best - 1, e = d2(j, x, z); if (e >= d) break; best = j; d = e; }
    return best;
  };
  for (let i = 0; i < count; i++) {
    const cx = Math.round((px[i] - x0) / cell), cz = Math.round((pz[i] - z0) / cell), x = x0 + cx * cell, z = z0 + cz * cell;
    const k = cx + cz * mx;
    if (near[k] < 0 || d2(i, x, z) < d2(near[k], x, z)) near[k] = i;
  }
  const visit = (ix, iz, dir) => {
    const k = ix + iz * mx, x = x0 + ix * cell, z = z0 + iz * cell;
    let best = near[k], d = best < 0 ? Infinity : d2(best, x, z);
    for (let n = 0; n < 4; n++) { // naboene som sveipet alt har vært innom
      const jx = n === 0 || n === 2 ? ix - dir : n === 3 ? ix + dir : ix, jz = n ? iz - dir : iz;
      if (jx < 0 || jz < 0 || jx >= mx || jz >= mz) continue;
      const i = near[jx + jz * mx];
      if (i < 0 || i === best || d2(i, x, z) > d + 400) continue;
      const j = walk(i, x, z), e = d2(j, x, z);
      if (e < d) { best = j; d = e; }
    }
    near[k] = best;
  };
  for (let iz = 0; iz < mz; iz++) for (let ix = 0; ix < mx; ix++) visit(ix, iz, 1);
  for (let iz = mz - 1; iz >= 0; iz--) for (let ix = mx - 1; ix >= 0; ix--) visit(ix, iz, -1);
  for (let iz = 0; iz < mz; iz++) for (let ix = 0; ix < mx; ix++) visit(ix, iz, 1);
  const out = new Int32Array(nx * nz);
  for (let iz = 0, k = 0; iz < nz; iz++) {
    for (let ix = 0; ix < nx; ix++, k++) {
      const x = x0 + ix * CELL, z = z0 + iz * CELL;
      const cx = Math.floor(ix / COARSE), cz = Math.floor(iz / COARSE), q = cx + cz * mx;
      let best = -1, d = Infinity;
      // De fire hjørnene i den grove cellen rundt noden.
      for (let n = 0; n < 4; n++) {
        const i = near[q + (n & 1) + (n >> 1) * mx];
        if (i === best) continue;
        const e = d2(i, x, z);
        if (e < d) { best = i; d = e; }
      }
      out[k] = walk(best, x, z);
    }
  }
  return out;
}

function profileAtRaw(profile, track, s) {
  const f = ((((s % track.length) + track.length) % track.length) / SPACING);
  const i = Math.floor(f) % track.count;
  const u = f - Math.floor(f);
  return profile[i] * (1 - u) + profile[(i + 1) % track.count] * u;
}

// Bilineær interpolasjon i et av rutenettets felt.
function sample(arr, grid, x, z, fallback) {
  const fx = (x - grid.x0) / CELL, fz = (z - grid.z0) / CELL;
  if (fx < 0 || fz < 0 || fx >= grid.nx - 1 || fz >= grid.nz - 1) return fallback;
  const ix = Math.floor(fx), iz = Math.floor(fz);
  const u = fx - ix, v = fz - iz;
  const k = ix + iz * grid.nx;
  const top = arr[k] * (1 - u) + arr[k + 1] * u;
  const bot = arr[k + grid.nx] * (1 - u) + arr[k + grid.nx + 1] * u;
  return top * (1 - v) + bot * v;
}

// Fjellfeltet uten veien. Brede massiver og fjorddaler (lange bølger, litt vridd så de ikke blir rette), med skarpe rygger
// og skar på toppen. Lenger fra banen reiser fjellene seg høyere, så horisonten blir en fjellkjede. Rundt veinivå (base)
// forsterkes høyden, så åssidene blir bratte – opp mot tinder eller ned mot fjorden.
function mountain(x, z) {
  const { noise: N, base, params: P } = active;
  const wx = x + 90 * N.fbm(x * 0.0019, z * 0.0019, 2), wz = z + 90 * N.fbm(x * 0.0019 + 31.7, z * 0.0019 - 12.3, 2);
  const broad = sumWaves(active.peaks, wx, wz) / 1.5; // omtrent -1..1: daler og massiver
  const far = smooth(active.reach, active.reach + 1100, Math.hypot(x - active.cx, z - active.cz));
  const land = smooth(-0.55, 0.35, broad); // ingen rygger i fjordbunnen
  const ridge = N.ridged(wx * 0.0024, wz * 0.0024, 6);
  let m = broad * P.mountainAmp + (ridge - 0.3) * (45 + 150 * far) * land + far * 75 * land;
  m += N.fbm(x * 0.017, z * 0.017, 3) * (2.5 + 4 * land); // småknauser og ur
  if (P.shape) m = P.shape(m, x, z, { noise: N, base, broad, far, land, smooth, water: active.water, mem: active.mem });
  return base + m + P.crag * Math.tanh(m / 9) + Math.max(0, m - 25) * 0.5;
}

// Terrenghøyden regnet ut fra bunnen av, med verdiene fra rutenettet: r = veihøyde, c = fjellandel, d = avstand til veien.
function terrain(x, z, r, c, d, factor) {
  const h = r + sumWaves(active.bumps, x, z) * factor;
  if (c < 0.001) return h;
  // Nær veien holdes fjellsidene innenfor en snittbratthet (oppover slakere enn nedover mot fjorden),
  // så man ser lia og skogen og ikke en vegg rett bak barrieren. Lenger ute slipper fjellet fri.
  const t = Math.max(0, d - CLIFF_IN);
  const off = mountain(x, z) - r;
  const A = off > 0 ? 8 + active.params.upSlope * t : 4 + active.params.downSlope * t;
  const held = A * Math.tanh(off / A);
  const free = smooth(MARGIN - 75, MARGIN - 12, d);
  return h + (held + (off - held) * free) * c;
}

// Regner ut høyden i en node i rutenettet (hver node bare én gang; verdien avhenger ikke av rekkefølgen).
function fillNode(g, k) {
  if (g.h[k] === g.h[k]) return;
  const ix = k % g.nx;
  const y = terrain(g.x0 + ix * CELL, g.z0 + ((k - ix) / g.nx) * CELL, g.road[k], g.cliff[k], g.dist[k], g.factor[k]);
  g.h[k] = Number.isFinite(y) ? y : g.road[k];
}

// Regner ut alle nodene på én gang med C++-koden (tallene står i samme rekkefølge i World.mm). Alle maskinene må ha det samme
// terrenget, så noen av dem sjekkes mot JavaScript-koden. Er noe forskjellig, brukes den i stedet.
let filled = null; // terrenget C++-koden har nå
function fillGrid(t) {
  const { grid: g, params: P, noise, mem } = t, { h } = g;
  filled = null;
  const waves = [t.bumps, t.peaks].map((ws) => Float64Array.from(ws.flatMap((w) => [w.kx, w.kz, w.phase, w.amp])));
  kernels.terrain(Float64Array.of(BIOMES.indexOf(t.biome), t.base, t.water, t.cx, t.cz, t.reach, P.mountainAmp, P.upSlope, P.downSlope, P.crag,
    g.x0, g.z0, g.nx, g.nz, mem.hx ?? 0, mem.hz ?? 0, CLIFF_IN), ...noise.tables, ...waves, g.road, g.cliff, g.dist, g.factor, h);
  for (let i = 0; i < 40; i++) {
    const k = Math.floor((i / 40) * h.length), y = h[k], x = t.cx + (i - 20) * 170, z = t.cz + ((i * 7) % 40 - 20) * 170;
    h[k] = NaN;
    fillNode(g, k);
    if (h[k] !== y || Math.abs(kernels.far(x, z) - terrain(x, z, t.base, 1, 1e4, 1)) > 1e-6) { h.fill(NaN); delete kernels.terrain; return; }
  }
  filled = t;
}

// Høyden (groundHeight) og avstanden til veien (roadDistance) i alle kryssene mellom xs og zs, radvis.
export function groundGrid(xs, zs) {
  const n = xs.length, height = new Float64Array(n * zs.length), away = new Float64Array(n * zs.length);
  if (filled && filled === active) {
    kernels.heights(active.grid.h, active.grid.clear, xs, zs, height, away);
    return { height, away };
  }
  for (let j = 0, k = 0; j < zs.length; j++) {
    for (let i = 0; i < n; i++, k++) { height[k] = groundHeight(xs[i], zs[j]); away[k] = roadDistance(xs[i], zs[j]); }
  }
  return { height, away };
}

// Terrenghøyde i (x, z). Faller tilbake til 0 før terrenget er bygget.
// Innenfor rutenettet er bakken en kvadratisk B-spline gjennom nodene: glatt høyde OG glatt helning, så hjulene aldri møter en knekk.
export function groundHeight(x, z) {
  if (!active) return 0;
  const g = active.grid, { nx, h } = g;
  const fx = (x - g.x0) / CELL, fz = (z - g.z0) / CELL;
  const ix = Math.round(fx), iz = Math.round(fz);
  if (!(ix >= 1 && iz >= 1 && ix < nx - 1 && iz < g.nz - 1)) return filled === active ? kernels.far(x, z) : terrain(x, z, active.base, 1, 1e4, 1);
  const u = fx - ix, v = fz - iz;
  const a0 = 0.5 * (0.5 - u) * (0.5 - u), a2 = 0.5 * (0.5 + u) * (0.5 + u), a1 = 1 - a0 - a2;
  const b0 = 0.5 * (0.5 - v) * (0.5 - v), b2 = 0.5 * (0.5 + v) * (0.5 + v), b1 = 1 - b0 - b2;
  const k = ix + iz * nx;
  const y = b0 * (a0 * h[k - nx - 1] + a1 * h[k - nx] + a2 * h[k - nx + 1])
    + b1 * (a0 * h[k - 1] + a1 * h[k] + a2 * h[k + 1])
    + b2 * (a0 * h[k + nx - 1] + a1 * h[k + nx] + a2 * h[k + nx + 1]);
  if (y === y) return y;
  for (let dz = -nx; dz <= nx; dz += nx) for (let dx = -1; dx <= 1; dx++) fillNode(g, k + dz + dx); // første gang noen er her
  return groundHeight(x, z);
}

// Høyde over bakken for noe med absolutt y (terreng + hoppehøyde).
export const clearance = (o) => o.y - groundHeight(o.x, o.z);

// Avstand til veiens midtlinje (omtrent), der snarveiene regnes som vei. Brukes av rendereren til å senke bakken litt under veien
// og til å holde trær, steiner og hus unna.
export function roadDistance(x, z) {
  return active ? sample(active.grid.clear, active.grid, x, z, 999) : 999;
}

// Nøkkelhøyder for rendereren: vannflaten (fjorden), midlere veihøyde og høyeste punkt på veien.
export function terrainLevels() {
  return active ? { water: active.water, hasWater: active.water > -Infinity, base: active.base, top: active.top } : { water: -20, hasWater: true, base: 0, top: 0 };
}

// Biomet (navn) til banen som er bygget.
export const terrainBiome = () => (active ? active.biome : BIOMES[0]);

// Tyngdekraften i biomet i forhold til vanlig (params.gravity i src/biomes/<navn>.js, f.eks. lavere på månen).
export const terrainGravity = () => active?.params.gravity ?? 1;

// Veiprofilens høyde i avstand s langs banen (uten småkuler).
export function roadHeight(s) {
  return active ? profileAtRaw(active.profile, active.track, s) : 0;
}

// Stigning (høyde per meter) i retning theta, og sidehelning (positiv mot høyre for en truck som peker i theta).
export function groundSlope(x, z, theta) {
  const e = GRADIENT_EPS;
  const gx = (groundHeight(x + e, z) - groundHeight(x - e, z)) / (2 * e);
  const gz = (groundHeight(x, z + e) - groundHeight(x, z - e)) / (2 * e);
  const fx = Math.cos(theta), fz = Math.sin(theta);
  return { forward: gx * fx + gz * fz, side: gx * -fz + gz * fx };
}
