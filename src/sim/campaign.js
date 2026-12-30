// Kampanjen for én spiller som data og rene regler: kapitler, løp, bosser, mål, stjerner, poeng og hvor sterke motstanderne er.
// Alt fra lagringen kan være ødelagt eller mangle, så det går gjennom cleanRecord før det brukes.
import { TRUCKS } from './trucks.js';

export const TYPE_NAMES = { race: 'Løp', coins: 'Myntjakt', boss: 'Boss' };

const COIN_CAP = 80; // så mange mynter gir poeng i ett løp, så det ikke lønner seg å kjøre det samme i det uendelige
const STAR_POINTS = 40;
const BOSS_POINTS = 100; // første gang en boss slås
const HARD = 2; // nivået som gir krone når en boss slås
const EASIER = 0.3; // så mye svakere blir motstanderne for hvert forsøk som ikke gikk
const MIN_STRENGTH = -1;
const BOT_STEP = 0.1; // hver bot er litt svakere enn den foran

// Bossene bruker power-ups som finnes. moves: every sekunder mellom hver gang og first før den første, og hva de bruker når de
// leder og når de ligger bak. style: egne tall til createAI. says.won sies når bossen vant, says.lost når den tapte.
export const BOSSES = {
  makrell: {
    id: 'makrell', name: 'Kaptein Makrell', truck: TRUCKS.findIndex((t) => t.id === 'berserk'),
    says: {
      intro: 'Jeg fikk en gang en fisk så stor som en buss! Nesten, i hvert fall.',
      won: 'For et løp! Du er velkommen tilbake når du vil. Jeg tar med vafler.',
      lost: 'Du slo meg! Så fort har ingen kjørt siden makrellen min stakk av. Bravo!',
    },
    trait: 'Søler tran på veien når han leder.',
    tip: 'Kjør ved siden av ham, ikke rett bak.',
    // Sterkt gummibånd: han holder seg i nærheten av både nybegynnere og øvde, så løpet blir jevnt og tranen synes.
    style: { start: 1, rubber: 0.3, chase: 0.9 },
    moves: { every: 12, first: 4, lead: ['oil'], behind: [] },
    warn: 'Nå søler han tran!',
  },
};

// Alt lagres med id-ene, aldri med plassen i lista. strength: styrken til den sterkeste motstanderen på Lett, Middels og Vanskelig.
// guest: bossen som kjører med som vanlig bot. coins: myntene som gir ★★ og ★★★ på hvert nivå.
export const CHAPTERS = [
  { id: 'fjord', name: 'Fjorden', strength: [-0.8, 0, 1.2], events: [
    { id: 'fjord-1', type: 'race', seed: 407, laps: 2 },
    { id: 'fjord-2', type: 'coins', seed: 55, laps: 2, coins: [[15, 30], [25, 45], [35, 60]] },
    { id: 'fjord-3', type: 'race', seed: 183, laps: 2, guest: 'makrell' },
    { id: 'fjord-4', type: 'boss', seed: 263, laps: 2, boss: 'makrell' },
  ] },
];

const isObject = (v) => !!v && typeof v === 'object';
const count = (v, max = Infinity) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0);
const chapterOf = (id) => CHAPTERS.find((c) => c.events.some((e) => e.id === id));
const isTime = (v) => Number.isFinite(v) && v > 0;

export const cleanLevel = (lvl) => count(lvl, HARD);

// Det som er lagret om ett løp: { stars, tries, best?, … }. Felt fra senere utgaver blir med videre.
export function cleanRecord(record) {
  const { best, ...rest } = isObject(record) ? record : {};
  return { ...rest, stars: count(rest.stars, 3), tries: count(rest.tries), ...(isTime(best) && { best }) };
}

// Løpet med kapitlet sitt (hele objektet fra CHAPTERS), eller null.
export function eventById(id) {
  const chapter = chapterOf(id);
  return chapter ? { ...chapter.events.find((e) => e.id === id), chapter } : null;
}

export function goalsFor(event, lvl) {
  const first = { stars: 1, text: 'Kom i mål' };
  if (event.type === 'boss') return [first, { stars: 3, text: `Slå ${BOSSES[event.boss].name}` }];
  if (event.type === 'coins') return [first, ...event.coins[cleanLevel(lvl)].map((n, i) => ({ stars: i + 2, text: `Ta ${n} mynter` }))];
  return [first, { stars: 2, text: 'Bli nummer 2' }, { stars: 3, text: 'Bli nummer 1' }];
}

// result: { finished, place, score, time }. finished: løpet gikk til mål (det stopper når den første er framme), så også den som
// ligger sist har fullført. En boss er slått når spilleren er foran den.
export function starsFor(event, lvl, result) {
  if (!result?.finished) return 0;
  const { place } = result;
  if (event.type === 'boss') return place === 1 ? 3 : 1;
  if (event.type === 'coins') return 1 + event.coins[cleanLevel(lvl)].filter((n) => count(result.score) >= n).length;
  return place === 1 ? 3 : place === 2 ? 2 : 1;
}

// Klart: ★★ eller mer, og for en boss at den er slått.
export const isCleared = (event, record) => cleanRecord(record).stars >= (event.type === 'boss' ? 3 : 2);

// Et løp åpnes når det forrige i kapitlet er fullført, uansett plassering.
export function isOpen(id, events) {
  const list = chapterOf(id)?.events;
  if (!list) return false;
  const i = list.findIndex((e) => e.id === id);
  if (i === 0) return true;
  const before = cleanRecord(events?.[list[i - 1].id]);
  return before.tries > 0 || before.stars > 0;
}

// Styrken (nivået til createAI) for den sterkeste motstanderen. Den synker for hvert forsøk til løpet er klart.
export function strengthFor(event, lvl, tries, cleared) {
  const base = chapterOf(event.id).strength[cleanLevel(lvl)];
  return cleared ? base : Math.max(MIN_STRENGTH, base - EASIER * count(tries));
}

// Løpet slik det skal startes, uten spilleren. ais: den sterkeste først, og en boss eller gjest kjører sin egen truck.
export function planRace(event, { lvl, record } = {}) {
  const { type, seed, laps, boss = null, guest = null } = event;
  const { tries } = cleanRecord(record);
  const full = strengthFor(event, lvl, 0, false), level = strengthFor(event, lvl, tries, isCleared(event, record));
  const own = BOSSES[boss ?? guest];
  const bots = { race: 3, coins: 0, boss: 1 }[type];
  const ais = Array.from({ length: bots }, (_, i) => ({
    level: Math.max(MIN_STRENGTH, level - BOT_STEP * i), style: null,
    ...(own && i === 0 && { model: own.truck, ...(boss && { style: own.style, boss: true }) }), // som gjest er bossen en vanlig bot
  }));
  return { seed, laps, ais, boss, softer: bots > 0 && level < full };
}

// Gjør opp et løp: ny fremgang og det resultatskjermen viser. profile røres ikke. Et løp som ble avbrutt, teller ikke.
// stars: stjernene i dette løpet, before: de man hadde fra før. bestTime: tiden slo en tidligere tid på samme løp.
export function settle(profile, event, lvl, result) {
  const events = isObject(profile.events) ? profile.events : {};
  const old = cleanRecord(events[event.id]);
  const stars = starsFor(event, lvl, result);
  if (!stars) return { profile: { ...profile }, stars, before: old.stars, points: 0, parts: [], cleared: isCleared(event, old), firstWin: false, bestTime: false };

  const beaten = event.type === 'boss' && stars === 3;
  const firstWin = beaten && !isCleared(event, old);
  const parts = [{ label: 'Mynter', n: count(result.score, COIN_CAP) }];
  if (stars > old.stars) parts.push({ label: 'Nye stjerner', n: (stars - old.stars) * STAR_POINTS });
  if (firstWin) parts.push({ label: 'Boss slått', n: BOSS_POINTS });
  const points = parts.reduce((sum, p) => sum + p.n, 0);

  const faster = isTime(result.time) && !(old.best <= result.time);
  const record = {
    ...old, stars: Math.max(stars, old.stars), tries: old.tries + 1,
    ...(faster && { best: result.time }),
    ...(beaten && cleanLevel(lvl) === HARD && { crown: true }),
  };
  return {
    profile: { ...profile, earned: count(profile.earned) + points, events: { ...events, [event.id]: record } },
    stars, before: old.stars, points, parts, cleared: isCleared(event, record), firstWin, bestTime: faster && 'best' in old,
  };
}
