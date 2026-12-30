// Kampanjen som data og rene regler: figurer, kapitler, løp, bosser, mål, stjerner, poeng, premier, garasjen og hvor sterke
// motstanderne er. Alt fra lagringen kan være ødelagt eller mangle, så det går gjennom cleanRecord før det brukes.
import { COLORS, FLAMES, SKINS } from './looks.js';
import { TRUCKS } from './trucks.js';

export const TYPE_NAMES = { race: 'Løp', coins: 'Myntjakt', boss: 'Boss' };

const COIN_CAP = 80; // så mange mynter gir poeng i ett løp, så det ikke lønner seg å kjøre det samme i det uendelige
const STAR_POINTS = 40;
const BOSS_POINTS = 100; // første gang en boss slås
const HARD = 2; // nivået som gir krone når en boss slås
const EASIER = 0.3; // så mye svakere blir motstanderne for hvert forsøk som ikke gikk
const MIN_STRENGTH = -1;
const BOT_STEP = 0.1; // hver bot er litt svakere enn den foran
const MATE = 0.2; // så mye sterkere er de når to spiller sammen
const SKIN_STARS = 10; // så mange stjerner i et kapittel gir mønsteret til kapitlet
const FREE_COLORS = 5; // plassfargene
const PLAIN = 'Vanlig'; // plassens farge, truckens eget mønster eller vanlige flammer

// Hvert barn har sin egen. Bare id-en lagres.
export const FIGURES = [
  { id: 'rev', name: 'Rev' }, { id: 'ugle', name: 'Ugle' }, { id: 'bjorn', name: 'Bjørn' },
  { id: 'gaupe', name: 'Gaupe' }, { id: 'elg', name: 'Elg' }, { id: 'sel', name: 'Sel' },
];

export const PRICES = { color: 300, skin: 450, flame: 250 };
const GOODS = { truck: TRUCKS, color: COLORS, skin: SKINS, flame: FLAMES };
const OWNED_AS = { color: 'farge', skin: 'monster', flame: 'flamme' }; // slik det som er kjøpt lagres: «farge:rosa»

// Bossene bruker power-ups som finnes. moves: every sekunder mellom hver gang og first før den første, og hva de bruker når de
// leder og når de ligger bak. style: egne tall til createAI. says.won sies når bossen vant, says.lost når den tapte.
export const BOSSES = {
  makrell: {
    id: 'makrell', name: 'Kaptein Makrell', truck: TRUCKS.findIndex((t) => t.id === 'makrellen'),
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
// guest: bossen som kjører med som vanlig bot. coins: myntene som gir ★★ og ★★★ på hvert nivå. skin: mønsteret man vinner med
// nok stjerner i kapitlet.
export const CHAPTERS = [
  { id: 'fjord', name: 'Fjorden', skin: 'bolger', strength: [-0.8, 0, 1.2], events: [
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

// Løpet slik det skal startes, uten spillerne. ais: den sterkeste først, og en boss eller gjest kjører sin egen truck.
// mate: en medspiller er med.
export function planRace(event, { lvl, record, mate = false } = {}) {
  const { type, seed, laps, boss = null, guest = null } = event;
  const { tries } = cleanRecord(record);
  const full = strengthFor(event, lvl, 0, false), level = strengthFor(event, lvl, tries, isCleared(event, record));
  const own = BOSSES[boss ?? guest], extra = mate ? MATE : 0;
  const bots = { race: 3, coins: 0, boss: 1 }[type];
  const ais = Array.from({ length: bots }, (_, i) => ({
    level: Math.max(MIN_STRENGTH, level + extra - BOT_STEP * i), style: null,
    ...(own && i === 0 && { model: own.truck, ...(boss && { style: own.style, boss: true }) }), // som gjest er bossen en vanlig bot
  }));
  return { seed, laps, ais, boss, softer: bots > 0 && level < full };
}

// Stjernene i et kapittel, høyst tre per løp.
const chapterStars = (chapter, events) => chapter.events.reduce((sum, e) => sum + cleanRecord(events?.[e.id]).stars, 0);
const coinPart = (result) => ({ label: 'Mynter', n: count(result.score, COIN_CAP) });

// Gjør opp et løp: ny fremgang og det resultatskjermen viser. profile røres ikke. Et løp som ble avbrutt, teller ikke.
// Med medspiller er result det beste av de to (teamResult), og own er spillerens eget, som gir poengene for mynter.
// stars: stjernene i dette løpet, before: de man hadde fra før. bestTime: tiden slo en tidligere tid på samme løp.
// rewards: det som ble vunnet nå, med id-er til wear.
export function settle(profile, event, lvl, result, own = result) {
  const events = isObject(profile.events) ? profile.events : {};
  const old = cleanRecord(events[event.id]);
  const stars = starsFor(event, lvl, result);
  if (!stars) return { profile: { ...profile }, stars, before: old.stars, points: 0, parts: [], cleared: isCleared(event, old), firstWin: false, bestTime: false, rewards: [] };

  const beaten = event.type === 'boss' && stars === 3;
  const firstWin = beaten && !isCleared(event, old);
  const parts = [coinPart(own)];
  if (stars > old.stars) parts.push({ label: 'Nye stjerner', n: (stars - old.stars) * STAR_POINTS });
  if (firstWin) parts.push({ label: 'Boss slått', n: BOSS_POINTS });
  const points = parts.reduce((sum, p) => sum + p.n, 0);

  const faster = isTime(result.time) && !(old.best <= result.time);
  const record = {
    ...old, stars: Math.max(stars, old.stars), tries: old.tries + 1,
    ...(faster && { best: result.time }),
    ...(beaten && cleanLevel(lvl) === HARD && { crown: true }),
  };
  const chapter = chapterOf(event.id), after = { ...events, [event.id]: record };
  const rewards = [];
  if (firstWin) rewards.push({ kind: 'truck', id: TRUCKS[BOSSES[event.boss].truck].id });
  if (chapterStars(chapter, events) < SKIN_STARS && chapterStars(chapter, after) >= SKIN_STARS) rewards.push({ kind: 'skin', id: chapter.skin });
  return {
    profile: { ...profile, earned: count(profile.earned) + points, events: after },
    stars, before: old.stars, points, parts, cleared: isCleared(event, record), firstWin, bestTime: faster && 'best' in old, rewards,
  };
}

// To som spiller sammen, får det beste av de to resultatene. Tiden er bare med når en av dem vant.
export function teamResult(results) {
  const best = results.reduce((a, b) => (b.place < a.place ? b : a));
  return { ...best, score: Math.max(...results.map((r) => count(r.score))), time: best.place === 1 ? best.time : null };
}

// Oppgjøret for figuren til medspilleren, i samme form som settle. Er løpet ikke åpent for den ennå, får den bare poeng for myntene sine.
export function settleMate(profile, event, lvl, team, own) {
  if (isOpen(event.id, profile.events) || !team.finished) return settle(profile, event, lvl, team, own);
  const old = cleanRecord(profile.events?.[event.id]), coins = coinPart(own);
  return {
    profile: { ...profile, earned: count(profile.earned) + coins.n },
    stars: 0, before: old.stars, points: coins.n, parts: [coins], cleared: isCleared(event, old), firstWin: false, bestTime: false, rewards: [],
  };
}

// Garasjen. Vunne trucker og mønstre regnes ut fra stjernene, og bare det som er kjøpt, står i profile.owned.
const boughtBy = (profile) => (Array.isArray(profile.owned) ? profile.owned : []);
const hasBeaten = (profile, boss) => CHAPTERS.some((c) => c.events.some((e) => e.boss === boss && isCleared(e, profile.events?.[e.id])));
const skinChapter = (kind, id) => (kind === 'skin' && CHAPTERS.find((c) => c.skin === id)) || null; // kapitlet et mønster vinnes i

export function ownsTruck(profile, index) {
  const truck = TRUCKS[index];
  return !!truck && (!truck.boss || hasBeaten(profile, truck.boss));
}

// Truckene som kan velges i vanlig spill på enheten: de frie, og bosstruckene minst én av figurene har vunnet.
export const unlockedTrucks = (profiles) => TRUCKS.map((_, i) => i).filter((i) => !TRUCKS[i].boss || profiles.some((p) => ownsTruck(p, i)));

// Poengene som er igjen. De regnes ut fra det som er kjøpt, så to faner aldri blir uenige om dem.
export function balance(profile) {
  const priceOf = (thing) => PRICES[Object.keys(OWNED_AS).find((kind) => String(thing).startsWith(`${OWNED_AS[kind]}:`))] ?? 0;
  return Math.max(0, count(profile.earned) - [...new Set(boughtBy(profile))].reduce((sum, thing) => sum + priceOf(thing), 0));
}

// Premiene figuren har vunnet, men ikke sett: bossens truck og kapittelmønsteret, med id-er til wear. De regnes ut fra stjernene, så
// en seier fra før premiene kom, og en spiller som lukket spillet før premien ble vist, får se den neste gang.
export function unseenPrizes(profile) {
  const trucks = TRUCKS.filter((t) => t.boss && hasBeaten(profile, t.boss)).map(({ id }) => ({ kind: 'truck', id }));
  const skins = CHAPTERS.filter((c) => chapterStars(c, profile.events) >= SKIN_STARS).map((c) => ({ kind: 'skin', id: c.skin }));
  return [...trucks, ...skins].filter((prize) => !profile.seen?.includes(prizeKey(prize)));
}
const prizeKey = ({ kind, id }) => `${kind}:${id}`;
export const seePrize = (profile, prize) => ({ ...profile, seen: [...(profile.seen ?? []), prizeKey(prize)] });

function owns(profile, kind, id) {
  const i = GOODS[kind]?.findIndex((x) => x.id === id) ?? -1;
  if (i < 0) return false;
  if (kind === 'truck') return ownsTruck(profile, i);
  const chapter = skinChapter(kind, id);
  if (chapter) return chapterStars(chapter, profile.events) >= SKIN_STARS;
  return (kind === 'color' && i < FREE_COLORS) || boughtBy(profile).includes(`${OWNED_AS[kind]}:${id}`);
}

// Hvordan man vinner det som ikke kan kjøpes, ellers null.
function hintFor(kind, { id, boss }) {
  if (kind === 'truck') return `Slå ${BOSSES[boss].name}`;
  const chapter = skinChapter(kind, id);
  return chapter && `Ta ${SKIN_STARS} stjerner i ${chapter.name}`;
}

// Alt i garasjen: { truck, color, skin, flame }, hver en liste av { id, name, state, price?, hint? }.
// state: 'on' (på nå), 'owned', 'buy' (har råd), 'poor' (har ikke råd ennå) eller 'locked' (må vinnes, se hint).
export function shop(profile) {
  const money = balance(profile);
  return Object.fromEntries(Object.entries(GOODS).map(([kind, goods]) => {
    const worn = profile.look?.[kind], on = owns(profile, kind, worn) ? worn : null;
    const items = goods.map((x) => {
      const { id, name } = x;
      if (owns(profile, kind, id)) return { id, name, state: id === on ? 'on' : 'owned' };
      const hint = hintFor(kind, x), price = PRICES[kind];
      return hint ? { id, name, state: 'locked', hint } : { id, name, state: money >= price ? 'buy' : 'poor', price };
    });
    return [kind, kind === 'truck' ? items : [{ id: null, name: PLAIN, state: on ? 'owned' : 'on' }, ...items]];
  }));
}

// Kjøper en farge, et mønster eller en flamme, eller null når den ikke kan kjøpes. Den tas ikke på (det gjør wear).
export function buy(profile, kind, id) {
  if (shop(profile)[kind]?.find((x) => x.id === id)?.state !== 'buy') return null;
  return { ...profile, owned: [...boughtBy(profile), `${OWNED_AS[kind]}:${id}`] };
}

// Tar på noe figuren har (id null er «Vanlig»), eller null når den ikke har det.
export function wear(profile, kind, id) {
  if (!owns(profile, kind, id) && !(id === null && kind in OWNED_AS)) return null;
  return { ...profile, look: { ...profile.look, [kind]: id } };
}
