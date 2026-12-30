import { test, expect } from '@playwright/test';
import { open } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';
import { COLORS, FLAMES, SKINS } from '../src/sim/looks.js';
import { TRUCKS } from '../src/sim/trucks.js';

// Kampanjeskjermene (src/campaignscreen.js) med faste visninger, uten reglene og lagringen. Med SHOTS=mappe tas det bilder.
const SHOTS = process.env.SHOTS;
const SIZES = [[667, 375], [844, 390], [1024, 768], [768, 1024], [1440, 900]];

const card = (n, type, typeName, name, seed, over = {}) => ({ id: `fjord-${n}`, type, typeName, name, seed, laps: 2, stars: 0, maxStars: 3, open: false, next: false, ...over });
const CHAPTER = {
  screen: 'chapter', name: 'Fjorden', points: 240, stars: 5, maxStars: 12, note: null,
  cards: [
    card(1, 'race', 'Løp', 'Geitostrundkjøringa', 407, { stars: 3, open: true }),
    card(2, 'coins', 'Myntjakt', 'Fjordsløyfa', 55, { stars: 2, open: true }),
    card(3, 'race', 'Løp', 'Fjordraketten', 183, { open: true, next: true }),
    card(4, 'boss', 'Boss', 'Kaptein Makrell', 263, { truck: 6 }),
  ],
};
const EVENT = {
  screen: 'event', id: 'fjord-2', type: 'coins', typeName: 'Myntjakt', name: 'Fjordsløyfa', seed: 55, laps: 2, stars: 2, best: '1:23,4', lvl: 0, softer: true,
  goals: [{ stars: 1, text: 'Kom i mål', done: true }, { stars: 2, text: 'Ta 15 mynter', done: true }, { stars: 3, text: 'Ta 30 mynter', done: false }],
  truck: { model: 0, name: 'Glød' }, boss: null,
};
const BOSS_GOALS = [{ stars: 1, text: 'Kom i mål', done: true }, { stars: 3, text: 'Slå Kaptein Makrell', done: false }];
const BOSS_EVENT = {
  ...EVENT, id: 'fjord-4', type: 'boss', typeName: 'Boss', name: 'Kaptein Makrell', seed: 263, stars: 1, best: null, goals: BOSS_GOALS, truck: { model: 4, name: 'Rabalder' },
  boss: { name: 'Kaptein Makrell', truck: 6, intro: 'Jeg fikk en gang en fisk så stor som en buss! Nesten, i hvert fall.', trait: 'Søler tran på veien når han leder.', tip: 'Kjør ved siden av ham, ikke rett bak.' },
};
const RESULT = {
  screen: 'result', type: 'coins', title: 'Tre stjerner!', stars: 3, before: 1, softer: false, main: 'next', next: true, boss: null,
  goals: EVENT.goals.map((g) => ({ ...g, done: true })), points: 114, total: 354, parts: [{ label: 'Mynter', n: 34 }, { label: 'Nye stjerner', n: 80 }],
};
const LOST = {
  ...RESULT, type: 'boss', title: 'Så nær!', near: { share: 0.996, close: true, text: 'Bare 14 meter bak Kaptein Makrell', best: null, further: true }, stars: 1, before: 1, softer: true, main: 'retry', next: false, goals: BOSS_GOALS, points: 12, total: 366, parts: [{ label: 'Mynter', n: 12 }],
  boss: { name: 'Kaptein Makrell', truck: 6, says: 'For et løp! Du er velkommen tilbake når du vil. Jeg tar med vafler.', beaten: false },
};
const WON = {
  ...LOST, near: null, title: 'Du slo Kaptein Makrell!', stars: 3, softer: false, main: 'next', next: false, goals: BOSS_GOALS.map((g) => ({ ...g, done: true })), points: 210, total: 576,
  parts: [{ label: 'Mynter', n: 30 }, { label: 'Nye stjerner', n: 80 }, { label: 'Første seier', n: 100 }],
  boss: { ...LOST.boss, says: 'Du slo meg! Så fort har ingen kjørt siden makrellen min stakk av. Bravo!', beaten: true },
};
const REV = { figure: 'rev', name: 'Rev' }, UGLE = { figure: 'ugle', name: 'Ugle' };
const LOOK = { color: 'rosa', skin: 'tiger', flame: 'bla' };
// Med det som kom i etappe 2–4: figur, garasje, kjørehjelp og medspiller.
const FULL_CHAPTER = { ...CHAPTER, points: 1240, figure: REV, garage: { news: true } };
const FULL_EVENT = { ...EVENT, help: 1, offerHelp: false, truck: { model: 0, name: 'Glød', look: LOOK, slot: 0 }, mate: { on: false, device: 'Kontroller 2' } };
const MATE = { on: true, device: 'Kontroller 2', figure: UGLE, truck: { model: 5, name: 'Glefs', look: { color: 'turkis', skin: null, flame: null }, slot: 1 } };
const FULL_BOSS = { ...BOSS_EVENT, help: 0, offerHelp: true, truck: { model: 4, name: 'Rabalder', look: LOOK, slot: 0 }, mate: MATE, boss: { ...BOSS_EVENT.boss, truck: 10, look: null } };
const FIGURES = {
  screen: 'figures', first: false, note: null,
  list: [{ id: 'f2', ...UGLE, stars: 12, maxStars: 12, active: true }, { id: 'f1', ...REV, stars: 5, maxStars: 12, active: false }],
  free: [['bjorn', 'Bjørn'], ['gaupe', 'Gaupe'], ['elg', 'Elg'], ['sel', 'Sel']].map(([figure, name]) => ({ figure, name })),
};
const FIRST = { ...FIGURES, first: true, list: [], free: [REV, UGLE, ...FIGURES.free], note: 'Fremgangen blir ikke lagret her' };
const PRIZE = { screen: 'prize', kind: 'truck', title: 'Du vant en ny truck!', name: 'Makrellen', text: 'Trucken til Kaptein Makrell er din nå.', model: 10, look: null, slot: 0 };
const PRIZE_SKIN = { ...PRIZE, kind: 'skin', title: 'Du vant et nytt mønster!', name: 'Bølger', text: 'Du tok 10 stjerner i Fjorden.', model: 5, look: { color: 'turkis', skin: 'bolger', flame: null } };

// Garasjen med ekte trucker, farger, mønstre og flammer. 380 poeng er nok til noe, men ikke alt.
const POINTS = 380, PRICES = { color: 300, skin: 450, flame: 250 };
const WON_SKINS = { bolger: 'Fjorden', lovfall: 'Høstskogen', palmer: 'Stranda', sanddyner: 'Ørkenen', snokrystaller: 'Vinterfjellet', neon: 'Byen', lavasprekker: 'Vulkanen', stjernehimmel: 'Månen' };
const garage = (tab, over = {}) => {
  const look = { ...LOOK, flame: null, ...over.look };
  const [list, free] = { truck: [TRUCKS, 10], color: [COLORS, 5], skin: [SKINS, 0], flame: [FLAMES, 0] }[tab];
  const items = list.map(({ id, name }, i) => {
    const mine = i < free || look[tab] === id, on = tab === 'truck' ? i === 4 : look[tab] === id;
    if (tab === 'truck') return { id, name, model: i, state: on ? 'on' : mine ? 'owned' : 'locked', ...(!mine && { hint: 'Slå Kaptein Makrell' }) };
    const from = WON_SKINS[id], state = on ? 'on' : mine ? 'owned' : from ? 'locked' : PRICES[tab] <= POINTS ? 'buy' : 'poor';
    return { id, name, state, ...(['buy', 'poor'].includes(state) && { price: PRICES[tab] }), ...(state === 'locked' && { hint: `Ta 10 stjerner i ${from}` }), ...(list[i].colors && { swatch: list[i].colors }) };
  });
  if (tab !== 'truck') items.unshift({ id: null, name: 'Vanlig', state: look[tab] ? 'owned' : 'on' });
  return { screen: 'garage', from: 'chapter', tab, points: POINTS, model: 4, slot: 0, name: 'Rabalder', items, ...over, look };
};
const CLEARED = { ...FULL_CHAPTER, cleared: true, stars: 9, cards: CHAPTER.cards.map((c) => ({ ...c, open: true, next: c.id === 'fjord-3', stars: { 'fjord-2': 2, 'fjord-3': 1 }[c.id] ?? 3, ...(c.truck && { truck: 10 }) })) };
const TO_PRIZE = { ...WON, main: 'next', next: true, mainText: 'Se premien!', mate: { ...UGLE, points: 134 }, boss: { ...WON.boss, truck: 10, look: null } };
const CHOOSE = garage('truck', { from: 'event' });

// Verdenskartet i samme form som worldMap i sim/campaign.js. n: hvor mange som er åpne, og resten er låst.
const WORLDS = [['fjord', 'Fjorden', 'fjord', 'Kaptein Makrell', 10], ['host', 'Høstskogen', 'host', 'Elgar', 11], ['strand', 'Stranda', 'strand', 'Krabbe-Klara', 12], ['orken', 'Ørkenen', 'orken', 'Grusomme Gro', 13],
  ['vinter', 'Vinterfjellet', 'sno', 'Frost-Frida', 14], ['by', 'Byen', 'by', 'Betong-Berit', 15], ['vulkan', 'Vulkanen', 'vulkan', 'Drage-Dag', 16], ['mane', 'Månen', 'mane', 'Kaptein Komet', 17]];
const worldMap = (n, over = {}) => WORLDS.map(([id, name, biome, boss, model], i) => {
  const cleared = i < n - 1;
  return { id, name, biome, stars: cleared ? 12 - (i % 3) : 0, maxStars: 12, open: i < n, cleared, crown: cleared && i % 3 === 1, next: i === n - 1, boss: { name: boss, model, beaten: cleared }, ...over };
});
const MAP = { screen: 'map', worlds: worldMap(5), figure: REV, points: 1240, garage: { news: true } };
const HOST = { id: 'host', name: 'Høstskogen', biome: 'host' };
const named = (id, names) => names.map((name, i) => ({ id: `${id}-${i + 1}`, name }));
// Et kapittel per verden, med det lengste banenavnet og oppdraget i hver.
const chapterOf = (id, name, seeds, mission, names, boss, over = {}) => ({
  ...FULL_CHAPTER, name, map: true, stars: 5,
  cards: named(id, names).map((c, i) => card(1, ...[['race', 'Løp'], mission, ['race', 'Løp'], ['boss', 'Boss']][i], c.name, seeds[i], { id: c.id, laps: 3, open: i < 3, stars: [3, 2, 0, 0][i], next: i === 2, ...(i === 3 && { truck: boss, look: null }) })),
  ...over,
});
const BLOCKED = { screen: 'blocked', text: 'Kampanjen er spilt i en nyere utgave av spillet. Oppdater spillet for å fortsette.' };
const VIEWS = {
  kapittel: CHAPTER,
  'kapittel-boss': { ...CHAPTER, points: 1240, stars: 9, note: 'Fremgangen blir ikke lagret her', cards: CHAPTER.cards.map((c) => ({ ...c, open: true, stars: c.type === 'boss' ? 0 : 3, next: c.type === 'boss' })) },
  lopskort: EVENT,
  lopskort_vanlig: { ...EVENT, id: 'fjord-1', type: 'race', typeName: 'Løp', name: 'Geitostrundkjøringa', seed: 407, stars: 0, best: null, softer: false, goals: ['Kom i mål', 'Bli nummer 2', 'Bli nummer 1'].map((text, i) => ({ stars: i + 1, text, done: false })) },
  'lopskort-boss': BOSS_EVENT,
  resultat: RESULT,
  'resultat-tap': LOST,
  'resultat-seier': WON,
  sperret: BLOCKED,
  figurvalg: FIGURES,
  'figurvalg-forste': FIRST,
  'kapittel-full': FULL_CHAPTER,
  'lopskort-full': FULL_EVENT,
  'lopskort-medspiller': { ...FULL_EVENT, id: 'fjord-1', name: 'Geitostrundkjøringa', mate: { ...MATE, figure: null } },
  'lopskort-boss-full': FULL_BOSS,
  'lopskort-boss-alene': { ...FULL_BOSS, id: 'fjord-5', offerHelp: false, mate: null },
  'resultat-medspiller': TO_PRIZE,
  'kapittel-klart': CLEARED,
  'kapittel-alt-klart': { ...CLEARED, stars: 12, garage: { news: false }, cards: CLEARED.cards.map((c) => ({ ...c, stars: 3 })) },
  premie: PRIZE,
  'premie-monster': PRIZE_SKIN,
  'velg-truck': CHOOSE,
  'garasje-truck': garage('truck'),
  'garasje-farge': garage('color', { confirm: 'turkis' }),
  'garasje-monster': garage('skin'),
  'garasje-flamme': garage('flame'),
  'kart-start': { ...MAP, worlds: worldMap(1), points: 0, garage: { news: false }, note: 'Fremgangen blir ikke lagret her' },
  kart: MAP,
  'kart-ferdig': { ...MAP, worlds: worldMap(9).map((w) => ({ ...w, crown: true })), figure: UGLE, points: 6120, garage: { news: false } },
  'kapittel-host': chapterOf('host', 'Høstskogen', [4, 188, 452, 204], ['wrecks', 'Vrakfest'], ['Gresskarrundkjøringa', 'Gummistøvelhoppeslottet', 'Løvhauglynet', 'Elgar'], 11),
  'kapittel-strand': chapterOf('strand', 'Stranda', [354, 146, 58, 210], ['time', 'Mot klokka'], ['Solkremringen', 'Krabbelynet', 'Badeballbrua', 'Krabbe-Klara'], 12),
  'kapittel-orken': chapterOf('orken', 'Ørkenen', [232, 376, 8, 216], ['style', 'Stilshow'], ['Sandkasseringen', 'Solstikkgyngestolen', 'Kamelekspressen', 'Grusomme Gro'], 13),
  'kapittel-vinter': chapterOf('vinter', 'Vinterfjellet', [33, 161, 65, 185], ['coins', 'Myntjakt'], ['Skiførebrua', 'Skiførelabyrinten', 'Israketten', 'Frost-Frida'], 14),
  'kapittel-by': chapterOf('by', 'Byen', [470, 62, 190, 350], ['wrecks', 'Vrakfest'], ['Rushtidkarusellen', 'Rushtidhoppeslottet', 'Lyskryssåttetallet', 'Betong-Berit'], 15),
  'kapittel-vulkan': chapterOf('vulkan', 'Vulkanen', [323, 51, 3, 155], ['time', 'Mot klokka'], ['Dragekarusellen', 'Chililynet', 'Grillmathoppeslottet', 'Drage-Dag'], 16),
  'kapittel-mane': chapterOf('mane', 'Månen', [109, 221, 101, 125], ['style', 'Stilshow'], ['Romskipkarusellen', 'Marsboerhoppeslottet', 'Kraterflyet', 'Kaptein Komet'], 17),
  'kapittel-neste': { ...CLEARED, map: true, nextWorld: HOST },
  'kapittel-neste-lang': chapterOf('orken', 'Ørkenen', [232, 376, 8, 216], ['style', 'Stilshow'], ['Sandkasseringen', 'Solstikkgyngestolen', 'Kamelekspressen', 'Grusomme Gro'], 13, { cleared: true, nextWorld: { id: 'vinter', name: 'Vinterfjellet', biome: 'sno' } }),
  'kapittel-siste': chapterOf('mane', 'Månen', [109, 221, 101, 125], ['style', 'Stilshow'], ['Romskipkarusellen', 'Marsboerhoppeslottet', 'Kraterflyet', 'Kaptein Komet'], 17, { cleared: true, nextWorld: null }),
  'lopskort-vrak': { ...FULL_EVENT, id: 'host-2', type: 'wrecks', typeName: 'Vrakfest', name: 'Gummistøvelhoppeslottet', seed: 188, best: null, goals: ['Kom i mål', 'Knus 3 vrak', 'Knus 6 vrak'].map((text, i) => ({ stars: i + 1, text, done: i < 1 })) },
  'lopskort-klokka': { ...FULL_EVENT, id: 'strand-2', type: 'time', typeName: 'Mot klokka', name: 'Krabbelynet', seed: 146, best: '1:51,3', goals: ['Kom i mål', 'Kjør på 1:48', 'Kjør på 1:31'].map((text, i) => ({ stars: i + 1, text, done: i < 1 })) },
  'lopskort-stil': { ...FULL_EVENT, id: 'orken-2', type: 'style', typeName: 'Stilshow', name: 'Solstikkgyngestolen', seed: 376, best: null, goals: ['Kom i mål', 'Få 200 stilpoeng', 'Få 500 stilpoeng'].map((text, i) => ({ stars: i + 1, text, done: i < 1 })) },
  'lopskort-gro': { ...FULL_BOSS, id: 'orken-4', name: 'Grusomme Gro', seed: 216, laps: 3, goals: [BOSS_GOALS[0], { stars: 3, text: 'Slå Grusomme Gro', done: false }], boss: { name: 'Grusomme Gro', truck: 13, look: null, intro: 'Små dyr får kjøre foran. Du får ikke det!', trait: 'Legger miner på veien når hun leder.', tip: 'Hopp over minene, eller kjør rundt dem.' } },
  'resultat-vrak': { ...RESULT, id: 'host-2', type: 'wrecks', biome: 'host', achieved: '7 vrak', goals: ['Kom i mål', 'Knus 3 vrak', 'Knus 6 vrak'].map((text, i) => ({ stars: i + 1, text, done: true })) },
  'resultat-klokka': { ...RESULT, id: 'strand-2', type: 'time', biome: 'strand', achieved: '1:39,2', near: { share: 0.92, close: false, text: '8,2 sekunder fra tre stjerner', best: null, further: true }, stars: 2, before: 1, goals: ['Kom i mål', 'Kjør på 1:48', 'Kjør på 1:31'].map((text, i) => ({ stars: i + 1, text, done: i < 2 })) },
  'resultat-videre': { ...WON, biome: 'fjord', nextWorld: HOST, boss: { ...WON.boss, truck: 10, look: null } },
  'resultat-tap-langt': { ...LOST, title: 'Bra kjørt!', near: { share: 0.574, close: false, text: 'Du kom 57 % av veien', best: 0.857, further: false } },
  'resultat-tap-kort': { ...LOST, title: 'Bra kjørt!', near: { share: 0.05, close: false, text: 'Du kom 5 % av veien', best: 0.09, further: false } },
  'resultat-tap-apen': { ...LOST, biome: 'fjord', nextWorld: HOST, boss: { ...LOST.boss, truck: 10, look: null } },
  'resultat-tap-videre': { ...LOST, main: 'world', biome: 'fjord', nextWorld: HOST, boss: { ...LOST.boss, truck: 10, look: null } },
  'premie-host': { ...PRIZE, name: 'Geviret', text: 'Trucken til Elgar er din nå.', model: 11, biome: 'host' },
  finale: { screen: 'finale', worlds: worldMap(9), figure: REV },
};

// Lager skjermen i siden. Kallene til act havner i window.__calls.
// settle: ms uten trykk etter et skjermbytte (0, så testene kan trykke med en gang; undefined gir spillets egen verdi).
const mount = (page, settle = 0) => page.evaluate(async (settle) => {
  const { CampaignScreen } = await import('/src/campaignscreen.js');
  window.__calls = [];
  const act = Object.fromEntries(['open', 'start', 'lvl', 'help', 'truck', 'trucks', 'mate', 'mateFigure', 'back', 'next', 'retry', 'chapter', 'close', 'figures', 'pick', 'create', 'garage', 'tab', 'item', 'drive', 'map'].map((k) => [k, (...args) => window.__calls.push([k, ...args])]));
  // Spillets egen kampanje lytter på det første elementet, så skjermen her får et nytt.
  const el = document.querySelector('#campaign').cloneNode();
  document.querySelector('#campaign').replaceWith(el);
  window.__screen = new CampaignScreen(el, act, settle ?? undefined);
}, settle);
const render = (page, view) => page.evaluate((view) => window.__screen.render(view), view);
const nav = (page, dx, dy, confirm = false, back = false) => page.evaluate(([dx, dy, confirm, back]) => window.__screen.nav({ dx, dy }, confirm, back), [dx, dy, confirm, back]);
const calls = (page) => page.evaluate(() => window.__calls.splice(0));
const at = (page) => page.locator('#campaign .at');

test.beforeEach(async ({ page }) => {
  page.__errors = [];
  page.on('pageerror', (e) => page.__errors.push(e.message));
});
test.afterEach(async ({ page }) => { expect(page.__errors, 'ingen JavaScript-feil').toEqual([]); });

test.describe('Innhold og valg', () => {
  test.beforeEach(async ({ page }) => { await open(page); await mount(page); });

  test('kapitlet viser fire kort, og låste kort kan ikke åpnes', async ({ page }) => {
    await expect(page.locator('#campaign')).toBeHidden();
    await render(page, CHAPTER);
    expect(await page.evaluate(() => window.__screen.open)).toBe(true);
    await expect(page.locator('#campaign h1')).toHaveText('Fjorden');
    await expect(page.locator('#campaign .sum')).toHaveText('5/12240 poeng');
    await expect(page.locator('#campaign .card')).toHaveCount(4);
    await expect(page.locator('#campaign .card.next')).toContainText('Fjordraketten');
    await expect(page.locator('[data-id="fjord-1"] .star.on')).toHaveCount(3);
    await expect(page.locator('[data-id="fjord-2"] .star.on')).toHaveCount(2);
    await page.locator('[data-id="fjord-2"]').click();
    expect(await calls(page)).toEqual([['open', 'fjord-2']]);

    const boss = page.locator('[data-id="fjord-4"]');
    await expect(boss).toBeDisabled();
    await boss.click({ force: true });
    await boss.locator('canvas').dispatchEvent('click');
    for (let i = 0; i < 5; i++) await nav(page, 1, 0);
    await expect(at(page)).toHaveAttribute('data-id', 'fjord-3');
    expect(await calls(page)).toEqual([]);

    await page.locator('[data-do="close"]').click();
    expect(await calls(page)).toEqual([['close']]);
    await render(page, null);
    await expect(page.locator('#campaign')).toBeHidden();
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([]);
  });

  test('bossen er det største kortet', async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await render(page, CHAPTER);
      const area = await page.locator('#campaign .card').evaluateAll((els) => els.map((e) => e.offsetWidth * e.offsetHeight));
      expect(area[3], `${width}x${height}`).toBeGreaterThan(Math.max(...area.slice(0, 3)) * 1.2);
    }
  });

  test('løpskortet viser målene og sender valgene videre', async ({ page }) => {
    await render(page, EVENT);
    await expect(page.locator('#campaign .goals li')).toHaveText(['Kom i mål', 'Ta 15 mynter', 'Ta 30 mynter']);
    await expect(page.locator('#campaign .goals li.done')).toHaveCount(2);
    await expect(page.locator('#campaign .softer')).toHaveText('Motstanderne tar det litt roligere nå.');
    await expect(page.locator('#campaign .best')).toHaveText('Beste tid 1:23,4');
    await expect(page.locator('#campaign .level .on')).toHaveText('Lett');
    await expect(page.locator('#campaign .truck strong')).toHaveText('Glød');
    await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
    await page.locator('#campaign').getByRole('button', { name: 'Forrige truck' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Neste truck' }).click();
    await page.locator('#campaign [data-do="start"]').click();
    await page.locator('#campaign [data-do="back"]').click();
    expect(await calls(page)).toEqual([['lvl', 2], ['truck', -1], ['truck', 1], ['start'], ['back']]);
  });

  test('bosskortet viser trucken, replikken, særtrekket og mottrekket', async ({ page }) => {
    await render(page, BOSS_EVENT);
    for (const text of [BOSS_EVENT.boss.intro, BOSS_EVENT.boss.trait, BOSS_EVENT.boss.tip]) await expect(page.locator('#campaign')).toContainText(text);
    await expect(page.locator('#campaign .boss [data-rig^="[6,1,"] canvas')).toBeVisible(); // bossen på plass 2, spilleren på plass 1
    await expect(page.locator('#campaign .truck [data-rig^="[4,0,"] canvas')).toBeVisible();
    await expect(page.locator('#campaign .boss .softer')).toHaveText('Tar det litt roligere nå');
    await expect(page.locator('#campaign .goals li')).toHaveText(['Kom i mål', 'Slå Kaptein Makrell']);
  });

  test('resultatet viser gamle og nye stjerner og teller opp poengene', async ({ page }) => {
    await render(page, RESULT);
    await expect(page.locator('#campaign .big .got')).toHaveCount(3);
    await expect(page.locator('#campaign .big .new')).toHaveCount(2);
    await expect(page.locator('#campaign .points strong')).toHaveText('+114', { timeout: 1500 });
    await expect(page.locator('#campaign .points li')).toHaveText(['Mynter +34', 'Nye stjerner +80']);
    await expect(page.locator('#campaign .total')).toHaveText('Du har 354 poeng');
    await expect(page.locator('#campaign .main')).toHaveText(/^Neste løp/);
    for (const id of ['next', 'retry', 'chapter']) await page.locator(`#campaign [data-do="${id}"]`).click();
    expect(await calls(page)).toEqual([['next'], ['retry'], ['chapter']]);
    // Færre stjerner enn sist: de gamle er der fortsatt, men svakt.
    await render(page, null);
    await render(page, { ...RESULT, stars: 1, before: 2 });
    await expect(page.locator('#campaign .big .had')).toHaveCount(1);
    await expect(page.locator('#campaign .big .new')).toHaveCount(0);
    await expect(page.locator('#campaign .confetti')).toBeHidden();
  });

  test('etter et tap mot bossen er «Prøv igjen» hovedknappen, og etter siste løp er det kartet', async ({ page }) => {
    await render(page, LOST);
    await expect(page.locator('#campaign blockquote')).toHaveText(LOST.boss.says);
    await expect(page.locator('#campaign [data-do="next"]')).toHaveCount(0);
    // Streken står rett over knappene, og der er det alltid et hull igjen fram til stjernen.
    const near = page.locator('#campaign .near');
    await expect(near).toContainText('Bare 14 meter bak Kaptein Makrell');
    await expect(near).toContainText('Ditt beste forsøk så langt!');
    await expect(near.locator('u')).toHaveCount(0);
    await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).forEach((a) => a.finish?.()));
    const [bar, fill] = await near.evaluate((el) => [...el.querySelectorAll('.bar, .bar i')].map((e) => e.getBoundingClientRect().width));
    expect(bar - fill).toBeGreaterThan(2);
    // Kom man lenger en annen gang, står det et merke der.
    await render(page, VIEWS['resultat-tap-langt']);
    await expect(near.locator('u')).toHaveText('Beste');
    await render(page, LOST);
    await nav(page, 0, 0, true);
    await render(page, null);
    await render(page, WON);
    await expect(page.locator('#campaign .near')).toBeHidden();
    await expect(page.locator('#campaign .confetti i').first()).toBeAttached();
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['retry'], ['chapter']]);
  });

  test('venter det en premie, er «Se premien!» det eneste å velge ved siden av «Hjem»', async ({ page }) => {
    await render(page, TO_PRIZE);
    await expect(page.locator('#campaign .actions button')).toHaveText([/^Se premien!/]);
    await expect(page.locator('#campaign .mate')).toHaveText('Ugle +134');
    await nav(page, 0, 0, true);
    await page.locator('#campaign').getByRole('button', { name: 'Hjem' }).click();
    expect(await calls(page)).toEqual([['next'], ['close']]);
    await render(page, null);
    await render(page, { ...LOST, mainText: 'Prøv igjen' });
    await expect(page.locator('#campaign .actions button')).toHaveText(['Alle løpene', /^Prøv igjen/]);
  });

  test('premien viser trucken, og kan tas i bruk med en gang', async ({ page }) => {
    await render(page, PRIZE);
    await expect(page.locator('#campaign h1')).toHaveText(PRIZE.title);
    await expect(page.locator('#campaign .message')).toHaveText(`${PRIZE.name}${PRIZE.text}`);
    await expect(page.locator('#campaign [data-rig^="[10,"] canvas')).toBeVisible();
    await expect(page.locator('#campaign .confetti i').first()).toBeAttached();
    await nav(page, 0, 0, true);
    await page.locator('#campaign').getByRole('button', { name: 'Kjør den nå' }).click();
    await render(page, PRIZE_SKIN);
    await page.locator('#campaign').getByRole('button', { name: 'Bruk det nå' }).click();
    expect(await calls(page)).toEqual([['next'], ['drive'], ['drive']]);
  });

  test('figurene står alltid på samme sted, enten de er i bruk eller ikke', async ({ page }) => {
    const names = ['Rev', 'Ugle', 'Bjørn', 'Gaupe', 'Elg', 'Sel'];
    await render(page, FIRST);
    await expect(page.locator('#campaign h1')).toHaveText('Hvem er du?');
    await expect(page.locator('#campaign .figure b')).toHaveText(names);
    await expect(page.locator('#campaign .note')).toHaveText(FIRST.note);
    await nav(page, 0, 0, true);
    await render(page, FIGURES);
    await expect(page.locator('#campaign h1')).toHaveText('Hvem skal kjøre?');
    await expect(page.locator('#campaign .figure b')).toHaveText(names);
    await expect(page.locator('#campaign .figure span')).toHaveText(['5/12', '12/12', 'Ny', 'Ny', 'Ny', 'Ny']);
    await render(page, null);
    await render(page, FIGURES);
    await nav(page, 0, 0, true); // markøren starter på den som spiller nå
    await page.locator('#campaign .figure', { hasText: 'Rev' }).click();
    await page.locator('#campaign .figure', { hasText: 'Elg' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Hjem' }).click();
    expect(await calls(page)).toEqual([['create', 'rev'], ['pick', 'f2'], ['pick', 'f1'], ['create', 'elg'], ['close']]);
  });

  test('de seks figurene er tegnet hver for seg, og gjesten har hjelm', async ({ page }) => {
    const svgs = await page.evaluate(async () => {
      const { figureSvg } = await import('/src/figures.js');
      return ['rev', 'ugle', 'bjorn', 'gaupe', 'elg', 'sel', undefined, 'constructor'].map(figureSvg);
    });
    expect(new Set(svgs).size).toBe(7); // ukjente figurer får hjelmen
    expect(svgs[7]).toBe(svgs[6]);
  });

  test('kapitlet har figuren og garasjen øverst, og er det klart, peker banneret hjem', async ({ page }) => {
    await render(page, FULL_CHAPTER);
    await page.locator('#campaign').getByRole('button', { name: 'Rev. Bytt figur' }).click();
    await page.locator('#campaign').getByRole('button', { name: /^Garasjen/ }).click();
    await expect(page.locator('#campaign .news')).toBeVisible();
    await expect(page.locator('#campaign .cleared')).toBeHidden();
    expect(await calls(page)).toEqual([['figures'], ['garage']]);

    await render(page, CLEARED);
    await expect(page.locator('#campaign .cleared p')).toHaveText('Du har klart Fjorden!Flere steder kommer snart');
    await expect(page.locator('#campaign .go')).toHaveCount(1); // det mangler stjerner
    await render(page, null);
    await render(page, CLEARED);
    await nav(page, 0, 0, true);
    await page.locator('#campaign .cleared .shop').click();
    await page.locator('#campaign .head').getByRole('button', { name: 'Hjem' }).click();
    await page.locator('[data-id="fjord-2"]').click();
    expect(await calls(page)).toEqual([['close'], ['garage'], ['close'], ['open', 'fjord-2']]);
    await render(page, VIEWS['kapittel-alt-klart']);
    await expect(page.locator('#campaign .go')).toHaveCount(0);
  });

  test('løpskortet har kjørehjelp, medspiller og en vei til alle truckene', async ({ page }) => {
    await render(page, FULL_EVENT);
    await expect(page.locator('#campaign .help .on')).toHaveText('Litt');
    await page.locator('#campaign [data-do="help"][data-i="2"]').click();
    await page.locator('#campaign').getByRole('button', { name: 'Bli med Kontroller 2' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Velg truck' }).click();
    await page.locator('#campaign .truck .rig').click(); // trucken selv er også en knapp
    expect(await calls(page)).toEqual([['help', 2], ['mate'], ['trucks'], ['trucks']]);

    await render(page, FULL_BOSS);
    await expect(page.locator('#campaign .help .offer')).toContainText('Prøv hjelp');
    await expect(page.locator('#campaign .mate')).toContainText('Ugle');
    await page.locator('#campaign').getByRole('button', { name: 'Medspiller: Ugle. Bytt figur' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Ta ut medspilleren' }).click();
    expect(await calls(page)).toEqual([['mateFigure'], ['mate']]);
    await render(page, { ...FULL_BOSS, mate: { ...MATE, figure: null } });
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await render(page, { ...FULL_BOSS, mate: null });
    await expect(page.locator('#campaign .mate')).toBeHidden();
  });

  test('en lagring fra en nyere utgave gir bare «Hjem»', async ({ page }) => {
    await render(page, BLOCKED);
    await expect(page.locator('#campaign')).toContainText(BLOCKED.text);
    await expect(page.locator('#campaign button')).toHaveCount(1);
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['close']]);
  });

  test('tekst fra visningen blir aldri til HTML', async ({ page }) => {
    await render(page, { ...EVENT, name: '<img src=x>', truck: { model: 0, name: '<b>x</b>' } });
    await expect(page.locator('#campaign h1')).toHaveText('<img src=x>');
    await expect(page.locator('#campaign img')).toHaveCount(0);
  });

  test('uten bevegelse står stjernene og poengene der med en gang', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const now = await page.evaluate((view) => {
      window.__screen.render(view);
      return [document.querySelector('#campaign .points strong').textContent, document.querySelector('#campaign').getAnimations({ subtree: true }).length];
    }, RESULT);
    expect(now).toEqual(['+114', 0]);
    await expect(page.locator('#campaign .confetti')).toBeHidden();
  });

  test('knappen «Kampanje» i oppsettet kaller act.campaign', async ({ page }) => {
    const n = await page.evaluate(async () => {
      const { Menu } = await import('/src/menu.js');
      const el = document.querySelector('#menu').cloneNode(true);
      let n = 0;
      const menu = new Menu(el, { campaign: () => { n++; } });
      menu.view = {};
      el.querySelector('[data-do="campaign"] kbd').click();
      return n;
    });
    expect(n).toBe(1);
  });
});

test.describe('Verdenskartet', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 844, height: 390 }); await open(page); await mount(page); });
  const id = (page) => at(page).getAttribute('data-id');

  test('åtte verdener med stjerner og bosser, og markøren starter på den neste', async ({ page }) => {
    await render(page, MAP);
    await expect(page.locator('#campaign h1')).toHaveText('Kartet');
    await expect(page.locator('#campaign .sum')).toHaveText('45/961240 poeng'); // summen av alle verdenene
    await expect(page.locator('#campaign .plate b')).toHaveText(WORLDS.map(([, name]) => name));
    await expect(page.locator('#campaign .world:not(.locked) .plate i')).toHaveText(['12/12', '11/12', '10/12', '12/12', '0/12']);
    await expect(page.locator('#campaign .guard.beaten')).toHaveCount(4); // resten er skygger
    await expect(page.locator('#campaign .crown')).toHaveCount(1);
    await expect(page.locator('#campaign .next')).toHaveAttribute('data-id', 'vinter');
    await expect(page.locator('#campaign .next .go')).toHaveText('Kjør!');
    await expect(page.locator('#campaign .here .face')).toBeVisible();
    await nav(page, 0, 0, true);
    await page.locator('[data-id="strand"]').click();
    expect(await calls(page)).toEqual([['chapter', 'vinter'], ['chapter', 'strand']]);
    await page.locator('#campaign').getByRole('button', { name: 'Hjem' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Rev. Bytt figur' }).click();
    await page.locator('#campaign').getByRole('button', { name: /^Garasjen/ }).click();
    expect(await calls(page)).toEqual([['close'], ['figures'], ['garage']]);
  });

  test('en låst verden kan ikke åpnes, men sier hva som må til, både med pekefinger og piler', async ({ page }) => {
    await render(page, VIEWS['kart-start']);
    await expect(page.locator('#campaign .why:visible')).toHaveCount(0);
    await page.locator('[data-id="host"]').click();
    await expect(page.locator('#campaign .why:visible')).toHaveText('Slå Kaptein Makrell først');
    await expect(page.locator('[data-id="host"]')).toHaveAccessibleName('Høstskogen. Låst. Slå Kaptein Makrell først');
    await nav(page, 1, 0);
    expect(await id(page)).toBe('strand');
    await expect(page.locator('#campaign .why:visible')).toHaveText('Slå Elgar først');
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([]);
    await nav(page, -1, 0);
    await nav(page, -1, 0);
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['chapter', 'fjord']]);
  });

  test('er alt klart, står figuren på månen, uten «Kjør!»', async ({ page }) => {
    await render(page, VIEWS['kart-ferdig']);
    await expect(page.locator('#campaign .crown')).toHaveCount(8);
    await expect(page.locator('#campaign .go')).toHaveCount(0);
    expect(await id(page)).toBe('mane');
  });

  test('veien går gjennom verdenene i rekkefølge, liggende og stående', async ({ page }) => {
    const order = async () => page.locator('#campaign .world').evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top)]; }));
    for (const [width, height, columns] of [[844, 390, 4], [768, 1024, 2]]) {
      await page.setViewportSize({ width, height });
      await render(page, MAP);
      const got = await order();
      got.slice(1).forEach(([x, y], i) => {
        const [x0, y0] = got[i], turn = (i + 1) % columns === 0; // opp en rad i enden, ellers rett bortover, annenhver vei
        expect(turn ? [x, y < y0] : [Math.sign(x - x0), y], `${i + 2}. verden i ${width}x${height}`).toEqual(turn ? [x0, true] : [Math.floor(i / columns) % 2 ? -1 : 1, y0]);
      });
      await expect(page.locator('#campaign .road:visible')).toHaveCount(1);
      await expect(page.locator('#campaign .road:visible .dash:not(.off)')).toHaveCount(5); // så langt er den åpen
    }
  });

  test('fra kapitlet går «Kart» tilbake, og oppdragene har egne bilder', async ({ page }) => {
    await render(page, VIEWS['kapittel-host']);
    await expect(page.locator('#campaign h1')).toHaveText('Høstskogen');
    await expect(page.locator('#campaign .badge.t-wrecks .icon')).toBeVisible();
    await page.locator('#campaign').getByRole('button', { name: 'Kart' }).click();
    expect(await calls(page)).toEqual([['map']]);
    await expect(page.locator('#campaign').getByRole('button', { name: 'Hjem' })).toHaveCount(0);
    const shapes = await page.evaluate(async (views) => {
      const out = [];
      for (const v of views) { window.__screen.render(v); out.push(document.querySelector('#campaign .badge :is(svg, i)').outerHTML); }
      return out;
    }, ['lopskort-vrak', 'lopskort-klokka', 'lopskort-stil', 'lopskort', 'lopskort_vanlig'].map((n) => VIEWS[n]));
    expect(new Set(shapes).size).toBe(5);
  });

  test('når bossen er slått, er «Neste verden» det store valget, også etter premiene', async ({ page }) => {
    await render(page, VIEWS['kapittel-neste']);
    await expect(page.locator('#campaign .cleared p')).toHaveText('Du har klart Fjorden!Høstskogen er åpen nå');
    await expect(page.locator('#campaign .main')).toHaveText(/^Neste verdenHøstskogen/);
    await nav(page, 0, 0, true);
    await page.locator('#campaign .main').click();
    await page.locator('#campaign .cleared').getByRole('button', { name: 'Hjem' }).click();
    expect(await calls(page)).toEqual([['chapter', 'host'], ['chapter', 'host'], ['close']]);

    // Slås bossen igjen, er det ingen premie, og resultatet viser rett videre.
    await render(page, VIEWS['resultat-videre']);
    await expect(page.locator('#campaign .main')).toHaveText(/^Neste verden/);
    await nav(page, 0, 0, true);
    // Er den åpen etter tre tap, er «Prøv igjen» fortsatt først.
    await render(page, null);
    await render(page, VIEWS['resultat-tap-apen']);
    await expect(page.locator('#campaign .main')).toHaveText(/^Prøv igjen/);
    await page.locator('#campaign').getByRole('button', { name: /^Neste verden/ }).click();
    expect(await calls(page)).toEqual([['chapter', 'host'], ['chapter', 'host']]);
    // Er den ikke påbegynt (main: 'world'), er den hovedknappen også etter et tap.
    await render(page, null);
    await render(page, { ...VIEWS['resultat-tap-apen'], main: 'world' });
    await expect(page.locator('#campaign .main')).toHaveText(/^Neste verden/);
    await expect(page.locator('#campaign').getByRole('button', { name: 'Prøv igjen' })).toBeVisible();
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['chapter', 'host']]);
    // En premie går foran alt.
    await render(page, null);
    await render(page, { ...TO_PRIZE, nextWorld: HOST });
    await expect(page.locator('#campaign .actions button')).toHaveText([/^Se premien!/]);
  });

  test('neste kapittel er en ny skjerm, så et dobbelttrykk ikke starter et løp', async ({ page }) => {
    await mount(page, null);
    await render(page, VIEWS['kapittel-neste']);
    await page.waitForTimeout(400);
    const pressed = await page.evaluate((view) => {
      const s = window.__screen;
      s.nav({ dx: 0, dy: 0 }, true);
      s.render(view);
      s.nav({ dx: 0, dy: 0 }, true);
      return window.__calls.splice(0);
    }, VIEWS['kapittel-host']);
    expect(pressed).toEqual([['chapter', 'host']]);
    await expect(page.locator('#campaign .page')).toHaveClass(/\bb-host\b/);
    await expect(at(page)).toHaveAttribute('data-id', 'host-3');
  });

  test('etter den siste verdenen er «Hjem» det store valget', async ({ page }) => {
    await render(page, VIEWS['kapittel-siste']);
    await expect(page.locator('#campaign .cleared p')).toHaveText('Du har klart Månen!Alle verdenene er åpne');
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['close']]);
  });

  test('finalen har alle åtte bosstruckene på rad og veien til kartet', async ({ page }) => {
    await render(page, VIEWS.finale);
    await expect(page.locator('#campaign .parade b')).toHaveText(TRUCKS.slice(10).map((t) => t.name));
    await expect(page.locator('#campaign .message')).toContainText('Rev er mesteren!89 av 96 stjerner');
    await page.waitForFunction(() => !window.__screen.queue.length);
    await expect(page.locator('#campaign .parade canvas')).toHaveCount(8);
    await nav(page, 0, 0, true);
    await page.locator('#campaign').getByRole('button', { name: 'Hjem' }).click();
    expect(await calls(page)).toEqual([['map'], ['close']]);
  });

  test('resultatet viser det man klarte i oppdraget', async ({ page }) => {
    await render(page, VIEWS['resultat-vrak']);
    await expect(page.locator('#campaign .achieved')).toHaveText('7 vrak');
    await render(page, null);
    await render(page, RESULT);
    await expect(page.locator('#campaign .achieved')).toHaveCount(0);
  });
});

test.describe('Garasjen', () => {
  test.beforeEach(async ({ page }) => { await page.setViewportSize({ width: 844, height: 390 }); await open(page); await mount(page); });
  const info = (page) => page.locator('#campaign .info');
  const id = async (page) => (await at(page).getAttribute('data-id'));

  test('markøren starter på det som er i bruk, også når fanen byttes', async ({ page }) => {
    await render(page, garage('truck'));
    await expect(at(page)).toHaveAttribute('data-id', 'rabalder');
    await page.locator('#campaign .tabs button', { hasText: 'Farge' }).click();
    expect(await calls(page)).toEqual([['tab', 'color']]);
    await render(page, garage('color'));
    await expect(at(page)).toHaveAttribute('data-id', 'rosa'); // på det andre arket
    await expect(page.locator('#campaign .sheets span')).toHaveAccessibleName('Side 2 av 3');
    await render(page, garage('flame'));
    expect(await id(page)).toBe(''); // «Vanlig»
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['item', null]]);
  });

  test('bildet viser det markøren står på, uten at noe velges, og det står hva som mangler', async ({ page }) => {
    await render(page, garage('skin'));
    await expect(info(page)).toHaveText('TigerDu bruker den nå');
    const rig = () => page.locator('#campaign .show .rig').getAttribute('data-rig').then((v) => JSON.parse(v)[3].skin);
    expect(await rig()).toBe('tiger');
    await nav(page, 1, 0);
    expect(await rig()).toBe('prikker');
    await expect(info(page)).toHaveText('PrikkerDu mangler 70 poeng');
    await nav(page, 0, -1);
    await nav(page, -1, 0);
    await expect(info(page)).toContainText('Ta 10 stjerner i Fjorden');
    await nav(page, -1, 0);
    await expect(info(page)).toHaveText('VanligDen er din! Trykk for å bruke den');
    expect(await calls(page)).toEqual([]);
    await render(page, garage('truck'));
    await page.locator('#campaign [data-do="sheet"][data-d="1"]').click();
    await page.locator('#campaign .item', { hasText: 'Makrellen' }).click();
    await expect(page.locator('#campaign .show.secret')).toBeVisible(); // bare en skygge
    await expect(info(page)).toContainText('Slå Kaptein Makrell');
    expect(await calls(page)).toEqual([['item', 'makrellen']]);
  });

  test('et kjøp krever to trykk på samme sted, og et dobbelttrykk kjøper ikke', async ({ page }) => {
    await mount(page, null);
    await render(page, garage('flame'));
    await page.waitForTimeout(400);
    const tile = page.locator('#campaign .item[data-id="rosa"]');
    // Som i spillet: det første trykket gir en ny visning med en gang.
    const twice = await page.evaluate((view) => {
      const press = () => document.querySelector('#campaign .item[data-id="rosa"]').click();
      press();
      window.__screen.render(view);
      press();
      return window.__calls.splice(0);
    }, garage('flame', { confirm: 'rosa' }));
    expect(twice).toEqual([['item', 'rosa']]);
    await expect(tile).toHaveText('Kjøp for 250');
    await expect(info(page)).toContainText('Trykk en gang til');
    await expect(tile).toHaveClass(/\bat\b/);
    await page.waitForTimeout(400);
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['item', 'rosa']]);
  });

  test('piler ut av siden blar til neste ark på samme rad, og store piler gjør det samme', async ({ page }) => {
    await render(page, garage('truck', { from: 'event' }));
    await expect(page.locator('#campaign h1')).toHaveText('Velg truck');
    await expect(page.locator('#campaign .item')).toHaveCount(6);
    await nav(page, 1, 0);
    expect(await id(page)).toBe('glefs');
    await nav(page, 1, 0);
    expect(await id(page)).toBe('trehorn'); // nederst til venstre på ark to
    await nav(page, -1, 0);
    expect(await id(page)).toBe('glefs');
    await nav(page, 0, 1); // til knappene under
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['back']]); // «Ferdig»
    await page.locator('#campaign').getByRole('button', { name: 'Neste side' }).click();
    await expect(page.locator('#campaign .item b')).toHaveText(['Berserk', 'Sirene', 'Tøffe', 'Trehorn', 'Makrellen', 'Geviret']);
    await page.locator('#campaign').getByRole('button', { name: 'Neste side' }).click();
    await page.locator('#campaign').getByRole('button', { name: 'Neste side' }).click(); // rundt til det første
    await expect(page.locator('#campaign .item b').first()).toHaveText('Glød');
    expect(await calls(page)).toEqual([]);
    // Arket står når noe velges.
    await page.locator('#campaign').getByRole('button', { name: 'Neste side' }).click();
    const view = garage('truck', { from: 'event' });
    await render(page, { ...view, model: 7, items: view.items.map((i) => ({ ...i, state: i.id === 'sirene' ? 'on' : i.state === 'on' ? 'owned' : i.state })) });
    await expect(page.locator('#campaign .item.on')).toHaveText('Sirene');
    // På en stor skjerm er alle mønstrene framme samtidig, og truckene står på to ark.
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(page.locator('#campaign .item')).toHaveCount(9);
    await expect(page.locator('#campaign .sheets span')).toHaveAccessibleName('Side 1 av 2');
    await page.locator('#campaign').getByRole('button', { name: 'Neste side' }).click();
    await expect(page.locator('#campaign .item b')).toHaveText(TRUCKS.slice(9).map((t) => t.name));
    await render(page, garage('skin'));
    await expect(page.locator('#campaign .item')).toHaveCount(SKINS.length + 1);
    await expect(page.locator('#campaign .sheets')).toBeHidden();
    await expect(at(page)).toHaveCount(1);
  });

  // Portrettet er klippet til trucken, så bredden på lerretet i ruta er bredden på trucken. Mål: se rapporten fra etappe 2–4.
  test('trucken er stor på løpskortet, og flisene er store nok til å kjenne den igjen', async ({ page }) => {
    const widths = (selector) => page.locator(`#campaign ${selector} canvas`).evaluateAll((els) => els.map((c) => Math.round(Math.min(c.clientWidth, (c.clientHeight * c.width) / c.height))));
    const measured = {};
    for (const [width, height, own, duel, tile] of [[667, 375, 220, 125, 95], [844, 390, 240, 135, 95], [768, 1024, 420, 300, 130], [1440, 900, 600, 300, 180]]) {
      await page.setViewportSize({ width, height });
      const got = {};
      for (const [name, view, selector] of [['løpskort', FULL_EVENT, '.truck'], ['duell', FULL_BOSS, '.truck'], ['boss', FULL_BOSS, '.boss'], ['valgt', CHOOSE, '.show'], ['fliser', CHOOSE, '.items'], ['mønstre', garage('skin'), '.items']]) {
        await render(page, null);
        await render(page, view);
        await page.waitForFunction(() => !window.__screen.queue.length);
        got[name] = Math.min(...await widths(selector));
      }
      measured[`${width}x${height}`] = got;
      expect.soft(got.løpskort, `løpskort ${width}x${height}`).toBeGreaterThanOrEqual(own);
      expect.soft(Math.min(got.duell, got.boss), `duell ${width}x${height}`).toBeGreaterThanOrEqual(duel);
      expect.soft(Math.min(got.fliser, got.mønstre), `fliser ${width}x${height}`).toBeGreaterThanOrEqual(tile);
    }
    if (SHOTS) console.log(measured);
  });
});

test.describe('Markøren', () => {
  test.beforeEach(async ({ page }) => { await open(page); await mount(page); });

  test('hovedknappen er valgt først på hver skjerm, og ett trykk gir ett kall', async ({ page }) => {
    for (const [view, call] of [[CHAPTER, ['open', 'fjord-3']], [EVENT, ['start']], [BOSS_EVENT, ['start']], [RESULT, ['next']], [BLOCKED, ['close']]]) {
      await render(page, view);
      await expect(at(page)).toHaveCount(1);
      await nav(page, 0, 0, true);
      expect(await calls(page)).toEqual([call]);
    }
    await nav(page, 0, 0, false, true);
    expect(await calls(page)).toEqual([['back']]);
  });

  test('piler flytter til nærmeste knapp i retningen', async ({ page }) => {
    await render(page, CHAPTER);
    await nav(page, -1, 0);
    await expect(at(page)).toHaveAttribute('data-id', 'fjord-2');
    await nav(page, -1, 0);
    await nav(page, 0, -1);
    await expect(at(page)).toHaveAttribute('data-do', 'close');
    await nav(page, 0, 1);
    await expect(at(page)).toHaveAttribute('data-id', 'fjord-1');

    await render(page, FULL_EVENT);
    for (const what of ['mate', 'help', 'lvl']) { // oppover langs høyre side
      await nav(page, 0, -1);
      await expect(at(page)).toHaveAttribute('data-do', what);
    }
    for (let i = 0; i < 3; i++) await nav(page, 0, 1);
    await expect(at(page)).toHaveAttribute('data-do', 'start');
    await nav(page, 0, 1); // ingenting under
    await expect(at(page)).toHaveAttribute('data-do', 'start');
    expect(await calls(page)).toEqual([]);
  });

  test('markøren når alle knappene i alle størrelser', async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      for (const [name, view] of Object.entries(VIEWS)) {
        await render(page, null);
        await render(page, view);
        await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).forEach((a) => a.cancel()));
        const missing = await page.evaluate(() => {
          const s = window.__screen, seen = new Set([s.at]), queue = [[s.at, s.sheet?.now]];
          while (queue.length) {
            const [from, sheet] = queue.shift();
            for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (s.sheet) { s.sheet.now = sheet; s.paint(s.view); } // arket knappen ligger på
              s.mark(from);
              s.nav({ dx, dy });
              if (!seen.has(s.at)) { seen.add(s.at); queue.push([s.at, s.sheet?.now]); }
            }
          }
          return s.items.map(({ dataset: d }) => `${d.do} ${d.id ?? d.i ?? d.d ?? ''}`).filter((key) => !seen.has(key));
        });
        expect(missing, `${name} ${width}x${height}`).toEqual([]);
      }
    }
  });

  test('markøren blir stående når valget endres', async ({ page }) => {
    await render(page, EVENT);
    await nav(page, -1, 0); // fra START til trucken
    await expect(at(page)).toHaveAccessibleName('Neste truck');
    await nav(page, 0, 0, true);
    await render(page, { ...EVENT, truck: { model: 1, name: 'Storm' } });
    await expect(at(page)).toHaveAccessibleName('Neste truck');
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['truck', 1], ['truck', 1]]);
  });

  test('et klikk på nivå eller truck setter markøren på START, så Enter starter løpet', async ({ page }) => {
    await render(page, EVENT);
    for (const pick of ['[data-do="lvl"][data-i="2"]', '[data-do="truck"][data-d="1"]']) {
      await page.locator(`#campaign ${pick}`).click();
      await expect(at(page)).toHaveAttribute('data-do', 'start');
    }
  });

  test('et dobbelttrykk treffer ikke skjermen som kommer etterpå', async ({ page }) => {
    await mount(page, null);
    const quick = (view, press) => page.evaluate(([view, press]) => {
      const s = window.__screen;
      s.render(null);
      s.render(view);
      if (press === 'klikk') s.el.querySelector('.main').click();
      else s.nav({ dx: 0, dy: 0 }, press === 'ok', press === 'tilbake');
      return window.__calls.splice(0);
    }, [view, press]);
    for (const press of ['klikk', 'ok', 'tilbake']) expect(await quick(EVENT, press), press).toEqual([]);
    await page.waitForTimeout(400);
    await nav(page, 0, 0, true);
    expect(await calls(page)).toEqual([['start']]);
  });

  test('en knapp valgt med Tab gir ett trykk, og pilene tar over etterpå', async ({ page }) => {
    // Som i spillet: tastene som når vinduet, blir til nav().
    await page.evaluate(() => addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space') window.__screen.nav({ dx: 0, dy: 0 }, true, false);
      if (e.code === 'ArrowLeft') window.__screen.nav({ dx: -1, dy: 0 }, false, false);
    }));
    await render(page, RESULT);
    await page.keyboard.press('Enter');
    expect(await calls(page)).toEqual([['next']]);
    await page.locator('#campaign [data-do="retry"]').focus();
    await expect(at(page)).toHaveAttribute('data-do', 'retry');
    for (const key of ['Enter', 'Space']) {
      await page.keyboard.press(key);
      expect(await calls(page)).toEqual([['retry']]);
    }
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Enter');
    expect(await calls(page)).toEqual([['chapter']]);
    await page.locator('#campaign [data-do="next"]').click(); // musa tar ikke fokus
    await page.keyboard.press('Enter');
    expect(await calls(page)).toEqual([['next'], ['next']]);
  });

  test('samme visning rører ikke DOM-en, og et bytte rører bare sin del', async ({ page }) => {
    const changes = async (views) => page.evaluate(async (views) => {
      const seen = [];
      const watch = new MutationObserver((list) => seen.push(...list.map((m) => m.target.closest?.('.page > div')?.className)));
      watch.observe(document.querySelector('#campaign'), { subtree: true, childList: true, attributes: true, characterData: true });
      for (const v of views) window.__screen.render(v);
      await new Promise((r) => setTimeout(r));
      watch.disconnect();
      return [...new Set(seen)];
    }, views);
    for (const view of Object.values(VIEWS)) {
      await render(page, view);
      await page.waitForFunction(() => !window.__screen.queue.length); // portrettene er tegnet
      await page.waitForTimeout(view.screen === 'result' ? 900 : 0); // opptellingen er ferdig
      expect(await changes(Array(10).fill(view))).toEqual([]);
    }
    await render(page, EVENT);
    expect(await changes([{ ...EVENT, truck: { model: 1, name: 'Storm' } }])).toEqual(['truck']);
    await render(page, null);
    expect(await changes([null, null])).toEqual([]);
  });

  test('kart og portretter tas ikke fra oppsettskjermen', async ({ page }) => {
    const before = await page.evaluate(() => document.querySelectorAll('#menu canvas').length);
    const seed = Number(await page.locator('#menu .track[data-seed]').first().getAttribute('data-seed'));
    await render(page, { ...EVENT, seed });
    await expect(page.locator('#campaign canvas')).toHaveCount(2);
    expect(await page.locator('#menu canvas').count()).toBe(before);
  });
});

// Alt innenfor skjermen, ingen rulling, ingen avkortet tekst, store nok knapper, og ingenting som dekker noe annet.
const problems = (page) => page.evaluate(() => {
  const el = document.querySelector('#campaign'), pad = getComputedStyle(el), bad = [];
  const box = { left: parseFloat(pad.paddingLeft), top: parseFloat(pad.paddingTop), right: innerWidth - parseFloat(pad.paddingRight), bottom: innerHeight - parseFloat(pad.paddingBottom) };
  if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) bad.push(`ruller ${el.scrollWidth - el.clientWidth}x${el.scrollHeight - el.clientHeight}`);
  const name = (e) => `${e.tagName.toLowerCase()}.${e.className.baseVal ?? e.className} «${e.textContent.trim().slice(0, 24)}»`;
  const inside = (r, b) => r.left >= b.left - 1 && r.top >= b.top - 1 && r.right <= b.right + 1 && r.bottom <= b.bottom + 1;
  for (const e of el.querySelectorAll('.page > div:not(.confetti), button, li, dl div, blockquote, .map, .big')) {
    if (e.checkVisibility() && !inside(e.getBoundingClientRect(), box)) bad.push(`${name(e)} utenfor`);
  }
  for (const b of el.querySelectorAll('button')) {
    const r = b.getBoundingClientRect();
    if (r.width < 43.5 || r.height < 43.5) bad.push(`${name(b)} for liten ${r.width | 0}x${r.height | 0}`);
  }
  // Hver tekstbit skal ligge inne i alle boksene rundt seg: sidelengs i alle, og i høyden i plater og knapper (linjene er tette).
  const texts = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) {
    const node = texts.currentNode;
    if (!node.textContent.trim() || !node.parentElement.checkVisibility()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const r = range.getBoundingClientRect();
    if (parseFloat(getComputedStyle(node.parentElement).fontSize) < 10.9) bad.push(`${name(node.parentElement)} for liten skrift`);
    for (let p = node.parentElement; p !== el; p = p.parentElement) {
      if (p.matches('.go, .news, .boss em')) break; // disse lappene stikker ut med vilje
      const b = p.getBoundingClientRect(), tall = p.matches('button, blockquote, dl div, .goals, .points, .hero');
      if (getComputedStyle(p).display !== 'inline' && !inside(tall ? r : { left: r.left, right: r.right, top: b.top, bottom: b.bottom }, b)) { bad.push(`${name(node.parentElement)} stikker ut av ${name(p)}`); break; }
    }
  }
  // Det som ligger ved siden av hverandre, skal ikke overlappe. Premien ligger bak navnet sitt med vilje.
  for (const [parent, kids] of [['.page', ':scope > div:not(.confetti, .prize > .hero)'], ['.card', ':scope > *'], ['.hero', ':scope > *:not(.map, .rig)'], ['.speaker', ':scope > *'], ['.goals', ':scope > *'], ['.truck', ':scope > *'], ['.points', ':scope > *']]) {
    for (const p of el.querySelectorAll(parent)) {
      const list = [...p.querySelectorAll(kids)].filter((e) => e.checkVisibility());
      list.forEach((a, i) => list.slice(i + 1).forEach((b) => {
        const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
        if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) bad.push(`${name(a)} dekker ${name(b)}`);
      }));
    }
  }
  // Det er alltid en vei hjem eller tilbake: helt innenfor skjermen, og over konfettien.
  const out = [...el.querySelectorAll('.head [data-do="close"], .head :is([data-do="back"], [data-do="map"]), .blocked [data-do="close"]')].filter((b) => {
    const r = b.getBoundingClientRect();
    return inside(r, box) && b.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) && b.querySelector('svg');
  });
  if (out.length !== 1) bad.push(`${out.length} veier ut`);
  const over = (e) => Number(getComputedStyle(e).zIndex) || 0, paper = el.querySelector('.confetti');
  if (paper && [...el.querySelectorAll('.head, .actions')].some((e) => over(e) <= over(paper))) bad.push('konfettien ligger over knappene');
  return bad;
});

for (const app of [false, true]) {
  for (const [width, height] of SIZES) {
    test(`alt får plass ${app ? 'i appen' : 'på nett'} i ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      if (app) { await mockApp(page); await openApp(page); } else await open(page);
      await mount(page);
      await page.addStyleTag({ content: '#menu { display: none; }' }); // som når kampanjen er åpen i spillet
      // I appen: uten og med marger rundt hakk og hjemstrek, og med hintene som vises når en kontroller er koblet til.
      const margins = app && height < 500 ? ['', 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }'] : app && height > 700 ? ['', 'body.app { --st: 24px; --sb: 20px; }'] : [''];
      for (const [k, margin] of margins.entries()) {
        if (margin) await page.addStyleTag({ content: margin });
        for (const [name, view] of Object.entries(VIEWS)) {
          await render(page, null);
          await render(page, view);
          await page.waitForTimeout(SHOTS ? 1100 : 0);
          if (SHOTS) await page.screenshot({ path: `${SHOTS}/${app ? 'app' : 'nett'}-${width}x${height}-${name}${k ? '-hakk' : ''}.png` });
          await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).forEach((a) => a.cancel()));
          for (const pads of app ? [false, true] : [false]) {
            await page.evaluate((on) => document.body.classList.toggle('pads', on), pads);
            expect.soft(await problems(page), `${name}${k ? ' med hakk' : ''}${pads ? ' med kontroller' : ''}`).toEqual([]);
          }
          await page.evaluate(() => document.body.classList.remove('pads'));
        }
      }
    });
  }
}

// Et barn som slo bossen, fant ikke veien tilbake. Den som bare trykker på den store knappen, skal komme hele veien hjem.
test('fra bosseieren til oppsettet på en iPhone med hakk, bare med hovedknappen', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  await mockApp(page);
  await openApp(page);
  await page.addStyleTag({ content: 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; } #campaign:not(.hidden) ~ *, #menu:has(~ #campaign:not(.hidden)) { visibility: hidden; }' });
  await mount(page);
  let step = 0;
  const shot = async (name) => { if (SHOTS) { await page.waitForTimeout(1100); await page.screenshot({ path: `${SHOTS}/vei-${++step}-${name}.png` }); } };
  for (const [name, view, call] of [['resultat', TO_PRIZE, 'next'], ['premie', PRIZE, 'next'], ['premie-monster', PRIZE_SKIN, 'next'], ['kapittel', CLEARED, 'close']]) {
    await render(page, view);
    await shot(name);
    expect(await page.evaluate(() => { const c = document.querySelector('#campaign'); return c.scrollWidth - c.clientWidth; }), 'ruller ikke mens trucken kommer inn').toBe(0);
    await page.evaluate(() => document.querySelector('#campaign').getAnimations({ subtree: true }).forEach((a) => a.cancel()));
    expect(await problems(page), name).toEqual([]);
    await page.locator('#campaign .main').click();
    expect(await calls(page)).toEqual([[call]]);
  }
  await render(page, null);
  await expect(page.locator('#campaign')).toBeHidden();
  await expect(page.locator('#menu [data-do="campaign"]')).toBeVisible();
  await shot('oppsettet');
});

// Knappen i oppsettet skal synes, og ikke skyve bort noe eller dekke de andre knappene øverst.
for (const [width, height] of SIZES) {
  test(`«Kampanje» har plass i oppsettet i ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const check = async (text) => {
      const got = await page.evaluate(() => {
        const row = [...document.querySelectorAll('#menu .tools > *, #menu .bottom > *, #menu .nearby')].filter((e) => e.checkVisibility() && e.offsetWidth && e.id !== 'join');
        const over = [];
        row.forEach((a, i) => row.slice(i + 1).forEach((b) => {
          const x = a.getBoundingClientRect(), y = b.getBoundingClientRect();
          if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 1 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 1) over.push(`${a.textContent} dekker ${b.textContent}`);
        }));
        const r = document.querySelector('[data-do="campaign"]').getBoundingClientRect();
        return { over, inside: r.width > 0 && r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, who: document.querySelector('.who').getBoundingClientRect().top };
      });
      expect(got, text).toMatchObject({ over: [], inside: true });
      return got.who;
    };
    await open(page, { query: 'ai=4' });
    const who = await check('nett');
    if (height < 500) expect(who).toBeLessThanOrEqual(53); // som før knappen kom
    await mockApp(page);
    await openApp(page, 'ai=4');
    await page.evaluate(() => window.__game.advance(0.1));
    const app = await check('appen');
    if (height < 500 && width > 700) expect(app).toBeLessThanOrEqual(56);
    await page.addStyleTag({ content: 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }' });
    await page.evaluate(() => { window.__native('peer', 1, true); document.body.classList.add('pads'); window.__game.advance(0.1); });
    const pads = await check('appen med hakk, kontroller og en enhet til');
    if (height < 500 && width > 700) expect(pads).toBeLessThanOrEqual(56);
  });
}
