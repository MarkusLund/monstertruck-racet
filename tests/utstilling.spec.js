import { test, expect } from '@playwright/test';
import { TRUCKS } from '../src/sim/trucks.js';
import { mockApp, openApp } from './app-helpers.js';
import { open } from './helpers.js';

// Utstillingskameraet (src/render/showroom.js): trucken står midt i ruta menyen har satt av til den.
const HOME = { x: 0.53, y: 0.04, w: 0.43, h: 0.92 };
const RECTS = [HOME, { x: 0.3, y: 0.25, w: 0.28, h: 0.3 }, { x: 0.03, y: 0.03, w: 0.94, h: 0.46 }];
const SIZES = [[667, 375], [844, 390], [1180, 820], [820, 1180], [1440, 900]];

// Verktøy i nettleseren. Skjermen setter ruta på nytt når den oppdateres, så testene setter den rett før de tegner.
async function tools(page) {
  await page.evaluate(() => {
    const { game: G, renderer: R } = window.__game;
    window.__u = {
      draw(rect, dt = 0) { R.setShowroom(rect); R.draw(G, dt, 5, [0]); },
      // Utstrekningen av trucken på skjermen, i samme andeler som ruta, regnet fra hjørnene i den ekte geometrien.
      bounds() {
        const cam = R.cameras[0], m = R.trucks[0], v = cam.position.clone(), b = { x0: 9, x1: -9, y0: 9, y1: -9 };
        cam.updateMatrixWorld();
        m.root.updateMatrixWorld(true);
        const add = (mesh, instance) => {
          const p = mesh.geometry.attributes.position;
          for (let i = 0; i < p.count; i += 3) {
            v.fromBufferAttribute(p, i);
            if (instance) v.applyMatrix4(instance);
            v.applyMatrix4(mesh.matrixWorld).project(cam);
            const x = (v.x + 1) / 2, y = (1 - v.y) / 2;
            b.x0 = Math.min(b.x0, x); b.x1 = Math.max(b.x1, x); b.y0 = Math.min(b.y0, y); b.y1 = Math.max(b.y1, y);
          }
        };
        add(m.body);
        const at = m.root.matrix.clone();
        for (let k = 0; k < 4; k++) { m.wheelMesh.getMatrixAt(k, at); add(m.wheelMesh, at); }
        return b;
      },
      camera() {
        const c = R.cameras[0];
        c.updateMatrixWorld();
        return [...c.matrixWorld.elements, ...c.projectionMatrix.elements];
      },
      pixels() {
        const gl = R.renderer.getContext(), px = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
        gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return px;
      },
      // Andelen piksler som er tydelig forskjellige.
      diff(a, b) {
        let n = 0;
        for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > 8) n++;
        return n / (a.length / 4);
      },
    };
  });
}

function expectInside(b, r, what) {
  expect(b.x0, what).toBeGreaterThan(r.x);
  expect(b.x1, what).toBeLessThan(r.x + r.w);
  expect(b.y0, what).toBeGreaterThan(r.y);
  expect(b.y1, what).toBeLessThan(r.y + r.h);
  expect(Math.max((b.x1 - b.x0) / r.w, (b.y1 - b.y0) / r.h), `${what}: fyller ruta`).toBeGreaterThan(0.82);
  expect(Math.abs((b.x0 + b.x1) / 2 - r.x - r.w / 2) / r.w, `${what}: midt i bredden`).toBeLessThan(0.05);
  expect(Math.abs((b.y0 + b.y1) / 2 - r.y - r.h / 2) / r.h, `${what}: midt i høyden`).toBeLessThan(0.05);
}

test('trucken fyller ruta uten å bli kuttet, uansett sideforhold og gjennom hele sveipet', async ({ page }) => {
  await open(page);
  await tools(page);
  for (const [w, h] of SIZES) for (const rect of RECTS) {
    const all = await page.evaluate(([w, h, rect]) => {
      const { renderer: R } = window.__game, u = window.__u;
      R.resize(w, h);
      u.draw(null); // så bildet etterpå hopper rett på plass
      return [0, 3.75, 11.25].map((t) => { R.showroom.time = t; u.draw(rect); return u.bounds(); });
    }, [w, h, rect]);
    for (const b of all) expectInside(b, rect, `${w}×${h} ${JSON.stringify(rect)}`);
  }
});

test('alle truckene får plass, også de med gevir og skorstein', async ({ page }) => {
  await open(page);
  await tools(page);
  for (let model = 0; model < TRUCKS.length; model++) {
    const b = await page.evaluate(([model, rect]) => {
      const { game: G, renderer: R } = window.__game, u = window.__u;
      R.resize(844, 390);
      G.trucks[0].model = model;
      u.draw(null);
      u.draw(rect);
      return u.bounds();
    }, [model, HOME]);
    expectInside(b, HOME, TRUCKS[model].name);
  }
});

test('ingenting står i veien, sola skinner på trucken og kameraet er over bakken på alle biomene', async ({ page }) => {
  test.setTimeout(240000);
  await open(page);
  await tools(page);
  const res = await page.evaluate(async (rect) => {
    const THREE = await import('/@id/three');
    const { groundHeight } = await import('/src/sim/terrain.js');
    const { game: G, renderer: R } = window.__game, S = R.showroom, ray = new THREE.Raycaster(), out = [];
    ray.camera = R.cameras[0];
    // casts: bare det som kaster skygge
    const hits = (from, to, casts) => {
      const d = to.clone().sub(from);
      ray.far = d.length() - 0.05;
      ray.set(from, d.normalize());
      return ray.intersectObject(R.world, true).some((h) => !casts || h.object.castShadow);
    };
    R.resize(844, 390);
    for (const seed of [7, 8, 9, 10, 11, 12, 13, 14, 24, 30, 39]) {
      G.toMenu(seed);
      window.__u.draw(rect);
      const s = S.stand, c = Math.cos(s.theta), n = Math.sin(s.theta), eye = R.cameras[0].position.clone();
      const points = [[2.6, 1, -1.5], [2.6, 2.4, 0], [2.6, 1, 1.5], [0, 3.6, 0], [0, 2, -1.5], [-2.6, 1, -1.8], [-2, 2.6, -1]]
        .map(([x, y, z]) => new THREE.Vector3(s.x + c * x - n * z, s.y + y, s.z + n * x + c * z));
      let blocked = 0, clear = Infinity;
      for (const d of [12.5, 19]) for (const k of [-1, 0, 1]) { // hele sveipet, nærmest og lengst unna
        S.aim(d, S.angle + k * 0.075);
        clear = Math.min(clear, S.eye.y - groundHeight(S.eye.x, S.eye.z));
        const from = new THREE.Vector3(S.eye.x, S.eye.y, S.eye.z);
        blocked += points.filter((p) => hits(from, p)).length;
      }
      out.push({
        seed, blocked, clear, shaded: points.filter((p) => hits(p, p.clone().addScaledVector(R.sunDir, 160), true)).length,
        front: ((eye.x - s.x) * c + (eye.z - s.z) * n) / Math.hypot(eye.x - s.x, eye.z - s.z), // 1 = rett forfra
        lit: (R.sunDir.x * c + R.sunDir.z * n) / Math.hypot(R.sunDir.x, R.sunDir.z),
      });
    }
    return out;
  }, HOME);
  for (const r of res) {
    const what = `frø ${r.seed}`;
    expect(r.blocked, what).toBe(0);
    expect(r.shaded, what).toBe(0);
    expect(r.clear, what).toBeGreaterThan(1.2);
    expect(r.front, what).toBeGreaterThan(0.6);
    expect(r.front, what).toBeLessThan(0.9);
    expect(r.lit, what).toBeGreaterThan(0.6);
  }
});

test('null gir det vanlige kameraet, og nedtellingen er som før', async ({ page }) => {
  await open(page, { query: 'ai=2' });
  await tools(page);
  const res = await page.evaluate((rect) => {
    const { game: G, renderer: R } = window.__game, u = window.__u;
    const seen = () => ({ cam: u.camera(), px: u.pixels(), visible: R.trucks.filter((m) => m.root.visible).length });
    R.resize(844, 390);
    G.start(3, G.seed);
    for (let k = 0; k < 4; k++) u.draw(null); // skjulte flammer og bobler tegnes i de første bildene (se warm)
    G.start(3, G.seed);
    u.draw(null);
    const start = seen();
    G.toMenu(G.seed);
    u.draw(null);
    const menu = seen();
    u.draw(rect);
    const shown = seen();
    u.draw(null);
    const back = seen();
    u.draw(rect);
    G.start(3, G.seed);
    u.draw(rect); // ruta kan stå igjen når løpet starter
    const after = seen();
    return {
      back: [menu.cam, back.cam], start: [start.cam, after.cam], shown: u.diff(menu.px, shown.px), px: [u.diff(menu.px, back.px), u.diff(start.px, after.px)],
      visible: [back.visible, after.visible],
    };
  }, HOME);
  expect(res.back[1]).toEqual(res.back[0]);
  expect(res.start[1]).toEqual(res.start[0]);
  expect(res.shown).toBeGreaterThan(0.3);
  expect(Math.max(...res.px)).toBeLessThan(0.002);
  expect(res.visible).toEqual([3, 3]);
});

test('kameraet glir mykt til en ny rute, og hopper på første bilde og ny bane', async ({ page }) => {
  await open(page);
  await tools(page);
  const res = await page.evaluate(([a, b]) => {
    const { game: G, renderer: R } = window.__game, u = window.__u, mid = () => { const { x0, x1 } = u.bounds(); return (x0 + x1) / 2; }, out = {};
    R.resize(844, 390);
    u.draw(null);
    u.draw(a);
    out.first = mid();
    out.glide = Array.from({ length: 27 }, () => { u.draw(b, 1 / 60); return mid(); });
    G.toMenu(9);
    u.draw(a, 1 / 60);
    out.track = mid();
    return out;
  }, [HOME, RECTS[1]]);
  const from = HOME.x + HOME.w / 2, to = RECTS[1].x + RECTS[1].w / 2, step = res.glide.map((x, i) => Math.abs(x - (i ? res.glide[i - 1] : res.first)));
  expect(Math.abs(res.first - from)).toBeLessThan(0.02);
  expect(Math.abs(res.track - from)).toBeLessThan(0.02);
  expect(step[0]).toBeLessThan(Math.abs(to - from) * 0.1); // mykt i gang
  expect(Math.max(...step)).toBeLessThan(Math.abs(to - from) * 0.2);
  expect(Math.abs(res.glide.at(-1) - to)).toBeLessThan(0.02);
});

test('en ny truck faller inn, og rask blaing ender med den siste i ro i ruta', async ({ page }) => {
  await open(page);
  await tools(page);
  const res = await page.evaluate((rect) => {
    const { game: G, renderer: R } = window.__game, u = window.__u, t = G.trucks[0], S = R.showroom;
    const pose = () => { const m = R.trucks[0]; return { model: m.model, up: m.root.position.y - S.stand.y, turn: m.root.rotation.y + S.stand.theta, heave: m.s.heave }; };
    const run = (frames) => Array.from({ length: frames }, () => { u.draw(rect, 1 / 60); return pose(); });
    const before = JSON.stringify([t.x, t.y, t.z, t.theta, t.air, t.vy]), geometries = () => R.renderer.info.memory.geometries;
    R.resize(844, 390);
    u.draw(null);
    u.draw(rect);
    const first = pose();
    t.model = 13;
    const swap = run(90);
    t.look = { color: 'gull' };
    const look = run(3).at(-1);
    run(60);
    const held = geometries();
    // Blaing: en ny truck hvert tredje bilde, og til slutt to i samme bilde.
    let low = Infinity;
    for (let k = 0; k < 24; k++) { t.model = k % 10; low = Math.min(low, ...run(3).map((p) => p.up)); }
    t.model = 3;
    t.model = 11;
    run(90);
    return { first, swap, look, low, end: pose(), bounds: u.bounds(), leak: geometries() - held, same: before === JSON.stringify([t.x, t.y, t.z, t.theta, t.air, t.vy]) };
  }, HOME);
  expect(res.first.up).toBeCloseTo(0, 5); // den første står der bare
  expect(res.swap[0].up).toBeGreaterThan(1);
  expect(Math.abs(res.swap[0].turn)).toBeGreaterThan(1);
  expect(Math.abs(res.swap[30].turn)).toBeLessThan(0.01); // framme etter et halvt sekund
  expect(res.swap[30].up).toBeCloseTo(0, 5);
  expect(Math.min(...res.swap.map((p) => p.heave))).toBeLessThan(-0.12); // fjærer når den lander
  expect(res.look.up).toBeGreaterThan(1); // nye farger også
  expect(res.low).toBeGreaterThan(0.5); // hver ny truck begynner øverst
  expect(res.end.model).toBe(11);
  expect(res.end.up).toBeCloseTo(0, 5);
  expect(Math.abs(res.end.heave)).toBeLessThan(0.03);
  expectInside(res.bounds, HOME, 'etter blaing');
  expect(res.leak).toBeLessThan(4);
  expect(res.same).toBe(true); // simuleringen er ikke rørt
});

test('bevegelsen er rolig, og står stille når enheten ber om mindre bevegelse', async ({ page }) => {
  await open(page);
  await tools(page);
  const run = () => page.evaluate((rect) => {
    const { renderer: R } = window.__game, u = window.__u;
    R.resize(420, 200);
    u.draw(null);
    return Array.from({ length: 40 }, () => {
      u.draw(rect, 0.4);
      const { stand: s, angle } = R.showroom, { position: p } = R.cameras[0], a = Math.atan2(p.z - s.z, p.x - s.x) - angle;
      return Math.atan2(Math.sin(a), Math.cos(a));
    });
  }, HOME);
  const moving = await run(), sweep = Math.max(...moving) - Math.min(...moving);
  expect(sweep).toBeGreaterThan(0.08);
  expect(sweep).toBeLessThan(0.2); // noen få grader, ikke en karusell
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(Math.max(...(await run()).map(Math.abs))).toBeLessThan(1e-9);
  const swap = await page.evaluate((rect) => { // og trucken byttes uten å falle inn
    const { game: G, renderer: R } = window.__game, s = R.showroom.stand;
    G.trucks[0].model = 5;
    window.__u.draw(rect, 1 / 60);
    return [R.trucks[0].model, R.trucks[0].root.position.y - s.y, R.trucks[0].root.rotation.y + s.theta];
  }, HOME);
  expect(swap[0]).toBe(5);
  expect(Math.max(...swap.slice(1).map(Math.abs))).toBeLessThan(1e-6);
});

test('skyggekartene først gir samme bilde, og utstillingen koster ikke mer enn startstreken', async ({ page }) => {
  await mockApp(page);
  await openApp(page);
  await tools(page);
  const res = await page.evaluate((rect) => {
    const { game: G, renderer: R } = window.__game, u = window.__u, out = [];
    G.setPlayers(4);
    R.resize(844, 390);
    const { render } = R.renderer.info, cost = () => ({ calls: render.calls, triangles: render.triangles });
    for (const seed of [7, 8, 9, 10, 11, 12, 13, 14]) {
      G.toMenu(seed);
      for (let k = 0; k < 4; k++) u.draw(null);
      const before = cost();
      const shot = (first) => { R.gfx.shadowsFirst = first; u.draw(rect); u.draw(rect); return u.pixels(); };
      const plain = shot(false), now = cost(), first = shot(true);
      R.sun.shadow.intensity = 0;
      const none = shot(true);
      R.sun.shadow.intensity = 1;
      out.push({ seed, before, now, same: u.diff(plain, first), shadows: u.diff(plain, none) });
    }
    return out;
  }, HOME);
  for (const r of res) {
    console.log(JSON.stringify(r));
    expect(r.same, `frø ${r.seed}`).toBeLessThan(0.001);
    expect(r.shadows, `frø ${r.seed}`).toBeGreaterThan(0.005);
  }
  const sum = (key) => res.reduce((n, r) => n + r[key].calls, 0);
  expect(sum('now')).toBeLessThanOrEqual(sum('before'));
});
