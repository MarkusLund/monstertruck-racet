// Oppsettet før et løp: bane, antall runder og hvem som kjører hvilken truck. Ren logikk uten DOM, brukt av menyen
// (src/menu.js), verten (src/host.js) og Cloudflare-workeren, så reglene er de samme i alle spillmodi.
import { mulberry, LAPS } from './game.js';
import { BIOMES, biomeForSeed } from './biomes.js';
import { pickStyle } from './track.js';
import { TRUCKS, FREE_TRUCKS } from './trucks.js';

export const LAP_CHOICES = [1, 3, 5];
export const SUGGESTIONS = 4; // så mange baneforslag vises om gangen
const SEEDS = 2 ** 31;

const isInt = (v, max) => Number.isInteger(v) && v >= 0 && v < max;

// biome: valgt miljø (null = tilfeldig), seed: valgt bane (null = overraskelse), deal: hvilken bunke med forslag som vises.
// Forslagene regnes ut fra biome og deal, så alle i en nettlobby ser de samme kortene uten at de må sendes.
export const newSetup = (deal = 0) => ({ biome: null, seed: null, deal, laps: LAPS });

// Slår sammen et oppsett med endringer som kan komme fra nettet eller fra lagring. Ugyldige felter blir stående som før.
export function mergeSetup(old, patch) {
  const p = patch && typeof patch === 'object' ? patch : {};
  const s = { ...old };
  if (p.biome === null || BIOMES.includes(p.biome)) s.biome = p.biome;
  if (p.seed === null || isInt(p.seed, SEEDS)) s.seed = p.seed;
  if (isInt(p.deal, SEEDS)) s.deal = p.deal;
  if (LAP_CHOICES.includes(p.laps)) s.laps = p.laps;
  if (s.seed !== null && s.biome !== null && biomeForSeed(s.seed) !== s.biome) s.seed = null; // banen hører til et annet miljø
  return s;
}

// Nærmeste frø som gir et bestemt biom.
function inBiome(seed, biome) {
  const n = BIOMES.length;
  return biome === null ? seed : seed - (seed % n) + ((BIOMES.indexOf(biome) + n - 1) % n);
}

// Frøet løpet skal kjøres på. Bruker ett tall fra strømmen når banen er en overraskelse.
export const raceSeed = (setup, rand) => setup.seed ?? inBiome(Math.floor(rand() * SEEDS), setup.biome);

// Baneforslagene: ulike banetyper, og ulike miljøer når miljøet er tilfeldig.
export function suggestSeeds({ biome, deal }) {
  const rand = mulberry((deal ^ Math.imul(BIOMES.indexOf(biome) + 2, 0x9e3779b1)) | 0);
  const seeds = [], seen = new Set();
  for (let tries = 0; seeds.length < SUGGESTIONS; tries++) {
    const seed = inBiome(Math.floor(rand() * SEEDS), biome);
    const marks = [pickStyle(mulberry(seed)), ...(biome === null ? [biomeForSeed(seed)] : [])];
    if (seeds.includes(seed) || (tries < 60 && marks.some((m) => seen.has(m)))) continue;
    marks.forEach((m) => seen.add(m));
    seeds.push(seed);
  }
  return seeds;
}

// Banen som vises bak menyen: den valgte, eller det første forslaget når bare miljøet er valgt. null = ingen bestemt.
export const previewSeed = (setup) => setup.seed ?? (setup.biome && suggestSeeds(setup)[0]);

export const isTruck = (v) => isInt(v, TRUCKS.length);
const FREE = Array.from({ length: FREE_TRUCKS }, (_, i) => i);

// Fordeler truckene så ingen kjører samme. wants: ønsket truck per plass (null = samme det), i plassrekkefølge.
// Den som står først får ønsket sitt, og de andre får trucken som hører til plassen, eller den neste ledige.
// En bosstruck får man bare når man ønsker seg den.
export function assignTrucks(wants) {
  const taken = new Set();
  const out = wants.map((w) => (isTruck(w) && !taken.has(w) ? (taken.add(w), w) : null));
  return out.map((m, i) => {
    if (m !== null) return m;
    let k = i % FREE_TRUCKS;
    while (taken.has(k)) k = (k + 1) % FREE_TRUCKS;
    taken.add(k);
    return k;
  });
}

// Neste ledige truck i retning dir (1 eller -1). others: truckene de andre spillerne har valgt.
// allowed: truckene man kan bla i, i rekkefølge. Står man på en annen, begynner man på den første (eller den siste bakover).
export function nextTruck(from, dir, others, allowed = FREE) {
  const list = dir < 0 ? [...allowed].reverse() : allowed, at = list.indexOf(from) + 1;
  return [...list.slice(at), ...list.slice(0, at)].find((k) => !others.includes(k)) ?? from;
}
