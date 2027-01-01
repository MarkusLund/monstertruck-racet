import { test, expect } from '@playwright/test';
import { Game } from '../src/sim/game.js';
import { RaceStats } from '../src/stats.js';
import { advance, BTN, mockGamepads, open, padSet, startRace, state, teleport } from './helpers.js';

// Løpet varer til alle som kjører er i mål, eller til en som er framme avslutter det.
const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false };

test.describe('simuleringen', () => {
  function race(n, waitFor) {
    const game = new Game(), events = [];
    game.start(n, 7, { countdown: 0.01 });
    game.step(Array(n).fill(IDLE));
    game.waitFor = waitFor;
    const step = () => { game.step(Array(n).fill(IDLE)); events.push(...game.events.filter((e) => e.type === 'finish')); game.events.length = 0; };
    const over = (i, by = 1) => { Object.assign(game.trucks[i], { finished: true, dist: game.track.length * game.laps + by }); };
    return { game, events, step, over };
  }

  test('uten noen å vente på er det slutt når den første er framme', () => {
    const { game, events, step, over } = race(3, []);
    over(1);
    step();
    expect(game).toMatchObject({ state: 'finished', winner: 1 });
    expect(events).toEqual([{ type: 'finish', truck: 1 }]);
  });

  test('venter på alle, og plassene er rekkefølgen over streken', () => {
    const { game, events, step, over } = race(4, [0, 1]);
    over(3); // en bot
    step();
    expect(game).toMatchObject({ state: 'racing', waiting: true, winner: 3 });
    const { finishTime } = game;
    for (let i = 0; i < 30; i++) step();
    over(1, 200); // har kjørt lenger enn vinneren nå, men kom etter
    step();
    expect(game.state).toBe('racing');
    over(0);
    step();
    expect(game).toMatchObject({ state: 'finished', winner: 3, finishTime });
    expect(game.order().map((t) => t.id)).toEqual([3, 1, 0, 2]);
    expect(game.trucks.map((t) => game.place(t))).toEqual([3, 2, 4, 1]);
    expect(events).toEqual([{ type: 'finish', truck: 3, place: 1, wait: true }, { type: 'finish', truck: 1, place: 2, wait: true }, { type: 'finish', truck: 0, place: 3 }]);
  });

  test('den som er i mål tar ikke mynter og står ikke i veien', () => {
    const { game, step, over } = race(2, [0, 1]);
    over(0);
    step();
    const [a, b] = game.trucks, [coin] = game.coins;
    Object.assign(a, { x: coin.x, z: coin.z });
    Object.assign(b, { x: coin.x + 200, z: coin.z });
    game.afterStep(a);
    expect([a.score, coin.taken]).toEqual([0, false]);
    Object.assign(b, { x: a.x + 1, z: a.z, y: a.y });
    game.collideTrucks();
    expect(b.x).toBe(a.x + 1);
  });

  test('raketter og hjulstyver går mot dem som fortsatt kjører', () => {
    const { game, step, over } = race(3, [0, 1, 2]);
    over(0);
    step();
    game.trucks[1].dist = 500;
    game.trucks[2].dist = 100;
    game.giveItem(game.trucks[2], 'rocket');
    expect(game.projectiles.at(-1).target).toBe(1);
    game.giveItem(game.trucks[2], 'wheelloss');
    expect(game.trucks.map((t) => t.noWheels > 0)).toEqual([false, true, false]);
  });

  test('plassen i mål følger med over nettet, også fra en eldre vert', () => {
    const { game, step, over } = race(3, [0, 1, 2]);
    over(2, 1);
    step();
    over(0, 300);
    step();
    const copy = new Game(), snap = JSON.parse(JSON.stringify(game.snapshot()));
    copy.applySnapshot(snap);
    expect(copy.trucks.map((t) => t.finished)).toEqual([2, false, 1]);
    expect(copy.order().map((t) => t.id)).toEqual([2, 0, 1]);
    const old = snap.tr.map((v) => v.map((x) => (x === 1 && v === snap.tr[2] ? true : x))); // bygg 9 og eldre sender true
    copy.applySnapshot({ ...snap, tr: old });
    expect(copy.trucks[2].finished).toBe(1);
  });

  test('tiden og stilen til den som er i mål står, og de andres teller videre', () => {
    const stats = new RaceStats();
    stats.sync(1, 2, 0);
    stats.event({ type: 'lap', truck: 0, lap: 1 }, 10);
    expect(stats.event({ type: 'finish', truck: 0, place: 1, wait: true }, 20)).toMatchObject({ kind: 'banner', text: 'I MÅL!', sub: '1. plass' });
    expect(stats.event({ type: 'crush', truck: 0 }, 21)).toBe(null);
    expect(stats.event({ type: 'crush', truck: 1 }, 21)).not.toBe(null);
  });
});

test.describe('to spillere på samme skjerm', () => {
  async function setup(page, driving = [0, 1]) {
    await mockGamepads(page);
    await open(page);
    await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
    await startRace(page);
    for (const k of driving) await padSet(page, k, BTN.R2, 1);
    await advance(page, 0.2);
  }
  const home = async (page, i) => { const { length, laps } = await page.evaluate(() => ({ length: window.__game.game.track.length, laps: window.__game.game.laps })); await teleport(page, i, length - 3, 0, laps - 1); await advance(page, 1.2); };

  test('den andre får kjøre i mål', async ({ page }) => {
    await setup(page);
    await home(page, 0);
    expect(await state(page)).toMatchObject({ state: 'racing', winner: 0 });
    await expect(page.locator('#results')).toBeHidden();
    await expect(page.locator('#fx-0')).toHaveText('I mål!');
    await home(page, 1);
    expect(await state(page)).toMatchObject({ state: 'finished', winner: 0 });
    await expect(page.locator('#results')).toBeVisible();
  });

  test('den som er i mål kan avslutte, men ikke den som fortsatt kjører, og ikke med ✕', async ({ page }) => {
    await setup(page);
    await home(page, 0);
    const press = async (k, b) => { await padSet(page, k, b, 1); await advance(page, 0.05); await padSet(page, k, b, 0); await advance(page, 0.05); return (await state(page)).state; };
    expect(await press(0, BTN.CROSS)).toBe('racing');
    expect(await press(1, BTN.OPTIONS)).toBe('racing');
    expect(await press(0, BTN.OPTIONS)).toBe('finished');
  });

  test('den som ikke kjører venter vi ikke på', async ({ page }) => {
    await setup(page, [0]);
    await home(page, 0);
    expect((await state(page)).state).toBe('finished');
  });

  test('✕ hopper, som □', async ({ page }) => {
    await setup(page);
    await advance(page, 1);
    await padSet(page, 0, BTN.CROSS, 1);
    await advance(page, 0.15);
    const t = await page.evaluate(() => window.__game.game.trucks.map((x) => x.air));
    expect(t).toEqual([true, false]);
  });
});
