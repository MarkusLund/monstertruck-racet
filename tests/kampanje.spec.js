import { test, expect } from '@playwright/test';
import { open, mockGamepads, advance, state, padSet, BTN } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';
import { TRUCKS } from '../src/sim/trucks.js';

// Kampanjen koblet sammen med verten: fra oppsettet, gjennom løpene og tilbake. Reglene testes i kampanje-regler.spec.js og
// skjermene i kampanje-skjerm.spec.js. Med SHOTS=mappe tas det bilder.
const SHOTS = process.env.SHOTS;
const KEY = 'monstertruck.kampanje.v1', SETUP = 'monstertruck.setup.v1', RECORDS = 'monstertruck.records.v1';
const CIRCLE = 1, SQUARE = 2;
const BERSERK = TRUCKS.findIndex((t) => t.id === 'berserk');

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
// Låser opp løpene ved å lagre at de er kjørt.
const unlocked = (stars = 1) => ({ v: 1, active: 'a', profiles: [{ id: 'a', lvl: 0, earned: 100, events: Object.fromEntries([1, 2, 3].map((n) => [`fjord-${n}`, { stars, tries: 1 }])) }] });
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
  await expect(title(page)).toHaveText('Fjorden');
  await expect(page.locator('#menu')).toBeHidden();
  await expect(page.locator('#campaign .card.locked')).toHaveCount(3);

  // Banen bak følger det anbefalte løpet.
  await page.waitForFunction(() => window.__game.game.seed === 407);
  await press(page, 'Enter');
  await expect(title(page)).toHaveText('Geitostrundkjøringa');
  await expect(page.locator('#campaign .truck b')).toHaveText('Sirene'); // den fra oppsettet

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
  expect(await page.evaluate(() => window.__game.game.trucks[1].model)).toBe(BERSERK);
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
  await expect(page.locator('#campaign [data-do="next"]')).toHaveCount(0);
  await shot(page, 'resultat-boss-1440x900');
  await press(page, 'Enter'); // «Alle løpene»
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

test('hele kapitlet med kontroller', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  const hint = page.locator('#menu [data-do="campaign"] .pad');
  await advance(page, 0.05);
  await expect(hint).toBeHidden();
  await page.evaluate(() => window.__pads.connect(0));
  await advance(page, 0.05);
  await expect(hint).toBeVisible();
  await tapPad(page, BTN.R2);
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
  await expect(page.locator('#campaign .sum')).toContainText('12/12');
  await tapPad(page, CIRCLE);
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu .slot').first()).toContainText('Spiller 1'); // ○ tok ikke spilleren ut
  expect(await page.evaluate(() => window.__game.host.off.size)).toBe(0);
});

test('med to kontrollere styrer begge, og den som kjører får vibrasjon uansett hvilken hen holder', async ({ page }) => {
  await mockGamepads(page);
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
  await store(page, KEY, unlocked());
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
  await store(page, KEY, unlocked());
  await open(page, { query: 'ai=1' });
  await press(page, 'c');
  await page.locator('[data-id="fjord-4"]').click();
  while ((await page.locator('#campaign .truck b').textContent()) !== 'Berserk') await page.locator('#campaign [data-do="truck"][data-d="1"]').click();
  await page.locator('#campaign [data-do="lvl"][data-i="2"]').click();
  const { profiles: [p] } = await stored(page, KEY);
  expect(p).toMatchObject({ lvl: 2, look: { truck: 'berserk' } });
  await page.locator('#campaign [data-do="start"]').click(); // markøren står på nivået
  expect(await page.evaluate(() => window.__game.game.trucks.map((t) => t.model))).toEqual([BERSERK, BERSERK]);

  // Vertens eget oppsett har fortsatt sin truck og sitt nivå.
  await toRacing(page);
  for (let i = 0; i < 3; i++) await press(page, 'Escape');
  await expect(page.locator('#menu')).toBeVisible();
  await expect(page.locator('#menu .slot').first().locator('strong')).toHaveText('Glød');
  expect(await page.evaluate(() => window.__game.host.lvl)).toBe(1);
});

test('lydpanelet ligger over kampanjen og tar tastene', async ({ page }) => {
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
  await startEvent(page, 'fjord-1');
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
  await press(page, 'Enter');
  await press(page, 'Enter');
  await toRacing(page);
  await finish(page);
  await press(page, 'Escape');
  await expect(page.locator('#campaign .card.locked')).toHaveCount(2);
});

test('to på tastaturet i oppsettet: den første kjører alene i kampanjen, og er hen ute, tar den andre over', async ({ page }) => {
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

test('nettadressen: knappen laster siden som vert uten nett, og «Vanlig spill» går tilbake til rommet', async ({ page }) => {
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
  await open(page, { query: 'kampanje' });
  await expect(title(page)).toHaveText('Fjorden');
  await advance(page, 0.05);
  await press(page, 'Escape');
  await page.waitForURL((u) => !u.searchParams.has('kampanje'));
  await page.waitForFunction(() => !!window.__game);
  await advance(page, 0.05);
  await expect(page.locator('#menu')).toBeVisible();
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

    // Opp til «Vanlig spill», ned igjen og inn på løpet.
    await nav('up');
    await expect(at(host)).toHaveText(/^Vanlig spill/);
    await nav('down');
    await nav('ok');
    await expect(title(host)).toHaveText('Geitostrundkjøringa');
    const truck = host.locator('#campaign .truck b'), before = await truck.textContent();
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
