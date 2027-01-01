// Kampanjen som data og rene regler: figurer, kapitler, løp, bosser, mål, stjerner, poeng, premier, garasjen og hvor sterke
// motstanderne er. Alt fra lagringen kan være ødelagt eller mangle, så det går gjennom cleanRecord før det brukes.
import { biomeForSeed } from './biomes.js';
import { COLORS, FLAMES, SKINS } from './looks.js';
import { TRUCKS } from './trucks.js';

export const TYPE_NAMES = { race: 'Løp', coins: 'Myntjakt', wrecks: 'Vrakfest', time: 'Mot klokka', style: 'Stilshow', boss: 'Boss' };

const COIN_CAP = 80; // så mange mynter gir poeng i ett løp, så det ikke lønner seg å kjøre det samme i det uendelige
const STAR_POINTS = 40;
const BOSS_POINTS = 100; // første gang en boss slås
const HARD = 2; // nivået som gir krone når en boss slås
const EASIER = 0.3; // så mye svakere blir motstanderne for hvert forsøk som ikke gikk
const MIN_STRENGTH = -1;
const BOT_STEP = 0.1; // hver bot er litt svakere enn den foran
const MATE = 0.2; // så mye sterkere er de når to spiller sammen
const SKIN_STARS = 10; // så mange stjerner i et kapittel gir mønsteret til kapitlet
const BOSS_TRIES = 3; // så mange forsøk på bossen åpner neste kapittel, også når den ikke er slått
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

const truckOf = (boss) => TRUCKS.findIndex((t) => t.boss === boss);

// Bossene bruker power-ups som finnes. moves: every sekunder mellom hver gang og first før den første, og hva de bruker når de
// leder og når de ligger bak. Uten moves er særtrekket bare kjørestilen. warn: varselet, eller ett for hver power-up.
// style: egne tall til createAI. says.won sies når bossen vant, says.lost når den tapte.
export const BOSSES = {
  makrell: {
    id: 'makrell', name: 'Kaptein Makrell', truck: truckOf('makrell'),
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
  elgar: {
    id: 'elgar', name: 'Elgar', truck: truckOf('elgar'),
    says: {
      intro: 'Jeg tar livet med ro, jeg. Men sa noen «hopp»? Da er jeg i lufta!',
      won: 'Oi, der hoppet jeg visst helt i mål! Kom tilbake når du vil. Jeg har blåbær.',
      lost: 'Du slo meg, og jeg som hoppet så høyt! Nå må jeg ligge litt i lyngen. Bravo!',
    },
    trait: 'Hopper så ofte han kan, og gjør triks for å få turbo.',
    tip: 'Hold hjulene på bakken og ta snarveiene.',
    // hop og me.trick er høye nok til at han tar alle rampene, og me.hop er 0 fordi han ikke sladder.
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 2.5, wait: 0.5, hop: 1, trick: 1, leap: 5, me: { hop: 0, trick: 4, ramp: 3 } },
  },
  klara: {
    id: 'klara', name: 'Krabbe-Klara', truck: truckOf('klara'),
    says: {
      intro: 'Rett fram? Det er for folk, det! Vi krabber kjører sidelengs.',
      won: 'Å, så gøy det var! Neste gang må du prøve litt sidelengs, du også.',
      lost: 'Du kjørte fra meg, rett fram og alt! Begge klørne opp for deg!',
    },
    trait: 'Sladder gjennom alle svingene og får turbo ut av dem.',
    tip: 'Hopp inn i svingene og sladd, du også, eller ta henne på rettstrekkene.',
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 2.5, wait: 0.5, hop: 1, drifter: true, me: { hop: 1 } },
  },
  gro: {
    id: 'gro', name: 'Grusomme Gro', truck: truckOf('gro'),
    says: {
      intro: 'Alle dyr er vennene mine. Men trucker? De får passe seg for minene mine!',
      won: 'Godt kjørt, du! Kom tilbake, så får du hilse på skorpionen min. Han er snill.',
      lost: 'Slått, og det av deg! Da er jeg visst ikke så grusom likevel. Bravo!',
    },
    trait: 'Legger miner bak seg når hun leder.',
    tip: 'Hopp over minene, eller kjør utenom dem.',
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 3, wait: 0.5 },
    moves: { every: 12, first: 4, lead: ['mine'], behind: [] },
    warn: 'Nå legger hun en mine!',
  },
  frida: {
    id: 'frida', name: 'Frost-Frida', truck: truckOf('frida'),
    says: {
      intro: 'Hei. Det er kaldt her. Fint, ikke sant?',
      won: 'Fint kjørt. Kom tilbake. Jeg har kakao.',
      lost: 'Du vant. Jeg smiler nå. Inni meg.',
    },
    trait: 'Får skjold igjen og igjen, så ingenting biter på henne.',
    tip: 'Sving mykt på isen. Skjoldet gjør henne ikke raskere.',
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 2, wait: 0.5 },
    moves: { every: 16, first: 5, lead: ['shield'], behind: ['shield'] },
    warn: 'Nå får hun skjold!',
  },
  berit: {
    id: 'berit', name: 'Betong-Berit', truck: truckOf('berit'),
    says: {
      intro: 'Pass opp, her er det veiarbeid! Det er det bestandig når jeg kommer.',
      won: 'Ferdig i tide, for én gangs skyld! Kom tilbake. Veien er åpen for deg.',
      lost: 'Du fant veien rundt alle sperrene mine! Du fortjener din egen hjelm.',
    },
    trait: 'Sperrer veien når hun ligger bak.',
    tip: 'Kjør rundt sperren på siden, eller hopp over den.',
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 2, wait: 0.5 },
    moves: { every: 18, first: 5, lead: [], behind: ['barricade'] },
    warn: 'Nå sperrer hun veien!',
  },
  dag: {
    id: 'dag', name: 'Drage-Dag', truck: truckOf('dag'),
    says: {
      intro: 'Jeg blir så fort varm i hodet! Og i eksosen. Er du klar? Jeg er klar!',
      won: 'Puh, jeg kokte nesten over! Bra kjørt. Sett deg ned, så griller vi pølser.',
      lost: 'Grr! Nei, vent, det var jo kjempegøy! Du har slått en ekte drage.',
    },
    trait: 'Spruter ild og får turbo, om og om igjen.',
    tip: 'Kjør tett bak ham, så drar han deg med i fart.',
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 2, wait: 0.5 },
    moves: { every: 12, first: 4, lead: ['turbo'], behind: ['turbo'] },
    warn: 'Nå tenner han turboen!',
  },
  komet: {
    id: 'komet', name: 'Kaptein Komet', truck: truckOf('komet'),
    says: {
      intro: 'Hilsen fra stjernene! Jeg har sett alle løpene dine og øvd på alt de andre kan.',
      won: 'For et løp! Her på månen er det alltid lov å prøve en gang til.',
      lost: 'Du er den raskeste i hele verdensrommet! Jeg har fløyet rundt og sjekket.',
    },
    trait: 'Kan litt av alt de andre bossene kan.',
    tip: 'Bruk alt du har lært, og husk at du hopper høyt her.',
    style: { start: 1, rubber: 0.4, chase: 0.9, rally: 2, wait: 0.5 },
    moves: { every: 11, first: 4, lead: ['oil', 'mine', 'turbo'], behind: ['shield', 'turbo', 'barricade'] },
    warn: { oil: 'Nå søler han olje!', mine: 'Nå legger han en mine!', turbo: 'Nå tenner han turboen!', shield: 'Nå får han skjold!', barricade: 'Nå sperrer han veien!' },
  },
};

// Alt lagres med id-ene, aldri med plassen i lista. strength: styrken til den sterkeste motstanderen på Lett, Middels og Vanskelig.
// guest: bossen som kjører med som vanlig bot. coins, wrecks, style og time: det som gir ★★ og ★★★ på hvert nivå i oppdraget av
// samme type (time i sekunder). skin: mønsteret man vinner med nok stjerner i kapitlet.
export const CHAPTERS = [
  { id: 'fjord', name: 'Fjorden', skin: 'bolger', strength: [-0.8, 0, 1.2], events: [
    { id: 'fjord-1', type: 'race', seed: 71, laps: 2 },
    { id: 'fjord-2', type: 'coins', seed: 2079, laps: 2, coins: [[15, 30], [25, 45], [35, 60]] },
    { id: 'fjord-3', type: 'race', seed: 183, laps: 2, guest: 'makrell' },
    { id: 'fjord-4', type: 'boss', seed: 1903, laps: 2, boss: 'makrell' },
  ] },
  { id: 'host', name: 'Høstskogen', skin: 'lovfall', strength: [-0.7, 0.15, 1.3], events: [
    { id: 'host-1', type: 'race', seed: 1108, laps: 2 },
    { id: 'host-2', type: 'wrecks', seed: 2812, laps: 2, wrecks: [[3, 6], [5, 9], [7, 12]] },
    { id: 'host-3', type: 'race', seed: 1020, laps: 2, guest: 'elgar' },
    { id: 'host-4', type: 'boss', seed: 476, laps: 2, boss: 'elgar' },
  ] },
  { id: 'strand', name: 'Stranda', skin: 'palmer', strength: [-0.6, 0.3, 1.4], events: [
    { id: 'strand-1', type: 'race', seed: 3746, laps: 3 },
    { id: 'strand-2', type: 'time', seed: 146, laps: 2, time: [[108, 91], [87, 77], [77, 72]] },
    { id: 'strand-3', type: 'race', seed: 1042, laps: 3, guest: 'klara' },
    { id: 'strand-4', type: 'boss', seed: 1306, laps: 3, boss: 'klara' },
  ] },
  { id: 'orken', name: 'Ørkenen', skin: 'sanddyner', strength: [-0.5, 0.45, 1.5], events: [
    { id: 'orken-1', type: 'race', seed: 232, laps: 3 },
    { id: 'orken-2', type: 'style', seed: 2912, laps: 2, style: [[300, 700], [600, 1400], [1200, 2600]] },
    { id: 'orken-3', type: 'race', seed: 1120, laps: 3, guest: 'gro' },
    { id: 'orken-4', type: 'boss', seed: 216, laps: 3, boss: 'gro' },
  ] },
  { id: 'vinter', name: 'Vinterfjellet', skin: 'snokrystaller', strength: [-0.4, 0.6, 1.6], events: [
    { id: 'vinter-1', type: 'race', seed: 401, laps: 3 },
    { id: 'vinter-2', type: 'coins', seed: 1777, laps: 2, coins: [[20, 35], [30, 50], [40, 65]] },
    { id: 'vinter-3', type: 'race', seed: 65, laps: 3, guest: 'frida' },
    { id: 'vinter-4', type: 'boss', seed: 2617, laps: 3, boss: 'frida' },
  ] },
  { id: 'by', name: 'Byen', skin: 'neon', strength: [-0.3, 0.75, 1.7], events: [
    { id: 'by-1', type: 'race', seed: 470, laps: 3 },
    { id: 'by-2', type: 'wrecks', seed: 1126, laps: 2, wrecks: [[3, 6], [5, 9], [7, 12]] },
    { id: 'by-3', type: 'race', seed: 398, laps: 2, guest: 'berit' },
    { id: 'by-4', type: 'boss', seed: 350, laps: 3, boss: 'berit' },
  ] },
  { id: 'vulkan', name: 'Vulkanen', skin: 'lavasprekker', strength: [-0.2, 0.9, 1.85], events: [
    { id: 'vulkan-1', type: 'race', seed: 2171, laps: 3 },
    { id: 'vulkan-2', type: 'time', seed: 51, laps: 2, time: [[98, 83], [80, 71], [71, 67]] },
    { id: 'vulkan-3', type: 'race', seed: 139, laps: 3, guest: 'dag' },
    { id: 'vulkan-4', type: 'boss', seed: 155, laps: 3, boss: 'dag' },
  ] },
  { id: 'mane', name: 'Månen', skin: 'stjernehimmel', strength: [-0.1, 1, 2], events: [
    { id: 'mane-1', type: 'race', seed: 109, laps: 3 },
    { id: 'mane-2', type: 'style', seed: 381, laps: 2, style: [[300, 700], [700, 1800], [1500, 3500]] },
    { id: 'mane-3', type: 'race', seed: 101, laps: 3, guest: 'komet' },
    { id: 'mane-4', type: 'boss', seed: 1117, laps: 3, boss: 'komet' },
  ] },
];

const isObject = (v) => !!v && typeof v === 'object';
const count = (v, max = Infinity) => (Number.isInteger(v) && v > 0 ? Math.min(v, max) : 0);
const chapterOf = (id) => CHAPTERS.find((c) => c.events.some((e) => e.id === id));
const isShare = (v) => Number.isFinite(v) && v >= 0;
const isTime = (v) => Number.isFinite(v) && v > 0;
const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

// Oppdragene kjøres uten motstandere. text: målet, og reached: om resultatet når tallet n.
const MISSIONS = {
  coins: { text: (n) => `Ta ${n} mynter`, reached: ({ score }, n) => count(score) >= n },
  wrecks: { text: (n) => `Knus ${n} vrak`, reached: ({ wrecks }, n) => count(wrecks) >= n },
  style: { text: (n) => `Få ${n} stilpoeng`, reached: ({ style }, n) => count(style) >= n },
  time: { text: (n) => `Slå tiden ${clock(n)}`, reached: ({ time }, n) => isTime(time) && time < n + 0.1 }, // tiden vises med tideler, så 1:31.0 er også nok
};
// Tallene som gir ★★ og ★★★ i et oppdrag.
const limitsOf = (event, lvl) => event[event.type][cleanLevel(lvl)];

// De to tallene i et oppdrag, eller null for et løp og en boss.
export const missionGoals = (event, lvl) => (MISSIONS[event.type] ? limitsOf(event, lvl) : null);

export const cleanLevel = (lvl) => count(lvl, HARD);

// Utgaven av kampanjebanene. Økes når de endres (et nytt frø, eller banebyggingen), for da kan ikke gamle tider sammenlignes med nye (cleanProfile i progress.js).
export const TRACKS = 2;

// Det som er lagret om ett løp: { stars, tries, best?, top?, … }. top er det lengste man har kommet (se reachOf). Felt fra senere utgaver blir med videre.
export function cleanRecord(record) {
  const { best, top, ...rest } = isObject(record) ? record : {};
  return { ...rest, stars: count(rest.stars, 3), tries: count(rest.tries), ...(isTime(best) && { best }), ...(isShare(top) && { top }) };
}

// Løpet med kapitlet sitt (hele objektet fra CHAPTERS), eller null.
export function eventById(id) {
  const chapter = chapterOf(id);
  return chapter ? { ...chapter.events.find((e) => e.id === id), chapter } : null;
}

export function goalsFor(event, lvl) {
  const first = { stars: 1, text: 'Kom i mål' };
  if (event.type === 'boss') return [first, { stars: 3, text: `Slå ${BOSSES[event.boss].name}` }];
  if (MISSIONS[event.type]) return [first, ...limitsOf(event, lvl).map((n, i) => ({ stars: i + 2, text: MISSIONS[event.type].text(n) }))];
  return [first, { stars: 2, text: 'Bli nummer 2' }, { stars: 3, text: 'Bli nummer 1' }];
}

// result: { finished, place, score, time, wrecks, style }. finished: løpet gikk til mål (det stopper når den første er framme), så også
// den som ligger sist har fullført. En boss er slått når spilleren er foran den. time er bare satt når spilleren vant (alene vinner
// man alltid). wrecks og style er tellerne fra RaceStats (stats.js).
export function starsFor(event, lvl, result) {
  if (!result?.finished) return 0;
  const { place } = result;
  if (event.type === 'boss') return place === 1 ? 3 : 1;
  if (MISSIONS[event.type]) return 1 + limitsOf(event, lvl).filter((n) => MISSIONS[event.type].reached(result, n)).length;
  return place === 1 ? 3 : place === 2 ? 2 : 1;
}

// Klart: ★★ eller mer, og for en boss at den er slått.
export const isCleared = (event, record) => cleanRecord(record).stars >= (event.type === 'boss' ? 3 : 2);

// Et kapittel åpnes når bossen i det forrige er slått, eller etter tre forsøk på den. Det første er alltid åpent.
export function chapterOpen(id, profile) {
  const i = CHAPTERS.findIndex((c) => c.id === id);
  if (i < 1) return i === 0;
  const boss = CHAPTERS[i - 1].events.at(-1), record = cleanRecord(profile.events?.[boss.id]);
  return isCleared(boss, record) || record.tries >= BOSS_TRIES;
}

// Et løp åpnes når det forrige i kapitlet er fullført, uansett plassering, og det første sammen med kapitlet.
export function isOpen(id, events) {
  const chapter = chapterOf(id), list = chapter?.events;
  if (!list) return false;
  const i = list.findIndex((e) => e.id === id);
  if (i === 0) return chapterOpen(chapter.id, { events });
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
  const bots = { race: 3, boss: 1 }[type] ?? 0;
  const ais = Array.from({ length: bots }, (_, i) => ({
    level: Math.max(MIN_STRENGTH, level + extra - BOT_STEP * i), style: null,
    ...(own && i === 0 && { model: own.truck, ...(boss && { style: own.style, boss: true }) }), // som gjest er bossen en vanlig bot
  }));
  return { seed, laps, ais, boss, softer: bots > 0 && level < full };
}

// Stjernene i et kapittel, høyst tre per løp.
const chapterStars = (chapter, events) => chapter.events.reduce((sum, e) => sum + cleanRecord(events?.[e.id]).stars, 0);

// Kartet: ett sted per kapittel. cleared: bossen er slått, og crown: på Vanskelig. next er stedet der noe venter: det siste åpne
// kapitlet som ikke er klart, ellers det første som mangler stjerner. Har figuren alle stjernene, er det ingen.
export function worldMap(profile) {
  const list = CHAPTERS.map((c) => {
    const event = c.events.at(-1), record = cleanRecord(profile.events?.[event.id]), cleared = isCleared(event, record), { name, truck } = BOSSES[event.boss];
    return {
      id: c.id, name: c.name, biome: biomeForSeed(event.seed), stars: chapterStars(c, profile.events), maxStars: c.events.length * 3,
      open: chapterOpen(c.id, profile), cleared, crown: record.crown === true, boss: { name, model: truck, beaten: cleared },
    };
  });
  const next = list.findLast((w) => w.open && !w.cleared) ?? list.find((w) => w.stars < w.maxStars);
  return list.map((w) => ({ ...w, next: w === next }));
}

// Hvor langt man kom, i det tallet målet er satt i: antallet i et oppdrag, og ellers andelen av veien da vinneren var i mål. Mot klokka
// er det den beste tiden som teller, og den som vant har ikke noe igjen. Da er det 0.
function reachOf(event, { place, dist, behind, score, wrecks, style }) {
  if (MISSIONS[event.type]) return count({ coins: score, wrecks, style }[event.type]);
  return place === 1 ? 0 : shareOf(dist, behind?.[0]);
}
const shareOf = (dist, gap = 0) => (dist > 0 ? Math.round((dist / (dist + Math.max(0, gap))) * 1e4) / 1e4 : 0);

const CLOSE_METRES = 40, CLOSE_SECONDS = 3, CLOSE_SHARE = 0.85; // så nær må man være før det heter «Så nær!»
const FAR_METRES = 200; // er det lenger, sier veien man kom mer enn avstanden
const UNITS = { coins: ['mynt', 'mynter'], wrecks: ['vrak', 'vrak'], style: ['stilpoeng', 'stilpoeng'] };

// Hvor nær man var den neste stjernen (mot en boss: å slå den), eller null når det ikke er flere å ta. result har dist (meter kjørt)
// og behind (meter opp til hver plass, vinneren først), og old er det som var lagret før løpet. share: hvor langt man kom av veien
// dit (0–1), best: det samme for det beste forsøket før, når det var et annet, og further: dette var det beste.
// Tallene er alltid de ekte: var man langt unna, står det også.
export function nearMiss(event, lvl, result, old = {}) {
  const stars = starsFor(event, lvl, result);
  if (!stars || stars === 3) return null;
  const near = (share, close, text, before) => {
    const best = before > 0 && before < 1 ? before : null;
    return { share, close, text: close ? `Bare ${text}` : text[0].toUpperCase() + text.slice(1), best: best > share ? best : null, further: best !== null && share > best };
  };
  if (MISSIONS[event.type]) {
    const goal = limitsOf(event, lvl)[stars - 1], to = `fra ${stars === 1 ? 'to' : 'tre'} stjerner`;
    if (event.type === 'time') {
      const tenths = Math.floor(result.time * 10 + 1e-6) - goal * 10; // slik tiden vises
      return near(goal / result.time, tenths <= CLOSE_SECONDS * 10, `${(tenths / 10).toFixed(1).replace('.', ',')} sekunder ${to}`, isTime(old.best) ? goal / old.best : 0);
    }
    const n = reachOf(event, result), left = goal - n;
    return near(n / goal, left === 1 || n >= goal * CLOSE_SHARE, `${left} ${UNITS[event.type][left === 1 ? 0 : 1]} ${to}`, (old.top ?? 0) / goal);
  }
  const target = event.boss || result.place === 2 ? 1 : 2, gap = Math.max(0, result.behind?.[target - 1] ?? 0), metres = Math.max(1, Math.round(gap));
  const share = shareOf(result.dist, gap), who = event.boss ? BOSSES[event.boss].name : `nummer ${target}`;
  const text = metres > FAR_METRES ? `du kom ${Math.floor(share * 100)} % av veien` : `${metres} meter bak ${who}`;
  return near(share, metres <= CLOSE_METRES, text, target === 1 && old.stars !== 3 ? old.top : 0); // top er målt mot vinneren, og har man vunnet før, var det beste forsøket helt framme
}

const coinPart = (result) => ({ label: 'Mynter', n: count(result.score, COIN_CAP) });

// Gjør opp et løp: ny fremgang og det resultatskjermen viser. profile røres ikke. Et løp som ble avbrutt, teller ikke.
// Med medspiller er result det beste av de to (teamResult), og own er spillerens eget, som gir poengene for mynter.
// stars: stjernene i dette løpet, before: de man hadde fra før. bestTime: tiden slo en tidligere tid på samme løp.
// near: hvor nær den neste stjernen det var (nearMiss).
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

  const reach = reachOf(event, result);
  const faster = isTime(result.time) && !(old.best <= result.time);
  const record = {
    ...old, stars: Math.max(stars, old.stars), tries: old.tries + 1,
    ...(faster && { best: result.time }),
    ...(reach > 0 && { top: Math.max(reach, old.top ?? 0) }),
    ...(beaten && cleanLevel(lvl) === HARD && { crown: true }),
  };
  const chapter = chapterOf(event.id), after = { ...events, [event.id]: record };
  const rewards = [];
  if (firstWin) rewards.push({ kind: 'truck', id: TRUCKS[BOSSES[event.boss].truck].id });
  if (chapterStars(chapter, events) < SKIN_STARS && chapterStars(chapter, after) >= SKIN_STARS) rewards.push({ kind: 'skin', id: chapter.skin });
  return {
    profile: { ...profile, earned: count(profile.earned) + points, events: after },
    stars, before: old.stars, points, parts, cleared: isCleared(event, record), firstWin, bestTime: faster && 'best' in old, near: nearMiss(event, lvl, result, old), rewards,
  };
}

// To som spiller sammen, får det beste av de to resultatene. Tiden er bare med når en av dem vant.
export function teamResult(results) {
  const best = results.reduce((a, b) => (b.place < a.place ? b : a)), most = (key) => Math.max(...results.map((r) => count(r[key])));
  return { ...best, score: most('score'), ...('wrecks' in best && { wrecks: most('wrecks'), style: most('style') }), time: best.place === 1 ? best.time : null };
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
const see = (profile, what) => ({ ...profile, seen: [...(profile.seen ?? []), what] });
export const seePrize = (profile, prize) => see(profile, prizeKey(prize));

// Finalen vises én gang for hver figur, når alle bossene er slått.
const FINALE = 'finale';
export const finaleDue = (profile) => CHAPTERS.every((c) => hasBeaten(profile, c.events.at(-1).boss)) && !profile.seen?.includes(FINALE);
export const seeFinale = (profile) => see(profile, FINALE);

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
