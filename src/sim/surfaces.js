// Underlag på banen: felt med gjørme, is, grus/sand og snarveier i jord. Ren logikk (ingen three/DOM), og alt avhenger bare
// av banen og frøet, så verten, klientene og workeren får de samme feltene uten å sende noe over nettet.
import { STYLES, HALF_WIDTH, halfWidthAt, curveAt, maxCurve, openSpot, jumpSpans } from './track.js';

export const ASPHALT = 0, MUD = 1, ICE = 2, GRAVEL = 3, DIRT = 4;

// grip: ganges med sidegrepet, top: ganges med toppfarten, acc: ganges med akselerasjonen.
export const SURFACE = {
  [ASPHALT]: { name: 'asfalt', grip: 1, top: 1, acc: 1 },
  [MUD]: { name: 'gjørme', grip: 0.55, top: 0.72, acc: 0.8 },
  [ICE]: { name: 'is', grip: 0.22, top: 1.04, acc: 0.7 },
  [GRAVEL]: { name: 'grus', grip: 0.6, top: 0.9, acc: 0.95 },
  [DIRT]: { name: 'jord', grip: 0.7, top: 0.94, acc: 1 },
};

// Hva slags underlag som finnes i hvert biom (tilfeldig valgt fra listen).
const KINDS = {
  fjord: [MUD, MUD, GRAVEL], // søle og løs grus
  orken: [GRAVEL], // sand
  sno: [ICE, ICE, GRAVEL], // is og brøytekanter
  strand: [GRAVEL, GRAVEL, MUD], // sand og våt sand
  vulkan: [GRAVEL], // aske
  host: [MUD, MUD, GRAVEL], // gjørme og løv
  mane: [GRAVEL], // støv
  by: [GRAVEL, MUD, ICE], // veiarbeid, dammer og holke
};
const START_CLEAR = 150; // ingen felt så nær startstreken (meter)
const GAP = 14; // minst så langt mellom to felt langs banen

function mulberry(seed) {
  let a = seed;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Felt: { s0, s1, lat0, lat1, kind } i banekoordinater (s0 < s1, aldri over startstreken; lat0 < lat1). Jordfeltene er snarveiene
// (track.shortcuts), utenfor asfalten. De andre dekker aldri hele veien: enten den ene siden, en stripe i midten med plass på
// begge sider, eller annenhver side. Holder seg unna start, ramper og landinger, bro, item-bokser og pads.
export function placeSurfaces(track, seed, biome) {
  const rand = mulberry((seed ^ 0x3c6ef372) >>> 0);
  const fields = track.shortcuts.map(({ s0, s1, lat0, lat1 }) => ({ s0, s1, lat0, lat1, kind: DIRT }));
  const kinds = KINDS[biome] ?? [GRAVEL];
  const wide = jumpSpans(track, 30, 60), tight = jumpSpans(track, 16, 32); // trange baner får felt litt nærmere hoppene
  const avoid = [
    ...track.shortcuts.map((c) => ({ s0: c.s0 - 15, s1: c.s1 + 15 })), // snarveien er linjevalget der
    ...track.boxRows.map((s) => ({ s0: s - 12, s1: s + 12 })),
    ...(track.pads || []).map((p) => ({ s0: p.s - 14, s1: p.s + 22 })),
    { s0: 0, s1: START_CLEAR }, { s0: track.length - START_CLEAR, s1: track.length },
  ];
  const want = Math.max(2, Math.round((STYLES[track.style].surfaces * track.length) / 1600 + (rand() - 0.5) * 2));
  for (let n = 0, tries = 0; n < want && tries < want * 14 || (n < 1 && tries < 200); tries++) {
    const kind = kinds[Math.floor(rand() * kinds.length)];
    const form = rand(); // side, midt eller sikksakk
    const parts = form > 0.8 ? 3 : 1;
    const len = parts > 1 ? 18 + rand() * 6 : form > 0.55 ? 16 + rand() * 16 : 26 + rand() * 34;
    const pitch = len + 16;
    const span = pitch * (parts - 1) + len;
    const s = openSpot(track, START_CLEAR + rand() * (track.length - 2 * START_CLEAR - span), GAP, span + GAP, avoid.concat(tries < want * 7 ? wide : tight), 90);
    if (s === null || (kind === ICE && maxCurve(track, s, s + span) > 1 / 55)) continue; // is i krappe svinger er ikke moro
    const hw = [0, 0.25, 0.5, 0.75, 1].map((u) => halfWidthAt(track, s + span * u));
    const edge = Math.max(...hw);
    if (edge - Math.min(...hw) > 1.6) continue;
    if (parts > 1 && Math.min(...hw) < 9.5) continue; // for smalt til å svinge mellom feltene
    const bend = curveAt(track, s + span / 2);
    let side = Math.abs(bend) > 1 / 120 ? Math.sign(bend) : rand() < 0.5 ? -1 : 1; // i svinger ligger feltet i innersvingen
    for (let p = 0; p < parts; p++, side = -side) {
      const s0 = s + p * pitch;
      const inner = 0.5 + rand() * (HALF_WIDTH * 0.25); // så langt fra midten feltet starter
      const mid = 2.6 + rand();
      const [lat0, lat1] = parts === 1 && form > 0.55 ? [-mid, mid] : side > 0 ? [inner, edge] : [-edge, -inner];
      fields.push({ s0, s1: s0 + len, lat0, lat1, kind });
    }
    avoid.push({ s0: s, s1: s + span });
    n++;
  }
  return fields.sort((a, b) => a.s0 - b.s0);
}

// Underlaget i avstand s langs banen og sideforskyvning lat.
export function surfaceAt(track, s, lat) {
  const w = ((s % track.length) + track.length) % track.length;
  for (const f of track.surfaces || []) if (w >= f.s0 && w < f.s1 && lat >= f.lat0 && lat < f.lat1) return f.kind;
  return ASPHALT;
}
