import { test, expect } from '@playwright/test';
import { BTN, mockGamepads, open, startLive, state, advance, startRace, padSet, padAxis, teleport, driveAll } from './helpers.js';

const L = (page) => page.evaluate(() => window.__game.game.track.length);

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.__errors = errors;
  await mockGamepads(page);
});

test.afterEach(async ({ page }) => {
  expect(page.__errors, 'ingen JavaScript-feil').toEqual([]);
});

test.describe('Startskjerm', () => {
  test('viser spillerne, banen, reglene og START, og styringen på hjelpesiden', async ({ page }) => {
    await open(page);
    const menu = page.locator('#menu');
    await expect(menu).toBeVisible();
    for (const w of ['Raskt løp', 'Spiller 1', 'Spiller 2', 'Overraskelse', '3 runder', 'Ingen motstandere', 'START']) await expect(menu).toContainText(w);
    const help = page.locator('#help');
    await expect(help).toBeHidden();
    await page.keyboard.press('h');
    await advance(page, 0.05);
    await expect(help).toBeVisible();
    for (const w of ['Gass', 'Rygg', 'Hopp', 'Sving', 'Kontroller', 'Joy-Con', 'Tastatur', 'R2', 'WASD', 'piltastene', 'Høyre ⇧']) await expect(help).toContainText(w);
    // Enter lukker hjelpen i stedet for å starte løpet.
    await page.keyboard.press('Enter');
    await advance(page, 0.05);
    await expect(help).toBeHidden();
    expect((await state(page)).state).toBe('menu');
  });

  test('viser tilkoblede kontrollere', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
    await advance(page, 0.05);
    for (const k of ['l0', 'l1']) await expect(page.locator(`#lobby .slot[data-key="${k}"] .dev`)).toContainText('DualSense');
  });

  for (const key of ['Enter', 'Space']) {
    test(`kan startes fra tastaturet (${key})`, async ({ page }) => {
      await open(page);
      await page.keyboard.press(key);
      await advance(page, 0.1);
      expect((await state(page)).state).toBe('countdown');
      await expect(page.locator('#menu')).toBeHidden();
      await advance(page, 3.1);
      expect((await state(page)).state).toBe('racing');
    });
  }

  for (const [name, btn] of [['✕', BTN.CROSS], ['Options', BTN.OPTIONS]]) {
    test(`kan startes fra kontrolleren (${name})`, async ({ page }) => {
      await open(page);
      await page.evaluate(() => window.__pads.connect(1));
      await advance(page, 0.1);
      await padSet(page, 1, btn, 1);
      await advance(page, 0.1);
      await padSet(page, 1, btn, 0);
      expect((await state(page)).state).toBe('countdown');
    });
  }

  test('starter i sanntid (uten test-modus) og trucken kjører', async ({ page }) => {
    await open(page, { manual: false });
    await startLive(page);
    // Headless Chromium rendrer med programvare og er tregt, så grensene er romslige.
    await expect.poll(async () => (await state(page)).state, { timeout: 40000 }).toBe('racing');
    const d0 = (await state(page)).trucks[0].dist;
    await page.keyboard.down('w');
    await expect.poll(async () => (await state(page)).trucks[0].dist, { timeout: 20000 }).toBeGreaterThan(d0 + 5);
    await page.keyboard.up('w');
  });
});

test.describe('Styring (kun gass og sving)', () => {
  test('truckene står stille under nedtellingen', async ({ page }) => {
    await open(page);
    await page.keyboard.press('Enter');
    await page.keyboard.down('w');
    await advance(page, 2);
    await page.keyboard.up('w');
    const s = await state(page);
    expect(s.state).toBe('countdown');
    expect(s.trucks[0].speed).toBeLessThan(0.2);
  });

  test('spiller 1 gasser med W uten å påvirke spiller 2', async ({ page }) => {
    await open(page);
    await startRace(page);
    const s0 = await state(page);
    await page.keyboard.down('w');
    await advance(page, 2);
    await page.keyboard.up('w');
    const s1 = await state(page);
    expect(s1.trucks[0].dist).toBeGreaterThan(s0.trucks[0].dist + 15);
    expect(s1.trucks[1].speed).toBeLessThan(0.2);
  });

  test('spiller 2 gasser med ↑ uten å påvirke spiller 1', async ({ page }) => {
    await open(page);
    await startRace(page);
    const s0 = await state(page);
    await page.keyboard.down('ArrowUp');
    await advance(page, 2);
    await page.keyboard.up('ArrowUp');
    const s1 = await state(page);
    expect(s1.trucks[1].dist).toBeGreaterThan(s0.trucks[1].dist + 15);
    expect(s1.trucks[0].speed).toBeLessThan(0.2);
  });

  test('uten gass blir trucken stående, og den ruller ut når man slipper', async ({ page }) => {
    await open(page);
    await startRace(page);
    await page.keyboard.down('w');
    await advance(page, 2);
    await page.keyboard.up('w');
    const fast = (await state(page)).trucks[0].speed;
    await advance(page, 6);
    expect((await state(page)).trucks[0].speed).toBeLessThan(fast * 0.5);
  });

  test('A svinger til venstre og D til høyre (spiller 1)', async ({ page }) => {
    await open(page);
    await startRace(page);
    const th0 = (await state(page)).trucks[0].theta;
    await page.keyboard.down('w');
    await page.keyboard.down('d');
    await advance(page, 0.8);
    await page.keyboard.up('d');
    const right = (await state(page)).trucks[0].theta;
    // Sving til høyre sett ovenfra = økende vinkel.
    expect(right).toBeGreaterThan(th0 + 0.4);
    await page.keyboard.down('a');
    await advance(page, 1.6);
    await page.keyboard.up('a');
    expect((await state(page)).trucks[0].theta).toBeLessThan(right - 0.8);
    await page.keyboard.up('w');
  });

  test('piltastene svinger spiller 2, ikke spiller 1', async ({ page }) => {
    await open(page);
    await startRace(page);
    const s0 = await state(page);
    await page.keyboard.down('ArrowUp');
    await page.keyboard.down('ArrowRight');
    await advance(page, 0.8);
    await page.keyboard.up('ArrowRight');
    await page.keyboard.up('ArrowUp');
    const s1 = await state(page);
    expect(s1.trucks[1].theta).toBeGreaterThan(s0.trucks[1].theta + 0.4);
    expect(s1.trucks[0].theta).toBeCloseTo(s0.trucks[0].theta, 5);
  });

  test('kan ikke svinge når man står stille', async ({ page }) => {
    await open(page);
    await startRace(page);
    const th0 = (await state(page)).trucks[0].theta;
    await page.keyboard.down('d');
    await advance(page, 1);
    await page.keyboard.up('d');
    expect((await state(page)).trucks[0].theta).toBeCloseTo(th0, 3);
  });

  test('to DualSense-kontrollere styrer hver sin truck (R2 + venstre stikke)', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
    await startRace(page);
    const s0 = await state(page);
    expect(s0.pads.map((p) => p && p.name)).toEqual(['DualSense', 'DualSense']);

    await padSet(page, 0, BTN.R2, 1);
    await advance(page, 1.5);
    let s = await state(page);
    expect(s.trucks[0].dist).toBeGreaterThan(s0.trucks[0].dist + 10);
    expect(s.trucks[1].speed).toBeLessThan(0.2);
    await padSet(page, 0, BTN.R2, 0);

    // Stikka til høyre svinger til høyre, til venstre svinger til venstre.
    await teleport(page, 0, 20);
    await teleport(page, 1, 20, 3);
    await advance(page, 0.2);
    const t0 = (await state(page)).trucks[1].theta;
    await padSet(page, 1, BTN.R2, 1);
    await padAxis(page, 1, 0, 1);
    await advance(page, 0.7);
    const tr = (await state(page)).trucks[1].theta;
    expect(tr).toBeGreaterThan(t0 + 0.3);
    await padAxis(page, 1, 0, -1);
    await advance(page, 1.4);
    expect((await state(page)).trucks[1].theta).toBeLessThan(tr - 0.5);
    expect((await state(page)).trucks[0].speed).toBeLessThan(5);
  });

  test('d-pad kan også brukes til å svinge, og små stikkeutslag ignoreres', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__pads.connect(0); });
    await startRace(page);
    const theta0 = (await state(page)).trucks[0].theta;
    await padSet(page, 0, BTN.R2, 1);
    await padAxis(page, 0, 0, 0.08); // innenfor dødsonen
    await advance(page, 1);
    const straight = (await state(page)).trucks[0].theta;
    expect(Math.abs(straight - theta0)).toBeLessThan(0.02);
    await padAxis(page, 0, 0, 0);
    await padSet(page, 0, BTN.DPAD_RIGHT, 1);
    await advance(page, 0.6);
    expect((await state(page)).trucks[0].theta).toBeGreaterThan(straight + 0.3);
  });

  test('analog R2: halvt trykk gir lavere fart enn fullt trykk', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
    await startRace(page);
    await padSet(page, 0, BTN.R2, 0.35);
    await padSet(page, 1, BTN.R2, 1);
    await advance(page, 1.5); // kort nok til at banen fortsatt er rett (banen er tilfeldig)
    const s = await state(page);
    expect(s.trucks[1].speed).toBeGreaterThan(s.trucks[0].speed + 8);
    expect(s.trucks[0].speed).toBeGreaterThan(3);
  });

  test('blandet: spiller 1 med kontroller, spiller 2 med tastatur', async ({ page }) => {
    await open(page);
    await page.evaluate(() => window.__pads.connect(0));
    await startRace(page);
    await padSet(page, 0, BTN.R2, 1);
    await page.keyboard.down('ArrowUp');
    await advance(page, 2);
    const s = await state(page);
    expect(s.trucks[0].speed).toBeGreaterThan(10);
    expect(s.trucks[1].speed).toBeGreaterThan(10);
  });
});

test.describe('Spillmekanikk', () => {
  test('gress bremser ned, asfalt er raskest', async ({ page }) => {
    await open(page);
    await startRace(page);
    await teleport(page, 0, 300, 0);
    await teleport(page, 1, 300, 14); // utenfor asfalten (11 m her, 300 m fra start), men innenfor barrieren
    await page.keyboard.down('w');
    await page.keyboard.down('ArrowUp');
    await advance(page, 0.1);
    expect((await state(page)).trucks[1].onRoad).toBe(false);
    expect((await state(page)).trucks[0].onRoad).toBe(true);
    await advance(page, 1.1);
    const s = await state(page);
    expect(s.trucks[0].speed).toBeGreaterThan(s.trucks[1].speed + 5);
  });

  test('man kan kjøre ut i terrenget, men blir hentet tilbake til veien etter en stund', async ({ page }) => {
    await open(page);
    await startRace(page);
    // Et sted litt ute i terrenget som verken er bratt eller under vann.
    const spot = await page.evaluate(async () => {
      const T = await import('/src/sim/terrain.js');
      const { track } = window.__game.game;
      const lat = track.wallLat + 8;
      let best = null;
      for (let i = 60; i < track.count - 30; i += 3) {
        const p = track.pts[i];
        for (const sg of [-1, 1]) {
          const x = p.x + p.nx * sg * lat, z = p.z + p.nz * sg * lat;
          const sl = T.groundSlope(x, z, 0);
          const steep = Math.hypot(sl.forward, sl.side);
          if (T.groundHeight(x, z) > T.terrainLevels().water + 5 && (!best || steep < best.steep)) best = { steep, s: p.s, lat: sg * lat, half: track.halfWidth, wall: track.wallLat };
        }
      }
      return best;
    });
    expect(spot).not.toBeNull();
    const { half, wall } = spot;
    await teleport(page, 0, spot.s, spot.lat);
    await advance(page, 1);
    let s = await state(page);
    expect(Math.abs(s.trucks[0].lat)).toBeGreaterThan(wall);
    expect(s.trucks[0].offTime).toBeGreaterThan(0.5);
    expect(s.trucks[0].msg).toMatch(/Utenfor veien/);
    await advance(page, 2.2);
    s = await state(page);
    expect(s.trucks[0].rescue).toBeGreaterThan(0);
    await advance(page, 1.4);
    s = await state(page);
    expect(s.trucks[0].rescue).toBe(0);
    expect(Math.abs(s.trucks[0].lat)).toBeLessThanOrEqual(half);
    expect(Math.abs(s.trucks[0].dist - spot.s)).toBeLessThan(10); // ingen gevinst av å kjøre ut
    // Etter redningen kan man kjøre videre.
    const d0 = s.trucks[0].dist;
    await page.keyboard.down('w');
    await advance(page, 3);
    expect((await state(page)).trucks[0].dist).toBeGreaterThan(d0 + 20);
    await page.keyboard.up('w');
  });

  test('havner man i fjorden blir man hentet med en gang', async ({ page }) => {
    await open(page);
    await startRace(page);
    const spot = await page.evaluate(async () => {
      const T = await import('/src/sim/terrain.js');
      const { track } = window.__game.game;
      const water = T.terrainLevels().water;
      for (let i = 30; i < track.count - 30; i += 5) {
        for (const sg of [-1, 1]) for (let lat = 25; lat < 140; lat += 3) {
          const p = track.pts[i];
          if (T.groundHeight(p.x + p.nx * sg * lat, p.z + p.nz * sg * lat) < water - 1) return { s: p.s, lat: sg * lat };
        }
      }
      return null;
    });
    expect(spot).not.toBeNull();
    await teleport(page, 0, spot.s, spot.lat);
    await advance(page, 0.1);
    let s = await state(page);
    expect(s.trucks[0].rescue).toBeGreaterThan(0);
    expect(s.trucks[0].msg).toMatch(/Plask/);
    await advance(page, 1.5);
    s = await state(page);
    expect(Math.abs(s.trucks[0].lat)).toBeLessThanOrEqual(15); // på asfalten (15 m der veien er bredest)
    expect(s.trucks[0].rescue).toBe(0);
  });

  test('gjerdene holder trucken inne, og man setter seg ikke fast', async ({ page }) => {
    await open(page);
    await startRace(page);
    const spot = await page.evaluate(async () => {
      const F = await import('/src/sim/fences.js');
      const g = window.__game.game;
      // En bane med en lang rett gjerdestrekning utenfor det brede startområdet.
      for (let seed = 1; seed < 60; seed++) {
        g.start(2, seed);
        const { track } = g;
        const run = track.fences.runs.find((r) => r.len > 35 && r.i0 > 150 && r.i0 + r.len < track.count - 150);
        if (run) return { s: (run.i0 + 4) * 2, side: run.side ? 1 : -1, kind: run.kind };
      }
      return null;
    });
    expect(spot).toBeTruthy();
    await page.evaluate(() => window.__game.quiet());
    await advance(page, 3.3);
    await teleport(page, 0, spot.s, spot.side * 8);
    // Pek trucken skrått ut mot gjerdet, gi gass og hold svingen utover et øyeblikk (ellers retter den seg mot veien selv).
    await page.evaluate((sd) => { const t = window.__game.game.trucks[0]; t.theta += sd * 0.6; }, spot.side);
    await page.keyboard.down('w');
    await page.keyboard.down(spot.side > 0 ? 'd' : 'a');
    // Avstanden til gjerdet (negativ = innenfor). Gjerdet følger veibredden, som varierer langs banen.
    const beyond = () => page.evaluate(async (kind) => {
      const F = await import('/src/sim/fences.js');
      const { game } = window.__game, t = game.trucks[0];
      return Math.abs(t.lat) - F.fenceLat(game.track, t.nearest.index, kind);
    }, spot.kind);
    let max = -Infinity;
    for (let i = 0; i < 8; i++) {
      if (i === 1) await page.keyboard.up(spot.side > 0 ? 'd' : 'a');
      await advance(page, 0.25);
      max = Math.max(max, await beyond());
    }
    expect(max).toBeLessThanOrEqual(0.05);
    expect(max).toBeGreaterThan(-0.5); // traff faktisk gjerdet
    const s = await state(page);
    expect(s.trucks[0].rescue).toBe(0);
    // Trucken retter seg langs banen og kommer seg videre.
    const d0 = s.trucks[0].dist;
    await advance(page, 4);
    expect((await state(page)).trucks[0].dist).toBeGreaterThan(d0 + 20);
    await page.keyboard.up('w');
  });

  test('mynter plasseres tilfeldig og gir poeng til riktig spiller', async ({ page }) => {
    await open(page);
    const layoutA = await page.evaluate(() => window.__game.game.coins.map((c) => c.x.toFixed(1)).join());
    await page.keyboard.press('Enter');
    await advance(page, 0.1);
    const layoutB = await page.evaluate(() => window.__game.game.coins.map((c) => c.x.toFixed(1)).join());
    expect(layoutA).not.toEqual(layoutB);
    expect(layoutB.split(',').length).toBeGreaterThan(40);
    await advance(page, 3.2);

    await page.evaluate(() => {
      window.__game.game.coins.forEach((c) => { c.taken = true; });
      window.__game.addCoin(0, 90, 0);
    });
    await teleport(page, 1, 80, 0);
    await page.keyboard.down('ArrowUp');
    await advance(page, 2);
    await page.keyboard.up('ArrowUp');
    const s = await state(page);
    expect(s.trucks[1].score).toBe(1);
    expect(s.trucks[0].score).toBe(0);
    await expect(page.locator('#score-1')).toHaveText('1');
    await expect(page.locator('#score-0')).toHaveText('0');
  });

  test('runder telles, og plasseringen følger lederen', async ({ page }) => {
    await open(page);
    await startRace(page);
    const s0 = await state(page);
    expect(s0.trucks[0].lap).toBe(1);
    await expect(page.locator('#lap-0')).toHaveText('Runde 1/3');
    await teleport(page, 0, s0.trackLength - 30, 0);
    await teleport(page, 1, s0.trackLength - 40, 0);
    await page.keyboard.down('w');
    await advance(page, 2);
    await page.keyboard.up('w');
    const s1 = await state(page);
    expect(s1.trucks[0].lap).toBe(2);
    expect(s1.trucks[1].lap).toBe(1);
    expect(s1.trucks[0].place).toBe(1);
    expect(s1.trucks[1].place).toBe(2);
    await expect(page.locator('#lap-0')).toHaveText('Runde 2/3');
    await expect(page.locator('#pos-0')).toHaveText('1.');
    await expect(page.locator('#pos-1')).toHaveText('2.');
  });

  test('kjører man feil vei vises «Feil vei!»', async ({ page }) => {
    await open(page);
    await startRace(page);
    await teleport(page, 0, 60, 0);
    // Snu trucken 180 grader og gi gass.
    await page.evaluate(() => {
      const t = window.__game.game.trucks[0];
      t.theta += Math.PI;
    });
    await page.keyboard.down('w');
    await advance(page, 2.5);
    await page.keyboard.up('w');
    await expect(page.locator('#wrong-0')).toBeVisible();
    await expect(page.locator('#wrong-1')).toBeHidden();
  });
});

test.describe('3D og delt skjerm', () => {
  test('begge halvdeler av skjermen tegner en 3D-scene', async ({ page }) => {
    await open(page);
    await startRace(page);
    await page.keyboard.down('w');
    await page.keyboard.down('ArrowUp');
    await advance(page, 1);
    expect((await state(page)).triangles).toBeGreaterThan(1000);
    const colours = await page.evaluate(() => {
      const c = document.getElementById('game');
      const copy = document.createElement('canvas');
      copy.width = c.width; copy.height = c.height;
      const ctx = copy.getContext('2d');
      ctx.drawImage(c, 0, 0);
      const count = (x0, x1) => {
        const d = ctx.getImageData(x0, 0, x1 - x0, c.height).data;
        const set = new Set();
        for (let i = 0; i < d.length; i += 4 * 97) set.add(`${d[i] >> 4},${d[i + 1] >> 4},${d[i + 2] >> 4}`);
        return set.size;
      };
      const w = c.width;
      return [count(0, Math.floor(w / 2) - 4), count(Math.floor(w / 2) + 4, w)];
    });
    expect(colours[0]).toBeGreaterThan(12);
    expect(colours[1]).toBeGreaterThan(12);
  });

  test('all synlig tekst er på norsk', async ({ page }) => {
    await open(page);
    const text = await page.locator('body').innerText();
    for (const english of ['Player', 'Score', 'Press', 'Start game', 'Winner', 'Controls', 'Jump', 'Reverse', 'Accelerate', 'Keyboard', 'Lap']) {
      expect(text).not.toContain(english);
    }
    await expect(page.locator('.vp0')).toContainText('Spiller 1');
    await expect(page.locator('.vp0')).toContainText('mynter');
    await expect(page.locator('.vp0')).toContainText('Runde');
  });
});

test.describe('Hele løpet', () => {
  test('tre runder kan kjøres: en spiller vinner, og nytt løp kan startes', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__pads.connect(0); window.__pads.connect(1); });
    await startRace(page, { quiet: false });
    const result = await driveAll(page);
    expect(result.state).toBe('finished');
    expect([0, 1]).toContain(result.winner);
    expect(result.trucks[result.winner].dist).toBeGreaterThanOrEqual(result.trackLength * 3);
    expect(result.trucks[0].score + result.trucks[1].score).toBeGreaterThan(0);

    await expect(page.locator('#results')).toBeVisible();
    await expect(page.locator('#winner-text')).toHaveText(`Spiller ${result.winner + 1} vant!`);
    await expect(page.locator('#res-score-0')).toHaveText(String(result.trucks[0].score));
    await expect(page.locator('#res-score-1')).toHaveText(String(result.trucks[1].score));
    await expect(page.locator('#winner-time')).toContainText('Tid:');

    for (const i of [0, 1]) { await padSet(page, i, BTN.R2, 0); await padAxis(page, i, 0, 0); }
    await advance(page, 1.5);
    const cross = async () => { await padSet(page, 0, BTN.CROSS, 1); await advance(page, 0.05); await padSet(page, 0, BTN.CROSS, 0); await advance(page, 0.05); return state(page); };
    expect((await cross()).state).toBe('finished'); // ✕ er hoppknappen, og noen hopper fortsatt
    await advance(page, 1.2);
    const s = await cross();
    expect(s.state).toBe('countdown');
    expect(s.trucks[0].score).toBe(0);
    expect(s.trucks[0].dist).toBeLessThan(0);
    expect(s.net.seed).not.toBe(result.net.seed); // ny bane (banelengden er et multiplum av punktavstanden og kan tilfeldigvis bli lik)
    await expect(page.locator('#results')).toBeHidden();
  });

  test('Esc går til startskjermen', async ({ page }) => {
    await open(page);
    await startRace(page);
    await page.keyboard.press('Escape');
    await advance(page, 0.05);
    expect((await state(page)).state).toBe('menu');
    await expect(page.locator('#menu')).toBeVisible();
  });
});
