import { test, expect } from '@playwright/test';
import { advance, mockGamepads, open } from './helpers.js';
import { becomeHost, layout, mockApp, native, openApp, posts } from './app-helpers.js';

// Oppsettet får plass på skjermene det brukes på: ingen rulling, ingenting dekker noe annet, og alt i appen kan treffes med en
// finger. SHOTS=mappe lagrer bilder av det testene ser.
const SHOTS = process.env.SHOTS;
const NOTCH = { content: 'body.app { --sl: 47px; --sr: 47px; --sb: 21px; }' };
const SIZES = [['se', 667, 375], ['se-hakk', 667, 375, true], ['iphone', 844, 390, true], ['ipad', 1180, 820], ['ipad-staaende', 820, 1180]];
const PARTS = '#menu button, #menu h1, #menu h2, #menu strong, #menu .dev, #menu .info b, #menu .slot em, #menu .what > *, #menu .field em, #menu .bot, #join, #menu .track b, #menu .track span';
const HUMANS = '#lobby .slot:not(.empty)';

async function check(page, name, web) {
  await advance(page, 0.05);
  if (SHOTS) { await advance(page, 1); await page.screenshot({ path: `${SHOTS}/${name}.png` }); }
  const wrong = (await layout(page, PARTS)).filter((w) => !web || !w.includes('for liten'));
  // Navn på trucker og baner skal kunne leses helt ut, og ingenting skal ligge skjult under kanten av plata si.
  wrong.push(...await page.evaluate(() => {
    const menu = document.getElementById('menu'), side = (s) => parseFloat(getComputedStyle(menu)[s]), out = [];
    if (menu.scrollHeight > menu.clientHeight || menu.scrollWidth > menu.clientWidth) out.push('menyen ruller');
    for (const e of menu.querySelectorAll('strong, .what > *, h1, h2, .track b, .track span, .dev, #start, .seg button, .outseat')) {
      if (e.checkVisibility() && (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 4)) out.push(`${e.textContent.trim()} er kuttet`);
    }
    for (const e of menu.querySelectorAll('button')) {
      const r = e.getBoundingClientRect();
      if (r.width && (r.left < side('paddingLeft') - 1 || r.right > innerWidth - side('paddingRight') + 1 || r.bottom > innerHeight - side('paddingBottom') + 1)) out.push(`${e.textContent.trim() || e.className} i margen`);
    }
    return out;
  }));
  expect.soft(wrong, name).toEqual([]);
}

async function pages(page, name, web) {
  await page.locator('.field.map').click();
  await check(page, `${name}-bane`, web);
  await page.locator('.b-fjord').click(); // de lengste navnene
  await check(page, `${name}-bane-fjord`, web);
  await page.locator('[data-do="track"][data-i="1"]').click();
  await check(page, `${name}-valgt`, web);
  await page.locator('.field.sum').click();
  await check(page, `${name}-regler`, web);
  await page.locator('.back').click();
}

for (const [name, width, height, notch] of SIZES) {
  test(`verten i appen: alt får plass på ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockApp(page);
    await openApp(page, 'ai=4');
    if (notch) await page.addStyleTag(NOTCH);
    await expect(page.locator('#bots .bot')).toHaveCount(4);
    await check(page, `${name}-alene`);
    // Trucken har mest plass av de tre feltene.
    const area = (q) => page.locator(q).boundingBox().then((b) => b.width * b.height);
    expect(await area('#menu [data-hero]')).toBeGreaterThan(await area('.field.map'));
    await pages(page, name);
    const pads = (n) => native(page, 'pads', Array.from({ length: n }, (_, slot) => ({ slot, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) })));
    await pads(1);
    await check(page, `${name}-kontroller`);
    await pads(2);
    await check(page, `${name}-to`);
    await becomeHost(page); // med koden de andre skriver inn
    await pads(4);
    await native(page, 'peer', 1, true);
    await advance(page, 0.05);
    await expect(page.locator(HUMANS)).toHaveCount(5);
    await check(page, `${name}-fem`);
    await page.locator('#lobby .x').nth(3).click();
    await expect(page.locator('#out .outseat')).toHaveCount(1);
    await check(page, `${name}-en-ute`);
  });

  test(`en spiller i nettlobbyen: alt får plass på ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await mockApp(page);
    await openApp(page, 'role=client&join=x&code=ABC234');
    if (notch) await page.addStyleTag(NOTCH);
    const lobby = (more) => page.evaluate((more) => Object.assign(window.__game.client, { status: 'lobby', slot: 0, ai: 1, cloud: true, setup: { biome: null, seed: null, deal: 1, laps: 3 }, ...more }), more);
    await lobby({ n: 2, rdy: [0], trucks: [0, 1] });
    await expect(page.locator('#menu .back')).toHaveText('Forlat spillet');
    await expect(page.locator('#start')).toHaveText('START');
    await check(page, `${name}-nett-alene`);
    await lobby({ n: 5, ai: 0, slot: 1, rdy: [1, 0, 1, 0, 0], trucks: [0, 1, 2, 3, 4] });
    await advance(page, 0.2);
    await expect(page.locator('#start')).toHaveText('Jeg er klar');
    await expect(page.locator('#lobby .ready')).toHaveCount(2);
    await expect(page.locator('#go')).toBeVisible();
    await check(page, `${name}-nett-fem`);
    await lobby({ rdy: [1, 1, 1, 0, 0] });
    await advance(page, 0.2);
    await expect(page.locator('#start')).toHaveText('Vent litt');
    await expect(page.locator('#start')).toHaveClass(/calm/);
    await check(page, `${name}-nett-klar`);
  });
}

test('på nettet: alt får plass på en Mac, med tastene og fem spillere', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await mockGamepads(page);
  await open(page, { query: 'ai=3' });
  await check(page, 'mac-to', true);
  await page.keyboard.press('KeyP');
  await check(page, 'mac-alene', true);
  await pages(page, 'mac', true);
  await page.evaluate(() => { for (let i = 0; i < 4; i++) window.__pads.connect(i); });
  await advance(page, 0.05);
  await expect(page.locator(HUMANS)).toHaveCount(5);
  await check(page, 'mac-fem', true);
});

test('på nettet: en spiller i lobbyen har kampanjen, hjelpen og lyden øverst', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?role=client&manual=1&room=mac');
  await page.waitForFunction(() => !!window.__game);
  await page.evaluate(() => Object.assign(window.__game.client, { status: 'lobby', slot: 1, n: 3, ai: 1, rdy: [1, 0], cloud: true, trucks: [0, 1, 2], setup: { biome: null, seed: null, deal: 1, laps: 3 } }));
  await expect(page.locator('#title')).toHaveText('Rom mac');
  await expect(page.locator('#menu .back')).toBeHidden();
  await expect(page.locator('#join')).toContainText('room=mac');
  await expect(page.locator('#menu .tools button:visible')).toHaveCount(3);
  await check(page, 'mac-nett', true);
});

test('adressen de andre åpner vises bare når noen skal spille sammen', async ({ page }) => {
  await mockGamepads(page);
  await page.goto(`/?manual=1&ai=0&role=host&room=t-${Date.now()}-plass`);
  await page.waitForFunction(() => !!window.__game);
  await advance(page, 0.05);
  await expect(page.locator('#title')).toHaveText('Raskt løp');
  await expect(page.locator('#join')).toBeHidden();
  await page.locator('#menu .back').click();
  await page.locator('[data-home="together"]').click();
  await advance(page, 0.05);
  await expect(page.locator('#title')).toHaveText('Spill sammen');
  await expect(page.locator('#join')).toBeVisible();
});

test('i appen går «Forlat spillet» ut av rommet', async ({ page }) => {
  await mockApp(page);
  await openApp(page, 'role=client&join=x&code=ABC234');
  await page.evaluate(() => Object.assign(window.__game.client, { status: 'lobby', slot: 0, n: 1, ai: 0, trucks: [0], setup: { biome: null, seed: null, deal: 1, laps: 3 } }));
  await expect(page.locator('#start')).toHaveText('Verten starter løpet');
  await page.locator('.field.sum').click();
  await expect(page.locator('#menu .back')).toHaveText('Tilbake'); // på en underside går den til løpet
  await page.locator('#menu .back').click();
  await expect(page.locator('#menu')).toHaveAttribute('data-page', 'hub');
  await page.locator('#menu .back').click();
  await page.waitForFunction(() => window.__game?.role === 'host');
  expect(await posts(page, 'ready')).toHaveLength(1);
});
