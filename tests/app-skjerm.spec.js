import { test, expect } from '@playwright/test';
import { startRace, advance, state } from './helpers.js';
import { frames, layout, mockApp, native, openApp, pad } from './app-helpers.js';

const SIZES = [['iphone-844', 844, 390], ['iphone-932', 932, 430], ['ipad-1180', 1180, 820], ['ipad-1366', 1366, 1024]];
const SHOTS = process.env.SHOTS;
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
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
