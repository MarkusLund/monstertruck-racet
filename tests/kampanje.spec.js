import { test, expect } from '@playwright/test';
import { open, mockGamepads, advance, state, padSet, BTN } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';
import { TRUCKS } from '../src/sim/trucks.js';

// Kampanjen koblet sammen med verten: fra oppsettet, gjennom løpene og tilbake. Reglene testes i kampanje-regler.spec.js og
// skjermene i kampanje-skjerm.spec.js. Med SHOTS=mappe tas det bilder.
const SHOTS = process.env.SHOTS;
const KEY = 'monstertruck.kampanje.v1', SETUP = 'monstertruck.setup.v1', RECORDS = 'monstertruck.records.v1';
const CIRCLE = 1, SQUARE = 2;
const MAKRELL = TRUCKS.findIndex((t) => t.id === 'makrellen');

async function shot(page, name) {
  if (!SHOTS) return;
  await page.waitForTimeout(1500); // til introen, stjernene og poengene står stille
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}
const title = (page) => page.locator('#campaign h1');
const at = (page) => page.locator('#campaign .at');
const stored = (page, key) => page.evaluate((key) => JSON.parse(localStorage.getItem(key)), key);
const events = async (page) => (await stored(page, KEY))?.profiles[0].events ?? {};
const starsOn = (page) => page.locator('#campaign .big .got').count();
const press = async (page, key) => { await page.keyboard.press(key); await advance(page, 0.05); };
const tapPad = async (page, btn) => { await padSet(page, 0, btn, 1); await advance(page, 0.05); await padSet(page, 0, btn, 0); await advance(page, 0.05); };
// En lagring med én eller flere figurer. Reven er den første, og `raced` er løpene som er kjørt og stjernene i dem.
const raced = (...stars) => Object.fromEntries(stars.map((n, i) => [`fjord-${i + 1}`, { stars: n, tries: 1 }]));
const figure = (over = {}) => ({ id: 'a', figure: 'rev', lvl: 0, earned: 100, events: {}, ...over });
const saveOf = (...profiles) => ({ v: 1, active: profiles[0].id, profiles });
const REV = saveOf(figure());
const unlocked = () => saveOf(figure({ events: raced(1, 1, 1) })); // alle løpene er åpne
const store = (page, key, value) => page.addInitScript(([key, value]) => { if (!sessionStorage.getItem(`satt.${key}`)) { sessionStorage.setItem(`satt.${key}`, '1'); localStorage.setItem(key, value); } }, [key, typeof value === 'string' ? value : JSON.stringify(value)]);

// Nedtellingen og litt av løpet.
async function toRacing(page) {
  await advance(page, 3.3);
  expect((await state(page)).state).toBe('racing');
}

// Kjører truck `winner` over streken med de andre litt bak, og til resultatet kan trykkes på (wait).
async function finish(page, { winner = 0, coins = 0, wait = 1.7 } = {}) {
  await page.evaluate(([winner, coins]) => {
    const g = window.__game, { game } = g;
    game.trucks[0].score = coins;
    game.trucks.forEach((t, i) => g.teleport(i, game.track.length - (i === winner ? 4 : 30 + i * 8), 0, game.laps - 1));
    for (let n = 0; n < 80 && game.state === 'racing'; n++) {
      const t = game.trucks[winner];
      t.vx = Math.cos(t.theta) * 20; t.vz = Math.sin(t.theta) * 20;
      g.simulate(1 / 20);
    }
  }, [winner, coins]);
  const s = await state(page);
  expect(s).toMatchObject({ state: 'finished', winner });
  await advance(page, wait);
}

// Åpner et løp fra oppsettet og starter det.
async function startEvent(page, id) {
  await press(page, 'c');
  await page.locator(`#campaign [data-id="${id}"]`).click();
  await press(page, 'Enter');
  await expect(page.locator('#campaign')).toBeHidden();
}

const watch = (page) => { page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message)); return page; };
test.beforeEach(({ page }) => { watch(page); });
test.afterEach(({ page }) => { expect(page.errors, 'ingen JavaScript-feil').toEqual([]); });

test('hele kapitlet med tastatur, fra oppsettet til bossen er slått og tilbake', async ({ page }) => {
  await store(page, SETUP, { setup: { biome: 'by', seed: 14, deal: 3, laps: 3 }, ai: 2, lvl: 2, trucks: { l0: 7 }, alone: false });
  await open(page, { query: 'ai=2' });
  const setupBefore = await page.evaluate((k) => localStorage.getItem(k), SETUP);
  await press(page, 'c');
  await expect(title(page)).toHaveText('Hvem er du?');
  await page.locator('#campaign [data-id="ugle"]').click();
  await expect(title(page)).toHaveText('Fjorden');
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#campaign .card.locked')).toHaveCount(3);

  // Banen bak følger det anbefalte løpet.
  await page.waitForFunction(() => window.__game.game.seed === 407);
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Geitostrundkjøringa');
  await expect(page.locator('#campaign .truck strong')).toHaveText('Sirene'); // den fra oppsettet

  // Mellomrom starter også. Under løpet er det én rute, og introen viser målet.
  await press(page, 'Space');
  await expect(page.locator('#campaign')).toBeHidden();
  await expect(page.locator('#intro-name')).toHaveText('Geitostrundkjøringa');
  await expect(page.locator('#intro-hint')).toHaveText('2 runder · Bli nummer 2 for to stjerner, nummer 1 for tre');
  await expect(page.locator('.vp')).toHaveCount(1);
  let s = await state(page);
  expect(s.trucks).toHaveLength(4);
  expect(s.net).toMatchObject({ seed: 407, aiSlots: 3 });
  const models = await page.evaluate(() => window.__game.game.trucks.map((t) => t.model));
  expect(models[0]).toBe(7);
  expect(new Set(models).size).toBe(4);

  // Alle tastene for én spiller gjelder.
  await toRacing(page);
  for (const [gas, right] of [['w', 'd'], ['ArrowUp', 'ArrowRight']]) {
    await page.keyboard.down(gas); await page.keyboard.down(right);
    await advance(page, 0.3);
    s = await state(page);
    expect(s.trucks[0].steerIn, gas).toBeGreaterThan(0);
    await page.keyboard.up(gas); await page.keyboard.up(right);
  }

  // I mål som nummer to: lagret med en gang, uten den vanlige resultatskjermen, og så kampanjens.
  await finish(page, { winner: 1, coins: 12, wait: 0 });
  expect(await events(page)).toMatchObject({ 'fjord-1': { stars: 2, tries: 1 } });
  await advance(page, 1);
  await expect(page.locator('#results')).toBeHidden();
  await expect(page.locator('#campaign')).toBeHidden();
  await advance(page, 0.7);
  await expect(title(page)).toHaveText('To stjerner!');
  await expect(page.locator('#results')).toBeHidden();
  expect(await starsOn(page)).toBe(2);
  await expect(page.locator('#campaign .total')).toHaveText('Du har 92 poeng');
  expect((await events(page))['fjord-1'].tries).toBe(1); // én gang
  await shot(page, 'resultat-1440x900');

  // «Prøv igjen» starter med en gang.
  await page.locator('#campaign [data-do="retry"]').click();
  expect((await state(page)).state).toBe('countdown');
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect((await events(page))['fjord-1']).toMatchObject({ stars: 3, tries: 2, best: expect.any(Number) });

  // «Neste løp» er myntjakt: alene på banen.
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Fjordsløyfa');
  await expect.poll(async () => (await state(page)).net.seed).toBe(55);
  await press(page, 'Enter');
  await expect(page.locator('#intro-hint')).toHaveText('2 runder · Ta 15 mynter for to stjerner, 30 mynter for tre');
  await advance(page, 1);
  await shot(page, 'intro-mynter-1440x900');
  expect((await state(page)).trucks).toHaveLength(1);
  await toRacing(page);
  await finish(page, { coins: 31 });
  await expect(title(page)).toHaveText('Tre stjerner!');
  await expect(page.locator('#campaign .softer')).toHaveCount(0);

  // Løp 3: bossens truck er med som bot, uten evnen.
  await press(page, 'Enter');
  await press(page, 'Enter');
  expect(await page.evaluate(() => window.__game.game.trucks[1].model)).toBe(MAKRELL);
  expect(await page.evaluate(() => window.__game.host.boss)).toBe(null);
  await toRacing(page);
  await finish(page, { winner: 3 });

  // «Alle løpene» og bossen derfra.
  await page.locator('#campaign [data-do="chapter"]').click();
  await expect(page.locator('#campaign .card.locked')).toHaveCount(0);
  await expect(page.locator('#campaign .card.next')).toContainText('Kaptein Makrell');
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Kaptein Makrell');
  await press(page, 'Enter');
  await expect(page.locator('#intro-name')).toHaveText('Kaptein Makrell');
  await expect(page.locator('#intro-hint')).toHaveText('2 runder · Kjør ved siden av ham, ikke rett bak.');
  expect((await state(page)).trucks).toHaveLength(2);
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
  await shot(page, 'resultat-boss-1440x900');

  // Premiene: trucken og kapittelmønsteret, og så banneret.
  await expect(at(page)).toHaveText(/^Se premien!/);
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Du vant en ny truck!');
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Du vant et nytt mønster!');
  await press(page, 'Enter');
  await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!');
  await expect(page.locator('#campaign .sum')).toContainText('11/12');

  // Ut igjen: oppsettet, valgene og rekordene er som før.
  await press(page, 'Escape');
  await expect(page.locator('#campaign')).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  expect(await page.evaluate((k) => localStorage.getItem(k), SETUP)).toBe(setupBefore);
  expect(await stored(page, RECORDS)).toBe(null);
  expect(await page.evaluate(() => { const { ai, lvl, setup, off } = window.__game.host; return { ai, lvl, setup, off: [...off] }; }))
    .toEqual({ ai: 2, lvl: 2, setup: { biome: 'by', seed: 14, deal: 3, laps: 3 }, off: [] });

  // Et vanlig løp etterpå er som før: to spillere og to boter, en rute til hver og en rekord.
  await press(page, 'Enter');
  s = await state(page);
  expect(s.net).toMatchObject({ seed: 14, aiSlots: 2, slots: 4 });
  await expect(page.locator('.vp')).toHaveCount(4);
  await expect(page.locator('#intro-hint')).toHaveText('3 runder · Rakettstart: trykk gassen rett før GO, og hold');
  await toRacing(page);
  await finish(page);
  await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#winner-text')).toHaveText('Spiller 1 vant!');
  await expect(page.locator('#result-scores .who').nth(1)).toHaveText(/^(Spiller 2|Bot [12])$/);
  expect(await stored(page, RECORDS)).toMatchObject({ seeds: { s14: expect.any(Number) } });
  await press(page, 'Enter');
  expect((await state(page)).state).toBe('countdown');
  expect((await state(page)).net).toMatchObject({ seed: 14, slots: 4 });

  // Stjernene er der etter en ny innlasting.
  await page.reload();
  await page.waitForFunction(() => !!window.__game);
  await press(page, 'c');
  await expect(page.locator('#campaign .sum')).toContainText('11/12');
  await expect(page.locator('[data-id="fjord-1"] .star.on')).toHaveCount(3);
});

test('hele kapitlet med bare ✕ i menyene, fra figurvalget til oppsettet', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  const hint = page.locator('#menu [data-do="campaign"] .pad');
  await advance(page, 0.05);
  await expect(hint).toBeHidden();
  await page.evaluate(() => window.__pads.connect(0));
  await advance(page, 0.05);
  await expect(hint).toBeVisible();
  await tapPad(page, BTN.R2);
  await expect(title(page)).toHaveText('Hvem er du?');
  await tapPad(page, BTN.CROSS);
  await expect(title(page)).toHaveText('Fjorden');
  for (let n = 1; n <= 4; n++) {
    if (n === 1) await tapPad(page, BTN.CROSS);
    await tapPad(page, BTN.CROSS); // START
    await expect(page.locator('#campaign')).toBeHidden();
    await padSet(page, 0, BTN.R2, 1);
    await toRacing(page);
    expect((await state(page)).trucks[0].speed, 'R2 gir gass').toBeGreaterThan(0);

    // Knapper som holdes eller trykkes i målgangen trykker ikke på resultatet.
    await padSet(page, 0, BTN.CROSS, 1);
    await finish(page, { coins: 30, wait: 1.15 });
    await padSet(page, 0, BTN.CROSS, 0);
    for (let k = 0; k < 5; k++) { await tapPad(page, k % 2 ? SQUARE : BTN.CROSS); }
    await padSet(page, 0, BTN.R2, 0);
    await expect(title(page), `løp ${n}`).toHaveText(n < 4 ? 'Tre stjerner!' : 'Du slo Kaptein Makrell!');
    await advance(page, 0.5);
    await tapPad(page, BTN.CROSS);
  }
  await expect(title(page)).toHaveText('Du vant en ny truck!');
  await tapPad(page, BTN.CROSS);
  await expect(title(page)).toHaveText('Du vant et nytt mønster!');
  await tapPad(page, BTN.CROSS);
  await expect(page.locator('#campaign .sum')).toContainText('12/12');
  await expect(at(page)).toHaveText(/^Hjem/);
  await tapPad(page, BTN.CROSS);
  await expect(page.locator('#menu')).toBeVisible();
  await tapPad(page, BTN.R2);
  await expect(title(page)).toHaveText('Fjorden'); // premiene er sett
  await tapPad(page, CIRCLE);
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu .slot').first()).toContainText('Spiller 1'); // ○ tok ikke spilleren ut
  expect(await page.evaluate(() => window.__game.host.off.size)).toBe(0);
});

test('med to kontrollere styrer begge, og den som kjører får vibrasjon uansett hvilken hen holder', async ({ page }) => {
  await mockGamepads(page);
  await store(page, KEY, REV);
  await open(page);
  await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
  await advance(page, 0.05);
  for (const pad of [0, 1]) {
    await startEvent(page, 'fjord-1');
    await toRacing(page);
    await padSet(page, pad, BTN.R2, 1);
    await advance(page, 1);
    expect((await state(page)).trucks[0].speed, `kontroller ${pad + 1}`).toBeGreaterThan(5);
    await padSet(page, pad, BTN.R2, 0);
    for (let n = 0; n < 3; n++) await press(page, 'Escape');
  }
});

test('R2 på en Joy-Con og C med Cmd åpner ikke kampanjen, og hjelpen går foran', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  await page.evaluate(() => window.__pads.connect(0, { id: 'Joy-Con (L)' }));
  await tapPad(page, BTN.R2);
  await expect(page.locator('#menu [data-do="campaign"] .pad')).toBeHidden();
  await expect(page.locator('#campaign')).toBeHidden();
  for (const mod of ['Meta', 'Control']) {
    await page.keyboard.press(`${mod}+c`);
    await advance(page, 0.05);
    await expect(page.locator('#campaign'), mod).toBeHidden();
  }
  await press(page, 'h');
  await press(page, 'c');
  await expect(page.locator('#campaign')).toBeHidden();
  await press(page, 'h');
  await press(page, 'c');
  await expect(page.locator('#campaign')).toBeVisible();
});

test('tap mot bossen gir «Prøv igjen» først og roligere motstand', async ({ page }) => {
  await store(page, KEY, saveOf(figure({ help: 1, events: raced(1, 1, 1) })));
  await open(page);
  await startEvent(page, 'fjord-4');
  const level = () => page.evaluate(() => window.__game.host.plan.ais[0].level);
  const first = await level();
  await toRacing(page);
  await finish(page, { winner: 1 });
  await expect(page.locator('#campaign blockquote')).toContainText('vafler');
  await expect(at(page)).toHaveText(/^Prøv igjen/);
  await expect(page.locator('#campaign .softer')).toHaveText('Kaptein Makrell tar det litt roligere nå.');
  await shot(page, 'resultat-tap-1440x900');
  await press(page, 'Enter');
  expect(await level()).toBeLessThan(first);
  expect((await state(page)).state).toBe('countdown');
});

test('et avbrutt løp teller ikke, og Esc går ett steg om gangen', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page);
  await press(page, 'c');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Geitostrundkjøringa');
  expect((await state(page))).toMatchObject({ state: 'menu', net: { seed: 407, slots: 0 } });
  expect((await events(page))['fjord-1']).toBeUndefined();

  // Esc i målgangen gjør ingenting: løpet er lagret, og resultatet kommer.
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page, { wait: 0.3 });
  await press(page, 'Escape');
  expect((await state(page)).state).toBe('finished');
  await advance(page, 1.5);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect((await events(page))['fjord-1'].tries).toBe(1);

  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Fjorden');
  await page.locator('[data-id="fjord-2"]').click();
  await press(page, 'Escape');
  await expect(title(page)).toHaveText('Fjorden');
  await press(page, 'Escape');
  await expect(page.locator('#menu')).toBeVisible();
  await press(page, 'Escape'); // gjør ingenting i oppsettet
  await expect(page.locator('#menu')).toBeVisible();
});

test('truck og nivå velges på løpskortet, og bossen beholder trucken sin', async ({ page }) => {
  await store(page, KEY, saveOf(figure({ events: raced(1, 1, 1, 3), seen: ['truck:makrellen'] })));
  await open(page, { query: 'ai=1' });
  await press(page, 'c');
  await page.locator('[data-id="fjord-4"]').click();
  while ((await page.locator('#campaign .truck strong').textContent()) !== 'Makrellen') await page.locator('#campaign [data-do="truck"][data-d="1"]').click();
  await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
  const { profiles: [p] } = await stored(page, KEY);
  expect(p).toMatchObject({ lvl: 2, look: { truck: 'makrellen' } });
  await page.locator('#campaign [data-do="start"]').click(); // markøren står på nivået
  expect(await page.evaluate(() => window.__game.game.trucks.map((t) => t.model))).toEqual([MAKRELL, MAKRELL]);

  // Vertens eget oppsett har fortsatt sin truck og sitt nivå.
  await toRacing(page);
  for (let i = 0; i < 3; i++) await press(page, 'Escape');
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu .slot').first().locator('strong')).toHaveText('Glød');
  expect(await page.evaluate(() => window.__game.host.lvl)).toBe(1);
});

test('lydpanelet ligger over kampanjen og tar tastene', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page);
  await press(page, 'c');
  await press(page, 'l');
  await expect(page.locator('#sound')).toBeVisible();
  await press(page, 'Escape');
  await expect(page.locator('#sound')).toBeHidden();
  await expect(title(page)).toHaveText('Fjorden');
});

test('ødelagt lagring gir en ny start, og en nyere utgave sperrer', async ({ page, context }) => {
  await store(page, KEY, '{"v":1,"profiles":[{"id":3},');
  await open(page);
  await press(page, 'c');
  await press(page, 'Enter'); // figuren
  await page.locator('#campaign [data-id="fjord-1"]').click();
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect((await events(page))['fjord-1'].stars).toBe(3);

  const other = watch(await context.newPage()), newer = '{"v":9,"profiles":[]}';
  await store(other, KEY, newer);
  await open(other);
  await press(other, 'c');
  await expect(other.locator('#campaign .message')).toContainText('nyere utgave');
  await press(other, 'Enter');
  await expect(other.locator('#menu')).toBeVisible();
  expect(await other.evaluate((k) => localStorage.getItem(k), KEY)).toBe(newer);
  expect(other.errors).toEqual([]);
});

test('uten lagring kan kampanjen spilles, og skjermen sier fra', async ({ page }) => {
  await page.addInitScript(() => { Storage.prototype.setItem = () => { throw new Error('full'); }; });
  await open(page);
  await press(page, 'c');
  await expect(page.locator('#campaign .note')).toHaveText('Fremgangen blir ikke lagret her');
  await press(page, 'Enter'); // figuren
  await expect(title(page)).toHaveText('Fjorden');
  await expect(page.locator('#campaign .note')).toHaveText('Fremgangen blir ikke lagret her');
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await press(page, 'Escape');
  await expect(page.locator('#campaign .card.locked')).toHaveCount(2);
});

test('to på tastaturet i oppsettet: den første kjører alene i kampanjen, og er hen ute, tar den andre over', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page);
  await startEvent(page, 'fjord-1');
  expect(await page.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 0 });
  await press(page, 'Escape'); await press(page, 'Escape'); await press(page, 'Escape');
  await page.locator('#lobby [data-do="seat"][data-key="l0"]').click();
  await startEvent(page, 'fjord-1');
  expect(await page.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 1 });
  await toRacing(page);
  await page.keyboard.down('w');
  await advance(page, 0.5);
  expect((await state(page)).trucks[0].speed).toBeGreaterThan(2);
});

test('nettadressen: knappen laster siden som vert uten nett, og «Hjem» går tilbake til rommet', async ({ page }) => {
  await store(page, KEY, REV);
  const sockets = [];
  page.on('websocket', (w) => { if (w.url().includes('/ws')) sockets.push(w.url()); });
  const room = `k-${Date.now()}`;
  await page.goto(`/?role=client&manual=1&room=${room}`);
  await page.waitForFunction(() => !!window.__game);
  // Lobbyen på Cloudflare, der serveren er vert.
  const lobby = () => page.evaluate(() => {
    const m = { biome: null, seed: null, deal: 1, laps: 3 };
    window.__game.client.id ??= 1;
    Object.assign(window.__game.client, { status: 'lobby', slot: 0, n: 1, rdy: [0], cloud: true, trucks: [0], setup: m });
  });
  await lobby();
  await expect(page.locator('#menu [data-do="campaign"]')).toBeVisible();
  const before = sockets.length;
  await page.locator('#menu [data-do="campaign"]').click();
  await page.waitForURL(/kampanje/);
  await page.waitForFunction(() => window.__game?.role === 'host');
  await expect(title(page)).toHaveText('Fjorden');
  expect(new URL(page.url()).searchParams.get('room')).toBe(room);
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await expect(title(page)).toHaveText('Tre stjerner!');
  expect(sockets.length, 'ingen nettforbindelse').toBe(before);
  await page.locator('#campaign [data-do="chapter"]').click();
  await page.locator('#campaign [data-do="close"]').click();
  await page.waitForURL((u) => !u.searchParams.has('kampanje'));
  await page.waitForFunction(() => window.__game?.role === 'client');
  expect(new URL(page.url()).searchParams.get('room')).toBe(room);
});

test('?kampanje på localhost åpner kampanjen direkte', async ({ page }) => {
  await store(page, KEY, REV);
  await open(page, { query: 'kampanje' });
  await expect(title(page)).toHaveText('Fjorden');
  await advance(page, 0.05);
  await press(page, 'Escape');
  await page.waitForURL((u) => !u.searchParams.has('kampanje'));
  await page.waitForFunction(() => !!window.__game);
  await advance(page, 0.05);
  await expect(page.locator('#menu')).toBeVisible();
});

// Slik lagringen er på en enhet der bygg 2 (kampanjens første utgave) er brukt, og Kaptein Makrell er slått: én figur uten tegning.
const BUILD2 = '{"v":1,"active":"1q9x2k7","profiles":[{"id":"1q9x2k7","figure":null,"lvl":1,"help":0,"earned":643,"spent":0,"events":{"fjord-1":{"stars":3,"tries":2,"best":66.3},"fjord-2":{"stars":2,"tries":1},"fjord-3":{"stars":2,"tries":3},"fjord-4":{"stars":3,"tries":2,"best":89.4}},"owned":[],"look":{"truck":"glefs","color":null,"skin":null,"flame":null}}]}';
const LOOK = { truck: 'glefs', color: 'rosa', skin: 'tiger', flame: 'bla' };
const DRESSED = { earned: 2000, owned: ['farge:rosa', 'monster:tiger', 'flamme:bla'], look: LOOK };
const WON = { events: raced(3, 3, 3, 3), seen: ['truck:makrellen', 'skin:bolger'] };
const profiles = async (page) => (await stored(page, KEY)).profiles;
const colorOf = (page, selector) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).getPropertyValue('--c').trim());
const rider = (page, i) => page.evaluate((i) => { const { model, look } = window.__game.game.trucks[i]; return { model, look }; }, i);
const button = (page, what) => page.locator(`#campaign [data-do="${what}"]`).first();
const ROSA = '#ff7fc4', RED = '#ff6a50', BLUE = '#5aa2ff';

test.describe('Figurene og premiene', () => {
  test('den som slo bossen i bygg 2 velger et dyr, beholder alt og får se premiene én gang', async ({ page, context }) => {
    await store(page, KEY, BUILD2);
    await open(page);
    await press(page, 'c');
    await expect(title(page)).toHaveText('Hvem er du?');
    await expect(page.locator('#campaign .note')).toHaveText('Stjernene dine blir med til den du velger');
    // Å gå hjem uten å velge gjør ingenting.
    await press(page, 'Escape');
    await expect(page.locator('#menu')).toBeVisible();
    await press(page, 'c');
    await page.locator('#campaign [data-id="gaupe"]').click();
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await expect(page.locator('#campaign .message')).toContainText('Makrellen');
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Du vant et nytt mønster!');
    await expect(page.locator('#campaign .message')).toContainText('Bølger');
    await press(page, 'Escape'); // tilbake er også videre
    await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!');
    await expect(page.locator('#campaign .sum')).toHaveText('10/12643 poeng');
    const old = JSON.parse(BUILD2).profiles[0];
    expect(await profiles(page)).toEqual([{ ...old, figure: 'gaupe', seen: ['truck:makrellen', 'skin:bolger'] }]);
    await press(page, 'Enter');
    await expect(page.locator('#menu')).toBeVisible();

    // Aldri igjen: verken nå, etter en ny innlasting eller i en annen fane.
    await press(page, 'c');
    await expect(title(page)).toHaveText('Fjorden');
    await expect(page.locator('#campaign .cleared')).toBeHidden();
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await press(page, 'c');
    await expect(title(page)).toHaveText('Fjorden');
    const other = watch(await context.newPage());
    await open(other);
    await press(other, 'c');
    await expect(title(other)).toHaveText('Fjorden');
    expect(other.errors).toEqual([]);
  });

  test('«Kjør den nå» tar trucken på og går til det neste løpet, også når det er flere premier', async ({ page }) => {
    await store(page, KEY, BUILD2);
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="rev"]').click();
    await button(page, 'drive').click();
    await expect(title(page)).toHaveText('Du vant et nytt mønster!');
    await button(page, 'drive').click();
    await expect(title(page)).toHaveText('Fjordsløyfa'); // det første som mangler stjerner
    await expect(page.locator('#campaign .truck strong')).toHaveText('Makrellen');
    expect((await profiles(page))[0].look).toMatchObject({ truck: 'makrellen', skin: 'bolger' });
    await press(page, 'Enter');
    expect(await rider(page, 0)).toEqual({ model: MAKRELL, look: { color: 'rod', skin: 'bolger', flame: null } });
  });

  test('flere figurer: de blander ikke fremgangen, og man velger hvem som kjører når kampanjen åpnes', async ({ page }) => {
    await store(page, KEY, REV);
    await open(page);
    await press(page, 'c');
    await button(page, 'figures').click();
    await expect(title(page)).toHaveText('Hvem skal kjøre?');
    await press(page, 'Escape'); // tilbake til kapitlet
    await expect(title(page)).toHaveText('Fjorden');
    await button(page, 'figures').click();
    await page.locator('#campaign [data-id="ugle"]').click();
    await expect(page.locator('#campaign .sum')).toHaveText('0/120 poeng');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
    await page.locator('#campaign [data-do="help"][data-i="2"]').click();
    await press(page, 'Enter');
    await toRacing(page);
    await finish(page, { coins: 7 });
    await button(page, 'close').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(await profiles(page)).toMatchObject([{ figure: 'rev', lvl: 0, help: 0, earned: 100, events: {} }, { figure: 'ugle', lvl: 2, help: 2, earned: 127, events: { 'fjord-1': { stars: 3 } } }]);

    await press(page, 'c');
    await expect(title(page)).toHaveText('Hvem skal kjøre?');
    await expect(at(page)).toContainText('Ugle'); // den som var med sist
    await page.locator('#campaign [data-id="a"]').click();
    await expect(page.locator('#campaign .sum')).toHaveText('0/12100 poeng');
    expect(await stored(page, KEY)).toMatchObject({ active: 'a' });
  });

  test('«Hjem» fra resultatet mister ingenting: premien venter til neste gang', async ({ page }) => {
    await store(page, KEY, unlocked());
    await open(page);
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page);
    await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
    await button(page, 'close').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect((await events(page))['fjord-4']).toMatchObject({ stars: 3, tries: 1 });
    await press(page, 'c');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await press(page, 'Enter');
    await expect(page.locator('#campaign .cleared')).toBeVisible();
    await expect(at(page)).toHaveText(/^Hjem/);
  });

  test('står bossen for andre gang, er det ingen ny premie, men banneret kommer', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ ...WON, events: raced(2, 2, 2, 3) })));
    await open(page);
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page);
    await expect(at(page)).toHaveText(/^Alle løpene/);
    await press(page, 'Enter');
    await expect(page.locator('#campaign .cleared')).toBeVisible();
  });
});

test.describe('Garasjen', () => {
  test('kjøp med to trykk, og fargen er med på skjermene, i løpet og etter en ny innlasting', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ earned: 560 })));
    await open(page);
    await press(page, 'c');
    await expect(button(page, 'garage').locator('.news')).toBeVisible();
    await button(page, 'garage').click();
    await expect(title(page)).toHaveText('Garasjen');
    await expect(page.locator('#campaign .tabs .on')).toHaveText('Flamme'); // der det er noe å kjøpe
    await page.locator('#campaign [data-do="tab"][data-id="color"]').click();
    const rosa = page.locator('#campaign [data-id="rosa"]');
    await rosa.click();
    await expect(rosa).toContainText('Kjøp for');
    expect((await profiles(page))[0].owned ?? []).toEqual([]);
    // Et trykk på noe annet avbryter.
    await page.locator('#campaign [data-id="bla"]').click();
    await expect(rosa).not.toContainText('Kjøp for');
    await rosa.click();
    await rosa.click();
    await expect(page.locator('#campaign .sum')).toHaveText('260 poeng');
    expect((await profiles(page))[0]).toMatchObject({ earned: 560, owned: ['farge:rosa'], look: { truck: 'glod', color: 'rosa' } });
    // «Vanlig», det som er i bruk, det man har fra før og det man ikke har råd til.
    const color = async (id) => { await page.locator(`#campaign .item[data-id="${id}"]`).click(); return (await profiles(page))[0].look.color; };
    expect([await color(''), await color(''), await color('rosa'), await color('rosa'), await color('turkis')]).toEqual([null, null, 'rosa', 'rosa', 'rosa']);
    await page.locator('#campaign [data-do="tab"][data-id="skin"]').click();
    await page.locator('#campaign [data-id="bolger"]').click(); // låst
    expect((await profiles(page))[0].look.skin).toBe(null);
    await expect(page.locator('#campaign .sum')).toHaveText('260 poeng');

    // Tilbake dit man kom fra. Poengene er de som er igjen, og på løpskortet er trucken rosa.
    await press(page, 'Escape');
    await expect(page.locator('#campaign .sum')).toHaveText('0/12260 poeng');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    expect(await colorOf(page, '#campaign .truck .side')).toBe(ROSA);
    await button(page, 'trucks').click();
    await expect(title(page)).toHaveText('Velg truck');
    await expect(page.locator('#campaign .item.locked')).toHaveCount(1); // Makrellen
    await page.locator('#campaign [data-id="troll"]').click();
    await page.locator('#campaign [data-do="back"][data-id="done"]').click();
    await expect(title(page)).toHaveText('Geitostrundkjøringa');
    await expect(page.locator('#campaign .truck strong')).toHaveText('Troll');

    await press(page, 'Enter');
    expect(await rider(page, 0)).toEqual({ model: 2, look: { color: 'rosa', skin: null, flame: null } });
    expect(await colorOf(page, '.vp0')).toBe(ROSA);
    await toRacing(page);
    await finish(page, { coins: 3 });
    await expect(page.locator('#campaign .total')).toHaveText('Du har 383 poeng');
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await startEvent(page, 'fjord-1');
    expect((await rider(page, 0)).look.color).toBe('rosa');
  });

  test('en blå spiller møter ikke en blå boss, og kortet viser den fargen bossen får', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ events: raced(1, 1, 1), look: { color: 'bla' } })));
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="fjord-4"]').click();
    expect(await colorOf(page, '#campaign .boss .side')).toBe(RED);
    await press(page, 'Enter');
    expect([(await rider(page, 0)).look.color, (await rider(page, 1)).look.color]).toEqual(['bla', 'rod']);
  });
});

test.describe('Kjørehjelpen', () => {
  test('med hjelp kjører trucken av seg selv, og spilleren styrer, bremser og hopper', async ({ page }) => {
    await store(page, KEY, REV);
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await page.locator('#campaign [data-do="help"][data-i="2"]').click();
    expect((await profiles(page))[0].help).toBe(2);
    await press(page, 'Enter');
    await toRacing(page);
    await page.evaluate(() => window.__game.simulate(12));
    const s = (await state(page)).trucks[0];
    expect(s.dist).toBeGreaterThan(120);
    expect(s.offTime).toBeLessThan(1);
    await page.keyboard.down('s');
    await advance(page, 1.5);
    expect((await state(page)).trucks[0].speed).toBeLessThan(s.speed - 3);
    await page.keyboard.up('s');

    // Uten hjelp står den, og et vanlig løp har aldri hjelp.
    for (let i = 0; i < 3; i++) await press(page, 'Escape');
    await press(page, 'Enter');
    await toRacing(page);
    await page.evaluate(() => { window.__game.quiet(); window.__game.simulate(4); });
    expect((await state(page)).trucks[0].speed).toBeLessThan(1);
  });

  test('et helt løp på ekte: med «Mye» kommer den som ikke gjør noe i mål, og «Hjem» går til oppsettet', async ({ page }) => {
    test.setTimeout(120_000);
    await store(page, KEY, saveOf(figure({ help: 2 })));
    await open(page);
    await startEvent(page, 'fjord-1');
    for (let i = 0; i < 40 && (await state(page)).state !== 'finished'; i++) await page.evaluate(() => { for (let n = 0; n < 50 && window.__game.game.state !== 'finished'; n++) window.__game.simulate(0.1); });
    const { state: at, trucks } = await state(page);
    expect(at).toBe('finished');
    expect(trucks[0].lap, 'er på siste runde').toBe(2);
    await advance(page, 1.7);
    expect((await events(page))['fjord-1']).toMatchObject({ tries: 1, stars: trucks[0].place === 1 ? 3 : trucks[0].place === 2 ? 2 : 1 });
    await button(page, 'close').click();
    await expect(page.locator('#menu')).toBeVisible();
    expect(await page.evaluate(() => window.__game.host.assists.length && window.__game.host.plan)).toBe(null);
  });

  test('etter det første tapet går «Prøv igjen» innom kortet, der hjelpen tilbys', async ({ page }) => {
    await store(page, KEY, unlocked());
    await open(page);
    await startEvent(page, 'fjord-4');
    await toRacing(page);
    await finish(page, { winner: 1 });
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Kaptein Makrell');
    await expect(page.locator('#campaign .help .offer')).toContainText('Prøv hjelp');
    await expect(at(page)).toHaveText(/^START/);
    await press(page, 'Enter');
    await toRacing(page);
    await finish(page, { winner: 1 });
    await press(page, 'Enter'); // ett tilbud er nok
    expect((await state(page)).state).toBe('countdown');
  });
});

test.describe('Medspilleren', () => {
  const two = () => saveOf(figure({ events: raced(1, 1, 1) }), figure({ id: 'b', figure: 'ugle', lvl: 2, help: 0, earned: 50, look: { truck: 'glefs', color: 'rosa' }, owned: ['farge:rosa'], events: raced(1, 1, 1) }));

  test('to kontrollere, to ruter og hver sin truck, og begge får stjernene og premien', async ({ page }) => {
    await mockGamepads(page);
    await store(page, KEY, two());
    await open(page);
    await page.evaluate(() => {
      window.__buzz = [];
      for (const i of [0, 1]) window.__pads.connect(i, { vibrationActuator: { playEffect: async () => window.__buzz.push(i) } });
    });
    await press(page, 'c');
    await press(page, 'Enter'); // reven
    await page.locator('#campaign [data-id="fjord-4"]').click();
    await expect(page.locator('#campaign .join')).toHaveText('Bli medKontroller 2');
    await button(page, 'mate').click();
    await expect(page.locator('#campaign .mate')).toContainText('Ugle');
    expect(await colorOf(page, '#campaign .mate .side')).toBe(ROSA);
    // Figuren byttes til en gjest og tilbake.
    await button(page, 'mateFigure').click();
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await button(page, 'mateFigure').click();
    await expect(page.locator('#campaign .mate')).toContainText('Ugle');

    await button(page, 'start').click();
    let s = await state(page);
    expect(s.trucks).toHaveLength(3);
    expect(s.net.aiSlots).toBe(1);
    await expect(page.locator('.vp')).toHaveCount(2);
    expect([await colorOf(page, '.vp0'), await colorOf(page, '.vp1')]).toEqual([RED, ROSA]);
    expect(await rider(page, 1)).toEqual({ model: 5, look: { color: 'rosa', skin: null, flame: null } });
    await expect(page.locator('.rc-list')).toContainText('Kaptein Makrell');
    expect(await page.evaluate(() => window.__game.host.plan.ais[0].level)).toBeCloseTo(-0.8 + 0.2, 5); // litt sterkere mot to

    // Hver kontroller styrer sin egen, og bare den vibrerer.
    await toRacing(page);
    await padSet(page, 1, BTN.R2, 1);
    await advance(page, 1);
    s = await state(page);
    expect([s.trucks[0].speed < 1, s.trucks[1].speed > 5]).toEqual([true, true]);
    await padSet(page, 1, BTN.R2, 0);
    await padSet(page, 0, BTN.R2, 1);
    await advance(page, 1);
    expect((await state(page)).trucks[0].speed).toBeGreaterThan(5);
    await padSet(page, 0, BTN.R2, 0);
    for (const i of [0, 1]) {
      await page.evaluate((truck) => { window.__game.simulate(1); window.__buzz.length = 0; window.__game.game.events.push({ type: 'finish', truck }); window.__game.simulate(1 / 60); }, i);
      expect(new Set(await page.evaluate(() => window.__buzz)), `vibrasjon til truck ${i}`).toEqual(new Set([i]));
    }

    // Medspilleren vinner foran bossen, og spilleren er sist.
    await page.evaluate(() => { window.__game.game.trucks[1].score = 9; });
    await finish(page, { winner: 1, coins: 20 });
    await expect(title(page)).toHaveText('Dere slo Kaptein Makrell!');
    await expect(page.locator('#campaign .points .mate')).toContainText('Ugle +229');
    const [rev, ugle] = await profiles(page);
    expect(rev).toMatchObject({ earned: 100 + 20 + 120 + 100, events: { 'fjord-4': { stars: 3, tries: 1 } } });
    expect(ugle).toMatchObject({ lvl: 2, earned: 50 + 9 + 120 + 100, events: { 'fjord-4': { stars: 3, tries: 1 } } });

    // Reven ser premien nå, og ugla når hun selv åpner kampanjen.
    await press(page, 'Enter');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await press(page, 'Enter');
    await button(page, 'figures').click();
    await page.locator('#campaign [data-id="b"]').click();
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    // Når kampanjen er lukket, er alt som før.
    await button(page, 'close').click();
    await expect(page.locator('#menu .slot:not(.empty)')).toHaveCount(2);
    await startEvent2(page, 'fjord-1');
    await expect(page.locator('.vp')).toHaveCount(1);
  });

  // Åpner et løp når det er flere figurer å velge mellom.
  async function startEvent2(page, id) {
    await press(page, 'c');
    await press(page, 'Enter');
    await page.locator(`#campaign [data-id="${id}"]`).click();
    await press(page, 'Enter');
  }

  test('en gjest på tastaturet: egne taster til begge, og bare spilleren får stjerner', async ({ page }) => {
    await store(page, KEY, REV);
    await open(page);
    await press(page, 'c');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toContainText('Piltaster + høyre ⇧');
    await button(page, 'mate').click();
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await press(page, 'Enter');
    expect((await state(page)).trucks).toHaveLength(5);
    await toRacing(page);
    await page.keyboard.down('ArrowUp');
    await advance(page, 1);
    let s = await state(page);
    expect([s.trucks[0].speed < 1, s.trucks[1].speed > 5]).toEqual([true, true]);
    await page.keyboard.up('ArrowUp');
    await page.keyboard.down('w');
    await advance(page, 1);
    s = await state(page);
    expect(s.trucks[0].speed).toBeGreaterThan(5);
    await page.keyboard.up('w');
    await finish(page, { winner: 1, coins: 5 });
    await expect(title(page)).toHaveText('Tre stjerner!');
    await expect(page.locator('#campaign .points .mate')).toHaveCount(0);
    expect(await profiles(page)).toMatchObject([{ earned: 100 + 5 + 120, events: { 'fjord-1': { stars: 3 } } }]);
    expect((await profiles(page))[0].events['fjord-1'].best).toEqual(expect.any(Number)); // laget vant

    // Medspilleren blir med videre til hen tas ut.
    await press(page, 'Enter');
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await button(page, 'mate').click();
    await press(page, 'Enter');
    expect((await state(page)).trucks).toHaveLength(1);
  });

  test('slås kontrolleren til medspilleren av, er hen ute til den er tilbake', async ({ page }) => {
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page);
    const pads = async (...slots) => { await page.evaluate((slots) => window.__native('pads', slots.map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))), slots); await advance(page, 0.05); };
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toHaveCount(0); // bare én å styre med
    await pads(0, 1);
    await button(page, 'mate').click();
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await pads(0);
    await expect(page.locator('#campaign .mate')).not.toContainText('Gjest');
    await pads(0, 1);
    await expect(page.locator('#campaign .mate')).toContainText('Gjest');
    await pads(0);
    await button(page, 'start').click();
    await expect(page.locator('.vp')).toHaveCount(1);
  });
});

test.describe('Vanlig spill', () => {
  const name = (page, i = 0) => page.locator('#menu .slot').nth(i).locator('strong');
  const next = (page, i = 0, d = 1) => page.locator('#menu .slot').nth(i).locator(`[data-do="truck"][data-d="${d}"]`).click();

  test('man blar i de frie, så Makrellen og så «Min truck» til hver figur, og fargen følger spilleren', async ({ page }) => {
    await store(page, KEY, saveOf(figure({ ...WON, ...DRESSED }), figure({ id: 'b', figure: 'sel', earned: 0 })));
    await open(page, { query: 'ai=1' });
    await advance(page, 0.05);
    expect(await colorOf(page, '#menu .slot')).toBe(RED);
    const seen = [];
    for (let i = 0; i < 12; i++) { seen.push(await name(page).textContent()); await next(page); await advance(page, 0.05); }
    // Storm er spiller 2 sin.
    expect(seen).toEqual(['Glød', 'Troll', 'Torden', 'Rabalder', 'Glefs', 'Berserk', 'Sirene', 'Tøffe', 'Trehorn', 'Makrellen', 'GlefsRev', 'Glød']);
    await next(page, 0, -1);
    await next(page, 0, -1);
    await advance(page, 0.05);
    await expect(name(page)).toHaveText('GlefsRev');
    expect(await colorOf(page, '#menu .slot')).toBe(ROSA);
    expect(await rider(page, 0)).toMatchObject({ model: 5, look: { color: 'rosa', skin: 'tiger', flame: 'bla' } });
    // Spiller 2 får verken samme truck eller lignende farge.
    for (let i = 0; i < 4; i++) { await next(page, 1); await advance(page, 0.05); }
    await expect(name(page, 1)).toHaveText('Berserk');
    await shot(page, 'oppsett-min-truck-1440x900');

    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    await advance(page, 0.05);
    await expect(name(page)).toHaveText('GlefsRev');
    await press(page, 'Enter');
    expect(await rider(page, 0)).toMatchObject({ model: 5, look: { color: 'rosa', skin: 'tiger', flame: 'bla' } });
    expect([await colorOf(page, '.vp0'), await colorOf(page, '.vp1'), await colorOf(page, '.vp2')]).toEqual([ROSA, BLUE, '#4fd36a']);
    await toRacing(page);
    const list = page.locator('.rc-list li', { hasText: 'Spiller 1' });
    expect(await list.evaluate((el) => getComputedStyle(el).getPropertyValue('--c').trim())).toBe(ROSA);
    // På kartet er trucken også rosa.
    const pink = await page.evaluate(() => {
      const c = document.querySelector('.rc-map'), { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let n = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] === 0xff && data[i + 1] === 0x7f && data[i + 2] === 0xc4) n++;
      return n;
    });
    expect(pink).toBeGreaterThan(20);
    await finish(page);
    await expect(page.locator('#winner-text')).toHaveCSS('color', 'rgb(255, 127, 196)');
    expect(await colorOf(page, '#result-scores tr.first')).toBe(ROSA);
  });

  test('uten fremgang er det bare de ti frie og plassens farger, og et gammelt valg av en låst truck gjelder ikke', async ({ page }) => {
    await store(page, SETUP, { trucks: { l0: MAKRELL, l1: 'min:borte' }, alone: true });
    await open(page, { query: 'ai=4' });
    await advance(page, 0.05);
    await expect(name(page)).toHaveText('Glød');
    const seen = new Set();
    for (let i = 0; i < 12; i++) { seen.add(await name(page).textContent()); await next(page); await advance(page, 0.05); }
    expect(seen.size).toBe(10);
    expect(await page.locator('#menu .slot').evaluateAll((all) => all.map((el) => getComputedStyle(el).getPropertyValue('--c').trim()))).toEqual([RED, BLUE, '#4fd36a', '#ffc83a', '#b678ff']);
  });
});

test.describe('Andre enheter', () => {
  test.describe.configure({ timeout: 300_000 });
  const wait = (page, fn, arg) => page.waitForFunction(fn, arg, { timeout: 90_000 });
  async function openPage(browser, url, viewport) {
    const page = watch(await (await browser.newContext({ viewport })).newPage());
    await page.goto(url);
    await wait(page, () => !!window.__game);
    return page;
  }

  test('en fjernspiller ser på, forstyrrer ikke, og kan koble til midt i', async ({ browser }) => {
    const room = `k-${Date.now()}-f`, small = { width: 480, height: 300 };
    const host = await openPage(browser, `/?room=${room}&role=host&manual=1&ai=0`, { width: 640, height: 400 });
    const client = await openPage(browser, `/?room=${room}&role=client&manual=1`, small);
    await wait(host, () => window.__game.host.peers.size === 1);
    await wait(client, () => window.__game.client.status === 'lobby' && window.__game.client.slot !== null);
    await expect(client.locator('#menu')).toBeVisible();
    const setup = await host.evaluate(() => JSON.stringify(window.__game.host.setup));

    // Verten i kampanjeskjermene: fjernspilleren får beskjed, og kan ikke endre noe.
    await host.evaluate((v) => localStorage.setItem('monstertruck.kampanje.v1', v), JSON.stringify(unlocked()));
    await press(host, 'c');
    await wait(client, () => window.__game.client.status === 'campaign');
    await expect(client.locator('#menu')).toBeHidden();
    await expect(client.locator('#client-status')).toContainText('Verten spiller kampanjen');
    await expect(client.locator('#client-you')).toHaveText('');
    await host.locator('[data-id="fjord-4"]').click();
    await press(host, 'Enter');
    await host.evaluate(() => {
      const iv = setInterval(() => window.__game.simulate(1 / 20), 50);
      window.__stop = () => clearInterval(iv);
    });
    await expect(host.locator('.vp')).toHaveCount(1);
    await wait(client, () => window.__game.client.status === 'spectate' && window.__game.game.state !== 'menu');
    await expect(client.locator('.vp')).toHaveCount(2);
    await expect(client.locator('.rc-list')).toContainText('Kaptein Makrell');
    await expect(client.locator('.rc-badge')).toHaveText('Tilskuer');

    // En til kobler til midt i løpet.
    await wait(host, () => window.__game.game.state === 'racing');
    const late = await openPage(browser, `/?room=${room}&role=client&manual=1`, small);
    await wait(late, () => window.__game.client.status === 'spectate' && !!window.__game.client.cur);
    await expect(late.locator('.vp')).toHaveCount(2);
    await expect(late.locator('.rc-list')).toContainText('Kaptein Makrell');
    await expect(host.locator('.vp')).toHaveCount(1);
    expect(await host.evaluate(() => window.__game.host.slots.length)).toBe(2);

    await host.evaluate(() => window.__stop());
    await finish(host, { winner: 1 });
    await wait(client, () => window.__game.game.state === 'finished');
    await expect(client.locator('#winner-text')).toHaveText('Kaptein Makrell vant!');
    expect(await stored(client, RECORDS)).toBe(null);
    await expect(title(host)).toHaveText('Bra kjørt!');

    // Tilbake til kortet og oppsettet: fjernspilleren er med i lobbyen igjen.
    await press(host, 'Escape');
    await wait(client, () => window.__game.client.status === 'campaign');
    await expect(client.locator('#results')).toBeHidden();
    await press(host, 'Escape');
    await wait(client, () => window.__game.client.status === 'lobby' && window.__game.client.slot !== null);
    await expect(client.locator('#menu')).toBeVisible();
    expect(await host.evaluate(() => JSON.stringify(window.__game.host.setup))).toBe(setup);
    for (const p of [host, client, late]) expect(p.errors).toEqual([]);
  });

  test('en telefon som kobler til midt i, tar verken løpet, plassen eller kampanjemerket, og eldre apper slipper bildet', async ({ context }) => {
    const host = watch(await context.newPage());
    await mockApp(host);
    await store(host, KEY, unlocked());
    await openApp(host);
    await host.evaluate(() => { window.__native('hosting', true, null, 'ABC234'); window.__native('peer', 1, true); });
    await advance(host, 0.05);
    await startEvent(host, 'fjord-4');
    await toRacing(host);
    const lobbies = () => host.evaluate(() => window.__posts.splice(0).filter((m) => m.c === 'send' && m.to === 1).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'lobby'));
    await lobbies();
    await host.evaluate(() => { window.__native('peer', 2, true); window.__native('data', 2, JSON.stringify({ t: 'pad' })); });
    await advance(host, 0.05);
    const during = await lobbies();
    expect(during.length).toBeGreaterThan(0);
    for (const m of during) expect(m).toMatchObject({ you: -1, state: 'racing', camp: { boss: 'makrell' } });

    // Avbrutt: først den vanlige menytilstanden, som en eldre app kjenner, så kampanjen.
    await press(host, 'Escape');
    expect((await lobbies()).map((m) => m.state)).toEqual(['menu', 'campaign']);
    await press(host, 'Enter');
    expect(await host.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 0 });
    expect(host.errors).toEqual([]);
  });

  test('meldinger fra en fjernspiller endrer verken kampanjen eller oppsettet', async ({ context }) => {
    const host = watch(await context.newPage());
    await mockApp(host);
    await store(host, KEY, REV);
    await openApp(host);
    await host.evaluate(() => { window.__native('hosting', true, null, 'ABC234'); window.__native('peer', 1, true); });
    await advance(host, 0.05);
    await press(host, 'c');
    const look = () => host.evaluate(() => JSON.stringify([window.__game.host.setup, window.__game.host.ai, window.__game.host.lvl, window.__game.campaign.truck, window.__game.game.state]));
    const before = await look();
    await host.evaluate(() => {
      for (const m of [{ t: 'set', set: { laps: 5 } }, { t: 'ai', n: 3, lvl: 2 }, { t: 'truck', d: 1 }, { t: 'start' }, { t: 'nav', d: 'ok' }, { t: 'menu' }]) window.__native('data', 1, JSON.stringify(m));
    });
    await advance(host, 0.05);
    expect(await look()).toBe(before);
    await expect(title(host)).toHaveText('Fjorden');
    expect(host.errors).toEqual([]);
  });
});

test.describe('Appen', () => {
  test.use({ hasTouch: true });

  test('med berøring på 844×390, og «Avslutt» går til løpskortet', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page, 'ai=2');
    await advance(page, 0.05);
    const tap = async (what) => { await page.locator(`#campaign [data-do="${what}"]`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await expect(title(page)).toHaveText('Fjorden');
    await page.locator('#campaign [data-id="fjord-1"]').tap();
    await tap('start');
    await advance(page, 1);
    await expect(page.locator('#touch')).toBeVisible();
    await expect(page.locator('#intro-hint')).toBeVisible();
    await shot(page, 'intro-app-844x390');
    await toRacing(page);
    await page.locator('#quit').tap();
    await advance(page, 0.05);
    await page.locator('#quit').tap();
    await advance(page, 0.05);
    await expect(title(page)).toHaveText('Geitostrundkjøringa');
    await expect(page.locator('#touch')).toBeHidden();
    expect((await events(page))['fjord-1']).toBeUndefined();

    await tap('start');
    await toRacing(page);
    await finish(page, { coins: 22, wait: 1.3 });
    await expect(title(page)).toHaveText('Tre stjerner!');
    await tap('next'); // tommelen som traff rett etter mål
    await expect(title(page)).toHaveText('Tre stjerner!');
    await advance(page, 0.4);
    await shot(page, 'resultat-app-844x390');
    await tap('next');
    await expect(title(page)).toHaveText('Fjordsløyfa');
    await tap('back');
    await tap('close');
    await expect(page.locator('#menu')).toBeVisible();
  });

  test('fra figurvalget, over bossen og hjem til oppsettet med bare berøring på 844×390', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await store(page, KEY, BUILD2.replace('"fjord-4":{"stars":3,"tries":2,"best":89.4}', '"fjord-4":{"stars":1,"tries":1}'));
    await store(page, SETUP, { setup: { biome: 'by', seed: 14, deal: 3, laps: 3 }, ai: 2, lvl: 2, trucks: { l0: 7 } });
    await openApp(page, 'ai=2&lvl=2');
    await advance(page, 0.05);
    const setup = () => page.evaluate((k) => [localStorage.getItem(k), window.__game.host.ai, window.__game.host.lvl, JSON.stringify(window.__game.host.setup), [...window.__game.host.off].join()], SETUP);
    const before = await setup();
    const tap = async (selector) => { await page.locator(`#campaign ${selector}`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await advance(page, 0.05);
    await expect(title(page)).toHaveText('Hvem er du?');
    await shot(page, '1-figurvalg');
    await tap('[data-id="rev"]');
    await expect(title(page)).toHaveText('Fjorden');
    await shot(page, '2-kapittel');
    await tap('[data-id="fjord-4"]');
    await shot(page, '3-lopskort-boss');

    // Truckene, og garasjen med et kjøp.
    await tap('[data-do="trucks"]');
    await shot(page, '4-velg-truck');
    await tap('[data-id="troll"]');
    await tap('[data-id="done"]');
    await expect(title(page)).toHaveText('Kaptein Makrell');
    await tap('[data-do="back"]');
    await tap('[data-do="garage"]');
    await tap('[data-id="bla"]'); // en flamme
    await expect(page.locator('#campaign .item.armed')).toContainText('Kjøp for');
    await tap('[data-id="bla"]');
    await expect(page.locator('#campaign .sum')).toHaveText('393 poeng');
    await tap('[data-id="color"]');
    await tap('[data-do="sheet"][data-d="1"]');
    await tap('[data-id="rosa"]');
    await tap('[data-id="rosa"]');
    await expect(page.locator('#campaign .sum')).toHaveText('93 poeng');
    await shot(page, '5-garasje');
    await tap('[data-do="back"]');
    await tap('[data-id="fjord-4"]');
    await tap('[data-do="start"]');
    await toRacing(page);
    await shot(page, '6-lop');
    await finish(page, { coins: 22 });
    await expect(title(page)).toHaveText('Du slo Kaptein Makrell!');
    await shot(page, '7-resultat');
    await tap('[data-do="next"]');
    await expect(title(page)).toHaveText('Du vant en ny truck!');
    await shot(page, '8-premie');
    await tap('[data-do="next"]');
    await expect(title(page)).toHaveText('Du vant et nytt mønster!');
    await shot(page, '9-premie-monster');
    await tap('[data-do="next"]');
    await expect(page.locator('#campaign .cleared')).toContainText('Du har klart Fjorden!');
    await shot(page, '10-kapittel-klart');
    await tap('.cleared [data-do="close"]');
    await expect(page.locator('#campaign')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
    expect(await setup()).toEqual(before);
    await shot(page, '11-oppsettet');

    // Makrellen og «Min truck» er med når barnet blar her.
    const next = page.locator('#menu .slot').first().locator('[data-do="truck"][data-d="1"]'), names = [];
    for (let i = 0; i < 12; i++) { names.push(await page.locator('#menu .slot strong').first().textContent()); await next.tap(); await advance(page, 0.05); }
    expect(names).toContain('Makrellen');
    expect(names).toContain('TrollRev');
    while ((await page.locator('#menu .slot strong').first().textContent()) !== 'TrollRev') { await next.tap(); await advance(page, 0.05); }
    await shot(page, '12-oppsettet-min-truck');
  });

  test('to spillere på 844×390: løpskortet, to ruter og resultatet', async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await mockApp(page);
    await store(page, KEY, saveOf(figure({ ...DRESSED, events: raced(3, 1, 1) }), figure({ id: 'b', figure: 'ugle', help: 1, look: { truck: 'troll', color: 'turkis' }, owned: ['farge:turkis'], events: raced(1, 1, 1) })));
    await openApp(page);
    await page.evaluate(() => window.__native('pads', [0, 1].map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))));
    await advance(page, 0.05);
    const tap = async (selector) => { await page.locator(`#campaign ${selector}`).first().tap(); await advance(page, 0.05); };
    await page.locator('#menu [data-do="campaign"]').tap();
    await advance(page, 0.05);
    await shot(page, '13-hvem-skal-kjore');
    await tap('[data-id="a"]');
    await tap('[data-id="fjord-1"]');
    await shot(page, '14-lopskort-bli-med');
    await tap('[data-do="mate"]');
    await shot(page, '15-lopskort-medspiller');
    await tap('[data-do="back"]');
    await tap('[data-id="fjord-4"]');
    await shot(page, '16-lopskort-boss-medspiller');
    await tap('[data-do="start"]');
    await toRacing(page);
    await expect(page.locator('.vp')).toHaveCount(2);
    await shot(page, '17-lop-medspiller');
    expect(await page.evaluate(() => window.__game.host.assists.map(Boolean))).toEqual([false, true, false]); // hver sin kjørehjelp
    await finish(page, { winner: 1, coins: 12 });
    await expect(page.locator('#campaign .points .mate')).toContainText('Ugle');
    await shot(page, '18-resultat-medspiller');
  });

  test('er localStorage tømt, kommer fremgangen fra kopien i Swift, og alt som lagres sendes dit', async ({ page }) => {
    await mockApp(page);
    await page.addInitScript((text) => { if (!sessionStorage.getItem('monstertruck-bro-lagret')) window.__saved = text; }, JSON.stringify(saveOf(figure({ ...WON }))));
    await openApp(page);
    // Trucken er der i vanlig spill før kampanjen er åpnet.
    expect(await page.evaluate(() => window.__game.campaign.choices().map((c) => c.wish))).toContain(MAKRELL);
    expect(await profiles(page)).toMatchObject([{ id: 'a', figure: 'rev', seen: WON.seen }]);
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await expect(title(page)).toHaveText('Fjorden');
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await page.locator('#campaign [data-do="lvl"][data-i="1"]').click();
    const saves = () => page.evaluate(() => window.__posts.filter((m) => m.c === 'save').map((m) => m.text));
    expect((await saves()).at(-1)).toBe(await page.evaluate((k) => localStorage.getItem(k), KEY));
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    expect(await profiles(page)).toMatchObject([{ id: 'a', lvl: 1, events: { 'fjord-4': { stars: 3 } } }]);
  });

  test('to telefoner som kontrollere: medspilleren har sin egen rute, truck og plass på telefonen', async ({ page }) => {
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page);
    await page.evaluate(() => {
      window.__native('hosting', true, null, 'ABC234');
      for (const id of [1, 2]) { window.__native('peer', id, true); window.__native('data', id, JSON.stringify({ t: 'pad', v: 1 })); }
    });
    const from = async (id, msg) => { await page.evaluate(([id, text]) => window.__native('data', id, text), [id, JSON.stringify(msg)]); await advance(page, 0.3); };
    const status = (id) => page.evaluate((id) => window.__posts.filter((m) => m.c === 'send' && m.to === id).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'padst').at(-1), id);
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toHaveText('Bli medTelefon');
    await button(page, 'mate').click();
    await advance(page, 0.3);
    expect(await status(1)).toMatchObject({ st: 'menu', slot: 0 });
    const before = await status(2);
    expect(before).toMatchObject({ st: 'menu', slot: 1 });
    // Hver telefon blar i sin egen truck.
    const own = await page.locator('#campaign .truck strong').textContent();
    await from(2, { t: 'truck', d: 1 });
    expect((await status(2)).m).not.toBe(before.m);
    await expect(page.locator('#campaign .truck strong')).toHaveText(own);
    await from(1, { t: 'truck', d: 1 });
    await expect(page.locator('#campaign .truck strong')).not.toHaveText(own);

    await from(2, { t: 'nav', d: 'ok' });
    expect(await page.evaluate(() => window.__game.host.slots.slice(0, 2))).toMatchObject([{ kind: 'peer', id: 1, pad: true }, { kind: 'peer', id: 2, pad: true }]);
    await expect(page.locator('.vp')).toHaveCount(2);
    await toRacing(page);
    for (let n = 1; n <= 4; n++) { // en telefon som tier i et halvt sekund, slipper gassen
      await page.evaluate((n) => window.__native('data', 2, JSON.stringify({ t: 'in', k: n, th: 1, st: 0, br: 0, jp: false, jn: 0 })), n);
      await advance(page, 0.25);
    }
    const s = await state(page);
    expect([s.trucks[0].speed < 1, s.trucks[1].speed > 5]).toEqual([true, true]);
    expect(await status(2)).toMatchObject({ st: 'racing', slot: 1 });
  });

  test('telefonene viser fargen til sin egen truck, også når den ikke er plassens', async ({ page }) => {
    await mockApp(page);
    await store(page, KEY, { ...REV, profiles: [{ ...REV.profiles[0], look: { truck: 'glefs', color: 'bla' } }] });
    await openApp(page);
    await page.evaluate(() => {
      window.__native('hosting', true, null, 'ABC234');
      for (const id of [1, 2]) { window.__native('peer', id, true); window.__native('data', id, JSON.stringify({ t: 'pad', v: 1 })); }
    });
    const color = (id) => page.evaluate((id) => window.__posts.filter((m) => m.c === 'send' && m.to === id).map((m) => JSON.parse(m.text)).filter((m) => m.t === 'padst').at(-1).c, id);
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await button(page, 'mate').click();
    await advance(page, 0.3);
    expect([await color(1), await color(2)]).toEqual(['bla', 'rod']); // blå er tatt av den første
    await page.evaluate(() => window.__native('data', 2, JSON.stringify({ t: 'nav', d: 'ok' })));
    await toRacing(page);
    await advance(page, 0.1);
    expect([await color(1), await color(2)]).toEqual(['bla', 'rod']);
  });

  test('«Bli med» rett etter at kontroller 2 falt ut, stopper ikke spillet', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await mockApp(page);
    await store(page, KEY, REV);
    await openApp(page);
    await page.evaluate(() => window.__native('pads', [0, 1].map((slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }))));
    await advance(page, 0.05);
    await page.locator('#menu [data-do="campaign"]').click();
    await page.locator('#campaign [data-id="fjord-1"]').click();
    await expect(page.locator('#campaign .join')).toHaveText('Bli medKontroller 2');
    await page.evaluate(() => {
      window.__game.input.pads[1] = null; // borte, men knappen står der til neste tegning
      window.__native('pads', [{ slot: 0, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) }]);
      document.querySelector('#campaign [data-do="mate"]').click();
    });
    await advance(page, 0.3);
    await expect(page.locator('#campaign .join')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('en klient i appen har ikke knappen', async ({ page }) => {
    await mockApp(page);
    await openApp(page, 'role=client&join=x&code=ABC234');
    await page.evaluate(() => {
      window.__native('hello', 1);
      window.__native('data', 0, JSON.stringify({ t: 'lobby', you: 0, n: 1, state: 'menu', ai: 0, lvl: 1, set: { biome: null, seed: null, deal: 1, laps: 3 }, trucks: [0] }));
    });
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#menu [data-do="campaign"]')).toBeHidden();
  });

  test('en telefon som kontroller styrer skjermene og kjører', async ({ context }) => {
    const host = watch(await context.newPage()), phone = watch(await context.newPage());
    await host.setViewportSize({ width: 1024, height: 768 });
    await phone.setViewportSize({ width: 844, height: 390 });
    await mockApp(host);
    await store(host, KEY, REV);
    await openApp(host);
    await host.locator('[data-tap="near"]').click();
    await host.locator('[data-near="share"]').click();
    await host.locator('[data-near="close"]').click();
    await advance(host, 0.05);
    await mockApp(phone, { device: 'a' });
    await phone.goto('/?manual=1&app&role=pad&join=vert&code=ABC234');
    await host.waitForFunction(() => [...window.__game.host.peers.values()].some((p) => p.pad));
    await host.locator('#menu [data-do="campaign"]').click();
    await advance(host, 0.3);
    const nav = async (d) => { await phone.locator(`.menu [data-nav="${d}"]`).tap(); await advance(host, 0.3); };
    await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'menu');

    // Opp til «Hjem», ned igjen og inn på løpet.
    await nav('up');
    await expect(at(host)).toHaveText(/^Hjem/);
    await nav('down');
    await nav('ok');
    await expect(title(host)).toHaveText('Geitostrundkjøringa');
    const truck = host.locator('#campaign .truck strong'), before = await truck.textContent();
    await phone.locator('[data-truck="1"]').tap();
    await expect(truck).not.toHaveText(before);
    await advance(host, 0.3);
    await expect(phone.locator('.truck b')).toHaveText(await truck.textContent());

    await nav('ok');
    await expect.poll(async () => (await state(host)).state).toBe('countdown');
    expect(await host.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'peer', pad: true });
    await expect(host.locator('.vp')).toHaveCount(1);
    await expect(host.locator('#touch')).toBeHidden();
    await toRacing(host);
    await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'race');
    const b = await phone.locator('#touch .gas').boundingBox();
    await phone.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await phone.mouse.down();
    await host.waitForFunction(() => window.__game.host.peers.get(1).input.throttle === 1);
    await advance(host, 1);
    expect((await state(host)).trucks[0].speed).toBeGreaterThan(5);
    await phone.mouse.up();

    // «Tilbake» avbryter til løpskortet. Så et helt løp og videre fra resultatet.
    await host.evaluate(() => window.__native('data', 1, JSON.stringify({ t: 'nav', d: 'back' })));
    await advance(host, 0.3);
    await expect(title(host)).toHaveText('Geitostrundkjøringa');
    await nav('ok');
    await toRacing(host);
    await finish(host, { wait: 2 });
    await expect(phone.locator('#pad')).toHaveAttribute('data-view', 'menu');
    await nav('ok');
    await expect(title(host)).toHaveText('Fjordsløyfa');

    // Går telefonen, er det vertens egen plass som kjører.
    await phone.close();
    await host.waitForFunction(() => window.__game.host.peers.size === 0);
    await host.locator('#campaign [data-do="start"]').click();
    expect(await host.evaluate(() => window.__game.host.slots[0])).toMatchObject({ kind: 'local', k: 0 });
    for (const p of [host, phone]) expect(p.errors).toEqual([]);
  });
});

for (const app of [false, true]) {
  for (const [width, height] of [[667, 375], [1440, 900]]) {
    const where = `${app ? 'i appen' : 'på nett'} i ${width}x${height}`;
    test(`varselet fra bossen synes i ruta ${where}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await store(page, KEY, unlocked());
      if (app) { await mockApp(page); await openApp(page); } else await open(page);
      await startEvent(page, 'fjord-4');
      await advance(page, 1);
      await expect(page.locator('#intro-hint')).toContainText('Kjør ved siden av ham');
      await shot(page, `intro-boss-${app ? 'app' : 'nett'}-${width}x${height}`);
      await toRacing(page);
      // Bossen leder, og spilleren ligger rett bak.
      const found = await page.evaluate(() => {
        const g = window.__game, pop = document.querySelector('#pop-0');
        g.teleport(1, 160); g.teleport(0, 130);
        for (let i = 0; i < 60 * 8; i++) {
          g.simulate(1 / 60);
          if (!pop.textContent.includes('tran')) continue;
          for (const a of pop.getAnimations()) { a.pause(); a.currentTime = 400; }
          g.advance(0);
          return true;
        }
        return false;
      });
      expect(found).toBe(true);
      const got = await page.evaluate(() => {
        const r = document.querySelector('#pop-0 b').getBoundingClientRect(), hit = (a) => a && a.checkVisibility() && ((b) => b.width && b.left < r.right && b.right > r.left && b.top < r.bottom && b.bottom > r.top)(a.getBoundingClientRect());
        return {
          text: document.querySelector('#pop-0 b').textContent, opacity: Number(getComputedStyle(document.querySelector('#pop-0')).opacity), size: r.height,
          inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight,
          covers: ['.vp0 .card', '.vp0 .place', '#appbar', '#touch .gas', '#touch .steer'].filter((s) => hit(document.querySelector(s))),
        };
      });
      await shot(page, `varsel-${app ? 'app' : 'nett'}-${width}x${height}`);
      expect(got).toMatchObject({ text: 'Nå søler han tran!', opacity: 1, inside: true, covers: [] });
      expect(got.size).toBeGreaterThan(18);
      await page.evaluate(() => window.__game.advance(1.3));
      expect((await state(page)).oils, 'tranen kommer rett etter').toBeGreaterThan(0);
    });
  }
}
