import { test, expect } from '@playwright/test';
import { mockGamepads, open, advance, state, padSet, padAxis } from './helpers.js';
import { BIOMES, biomeForSeed } from '../src/sim/biomes.js';
import { FREE_TRUCKS, TRUCKS } from '../src/sim/trucks.js';
import { SUGGESTIONS, newSetup, mergeSetup, raceSeed, previewSeed, suggestSeeds, assignTrucks, nextTruck } from '../src/sim/setup.js';

// Oppsettskjermen: sidene, markøren, banevalg, runder, trucker og at valgene huskes. Reglene i src/sim/setup.js testes uten nettleser.
const chosen = (page, row) => page.locator(`[data-row="${row}"] .on`);
const menu = (page) => page.locator('#menu');
const marked = (page) => page.locator('#menu section:not(.hidden) .at');
const openTrack = (page) => page.locator('.field.map').click(), openRules = (page) => page.locator('.field.sum').click();
const setup = (page) => page.evaluate(() => window.__game.host.setup);
const models = (page) => page.evaluate(() => window.__game.game.trucks.map((t) => t.model));
const car = (page, key) => page.locator(`#lobby .slot[data-key="${key}"] .car strong`);
const press = async (page, key) => { await page.keyboard.press(key); await advance(page, 0.05); };
const tap = async (page, pad, btn) => { await padSet(page, pad, btn, 1); await advance(page, 0.05); await padSet(page, pad, btn, 0); await advance(page, 0.05); };

test.describe('Regler for oppsettet', () => {
  test('forslagene er like for samme bunke, hører til miljøet og er forskjellige', () => {
    for (const biome of [null, ...BIOMES]) {
      for (let deal = 0; deal < 40; deal++) {
        const seeds = suggestSeeds({ biome, deal });
        expect(seeds).toEqual(suggestSeeds({ biome, deal }));
        expect(new Set(seeds).size).toBe(SUGGESTIONS);
        if (biome) for (const s of seeds) expect(biomeForSeed(s)).toBe(biome);
        else expect(new Set(seeds.map(biomeForSeed)).size).toBe(SUGGESTIONS);
      }
    }
  });

  test('en overraskelse holder seg i valgt miljø, og en valgt bane er alltid den samme', () => {
    for (const biome of BIOMES) for (const u of [0, 0.3, 0.999999]) expect(biomeForSeed(raceSeed({ biome, seed: null }, () => u))).toBe(biome);
    expect(raceSeed({ biome: null, seed: 1234 }, () => 0.5)).toBe(1234);
    expect(raceSeed({ biome: null, seed: null }, () => 0.5)).toBe(2 ** 30);
  });

  test('bak menyen vises den valgte banen, eller det første forslaget i det valgte miljøet', () => {
    expect(previewSeed(newSetup(3))).toBe(null);
    expect(previewSeed({ ...newSetup(3), seed: 0 })).toBe(0);
    expect(previewSeed({ ...newSetup(3), biome: 'by' })).toBe(suggestSeeds({ biome: 'by', deal: 3 })[0]);
  });

  test('ugyldige endringer fra nettet eller lagringen ignoreres', () => {
    const s = newSetup(5);
    for (const bad of [null, 'x', [], { biome: '<b>', seed: -1, deal: 1.5, laps: 99 }, { seed: '7', laps: '3' }, { seed: 2 ** 31 }]) expect(mergeSetup(s, bad)).toEqual(s);
    expect(mergeSetup(s, { biome: 'fjord', seed: 7 })).toMatchObject({ biome: 'fjord', seed: 7 });
    expect(mergeSetup(s, { biome: 'mane', seed: 7 }).seed).toBeNull(); // frø 7 er fjord
  });

  test('ingen kan kjøre samme truck', () => {
    expect(assignTrucks([null, null, null])).toEqual([0, 1, 2]);
    expect(assignTrucks([2, 2, null])).toEqual([2, 1, 3]);
    for (const w of [[1, null, 1, 99, 'x'], [4, 4, 4, 4, 4], [null, 0, null, 3, 3]]) expect(new Set(assignTrucks(w)).size).toBe(5);
    expect(nextTruck(0, 1, [1, 2])).toBe(3);
    expect(nextTruck(0, -1, [FREE_TRUCKS - 1])).toBe(FREE_TRUCKS - 2); // bakover forbi de låste og den som er opptatt
  });
});

test.describe('Oppsettskjermen', () => {
  test.beforeEach(async ({ page }) => {
    page.__errors = [];
    page.on('pageerror', (e) => page.__errors.push(e.message));
    await mockGamepads(page);
  });
  test.afterEach(async ({ page }) => { expect(page.__errors, 'ingen JavaScript-feil').toEqual([]); });

  test('valgt bane er den som kjøres, også i neste løp', async ({ page }) => {
    await open(page);
    await openTrack(page);
    await page.locator('.b-vulkan').click();
    await advance(page, 0.05);
    const card = page.locator('[data-do="track"][data-i="2"]');
    const seed = Number(await card.getAttribute('data-seed')), name = await card.locator('b').textContent();
    expect(biomeForSeed(seed)).toBe('vulkan');
    await expect(menu(page)).toHaveAttribute('data-page', 'track'); // miljøet alene velger ingen bane
    await card.click();
    await advance(page, 0.05);
    await expect(menu(page)).toHaveAttribute('data-page', 'hub');
    await expect(page.locator('.field.map b')).toHaveText(name);
    await press(page, 'Enter');
    const s = await state(page);
    expect(s.state).toBe('countdown');
    expect(s.net.seed).toBe(seed);
    expect(s.trackName).toBe(name);
    await press(page, 'Escape');
    await expect(page.locator('.field.map b')).toHaveText(name);
    await expect(card).toHaveClass(/on/);
    await press(page, 'Enter');
    expect((await state(page)).net.seed).toBe(seed);
  });

  test('fra løpet til menyen går det rett til den valgte banen, uten en tilfeldig bane innimellom', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { const { host } = window.__game; host.setup = { ...host.setup, seed: 12 }; });
    await press(page, 'Enter');
    expect((await state(page)).net.seed).toBe(12);
    await press(page, 'Escape');
    expect(await state(page)).toMatchObject({ state: 'menu', net: { seed: 12 } });
  });

  test('markøren går mellom feltene, Enter trykker på det den står på, og sidelengs endrer valget', async ({ page }) => {
    await open(page);
    await expect(marked(page)).toHaveId('start');
    await press(page, 'ArrowUp');
    await press(page, 'ArrowUp');
    await expect(marked(page)).toHaveClass(/map/);
    await press(page, 'Enter');
    await expect(menu(page)).toHaveAttribute('data-page', 'track');
    await expect(marked(page)).toHaveAttribute('data-row', 'biome');
    await press(page, 'ArrowRight');
    expect((await setup(page)).biome).toBe('fjord');
    await press(page, 'ArrowDown');
    await press(page, 'ArrowRight');
    expect((await setup(page)).seed).not.toBeNull();
    await expect(menu(page)).toHaveAttribute('data-page', 'track'); // blar man, blir man på siden
    await press(page, 'Enter');
    await expect(menu(page)).toHaveAttribute('data-page', 'hub');
    await expect(marked(page)).toHaveId('start');
    expect((await state(page)).state).toBe('menu');

    await press(page, 'ArrowUp');
    await press(page, 'Enter');
    await expect(menu(page)).toHaveAttribute('data-page', 'rules');
    await press(page, 'ArrowRight');
    await press(page, 'ArrowRight'); // stopper på det siste valget
    await expect(chosen(page, 'laps')).toHaveText('5');
    await press(page, 'ArrowDown');
    await press(page, 'ArrowRight');
    await expect(chosen(page, 'ai')).toHaveText('1');
    await press(page, 'ArrowDown');
    await press(page, 'ArrowLeft');
    await expect(chosen(page, 'lvl')).toHaveText('Lett');
    await press(page, 'Enter');
    await expect(page.locator('.field.sum')).toContainText('5 runder, lett');
    await press(page, 'Enter');
    const s = await state(page);
    expect(s.state).toBe('countdown');
    expect(s.trucks).toHaveLength(3);
    expect(await page.evaluate(() => window.__game.game.laps)).toBe(5);
    await expect(page.locator('.vp0 .lap')).toHaveText('Runde 1/5');
  });

  test('Esc og ○ går ett steg opp: undersiden, løpet og hovedmenyen', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.__pads.connect(0));
    for (const back of [() => press(page, 'Escape'), () => tap(page, 0, 1)]) {
      for (const go of [openTrack, openRules]) {
        await go(page);
        await back();
        await expect(menu(page)).toHaveAttribute('data-page', 'hub');
        await expect(marked(page)).toHaveId('start');
      }
      await back();
      await expect(page.locator('#home')).toBeVisible();
      await press(page, 'Enter');
      await expect(menu(page)).toBeVisible();
      await expect(marked(page)).toHaveId('start');
    }
    await page.locator('#menu .back').click();
    await expect(page.locator('#home')).toBeVisible();
    expect((await state(page)).trucks).toHaveLength(2); // ○ tok ingen ut
  });

  test('stikken og d-pad virker som piltaster, et utslag teller én gang, og ✕ trykker', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.__pads.connect(0));
    await openTrack(page);
    await advance(page, 0.05);
    await padAxis(page, 0, 0, 1);
    await advance(page, 0.5);
    expect((await setup(page)).biome).toBe('fjord');
    await padAxis(page, 0, 0, 0);
    await tap(page, 0, 13); // d-pad ned
    await tap(page, 0, 15); // og høyre
    expect((await setup(page)).seed).not.toBeNull();
    await tap(page, 0, 0);
    await expect(menu(page)).toHaveAttribute('data-page', 'hub');
    await tap(page, 0, 0);
    expect((await state(page)).state).toBe('countdown');
  });

  test('på trucken blar man sidelengs, og hver kontroller blar i sin egen', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { for (const i of [0, 1]) window.__pads.connect(i); });
    await advance(page, 0.05);
    await tap(page, 1, 14); // fra START og til venstre står markøren på truckene
    await expect(marked(page)).toHaveClass(/who/);
    await expect(car(page, 'l1')).toHaveText(TRUCKS[1].name);
    await tap(page, 1, 15);
    await expect(car(page, 'l1')).toHaveText(TRUCKS[2].name);
    await expect(car(page, 'l0')).toHaveText(TRUCKS[0].name);
    await tap(page, 0, 15);
    await expect(car(page, 'l0')).toHaveText(TRUCKS[1].name);
    await tap(page, 0, 0); // ferdig: ✕ går til START og starter ikke
    await expect(marked(page)).toHaveId('start');
    expect((await state(page)).state).toBe('menu');
  });

  test('alene ligger trucken i ro mens man blar, og modellen byttes med en gang', async ({ page }) => {
    await open(page);
    await press(page, 'KeyP');
    const hero = page.locator('#menu [data-hero]'), names = new Set();
    await expect(page.locator('#lobby .slot.alone')).toHaveCount(1);
    await expect(page.locator('#lobby canvas')).toHaveCount(0);
    const box = await hero.boundingBox();
    for (let i = 0; i < FREE_TRUCKS; i++) {
      await page.keyboard.press('KeyE');
      await page.evaluate(() => window.__game.advance(1 / 60)); // ett steg er nok
      const name = await car(page, 'l0').textContent();
      names.add(name);
      expect(TRUCKS[(await models(page))[0]].name).toBe(name);
      expect(await hero.boundingBox()).toEqual(box);
    }
    expect(names.size).toBe(FREE_TRUCKS);
  });

  test('nye forslag gir andre baner og nullstiller banevalget', async ({ page }) => {
    await open(page);
    const seeds = () => page.locator('.track[data-seed]').evaluateAll((els) => els.map((e) => e.dataset.seed));
    const before = await seeds();
    await openTrack(page);
    await page.locator('[data-do="track"][data-i="1"]').click();
    await press(page, 'KeyR');
    const after = await seeds();
    expect(after).toHaveLength(SUGGESTIONS);
    expect(after).not.toEqual(before);
    expect((await setup(page)).seed).toBeNull();
  });

  test('et løp på én runde går i mål etter én runde, og rekorden holdes for seg', async ({ page }) => {
    await open(page);
    await openRules(page);
    await page.locator('[data-do="laps"][data-i="0"]').click();
    await press(page, 'Escape');
    await press(page, 'Enter');
    await page.evaluate(() => window.__game.quiet());
    await advance(page, 3.2);
    await page.evaluate(() => window.__game.teleport(0, window.__game.game.track.length - 3));
    await page.keyboard.down('w');
    for (let i = 0; i < 12 && (await state(page)).state === 'racing'; i++) await advance(page, 0.5);
    await page.keyboard.up('w');
    expect((await state(page)).state).toBe('finished');
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('monstertruck.records.v2')));
    expect(saved.best).toBeNull();
    expect(saved.laps[1].best).toBeGreaterThan(0);
  });

  test('spillerne velger hver sin truck, opptatte hoppes over, og valget følger med i løpet', async ({ page }) => {
    await open(page, { query: 'ai=2' });
    await expect(page.locator('#lobby .rig canvas')).toHaveCount(2);
    await expect(page.locator('#bots .bot canvas')).toHaveCount(2);
    expect((await page.locator('#bots .bot').first().boundingBox()).width).toBeGreaterThan(20);
    await press(page, 'KeyE'); // truck 1 er opptatt av spiller 2, så den hoppes over
    await expect(car(page, 'l0')).toHaveText(TRUCKS[2].name);
    await press(page, 'Period'); // spiller 2 hopper over truck 2
    await expect(car(page, 'l1')).toHaveText(TRUCKS[3].name);
    await press(page, 'Comma');
    await expect(car(page, 'l1')).toHaveText(TRUCKS[1].name);
    await page.locator('#lobby .slot[data-key="l1"] .pick').last().click();
    await advance(page, 0.05);
    await expect(car(page, 'l1')).toHaveText(TRUCKS[3].name);
    const all = await page.locator('#lobby .rig, #bots .bot').evaluateAll((els) => els.map((e) => e.dataset.truck));
    expect(new Set(all).size).toBe(4);
    await press(page, 'Enter');
    const m = await models(page);
    expect(m.slice(0, 2)).toEqual([2, 3]);
    expect(new Set(m).size).toBe(4);
  });

  test('hver kontroller styrer sin egen spiller: □ bytter truck, L2 går ut og blir med', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { for (const i of [0, 1, 2]) window.__pads.connect(i); });
    await advance(page, 0.05);
    await tap(page, 2, 2);
    await expect(car(page, 'l2')).toHaveText(TRUCKS[3].name);
    await expect(car(page, 'l0')).toHaveText(TRUCKS[0].name);
    await tap(page, 1, 6);
    await expect(page.locator('#out .outseat')).toHaveCount(1);
    await expect(page.locator('#lobby .slot[data-key="l1"]')).toHaveCount(0);
    await tap(page, 1, 6);
    await expect(page.locator('#out .outseat')).toHaveCount(0);
  });

  test('valgene huskes til neste gang', async ({ page }) => {
    await open(page);
    await openTrack(page);
    await page.locator('.b-by').click();
    await advance(page, 0.05);
    await page.locator('[data-do="track"][data-i="3"]').click();
    await openRules(page);
    await page.locator('[data-do="laps"][data-i="0"]').click();
    await page.locator('[data-do="lvl"][data-i="2"]').click();
    await page.locator('.back').click();
    await press(page, 'KeyP');
    await press(page, 'KeyE');
    const before = await setup(page), name = await car(page, 'l0').textContent();
    await page.goto('/?manual=1');
    await page.waitForFunction(() => !!window.__game);
    await advance(page, 0.05);
    expect(await setup(page)).toEqual(before);
    await expect(chosen(page, 'lvl')).toHaveText('Vanskelig');
    await expect(chosen(page, 'laps')).toHaveText('1');
    await expect(car(page, 'l0')).toHaveText(name);
    await expect(page.locator('#out .outseat')).toHaveCount(1);
  });

  test('ødelagt lagring gir standardvalgene', async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('monstertruck.setup.v1', JSON.stringify({ setup: { biome: 'x', laps: -2 }, ai: 'mange', lvl: 'x', trucks: 7 })));
    await page.goto('/?manual=1');
    await page.waitForFunction(() => !!window.__game);
    await expect(chosen(page, 'biome')).toContainText('Tilfeldig');
    await expect(chosen(page, 'laps')).toHaveText('3');
    await expect(chosen(page, 'ai')).toHaveText('1');
    await expect(chosen(page, 'lvl')).toHaveText('Middels');
  });
});

test('en fjernspiller på samme nett ser vertens oppsett, endrer det og velger truck', async ({ browser }) => {
  const room = `t-${Date.now()}-oppsett`, errors = [];
  const openPage = async (role) => {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`/?room=${room}&role=${role}&manual=1&ai=0`);
    await page.waitForFunction(() => !!window.__game);
    return page;
  };
  const host = await openPage('host'), guest = await openPage('client');
  await expect(guest.locator('#menu')).toBeVisible({ timeout: 40_000 }); // første bilde kan ta lang tid uten skjermkort
  await expect(guest.locator('#start')).toHaveText('Verten starter løpet');
  await expect(guest.locator('#lobby .slot.me b')).toHaveText('Spiller 3 (deg)');
  await openTrack(guest);
  await guest.locator('.b-mane').click();
  await expect.poll(() => setup(host).then((s) => s.biome)).toBe('mane');
  await guest.locator('.back').click();
  await expect(guest.locator('.field.map')).toContainText('Månen');
  await guest.locator('#lobby .slot.me .pick').last().click();
  await expect(guest.locator('#lobby .slot.me .car strong')).toHaveText(TRUCKS[3].name);
  // Gjesten har ingen hovedmeny: Esc gjør ingenting, og hjelpen og lyden står øverst.
  await guest.keyboard.press('Escape');
  await advance(guest, 0.1);
  await expect(guest.locator('#home')).toBeHidden();
  await expect(guest.locator('#menu .back')).toBeHidden();
  await expect(guest.locator('#menu .tools button:visible')).toHaveCount(3);
  await expect(host.locator('#menu .tools')).toBeHidden();
  await expect(host.locator('#title')).toHaveText('Spill sammen');
  await host.keyboard.press('Enter');
  await advance(host, 0.2);
  expect(await models(host)).toEqual([0, 1, 3]);
  await expect.poll(() => models(guest)).toEqual([0, 1, 3]);
  expect(await guest.evaluate(() => window.__game.game.seed)).toBe(await host.evaluate(() => window.__game.game.seed));
  // Går verten tilbake til oppsettet, følger gjesten med.
  await host.keyboard.press('Escape');
  await advance(host, 0.05);
  await expect(guest.locator('#menu')).toBeVisible();
  await expect(guest.locator('.biome.b-mane')).toHaveClass(/on/);
  expect(errors).toEqual([]);
});
