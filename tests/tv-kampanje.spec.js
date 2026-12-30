import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { advance, open } from './helpers.js';
import { BOSSES, CHAPTERS, FIGURES, TYPE_NAMES, worldMap } from '../src/sim/campaign.js';
import { biomeForSeed } from '../src/sim/biomes.js';

// Kampanjeskjermene på Apple TV (src/tv/campaignscreen.js), uten nettleser: markøren, valgene og det som sendes til SwiftUI.
const ROOT = path.resolve(import.meta.dirname, '..');
let screens, sent, calls, screen;

test.beforeAll(async () => {
  Object.assign(globalThis.__n ??= {}, { show: (part, json) => { sent = JSON.parse(json); }, image() {} }); // modulene holder på det første objektet
  globalThis.requestAnimationFrame = () => 0; // portrettene tegnes ikke her
  screens = await import('../src/tv/campaignscreen.js');
});
test.beforeEach(() => {
  calls = [];
  const act = new Proxy({}, { get: (_, what) => (...args) => calls.push([what, ...args]) });
  screen = new screens.TvCampaignScreen(act, 0);
});

const DIRS = { opp: [0, -1], ned: [0, 1], venstre: [-1, 0], høyre: [1, 0] };
const go = (...ways) => { for (const w of ways) screen.nav({ dx: DIRS[w][0], dy: DIRS[w][1] }, false, false); return sent.at; };
const press = () => { screen.nav({ dx: 0, dy: 0 }, true, false); return calls.at(-1); };

const REV = { figure: 'rev', name: 'Rev' };
const map = (n) => ({
  screen: 'map', figure: REV, points: 40, garage: { news: false }, note: null,
  worlds: worldMap({ events: {} }).map((w, i) => ({ ...w, open: i < n, next: i === n - 1, boss: { ...w.boss, beaten: i < n - 1 } })),
});
const card = (e, i, open, next) => ({ id: e.id, type: e.type, typeName: TYPE_NAMES[e.type], name: `Bane ${i}`, seed: e.seed, laps: e.laps, stars: 0, maxStars: 3, open, next, ...(e.boss && { truck: 10, look: null }) });
const chapter = (over = {}) => ({
  screen: 'chapter', name: 'Fjorden', points: 0, stars: 3, maxStars: 12, map: true, figure: REV, garage: { news: true }, cleared: false, nextWorld: null, note: null,
  cards: CHAPTERS[0].events.map((e, i) => card(e, i, i < 3, i === 1)), ...over,
});
const event = (over = {}) => ({
  screen: 'event', id: 'fjord-1', type: 'race', typeName: 'Løp', name: 'Bane', seed: 407, laps: 2, stars: 0, best: null, lvl: 1, softer: false, help: 0, offerHelp: false,
  goals: [{ stars: 1, text: 'Kom i mål', done: false }], truck: { model: 0, name: 'Glød', look: null, slot: 0 }, mate: { on: false, device: 'Kontroller 2' }, boss: null, ...over,
});
const MATE = { on: true, device: 'Kontroller 2', figure: { figure: 'ugle', name: 'Ugle' }, truck: { model: 5, name: 'Glefs', look: null, slot: 1 } };
const BOSS = { name: 'Kaptein Makrell', truck: 10, look: null, intro: 'Hei', trait: 'Søler tran', tip: 'Kjør ved siden av' };
const result = (over = {}) => ({
  screen: 'result', id: 'fjord-1', type: 'race', biome: 'fjord', title: 'I mål!', stars: 1, before: 0, points: 20, parts: [], total: 20, goals: [], achieved: null, near: null, softer: false, mate: null,
  nextWorld: null, main: 'next', next: true, boss: null, ...over,
});
const garage = (n, over = {}) => ({
  screen: 'garage', from: 'chapter', tab: 'color', points: 380, model: 0, slot: 0, look: null, name: 'Glød',
  items: Array.from({ length: n }, (_, i) => ({ id: i ? `f${i}` : null, name: `Farge ${i}`, state: i ? 'buy' : 'on', price: 300 })), ...over,
});
const FIGURE_VIEW = { screen: 'figures', first: false, note: null, list: [{ id: 'p1', ...REV, stars: 3, maxStars: 96, active: true }], free: FIGURES.filter((f) => f.id !== 'rev').map((f) => ({ figure: f.id, name: f.name })) };
const PRIZE = { screen: 'prize', kind: 'truck', title: 'Du vant en ny truck!', name: 'Makrellen', text: 'Den er din nå.', model: 10, look: null, slot: 0, biome: 'fjord' };
const VIEWS = {
  figurer: FIGURE_VIEW, kart: map(5), kapittel: chapter(), 'kapittel klart': chapter({ cleared: true, nextWorld: { id: 'host', name: 'Høstskogen', biome: 'host' } }), 'siste kapittel klart': chapter({ cleared: true }),
  løp: event(), 'løp med medspiller': event({ mate: MATE }), 'løp uten medspiller': event({ mate: null, help: null }), boss: event({ boss: BOSS, mate: MATE }), resultat: result(),
  'tap mot bossen': result({ boss: { ...BOSS, says: 'Ha!', beaten: false }, main: 'retry', next: false, nextWorld: { id: 'host', name: 'Høstskogen', biome: 'host' } }),
  premie: PRIZE, finale: { screen: 'finale', worlds: map(8).worlds, figure: REV }, garasje: garage(5), 'velg truck': garage(5, { from: 'event' }), 'garasje med to ark': garage(14), sperret: { screen: 'blocked', text: 'Oppdater spillet.' },
};

for (const [name, view] of Object.entries(VIEWS)) {
  test(`alle knappene kan nås med piler: ${name}`, () => {
    screen.render(view);
    const { rows } = screen, all = rows.flat().map((b) => b.key), start = sent.at, seen = new Set([start]), queue = [start];
    expect(all).toContain(start);
    expect(new Set(all).size).toBe(all.length); // to knapper med samme nøkkel ville begge fått markøren
    while (queue.length) {
      const from = queue.shift();
      for (const [dx, dy] of Object.values(DIRS)) {
        const to = screens.step(rows, from, dx, dy);
        if (to && !seen.has(to)) { seen.add(to); queue.push(to); }
      }
    }
    expect([...seen].sort()).toEqual([...all].sort());
  });
}

test('kartet følger veien: høyre nederst, opp, og så mot venstre øverst', () => {
  screen.render(map(5));
  expect(sent.at).toBe('chapter vinter');
  expect(sent.road).toBe('vei-5');
  expect(go('venstre')).toBe('locked by');
  expect(press()).toBeUndefined(); // en låst verden sier bare hva som må til
  expect(sent.worlds[5].why).toBe(`Slå ${BOSSES.frida.name} først`);
  expect(go('ned')).toBe('chapter strand');
  expect(go('venstre', 'venstre', 'venstre')).toBe('chapter fjord');
  expect(press()).toEqual(['chapter', 'fjord']);
  expect(go('opp', 'opp')).toBe('close');
});

test('kapitlet hopper over det låste løpet, og banneret er først når bossen er slått', () => {
  screen.render(chapter());
  expect(sent.at).toBe('open fjord-2');
  expect(go('høyre', 'høyre')).toBe('open fjord-3');
  expect(press()).toEqual(['open', 'fjord-3']);
  expect(go('opp')).toBe('figures'); // rett over er det tomt, og figuren er nærmest
  screen.render(VIEWS['kapittel klart']);
  expect(sent.at).toBe('figures');
  expect(go('ned')).toBe('chapter host');
  screen.render(chapter({ name: 'Høstskogen', cleared: true, nextWorld: { id: 'strand', name: 'Stranda', biome: 'strand' } }));
  expect(sent.at).toBe('chapter strand');
});

test('løpskortet: START først, og nivå, hjelp, medspiller og truck kan nås', () => {
  screen.render(event());
  expect(sent.at).toBe('start');
  expect(go('opp')).toBe('mate');
  expect(go('opp')).toBe('help 0');
  expect(go('høyre')).toBe('help 1');
  expect(press()).toEqual(['help', 1]);
  expect(go('opp', 'høyre')).toBe('lvl 2');
  expect(press()).toEqual(['lvl', 2]);
  expect(go('venstre', 'venstre', 'venstre')).toBe('truck 1'); // ut av valgene og bort til trucken
  expect(press()).toEqual(['truck', 1]);
  expect(go('venstre')).toBe('trucks');
  expect(go('opp')).toBe('back');
  screen.render(event({ lvl: 2 }));
  expect(sent.at).toBe('back'); // et nytt valg flytter ikke markøren
  screen.nav({ dx: 0, dy: 0 }, false, true);
  expect(calls.at(-1)).toEqual(['back']);
});

test('resultatet har hovedknappen til høyre, og bare premien når det venter en', () => {
  screen.render(result());
  expect(sent.actions.map((a) => a.key)).toEqual(['chapter', 'retry', 'next']);
  expect(sent.at).toBe('next');
  screen.render(result({ id: 'fjord-4', mainText: 'Se premien!' }));
  expect(sent.actions).toEqual([{ key: 'next', label: 'Se premien!', icon: 'prize', main: true }]);
  screen.render(result({ id: 'fjord-5', main: 'world', next: false, boss: { ...BOSS, says: 'Ha!', beaten: false }, nextWorld: { id: 'host', name: 'Høstskogen', biome: 'host' } }));
  expect(sent.at).toBe('chapter host');
  expect(press()).toEqual(['chapter', 'host']);
});

test('garasjen blar til neste ark ut av siden, og bildet følger markøren', () => {
  screen.render(garage(14));
  expect(sent.at).toBe('item ');
  expect(sent.sheets).toBe(2);
  expect(go('høyre', 'høyre')).toBe('item f2');
  expect(sent.hero.name).toBe('Farge 2');
  expect(go('høyre')).toBe('item f9');
  expect(sent.sheet).toBe(1);
  expect(sent.items).toHaveLength(5);
  expect(go('venstre')).toBe('item f2');
  screen.render(garage(14, { confirm: 'f2' }));
  expect(sent.items[2].armed).toBe(true);
  expect(sent.hero.text).toBe('Trykk en gang til, så kjøper du den');
  expect(press()).toEqual(['item', 'f2']);
  expect(go('ned', 'ned')).toBe('item f8');
  expect(go('ned')).toBe('sheet 1');
  press();
  expect(sent).toMatchObject({ sheet: 1, at: 'sheet 1' });
  press();
  expect(sent).toMatchObject({ sheet: 0, at: 'sheet 1' }); // rundt til det første
});

test('et dobbelttrykk treffer ikke den nye skjermen og kjøper ikke', () => {
  screen.settle = 10_000;
  screen.render(garage(5));
  expect(press()).toBeUndefined();
  screen.shownAt = -Infinity;
  go('høyre');
  expect(press()).toEqual(['item', 'f1']);
  screen.render(garage(5, { confirm: 'f1' }));
  calls.length = 0;
  expect(press()).toBeUndefined();
  screen.armedAt = -Infinity;
  expect(press()).toEqual(['item', 'f1']);
});

test('null lukker skjermen', () => {
  screen.render(map(1));
  expect(screen.open).toBe(true);
  screen.render(null);
  expect(screen.open).toBe(false);
  expect(sent).toBeNull();
});

test('alle bildene skjermene kan be om, er tegnet', () => {
  const names = [
    ...FIGURES.map((f) => `figur-${f.id}`), 'figur-gjest', ...Object.keys(TYPE_NAMES).filter((t) => t !== 'boss').map((t) => `type-${t}`), ...CHAPTERS.map((_, i) => `vei-${i + 1}`),
    ...CHAPTERS.flatMap(({ events }) => [`verden-${biomeForSeed(events[0].seed)}`, `boss-${biomeForSeed(events[0].seed)}`, ...events.map((e) => `bane-${e.seed}`)]),
  ];
  expect(names.filter((n) => !fs.existsSync(`${ROOT}/ios/TV/Art.xcassets/${n}.imageset/${n}.png`))).toEqual([]);
});

// Den ekte kampanjen (src/campaign.js og verten) i Chrome, med TV-skjermen i stedet for den i HTML.
test('hele veien: figur, kapittel, løp, boss, premie, garasje og neste verden', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__shown = {};
    window.__images = [];
    window.__n = { show: (part, json) => { window.__shown[part] = JSON.parse(json); }, image: (key, canvas) => { window.__images.push([key, canvas.width, canvas.height]); } };
  });
  await page.route('**/src/web/main.js', (r) => r.fulfill({
    contentType: 'text/javascript',
    body: `import { start } from '/src/main.js';
      import { createPlatform } from '/src/web/platform.js';
      import { TvCampaignScreen } from '/src/tv/campaignscreen.js';
      const params = new URLSearchParams(location.search);
      start({ ...createPlatform(params), ui: { campaign: (act, settle) => new TvCampaignScreen(act, settle) } }, params);`,
  }));
  await open(page);
  const view = () => page.evaluate(() => window.__shown.campaign);
  const key = async (...codes) => { for (const c of codes) { await page.keyboard.press(c); await advance(page, 0.05); } return view(); };
  const finish = async () => {
    await advance(page, 3.3);
    await page.evaluate(() => {
      const g = window.__game, { game } = g;
      game.trucks.forEach((t, i) => g.teleport(i, game.track.length - (i ? 30 + i * 8 : 4), 0, game.laps - 1));
      for (let i = 0; i < 80 && game.state === 'racing'; i++) {
        const [t] = game.trucks;
        t.vx = Math.cos(t.theta) * 20;
        t.vz = Math.sin(t.theta) * 20;
        g.simulate(1 / 20);
      }
    });
    await advance(page, 1.7);
    return view();
  };

  expect(await key('KeyC')).toMatchObject({ screen: 'figures', title: 'Hvem er du?', at: 'create rev' });
  expect(await key('ArrowRight', 'Enter')).toMatchObject({ screen: 'chapter', at: 'open fjord-1', head: { title: 'Fjorden', figure: 'figur-ugle' } });
  let v = await key('Enter');
  expect(v).toMatchObject({ screen: 'event', at: 'start', level: 0 });
  for (let i = 0; i < 9 && v.at !== 'lvl 1'; i++) v = await key(v.at.startsWith('lvl') ? 'ArrowRight' : 'ArrowUp');
  expect(await key('Enter')).toMatchObject({ level: 1, at: 'lvl 1' });
  const truck = v.truck.name;
  while (v.at !== 'truck 1') v = await key('ArrowLeft');
  expect((await key('Enter')).truck.name).not.toBe(truck);
  while (v.at !== 'start') v = await key('ArrowRight');
  expect(await key('Enter')).toBeNull(); // løpet er i gang, og skjermen er borte
  expect(await finish()).toMatchObject({ screen: 'result', stars: ['new', 'new', 'new'], at: 'next', confetti: true });

  // Fram til bossen er slått: hovedknappen fører alltid videre.
  for (let n = 0; n < 12 && v.screen !== 'prize'; n++) {
    v = await key('Enter');
    if (!v) v = await finish();
  }
  expect(v).toMatchObject({ screen: 'prize', at: 'next' });
  for (let n = 0; n < 4 && v.screen === 'prize'; n++) v = await key('Enter');
  expect(v).toMatchObject({ screen: 'chapter', at: 'chapter host', cleared: { title: 'Du har klart Fjorden!' } });
  while (v.at !== 'garage') v = await key(v.at.startsWith('chapter') ? 'ArrowUp' : 'ArrowRight');
  expect(await key('Enter')).toMatchObject({ screen: 'garage', title: 'Garasjen' });
  expect(await key('Escape')).toMatchObject({ screen: 'chapter' });
  expect(await key('Escape')).toMatchObject({ screen: 'map', road: 'vei-2', at: 'chapter host' });
  expect(await key('Enter')).toMatchObject({ screen: 'chapter', head: { title: 'Høstskogen' } });
  expect(await key('Escape', 'Escape')).toBeNull();
  // Portrettene er tegnet og klippet: lufta rundt trucken er borte.
  await expect.poll(() => page.evaluate(() => window.__images.length)).toBeGreaterThan(5);
  for (const [, w, h] of await page.evaluate(() => window.__images)) expect(w > 150 && w < 900 && h > 100 && h < 600).toBe(true);
  expect(errors).toEqual([]);
});
