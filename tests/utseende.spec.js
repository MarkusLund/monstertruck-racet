// Utseendet til trucken: farger, mønstre og turboflammer (sim/looks.js, render/truckskins.js).
import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { COLORS, SKINS, FLAMES, assignLooks, cleanLook, colorOf, rgb } from '../src/sim/looks.js';
import { Game, TRUCK_FIELDS } from '../src/sim/game.js';
import { TRUCKS } from '../src/sim/trucks.js';
import { open, startRace } from './helpers.js';

const ALIKE = [['rod', 'oransje'], ['gul', 'oransje'], ['gul', 'gull'], ['oransje', 'gull'], ['bla', 'marine']];
const alike = (a, b) => ALIKE.some((p) => p.includes(a) && p.includes(b));
const SEATS = ['rod', 'bla', 'gronn', 'gul', 'lilla'];

test.describe('Regelen for farger', () => {
  const colors = (wants) => assignLooks(wants.map((color) => (color ? { color, skin: null, flame: null } : null))).map((l) => l.color);

  test('uten ønsker har plassene fargene fra før, med de samme verdiene', () => {
    expect(colors([null, null, null, null, null])).toEqual(SEATS);
    expect(COLORS.slice(0, 5).map(({ body, dark, accent }) => [body, dark, accent])).toEqual([
      [0xe8412c, 0xa82513, 0xffc21a], [0x2f7fe8, 0x1a4fa8, 0xffe23a], [0x2fb84a, 0x1b7a2e, 0xd8ff3a], [0xf2b21a, 0xb07a00, 0xe8412c], [0xa35ae0, 0x6a2fa8, 0x2be0e8],
    ]);
    const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
    COLORS.slice(0, 5).forEach((c, i) => expect(css, c.name).toContain(`--c${i}: ${c.ui};`));
  });

  test('alle ønsker for fem plasser gir fem farger som ikke ligner', () => {
    const ids = [null, ...COLORS.map((c) => c.id)], bad = [];
    let n = 0;
    const each = (wants) => {
      if (wants.length < 5) { for (const id of ids) each([...wants, id]); return; }
      n++;
      const got = colors(wants);
      if (got.some((a, i) => !a || got.some((b, j) => j > i && (a === b || alike(a, b)))) || (wants[0] && got[0] !== wants[0])) bad.push(wants.join());
    };
    each([]);
    expect(n).toBe(14 ** 5);
    expect(bad.slice(0, 5)).toEqual([]);
  });

  test('den som står først vinner, så plassens farge, så den neste ledige', () => {
    expect(colors(['rosa', 'rosa'])).toEqual(['rosa', 'bla']);
    expect(colors(['bla', 'bla'])).toEqual(['bla', 'rod']);
    expect(colors(['oransje', null, null, null])).toEqual(['oransje', 'bla', 'gronn', 'lilla']); // gul ligner på oransje
    expect(colors(['marine', null])).toEqual(['marine', 'rod']);
    expect(colors([null, 'oransje'])).toEqual(['rod', 'bla']);
  });

  test('mønster og flamme følger med, og ønskene endres ikke', () => {
    const want = { color: 'rosa', skin: 'tiger', flame: 'regnbue' };
    const [a, b] = assignLooks([want, want]);
    expect(a).toEqual(want);
    expect(b).toEqual({ color: 'bla', skin: 'tiger', flame: 'regnbue' });
    expect(want.color).toBe('rosa');
  });

  test('bare de fem parene ligner: alle andre farger er lettere å skille', () => {
    const lab = (n) => {
      const [r, g, b] = rgb(n).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)), f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
      const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.9505), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.089);
      return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
    };
    const near = [], far = [];
    COLORS.forEach((a, i) => COLORS.slice(i + 1).forEach((b) => (alike(a.id, b.id) ? near : far).push(Math.hypot(...lab(a.body).map((v, k) => v - lab(b.body)[k])))));
    expect(near.length).toBe(5);
    expect(Math.min(...far)).toBeGreaterThan(Math.max(...near));
  });
});

test.describe('Dataene', () => {
  test('id-ene er ulike, og alt har navn', () => {
    for (const list of [COLORS, SKINS, FLAMES]) {
      expect(new Set(list.map((x) => x.id)).size).toBe(list.length);
      for (const x of list) expect(x.name.length, x.id).toBeGreaterThan(2);
    }
    expect([COLORS.length, SKINS.length, FLAMES.length]).toEqual([13, 14, 5]);
    for (const c of COLORS) expect(c.ui).toMatch(/^#[0-9a-f]{6}$/);
    for (const f of FLAMES) expect(f.colors.length).toBe(3);
  });

  test('cleanLook beholder gyldige id-er og tåler alt annet', () => {
    const none = { color: null, skin: null, flame: null };
    for (const bad of [null, undefined, 5, 'rosa', [], {}, { color: 3, skin: {}, flame: 'ild' }, { color: '__proto__', skin: 'constructor' }]) expect(cleanLook(bad)).toEqual(none);
    const look = { color: 'gull', skin: 'lyn', flame: 'bla' };
    expect(cleanLook({ ...look, ekstra: 1 })).toEqual(look);
    expect(cleanLook({ color: 'gull', skin: 'finnes ikke' })).toEqual({ ...none, color: 'gull' });
  });

  test('colorOf: ønsket farge, ellers plassens', () => {
    expect(colorOf({ color: 'turkis' }, 0).id).toBe('turkis');
    for (const look of [null, undefined, {}, { color: null }, { color: 'finnes ikke' }]) expect(colorOf(look, 3).id).toBe('gul');
  });

  test('looks følger løpet, og start uten looks nullstiller dem', () => {
    const game = new Game(() => 0.5, 2), look = { color: 'rosa', skin: null, flame: 'bla' };
    expect(game.trucks.map((t) => t.look)).toEqual([null, null]);
    game.start(3, 7, { looks: [null, look] });
    expect(game.trucks.map((t) => t.look)).toEqual([null, look, null]);
    expect(TRUCK_FIELDS).not.toContain('look');
    expect(JSON.stringify(game.snapshot())).not.toContain('rosa');
    game.start(3, 7);
    expect(game.trucks.map((t) => t.look)).toEqual([null, null, null]);
    game.setLooks([look]);
    expect(game.trucks[0].look).toEqual(look);
  });
});

test.describe('På skjermen', () => {
  test.beforeEach(async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && /shader|WebGL|THREE/i.test(m.text()) && !/ReadPixels/.test(m.text())) errors.push(m.text()); });
    page.__errors = errors;
    await page.setViewportSize({ width: 640, height: 400 });
    await open(page);
  });
  test.afterEach(async ({ page }) => {
    expect(page.__errors, 'ingen JavaScript- eller shaderfeil').toEqual([]);
  });

  test('grunnfargen dekker minst 55 prosent av lakken med hvert mønster på alle modellene', async ({ page }) => {
    const share = await page.evaluate(async () => {
      const { bodyGeometry, liveryTexture } = await import('/src/render/truckgeo.js');
      const { COLORS, SKINS } = await import('/src/sim/looks.js'), { TRUCKS } = await import('/src/sim/trucks.js');
      const pixels = (m, c, skin) => {
        const t = liveryTexture(m, c, 1, skin), d = t.image.getContext('2d').getImageData(0, 0, t.image.width, t.image.height).data;
        t.dispose();
        return d;
      };
      const out = [], S = 1024;
      TRUCKS.forEach((truck, m) => {
        // Punkter jevnt fordelt på de lakkerte trekantene: [plass i lakkbildet, areal].
        const { index, attributes: { position: p, uv } } = bodyGeometry(m, COLORS[0]), points = [];
        for (let i = 0; i < index.count; i += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k));
          if (Math.abs(uv.getX(a) - 0.95) < 1e-3 && Math.abs(uv.getY(a) - 0.05) < 1e-3) continue; // den hvite flekken: ikke lakkert
          const at = (k) => [p.getX(k), p.getY(k), p.getZ(k)], u = at(b).map((v, k) => v - at(a)[k]), v = at(c).map((q, k) => q - at(a)[k]);
          const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2, n = Math.max(1, Math.round(area * 300));
          for (let k = 0; k < n; k++) {
            let r = (k * 0.7549) % 1, s = (k * 0.5698) % 1;
            if (r + s > 1) { r = 1 - r; s = 1 - s; }
            const x = uv.getX(a) + r * (uv.getX(b) - uv.getX(a)) + s * (uv.getX(c) - uv.getX(a)), y = uv.getY(a) + r * (uv.getY(b) - uv.getY(a)) + s * (uv.getY(c) - uv.getY(a));
            points.push([(Math.floor((1 - y) * S) * S + Math.floor(x * S)) * 4, area / n]);
          }
        }
        const total = points.reduce((s, q) => s + q[1], 0);
        for (const skin of SKINS) for (const c of COLORS.filter((q) => ['rod', 'hvit', 'svart'].includes(q.id))) {
          // Samme bilde med en annen blåverdi i grunnfargen (det flytter ikke lysheten nevneverdig): der bildet følger etter, er det grunnfargen man ser.
          const other = { ...c, body: c.body ^ 0x80 }, x = pixels(m, c, skin.id), y = pixels(m, other, skin.id);
          const base = points.reduce((s, [i, w]) => s + (Math.abs(x[i + 2] - y[i + 2]) > 128 * 0.55 ? w : 0), 0) / total;
          out.push([`${truck.name} ${skin.name} ${c.name}`, base]);
        }
      });
      return out;
    });
    expect(share.length).toBe(TRUCKS.length * SKINS.length * 3);
    expect(share.filter(([, base]) => base < 0.55)).toEqual([]);
    expect(share.filter(([, base]) => base > 0.9), 'mønsteret må synes').toEqual([]);
  });

  test('aktøren bygges på nytt bare når modellen eller utseendet er endret', async ({ page }) => {
    await startRace(page);
    const r = await page.evaluate(() => {
      const { game, renderer } = window.__game, out = {};
      let before = [...renderer.trucks];
      const step = () => { window.__game.advance(1 / 60); const now = [...renderer.trucks], built = now.map((m, i) => Number(m !== before[i])); before = now; return built; };
      out.null = step();
      game.trucks[0].look = { color: 'rosa', skin: 'tiger', flame: 'bla' };
      out.look = step();
      out.old = renderer.scene.children.filter((o) => renderer.trucks.some((m) => m.root === o)).length;
      game.trucks[0].look = { color: 'rosa', skin: 'tiger', flame: 'bla' }; // nytt objekt, samme innhold
      out.same = step();
      for (const key of ['color', 'skin', 'flame']) { game.trucks[0].look = { ...game.trucks[0].look, [key]: null }; out[key] = step(); }
      game.trucks[0].look = { color: 'rod', skin: null, flame: null }; // plassens egen farge er ingen endring
      out.own = step();
      game.trucks[1].look = { color: 'finnes ikke', skin: 7 };
      out.bad = step();
      return out;
    });
    const none = [0, 0, 0, 0, 0], first = [1, 0, 0, 0, 0];
    expect(r).toEqual({ null: none, look: first, old: 5, same: none, color: first, skin: first, flame: first, own: none, bad: none });
  });

  test('portrettet viser utseendet, og er som før uten', async ({ page }) => {
    const r = await page.evaluate(async () => {
      const { truckPortrait } = await import('/src/render/truckportrait.js'), { COLORS, SKINS, FLAMES } = await import('/src/sim/looks.js');
      const data = (c) => c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      const look = (x) => truckPortrait(1, 0, 160, 100, x), none = { color: null, skin: null, flame: null };
      // Andelen av trucken som er helt utbrent, og hvor lys den er i snitt.
      const tone = (d) => { let n = 0, white = 0, sum = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; n++; sum += v; if (v > 250) white++; } return { white: white / n, mean: sum / n }; };
      const images = [none, ...COLORS.slice(1).map((c) => ({ ...none, color: c.id })), ...SKINS.map((s) => ({ ...none, skin: s.id })), ...FLAMES.map((f) => ({ ...none, flame: f.id }))].map((x) => look(x).toDataURL());
      return {
        unique: new Set(images).size, count: images.length,
        plain: [look(null) === truckPortrait(1, 0, 160, 100), look(none) === look(null), look({ ...none, color: 'rod' }) === look(null)],
        cached: look({ ...none, skin: 'lyn' }) === look({ ...none, skin: 'lyn' }),
        tone: Object.fromEntries(['hvit', 'svart', 'gull'].map((color) => [color, tone(data(look({ ...none, color })))])),
        flame: (() => { const d = data(look({ ...none, flame: 'gronn' })), p = data(look(null)); let green = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 40 && d[i + 1] > d[i + 2] + 40 && d[i + 3] > p[i + 3] + 40) green++; return green; })(),
      };
    });
    expect(r.unique).toBe(r.count);
    expect(r.plain).toEqual([true, true, true]);
    expect(r.cached).toBe(true);
    expect(r.flame, 'grønn flamme bak trucken').toBeGreaterThan(20);
    for (const [name, { white }] of Object.entries(r.tone)) expect(white, `${name} er ikke utbrent`).toBeLessThan(0.12);
    expect(r.tone.svart.mean, 'svart er ikke helt mørk').toBeGreaterThan(45);
    expect(r.tone.hvit.mean).toBeGreaterThan(r.tone.svart.mean + 15);
  });

  test('flammene og gnistene har fargen fra utseendet, og vanlig ild er som før', async ({ page }) => {
    await startRace(page);
    const r = await page.evaluate(async () => {
      const { FLAMES, rgb } = await import('/src/sim/looks.js');
      const { game, renderer } = window.__game, { fx } = renderer, out = {};
      const near = (a, b) => a.every((v, k) => Math.abs(v - b[k]) < 0.01);
      const burn = (look) => {
        game.trucks[0].look = look;
        game.trucks[0].turbo = 0;
        window.__game.advance(1 / 60);
        fx.p.life.fill(0);
        for (let k = 0; k < 20; k++) { const t = game.trucks[0]; t.turbo = 1; t.vx = Math.cos(t.theta) * 25; t.vz = Math.sin(t.theta) * 25; window.__game.advance(1 / 60); }
        const { uniforms, blending } = renderer.trucks[0].flames.material, kinds = [0, 0, 0, 0, 0, 0], colors = [];
        fx.p.life.forEach((l, i) => { if (l > 0) { kinds[fx.p.kind[i]]++; if (fx.p.kind[i] === 1) colors.push([...fx.p.col.slice(i * 3, i * 3 + 3)]); } });
        return { fire: uniforms.uFire.value.map((v) => v.toArray()), kind: uniforms.uKind.value, power: uniforms.uPower.value, visible: renderer.trucks[0].flames.visible, blending, kinds, colors };
      };
      const plain = burn(null);
      out.plain = { fire: plain.fire, kind: plain.kind, visible: plain.visible, burning: plain.kinds[4] > 0, glows: plain.kinds[1], power: plain.power > 0.5, blending: plain.blending };
      out.own = FLAMES.map((f) => {
        const q = burn({ color: null, skin: null, flame: f.id });
        return {
          id: f.id, kind: q.kind, shader: q.fire.every((c, k) => near(c, rgb(f.colors[k]))), orange: q.kinds[4], glows: q.colors.length > 5,
          tail: f.id === 'regnbue' ? new Set(q.colors.map((c) => c.map((v) => v.toFixed(2)).join())).size : q.colors.every((c) => f.colors.slice(1).some((n) => near(c, rgb(n)))),
        };
      });
      // Stjernedrysset i triks og vrakdelene følger fargen. Svart ville vært usynlig som lys og bruker fargen fra HUD-en.
      const tint = (color) => { game.trucks[0].look = color && { color, skin: null, flame: null }; window.__game.advance(1 / 60); return [fx.playerRgb[0].map((v) => Math.round(v * 255)), fx.colors[0].id]; };
      out.tint = [null, 'rosa', 'svart'].map(tint);
      return out;
    });
    expect(r.plain).toEqual({ fire: [[0.75, 0.85, 1], [1, 0.62, 0.12], [1, 0.2, 0.04]], kind: 0, visible: true, burning: true, glows: 0, power: true, blending: 2 });
    for (const f of r.own) expect(f).toEqual({ id: f.id, kind: f.id === 'regnbue' ? 2 : 1, shader: true, orange: 0, glows: true, tail: f.id === 'regnbue' ? 5 : true });
    const of = (id) => COLORS.find((c) => c.id === id), bytes = (n) => rgb(n).map((v) => Math.round(v * 255));
    expect(r.tint).toEqual([[bytes(of('rod').body), 'rod'], [bytes(of('rosa').body), 'rosa'], [bytes(parseInt(of('svart').ui.slice(1), 16)), 'svart']]);
  });

  test('utseende gir ikke flere tegnekall eller trekanter, og minnet vokser ikke når man bytter', async ({ page }) => {
    test.setTimeout(180_000);
    const r = await page.evaluate(async () => {
      const { COLORS, SKINS, FLAMES } = await import('/src/sim/looks.js');
      const { game, renderer } = window.__game, look = (k) => ({ color: COLORS[(k * 5 + 5) % 13].id, skin: SKINS[k % 14].id, flame: FLAMES[k % 5].id });
      game.start(5, 7);
      game.state = 'racing';
      const draw = (looks) => {
        game.setLooks(looks);
        game.trucks.forEach((t) => { t.turbo = 1; });
        for (let k = 0; k < 4; k++) renderer.draw(game, 0, 5); // de første bildene varmer opp flammer og skjold
        const { render, memory } = renderer.renderer.info;
        return { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, programs: renderer.renderer.info.programs.length };
      };
      const plain = draw([]), dressed = draw([0, 1, 2, 3, 4].map(look));
      for (let k = 1; k <= 6; k++) draw([0, 1, 2, 3, 4].map((i) => look(i + k)));
      return { plain, dressed, again: draw([]) };
    });
    expect(r.dressed).toEqual(r.plain);
    expect(r.again).toEqual(r.plain);
  });
});
