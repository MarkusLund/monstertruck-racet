// Mønstrene man kan kjøpe eller vinne til trucken. Et mønster erstatter side og top i PAINT (truckpaint.js) på alle modellene;
// navn, startnummer, seil og nakkekrage tegnes oppå som før. side: 640×280 sett fra høyre side (snuten til høyre), top: 640×360
// med snuten til høyre. Flatene har samme x, så striper og felter møtes over kanten.
// Grunnfargen skal alltid vinne: et mønster dekker høyst 45 prosent av lakken (se tests/utseende.spec.js).
import { mulberry } from '../sim/game.js';

const WHITE = 0xfbfaf4, NIGHT = 0x14151a;
const css = (n) => '#' + n.toString(16).padStart(6, '0');
const mix = (a, b, k) => [16, 8, 0].reduce((n, s) => n | (Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s), 0);
// Hvor lys fargen ser ut (0..1).
export const brightness = (n) => (0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255;

// Fargene mønstrene bruker, valgt så de synes godt på grunnfargen: ink = mørk (på mørke trucker aksentfargen), paper = lys
// (på hvite trucker aksentfargen).
const ink = (c) => css(brightness(c.body) < 0.25 ? c.accent : mix(c.dark, NIGHT, 0.7));
const paper = (c) => css(brightness(c.body) > 0.8 ? c.accent : WHITE);

// Bølger som velter framover, med skum på toppen og dyp sjø under (uten sea: bare skumstripa).
function wave(g, y, h, P, x0, foam, width, sea) {
  g.beginPath();
  g.moveTo(x0 - P, 400);
  g.lineTo(x0 - P, y);
  for (let x = x0 - P; x < 640 + P; x += P) {
    g.bezierCurveTo(x + P * 0.42, y + h * 0.1, x + P * 0.5, y - h, x + P * 0.94, y - h * 0.82);
    g.bezierCurveTo(x + P * 0.74, y - h * 0.7, x + P * 0.72, y - h * 0.02, x + P, y);
  }
  g.lineTo(640 + P * 2, 400);
  if (sea) { g.fillStyle = sea; g.fill(); }
  g.strokeStyle = foam;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.stroke();
}

function heart(g, x, y, r, rot, fill, edge) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.beginPath();
  g.moveTo(0, r);
  g.bezierCurveTo(-r * 1.5, -r * 0.05, -r * 0.95, -r * 1.15, 0, -r * 0.38);
  g.bezierCurveTo(r * 0.95, -r * 1.15, r * 1.5, -r * 0.05, 0, r);
  g.closePath();
  g.fillStyle = fill;
  g.strokeStyle = edge;
  g.lineWidth = r * 0.28;
  g.lineJoin = 'round';
  g.stroke();
  g.fill();
  g.restore();
}

// Sikksakk-lyn fra høyre mot venstre: tykt ved snuten og spisst bak.
function zigzag(g, y, amp, thick, fill, edge) {
  const xs = [660, 545, 560, 415, 430, 280, 296, 150, 164, 18], n = xs.length;
  const line = (side) => xs.map((x, i) => [x, y + (i % 2 ? amp : -amp) * (1 - i * 0.04) + side * thick * (1 - i / (n - 1))]);
  g.beginPath();
  for (const [x, yy] of [...line(-1), ...line(1).reverse()]) g.lineTo(x, yy);
  g.closePath();
  g.lineJoin = 'miter';
  g.strokeStyle = edge;
  g.lineWidth = 12;
  g.stroke();
  g.fillStyle = fill;
  g.fill();
}

// Tigerstriper: spisse, bølgete tunger fra y0 mot y1.
function claws(g, xs, y0, y1, w, fill) {
  g.fillStyle = fill;
  xs.forEach((x, i) => {
    const tip = y0 + (y1 - y0) * [1, 0.68, 0.88][i % 3], mid = (y0 + tip) / 2, lean = i % 2 ? 10 : -8;
    g.beginPath();
    g.moveTo(x - w, y0);
    g.bezierCurveTo(x - w * 0.3 + lean, mid, x - w * 0.9 - lean, mid, x + lean, tip);
    g.bezierCurveTo(x + w * 0.9 - lean, mid, x + w * 0.9 + lean, mid, x + w, y0);
    g.fill();
  });
}

const STRIPES = Array.from({ length: 11 }, (_, i) => 26 + i * 59);

// Kamuflasje: avrundede flekker satt sammen av noen sirkler hver, spredt jevnt med litt slinger.
function blobs(g, w, h, seed, colors) {
  const rand = mulberry(seed), S = 82;
  let n = 0;
  for (let y = 24; y < h + 30; y += 58) for (let x = (n % 2) * 41; x < w + 40; x += S, n++) {
    const cx = x + (rand() - 0.5) * 30, cy = y + (rand() - 0.5) * 22, a = (rand() - 0.5) * 1.2;
    g.fillStyle = colors[n % colors.length];
    for (let k = -1; k <= 1; k++) {
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * k * 17, cy + Math.sin(a) * k * 17 + (rand() - 0.5) * 14, 15 + rand() * 6, 11 + rand() * 5, a, 0, 7);
      g.fill();
    }
  }
}

function dots(g, w, h, y0, r, fill, edge) {
  g.fillStyle = fill;
  g.strokeStyle = edge;
  g.lineWidth = 4;
  for (let j = 0, y = y0; y < h + r; j++, y += 50) for (let x = j % 2 ? 32 : 0; x < w + r; x += 64) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke(); }
}

// Ruter som blir mindre framover, som om de blåser av i fart.
function checks(g, y0, rows, fill) {
  const S = 34;
  g.fillStyle = fill;
  for (let i = 0; i < 19; i++) for (let j = 0; j < rows; j++) if ((i + j) % 2) {
    const s = S * Math.min(1, 1.2 - i / 26);
    g.fillRect(i * S + (S - s) / 2, y0 + j * S + (S - s) / 2, s, s);
  }
}

// Lynene (gule, men hvite på gule trucker), sjøen under bølgene og flekkene i kamuflasjen.
const bright = (c) => css(['gul', 'lime', 'gull'].includes(c.id) ? WHITE : 0xffe23a);
const sea = (c) => css(['hvit', 'svart'].includes(c.id) ? 0x1d62c4 : c.dark);
// Lys og mørk sand. På gule trucker må den lyse være kritthvit for å synes.
const sand = (c) => (['gul', 'gull', 'oransje'].includes(c.id) ? [css(0xfff0cc), css(0x8a4a1c)] : [css(0xf6cd7c), css(0xa8602a)]);
const camo = (c) => [css(mix(c.dark, NIGHT, 0.6)), css(c.id === 'svart' ? 0x6d7686 : c.dark), css(mix(c.body, c.id === 'hvit' ? c.dark : WHITE, 0.55))];

function hearts(g, c, list) {
  const red = '#ff2f6d', pale = css(brightness(c.body) > 0.8 ? 0xff8fb4 : WHITE);
  list.forEach(([x, y, r], i) => heart(g, x, y, r, (i % 3 - 1) * 0.22, i % 2 ? pale : red, i % 2 ? css(mix(c.dark, NIGHT, 0.3)) : css(WHITE)));
}

// Lukket figur med mørk kant, tegnet rundt (x, y) i størrelsen r. draw lager stien i en rute der 1 er kanten.
function figure(g, x, y, r, rot, fill, edge, width, draw) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.scale(r, r);
  g.beginPath();
  draw();
  g.closePath();
  g.restore();
  g.lineJoin = 'round';
  g.strokeStyle = edge;
  g.lineWidth = width;
  g.stroke();
  g.fillStyle = fill;
  g.fill();
}

// Lønneblad med fem fliker og stilk, og runde blader innimellom.
const MAPLE = [[0, -1], [0.2, -0.56], [0.42, -0.66], [0.4, -0.28], [0.95, -0.42], [0.8, -0.08], [1, 0.12], [0.5, 0.34], [0.56, 0.56], [0.1, 0.46]];
function leaf(g, x, y, r, rot, fill, edge, round) {
  g.lineCap = 'round';
  g.strokeStyle = edge;
  g.lineWidth = r * 0.17;
  g.beginPath();
  g.moveTo(x, y);
  g.lineTo(x - Math.sin(rot) * r * 1.15, y + Math.cos(rot) * r * 1.15);
  g.stroke();
  figure(g, x, y, r, rot, fill, edge, r * 0.18, () => {
    if (round) { g.moveTo(0, -1); g.bezierCurveTo(0.85, -0.4, 0.75, 0.45, 0, 0.8); g.bezierCurveTo(-0.75, 0.45, -0.85, -0.4, 0, -1); return; }
    for (const [px, py] of MAPLE) g.lineTo(px, py);
    for (const [px, py] of [...MAPLE].reverse()) g.lineTo(-px, py);
  });
  g.lineWidth = r * 0.09;
  g.beginPath();
  g.moveTo(x + Math.sin(rot) * r * 0.55, y - Math.cos(rot) * r * 0.55);
  g.lineTo(x - Math.sin(rot) * r * 0.5, y + Math.cos(rot) * r * 0.5);
  g.stroke();
}

// Høstfargene, uten dem som blir borte i grunnfargen.
const AUTUMN = { rod: [0xffc21a, 0xff8a14, 0xfff0b8], oransje: [0xffd640, 0xc22812, 0xfff0b8], gul: [0xd8381a, 0xf26a10, 0x8f2a12], gull: [0xd8381a, 0xff7a14, 0x8f2a12] };
function leaves(g, c, list) {
  const colors = AUTUMN[c.id] ?? [0xff8a14, 0xffc21a, 0xd8381a];
  list.forEach(([x, y, r], i) => leaf(g, x, y, r * 0.88, i * 2.3 + 0.4, css(colors[i % 3]), css(mix(c.dark, NIGHT, 0.75)), i % 3 === 2));
}

// Palme: buet stamme og sju blader som henger. lean: hvor langt den heller framover.
function palm(g, x, y, h, lean, fill) {
  const tx = x + lean, ty = y - h, r = h * 0.44;
  g.fillStyle = fill;
  g.beginPath();
  g.moveTo(x - h * 0.07, y);
  g.quadraticCurveTo(x - h * 0.02, y - h * 0.55, tx - h * 0.025, ty);
  g.lineTo(tx + h * 0.025, ty);
  g.quadraticCurveTo(x + h * 0.1, y - h * 0.5, x + h * 0.07, y);
  g.fill();
  for (const [a, k] of [[-2.95, 1], [-2.35, 0.95], [-1.75, 0.8], [-1.2, 0.85], [-0.65, 0.98], [-0.1, 1]]) {
    const ex = tx + Math.cos(a) * r * k, ey = ty + Math.sin(a) * r * k * 0.62 + r * 0.42, mx = tx + Math.cos(a) * r * 0.6, my = ty + Math.sin(a) * r * 0.75;
    g.beginPath();
    g.moveTo(tx, ty + h * 0.03);
    g.quadraticCurveTo(mx, my - h * 0.09, ex, ey);
    g.quadraticCurveTo(mx, my + h * 0.09, tx, ty + h * 0.03);
    g.fill();
  }
  for (const s of [-1, 1]) { g.beginPath(); g.arc(tx + s * h * 0.045, ty + h * 0.06, h * 0.045, 0, 7); g.fill(); }
}

// Sola over palmene og dynene, gul eller hvit der gult ikke synes.
function sun(g, x, y, r, c) {
  g.fillStyle = bright(c);
  g.beginPath();
  g.arc(x, y, r, 0, 7);
  g.fill();
}

// Dyner med skarp egg: lys side mot sola og mørk side bak. Hver rad er [y, høyde, bredde, forskyvning], og vinden har laget riper der grunnfargen synes.
function dunes(g, c, rows) {
  const [light, dark] = sand(c);
  for (const [y, h, P, x0] of rows) {
    for (let x = x0 - P; x < 640 + P; x += P) {
      g.beginPath();
      g.moveTo(x - P * 0.1, y);
      g.bezierCurveTo(x + P * 0.25, y - h * 0.1, x + P * 0.42, y - h * 0.55, x + P * 0.62, y - h);
      g.bezierCurveTo(x + P * 0.8, y - h * 0.5, x + P * 0.92, y - h * 0.12, x + P * 1.1, y);
      g.fillStyle = light;
      g.fill();
      g.strokeStyle = css(c.body);
      g.lineWidth = h * 0.1;
      for (const k of [0.3, 0.6]) {
        g.beginPath();
        g.moveTo(x + P * 0.1, y - h * 0.02);
        g.bezierCurveTo(x + P * 0.3, y - h * 0.1 * k, x + P * 0.46, y - h * 0.5 * k, x + P * 0.68, y - h * k);
        g.stroke();
      }
      g.beginPath();
      g.moveTo(x + P * 0.62, y - h);
      g.bezierCurveTo(x + P * 0.8, y - h * 0.5, x + P * 0.92, y - h * 0.12, x + P * 1.1, y + 2);
      g.lineTo(x + P * 0.42, y + h * 0.35);
      g.bezierCurveTo(x + P * 0.66, y - h * 0.12, x + P * 0.5, y - h * 0.45, x + P * 0.62, y - h);
      g.fillStyle = dark;
      g.fill();
    }
  }
}

// Snøkrystall med seks armer og to par grener på hver.
function crystal(g, x, y, r, rot, color, edge) {
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  for (let k = 0; k < 6; k++) {
    const at = (d, s = 0) => [Math.cos((k * Math.PI) / 3) * d - Math.sin((k * Math.PI) / 3) * s, Math.sin((k * Math.PI) / 3) * d + Math.cos((k * Math.PI) / 3) * s];
    g.moveTo(0, 0);
    g.lineTo(...at(r));
    for (const [d, s] of [[0.36, 0.26], [0.66, 0.24]]) { g.moveTo(...at((d + s) * r, s * r)); g.lineTo(...at(d * r)); g.lineTo(...at((d + s) * r, -s * r)); }
  }
  for (const [color2, w] of [[edge, 0.25], [color, 0.14]]) { g.strokeStyle = color2; g.lineWidth = r * w; g.stroke(); }
  g.restore();
}

const frost = (c) => css(['hvit', 'turkis'].includes(c.id) ? 0x1d62c4 : WHITE);
const chill = (c) => css(c.id === 'hvit' ? 0xbfe4ff : mix(c.dark, 0x0c2a55, 0.55));
const crystals = (g, c, list) => list.forEach(([x, y, r], i) => crystal(g, x, y, r * 0.92, i * 0.7, frost(c), chill(c)));

// Taklinja i en by som neonrør: mørk kant, farge og hvit kjerne, med ny farge for hvert hus. [x, høyde] er der et hus begynner.
const ROOFS = [[-20, 40], [22, 116], [84, 62], [128, 150], [186, 84], [240, 28], [290, 104], [350, 58], [396, 138], [456, 78], [506, 160], [566, 96], [620, 40], [680, 40]];
const TUBE = [[25, () => 0x140a2e], [12, (i) => [0xff2fa0, 0x22e6ff][i % 2]], [4, () => WHITE]];
function skyline(g, y, k) {
  g.lineJoin = 'round';
  g.lineCap = 'butt';
  for (const [w, color] of TUBE) ROOFS.slice(0, -1).forEach(([x, h], i) => {
    const [x1, h1] = ROOFS[i + 1];
    g.strokeStyle = css(color(i));
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x - w / 2, y - h * k);
    g.lineTo(x1, y - h * k);
    g.lineTo(x1, y - h1 * k + (h1 > h ? -w : w) / 2);
    g.stroke();
  });
}

// Sprekker i et nett av plater, som størknet lava: mørk kant og glødende bunn, bredest der sprekkene møtes.
function cracks(g, w, h, seed, c) {
  const rand = mulberry(seed), S = 104, cols = Math.ceil(w / S) + 2, rows = Math.ceil(h / S) + 2;
  const at = Array.from({ length: cols * rows }, (_, i) => { const x = i % cols, y = Math.floor(i / cols); return [(x - 0.5 + (y % 2) * 0.5 + (rand() - 0.5) * 0.55) * S, (y - 0.5 + (rand() - 0.5) * 0.6) * S]; });
  const lines = [];
  at.forEach((p, i) => {
    const x = i % cols, y = Math.floor(i / cols);
    if (x + 1 < cols) lines.push([p, at[i + 1]]);
    const down = i + cols + (y % 2 && x + 1 < cols ? 1 : 0);
    if (y + 1 < rows && x % 2 === 0) lines.push([p, at[down]]);
  });
  // Knekken midt på gjør at det ligner en sprekk og ikke et garn.
  const bent = lines.map(([a, b]) => { const k = 0.35 + rand() * 0.3, s = (rand() - 0.5) * 0.4; return [a, [a[0] + (b[0] - a[0]) * k - (b[1] - a[1]) * s, a[1] + (b[1] - a[1]) * k + (b[0] - a[0]) * s], b]; });
  const hot = ['rod', 'oransje'].includes(c.id) ? [0xffd21a, 0xfffbe0] : [0xff5a10, 0xffe04a];
  for (const [width, color] of [[21, 0x1a0c0a], [11, hot[0]], [4, hot[1]]]) {
    g.fillStyle = css(color);
    for (const [a, m, b] of bent) {
      for (const [p, q, wp, wq] of [[a, m, 1.15, 0.6], [m, b, 0.6, 1.15]]) {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, nx = (-(q[1] - p[1]) / d) * width * 0.5, ny = ((q[0] - p[0]) / d) * width * 0.5;
        g.beginPath();
        g.moveTo(p[0] + nx * wp, p[1] + ny * wp);
        g.lineTo(q[0] + nx * wq, q[1] + ny * wq);
        g.lineTo(q[0] - nx * wq, q[1] - ny * wq);
        g.lineTo(p[0] - nx * wp, p[1] - ny * wp);
        g.fill();
      }
      g.beginPath();
      g.arc(...m, width * 0.3, 0, 7);
      g.arc(...a, width * 0.57, 0, 7);
      g.fill();
    }
  }
}

function star5(g, x, y, r, rot, fill, edge) {
  figure(g, x, y, r, rot, fill, edge, r * 0.3, () => { for (let k = 0; k < 10; k++) { const a = (k * Math.PI) / 5, d = k % 2 ? 0.47 : 1; g.lineTo(Math.sin(a) * d, -Math.cos(a) * d); } });
}

// Stjerner i to farger, en planet med ring og en komet. space: [planet, komet, stjerner].
function space(g, c, [[px, py, pr], [cx, cy, cr], stars]) {
  const edge = css(mix(c.dark, NIGHT, 0.65)), gold = bright(c), pale = css(brightness(c.body) > 0.8 ? 0x4a6cff : WHITE);
  g.fillStyle = pale; // halen peker bakover
  for (const [dy, len] of [[-0.62, 4.2], [0, 6], [0.62, 3.4]]) { g.beginPath(); g.moveTo(cx, cy + (dy - 0.34) * cr); g.lineTo(cx - len * cr, cy + dy * cr + len * cr * 0.13); g.lineTo(cx, cy + (dy + 0.34) * cr); g.fill(); }
  star5(g, cx, cy, cr * 1.35, 0.25, gold, edge);
  stars.forEach(([x, y, r], i) => star5(g, x, y, r, i * 0.9, i % 3 === 1 ? pale : gold, edge));
  const ring = (from, to) => { for (const [w, color] of [[0.42, edge], [0.2, gold]]) { g.lineWidth = pr * w; g.strokeStyle = color; g.beginPath(); g.ellipse(px, py, pr * 1.75, pr * 0.5, -0.35, from, to); g.stroke(); } };
  ring(Math.PI, Math.PI * 2);
  g.fillStyle = css(0xff7ac0);
  g.strokeStyle = edge;
  g.lineWidth = pr * 0.2;
  g.beginPath(); g.arc(px, py, pr, 0, 7); g.stroke(); g.fill();
  ring(0, Math.PI);
}

export const SKIN_PAINT = {
  bolger: {
    side(g, c) {
      wave(g, 182, 40, 118, -40, css(WHITE), 8);
      wave(g, 226, 44, 118, 10, css(WHITE), 10, sea(c));
    },
    top(g, c) {
      for (const s of [1, -1]) {
        g.save();
        g.translate(0, 180);
        g.scale(1, s);
        wave(g, 74, 34, 118, -40, css(WHITE), 8);
        wave(g, 116, 36, 118, 10, css(WHITE), 10, sea(c));
        g.restore();
      }
    },
  },
  sjakkruter: {
    side(g, c) { checks(g, 8, 8, ink(c)); },
    top(g, c) { checks(g, 10, 10, ink(c)); },
  },
  lyn: {
    side(g, c) { zigzag(g, 182, 34, 24, bright(c), css(mix(c.dark, NIGHT, 0.6))); },
    top(g, c) { zigzag(g, 180, 62, 34, bright(c), css(mix(c.dark, NIGHT, 0.6))); },
  },
  tiger: {
    side(g, c) { claws(g, STRIPES, 40, 214, 15, ink(c)); claws(g, STRIPES.map((x) => x + 30), 285, 190, 12, ink(c)); },
    top(g, c) { claws(g, STRIPES, 0, 168, 15, ink(c)); claws(g, STRIPES, 360, 192, 15, ink(c)); },
  },
  prikker: {
    side(g, c) { dots(g, 640, 280, 12, 17, paper(c), css(c.dark)); },
    top(g, c) { dots(g, 640, 360, 5, 17, paper(c), css(c.dark)); },
  },
  kamuflasje: {
    side(g, c) { blobs(g, 640, 280, 5, camo(c)); },
    top(g, c) { blobs(g, 640, 360, 11, camo(c)); },
  },
  hjerter: {
    side(g, c) { hearts(g, c, [[60, 120, 28], [118, 214, 25], [180, 100, 22], [212, 180, 30], [262, 246, 20], [290, 118, 30], [380, 160, 28], [410, 92, 20], [396, 236, 25], [470, 136, 25], [530, 190, 28], [560, 122, 19], [606, 160, 22]]); },
    top(g, c) { hearts(g, c, [[46, 110, 30], [60, 240, 28], [130, 176, 30], [170, 80, 25], [176, 282, 25], [230, 210, 25], [300, 100, 28], [320, 270, 30], [390, 180, 32], [440, 96, 25], [450, 262, 28], [520, 200, 28], [560, 120, 25], [580, 262, 22]]); },
  },  lovfall: {
    side(g, c) { leaves(g, c, [[40, 176, 46], [70, 82, 38], [138, 128, 44], [150, 232, 40], [214, 186, 44], [228, 84, 34], [300, 236, 40], [318, 128, 42], [398, 186, 46], [410, 88, 36], [476, 128, 42], [492, 232, 40], [562, 176, 46], [628, 110, 40], [634, 234, 38]]); },
    top(g, c) { leaves(g, c, [[40, 66, 46], [50, 232, 44], [128, 150, 48], [134, 312, 44], [210, 60, 46], [216, 238, 46], [300, 132, 44], [304, 316, 44], [388, 216, 46], [392, 56, 46], [474, 128, 52], [486, 290, 48], [560, 206, 50], [574, 58, 44], [634, 296, 44], [640, 130, 42]]); },
  },
  palmer: {
    side(g, c) {
      sun(g, 122, 112, 52, c);
      sun(g, 482, 128, 48, c);
      for (const [x, h, lean] of [[70, 184, 40], [214, 140, -24], [320, 150, 34], [440, 178, 38], [584, 146, -28]]) palm(g, x, 244, h, lean, ink(c));
      g.fillRect(0, 236, 640, 14);
    },
    top(g, c) {
      sun(g, 132, 180, 48, c);
      sun(g, 520, 180, 56, c);
      for (const s of [1, -1]) {
        g.save();
        g.translate(0, 180);
        g.scale(1, s);
        for (const [x, h, lean] of [[70, 168, 34], [214, 132, -24], [330, 142, 30], [462, 176, 34], [600, 140, -30]]) palm(g, x, 184, h, lean, ink(c));
        g.restore();
      }
    },
  },
  sanddyner: {
    side(g, c) { sun(g, 122, 92, 36, c); sun(g, 470, 104, 34, c); dunes(g, c, [[168, 62, 330, -56], [240, 28, 250, 30]]); },
    top(g, c) {
      sun(g, 510, 180, 38, c);
      for (const s of [1, -1]) {
        g.save();
        g.translate(0, 180);
        g.scale(1, s);
        dunes(g, c, [[88, 50, 330, -56], [146, 26, 250, 30]]);
        g.restore();
      }
    },
  },
  snokrystaller: {
    side(g, c) { crystals(g, c, [[46, 156, 56], [130, 88, 34], [150, 220, 38], [234, 142, 50], [326, 216, 38], [330, 90, 34], [420, 150, 56], [508, 86, 32], [510, 224, 36], [598, 152, 52]]); },
    top(g, c) { crystals(g, c, [[56, 90, 54], [74, 280, 46], [166, 186, 42], [236, 70, 44], [250, 300, 44], [340, 188, 54], [436, 70, 44], [440, 302, 42], [532, 180, 60], [622, 70, 40], [624, 300, 44]]); },
  },
  neon: {
    side(g) { skyline(g, 226, 0.86); },
    top(g) {
      for (const s of [1, -1]) {
        g.save();
        g.translate(0, 180);
        g.scale(1, s);
        skyline(g, 166, 0.72);
        g.restore();
      }
    },
  },
  lavasprekker: {
    side(g, c) { cracks(g, 640, 280, 4, c); },
    top(g, c) { cracks(g, 640, 360, 9, c); },
  },
  stjernehimmel: {
    side(g, c) { space(g, c, [[130, 150, 44], [476, 116, 30], [[34, 92, 26], [48, 206, 30], [206, 88, 24], [226, 216, 34], [296, 140, 32], [330, 226, 22], [372, 178, 20], [396, 232, 28], [452, 196, 34], [540, 212, 30], [560, 92, 20], [614, 150, 36]]]); },
    top(g, c) { space(g, c, [[498, 236, 52], [296, 96, 34], [[44, 60, 34], [52, 236, 38], [120, 316, 28], [136, 150, 36], [214, 250, 34], [292, 322, 28], [330, 200, 36], [380, 52, 30], [406, 300, 30], [470, 104, 42], [560, 54, 28], [584, 326, 30], [590, 150, 40]]]); },
  },
};
