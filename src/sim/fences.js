// Gjerder langs veien. Det er ingen sammenhengende barriere lenger: man kan kjøre ut i terrenget (og blir hentet
// tilbake til veien etter en stund). Gjerder står bare der det gir mening i landskapet:
//  - autovern der bakken stuper ned fra veikanten (mot fjorden),
//  - skigard der en annen del av banen ligger tett innpå (så man ikke kan skjære over), og noen strekk på flate jorder,
//  - rekkverk langs broene (og ingenting ved selve kryssingen, der delene ligger over hverandre),
//  - vegger i tunnelene, og murer som leder inn i dem. De er det ingen vei rundt eller over.
// Snarveiene (track.shortcuts) holdes åpne: der står det aldri gjerde på innsiden av svingen.
// Alt beregnes fra banen og terrenget, så verten og klientene får de samme gjerdene.
import { WALL_LAT, WALL_MARGIN, SPACING, smoothstep as smooth } from './track.js';
import { groundHeight, roadHeight, FUNNEL } from './terrain.js';
import * as M from './math.js';

function mulberry(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const FENCE_BAND = 2; // trucken stoppes ved fenceLat innenfra og ved fenceLat + FENCE_BAND utenfra; selve gjerdet står midt imellom
export const GUARDRAIL = 1, SKIGARD = 2, BRIDGE_RAIL = 3, TUNNEL = 4;

// Sideforskyvningen der gjerdet av slag kind stopper trucken innenfra ved banepunkt index (følger veibredden).
export function fenceLat(track, index, kind) {
  const { hw, s } = track.pts[index];
  if (kind === TUNNEL) {
    const out = Math.min(...track.tunnels.map((t) => Math.max(0, t.s0 - s, s - t.s1)));
    return hw - 0.4 + (WALL_MARGIN + 0.4) * smooth(0, FUNNEL, out);
  }
  return kind === BRIDGE_RAIL ? hw - 0.4 : hw + WALL_MARGIN; // rekkverket står på brodekket, de andre på gresskanten
}

const DROP = 24; // så mye lavere enn veien bakken må ligge 18 m utenfor gjerdelinjen for at det settes opp autovern (meter)
const NEIGHBOUR = 2 * WALL_LAT + 30; // nærmere enn dette til en annen del av banen (på samme side) gir skigard
const MAX_GAP = 14, MIN_RUN = 10, PAD = 4; // i banepunkter: tette små hull, dropp korte biter, forleng endene

// side: 0 = venstre (lat < 0), 1 = høyre. Gir { kinds: [Uint8Array, Uint8Array], runs: [{ side, i0, len, kind }] }.
export function placeFences(track, seed) {
  const { count, pts } = track;
  const rand = mulberry((seed ^ 0x2f6b1d37) >>> 0);
  const kinds = [new Uint8Array(count), new Uint8Array(count)];
  const runs = [];
  const inZone = (s) => track.zones.some((z) => s > z.s0 - 30 && s < z.s1 + 30); // kryssingen: delene ligger over hverandre, ikke ved siden av
  const far = Math.ceil(80 / SPACING); // punkter nærmere enn dette langs banen regnes som samme strekning

  for (let side = 0; side < 2; side++) {
    const sg = side ? 1 : -1;
    const drop = new Uint8Array(count), close = new Uint8Array(count), flat = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      const p = pts[i];
      const road = roadHeight(p.s);
      const at = (lat) => groundHeight(p.x + p.nx * sg * lat, p.z + p.nz * sg * lat) - road;
      const near = at(p.hw + WALL_MARGIN + 8), out = at(p.hw + WALL_MARGIN + 18);
      drop[i] = out < -DROP ? 1 : 0;
      flat[i] = near > -3 && near < 6 && out > -6 && out < 14 ? 1 : 0; // flatt jorde eller slak beitebakke
      if (i % 2 || inZone(p.s)) continue;
      for (let j = 0; j < count;) {
        const dx = pts[j].x - p.x, dz = pts[j].z - p.z, d = M.hypot(dx, dz), dj = Math.abs(i - j);
        if (d < NEIGHBOUR && Math.min(dj, count - dj) >= far && (dx * p.nx + dz * p.nz) * sg > 0 && !inZone(pts[j].s)) { close[i] = close[(i + 1) % count] = 1; break; }
        j += Math.max(2, Math.floor((d - NEIGHBOUR) / SPACING)); // punktene fram til dit er for langt unna
      }
    }
    const mark = (arr, kind) => {
      for (const [i0, len] of spans(arr, count)) {
        for (let k = -PAD; k < len + PAD; k++) {
          const i = (i0 + k + count) % count;
          if (!kinds[side][i]) kinds[side][i] = kind;
        }
      }
    };
    mark(close, SKIGARD);
    mark(drop, GUARDRAIL);
    for (let i = 0; i < count; i++) if (pts[i].deck > 0.3) kinds[side][i] = BRIDGE_RAIL;
    for (const t of track.tunnels) for (let i = Math.ceil((t.s0 - FUNNEL) / SPACING); i * SPACING <= t.s1 + FUNNEL; i++) kinds[side][i] = TUNNEL;
    // Åpning langs snarveiene (og litt før og etter, så man kommer seg inn og ut).
    const open = new Uint8Array(count);
    for (const c of track.shortcuts) {
      if (c.side === sg) for (let i = Math.floor(c.s0 / SPACING) - 10; i <= c.s1 / SPACING + 10; i++) open[i] = 1;
    }
    for (let i = 0; i < count; i++) if (open[i]) kinds[side][i] = 0;
    // Noen strekk med skigard langs jorder og beitebakker, bare til pynt (men de stopper trucken som alle andre gjerder).
    const want = 2 + Math.floor(rand() * 2);
    for (let tries = 0, made = 0; tries < 120 && made < want; tries++) {
      const i0 = Math.floor(rand() * count), len = 18 + Math.floor(rand() * 22);
      let ok = Math.min(i0, count - i0) > 40; // ikke ved start/mål
      for (let k = -6; k < len + 6 && ok; k++) {
        const i = (i0 + k) % count;
        ok = flat[i] && !kinds[side][i] && !open[i];
      }
      if (!ok) continue;
      for (let k = 0; k < len; k++) kinds[side][(i0 + k) % count] = SKIGARD;
      made++;
    }
    // Sammenhengende biter av samme slag (for tegningen).
    for (const kind of [GUARDRAIL, SKIGARD]) {
      for (const [i0, len] of spans(kinds[side].map((v) => (v === kind ? 1 : 0)), count, 0, 0)) runs.push({ side, i0, len, kind });
    }
  }
  return { kinds, runs };
}

// Sammenhengende biter med 1 i en sirkulær liste: tetter hull kortere enn gap og dropper biter kortere enn min.
function spans(arr, count, gap = MAX_GAP, min = MIN_RUN) {
  const a = Uint8Array.from(arr);
  if (a.every((v) => v)) return [[0, count]];
  const start = a.findIndex((v) => !v); // begynn på et hull, så ingen bit deles over sømmen
  const raw = [];
  for (let k = 0; k < count; k++) {
    const i = (start + k) % count;
    if (!a[i]) continue;
    const prev = raw[raw.length - 1];
    if (prev && k - (prev.k0 + prev.len) <= gap) prev.len = k - prev.k0 + 1;
    else raw.push({ k0: k, len: 1 });
  }
  return raw.filter((r) => r.len >= min).map((r) => [(start + r.k0) % count, r.len]);
}

// Gjerdeslaget ved banepunkt index på siden til lat (0 = ingen).
export const fenceAt = (track, index, lat) => track.fences?.kinds[lat < 0 ? 0 : 1][index] ?? 0;
