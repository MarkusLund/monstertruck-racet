import { test, expect } from '@playwright/test';
import { advance, state } from './helpers.js';
import { becomeHost, frames, layout, mockApp, native, openApp, pad, posts, press } from './app-helpers.js';

// «Spill sammen» (src/app/nearby.js) og innstillingene i appen.
const SHOTS = process.env.SHOTS;
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const L2 = 6, CROSS = 0, CIRCLE = 1, UP = 12, DOWN = 13, LEFT = 14, RIGHT = 15;
const PHONE = { width: 844, height: 390 };

const near = (page) => page.locator('#near');
const title = (page) => page.locator('#near h1');
const press1 = (page, what) => page.locator(`[data-near="${what}"]`).click();
const back = (page) => press1(page, 'back');
const at = (page) => page.locator('#near .at');
const searching = async (page) => (await posts(page, 'browse')).map((m) => m.on);
const rooms = (page, ...names) => native(page, 'rooms', names.map((name) => ({ id: name.toLowerCase(), name, ok: true })), null);
const peers = async (page, ...ids) => { for (const id of ids) await native(page, 'peer', id, true); await advance(page, 0.1); };

async function start(page, query = 'hjem') {
  await mockApp(page);
  await openApp(page, query);
  await advance(page, 0.05);
}
async function open(page) {
  await start(page);
  await page.locator('[data-home="together"]').click();
}
async function failed(page, reason, query = 'role=client&join=lava&code=AAAAAA') {
  await start(page, query);
  await native(page, 'joinfail', reason);
}

test.describe('Spill sammen på telefonen', () => {
  test.use({ hasTouch: true, viewport: PHONE });

  test('«Tilbake» går ett steg opp fra hver side, og til hovedmenyen fra den første', async ({ page }) => {
    await open(page);
    await expect(title(page)).toHaveText('Spill sammen');
    for (const [what, name] of [['host', 'Vær vert'], ['find', 'Bli med'], ['make', 'Lag et rom'], ['cloud', 'Bli med med kode']]) {
      await press1(page, what);
      await expect(title(page)).toHaveText(name);
      await back(page);
      await expect(title(page)).toHaveText('Spill sammen');
    }
    await back(page);
    await expect(near(page)).toBeHidden();
    await expect(page.locator('#home')).toBeVisible();
  });

  test('iPhonen leter bare etter spill mens «Bli med» vises', async ({ page }) => {
    await open(page);
    await press1(page, 'host');
    await back(page);
    await press1(page, 'make');
    await back(page);
    expect(await searching(page)).toEqual([]);
    await press1(page, 'find');
    await expect(near(page)).toContainText('Leter etter spill i nærheten');
    expect(await searching(page)).toEqual([true]);
    await rooms(page, 'Lava');
    await press1(page, 'room');
    expect(await searching(page)).toEqual([true]); // også mens koden skrives
    await back(page);
    await back(page);
    expect(await searching(page)).toEqual([true, false]);
    await press1(page, 'find');
    await expect(page.locator('[data-near="room"]')).toHaveCount(0); // det forrige søket gjelder ikke lenger
  });

  test('verten åpner med en gang, ser koden og hvem som er med, og går videre til oppsettet', async ({ page }) => {
    await open(page);
    await press1(page, 'host');
    expect(await posts(page, 'host')).toHaveLength(1);
    await expect(near(page).locator('[data-page="host"] .plate .cells')).toHaveText('ABC234');
    await expect(near(page).locator('[data-page="host"] .plate')).toContainText(await page.evaluate(() => window.__posts.find((m) => m.c === 'host').name));
    await expect(near(page).locator('.count')).toHaveText('Venter på vennene dine …');
    await peers(page, 1);
    await expect(near(page).locator('.count')).toHaveText('1 enhet er koblet til');
    await peers(page, 2);
    await expect(near(page).locator('.count')).toHaveText('2 enheter er koblet til');

    await press1(page, 'race');
    await advance(page, 0.05);
    await expect(near(page)).toBeHidden();
    await expect(page.locator('#home')).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#join')).toContainText('ABC234');
    await expect(page.locator('#join')).toContainText('2 enheter er koblet til');

    // «Vis koden» i oppsettet, og rett tilbake dit.
    await page.locator('[data-tap="near"]').click();
    await expect(title(page)).toHaveText('Vær vert');
    await back(page);
    await expect(near(page)).toBeHidden();
    await expect(page.locator('#menu')).toBeVisible();

    // Fra hovedmenyen åpnes «Vær vert» når man er vert, og spillet åpnes ikke en gang til.
    await page.evaluate(() => window.__game.home.toggle(true));
    await page.locator('[data-home="together"]').click();
    await expect(title(page)).toHaveText('Vær vert');
    expect(await posts(page, 'host')).toHaveLength(1);
    await press1(page, 'stop');
    expect(await posts(page, 'unhost')).toHaveLength(1);
    await expect(title(page)).toHaveText('Spill sammen');
    await advance(page, 0.1);
    await expect(page.locator('#join')).toHaveText('');
  });

  test('«Uten ruter» åpner spillet på nytt med en gang, men ikke når noen er koblet til', async ({ page }) => {
    await open(page);
    await press1(page, 'host');
    await press1(page, 'p2p');
    await expect(page.locator('.p2p')).toHaveAttribute('aria-pressed', 'true');
    expect((await posts(page, 'host')).map((m) => m.p2p)).toEqual([false, true]);
    expect(await posts(page, 'unhost')).toEqual([]); // Swift stopper det forrige selv
    await expect(near(page).locator('[data-page="host"] .plate .cells')).toBeVisible();
    await peers(page, 1);
    await expect(page.locator('.p2p')).toBeDisabled();
    await expect(page.locator('.p2p')).toContainText('Kan ikke byttes');
  });

  test('får ikke verten åpnet, står det hvorfor, og «Prøv igjen» prøver på nytt', async ({ page }) => {
    await open(page);
    await press1(page, 'host');
    await native(page, 'hosting', false, 'denied', null);
    await expect(near(page).locator('.problem')).toContainText('Lokalt nettverk');
    await page.locator('[data-near="settings"]').click();
    expect(await posts(page, 'settings')).toHaveLength(1);
    await expect(page.locator('[data-near="stop"]')).toBeHidden();
    await expect(page.locator('[data-near="race"]')).toHaveText('Prøv igjen');
    await press1(page, 'race');
    expect(await posts(page, 'host')).toHaveLength(2);
    await expect(near(page).locator('[data-page="host"] .plate .cells')).toHaveText('ABC234');
  });

  test('spillet velges først, så koden, og så hva telefonen skal være', async ({ page }) => {
    await open(page);
    await press1(page, 'find');
    await native(page, 'rooms', [{ id: 'abc', name: 'Team Lava 4', ok: true }, { id: 'x', name: '<b>Gammel</b>', ok: false }], null);
    await expect(near(page).locator('.rooms')).toContainText('<b>Gammel</b> har en annen versjon');
    await press1(page, 'room');
    await expect(near(page).locator('[data-page="code"] .hint').first()).toHaveText('Koden står på skjermen til Team Lava 4.');
    const input = page.locator('[data-code="near"] input');
    await expect(input).toBeFocused(); // tastaturet er oppe
    await input.fill('ab 12-c');
    await expect(page.locator('.roles button')).toHaveCount(0);
    await input.fill('ab 12-cd9');
    await expect(page.locator('[data-code="near"] .cells')).toHaveText('AB12CD');
    await expect(input).not.toBeFocused(); // og borte, så valgene synes
    await expect(page.locator('.roles b')).toHaveText(['Bruk som kontroller', 'Kjør på denne skjermen']);
    await page.locator('[data-role="pad"]').click();
    await page.waitForURL(/role=pad&join=abc&code=AB12CD/);
  });

  test('åpner verten på nytt mens koden skrives, gjelder det nye spillet', async ({ page }) => {
    await open(page);
    await press1(page, 'find');
    await native(page, 'rooms', [{ id: 'gammel', name: 'Team Lava 4', ok: true }], null);
    await press1(page, 'room');
    await page.locator('[data-code="near"] input').fill('ABC234');
    await native(page, 'rooms', [{ id: 'annen', name: 'Team Storm 9', ok: true }], null);
    await expect(page.locator('.roles button')).toHaveCount(0);
    await expect(near(page)).toContainText('Leter etter spillet');
    await native(page, 'rooms', [{ id: 'annen', name: 'Team Storm 9', ok: true }, { id: 'ny', name: 'Team Lava 4', ok: true }], null);
    await page.locator('[data-role="client"]').click();
    await page.waitForURL(/role=client&join=ny&code=ABC234/);
  });

  test('på nett: et nytt rom har samme kode til man går inn, og en kode må være hel', async ({ page }) => {
    await page.routeWebSocket(/workers\.dev/, (ws) => {
      ws.send(JSON.stringify({ t: 'hello', id: 1, host: true }));
      ws.send(JSON.stringify({ t: 'lobby', you: 0, n: 1, state: 'menu', ai: 0, lvl: 1, rdy: [0], set: { biome: null, seed: null, deal: 1, laps: 3 }, trucks: [0] }));
    });
    await open(page);
    await press1(page, 'cloud');
    await expect(page.locator('[data-near="go"]')).toBeDisabled();
    await page.locator('[data-code="cloud"] input').fill('abc23');
    await expect(page.locator('[data-near="go"]')).toBeDisabled();
    await page.locator('[data-code="cloud"] input').fill('abc234');
    await expect(page.locator('[data-near="go"]')).toBeEnabled();
    await back(page);
    await press1(page, 'make');
    const cells = page.locator('[data-page="make"] .cells'), code = await cells.textContent();
    await back(page);
    await press1(page, 'make');
    await expect(cells).toHaveText(code);
    await press1(page, 'enter');
    await page.waitForURL((u) => u.searchParams.get('room') === code && u.searchParams.get('net') === '1');

    // I lobbyen står romkoden, så flere kan bli med.
    await expect(page.locator('#join')).toHaveText(`Romkode ${code}`);
  });

  test('en klient som ikke kommer inn får vite hvorfor, med koden klar til å rettes', async ({ page }) => {
    await failed(page, 'code');
    await expect(title(page)).toHaveText('Skriv koden');
    await expect(page.locator('[data-code="near"] .cells')).toHaveText('AAAAAA');
    for (const [reason, text] of [['code', 'Feil kode'], ['full', 'fullt'], ['version', 'annen versjon'], ['denied', 'Lokalt nettverk'], ['timeout', 'Fikk ikke svar'], ['quit', 'Verten avsluttet']]) {
      await native(page, 'joinfail', reason);
      await expect(near(page).locator('.problem')).toContainText(text);
    }
    expect(await searching(page)).toEqual([true]);
    await rooms(page, 'Lava');
    await page.locator('[data-code="near"] input').fill('ABC234');
    await expect(near(page).locator('.problem')).toHaveCount(0);
    await expect(page.locator('.roles button')).toHaveCount(2);
    await back(page);
    await expect(title(page)).toHaveText('Bli med');
    await back(page); // ut av rollen som klient
    await page.waitForURL((u) => !u.search.includes('role=client'));
  });
});

test('med kontroller: piler flytter, ✕ trykker, koden skrives med d-pad og ○ går ett steg opp', async ({ page }) => {
  await start(page);
  await pad(page);
  await expect(page.locator('body')).toHaveClass(/pads/);
  await press(page, DOWN);
  await press(page, DOWN);
  await press(page, CROSS); // «Spill sammen»
  await expect(at(page)).toHaveAttribute('data-near', 'host');
  for (const [btn, what] of [[RIGHT, 'make'], [DOWN, 'cloud'], [LEFT, 'find'], [UP, 'host'], [UP, 'back'], [DOWN, 'host'], [DOWN, 'find']]) {
    await press(page, btn);
    await expect(at(page)).toHaveAttribute('data-near', what);
  }
  await press(page, CROSS);
  await rooms(page, 'Lava', 'Storm');
  await expect(at(page)).toHaveAttribute('data-id', 'lava');
  await press(page, CROSS); // velger spillet og går til koden
  await expect(at(page)).toHaveAttribute('data-code', 'near');
  for (const btn of [UP, RIGHT, UP, UP, RIGHT, DOWN, RIGHT, UP, RIGHT, UP, RIGHT, UP]) await press(page, btn);
  await expect(page.locator('[data-code="near"] .cells')).toHaveText('AB9AAA');
  await press(page, CROSS);
  await expect(at(page)).toHaveAttribute('data-role', 'client'); // på stor skjerm er egen skjerm først
  await press(page, RIGHT);
  await expect(at(page)).toHaveAttribute('data-role', 'pad');
  await press(page, UP);
  await expect(at(page)).toHaveAttribute('data-code', 'near');
  for (const name of ['Bli med', 'Spill sammen']) { await press(page, CIRCLE); await expect(title(page)).toHaveText(name); }

  // Vert: markøren står på hovedhandlingen, og ✕ går videre til oppsettet.
  await press(page, CROSS);
  await expect(at(page)).toHaveAttribute('data-near', 'race');
  await press(page, LEFT);
  await expect(at(page)).toHaveAttribute('data-near', 'p2p');
  await press(page, RIGHT);
  await press(page, CROSS);
  await expect(near(page)).toBeHidden();
  await expect(page.locator('#menu')).toBeVisible();
  await press(page, L2); // åpner ikke lenger panelet
  await expect(near(page)).toBeHidden();
  expect((await state(page)).state).toBe('menu');
});

test.describe('innstillingene i appen', () => {
  test.use({ hasTouch: true, viewport: { width: 667, height: 375 } });
  const settings = async (page) => { await page.locator('[data-home="settings"]').click(); await expect(page.locator('#sound')).toBeVisible(); };

  test('grafikkvalget velges med kontroller, huskes, og man er i hovedmenyen etterpå', async ({ page }) => {
    await start(page);
    await pad(page);
    await settings(page);
    await expect(page.locator('#sound h2')).toHaveText('Innstillinger', { useInnerText: true });
    await expect(page.locator('[data-gfx="auto"]')).toHaveAttribute('aria-pressed', 'true');
    await page.evaluate(() => { window.__before = true; });
    await press(page, DOWN);
    await press(page, DOWN);
    await expect(page.locator('[data-gfx="auto"]')).toBeFocused();
    await press(page, CROSS); // det som alt er valgt, laster ikke på nytt
    await press(page, RIGHT);
    await expect(page.locator('[data-gfx="batteri"]')).toBeFocused();
    expect(await page.evaluate(() => window.__before)).toBe(true);
    await native(page, 'pads', [{ slot: 0, id: 'DualSense', a: [0, 0, 0, 0], b: Array.from({ length: 17 }, (_, i) => +(i === CROSS)) }]);
    await advance(page, 0.05).catch(() => {}); // siden lastes på nytt midt i
    await page.waitForFunction(() => !window.__before && !!window.__game);
    await advance(page, 0.05);
    expect(await page.evaluate(() => localStorage.getItem('monstertruck.gfx'))).toBe('batteri');
    await expect(page.locator('#home')).toBeVisible();
    await settings(page);
    await expect(page.locator('[data-gfx="batteri"]')).toHaveAttribute('aria-pressed', 'true');
  });

  test('grafikken er låst for en vert, og i et løp er det bare lyden', async ({ page }) => {
    await start(page);
    await becomeHost(page);
    await page.evaluate(() => window.__game.home.toggle(true));
    await advance(page, 0.1);
    await settings(page);
    await expect(page.locator('#gfx button:disabled')).toHaveCount(3);
    await expect(page.locator('#gfx p')).toContainText('Låst mens du er vert');
    await pad(page);
    await press(page, DOWN);
    await press(page, DOWN); // rett forbi det låste
    await expect(page.locator('#sound [data-music]')).toBeFocused();
    await press(page, CIRCLE);
    await page.evaluate(() => window.__game.home.toggle(false));
    await press(page, CROSS); // starter løpet
    await page.locator('#soundbtn').click();
    await expect(page.locator('#sound h2')).toHaveText('Lyd', { useInnerText: true });
    await expect(page.locator('#gfx')).toBeHidden();
  });
});

// Alle sidene på alle skjermene, også med plass til hakk og hjemstrek.
const SCREENS = [['se', 667, 375, false], ['iphone', 844, 390, false], ['iphone-marger', 844, 390, true], ['se-marger', 667, 375, true], ['iphone-stor', 956, 440, true], ['ipad', 1180, 820, false], ['ipad-staaende', 820, 1180, false]];
for (const [name, width, height, safe] of SCREENS) {
  test(`alt i «Spill sammen» og innstillingene får plass på ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    if (safe) await page.addStyleTag({ content: 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }' });
    const check = async (side) => {
      await frames(page);
      await shot(page, `${name}-${side}`);
      expect.soft(await layout(page, '#near button, #near h1, #near h2, #near p, #near .cells'), side).toEqual([]);
      expect.soft(await near(page).evaluate((el) => [el.scrollHeight - el.clientHeight, el.scrollWidth - el.clientWidth]), side).toEqual([0, 0]);
      const cut = await page.evaluate(() => [...document.querySelectorAll('#near button, #near .choice > *, #near .plate, #near p')].filter((e) => e.checkVisibility() && (e.scrollWidth > e.clientWidth + 1 || (e.matches('button, .plate') && e.scrollHeight > e.clientHeight + 1))).map((e) => e.textContent.trim()));
      expect.soft(cut, side).toEqual([]);
      if (!safe) return;
      const out = await page.evaluate(() => [...document.querySelectorAll('#near button')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && (r.left < 47 || r.right > innerWidth - 47 || r.bottom > innerHeight - 21); }).length);
      expect.soft(out, `${side}: utenfor margene`).toBe(0);
    };
    await check('start');
    await press1(page, 'host');
    await expect(near(page).locator('.count')).toBeVisible();
    await check('vert');
    await peers(page, 1, 2, 3);
    await check('vert-tre');
    await native(page, 'hosting', false, 'denied', null);
    await check('vert-avslag');
    await back(page);
    await press1(page, 'find');
    await check('leter');
    await rooms(page, 'Team Rabalder 88');
    await check('ett-spill');
    await rooms(page, 'Team Lava 4', 'Team Komet 12', 'Team Rabalder 88', 'Team Storm 9');
    await check('fire-spill');
    await page.locator('[data-near="room"]').first().click();
    await check('kode-tom');
    // Tastaturet på en liggende iPhone dekker omtrent halve skjermen.
    const field = await page.locator('[data-code="near"]').boundingBox();
    expect.soft(field.y + field.height, 'kodefeltet over tastaturet').toBeLessThan(height * 0.45);
    await page.locator('[data-code="near"] input').fill('ABC234');
    await check('kode-hel');
    await back(page);
    await back(page);
    await press1(page, 'make');
    await check('nytt-rom');
    await back(page);
    await press1(page, 'cloud');
    await check('romkode');
    await back(page);
    await back(page);
    await page.locator('[data-home="settings"]').click();
    await frames(page);
    await shot(page, `${name}-innstillinger`);
    expect.soft(await layout(page, '#sound button, #sound input, #sound h2, #sound p, #sound b')).toEqual([]);
    expect.soft(await page.locator('#sound').evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);

    await failed(page, 'version');
    if (safe) await page.addStyleTag({ content: 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }' });
    await rooms(page, 'Lava');
    await check('feil');
  });
}
