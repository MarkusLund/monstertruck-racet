import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { Game, DT } from '../src/sim/game.js';
import { createAI } from '../src/sim/ai.js';
import { deckAt, BRIDGE_H } from '../src/sim/track.js';
import { groundHeight } from '../src/sim/terrain.js';
import { ChaseCam, bridgeCeiling } from '../src/render/chasecam.js';
import { AdaptiveQuality, STEPS } from '../src/render/quality.js';
import { visualForBiome } from '../src/render/biome-visuals.js';
import { open, advance, startRace } from './helpers.js';

const IDLE = { throttle: 0, steer: 0, brake: 0, jump: false };

// Verktøy i nettleseren: bygger verdenen for et frø uten å tegne, og måler høyden på en mesh rett over eller under et punkt.
async function tools(page) {
  await page.evaluate(() => {
    const g = window.__game, G = g.game, R = g.renderer;
    window.__t = {
      world(seed) { G.newRace(seed); R.buildWorld(G.track, seed); return G.track; },
      find(name) { let hit = null; R.world.traverse((o) => { if (o.name === name) hit = o; }); return hit; },
      // (x, z, tak) → høyeste punkt på trekantene i meshene som ligger under `tak`, eller -Infinity.
      heights(meshes) {
        const S = 8, grid = new Map(), key = (i, j) => i * 65537 + j;
        for (const { geometry: { index, attributes: { position: p } } } of meshes) {
          for (let k = 0; k < index.count; k += 3) {
            const t = [0, 1, 2].flatMap((o) => { const i = index.getX(k + o); return [p.getX(i), p.getY(i), p.getZ(i)]; });
            const xs = [t[0], t[3], t[6]], zs = [t[2], t[5], t[8]];
            if (Math.max(...xs) - Math.min(...xs) > 200) continue; // de grove rutene ute ved horisonten
            for (let i = Math.floor(Math.min(...xs) / S); i <= Math.max(...xs) / S; i++) {
              for (let j = Math.floor(Math.min(...zs) / S); j <= Math.max(...zs) / S; j++) {
                const id = key(i, j);
                if (!grid.has(id)) grid.set(id, []);
                grid.get(id).push(t);
              }
            }
          }
        }
        return (x, z, top) => {
          let best = -Infinity;
          for (const [ax, ay, az, bx, by, bz, cx, cy, cz] of grid.get(key(Math.floor(x / S), Math.floor(z / S))) ?? []) {
            const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
            if (Math.abs(d) < 1e-9) continue;
            const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
            if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
            const y = u * ay + v * by + (1 - u - v) * cy;
            if (y < top && y > best) best = y;
          }
          return best;
        };
      },
    };
  });
}

// Tegner n trucker som kjører fra andelen f av runden og gir tegnestatistikken.
const drawRace = (page, seed, n, f = 0.12) => page.evaluate(([seed, n, f]) => {
  const g = window.__game, G = g.game, R = g.renderer;
  G.start(n, seed);
  G.state = 'racing'; G.countdown = 0;
  G.trucks.forEach((_, i) => g.teleport(i, f * G.track.length + i * 9, i % 2 ? 4 : -4));
  for (let k = 0; k < 10; k++) G.step(G.trucks.map(() => ({ throttle: 1, steer: 0, brake: 0, jump: false })));
  R.draw(G, 1 / 60, 5);
  const { render, memory } = R.renderer.info;
  return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures };
}, [seed, n, f]);

test.describe('vei, bro og ramper', () => {
  test.setTimeout(180000);

  test('brodekket og bakken stikker aldri opp gjennom asfalten, og asfalten følger fysikken', async ({ page }) => {
    await open(page);
    await tools(page);
    const res = await page.evaluate(async () => {
      const { posAt, deckAt, halfWidthAt } = await import('/src/sim/track.js');
      const { groundHeight } = await import('/src/sim/terrain.js');
      const G = window.__game.game, out = [];
      let bridges = 0;
      for (let seed = 1; seed < 60 && bridges < 8; seed++) {
        G.newRace(seed);
        if (!G.track.bridge) continue;
        bridges++;
        const track = window.__t.world(seed), { scenery } = window.__game.renderer;
        const vei = window.__t.heights([window.__t.find('vei')]), bro = window.__t.heights([window.__t.find('bro')]);
        const bakke = window.__t.heights(scenery.group.children[0].children);
        const r = { seed, off: 0, bro: Infinity, bakke: Infinity, onBridge: 0 };
        for (let s = 0; s < track.length; s += deckAt(track, s) > 0 ? 0.7 : 5.3) {
          for (const u of [-0.98, -0.8, -0.55, -0.3, -0.02, 0.2, 0.45, 0.7, 0.98]) {
            const p = posAt(track, s, u * halfWidthAt(track, s)), y = groundHeight(p.x, p.z) + deckAt(track, s);
            const top = vei(p.x, p.z, y + 1);
            r.off = Math.max(r.off, Math.abs(top - y));
            const deck = bro(p.x, p.z, y + 1);
            if (deck > -Infinity) { r.onBridge++; r.bro = Math.min(r.bro, top - deck); }
            r.bakke = Math.min(r.bakke, top - bakke(p.x, p.z, y + 1));
          }
        }
        out.push(r);
      }
      return out;
    });
    expect(res.length).toBe(8);
    for (const r of res) {
      expect(r.onBridge, `frø ${r.seed}`).toBeGreaterThan(300);
      expect(r.off, `frø ${r.seed}: asfalten følger fysikken`).toBeLessThan(0.14);
      expect(r.bro, `frø ${r.seed}: luft mellom asfalten og brodekket`).toBeGreaterThan(0.05);
      expect(r.bakke, `frø ${r.seed}: luft mellom asfalten og bakken`).toBeGreaterThan(0);
    }
  });

  test('rampene dekker akkurat den bredden og høyden fysikken bruker, også halve ramper', async ({ page }) => {
    await open(page);
    await tools(page);
    const res = await page.evaluate(async () => {
      const { posAt, heightAt, halfWidthAt } = await import('/src/sim/track.js');
      const { groundHeight } = await import('/src/sim/terrain.js');
      const out = [];
      for (const seed of [1, 3, 8]) {
        const track = window.__t.world(seed), ramp = window.__t.heights([window.__t.find('ramper')]);
        for (const j of track.jumps) {
          const mid = halfWidthAt(track, (j.s0 + j.s1) / 2), lat0 = j.lat0 ?? -mid, lat1 = j.lat1 ?? mid;
          let off = 0, outside = -Infinity;
          for (const u of [0.15, 0.5, 0.95]) {
            for (const v of [0.05, 0.5, 0.95]) {
              const s = j.s0 + u * (j.s1 - j.s0), lat = lat0 + (lat1 - lat0) * v, p = posAt(track, s, lat);
              off = Math.max(off, Math.abs(ramp(p.x, p.z, Infinity) - groundHeight(p.x, p.z) - heightAt(track, s, lat)));
            }
            for (const lat of [lat0 - 1, lat1 + 1]) { const p = posAt(track, j.s0 + u * (j.s1 - j.s0), lat); outside = Math.max(outside, ramp(p.x, p.z, Infinity)); }
          }
          out.push({ seed, kind: j.kind, off, outside });
        }
      }
      return out;
    });
    expect(res.some((r) => r.kind === 'halv')).toBe(true);
    for (const r of res) {
      expect(r.off, JSON.stringify(r)).toBeLessThan(0.2);
      expect(r.outside, JSON.stringify(r)).toBe(-Infinity);
    }
  });

  test('snarveiene er fri for trær og steiner', async ({ page }) => {
    await open(page);
    await tools(page);
    const res = await page.evaluate(async () => {
      const { posAt } = await import('/src/sim/track.js');
      const { getDetailCells } = await import('/src/render/scenery-util.js');
      const out = [];
      for (const seed of [0, 1, 2, 7]) {
        const track = window.__t.world(seed);
        let inside = 0, all = 0;
        const lane = track.shortcuts.flatMap((c) => Array.from({ length: Math.floor((c.s1 - c.s0) / 3) }, (_, i) => [0.1, 0.5, 0.9].map((v) => posAt(track, c.s0 + i * 3, c.lat0 + (c.lat1 - c.lat0) * v))).flat());
        for (const im of getDetailCells()) {
          for (let k = 0; k < im.count; k++) {
            const x = im.instanceMatrix.array[k * 16 + 12], z = im.instanceMatrix.array[k * 16 + 14];
            all++;
            if (lane.some((p) => Math.hypot(p.x - x, p.z - z) < 2)) inside++;
          }
        }
        out.push({ seed, shortcuts: track.shortcuts.length, inside, all });
      }
      return out;
    });
    expect(res.reduce((n, r) => n + r.shortcuts, 0)).toBeGreaterThan(2);
    for (const r of res) {
      expect(r.all).toBeGreaterThan(500);
      expect(r.inside, `frø ${r.seed}`).toBe(0);
    }
  });
});

test.describe('ting på banen', () => {
  test('overkjørte vrak blir flate, vises der de står, og reiser seg igjen', async ({ page }) => {
    await open(page);
    await startRace(page);
    await page.evaluate(() => { window.__game.addWreck(120, 3, 2); window.__game.addWreck(320, -3, 1); });
    await advance(page, 0.1);
    const look = () => page.evaluate(() => {
      const { renderer: { wrecks }, game } = window.__game;
      const [whole, flat] = wrecks.meshes;
      const size = (m, k) => Math.hypot(...m.instanceMatrix.array.slice(k * 16, k * 16 + 3));
      const reach = (m, w) => m.boundingSphere.radius - Math.hypot(m.boundingSphere.center.x - w.x, m.boundingSphere.center.z - w.z);
      return { whole: [0, 1].map((k) => size(whole, k)), flat: [0, 1].map((k) => size(flat, k)), reach: Math.min(...game.wrecks.map((w) => Math.min(reach(whole, w), reach(flat, w)))) };
    });
    const before = await look();
    expect(before.whole.every((v) => v > 0.9)).toBe(true);
    expect(before.flat).toEqual([0, 0]);
    expect(before.reach).toBeGreaterThan(0); // begge meshene er med i synsfeltet når vraket er det
    await page.evaluate(() => {
      const { game, renderer } = window.__game;
      game.wrecks[0].crushed = true;
      for (let k = 0; k < 30; k++) renderer.wrecks.update(game.wrecks, 1 / 60);
    });
    const crushed = await look();
    expect(crushed.whole[0]).toBe(0);
    expect(crushed.flat[0]).toBeGreaterThan(0.9);
    expect(crushed.whole[1]).toBeGreaterThan(0.9);
    await page.evaluate(() => {
      const { game, renderer } = window.__game;
      game.wrecks[0].crushed = false;
      for (let k = 0; k < 40; k++) renderer.wrecks.update(game.wrecks, 1 / 60);
    });
    const again = await look();
    expect(again.whole[0]).toBeGreaterThan(0.9);
    expect(again.flat[0]).toBe(0);
  });

  test('mynter og item-bokser tegnes instansiert, og antallet følger spillet', async ({ page }) => {
    await open(page);
    await startRace(page, { quiet: false });
    const count = () => page.evaluate(() => {
      const { game, renderer: { props } } = window.__game;
      return { coins: props.coins.mesh.count, boxes: props.boxes.mesh.count, left: game.coins.filter((c) => !c.taken).length, ready: game.boxes.filter((b) => !(b.cooldown > 0)).length };
    });
    const a = await count();
    expect(a.coins).toBe(a.left);
    expect(a.boxes).toBe(a.ready);
    await page.evaluate(() => {
      const { game } = window.__game;
      game.coins.slice(0, 5).forEach((c) => { c.taken = true; });
      for (let i = 0; i < 300; i++) window.__game.addCoin(0, 40 + i * 3, 4); // flere enn det først ble satt av plass til
    });
    await advance(page, 1 / 60);
    const b = await count();
    expect(b.coins).toBe(b.left);
    expect(b.coins).toBeGreaterThan(a.coins + 250);
  });

  test('startportalen og skiltene finnes på alle banene', async ({ page }) => {
    await open(page);
    await tools(page);
    const res = await page.evaluate(() => [2, 7].map((seed) => { window.__t.world(seed); return !!window.__t.find('banner') && window.__t.find('skilt').geometry.attributes.position.count; }));
    for (const n of res) expect(n).toBeGreaterThan(20);
  });
});

test.describe('ytelse', () => {
  test.setTimeout(240000);

  test('antall tegninger holder seg lavt for én og fire spillere', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 500 });
    await open(page);
    for (const seed of [7, 2]) {
      const one = await drawRace(page, seed, 1), four = await drawRace(page, seed, 4);
      expect(one.calls, `frø ${seed}, én spiller`).toBeLessThan(190); // før: 180–290
      expect(four.calls, `frø ${seed}, fire spillere`).toBeLessThan(800); // før: 1100–1900
    }
  });

  // Oppslaget koster en lang tekstnøkkel per materiale. Det skjer når et materiale brukes både på vanlige og instansierte mesher.
  test('three.js leter ikke opp shader-programmene på nytt i hvert bilde', async ({ page }) => {
    await page.setViewportSize({ width: 480, height: 300 });
    await open(page);
    for (const [seed, n] of [[7, 1], [7, 4], [14, 1]]) {
      await drawRace(page, seed, n);
      const perFrame = await page.evaluate((n) => {
        const { game, renderer: R } = window.__game, views = [...Array(n).keys()];
        let proto = R.trucks[0].mat;
        while (!Object.hasOwn(proto, 'customProgramCacheKey')) proto = Object.getPrototypeOf(proto);
        const real = proto.customProgramCacheKey;
        let looks = 0;
        for (let k = 0; k < 3; k++) R.draw(game, 1 / 60, k / 60, views);
        proto.customProgramCacheKey = function () { looks++; return real.call(this); };
        for (let k = 3; k < 13; k++) R.draw(game, 1 / 60, k / 60, views);
        proto.customProgramCacheKey = real;
        return looks / 10;
      }, n);
      expect(perFrame, `frø ${seed}, ${n} ruter`).toBeLessThan(6); // før: 25–110
    }
  });

  test('et nytt løp på samme bane bruker verdenen som står der, som om den var ny', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 200 });
    await open(page);
    await drawRace(page, 7, 1);
    const r = await page.evaluate(() => {
      const { game: G, renderer: R } = window.__game, world = R.world, draw = () => R.draw(G, 1 / 60, 0, [0]);
      const sizes = () => R.wrecks.meshes.map((m) => G.wrecks.map((_, k) => Math.hypot(...m.instanceMatrix.array.slice(k * 16, k * 16 + 3)) > 0.9));
      G.wrecks[0].crushed = true;
      for (let k = 0; k < 40; k++) draw();
      const crushed = sizes(), flatShown = R.wrecks.meshes[1].visible;
      G.start(1, 7);
      draw();
      const again = { same: R.world === world, sizes: sizes(), flatShown: R.wrecks.meshes[1].visible, fresh: R.wrecks.list === G.track.wrecks };
      window.__game.addWreck(120, 3, 2); // vrakene er byttet ut, så denne verdenen kan ikke brukes igjen
      draw();
      G.start(1, 7);
      draw();
      const rebuilt = R.world !== world && R.wrecks.list.length === G.wrecks.length, before = R.world;
      G.start(1, 8);
      draw();
      return { crushed, flatShown, again, rebuilt, other: R.world !== before };
    });
    expect(r.crushed[1][0]).toBe(true);
    expect(r.flatShown).toBe(true);
    expect(r.again.same).toBe(true);
    expect(r.again.fresh).toBe(true);
    expect(r.again.sizes[0].every(Boolean)).toBe(true); // alle vrakene er hele igjen
    expect(r.again.sizes[1].some(Boolean)).toBe(false);
    expect(r.again.flatShown).toBe(false);
    expect(r.rebuilt).toBe(true);
    expect(r.other).toBe(true);
  });

  test('minnet på skjermkortet vokser ikke fra bane til bane', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 200 });
    await open(page);
    const first = await drawRace(page, 1, 2);
    for (let seed = 2; seed <= 11; seed++) await drawRace(page, seed, 2);
    const again = await drawRace(page, 1, 2);
    expect(again.geometries).toBeLessThanOrEqual(first.geometries + 3);
    expect(again.textures).toBeLessThanOrEqual(first.textures + 3); // delte teksturer som bare noen biomer bruker, blir liggende
  });

  test('skyggekartet flyttes i hele teksler', async ({ page }) => {
    await open(page);
    await startRace(page);
    const off = await page.evaluate(() => {
      const { renderer: R, game: G } = window.__game, out = [];
      for (let k = 0; k < 20; k++) {
        G.trucks[0].x += 0.137; G.trucks[0].z += 0.071;
        R.aimShadow(G.trucks[0], 0.3 + k * 0.01);
        for (const axis of [R.sunX, R.sunY]) { const v = R.sun.target.position.dot(axis) / R.texel; out.push(Math.abs(v - Math.round(v))); }
      }
      return Math.max(...out);
    });
    expect(off).toBeLessThan(0.01);
  });

  test('oppløsningen senkes når det hakker, heves når det går jevnt, og pendler ikke', () => {
    const run = (q, ms, seconds) => { let changes = 0; for (let t = 0; t < seconds * 1000; t += ms(q)) if (q.frame(ms(q))) changes++; return changes; };
    const smooth = new AdaptiveQuality();
    expect(run(smooth, () => 16.7, 60)).toBe(0);
    expect(smooth.value).toBe(1);

    // Maskinen klarer 60 bilder/s bare på det nest høyeste trinnet.
    const heavy = new AdaptiveQuality(), cost = (q) => (q.value > STEPS[1] ? 28 : 16.7);
    expect(run(heavy, cost, 10)).toBeGreaterThan(0);
    expect(heavy.value).toBeLessThan(1);
    const early = run(heavy, cost, 120), late = run(heavy, cost, 120);
    expect(late).toBeLessThanOrEqual(Math.max(2, early)); // den prøver sjeldnere og sjeldnere
    expect(late).toBeLessThanOrEqual(4);

    // 30 bilder/s uansett oppløsning (begrenset fane): da skal bildet være skarpt.
    const capped = new AdaptiveQuality();
    run(capped, () => 33.3, 40);
    expect(capped.value).toBe(1);
  });
});

test.describe('kameraet', () => {
  // Kjører en AI-truck og kameraet uten nettleser, og måler underveis.
  const follow = (seed, seconds, each, { from = null, aspect = 1.6, small = false } = {}) => {
    const game = new Game(() => 0.5, 1);
    game.start(1, seed);
    for (let k = 0; k < 60 * 6 && game.state !== 'racing'; k++) game.step([IDLE]);
    const ai = createAI(seed, 0, 2), cam = new THREE.PerspectiveCamera(60, aspect, 0.8, 9000), chase = new ChaseCam(cam), t = game.trucks[0];
    if (from !== null) t.place(game.track, from(game.track), 0, from(game.track));
    chase.update(t, game.track, DT, { snap: true, aspect, small });
    for (let k = 0; k < seconds * 60; k++) {
      game.step([ai.input(game, 0)]);
      chase.update(t, game.track, DT, { aspect, small });
      each(cam, t, game, chase);
      game.events.length = 0;
    }
  };

  test('går aldri ned i bakken eller opp i broen', () => {
    for (const seed of [6, 10, 13, 14, 7, 1]) {
      let low = Infinity, bridge = -Infinity;
      follow(seed, 70, (cam, t, { track }) => {
        const { x, y, z } = cam.position;
        low = Math.min(low, y - groundHeight(x, z));
        const roof = bridgeCeiling(track, x, z);
        // Under broen (trucken er nede på veien, ikke på brodekket).
        if (roof < Infinity && deckAt(track, t.s) < 1 && t.y - groundHeight(t.x, t.z) < BRIDGE_H / 3) bridge = Math.max(bridge, y - roof);
      });
      expect(low, `frø ${seed}`).toBeGreaterThan(1);
      expect(bridge, `frø ${seed}`).toBeLessThan(0.01);
    }
  });

  test('beveger seg mykt: ingen rykk i retningen, og rolig over humper', () => {
    for (const seed of [2, 7, 9]) {
      let turn = 0, prev = null, jerk = 0, vy = null, y0 = null;
      follow(seed, 40, (cam, t, game, chase) => {
        if (prev !== null && t.rescue === 0) turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(chase.angle - prev), Math.cos(chase.angle - prev))));
        prev = chase.angle;
        const v = y0 === null ? 0 : (cam.position.y - y0) * 60;
        if (vy !== null) jerk = Math.max(jerk, Math.abs(v - vy));
        vy = y0 === null ? null : v; y0 = cam.position.y;
      });
      expect(turn, `frø ${seed}: radianer per bilde`).toBeLessThan(0.08);
      expect(jerk, `frø ${seed}: endring i loddrett fart per bilde (m/s)`).toBeLessThan(6);
    }
  });

  test('får videre synsfelt i fart, og snurrer ikke med i triks', () => {
    const game = new Game(() => 0.5, 1);
    game.start(1, 7);
    const t = game.trucks[0], cam = new THREE.PerspectiveCamera(60, 1.6, 0.8, 9000), chase = new ChaseCam(cam);
    t.place(game.track, 60, 0, 60);
    chase.update(t, game.track, DT, { snap: true });
    const still = cam.fov;
    const go = (v) => { t.vx = Math.cos(chase.angle) * v; t.vz = Math.sin(chase.angle) * v; };
    for (let k = 0; k < 180; k++) { go(50); chase.update(t, game.track, DT); }
    expect(cam.fov).toBeGreaterThan(still + 6);
    const { fov, up } = { fov: cam.fov, up: new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion).y };
    t.air = true; t.y += 5;
    const angle = chase.angle;
    for (let k = 0; k < 60; k++) { t.theta += 0.12; go(50); chase.update(t, game.track, DT); }
    expect(Math.abs(chase.angle - angle)).toBeLessThan(0.35); // trucken har snurret over én runde
    expect(cam.fov).toBeCloseTo(fov, 0);
    expect(Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion).y - up)).toBeLessThan(0.15);
  });

  test('smale ruter ser minst like langt ut til sidene', () => {
    const wide = (aspect, small) => {
      let min = Infinity;
      follow(7, 4, (cam) => { min = Math.min(min, 2 * Math.atan(Math.tan((cam.fov * Math.PI) / 360) * aspect) * 180 / Math.PI); }, { aspect, small });
      return min;
    };
    expect(wide(0.8, false)).toBeGreaterThan(55); // to spillere side om side
    expect(wide(1.06, true)).toBeGreaterThan(55); // fem spillere
  });
});

test('stemningen følger frøet, og bare de fire første biomene har varianter', () => {
  for (const name of ['fjord', 'orken', 'sno', 'strand']) {
    const seeds = Array.from({ length: 40 }, (_, k) => k * 8 + ['orken', 'sno', 'strand', '', '', '', '', 'fjord'].indexOf(name));
    const looks = seeds.map((s) => visualForBiome(name, s));
    expect(new Set(looks).size, name).toBeGreaterThan(1);
    seeds.forEach((s, k) => expect(visualForBiome(name, s)).toBe(looks[k])); // samme objekt hver gang
  }
  for (const name of ['vulkan', 'host', 'mane', 'by']) for (const s of [3, 11, 19]) expect(visualForBiome(name, s)).toBe(visualForBiome(name));
});

test('alle biomene tegnes uten feil med fem spillere', async ({ page }) => {
  test.setTimeout(240000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/404/.test(m.text()) && errors.push(m.text()));
  await page.setViewportSize({ width: 480, height: 300 });
  await open(page);
  for (let seed = 0; seed < 8; seed++) expect((await drawRace(page, seed, 5)).calls).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test('3D-bildet fyller hele høyden under løpet', async ({ page }) => {
  await open(page);
  await startRace(page);
  const canvas = await page.locator('#game').boundingBox();
  expect([canvas.y, canvas.height]).toEqual([0, page.viewportSize().height]);
});
