// Lerretene som sammenlignes. Kjøres både i Chrome og i JavaScriptCore: run() tegner og kaller save(navn, bredde, høyde, piksler).
// De fleste er det spillet faktisk lager, tatt i det de blir laget. «regler» er det spillet er avhengig av i hjørnene.
import { gfxFor } from '../../../../src/app/gfx.js';
import { drawTrack } from '../../../../src/minimap.js';
import { VISUALS, visualForBiome } from '../../../../src/render/biome-visuals.js';
import { Props } from '../../../../src/render/propmesh.js';
import { buildRoad } from '../../../../src/render/roadmesh.js';
import { buildRoadside } from '../../../../src/render/roadside.js';
import { mulberry } from '../../../../src/render/scenery-util.js';
import { buildScenery } from '../../../../src/render/scenery.js';
import { sharedAssets } from '../../../../src/render/truckmesh.js';
import { liveryTexture } from '../../../../src/render/truckpaint.js';
import { biomeForSeed } from '../../../../src/sim/biomes.js';
import { Game } from '../../../../src/sim/game.js';
import { COLORS, SKINS } from '../../../../src/sim/looks.js';
import { TRUCKS } from '../../../../src/sim/trucks.js';
import * as THREE from 'three';

const made = [], create = document.createElement.bind(document);
document.createElement = (type) => {
  const c = create(type);
  if (type !== 'canvas') return c;
  made.push(c);
  const get = c.getContext;
  c.getContext = function (kind) { return get.call(this, kind, { willReadFrequently: true }); }; // Chrome skal også regne på prosessoren
  return c;
};

function scene() {
  Math.random = mulberry(7);
  const out = [['truck', () => sharedAssets()], ['kasse', () => new Props(new THREE.Scene())]];
  TRUCKS.forEach((t, i) => out.push([`lakk ${t.id}`, () => liveryTexture(i, COLORS[i % COLORS.length], (i % 5) + 1)]));
  SKINS.forEach((s, i) => out.push([`lakk ${s.id}`, () => liveryTexture(i % 10, COLORS[(i * 3) % COLORS.length], (i % 5) + 1, s.id)]));
  const gfx = { ...gfxFor({}, null), skyShare: 0.5, terrainCells: 60 };
  Object.keys(VISUALS).forEach((_, i) => {
    const seed = 7 + i;
    let game;
    const world = () => (game ??= (() => { const g = new Game(mulberry(seed), 1); g.newRace(seed); return g; })());
    out.push([`bane ${seed} kart`, () => drawTrack(world().track, 400)]);
    out.push([`bane ${seed} landskap`, () => buildScenery(world().track, visualForBiome(biomeForSeed(seed), seed), null, gfx)]);
    out.push([`bane ${seed} vei`, () => buildRoad(world().track, visualForBiome(biomeForSeed(seed), seed))]);
    out.push([`bane ${seed} skilt`, () => buildRoadside(world().track)]);
  });
  return out;
}

const rule = (name, draw, w = 160, h = 120) => [`regler ${name}`, () => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h, c); }];
const box = (g) => { g.fillStyle = '#2a6'; g.fillRect(20, 20, 60, 50); g.fillStyle = 'rgba(220,40,60,.5)'; g.fillRect(50, 40, 90, 60); };
const RULES = [
  rule('avrundet', (g) => { g.fillStyle = '#28f'; for (const [x, y, w, h, r] of [[5, 5, 60, 20, 40], [80, 5, 20, 60, 15], [5, 40, 50, 50, 8], [110, 10, 40, 40, 0]]) { g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); } }),
  rule('buer', (g) => {
    g.lineWidth = 3; g.strokeStyle = '#a3f'; g.fillStyle = '#fc3';
    [[0, 7, false], [0, 2, true], [1, -1, false], [3, 1, true], [0, -7, true], [-1, 4, false]].forEach(([a, b, back], i) => { const x = 27 + (i % 3) * 52, y = 30 + (i > 2 ? 58 : 0); g.beginPath(); g.moveTo(x, y); g.arc(x, y, 20, a, b, back); g.fill(); g.stroke(); });
    g.beginPath(); g.ellipse(80, 60, 70, 15, 0.4, 0.5, 5, false); g.closePath(); g.stroke();
  }),
  rule('sti blir stående', (g) => { g.beginPath(); g.moveTo(20, 20); g.lineTo(140, 30); g.lineTo(60, 100); g.closePath(); g.fillStyle = '#5bd'; g.fill(); g.fillRect(0, 0, 10, 10); g.save(); g.translate(8, 8); g.scale(0.5, 0.5); g.lineTo(20, 220); g.restore(); g.lineWidth = 6; g.lineJoin = 'round'; g.stroke(); }),
  rule('klipping', (g) => { g.save(); g.beginPath(); g.arc(70, 60, 45, 0, 7); g.clip(); box(g); g.beginPath(); g.rect(60, 0, 100, 120); g.clip(); g.fillStyle = '#fff'; g.fillRect(0, 50, 160, 10); g.restore(); g.fillStyle = '#000'; g.fillRect(0, 110, 160, 5); g.save(); g.beginPath(); g.clip(); g.fillRect(0, 0, 160, 120); g.restore(); }),
  rule('hull', (g) => { g.beginPath(); g.rect(10, 10, 140, 100); g.rect(40, 30, 60, 50); g.fillStyle = '#c52'; g.fill('evenodd'); }),
  rule('streker', (g) => { g.setLineDash([12, 5, 3]); g.lineDashOffset = 4; g.lineWidth = 5; g.beginPath(); g.moveTo(5, 10); g.lineTo(155, 10); g.stroke(); g.setLineDash([]); g.lineWidth = 12; ['butt', 'round', 'square'].forEach((c, i) => { g.lineCap = c; g.beginPath(); g.moveTo(20, 35 + i * 20); g.lineTo(70, 35 + i * 20); g.stroke(); }); ['miter', 'round', 'bevel'].forEach((j, i) => { g.lineJoin = j; g.beginPath(); g.moveTo(90, 50 + i * 28); g.lineTo(115, 32 + i * 28); g.lineTo(140, 50 + i * 28); g.stroke(); }); }),
  rule('overganger', (g) => {
    const a = g.createLinearGradient(0, 0, 160, 60); a.addColorStop(0, '#f00'); a.addColorStop(0.5, 'rgba(0,255,0,.2)'); a.addColorStop(1, '#00f'); g.fillStyle = a; g.fillRect(0, 0, 160, 50);
    const b = g.createRadialGradient(40, 85, 5, 50, 85, 32); b.addColorStop(0, '#fff'); b.addColorStop(0.6, 'rgba(255,120,0,.7)'); b.addColorStop(1, 'rgba(255,0,0,0)'); g.fillStyle = b; g.fillRect(0, 50, 100, 70);
    g.strokeStyle = a; g.lineWidth = 8; g.strokeRect(108, 62, 40, 46);
  }),
  rule('skygger', (g) => { g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 10; g.shadowOffsetX = 6; g.shadowOffsetY = 8; g.fillStyle = '#ee3'; g.save(); g.rotate(0.2); g.scale(1.5, 1.5); g.fillRect(20, 5, 30, 25); g.restore(); const a = g.createLinearGradient(90, 0, 150, 0); a.addColorStop(0, '#f0f'); a.addColorStop(1, '#0ff'); g.fillStyle = a; g.beginPath(); g.arc(115, 60, 25, 0, 7); g.fill(); g.shadowColor = 'transparent'; g.fillRect(5, 95, 40, 15); }),
  ...['source-over', 'source-atop', 'multiply', 'screen', 'lighter', 'overlay', 'destination-out', 'destination-over'].map((m) => rule(`blanding ${m}`, (g) => { box(g); g.globalCompositeOperation = m; g.globalAlpha = 0.8; g.fillStyle = '#48c'; g.fillRect(40, 10, 60, 90); })),
  rule('bilder', (g) => {
    const c = document.createElement('canvas'); c.width = 60; c.height = 40; const q = c.getContext('2d'); q.fillStyle = '#e22'; q.fillRect(0, 0, 30, 20); q.fillStyle = '#2e2'; q.fillRect(30, 0, 30, 20); q.fillStyle = 'rgba(30,30,230,.6)'; q.fillRect(0, 20, 60, 20);
    g.drawImage(c, 5, 5); g.drawImage(c, 75, 5, 30, 60); g.drawImage(c, 15, 10, 30, 20, 5, 60, 60, 40); g.globalAlpha = 0.5; g.save(); g.translate(120, 60); g.rotate(0.6); g.drawImage(c, 0, 0, 40, 30); g.restore(); g.drawImage(c, 30, 20, 60, 40, 80, 75, 30, 20); // utsnittet går utenfor bildet
  }),
  rule('piksler', (g) => {
    box(g); const d = g.getImageData(10, 10, 50, 50); g.putImageData(d, 100, 5); g.putImageData(d, 130, 90); g.putImageData(d, -20, 90); g.save(); g.translate(50, 50); g.scale(3, 3); g.putImageData(d, 60, 60); g.restore();
    const out = g.getImageData(150, 110, 30, 30); g.fillStyle = out.data[4 * 29 + 3] === 0 ? '#0a0' : '#f00'; g.fillRect(0, 0, 8, 8); // utenfor er gjennomsiktig
    const e = g.createImageData(20, 20); for (let i = 0; i < 400; i++) e.data.set([i, 255 - i / 2, 128, i / 1.6], i * 4); g.putImageData(e, 5, 60);
  }),
  rule('utsnitt av en liste', (g) => { const all = new Uint8ClampedArray(20 * 20 * 4 * 2).fill(255); for (let i = 0; i < 1600; i += 4) all.set([250, 20, 20, 255], 1600 + i); g.putImageData(new ImageData(all.subarray(1600), 20, 20), 10, 10); }),
  rule('tømming', (g) => { box(g); g.save(); g.translate(30, 30); g.rotate(0.3); g.clearRect(0, 0, 40, 30); g.restore(); }),
  rule('ny størrelse', (g, w, h, c) => { g.fillStyle = '#f00'; g.translate(50, 50); g.globalAlpha = 0.2; g.fillRect(0, 0, 80, 80); c.width = 120; g.fillRect(10, 10, 30, 30); }),
  rule('tekst', (g) => { [['400 20px system-ui, sans-serif', 'Vanlig Æøå'], ['700 20px system-ui, sans-serif', 'Halvfet Æøå'], ['900 20px system-ui, sans-serif', 'Fet Æøå 0123'], ['italic 900 20px system-ui, "Arial Black", sans-serif', 'Kursiv Æøå'], ['italic 900 20px "Avenir Next", system-ui, sans-serif', 'Avenir Next']].forEach(([f, t], i) => { g.font = f; g.fillText(t, 6, 28 + i * 28); }); }, 200, 160),
  rule('tekstens plass', (g) => {
    g.fillStyle = '#f44'; g.fillRect(150, 0, 1, 220); g.font = '900 24px system-ui, sans-serif'; g.fillStyle = '#111';
    ['alphabetic', 'middle', 'top', 'bottom'].forEach((b, i) => { g.textBaseline = b; ['left', 'center', 'right'].forEach((a, k) => { g.textAlign = a; g.fillText('Åge', 150 + (k - 1) * 70, 30 + i * 50); }); }); g.textAlign = 'center'; g.fillText('En altfor lang tekst til plassen', 150, 215, 150);
  }, 300, 230),
  rule('tekst med kant', (g) => { g.font = 'italic 900 46px system-ui, sans-serif'; g.lineJoin = 'round'; g.lineWidth = 9; g.strokeStyle = '#123'; g.fillStyle = '#fd4'; g.strokeText('GLØD', 10, 55, 120); g.fillText('GLØD', 10, 55, 120); const a = g.createLinearGradient(0, 70, 0, 110); a.addColorStop(0, '#f00'); a.addColorStop(1, '#00f'); g.fillStyle = a; g.fillText('ØL ↗', 10, 110); }, 170, 120),
];

const all = [...RULES, ...scene()];
globalThis.names = all.map(([name]) => name);
globalThis.play = (name) => {
  made.length = 0;
  all.find(([n]) => n === name)[1]();
  return made.filter((c) => c.width > 1).map((c, i) => ({ name: `${name}${i ? ` ${i}` : ''}`, w: c.width, h: c.height, data: c.getContext('2d').getImageData(0, 0, c.width, c.height).data }));
};
