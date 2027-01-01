// Banen: en lukket bane laget av en kontrollkurve (Catmull-Rom eller avrundet mangekant), resamplet til jevnt fordelte punkter.
// Koordinater er (x, z) i three.js-verdenen sett ovenfra. Sidelengs forskyvning ("lat") er positiv mot høyre.
// Alt her er rene funksjoner av tallstrømmen `rand`, så verten, klientene og workeren bygger samme bane fra samme frø.

import * as M from './math.js';

export const HALF_WIDTH = 11; // vanlig halv veibredde (bredden der det står er pts[i].hw / halfWidthAt)
export const MIN_HALF_WIDTH = 8.5; // smaleste partier
export const MAX_HALF_WIDTH = 13.5; // bredeste partier utenom start/mål
export const START_HALF_WIDTH = 15; // halve veibredden ved start/mål: plass til alle bilene på én rad
export const WALL_MARGIN = 6; // gresskanten mellom asfalten og barrieren
export const WALL_LAT = START_HALF_WIDTH + WALL_MARGIN; // ytterste barriere (der veien er bredest)
export const SPACING = 2; // avstand mellom banepunktene

const WIDE_BEFORE = 60, WIDE_AFTER = 40, TAPER = 110; // full bredde fra WIDE_BEFORE før til WIDE_AFTER etter streken, så smalner veien over TAPER meter
const STRAIGHT = 35; // banepunkter på hver side av startstreken som må være rette (70 m)
// Bro og undergang: der banen krysser seg selv, går den ene delen på bro over den andre. Hvilken som ligger øverst, og hvor høyt,
// bestemmes av høydeprofilen (terrain.js).
const CROSS_ZONE = 36; // banepunkter på hver side av kryssingen der delene får ligge tett (72 m)
const CROSS_CLEAR = 90; // kryssingen må ligge minst så mange punkter (180 m) fra start/mål
const CROSS_APART = 50; // ... og så mange (100 m) fra neste kryssing langs banen
const ZONE = 42; // så langt (meter) på hver side av kryssingen ligger det ingen item-bokser, pads, mynter eller sperrer
const BRIDGE_HALF_WIDTH = 10.5; // fast veibredde på broer, i underganger og i tunneler
const START_CLEAR = 150; // ingen ramper, bakketopper eller snarveier så nær startstreken (meter)

// Banekarakterene. Karakteren styrer form, lengde, bredde, stigning, hopp, bakketopper, snarveier, underlag og vrak.
//  weight: hvor ofte den trekkes, length: [min, maks] meter, minR: krappeste sving, grade: bratteste bakke,
//  hw: [smal, vanlig, bred] halv veibredde, narrow/wide: sannsynlighet for smale og brede partier, bank: største dosering,
//  jumps: ønskede hopp (i prioritert rekkefølge), crests/waves: bakketopper og bølgefelt i veiprofilen,
//  cuts: maks antall snarveier, surfaces/wrecks: omtrentlig antall felt med annet underlag og grupper med bilvrak,
//  rise: høydeprofilene den kan få, med vekt (RISE i terrain.js), tunnels/gorges: maks antall tunneler og kløfter med bro over.
export const STYLES = {
  fart: { weight: 0.15, length: [1450, 2300], minR: 42, grade: 0.17, hw: [10, 12, 13.5], narrow: 0.12, wide: 0.45, bank: 0.17, jumps: ['stor', 'stor', 'halv'], crests: 2, waves: 0, cuts: 1, surfaces: 3, wrecks: 2, rise: { fjell: 3, aser: 2, trapp: 2 }, tunnels: 1, gorges: 2 },
  teknisk: { weight: 0.13, length: [1100, 1850], minR: 23, grade: 0.2, hw: [8.5, 10, 12], narrow: 0.4, wide: 0.15, bank: 0.13, jumps: ['standard', 'halv', 'standard'], crests: 1, waves: 1, cuts: 3, surfaces: 6, wrecks: 3, rise: { trapp: 3, aser: 2, bolger: 2 }, tunnels: 1, gorges: 1 },
  atter: { weight: 0.14, length: [1100, 2300], minR: 24, grade: 0.19, hw: [9, 11, 13], narrow: 0.25, wide: 0.3, bank: 0.15, jumps: ['stor', 'standard', 'halv', 'standard'], crests: 1, waves: 1, cuts: 2, surfaces: 4, wrecks: 3, rise: { aser: 2, fjell: 2, bolger: 1 }, tunnels: 1, gorges: 0 },
  motocross: { weight: 0.14, length: [1100, 2100], minR: 23, grade: 0.19, hw: [9.5, 11, 13], narrow: 0.2, wide: 0.25, bank: 0.16, jumps: ['stor', 'bolge', 'standard', 'bolge', 'halv', 'standard', 'standard', 'standard'], crests: 2, waves: 2, cuts: 2, surfaces: 4, wrecks: 5, rise: { bolger: 4, trapp: 2, aser: 1 }, tunnels: 0, gorges: 1 },
  fjellpass: { weight: 0.14, length: [1450, 2300], minR: 24, grade: 0.27, hw: [8.5, 10.5, 12.5], narrow: 0.35, wide: 0.2, bank: 0.14, jumps: ['stor', 'halv', 'standard'], crests: 3, waves: 0, cuts: 2, surfaces: 4, wrecks: 2, rise: { fjell: 4, juv: 2, trapp: 1 }, tunnels: 2, gorges: 1 },
  rundbane: { weight: 0.08, length: [1100, 2300], minR: 26, grade: 0.2, hw: [9, 11.5, 13.5], narrow: 0.25, wide: 0.35, bank: 0.15, jumps: ['standard', 'stor', 'halv', 'standard'], crests: 2, waves: 1, cuts: 2, surfaces: 4, wrecks: 3, rise: { juv: 2, bolger: 2, fjell: 1 }, tunnels: 1, gorges: 1 },
  knute: { weight: 0.11, length: [1300, 2500], minR: 24, grade: 0.2, hw: [9.5, 11, 12.5], narrow: 0.15, wide: 0.25, bank: 0.16, jumps: ['standard', 'halv', 'standard'], crests: 1, waves: 0, cuts: 1, surfaces: 3, wrecks: 2, rise: { aser: 2, fjell: 2 }, tunnels: 1, gorges: 0 },
  sloyfe: { weight: 0.11, length: [1200, 2500], minR: 24, grade: 0.2, hw: [9.5, 11, 13], narrow: 0.2, wide: 0.3, bank: 0.17, jumps: ['stor', 'standard', 'halv'], crests: 1, waves: 1, cuts: 1, surfaces: 3, wrecks: 2, rise: { trapp: 2, aser: 2, fjell: 1 }, tunnels: 1, gorges: 1 },
};

export const smoothstep = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

const CONTROL = [
  [0, 0], [60, -5], [120, -10], [170, 20], [185, 75], [150, 120], [95, 125], [60, 95],
  [20, 110], [-30, 140], [-85, 130], [-110, 85], [-90, 40], [-50, 25], [-28, 8],
].map(([x, z]) => [x * 1.7, z * 1.7]); // reservebane, skalert opp til samme størrelse som de tilfeldige

function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return [0, 1].map((k) => 0.5 * (
    2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2
    + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3));
}

// Tett kurve gjennom kontrollpunktene.
function throughPoints(control) {
  const n = control.length;
  const dense = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [-1, 0, 1, 2].map((o) => control[(i + o + n) % n]);
    for (let k = 0; k < 24; k++) dense.push(catmull(a, b, c, d, k / 24));
  }
  return dense;
}

// Tett kurve langs en mangekant der hvert hjørne er en sirkelbue: { corners: [[x, z]], radii: [r] }. Hjørnene i curls tas som en
// sløyfe i stedet: rett fram forbi hjørnet, rundt tre kvarte sirkler på yttersiden og på tvers over seg selv.
function roundedPolygon({ corners, radii, curls = [] }) {
  const n = corners.length;
  const dense = [];
  for (let i = 0; i < n; i++) {
    const a = corners[(i + n - 1) % n], b = corners[i], c = corners[(i + 1) % n];
    const la = M.hypot(a[0] - b[0], a[1] - b[1]), lc = M.hypot(c[0] - b[0], c[1] - b[1]);
    const ux = (a[0] - b[0]) / la, uz = (a[1] - b[1]) / la, vx = (c[0] - b[0]) / lc, vz = (c[1] - b[1]) / lc;
    const half = M.acos(clamp(ux * vx + uz * vz, -1, 1)) / 2; // halve vinkelen mellom kantene
    const curl = curls.includes(i) ? -1 : 1; // sløyfa er sirkelen på motsatt side av hjørnet
    const cut = curl * (curl < 0 ? radii[i] / M.tan(half) : Math.min(radii[i] / M.tan(half), la * 0.48, lc * 0.48));
    const r = Math.abs(cut) * M.tan(half);
    const bx = (ux + vx) * curl, bz = (uz + vz) * curl, bl = M.hypot(bx, bz) || 1e-9;
    const cx = b[0] + (bx / bl) * (r / M.sin(half)), cz = b[1] + (bz / bl) * (r / M.sin(half));
    const a0 = M.atan2(b[1] + uz * cut - cz, b[0] + ux * cut - cx), a1 = M.atan2(b[1] + vz * cut - cz, b[0] + vx * cut - cx);
    const short = M.atan2(M.sin(a1 - a0), M.cos(a1 - a0)), turn = curl < 0 ? short - Math.sign(short) * 2 * Math.PI : short;
    const steps = Math.max(2, Math.ceil((Math.abs(turn) * r) / 3));
    for (let k = 0; k <= steps; k++) dense.push([cx + r * M.cos(a0 + (turn * k) / steps), cz + r * M.sin(a0 + (turn * k) / steps)]);
  }
  return dense;
}

// Punkter med jevn buelengde SPACING langs en lukket, tett kurve.
function resample(dense) {
  const cum = [0];
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    cum.push(cum[i - 1] + M.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[cum.length - 1];
  const count = Math.round(total / SPACING);
  const raw = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const target = (i / count) * total;
    while (cum[j + 1] < target) j++;
    const f = (target - cum[j]) / (cum[j + 1] - cum[j]);
    const a = dense[j], b = dense[(j + 1) % dense.length];
    raw.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return raw;
}

// Glidende middel over ±r i en sirkulær liste.
function blur(arr, r, passes = 1) {
  const n = arr.length;
  let a = Float64Array.from(arr);
  for (let p = 0; p < passes; p++) {
    const b = new Float64Array(n);
    let sum = 0;
    for (let o = -r; o <= r; o++) sum += a[(o + n) % n];
    for (let i = 0; i < n; i++) {
      b[i] = sum / (2 * r + 1);
      sum += a[(i + r + 1) % n] - a[(i - r + n) % n];
    }
    a = b;
  }
  return a;
}

// Midtlinjen: jevnt fordelte punkter med myke overganger mellom rette og svinger (jevn krumning gir jevn styring).
function centreline(dense, soft = 5) {
  const raw = resample(dense);
  if (raw.length < 100) return raw;
  const x = blur(raw.map((p) => p[0]), soft, 2), z = blur(raw.map((p) => p[1]), soft, 2);
  return resample(Array.from(x, (v, i) => [v, z[i]]));
}

function frames(raw) {
  const count = raw.length;
  return raw.map((p, i) => {
    const a = raw[(i - 1 + count) % count], b = raw[(i + 1) % count];
    const len = M.hypot(b[0] - a[0], b[1] - a[1]);
    const tx = (b[0] - a[0]) / len, tz = (b[1] - a[1]) / len;
    return { x: p[0], z: p[1], tx, tz, nx: -tz, nz: tx, s: i * SPACING };
  });
}

// Krumning med fortegn (rad per meter, positiv = svinger mot høyre, altså mot positiv lat) i hvert punkt.
function curvature(pts) {
  const n = pts.length;
  return Float64Array.from(pts, (p, i) => {
    const q = pts[(i + 1) % n];
    return M.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz) / SPACING;
  });
}

const cyc = (a, b, n) => { const d = Math.abs(a - b); return Math.min(d, n - d); };

// Overlapper strekningen s0..s1 noe i listen (av { s0, s1 })? Ingenting i listene krysser startstreken.
const clash = (list, s0, s1, pad = 0) => list.some((r) => s0 < r.s1 + pad && s1 > r.s0 - pad);

// crossings: [{ a, b }] = banepunktene der to deler av banen krysser hverandre.
function finish(raw, crossings, style, rand) {
  const count = raw.length, length = count * SPACING;
  const pts = frames(raw);
  const track = {
    pts, count, length, k: curvature(pts), style, halfWidth: HALF_WIDTH, wallLat: WALL_LAT, name: '',
    jumps: [], relief: [], shortcuts: [], crossings, zones: [], tunnels: [], gorges: [],
    bridges: [], // { index, under, s0, s1 }: veien ved index går på bro over veien ved under, eller over en kløft (-1). Fylles ut av terrain.js
  };
  for (const p of pts) p.deck = 0; // brodekkets høyde over bakken, også fra terrain.js
  // I sonene ville ting havnet under brodekket eller blitt plukket fra feil nivå.
  track.zones = crossings.flatMap(({ a, b }) => [a, b]).map((i) => ({ s0: i * SPACING - ZONE, s1: i * SPACING + ZONE })).sort((p, q) => p.s0 - q.s0);
  placeSpans(track, rand);
  placeShortcuts(track, rand);
  setWidths(track, rand);
  return track;
}

// Tunneler og kløfter: { s0, s1, u } der u er et tilfeldig tall for høyden på åsen eller dybden på kløfta. Andre deler av banen må ligge
// så langt unna at det er plass til åsen over tunnelen og dalen under broen.
const SPAN_CLEAR = 170, SPAN_APART = 66, SPAN_GAP = 60; // meter fra start/mål, til andre deler av banen og mellom to av dem
function placeSpans(track, rand) {
  const { pts, count, length } = track, style = STYLES[track.style];
  const alone = new Map(); // banepunkt -> ligger det langt nok fra de andre delene av banen?
  const isAlone = (i) => {
    if (!alone.has(i)) {
      let ok = true;
      for (let j = 0; j < count && ok;) {
        const d = M.hypot(pts[j].x - pts[i].x, pts[j].z - pts[i].z);
        if (d < SPAN_APART && cyc(i, j, count) * SPACING > SPAN_APART * 2) ok = false;
        j += Math.max(2, Math.floor((d - SPAN_APART) / SPACING));
      }
      alone.set(i, ok);
    }
    return alone.get(i);
  };
  const place = (list, len, bend) => {
    const spots = [];
    for (let s = SPAN_CLEAR; s + len < length - SPAN_CLEAR; s += 8) {
      if (clash(track.zones, s, s + len, 45) || clash(track.tunnels, s, s + len, SPAN_GAP) || clash(track.gorges, s, s + len, SPAN_GAP)) continue;
      if (maxCurve(track, s - 10, s + len + 10) > bend) continue;
      let ok = true;
      for (let i = Math.round(s / SPACING) - 10; i * SPACING < s + len + 20 && ok; i += 6) ok = isAlone(i);
      if (ok) spots.push(s);
    }
    if (!spots.length) return;
    const s0 = spots[Math.floor(rand() * spots.length)];
    list.push({ s0, s1: s0 + len, u: rand() });
  };
  const tunnels = Math.floor(rand() * 0.999 + style.tunnels * 0.75), gorges = Math.floor(rand() * 0.999 + style.gorges * 0.6);
  for (let n = 0; n < tunnels; n++) place(track.tunnels, 70 + Math.floor(rand() * 9) * 10, 1 / 46);
  for (let n = 0; n < gorges; n++) place(track.gorges, 100 + Math.floor(rand() * 5) * 10, 1 / 75);
}

// Veibredden: skiftende smale, vanlige og brede partier, glattet så kantene aldri knekker. Fast bredde ved bro, undergang og
// snarveier, aldri smalt i hårnålene, og bredt ved start/mål.
function setWidths(track, rand) {
  const { pts, count, length, k } = track;
  const { hw: [narrow, base, wide], narrow: pNarrow, wide: pWide } = STYLES[track.style];
  const target = new Float64Array(count).fill(base);
  const from = WIDE_AFTER + TAPER + 40, to = length - WIDE_BEFORE - TAPER - 40; // glattingen under når nesten inn til overgangen fra startområdet
  for (let s = from, prev = base; s < to;) {
    const len = 90 + rand() * 130;
    const pick = rand();
    let w = pick < pNarrow ? narrow + rand() : pick < pNarrow + pWide ? wide - rand() : base + (rand() - 0.5);
    if (w < base - 1 && prev < base - 1) w = base; // aldri to smale partier på rad
    prev = w;
    for (let i = Math.round(s / SPACING); i < (s + len) / SPACING && i * SPACING < to; i++) target[i] = w;
    s += len;
  }
  for (let i = 0; i < count; i++) if (Math.abs(k[i]) > 1 / 38) target[i] = Math.max(target[i], base, 10.5);
  const w = blur(target, 14, 2);
  const fixed = track.zones.concat(track.shortcuts, track.tunnels, track.gorges);
  for (let i = 0; i < count; i++) {
    const p = pts[i];
    let hw = clamp(w[i], MIN_HALF_WIDTH, MAX_HALF_WIDTH);
    for (const z of fixed) {
      const d = p.s < z.s0 ? z.s0 - p.s : p.s > z.s1 ? p.s - z.s1 : 0;
      hw += (BRIDGE_HALF_WIDTH - hw) * (1 - smoothstep(4, 60, d));
    }
    const d = p.s > length / 2 ? p.s - length : p.s;
    const e = d < -WIDE_BEFORE ? -WIDE_BEFORE - d : d > WIDE_AFTER ? d - WIDE_AFTER : 0;
    p.hw = hw + (START_HALF_WIDTH - hw) * (1 - smoothstep(0, TAPER, e));
  }
}

// Svingene: sammenhengende strekk der (glattet) krumning er over 1/90. { i0, i1, sign, angle, minR }
function findCorners(track) {
  const { count } = track;
  const k = blur(track.k, 4);
  const corners = [];
  for (let i = 0; i < count; i++) {
    if (Math.abs(k[i]) < 1 / 90) continue;
    const sign = Math.sign(k[i]);
    const i0 = i;
    let angle = 0, max = 0;
    for (; i < count && k[i] * sign >= 1 / 90; i++) { angle += k[i] * sign * SPACING; max = Math.max(max, k[i] * sign); }
    corners.push({ i0, i1: i - 1, sign, angle, minR: 1 / max });
  }
  return corners;
}

// Snarveier: jordfelt på innsiden av tydelige svinger, utenfor asfalten. { s0, s1, side, lat0, lat1 } (side = -1 venstre, 1 høyre).
const CUT_MARGIN = 14; // så langt utenfor snarveien må det være fritt for andre deler av banen (meter)
function placeShortcuts(track, rand) {
  const { pts, count, length } = track;
  const max = STYLES[track.style].cuts;
  for (const c of findCorners(track)) {
    if (track.shortcuts.length >= max) break;
    if (c.angle < 0.95 || c.angle > 3 || c.minR < 28) continue;
    const s0 = c.i0 * SPACING - 6, s1 = c.i1 * SPACING + 6;
    const outer = Math.min(BRIDGE_HALF_WIDTH + 13, c.minR * 0.62);
    if (outer < BRIDGE_HALF_WIDTH + 6.5 || s1 - s0 > 150) continue;
    if (s0 < START_CLEAR || s1 > length - START_CLEAR || clash(track.zones, s0, s1, 50) || clash(track.tunnels, s0, s1, 45) || clash(track.gorges, s0, s1, 20) || clash(track.shortcuts, s0, s1, 90)) continue;
    if (rand() < 0.3) continue;
    const near = outer + CUT_MARGIN;
    let ok = true;
    for (let i = c.i0; i <= c.i1 && ok; i += 3) {
      const x = pts[i].x + pts[i].nx * c.sign * outer, z = pts[i].z + pts[i].nz * c.sign * outer;
      for (let j = 0; j < count && ok; j += 3) {
        if (j > c.i0 - 25 && j < c.i1 + 25) continue;
        ok = (pts[j].x - x) ** 2 + (pts[j].z - z) ** 2 > near * near;
      }
    }
    if (!ok) continue;
    track.shortcuts.push({ s0, s1, side: c.sign, lat0: c.sign > 0 ? BRIDGE_HALF_WIDTH : -outer, lat1: c.sign > 0 ? outer : -BRIDGE_HALF_WIDTH });
  }
}

// Flytter s ut av sonene uten pickups (item-bokser, pads, mynter, veisperrer). pad: ekstra margin i meter.
export function clearOfZones(track, s, pad = 0) {
  let w = wrapS(track, s);
  for (let pass = 0; pass < 2; pass++) {
    for (const z of track.zones) if (w > z.s0 - pad && w < z.s1 + pad) w = z.s1 + pad + 1;
  }
  return w;
}

// Verdien av et felt i banepunktene, interpolert i avstand s langs banen.
function along(track, s, field) {
  const f = wrapS(track, s) / SPACING;
  const i = Math.floor(f), u = f - i;
  const a = track.pts[i % track.count][field];
  return a + (track.pts[(i + 1) % track.count][field] - a) * u;
}

// Halv veibredde i avstand s langs banen.
export const halfWidthAt = (track, s) => along(track, s, 'hw');

// Hvor høyt veien ligger over dalbunnen på broene, i avstand s langs banen (0 ellers). Den nøyaktige høyden i et punkt er deckOver i terrain.js.
export const deckAt = (track, s) => (track.bridges.length ? along(track, s, 'deck') : 0);

// Krumning med fortegn i avstand s (positiv = svinger mot høyre).
export const curveAt = (track, s) => track.k[Math.floor(wrapS(track, s) / SPACING) % track.count];

// Største krumning (uten fortegn) på strekningen s0..s1.
export function maxCurve(track, s0, s1) {
  let m = 0;
  for (let i = Math.floor(s0 / SPACING); i <= s1 / SPACING; i++) m = Math.max(m, Math.abs(track.k[((i % track.count) + track.count) % track.count]));
  return m;
}

// ---- Baneformer -----------------------------------------------------------------------------------------------------

const flipped = (rand, pts) => {
  const fx = rand() < 0.5 ? 1 : -1;
  const out = pts.map(([x, z]) => [x * fx, z]);
  return rand() < 0.5 ? out.reverse() : out;
};

// Fartsbane: få kontrollpunkter langt fra hverandre gir lange, feiende svinger. Ett punkt trekkes inn så banen får en nyreform.
function sweeping(rand) {
  const n = 7 + Math.floor(rand() * 3);
  const base = 235 + rand() * 65;
  const sx = 1.1 + rand() * 0.45, sz = 0.8 + rand() * 0.2;
  const dent = Math.floor(rand() * n);
  return throughPoints(flipped(rand, Array.from({ length: n }, (_, i) => {
    const ang = ((i + (rand() - 0.5) * 0.35) / n) * Math.PI * 2;
    const r = base * (i === dent ? 0.45 + rand() * 0.2 : 0.8 + rand() * 0.35);
    return [M.cos(ang) * r * sx, M.sin(ang) * r * sz];
  })));
}

// Uregelmessig ring.
function ring(rand) {
  const n = 9 + Math.floor(rand() * 4);
  const base = 180 + rand() * 75;
  const sx = 1 + rand() * 0.5, sz = 0.8 + rand() * 0.3;
  return throughPoints(flipped(rand, Array.from({ length: n }, (_, i) => {
    const ang = ((i + (rand() - 0.5) * 0.35) / n) * Math.PI * 2;
    const r = base * (0.62 + rand() * 0.6);
    return [M.cos(ang) * r * sx, M.sin(ang) * r * sz];
  })));
}

// Avrundet rektangel (superellipse): lange rette og krappe ender, med små svinger langs de rette.
function stadium(rand) {
  const n = 14 + Math.floor(rand() * 4);
  const base = 150 + rand() * 60;
  const sx = 1.5 + rand() * 0.4, sz = 0.75 + rand() * 0.2;
  const p = 3 + rand() * 1.5;
  return throughPoints(flipped(rand, Array.from({ length: n }, (_, i) => {
    const ang = ((i + (rand() - 0.5) * 0.2) / n) * Math.PI * 2;
    const c = M.cos(ang), s = M.sin(ang);
    const r = (base / M.pow(M.pow(Math.abs(c), p) + M.pow(Math.abs(s), p), 1 / p)) * (1 + (rand() - 0.5) * 0.24);
    return [c * r * sx, s * r * sz];
  })));
}

// Åtte (lemniskate) med ulike store sløyfer: banen krysser seg selv midt i.
function figureEight(rand) {
  const n = 12 + Math.floor(rand() * 4);
  const B = 190 + rand() * 75;
  const A = B * (0.75 + rand() * 0.55);
  const left = 0.8 + rand() * 0.4, right = 0.8 + rand() * 0.4;
  return throughPoints(flipped(rand, Array.from({ length: n }, (_, i) => {
    const t = ((i + (rand() - 0.5) * 0.14) / n) * Math.PI * 2;
    const c = M.cos(t), s = M.sin(t);
    const wob = 1 + (rand() - 0.5) * 0.18;
    return [A * c * (c > 0 ? right : left) * wob, B * s * c * wob];
  })));
}

// Knute: tre kryssinger (kløverknute), to kryssinger på rad (pretzel) eller to runder i hverandre (snegle). Trykkes ulikt sammen hver gang.
function knot(rand) {
  const kind = Math.floor(rand() * 3), jitter = Array.from({ length: 3 }, () => [0.06 * rand(), rand() * Math.PI * 2]);
  const sx = 1 + rand() * 0.25, sz = 0.85 + rand() * 0.15, size = [66 + rand() * 18, 1, 138 + rand() * 30][kind], lobe = 1.05 + rand() * 0.25;
  const A = 290 + rand() * 90, B = 105 + rand() * 35;
  const flat = (v, max) => (v > max ? max + (v - max) * 0.1 : v); // den ytterste buen klemmes flat, så det blir en rett strekning til start/mål
  const at = (t) => [
    () => [size * (M.sin(t) + 2 * M.sin(2 * t)), -size * flat(2 * M.cos(2 * t) - M.cos(t), 2.3)],
    () => [A * M.cos(t), B * flat(M.sin(3 * t) * (1 - 0.35 * M.cos(2 * t)), 0.95)],
    () => [size * flat(M.cos(t) + lobe * M.cos(2 * t), 0.78 * (1 + lobe)), size * (M.sin(t) + lobe * M.sin(2 * t))],
  ][kind]();
  const n = 30;
  return throughPoints(flipped(rand, Array.from({ length: n }, (_, i) => {
    const t = (i / n) * Math.PI * 2, [x, z] = at(t);
    let k = 1;
    for (const [j, [a, ph]] of jitter.entries()) k += a * M.sin((j + 1) * t + ph);
    return [x * sx * k, z * sz * k];
  })));
}

// Sløyfebane: mangekant der ett til tre av hjørnene tas som en sløyfe over (eller under) seg selv.
function loops(rand) {
  const corners = shapeCorners(rand, 88 + rand() * 24, 1.2, 0.12), n = corners.length;
  const turn = (i) => {
    const a = corners[(i + n - 1) % n], b = corners[i], c = corners[(i + 1) % n];
    return M.atan2((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]));
  };
  const sum = corners.reduce((v, _, i) => v + turn(i), 0);
  const free = corners.map((_, i) => i).filter((i) => turn(i) * sum > 0 && Math.abs(turn(i)) > 1.2 && Math.abs(turn(i)) < 1.95); // ytterhjørnene
  const want = 1 + Math.floor(rand() * 2.6), curls = [];
  while (curls.length < want && free.length) {
    const i = free.splice(Math.floor(rand() * free.length), 1)[0];
    if (!curls.some((c) => cyc(c, i, n) < 2)) curls.push(i); // aldri to hjørner på rad
  }
  return roundedPolygon({ corners, radii: corners.map((_, i) => (curls.includes(i) ? 36 + rand() * 14 : 28 + rand() * 26)), curls });
}

// Fjellpass: langstrakt, med slyng langs begge langsidene og en vending i hver ende.
function mountainPass(rand) {
  const A = 330 + rand() * 110; // halve lengden
  const Z = 68 + rand() * 26; // halve avstanden mellom langsidene
  const n = 4 + Math.floor(rand() * 2);
  const pts = [];
  for (const side of [-1, 1]) {
    let turn = rand() < 0.5 ? 1 : -1;
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5 + (rand() - 0.5) * 0.3) / n;
      pts.push([side * A * (1 - 2 * u) * -1, side * Z + turn * (8 + rand() * 24)]);
      turn = -turn;
    }
    pts.push([side * (A + 20 + rand() * 40), side * Z * 0.25]);
  }
  const bend = (rand() - 0.5) * 0.0011; // hele dalen buer seg
  return throughPoints(flipped(rand, pts.map(([x, z]) => [x, z + bend * x * x])));
}

// Mangekanter med lange rette og tette svinger. Enhetene ganges med størrelsen; avstanden mellom parallelle strekk er minst 1.
const SHAPES = [
  [[0, 0], [4, 0], [4, 1.3], [1.5, 1.3], [1.5, 3], [0, 3]],
  [[0, 0], [4.2, 0], [4.2, 2.6], [3.1, 2.6], [3.1, 1.05], [1.2, 1.05], [1.2, 2.6], [0, 2.6]],
  [[0, 0], [3, 0], [3, 1.1], [4.4, 1.1], [4.4, 2.6], [1.4, 2.6], [1.4, 1.3], [0, 1.3]],
  [[0, 0], [4.4, 0], [4.4, 1.1], [2.9, 1.1], [2.9, 2.6], [1.5, 2.6], [1.5, 1.1], [0, 1.1]],
  [[0, 0], [2.6, 0], [3.9, 1.2], [3.9, 2.7], [2.7, 2.7], [2.2, 1.5], [1.1, 1.5], [0.9, 2.7], [0, 2.7]],
  [[0, 0], [3, 0], [4.4, 1.3], [4.4, 2.8], [3.1, 2.8], [1.6, 1.4], [0, 1.4]], // lyn
  [[0, 0], [4.2, 0], [2.5, 3.3], [1, 2]], // trekant
  [[0, 0], [2.2, 1.1], [4.4, 0], [4.4, 1.5], [2.2, 2.7], [0, 1.5]], // pilspiss
  [[0, 0], [3.6, 0], [3.6, 3], [1.2, 3], [1.2, 1.95], [2.4, 1.95], [2.4, 1], [0, 1]], // krok
  [[0, 1.1], [1.55, 1.1], [2.2, 0], [2.9, 1.1], [4.4, 1.1], [3.3, 2.2], [3.7, 3.5], [2.2, 2.8], [0.7, 3.5], [1.1, 2.2]], // stjerne
];

const FOLDS = [
  [[0, 0], [5, 0], [5, 2.6], [4, 2.6], [4, 1.1], [3, 1.1], [3, 2.6], [2, 2.6], [2, 1.1], [1, 1.1], [1, 2.6], [0, 2.6]],
  [[0, 0], [5.4, 0], [5.4, 1], [2, 1], [2, 2], [5.4, 2], [5.4, 3], [0, 3]],
];

function shapeCorners(rand, unit, wide, wobble, shapes = SHAPES) {
  const shape = shapes[Math.floor(rand() * shapes.length)];
  const sx = unit * wide * (0.95 + rand() * 0.15), sz = (unit / wide) * (0.95 + rand() * 0.15);
  return flipped(rand, shape.map(([x, z]) => [(x + (rand() - 0.5) * wobble) * sx, (z + (rand() - 0.5) * wobble) * sz]));
}

// Motocross: supercross-aktig, lange rette (med plass til hoppene) og vendinger.
function supercross(rand) {
  const corners = shapeCorners(rand, 104 + rand() * 26, 1.25, 0.25);
  return roundedPolygon({ corners, radii: corners.map(() => 27 + rand() * 24) });
}

// Teknisk: samme type former, men de lange kantene får rytmesvinger (S-er med jevn takt), og hjørnene er krappere.
function rhythmic(rand) {
  const fold = rand() < 0.45; // foldet bane med hårnål etter hårnål
  const base = fold ? shapeCorners(rand, 66 + rand() * 12, 1, 0.2, FOLDS) : shapeCorners(rand, 86 + rand() * 24, 1.12, 0.25);
  const corners = [];
  const edges = base.map((a, i) => { const b = base[(i + 1) % base.length]; return M.hypot(b[0] - a[0], b[1] - a[1]); });
  const byLength = edges.map((_, i) => i).sort((a, b) => edges[b] - edges[a]);
  const rhythm = byLength.slice(1, rand() < 0.5 ? 2 : 3); // den lengste kanten blir start-/målstreken
  base.forEach((a, i) => {
    corners.push(a);
    if (!rhythm.includes(i)) return;
    const b = base[(i + 1) % base.length];
    const n = Math.floor((edges[i] - 50) / 52);
    const amp = 15 + rand() * 11;
    const nx = -(b[1] - a[1]) / edges[i], nz = (b[0] - a[0]) / edges[i];
    let sign = rand() < 0.5 ? 1 : -1;
    for (let q = 0; q < n; q++) {
      const u = (25 + (edges[i] - 50) * ((q + 0.5) / n)) / edges[i];
      corners.push([a[0] + (b[0] - a[0]) * u + nx * amp * sign, a[1] + (b[1] - a[1]) * u + nz * amp * sign]);
      sign = -sign;
    }
  });
  return roundedPolygon({ corners, radii: corners.map((c) => (base.includes(c) ? 25 + rand() * 14 : 40 + rand() * 20)) });
}

const SHAPE_OF = {
  fart: sweeping, teknisk: rhythmic, atter: figureEight, motocross: supercross, fjellpass: mountainPass,
  rundbane: (rand) => (rand() < 0.5 ? ring(rand) : stadium(rand)), knute: knot, sloyfe: loops,
};

// Kryssingene i en lukket bane: [{ a, b }] (a < b) = banepunktene der midtlinjene krysser. null = ugyldig (to kryssinger tett på hverandre,
// eller deler som ligger langs hverandre).
function findCrossings(pts) {
  const count = pts.length;
  const skip = Math.ceil(60 / SPACING);
  const R2 = 5 * 5;
  const close = [];
  for (let i = 0; i < count; i++) {
    for (let j = i + skip; j < count;) {
      if (count - (j - i) < skip) break;
      const d = (pts[i].x - pts[j].x) ** 2 + (pts[i].z - pts[j].z) ** 2;
      if (d < R2) close.push([d, i, j]);
      // Banepunktene ligger SPACING fra hverandre, så så mange punkter er garantert også for langt unna.
      j += d < 100 ? 1 : Math.max(1, Math.floor((Math.sqrt(d) - 5) / SPACING));
    }
  }
  close.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  const out = [];
  for (const [, a, b] of close) if (!out.some((c) => cyc(a, c.a, count) <= 6 && cyc(b, c.b, count) <= 6)) out.push({ a, b });
  const at = out.flatMap(({ a, b }) => [a, b]);
  return at.some((p, i) => at.some((q, j) => j > i && cyc(p, q, count) < CROSS_APART)) ? null : out;
}

function valid(track) {
  const { pts, count, crossings, k } = track;
  const near = (i, j) => cyc(i, j, count) <= CROSS_ZONE;
  const inZone = (i, j) => crossings.some(({ a, b }) => (near(i, a) && near(j, b)) || (near(i, b) && near(j, a)));
  // Ulike deler av banen må ikke ligge for nær hverandre (unntatt ved kryssingen).
  const skip = Math.ceil(((2 * (START_HALF_WIDTH + WALL_MARGIN) + 4) * 2.2) / SPACING);
  const widest = 2 * (START_HALF_WIDTH + WALL_MARGIN) + 4;
  for (let i = 0; i < count; i += 2) {
    for (let j = i + skip; j < count;) {
      if (count - (j - i) < skip) break;
      const d = M.hypot(pts[i].x - pts[j].x, pts[i].z - pts[j].z);
      if (d < pts[i].hw + pts[j].hw + 2 * WALL_MARGIN + 4 && !inZone(i, j)) return false;
      j += Math.max(2, Math.floor((d - widest) / SPACING));
    }
  }
  // Kryssingene må være nesten rettlinjede, tydelig skrå og langt unna start/mål.
  return crossings.every(({ a, b }) => {
    const pa = pts[a], pb = pts[b];
    if (Math.abs(pa.tx * pb.tz - pa.tz * pb.tx) < 0.7) return false;
    for (const c of [a, b]) for (let o = -14; o <= 14; o++) if (Math.abs(k[(c + o + count) % count]) > 0.021) return false;
    return Math.min(cyc(a, 0, count), cyc(b, 0, count)) >= CROSS_CLEAR;
  });
}

// Startpunktet: midt på et rett stykke (og bort fra kryssingen), så oppstillingen alltid står på en rett strekning.
// strict: også kreve at ingen sving i startområdet er skarpere enn 1/150 m. Gir -1 når det ikke finnes.
function straightest(k, crossings, strict) {
  const count = k.length;
  let best = -1, bestV = Infinity;
  for (let i = 0; i < count; i++) {
    if (crossings.some(({ a, b }) => cyc(i, a, count) < CROSS_CLEAR || cyc(i, b, count) < CROSS_CLEAR)) continue;
    let v = 0, m = 0;
    for (let o = -STRAIGHT; o <= STRAIGHT; o++) { const c = Math.abs(k[(i + o + count) % count]); v += c; m = Math.max(m, c); }
    if (strict && m > 1 / 150) continue;
    if (v < bestV) { bestV = v; best = i; }
  }
  return best;
}

function rotated(raw, crossings, start, style, rand) {
  const count = raw.length;
  const shift = (i) => (i - start + count) % count;
  return finish(raw.map((_, i) => raw[(start + i) % count]), crossings.map(({ a, b }) => ({ a: shift(a), b: shift(b) })), style, rand);
}

// ---- Hopp og bakketopper ---------------------------------------------------------------------------------------------

export const RAMP_LEN = 10;
export const RAMP_HEIGHT = 2.8;
// Hoppene. len/h: rampens lengde og høyde, landing: så langt etter kanten må veien være rett og bred, curve: hvor buet
// innkjøringen er (0 = rett kile), bend: krappeste krumning på tilløp og landing.
const JUMPS = {
  standard: { len: RAMP_LEN, h: RAMP_HEIGHT, landing: 46, curve: 0.2, bend: 0.011 },
  stor: { len: 18, h: 4.6, landing: 85, curve: 0.4, bend: 0.008 }, // høy og lang
  bolge: { len: 7, h: 1.1, landing: 30, curve: 0.2, bend: 0.011 }, // flere små i serie
  halv: { len: 12, h: 3.2, landing: 46, curve: 0.3, bend: 0.011 }, // bare den ene siden av veien: valgfri
};
const WAVE_GAP = 25; // fra kant til kant i et bølgefelt av små ramper
const APPROACH = 14; // rett tilløp foran rampen

// Rampens høyde over veien ved u = 0..1 langs rampen: litt buet, så innkjøringen er myk og kanten bratt.
export const rampHeight = (j, u) => j.h * u * (1 - (j.curve ?? 0) * (1 - u));

// Tilfeldig s der strekningen s - before .. s + after er ledig, rett nok (krumning under bend) og minst minHw bred. null = fant ingen.
function findSpot(track, rand, taken, before, after, bend, minHw = 0) {
  const spots = [];
  for (let s = START_CLEAR + before; s < track.length - START_CLEAR - after; s += 4) {
    if (clash(track.zones, s - before, s + after, 50) || clash(track.tunnels, s - before, s + after, 25) || clash(track.gorges, s - before, s + after, 10) || clash(track.shortcuts, s - before, s + after, 10) || clash(taken, s - before, s + after)) continue;
    if (maxCurve(track, s - before, s + after) > bend) continue;
    if (minHw && [0, 0.33, 0.67, 1].some((u) => halfWidthAt(track, s + after * u) < minHw)) continue;
    spots.push(s);
  }
  return spots.length ? spots[Math.floor(rand() * spots.length)] : null;
}

// Hopp på rette stykker, og bakketopper og bølger i veiprofilen (track.relief: { s, half, h } = én myk kul hver).
function placeFeatures(track, rand) {
  const style = STYLES[track.style];
  const taken = [];
  const moto = track.style === 'motocross';
  const gap = moto ? 6 : 40;
  const place = (kind, slack = 1) => {
    const { len, h, landing, curve, bend } = JUMPS[kind];
    const n = kind === 'bolge' ? 3 + Math.floor(rand() * 2) : 1;
    const span = (n - 1) * WAVE_GAP + len;
    const s = findSpot(track, rand, taken, APPROACH, span + landing / slack, bend * slack, 9.5 / slack);
    if (s === null) return;
    taken.push({ s0: s - APPROACH - gap, s1: s + span + landing * (moto ? 0.75 : 1) + gap });
    const side = kind === 'halv' ? (rand() < 0.5 ? -1 : 1) : 0;
    for (let q = 0; q < n; q++) {
      const s0 = s + q * WAVE_GAP;
      const j = { s0, s1: s0 + len, h, curve, kind };
      if (side) {
        const edge = halfWidthAt(track, s0 + len / 2);
        Object.assign(j, side > 0 ? { lat0: 2, lat1: edge } : { lat0: -edge, lat1: -2 });
      }
      track.jumps.push(j);
    }
  };
  const crest = (n, half, h, before, after, bend) => {
    const s = findSpot(track, rand, taken, half + before, (2 * n - 1) * half + after, bend);
    if (s === null) return;
    taken.push({ s0: s - half - 15, s1: s + (2 * n - 1) * half + 15 });
    for (let q = 0; q < n; q++) track.relief.push({ s: s + q * 2 * half, half, h });
  };
  // Alltid minst ett hopp i full bredde først, så bakketoppene, så resten av hoppene.
  const [first, ...rest] = style.jumps;
  place(first);
  if (!track.jumps.length) place('standard');
  for (const slack of [1.4, 2]) if (!track.jumps.length) place('standard', slack); // trangt om plassen: litt kortere og krummere landing er bedre enn ingen hopp
  for (let i = 0; i < style.crests; i++) crest(1, 26 + rand() * 4, 3.3 + rand(), 0, 60, 1 / 95);
  for (let i = 0; i < style.waves; i++) crest(3 + Math.floor(rand() * 2), 20, 2 + rand() * 0.4, 0, 50, 1 / 75);
  for (const kind of rest) place(kind);
  track.jumps.sort((a, b) => a.s0 - b.s0);
}

// Karakteren er det første buildTrack trekker, så den kan finnes for et frø uten å bygge banen.
export function pickStyle(rand) {
  let u = rand();
  for (const [name, { weight }] of Object.entries(STYLES)) { if (u < weight) return name; u -= weight; }
  return 'rundbane';
}

export function buildTrack(rand = null) {
  const steps = trackSteps(rand);
  for (;;) { const { done, value } = steps.next(); if (done) return value; }
}

// Det samme i små steg, så Apple TV (uten JIT) kan lage banekortene mellom bildene. Alt et steg trenger ligger i rand og her.
export function* trackSteps(rand = null) {
  let track = null;
  if (rand) {
    const style = pickStyle(rand);
    const { length: [min, max], minR } = STYLES[style];
    for (let tries = 0; tries < 400 && !track; tries++) {
      yield;
      const raw = centreline(SHAPE_OF[style](rand));
      if (raw.length * SPACING < min || raw.length * SPACING > max) continue;
      const pts = frames(raw), k = curvature(pts);
      if (k.some((v) => Math.abs(v) > 1 / minR)) continue; // for krappe svinger
      const crossings = findCrossings(pts);
      if (!crossings) continue;
      const start = straightest(k, crossings, true);
      if (start < 0) continue;
      const t = rotated(raw, crossings, start, style, rand);
      if (valid(t)) track = t;
    }
  }
  const r = rand || (() => 0.37);
  if (!track) {
    const raw = centreline(throughPoints(CONTROL));
    track = rotated(raw, [], straightest(curvature(frames(raw)), [], false), 'rundbane', r);
    track.fallback = true;
  }
  yield;
  placeFeatures(track, r);
  yield;
  track.boxRows = placeBoxRows(track);
  return track;
}

// Høyden rampene har over veien i punktet s langs banen med sideforskyvning lat (0 der det ikke er noen rampe).
// Er s i en tunnel, eller nærmere enn margin meter utenfor en?
export const inTunnel = (track, s, margin = 0) => track.tunnels.some((t) => s > t.s0 - margin && s < t.s1 + margin);

export function rampAt(track, s, lat) {
  if (!track.jumps.length || Math.abs(lat) > halfWidthAt(track, s)) return 0;
  const w = wrapS(track, s);
  for (const j of track.jumps) {
    if (w >= j.s0 && w < j.s1 && lat >= (j.lat0 ?? -Infinity) && lat <= (j.lat1 ?? Infinity)) return rampHeight(j, (w - j.s0) / (j.s1 - j.s0));
  }
  return 0;
}

// ---- Item-bokser og mynter --------------------------------------------------------------------------------------------

// Nærmeste s der s - before .. s + after ikke overlapper noe i avoid, startområdet eller sonene. null = fant ingen innen reach meter.
export function openSpot(track, s, before, after, avoid, reach = 130) {
  for (let o = 0; o <= reach; o += 3) {
    for (const c of o ? [s + o, s - o] : [s]) {
      if (c - before < 60 || c + after > track.length - 60) continue;
      if (!clash(track.zones, c - before, c + after, 6) && !clash(avoid, c - before, c + after)) return c;
    }
  }
  return null;
}

// Strekninger rundt hoppene der ingenting skal ligge: tilløpet, rampen og landingen.
export const jumpSpans = (track, before = 20, after = 45) => track.jumps.map((j) => ({ s0: j.s0 - before, s1: j.s1 + (j.kind === 'stor' ? after * 1.6 : after) }));

// Hvor radene med item-bokser ligger (s), jevnt fordelt men flyttet ut av hopp, kryssinger og snarveier (der er valget myntene).
function placeBoxRows(track) {
  const rows = Math.max(4, Math.round(track.length / 300));
  const out = [];
  const avoid = jumpSpans(track).concat(track.shortcuts);
  for (let r = 0; r < rows; r++) {
    const want = ((r + 0.5) / rows) * track.length;
    const s = openSpot(track, want, 8, 8, avoid);
    if (s === null) continue;
    out.push(s);
    avoid.push({ s0: s - 60, s1: s + 60 });
  }
  return out.sort((a, b) => a - b);
}

// Rader med item-bokser: tre i bredden, fire der veien er bred.
export function placeItemBoxes(track) {
  return track.boxRows.flatMap((s) => (halfWidthAt(track, s) > 12.5 ? [-7.5, -2.5, 2.5, 7.5] : [-5, 0, 5]).map((lat) => {
    const p = posAt(track, s, lat);
    return { x: p.x, z: p.z, s, cooldown: 0 };
  }));
}

export function wrapS(track, s) {
  return ((s % track.length) + track.length) % track.length;
}

// Posisjon og retning (vinkel i x-z-planet) for avstand s langs banen og sideforskyvning lat.
export function posAt(track, s, lat = 0) {
  const f = wrapS(track, s) / SPACING;
  const i = Math.floor(f) % track.count;
  const a = track.pts[i], b = track.pts[(i + 1) % track.count];
  const u = f - Math.floor(f);
  const x = a.x + (b.x - a.x) * u, z = a.z + (b.z - a.z) * u;
  const tx = a.tx + (b.tx - a.tx) * u, tz = a.tz + (b.tz - a.tz) * u;
  const len = M.hypot(tx, tz);
  return { x: x - (tz / len) * lat, z: z + (tx / len) * lat, theta: M.atan2(tz, tx), index: i };
}

// Hvor langt (meter) punktet (x, z) ligger forbi banepunkt i, målt langs banen. Regnes mot nabopunktet, så s er
// kontinuerlig også langt ut til siden i en sving.
export function alongFrom(pts, i, x, z) {
  const n = pts.length, p = pts[i];
  const a = (x - p.x) * p.tx + (z - p.z) * p.tz;
  const q = pts[a > 0 ? (i + 1) % n : (i - 1 + n) % n];
  const b = (x - q.x) * q.tx + (z - q.z) * q.tz;
  if (a * b >= 0) return clamp(a, -SPACING, SPACING);
  return (a / Math.abs(a - b)) * SPACING;
}

// Nærmeste banepunkt. Med `hint` søkes bare i nærheten av forrige indeks (raskt og stabilt).
export function nearest(track, x, z, hint = -1, window = 60) {
  const { pts, count } = track;
  const first = hint < 0 ? 0 : hint - window + count, n = hint < 0 ? count : 2 * window + 1;
  let best = -1, bestD = Infinity, bestR = Infinity;
  for (let o = 0; o < n;) {
    const i = (first + o) % count, p = pts[i];
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bestD) { bestD = d; best = i; bestR = Math.sqrt(d); o++; continue; }
    // Punktene ligger høyst SPACING fra hverandre, så de neste kan umulig være nærmere enn det beste.
    o += Math.max(1, Math.floor((Math.sqrt(d) - bestR) / SPACING));
  }
  const p = pts[best];
  const dx = x - p.x, dz = z - p.z;
  return { index: best, lat: dx * p.nx + dz * p.nz, along: alongFrom(pts, best, x, z), s: p.s, tx: p.tx, tz: p.tz, nx: p.nx, nz: p.nz };
}

// Mynter i grupper på fem. Først de som lokker mot noe: gjennom snarveier, over ramper og langs vrakrekker. Så resten av runden:
// innersving der banen svinger, ellers rette linjer og slalåm på den siden der underlaget er godt.
export function placeCoins(track, rand = Math.random) {
  const coins = [];
  const used = track.boxRows.map((s) => ({ s0: s - 6, s1: s + 6 }));
  const surfaces = track.surfaces || [], wrecks = track.wrecks || [];
  const add = (s, lat) => {
    const p = posAt(track, s, lat);
    coins.push({ x: p.x, z: p.z, s, taken: false, takenBy: null });
  };
  // n mynter fra s0 med avstand step; latAt(k) er sideplasseringen. false = plassen er opptatt.
  const line = (s0, n, step, latAt) => {
    const s1 = s0 + (n - 1) * step;
    if (s0 < 40 || s1 > track.length - 30 || clash(track.zones, s0, s1, 6) || clash(used, s0, s1, 4)) return false;
    for (let k = 0; k < n; k++) add(s0 + k * step, latAt(k));
    used.push({ s0, s1 });
    return true;
  };
  for (const c of track.shortcuts) {
    const n = Math.max(5, Math.min(8, Math.round((c.s1 - c.s0) / 9)));
    line(c.s0 + 6, n, (c.s1 - c.s0 - 12) / (n - 1), () => (c.lat0 + c.lat1) / 2);
  }
  for (const j of track.jumps) {
    if (j.kind === 'bolge') continue;
    const lat = j.lat0 === undefined ? (rand() * 2 - 1) * 4 : (j.lat0 + j.lat1) / 2;
    line(j.s0 - 5, j.kind === 'stor' ? 7 : 5, 7, () => lat); // tilløpet, rampen og svevet
  }
  const groups = Math.max(16, Math.round(track.length / 55));
  for (let g = 0; g < groups; g++) {
    const s0 = ((g + 0.2 + 0.6 * rand()) / groups) * track.length;
    const slalom = rand() < 0.45;
    const base = (rand() * 2 - 1) * 4;
    const bend = curveAt(track, s0 + 10);
    const blocked = [...surfaces.filter((f) => f.s0 < s0 + 24 && f.s1 > s0 - 4), ...wrecks.filter((w) => w.s > s0 - 6 && w.s < s0 + 26)]
      .map((o) => ('lat0' in o ? (o.lat0 + o.lat1) / 2 : o.lat));
    let latAt = (k) => (slalom ? M.sin(k * 1.4) * 5 : base);
    if (blocked.length) {
      const side = blocked[0] > 0 ? -1 : 1; // den ledige siden
      if (blocked.some((lat) => Math.sign(lat) !== Math.sign(blocked[0]))) continue;
      latAt = () => side * 5;
    } else if (Math.abs(bend) > 1 / 80) latAt = (k) => Math.sign(bend) * (halfWidthAt(track, s0 + k * 5) - 3); // innersving
    line(s0, 5, 5, latAt);
  }
  return coins;
}
