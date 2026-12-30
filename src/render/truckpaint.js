// Lakkbildet til hver modell: grunnfarge fra spilleren, mønster fra modellen eller utseendet (truckskins.js), navn fra modellen, startnummer fra plassen.
import * as THREE from 'three';
import { ATLAS, REGION } from './truckparts.js';
import { TRUCKS } from '../sim/trucks.js';
import { SKIN_PAINT, brightness } from './truckskins.js';

const hex = (n) => '#' + n.toString(16).padStart(6, '0');

// Så lyse farger at hvitt oppå dem ikke kan leses.
const isPale = (c) => brightness(c.body) > 0.72;

// Flammer fra høyre mot venstre: tunger som slikker bakover fra x = x1, i lag fra ytterst til innerst.
function flames(g, x1, y0, y1, len, colors) {
  colors.forEach((color, layer) => {
    const k = 1 - layer * 0.26, n = 4, h = (y1 - y0) / n, mid = (y0 + y1) / 2;
    const Y = (y) => mid + (y - mid) * (1 - layer * 0.1);
    g.fillStyle = color;
    g.beginPath();
    g.moveTo(x1, Y(y0));
    for (let i = 0; i < n; i++) {
      const top = y0 + i * h, tip = x1 - len * k * [0.72, 1, 0.84, 0.6][i], ty = top + h * 0.35, valley = x1 - len * k * 0.3;
      g.bezierCurveTo(x1 - len * k * 0.35, Y(top - h * 0.1), tip + len * k * 0.25, Y(top + h * 0.75), tip, Y(ty));
      g.bezierCurveTo(tip + len * k * 0.3, Y(ty + h * 0.62), valley - len * k * 0.12, Y(top + h * 0.5), valley, Y(top + h));
    }
    g.lineTo(x1, Y(y1));
    g.fill();
  });
}

// Blanke skrå striper som får gull til å se ut som metall.
function shine(g) {
  for (let i = 0; i < 9; i++) {
    const x = i * 170 - 340, grad = g.createLinearGradient(x, 0, x + 120, 60);
    grad.addColorStop(0, 'rgba(255,244,190,0)'); grad.addColorStop(0.5, 'rgba(255,244,190,.75)'); grad.addColorStop(1, 'rgba(120,70,0,.35)');
    g.fillStyle = grad;
    g.beginPath();
    for (const [dx, y] of [[0, 0], [125, 0], [125 - 400, ATLAS], [-400, ATLAS]]) g.lineTo(x + dx + 200, y);
    g.fill();
  }
}

function bolt(g, x, y, s, color) {
  g.fillStyle = color;
  g.beginPath();
  for (const [px, py] of [[0, -1], [-0.55, 0.12], [-0.08, 0.12], [-0.35, 1], [0.55, -0.22], [0.1, -0.22], [0.42, -1]]) g.lineTo(x + px * s, y + py * s);
  g.fill();
}

function text(g, str, x, y, px, fill, { rot = 0, stroke = '#111', width = 0.16, max } = {}) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.font = `italic 900 ${px}px system-ui, "Arial Black", sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = px * width;
  g.strokeStyle = stroke;
  g.fillStyle = fill;
  if (width) g.strokeText(str, 0, 0, max);
  g.fillText(str, 0, 0, max);
  g.restore();
}

function roundel(g, n, x, y, r, c, rot = 0) {
  if (r < 2) return;
  g.fillStyle = '#111';
  g.beginPath(); g.arc(x, y, r * 1.08, 0, 7); g.fill();
  g.fillStyle = '#fbfbf6';
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  text(g, String(n), x - (rot ? 0 : r * 0.05), y, r * 1.55, hex(isPale(c) ? c.dark : c.body), { rot, width: 0.1 });
}

// Vifteformet mønster på nakkekragen (sett forfra og bakfra): stråler og øyeflekker i aksentfargen.
function frill(g, c) {
  for (let i = 0; i < 7; i++) {
    const a = Math.PI + 0.2 + (i / 6) * (Math.PI - 0.4), x = 180 + Math.cos(a) * 118, y = 142 + Math.sin(a) * 82;
    g.fillStyle = hex(c.dark);
    g.beginPath(); g.ellipse(x, y, 19, 13, a, 0, 7); g.fill();
    g.fillStyle = hex(c.accent);
    g.beginPath(); g.ellipse(x, y, 11, 7, a, 0, 7); g.fill();
  }
}

// Fyller fra y0 til y1 med taggete kant, som pels. h: høyden på taggene, step: bredden (negativ = taggene står oppover).
function tagger(g, w, y0, y1, h, color, step) {
  const n = Math.ceil(w / Math.abs(step)), dir = Math.sign(step);
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(0, y0);
  for (let i = 0; i < n; i++) { g.lineTo((i * w) / n, y1); g.lineTo(((i + 0.3) * w) / n, y1 + dir * h * (0.6 + 0.4 * ((i * 3) % 4) / 3)); }
  g.lineTo(w, y1); g.lineTo(w, y0);
  g.fill();
}

function waterline(g, w, y, c) {
  g.fillStyle = hex(c.dark); g.fillRect(0, y, w, 280 - y);
  g.fillStyle = '#f6f4ec'; g.fillRect(0, y, w, 7);
}

// Snø som synes på grunnfargen: hvit, men isblå på hvite trucker.
const frost = (c) => (c.id === 'hvit' ? '#a9dcf7' : '#f6f9ff');

// Snøkant langs høyden y med istapper i ulik lengde.
function icicles(g, w, y) {
  g.beginPath();
  g.moveTo(0, y);
  for (let i = 0; i * 26 < w; i++) { const x = i * 26, len = 16 + ((i * 7) % 5) * 7; g.quadraticCurveTo(x + 9, y + 12, x + 13, y + len); g.quadraticCurveTo(x + 17, y + 12, x + 26, y + 9); }
  g.lineTo(w, y);
  g.fill();
}

// Skjell i forskjøvne rader, med mørk kant og litt lys øverst.
function scales(g, w, h, c) {
  g.lineWidth = 3;
  for (let j = 0; j * 17 < h; j++) for (let x = (j % 2) * 15; x < w + 15; x += 30) {
    g.strokeStyle = hex(c.dark);
    g.beginPath(); g.arc(x, j * 17, 15, 0.25, Math.PI - 0.25); g.stroke();
  }
}

// Mønsteret per spiller. side: 640×280 sett fra høyre side (snuten til høyre), top: 640×360 med snuten til høyre.
// hull: høyden der skroget begynner under seilet, så mønstrene også dekker baug og hekk.
// number/roof: startnummer på siden og taket (x, y, radius), name: navnet bak (y, størrelse, største bredde).
const PAINT = [
  {
    side(g) { flames(g, 640, 118, 232, 430, ['#ff8a12', '#ffc21a', '#fff0a0']); },
    top(g) { flames(g, 640, 40, 180, 330, ['#ff8a12', '#ffc21a', '#fff0a0']); g.save(); g.translate(0, 360); g.scale(1, -1); flames(g, 640, 40, 180, 330, ['#ff8a12', '#ffc21a', '#fff0a0']); g.restore(); },
    number: [320, 176, 37], roof: [292, 180, 40], name: [155, 50, 190], label: [122, 142, 32, 160],
  },
  {
    side(g) {
      g.fillStyle = '#f5f8ff'; g.fillRect(0, 196, 640, 16);
      g.fillStyle = '#0f2f66'; g.fillRect(0, 214, 640, 40);
      for (const [x, s] of [[455, 46], [535, 38], [606, 30]]) bolt(g, x, 172, s, '#ffe23a');
    },
    top(g) { g.fillStyle = '#f5f8ff'; g.fillRect(0, 118, 640, 40); g.fillRect(0, 202, 640, 40); },
    number: [320, 212, 30], roof: [255, 180, 46], name: [214, 36, 200], label: [320, 160, 28, 116],
  },
  {
    side(g) {
      g.fillStyle = '#101a10';
      for (let i = 0; i < 9; i++) { // klør
        const x = 40 + i * 70;
        g.beginPath(); g.moveTo(x, 110); g.quadraticCurveTo(x + 34, 190, x - 14, 270); g.quadraticCurveTo(x + 6, 190, x - 16, 110); g.fill();
      }
      g.fillStyle = '#d8ff3a'; g.fillRect(0, 238, 640, 9);
    },
    top(g) {
      g.fillStyle = '#101a10';
      for (let i = 0; i < 10; i++) { const x = 30 + i * 66; g.beginPath(); g.moveTo(x, 0); g.quadraticCurveTo(x + 50, 180, x, 360); g.quadraticCurveTo(x + 14, 180, x - 26, 0); g.fill(); }
    },
    number: [320, 200, 24], roof: [286, 180, 50], name: [184, 36, 120], label: [98, 167, 26, 130],
  },
  {
    side(g) {
      g.fillStyle = '#17171b';
      g.beginPath(); g.moveTo(0, 158); g.lineTo(640, 178); g.lineTo(640, 200); g.lineTo(0, 200); g.fill();
      for (let i = 0; i < 40; i++) for (let k = 0; k < 2; k++) if ((i + k) % 2) g.fillRect(i * 16, 214 + k * 14, 16, 14);
    },
    top(g) { g.fillStyle = '#17171b'; g.fillRect(0, 112, 640, 50); g.fillRect(0, 198, 640, 50); g.fillRect(0, 100, 640, 5); g.fillRect(0, 255, 640, 5); },
    number: [320, 212, 28], roof: [236, 180, 44], name: [207, 34, 190], label: [320, 167, 22, 72],
  },
  {
    side(g) {
      [['#2be0e8', 0], ['#ff5fc4', 20], ['#ffe23a', 40]].forEach(([c, d]) => {
        g.strokeStyle = c; g.lineWidth = 15;
        g.beginPath(); g.moveTo(-10, 84 + d); g.bezierCurveTo(230, 90 + d, 260, 210 + d * 0.8, 650, 184 + d * 0.8); g.stroke();
      });
    },
    top(g) {
      [['#2be0e8', 40], ['#ff5fc4', 62], ['#ffe23a', 84]].forEach(([c, d]) => { g.fillStyle = c; g.fillRect(0, d, 640, 14); g.fillRect(0, 346 - d, 640, 14); });
    },
    number: [262, 86, 38], roof: [270, 180, 56], name: [168, 40, 190], label: [165, 151, 25, 190],
  },
  { // Glefs: hvit buk, tigerstriper og gjeller
    side(g, c) {
      g.fillStyle = hex(c.dark);
      for (let i = 0; i < 6; i++) { const x = 60 + i * 62; g.beginPath(); g.moveTo(x, 60); g.quadraticCurveTo(x + 22, 130, x - 6, 176); g.quadraticCurveTo(x + 4, 120, x - 26, 60); g.fill(); }
      g.fillStyle = '#f6f4ec';
      g.beginPath(); g.moveTo(0, 172); g.bezierCurveTo(160, 176, 250, 216, 360, 214); g.bezierCurveTo(470, 210, 500, 152, 640, 160); g.lineTo(640, 280); g.lineTo(0, 280); g.fill();
      g.strokeStyle = '#111'; g.lineWidth = 6; g.lineCap = 'round';
      for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(452 + i * 14, 112 + i * 3); g.quadraticCurveTo(438 + i * 14, 134, 450 + i * 14, 158); g.stroke(); }
    },
    top(g, c) { g.fillStyle = hex(c.dark); for (let i = 0; i < 6; i++) { const x = 34 + i * 62; g.beginPath(); g.moveTo(x, 40); g.lineTo(x + 26, 180); g.lineTo(x, 320); g.lineTo(x + 10, 180); g.fill(); } },
    seams: false, number: [320, 192, 27], roof: [122, 180, 27], name: [198, 34, 130], label: [190, 158, 26, 120],
  },
  { // Berserk: bordganger og hvit stripe under skjoldene
    side(g, c) {
      g.fillStyle = hex(c.dark);
      for (const y of [150, 176, 202, 228]) g.fillRect(0, y, 640, 5);
    },
    top() {},
    fan(g, c, number) { // seilet
      for (let i = 0; i < 7; i++) { g.fillStyle = i % 2 ? '#f3ecd9' : hex(c.body); g.fillRect(58 + i * 34.9, 0, 35, 112); }
      roundel(g, number, 180, 34, 27, c);
      text(g, 'BERSERK', 180, 84, 38, '#fff', { max: 210, stroke: hex(c.dark), width: 0.3 });
    },
    hull: 114, seams: false, number: [320, 222, 26], roof: [140, 180, 30], name: [198, 34, 130],
  },
  { // Sirene: hvitt belte, gul-rød refleks og sperrebånd bak
    side(g, c) {
      g.fillStyle = '#f8f8f4'; g.fillRect(0, 128, 640, 32);
      g.fillStyle = hex(c.accent); g.fillRect(0, 164, 640, 8);
    },
    top(g) { g.fillStyle = '#f8f8f4'; g.fillRect(560, 40, 60, 280); },
    rear(g, c) {
      g.fillStyle = hex(c.accent); g.fillRect(0, 130, 360, 130);
      g.fillStyle = '#17171b';
      for (let i = -3; i < 12; i++) { const x = 180 + (i - 4) * 44; g.beginPath(); g.moveTo(x, 130); g.lineTo(x + 22, 130); g.lineTo(x - 48, 260); g.lineTo(x - 70, 260); g.fill(); }
    },
    number: [320, 176, 1], roof: [460, 180, 34], name: [168, 34, 180], label: [140, 145, 28, 190],
  },
  { // Tøffe: staffering langs kjelen, førerhuset og skjørtet
    side(g, c) {
      g.strokeStyle = hex(c.accent); g.lineWidth = 5;
      for (const [x, y, w, h] of [[112, 52, 104, 90], [262, 176, 116, 70]]) g.strokeRect(x, y, w, h);
      g.fillStyle = hex(c.accent); g.fillRect(0, 162, 640, 5);
    },
    top(g, c) { g.fillStyle = hex(c.dark); g.fillRect(64, 0, 188, 360); g.fillStyle = hex(c.accent); g.fillRect(64, 52, 188, 7); g.fillRect(64, 301, 188, 7); }, // taket på førerhuset
    seams: false, number: [163, 126, 1], roof: [160, 180, 44], name: [139, 32, 200], label: [396, 128, 34, 78],
  },
  { // Trehorn: flekker over ryggen, lys buk og mønster på kragen
    side(g, c) {
      g.fillStyle = hex(c.dark);
      for (let i = 0; i < 16; i++) { g.beginPath(); g.ellipse(40 + i * 33, 112 + ((i * 37) % 40), 15 - (i % 3) * 3, 10 - (i % 2) * 3, i, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(255,246,214,.75)';
      g.beginPath(); g.moveTo(0, 196); g.quadraticCurveTo(320, 236, 640, 196); g.lineTo(640, 280); g.lineTo(0, 280); g.fill();
    },
    top(g, c) { g.fillStyle = hex(c.dark); for (let i = 0; i < 16; i++) { g.beginPath(); g.ellipse(30 + i * 38, 180 + (i % 2 ? 70 : -70), 20, 14, i, 0, 7); g.fill(); } },
    fan(g, c) { frill(g, c); },
    seams: false, number: [320, 196, 27], roof: [250, 180, 40], name: [198, 34, 130], label: [186, 154, 27, 140],
  },
  { // Makrellen: mørk bunn under hvit vannlinje, og grått dekk foran styrhuset
    side(g, c) { waterline(g, 640, 212, c); },
    top(g) { g.fillStyle = '#8d989c'; g.fillRect(508, 0, 132, 360); },
    rear(g, c) { waterline(g, 360, 180, c); },
    seams: false, number: [492, 127, 20], roof: [404, 180, 42], name: [148, 40, 200], label: [138, 147, 23, 146],
  },
  { // Geviret: tykk pels nedover ryggen og lys buk, med taggete kant
    side(g, c) {
      tagger(g, 640, 0, 132, 26, hex(c.dark), 24);
      tagger(g, 640, 280, 226, 20, '#f0dcc0', -20);
    },
    top(g, c) { g.save(); g.translate(0, 180); for (const s of [1, -1]) { g.scale(1, s); tagger(g, 640, 0, 34, 24, hex(c.dark), 20); } g.restore(); },
    seams: false, number: [320, 192, 27], roof: [246, 180, 40], name: [198, 34, 130],
  },
  { // Klypa: prikker på skallet og lys underside
    side(g) { g.fillStyle = '#ffe9cf'; g.fillRect(0, 153, 640, 127); },
    top(g, c) {
      g.fillStyle = hex(c.dark);
      for (let i = 0; i < 46; i++) { g.beginPath(); g.arc(12 + i * 12, 10 + ((i * 0.618) % 1) * 340, 6 + ((i * 0.38) % 1) * 11, 0, 7); g.fill(); }
    },
    seams: false, number: [320, 205, 28], roof: [212, 180, 42], name: [198, 34, 130],
  },
  { // Brodden: mørk underside, og pansring med to rader flekker
    side(g, c) { g.fillStyle = hex(c.dark); g.fillRect(0, 156, 640, 124); },
    top(g, c) {
      for (const [x, r] of [[78, 15], [148, 19], [214, 22], [280, 22], [420, 22], [516, 18]]) for (const s of [1, -1]) {
        g.fillStyle = hex(c.dark); g.beginPath(); g.ellipse(x, 180 + s * r * 3.6, r * 0.8, r * 1.5, 0, 0, 7); g.fill();
        g.fillStyle = hex(c.accent); g.beginPath(); g.ellipse(x, 180 + s * r * 3.6, r * 0.4, r * 0.95, 0, 0, 7); g.fill();
      }
    },
    rear(g, c) { g.fillStyle = hex(c.dark); g.fillRect(0, 156, 360, 124); },
    seams: false, number: [320, 192, 1], roof: [352, 180, 40], name: [198, 34, 130],
  },
  { // Fresen: snø som ligger på kantene og drypper ned som istapper
    side(g, c) { g.fillStyle = frost(c); icicles(g, 640, 139); },
    top(g, c) {
      g.fillStyle = frost(c);
      for (const s of [0, 1]) for (let i = 0; i < 11; i++) { g.beginPath(); g.ellipse(20 + i * 62, s * 360, 44, 46 + ((i * 17) % 22), 0, 0, 7); g.fill(); }
    },
    seams: false, number: [320, 208, 25], roof: [288, 180, 34], name: [180, 38, 180],
  },
  { // Trommelen: hvitt belte på førerhuset, og navnet på sidekassa
    side(g, c) {
      g.fillStyle = '#f8f8f4'; g.fillRect(382, 146, 258, 13);
      g.fillStyle = hex(c.accent); g.fillRect(382, 162, 258, 5);
    },
    top() {},
    seams: false, number: [288, 204, 23], roof: [494, 180, 36], name: [198, 34, 150], label: [357, 204, 19, 86],
  },
  { // Ildtunga: skjell
    side(g, c) { scales(g, 640, 280, c); },
    top(g, c) { scales(g, 640, 360, c); },
    seams: false, number: [350, 198, 25], roof: [178, 180, 1], name: [198, 34, 150],
  },
  { // Tallerkenen: stråler ut fra kuppelen
    side() {},
    top(g, c) {
      g.save(); g.translate(320, 180); g.scale(1, 0.58);
      g.fillStyle = hex(c.dark);
      for (let i = 0; i < 16; i++) { const a = ((i + 0.5) / 16) * Math.PI * 2; g.beginPath(); g.arc(0, 0, 262, a - 0.09, a + 0.09); g.lineTo(0, 0); g.fill(); }
      g.strokeStyle = '#fbfaf4'; g.lineWidth = 9; g.beginPath(); g.arc(0, 0, 205, 0, 7); g.stroke();
      g.restore();
    },
    seams: false, number: [320, 192, 1], roof: [92, 180, 36], name: [196, 34, 178],
  },
];

// number: startnummeret (plassen + 1). skin: valgt mønster (truckskins.js), ellers truckens eget.
export function liveryTexture(model, c, number, skin = null) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const g = canvas.getContext('2d');
  g.fillStyle = hex(c.body);
  g.fillRect(0, 0, ATLAS, ATLAS);
  if (c.id === 'gull') shine(g);
  g.fillStyle = '#fff';
  g.fillRect(900, 900, 124, 124); // hvit flekk for alle deler uten lakk
  const p = { ...PAINT[model], ...SKIN_PAINT[skin] };
  const view = (name, draw) => {
    const [x, y, w, h] = REGION[name];
    g.save();
    g.beginPath(); g.rect(x, y, w, h); g.clip();
    g.translate(x, y);
    draw(w, h);
    g.restore();
  };
  // Mørkere nederst: støv og skygge langs terskelen.
  const grime = (w) => {
    const grad = g.createLinearGradient(0, 170, 0, 260);
    grad.addColorStop(0, 'rgba(40,25,15,0)'); grad.addColorStop(1, 'rgba(40,25,15,.4)');
    g.fillStyle = grad; g.fillRect(0, 170, w, 110);
  };
  // Dør- og panelskjøter
  const seams = () => {
    g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 2.5;
    for (const x of [235, 395]) { g.beginPath(); g.moveTo(x, 135); g.lineTo(x, 270); g.stroke(); }
  };
  // Mønsteret på bakenden fra høyden y og ned, og på baugen til dem som har en (hull).
  const below = (w, y = 280) => {
    g.save();
    g.beginPath(); g.rect(0, y, w, 280 - y); g.clip();
    p.side(g, c);
    g.restore();
  };
  const name = TRUCKS[model].name.toUpperCase(), pale = isPale(c);
  const label = (x) => { if (p.label) text(g, name, x, p.label[1], p.label[2], pale ? hex(c.dark) : '#fff', { max: p.label[3], stroke: pale ? '#fff' : hex(c.dark), width: 0.3 }); };
  view('right', (w) => { p.side(g, c); if (p.seams !== false) seams(); grime(w); roundel(g, number, p.number[0], p.number[1], p.number[2], c); label(p.label?.[0]); });
  view('left', (w) => {
    g.save(); g.translate(w, 0); g.scale(-1, 1); p.side(g, c); if (p.seams !== false) seams(); grime(w); g.restore();
    roundel(g, number, w - p.number[0], p.number[1], p.number[2], c);
    label(w - p.label?.[0]);
  });
  view('top', () => {
    p.top(g, c);
    // Sett bakfra er fremover opp, så tallet dreies en kvart omgang.
    roundel(g, number, p.roof[0], p.roof[1], p.roof[2], c, Math.PI / 2);
  });
  view('rear', (w) => {
    const [y, size, max] = p.name;
    if (skin && !p.rear) below(w, p.fan ? p.hull : 0);
    p.rear?.(g, c);
    p.fan?.(g, c, number);
    g.fillStyle = hex(c.dark); g.fillRect(0, y - size * 0.72, w, size * 1.44);
    text(g, name, w / 2, y, size, '#fff', { max });
  });
  view('front', (w) => {
    if (skin) below(w, p.hull);
    p.fan?.(g, c, number);
    if (model === 0 && !skin) { g.fillStyle = '#ff8a12'; g.fillRect(0, 0, w, 280); } });
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
