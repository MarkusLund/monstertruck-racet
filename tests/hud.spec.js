import { test, expect } from '@playwright/test';
import { mockGamepads, open, startLive, startRace, advance, state, teleport } from './helpers.js';
import { RaceStats, trickName, fmtTime } from '../src/stats.js';
import { Interpolator } from '../src/interp.js';
import { rumbleFor } from '../src/rumble.js';

const emit = (page, ...events) => page.evaluate((events) => { window.__game.game.events.push(...events); window.__game.advance(1 / 60); }, events);
const setTruck = (page, i, over) => page.evaluate(([i, over]) => { Object.assign(window.__game.game.trucks[i], over); window.__game.advance(0); }, [i, over]);

test.describe('Løpsstatistikk (ren logikk)', () => {
  const started = (n = 1) => { const s = new RaceStats(); s.sync(7, n, 0); return s; };

  test('triks, vrak og stilpoeng telles, og flere på rad gir mer', () => {
    const s = started(2);
    expect(s.event({ type: 'trick', truck: 0, kind: 1 }, 1)).toMatchObject({ truck: 0, kind: 'pop', text: 'SALTO!', sub: '+100' });
    expect(s.event({ type: 'trick', truck: 0, kind: 2 }, 1.7).text).toBe('DOBBEL SALTO!');
    s.event({ type: 'land', truck: 0, power: 12 }, 2.2); // simuleringen sender landingen rett før trickland
    expect(s.event({ type: 'trickland', truck: 0, count: 2 }, 2.2).sub).toContain('+300');
    expect(s.event({ type: 'crush', truck: 0 }, 3).text).toBe('KNUST!');
    expect(s.event({ type: 'crush', truck: 0 }, 4)).toMatchObject({ text: 'KNUST ×2', sub: '+100' });
    expect(s.event({ type: 'crush', truck: 0 }, 9).text).toBe('KNUST!'); // for lenge siden forrige
    expect(s.trucks[0]).toMatchObject({ tricks: 2, wrecks: 3, style: 500 });
    expect(s.trucks[1]).toMatchObject({ tricks: 0, wrecks: 0, style: 0 });
  });

  test('et mislykket triks teller ikke, og neste hopp begynner på nytt', () => {
    const s = started();
    s.event({ type: 'trick', truck: 0, kind: 1 }, 1);
    s.event({ type: 'trickfail', truck: 0 }, 1.5);
    expect(s.trucks[0].tricks).toBe(0);
    expect(s.event({ type: 'trick', truck: 0, kind: 3 }, 3).text).toBe('RULLE!');
    expect([[1], [4, 3], [1, 3], [1, 2, 1], [1, 1, 3, 4]].map(trickName)).toEqual(['SALTO!', 'DOBBEL RULLE!', 'DOBBELT TRIKS!', 'TRIPPEL SALTO!', '4× TRIKS!']);
  });

  test('rundetider, beste runde og siste runde', () => {
    const s = started(2);
    expect(s.event({ type: 'lap', truck: 0, lap: 1 }, 30)).toMatchObject({ kind: 'banner', text: 'RUNDE 2', sub: '0:30.0' });
    expect(s.lapTime(0, 41.5)).toBeCloseTo(11.5);
    const last = s.event({ type: 'lap', truck: 0, lap: 2 }, 55);
    expect(last.text).toBe('SISTE RUNDE!');
    expect(last.sub).toContain('beste');
    s.event({ type: 'lap', truck: 1, lap: 1 }, 24);
    s.event({ type: 'finish', truck: 0 }, 90);
    expect(s.trucks[0].laps).toEqual([30, 25, 35]);
    expect(s.trucks[0].best).toBe(25);
    expect(s.fastest()).toBe(24);
    expect(s.event({ type: 'crush', truck: 0 }, 91)).toBeNull(); // etter mål teller ingenting
    s.sync(8, 2, 0);
    expect(s.trucks[0].best).toBeNull();
    expect(fmtTime(83.4)).toBe('1:23.4');
    expect(fmtTime(59.99)).toBe('0:59.9');
  });

  test('den som kobler til midt i en runde får ikke en falsk rundetid', () => {
    const s = new RaceStats();
    s.sync(7, 1, 40);
    expect(s.lapTime(0, 45)).toBeNull();
    s.event({ type: 'lap', truck: 0, lap: 1 }, 50);
    expect(s.trucks[0].best).toBeNull();
    s.event({ type: 'lap', truck: 0, lap: 2 }, 80);
    expect(s.trucks[0].best).toBe(30);
  });

  test('ukjente hendelser og trucker tåles', () => {
    const s = started();
    for (const e of [{ type: 'tick' }, { type: 'go' }, { type: 'crush', truck: 9 }, { type: 'noe-nytt', truck: 0 }]) expect(s.event(e, 1)).toBeNull();
    expect(s.event({ type: 'trickland', truck: 0 }, 1).sub).toContain('+100');
  });
});

test.describe('Interpolering mellom steg', () => {
  const truck = (over = {}) => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, theta: 0, roll: 0, wheelSpin: 0, steerIn: 0, lat: 0, s: 0, trick: 0, ...over });
  const game = (...trucks) => ({ seed: 1, track: { length: 1000 }, trucks, projectiles: [] });

  test('tegner midt mellom to steg og gir nøyaktig tilstand tilbake', () => {
    const g = game(truck({ x: 10, s: 999.6, theta: 3.1 })), it = new Interpolator();
    g.projectiles.push({ x: 0, z: 0 });
    it.capture(g);
    Object.assign(g.trucks[0], { x: 10.7, s: 0.3, theta: -3.1, trick: 0.1 });
    g.projectiles[0].x = 1;
    const before = JSON.stringify(g);
    it.apply(g, 0.5);
    expect(g.trucks[0].x).toBeCloseTo(10.35);
    expect(g.projectiles[0].x).toBeCloseTo(0.5);
    expect(Math.abs(g.trucks[0].theta)).toBeCloseTo(Math.PI, 1); // korteste vei rundt
    expect(g.trucks[0].s).toBe(0.3); // glir ikke baklengs rundt banen ved startstreken
    it.restore();
    expect(JSON.stringify(g)).toBe(before);
    it.restore(); // en ekstra gang gjør ingenting
    expect(JSON.stringify(g)).toBe(before);
  });

  test('redning, ny bane og byttede trucker glir ikke over skjermen', () => {
    const it = new Interpolator();
    const g = game(truck(), truck({ x: 5 }));
    it.capture(g);
    g.trucks[0].x = 80; // hentet tilbake til veien
    g.trucks[1] = truck({ x: 6 }); // nytt objekt
    it.apply(g, 0.5);
    expect(g.trucks.map((t) => t.x)).toEqual([80, 6]);
    it.restore();
    it.capture(g);
    g.trucks[0].x = 81;
    g.seed = 2;
    it.apply(g, 0.5);
    expect(g.trucks[0].x).toBe(81);
    it.restore();
  });

  test('i sanntid beveger trucken seg mellom stegene, og simuleringen er uendret', async ({ page }) => {
    await open(page, { manual: false });
    await startLive(page);
    await page.waitForFunction(() => window.__game.game.state === 'racing', null, { timeout: 60_000 });
    await page.keyboard.down('KeyW');
    const r = await page.evaluate(() => new Promise((resolve) => {
      const { game, renderer } = window.__game, draw = renderer.draw;
      const drawn = [], real = [];
      renderer.draw = function wrapped(...a) { drawn.push(game.trucks[0].x); return draw.apply(this, a); };
      const tick = () => {
        real.push(game.trucks[0].x);
        if (drawn.length < 25) requestAnimationFrame(tick);
        else { renderer.draw = draw; resolve({ drawn, real }); }
      };
      requestAnimationFrame(tick);
    }));
    await page.keyboard.up('KeyW');
    expect(r.drawn.some((x, i) => i && Math.abs(x - r.real[i]) > 1e-9)).toBe(true); // tegnes et annet sted enn den ekte posisjonen
    expect(r.drawn.every(Number.isFinite)).toBe(true);
  });
});

test.describe('HUD', () => {
  test('fart, driftmåler med tre trinn og turbo', async ({ page }) => {
    await open(page);
    await startRace(page);
    await setTruck(page, 0, { vx: 30, vz: 0 });
    await expect(page.locator('#speed-0')).toHaveText('108');
    const meter = page.locator('.vp0 .meter');
    for (const [drift, tier] of [[0.3, 0], [0.8, 1], [1.7, 2], [2.8, 3]]) {
      await setTruck(page, 0, { drift, turbo: 0 });
      await expect(meter).toHaveClass(`meter on tier${tier}`);
    }
    await setTruck(page, 0, { drift: 0, turbo: 1.1 });
    await expect(meter).toHaveClass('meter on turbo');
    await expect(page.locator('.vp0 .lines')).toHaveClass(/on/);
    await setTruck(page, 0, { drift: 0, turbo: 0 });
    await expect(meter).toHaveClass('meter');
    await expect(page.locator('.vp0 .lines')).not.toHaveClass(/on/);
  });

  test('hendelser gir meldinger i riktig rute, og telles til resultatene', async ({ page }) => {
    await open(page);
    await startRace(page);
    await emit(page, { type: 'trick', truck: 0, kind: 1 }, { type: 'trick', truck: 0, kind: 1 }, { type: 'crush', truck: 1, x: 0, z: 0, k: 0 }, { type: 'crush', truck: 1, x: 0, z: 0, k: 1 });
    await expect(page.locator('#pop-0 b')).toHaveText('DOBBEL SALTO!');
    await expect(page.locator('#pop-1 b')).toHaveText('KNUST ×2');
    await emit(page, { type: 'trickland', truck: 0, count: 2 }, { type: 'startboost', truck: 1 });
    await expect(page.locator('#pop-0 small')).toContainText('+300');
    await expect(page.locator('#pop-1 b')).toHaveText('RAKETTSTART!');
    const { stats } = await state(page);
    expect(stats[0]).toMatchObject({ tricks: 2, wrecks: 0, style: 300 });
    expect(stats[1]).toMatchObject({ tricks: 0, wrecks: 2 });
    await emit(page, { type: 'startboost', truck: 1, perfect: true });
    await expect(page.locator('#pop-1 b')).toHaveText('PERFEKT START!');
    expect((await state(page)).stats[1].style).toBe(stats[1].style + 150);
  });

  test('siste runde får banner, og resultatskjermen viser alle med mynter, triks, vrak og beste runde', async ({ page }) => {
    await open(page);
    await startRace(page);
    const { trackLength } = await state(page);
    await emit(page, { type: 'trickland', truck: 0, count: 1 }, { type: 'crush', truck: 1, x: 0, z: 0, k: 0 });
    await advance(page, 2);
    await teleport(page, 0, 2, 0, 2); // akkurat over streken inn på runde 3
    await advance(page, 0.05);
    await expect(page.locator('.vp0 .banner b')).toHaveText('SISTE RUNDE!');
    await expect(page.locator('.vp0 .lapbest')).toContainText('Beste 0:0');
    await advance(page, 1);
    await teleport(page, 0, 2, 0, 3);
    await advance(page, 0.05);
    expect((await state(page)).state).toBe('finished');
    await expect(page.locator('#results')).toBeVisible();
    await expect(page.locator('#result-scores tr')).toHaveCount(2);
    await expect(page.locator('#result-scores tr').first()).toContainText('1.Spiller 1');
    await expect(page.locator('#res-tricks-0')).toHaveText('1');
    await expect(page.locator('#res-wrecks-1')).toHaveText('1');
    await expect(page.locator('#result-scores tr').first()).toContainText('raskest');
    await expect(page.locator('#result-scores tr').nth(1)).toContainText('–'); // ingen fullført runde
    expect(trackLength).toBeGreaterThan(0);
  });

  test('nedtellingen viser banens navn og rakettstart-hintet, og skjuler det når løpet er i gang', async ({ page }) => {
    await open(page);
    await page.keyboard.press('Enter');
    await advance(page, 0.5);
    await expect(page.locator('#intro')).toBeVisible();
    expect((await page.locator('#intro-name').textContent()).length).toBeGreaterThan(2);
    await expect(page.locator('#intro-hint')).toContainText('Rakettstart');
    await advance(page, 3);
    await expect(page.locator('#intro')).toBeHidden();
  });

  test('hjelpesiden forklarer drift, hopp-drift, triks, vrak og rakettstart, og oppsettet får plass i vinduet', async ({ page }) => {
    await open(page);
    for (const w of ['Drift', 'Hopp-drift', 'Triks', 'Knus vrak', 'Rakettstart']) await expect(page.locator('#help .moves')).toContainText(w);
    for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
      await page.setViewportSize(size);
      for (const el of ['#start', '#title', '.field.map', '.field.sum', '#lobby .slot[data-key="l1"]']) await expect(page.locator(el)).toBeInViewport({ ratio: 1 });
    }
  });

  for (const n of [1, 2, 3, 4, 5]) {
    test(`${n} ruter: ingenting stikker ut av ruta, og meldinger og målere dekker ikke hverandre`, async ({ page }, testInfo) => {
      await mockGamepads(page);
      await open(page, { query: `ai=${Math.max(0, n - 2)}` });
      if (n === 1) await page.keyboard.press('KeyP');
      await startRace(page);
      await page.evaluate(() => {
        const g = window.__game;
        for (const t of g.game.trucks) {
          Object.assign(t, { drift: 1.7, vx: 40, wrongWay: 2 });
          g.game.events.push({ type: 'lap', truck: t.id, lap: 2 }, { type: 'trick', truck: t.id, kind: 1 });
        }
        g.simulate(1 / 60);
        for (const t of g.game.trucks) Object.assign(t, { drift: 1.7, wrongWay: 2, msgTimer: 0 });
        g.advance(0);
      });
      await expect(page.locator('.vp')).toHaveCount(n);
      await page.waitForTimeout(400); // meldingene spretter inn
      const r = await page.evaluate(() => [...document.querySelectorAll('.vp')].map((vp) => {
        const box = (s) => { const e = vp.querySelector(s), b = e?.getBoundingClientRect(); return b && b.width ? { s, l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
        const v = vp.getBoundingClientRect();
        const boxes = ['.place', '.card', '.banner', '.pop', '.wrong', '.fx', '.meter', '.kmh', '.banner b', '.pop b'].map(box).filter(Boolean);
        const out = boxes.filter((b) => b.l < v.left - 1 || b.r > v.right + 1 || b.t < v.top - 1 || b.b > v.bottom + 1).map((b) => b.s);
        // Overskriftene er smalere enn blokken sin, så bare de som skal ha hver sin plass sammenlignes.
        const pairs = [['.place', '.card'], ['.banner', '.pop'], ['.wrong', '.pop'], ['.banner', '.wrong'], ['.place', '.kmh'], ['.card', '.kmh'], ['.fx', '.meter'], ['.banner b', '.card'], ['.banner b', '.place'], ['.pop b', '.card'], ['.meter', '.kmh']];
        const hit = pairs.filter(([a, b]) => {
          const p = boxes.find((x) => x.s === a), q = boxes.find((x) => x.s === b);
          return p && q && Math.min(p.r, q.r) - Math.max(p.l, q.l) > 6 && Math.min(p.b, q.b) - Math.max(p.t, q.t) > 6;
        });
        return { out, hit, seen: boxes.length };
      }));
      await page.screenshot({ path: testInfo.outputPath(`ruter-${n}.png`) });
      for (const v of r) expect(v).toEqual({ out: [], hit: [], seen: 10 });
    });
  }

  test('HUD-en lar DOM-en være i fred når ingenting er endret', async ({ page }) => {
    await open(page);
    await startRace(page);
    const n = await page.evaluate(async () => {
      let count = 0;
      const mo = new MutationObserver((list) => { count += list.length; });
      mo.observe(document.getElementById('stage'), { subtree: true, childList: true, attributes: true, characterData: true });
      await new Promise((done) => { let k = 0; const f = () => (++k < 12 ? requestAnimationFrame(f) : done()); requestAnimationFrame(f); });
      mo.disconnect();
      return count;
    });
    expect(n).toBeLessThan(6);
  });
});

test.describe('Vibrasjon for nye hendelser', () => {
  test('små landinger er stille, harde kjennes, og alt varer kort', () => {
    expect(rumbleFor({ type: 'land', truck: 0, power: 4 })).toEqual([]);
    expect(rumbleFor({ type: 'land', truck: 0, power: 20 })[0].strong).toBeGreaterThan(rumbleFor({ type: 'land', truck: 0, power: 9 })[0].strong);
    expect(rumbleFor({ type: 'jump', truck: 0 })).toEqual([]);
    for (const type of ['trick', 'trickland', 'trickfail', 'crush', 'startboost', 'boost']) {
      const [r] = rumbleFor({ type, truck: 2 });
      expect(r.truck, type).toBe(2);
      expect(r.ms, type).toBeLessThanOrEqual(450);
      expect(Math.max(r.strong, r.weak), type).toBeLessThanOrEqual(1);
    }
    expect(rumbleFor({ type: 'boost', truck: 0, tier: 3 })[0].weak).toBeGreaterThan(rumbleFor({ type: 'boost', truck: 0, tier: 1 })[0].weak);
  });

  test('en mynt avbryter ikke en eksplosjon', async ({ page }) => {
    await mockGamepads(page);
    await open(page);
    const sent = await page.evaluate(() => {
      const list = [];
      window.__pads.connect(0, { vibrationActuator: { playEffect: (_, p) => { list.push(p.strongMagnitude); return Promise.resolve(); } } });
      const { input } = window.__game;
      input.poll();
      input.rumble(0, 0.95, 0.7, 600);
      input.rumble(0, 0, 0.25, 35);
      return list;
    });
    expect(sent).toEqual([0.95]);
  });
});
