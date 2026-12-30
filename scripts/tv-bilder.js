// Tegner bildene kampanjen på Apple TV viser (SwiftUI kan ikke tegne SVG), til ios/TV/Art.xcassets. Bildene er sjekket inn, så dette
// kjøres bare når figurene, verdenene, veien, bossene, løpstypene eller banene i kampanjen er endret: node scripts/tv-bilder.js
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';
import { TYPE_ICONS } from '../src/campaignicons.js';
import { bossLook, roadSvg, sceneSvg } from '../src/campaignmap.js';
import { figureSvg } from '../src/figures.js';
import { biomeForSeed } from '../src/sim/biomes.js';
import { BOSSES, CHAPTERS, FIGURES } from '../src/sim/campaign.js';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'ios/TV/Art.xcassets');
const info = { author: 'xcode', version: 1 };
const json = (file, data) => fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
// template: bare formen brukes, og SwiftUI gir fargen.
function save(name, png, template = false) {
  const dir = path.join(out, `${name}.imageset`);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.png`), png);
  json(path.join(dir, 'Contents.json'), { images: [{ filename: `${name}.png`, idiom: 'universal' }], info, ...(template && { properties: { 'template-rendering-intent': 'template' } }) });
}

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
json(path.join(out, 'Contents.json'), { info });

const server = await createServer({ root, server: { port: 5342, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
await page.route('**/tom', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="nb"><body></body></html>' }));
await page.goto(new URL('/tom', server.resolvedUrls.local[0]).href);
await page.evaluate(async () => { await import('/src/style.css'); await import('/src/campaign.css'); });
await page.addStyleTag({ content: 'html, body, #campaign { background: none !important; margin: 0; } #campaign { padding: 0 !important; z-index: 1; } #campaign > div { position: absolute; left: 0; top: 0; } #bilde > :is(svg, i) { display: block; width: 100% !important; height: 100% !important; border-radius: 0 !important; box-sizing: border-box; } #bilde > i { border-width: 12px; border-radius: 50% !important; }' });

// Et stykke HTML som bilde, med gjennomsiktig bakgrunn.
async function shoot(html, width, height, css = '') {
  await page.evaluate(([h, w, t, c]) => { document.body.innerHTML = `<div id="campaign"><div id="bilde" style="width:${w}px;height:${t}px;color:#fff;${c}">${h}</div></div>`; }, [html, width, height, css]);
  return page.locator('#bilde').screenshot({ omitBackground: true });
}
const canvas = async (fn, arg) => Buffer.from((await page.evaluate(fn, arg)).split(',')[1], 'base64');

for (const id of [...FIGURES.map((f) => f.id), 'gjest']) save(`figur-${id}`, await shoot(figureSvg(id), 512, 512));
for (const [type, svg] of Object.entries(TYPE_ICONS)) save(`type-${type}`, await shoot(svg, 128, 128), type !== 'coins');
// Veien går ut over kantene av kartet, så bildet er hele skjermen. Kartet ligger der ATLAS i CampaignMap.swift sier.
for (let open = 1; open <= CHAPTERS.length; open++) save(`vei-${open}`, await shoot(`<div style="position:absolute;left:80px;top:190px;width:1760px;height:800px;font-size:32px">${roadSvg(open)}</div>`, 1920, 1080));

for (const { events } of CHAPTERS) {
  const biome = biomeForSeed(events[0].seed), { truck } = BOSSES[events.at(-1).boss];
  save(`verden-${biome}`, await shoot(sceneSvg(biome), 800, 560));
  save(`boss-${biome}`, await canvas(async ([model, look]) => {
    const { truckPortrait } = await import('/src/render/truckportrait.js'), full = truckPortrait(model, 1, 960, 600, look), g = full.getContext('2d');
    const { data } = g.getImageData(0, 0, 960, 600), xs = [], ys = [];
    for (let i = 0; i < 960 * 600; i++) if (data[i * 4 + 3] >= 150) { xs.push(i % 960); ys.push(Math.floor(i / 960)); }
    const min = (a) => a.reduce((m, v) => Math.min(m, v)), max = (a) => a.reduce((m, v) => Math.max(m, v));
    const [x, y] = [min(xs) - 4, min(ys) - 4], c = document.createElement('canvas');
    c.width = max(xs) + 5 - x;
    c.height = max(ys) + 14 - y;
    c.getContext('2d').drawImage(full, -x, -y);
    return c.toDataURL();
  }, [truck, bossLook(biome)]));
  for (const { seed } of events) {
    save(`bane-${seed}`, await canvas(async (s) => {
      const [{ drawTrack }, { buildTrack }, { mulberry }] = await Promise.all(['minimap.js', 'sim/track.js', 'sim/game.js'].map((f) => import(`/src/${f}`)));
      return drawTrack(buildTrack(mulberry(s)), 480).canvas.toDataURL();
    }, seed));
  }
}

await browser.close();
await server.close();
