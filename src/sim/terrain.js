// Landskap: fjell og fjorder. Alt er deterministisk (seedet med bane-seed) så verten og klientene får identisk terreng.
// Veien følger en egen høydeprofil langs banen (RISE: stigninger, utforkjøringer, trapper og daler, flat ved start/mål). Der banen krysser
// seg selv eller går over en kløft, ligger bakken lavere enn veien (track.bridges), og i tunnelene går åsen over den (track.tunnels).
// Utenfor barrierene går terrenget bratt over i et fjellfelt: høye tinder på den ene siden, stup ned mot fjorden på den andre.
import { SPACING, RAMP_LEN, WALL_LAT, WALL_MARGIN, STYLES, alongFrom, deckAt, halfWidthAt, rampAt, wrapS, smoothstep as smooth } from './track.js';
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
import * as M from './math.js';

const BIOME_TERRAIN = { fjord, orken, sno, strand, vulkan, host, mane, by };

const CELL = 3; // oppløsning på høyderutenettet rundt banen
const MARGIN = 150; // hvor langt utenfor banen rutenettet går (her slipper fjellene fri)
const ROAD_BUMPS = 0.22; // hvor mye av de små kulene som slår inn på selve veien
const GRADIENT_EPS = 1.5;
const FLAT_START = 10, FLAT_FADE = 16; // flat sone rundt start/mål og ramper (meter fra midtlinjen/rampen)
const CLIFF_IN = WALL_LAT + 1.5, CLIFF_OUT = WALL_LAT + 30; // der veien slutter og fjellet tar over
const STEEP_ROAD = 0.29; // bratteste veibakke uten bakketopper
const SHORT = { trapp: 1.35, bolger: 1.4 }; // profiler med korte bakker kan være brattere enn karakteren ellers tillater
const STEEP_CUT = 0.36; // bratteste bakke i en snarvei: den er kortere enn veien den går utenom, og tar den samme høyden
const STEEPEST = 0.34; // bratteste veibakke når bakketopper legges oppå stigningen
// Bratteste veibakke i lave landskap er en andel av det banekarakteren ber om (en strand skal ikke ha fjelloverganger).
const CALM = { strand: 0.7, by: 0.7 };
// Broer: dalen under har flat bunn så langt fra midten av kryssingen og stiger til veien over så mange meter. Veiene skal ligge minst
// BRIDGE_MIN over hverandre (det er plass til kamera og hopp), og helst ikke mer enn BRIDGE_MAX.
const VALLEY_FLAT = 24, VALLEY_SIDE = 28;
export const BRIDGE_MIN = 8.5;
const BRIDGE_MAX = 15;
const DECK_BLEND = 0.6; // er veien så mye høyere enn bakken, følger den broen og ikke bakken
const GORGE = { strand: [6.5, 2], by: [6.5, 2] }, GORGE_DEEP = [10, 9]; // dybden på kløftene: [minst, tilfeldig tillegg]
// Tunneler: åsen over veien, og hvor langt utenfor åpningene og veien den avtar (meter).
const HILL = 12, HILL_END = 34, HILL_RISE = 7.5, HILL_OUT = 26, HILL_FADE = 24;
export const TUNNEL_ROOF = 9.4; // høyeste punkt i taket over veien
export const TUNNEL_WALL = 1.7; // veggen står så langt utenfor asfalten
export const TUNNEL_FOOT = 5.4; // ... og skjæringen begynner så langt utenfor asfalten (litt bak veggen, så den ikke stikker inn når den tegnes grovt)
export const TUNNEL_SIDE = TUNNEL_FOOT + HILL_RISE; // der har åsen full høyde
export const FUNNEL = 24; // så langt utenfor åpningen begynner murene som leder inn i tunnelen
const ROOM = 5; // så høyt over veien kan en truck komme i en tunnel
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
let active = null; // { track, seed, biome, params, bumps, peaks, noise, grid, road, profile, bank, base, water, top, cx, cz, reach, mem }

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
  for (let i = 0; i < 256; i++) { const a = r() * Math.PI * 2; gx[i] = M.cos(a); gz[i] = M.sin(a); }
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
  return { kx: M.cos(dir) * k, kz: M.sin(dir) * k, phase: r() * Math.PI * 2, amp: amp * scale };
});

const sumWaves = (ws, x, z) => {
  let h = 0;
  for (const w of ws) h += w.amp * M.sin(w.kx * x + w.kz * z + w.phase);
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
  const road = roadProfile(track, r, STYLES[track.style].grade * (CALM[biome] ?? 1)); // veien
  const profile = raiseBridges(track, road, GORGE[biome] ?? GORGE_DEEP); // bakken under den
  let base = 0;
  for (const h of road) base += h;
  base /= road.length;
  const xs = track.pts.map((p) => p.x), zs = track.pts.map((p) => p.z);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const reach = M.hypot(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) / 2 + 120;
  const noise = makeNoise(mulberry((seed ^ 0x51ed27f3) >>> 0)); // egen strøm, så veiprofilen ikke endres
  active = { track, seed, biome, params, bumps, peaks, noise, road, profile, bank: roadBank(track), base, cx, cz, reach, mem: {} };
  active.grid = buildGrid(active);
  coverTunnels(active);
  track.room = headroom(track, road);
  let lo = Infinity;
  road.forEach((h, i) => { lo = Math.min(lo, h - Math.abs(active.bank[i]) * (track.pts[i].hw + 2)); }); // den lave kanten i doserte svinger teller med
  active.water = params.waterBelow ? params.waterBelow(lo, base, track, active.mem) : -Infinity; // vannflaten relativt til veien (fjorden ligger godt under det laveste punktet); -Infinity = ingen vann
  active.top = Math.max(...road);
  if (kernels.terrain) fillGrid(active);
  track.name = trackName(seed, biome, track.style);
  return active;
}

// Høydeprofilene: høyden for u = 0..1 rundt banen, i en vilkårlig skala. Hver stil velger blant noen av dem (rise i STYLES).
const RISE = {
  // Noen få lange bølger per runde.
  aser(r) {
    const harm = [[1, 1], [2, 0.75], [3, 0.35], [4, 0.15]].map(([k, a]) => [k, a * (0.6 + r() * 0.8), r() * Math.PI * 2]);
    return (u) => harm.reduce((h, [k, a, ph]) => h + a * M.sin(Math.PI * 2 * k * u + ph), 0);
  },
  // Én lang klatring til en topp, og så rett ned igjen på kort tid (eller motsatt).
  fjell(r) {
    const top = 0.52 + r() * 0.16, flip = r() < 0.35, a = 0.04 + r() * 0.05, ph = r() * Math.PI * 2;
    return knots([[0.06, 0], [top, 1], [top + 0.05, 1], [Math.min(0.94, top + 0.24), 0.02]], flip, (u) => a * M.sin(Math.PI * 10 * u + ph));
  },
  // Trapp: flate hyller med bratte bakker mellom, opp på den ene halvdelen av banen og ned på den andre.
  trapp(r) {
    const up = 2 + Math.floor(r() * 2), down = 1 + Math.floor(r() * 2), list = [[0.07, 0]];
    for (let n = 1; n <= up; n++) { const u = 0.07 + (0.5 * n) / up; list.push([u - 0.055, (n - 1) / up], [u, n / up]); }
    for (let n = 1; n <= down; n++) { const u = 0.6 + (0.33 * n) / down; list.push([u - 0.08, 1 - (n - 1) / down], [u, 1 - n / down]); }
    return knots(list, r() < 0.4);
  },
  // Berg-og-dal-bane: bakke opp og bakke ned hele veien, mest på det ene stedet.
  bolger(r, length) {
    const n = Math.round(length / (150 + r() * 70)), slow = 0.5 + r() * 0.6, a = r() * Math.PI * 2, b = r() * Math.PI * 2, c = r() * Math.PI * 2;
    return (u) => (0.7 + 0.3 * M.sin(Math.PI * 2 * u + b)) * M.sin(Math.PI * 2 * n * u + a) + slow * M.sin(Math.PI * 2 * u + c);
  },
  // Høyslette med en dyp dal i.
  juv(r) {
    const at = 0.3 + r() * 0.28, wide = 0.03 + r() * 0.08, rise = 0.15 + r() * 0.2, a = 0.05, ph = r() * Math.PI * 2;
    return knots([[0.08, 0], [at - 0.13, rise], [at, -1], [at + wide, -1], [at + wide + 0.15, rise], [0.93, 0]], r() < 0.5, (u) => a * M.sin(Math.PI * 12 * u + ph));
  },
};

// Myk kurve gjennom punktene [u, h], med samme høyde i begge ender. flip: kjørt motsatt vei. more: noe som legges til.
function knots(list, flip, more = () => 0) {
  const at = [[0, 0], ...list, [1, 0]];
  return (x) => {
    const u = flip ? 1 - x : x, k = Math.max(1, at.findIndex(([v]) => v >= u));
    const [u0, h0] = at[k - 1], [u1, h1] = at[k];
    return h0 + (h1 - h0) * (u1 > u0 ? smooth(u0, u1, u) : 1) + more(u);
  };
}

function pickRise(rise, r) {
  const list = Object.entries(rise);
  let u = r() * list.reduce((sum, [, w]) => sum + w, 0);
  for (const [name, w] of list) { if (u < w) return name; u -= w; }
  return list[0][0];
}

// Høyden til veien langs banen: en av profilene i RISE, skalert så den bratteste bakken blir grade, med god høyde mellom delene der banen
// krysser seg selv, pluss bakketoppene og bølgefeltene i track.relief.
function roadProfile(track, r, grade) {
  const { count, length } = track;
  const kind = pickRise(STYLES[track.style].rise, r), shape = RISE[kind](r, length);
  const raw = Float64Array.from({ length: count }, (_, i) => shape(i / count));
  const away = (i, c) => { const d = Math.abs(i - c); return Math.min(d, count - d) * SPACING; };
  // Flat oppstilling: rundt start/mål holdes veien på samme høyde som startstreken.
  const y0 = raw[0];
  for (let i = 0; i < count; i++) raw[i] = (raw[i] - y0) * smooth(30, 110, away(i, 0));
  let steep = 1e-6;
  for (let i = 0; i < count; i++) steep = Math.max(steep, Math.abs(raw[(i + 1) % count] - raw[i]) / SPACING);
  const slope = (i) => Math.abs(road[(i + 1) % count] - road[i]) / SPACING;
  let k = Math.min(STEEP_ROAD, grade * (SHORT[kind] ?? 1)) / steep, road;
  for (let n = 0; n < 8; n++, k *= 0.8) { // løftene ved kryssingene kommer i tillegg til bakkene: blir summen for bratt, må bakkene bli slakere
    road = Float32Array.from(raw, (h) => h * k);
    crossOver(track, road, away);
    if (road.every((_, i) => slope(i) < STEEP_ROAD) && track.shortcuts.every((c) => cutSlope(track, road, c) < STEEP_CUT)) break;
  }
  const hills = track.relief.map(({ s, half, h }) => {
    // Der bakken alt er bratt, blir kulen lavere, så summen aldri blir brattere enn STEEPEST.
    let g = 0;
    for (let i = Math.ceil((s - half) / SPACING); i * SPACING < s + half; i++) g = Math.max(g, slope(i));
    return Math.max(1, Math.min(h, ((STEEPEST - g) * 2 * half) / Math.PI));
  });
  track.relief.forEach(({ s, half }, n) => {
    for (let i = Math.ceil((s - half) / SPACING); i * SPACING < s + half; i++) road[i] += (hills[n] / 2) * (1 + M.cos((Math.PI * (i * SPACING - s)) / half));
  });
  return road;
}

// Den bratteste biten (over 10 m vei) i snarveien c.
function cutSlope({ pts }, road, c) {
  const lat = (c.lat0 + c.lat1) / 2, step = 5;
  let steep = 0;
  for (let i = Math.ceil(c.s0 / SPACING); (i + step) * SPACING <= c.s1; i++) {
    const a = pts[i], b = pts[i + step], d = M.hypot(b.x + b.nx * lat - a.x - a.nx * lat, b.z + b.nz * lat - a.z - a.nz * lat);
    steep = Math.max(steep, Math.abs(road[i + step] - road[i]) / d);
  }
  return steep;
}

// Kryssingene: den delen som alt ligger høyest, går over. Er det for liten (eller unødig stor) forskjell, løftes den ene og senkes den andre
// over en lang strekning. Den nederste ligger flatt under broen. Setter track.bridges.
const LIFT_REACH = 125;
function crossOver(track, road, away) {
  const { count } = track;
  track.bridges = track.crossings.map(({ a, b }) => {
    const [index, under] = road[a] > road[b] ? [a, b] : [b, a], half = VALLEY_FLAT + VALLEY_SIDE;
    return { index, under, s0: index * SPACING - half, s1: index * SPACING + half };
  });
  const move = (c, by) => {
    if (by) for (let i = 0; i < count; i++) road[i] += by * (1 - smooth(8, LIFT_REACH, away(i, c))) * smooth(30, 130, away(i, 0));
  };
  for (let pass = 0; pass < 12; pass++) {
    for (const { index, under } of track.bridges) {
      const gap = road[index] - road[under], by = (Math.max(BRIDGE_MIN + 0.3, Math.min(BRIDGE_MAX, gap)) - gap) / 2;
      move(index, by);
      move(under, -by);
    }
  }
  for (const { under } of track.bridges) {
    const y = road[under];
    for (let i = 0; i < count; i++) { const d = away(i, under); if (d < 75) road[i] += (y - road[i]) * (1 - smooth(20, 75, d)); }
  }
}

// Bakken under veien: som veien, unntatt under broene. Setter track.bridges for kløftene og p.deck = veiens høyde over bakken.
function raiseBridges(track, road, [low, more]) {
  const { pts, count, length } = track;
  for (const { s0, s1, u } of track.gorges) track.bridges.push({ index: Math.round((s0 + s1) / 2 / SPACING), under: -1, s0, s1, depth: low + more * u });
  track.bridges.sort((a, b) => a.s0 - b.s0);
  for (const p of pts) p.deck = 0;
  for (const { index, under, s0, s1, depth } of track.bridges) {
    const mid = (s0 + s1) / 2, half = (s1 - s0) / 2, flat = under < 0 ? half * 0.35 : VALLEY_FLAT;
    for (let i = Math.ceil(s0 / SPACING); i * SPACING < s1; i++) {
      const p = pts[(i + count) % count], d = Math.abs(i * SPACING - mid), v = 1 - smooth(flat, half, d);
      p.deck = Math.max(p.deck, v * (under < 0 ? depth : road[(i + count) % count] - road[under]));
    }
  }
  return Float32Array.from(road, (h, i) => h - pts[i].deck);
}

// Hvor høyt over veien en truck kan komme (meter) i hvert banepunkt: lavt i tunneler og under broer. null = fritt overalt.
function headroom(track, road) {
  const { count, pts } = track;
  if (!track.tunnels.length && !track.crossings.length) return null;
  const room = new Float32Array(count).fill(Infinity);
  const low = (s0, s1, h) => pts.forEach((p, i) => {
    const out = Math.max(0, s0 - p.s, p.s - s1);
    if (out < 50) room[i] = Math.min(room[i], h + 0.4 * out);
  });
  for (const { s0, s1 } of track.tunnels) low(s0, s1, ROOM);
  for (const { index, under } of track.bridges) if (under >= 0) low(under * SPACING - 18, under * SPACING + 18, road[index] - road[under] - 4);
  return room;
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
    for (const z of track.zones) b *= smooth(18, 60, near(z));
    for (const z of track.gorges) b *= smooth(2, 40, near(z));
    for (const t of track.tunnels) b *= smooth(2, 50, near(t));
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
  const grid = { x0, z0, nx, nz, factor, dist, road, cliff, clear, h: new Float32Array(size).fill(NaN), hill: null, hillTop: null };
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
  for (const { index, under, s0, s1 } of track.bridges) {
    for (let i = Math.floor(s0 / SPACING) - 4; i * SPACING < s1 + 8; i += 3) add(i);
    if (under >= 0) for (let o = -30; o <= 30; o += 3) add(under + o);
  }
  for (const { s0, s1 } of track.tunnels) for (let s = s0 - 12; s <= s1 + 12; s += 6) add(Math.round(s / SPACING));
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
  const far = smooth(active.reach, active.reach + 1100, M.hypot(x - active.cx, z - active.cz));
  const land = smooth(-0.55, 0.35, broad); // ingen rygger i fjordbunnen
  const ridge = N.ridged(wx * 0.0024, wz * 0.0024, 6);
  let m = broad * P.mountainAmp + (ridge - 0.3) * (45 + 150 * far) * land + far * 75 * land;
  m += N.fbm(x * 0.017, z * 0.017, 3) * (2.5 + 4 * land); // småknauser og ur
  if (P.shape) m = P.shape(m, x, z, { noise: N, base, broad, far, land, smooth, water: active.water, mem: active.mem });
  return base + m + P.crag * M.tanh(m / 9) + Math.max(0, m - 25) * 0.5;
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
  const held = A * M.tanh(off / A);
  const free = smooth(MARGIN - 75, MARGIN - 12, d);
  return h + (held + (off - held) * free) * c;
}

// Regner ut høyden i en node i rutenettet (hver node bare én gang; verdien avhenger ikke av rekkefølgen).
function fillNode(g, k) {
  if (g.h[k] !== g.h[k]) g.h[k] = withHill(g, k, nodeHeight(g, k));
}

function nodeHeight(g, k) {
  const ix = k % g.nx;
  const y = terrain(g.x0 + ix * CELL, g.z0 + ((k - ix) / g.nx) * CELL, g.road[k], g.cliff[k], g.dist[k], g.factor[k]);
  return Number.isFinite(y) ? y : g.road[k];
}

// Åsen over en tunnel: terrenget løftes mot hillTop, mest (hill = 1) tett ved veien og mindre og mindre utover.
const withHill = (g, k, y) => (g.hill && g.hill[k] > 0 ? y + g.hill[k] * Math.max(0, g.hillTop[k] - y) : y);

// Høyden på åsen over veien ved s i tunnelen t (litt ujevn), uten nedtrappingen utenfor åpningene.
const hillAt = (t, s) => HILL * (1 + 0.1 * M.sin(s * 0.09 + t.u * 40)) + 3 * t.u * smooth(0, 30, Math.min(s - t.s0, t.s1 - s));

// Det av banepunktene i0..i1 som er nærmest (x, z): først hvert fjerde, og så naboene til det.
export function closest(pts, i0, i1, x, z) {
  let best = i0, d = Infinity;
  const look = (a, b, step) => { for (let i = a; i <= b; i += step) { const dx = pts[i].x - x, dz = pts[i].z - z, e = dx * dx + dz * dz; if (e < d) { d = e; best = i; } } };
  look(i0, i1, 4);
  const near = best;
  look(Math.max(i0, near - 3), Math.min(i1, near + 3), 1);
  return best;
}

// Åsene over tunnelene. Selve veien går i bunnen av en skjæring med bratte sider, og taket legges over når det tegnes (tunnelRoof).
function coverTunnels({ track, road, grid: g }) {
  if (!track.tunnels.length) return;
  const { pts } = track, size = g.nx * g.nz, out = HILL_OUT + HILL_FADE;
  g.hill = new Float32Array(size);
  g.hillTop = new Float32Array(size);
  for (const t of track.tunnels) {
    const i0 = Math.floor((t.s0 - HILL_END) / SPACING), i1 = Math.ceil((t.s1 + HILL_END) / SPACING), some = pts.slice(i0, i1 + 1);
    const box = [(p) => p.x, (p) => p.z].map((f) => [Math.min(...some.map(f)) - out, Math.max(...some.map(f)) + out]);
    const range = ([a, b], o, n) => [Math.max(0, Math.ceil((a - o) / CELL)), Math.min(n - 1, Math.floor((b - o) / CELL))];
    const [ix0, ix1] = range(box[0], g.x0, g.nx), [iz0, iz1] = range(box[1], g.z0, g.nz);
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const k = ix + iz * g.nx, x = g.x0 + ix * CELL, z = g.z0 + iz * CELL;
        if (g.dist[k] > out) continue;
        const i = closest(pts, i0, i1, x, z), d = M.hypot(pts[i].x - x, pts[i].z - z);
        if (d > out || d > g.dist[k] + 1) continue; // en annen del av banen er nærmere
        const s = pts[i].s + alongFrom(pts, i, x, z), beyond = Math.max(0, t.s0 - s, s - t.s1);
        const end = 1 - smooth(0, HILL_END, beyond);
        if (end <= 0) continue;
        // Skjæringen begynner rett utenfor tunnelveggen, og utenfor åpningen bak murene som leder inn.
        const foot = pts[i].hw + TUNNEL_FOOT + WALL_MARGIN * smooth(0, FUNNEL, beyond);
        g.hill[k] = end * (1 - smooth(HILL_OUT, out, d));
        g.hillTop[k] = road[i] + hillAt(t, Math.max(t.s0, Math.min(t.s1, s))) * smooth(foot, foot + HILL_RISE, d);
      }
    }
  }
}

// Toppen av åsen over tunnelen i (x, z), rett over veien og skjæringen, eller -Infinity utenfor. Bare for tegningen: for trucken er det vei her.
export function tunnelRoof(x, z) {
  const { track, road } = active;
  for (const t of track.tunnels) {
    const a = track.pts[Math.round(t.s0 / SPACING)], reach = t.s1 - t.s0 + 40;
    if (Math.abs(x - a.x) > reach || Math.abs(z - a.z) > reach) continue;
    const i = closest(track.pts, Math.floor(t.s0 / SPACING) - 2, Math.ceil(t.s1 / SPACING) + 2, x, z), p = track.pts[i], d = M.hypot(p.x - x, p.z - z), s = p.s + alongFrom(track.pts, i, x, z);
    if (d < p.hw + TUNNEL_SIDE && s >= t.s0 && s <= t.s1) return road[i] + hillAt(t, s);
  }
  return -Infinity;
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
    h[k] = nodeHeight(g, k); // rundet til Float32, som i C++
    if (h[k] !== y || Math.abs(kernels.far(x, z) - terrain(x, z, t.base, 1, 1e4, 1)) > 1e-6) { h.fill(NaN); delete kernels.terrain; return; }
  }
  if (g.hill) g.hill.forEach((w, k) => { if (w > 0) h[k] = withHill(g, k, h[k]); });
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

// Hvor mye høyere enn bakken i (x, z) brodekket ligger ved s langs banen (0 utenfor broene). Dekket følger veiprofilen, ikke dalen under,
// og går gradvis over i bakken i hver ende.
export function deckOver(track, s, x, z, ground = groundHeight(x, z)) {
  const deck = deckAt(track, s);
  return deck > 0 ? (roadHeight(s) - ground) * smooth(0, DECK_BLEND, deck) : 0;
}

// Høyden på veiflaten i (x, z) ved s: bakken, eller brodekket der veien går på bro. Uten ramper.
export const roadY = (track, s, x, z, ground = groundHeight(x, z)) => ground + deckOver(track, s, x, z, ground);

// Høyden over bakken til det en truck kjører på i (x, z): brodekket (det stikker en meter utenfor asfalten) og rampene.
export function liftAt(track, s, lat, x, z, ground = groundHeight(x, z)) {
  return rampAt(track, s, lat) + (Math.abs(lat) > halfWidthAt(track, s) + 1 ? 0 : deckOver(track, s, x, z, ground));
}

// Hvor høyt over veien en truck kan komme ved s (lavt i tunneler og under broer).
export const roomAt = (track, s) => (track.room ? track.room[Math.floor(wrapS(track, s) / SPACING) % track.count] : Infinity);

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
  return active ? profileAtRaw(active.road, active.track, s) : 0;
}

// Stigning (høyde per meter) i retning theta, og sidehelning (positiv mot høyre for en truck som peker i theta).
export function groundSlope(x, z, theta) {
  const e = GRADIENT_EPS;
  const gx = (groundHeight(x + e, z) - groundHeight(x - e, z)) / (2 * e);
  const gz = (groundHeight(x, z + e) - groundHeight(x, z - e)) / (2 * e);
  const fx = M.cos(theta), fz = M.sin(theta);
  return { forward: gx * fx + gz * fz, side: gx * -fz + gz * fx };
}
