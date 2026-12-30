// Tegner ikonet til Apple TV i tre lag (de glir mot hverandre når ikonet er valgt) og bildene på Top Shelf: node scripts/tv-ikon.js
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const root = path.resolve(import.meta.dirname, '..'), out = path.join(root, 'ios/TV/Assets.xcassets/App Icon & Top Shelf Image.brandassets');
const info = { author: 'xcode', version: 1 };
fs.rmSync(out, { recursive: true, force: true });
const json = (dir, data) => { fs.mkdirSync(path.join(out, dir), { recursive: true }); fs.writeFileSync(path.join(out, dir, 'Contents.json'), `${JSON.stringify({ ...data, info }, null, 2)}\n`); };

const server = await createServer({ root, server: { port: 5343, hmr: false }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.route('**/tom', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><body style="margin:0;background:none"></body>' }));
await page.goto(new URL('/tom', server.resolvedUrls.local[0]).href);

// Trucken i lufta, sett lavt forfra.
const truck = await page.evaluate(async () => {
  const [THREE, { PIVOT, buildRig, sharedAssets, standStill, truckMaterial }, { liveryTexture }, { colorOf }] = await Promise.all(
    ['/node_modules/three/build/three.module.js', '/src/render/truckmesh.js', '/src/render/truckgeo.js', '/src/sim/looks.js'].map((f) => import(f)));
  const [w, h] = [2400, 1600], renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(w, h, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, w / h, 0.5, 60);
  const key = new THREE.DirectionalLight(0xfff2dc, 3.4), rim = new THREE.DirectionalLight(0xff9a5c, 2.4), color = colorOf(null, 0);
  key.position.set(6, 8, 7);
  rim.position.set(-7, 4, -5);
  const mat = truckMaterial(liveryTexture(0, color, 1, null), sharedAssets().env), spin = new THREE.Group();
  spin.position.y = PIVOT;
  standStill(buildRig(spin, color, 0, mat), 0.5);
  const tilt = new THREE.Group();
  tilt.add(spin);
  tilt.rotation.z = 0.2;
  scene.add(new THREE.HemisphereLight(0xdfeaff, 0x6a4058, 1.6), key, rim, tilt);
  camera.position.set(9.5, 1.5, 8.2);
  camera.lookAt(0, 1.9, 0);
  renderer.render(scene, camera);
  // Kuttes til trucken, så den kan plasseres etter størrelsen sin.
  const c = document.createElement('canvas'), g = c.getContext('2d', { willReadFrequently: true });
  Object.assign(c, { width: w, height: h });
  g.drawImage(renderer.domElement, 0, 0);
  const { data } = g.getImageData(0, 0, w, h);
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (data[(y * w + x) * 4 + 3] > 8) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const cut = document.createElement('canvas');
  Object.assign(cut, { width: x1 - x0 + 1, height: y1 - y0 + 1 });
  cut.getContext('2d').drawImage(c, -x0, -y0);
  return { url: cut.toDataURL(), ratio: cut.width / cut.height };
});

// Alt er tegnet for 1000 i høyden. w er bredden i de samme enhetene.
const rays = (w) => Array.from({ length: 28 }, (_, i) => {
  const a = (i / 28) * 2 * Math.PI, b = a + Math.PI / 28, r = w + 1000, p = (t) => `${w / 2 + Math.cos(t) * r},${560 + Math.sin(t) * r}`;
  return `<path d="M${w / 2},560 L${p(a)} L${p(b)}Z"/>`;
}).join('');
const LAYERS = {
  Bak: (w) => `<defs><linearGradient id="h" x2="0" y2="1"><stop offset="0" stop-color="#2a1a6e"/><stop offset=".42" stop-color="#8a2a8c"/><stop offset=".68" stop-color="#ff5a3c"/><stop offset=".8" stop-color="#ffa23c"/></linearGradient>
    <radialGradient id="s"><stop offset="0" stop-color="#ffc24a"/><stop offset=".45" stop-color="#ffb03c" stop-opacity=".75"/><stop offset="1" stop-color="#ffa23c" stop-opacity="0"/></radialGradient></defs>
    <rect width="${w}" height="1000" fill="url(#h)"/><g fill="#ffc88a" opacity=".22">${rays(w)}</g><circle cx="${w / 2}" cy="540" r="560" fill="url(#s)"/>
    <path fill="#5b1f66" d="M0,720 L${w * 0.13},610 L${w * 0.3},740 L${w * 0.52},640 L${w * 0.7},730 L${w * 0.88},590 L${w},680 V1000 H0Z"/>`,
  Midt: (w) => `<path fill="#33123f" d="M0,850 L${w * 0.16},760 L${w * 0.4},860 L${w * 0.68},770 L${w},850 V1000 H0Z"/><path fill="#1f0a22" d="M0,880 C${w * 0.25},820 ${w * 0.45},960 ${w},900 V1000 H0Z"/>`,
  Foran: (w, name) => {
    const tall = name ? 560 : 660, wide = tall * truck.ratio, x = name ? w * 0.7 - wide / 2 : (w - wide) / 2;
    const text = name && `<g font-family="Avenir Next" font-weight="900" font-style="italic" text-anchor="middle" transform="translate(${w * 0.3} 0)"><g fill="#160818" transform="translate(0 12)"><text y="470" font-size="150">MONSTER</text><text y="620" font-size="150">TRUCK</text></g><text y="470" font-size="150" fill="#ffd60a">MONSTER</text><text y="620" font-size="150" fill="#fff">TRUCK</text></g>`;
    return `${text || ''}<image href="${truck.url}" x="${x}" y="${name ? 230 : 150}" width="${wide}" height="${tall}"/>`;
  },
};
async function shoot(layers, w, h, name = false) {
  await page.setViewportSize({ width: w, height: h });
  const wide = (w / h) * 1000;
  await page.evaluate((s) => { document.body.innerHTML = s; return Promise.all([...document.querySelectorAll('image')].map((i) => i.decode?.())); },
    `<svg xmlns="http://www.w3.org/2000/svg" style="display:block" width="${w}" height="${h}" viewBox="0 0 ${wide} 1000">${layers.map((l) => LAYERS[l](wide, name)).join('')}</svg>`);
  return page.screenshot({ omitBackground: layers[0] !== 'Bak' });
}
async function images(dir, scales, w, h, draw) {
  const list = [];
  for (const scale of scales) {
    list.push({ idiom: 'tv', filename: `${scale}x.png`, scale: `${scale}x` });
    fs.mkdirSync(path.join(out, dir), { recursive: true });
    fs.writeFileSync(path.join(out, dir, `${scale}x.png`), await draw(w * scale, h * scale));
  }
  json(dir, { images: list });
}

const ICONS = [['App Icon - App Store.imagestack', [1], 1280, 768], ['App Icon.imagestack', [1, 2], 400, 240]];
for (const [stack, scales, w, h] of ICONS) {
  const names = ['Foran', 'Midt', 'Bak']; // forreste først
  json(stack, { layers: names.map((n) => ({ filename: `${n}.imagestacklayer` })) });
  for (const n of names) {
    json(`${stack}/${n}.imagestacklayer`, {});
    await images(`${stack}/${n}.imagestacklayer/Content.imageset`, scales, w, h, (a, b) => shoot([n], a, b));
  }
}
const SHELVES = [['Top Shelf Image Wide.imageset', 2320, 720, 'top-shelf-image-wide'], ['Top Shelf Image.imageset', 1920, 720, 'top-shelf-image']];
for (const [dir, w, h] of SHELVES) await images(dir, [1, 2], w, h, (a, b) => shoot(['Bak', 'Midt', 'Foran'], a, b, true));
json('.', { assets: [
  ...ICONS.map(([filename, , w, h]) => ({ filename, idiom: 'tv', role: 'primary-app-icon', size: `${w}x${h}` })),
  ...SHELVES.map(([filename, w, h, role]) => ({ filename, idiom: 'tv', role, size: `${w}x${h}` })),
] });
if (process.argv[2]) fs.writeFileSync(process.argv[2], await shoot(['Bak', 'Midt', 'Foran'], 1280, 768)); // forhåndsvisning av alle lagene
await browser.close();
await server.close();
