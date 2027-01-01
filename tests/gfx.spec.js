import { test, expect } from '@playwright/test';
import { gfxFor, watchGfx } from '../src/app/gfx.js';
import { AdaptiveQuality, Savings, SAVINGS, STEPS } from '../src/render/quality.js';
import { inPixels } from '../src/render/panes.js';
import { open, startRace } from './helpers.js';
import { mockApp, openApp } from './app-helpers.js';

// Grafikknivåene. Headless Chrome tegner i programvare, så her sjekkes hva som tegnes, ikke hvor fort det går.
test.use({ viewport: { width: 960, height: 600 } });

const DEVICES = { lav: { family: 6 }, middels: { family: 7 }, hoy: { family: 9 }, ultra: { family: 10 } };

async function openLevel(page, level, device = {}) {
  await mockApp(page);
  await page.addInitScript((d) => { window.__device = d; }, { ...DEVICES[level], ...device });
  await openApp(page);
}

// Stiller opp n trucker en bit ut i løpet og tegner n ruter.
const drawRace = (page, seed, n) => page.evaluate(([seed, n]) => {
  const g = window.__game, G = g.game, R = g.renderer;
  G.start(n, seed);
  G.state = 'racing'; G.countdown = 0;
  G.trucks.forEach((_, i) => g.teleport(i, 0.12 * G.track.length + i * 9, i % 2 ? 4 : -4));
  for (let k = 0; k < 10; k++) G.step(G.trucks.map(() => ({ throttle: 1, steer: 0, brake: 0, jump: false })));
  R.draw(G, 1 / 60, 5);
  const gl = R.renderer.getContext(), px = new Uint8Array(4 * 64);
  gl.readPixels(gl.drawingBufferWidth / 4, gl.drawingBufferHeight / 4, 8, 8, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let instances = 0;
  R.scenery.group.traverse((o) => { if (o.isInstancedMesh) instances += o.count; });
  return { instances, lit: px.reduce((s, v, i) => s + (i % 4 === 3 ? 0 : v), 0), triangles: R.renderer.info.render.triangles };
}, [seed, n]);

test.describe('nivåvalg', () => {
  const level = (device, choice = null) => gfxFor(device, choice).level;

  test('brikkefamilien og modellen gir nivået, og ukjente enheter får noe fornuftig', () => {
    expect([5, 6, 7, 8, 9, 10, 11, 14].map((family) => level({ family }))).toEqual(['lav', 'lav', 'middels', 'middels', 'hoy', 'ultra', 'ultra', 'ultra']);
    expect(level({ model: 'iPhone12,1', family: 6 })).toBe('lav'); // iPhone 11
    expect(level({ model: 'iPad13,4', family: 7 })).toBe('hoy'); // M1
    expect(level({ model: 'iPad14,8', family: 8 })).toBe('hoy'); // M2
    expect(level({ model: 'iPhone17,1', family: 9 })).toBe('ultra'); // A18 Pro
    expect(level({ model: 'iPad16,3', family: 9 })).toBe('ultra'); // M4
    expect(level({ model: 'iPhone99,1' })).toBe('middels');
    expect(level(undefined)).toBe('middels');
    expect(gfxFor({ family: 10, phone: true }, null).maxDpr).toBe(2.5);
    expect(gfxFor({ family: 10 }, null).maxDpr).toBe(2);
  });

  test('spillerens valg, varme og strømsparing', () => {
    expect(level({ family: 10 }, 'batteri')).toBe('lav');
    expect(level({ family: 6 }, 'pent')).toBe('middels');
    const cool = gfxFor({ family: 9 }, null), hot = gfxFor({ family: 9, thermal: 'serious' }, null), critical = gfxFor({ family: 9, thermal: 'critical' }, null);
    expect([hot.level, hot.maxMp, hot.particles, hot.shadowFew, hot.terrainCells, hot.raceFps]).toEqual(['hoy', 1.6, 900, cool.shadowFew, cool.terrainCells, 0]);
    expect(critical.raceFps).toBe(30);
    const saving = gfxFor({ family: 9, lowPower: true }, null);
    expect([saving.maxMp, saving.raceFps, saving.raceFpsMany]).toEqual([cool.maxMp, 30, 30]);
  });

  test('endringer underveis: ned med en gang, opp igjen etter et minutt', () => {
    const real = globalThis.setTimeout;
    let device, later;
    const seen = [];
    globalThis.setTimeout = (fn, ms) => { later = { fn, ms }; return 0; };
    try {
      watchGfx({ on: (_, fn) => { device = fn; } }, (g) => seen.push(g.particles), { family: 9 });
      device({ thermal: 'serious' });
      device({ thermal: 'nominal' });
      expect(seen).toEqual([900, 900]);
      expect(later.ms).toBe(60000);
      later.fn();
      expect(seen.at(-1)).toBe(1400);
    } finally { globalThis.setTimeout = real; }
  });
});

test('oppløsningen pumper ikke når målet er 30 bilder/s', () => {
  const run = (target) => {
    const q = new AdaptiveQuality(0.62);
    q.aim(target);
    let changes = 0;
    for (let t = 0; t < 600000; t += 33.3) changes += q.frame(33.3);
    return { changes, value: q.value };
  };
  expect(run(33.3)).toEqual({ changes: 0, value: 1 });
  expect(run(undefined).changes).toBeGreaterThan(10); // uten mål pumper den, som før
  expect(new AdaptiveQuality(0.74).steps).toEqual([1, 0.86, 0.74]); // laveste trinn på det høyeste nivået
});

test('oppløsningen senkes ikke når det er prosessoren som er for sen', () => {
  const run = (late) => {
    const q = new AdaptiveQuality(0.62);
    q.aim(33.3);
    let changes = 0;
    for (let t = 0; t < 120000; t += 45) changes += q.frame(45, late);
    return changes;
  };
  expect(run(false)).toBe(0);
  expect(run(true)).toBeGreaterThan(0);
  expect(run(undefined)).toBe(run(true)); // nettet og telefonene vet det ikke, og gjør som før
});

test('strict senker alt når noen få bilder blir borte, og husker trinnet', () => {
  // Målt på Apple TV 4K fra 2017 med fire ruter i 50 Hz: full oppløsning gir 44 bilder i sekundet, og 0,74 gir 50.
  const run = (strict, seconds = 60) => {
    const q = new AdaptiveQuality(0.62, strict);
    q.aim(20);
    let changes = 0;
    for (let t = 0; t < seconds * 1000;) { const ft = q.value > 0.74 ? 22.6 : 20; t += ft; changes += q.frame(ft, true); }
    return [q.value, changes];
  };
  expect(run(false)).toEqual([1, 0]);
  expect(run(true, 15)).toEqual([0.74, 2]);
  expect(run(true)[1]).toBeLessThanOrEqual(4); // ett forsøk på å gå opp igjen, ikke en pendel
  expect(new AdaptiveQuality(0.62, true, [2, 0]).value).toBe(0.74);
  for (const bad of [[9], [-1], [1.5], ['x'], 'x', 3, {}, null, undefined]) expect(new AdaptiveQuality(0.62, true, bad).value).toBe(1);
});

test('en skjerm som melder litt ulik bildetid, nullstiller ikke målingen', () => {
  const q = new AdaptiveQuality(0.62, true);
  for (let i = 0; i < 300; i++) { q.aim(i % 7 ? 20.000000000000004 : 20.000041666666668); q.frame(20 + (q.value - 0.62) * 20, true); }
  expect(q.step).toBeGreaterThan(0);
  q.aim(33.3);
  expect(q.ms).toBe(0); // et nytt bildetak er et nytt mål
});

test('strict gir ikke opp å senke selv om banen blir tyngre samtidig', () => {
  const q = new AdaptiveQuality(0.62, true);
  q.aim(20);
  for (let t = 0; t < 8000; t += 25) q.frame(25, true);
  expect(q.value).toBe(0.62);
});

test('ett langt hakk senker ikke oppløsningen når det ellers går jevnt', () => {
  const q = new AdaptiveQuality(0.62, true);
  q.aim(20);
  for (let i = 0; i < 3000; i++) q.frame(i % 250 === 100 ? 230 : 20, true);
  expect(q.step).toBe(0);
});

test('et løp med fire ruter gir ikke uskarpt bilde til den som kjører alene etterpå', () => {
  const q = new AdaptiveQuality(0.62, true);
  q.aim(20);
  expect(q.use(true)).toBe(false); // samme trinn
  for (let t = 0; t < 30000; t += 24) q.frame(20 + (q.value - 0.62) * 20, true);
  expect(q.value).toBe(0.62);
  expect(q.use(false)).toBe(true);
  expect(q.value).toBe(1);
  expect(q.levels).toEqual([0, 3]);
  expect(q.use(true)).toBe(true);
  expect(q.value).toBe(0.62);
  expect(new AdaptiveQuality(0.62, true, q.levels).levels).toEqual([0, 3]);
});

test('rutene på Apple TV fyller lerretet også når oppløsningen er senket', () => {
  const rects = [[0, 0], [960, 0], [0, 540], [960, 540]].map(([x, y]) => ({ x, y, w: 960, h: 540 }));
  expect(rects.map((r) => inPixels(r, 1))[3]).toEqual([960, 540, 960, 540]);
  for (const step of STEPS) {
    const [x, y, w, h] = inPixels(rects[3], step);
    expect(Math.abs(x + w - 1920 * step), `${step}`).toBeLessThanOrEqual(1);
    expect(Math.abs(y + h - 1080 * step), `${step}`).toBeLessThanOrEqual(1);
  }
});

test.describe('spillet sparer når prosessoren er for treg', () => {
  const LAST = SAVINGS.length - 1;
  // Ett løp på så mange sekunder. ms(trinn): bildetiden og tiden prosessoren bruker, [ft, busy].
  function race(s, ms, { seconds = 60, many = true, target = 33.3, ...more } = {}) {
    for (let t = 0; t < seconds * 1000;) { const [ft, busy] = ms(s.level); t += ft; s.frame({ ft, busy, target, racing: true, many, ...more }); }
    const during = s.level;
    s.frame({ ft: target, busy: 1, target, racing: false, many, ...more });
    return during;
  }
  const smooth = (busy) => () => [33.3, busy];

  test('ett trinn om gangen til det går jevnt, og det huskes for hvert antall ruter', () => {
    const stored = [], s = new Savings(null, (v) => stored.push(v));
    expect(race(s, (level) => (level < 2 ? [50, 40] : [33.3, 25]))).toBe(2);
    expect(stored).toEqual([[0, 1], [0, 2]]);
    expect(race(s, smooth(10), { many: false, target: 16.7 })).toBe(0);
    expect(new Savings([0, 2]).levels).toEqual([0, 2]);
    expect(new Savings([9, 'x']).levels).toEqual([0, 0]);
  });

  test('ett og annet bilde for sent, eller et skjermkort som er for tregt, tar ikke bort noe', () => {
    let n = 0;
    expect(race(new Savings(), () => [++n % 30 ? 33.3 : 66, 25])).toBe(0);
    expect(race(new Savings(), () => [50, 10])).toBe(0);
    expect(race(new Savings(), () => [50, 10], { stuck: true })).toBe(LAST); // oppløsningen er alt så lav den kan bli
    expect(race(new Savings(), () => [50, 40], { wait: true })).toBe(0); // oppløsningen skal ned først
  });

  test('ting kommer tilbake mellom løpene når det er tid til overs, og sjeldnere når det ikke gikk', () => {
    const s = new Savings([0, 2]);
    expect(race(s, smooth(10))).toBe(2); // ikke midt i løpet
    expect(s.level).toBe(1);
    const slow = (level) => (level < 2 ? [50, 40] : [33.3, 10]);
    expect(race(s, slow)).toBe(2); // det hakket igjen
    expect(s.level).toBe(2);
    race(s, slow);
    expect(s.level).toBe(1); // det andre gode løpet
    const tight = new Savings([0, 1]);
    race(tight, smooth(25));
    expect(tight.level).toBe(1); // jevnt, men uten tid til overs
  });
});

test('hvert sparetrinn tegner mindre, og uten sparing er alt som før', async ({ page }) => {
  test.setTimeout(120000);
  await openLevel(page, 'lav');
  await drawRace(page, 7, 2);
  const seen = [];
  for (const level of [0, 1, 2]) {
    await page.evaluate((level) => { const R = window.__game.renderer; R.savings.levels = [level, level]; R.bare = !R.savings.now.shadows; R.applyLive(); }, level);
    const { triangles } = await drawRace(page, 7, 2);
    seen.push({ triangles, ...await page.evaluate(() => { const R = window.__game.renderer; return { smoke: R.fx.max, shadows: R.sun.castShadow, rig: R.trucks[0].axles.visible }; }) });
  }
  expect(seen.map(({ smoke, shadows, rig }) => [smoke, shadows, rig])).toEqual([[500, true, true], [250, true, false], [125, false, false]]);
  expect(seen[1].triangles).toBeLessThan(seen[0].triangles);
  expect(seen[2].triangles).toBeLessThan(seen[1].triangles);
});

test('det som er langt unna, tegnes enklere bare når det er bedt om', async ({ page }) => {
  test.setTimeout(120000);
  await openLevel(page, 'lav');
  const count = async (far) => {
    await page.evaluate((far) => { Object.assign(window.__game.renderer.gfx, far); window.__game.renderer.buildWorld(window.__game.game.track, 7); }, far);
    return (await drawRace(page, 7, 4)).triangles;
  };
  await count({}); // det første løpet på siden har andre trucker enn de neste
  const before = await count({}), near = await count({ terrainLod: 1e9, smallRange: 1e9 }), far = await count({ terrainLod: 300, smallRange: 450 });
  expect(near).toBe(before);
  expect(far).toBeLessThan(before * 0.9);
});

test('uten gfx er alle verdiene nettutgavens', async ({ page }) => {
  await open(page);
  await startRace(page);
  const v = await page.evaluate(() => {
    const R = window.__game.renderer, a = R.renderer.getContext().getContextAttributes();
    let terrain = 0;
    R.scenery.group.children[0].traverse((o) => { if (o.isMesh) terrain += o.geometry.index.count / 6; });
    return {
      antialias: a.antialias, preserve: a.preserveDrawingBuffer, ratio: R.renderer.getPixelRatio(), shadow: R.sun.shadow.mapSize.x, casts: R.sun.castShadow,
      half: R.shadowHalf, range: R.range, particles: R.fx.max, pointShare: R.fx.pointShare, terrain, first: R.gfx.shadowsFirst, fps: [R.gfx.raceFps, R.gfx.raceFpsMany, R.gfx.menuFps],
      far: [R.gfx.terrainLod, R.gfx.smallRange].map(String),
    };
  });
  expect(v).toEqual({
    antialias: true, preserve: true, ratio: 1, shadow: 2048, casts: true, half: 58, range: 1, particles: 1400, pointShare: 0,
    terrain: 440 * 440, first: false, fps: [0, 0, 0], far: ['Infinity', 'Infinity'],
  });
});

for (const level of Object.keys(DEVICES)) {
  for (const [from, to] of [[7, 10], [11, 14]]) {
    test(`nivå ${level} tegner biomene ${from}–${to} uten feil`, async ({ page }) => {
      test.setTimeout(240000);
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('favicon.ico')) errors.push(`${m.text()} ${m.location().url}`); });
      await openLevel(page, level);
      expect(await page.evaluate(() => window.__game.renderer.gfx.level)).toBe(level);
      for (let seed = from; seed <= to; seed++) {
        const res = await drawRace(page, seed, seed % 2 ? 4 : 1);
        expect(res.lit, `frø ${seed}`).toBeGreaterThan(0);
        expect(res.triangles, `frø ${seed}`).toBeGreaterThan(10000);
      }
      expect(errors).toEqual([]);
    });
  }
}

test('lavt nivå tynner dekoren likt hver gang, uten å røre simuleringen', async ({ page, browser }) => {
  test.setTimeout(240000);
  const trees = async (p, level) => {
    await openLevel(p, level);
    const first = await drawRace(p, 12, 1); // høst: mye skog
    await drawRace(p, 8, 1);
    const again = await drawRace(p, 12, 1);
    expect(again.instances).toBe(first.instances);
    return { instances: first.instances, truck: await p.evaluate(() => JSON.stringify([window.__game.state().trucks, window.__game.game.coins])) };
  };
  const other = await browser.newPage();
  const low = await trees(page, 'lav'), high = await trees(other, 'hoy');
  await other.close();
  expect(low.instances).toBeLessThan(high.instances * 0.75);
  expect(low.truck).toBe(high.truck);
});

for (const [level, far] of [['lav'], ['middels'], ['lav', 'langt unna']]) test(`det grovere bakkenettet på nivå ${level}${far ? ` ${far}` : ''} stikker ikke opp gjennom veien`, async ({ page }) => {
  test.setTimeout(240000);
  await openLevel(page, level);
  const worst = await page.evaluate(async (far) => {
    const { posAt, deckAt, halfWidthAt } = await import('/src/sim/track.js');
    const { groundHeight } = await import('/src/sim/terrain.js');
    const g = window.__game, G = g.game, R = g.renderer;
    if (far) R.gfx.terrainLod = 300; // da er det et enda grovere nett ved siden av
    let worst = -Infinity;
    for (let seed = 7; seed <= 14; seed++) {
      G.newRace(seed);
      R.buildWorld(G.track, seed);
      // Trekantene i bakken, sortert i ruter etter hvor de ligger.
      const grid = new Map(), S = 16;
      R.scenery.group.children[0].traverse((o) => {
        if (!o.isMesh) return;
        const p = o.geometry.attributes.position, index = o.geometry.index;
        const { dense, sparse } = o.userData;
        if (far && !(sparse > 0 && sparse < dense && dense + sparse === index.count)) throw new Error('mangler det grove nettet');
        for (let k = far ? dense : 0; k < index.count; k += 3) {
          const t = [0, 1, 2].map((n) => { const i = index.getX(k + n); return [p.getX(i), p.getY(i), p.getZ(i)]; });
          const xs = t.map((v) => v[0]), zs = t.map((v) => v[2]);
          if (Math.max(...xs) - Math.min(...xs) > 60) continue;
          for (let i = Math.floor(Math.min(...xs) / S); i <= Math.floor(Math.max(...xs) / S); i++) {
            for (let j = Math.floor(Math.min(...zs) / S); j <= Math.floor(Math.max(...zs) / S); j++) {
              const id = `${i} ${j}`;
              if (!grid.has(id)) grid.set(id, []);
              grid.get(id).push(t);
            }
          }
        }
      });
      for (let s = 0; s < G.track.length; s += 4) {
        if (deckAt(G.track, s) > 0) continue;
        const hw = halfWidthAt(G.track, s);
        for (const f of [-0.9, -0.45, 0, 0.45, 0.9]) {
          const { x, z } = posAt(G.track, s, f * hw), road = groundHeight(x, z);
          for (const [[ax, ay, az], [bx, by, bz], [cx, cy, cz]] of grid.get(`${Math.floor(x / S)} ${Math.floor(z / S)}`) ?? []) {
            const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
            const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
            if (u < 0 || v < 0 || u + v > 1) continue;
            worst = Math.max(worst, u * ay + v * by + (1 - u - v) * cy - road);
          }
        }
      }
    }
    return worst;
  }, far);
  console.log(level, 'bakke over veiens underlag (m):', worst);
  expect(worst).toBeLessThan(0.03); // asfalten ligger 4 cm over underlaget
});

test('skyggekartene først gir samme bilde med færre bytter av tegneflate', async ({ page }) => {
  test.setTimeout(240000);
  await openLevel(page, 'hoy');
  expect(await page.evaluate(() => window.__game.renderer.gfx.shadowsFirst)).toBe(true);
  for (const [n, seed] of [[1, 7], [2, 9], [4, 12]]) {
    await drawRace(page, seed, n);
    const res = await page.evaluate(() => {
      const g = window.__game, G = g.game, R = g.renderer, gl = R.renderer.getContext();
      // Et pass på en flisbasert GPU: tegning eller tømming på en annen flate enn forrige gang.
      let bound = null, drawn, canvasPasses = 0, passes = 0;
      const bind = gl.bindFramebuffer;
      gl.bindFramebuffer = (target, fb) => { if (target !== gl.READ_FRAMEBUFFER) bound = fb; bind.call(gl, target, fb); };
      for (const name of ['clear', 'drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced']) {
        const real = gl[name];
        gl[name] = (...args) => {
          if (bound !== drawn) { drawn = bound; passes++; if (bound === null) canvasPasses++; }
          real.apply(gl, args);
        };
      }
      const shot = (first) => {
        R.gfx.shadowsFirst = first;
        R.draw(G, 0, 5);
        drawn = undefined; passes = canvasPasses = 0;
        R.draw(G, 0, 5);
        const count = { passes, canvasPasses };
        const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return { px, ...count };
      };
      const diff = (a, b) => {
        let changed = 0, max = 0;
        for (let i = 0; i < a.length; i += 4) {
          const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
          if (d > 8) changed++;
          max = Math.max(max, d);
        }
        return { share: changed / (a.length / 4), max };
      };
      const plain = shot(false), first = shot(true), noise = shot(false);
      // Uten skygger må bildet bli tydelig annerledes, ellers sier sammenligningen ingenting om skyggene.
      R.sun.shadow.intensity = 0;
      const none = shot(true);
      R.sun.shadow.intensity = 1;
      return {
        first: diff(plain.px, first.px), noise: diff(plain.px, noise.px), shadows: diff(plain.px, none.px),
        plain: [plain.passes, plain.canvasPasses], reordered: [first.passes, first.canvasPasses],
      };
    });
    console.log(`${n} ruter:`, JSON.stringify(res));
    expect(res.first.share, `${n} ruter`).toBeLessThan(0.001);
    expect(res.shadows.share, `${n} ruter`).toBeGreaterThan(0.005);
    expect(res.reordered[1]).toBe(1); // lerretet tegnes i ett pass
    expect(res.plain[1]).toBeGreaterThanOrEqual(n);
    if (n > 1) expect(res.reordered[0]).toBeLessThan(res.plain[0]);
  }
});

test('bare vrakene som kan ses tegnes når det er bedt om, og bildet er det samme', async ({ page }) => {
  await openLevel(page, 'hoy');
  const res = await page.evaluate(() => {
    const g = window.__game, G = g.game, R = g.renderer, gl = R.renderer.getContext();
    const { drawingBufferWidth: w, drawingBufferHeight: h } = gl, all = { ...R.gfx };
    const shot = (near) => {
      R.gfx.smallRange = near ? 1e6 : Infinity;
      R.worldKey = R.trackRef = null; // bygg verdenen på nytt
      R.draw(G, 0, 1, [0, 1]);
      for (let k = 0; k < 40; k++) R.wrecks.update(G.wrecks, 1 / 60); // det overkjørte vraket blir flatt
      R.camReady = false; R.draw(G, 0, 1, [0, 1]);
      const px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return { px, drawn: R.wrecks.meshes.map((m) => (m.visible ? m.count : 0)), tris: R.renderer.info.render.triangles };
    };
    G.start(2, 11);
    G.state = 'racing'; G.countdown = 0;
    const [a, b] = G.wrecks;
    b.crushed = true;
    g.teleport(0, a.s - 14, 0); g.teleport(1, b.s - 14, 0);
    const before = shot(false), after = shot(true);
    let apart = 0;
    for (let i = 0; i < before.px.length; i++) if (Math.abs(before.px[i] - after.px[i]) > 6) apart++;
    R.gfx.smallRange = all.smallRange;
    return { apart: apart / before.px.length, total: G.wrecks.length, before: before.drawn, after: after.drawn, saved: before.tris - after.tris };
  });
  expect(res.before).toEqual([res.total, res.total]);
  expect(res.after[1]).toBe(1); // den flate
  expect(res.after[0]).toBeGreaterThan(0);
  expect(res.after[0]).toBeLessThan(res.total);
  expect(res.saved).toBeGreaterThan(10000);
  expect(res.apart).toBeLessThan(0.001);
});

test('himmellyset som regnes ut, gir nesten samme bilde som miljøkartet i alle verdenene', async ({ page }) => {
  test.setTimeout(120000);
  const wrong = [];
  page.on('console', (m) => { if (/shader error|ERROR:/i.test(m.text())) wrong.push(m.text().slice(0, 500)); });
  await page.setViewportSize({ width: 640, height: 360 });
  await open(page);
  const res = await page.evaluate(() => {
    const g = window.__game, G = g.game, R = g.renderer, gl = R.renderer.getContext();
    const shot = (on) => {
      R.gfx.skyLight = on;
      R.worldKey = R.trackRef = null; // bygg verdenen på nytt
      for (let k = 0; k < 2; k++) { R.camReady = false; R.draw(G, 0, 1, [0]); }
      const { drawingBufferWidth: w, drawingBufferHeight: h } = gl, px = new Uint8Array(w * h * 4);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    return [7, 8, 9, 10, 11, 12, 13, 14].map((seed) => {
      G.start(1, seed);
      G.state = 'racing'; G.countdown = 0;
      G.trucks.forEach((_, i) => g.teleport(i, 0.12 * G.track.length + i * 9, i % 2 ? 4 : -4));
      const a = shot(false), b = shot(true);
      let apart = 0, light = 0, marked = 0;
      for (let i = 0; i < a.length; i++) if (i % 4 < 3) { apart += Math.abs(a[i] - b[i]); light += b[i] - a[i]; }
      R.world.traverse((o) => { if (o.material?.userData?.skyLight) marked++; });
      return { seed, apart: apart / (a.length * 0.75), light: light / (a.length * 0.75), marked };
    });
  });
  expect(wrong).toEqual([]);
  for (const { seed, apart, light, marked } of res) {
    expect(marked, `${seed}: materialene er byttet`).toBeGreaterThan(5);
    expect(apart, `${seed}: forskjell per farge (av 255)`).toBeGreaterThan(0.1);
    expect(apart, `${seed}: forskjell per farge (av 255)`).toBeLessThan(8);
    expect(Math.abs(light), `${seed}: lysere eller mørkere`).toBeLessThan(5);
  }
});

// Dybden i kartet tømmes ikke, og på en ekte Apple TV forsvinner da alt med dybdetest. Chrome tegner det, så her sjekkes innstillingen også.
test('miljøkartet tegnes uten dybdetest og har himmelen i seg', async ({ page }) => {
  await openLevel(page, 'middels');
  const { test, sky } = await page.evaluate(() => {
    const { sky: S, renderer } = window.__game.renderer, t = S.target, px = new Uint16Array(4);
    renderer.readRenderTargetPixels(t, t.width / 2, t.height * 0.375, 1, 1, px);
    return { test: S.envScene.children.some((o) => o.material.depthTest), sky: [...px.slice(0, 3)] };
  });
  expect(test).toBe(false);
  for (const v of sky) expect(v, 'halvt flyttall: over 0,1').toBeGreaterThan(0x2e66);
});

test('mister siden WebGL-konteksten, kommer bildet tilbake', async ({ page }) => {
  test.setTimeout(240000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await openLevel(page, 'hoy');
  await drawRace(page, 7, 2);
  const res = await page.evaluate(async () => {
    const g = window.__game, G = g.game, R = g.renderer, gl = R.renderer.getContext();
    const shot = () => {
      R.draw(G, 0, 5);
      const px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
      return px;
    };
    const event = (name) => new Promise((done) => R.canvas.addEventListener(name, done, { once: true }));
    R.camReady = false; // ny verden setter kameraet rett på plass, så bildet før må gjøre det samme
    const before = shot(), ext = gl.getExtension('WEBGL_lose_context');
    const lost = event('webglcontextlost');
    ext.loseContext();
    await lost;
    R.draw(G, 0, 5); // løkka går videre mens konteksten er borte
    const restored = event('webglcontextrestored');
    await new Promise((done) => setTimeout(done, 100));
    ext.restoreContext();
    await restored;
    shot();
    const after = shot();
    let changed = 0, lit = 0;
    for (let i = 0; i < after.length; i += 4) {
      if (Math.abs(after[i] - before[i]) + Math.abs(after[i + 1] - before[i + 1]) + Math.abs(after[i + 2] - before[i + 2]) > 30) changed++;
      if (after[i] + after[i + 1] + after[i + 2] > 60) lit++;
    }
    return { changed: changed / (after.length / 4), lit: lit / (after.length / 4) };
  });
  console.log('etter gjenoppretting:', JSON.stringify(res));
  expect(res.lit).toBeGreaterThan(0.5);
  expect(res.changed).toBeLessThan(0.05);
  expect(errors).toEqual([]);
});

test('bildetaket i appen halverer tegningen uten å bremse simuleringen', async ({ page }) => {
  test.setTimeout(240000);
  await mockApp(page);
  await page.addInitScript(() => { window.__device = { family: 6 }; });
  await open(page, { manual: false, query: 'app' });
  // Fra nå av kommer bildene bare når testen ber om dem, 60 i sekundet.
  await page.evaluate(() => new Promise((done) => {
    let next = null, now = 0;
    window.requestAnimationFrame = (fn) => { next = fn; return 1; };
    window.__frames = (n) => {
      now ||= performance.now();
      for (let i = 0; i < n; i++) next(now += 1000 / 60);
    };
    const wait = () => (next ? done() : setTimeout(wait, 50));
    wait();
  }));
  const res = await page.evaluate(() => {
    const g = window.__game, R = g.renderer, draw = R.draw.bind(R);
    let draws = 0;
    R.draw = (...args) => { draws++; return draw(...args); };
    window.__frames(2);
    draws = 0;
    window.__frames(60);
    const menu = draws;
    g.game.start(4, 7);
    g.game.state = 'racing'; g.game.countdown = 0;
    window.__frames(2);
    draws = 0;
    const from = g.game.time;
    window.__frames(60);
    return { menu, race: draws, views: R.gfx.raceFpsMany, time: g.game.time - from };
  });
  expect(res.menu).toBe(30);
  expect(res.views).toBe(30);
  expect(res.time).toBeGreaterThan(0.95);
  expect(res.time).toBeLessThan(1.05);
});
