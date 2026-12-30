import { test, expect } from '@playwright/test';
import * as THREE from 'three';
import { TRUCKS, FREE_TRUCKS, modelOr } from '../src/sim/trucks.js';
import { assignTrucks, nextTruck, isTruck } from '../src/sim/setup.js';
import { BOSSES } from '../src/sim/campaign.js';
import { bodyGeometry } from '../src/render/truckgeo.js';
import { open, startRace } from './helpers.js';

const MODELS = TRUCKS.map((_, i) => i), FREE = MODELS.slice(0, FREE_TRUCKS);
const BOSS_TRUCKS = MODELS.slice(FREE_TRUCKS), MAKRELLEN = TRUCKS.findIndex((t) => t.id === 'makrellen');

test.describe('Modellista', () => {
  test('ti frie modeller og bosstruckene, med unike id-er og navn, og korte beskrivelser', () => {
    expect(FREE_TRUCKS).toBe(10);
    expect(new Set(TRUCKS.map((t) => t.id)).size).toBe(TRUCKS.length);
    expect(new Set(TRUCKS.map((t) => t.name)).size).toBe(TRUCKS.length);
    expect(TRUCKS.map((t) => t.id)).toEqual(['glod', 'storm', 'troll', 'torden', 'rabalder', 'glefs', 'berserk', 'sirene', 'toffe', 'trehorn', 'makrellen',
      'geviret', 'klypa', 'brodden', 'fresen', 'trommelen', 'ildtunga', 'tallerkenen']); // nye legges til bakerst
    for (const { id, name, blurb } of TRUCKS) {
      expect(id).toMatch(/^[a-z]+$/);
      expect(name.length).toBeGreaterThan(0);
      expect(blurb.length, name).toBeGreaterThan(5);
      expect(blurb.length, name).toBeLessThanOrEqual(40);
    }
  });

  test('bare bosstruckene hører til en boss, og hver boss kjører sin egen', () => {
    for (const m of FREE) expect(TRUCKS[m].boss, TRUCKS[m].name).toBeUndefined();
    for (const m of BOSS_TRUCKS) {
      const { name, boss } = TRUCKS[m];
      expect(Object.keys(BOSSES), name).toContain(boss);
      expect(BOSSES[boss].truck, name).toBe(m);
    }
    expect(new Set(BOSS_TRUCKS.map((m) => TRUCKS[m].boss)).size).toBe(BOSS_TRUCKS.length);
  });

  test('ugyldige verdier faller tilbake til plassens egen modell', () => {
    for (const bad of [undefined, null, -1, TRUCKS.length, 2.5, NaN, '3', {}, 'length']) expect(modelOr(bad, 4)).toBe(4);
    for (const m of MODELS) expect(modelOr(m, 4)).toBe(m);
  });
});

test.describe('Frie og låste trucker', () => {
  test('tildelingen deler aldri ut en bosstruck av seg selv', () => {
    // Alle mulige ønsker fra tre plasser, og to boter i tillegg
    const wishes = [null, ...MODELS], bad = [];
    for (const a of wishes) for (const b of wishes) for (const c of wishes) {
      const wants = [a, b, c, null, null], out = assignTrucks(wants);
      if (new Set(out).size !== 5 || out.some((m, i) => m !== wants[i] && !FREE.includes(m))) bad.push(`${wants} → ${out}`);
    }
    expect(bad).toEqual([]);
    expect(assignTrucks(Array(FREE_TRUCKS).fill(null))).toEqual(FREE);
  });

  test('et ønske om en bosstruck godtas, men bare for én', () => {
    expect(isTruck(TRUCKS.length)).toBe(false);
    for (const m of BOSS_TRUCKS) {
      expect(isTruck(m)).toBe(true);
      expect(assignTrucks([null, m, null])).toEqual([0, m, 2]);
      expect(assignTrucks([m, m, null])).toEqual([m, 1, 2]);
    }
    expect(assignTrucks(BOSS_TRUCKS.slice(0, 5)), 'fem ulike bosstrucker sammen').toEqual(BOSS_TRUCKS.slice(0, 5));
  });

  test('de ti frie fordeles og blas i som før', () => {
    expect(assignTrucks([9, 9, null])).toEqual([9, 1, 2]);
    expect(assignTrucks([3, null, null, null, null])).toEqual([3, 1, 2, 4, 5]);
    for (const m of FREE) {
      expect(nextTruck(m, 1, [])).toBe((m + 1) % 10);
      expect(nextTruck(m, -1, [])).toBe((m + 9) % 10);
    }
    expect(nextTruck(9, 1, [0, 1])).toBe(2);
    expect(nextTruck(0, -1, [9, 8])).toBe(7);
    expect(nextTruck(4, 1, FREE.filter((m) => m !== 4)), 'alle andre er opptatt').toBe(4);
  });

  test('man blar bare i de truckene man har lov til, i den rekkefølgen de står', () => {
    const own = [...FREE, MAKRELLEN];
    expect(nextTruck(9, 1, [], own)).toBe(MAKRELLEN);
    expect(nextTruck(MAKRELLEN, 1, [], own)).toBe(0);
    expect(nextTruck(0, -1, [], own)).toBe(MAKRELLEN);
    expect(nextTruck(9, 1, [MAKRELLEN], own), 'opptatt').toBe(0);
    expect(nextTruck(6, 1, [], [6, 2, 8])).toBe(2);
    expect(nextTruck(6, -1, [], [6, 2, 8])).toBe(8);
    // Den som står på en truck utenfor lista, havner i en av endene.
    for (const m of BOSS_TRUCKS) {
      expect(nextTruck(m, 1, [])).toBe(0);
      expect(nextTruck(m, -1, [])).toBe(9);
      expect(nextTruck(m, 1, [0])).toBe(1);
    }
    // Med alle bosstruckene vunnet blar man gjennom hele lista, og en som er hoppet over, er fortsatt låst.
    for (const m of MODELS) expect(nextTruck(m, 1, [], MODELS)).toBe((m + 1) % TRUCKS.length);
    for (const m of BOSS_TRUCKS) expect(nextTruck(m - 1, 1, [], MODELS.filter((k) => k !== m)), TRUCKS[m].name).toBe((m + 1) % TRUCKS.length);
  });
});

// Siktlinjer fra spillkameraet (samme avstand og høyde som BACK og HEIGHT i chasecam.js) til punkter på veien foran trucken.
test('ingen modell sperrer utsikten framover fra spillkameraet', () => {
  const colors = { body: 0xe8412c, dark: 0xa82513, accent: 0xffc21a }, mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
  const share = (mesh, back, height) => {
    let hit = 0, all = 0;
    const from = new THREE.Vector3(-back, height, 0), ray = new THREE.Raycaster();
    for (let ahead = 30; ahead <= 90; ahead += 10) for (let z = -7; z <= 7; z += 1) {
      ray.set(from, new THREE.Vector3(ahead, 0, z).sub(from).normalize());
      all++;
      if (ray.intersectObject(mesh).length) hit++;
    }
    return hit / all;
  };
  for (const m of MODELS) {
    const mesh = new THREE.Mesh(bodyGeometry(m, colors), mat);
    expect(share(mesh, 11.5, 8.6), `${TRUCKS[m].name} i ro`).toBeLessThan(0.02);
    expect(share(mesh, 14, 6.3), `${TRUCKS[m].name} i full fart`).toBeLessThan(0.12);
  }
});

// Alle maskinene skal bygge den samme trucken, også når Math.random er i bruk ellers.
test('geometrien til en modell er lik hver gang', () => {
  const colors = { body: 0xe8412c, dark: 0xa82513, accent: 0xffc21a };
  for (const m of MODELS) {
    const [a, b] = [bodyGeometry(m, colors), bodyGeometry(m, colors)];
    for (const name of ['position', 'normal', 'uv', 'color']) expect(a.attributes[name].array, `${TRUCKS[m].name} ${name}`).toEqual(b.attributes[name].array);
  }
});

test.describe('Modellen på skjermen', () => {
  test.beforeEach(async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && /shader|WebGL|THREE/i.test(m.text()) && !/ReadPixels/.test(m.text())) errors.push(m.text()); });
    page.__errors = errors;
    await open(page);
  });
  test.afterEach(async ({ page }) => {
    expect(page.__errors, 'ingen JavaScript- eller shaderfeil').toEqual([]);
  });

  test('aktøren følger game.trucks[i].model, og bare den som byttes bygges på nytt', async ({ page }) => {
    await startRace(page);
    const r = await page.evaluate(() => {
      const { game, renderer } = window.__game, before = [...renderer.trucks], out = { start: before.map((m) => m.model) };
      game.trucks[0].model = 7;
      window.__game.advance(0.02);
      const after = [...renderer.trucks];
      out.after = after.map((m) => m.model);
      out.rebuilt = after.map((m, i) => m !== before[i]);
      out.sameFields = Object.keys(after[0]).sort().join() === Object.keys(before[0]).sort().join();
      out.oldGone = !renderer.scene.children.includes(before[0].root);
      out.roots = after.every((m) => renderer.scene.children.includes(m.root));
      out.placed = after[0].root.position.distanceTo(game.trucks[0]) < 0.01;
      window.__game.advance(0.02);
      out.stable = renderer.trucks[0] === after[0];
      out.bad = [];
      for (const bad of [undefined, 99, -1, 1.5, 'hai']) {
        game.trucks[0].model = 5;
        window.__game.advance(0.02);
        game.trucks[0].model = bad;
        window.__game.advance(0.02);
        out.bad.push(renderer.trucks[0].model);
      }
      return out;
    });
    expect(r.start).toEqual([0, 1, 2, 3, 4]);
    expect(r.after).toEqual([7, 1, 2, 3, 4]);
    expect(r.rebuilt).toEqual([true, false, false, false, false]);
    expect(r.sameFields).toBe(true);
    expect(r.oldGone).toBe(true);
    expect(r.roots).toBe(true);
    expect(r.placed).toBe(true);
    expect(r.stable).toBe(true);
    expect(r.bad).toEqual([0, 0, 0, 0, 0]);
  });

  test('mange bytter lekker verken geometrier, teksturer eller shadere', async ({ page }) => {
    await startRace(page);
    const r = await page.evaluate((count) => {
      const { game, renderer } = window.__game, { info } = renderer.renderer;
      const round = () => {
        for (let k = 0; k < count; k++) {
          game.trucks[0].model = k;
          game.trucks[1].model = (k + 3) % count;
          for (let n = 0; n < 3; n++) window.__game.advance(1 / 60); // flammer og boble tegnes de to første bildene
        }
        return { ...info.memory, programs: info.programs.length };
      };
      round(); // verden rundt lastes opp etter hvert som den kommer til syne
      return [round(), round(), round()];
    }, TRUCKS.length);
    expect(r[1]).toEqual(r[0]);
    expect(r[2]).toEqual(r[0]);
  });

  test('portrettene viser alle modellene, ulikt, uten å kuttes, og hurtiglagres', async ({ page }) => {
    const r = await page.evaluate(async (count) => {
      let contexts = 0;
      const get = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function count(type, ...rest) { if (/webgl/.test(type) && !this.__seen) { this.__seen = true; contexts++; } return get.call(this, type, ...rest); };
      const { truckPortrait } = await import('/src/render/truckportrait.js');
      const look = (cv) => {
        const { width: w, height: h } = cv, d = cv.getContext('2d').getImageData(0, 0, w, h).data;
        let solid = 0, edge = 0, hash = 0, x0 = w, x1 = 0, y0 = h, y1 = 0;
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
          const o = (y * w + x) * 4;
          if (d[o + 3] < 250) continue;
          solid++;
          if (!x || !y || x === w - 1 || y === h - 1) edge++;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
          hash = (Math.imul(hash, 31) + d[o] * 65536 + d[o + 1] * 256 + d[o + 2]) | 0;
        }
        return { w, h, solid: solid / (w * h), edge, hash, high: (y1 - y0) / h, wide: (x1 - x0) / w, corner: d[3] };
      };
      const out = { models: [], colors: [], shapes: [] };
      for (let m = 0; m < count; m++) out.models.push(look(truckPortrait(m, 0)));
      for (let c = 0; c < 5; c++) out.colors.push(look(truckPortrait(5, c)).hash);
      for (const [w, h] of [[200, 200], [400, 160], [160, 240]]) out.shapes.push(look(truckPortrait(8, 1, w, h)));
      out.canvas = truckPortrait(3, 2) instanceof HTMLCanvasElement;
      out.cached = truckPortrait(3, 2) === truckPortrait(3, 2) && truckPortrait(3, 2) !== truckPortrait(3, 2, 160, 100);
      out.fallback = truckPortrait(42, 2) === truckPortrait(2, 2);
      out.contexts = contexts;
      return out;
    }, TRUCKS.length);
    for (const [m, q] of r.models.entries()) {
      expect([q.w, q.h]).toEqual([320, 200]);
      expect(q.solid, `modell ${m}`).toBeGreaterThan(0.2);
      expect(q.high, `modell ${m}: fyller høyden`).toBeGreaterThan(0.75);
      expect(q.edge, `modell ${m}: ikke kuttet`).toBe(0);
      expect(q.corner, 'gjennomsiktig bakgrunn').toBe(0);
    }
    expect(new Set(r.models.map((q) => q.hash)).size).toBe(TRUCKS.length);
    expect(new Set(r.colors).size).toBe(5);
    for (const q of r.shapes) { expect(q.edge, `${q.w}×${q.h}`).toBe(0); expect(q.solid).toBeGreaterThan(0.1); }
    expect(r.canvas).toBe(true);
    expect(r.cached).toBe(true);
    expect(r.fallback).toBe(true);
    expect(r.contexts, 'menyen har alt åpnet portrettkonteksten, og den gjenbrukes').toBe(0);
  });
});
