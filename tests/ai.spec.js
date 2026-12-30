import { test, expect } from '@playwright/test';
import { open } from './helpers.js';
import { Game, mulberry } from '../src/sim/game.js';
import { createAI } from '../src/sim/ai.js';
import { BOSSES } from '../src/sim/campaign.js';

// Kjører ett helt løp med én AI-truck i ren simulering (uten main.js-løkka) og returnerer sluttid og antall redninger.
const runRace = (page, seed, level, maxSeconds = 400) => page.evaluate(async ([seed, level, maxSeconds]) => {
  const { Game, DT } = await import('/src/sim/game.js');
  const { createAI } = await import('/src/sim/ai.js');
  const game = new Game(() => 0.5, 1);
  game.start(1, seed);
  const ai = createAI(seed, 0, level);
  const t = game.trucks[0];
  let rescues = 0, wasRescue = false, maxStill = 0, still = 0;
  for (let n = 0; n < maxSeconds / DT && game.state !== 'finished'; n++) {
    game.step([game.state === 'racing' ? ai.input(game, 0) : { throttle: 0, steer: 0 }]);
    game.events.length = 0;
    if (t.rescue > 0 && !wasRescue) rescues++;
    wasRescue = t.rescue > 0;
    still = game.state === 'racing' && t.rescue === 0 && t.speed < 1.5 ? still + DT : 0;
    maxStill = Math.max(maxStill, still);
  }
  return { finished: game.state === 'finished', time: game.time, rescues, maxStill };
}, [seed, level, maxSeconds]);

const SEEDS = [7, 3, 11];
const LIMITS = [300, 220, 190]; // sekunder per nivå (generøse grenser)

for (const [level, name] of ['lett', 'middels', 'vanskelig'].entries()) {
  test(`AI på nivå ${name} fullfører et helt løp uten å sette seg fast`, async ({ page }) => {
    await open(page);
    for (const seed of SEEDS) {
      const r = await runRace(page, seed, level);
      expect(r.finished, `frø ${seed}`).toBe(true);
      expect(r.time, `frø ${seed}`).toBeLessThan(LIMITS[level]);
      expect(r.maxStill, `frø ${seed}`).toBeLessThan(3.5);
    }
  });
}

test('AI på Lett er tregere enn på Vanskelig', async ({ page }) => {
  await open(page);
  const seeds = [7, 3, 11, 5];
  let easy = 0, hard = 0;
  for (const seed of seeds) {
    easy += (await runRace(page, seed, 0)).time;
    hard += (await runRace(page, seed, 2)).time;
  }
  expect(easy / seeds.length).toBeGreaterThan((hard / seeds.length) * 1.1);
});

test('AI er deterministisk for samme frø og nivå', async ({ page }) => {
  await open(page);
  for (const level of [0, 1, 2]) {
    const a = await runRace(page, 7, level);
    const b = await runRace(page, 7, level);
    expect(b.time).toBe(a.time);
  }
});

test('AI kommer seg i gang igjen etter å ha stått vendt feil vei', async ({ page }) => {
  await open(page);
  const dist = await page.evaluate(async () => {
    const { Game, DT } = await import('/src/sim/game.js');
    const { createAI } = await import('/src/sim/ai.js');
    const game = new Game(() => 0.5, 1);
    game.start(1, 7);
    while (game.state !== 'racing') game.step([{ throttle: 0, steer: 0 }]);
    const t = game.trucks[0];
    t.theta += Math.PI;
    const ai = createAI(7, 0, 2);
    for (let n = 0; n < 40 / DT; n++) game.step([ai.input(game, 0)]);
    return t.dist;
  });
  expect(dist).toBeGreaterThan(200);
});

// Tre AI-trucker på samme nivå i én runde, uten nettleser: [løpstid, og hvor langt hver av dem kom].
function field(seed, level, style) {
  const game = new Game(mulberry(1), 3);
  game.start(3, seed, { laps: 1 });
  const ais = game.trucks.map((_, i) => createAI(seed, i, level, style));
  while (game.state !== 'finished') {
    game.step(ais.map((ai, i) => ai.input(game, i)));
    game.events.length = 0;
  }
  return [game.time, ...game.trucks.map((t) => t.dist)].map((v) => Math.round(v * 100) / 100);
}

// Tallene er fra før AI-en fikk desimalnivåer. Endres kjøringen, fysikken eller banene med vilje, må de skrives på nytt.
test('hele nivåer gir nøyaktig samme løp som før desimalnivåene kom', () => {
  expect([0, 1, 2].map((level) => field(7, level))).toEqual([
    [77.53, 2112.68, 2100.42, 2132.21], [54.25, 2101.7, 2132.07, 2104.25], [47.02, 2016.53, 2132.56, 2124.2],
  ]);
  expect([0, 1, 2].map((level) => field(263, level))).toEqual([
    [61.55, 1748.19, 1699.08, 1731.42], [46.55, 1678.68, 1693.33, 1748.3], [37.37, 1723.94, 1715.71, 1748.35],
  ]);
});

test('desimalnivåene ligger mellom de hele, og -1 er roligst', () => {
  const time = (level) => [7, 407, 183, 263].reduce((sum, seed) => sum + field(seed, level)[0], 0);
  const times = [-1, -0.5, 0, 0.5, 1, 1.5, 2].map(time);
  expect([...times].sort((a, b) => b - a)).toEqual(times);
  expect(field(7, -9)).toEqual(field(7, -1));
  expect(field(7, 9)).toEqual(field(7, 2));
});

test('en egen kjørestil endrer løpet, og en tom stil gjør det ikke', () => {
  const plain = field(263, 1);
  expect(field(263, 1, {})).toEqual(plain);
  expect(field(263, 1, { tempo: 0.5 })[0]).toBeGreaterThan(plain[0]);
  expect(field(263, 1, { me: { hop: 3 } })).not.toEqual(plain);
});

// Tallene for et løp på én runde alene, med det som skjer på veien.
function solo(seed, level, style) {
  const game = new Game(mulberry(1), 1), ai = createAI(seed, 0, level, style), count = {};
  game.start(1, seed, { laps: 1 });
  while (game.state !== 'finished' && game.time < 200) {
    game.step([ai.input(game, 0)]);
    for (const { type } of game.events) count[type] = (count[type] ?? 0) + 1;
    game.events.length = 0;
  }
  return { finished: game.state === 'finished', time: game.time, tricks: count.trickland ?? 0, fails: count.trickfail ?? 0, boosts: count.boost ?? 0, rescues: count.rescue ?? 0 };
}

test('Elgar hopper og gjør triks hele veien, og lander dem', () => {
  for (const level of [-1, -0.7, 0.15, 1.3]) {
    const elgar = solo(204, level, BOSSES.elgar.style);
    expect(elgar.finished, `${level}`).toBe(true);
    expect(elgar.tricks, `${level}`).toBeGreaterThanOrEqual(4);
    expect(elgar.fails, `${level}`).toBeLessThanOrEqual(1);
    expect(elgar.rescues, `${level}`).toBeLessThanOrEqual(1);
  }
});

test('Krabbe-Klara sladder gjennom svingene og får turbo, også når hun kjører rolig', () => {
  for (const level of [-1, -0.6, 0.3, 1.4]) {
    const klara = solo(210, level, BOSSES.klara.style);
    expect(klara.finished, `${level}`).toBe(true);
    expect(klara.boosts, `${level}`).toBeGreaterThanOrEqual(3);
    expect(klara.rescues, `${level}`).toBeLessThanOrEqual(1);
  }
  expect(solo(210, -0.6).boosts).toBe(0);
});

test('en boss venter på den som er langt bak, og kjører bedre når den selv er det', () => {
  // Den andre står enten stille ved start eller er langt foran, og vi måler hvor langt bossen kommer på 20 sekunder.
  const reach = (style, other) => {
    const game = new Game(mulberry(1), 2), ai = createAI(5, 1, -0.5, style);
    game.start(2, 210);
    game.boxes = [];
    while (game.time < 20) {
      game.step([{ throttle: 0, steer: 0 }, ai.input(game, 1)]);
      if (other) game.trucks[0].dist = game.trucks[1].dist + other;
      game.events.length = 0;
    }
    return game.trucks[1].dist;
  };
  expect(reach({ wait: 0.5 })).toBeLessThan(reach({}) * 0.9);
  expect(reach({ rally: 2 }, 100)).toBeGreaterThan(reach({}, 100) * 1.05);
  expect(reach({ rally: 0, wait: 0, leap: 0, drifter: false }, 100)).toBe(reach(null, 100));
});
