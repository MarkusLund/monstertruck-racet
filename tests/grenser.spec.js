import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

// Grensesjekk mellom mappene (docs/ios/struktur.md del 1 og 4), uten nettleser.
const root = path.resolve(import.meta.dirname, '..');
const walk = (dir) => fs.readdirSync(path.join(root, dir), { withFileTypes: true })
  .flatMap((e) => (e.isDirectory() ? walk(`${dir}/${e.name}`) : [`${dir}/${e.name}`]));
const files = [...walk('src').filter((f) => f.endsWith('.js')), 'server/worker.js'];
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

// Første regel som passer filen gjelder. `can` får stien til en importert fil, eller pakkenavnet.
const RULES = [
  { match: (f) => f.startsWith('src/sim/'), can: (t) => t.startsWith('src/sim/'), why: 'simuleringen kan bare bruke src/sim/' },
  { match: (f) => f.startsWith('src/render/'), can: (t) => /^(src\/(sim|render)\/|three($|\/))/.test(t), why: 'tegningen kan bare bruke src/sim/, src/render/ og three' },
  { match: (f) => /^src\/[^/]+$/.test(f), can: (t) => !/^(three($|\/)|src\/(web|app|tv)\/)/.test(t), why: 'felles kode kan ikke bruke plattformkode eller three' },
  { match: (f) => f.startsWith('src/web/'), can: (t) => !/^src\/(app|tv)\//.test(t), why: 'nettutgaven kan ikke bruke src/app/ eller src/tv/' },
  { match: (f) => f.startsWith('src/app/'), can: (t) => !/^src\/(web|tv)\//.test(t), why: 'appen kan ikke bruke src/web/ eller src/tv/' },
  { match: (f) => f.startsWith('src/tv/'), can: (t) => !t.startsWith('src/web/'), why: 'TV-appen kan ikke bruke src/web/' },
  { match: (f) => f === 'server/worker.js', can: (t) => t.startsWith('src/sim/') || t === 'cloudflare:workers', why: 'workeren kan bare bruke src/sim/' },
];

const imports = (file) => [...read(file).matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"\n]+)\1/g)].map((m) => m[2]);

test('importene holder seg innenfor mappegrensene', () => {
  const errors = [];
  for (const file of files) {
    const rule = RULES.find((r) => r.match(file));
    for (const spec of imports(file)) {
      const local = spec.startsWith('.');
      const target = local ? path.posix.join(path.posix.dirname(file), spec) : spec;
      if (local && !fs.existsSync(path.join(root, target))) errors.push(`${file} importerer ${target}, som ikke finnes`);
      else if (rule && !rule.can(target)) errors.push(`${file} importerer ${target}: ${rule.why}`);
    }
  }
  expect(errors).toEqual([]);
});

test('simuleringen bruker ikke DOM', () => {
  const dom = /\b(window|document|navigator|localStorage|location)\s*(\.|\?\.|\[)/;
  const uses = files.filter((f) => f.startsWith('src/sim/'))
    .filter((f) => dom.test(read(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')));
  expect(uses).toEqual([]);
});

test('felles kode kjenner ikke broen til appen', () => {
  const uses = files.filter((f) => /^src\/[^/]+$/.test(f)).filter((f) => /webkit\.messageHandlers|__native/.test(read(f)));
  expect(uses).toEqual([]);
});
