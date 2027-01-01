import { test as base, expect } from '@playwright/test';
import { Game, LAPS, mulberry } from '../src/sim/game.js';
import { createAI } from '../src/sim/ai.js';
import { useTerrain, groundHeight, deckOver, roadY } from '../src/sim/terrain.js';
import { deckAt, nearest } from '../src/sim/track.js';
import { lerpSnapshot } from '../src/net.js';
import { EventLog, EventReader } from '../src/sim/evlog.js';
import { open, startRace } from './helpers.js';

// Egen prosess: terrenget er delt i modulen, og disse testene bygger mange baner.
const test = base.extend({ egenProsess: [async ({}, use) => use(true), { scope: 'worker', auto: true }] });
const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false }, GAS = { ...IDLE, throttle: 1 };

// Et løp for to på en bane med bro, uten ting på veien.
const BRIDGE_SEED = (() => {
  for (let q = 1; ; q++) {
    const seed = Math.floor(mulberry(q)() * 2 ** 31), g = new Game(mulberry(1), 2);
    g.newRace(seed);
    if (g.track.crossings.length) return seed;
  }
})();
function onBridge() {
  const g = new Game(mulberry(1), 2);
  g.start(2, BRIDGE_SEED);
  g.state = 'racing';
  g.boxes = []; g.coins = []; g.wrecks = []; g.track.pads = []; g.track.surfaces = [];
  const bridge = g.track.bridges.find((b) => b.under >= 0);
  return { g, mid: bridge.index * 2, under: bridge.under * 2, low: bridge.under };
}
function run(g, seconds, inputs) {
  const events = [];
  for (let k = 0; k < seconds * 60; k++) { g.step(inputs); events.push(...g.events); g.events.length = 0; }
  return events;
}

test('to rom i samme prosess ødelegger ikke hverandres terreng', () => {
  const race = (seed, other) => {
    const g = new Game(mulberry(1));
    g.start(3, seed);
    const ais = [0, 1, 2].map((i) => createAI(seed, i, 1));
    for (let k = 0; k < 1500; k++) {
      if (other !== null && k % 300 === 0) { new Game(mulberry(2)).newRace(other); groundHeight(5, 5); }
      useTerrain(g.terrain);
      g.step(g.trucks.map((_, i) => ais[i].input(g, i)));
      g.events.length = 0;
    }
    return g.trucks.map((t) => [t.x, t.y, t.dist]);
  };
  for (const [seed, other] of [[7, 14], [9, 16], [11, 3], [14, 6], [13, 5]]) expect(race(seed, other), `frø ${seed}`).toEqual(race(seed, null));
  // Selve steget setter også riktig terreng, uten hjelp utenfra.
  const g = new Game(mulberry(1));
  g.start(1, 7);
  new Game(mulberry(2)).newRace(14);
  run(g, 1, [IDLE]);
  useTerrain(g.terrain);
  expect(g.trucks[0].y).toBeCloseTo(groundHeight(g.trucks[0].x, g.trucks[0].z), 2);
});

test('raketten treffer også en truck som står på broen', () => {
  const { g, mid } = onBridge();
  g.trucks[0].place(g.track, mid);
  g.trucks[1].place(g.track, mid - 35);
  g.giveItem(g.trucks[1], 'rocket');
  expect(run(g, 3, [IDLE, IDLE])).toContainEqual(expect.objectContaining({ type: 'hit', truck: 0, cause: 'rocket' }));
});

test('en mine på broen treffer på broen, men ikke i undergangen', () => {
  const setup = () => {
    const o = onBridge();
    o.g.trucks[0].place(o.g.track, o.mid);
    o.g.giveItem(o.g.trucks[0], 'mine');
    o.g.mines[0].age = 2;
    o.g.trucks[0].place(o.g.track, 900);
    return o;
  };
  const a = setup();
  expect(a.g.mines[0].deck).toBeGreaterThan(5);
  const [x, z, deck] = a.g.snapshot().mi[0];
  expect(deck).toBeGreaterThan(5); // klientene tegner den oppe på dekket
  a.g.trucks[1].place(a.g.track, a.mid - 20);
  expect(run(a.g, 2, [IDLE, GAS]).some((e) => e.cause === 'mine')).toBe(true);
  const b = setup();
  b.g.trucks[1].place(b.g.track, b.under - 20, nearest(b.g.track, x, z, b.low).lat);
  expect(run(b.g, 2, [IDLE, GAS]).some((e) => e.cause === 'mine')).toBe(false);
  expect(b.g.mines).toHaveLength(1);
});

test('en truck som sprenges på broen, settes tilbake oppe på dekket', () => {
  const { g, mid } = onBridge(), [t] = g.trucks;
  t.place(g.track, mid);
  run(g, 0.2, [IDLE, IDLE]);
  g.hitByRocket(t);
  expect(t.rescueWhy).toBe('rocket');
  let below = 0; // aldri nede i dekket mens den settes tilbake
  for (let k = 0; k < 240; k++) { run(g, 1 / 60, [IDLE, IDLE]); below = Math.max(below, roadY(g.track, t.s, t.x, t.z) - t.y); }
  expect(below).toBeLessThan(0.3);
  expect(t.rescue).toBe(0);
  expect(Math.abs(t.s - mid)).toBeLessThan(12);
  expect(t.y - groundHeight(t.x, t.z)).toBeCloseTo(deckOver(g.track, t.s, t.x, t.z), 1);
  expect(deckAt(g.track, t.s)).toBeGreaterThan(5);
});

test('en truck som havner på bakken ved siden av broen, hentes tilbake', () => {
  const { g, mid } = onBridge(), [t] = g.trucks;
  t.place(g.track, mid - 30);
  let s = mid;
  while (deckAt(g.track, s) > 2) s--; // der dekket er lavt, så trucken faktisk regnes til denne delen av banen
  const { hw } = g.track.pts[Math.floor(s / 2)];
  t.place(g.track, s, hw + 2.5);
  t.y = t.floor = groundHeight(t.x, t.z);
  t.lift = 0;
  expect(run(g, 6, [IDLE, IDLE])).toContainEqual(expect.objectContaining({ type: 'rescue', truck: 0, why: 'off' }));
});

test('to i mål i samme steg: den som er kommet lengst vinner', () => {
  const g = new Game(mulberry(1), 2);
  g.start(2, 7);
  g.state = 'racing';
  g.trucks.forEach((t, i) => t.place(g.track, 10, i ? 4 : -4, g.track.length * LAPS + 0.1 + i * 0.2));
  const events = run(g, 1 / 60, [IDLE, IDLE]);
  expect(g.winner).toBe(1);
  expect(events.filter((e) => e.type === 'finish')).toEqual([{ type: 'finish', truck: 1 }]);
});

test('hendelser overlever at øyeblikksbilder går tapt, og telles bare én gang', () => {
  const log = new EventLog(), reader = new EventReader(), got = [];
  for (let k = 0; k < 60; k++) {
    if (k % 3 === 0) log.add([{ type: 'coin', k }]);
    const sent = JSON.parse(JSON.stringify(log.take()));
    if (k % 6 === 5) got.push(...reader.read(sent).map((e) => e.k)); // fem av seks bilder er borte
  }
  expect(got).toEqual(Array.from({ length: 20 }, (_, i) => i * 3));
  log.clear();
  expect(log.take()).toEqual([]);
  log.add([{ type: 'coin', k: 99 }]);
  expect(reader.read(log.take())).toEqual([{ type: 'coin', k: 99 }]); // numrene fortsetter i neste løp
});

test('en rakett som har bommet, er fortsatt en bom etter interpolering', () => {
  const { g } = onBridge();
  g.projectiles = [{ x: 0, z: 0, dir: 1, target: 0, missed: true, deck: 6 }];
  const a = g.snapshot();
  g.projectiles[0].x = 10;
  g.applySnapshot(lerpSnapshot(a, g.snapshot(), 0.5));
  expect(g.projectiles[0]).toMatchObject({ x: 5, missed: true, deck: 6 });
});

test('en truck helt inntil kameraet skjules bare i den ruta der den ville dekket bildet', async ({ page }) => {
  await open(page);
  await startRace(page);
  const r = await page.evaluate(() => {
    const G = window.__game, { game } = G, R = G.renderer;
    for (let k = 0; k < 90; k++) R.draw(game, 1 / 30, k / 30); // kameraet faller til ro bak trucken
    const [a, b] = game.trucks, seen = [], draw = R.renderer.render;
    R.renderer.render = function (scene, cam) {
      const k = R.cameras.indexOf(cam);
      if (k >= 0) seen.push([k, R.trucks[0].root.visible, R.trucks[1].root.visible]);
      return draw.apply(this, arguments);
    };
    const back = (m) => { b.x = a.x - Math.cos(a.theta) * m; b.z = a.z - Math.sin(a.theta) * m; b.y = a.y; };
    back(8); R.draw(game, 1 / 60, 1);
    back(-12); R.draw(game, 1 / 60, 1);
    R.renderer.render = draw;
    return { seen, after: R.trucks.slice(0, 2).map((m) => m.root.visible) };
  });
  expect(r.seen[0]).toEqual([0, true, false]);
  expect(r.seen[1][2]).toBe(true); // egen truck er alltid synlig
  expect(r.seen[2]).toEqual([0, true, true]);
  expect(r.after).toEqual([true, true]);
});

test('tekst fra en fremmed vert blir aldri til HTML på resultatskjermen', async ({ page }) => {
  await open(page);
  await startRace(page);
  const r = await page.evaluate(async () => {
    const { TRUCK_FIELDS } = await import('/src/sim/game.js');
    const G = window.__game, { game, stats } = G, evil = '<img src=x onerror="window.__xss=1">';
    const sn = JSON.parse(JSON.stringify(game.snapshot()));
    sn.tr[0] = TRUCK_FIELDS.map(() => evil);
    sn.tr[0][TRUCK_FIELDS.indexOf('msg')] = 'Hei';
    game.applySnapshot(sn);
    const t = game.trucks[0], types = [typeof t.score, typeof t.x, typeof t.finished, t.msg];
    stats.sync(game.seed, game.trucks.length, game.time);
    stats.event({ type: 'trickland', truck: 0, count: evil }, 1);
    const tricks = stats.trucks[0].tricks;
    // Selv om noe skulle slippe gjennom, vises det bare som tekst.
    t.place(game.track, 10);
    t.score = evil;
    stats.trucks[0].tricks = evil;
    game.winner = 0;
    game.finishTime = 9;
    game.state = 'finished';
    game.stateTime = 5;
    G.advance(0); // bare tegning
    await new Promise((ok) => setTimeout(ok, 200));
    return { types, tricks, imgs: document.querySelectorAll('#result-scores img').length, text: document.querySelector('#res-score-0').textContent, xss: window.__xss };
  });
  expect(r.types).toEqual(['number', 'number', 'boolean', 'Hei']);
  expect(r.tricks).toBe(1);
  expect(r.imgs).toBe(0);
  expect(r.text).toContain('<img');
  expect(r.xss).toBeUndefined();
});
