import { test, expect } from '@playwright/test';
import { open, startRace, advance, state, mockGamepads, padSet, BTN } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';

test.describe('Lyd', () => {
  test('motoren girer opp med farten, faller i turtall ved girskift og ruser fritt i lufta', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { EngineModel, IDLE_RPM, REDLINE, GEARS } = await import('/src/engine-sound.js');
      const dt = 1 / 60;
      const idle = new EngineModel();
      for (let k = 0; k < 60; k++) idle.update(dt, 0, 0);
      const m = new EngineModel();
      const gears = [m.gear];
      let speed = 0, maxRpm = 0, drop = false;
      for (let k = 0; k < 400; k++) {
        speed = Math.min(40, speed + 15 * dt);
        const gear = m.gear;
        m.update(dt, speed, 1, false, 15);
        maxRpm = Math.max(maxRpm, m.rpm);
        if (m.gear !== gear) {
          gears.push(m.gear);
          const before = m.rpm;
          for (let j = 0; j < 9; j++) { speed = Math.min(40, speed + 15 * dt); m.update(dt, speed, 1, false, 15); }
          if (m.rpm < before - 400) drop = true;
        }
      }
      const air = new EngineModel();
      for (let k = 0; k < 90; k++) air.update(dt, 20, 1, true);
      return { idle: idle.rpm, IDLE_RPM, gears, maxRpm, REDLINE, drop, air: air.rpm, top: GEARS.length - 1 };
    });
    expect(Math.abs(r.idle - r.IDLE_RPM)).toBeLessThan(5);
    expect(r.gears).toEqual([0, 1, 2, 3, 4]); // 40 m/s ligger i femte (øverste) gir
    expect(r.drop).toBe(true);
    expect(r.maxRpm).toBeLessThanOrEqual(r.REDLINE);
    expect(r.air).toBeGreaterThan(4500);
  });

  test('alle baner får en spillbar låt, også gjennom siste runde og menyen', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { Music, makeSong } = await import('/src/music.js');
      let bad = 0;
      for (let seed = 0; seed < 300; seed++) {
        for (const menu of [false, true]) {
          const s = makeSong(seed, menu);
          for (const n of [...s.melA, ...s.melB, ...s.melB2]) if (!Number.isInteger(n.deg) || n.deg < 0 || n.deg > 13) bad++;
        }
      }
      let errors = 0;
      const orig = console.error;
      console.error = () => { errors++; };
      for (const seed of [1, 7, 42, 99, 1234]) {
        const ctx = new OfflineAudioContext(2, 4410, 44100);
        const m = new Music(ctx, ctx.destination, ctx.destination, ctx.createBuffer(1, 88200, 44100));
        clearInterval(m.timer);
        m.play('race', seed);
        m.scheduleUntil(60);
        m.setFinal(true);
        m.scheduleUntil(100);
        const steps = m.perf.step;
        m.play('menu');
        m.perf.next = 0;
        m.scheduleUntil(30);
        if (steps < 100 * 4 * 2) errors++; // minst 128 bpm: sequenceren må ha gått hele veien
      }
      console.error = orig;
      return { bad, errors };
    });
    expect(r.bad).toBe(0);
    expect(r.errors).toBe(0);
  });

  test('motorlyden gjengis uten klipping eller stillhet', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { EngineVoice, makeEngineAssets, rng } = await import('/src/engine-sound.js');
      const sr = 44100, secs = 3;
      const ctx = new OfflineAudioContext(2, sr * secs, sr);
      const v = new EngineVoice(ctx, ctx.destination, makeEngineAssets(ctx, rng(1)), 0);
      let speed = 0;
      for (let k = 0; k < secs * 60; k++) {
        speed = Math.min(40, speed + 0.3);
        v.update(1 / 60, { on: true, speed, throttle: 1, accel: 18, onRoad: true, gain: 1, pan: 0 }, k / 60);
      }
      const d = (await ctx.startRendering()).getChannelData(0);
      let sum = 0, peak = 0, finite = true;
      for (const x of d) { if (!Number.isFinite(x)) finite = false; sum += x * x; peak = Math.max(peak, Math.abs(x)); }
      return { finite, rms: 20 * Math.log10(Math.sqrt(sum / d.length)), peak };
    });
    expect(r.finite).toBe(true);
    expect(r.rms).toBeGreaterThan(-40);
    expect(r.peak).toBeLessThan(1);
  });

  test('lyden følger løpet: én motor per truck, løpsmusikk, og M slår musikken av og på', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await open(page, { query: 'ai=1' });
    await page.evaluate(() => localStorage.removeItem('monstertruck-musikk'));
    await startRace(page);
    await page.waitForFunction(() => {
      const { sound, game } = window.__game;
      return sound.ctx && sound.voices.length === game.trucks.length && sound.music.mode === 'race';
    });
    await page.keyboard.down('KeyW');
    await advance(page, 3);
    await page.keyboard.up('KeyW');
    // Motormodellen oppdateres hver frame, så vent til den har fanget opp farten.
    await page.waitForFunction(() => window.__game.sound.voices[0].model.gear >= 3);

    await page.keyboard.press('KeyM');
    await expect(page.locator('#toast')).toHaveText('Musikk av');
    expect(await page.evaluate(() => [window.__game.sound.musicOn, localStorage.getItem('monstertruck-musikk')])).toEqual([false, '0']);
    await page.keyboard.press('KeyM');
    await expect(page.locator('#toast')).toHaveText('Musikk på');
    expect(await page.evaluate(() => window.__game.sound.musicOn)).toBe(true);

    expect(await page.evaluate(() => window.__game.sound.failed)).toBe(0);
    expect(errors).toEqual([]);
  });

  test('alle lydeffekter kan spilles, også for trucker langt unna eller som ikke finnes', async ({ page }) => {
    await open(page, { query: 'ai=1' });
    await startRace(page);
    const failed = await page.evaluate(() => {
      const { sound, game } = window.__game;
      game.trucks[2].x += 300; // boten langt unna
      sound.update(1 / 60, game, { listeners: [0, 1], pans: [-0.3, 0.3, 0] });
      const events = [{ type: 'tick' }, { type: 'go' }];
      for (const truck of [0, 2, 9]) {
        events.push({ type: 'coin', truck }, { type: 'land', truck }, { type: 'lap', truck, lap: 1 }, { type: 'lap', truck, lap: 2 },
          { type: 'bump', truck, other: 1, power: 20 }, { type: 'bump', truck, power: 6 }, { type: 'star', truck }, { type: 'finish', truck });
        for (const item of ['turbo', 'shield', 'rocket', 'oil', 'mine', 'barricade']) events.push({ type: 'item', truck, item });
        for (const cause of ['rocket', 'mine', 'shield', 'spin']) for (const shielded of [false, true]) events.push({ type: 'hit', truck, cause, shielded });
        for (const why of ['off', 'water', 'rocket']) events.push({ type: 'rescue', truck, why });
      }
      for (const e of events) sound.event(e);
      return sound.failed;
    });
    expect(failed).toBe(0);
  });

  test('fem trucker, eksplosjoner og knuste vrak på en gang klipper ikke, og nye hendelser spilles uten feil', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { Sound } = await import('/src/sound.js');
      const sr = 44100, secs = 2, ctx = new OfflineAudioContext(2, sr * secs, sr);
      const s = new Sound();
      s.ctx = ctx;
      s.build();
      clearInterval(s.music.timer);
      const trucks = Array.from({ length: 5 }, (_, i) => ({ x: i * 4, z: 0, theta: 0, vx: 40, vz: 11, onRoad: true, turbo: 1, drift: 2, surface: i }));
      const game = { trucks, state: 'racing', seed: 7, lap: () => 3, winner: 0 };
      const opts = { listeners: [0, 1, 2, 3, 4], pans: [], throttle: [1, 1, 1, 1, 1] };
      const kinds = ['jump', 'land', 'trick', 'trickland', 'trickfail', 'crush', 'startboost', 'boost', 'hit'];
      for (let k = 0; k < 80; k++) {
        ctx.suspend((k * 1024) / sr).then(() => {
          if (k % 10 === 5) for (const type of kinds) for (let truck = 0; truck < 5; truck++) s.event({ type, truck, power: 18, tier: 3, count: 3, kind: 3, cause: 'rocket' });
          s.update(1024 / sr, game, opts);
          s.music.scheduleUntil(ctx.currentTime + 0.15);
          ctx.resume();
        });
      }
      const d = (await ctx.startRendering()).getChannelData(0);
      let peak = 0, sum = 0;
      for (const x of d) { peak = Math.max(peak, Math.abs(x)); sum += x * x; }
      return { peak, rms: 10 * Math.log10(sum / d.length), failed: s.failed };
    });
    expect(r.failed).toBe(0);
    expect(r.peak).toBeLessThan(0.99);
    expect(r.rms).toBeGreaterThan(-30);
  });

  test('biomet gir låten karakter, og siste runde går fortere', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { Music, makeSong } = await import('/src/music.js');
      const { BIOMES } = await import('/src/sim/biomes.js');
      let errors = 0;
      const orig = console.error;
      console.error = () => { errors++; };
      const keys = new Set();
      let faster = true;
      for (const biome of BIOMES) {
        const song = makeSong(42, false, biome);
        keys.add([song.scale.join(), song.arpWave, song.leadWave, song.bpm, song.groove].join('|'));
        const ctx = new OfflineAudioContext(2, 4410, 44100);
        const m = new Music(ctx, ctx.destination, ctx.destination, ctx.createBuffer(1, 88200, 44100));
        clearInterval(m.timer);
        m.play('race', 42, { biome });
        m.scheduleUntil(20);
        const before = m.perf.stepDur;
        m.setFinal(true);
        m.scheduleUntil(60);
        if (!(m.perf.stepDur < before * 0.95)) faster = false;
      }
      console.error = orig;
      return { errors, kinds: keys.size, faster };
    });
    expect(r.errors).toBe(0);
    expect(r.kinds).toBeGreaterThanOrEqual(6);
    expect(r.faster).toBe(true);
  });

  test('lyd fra andre trucker plasseres etter avstand og retning', async ({ page }) => {
    await open(page);
    await page.keyboard.press('KeyN'); // låser opp lyden
    const r = await page.evaluate(() => {
      const { sound } = window.__game;
      const trucks = [{ x: 0, z: 0, theta: 0 }, { x: 0, z: 10, theta: 0 }, { x: 0, z: -10, theta: 0 }, { x: 200, z: 0, theta: 0 }];
      sound.view = { trucks, listeners: [0], pans: [], ownGain: 1 };
      const w = [0, 1, 2, 3].map((i) => sound.where(i));
      return w.map(({ gain, pan, own }) => ({ gain, pan, own }));
    });
    expect(r[0]).toEqual({ gain: 1, pan: 0, own: true });
    // Trucken ser langs +x, så +z er til høyre for den (og for kameraet bak den).
    expect(r[1].pan).toBeGreaterThan(0.3);
    expect(r[2].pan).toBeLessThan(-0.3);
    expect(r[1].gain).toBeGreaterThan(0.5);
    expect(r[3].gain).toBeLessThan(0.02);
  });
});

const panel = (page) => page.locator('#sound');
const levels = (page) => page.evaluate(() => window.__game.sound.levels);
const gains = (page) => page.evaluate(() => {
  const s = window.__game.sound;
  return { motor: s.engineBus.gain.value, effekt: s.sfx.gain.value, effektklang: s.fxVerb.gain.value, musikk: s.musicBus.gain.value, musikklang: s.musicVerb.gain.value };
});
// Glidningen er kort, så nivåene er framme etter et øyeblikk.
const expectGains = async (page, want) => {
  for (const [name, value] of Object.entries(want)) await expect.poll(async () => (await gains(page))[name], { message: name }).toBeCloseTo(value, 3);
};

// Spiller av bare effekter og motorer ('fx') eller bare musikk ('music') i en frakoblet lydgraf, og gir toppverdien og effekten.
const render = (page, part, set) => page.evaluate(async ([part, set]) => {
  const { Sound } = await import('/src/sound.js');
  const sr = 22050, ctx = new OfflineAudioContext(2, sr * 2, sr);
  const s = new Sound();
  s.ctx = ctx;
  s.levels = set;
  s.build();
  clearInterval(s.music.timer);
  if (part === 'music') {
    s.music.play('race', 7);
    s.music.scheduleUntil(2);
  } else {
    s.music.setEnabled(false);
    s.musicOn = false;
    const trucks = [{ x: 0, z: 0, theta: 0, vx: 30, vz: 0, onRoad: true }];
    s.update(1 / 60, { trucks, state: 'racing', seed: 7, lap: () => 1, winner: 0, laps: 3 }, { listeners: [0], throttle: [1] });
    s.event({ type: 'coin', truck: 0 });
    s.event({ type: 'item', truck: 0, item: 'turbo' });
  }
  const d = (await ctx.startRendering()).getChannelData(0);
  let peak = 0, sum = 0;
  for (const x of d) { peak = Math.max(peak, Math.abs(x)); sum += x * x; }
  return { peak, rms: Math.sqrt(sum / d.length), failed: s.failed };
}, [part, set]);

test.describe('Lydnivå', () => {
  test('uten valg er nivåene som før, og et nytt nivå følger kvadratet', async ({ page }) => {
    await open(page);
    await page.keyboard.press('KeyN');
    expect(await levels(page)).toEqual({ music: 1, fx: 1 });
    await expectGains(page, { motor: 0.68, effekt: 0.37, effektklang: 1, musikk: 0.58 * 1.1, musikklang: 1 });
    await page.evaluate(() => window.__game.sound.setLevel('fx', 0.5));
    await expectGains(page, { motor: 0.68 / 4, effekt: 0.37 / 4, effektklang: 0.25, musikk: 0.58 * 1.1, musikklang: 1 });
    await page.evaluate(() => window.__game.sound.setLevel('music', 0.5));
    await expectGains(page, { motor: 0.68 / 4, musikk: 0.58 * 1.1 / 4, musikklang: 0.25 });
  });

  test('hvert nivå demper bare sin egen del, klangen også, og 0 er helt stille', async ({ page }) => {
    await open(page);
    for (const [part, other] of [['fx', 'music'], ['music', 'fx']]) {
      const full = await render(page, part, { music: 1, fx: 1 });
      const otherOff = await render(page, part, { music: 1, fx: 1, [other]: 0 });
      const half = await render(page, part, { music: 1, fx: 1, [part]: 0.5 });
      const off = await render(page, part, { music: 1, fx: 1, [part]: 0 });
      expect([full.failed, off.failed]).toEqual([0, 0]);
      expect(full.peak).toBeGreaterThan(0.01);
      expect(otherOff.rms).toBeCloseTo(full.rms, 5);
      expect(half.rms).toBeLessThan(full.rms * 0.5);
      expect(off.peak).toBe(0);
    }
  });

  test('nivåene huskes etter ny innlasting, også før lyden er låst opp', async ({ page }) => {
    await open(page);
    await page.evaluate(() => { window.__game.sound.setLevel('music', 0.4); window.__game.sound.setLevel('fx', 0); });
    await page.reload();
    await page.waitForFunction(() => !!window.__game);
    expect(await levels(page)).toEqual({ music: 0.4, fx: 0 });
    await page.keyboard.press('KeyN');
    await expectGains(page, { motor: 0, effekt: 0, effektklang: 0, musikk: 0.58 * 1.1 * 0.16, musikklang: 0.16 });
  });

  test('en ugyldig lagret verdi gir fullt nivå', async ({ page }) => {
    await open(page);
    const r = await page.evaluate(async () => {
      const { Sound } = await import('/src/sound.js');
      return ['tull', 'null', '7', '{"music":"høy"}', '{"music":5,"fx":-1}', '{"fx":0.3}'].map((v) => {
        localStorage.setItem('monstertruck-lydniva', v);
        return new Sound().levels;
      });
    });
    const full = { music: 1, fx: 1 };
    expect(r).toEqual([full, full, full, full, { music: 1, fx: 0 }, { music: 1, fx: 0.3 }]);
  });

  test('panelet i menyen: tast og knapp, og piltaster og Enter når ikke menyen', async ({ page }) => {
    await open(page);
    await advance(page, 0.05);
    const menu = () => page.evaluate(() => [window.__game.menu.page, window.__game.menu.at, window.__game.menu.view.setup.biome, window.__game.menu.view.ai]);
    const before = await menu();
    await page.keyboard.press('KeyL');
    await expect(panel(page)).toBeVisible();
    await expect(page.locator('#level-music')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowDown');
    await expect(page.locator('#level-fx')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    expect(await levels(page)).toEqual({ music: 0.9, fx: 0.95 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await advance(page, 0.1);
    expect((await state(page)).state).toBe('menu');
    expect(await menu()).toEqual(before);
    await page.keyboard.press('Escape');
    await expect(panel(page)).toBeHidden();

    const home = (on) => page.evaluate((on) => window.__game.home.toggle(on), on);
    await home(true);
    await page.getByRole('button', { name: 'Innstillinger' }).click();
    await expect(panel(page)).toBeVisible();
    await page.getByRole('button', { name: /Ferdig/ }).click();
    await expect(panel(page)).toBeHidden();
    await page.keyboard.press('KeyL');
    await page.mouse.click(5, 5);
    await expect(panel(page)).toBeHidden();
    await home(false);
    await page.keyboard.press('KeyL');
    await page.keyboard.press('KeyL');
    await expect(panel(page)).toBeHidden();
    // Når panelet er lukket, styrer tastene menyen igjen.
    await page.keyboard.press('Enter');
    await advance(page, 0.1);
    expect((await state(page)).state).toBe('countdown');
  });

  test('panelet viser om musikken er av, og å dra den opp slår den på', async ({ page }) => {
    await open(page);
    await page.keyboard.press('KeyL');
    const music = panel(page).locator('[data-music]'), value = panel(page).locator('output').first();
    await music.click();
    await expect(music).toContainText('Musikk av');
    await expect(value).toHaveText('Av');
    expect(await page.evaluate(() => localStorage.getItem('monstertruck-musikk'))).toBe('0');
    await page.keyboard.press('KeyM');
    await expect(value).toHaveText('100 %');
    await page.keyboard.press('KeyM');
    await page.locator('#level-music').fill('0');
    await expect(value).toHaveText('Av');
    await page.locator('#level-music').fill('60');
    await expect(value).toHaveText('60 %');
    await expect(music).toContainText('Musikk på');
    expect(await page.evaluate(() => window.__game.sound.musicOn)).toBe(true);
  });

  test('midt i et løp stopper ikke panelet spillet, og tastene går ikke til trucken', async ({ page }) => {
    await open(page);
    await startRace(page);
    await page.keyboard.press('KeyL');
    await expect(panel(page)).toBeVisible();
    await page.keyboard.down('ArrowUp');
    await advance(page, 1);
    await page.keyboard.up('ArrowUp');
    const s = await state(page);
    expect(s.state).toBe('racing');
    expect(s.time).toBeGreaterThan(0.9);
    expect(s.trucks[0].speed).toBeLessThan(0.5);
    await page.keyboard.press('Escape'); // lukker panelet, avslutter ikke løpet
    await advance(page, 0.1);
    await expect(panel(page)).toBeHidden();
    expect((await state(page)).state).toBe('racing');
    await page.evaluate(() => document.getElementById('stage').insertAdjacentHTML('beforeend', '<button data-sound="toggle" style="position:absolute;left:0;top:0;z-index:20">Åpne lyd</button>'));
    await page.getByRole('button', { name: 'Åpne lyd' }).click();
    await expect(panel(page)).toBeVisible();
    await page.getByRole('button', { name: 'Åpne lyd' }).click();
    await expect(panel(page)).toBeHidden();
  });

  test('en kontroller styrer panelet og ikke menyen', async ({ page }) => {
    await mockGamepads(page);
    await open(page);
    await page.evaluate(() => window.__pads.connect(0));
    await advance(page, 0.05);
    const press = async (btn) => { await padSet(page, 0, btn, 1); await advance(page, 0.05); await padSet(page, 0, btn, 0); await advance(page, 0.05); };
    await page.keyboard.press('KeyL');
    await press(BTN.DPAD_LEFT);
    expect((await levels(page)).music).toBe(0.95);
    await press(BTN.CROSS);
    await press(BTN.OPTIONS);
    expect((await state(page)).state).toBe('menu');
    await press(1); // ○ lukker
    await expect(panel(page)).toBeHidden();
  });

  test.describe('i appen på liggende iPhone', () => {
    test.use({ hasTouch: true, isMobile: true, viewport: { width: 667, height: 375 } });

    test('glidebryterne kan dras med fingeren, og trykk på panelet styrer ikke trucken', async ({ page }) => {
      await mockApp(page);
      await openApp(page, 'ai=1');
      await advance(page, 0.05);
      const cdp = await page.context().newCDPSession(page);
      const touch = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
      const drag = async (selector, from, to) => {
        const b = await page.locator(selector).boundingBox(), y = b.y + b.height / 2;
        await touch('touchStart', [{ x: b.x + b.width * from, y }]);
        for (const k of [0.25, 0.5, 0.75, 1]) await touch('touchMove', [{ x: b.x + b.width * (from + (to - from) * k), y }]);
        await touch('touchEnd', []);
      };
      const fits = () => page.evaluate(() => [...document.querySelectorAll('#sound .box, #sound input, #sound button')].every((e) => {
        const r = e.getBoundingClientRect();
        return r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.height >= 43.5;
      }));

      await page.evaluate(() => window.__game.home.toggle(true));
      await page.getByRole('button', { name: 'Innstillinger' }).tap();
      await expect(panel(page)).toBeVisible();
      expect(await fits()).toBe(true);
      await drag('#level-music', 0.95, 0.3);
      expect((await levels(page)).music).toBeLessThan(0.5);
      await page.getByRole('button', { name: 'Ferdig' }).tap();
      await expect(panel(page)).toBeHidden();

      await page.evaluate(() => window.__game.home.toggle(false));
      await startRace(page);
      await page.locator('#soundbtn').tap();
      await expect(panel(page)).toBeVisible();
      await drag('#level-fx', 0.95, 0.2);
      expect((await levels(page)).fx).toBeLessThan(0.4);
      const b = await page.locator('#level-fx').boundingBox();
      await touch('touchStart', [{ x: b.x + 20, y: b.y + b.height / 2 }]);
      expect(await page.evaluate(() => window.__game.input.player(0))).toMatchObject({ steer: 0, throttle: 0, jump: false });
      await touch('touchEnd', []);
      // Gassknappen ved siden av virker, og trykket lukker panelet.
      const gas = await page.locator('#touch .gas').boundingBox();
      await touch('touchStart', [{ x: gas.x + gas.width / 2, y: gas.y + gas.height / 2 }]);
      expect((await page.evaluate(() => window.__game.input.player(0))).throttle).toBe(1);
      await touch('touchEnd', []);
      await expect(panel(page)).toBeHidden();
    });
  });
});

test('den som svinger med kontroller mens lydpanelet er åpent i løpet, endrer ikke lydnivået', async ({ page }) => {
  await mockGamepads(page);
  await open(page);
  await page.evaluate(() => window.__pads.connect(0));
  await advance(page, 0.1);
  await startRace(page);
  await page.keyboard.press('KeyL');
  await expect(page.locator('#sound')).toBeVisible();
  const levels = () => page.evaluate(() => ({ ...window.__game.sound.levels }));
  const steer = async () => {
    await page.evaluate(() => window.__pads.axis(0, 0, -1));
    await advance(page, 0.3);
    await page.evaluate(() => window.__pads.axis(0, 0, 0));
    await advance(page, 0.1);
  };
  await steer();
  expect(await levels()).toEqual({ music: 1, fx: 1 });
  await expect(page.locator('#sound')).toBeVisible();
  // I menyen styrer kontrolleren panelet.
  await page.keyboard.press('KeyL');
  await page.keyboard.press('Escape');
  await advance(page, 0.1);
  await page.keyboard.press('KeyL');
  await steer();
  expect((await levels()).music).toBeLessThan(1);
});
