import { test, expect } from '@playwright/test';
import { TRUCKS } from '../src/sim/trucks.js';
import { open, startRace, advance } from './helpers.js';

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && /shader|WebGL|THREE/i.test(m.text())) errors.push(m.text()); });
  page.__errors = errors;
  await open(page);
  await startRace(page);
  // Animerer truckene uten å tegne: run(sekunder, (t, k) => endre tilstanden) med bilder à dt.
  await page.evaluate(async () => {
    const { animateTruck } = await import('/src/render/truckmesh.js');
    const { game, renderer } = window.__game;
    let time = 0;
    window.frame = (i, dt, snap = false) => animateTruck(renderer.trucks[i], game.trucks[i], i, game, { time: (time += dt), dt, snap });
    window.kjor = (i, seconds, each = () => {}, dt = 1 / 60) => {
      const t = game.trucks[i], n = Math.round(seconds / dt);
      for (let k = 0; k < n; k++) { each(t, k, dt); frame(i, dt); }
    };
    // Alle tallene som bestemmer hvordan trucken ser ut.
    window.tall = (i) => {
      const m = renderer.trucks[i];
      return [...m.root.position, ...m.tilt.position, m.tilt.rotation.x, m.tilt.rotation.z, ...m.spin.position, m.spin.rotation.x, m.spin.rotation.z,
        ...m.chassis.position, ...m.chassis.scale, m.chassis.rotation.x, m.chassis.rotation.z, ...m.wheelMesh.instanceMatrix.array,
        ...m.axles.instanceMatrix.array, ...m.shocks.instanceMatrix.array, ...m.links.instanceMatrix.array];
    };
  });
});

test.afterEach(async ({ page }) => {
  expect(page.__errors, 'ingen JavaScript- eller shaderfeil').toEqual([]);
});

test.describe('Truckmodellen', () => {
  // Bygger truck 0 som hver av modellene og måler den.
  const measure = (page) => page.evaluate((count) => {
    const { game, renderer } = window.__game, out = [];
    for (let model = 0; model < count; model++) {
      game.trucks[0].model = model;
      for (let k = 0; k < 4; k++) window.__game.advance(1 / 60); // flammer og boble er synlige i de to første bildene
      const m = renderer.trucks[0], g = m.chassis.children[0].geometry;
      let calls = 0, tris = 0;
      m.root.traverse((o) => {
        if (!o.isMesh || !o.visible || !o.parent.visible) return;
        const q = o.geometry;
        calls += o.castShadow ? 2 : 1; // skyggekartet tegnes i tillegg
        tris += ((q.index ?? q.attributes.position).count / 3) * (o.isInstancedMesh ? o.count : 1);
      });
      g.computeBoundingBox();
      const b = g.boundingBox;
      out.push({
        model: m.model, calls, tris, verts: g.attributes.position.count,
        length: b.max.x - b.min.x, width: b.max.z - b.min.z, top: b.max.y + 2, // karosseriet er bygget rundt y = 2
        wheels: m.wheels.map((w) => [w.userData.base.x, w.userData.base.z]),
        finite: [...g.attributes.position.array, ...g.attributes.normal.array, ...g.attributes.uv.array].every(Number.isFinite),
      });
    }
    return out;
  }, TRUCKS.length);

  test('få tegnekall og rimelig antall trekanter for alle modellene', async ({ page }) => {
    expect(await page.evaluate(() => window.__game.renderer.trucks.length)).toBe(5);
    for (const { model, calls, tris } of await measure(page)) {
      expect(calls, TRUCKS[model].name).toBeLessThan(12);
      expect(tris, TRUCKS[model].name).toBeLessThan(14000);
    }
  });

  test('ulike karosserier med samme mål og hjulplassering', async ({ page }) => {
    const r = await measure(page);
    expect(r.map((q) => q.model)).toEqual(TRUCKS.map((_, i) => i));
    expect(new Set(r.map((q) => q.verts)).size).toBe(TRUCKS.length);
    for (const q of r) {
      expect(q.finite, TRUCKS[q.model].name).toBe(true);
      expect(q.length, TRUCKS[q.model].name).toBeGreaterThan(5.5);
      expect(q.length, TRUCKS[q.model].name).toBeLessThan(7);
      expect(q.width, TRUCKS[q.model].name).toBeLessThan(4);
      expect(q.top, TRUCKS[q.model].name).toBeLessThan(4.9);
      expect(q.wheels).toEqual(r[0].wheels);
    }
  });
});

test.describe('Fjæring og liv', () => {
  test('tåler dt = 0, trege bilder, teleport og snap uten å eksplodere', async ({ page }) => {
    const r = await page.evaluate(() => {
      const { game } = window.__game, t = game.trucks[0];
      let worst = 0, ok = true;
      const check = () => { const v = tall(0); ok &&= v.every(Number.isFinite); worst = Math.max(worst, ...v.slice(6).map(Math.abs)); };
      frame(0, 0); check();
      frame(0, 0); check();
      const steps = [1 / 240, 1 / 60, 0.25, 1 / 30, 2, 0, 0.1, 1 / 144];
      for (let k = 0; k < 400; k++) {
        t.vx = 40 * Math.sin(k); t.vz = 40 * Math.cos(k * 1.7); t.theta += Math.sin(k * 0.7);
        t.air = k % 5 === 0; t.y += Math.sin(k * 3) * 6; t.vy = Math.cos(k) * 20; t.steerIn = Math.sin(k);
        t.trick = (k % 11) / 10; t.trickKind = k % 5;
        if (k % 50 === 0) window.__game.teleport(0, 20 + k, 3);
        frame(0, steps[k % steps.length], k % 37 === 0);
        check();
      }
      return { ok, worst };
    });
    expect(r.ok).toBe(true);
    expect(r.worst).toBeLessThan(30);
  });

  test('står i ro når trucken står i ro', async ({ page }) => {
    const r = await page.evaluate(() => {
      window.__game.teleport(0, 60, 0);
      frame(0, 0, true);
      kjor(0, 2);
      const m = window.__game.renderer.trucks[0];
      return [m.s.heave, m.s.lean, m.s.sway, m.s.squash, m.flipX, m.flipZ, ...m.off];
    });
    for (const v of r) expect(Math.abs(v)).toBeLessThan(0.02);
  });

  test('landing presser karosseriet ned mot hjulene, og det spretter tilbake', async ({ page }) => {
    const r = await page.evaluate(() => {
      window.__game.teleport(0, 60, 0);
      frame(0, 0, true);
      const m = window.__game.renderer.trucks[0], t = window.__game.game.trucks[0], y0 = t.y;
      let droop = 0, low = 0;
      t.air = true; t.vy = 12;
      kjor(0, 1.4, (q, k, dt) => {
        if (!q.air) return;
        q.vy -= 28 * dt; q.y += q.vy * dt;
        if (q.y <= y0) { q.y = y0; q.vy = 0; q.air = false; }
      });
      // Samme hopp en gang til, der ytterpunktene måles.
      t.air = true; t.vy = 12;
      kjor(0, 2.4, (q, k, dt) => {
        if (q.air) { q.vy -= 28 * dt; q.y += q.vy * dt; if (q.y <= y0) { q.y = y0; q.vy = 0; q.air = false; } }
        droop = Math.min(droop, m.off[0]);
        low = Math.min(low, m.s.heave);
      });
      return { droop, low, after: m.s.heave, wheel: m.off[0] };
    });
    expect(r.droop, 'hjulene henger ned i lufta').toBeLessThan(-0.2);
    expect(r.low, 'karosseriet synker i landingen').toBeLessThan(-0.2);
    expect(r.low).toBeGreaterThanOrEqual(-0.5);
    expect(Math.abs(r.after)).toBeLessThan(0.03);
    expect(Math.abs(r.wheel)).toBeLessThan(0.05);
  });

  test('squat ved gass, dykk ved brems og krenging ut av svingen', async ({ page }) => {
    const r = await page.evaluate(() => {
      const m = window.__game.renderer.trucks[0], t = window.__game.game.trucks[0];
      const speed = (v) => { t.vx = Math.cos(t.theta) * v; t.vz = Math.sin(t.theta) * v; };
      const run = (from, acc, turn) => {
        window.__game.teleport(0, 60, 0);
        speed(from);
        frame(0, 0, true);
        let v = from;
        kjor(0, 0.5, (q, k, dt) => { v += acc * dt; q.theta += turn * dt; speed(v); });
        return { lean: m.s.lean, sway: m.s.sway };
      };
      return { gas: run(5, 24, 0).lean, brake: run(38, -45, 0).lean, right: run(35, 0, 1.2).sway, left: run(35, 0, -1.2).sway };
    });
    expect(r.gas, 'nesa løfter seg').toBeGreaterThan(0.03);
    expect(r.brake, 'nesa dykker').toBeLessThan(-0.05);
    expect(r.right, 'høyresving: venstre side ned').toBeLessThan(-0.05); // rotasjon om x: negativ løfter høyre side
    expect(r.left).toBeGreaterThan(0.05);
  });

  test('trucken følger rampen, og forhjulene dreies med styringen', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { heightAt } = await import('/src/sim/track.js');
      const { game, renderer } = window.__game, m = renderer.trucks[0], t = game.trucks[0];
      game.track.jumps = [{ s0: 100, s1: 110, h: 2.8, curve: 0 }];
      window.__game.teleport(0, 104, 0);
      t.y += heightAt(game.track, 104, 0);
      t.steerIn = 1;
      frame(0, 0, true);
      const e = m.wheelMesh.instanceMatrix.array;
      // Aksen til høyre forhjul og bakhjul (tredje kolonne): dreies til høyre når den peker bakover (−x) på høyre side.
      return { pitch: m.tilt.rotation.z, front: e[8], rear: e[2 * 16 + 8], wheels: [...m.contact] };
    });
    expect(r.pitch).toBeGreaterThan(0.2);
    expect(r.front).toBeLessThan(-0.3);
    expect(r.rear).toBeGreaterThan(0.05);
    expect(r.wheels[0]).toBeGreaterThan(r.wheels[2] + 0.5);
  });

  test('triks roterer hele trucken én omgang og ender rett vei, også når det avbrytes', async ({ page }) => {
    const r = await page.evaluate(() => {
      const m = window.__game.renderer.trucks[0], t = window.__game.game.trucks[0], out = {};
      for (const [kind, axis] of [[1, 'flipZ'], [2, 'flipZ'], [3, 'flipX'], [4, 'flipX']]) {
        window.__game.teleport(0, 60, 0);
        frame(0, 0, true);
        let sum = 0, last = 0, other = 0;
        t.trickKind = kind;
        const track = () => { const a = m[axis]; sum += Math.atan2(Math.sin(a - last), Math.cos(a - last)); last = a; other = Math.max(other, Math.abs(m[axis === 'flipZ' ? 'flipX' : 'flipZ'])); };
        kjor(0, 0.7, (q, k) => { q.trick = Math.min(0.999, k / 42); track(); });
        t.trick = 0;
        kjor(0, 0.5, track);
        out[kind] = { turns: sum / (Math.PI * 2), rest: Math.abs(m[axis]) < 0.02 || Math.abs(Math.abs(m[axis]) - Math.PI * 2) < 0.02, other };
      }
      // Avbrutt midt i en salto
      t.trickKind = 1;
      kjor(0, 0.3, (q, k) => { q.trick = k / 45; });
      t.trick = 0; t.trickKind = 0;
      kjor(0, 0.6);
      out.broken = Math.abs(Math.sin(m.flipZ));
      return out;
    });
    expect(r[1].turns).toBeCloseTo(1, 1); // baklengs: nesa opp
    expect(r[2].turns).toBeCloseTo(-1, 1);
    expect(r[3].turns).toBeCloseTo(-1, 1); // rulle venstre: taket mot venstre
    expect(r[4].turns).toBeCloseTo(1, 1);
    for (const k of [1, 2, 3, 4]) { expect(r[k].rest).toBe(true); expect(r[k].other).toBeLessThan(0.01); }
    expect(r.broken).toBeLessThan(0.02);
  });
});

test.describe('Hjulspor og nye hendelser', () => {
  test('sladd setter gummispor i én tegning, rett fram på asfalt gjør ikke det, og ny bane visker dem ut', async ({ page }) => {
    const r = await page.evaluate(() => {
      const { game, renderer } = window.__game, { fx } = renderer, t = game.trucks[0];
      const roll = (side) => {
        window.__game.teleport(0, 60, 0);
        for (let k = 0; k < 40; k++) {
          const p = game.track.pts[Math.round(t.s / 2) % game.track.count];
          t.theta = Math.atan2(p.tz, p.tx) + side;
          t.vx = p.tx * 24; t.vz = p.tz * 24;
          t.x += t.vx / 60; t.z += t.vz / 60;
          t.locate(game.track);
          t.air = false;
          fx.update(game, 1 / 60);
        }
        return fx.skids.used;
      };
      fx.skids.clear();
      const straight = roll(0), sliding = roll(0.5);
      const meshes = renderer.scene.children.filter((o) => o === fx.skids.mesh).length;
      const finite = fx.skids.pos.array.every(Number.isFinite);
      game.newRace(12);
      fx.update(game, 1 / 60);
      return { straight, sliding, meshes, finite, cleared: fx.skids.used };
    });
    expect(r.straight).toBe(0);
    expect(r.sliding).toBeGreaterThan(20);
    expect(r.meshes).toBe(1);
    expect(r.finite).toBe(true);
    expect(r.cleared).toBe(0);
  });

  test('ringbufferen til sporene går rundt uten feil', async ({ page }) => {
    const r = await page.evaluate(() => {
      const { skids } = window.__game.renderer.fx;
      for (let k = 0; k < 6000; k++) { skids.mark(k % 4, k * 0.3, 0, (k % 4) * 2, 1, 0, 0.8, 0.7, [0, 0, 0]); if (k % 500 === 0) skids.flush(); }
      return { used: skids.used, next: skids.next, range: skids.mesh.geometry.drawRange.count };
    });
    await advance(page, 0.05);
    expect(r.used).toBe(2400);
    expect(r.range).toBe(2400 * 6);
    expect(r.next).toBeLessThan(2400);
  });

  test('alle hendelser i kontrakten gir effekter, også uten de valgfrie feltene', async ({ page }) => {
    const r = await page.evaluate(() => {
      const { game, renderer } = window.__game, { fx } = renderer, out = {};
      const events = [
        { type: 'jump' }, { type: 'land', power: 20 }, { type: 'land' }, { type: 'trick', kind: 1 }, { type: 'trickland', count: 3 }, { type: 'trickland' },
        { type: 'trickfail' }, { type: 'crush', x: 1, z: 1, k: 0 }, { type: 'crush' }, { type: 'startboost' }, { type: 'boost', tier: 2 }, { type: 'boost' },
        { type: 'coin' }, { type: 'item', item: 'turbo' }, { type: 'item' }, { type: 'lap', lap: 2 }, { type: 'finish' }, { type: 'rescue', why: 'water' },
      ];
      for (const [k, e] of events.entries()) {
        fx.reset(game.track);
        fx.onEvent({ truck: 0, ...e }, game);
        fx.update(game, 1 / 60);
        out[`${k} ${e.type}`] = fx.live;
      }
      fx.onEvent({ type: 'jump', truck: 9 }, game); // ukjent truck
      fx.onEvent({ type: 'go' }, game);
      return { out, trauma: fx.trauma[0] };
    });
    for (const [name, live] of Object.entries(r.out)) expect(live, name).toBeGreaterThan(4);
    expect(r.trauma).toBeLessThanOrEqual(1);
    await advance(page, 0.1);
  });

  test('landingen rister mer jo hardere den er, men holder seg behersket', async ({ page }) => {
    const r = await page.evaluate(() => {
      const { game, renderer } = window.__game, { fx } = renderer;
      const land = (power) => { fx.trauma[0] = 0; fx.onEvent({ type: 'land', truck: 0, power }, game); return fx.trauma[0]; };
      return { soft: land(4), hard: land(24) };
    });
    expect(r.soft).toBeLessThan(0.1);
    expect(r.hard).toBeGreaterThan(r.soft + 0.2);
    expect(r.hard).toBeLessThan(0.4);
  });
});
