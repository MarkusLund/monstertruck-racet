import { test, expect } from '@playwright/test';
import { startRace, advance, state } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';

const SIZES = [['iphone-844', 844, 390], ['iphone-932', 932, 430], ['ipad-1180', 1180, 820], ['ipad-1366', 1366, 1024]];
const SHOTS = process.env.SHOTS;
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const native = (page, ...args) => page.evaluate((args) => window.__native(...args), args);
const posts = (page, c) => page.evaluate((c) => window.__posts.filter((m) => m.c === c), c);
const L2 = 6, CROSS = 0, CIRCLE = 1, UP = 12, DOWN = 13, RIGHT = 15;

const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
// I appen kommer kontrollerne fra Swift. `down` er knappene som holdes (null: ingen kontroller).
async function pad(page, down = []) {
  await native(page, 'pads', down ? [{ slot: 0, id: 'DualSense', a: [0, 0, 0, 0], b: Array.from({ length: 17 }, (_, i) => +down.includes(i)) }] : []);
  await advance(page, 0.05);
  await frames(page);
}
const press = async (page, btn) => { await pad(page, [btn]); await pad(page); };

// Alt som treffes av `selectors` og vises, skal ligge innenfor skjermen uten å dekke hverandre.
const layout = (page, selectors) => page.evaluate((selectors) => {
  const boxes = [...document.querySelectorAll(selectors)].filter((e) => e.checkVisibility({ opacityProperty: false }))
    .map((e) => ({ name: e.id || e.className || e.textContent.trim().slice(0, 20), r: e.getBoundingClientRect(), e }));
  const bad = [];
  for (const [i, a] of boxes.entries()) {
    if (a.r.left < -0.5 || a.r.top < -0.5 || a.r.right > innerWidth + 0.5 || a.r.bottom > innerHeight + 0.5) bad.push(`${a.name} utenfor`);
    if (a.e.matches('button, select') && (a.r.width < 43.5 || a.r.height < 43.5)) bad.push(`${a.name} for liten ${a.r.width | 0}x${a.r.height | 0}`);
    for (const b of boxes.slice(i + 1)) {
      if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      // Gass, hopp og brems er runde, så bare sirklene teller.
      const round = a.e.matches('.tb') && b.e.matches('.tb');
      const apart = round && Math.hypot(a.r.x + a.r.width / 2 - b.r.x - b.r.width / 2, a.r.y + a.r.height / 2 - b.r.y - b.r.height / 2) >= (a.r.width + b.r.width) / 2;
      if (w > 1 && h > 1 && !apart) bad.push(`${a.name} dekker ${b.name}`);
    }
  }
  return bad;
}, selectors);

const app = async (page, query) => { await mockApp(page); await openApp(page, query); };
const center = async (page, sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const touches = (cdp, type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
const input = (page) => page.evaluate(() => window.__game.input.player(0));

test.describe('berøring', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  test('styreputa følger tommelen, og gass og hopp kan holdes samtidig', async ({ page }) => {
    await app(page, 'ai=1');
    await startRace(page);
    const cdp = await page.context().newCDPSession(page);
    const gas = await center(page, '#touch .gas'), jump = await center(page, '#touch .jump');

    // Tommelen settes ned midt på venstre halvdel: ingen sving før den flyttes.
    await touches(cdp, 'touchStart', [{ x: 250, y: 200, id: 1 }, { ...gas, id: 2 }]);
    expect(await input(page)).toMatchObject({ steer: 0, throttle: 1, jump: false });
    await touches(cdp, 'touchStart', [{ x: 250, y: 200, id: 1 }, { ...gas, id: 2 }, { ...jump, id: 3 }]);
    await touches(cdp, 'touchMove', [{ x: 380, y: 200, id: 1 }, { ...gas, id: 2 }, { ...jump, id: 3 }]);
    await frames(page);
    expect(await input(page)).toMatchObject({ steer: 1, throttle: 1, jump: true });
    // Snur tommelen, svinger det andre veien med en gang.
    await touches(cdp, 'touchMove', [{ x: 300, y: 200, id: 1 }, { ...gas, id: 2 }, { ...jump, id: 3 }]);
    await frames(page);
    expect((await input(page)).steer).toBeLessThan(0);
    await touches(cdp, 'touchEnd', []);
    expect(await input(page)).toMatchObject({ steer: 0, throttle: 0, jump: false });

    // Én tommel rullet opp mellom gass og hopp holder begge.
    const between = { x: gas.x + (jump.x - gas.x) * 0.55, y: gas.y + (jump.y - gas.y) * 0.55 };
    await touches(cdp, 'touchStart', [{ ...gas, id: 4 }]);
    await touches(cdp, 'touchMove', [{ ...between, id: 4 }]);
    await frames(page);
    expect(await input(page)).toMatchObject({ throttle: 1, jump: true, brake: 0 });
    await touches(cdp, 'touchEnd', []);
  });

  test('«Avslutt» krever to trykk', async ({ page }) => {
    await app(page, 'ai=1');
    await startRace(page);
    await page.locator('#quit').tap();
    await advance(page, 0.2);
    await expect(page.locator('#quit')).toHaveText('Trykk igjen for å avslutte');
    expect((await state(page)).state).toBe('racing');
    await page.locator('#quit').tap();
    await advance(page, 0.2);
    expect((await state(page)).state).toBe('menu');
  });

  test('nærpanelet med berøring: vert med kode, og bli med med kode', async ({ page }) => {
    await app(page);
    await page.locator('[data-tap="near"]').tap();
    await expect(page.locator('#near')).toBeVisible();
    await expect(page.locator('#near kbd')).toHaveCount(0);
    await expect(page.locator('#near')).not.toContainText(/Bluetooth|http/);
    expect((await posts(page, 'browse')).at(-1)).toMatchObject({ on: true });

    await page.locator('[data-near="share"]').tap();
    expect(await posts(page, 'host')).toHaveLength(1);
    await native(page, 'hosting', true, null, 'K7P2QX');
    await expect(page.locator('#near .hostinfo .cells')).toHaveText('K7P2QX');
    await expect(page.locator('#near .p2p input')).toBeDisabled();
    await native(page, 'peer', 2, true);
    await advance(page, 0.2);
    await expect(page.locator('#near .count')).toHaveText('1 enhet er koblet til');
    await native(page, 'hosting', false, 'denied');
    await expect(page.locator('#near .problem')).toContainText('Lokalt nettverk');

    await native(page, 'rooms', [{ id: 'abc', name: 'Team Lava 4', ok: true }, { id: 'x', name: '<b>Gammel</b>', ok: false }]);
    await expect(page.locator('#near .rooms')).toContainText('<b>Gammel</b> har en annen versjon');
    await expect(page.locator('[data-role="pad"]')).toBeDisabled();
    await page.locator('[data-code="near"] input').fill('ab 12-cd9');
    await expect(page.locator('[data-code="near"] .cells')).toHaveText('AB12CD');
    await expect(page.locator('#near')).toBeVisible();
    await page.locator('[data-role="pad"]').tap();
    await page.waitForURL(/role=pad&join=abc&code=AB12CD/);
  });

  test('en klient som ikke kommer inn får vite hvorfor', async ({ page }) => {
    await mockApp(page);
    await page.goto('/?manual=1&app&role=client&join=abc&code=AAAAAA');
    await page.waitForFunction(() => !!window.__game);
    for (const [reason, text] of [['code', 'Feil kode'], ['full', 'fullt'], ['version', 'annen versjon'], ['denied', 'Lokalt nettverk'], ['timeout', 'Fikk ikke svar']]) {
      await native(page, 'joinfail', reason);
      await expect(page.locator('#near .problem')).toContainText(text);
    }
    await expect(page.locator('[data-code="near"] .cells')).toHaveText('AAAAAA');
    await page.locator('[data-near="close"]').tap();
    await page.waitForURL((u) => !u.search.includes('role=client'));
  });

  test('grafikkvalget huskes og laster siden på nytt', async ({ page }) => {
    await app(page);
    await page.evaluate(() => { window.__before = true; });
    await page.locator('#gfx').selectOption('batteri');
    await page.waitForFunction(() => !window.__before && !!window.__game);
    await expect(page.locator('#gfx')).toHaveValue('batteri');
    expect(await page.evaluate(() => localStorage.getItem('monstertruck.gfx'))).toBe('batteri');
  });
});

test('nærpanelet med kontroller: L2 åpner, koden skrives med d-pad og ○ lukker', async ({ page }) => {
  await app(page);
  await pad(page);
  await press(page, L2);
  await expect(page.locator('#near')).toBeVisible();
  await expect(page.locator('[data-near="share"]')).toHaveClass(/at/);
  await press(page, CROSS);
  expect(await posts(page, 'host')).toHaveLength(1);

  await native(page, 'rooms', [{ id: 'abc', name: 'Team Lava 4', ok: true }]);
  await press(page, DOWN); // til spillet i lista
  await press(page, CROSS); // velger det og går til koden
  await expect(page.locator('[data-code="near"]')).toHaveClass(/at/);
  for (const btn of [UP, RIGHT, UP, UP, RIGHT, DOWN, RIGHT, UP, RIGHT, UP, RIGHT, UP]) await press(page, btn);
  await expect(page.locator('[data-code="near"] .cells')).toHaveText('AB9AAA');
  await press(page, CROSS);
  await expect(page.locator('[data-role="pad"]')).toHaveClass(/at/);
  await press(page, CIRCLE);
  await expect(page.locator('#near')).toBeHidden();
  expect((await state(page)).state).toBe('menu');
});

for (const [name, width, height] of SIZES) {
  test(`alt får plass på ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await app(page, 'ai=4');
    await advance(page, 0.2);
    const menu = '#menu button, #menu select';
    await shot(page, `${name}-meny`);
    expect(await layout(page, menu)).toEqual([]);
    expect(await page.locator('#menu').evaluate((e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth])).toEqual([0, 0]);

    // Med kontroller vises tastehintene, og det tar mer plass.
    await pad(page);
    await advance(page, 0.2);
    await expect(page.locator('body')).toHaveClass(/pads/);
    await shot(page, `${name}-meny-kontroller`);
    expect(await layout(page, menu)).toEqual([]);
    await pad(page, null);
    await advance(page, 0.2);

    await page.locator('[data-tap="near"]').click();
    await shot(page, `${name}-naer`);
    expect(await layout(page, '#near button, #near .code, #near .p2p')).toEqual([]);
    await page.locator('[data-near="share"]').click();
    await native(page, 'hosting', true, null, 'K7P2QX');
    await native(page, 'rooms', [{ id: 'abc', name: 'Team Lava 4', ok: true }, { id: 'def', name: 'Team Komet 12', ok: true }]);
    await shot(page, `${name}-naer-vert`);
    expect(await layout(page, '#near button, #near .code, #near .p2p, #near .cells.show')).toEqual([]);
    await page.locator('[data-near="close"]').click();

    await startRace(page);
    await advance(page, 2);
    await shot(page, `${name}-lop`);
    expect(await layout(page, '#touch .steer, #touch .tb, #quit, #soundbtn, .vp .place, .vp .card, .vp .kmh')).toEqual([]);

    await page.evaluate(() => {
      const g = window.__game;
      for (let i = 0; i < g.game.trucks.length; i++) g.teleport(i, g.game.track.length - 4 - i * 6, 0, g.game.laps - 1);
      for (let n = 0; n < 40 && g.game.state !== 'finished'; n++) {
        for (const t of g.game.trucks) { t.vx = Math.cos(t.theta) * 20; t.vz = Math.sin(t.theta) * 20; } // `speed` kan bare leses
        g.simulate(0.1);
      }
      g.advance(1.5);
    });
    expect((await state(page)).state).toBe('finished');
    await page.waitForTimeout(900);
    await shot(page, `${name}-resultater`);
    expect(await layout(page, '#winner-text, .result-scores, #after button')).toEqual([]);
  });
}

// Knappene øverst skal aldri dekke noe, uansett hvor mange ruter skjermen er delt i eller hvor store marger hakket krever.
const SCREENS = [['se', 667, 375, [0, 0]], ['iphone-844', 844, 390, [0, 47]], ['ipad-liggende', 1180, 820, [24, 0]], ['ipad-staaende', 820, 1180, [24, 0]]];
const HUD = '#touch .steer, #touch .tb, #quit, #soundbtn, .vp .place, .vp .card, .vp .kmh';
const phone = async (page, id) => {
  await native(page, 'peer', id, true);
  await native(page, 'data', id, JSON.stringify({ t: 'pad', v: 1 }));
};

// Sjekker knappene og HUD-en under løpet, uten og med marger rundt hakk og hjemstrek. Med 2 og 4 ruter står
// tilskuerpanelet midt på skjermen (ikke på telefon), så det må også gå klar av knappene.
async function checkTop(page, name, views, [top, side], height) {
  await expect(page.locator('.vp')).toHaveCount(views);
  const check = async () => {
    expect(await layout(page, HUD)).toEqual([]);
    expect(await layout(page, '#appbar, #racecenter.n2, #racecenter.n4')).toEqual([]);
  };
  await page.waitForTimeout(1200); // tilskuerpanelet tones inn
  await shot(page, name);
  await check();
  await page.addStyleTag({ content: `body.app { --st: ${top}px; --sl: ${side}px; --sr: ${side}px; }` });
  await shot(page, `${name}-marger`);
  await check();
  await page.locator('#quit').tap();
  await advance(page, 0.2);
  await check();
  const canvas = await page.locator('#game').boundingBox();
  expect([canvas.y, canvas.height]).toEqual([0, height]);
}

test.describe('knappene øverst', () => {
  test.use({ hasTouch: true });
  for (const [name, width, height, safe] of SCREENS) {
    for (const n of [1, 2, 3, 4, 5]) {
      test(`knappene og HUD-en får plass på ${name} med ${n} ruter`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await app(page);
        // Alene styres det med fingrene. Ellers har hver spiller sin kontroller, og den femte er en telefon.
        if (n > 1) await native(page, 'pads', Array.from({ length: Math.min(n, 4) }, (_, i) => ({ slot: i, id: 'DualSense', a: [0, 0, 0, 0], b: Array(17).fill(0) })));
        if (n === 5) await phone(page, 1);
        await advance(page, 0.1);
        await startRace(page);
        await advance(page, 2);
        await checkTop(page, `${name}-${n}-ruter`, n, safe, height);
      });
    }

    test(`knappene og HUD-en får plass på ${name} når man kjører med fingrene sammen med en telefon`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await app(page);
      await phone(page, 1);
      await advance(page, 0.1);
      await page.locator('.outseat[data-key="l0"]').tap(); // første telefon tar ut vertens plass
      await startRace(page);
      await advance(page, 2);
      await expect(page.locator('#touch')).toBeVisible();
      await checkTop(page, `${name}-fingre-og-telefon`, 2, safe, height);
    });
  }
});
