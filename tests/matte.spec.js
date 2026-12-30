import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import * as M from '../src/sim/math.js';

// Banene lages fra et frø på hver maskin. Nettleserne regner ut sinus og lignende litt forskjellig, og det ga andre baner i Safari
// enn i Chrome. Derfor har simuleringen sine egne funksjoner i sim/math.js.
const JSC = '/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc'; // motoren i Safari og iPhone-appen

test('simuleringen bruker bare sine egne utgaver av sinus og lignende', () => {
  const files = readdirSync('src/sim', { recursive: true }).filter((f) => f.endsWith('.js') && f !== 'math.js');
  const bad = files.flatMap((f) => readFileSync(`src/sim/${f}`, 'utf8').split('\n').flatMap((line, i) => {
    const code = line.replace(/\/\/.*/, '');
    const own = /Math\.(a?(sin|cos|tan)h?|atan2|exp|expm1|log\w*|pow|hypot|cbrt)\b/.test(code);
    const power = [...code.matchAll(/(\S+) \*\* (\S+)/g)].some(([, a, b]) => !/^2(?![.\d])/.test(b) && !/(^|[^.\w])\d+$/.test(a)); // x ** 2 og 2 ** 31 er like overalt
    return own || power ? [`${f}:${i + 1}`] : [];
  }));
  expect(bad, 'bruk M.sin osv. fra sim/math.js').toEqual([]);
});

test('funksjonene er like nøyaktige som de i Math', () => {
  const two = ['atan2', 'hypot', 'pow'], bad = [];
  for (const name of ['sin', 'cos', 'tan', 'atan', 'acos', 'atan2', 'exp', 'tanh', 'hypot', 'pow']) {
    for (let i = 0; i < 4000; i++) {
      let x = (i - 2000.3) / (i % 2 ? 90 : 2300);
      if (name === 'acos') x = (i - 2000) / 2000;
      if (name === 'pow') x = Math.abs(x);
      const y = two.includes(name) ? ((i * 37) % 101) / 9 - 5.3 : undefined, right = Math[name](x, y);
      if (!(Math.abs(M[name](x, y) - right) <= Math.abs(right) * 1e-15)) bad.push(`${name}(${x}, ${y})`);
    }
  }
  expect(bad).toEqual([]);
});

test('samme frø gir nøyaktig samme bane i alle nettleserne', async ({ page }) => {
  const dir = mkdtempSync(join(tmpdir(), 'baner-')), entry = join(dir, 'baner.js'); // jsc tåler ikke «ø» i stien
  writeFileSync(entry, `
    import { Game } from ${JSON.stringify(process.cwd() + '/src/sim/game.js')};
    import { groundHeight } from ${JSON.stringify(process.cwd() + '/src/sim/terrain.js')};
    const f = new Float64Array(1), u = new Uint32Array(f.buffer);
    let h = 0;
    const eat = (v) => {
      if (typeof v === 'number') { f[0] = v; h = Math.imul(h ^ u[0], 16777619); h = Math.imul(h ^ (h >>> 13) ^ u[1], 16777619); }
      else if (v && typeof v === 'object') for (const k in v) eat(v[k]);
    };
    const game = new Game(() => 0.5);
    globalThis.prints = Array.from({ length: 40 }, (_, i) => {
      h = i;
      game.newRace(i + 1);
      eat([game.track, game.coins, game.boxes, game.wrecks, game.track.pts.map((p) => groundHeight(p.x + 30, p.z))]);
      return h;
    }).join(' ');
    if (typeof print === 'function' && typeof window === 'undefined') print(prints);`);
  const made = await build({ configFile: false, logLevel: 'error', build: { write: false, minify: false, lib: { entry, formats: ['iife'], name: 'baner' } } });
  const code = [made].flat()[0].output[0].code, file = join(dir, 'ferdig.js');
  writeFileSync(file, code);
  const node = execFileSync(process.execPath, ['-e', `${code}\nconsole.log(globalThis.prints)`], { encoding: 'utf8' }).trim();
  expect(node.split(' ')).toHaveLength(40);
  await page.addScriptTag({ content: code });
  expect(await page.evaluate(() => globalThis.prints), 'Chrome').toBe(node);
  if (existsSync(JSC)) expect(execFileSync(JSC, [file], { encoding: 'utf8' }).trim(), 'Safari').toBe(node);
});
