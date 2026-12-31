import { test, expect } from '@playwright/test';
import { startRace, advance, state } from './helpers.js';
import { frames, layout, mockApp, native, openApp, pad, posts } from './app-helpers.js';

const SIZES = [['iphone-844', 844, 390], ['iphone-932', 932, 430], ['ipad-1180', 1180, 820], ['ipad-1366', 1366, 1024]];
const SHOTS = process.env.SHOTS;
const shot = (page, name) => (SHOTS ? page.screenshot({ path: `${SHOTS}/${name}.png` }) : null);
const app = async (page, query) => { await mockApp(page); await openApp(page, query); };
const center = async (page, sel) => { const b = await page.locator(sel).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
const touches = (cdp, type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
const input = (page) => page.evaluate(() => window.__game.input.player(0));

test.describe('berøring', () => {
  test.use({ hasTouch: true, viewport: { width: 844, height: 390 } });

  const MODES = [['appen', false], ['telefon som kontroller', true]];
  // Fingrene i hver utgave: `set` er alle som er på skjermen, som { id: [x, y] }. `read` gir det spillet får.
  async function fingers(page, asPad) {
    await mockApp(page);
    if (asPad) {
      await page.goto('/?app&manual=1&role=pad&join=X&code=ABC234');
      await page.waitForFunction(() => window.__native && document.querySelector('#pad'));
      await native(page, 'hello', 1);
      await native(page, 'data', 0, JSON.stringify({ t: 'padst', st: 'racing', slot: 0, m: 0, pl: 1, n: 2, lap: 1, laps: 3, pu: '' }));
    } else {
      await openApp(page, 'ai=1');
      await startRace(page);
    }
    await expect(page.locator('#touch .steer')).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    let down = {};
    const set = async (next) => {
      const points = (o) => Object.entries(o).map(([id, [x, y]]) => ({ x, y, id: Number(id) }));
      const lifted = Object.fromEntries(Object.entries(down).filter(([id]) => !next[id]));
      if (Object.keys(lifted).length) await touches(cdp, 'touchEnd', points(lifted)); // bare de som løftes
      if (Object.keys(next).length) await touches(cdp, Object.keys(next).some((id) => !down[id]) ? 'touchStart' : 'touchMove', points(next));
      down = next;
      await frames(page);
    };
    const read = async () => {
      const clean = (p) => ({ ...p, steer: Number(p.steer.toFixed(6)) });
      if (!asPad) return clean(await input(page));
      await page.waitForTimeout(120); // telefonen sender også når ingenting endres
      const { th, st, br, jp } = JSON.parse((await posts(page, 'send')).filter((m) => m.fast).at(-1).text);
      return clean({ throttle: th, steer: st, brake: br, jump: jp });
    };
    const at = async (name) => { const c = await center(page, `#touch .${name}`); return [c.x, c.y]; };
    return { set, read, gas: await at('gas'), brake: await at('brake'), pad: await at('steer'), jump: await at('jump') };
  }

  for (const [name, asPad] of MODES) {
    test(`venstre tommel svinger og hopper mens høyre holder gassen (${name})`, async ({ page }) => {
      const { set, read, gas, pad, jump } = await fingers(page, asPad);
      expect(jump[0]).toBeLessThan(844 / 2);
      const [x, y] = [pad[0] + 30, pad[1] - 15]; // puta legger seg der tommelen settes ned
      await set({ 1: gas });
      expect(await read()).toMatchObject({ throttle: 1, steer: 0, brake: 0, jump: false });
      await set({ 1: gas, 2: [x, y] });
      expect(await read()).toMatchObject({ throttle: 1, steer: 0, jump: false });
      await set({ 1: gas, 2: [x + 45, y] });
      const { steer } = await read();
      expect(steer).toBeGreaterThan(0.45);
      expect(await read()).toMatchObject({ throttle: 1, jump: false });

      // Opp til hopp midt i svingen, ned igjen og opp på nytt: svingen er nøyaktig den samme hele veien.
      for (const [up, hop] of [[30, false], [75, true], [55, true], [20, false], [75, true]]) {
        await set({ 1: gas, 2: [x + 45, y - up] });
        expect(await read(), `${up} px opp`).toEqual({ throttle: 1, steer, brake: 0, jump: hop });
      }
      // Med hopp holdt kan tommelen svinge videre.
      await set({ 1: gas, 2: [x - 200, y - 75] });
      expect(await read()).toMatchObject({ throttle: 1, steer: -1, jump: true });
      await set({ 1: gas });
      expect(await read()).toEqual({ throttle: 1, steer: 0, brake: 0, jump: false });
      await set({});
      expect(await read()).toEqual({ throttle: 0, steer: 0, brake: 0, jump: false });
    });

    test(`tommelen rett på hopp hopper med en gang, og kan svinge derfra (${name})`, async ({ page }) => {
      const { set, read, gas, jump: [x, y] } = await fingers(page, asPad);
      await set({ 1: gas, 2: [x + 25, y] });
      expect(await read()).toEqual({ throttle: 1, steer: 0, brake: 0, jump: true });
      await set({ 1: gas, 2: [x - 20, y + 10] });
      const { steer, jump } = await read();
      expect(jump).toBe(true);
      expect(steer).toBeLessThan(-0.4);
      await set({ 1: gas, 2: [x - 20, y + 70] }); // ned på puta: hoppet slippes, svingen står
      expect(await read()).toEqual({ throttle: 1, steer, brake: 0, jump: false });
    });

    test(`vanlig styring hopper aldri, selv om tommelen går i bue (${name})`, async ({ page }) => {
      const { set, read, pad: [x, y] } = await fingers(page, asPad);
      await set({ 1: [x, y] });
      // Tommelen svinger om roten sin: fram og tilbake med hele utslaget, og litt høyere for hver gang.
      const seen = new Set();
      let up = 0;
      for (let n = 0; n < 4; n++) {
        for (const a of [...Array(9).keys()].map((i) => (n % 2 ? 4 - i : i - 4) / 4)) {
          up += 1;
          await set({ 1: [x + 80 * a, y + 30 * a - up] });
          seen.add(await page.evaluate(() => document.querySelector('#touch .jump').classList.contains('on')));
        }
      }
      expect([...seen]).toEqual([false]);
      expect((await read()).steer).toBeLessThan(-0.85);
      await set({});
    });

    test(`to fingre til venstre: én svinger og én hopper, i begge rekkefølger (${name})`, async ({ page }) => {
      const { set, read, gas, pad, jump } = await fingers(page, asPad);
      const right = [pad[0] + 200, pad[1]];
      await set({ 1: gas, 2: pad });
      await set({ 1: gas, 2: right });
      expect(await read()).toMatchObject({ steer: 1, jump: false });
      await set({ 1: gas, 2: right, 3: [right[0] - 60, right[1] - 90] });
      expect(await read()).toEqual({ throttle: 1, steer: 1, brake: 0, jump: true });
      await set({ 1: gas, 2: right });
      expect(await read()).toEqual({ throttle: 1, steer: 1, brake: 0, jump: false });
      await set({ 1: gas });

      await set({ 1: gas, 4: jump });
      await set({ 1: gas, 4: jump, 5: pad });
      await set({ 1: gas, 4: jump, 5: right });
      expect(await read()).toEqual({ throttle: 1, steer: 1, brake: 0, jump: true });
      await set({ 1: gas, 5: right });
      expect(await read()).toEqual({ throttle: 1, steer: 1, brake: 0, jump: false });
      await set({});
    });

    test(`gass og brems ligger til høyre, og ingen berøring starter tekstlupa (${name})`, async ({ page }) => {
      const { set, read, gas, brake, pad, jump } = await fingers(page, asPad);
      expect(Math.min(gas[0], brake[0])).toBeGreaterThan(844 / 2);
      await set({ 1: gas });
      expect(await read()).toEqual({ throttle: 1, steer: 0, brake: 0, jump: false });
      await set({ 1: brake });
      expect(await read()).toEqual({ throttle: 0, steer: 0, brake: 1, jump: false });
      await set({ 1: gas, 2: brake });
      expect(await read()).toEqual({ throttle: 1, steer: 0, brake: 1, jump: false });
      await set({});
      // iOS lager lupa av touchstart, så den må være stoppet på alle flatene.
      await page.evaluate(() => { window.__open = []; window.addEventListener('touchstart', (e) => window.__open.push(e.defaultPrevented)); });
      for (const p of [gas, brake, pad, jump, [300, 200]]) { await set({ 1: p }); await set({}); }
      expect(await page.evaluate(() => window.__open)).toEqual([true, true, true, true, true]);
    });
  }

  for (const [width, height] of [[667, 375], [844, 390], [932, 430]]) {
    test(`kontrolleren på telefonen får plass på ${width}x${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await fingers(page, true);
      await shot(page, `telefon-${width}`);
      expect(await layout(page, '#touch .steer, #touch .tb, #pad header button, #pad .race .place, #pad .race .lap')).toEqual([]);
    });
  }

  test('telefonen som ratt: hopp til venstre som en egen knapp, uten styrepute', async ({ page }) => {
    const { set, read, gas } = await fingers(page, true);
    await page.locator('[data-pad="tilt"]').tap();
    await expect(page.locator('#touch .steer')).toBeHidden();
    await native(page, 'tilt', 40);
    await shot(page, 'telefon-ratt');
    expect(await layout(page, '#touch .tb, #pad header button')).toEqual([]);
    const { x, y } = await center(page, '#touch .jump');
    expect(x).toBeLessThan(844 / 2);
    await set({ 1: gas });
    await set({ 1: gas, 2: [x, y] });
    expect(await read()).toEqual({ throttle: 1, steer: 1, brake: 0, jump: true });
    await set({ 1: gas });
    expect(await read()).toEqual({ throttle: 1, steer: 1, brake: 0, jump: false });
    await set({});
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
